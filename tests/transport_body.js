/* 18 — TRANSPORTS.
 *
 * A Rhino used to drive around empty while the squad that paid for it walked.
 * These cover the whole section: who may ride (18.01), embarking after a move
 * (18.02), the three disembark modes and what each costs (18.03/18.04), and
 * bailing out of a wreck (18.05).
 *
 * The board is built by hand rather than from a faction, because the point is
 * the rules and not the datasheets: a transport is any model whose ability text
 * states a capacity, which is exactly how the engine reads the real ones.
 */
let fails = 0;
const ok = (c, m, got) => {
  if (c) console.log('PASS  ' + m);
  else { fails++; console.log('FAIL  ' + m + (got === undefined ? '' : '  got ' + JSON.stringify(got))); }
};

const mk = (name, kw, models, abilities) => ({
  id: 't_' + name.replace(/\W+/g, '_'), name, role: 'Infantry', pts: 100,
  models, base: 32, kw, m: 6, t: 4, sv: 3, w: 2, ld: 6, oc: 2,
  weapons: [{ n: 'Blade', type: 'M', a: 2, sk: 3, s: 4, ap: 0, d: 1 }],
  abilities: abilities || [],
});

const RHINO = mk('Rhino', ['VEHICLE', 'TRANSPORT', 'ADEPTUS ASTARTES'], 1, [
  { n: 'Transport', d: 'This model has a transport capacity of 12 ADEPTUS ASTARTES INFANTRY '
       + 'models. It cannot transport JUMP PACK, WULFEN, GRAVIS or TERMINATOR models' }]);
RHINO.w = 10; RHINO.base = 60;
const SQUAD    = mk('Intercessor Squad', ['INFANTRY', 'ADEPTUS ASTARTES'], 5);
const BIG      = mk('Tactical Horde', ['INFANTRY', 'ADEPTUS ASTARTES'], 20);
const TERMIS   = mk('Terminator Squad', ['INFANTRY', 'ADEPTUS ASTARTES', 'TERMINATOR'], 5);
const XENOS    = mk('Fire Warriors', ['INFANTRY', "T'AU EMPIRE"], 10);
const ENEMY    = mk('Foes', ['INFANTRY'], 10);

function board(defs, owners) {
  const g = Object.create(Game.prototype);
  g.w = 60; g.h = 44;
  g.units = []; g.areas = []; g._features = [];
  g.rand = () => 0.5;
  g.log = []; g.say = () => {};
  g.phase = 'movement'; g.activePlayer = 0; g.round = 2;
  /* a hand-made board has no mission or army names, so it must never fall
     through into beginBattle() when the last unit is placed */
  g.allDeployed = () => false;
  defs.forEach((d, i) => {
    const u = { uid: 'u' + i, def: d, owner: (owners && owners[i]) || 0, name: d.name,
                x: 10 + i * 8, y: 22, deployed: true, dead: false, models: d.models,
                wounds: d.w, radius: 1.2, formation: 'huddle', facing: 0, moveMode: null,
                advanceRoll: 0, movedDist: 0, cargo: null, embarkedIn: null,
                embarkedThisPhase: false, battleShocked: false };
    Game.initGroups(u);
    g.units.push(u);
  });
  return g;
}

/* ================= 18.01 who may ride ================= */
console.log('== 18.01 transport capacity ==');
{
  const g = board([RHINO, SQUAD, BIG, TERMIS, XENOS]);
  const [rhino, squad, big, termis, xenos] = g.units;

  ok(g.isTransport(rhino) === true, 'a model whose ability states a capacity is a TRANSPORT');
  ok(g.isTransport(squad) === false, 'a squad is not');
  const p = g.transportProfile(rhino);
  ok(p.cap === 12, 'the capacity is read from the datasheet text', p.cap);
  ok(g.canCarry(rhino, squad) === null, 'it can carry the squad it is written for');
  ok(/only carry/.test(g.canCarry(rhino, xenos) || ''), 'and not another faction', g.canCarry(rhino, xenos));
  ok(/cannot transport/.test(g.canCarry(rhino, termis) || ''),
     'the exclusion list is read too', g.canCarry(rhino, termis));
  ok(/not enough room/.test(g.canCarry(rhino, big) || ''),
     'capacity is counted in MODELS, not units', g.canCarry(rhino, big));

  // 18.01 — starting the battle aboard
  const g2 = board([RHINO, SQUAD, SQUAD]);
  const [r2, a2, b2] = g2.units;
  g2.phase = 'deploy';
  g2.units.forEach(u => { u.deployed = false; });
  ok(g2.embarkAtStart(a2, r2) === null, 'a unit can start the battle embarked (18.01)');
  ok(a2.embarkedIn === r2 && !a2.deployed, 'it is aboard and not on the battlefield');
  ok(g2.cargoModels(r2) === 5 && g2.capacityLeft(r2) === 7, 'the capacity is consumed', g2.capacityLeft(r2));
  ok(g2.embarkAtStart(b2, r2) === null, 'a second unit fits in the space left');
  ok(g2.cargoModels(r2) === 10, 'both are aboard', g2.cargoModels(r2));
  r2.deployed = true;
  ok(Game.prototype.allDeployed.call(g2),
     'deployment can finish with units aboard, not on the board');
}

