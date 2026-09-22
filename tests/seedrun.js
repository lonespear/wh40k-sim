/* Seeded, reproducible games — the prerequisite for any training harness, and a
 * sharper test of save/load than "does it not throw".
 *
 * Two claims:
 *   1. same seed  -> byte-identical game; different seed -> a different one
 *   2. a seeded game survives serialise/deserialise and replays the same
 *
 * (2) is the demanding one. It failed three times while being written, and each
 * failure was a different piece of state that serialise() quietly dropped —
 * most seriously the objective-to-terrain-area mapping, which sent every
 * objective on the board to areas[0] on resume and broke 14.02 level of control
 * for every mission. None of that was visible as an exception; the game just
 * played differently afterwards. Replay equality is what makes it visible.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const FACS = Object.keys(FACTIONS);
const mk = f => ({ name: f, faction: f,
                   units: FACTIONS[f].slice(0, 5).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
const build = (seed, s = 0) => new Game({
  size: 2000, rounds: 5, seed,
  missionId: MISSIONS[s % MISSIONS.length].id,
  deployId: DEPLOYMENTS[s % DEPLOYMENTS.length].id,
  layoutId: TERRAIN_LAYOUTS[s % TERRAIN_LAYOUTS.length].id,
  armies: [mk(FACS[0]), mk(FACS[1])] });
// a fingerprint that would move if anything about the game did
const print = g => JSON.stringify({
  vp: g.vp, cp: g.cp, round: g.round, log: g.log.length,
  alive: g.units.filter(u => !u.dead).length,
  pos: g.units.filter(u => !u.merged).map(u => [+u.x.toFixed(4), +u.y.toFixed(4), u.models]),
  held: g.objectives.map(o => o.held) });
const playOut = g => { AI.deployAll(g); AI.playGame(g, { sides: [0, 1] }); return g; };

console.log('== the same seed replays exactly ==');
{
  const a = print(playOut(build(42)));
  const b = print(playOut(build(42)));
  ok(a === b, 'seed 42 twice gives an identical game');
  const c = print(playOut(build(43)));
  ok(a !== c, 'seed 43 gives a different one — the stream is not frozen');
}

console.log('== every seed is deterministic, not just one lucky one ==');
{
  let same = 0;
  for (let s = 1; s <= 5; s++) if (print(playOut(build(s, s))) === print(playOut(build(s, s)))) same++;
  ok(same === 5, 'five different seeds each replay exactly', same + '/5');
}

console.log('== an unseeded game still varies ==');
{
  // the default must stay Math.random, or existing behaviour silently changes
  const a = print(playOut(build(undefined)));
  const b = print(playOut(build(undefined)));
  ok(a !== b, 'no seed means no determinism, as before');
}

console.log('== streams are per-game, not global ==');
{
  /* The reason this is per-instance: a training harness runs many games in one
     process. If they shared a stream, interleaving their draws would make each
     individual game irreproducible even though the process was deterministic. */
  const solo = print(playOut(build(99)));
  const a = build(99), b = build(7);
  AI.deployAll(a); AI.deployAll(b);
  AI.playGame(b, { sides: [0, 1] });          // a whole game in between
  AI.playGame(a, { sides: [0, 1] });
  ok(print(a) === solo, 'a game is unaffected by another game running alongside it');
}

console.log('== a seeded game survives save and resume ==');
{
  const straight = print(playOut(build(7)));
  const mid = build(7); AI.deployAll(mid);
  const resumed = Game.deserialise(mid.serialise());
  AI.playGame(resumed, { sides: [0, 1] });
  ok(print(resumed) === straight, 'resumed after deployment, replays identically');

  // the specific things that were dropped, asserted by name so a regression says why
  const g = build(7); AI.deployAll(g);
  const h = Game.deserialise(g.serialise());
  ok(h.objectives.map(o => o.area.id).join(',') === g.objectives.map(o => o.area.id).join(','),
     'every objective keeps its terrain area (not all remapped to areas[0])',
     h.objectives.map(o => o.area.id).join(','));
  ok(h.rand.getState() === g.rand.getState(), 'the RNG stream position survives');
  ok(JSON.stringify(h.secDeck.map(d => d.length)) === JSON.stringify(g.secDeck.map(d => d.length)),
     'the secondary deck survives, rather than being reshuffled full');
  ok(JSON.stringify(h.killsThisTurn) === JSON.stringify(g.killsThisTurn), 'kill counts survive');
  ok(JSON.stringify(h.primaryScoredThisTurn) === JSON.stringify(g.primaryScoredThisTurn),
     'the per-turn primary cap survives');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
