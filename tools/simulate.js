#!/usr/bin/env node
/*
 * Play cached tournament lists against each other, headless.
 *
 *   node tools/simulate.js --list                       what is in the corpus
 *   node tools/simulate.js --a "<player>" --b "<player>" -n 200   names from --list
 *   node tools/simulate.js --a tau-empire --b world-eaters -n 100
 *   node tools/simulate.js --faction tau-empire -n 40    that faction vs the field
 *   node tools/simulate.js --a X --b Y --policy random   the old random driver
 *
 * Both sides are played by js/ai.js unless --policy random is given. The AI is a
 * greedy scorer -- objective control plus expected damage dealt minus taken --
 * with no lookahead, so treat the numbers as a coarse ranking rather than a
 * verdict. It is nonetheless playing the mission: against the random driver it
 * wins ~100% and holds about seven times as many objectives (tests/airun.js).
 *
 * --policy random keeps the original behaviour. That mode is a rigorous
 * integration test -- every datasheet, weapon keyword, terrain rule and scoring
 * path gets exercised across thousands of legal actions -- but it measures
 * nothing about list strength. See docs/GLIDEPATH.md §3C.
 */

const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));
const ROSTER = require(path.join(ROOT, 'js', 'roster.js'));

/* ---- the engine runs in its own context; `const` there is not a global ---- */
/* Through tools/engine_ctx.js — see the note there. A context built by hand
   out of data.js/engine.js/ai.js has no published layout cards and none of the
   three globals js/engine.js reads by name, so it plays a reduced game on
   invented terrain without saying so. */
const ctx = require('./engine_ctx.js').engineContext(['data.js', 'engine.js', 'ai.js']);
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

/* ---- the compendium expects a browser fetch ---- */
global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const f = path.join(ROOT, url.replace(/^\//, ''));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
};
eval(fs.readFileSync(path.join(ROOT, 'js', 'compendium.js'), 'utf8')
       .replace(/if \(typeof module[\s\S]*$/, '') + ';global.COMP = COMP;');

const CORPUS = path.join(ROOT, 'data', 'meta', 'lists.json');

function args() {
  const a = { n: 50, policy: 'ai', boards: 'published' };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'list') a.list = true;
    else if (k === 'n') a.n = +v[++i];
    else a[k] = v[++i];
  }
  return a;
}

/* --boards published|builtin|all. See tools/engine_ctx.js: until 2026-09-10 the
   node side could not see the published cards at all, so every number this tool
   has ever printed was measured on the eight invented layouts in data.js. */
const BOARDS = require('./engine_ctx.js').boardSet(TERRAIN_LAYOUTS, args().boards);

const nrm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function pick(corpus, needle) {
  if (!needle) return null;
  const k = nrm(needle);
  return corpus.find(l => nrm(l.player) === k)
      || corpus.find(l => nrm(l.listUid) === k)
      || corpus.find(l => nrm(l.faction).includes(k))
      || corpus.find(l => nrm(l.player).includes(k));
}

/** A cached list -> {army, label, report} the engine can play. */
async function build(entry, slotLabel) {
  const r = ROSTER.parse(entry.listText);
  const cxArmy = COMP.armyForFaction(entry.faction, r.faction);
  const label = 'LH:' + slotLabel + ':' + entry.listUid;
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
  return { army, report, roster: r, entry };
}

