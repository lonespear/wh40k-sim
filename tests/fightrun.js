
/* M3 / M5 — the Fight phase is five steps, not one (12.01-12.09).
 *
 *   1. start   2. PILE IN   3. fight   4. CONSOLIDATE   5. end
 *
 * None of the movement existed: units fought where they stood. A blob moves as
 * one circle, so "each model must end closer to the closest target" becomes
 * "the unit closes on its target" — what survives is what matters tactically,
 * which is that a unit whose target died can reach a new one (overrun) and a
 * unit that wins a combat can step onto an objective (consolidation).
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
function board() {
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, 3).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                       deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[2].id,
                       armies: [mk(FACS[0]), mk(FACS[1])] });
  let a = 0, b = 0;
  g.units.forEach(u => { u.deployed = true;
    if (u.owner === 0) { u.x = 5 + (a++) * 12; u.y = 5; } else { u.x = 5 + (b++) * 12; u.y = 39; } });
  g.activePlayer = 0; g.round = 2;
  return g;
}
/* Remove everything not under test. Moving spares to one spot is not enough for
   the fight-sequence tests: stacked opposing units are engaged with each other,
   stay eligible to fight, and the step never ends. */
const park = (g, keep) => g.units.forEach(u => { if (!keep.includes(u)) { u.dead = true; } });
/* separate two units by a chosen edge-to-edge gap */
function gapTo(u, t, gap) { t.x = u.x; t.y = u.y + u.radius + t.radius + gap; }

console.log('== 12.03 pile in ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 30; u.y = 10;
  gapTo(u, t, 4);                             // 4" away: not engaged, within 5"
  g.phase = 'fight'; g.fightOrder();

  ok(!g.isEngaged(u), 'the unit starts unengaged', g.gap(u, t).toFixed(2));
  ok(g.pileInTargets(u).includes(t), 'an enemy within 5" is a pile-in target');
  // 12.03 eligibility is engaged / charged / selected for an overrun fight, and
  // that last selection happens in the Fight step, not this one
  ok(g.canPileIn(u) === false, 'but unengaged and having not charged, it may not pile in');

  u.charged = true;                           // 12.03 — charged this turn
  ok(g.canPileIn(u), 'a unit that charged this turn may pile in');
  const before = g.gap(u, t);
  ok(!g.pileIn(u), 'the pile-in resolves');
  ok(g.gap(u, t) < before, 'it closed on its target', `${before.toFixed(2)}" -> ${g.gap(u, t).toFixed(2)}"`);
  ok(u.piledIn, 'and is marked as having piled in');
  ok(!!g.pileIn(u), '12.02 — no more than one pile-in per phase');
}
{
  // 12.03 max distance is 3"
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 30; u.y = 10;
  gapTo(u, t, 4.5);
  g.phase = 'fight'; g.fightOrder();
  u.charged = true;
  const x0 = u.x, y0 = u.y;
  g.pileIn(u);
  const moved = Math.hypot(u.x - x0, u.y - y0);
  ok(moved <= 3.0001, 'a pile-in never exceeds 3"', moved.toFixed(2) + '"');
}

console.log('\n== 12.06 overrun: a unit whose target died can reach a new one ==');
{
  const g = board();
  const u = g.live(0)[0], dead = g.live(1)[0], fresh = g.live(1)[1];
  park(g, [u, dead, fresh]);
  u.x = 30; u.y = 10;
  gapTo(u, dead, 1);                          // engaged with the one it charged
  g.phase = 'fight'; g.fightOrder();
  ok(u.engagedAtFightStart, 'it was engaged when the Fight step began');
  ok(!g.canOverrun(u), 'so it is not an overrun candidate while still engaged');

  dead.dead = true;                           // its target dies mid-phase
  fresh.x = u.x; fresh.y = u.y + u.radius + fresh.radius + 4;
  ok(g.canFight(u), '12.04 — it is still eligible to fight');
  ok(g.canOverrun(u), '12.06 — and now unengaged, so it makes an overrun fight');
  ok(g.fightTypes(u).includes('overrun'), 'fightTypes says so', JSON.stringify(g.fightTypes(u)));

  const before = g.gap(u, fresh);
  ok(!g.overrunPileIn(u), 'the overrun grants an additional pile-in');
  ok(g.gap(u, fresh) < before, 'which closes on the new enemy',
     `${before.toFixed(2)}" -> ${g.gap(u, fresh).toFixed(2)}"`);
}

