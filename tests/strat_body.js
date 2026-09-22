/* 15 — STRATAGEMS.
 *
 * These used to be a CP sink: useStratagem found the entry, checked the cost,
 * subtracted it and resolved nothing, and the list itself was eight invented
 * 10th-edition entries rather than the eleven core ones 15.02-15.12 name.
 *
 * Covered here: 15.01's sequence and its two restrictions, and the effect of
 * every stratagem that has one the engine can express.
 */
let fails = 0;
const ok = (c, m, got) => {
  if (c) console.log('PASS  ' + m);
  else { fails++; console.log('FAIL  ' + m + (got === undefined ? '' : '  got ' + JSON.stringify(got))); }
};

const mk = (name, kw, models, extra) => Object.assign({
  id: 's_' + name.replace(/\W+/g, '_'), name, role: 'Infantry', pts: 100,
  models, base: 32, kw, m: 6, t: 4, sv: 3, w: 2, ld: 6, oc: 2,
  weapons: [{ n: 'Bolter', type: 'R', rng: 24, a: 2, sk: 3, s: 4, ap: 0, d: 1, kw: [] },
            { n: 'Blade', type: 'M', a: 2, sk: 3, s: 4, ap: 0, d: 1, kw: [] }],
  abilities: [],
}, extra || {});

function board(defs, owners, phase) {
  const g = Object.create(Game.prototype);
  Object.assign(g, {
    w: 60, h: 44, units: [], areas: [], _features: [], rand: () => 0.5,
    log: [], say: () => {}, phase: phase || 'command', activePlayer: 0, round: 2,
    cp: [5, 5], vp: [0, 0], gameOver: false, stratUsed: {}, stratTargets: {}, insaneUsed: {},
  });
  g.allDeployed = () => false;
  defs.forEach((d, i) => {
    const u = { uid: 'u' + i, def: d, owner: (owners && owners[i]) || 0, name: d.name,
                x: 10 + i * 6, y: 22, deployed: true, dead: false, models: d.models,
                wounds: d.w, radius: 1.5, formation: 'huddle', facing: 0, moveMode: null,
                advanceRoll: 0, movedDist: 0, battleShocked: false, skies: false,
                mobileMove: false, cargo: null, embarkedIn: null, groups: null };
    Game.initGroups(u);
    g.units.push(u);
  });
  return g;
}

/* ================= 15.01 the sequence and its restrictions ================= */
console.log('== 15.01 using stratagems ==');
{
  const g = board([mk('Squad', ['INFANTRY']), mk('Other', ['INFANTRY'])], [0, 0]);
  const [a, b] = g.units;

  ok(g.cp[0] === 5, 'the player starts on 5 CP');
  ok(g.useStratagem('insane', 0, { unit: a }) === null, 'Insane Bravery is used');
  ok(g.cp[0] === 4, 'and it cost 1 CP', g.cp[0]);

  /* The once-per-PHASE rule would refuse a second use here too, so clear the
     per-phase bookkeeping the way nextPhase does and check the once-per-BATTLE
     restriction on its own. */
  g.stratUsed = {}; g.stratTargets = {};
  ok(/once per battle/.test(g.useStratagem('insane', 0, { unit: b }) || ''),
     '15.04: not twice in a battle', g.useStratagem('insane', 0, { unit: b }));

  // the same stratagem twice in a phase, using one that is not once-per-battle
  const g2 = board([mk('A', ['INFANTRY', 'SMOKE']), mk('B', ['INFANTRY', 'SMOKE'])], [0, 0], 'shooting');
  g2.activePlayer = 1;                                   // smoke is used in the FOE's phase
  ok(g2.useStratagem('smoke', 0, { unit: g2.units[0] }) === null, 'Smokescreen is used');
  ok(/already used this phase/.test(g2.useStratagem('smoke', 0, { unit: g2.units[1] }) || ''),
     '15.01: the same stratagem cannot be used twice in one phase');

  // ...and one unit cannot be the target of two stratagems in a phase
  const g3 = board([mk('A', ['INFANTRY', 'SMOKE', 'GRENADES']), mk('Foe', ['INFANTRY'])], [0, 1], 'shooting');
  g3.activePlayer = 1;
  g3.useStratagem('smoke', 0, { unit: g3.units[0] });
  g3.activePlayer = 0;
  const err = g3.useStratagem('explosives', 0, { unit: g3.units[0], target: g3.units[1] });
  ok(/already used a stratagem this phase/.test(err || ''),
     '15.01: and one unit cannot be targeted by two in a phase', err);

  // CP is checked before anything happens
  const g4 = board([mk('A', ['INFANTRY'])], [0], 'fight');
  g4.cp = [0, 0];
  ok(/not enough CP/.test(g4.useStratagem('epic', 0, { unit: g4.units[0] }) || ''),
     'a stratagem you cannot pay for is refused');
}

