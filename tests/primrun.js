/* Per-player primary scoring, played out in real games. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = require('path').resolve(__dirname, '..');
const PRIMARY = require(ROOT + '/js/primaries.js');
PRIMARY.loadSync(JSON.parse(fs.readFileSync(ROOT + '/data/missions/primaries.json', 'utf8')));

const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map, PRIMARY });
for (const f of ['data.js', 'engine.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, 0); console.log(`${c ? 'PASS' : 'FAIL'}  ${m}${x !== undefined ? '  ' + x : ''}`); };

const DISP = PRIMARY.data.dispositions;

function makeArmy(fac, pts, disp) {
  const pool = FACTIONS[fac]; const units = []; let t = 0;
  while (t < pts && units.length < 10) {
    const d = pool[Math.floor(Math.random() * pool.length)];
    if (t + d.pts > pts) break;
    units.push({ defId: d.id, name: d.name + ' ' + (units.length + 1) }); t += d.pts;
  }
  if (!units.length) units.push({ defId: pool[0].id, name: pool[0].name });
  return { name: fac, faction: fac, units, disposition: disp };
}

function play(seed, dA, dB) {
  const facs = Object.keys(FACTIONS);
  const g = new Game({
    size: 2000, rounds: 5,
    missionId: MISSIONS[seed % MISSIONS.length].id,
    deployId: DEPLOYMENTS[seed % DEPLOYMENTS.length].id,
    layoutId: TERRAIN_LAYOUTS[seed % TERRAIN_LAYOUTS.length].id,
    armies: [makeArmy(facs[seed % facs.length], 1500, dA),
             makeArmy(facs[(seed + 2) % facs.length], 1500, dB)],
    primary: [PRIMARY.forDispositions(dA, dB), PRIMARY.forDispositions(dB, dA)]
  });
  let guard = 0;
  while (!g.allDeployed() && guard++ < 2000) {
    const p = g.nextDeployer();
    const u = g.units.find(x => x.owner === p && !x.deployed && !x.merged);
    if (!u) break;
    let done = false;
    for (let i = 0; i < 200 && !done; i++) {
      const z = g.zones[p], xs = z.map(q => q.x), ys = z.map(q => q.y);
      const x = Math.min(...xs) + Math.random() * (Math.max(...xs) - Math.min(...xs));
      const y = Math.min(...ys) + Math.random() * (Math.max(...ys) - Math.min(...ys));
      if (!g.inZone(x, y, p)) continue;
      if (!g.deployUnit(u, x, y)) done = true;
    }
    if (!done) { u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 3 : g.h - 3; g.deployTurn = 1 - g.deployTurn; }
  }
  let steps = 0;
  while (!g.gameOver && steps++ < 400) {
    const p = g.activePlayer, mine = g.live(p);
    if (g.phase === 'movement') mine.forEach(u => {
      if (u.moveMode) return;
      for (let t = 0; t < 20; t++) {
        const a = Math.random() * 6.283, r = Math.random() * u.def.m;
        if (!g.tryMove(u, u.x + Math.cos(a) * r, u.y + Math.sin(a) * r, 'normal')) return;
      }
      g.remainStationary(u);
    });
    else if (g.phase === 'shooting') mine.forEach(u => {
      if (!g.canShoot(u)) return;
      const w = u.def.weapons.filter(x => x.type === 'R' && g.weaponUsable(u, x));
      const t = new Set(); w.forEach(x => g.validTargets(u, x).forEach(y => t.add(y)));
      const arr = [...t]; if (!arr.length) return;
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
  return g;
}

console.log('== both players get their own, different primary ==');
const g1 = play(1, 'Purge the Foe', 'Reconnaissance');
ok(!!g1.primary[0] && !!g1.primary[1], 'both primaries assigned');
ok(g1.primary[0].name === 'Consecrate', 'P1 plays Consecrate vs Reconnaissance', g1.primary[0].name);
// the matrix is ordered: Reconnaissance facing Purge the Foe plays Triangulation
ok(g1.primary[1].name === 'Triangulation', 'P2 plays Triangulation vs Purge the Foe', g1.primary[1].name);
ok(g1.primary[0].slug !== g1.primary[1].slug, 'the two players score DIFFERENT missions');

console.log('\n== home objectives are owned ==');
const homes = g1.objectives.filter(o => o.kind === 'home');
ok(homes.length > 0, `${homes.length} home objectives`);
ok(homes.every(o => o.homeOf === 0 || o.homeOf === 1), 'every home objective belongs to a player');
ok(new Set(homes.map(o => o.homeOf)).size === 2, 'both players have one');

console.log('\n== scoring actually happens ==');
let scored = 0, fired = new Set();
for (const p of [0, 1]) for (const e of g1.primaryLog[p]) { scored += e.vp; fired.add(e.trigger); }
ok(scored > 0, 'primary VP was scored across the battle', scored);
ok(fired.has('end-of-command') && fired.has('end-of-turn') && fired.has('end-of-battle'),
   'all three triggers were evaluated', [...fired].join(', '));
ok(g1.vp[0] + g1.vp[1] > 0, 'VP reached the scoreboard', g1.vp.join(' - '));

console.log('\n== the 20 VP per-turn cap holds ==');
let worst = 0;
for (const p of [0, 1]) {
  const byRound = {};
  g1.primaryLog[p].forEach(e => { byRound[e.round] = (byRound[e.round] || 0) + e.vp; });
  Object.values(byRound).forEach(v => { worst = Math.max(worst, v); });
}
ok(worst <= 20, 'no turn scored more than 20 primary VP', worst);

console.log('\n== round 1 scores nothing before the first turn ==');
const early = [0, 1].some(p => g1.primaryLog[p].some(e => e.round < 1 && e.vp));
ok(!early, 'nothing scored before round 1');

console.log('\n== end of battle awards on a mission that has one ==');
{
  // Reconnaissance facing Purge the Foe plays Triangulation, whose End of Battle
  // block is "You control four or more objectives" for 10 VP.
  let evaluated = 0, awarded = 0;
  const n = 12;
  for (let s = 0; s < n; s++) {
    const g = play(40 + s, 'Reconnaissance', 'Purge the Foe');
    const eb = g.primaryLog[0].filter(e => e.trigger === 'end-of-battle');
    if (eb.length) evaluated++;
    awarded += eb.reduce((a, e) => a + e.vp, 0);
  }
  ok(evaluated === n, 'end-of-battle evaluated in every game', evaluated + '/' + n);
  console.log(`      ${awarded} VP awarded across ${n} games (needs 4+ objectives held at the end)`);
}

console.log('\n== a soak across every disposition pairing ==');
let games = 0, errs = [], totalVp = 0, unscoredSeen = new Set(), trigCount = {};
for (let i = 0; i < DISP.length; i++) for (let j = 0; j < DISP.length; j++) {
  try {
    const g = play(i * 5 + j, DISP[i], DISP[j]);
    games++;
    totalVp += g.vp[0] + g.vp[1];
      for (const p of [0, 1]) g.primaryLog[p].forEach(e => e.unscored.forEach(u => unscoredSeen.add(u)));
    for (const p of [0, 1]) g.primaryLog[p].forEach(e => trigCount[e.trigger] = (trigCount[e.trigger]||0)+1);
  } catch (e) { errs.push(`${DISP[i]} vs ${DISP[j]}: ${e.message}`); }
}
ok(games === 25, `all 25 disposition pairings played`, games);
ok(errs.length === 0, 'no errors', errs.slice(0, 3).join(' | '));
console.log(`  total VP across 25 games: ${totalVp} (avg ${(totalVp / games / 2).toFixed(1)} per player)`);
console.log(`  distinct unscored clauses encountered: ${unscoredSeen.size}`);
console.log('  trigger evaluations:', JSON.stringify(trigCount));

console.log('\n== save / load keeps the primaries ==');
const s = g1.serialise();
const g2 = Game.deserialise(s);
ok(g2.primary[0] && g2.primary[0].slug === g1.primary[0].slug, 'P1 primary survived', g2.primary[0] && g2.primary[0].name);
ok(g2.primary[1] && g2.primary[1].slug === g1.primary[1].slug, 'P2 primary survived');
ok(g2.vp[0] === g1.vp[0] && g2.vp[1] === g1.vp[1], 'VP survived');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