console.log('\n== 12.08 consolidation modes are forced, in order ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 30; u.y = 10;
  gapTo(u, t, 1);
  g.phase = 'fight'; g.fightOrder();
  ok(g.consolidateMode(u) === 'ongoing', 'engaged -> ongoing', g.consolidateMode(u));

  gapTo(u, t, 2.5);                           // unengaged but within 3"
  ok(g.consolidateMode(u) === 'engaging', 'within 3" of an enemy -> engaging', g.consolidateMode(u));

  t.x = 56; t.y = 25;                         // no enemy near; sit next to an objective
  const o = g.objectives[0];
  u.x = o.x + 2.4; u.y = o.y;
  ok(g.consolidateMode(u) === 'objective', 'otherwise, an objective within 3" -> objective',
     g.consolidateMode(u));

  u.x = 3; u.y = 3;
  ok(g.consolidateMode(u) === null, 'and nothing in reach -> no consolidation');
}

console.log('\n== 12.08 objective consolidation actually takes the objective ==');
{
  const g = board();
  const u = g.live(0).find(x => x.models > 1) || g.live(0)[0];
  park(g, [u]);
  u.radius = 0.5;                             // small, so it can sit clear of the area
  /* Stand just outside the objective's area but still within 3" of the
     objective itself. Both have to hold at once, so pick the objective whose
     area is narrowest and approach along its short axis. */
  const o = g.objectives.slice().sort((a, b) =>
    Math.min(a.area.w, a.area.h) - Math.min(b.area.w, b.area.h))[0];
  const along = o.area.w <= o.area.h ? 'x' : 'y';
  const half = (along === 'x' ? o.area.w : o.area.h) / 2;
  u.x = o.x; u.y = o.y;
  u[along] = o[along] + half + u.radius + 0.6;
  g.phase = 'fight'; g.fightOrder();
  u.eligibleToFightThisPhase = true;
  ok(g.modelsInArea(u, o.area) === 0, 'it starts clear of the objective area');
  // 14.02 — range to a terrain objective is measured to its AREA
  ok(g.gapToArea(u, o.area) <= 3, 'but within 3" of the area', g.gapToArea(u, o.area).toFixed(2));
  const ocBefore = g.ocInArea(u, o.area);
  ok(g.canConsolidate(u), 'it may consolidate', g.consolidateMode(u));
  ok(!g.consolidate(u), 'the move resolves');
  const ocAfter = g.ocInArea(u, o.area);
  ok(ocAfter > ocBefore, 'and it now contributes objective control it did not before',
     `${ocBefore} -> ${ocAfter}`);
  ok(!!g.consolidate(u), '12.07 — no more than one consolidation per phase');
}

console.log('\n== 12.08 engaging consolidation drags a fresh enemy into the fight ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 30; u.y = 10;
  gapTo(u, t, 2.5);                           // within 3" but not engaged
  g.phase = 'fight'; g.fightOrder();
  u.eligibleToFightThisPhase = true;
  t.fought = false;
  ok(!g.canFight(t), 'the enemy is not currently eligible to fight');
  ok(g.consolidateMode(u) === 'engaging', 'we are in engaging mode');
  g.consolidate(u);
  ok(g.isEngaged(u), 'the consolidation ended engaged');
  ok(g.canFight(t), '12.08 — and the enemy it engaged may now strike back');
}

console.log('\n== state is per-phase ==');
{
  const g = board();
  const u = g.live(0)[0];
  u.piledIn = true; u.consolidated = true; u.eligibleToFightThisPhase = true;
  g.phase = 'fight'; g.fightOrder();
  ok(!u.piledIn && !u.consolidated, 'fightOrder resets the pile-in/consolidate flags');
  g.activePlayer = 0; g.startTurn();
  ok(!u.eligibleToFightThisPhase, 'and startTurn clears fight eligibility');
}

