/* A move, made the way a person makes it.
 *
 *   03      a move need not be a straight line: a unit goes round dense terrain, and every inch of
 *           the way round is counted against its Move (tryMove's `via`)
 *   09.02   one unit, one move type, resolved: a unit whose advance roll was made has advanced
 *   the AI  chooses a spot, and when the engine will not have it: goes round what is in the way,
 *           or takes its next best spot. It used to stand the unit still. (That it completes an
 *           advance after a low roll is held by tests/taperun.js, which found the fault: a
 *           stratagem paid for on a refused advance left the replay two Command points out.)
 *
 * The armies are invented; no rule text is in this file.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ARMY_RULES = require(ROOT + '/js/armyrules.js');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map, WeakMap, ARMY_RULES });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const GUN = { n: 'Gun', type: 'R', rng: 24, a: '2', sk: 3, s: 5, ap: 0, d: '1', kw: [] };
const FIST = { n: 'Fist', type: 'M', a: '4', sk: 3, s: 8, ap: 2, d: '2', kw: [] };
const D = o => Object.assign({ role: 'Vehicle', pts: 100, models: 1, base: 60, kw: ['VEHICLE'], m: 10, t: 9, sv: 3, w: 10,
                               ld: 7, oc: 3, weapons: [GUN, FIST], abilities: [] }, o);
const TANK = D({ id: 'mvt', name: 'Tank' }), BRUTE = D({ id: 'mvb', name: 'Brute', weapons: [FIST] });
const FOE = D({ id: 'mvf', name: 'Foe', m: 6 }), FAR = D({ id: 'mvg', name: 'Far Foe', m: 6 });

function game(mine, theirs, seed, rules) {
  FACTIONS.__mvA = mine; FACTIONS.__mvB = theirs;
  const army = (f, defs) => ({ name: f, faction: f, units: defs.map(d => ({ defId: d.id, name: d.name })) });
  const g = new Game({ size: 2000, rounds: 5, seed: seed || 7, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
                       armies: [army('__mvA', mine), army('__mvB', theirs)], armyRules: rules || false });
  AI.deployAll(g);
  g.areas = []; g._features = null; g.objectives = [];
  g.activePlayer = 0; g.phase = 'movement';
  g.units.forEach(u => { u.moveMode = null; u.advanceRoll = 0; u.arrivedThisTurn = false; });
  return g;
}
const unit = (g, name) => g.units.find(u => u.name === name);
function put(u, x, y) { u.x = x; u.y = y; u.z = 0; u.deployed = true; u.inReserve = false; u._pts = null; u._ptKey = null; u._spC = null; u._spF = null; }
// a wall across the way: dense, 1" thick, from y = 12 to y = 28 at x = 25
const wall = g => { g.areas = [{ x: 25, y: 20, w: 4, h: 18, rot: 0, features: [{ x: 25, y: 20, w: 1, h: 16, rot: 0, cat: 'dense' }] }]; g._features = null; };
const said = (g, what) => g.log.some(l => JSON.stringify(l).includes(what));

console.log('== the engine: a move may bend ==');
{
  const g = game([TANK], [FOE]);
  const t = unit(g, 'Tank'); put(t, 20, 20); put(unit(g, 'Foe'), 55, 40); wall(g);
  ok(/dense terrain is in the way/.test(g.tryMove(t, 29, 20, 'normal') || ''), 'straight through a wall is refused');
  ok(/too far/.test(g.tryMove(t, 29, 20, 'normal', { via: [{ x: 25, y: 9 }] }) || ''), 'round the end of it is 23.4" for a unit that moves 10": refused as too far');
  ok(/dense terrain is in the way/.test(g.tryMove(t, 29, 20, 'normal', { via: [{ x: 25, y: 22 }] }) || ''), 'a corner that is itself inside the wall does not help');
  ok(/off the battlefield/.test(g.tryMove(t, 29, 20, 'normal', { via: [{ x: 25, y: -3 }] }) || ''), 'nor does one off the table');
  put(t, 22, 14);
  const err = g.tryMove(t, 28, 14, 'normal', { via: [{ x: 25, y: 10.5 }] });
  ok(err === null && Math.abs(t.movedDist - 2 * Math.hypot(3, 3.5)) < 0.01, 'round the near end, 9.2" in all: allowed, and all 9.2" are counted', `${err} ${t.movedDist}`);
  ok(said(g, 'round a corner'), 'the log says it went round');
  const g2 = game([TANK], [FOE]);
  const t2 = unit(g2, 'Tank'); put(t2, 20, 20); put(unit(g2, 'Foe'), 24.5, 12);
  ok(/enemy unit is in the way/.test(g2.tryMove(t2, 29, 8, 'normal', { via: [{ x: 24.5, y: 12 }] }) || '') || typeof g2.tryMove(t2, 29, 8, 'normal', { via: [{ x: 24.5, y: 12 }] }) === 'string',
     'a path that bends through an enemy unit is refused');
  ok(g2.tryMove(t2, 20, 28, 'normal') === null, 'a plain straight move is what it always was');
}

console.log('== the engine: a rolled advance is an advance ==');
{
  const g = game([TANK], [FOE]);
  const t = unit(g, 'Tank'); put(t, 20, 20); put(unit(g, 'Foe'), 55, 40);
  g.rollAdvance(t); g.remainStationary(t);
  ok(t.moveMode === 'advance', 'a unit that rolled to advance and went nowhere has advanced');
  const g2 = game([TANK], [FOE]);
  const t2 = unit(g2, 'Tank'); g2.remainStationary(t2);
  ok(t2.moveMode === 'stationary', 'one that simply stayed has remained stationary');
  const g3 = game([TANK], [FOE]);
  const t3 = unit(g3, 'Tank'); put(t3, 20, 20); put(unit(g3, 'Foe'), 55, 40);
  g3.rollAdvance(t3);
  ok(typeof g3.tryMove(t3, 26, 20, 'normal') === 'string', 'having rolled to advance it cannot make a normal move instead');
  ok(g3.tryMove(t3, 26, 20, 'advance') === null && t3.moveMode === 'advance', 'it makes its advance move');
}

console.log('== the AI: what it does when its first choice is refused ==');
{
  // a fighter with nothing to shoot, a wall between it and the only enemy
  let moved = 0, bent = 0, stuck = 0, n = 0;
  for (const seed of [3, 5, 8, 13, 21, 34]) {
    const g = game([BRUTE], [FOE], seed);
    const b = unit(g, 'Brute'), f = unit(g, 'Foe');
    put(b, 20, 20); put(f, 38, 20); wall(g);
    g.aiStats = null;
    AI.playPhase(g, [0, 1]);
    n++;
    if (Math.hypot(b.x - 20, b.y - 20) > 2) moved++;
    if (g.aiStats && g.aiStats.bent) bent++;
    if (g.aiStats && g.aiStats.stuck) stuck++;
  }
  ok(moved === n && stuck === 0, 'with a wall between it and the enemy the unit still moves, every time', `${moved} of ${n} moved, ${stuck} left standing`);
  ok(bent >= 1, 'and at least once it goes round the end of the wall to do it', bent + ' of ' + n);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
