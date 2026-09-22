/* Moving THROUGH dense terrain rather than around it, and the keywords that
 * decide who may (13.06), plus the choices a unit makes BEFORE a move.
 *
 * canStandAt only ever asked where a move ENDS. A unit that cannot enter dense
 * terrain could still finish its move on the far side of a wall, having passed
 * straight through it — the destination was clear, so nothing objected.
 *
 * These place one dense feature between a unit and its destination and check
 * that the crossing is refused for a unit that must go around, allowed for one
 * that may pass through, and that going around still works. Then:
 *
 *   21.03  taking to the skies — FLY is not a free pass, it is a declaration
 *          that costs 2" of the move
 *   24.35  SUPER-HEAVY WALKER taking MOBILE for one move, and the D6 it pays
 *   09.07  Ordered Retreat vs Desperate Escape, and the hazard rolls
 *   23.xx  AIRCRAFT: reserves only, ingress only, and out of reach of anything
 *          that cannot FLY
 */
let fails = 0;
const ok = (c, m, got) => {
  if (c) console.log('PASS  ' + m);
  else { fails++; console.log('FAIL  ' + m + (got === undefined ? '' : '  got ' + JSON.stringify(got))); }
};

/* A wall across the middle of the board: x 28..32, spanning y 10..34. */
const WALL = { x: 30, y: 22, w: 4, h: 24, rot: 0, cat: 'dense' };

function board(defs) {
  const g = Object.create(Game.prototype);
  g.w = 60; g.h = 44;
  g.units = [];
  g.areas = [];
  g._features = [WALL];
  g.rand = () => 0.5;
  g.log = [];
  g.say = () => {};
  g.phase = 'movement';
  g.activePlayer = 0;
  defs.forEach((d, i) => {
    const u = { uid: 'u' + i, def: d, owner: 0, name: d.name, x: 20, y: 22,
                deployed: true, dead: false, models: d.models, wounds: d.w,
                radius: 1, formation: 'huddle', facing: 0, moveMode: null,
                advanceRoll: 0, movedDist: 0 };
    Game.initGroups(u);
    g.units.push(u);
  });
  return g;
}

const mk = (name, kw, abilities) => ({
  id: 'w_' + name.replace(/\W+/g, '_'), name, role: 'Infantry', pts: 100,
  models: 5, base: 32, kw, m: 20, t: 4, sv: 3, w: 2, ld: 6, oc: 2,
  weapons: [{ n: 'Blade', type: 'M', a: 2, sk: 3, s: 4, ap: 0, d: 1 }],
  abilities: abilities || [],
});

/* ---- who may pass through dense terrain ---- */
const vehicle  = mk('Battle Tank', ['VEHICLE']);
const infantry = mk('Troopers', ['INFANTRY']);
const beast    = mk('Hounds', ['BEAST']);
const swarm    = mk('Scarabs', ['SWARM']);
const mobile   = mk('Jetbikes', ['MOUNTED', 'MOBILE']);
const mounted  = mk('Outriders', ['MOUNTED']);
const monster  = mk('Carnifex', ['MONSTER']);
const flyer    = mk('Skimmer', ['VEHICLE', 'FLY']);
const phased   = mk('Phase Wraiths', ['VEHICLE'], [
  { n: 'Phase Shift', d: 'This unit can move through models and terrain features.' }]);
const ledOnly  = mk('Escorted Tank', ['VEHICLE'], [
  { n: 'Fire Riders', d: 'While this model is leading a unit, models in that unit can move horizontally through models and terrain features.' }]);

let g = board([vehicle, infantry, beast, flyer, phased, ledOnly, swarm, mobile, mounted, monster]);
const [uVeh, uInf, uBeast, uFly, uPhase, uLed, uSwarm, uMobile, uMounted, uMon] = g.units;

/* 13.06 lists exactly four keywords for horizontal movement through dense
   terrain, and FLY is not one of them. */
ok(g.movesThroughTerrain(uInf) === true,  'INFANTRY passes through dense terrain (13.06)');
ok(g.movesThroughTerrain(uBeast) === true, 'BEAST passes through dense terrain');
ok(g.movesThroughTerrain(uSwarm) === true, 'SWARM passes through dense terrain');
ok(g.movesThroughTerrain(uMobile) === true, 'MOBILE passes through dense terrain');
ok(g.movesThroughTerrain(uFly) === false,
   'FLY alone does NOT pass through — it must take to the skies first (21.03)');
