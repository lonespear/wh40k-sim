/* A battle stepped a phase at a time is the same battle.
 *
 * The game screen's "AI phase" button plays one phase through AI.playPhase and
 * stops, so a game can be watched move by move. That is only worth having if
 * the game being watched is the one tools/matchup.js and tools/rank_lists.js
 * measure -- the same decisions, in the same order, off the same dice. If
 * stepping took a different path through the policy, the table would be
 * showing a game the numbers never counted.
 *
 * So: the same seed, played once by AI.playGame in one call and once by
 * AI.playPhase in a loop with arbitrary work in between (a redraw reads the
 * board; it must not disturb it), has to end in the same place -- score,
 * round, every unit's position, wounds and fate, and the generator's state.
 * The last one is the strict part: two games can agree on a score by accident,
 * but not on how many dice were rolled.
 */
const fs = require('fs'), vm = require('vm');
const SEED = require('./_seed.js');
const ROOT = require('path').resolve(__dirname, '..');

const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const FACS = Object.keys(FACTIONS);
function army(f, pts, rnd) {
  const pool = FACTIONS[f], u = []; let t = 0;
  while (t < pts && u.length < 12) {
    const x = pool[Math.floor(rnd() * pool.length)];
    if (t + x.pts > pts) break;
    u.push({ defId: x.id, name: x.name + ' ' + (u.length + 1) }); t += x.pts;
  }
  if (!u.length) u.push({ defId: pool[0].id, name: pool[0].name });
  return { name: f, faction: f, units: u };
}
function makeGame(i) {
  const rnd = SEED.rng(i);                       // the armies are part of the game, so they are seeded too
  const fa = FACS[i % FACS.length], fb = FACS[(i * 3 + 1) % FACS.length];
  return new Game({
    size: 2000, rounds: 5, seed: SEED.seedFor(i),
    missionId: MISSIONS[i % MISSIONS.length].id,
    deployId: DEPLOYMENTS[i % DEPLOYMENTS.length].id,
    layoutId: TERRAIN_LAYOUTS[i % TERRAIN_LAYOUTS.length].id,
    armies: [army(fa, 1500, rnd), army(fb, 1500, rnd)]
  });
}
/* Everything a spectator could tell two endings apart by, and one thing they could not. */
const endState = g => JSON.stringify({
  over: g.gameOver, round: g.round, vp: g.vp, cp: g.cp,
  units: g.units.map(u => [u.uid, u.dead ? 1 : 0, u.deployed ? 1 : 0, u.models, +u.x.toFixed(4), +u.y.toFixed(4), u.z || 0]),
  held: g.objectives.map(o => o.held),
  rng: (g.rand && g.rand.getState) ? g.rand.getState() : null,
});
/* What a redraw does between phases: reads the board. Derived model positions are memoised on
   the unit, sight is asked of pairs, decks are cached on areas -- all of it has to be free. */
function look(g) {
  for (const u of g.units) if (!u.dead && u.deployed) g.modelPoints(u);
  for (const a of g.areas) g.decksOf(a);
  const live = g.units.filter(u => !u.dead && u.deployed);
  for (const u of live.slice(0, 4)) for (const t of live) if (t.owner !== u.owner) g.hasLos(u, t);
}

console.log('== a game stepped by AI.playPhase ends where AI.playGame ends ==');
let phases = 0;
for (const i of [1, 2, 3, 4, 5, 6]) {
  const a = makeGame(i); AI.deployAll(a); AI.playGame(a, { sides: [0, 1] });
  const b = makeGame(i); AI.deployAll(b);
  let steps = 0;
  while (!b.gameOver && steps++ < 600) { look(b); AI.playPhase(b, [0, 1]); phases++; }
  ok(a.gameOver && b.gameOver, `game ${i}: both finish`, `${a.vp.join('-')} in one call, ${b.vp.join('-')} stepped over ${steps} phases`);
  ok(endState(a) === endState(b), `game ${i}: same score, same board, same dice`);
}
ok(phases > 100, 'the stepped games really were stepped', `${phases} phases`);

console.log('\n== a phase played by the AI can be taken back ==');
{
  const g = makeGame(7); AI.deployAll(g);
  AI.playPhase(g, [0, 1]);                       // command
  const before = JSON.stringify(g.units.map(u => [u.uid, +u.x.toFixed(4), +u.y.toFixed(4), u.models, u.dead ? 1 : 0]));
  const was = [g.phase, g.round, g.activePlayer].join('/');
  g.snapshot();                                  // what the button does first
  AI.playPhase(g, [0, 1]);                       // movement: things move
  const moved = JSON.stringify(g.units.map(u => [u.uid, +u.x.toFixed(4), +u.y.toFixed(4), u.models, u.dead ? 1 : 0])) !== before;
  ok(moved, 'the AI moved something in its Movement phase');
  ok(g.undo() === true, 'undo is accepted');
  ok([g.phase, g.round, g.activePlayer].join('/') === was, 'undo returns to the phase the button was pressed in', was);
  ok(JSON.stringify(g.units.map(u => [u.uid, +u.x.toFixed(4), +u.y.toFixed(4), u.models, u.dead ? 1 : 0])) === before,
     'and puts every unit back where it stood');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