/* ================= 18.02 embarking ================= */
console.log('\n== 18.02 embarking ==');
{
  const g = board([RHINO, SQUAD]);
  const [rhino, squad] = g.units;
  rhino.x = 10; rhino.y = 22; squad.x = 30; squad.y = 22;
  ok(/within 3"/.test(g.embark(squad, rhino) || ''), 'a unit 20" away cannot embark',
     g.embark(squad, rhino));
  squad.x = 12; squad.y = 22;
  ok(g.embark(squad, rhino) === null, 'one within 3" can');
  ok(!squad.deployed && squad.embarkedIn === rhino, 'and leaves the battlefield');
  ok(g.live(0).indexOf(squad) === -1, 'an embarked unit is not among the live units');
  ok(squad.embarkedThisPhase === true, 'it is marked as having embarked this phase');
  ok(g.disembarkMode(squad) === null, 'so it cannot get straight back out (18.04)');
}

/* ================= 18.04 the three disembark modes ================= */
console.log('\n== 18.04 disembark modes ==');
{
  const setup = () => {
    const g = board([RHINO, SQUAD]);
    const [rhino, squad] = g.units;
    g.phase = 'deploy'; squad.deployed = false;
    g.embarkAtStart(squad, rhino);
    g.phase = 'movement';
    rhino.x = 30; rhino.y = 22;
    return { g, rhino, squad };
  };

  { const { g, rhino, squad } = setup();
    ok(g.disembarkMode(squad) === 'tactical', 'a stationary transport gives a Tactical disembark');
    ok(g.disembark(squad, 32, 22) === null, 'the unit gets out within 3"');
    ok(squad.deployed && squad.moveMode === null,
       'and 18.04 lets it still make its own move afterwards', squad.moveMode); }

  { const { g, rhino, squad } = setup();
    rhino.moveMode = 'normal';
    ok(g.disembarkMode(squad) === 'rapid', 'after a normal move it is a Rapid disembark');
    ok(g.disembark(squad, 32, 22) === null, 'which works');
    ok(squad.moveMode === 'stationary' && squad.noChargeThisTurn === true,
       'but the unit has moved for the turn and cannot charge'); }

  { const { g, rhino, squad } = setup();
    rhino.moveMode = 'advance';
    ok(g.disembarkMode(squad) === null, 'after an ADVANCE nobody may get out at all (18.04)');
    ok(!!g.disembark(squad, 32, 22), 'and the attempt is refused'); }

  { const { g, rhino, squad } = setup();
    rhino.moveMode = 'fallback';
    ok(g.disembarkMode(squad) === null, 'nor after a fall back'); }

  // a Combat disembark: the transport has already moved in a way that is
  // neither stationary nor a normal move -- the engine's only such state is a
  // driver setting an unusual mode, so force it and check the cost
  { const { g, rhino, squad } = setup();
    rhino.moveMode = 'surge';
    ok(g.disembarkMode(squad) === 'combat', 'anything else is a Combat disembark');
    g.rand = () => 0.01;                     // every hazard roll fails
    const before = squad.models;
    ok(g.disembark(squad, 34, 22) === null, 'it can be made, out to 6"');
    ok(squad.models < before, 'and it costs models to a hazard roll (06.03)', [before, squad.models]);
    ok(squad.battleShocked === true, 'the unit is battle-shocked afterwards');
    ok(squad.noChargeThisTurn === true, 'and cannot charge this turn'); }

  // distance is enforced per mode
  { const { g, rhino, squad } = setup();
    ok(/within 3"/.test(g.disembark(squad, 38, 22) || ''),
       'a tactical disembark cannot reach 8" away', g.disembark(squad, 38, 22)); }
}