ok(g.movesThroughTerrain(uMounted) === false, 'MOUNTED without MOBILE must go around');
ok(g.movesThroughTerrain(uMon) === false, 'a MONSTER must go around');
ok(g.movesThroughTerrain(uVeh) === false, 'a plain VEHICLE must go around');
ok(g.movesThroughTerrain(uPhase) === true,
   'an unconditional "move through terrain" ability is read');
ok(g.movesThroughTerrain(uLed) === false,
   'a "while leading" grant is NOT read — conditional, so it under-counts');

/* ---- the path itself ---- */
// straight across the wall: from x=20 to x=40 at y=22
ok(g.pathCrossesDense(uVeh, 20, 22, 40, 22) === true,
   'a vehicle crossing the wall is blocked');
ok(g.pathCrossesDense(uInf, 20, 22, 40, 22) === false,
   'infantry crossing the same line is fine');
// around the top: the wall spans y 10..34, so y=6 clears it
ok(g.pathCrossesDense(uVeh, 20, 6, 40, 6) === false,
   'going around the end of the wall is allowed');
// a move that stops short of the wall
ok(g.pathCrossesDense(uVeh, 20, 22, 26, 22) === false,
   'stopping short of the wall is fine');
// starting inside the feature counts, even with no edge crossed
ok(g.pathCrossesDense(uVeh, 30, 22, 30.5, 22) === true,
   'a segment buried inside the feature is blocked, though it crosses no edge');

/* ---- through moveUnit, the way a game actually calls it ---- */
const err = g.tryMove(uVeh, 40, 22, 'normal');
ok(/dense terrain is in the way/.test(err || ''),
   'tryMove refuses to walk a vehicle through the wall', err);
ok(uVeh.x === 20 && uVeh.moveMode === null,
   'the refused move left the unit where it was', [uVeh.x, uVeh.moveMode]);

const err2 = g.tryMove(uInf, 40, 22, 'normal');
ok(err2 === null && uInf.x === 40, 'infantry makes the same move', err2);

// and the vehicle can still go around
const err3 = g.tryMove(uVeh, 20, 6, 'normal');
ok(err3 === null && uVeh.y === 6, 'the vehicle moves around the end instead', err3);


/* ================= 21.03 taking to the skies ================= */
console.log('\n== 21.03 taking to the skies ==');
{
  const g2 = board([flyer, infantry, vehicle]);
  const [f, inf, veh] = g2.units;

  ok(g2.canFly(f) === true && g2.canFly(inf) === false, 'FLY is read off the keywords');
  ok(!!g2.takeToTheSkies(veh), 'a unit without FLY cannot take to the skies');
  ok(g2.takeToTheSkies(f) === null && f.skies === true, 'a FLYING unit declares it');
  ok(g2.movesThroughTerrain(f) === true, 'and then passes through dense terrain');
  ok(g2.pathCrossesDense(f, 20, 22, 40, 22) === false, 'so the wall is no longer in its way');

  // 21.03 — 2" off the maximum distance
  ok(g2.moveAllowance(f) === f.def.m - 2, 'the maximum distance drops by 2"', g2.moveAllowance(f));
  const far = g2.tryMove(f, 20 + f.def.m - 1, 22, 'normal');
  ok(/too far/.test(far || ''), 'a move that only fits without the 2" is refused', far);
  ok(g2.tryMove(f, 20 + f.def.m - 2, 22, 'normal') === null, 'the same move 2" shorter is made');
  ok(f.skies === false, 'the declaration is spent on that move, not the turn');

  // the charge phase declares it too, and only before the roll
  const g3 = board([flyer]);
  const f3 = g3.units[0];
  g3.phase = 'charge';
  ok(g3.takeToTheSkies(f3) === null, 'it can also be declared in the Charge phase');
  f3.chargeRoll = 7;
  ok(!!g3.takeToTheSkies(f3), 'but not after the charge roll is on the table');
}

