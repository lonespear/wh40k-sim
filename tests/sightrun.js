/* Sight between models: Game.SIGHT = 'models' (06.01, 04.02, 13.10), default 'centre'.
 *
 * The engine's hasLos draws one line, unit centre to unit centre. The rules draw lines between
 * MODELS and ask for only one clear one, and let only the models that can see fire. The switch
 * is off by default so that no recorded game or measured number moves; this suite checks the
 * geometry of the switched-on rule on a hand-built table where every answer can be worked out
 * on paper, and that switching it on and off again leaves the default rule exactly as it was.
 *
 * What it does to WIN RATES is not a unit test's question: docs/GLIDEPATH.md, 2027-01-01.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };
const near = (a, b) => Math.abs(a - b) < 1e-9;
const under = (mode, fn) => { const was = Game.SIGHT; Game.SIGHT = mode; try { return fn(); } finally { Game.SIGHT = was; } };

const GUN = { n: 'Test gun', type: 'R', rng: 60, a: '1', sk: 3, s: 4, ap: 0, d: '1', kw: [], bearers: 'all' };
const D = o => Object.assign({ id: 'z', name: 'Z', role: 'Infantry', pts: 0, models: 1, base: 32,
  kw: ['VEHICLE'], m: 6, t: 4, sv: 3, w: 3, ld: 7, oc: 1, weapons: [GUN], abilities: [] }, o);

/* A table with three pieces of terrain and nothing else:
     WOOD   an obscuring area with no dense feature, x 26..34, y 18..26
     RUIN   an area with one dense wall across its middle, x 5..15, y 33..39, wall at y 36
     COPSE  a small area with a dense corner post, x 47..53, y 5..11, for Hidden            */
function table(defs) {
  FACTIONS.__sight = defs;
  const mine = { name: 'S', faction: '__sight', units: defs.map(d => ({ defId: d.id, name: d.name })) };
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id,
                       layoutId: TERRAIN_LAYOUTS[0].id, armies: [mine, mine] });
  g.areas = [
    { x: 30, y: 22, w: 8,  h: 8, rot: 0, features: [{ x: 30, y: 22, w: 2, h: 0.5, rot: 0, cat: 'light' }] },
    { x: 10, y: 36, w: 10, h: 6, rot: 0, features: [{ x: 10, y: 36, w: 8, h: 0.8, rot: 0, cat: 'dense' }] },
    { x: 50, y: 8,  w: 6,  h: 6, rot: 0, features: [{ x: 52.5, y: 5.5, w: 0.8, h: 0.8, rot: 0, cat: 'dense' }] },
  ];
  g._features = null;
  g.objectives = [];
  g.units.forEach(u => { u.deployed = true; u.x = 58; u.y = 42; u.shot = true; });   // out of the way, and never Hidden
  return g;
}
/* Put a unit down with its footprint given outright (half-width along x, half-depth along y). */
const put = (u, x, y, hw, hh) => { u.x = x; u.y = y; u.radius = null; u.hw = hw; u.hh = hh; u.facing = 0; u._pts = null; u._ptKey = null; };
const unit = (g, name, owner) => g.units.find(u => u.name === name && u.owner === owner);

console.log('== the switch exists and is off ==');
ok(Game.SIGHT === 'centre', "Game.SIGHT defaults to 'centre'", Game.SIGHT);