/* ================= 18.05 the wreck ================= */
console.log('\n== 18.05 emergency disembark ==');
{
  const g = board([RHINO, SQUAD]);
  const [rhino, squad] = g.units;
  g.phase = 'deploy'; squad.deployed = false;
  g.embarkAtStart(squad, rhino);
  g.phase = 'shooting';
  g.rand = () => 0.99;                        // hazard rolls pass

  // kill the transport the way an attack does
  g.applyDamage(rhino, [], 99);
  ok(rhino.dead === true, 'the transport is destroyed');
  ok(squad.deployed === true && squad.embarkedIn === null,
     'its passengers are set up on the battlefield (18.05)');
  ok(Math.hypot(squad.x - rhino.x, squad.y - rhino.y) <= 6.5,
     'within 6" of the wreck', Math.hypot(squad.x - rhino.x, squad.y - rhino.y));
  ok(squad.battleShocked === true, 'and they are battle-shocked');
  ok(squad.noChargeThisTurn === true, 'and cannot charge this turn');

  // the same, with the hazard rolls failing
  const g2 = board([RHINO, SQUAD]);
  const [r2, s2] = g2.units;
  g2.phase = 'deploy'; s2.deployed = false;
  g2.embarkAtStart(s2, r2);
  g2.phase = 'shooting';
  g2.rand = () => 0.01;                       // every hazard roll fails
  const before = s2.models;
  g2.applyDamage(r2, [], 99);
  ok(s2.models < before, 'a failed hazard roll costs models on the way out',
     [before, s2.models]);
}


/* ========== 19.01 — an attached leader is not a passenger of its own ========
   A leader that has joined a bodyguard is not a unit any more; the bodyguard is,
   and its model count already includes the leader. Nothing stopped the leader
   embarking on its own, so Khârn rode in the Rhino while the eleven Berzerkers
   he had joined walked behind it -- and the capacity check billed him as one
   model rather than the eleven of the merged unit.

   Found by asking whether units could start the battle embarked, which they
   always could; this was the bug hiding behind that question. */
console.log('\n== an attached leader embarks with its unit, not instead of it ==');
{
  const LEADER = mk('Captain', ['INFANTRY', 'ADEPTUS ASTARTES', 'CHARACTER'], 1, [
    { n: 'Leader', d: 'This model can be attached to the following units:\n\n■ Intercessor Squad' }]);
  const g = board([RHINO, SQUAD, LEADER], [0, 0, 0]);
  const [rhino, squad, cap] = g.units;
  /* embarkAtStart is a DEPLOYMENT-step action (18.01), and board() hands back a
     board already in the Movement phase. Put it back where the rule lives, and
     take the units off the table, which is where they are before deployment. */
  g.phase = 'deploy';
  squad.deployed = false; cap.deployed = false;

  ok(g.attachLeader(cap, squad), 'the captain joins the squad', cap.attachedTo && cap.attachedTo.name);
  ok(cap.merged === true, 'and is merged into it');

  const solo = g.canCarry(rhino, cap);
  ok(typeof solo === 'string' && /attached/.test(solo),
     'the merged leader cannot embark on its own', solo);
  ok(g.embarkAtStart(cap, rhino) === solo, 'embarkAtStart refuses it for the same reason');
  ok(!(rhino.cargo || []).length, 'and nothing was loaded', JSON.stringify((rhino.cargo||[]).map(c=>c.name)));

  /* The HOST still embarks, and it is the merged model count that is billed
     against capacity -- the leader rides along inside it. */
  const before = g.capacityLeft(rhino);
  ok(g.embarkAtStart(squad, rhino) === null, 'the unit it joined embarks normally');
  ok((rhino.cargo || []).includes(squad), 'the squad is aboard');
  ok(g.capacityLeft(rhino) === before - squad.models,
     'and capacity is charged the merged unit, not one model',
     `${before} -> ${g.capacityLeft(rhino)} for ${squad.models} models`);
}

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall transport checks passed');