/* ================= 24.35 SUPER-HEAVY WALKER ================= */
console.log('\n== 24.35 SUPER-HEAVY WALKER takes MOBILE ==');
{
  const titan = mk('God Engine', ['VEHICLE', 'TITANIC', 'WALKER'], [
    { n: 'Super-Heavy Walker', d: 'Models in that unit can move through models.' }]);
  const g4 = board([titan, vehicle]);
  const [t, v] = g4.units;

  ok(g4.superHeavyWalker(t) === true, 'the ability is read by name');
  ok(!!g4.declareMobile(v), 'a unit without it cannot take MOBILE');
  ok(g4.movesThroughTerrain(t) === false, 'without the declaration it is stopped by the wall');
  ok(g4.declareMobile(t) === null && t.mobileMove === true, 'it takes MOBILE for this move');
  ok(g4.movesThroughTerrain(t) === true, 'and crosses dense terrain while it holds');

  // the D6 is rolled when the move ENDS
  g4.rand = () => 0.01;                       // a 1
  ok(g4.tryMove(t, 40, 22, 'normal') === null, 'the move goes through the wall');
  ok(t.mobileMove === false, 'MOBILE is spent by the move');
  ok(t.battleShocked === true, 'and a 1 on the D6 leaves it battle-shocked (24.35)');

  const g5 = board([titan]);
  g5.rand = () => 0.99;                       // a 6
  const t5 = g5.units[0];
  g5.declareMobile(t5);
  g5.tryMove(t5, 40, 22, 'normal');
  ok(t5.battleShocked === false, 'any other roll and it is steady');
}

/* ================= 09.07 Ordered Retreat vs Desperate Escape ================= */
console.log('\n== 09.07 fall-back modes ==');
{
  /* A fall back needs an engaging enemy, and the engagement has to be gone when
     the move ends, so the enemy sits at the wall end of the board and the unit
     runs the other way. */
  function fallbackBoard() {
    const gg = board([infantry, mk('Foes', ['INFANTRY'])]);
    const [me, foe] = gg.units;
    me.x = 10; me.y = 6; foe.x = 11; foe.y = 6; foe.owner = 1;
    return { g: gg, me, foe };
  }

  { const { g: gg, me } = fallbackBoard();
    ok(gg.isEngaged(me) === true, 'the unit starts engaged');
    const before = me.models;
    ok(gg.tryMove(me, 25, 6, 'normal') !== null, 'a normal move is refused while engaged');
    ok(gg.tryMove(me, 25, 6, 'fallback') === null, 'it falls back instead');
    ok(me.models === before, 'an Ordered Retreat costs nothing'); }

  { const { g: gg, me } = fallbackBoard();
    me.battleShocked = true;
    gg.rand = () => 0.01;                     // every hazard roll is a 1
    const before = me.models;
    gg.tryMove(me, 25, 6, 'fallback', { fallback: 'ordered' });
    ok(me.models < before, 'a battle-shocked unit must make a Desperate Escape, and loses models',
       [before, me.models]); }

  { const { g: gg, me } = fallbackBoard();
    gg.rand = () => 0.99;                     // hazard rolls all pass, battle-shock passes
    const before = me.models;
    ok(gg.tryMove(me, 25, 6, 'fallback', { fallback: 'desperate' }) === null,
       'a steady unit may CHOOSE a Desperate Escape');
    ok(me.models === before, 'and keeps every model when the hazard rolls pass'); }

  { const { g: gg, me } = fallbackBoard();
    gg.rand = () => 0.01;                     // hazard rolls fail, and so does the battle-shock
    gg.tryMove(me, 25, 6, 'fallback', { fallback: 'desperate' });
    ok(me.battleShocked === true, 'a steady unit that chose it tests nerve after moving (09.07)'); }

  { const { g: gg, me } = fallbackBoard();
    me.x = 40; me.y = 30; gg.units[1].x = 10; gg.units[1].y = 6;
    ok(/only an engaged unit/.test(gg.tryMove(me, 41, 30, 'fallback') || ''),
       'an unengaged unit cannot Fall Back'); }
}

