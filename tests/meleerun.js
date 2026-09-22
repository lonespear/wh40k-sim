
/* M6 — a melee weapon may target more than one engaged unit (04.02).
 *
 *   "Select one or more enemy units to be the targets of that weapon: each
 *    target must be engaged with the model that has that weapon. You cannot
 *    select more targets than that weapon's A characteristic."
 *
 * This was deferred for a long time because the rules never state how the
 * attacks divide. They do not state it because it is the attacker's choice —
 * and the target limit is the evidence: "no more targets than A" only
 * constrains anything if each target must get at least one attack out of a
 * pool of A. So the split is an input, defaulting to an even one.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map });
for (const f of ['data.js', 'engine.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const FACS = Object.keys(FACTIONS);
const M = (n, a, kw) => ({ n, type: 'M', rng: 0, a: String(a), sk: 3, s: 8, ap: 2, d: '1', kw: kw || [] });

function board() {
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, 3).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                       deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[2].id,
                       armies: [mk(FACS[0]), mk(FACS[1])] });
  g.units.forEach(u => { u.deployed = true; });
  g.activePlayer = 0; g.round = 2; g.phase = 'fight';
  return g;
}
const only = (g, keep) => g.units.forEach(u => { if (!keep.includes(u)) u.dead = true; });
/** put t in engagement range of u */
const engage = (u, t, dx) => { t.x = u.x + (dx || 0); t.y = u.y + u.radius + t.radius + 1; };

console.log('== 04.02 the target cap is the weapon\'s A characteristic ==');
{
  const g = board();
  const u = g.live(0)[0];
  only(g, [u]);
  ok(g.meleeTargetCap(u, M('Blade', 1)) === 1, 'A1 may point at one unit');
  ok(g.meleeTargetCap(u, M('Blade', 4)) === 4, 'A4 at four', g.meleeTargetCap(u, M('Blade', 4)));
  // a random A has to be capped before it is rolled, so use the average
  ok(g.meleeTargetCap(u, M('Blade', 'D6')) === 3, 'a D6 weapon caps at its average, 3',
     g.meleeTargetCap(u, M('Blade', 'D6')));
  ok(g.meleeTargetCap(u, M('Blade', 'D3')) === 2, 'and D3 at 2', g.meleeTargetCap(u, M('Blade', 'D3')));
}

console.log('\n== the split ==');
{
  ok(JSON.stringify(Game.splitAttacks(6, 2)) === '[3,3]', '6 attacks over 2 targets is 3/3');
  ok(JSON.stringify(Game.splitAttacks(7, 2)) === '[4,3]', '7 over 2 is 4/3 — the remainder goes first');
  ok(JSON.stringify(Game.splitAttacks(5, 3)) === '[2,2,1]', '5 over 3 is 2/2/1');
  ok(JSON.stringify(Game.splitAttacks(2, 3)) === '[1,1,0]',
     'and with fewer attacks than targets, someone gets none');
}

console.log('\n== resolving against two engaged units ==');
{
  const g = board();
  const u = g.live(0)[0], a = g.live(1)[0], b = g.live(1)[1];
  only(g, [u, a, b]);
  u.x = 30; u.y = 20;
  engage(u, a, -1); engage(u, b, 1);
  u.def = Object.assign({}, u.def, { weapons: [M('Great blade', 6)] });

  ok(g.engagedWith(u).length === 2, 'the unit is engaged with both', g.engagedWith(u).length);
  const reps = g.resolveMelee(u, [a, b], null);
  ok(reps.length === 2, 'one report per target', reps.length);
  ok(reps[0].target !== reps[1].target, 'and they are different targets');

  const dice = reps.map(r => r.blocks[0].steps[0].dice.length);
  const total = dice.reduce((s, n) => s + n, 0);
  ok(dice.every(n => n > 0), 'each target was actually attacked', JSON.stringify(dice));
  ok(Math.abs(dice[0] - dice[1]) <= 1, 'the attacks divided evenly', JSON.stringify(dice));
  const solo = g.attackCount(u, u.def.weapons[0], a).total;
  ok(Math.abs(total - solo) <= 2,
     'and the total is the weapon\'s own attacks, not doubled per target',
     `${total} split vs ~${solo} single-target`);
}

console.log('\n== only engaged units may be targeted (04.02) ==');
{
  const g = board();
  const u = g.live(0)[0], a = g.live(1)[0], far = g.live(1)[1];
  only(g, [u, a, far]);
  u.x = 30; u.y = 20;
  engage(u, a, 0);
  far.x = 55; far.y = 40;
  u.def = Object.assign({}, u.def, { weapons: [M('Great blade', 6)] });
  const reps = g.resolveMelee(u, [a, far], null);
  ok(reps.length === 1, 'the unengaged unit is dropped', reps.length);
  ok(reps[0].target === a.name, 'and the engaged one is struck', reps[0].target);
}

console.log('\n== the cap is enforced when resolving ==');
{
  const g = board();
  const u = g.live(0)[0], a = g.live(1)[0], b = g.live(1)[1];
  only(g, [u, a, b]);
  u.x = 30; u.y = 20;
  engage(u, a, -1); engage(u, b, 1);
  u.def = Object.assign({}, u.def, { weapons: [M('Knife', 1)] });   // A1 -> one target
  const reps = g.resolveMelee(u, [a, b], null);
  ok(reps.length === 1, 'an A1 weapon strikes one unit even if two are selected', reps.length);
}

console.log('\n== 24.06 [CLEAVE] is lost when the weapon splits ==');
{
  const g = board();
  const u = g.live(0)[0], a = g.live(1)[0], b = g.live(1)[1];
  only(g, [u, a, b]);
  u.x = 30; u.y = 20;
  engage(u, a, -1); engage(u, b, 1);
  const cleave = M('Reaper', 4, ['Cleave 1']);
  u.def = Object.assign({}, u.def, { weapons: [cleave] });
  // Cleave adds dice per five models in the target, so the target needs bulk
  // for the test to mean anything
  a.models = 10;

  u._meleeTargets = 1;
  const single = g.attackCount(u, cleave, a).total;
  u._meleeTargets = 2;
  const split = g.attackCount(u, cleave, a).total;
  u._meleeTargets = 0;
  ok(single > split, 'a weapon split across targets loses its [Cleave] dice (24.06)',
     `${single} single-target vs ${split} split, against ${a.models} models`);
  ok(split === 4, 'the split total is just the weapon\'s own attacks', split);
}

console.log('\n== 04.01 still holds: one profile plus [Extra Attacks] ==');
{
  const g = board();
  const u = g.live(0)[0], a = g.live(1)[0];
  only(g, [u, a]);
  u.x = 30; u.y = 20; engage(u, a, 0);
  const sword = M('Sword', 4), axe = M('Axe', 2), claw = M('Claw', 1, ['Extra Attacks']);
  u.def = Object.assign({}, u.def, { weapons: [sword, axe, claw] });
  const load = g.meleeLoadout(u, axe);
  ok(load.includes(axe) && !load.includes(sword), 'the chosen profile is used, not the other');
  ok(load.includes(claw), 'and [Extra Attacks] comes along with it (24.11)');
  const reps = g.resolveMelee(u, [a], axe);
  ok(reps.length === 2, 'each weapon resolves its own attacks', reps.length);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
