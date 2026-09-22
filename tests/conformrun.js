
/* Findings from the verification pass over the items marked DONE in
 * docs/ENGINE_DELTA_11E.md — each was implemented but never checked against
 * data/rules_core.json, and three of them were wrong.
 *
 *   24.16 [HEAVY]        +1 to hit needs "moved no more than 3"", not "stood still"
 *   24.23 [LETHAL HITS]  auto-wounding is a CHOICE, and taking it always kills
 *                        the [DEVASTATING WOUNDS] interaction
 *   12.04 fight          eligible if engaged NOW, or engaged at the start of the
 *                        step, or it charged this turn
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
function board(layout) {
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, 4).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                       deployId: DEPLOYMENTS[0].id,
                       layoutId: TERRAIN_LAYOUTS[layout == null ? 2 : layout].id,
                       armies: [mk(FACS[0]), mk(FACS[1])] });
  let n0 = 0, n1 = 0;
  g.units.forEach(u => {
    u.deployed = true;
    if (u.owner === 0) { u.x = 5 + (n0++) * 11; u.y = 5; } else { u.x = 5 + (n1++) * 11; u.y = 39; }
  });
  g.activePlayer = 0; g.round = 2;
  return g;
}
const park = (g, keep) => g.units.forEach(u => { if (!keep.includes(u)) { u.x = 56; u.y = 20; } });

console.log('== 24.16 [HEAVY]: bracing means moving 3" or less, not standing still ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 10; u.y = 10; t.x = 10; t.y = 26;
  g.phase = 'movement';

  // a Heavy weapon on a unit that shuffled 2"
  // [Ignores Cover] so the cover modifier cannot cancel the one under test —
  // hit modifiers are clamped to +/-1, so -1 for cover would hide a +1 for Heavy
  const heavy = { n: 'Test heavy', type: 'R', rng: 48, a: '1', sk: 4, s: 5, ap: 1, d: '1',
                  kw: ['Heavy', 'Ignores Cover'] };
  u.def = Object.assign({}, u.def, { weapons: [heavy] });

  ok(g.tryMove(u, 12, 10, 'normal') === null, 'the unit makes a 2" move');
  ok(u.movedDist <= 3 && u.movedDist > 0, 'and the distance is recorded', u.movedDist.toFixed(2));
  ok(u.moveMode === 'normal', 'it did NOT Remain Stationary — the old condition');

  // resolve and read the note the engine writes about the hit modifier
  g.phase = 'shooting';
  const rep = g.resolveAttacks(u, t, [heavy], false);
  const label = rep.blocks[0].steps.map(s => s.label).join(' | ');
  ok(/Hit roll — 3\+/.test(label),
     'a 4+ weapon hits on 3+ after the [HEAVY] bonus', label);
}
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 10; u.y = 10; t.x = 10; t.y = 26;
  g.phase = 'movement';
  // [Ignores Cover] so the cover modifier cannot cancel the one under test —
  // hit modifiers are clamped to +/-1, so -1 for cover would hide a +1 for Heavy
  const heavy = { n: 'Test heavy', type: 'R', rng: 48, a: '1', sk: 4, s: 5, ap: 1, d: '1',
                  kw: ['Heavy', 'Ignores Cover'] };
  u.def = Object.assign({}, u.def, { weapons: [heavy] });
  // far enough to lose the brace, but within this unit's M — asking for more
  // than M is simply refused, and then it would not have moved at all
  const far = Math.min(u.def.m, 6);
  ok(far > 3, 'the test unit can move more than 3"', `M${u.def.m}`);
  ok(g.tryMove(u, 10 + far, 10, 'normal') === null, `it moves ${far}"`);
  ok(u.movedDist > 3, 'and that is recorded as more than 3"', u.movedDist.toFixed(2));
  g.phase = 'shooting';
  const rep = g.resolveAttacks(u, t, [heavy], false);
  const label = rep.blocks[0].steps.map(s => s.label).join(' | ');
  ok(/Hit roll — 4\+/.test(label), 'moving more than 3" loses the bonus', label);
}

console.log('\n== 24.23 [LETHAL HITS] is declined when the weapon also has [DEVASTATING WOUNDS] ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 10; u.y = 10; t.x = 10; t.y = 20;
  g.phase = 'shooting'; u.moveMode = 'stationary';

  const both = { n: 'Lethal+Dev', type: 'R', rng: 48, a: '20', sk: 3, s: 4, ap: 1, d: '1',
                 kw: ['Lethal Hits', 'Devastating Wounds'] };
  const lethalOnly = { n: 'Lethal only', type: 'R', rng: 48, a: '20', sk: 3, s: 4, ap: 1, d: '1',
                       kw: ['Lethal Hits'] };
  u.def = Object.assign({}, u.def, { weapons: [both, lethalOnly] });

  const r1 = g.resolveAttacks(u, t, [both], false);
  const n1 = r1.blocks[0].note.join(' ');
  ok(/declined/i.test(n1), 'with both keywords, the auto-wound is declined', n1);

  const g2 = board();
  const u2 = g2.live(0)[0], t2 = g2.live(1)[0];
  park(g2, [u2, t2]);
  u2.x = 10; u2.y = 10; t2.x = 10; t2.y = 20;
  g2.phase = 'shooting'; u2.moveMode = 'stationary';
  u2.def = Object.assign({}, u2.def, { weapons: [lethalOnly] });
  const r2 = g2.resolveAttacks(u2, t2, [lethalOnly], false);
  const n2 = r2.blocks[0].note.join(' ');
  ok(/auto-wound/i.test(n2), 'with Lethal Hits alone, it still auto-wounds', n2);
}

console.log('\n== 12.04 fight eligibility ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 10; u.y = 10;
  t.x = 10; t.y = 10 + u.radius + t.radius + 1;      // engaged (gap 1" < 2")
  g.phase = 'fight'; g.fightOrder();
  ok(g.isEngaged(u), 'the two units are engaged', g.gap(u, t).toFixed(2));
  ok(u.engagedAtFightStart === true, 'engagement is stamped at the start of the step');
  ok(g.canFight(u), 'it may fight');

  // its only engager is destroyed before it swings
  t.dead = true;
  ok(!g.isEngaged(u), 'it is no longer engaged');
  ok(g.canFight(u), 'but it was engaged at the start of the step, so it still fights');
}
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 10; u.y = 10; t.x = 40; t.y = 40;            // nowhere near
  g.phase = 'fight'; g.fightOrder();
  ok(!g.canFight(u), 'a unit that is not engaged and did not charge cannot fight');
  u.charged = true;
  ok(g.canFight(u), 'a unit that made a charge move this turn is eligible (12.04)');
}
{
  const g = board();
  const u = g.live(0)[0];
  park(g, [u]);
  g.phase = 'fight'; g.fightOrder();
  u.fought = true; u.charged = true;
  ok(!g.canFight(u), 'and a unit that has already fought is not eligible again');
}

console.log('\n== per-turn state is cleared ==');
{
  const g = board();
  const u = g.live(0)[0];
  u.movedDist = 9; u.engagedAtFightStart = true;
  g.activePlayer = 0;
  g.startTurn();
  ok(!u.movedDist, 'movedDist resets at the start of the turn', u.movedDist);
  ok(!u.engagedAtFightStart, 'and so does the fight-eligibility stamp');
}

console.log('\n== 14.02: only the models WITHIN the area contribute OC ==');
{
  const g = board();
  // a single-model unit is a degenerate case here: its one point sits at the
  // centre, so it is either wholly in or wholly out by construction
  const u = g.live(0).concat(g.live(1)).find(x => x.models > 3) || g.live(0)[0];
  park(g, [u]);
  const o = g.objectives[0], a = o.area;
  const poly = g.areaPoly(a);
  const xs = poly.map(p => p.x), ys = poly.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;

  u.radius = Math.min(x1 - x0, y1 - y0) / 4;     // comfortably smaller than the area
  ok(u.models > 1, 'the test unit has several models', u.models);
  const fullOC = g.unitOC(u);
  ok(fullOC > 0, 'and some objective control', fullOC);

  // wholly inside
  u.x = cx; u.y = cy;
  ok(g.modelsInArea(u, a) === u.models, 'every model counts when the unit is inside',
     `${g.modelsInArea(u, a)}/${u.models}`);
  ok(g.ocInArea(u, a) === fullOC, 'so it contributes its whole OC', g.ocInArea(u, a));

  // wholly outside
  u.x = x1 + u.radius * 4; u.y = cy;
  ok(g.modelsInArea(u, a) === 0, 'no models count when it is clear of the area');
  ok(g.ocInArea(u, a) === 0, 'so it contributes nothing');

  // straddling the edge — the case the engine used to get wrong
  u.x = x1; u.y = cy;
  const partial = g.modelsInArea(u, a);
  ok(partial > 0 && partial < u.models,
     'straddling the edge puts only some models inside', `${partial}/${u.models}`);
  const partOC = g.ocInArea(u, a);
  ok(partOC > 0 && partOC < fullOC,
     'so it contributes less than its whole OC — the over-count is gone',
     `${partOC} of ${fullOC}`);
  ok(g.overlapsArea(u, a), 'even though the blob still overlaps the area');
}

console.log('\n== the derived positions are sane ==');
{
  const g = board();
  const u = g.live(0)[0];
  u.x = 20; u.y = 20; u.radius = 3;
  const pts = g.modelPoints(u);
  ok(pts.length === u.models, 'one point per model', `${pts.length}/${u.models}`);
  const worst = Math.max(...pts.map(p => Math.hypot(p.x - u.x, p.y - u.y)));
  ok(worst <= u.radius + 1e-9, 'every point lies inside the unit footprint', worst.toFixed(3));
  // deterministic: control must not flicker for a unit that has not moved
  const again = g.modelPoints(u);
  ok(JSON.stringify(again) === JSON.stringify(pts), 'and the layout is deterministic');
  u.x = 21;
  ok(g.modelPoints(u)[0].x !== pts[0].x, 'moving the unit moves its models');
}

console.log('\n== a save does not carry the derived points ==');
{
  const g = board();
  const u = g.live(0)[0];
  g.modelPoints(u);                                   // populate the cache
  ok(!!u._pts, 'the cache is populated in memory');
  const packed = JSON.parse(JSON.stringify(Game.packUnit(u)));
  ok(packed._pts === undefined && packed._ptKey === undefined,
     'but packUnit strips it', JSON.stringify(Object.keys(packed).filter(k => k[0] === '_')));
}

console.log('\n== 13.08: EVERY model must qualify for the unit to have cover ==');
{
  const g = board();
  const shooter = g.live(0)[0];
  const target = g.live(1).find(x => x.models > 3) || g.live(1)[0];
  park(g, [shooter, target]);

  // a dense feature to hide behind, placed between the two
  const area = g.areas.find(a => a.features.some(f => f.cat === 'dense'));
  ok(!!area, 'the layout has an area with a dense feature');
  const f = area.features.find(x => x.cat === 'dense');

  // shooter on one side, target on the other, aligned through the feature
  shooter.x = f.x - 14; shooter.y = f.y;
  target.x = f.x + 14; target.y = f.y;
  target.radius = 0.5;                        // small: the whole unit is behind it
  ok(g.hasCover(shooter, target), 'a unit entirely behind a dense feature has cover');

  // now spread it out so most of its models are clear of the feature
  target.radius = 12;
  const pts = g.modelPoints(target);
  const covered = pts.filter(p => g.pointInCover(shooter, p, g.canHide(target))).length;
  ok(covered < pts.length, 'spread wide, some models are in the open',
     `${covered}/${pts.length} covered`);
  ok(!g.hasCover(shooter, target),
     'so the unit does NOT have cover — the old test gave it cover for one model');
  ok(g.hasCoverFast(shooter, target),
     'the single-ray approximation still says cover, which is why it is only for the AI');
}

console.log('\n== 03.03 coherency ==');
{
  const g = board();
  const u = g.live(0).find(x => x.models > 3) || g.live(0)[0];
  const c = g.coherencyOf(u);
  ok(c.ok, 'a unit at its natural footprint is in coherency',
     `nearest ${c.nearest.toFixed(2)}", spread ${c.spread.toFixed(2)}"`);
  ok(c.spread <= 9, 'no model is more than 9" from another', c.spread.toFixed(2));
  ok(c.nearest <= 2, 'every model is within 2" of a neighbour', c.nearest.toFixed(2));

  const single = g.live(0).find(x => x.models === 1);
  if (single) ok(g.coherencyOf(single).ok, 'a single-model unit is trivially in coherency');
  else ok(true, '(no single-model unit in this army to check)');
}
{
  // break it deliberately and check the End of Turn step puts it right (03.03)
  const g = board();
  const u = g.live(0).find(x => x.models > 3) || g.live(0)[0];
  const before = u.models;
  u.radius = 40;                              // absurd footprint, models miles apart
  ok(!g.coherencyOf(u).ok, 'an over-spread unit is out of coherency',
     g.coherencyOf(u).spread.toFixed(1) + '"');
  g.enforceCoherency();
  ok(u.models < before, 'the End of Turn step removes models', `${before} -> ${u.models}`);
  ok(u.models === 1 || g.coherencyOf(u).ok, 'until it is back in coherency, or one model remains');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