/* ---- the original random driver, kept behind --policy random ---- */
function randomPolicy(g, sides) {
  const p = g.activePlayer;
  if (g.phase === 'fight') {
    g.units.filter(u => !u.dead && sides.includes(u.owner) && g.canFight(u)).forEach(u => {
      const foes = g.engagedWith(u); if (!foes.length) { u.fought = true; return; }
      const melee = u.def.weapons.filter(w => w.type === 'M');
      if (!melee.length) { u.fought = true; return; }
      g.resolveAttacks(u, foes[Math.floor(Math.random() * foes.length)], melee, true);
      u.fought = true;
    });
    return;
  }
  if (!sides.includes(p)) return;
  const mine = g.live(p);
  if (g.phase === 'movement') mine.forEach(u => {
    if (u.moveMode) return;
    const mode = g.isEngaged(u) ? (Math.random() < .5 ? 'fallback' : 'stationary')
                                : ['normal', 'advance', 'stationary'][Math.floor(Math.random() * 3)];
    if (mode === 'stationary') { g.remainStationary(u); return; }
    for (let t = 0; t < 25; t++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * u.def.m;
      if (!g.tryMove(u, u.x + Math.cos(a) * r, u.y + Math.sin(a) * r, mode)) return;
    }
    g.remainStationary(u);
  });
  else if (g.phase === 'shooting') mine.forEach(u => {
    if (!g.canShoot(u)) return;
    const weps = u.def.weapons.filter(w => w.type === 'R' && g.weaponUsable(u, w));
    const t = new Set(); weps.forEach(w => g.validTargets(u, w).forEach(x => t.add(x)));
    const arr = [...t]; if (!arr.length) return;
    const tgt = arr[Math.floor(Math.random() * arr.length)];
    const use = weps.filter(w => g.validTargets(u, w).includes(tgt));
    if (use.length) { g.resolveAttacks(u, tgt, use, false); u.shot = true; }
  });
  else if (g.phase === 'charge') mine.forEach(u => {
    if (!g.canCharge(u)) return;
    const tg = g.chargeTargets(u);
    if (tg.length) g.declareCharge(u, [tg[Math.floor(Math.random() * tg.length)]]);
  });
}

function randomDeploy(g) {
  let guard = 0;
  while (!g.allDeployed() && guard++ < 3000) {
    const p = g.nextDeployer();
    const u = g.units.find(x => x.owner === p && !x.deployed && !x.merged);
    if (!u) break;
    let ok = false;
    for (let i = 0; i < 300 && !ok; i++) {
      const z = g.zones[p], xs = z.map(q => q.x), ys = z.map(q => q.y);
      const x = Math.min(...xs) + Math.random() * (Math.max(...xs) - Math.min(...xs));
      const y = Math.min(...ys) + Math.random() * (Math.max(...ys) - Math.min(...ys));
      if (!g.inZone(x, y, p)) continue;
      if (!g.deployUnit(u, x, y)) ok = true;
    }
    if (!ok) { u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 3 : g.h - 3; g.deployTurn = 1 - g.deployTurn; }
  }
}

/* ---- one game ---- */
function playOne(A, B, seedIdx, policy) {
  const cfg = {
    size: 2000, rounds: 5,
    missionId: MISSIONS[seedIdx % MISSIONS.length].id,
    deployId: DEPLOYMENTS[seedIdx % DEPLOYMENTS.length].id,
    layoutId: BOARDS[seedIdx % BOARDS.length].id,
    armies: [JSON.parse(JSON.stringify(A.army)), JSON.parse(JSON.stringify(B.army))]
  };
  const g = new Game(cfg);

  if (policy === 'random') {
    randomDeploy(g);
    let steps = 0;
    while (!g.gameOver && steps++ < 400) { randomPolicy(g, [0, 1]); g.nextPhase(); }
    return g;
  }

  AI.deployAll(g);
  AI.playGame(g, { sides: [0, 1] });
  return g;
}

async function matchup(A, B, n, policy) {
  const res = { games: 0, winA: 0, winB: 0, draw: 0, vpA: 0, vpB: 0, errors: [],
                firstWon: 0, decided: 0, firstA: 0 };
  for (let i = 0; i < n; i++) {
    let g;
    try { g = playOne(A, B, i, policy); }
    catch (e) { res.errors.push(`${e.message} | ${String(e.stack).split('\n')[1]}`); continue; }
    if (!g.gameOver) { res.errors.push('did not finish in 400 steps'); continue; }
    res.games++;
    res.vpA += g.vp[0]; res.vpB += g.vp[1];
    if (g.firstPlayer === 0) res.firstA++;
    if (g.vp[0] > g.vp[1]) res.winA++;
    else if (g.vp[1] > g.vp[0]) res.winB++;
    else res.draw++;
    // Going first is worth a great deal here (~65% in mirror matches, see
    // GLIDEPATH 3D), so a lopsided roll-off can masquerade as a list result.
    if (g.vp[0] !== g.vp[1]) {
      res.decided++;
      if ((g.vp[0] > g.vp[1] ? 0 : 1) === g.firstPlayer) res.firstWon++;
    }
  }
  return res;
}

