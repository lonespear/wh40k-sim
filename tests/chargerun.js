
/* C6 — 11.02: the charge roll is made BEFORE targets are chosen.
 *
 * The distance rule (11.04, roll must cover the FULL gap) was already done; what
 * this covers is the ordering, which is the part that changed from 10th edition.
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

/* move everything except the named units well out of the way, so a charge that
   fails does so for the reason under test and not because a bystander is in the
   landing zone */
const park = (g, keep) => g.units.forEach(u => {
  if (!keep.includes(u)) { u.x = 56; u.y = 40; }
});

function board() {
  const facs = Object.keys(FACTIONS);
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, 3).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                       deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[2].id,
                       armies: [mk(facs[0]), mk(facs[1])] });
  // spread them out: two units on the same spot cannot legally stand there, and a
  // charge that ends overlapping a friend is refused for that reason and not the
  // one under test
  let n0 = 0, n1 = 0;
  g.units.forEach(u => {
    u.deployed = true;
    if (u.owner === 0) { u.x = 6 + n0 * 12; u.y = 6; n0++; }
    else { u.x = 6 + n1 * 12; u.y = 38; n1++; }
  });
  g.phase = 'charge'; g.activePlayer = 0; g.round = 1;
  return g;
}

/* park every unit except these far away, so only the pair under test can interact */
function isolate(g, keep) {
  let k = 0;
  g.units.forEach(u => { if (!keep.includes(u)) { u.x = 55; u.y = 2 + (k++) * 3; } });
}

/* place `t` exactly `gapWanted` inches of edge-to-edge gap from `u` */
function place(g, u, t, gapWanted) {
  t.x = u.x; t.y = u.y + u.radius + t.radius + gapWanted;
}

console.log('== the roll happens before targets are chosen ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  isolate(g, [u, t]);
  place(g, u, t, 4);
  ok(!u.chargeRoll, 'a unit starts the phase with no charge roll');
  const r = g.rollCharge(u);
  ok(!r.err && r.roll >= 2 && r.roll <= 12, 'rollCharge produces a 2D6 result', r.roll);
  ok(u.chargeRoll === r.roll && u.chargeDice.length === 2, 'the roll is recorded on the unit');
  ok(u.chargeAttempted === true, 'rolling counts as the attempt');
  ok(!u.charged, 'rolling alone does not move the unit or set charged');
  ok(g.rollCharge(u).err, 'a unit cannot roll twice');
}

console.log('\n== the roll determines which targets may be declared ==');
{
  const g = board();
  const u = g.live(0)[0], near = g.live(1)[0], far = g.live(1)[1];
  isolate(g, [u, near, far]);
  place(g, u, near, 3);
  far.x = u.x; far.y = u.y + u.radius + far.radius + 11;
  u.chargeRoll = 6; u.chargeDice = [3, 3]; u.chargeAttempted = true;
  const reach = g.reachableChargeTargets(u);
  ok(reach.includes(near), 'a target inside the rolled distance is offered');
  ok(!reach.includes(far), 'a target beyond the rolled distance is not offered');
  const bad = g.commitCharge(u, [far]);
  ok(!!bad.err, 'declaring an unreachable target is refused', bad.err);
  ok(!u.charged, 'a refused declaration does not move the unit');
}

console.log('\n== 11.04: every declared target must be reachable ==');
{
  const g = board();
  const u = g.live(0)[0], a = g.live(1)[0], b = g.live(1)[1];
  isolate(g, [u, a, b]);
  place(g, u, a, 2.5);
  b.x = u.x; b.y = u.y + u.radius + b.radius + 9;
  u.chargeRoll = 5; u.chargeDice = [2, 3]; u.chargeAttempted = true;
  ok(g.chargeNeed(u, [a, b]) > 5, 'a multi-target charge needs the FURTHEST gap',
     g.chargeNeed(u, [a, b]).toFixed(1));
  ok(!!g.commitCharge(u, [a, b]).err, 'one unreachable target invalidates the declaration');
  const solo = g.commitCharge(u, [a]);
  ok(!solo.err, 'the reachable target alone is still legal', solo.err);
  ok(u.charged, 'a successful commit sets charged');
}

console.log('\n== a successful charge ends in engagement range and fights first ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  isolate(g, [u, t]);
  place(g, u, t, 5);
  u.chargeRoll = 12; u.chargeDice = [6, 6]; u.chargeAttempted = true;
  const r = g.commitCharge(u, [t]);
  ok(!r.err, 'the charge completed', r.err);
  ok(g.gap(u, t) <= 2.0001, 'the charger ended within 2" Engagement Range', g.gap(u, t).toFixed(2));
  ok(g.isEngaged(u), 'the charger is engaged');
  ok(g.hasFightsFirst(u), '11.04 — a unit that charged has Fights First');
}

