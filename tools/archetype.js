#!/usr/bin/env node
/*
 * Cross-archetype round-robin: does melee really beat shooting in this engine?
 *
 *   node tools/archetype.js                       8 games per pair, AI on both sides
 *   node tools/archetype.js -n 24                 more games; see the caveat below
 *   node tools/archetype.js --compendium /path    play with a DIFFERENT data build
 *
 * GLIDEPATH §3D's headline — "melee wins 73% of cross-archetype games" — came
 * from a script that lived in a session scratchpad and was never committed, so
 * the number could not be reproduced or re-run after a data change. This is that
 * harness, committed. Same six factions it used, so the figures are comparable.
 *
 * --compendium points the fetch shim at another data/compendium build, which
 * makes a clean A/B possible: identical engine, identical lists, identical
 * seeds, only the datasheet data differs. That is how the core-abilities fix
 * was measured rather than asserted.
 *
 * READ THE FIRST-TURN LINE BEFORE THE WIN RATE. Going first has been worth ~65%
 * in this engine, far above the ~55% real tournament data shows, so a short run
 * measures the roll-off and not the lists. Below a few hundred games, treat a
 * gap under ~15 points as noise.
 */

const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));
const ROSTER = require(path.join(ROOT, 'js', 'roster.js'));

function args() {
  const a = { n: 8, policy: 'ai', compendium: null, reserve: null, boards: 'published' };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'n') a.n = +v[++i];
    else if (k === 'reserve') a.reserve = +v[++i];
    else a[k] = v[++i];
  }
  return a;
}
const A = args();

/* ---- the engine runs in its own context; `const` there is not a global ---- */
// see tools/engine_ctx.js: a hand-built context has no published layout cards
const ctx = require('./engine_ctx.js').engineContext(['data.js', 'engine.js', 'ai.js']);
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);
/* --boards published|builtin|all. See tools/engine_ctx.js: until 2026-09-10 the
   node side could not see the published cards at all, so every number this tool
   has ever printed was measured on the eight invented layouts in data.js. */
const BOARDS = require('./engine_ctx.js').boardSet(TERRAIN_LAYOUTS, A.boards);
// --reserve 0 is the control: no unit is ever held back
if (A.reserve !== null && !isNaN(A.reserve)) AI.CFG.reserveShare = A.reserve;

