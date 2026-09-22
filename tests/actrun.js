
/* M8: Objective Actions and operation markers, played out. */
const fs = require('fs'), vm = require('vm');
const SEED = require('./_seed.js');
/* The driver's OWN sampling -- which army to build, where to deploy, which
   target to shoot -- is part of what makes a run turn out the way it does.
   Seeding the Game alone left this suite non-reproducible, so the driver draws
   from the same stream: RND is pointed at the current game's generator. */
let RND = Math.random;
const useRng = (i) => { RND = SEED.rng(i); };
const ROOT = require('path').resolve(__dirname, '..');
const MISSION_ACTIONS = require(ROOT + '/js/actions.js');
const PRIMARY = require(ROOT + '/js/primaries.js');
PRIMARY.loadSync(JSON.parse(fs.readFileSync(ROOT + '/data/missions/primaries.json', 'utf8')));

const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map, PRIMARY, MISSION_ACTIONS });
for (const f of ['data.js', 'engine.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const DISP = PRIMARY.data.dispositions;
function army(f, pts, d) {
  const pool = FACTIONS[f], u = []; let t = 0;
  while (t < pts && u.length < 12) {
    const x = pool[Math.floor(RND() * pool.length)];
    if (t + x.pts > pts) break;
    u.push({ defId: x.id, name: x.name + ' ' + (u.length + 1) }); t += x.pts;
  }
  if (!u.length) u.push({ defId: pool[0].id, name: pool[0].name });
  return { name: f, faction: f, units: u, disposition: d };
}

/** A driver that actually STARTS objective actions when it can. */
function play(seed, dA, dB) {
  useRng(seed);
  const facs = Object.keys(FACTIONS);
  const g = new Game({
    size: 2000, rounds: 5, seed: SEED.seedFor(seed),
    missionId: MISSIONS[seed % MISSIONS.length].id,
    deployId: DEPLOYMENTS[seed % DEPLOYMENTS.length].id,
    layoutId: TERRAIN_LAYOUTS[seed % TERRAIN_LAYOUTS.length].id,
    armies: [army(facs[seed % facs.length], 1500, dA), army(facs[(seed + 2) % facs.length], 1500, dB)],
    primary: [PRIMARY.forDispositions(dA, dB), PRIMARY.forDispositions(dB, dA)]
  });
  let guard = 0;
  while (!g.allDeployed() && guard++ < 2000) {
    const p = g.nextDeployer();
    const u = g.units.find(x => x.owner === p && !x.deployed && !x.merged);
    if (!u) break;
    let done = false;
    for (let i = 0; i < 250 && !done; i++) {
      const z = g.zones[p], xs = z.map(q => q.x), ys = z.map(q => q.y);
      const x = Math.min(...xs) + RND() * (Math.max(...xs) - Math.min(...xs));
      const y = Math.min(...ys) + RND() * (Math.max(...ys) - Math.min(...ys));
      if (!g.inZone(x, y, p)) continue;
      if (!g.deployUnit(u, x, y)) done = true;
    }
    if (!done) { u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 3 : g.h - 3; g.deployTurn = 1 - g.deployTurn; }
  }
  let steps = 0, started = 0;
  while (!g.gameOver && steps++ < 400) {
    const p = g.activePlayer, mine = g.live(p);
    if (g.phase === 'movement') mine.forEach(u => {
      if (u.moveMode) return;
      // head for a contested objective, not the one you are already sitting on
      // at home -- several missions explicitly exclude your own deployment zone
      const cand = g.objectives.filter(x => !x.razed && !g.inZone(x.x, x.y, p));
      const o = (cand.length ? cand : g.objectives.filter(x => !x.razed))
        .sort((a, b) => g.gapToPoint(u, a) - g.gapToPoint(u, b))[0];
      if (o) for (let t = 0; t < 25; t++) {
        const f = 1 - t / 25;
        if (!g.tryMove(u, u.x + (o.x - u.x) * f, u.y + (o.y - u.y) * f, 'normal')) return;
      }
      g.remainStationary(u);
    });
    else if (g.phase === 'shooting') mine.forEach(u => {
      const acts = g.availableActions(u);
      if (acts.length) { if (!g.startAction(u, acts[0].target)) { started++; return; } }
      if (!g.canShoot(u)) return;
      const w = u.def.weapons.filter(x => x.type === 'R' && g.weaponUsable(u, x));
      const t = new Set(); w.forEach(x => g.validTargets(u, x).forEach(y => t.add(y)));
      const arr = [...t]; if (!arr.length) return;
      const tg = arr[Math.floor(RND() * arr.length)];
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
  g._started = started;
  return g;
}

console.log('== all eleven actions are implemented ==');
const withAction = Object.values(PRIMARY.data.missions).filter(m => m.action);
ok(withAction.length === 11, '11 missions carry an Objective Action', withAction.length);
const missing = withAction.filter(m => !MISSION_ACTIONS.ACTIONS[m.slug]).map(m => m.slug);
ok(missing.length === 0, 'all 11 implemented', missing.join(', ') || 'none missing');

console.log('\n== actions start and complete ==');
const g1 = play(3, 'Disruption', 'Take and Hold');
ok(g1.primary[0].name === 'Death Trap', 'P1 plays Death Trap', g1.primary[0].name);
ok(g1._started > 0, 'objective actions were started', g1._started);
ok(g1.missionState[0].trapped.size > 0, 'terrain areas were trapped', g1.missionState[0].trapped.size);
ok(g1.missionState[0].markers.length > 0, 'operation markers placed', g1.missionState[0].markers.length);

console.log('\n== the start-of-battle rule places its five markers ==');
const g2 = play(4, 'Disruption', 'Priority Assets');
ok(g2.primary[0].name === 'Locate and Deny', 'P1 plays Locate and Deny', g2.primary[0].name);
ok(g2.missionState[0].markers.length <= 5, 'never more than the five it starts with',
   g2.missionState[0].markers.length);

console.log('\n== consecrate turns kills into consecrated objectives ==');
let consecrated = 0;
for (let s = 0; s < 8; s++) consecrated += play(60 + s, 'Purge the Foe', 'Reconnaissance').missionState[0].consecrated.size;
ok(consecrated > 0, 'objectives consecrated across 8 games', consecrated);

console.log('\n== all 25 pairings, with actions in play ==');
let games = 0, errs = [], unscored = new Set(), vp = 0, acts = 0, markers = 0;
for (let i = 0; i < DISP.length; i++) for (let j = 0; j < DISP.length; j++) {
  try {
    const g = play(i * 7 + j + 100, DISP[i], DISP[j]);
    games++; vp += g.vp[0] + g.vp[1]; acts += g._started;
    markers += g.missionState[0].markers.length + g.missionState[1].markers.length;
    for (const p of [0, 1]) g.primaryLog[p].forEach(e => e.unscored.forEach(u => unscored.add(u)));
  } catch (e) { errs.push(DISP[i] + ' vs ' + DISP[j] + ': ' + e.message + ' | ' + String(e.stack).split('\n')[1]); }
}
ok(games === 25, 'all 25 disposition pairings played', games);
ok(errs.length === 0, 'no errors', errs.slice(0, 3).join(' || '));
ok(unscored.size === 0, 'NO unscored clauses remain', unscored.size ? [...unscored][0] : '');
console.log('  ' + acts + ' actions started, ' + markers + ' markers standing, ' + vp + ' total VP');

console.log('\n== mission state survives a save ==');
{
  const g = play(3, 'Disruption', 'Take and Hold');
  let str = null, err = null;
  try { str = g.serialise(); } catch (e) { err = e.message; }
  ok(!err, 'serialise does not throw on Sets or unit references', err || '');
  if (str) {
    const g2 = Game.deserialise(str);
    ok(!!g2.missionState, 'mission state present after load');
    ok(g2.missionState[0].trapped instanceof Set, 'Sets rebuilt as Sets');
    ok(g2.missionState[0].trapped.size === g.missionState[0].trapped.size,
       'trapped areas survive', g2.missionState[0].trapped.size + ' vs ' + g.missionState[0].trapped.size);
    ok(g2.missionState[0].markers.length === g.missionState[0].markers.length,
       'operation markers survive', g2.missionState[0].markers.length);
    g2.scorePrimary('end-of-turn', 0);
    ok(true, 'a reloaded game still scores its primary');
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