console.log('\n== per-turn state is cleared, and survives a save ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  isolate(g, [u, t]);
  place(g, u, t, 3);
  g.rollCharge(u);
  const packed = JSON.parse(JSON.stringify(Game.packUnit(u)));
  ok(packed.chargeRoll === u.chargeRoll && Array.isArray(packed.chargeDice),
     'the roll survives packUnit', packed.chargeRoll);
  g.startTurn();                              // the reset lives at the START of a turn
  ok(!u.chargeRoll && !u.chargeDice, 'the roll is cleared at the start of the next turn');
  ok(!u.chargeAttempted, 'the attempt flag is cleared too');
}

console.log('\n== declareCharge still works for headless drivers ==');
{
  // A charge can never be certain: the target must be more than 2" away to be
  // chargeable at all, and 2D6 can roll 2. So this asserts over many trials
  // rather than pretending one is deterministic.
  let okCount = 0, threw = 0, moved = 0;
  for (let i = 0; i < 60; i++) {
    const g = board();
    const u = g.live(0)[0], t = g.live(1)[0];
    isolate(g, [u, t]);
    place(g, u, t, 2.1);                     // any roll of 3+ covers it
    let r;
    try { r = g.declareCharge(u, [t]); } catch (e) { threw++; continue; }
    if (r.err) { threw++; continue; }
    if (r.ok) { okCount++; if (u.charged) moved++; }
  }
  ok(threw === 0, 'the one-shot form never threw or errored over 60 trials', threw);
  ok(okCount >= 45, 'a 2.1" charge succeeded on the great majority of rolls', okCount + '/60');
  ok(moved === okCount, 'every success moved the unit and set charged');

  const g2 = board();
  const u2 = g2.live(0)[0], t2 = g2.live(1)[0];
  isolate(g2, [u2, t2]);
  place(g2, u2, t2, 30);                     // impossible
  const r2 = g2.declareCharge(u2, [t2]);
  ok(r2.ok === false, 'and it reports failure rather than throwing');
  ok(u2.chargeAttempted && !u2.charged, 'a failed one-shot charge still counts as attempted');
}

/* 11.04 — a charge may end anywhere within the roll that reaches Engagement
   Range of every target, not only on the straight line to the first one.
   Found by playtesting: "sometimes it says there's no room to get into
   engagement range after a successful charge when if I was playing for real I
   bet I could make it work per-model." Measured over 25 games, the single-point
   version refused 31% of charges whose roll was long enough; the search brings
   that to 6%. */
console.log('== 11.04 a blocked straight line does not fail the charge ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 20; u.y = 22; t.x = 30; t.y = 22;

  // a friendly unit parked exactly where the straight-line approach would end
  const blocker = g.live(0)[1];
  const len = Math.hypot(t.x - u.x, t.y - u.y);
  const stop = g.gap(u, t) === 0 ? 0 : (len - g.fpSepBetween(u, t) + 2 * 0.6);
  blocker.x = t.x - (t.x - u.x) / len * stop;
  blocker.y = t.y - (t.y - u.y) / len * stop;

  g.phase = 'charge'; g.activePlayer = 0; g.round = 2;
  u.chargeRoll = 12; u.chargeDice = [6, 6];
  const end = g.chargeEnd(u, [t], 12);
  ok(!!end, 'a legal end position is found despite the direct line being blocked',
     end ? `(${end.x.toFixed(1)}, ${end.y.toFixed(1)})` : 'none');
  if (end) {
    ok(Math.hypot(end.x - u.x, end.y - u.y) <= 12 + 1e-6, 'and it is within the charge roll');
    const fp = g.fpFrom(u, end.x, end.y);
    ok(g.fpSepBetween(fp, t) <= 2, 'and it ends within Engagement Range of the target',
       g.fpSepBetween(fp, t).toFixed(2) + '"');
    ok(!g.canStandAt(u, end.x, end.y, { allowEngage: true }), 'and it is somewhere the unit may stand');
  }
}

console.log('== the straight line is still preferred when it is clear ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  u.x = 20; u.y = 22; t.x = 30; t.y = 22;
  g.phase = 'charge'; g.activePlayer = 0; g.round = 2;
  const end = g.chargeEnd(u, [t], 12);
  ok(!!end && Math.abs(end.y - 22) < 0.01,
     'an unobstructed charge still ends on the direct line, as it did before',
     end ? `y=${end.y.toFixed(2)}` : 'none');
}

console.log('== every target must be reached, not just the first ==');
{
  const g = board();
  const u = g.live(0)[0], t1 = g.live(1)[0], t2 = g.live(1)[1];
  park(g, [u, t1, t2]);
  u.x = 20; u.y = 22; t1.x = 30; t1.y = 22;
  t2.x = 30; t2.y = 42;                      // far away from t1
  g.phase = 'charge'; g.activePlayer = 0; g.round = 2;
  const end = g.chargeEnd(u, [t1, t2], 12);
  ok(!end, 'no end position reaches two targets 20" apart, so the charge fails',
     end ? `wrongly found (${end.x.toFixed(1)}, ${end.y.toFixed(1)})` : 'correctly none');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
