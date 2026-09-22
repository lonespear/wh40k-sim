/* Real secondary missions, played out. */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const MISSION_ACTIONS = require(ROOT + '/js/actions.js');
const PRIMARY = require(ROOT + '/js/primaries.js');
const SECONDARY = require(ROOT + '/js/secondaries.js');
PRIMARY.loadSync(JSON.parse(fs.readFileSync(ROOT + '/data/missions/primaries.json', 'utf8')));
SECONDARY.loadSync(JSON.parse(fs.readFileSync(ROOT + '/data/missions/secondaries.json', 'utf8')));
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map, PRIMARY, SECONDARY, MISSION_ACTIONS });
for (const f of ['data.js', 'engine.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

function army(f, pts, d) {
  const pool = FACTIONS[f], u = []; let t = 0;
  while (t < pts && u.length < 12) {
    const x = pool[Math.floor(Math.random() * pool.length)];
    if (t + x.pts > pts) break;
    u.push({ defId: x.id, name: x.name + ' ' + (u.length + 1) }); t += x.pts;
  }
  if (!u.length) u.push({ defId: pool[0].id, name: pool[0].name });
  return { name: f, faction: f, units: u, disposition: d };
}

function play(seed, modeA, modeB, fixedA) {
  const facs = Object.keys(FACTIONS);
  const g = new Game({
    size: 2000, rounds: 5,
    missionId: MISSIONS[seed % MISSIONS.length].id,
    deployId: DEPLOYMENTS[seed % DEPLOYMENTS.length].id,
    layoutId: TERRAIN_LAYOUTS[seed % TERRAIN_LAYOUTS.length].id,
    armies: [army(facs[seed % facs.length], 1500, 'Take and Hold'),
             army(facs[(seed + 2) % facs.length], 1500, 'Purge the Foe')],
    primary: [PRIMARY.forDispositions('Take and Hold', 'Purge the Foe'),
              PRIMARY.forDispositions('Purge the Foe', 'Take and Hold')],
    secondaryMode: [modeA, modeB],
    secondaryFixed: [fixedA || [], []]
  });
  let guard = 0;
  while (!g.allDeployed() && guard++ < 2000) {
    const p = g.nextDeployer();
    const u = g.units.find(x => x.owner === p && !x.deployed && !x.merged);
    if (!u) break;
    let done = false;
    for (let i = 0; i < 250 && !done; i++) {
      const z = g.zones[p], xs = z.map(q => q.x), ys = z.map(q => q.y);
      const x = Math.min(...xs) + Math.random() * (Math.max(...xs) - Math.min(...xs));
      const y = Math.min(...ys) + Math.random() * (Math.max(...ys) - Math.min(...ys));
      if (!g.inZone(x, y, p)) continue;
      if (!g.deployUnit(u, x, y)) done = true;
    }
    if (!done) { u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 3 : g.h - 3; g.deployTurn = 1 - g.deployTurn; }
  }
  let steps = 0, acts = 0;
  while (!g.gameOver && steps++ < 400) {
    const p = g.activePlayer, mine = g.live(p);
    if (g.phase === 'movement') mine.forEach(u => {
      if (u.moveMode) return;
      const cand = g.objectives.filter(x => !x.razed && !g.inZone(x.x, x.y, p));
      const o = (cand.length ? cand : g.objectives).sort((a, b) => g.gapToPoint(u, a) - g.gapToPoint(u, b))[0];
      if (o) for (let t = 0; t < 25; t++) {
        const f = 1 - t / 25;
        if (!g.tryMove(u, u.x + (o.x - u.x) * f, u.y + (o.y - u.y) * f, 'normal')) return;
      }
      g.remainStationary(u);
    });
    else if (g.phase === 'shooting') mine.forEach(u => {
      const a = g.availableActions(u);
      if (a.length) {
        const t = Object.assign({}, a[0].target, { slug: a[0].slug });
        if (!g.startAction(u, t)) { acts++; return; }
      }
      if (!g.canShoot(u)) return;
      const w = u.def.weapons.filter(x => x.type === 'R' && g.weaponUsable(u, x));
      const s = new Set(); w.forEach(x => g.validTargets(u, x).forEach(y => s.add(y)));
      const arr = [...s]; if (!arr.length) return;
      const tg = arr[Math.floor(Math.random() * arr.length)];
      const use = w.filter(x => g.validTargets(u, x).includes(tg));
      if (use.length) { g.resolveAttacks(u, tg, use, false); u.shot = true; }
    });
    else if (g.phase === 'fight') g.units.filter(u => !u.dead && g.canFight(u)).forEach(u => {
      const f = g.engagedWith(u); if (!f.length) return;
      const m = u.def.weapons.filter(x => x.type === 'M');
      if (m.length) g.resolveAttacks(u, f[0], m, true);
      u.fought = true;
    });
    g.nextPhase();
  }
  g._acts = acts;
  return g;
}

console.log('== the deck is real ==');
ok(SECONDARY.list().length === 18, '18 secondary cards loaded', SECONDARY.list().length);
ok(SECONDARY.fixedEligible().length === 4, 'four are Fixed-eligible',
   SECONDARY.fixedEligible().map(m => m.slug).join(', '));

console.log('\n== tactical: draw two, score, discard, redraw ==');
const g1 = play(1, 'tactical', 'tactical');
ok(!!g1.secState[0], 'secondary state exists');
ok(g1.secState[0].mode === 'tactical', 'mode is tactical');
ok(g1.secState[0].active.length === 2, 'always holding two cards', g1.secState[0].active.length);
// A single random game may score nothing; assert across a handful of seeds.
let secVp = 0;
for (let s = 1; s <= 6 && !secVp; s++) {
  const g = play(s, 'tactical', 'tactical');
  secVp = (g.secLog[0] || []).reduce((a, e) => a + e.vp, 0) +
          (g.secLog[1] || []).reduce((a, e) => a + e.vp, 0);
}
ok(secVp > 0, 'secondary VP gets scored', secVp);
// FLAKY GUARD: whether anything scores depends on the random game, so retry a
// few seeds rather than asserting a single one cycled the deck.
{
  let cycled = 0;
  for (let s = 1; s <= 6 && !cycled; s++) {
    const g = play(s, 'tactical', 'tactical');
    cycled = g.secState[0].discard.length + g.secState[1].discard.length;
  }
  ok(cycled > 0, 'scored cards get discarded and replaced', cycled);
}

console.log('\n== fixed: named up front, kept all battle ==');
const g2 = play(2, 'fixed', 'tactical', ['assassination', 'bring-it-down']);
ok(g2.secState[0].mode === 'fixed', 'mode is fixed');
ok(g2.secState[0].active.join(',') === 'assassination,bring-it-down', 'the two named cards',
   g2.secState[0].active.join(', '));
ok(g2.secState[0].discard.length === 0, 'a fixed mission is never discarded');
ok(g2.secState[0].active.length === 2, 'still holding both at the end');

console.log('\n== only Fixed-eligible cards can be Fixed ==');
const g3 = play(3, 'fixed', 'tactical', ['plunder', 'beacon']);
const elig = new Set(SECONDARY.fixedEligible().map(m => m.slug));
ok(g3.secState[0].active.every(s => elig.has(s)), 'ineligible picks were rejected',
   g3.secState[0].active.join(', '));

console.log('\n== the secondary objective actions run ==');
let seen = 0;
for (let s = 0; s < 25; s++) {
  const g = play(200 + s, 'tactical', 'tactical');
  for (const p of [0, 1]) {
    if (g.secState[p].active.includes('plunder') || g.secState[p].discard.includes('plunder') ||
        g.secState[p].active.includes('cleanse') || g.secState[p].discard.includes('cleanse')) seen++;
  }
}
ok(seen > 0, 'Cleanse/Plunder came up across 25 games', seen);

console.log('\n== a soak with both modes ==');
let games = 0, errs = [], unscored = new Set(), vp = 0, acts = 0;
for (let s = 0; s < 30; s++) {
  try {
    const g = play(400 + s, s % 2 ? 'fixed' : 'tactical', s % 3 ? 'tactical' : 'fixed');
    games++; vp += g.vp[0] + g.vp[1]; acts += g._acts;
    for (const p of [0, 1]) (g.secLog[p] || []).forEach(e => e.unscored.forEach(u => unscored.add(u)));
  } catch (e) { errs.push(e.message + ' | ' + String(e.stack).split('\n')[1]); }
}
ok(games === 30, '30 games played', games);
ok(errs.length === 0, 'no errors', errs.slice(0, 2).join(' || '));
ok(unscored.size === 0, 'NO unscored secondary clauses', unscored.size ? [...unscored][0] : '');
console.log('  ' + acts + ' mission actions started, ' + vp + ' total VP');

/* ---- the trigger four cards are written on -------------------------------
   Beacon, Burden of Trust, Defend Stronghold and Display of Might all score at
   "the end of your opponent's turn", and nothing ever fired that trigger, so
   all four were unscoreable for a whole battle. Three of them add "or the end
   of the fifth battle round (whichever comes first)", which is what covers the
   player who takes the LAST turn and never gets an opponent's turn after it. */
console.log("\n== end of your opponent's turn (and the fifth-round fallback) ==");
{
  const cards = Object.values(SECONDARY.data.missions || SECONDARY.data);
  const opp = cards.filter(c => (c.blocks || []).some(b => b.trigger === 'end-of-opponent-turn'));
  ok(opp.length > 0, "cards exist that score at the end of the opponent's turn", opp.length);

  let fired = 0, inRound5 = 0;
  for (let s = 0; s < 12; s++) {
    const g = play(700 + s, 'fixed', 'fixed');
    for (const p of [0, 1]) {
      (g.secLog[p] || []).forEach(e => {
        if (e.trigger !== 'end-of-opponent-turn') return;
        fired++;
        if (e.round === 5) inRound5++;
      });
    }
  }
  ok(fired > 0, 'the end-of-opponent-turn trigger actually fires in play', fired);
  ok(inRound5 > 0, 'including in the fifth battle round, which is the fallback clause', inRound5);
}

/* ---- a `continuous` block scores once per turn, not twice ---------------- */
console.log('\n== while this card is active scores once a turn ==');
{
  let worst = 0;
  for (let s = 0; s < 6; s++) {
    const g = play(900 + s, 'fixed', 'fixed');
    for (const p of [0, 1]) {
      const perTurn = {};
      (g.secLog[p] || []).forEach(e => (e.scored || []).forEach(sc => {
        const k = e.round + ':' + sc.slug;
        perTurn[k] = (perTurn[k] || 0) + 1;
        worst = Math.max(worst, perTurn[k]);
      }));
    }
  }
  ok(worst <= 1, 'no card scores twice in the same turn', worst);
}

console.log('\n== save / load ==');
const str = g1.serialise(); const g4 = Game.deserialise(str);
ok(!!g4.secState && !!g4.secState[0], 'secondary state survives');
ok(g4.secState[0].active.join(',') === g1.secState[0].active.join(','), 'active cards survive');
ok(g4.secState[0].mode === g1.secState[0].mode, 'mode survives');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