console.log('\n== a full game still runs, with the new steps in it ==');
{
  let errs = 0, moved = 0;
  for (let i = 0; i < 6; i++) {
    const g = board();
    try {
      g.phase = 'fight'; g.fightOrder();
      g.pileInStep(); g.consolidateStep();
      moved++;
    } catch (e) { errs++; }
  }
  ok(errs === 0, 'pileInStep and consolidateStep run without error', `${moved}/6`);
}

console.log('\n== 12.04 players alternate selecting units to fight ==');
{
  const g = board();
  // two of each side, all engaged in one scrum so everyone is eligible
  const a1 = g.live(0)[0], a2 = g.live(0)[1];
  const b1 = g.live(1)[0], b2 = g.live(1)[1];
  park(g, [a1, a2, b1, b2]);
  a1.x = 30; a1.y = 20;
  b1.x = 30; b1.y = a1.y + a1.radius + b1.radius + 1;
  a2.x = 34; a2.y = 20;
  b2.x = 34; b2.y = a2.y + a2.radius + b2.radius + 1;
  g.activePlayer = 0;
  g.phase = 'fight'; g.fightOrder();

  ok([a1, a2, b1, b2].every(u => g.canFight(u)), 'all four are eligible to fight');
  ok(g.fightTurn === 0, 'the active player selects first', g.fightTurn);
  ok(g.canFightNow(a1) && g.canFightNow(a2), "its own units may be selected");
  ok(!g.canFightNow(b1) && !g.canFightNow(b2),
     "the opponent's may not — it is not their selection");

  g.markFought(a1);
  ok(g.fightTurn === 1, 'after one fight the sequence passes to the opponent', g.fightTurn);
  ok(g.canFightNow(b1) && !g.canFightNow(a2), 'and now only their units may be selected');

  g.markFought(b1);
  ok(g.fightTurn === 0, 'and back again', g.fightTurn);
  g.markFought(a2);
  g.markFought(b2);
  ok(g.fightStepOver(), 'when everyone has fought, the step is over');
}

console.log('\n== 12.04 Fights First is resolved before anything else ==');
{
  const g = board();
  const a1 = g.live(0)[0], a2 = g.live(0)[1], b1 = g.live(1)[0];
  park(g, [a1, a2, b1]);
  a1.x = 30; a1.y = 20;
  b1.x = 30; b1.y = a1.y + a1.radius + b1.radius + 1;
  a2.x = 34; a2.y = 20;
  // a2 is the only Fights First unit — it charged this turn (11.04)
  g.activePlayer = 0;
  g.phase = 'fight';
  a2.charged = true;
  const foe = b1;
  a2.x = foe.x + foe.radius + a2.radius + 1.5; a2.y = foe.y;
  g.fightOrder();

  ok(g.hasFightsFirst(a2) && !g.hasFightsFirst(a1),
     'only the charger has Fights First');
  ok(g.fightStep === 'ff', 'the sequence starts in the Fights First step', g.fightStep);
  ok(g.canFightNow(a2), 'the charger may be selected');
  ok(!g.canFightNow(a1), 'the non-charger may not, even though it is eligible to fight');

  g.markFought(a2);
  // the opponent has no Fights First unit, so the step empties and moves on
  ok(g.fightStep === 'remaining', 'with no Fights First units left, it moves on', g.fightStep);
  ok(g.canFightNow(b1) || g.canFightNow(a1), 'and ordinary units may now be selected');
}

console.log('\n== the appendix pass rule ==');
{
  const g = board();
  const a1 = g.live(0)[0], b1 = g.live(1)[0];
  park(g, [a1, b1]);
  // eligible to fight (it charged) but nothing within 5"
  a1.x = 10; a1.y = 10; b1.x = 50; b1.y = 35;
  g.activePlayer = 0; g.phase = 'fight';
  a1.charged = true;
  g.fightOrder();
  ok(g.canFight(a1), 'it is eligible to fight (12.04 — it charged)');
  ok(g.canPassFight(0), 'but everything is more than 5" away, so it may pass');
  ok(!g.passFight(0), 'the pass resolves');
  ok(g.fightTurn === 1 || g.fightStepOver(), 'and the sequence moves on');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