/* ================= 23.xx AIRCRAFT ================= */
console.log('\n== 23.01-23.04 AIRCRAFT ==');
{
  const air = mk('Thunder Flyer', ['VEHICLE', 'AIRCRAFT', 'FLY']);
  const g6 = board([air, infantry, flyer]);
  const [a, inf, f] = g6.units;
  inf.owner = 1; f.owner = 1;
  inf.x = 22; inf.y = 22; f.x = 24; f.y = 22; a.x = 20; a.y = 22;

  ok(g6.isAircraft(a) === true && g6.isAircraft(f) === false,
     'AIRCRAFT is a keyword of its own, not "a FLYING VEHICLE"');

  // 23.02 — movement
  ok(/AIRCRAFT/.test(g6.tryMove(a, 25, 22, 'normal') || ''),
     'an AIRCRAFT may not make a normal move — only an ingress move (23.02)');

  // 23.04 — charging and fighting
  g6.phase = 'charge';
  ok(g6.canCharge(a) === false, 'an AIRCRAFT is never eligible to declare a charge');
  ok(g6.chargeTargets(inf).indexOf(a) === -1, 'a ground unit cannot select it as a charge target');
  ok(g6.chargeTargets(f).indexOf(a) !== -1, 'a FLYING unit can');
  ok(g6.meleeTargets(inf).indexOf(a) === -1, 'and a ground unit cannot fight it');

  // 23.01 — deployment
  const g7 = board([air]);
  g7.phase = 'deploy';
  const a7 = g7.units[0];
  ok(/strategic reserves/.test(g7.deployUnit(a7, 20, 6) || ''),
     'an AIRCRAFT cannot be set up on the battlefield (23.01)');
  ok(a7.inReserve === true, 'the refusal leaves it in reserves');
  ok(/strategic reserves/.test(g7.setReserve(a7, false) || ''),
     'and it cannot be taken back out of them');
}

/* AIRCRAFT over a whole turn needs a real Game: reserves, ingress and the
   end-of-turn return are turn-flow rules, not geometry. */
console.log('\n== 23.01/23.02 AIRCRAFT over a turn ==');
{
  const AIR = mk('Interceptor Wing', ['VEHICLE', 'AIRCRAFT', 'FLY']);
  const FACS = Object.keys(FACTIONS);
  FACTIONS[FACS[0]] = FACTIONS[FACS[0]].concat([AIR]);
  const army = f => ({ name: f, faction: f,
                       units: FACTIONS[f].slice(0, 2).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  const mine = army(FACS[0]);
  mine.units.push({ defId: AIR.id, name: 'Interceptor Wing' });
  const gg = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                        deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[2].id,
                        armies: [mine, army(FACS[1])] });
  const air = gg.units.find(u => u.def.id === AIR.id);
  ok(air.inReserve === true, 'an AIRCRAFT is in strategic reserves from the moment it is built');

  gg.units.forEach(u => { if (!u.inReserve) { u.deployed = true; u.x = 20; u.y = u.owner ? 38 : 6; } });
  ok(gg.allDeployed(), 'deployment can finish with it up there');

  gg.round = 2; gg.phase = 'movement'; gg.activePlayer = air.owner;
  // any legal arrival point will do; the rule under test is what happens after
  let spot = null;
  for (let x = 2; x < gg.w && !spot; x += 2)
    for (let y = 2; y < gg.h && !spot; y += 2)
      if (!gg.ingressLegal(air, x, y)) spot = { x, y };
  const ierr = spot ? gg.ingress(air, spot.x, spot.y) : 'no legal arrival point';
  ok(ierr === null, 'it arrives by ingress move (20.04)', ierr);
  ok(air.deployed && !air.inReserve, 'and is on the battlefield');

  /* 23.02 — at the end of the OPPONENT's turn it goes back up. Its own turn
     ending must not send it away. */
  gg.phase = 'fight'; gg.nextPhase();
  ok(air.deployed === true, 'its own turn ending leaves it on the battlefield');
  gg.phase = 'fight'; gg.nextPhase();
  ok(air.deployed === false && air.inReserve === true,
     'the end of the opposing turn returns it to strategic reserves (23.02)');

  // 20.04 — the round-3 cull spares a unit that HAS made an ingress move
  gg.round = 3;
  gg.cullReserves();
  ok(!air.dead, 'and the round-3 cull does not destroy it, because it did arrive (20.04)');
}

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall wall checks passed');