/* ================= the windows each stratagem states ================= */
console.log('\n== 15.02-15.12 timing windows ==');
{
  const g = board([mk('A', ['INFANTRY'])], [0], 'shooting');
  ok(/only in the command phase/.test(g.useStratagem('insane', 0, { unit: g.units[0] }) || ''),
     'Insane Bravery is a Command phase stratagem');

  const g2 = board([mk('A', ['INFANTRY', 'SMOKE'])], [0], 'shooting');
  ok(/opponent/.test(g2.useStratagem('smoke', 0, { unit: g2.units[0] }) || ''),
     "Smokescreen is used in the OPPONENT's Shooting phase");

  const g3 = board([mk('A', ['INFANTRY'])], [0], 'movement');
  g3.activePlayer = 1; g3.round = 1;
  g3.units[0].inReserve = true;
  ok(/first battle round/.test(g3.useStratagem('ingress', 0, { unit: g3.units[0] }) || ''),
     '15.07: Rapid Ingress is not available in the first battle round');
  g3.round = 2;
  ok(g3.useStratagem('ingress', 0, { unit: g3.units[0] }) === null,
     'and is available from the second');
}

/* ================= the effects ================= */
console.log('\n== the effects ==');
{
  // 15.04 Insane Bravery: the roll succeeds automatically
  const g = board([mk('A', ['INFANTRY'])], [0]);
  const u = g.units[0];
  g.live = () => [];
  g.rand = () => 0.01;                                  // 2D6 = 2, a certain failure
  g.useStratagem('insane', 0, { unit: u });
  g.battleShockRoll(u);
  ok(u.battleShocked === false, '15.04: the battle-shock roll passes automatically');
  g.battleShockRoll(u);
  ok(u.battleShocked === true, 'and only once — the next roll is made normally');

  // 15.05 Explosives: 6D6, each 4+ a mortal wound
  const g2 = board([mk('Bombers', ['INFANTRY', 'GRENADES'], 5), mk('Foe', ['INFANTRY'], 10)], [0, 1], 'shooting');
  const [bomb, foe] = g2.units;
  foe.x = bomb.x + 5;                                    // within 8"
  g2.rand = () => 0.99;                                  // every D6 is a 6
  const before = foe.models;
  ok(g2.useStratagem('explosives', 0, { unit: bomb, target: foe }) === null, '15.05: Explosives resolves');
  ok(foe.models < before, 'and it costs the target models', [before, foe.models]);

  // ...and its range
  const g3 = board([mk('Bombers', ['INFANTRY', 'GRENADES'], 5), mk('Foe', ['INFANTRY'], 10)], [0, 1], 'shooting');
  g3.units[1].x = g3.units[0].x + 20;
  ok(/8"/.test(g3.useStratagem('explosives', 0, { unit: g3.units[0], target: g3.units[1] }) || ''),
     'a target more than 8" away is refused');

  // 15.02 Command Re-roll: the charge roll changes
  const g4 = board([mk('A', ['INFANTRY'])], [0], 'charge');
  const c = g4.units[0];
  c.chargeRoll = 4; c.chargeDice = [2, 2];
  g4.rand = () => 0.99;                                  // re-roll comes up 6+6
  ok(g4.useStratagem('reroll', 0, { unit: c }) === null, '15.02: the charge roll is re-rolled');
  ok(c.chargeRoll === 12, 'and the new roll replaces it', c.chargeRoll);

  // 15.06 Crushing Impact
  const g5 = board([mk('Tank', ['VEHICLE'], 1, { t: 9, w: 12 }), mk('Foe', ['INFANTRY'], 10)], [0, 1], 'charge');
  const [tank, victim] = g5.units;
  victim.x = tank.x + 1;                                 // engaged
  tank.charged = true;
  g5.rand = () => 0.99;                                  // every die is a 6 -> six mortal wounds
  const vBefore = victim.models;
  ok(g5.useStratagem('crushing', 0, { unit: tank }) === null, '15.06: Crushing Impact resolves');
  ok(victim.models < vBefore, 'and the enemy takes mortal wounds', [vBefore, victim.models]);

  // 15.10 Smokescreen gives cover for that phase
  const g6 = board([mk('A', ['INFANTRY', 'SMOKE'])], [0], 'shooting');
  g6.activePlayer = 1;
  g6.useStratagem('smoke', 0, { unit: g6.units[0] });
  ok(g6.units[0].smokescreen === 'shooting', '15.10: the unit is marked as veiled for this phase');
}