console.log('\n== a squad with four of its ten models past the corner of a wood ==');
{
  const g = table([D({ id: 'sq', name: 'Squad', models: 10, kw: ['VEHICLE'] }), D({ id: 'tg', name: 'Target' })]);
  const sq = unit(g, 'Squad', 0), tg = unit(g, 'Target', 1);
  /* One file of ten models down the line x = 16, from y = 15.56 to y = 28.44, centred level with
     the wood. The target stands beyond the wood at (44, 31). The line from (16, y) to it reaches
     the wood's near edge (x = 26) at height 0.643·y + 11.07, and the wood's top is y = 26: so the
     centre (y = 22 -> 25.2) and the six lowest models are behind it, and the four highest models
     (y = 24.15, 25.58, 27.01, 28.44 -> 26.6, 27.5, 28.4, 29.4) see past the corner. */
  put(sq, 16, 22, 1, 7);
  put(tg, 44, 31, 0.01, 0.01);
  const ys = g.modelPoints(sq).map(p => +p.y.toFixed(2));
  ok(ys.length === 10 && ys[0] === 15.56 && ys[9] === 28.44 && g.modelPoints(sq).every(p => near(p.x, 16)),
     'the squad is one file of ten from y 15.56 to 28.44', ys.join(' '));
  ok(!under('centre', () => g.hasLos(sq, tg)), 'centre ray: the squad cannot see the target');
  ok(under('models', () => g.hasLos(sq, tg)), 'model to model: it can');
  ok(under('models', () => g.hasLos(tg, sq)), 'and the target can see it back');
  ok(near(under('models', () => g.sightShare(sq, tg, true)), 0.4), 'four of its ten models have a line (04.02)',
     under('models', () => g.sightShare(sq, tg, true)));
  ok(under('models', () => g.sightShare(tg, sq, true)) === 1, 'a single model that can see is all of its unit');
  ok(under('centre', () => g.sightShare(sq, tg, true)) === 0 && under('centre', () => g.sightShare(tg, sq)) === 0,
     'under the centre ray the share is all or nothing, and here nothing');

  const w = sq.def.weapons[0];
  ok(g.attackCount(sq, w, tg).total === 10, 'attackCount without a share is all ten bearers');
  ok(g.attackCount(sq, w, tg, 0.4).total === 4 && g.attackCount(sq, w, tg, 0.4).bearers === 4, 'with a share of 0.4 it is four');
  ok(g.attackCount(sq, w, tg, 0.04).total === 1, 'a unit that can see at all fires at least one model');
  ok(g.attackCount(sq, w, tg, 0).total === 10 && g.attackCount(sq, w, tg, 1).total === 10, 'a share of 0 or 1 changes nothing');

  sq.shot = false; g.phase = 'shooting'; g.active = 0;
  const rep = under('models', () => g.resolveAttacks(sq, tg, [w], false));
  const notes = (rep.blocks[0] && rep.blocks[0].note || []).join(' | ');
  ok(/^4 models/.test(notes) && /40% of the unit's models can see/.test(notes), 'a real volley fires four models and says why', notes);
  const rep2 = under('centre', () => g.resolveAttacks(sq, tg, [w], false));
  ok(/^10 models/.test((rep2.blocks[0].note || []).join(' | ')), 'the same volley under the centre ray fires all ten (the engine does not re-check sight here)');
}

console.log('\n== squarely behind the wood: unseen under both rules ==');
{
  const g = table([D({ id: 'sq', name: 'Squad', models: 10 }), D({ id: 'tg', name: 'Target' })]);
  const sq = unit(g, 'Squad', 0), tg = unit(g, 'Target', 1);
  put(sq, 16, 22, 1, 2); put(tg, 44, 22, 0.5, 0.5);
  ok(!under('centre', () => g.hasLos(sq, tg)) && !under('models', () => g.hasLos(sq, tg)),
     'every line between them crosses the wood (13.10)');
  ok(under('models', () => g.sightShare(sq, tg, true)) === 0, 'and no model has a line');
}

console.log('\n== 13.10 exempts an area a model stands in, model by model ==');
{
  const g = table([D({ id: 'sq', name: 'Squad', models: 4 }), D({ id: 'tg', name: 'Target' })]);
  const sq = unit(g, 'Squad', 0), tg = unit(g, 'Target', 1);
  /* A rank of four along x at y = 22: x = 22.24, 24.08, 25.92, 27.76. Only the last is inside the
     wood (x 26..34). The target is straight through the wood on the far side. */
  put(sq, 25, 22, 3, 0.5); put(tg, 44, 22, 0.01, 0.01);
  const xs = g.modelPoints(sq).map(p => +p.x.toFixed(2));
  ok(xs.join(' ') === '22.24 24.08 25.92 27.76', 'the rank stands half in, half out', xs.join(' '));
  ok(!under('centre', () => g.hasLos(sq, tg)), 'centre ray: the unit centre is outside the wood, so it sees nothing');
  ok(under('models', () => g.hasLos(sq, tg)), 'model to model: the model in the wood sees out of it');
  ok(near(under('models', () => g.sightShare(sq, tg, true)), 0.25), 'one model of four', under('models', () => g.sightShare(sq, tg, true)));
}

console.log('\n== one large model is seen by any part of it (06.01) ==');
{
  const g = table([D({ id: 'kn', name: 'Knight', base: 170 }), D({ id: 'tg', name: 'Target' })]);
  const kn = unit(g, 'Knight', 0), tg = unit(g, 'Target', 1);
  /* Centre at (16, 22) is behind the wood from (44, 31), as the squad's centre was. Its footprint
     reaches y = 25, and from (16, 25) the line clears the corner at height 27.1. */
  put(kn, 16, 22, 3, 3); put(tg, 44, 31, 0.01, 0.01);
  ok(!under('centre', () => g.hasLos(kn, tg)) && !under('centre', () => g.hasLos(tg, kn)), 'centre ray: hidden, and blind');
  ok(under('models', () => g.hasLos(tg, kn)), 'model to model: the target can see the part that sticks out');
  ok(under('models', () => g.hasLos(kn, tg)) && under('models', () => g.sightShare(kn, tg, true)) === 1, 'and the Knight sees it, with all of its guns');
  put(kn, 16, 22, 0.5, 0.5);
  ok(!under('models', () => g.hasLos(tg, kn)), 'a small model on the same spot is still hidden');
}

console.log('\n== 13.11 Solid and 13.09 Hidden are unchanged ==');
{
  const g = table([D({ id: 'a', name: 'A', models: 5 }), D({ id: 'b', name: 'B', models: 5 }),
                   D({ id: 'inf', name: 'Inf', models: 5, kw: ['INFANTRY'] }), D({ id: 'obs', name: 'Obs' })]);
  const a = unit(g, 'A', 0), b = unit(g, 'B', 1), inf = unit(g, 'Inf', 0), obs = unit(g, 'Obs', 1);
  // both inside the ruin's area, the dense wall (x 6..14, y 36) between them
  put(a, 10, 34.2, 1.5, 0.5); put(b, 10, 37.8, 1.5, 0.5);
  ok(!under('centre', () => g.hasLos(a, b)) && !under('models', () => g.hasLos(a, b)),
     'a dense wall between two units in the same area blocks every line (13.11)');
  put(b, 19, 37.8, 0.5, 0.5);
  ok(under('models', () => g.hasLos(a, b)), 'past the end of the wall they see each other');

  // infantry wholly inside an area with a dense feature, not having shot: visible only within 15"
  put(inf, 50, 8, 1, 1); inf.shot = false; inf.shotTurn = null;
  ok(g.isHidden(inf), 'the infantry in the copse are Hidden');
  put(obs, 50, 30, 0.5, 0.5);
  ok(!under('centre', () => g.hasLos(obs, inf)) && !under('models', () => g.hasLos(obs, inf)), 'beyond 15" nobody sees them, under either rule', g.gap(obs, inf).toFixed(1) + '"');
  ok(under('models', () => g.sightShare(obs, inf, true)) === 0, 'and the share is 0');
  put(obs, 50, 19, 0.5, 0.5);
  ok(under('centre', () => g.hasLos(obs, inf)) && under('models', () => g.hasLos(obs, inf)), 'inside 15" both rules see them', g.gap(obs, inf).toFixed(1) + '"');
}

console.log('\n== on a real board: symmetric, and it sees more than the centre ray ==');
{
  const defs = [D({ id: 'g1', name: 'Gunline', models: 10, kw: ['INFANTRY'], base: 32 }), D({ id: 'g2', name: 'Tank', models: 1, base: 120 }),
                D({ id: 'g3', name: 'Mob', models: 20, kw: ['INFANTRY'], base: 32 }), D({ id: 'g4', name: 'Walker', models: 1, base: 90 })];
  FACTIONS.__sight2 = defs;
  const army = { name: 'R', faction: '__sight2', units: [0, 1, 2, 3, 0, 1, 2, 3].map(i => ({ defId: defs[i].id, name: defs[i].name })) };
  let pairs = 0, centre = 0, models = 0, lost = 0, asym = 0;
  for (let s = 0; s < 6; s++) {
    const g = new Game({ size: 2000, rounds: 5, seed: 4100 + s, missionId: MISSIONS[s % MISSIONS.length].id,
                         deployId: DEPLOYMENTS[s % DEPLOYMENTS.length].id, layoutId: TERRAIN_LAYOUTS[s % TERRAIN_LAYOUTS.length].id,
                         armies: [JSON.parse(JSON.stringify(army)), JSON.parse(JSON.stringify(army))] });
    AI.deployAll(g);
    for (let k = 0; k < 6 && !g.gameOver; k++) AI.playPhase(g, [0, 1]);
    const live = g.units.filter(u => !u.dead && u.deployed);
    for (const a of live) for (const b of live) {
      if (a.owner === b.owner) continue;
      pairs++;
      const c = under('centre', () => g.hasLos(a, b)), m = under('models', () => g.hasLos(a, b));
      if (c) centre++; if (m) models++; if (c && !m) lost++;
      if (under('models', () => g.sightCount(a, b, false) > 0) !== under('models', () => g.sightCount(b, a, false) > 0)) asym++;
    }
  }
  ok(pairs > 300, 'enough pairs to mean something', pairs);
  ok(asym === 0, 'a sight line is the same line from both ends', asym + ' asymmetric');
  ok(models > centre, 'model to model connects more pairs than the centre ray', `${models} v ${centre} of ${pairs}`);
  ok(lost <= pairs * 0.02, 'and loses almost none the centre ray had', lost + ' lost');
}

console.log('\n== games: the new rule is repeatable, and leaves the default rule as it found it ==');
{
  const defs = FACTIONS.__sight2;
  const army = { name: 'R', faction: '__sight2', units: [0, 1, 2, 3, 0, 1].map(i => ({ defId: defs[i].id, name: defs[i].name })) };
  const play = (mode, seed) => under(mode, () => {
    const g = new Game({ size: 2000, rounds: 3, seed, missionId: MISSIONS[1 % MISSIONS.length].id, deployId: DEPLOYMENTS[0].id,
                         layoutId: TERRAIN_LAYOUTS[2 % TERRAIN_LAYOUTS.length].id,
                         armies: [JSON.parse(JSON.stringify(army)), JSON.parse(JSON.stringify(army))] });
    AI.deployAll(g); AI.playGame(g, { sides: [0, 1] });
    return JSON.stringify([g.vp, g.units.map(u => [u.dead ? 1 : 0, u.models, +u.x.toFixed(3), +u.y.toFixed(3)])]);
  });
  const c1 = play('centre', 77), m1 = play('models', 77), m2 = play('models', 77), c2 = play('centre', 77);
  ok(m1 === m2, 'the same seed under the new rule plays the same game');
  ok(c1 === c2, 'a centre-ray game is the same before and after a model-to-model game ran');
  ok(c1 !== m1, 'and the two rules really do play different games');
  ok(Game.SIGHT === 'centre', 'the switch is back off');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