/* ---- the compendium expects a browser fetch; --compendium redirects it ---- */
const CXDIR = A.compendium ? path.resolve(A.compendium) : path.join(ROOT, 'data', 'compendium');
global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const rel = url.replace(/^\//, '');
  const f = rel.startsWith('data/compendium/')
    ? path.join(CXDIR, rel.slice('data/compendium/'.length))
    : path.join(ROOT, rel);
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
};
eval(fs.readFileSync(path.join(ROOT, 'js', 'compendium.js'), 'utf8')
       .replace(/if \(typeof module[\s\S]*$/, '') + ';global.COMP = COMP;');

/* The six factions GLIDEPATH §3D used, kept so the numbers stay comparable.
   The labels are a coarse read of how each army wants to win, not a claim about
   any individual list — a Necron list can be built either way. */
const GROUPS = {
  shooting: ["T'au Empire", 'Astra Militarum', 'Necrons'],
  melee: ['World Eaters', 'Orks', 'Adeptus Custodes'],
};

const nrm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const CORPUS = path.join(ROOT, 'data', 'meta', 'lists.json');

async function build(entry, slot) {
  const r = ROSTER.parse(entry.listText);
  const cxArmy = COMP.armyForFaction(entry.faction, r.faction);
  const label = 'LH:' + slot + ':' + entry.listUid;
  FACTIONS[label] = [];
  const { army, report } = await COMP.armyFromRoster(r, {
    army: cxArmy,
    register: d => {
      const i = FACTIONS[label].findIndex(x => x.id === d.id);
      if (i >= 0) FACTIONS[label][i] = d; else FACTIONS[label].push(d);
    },
    findDef: id => FACTIONS[label].find(d => d.id === id)
  });
  army.faction = label;
  army.name = `${entry.player} (${entry.faction})`;
  return { army, report, entry };
}

function playOne(a, b, seedIdx) {
  const cfg = {
    size: 2000, rounds: 5,
    missionId: MISSIONS[seedIdx % MISSIONS.length].id,
    deployId: DEPLOYMENTS[seedIdx % DEPLOYMENTS.length].id,
    layoutId: BOARDS[seedIdx % BOARDS.length].id,
    armies: [JSON.parse(JSON.stringify(a.army)), JSON.parse(JSON.stringify(b.army))]
  };
  const g = new Game(cfg);
  AI.deployAll(g);
  AI.playGame(g, { sides: [0, 1] });
  return g;
}

/* Each pair is played twice per seed with the SEATS SWAPPED. Seat bias measures
   as ~even in the mirror (GLIDEPATH §3D) but the first-turn roll does not, and
   swapping seats is the cheapest way to stop a lopsided roll-off being read as
   a list result. Wins are always attributed back to the named faction. */
async function pair(x, y, n) {
  const r = { games: 0, winX: 0, winY: 0, draw: 0, vpX: 0, vpY: 0,
              firstWon: 0, decided: 0, errors: 0 };
  for (let i = 0; i < n; i++) {
    const swap = i % 2 === 1;
    let g;
    try { g = playOne(swap ? y : x, swap ? x : y, i); }
    catch (e) { r.errors++; continue; }
    if (!g.gameOver) { r.errors++; continue; }
    const vpX = swap ? g.vp[1] : g.vp[0], vpY = swap ? g.vp[0] : g.vp[1];
    const seatX = swap ? 1 : 0;
    r.games++; r.vpX += vpX; r.vpY += vpY;
    if (vpX > vpY) r.winX++; else if (vpY > vpX) r.winY++; else r.draw++;
    if (vpX !== vpY) {
      r.decided++;
      const winnerSeat = (vpX > vpY) ? seatX : 1 - seatX;
      if (winnerSeat === g.firstPlayer) r.firstWon++;
    }
  }
  return r;
}

(async () => {
  if (!fs.existsSync(CORPUS)) {
    console.error('no data/meta/lists.json — run: python tools/fetch_meta_lists.py');
    process.exit(1);
  }
  const corpus = JSON.parse(fs.readFileSync(CORPUS, 'utf8')).lists;
  await COMP.loadArmies();

  console.log(`compendium: ${path.relative(ROOT, CXDIR) || CXDIR}`);
  console.log(`reserveShare: ${AI.CFG.reserveShare}${AI.CFG.reserveShare <= 0 ? '  (reserves OFF — control)' : ''}`);
  console.log(`${A.n} games per pair, seats swapped every other game\n`);

  // one list per faction: the first cached list, so the pick is deterministic
  const side = {};
  for (const [grp, facs] of Object.entries(GROUPS)) {
    side[grp] = [];
    for (const f of facs) {
      const e = corpus.find(l => nrm(l.faction) === nrm(f));
      if (!e) { console.log(`  ! no cached list for ${f} — skipped`); continue; }
      const built = await build(e, grp[0] + side[grp].length);
      built.tag = f;
      const miss = built.report.missing.length;
      console.log(`  ${grp.padEnd(8)} ${f.padEnd(18)} ${built.entry.player.padEnd(22)}`
                + ` ${built.report.builtPoints} pts, ${built.army.units.length} units`
                + (miss ? `, ${miss} UNRESOLVED` : ''));
      side[grp].push(built);
    }
  }

  console.log('\n== cross-archetype ==');
  let mWin = 0, sWin = 0, dec = 0, firstWon = 0, firstDec = 0, errs = 0;
  for (const s of side.shooting) {
    for (const m of side.melee) {
      const r = await pair(s, m, A.n);
      mWin += r.winY; sWin += r.winX; dec += r.winX + r.winY;
      firstWon += r.firstWon; firstDec += r.decided; errs += r.errors;
      console.log(`  ${s.tag.padEnd(16)} vs ${m.tag.padEnd(18)} ${r.winX}-${r.draw}-${r.winY}`
                + `   vp ${(r.vpX / Math.max(1, r.games)).toFixed(1)}-${(r.vpY / Math.max(1, r.games)).toFixed(1)}`
                + (r.errors ? `   ${r.errors} err` : ''));
    }
  }

  console.log('\n== within-archetype (control) ==');
  let cDec = 0, cFirst = 0;
  for (const grp of ['shooting', 'melee']) {
    const g = side[grp];
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const r = await pair(g[i], g[j], A.n);
      cDec += r.decided; cFirst += r.firstWon;
      console.log(`  ${grp.padEnd(8)} ${g[i].tag.padEnd(16)} vs ${g[j].tag.padEnd(18)}`
                + ` ${r.winX}-${r.draw}-${r.winY}`);
    }
  }

  const pct = (a, b) => b ? (100 * a / b).toFixed(0) + '%' : 'n/a';
  console.log('\n== result ==');
  console.log(`  cross-archetype decided games : ${dec}${errs ? `  (${errs} errored)` : ''}`);
  console.log(`  melee wins                    : ${mWin}  (${pct(mWin, dec)})`);
  console.log(`  shooting wins                 : ${sWin}  (${pct(sWin, dec)})`);
  console.log(`  whoever went FIRST won        : ${firstWon}/${firstDec}  (${pct(firstWon, firstDec)})`);
  console.log(`  ...within archetype           : ${cFirst}/${cDec}  (${pct(cFirst, cDec)})`);
  console.log('  ' + require('./engine_ctx.js').boardLine(BOARDS));
  console.log(`\n  GLIDEPATH §3D recorded 73% melee, measured before core abilities`);
  console.log(`  reached the datasheets. If the first-turn figure above is near`);
  console.log(`  the melee figure, the run measured turn order, not the lists.`);
})();