(async () => {
  if (!fs.existsSync(CORPUS)) {
    console.error('no data/meta/lists.json — run: python tools/fetch_meta_lists.py');
    process.exit(1);
  }
  const corpus = JSON.parse(fs.readFileSync(CORPUS, 'utf8')).lists;
  const a = args();

  if (a.list) {
    const by = {};
    corpus.forEach(l => (by[l.faction] = by[l.faction] || []).push(l));
    for (const f of Object.keys(by).sort()) {
      console.log(`${f}  (${by[f].length})`);
      by[f].slice(0, 3).forEach(l =>
        console.log(`    ${l.record.join('-')}  ${l.player}  ${(l.detachments || []).join(' + ')}`));
    }
    return;
  }

  await COMP.loadArmies();

  if (a.faction) {
    const field = corpus.filter(l => nrm(l.faction) === nrm(a.faction));
    if (!field.length) { console.error('no lists for ' + a.faction); process.exit(1); }
    const hero = await build(field[0], 'A');
    console.log(`${hero.army.name}  ${hero.report.matched}/${hero.report.matched + hero.report.missing.length} units, `
              + `${hero.report.builtPoints} pts vs the field\n`);
    const others = corpus.filter(l => nrm(l.faction) !== nrm(a.faction)).slice(0, 12);
    for (const o of others) {
      const foe = await build(o, 'B');
      const r = await matchup(hero, foe, Math.max(4, Math.floor(a.n / others.length)), a.policy);
      console.log(`  vs ${String(o.faction).padEnd(24)} ${r.winA}-${r.draw}-${r.winB}`
                + `  vp ${(r.vpA / Math.max(1, r.games)).toFixed(1)}–${(r.vpB / Math.max(1, r.games)).toFixed(1)}`
                + (r.errors.length ? `  ${r.errors.length} errors` : ''));
    }
    return;
  }

  const ea = pick(corpus, a.a) || corpus[0];
  const eb = pick(corpus, a.b) || corpus.find(l => l.listUid !== ea.listUid);
  const A = await build(ea, 'A'), B = await build(eb, 'B');

  for (const s of [A, B]) {
    const miss = s.report.missing;
    console.log(`${s.army.name}`);
    console.log(`  ${s.entry.record.join('-')} at ${s.entry.event}`);
    console.log(`  ${s.army.detachments.join(' + ') || '(no detachment)'} · ${s.army.disposition || 'no disposition'}`);
    console.log(`  ${s.army.units.length} units, ${s.report.builtPoints} pts`
              + (s.report.allied.length ? `, ${s.report.allied.length} allied` : '')
              + (miss.length ? `, UNRESOLVED: ${miss.join(', ')}` : ''));
  }

  const how = a.policy === 'random' ? 'both sides acting at random inside the rules'
                                    : 'both sides played by js/ai.js';
  console.log(`\nplaying ${a.n} games (${how})…`);
  const t0 = Date.now();
  const r = await matchup(A, B, a.n, a.policy);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n${r.games} completed in ${secs}s`);
  console.log(`  ${A.army.name}: ${r.winA} wins, avg ${(r.vpA / Math.max(1, r.games)).toFixed(1)} VP`);
  console.log(`  ${B.army.name}: ${r.winB} wins, avg ${(r.vpB / Math.max(1, r.games)).toFixed(1)} VP`);
  console.log(`  ${r.draw} draws`);
  console.log(`  first turn: ${A.army.name.split(' (')[0]} got it ${r.firstA}/${r.games}`
            + `, and whoever got it won ${r.firstWon}/${r.decided}`
            + ` (${(100 * r.firstWon / Math.max(1, r.decided)).toFixed(0)}%)`);
  if (r.errors.length) {
    const uniq = [...new Set(r.errors)];
    console.log(`\n  ${r.errors.length} errors (${uniq.length} distinct):`);
    uniq.slice(0, 5).forEach(e => console.log('    ' + e));
  } else {
    console.log('  no errors');
  }
  if (a.policy === 'random') {
    console.log('\nNote: random play. This validates the rules engine end to end;');
    console.log('it does not measure list strength. See docs/GLIDEPATH.md §3C.');
  } else {
    console.log('  ' + require('./engine_ctx.js').boardLine(BOARDS));
    console.log('\nNote: js/ai.js is a greedy scorer with no lookahead — it plays the');
    console.log('mission, but it does not play it well. Read the win rate as a coarse');
    console.log('ranking, not a verdict, and re-run with --policy random to sanity-check');
    console.log('the engine itself.');
  }
})();