/* ================= 15.08/15.09 Fire Overwatch snap shooting ================= */
console.log('\n== 15.08 Fire Overwatch, 15.09 snap shooting ==');
{
  const g = board([mk('Guns', ['INFANTRY'], 10), mk('Foe', ['INFANTRY'], 10)], [0, 1], 'movement');
  const [guns, foe] = g.units;
  foe.x = guns.x + 10;
  g.activePlayer = 1;                                    // the opponent's Movement phase
  g.hasLos = () => true; g.hasCover = () => false;
  let need = null;
  const realResolve = Game.prototype.resolveAttacks;
  Game.prototype.resolveAttacks = function (att, tgt, weps, melee, opts) {
    need = att.snapShooting;                             // what the sequence sees
    return realResolve.call(this, att, tgt, weps, melee, opts);
  };
  const err = g.useStratagem('overwatch', 0, { unit: guns, target: foe });
  Game.prototype.resolveAttacks = realResolve;
  ok(err === null, '15.08: Fire Overwatch shoots', err);
  ok(need === true, '15.09: and the attack is resolved as snap shooting');
  ok(guns.snapShooting === false, 'the flag does not outlive the volley');
}

/* ============ who SPENDS the CP on a when:'foe' stratagem ============
   Every check above passes the reacting player explicitly, because whoever wrote
   it knew which seat was acting. js/ui.js did not: its click handler passed
   g.activePlayer for every stratagem, so all five when:'foe' entries were listed,
   clickable and impossible -- the engine refused each with "only in your
   opponent's turn" and the panel showed that as though the unit were at fault.
   Rapid Ingress is the one a person notices, because holding units back is the
   entire reason to take it.

   This is the sixth implemented-tested-unreachable defect here, and the first no
   suite could have caught: the engine contract was already correct AND already
   covered, by the checks above. What follows pins it from the caller's side --
   for every foe stratagem the ACTIVE player must be refused on turn ownership.
   If one of these ever passes, the UI's rule for choosing who pays must change
   with it. */
console.log("\n== when:'foe' stratagems are paid for by the REACTING player ==");
{
  for (const s of STRATAGEMS.filter(x => x.when === 'foe')) {
    const g = board([mk('A', ['INFANTRY'], 5), mk('B', ['INFANTRY'], 5)], [0, 1], s.phase);
    g.activePlayer = 0;
    g.cp = [6, 6];
    const err = g.useStratagem(s.id, 0, { unit: g.units[0], target: g.units[1] });
    ok(err === "only in your opponent's turn",
       `${s.name}: the active player is refused on turn ownership`, err);
    ok(g.cp[0] === 6, `${s.name}: and a refused stratagem costs nothing`, g.cp[0]);
  }
}


/* ========== a stratagem that FAILS must not charge for the privilege ==========
   canStratagem cannot see everything. A few resolvers do a late check of their
   own and refuse -- Fire Overwatch on a unit with no gun it can fire, a Raze
   action the mission does not offer -- and useStratagem used to deduct the CP
   and burn the once-per-battle flag BEFORE calling the resolver. The player paid,
   the error came back, and nothing happened.

   tools/validate.js found it as STRAT_CP_LEAK. The fix rolls the whole spend
   back, so a resolver added later inherits the behaviour without having to
   remember it. */
console.log('\n== a refused stratagem is free (15.01) ==');
{
  const g = board([mk('Mute', ['INFANTRY'], 5), mk('Foe', ['INFANTRY'], 5)], [0, 1], 'movement');
  const [mute, foe] = g.units;
  // strip every ranged weapon: Fire Overwatch passes canStratagem, then the
  // resolver finds nothing to fire and refuses
  mute.def = Object.assign({}, mute.def, {
    weapons: (mute.def.weapons || []).filter(w => w.type !== 'R') });
  g.activePlayer = 1;                       // 15.08 is used in the opponent's turn
  g.cp = [6, 6];

  const err = g.useStratagem('overwatch', 0, { unit: mute, target: foe });
  ok(typeof err === 'string' && /no ranged weapon/.test(err),
     'Fire Overwatch is refused when the unit has no gun it can fire', err);
  ok(g.cp[0] === 6, 'and the CP is refunded, not spent', g.cp[0]);

  // the once-per-battle bookkeeping must be rolled back too, or the refusal
  // silently consumes the only use of a once-per-battle stratagem
  const key = g.stratKey(0, 'overwatch');
  ok(!(g.stratUsed && g.stratUsed[key]),
     'and the stratagem is not marked as used', JSON.stringify(g.stratUsed || {}));

  // and it still works on a unit that CAN shoot, so the rollback did not break it
  const g2 = board([mk('Guns', ['INFANTRY'], 5), mk('Foe', ['INFANTRY'], 5)], [0, 1], 'movement');
  g2.units[1].x = g2.units[0].x + 10;
  g2.activePlayer = 1; g2.cp = [6, 6];
  g2.hasLos = () => true; g2.hasCover = () => false;
  const err2 = g2.useStratagem('overwatch', 0, { unit: g2.units[0], target: g2.units[1] });
  ok(err2 === null, 'a unit that can shoot still gets its Overwatch', err2);
  ok(g2.cp[0] === 5, 'and that one does cost 1 CP', g2.cp[0]);
}

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall stratagem checks passed');
