/* ---- Phase A conformance tests: C3, C4, C5, H4, M4 + charge distance ---- */
let fails = 0;
const ok = (c, l, x) => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${x !== undefined ? '  ' + x : ''}`); };

const D = o => Object.assign({ id: 'z', name: 'Z', role: 'Infantry', pts: 0, models: 1, base: 32,
  kw: [], m: 6, t: 4, sv: 3, w: 3, ld: 7, oc: 1, weapons: [], abilities: [] }, o);

function mkGame(defs) {
  FACTIONS.__test = defs;
  const army = { name: 'T', faction: '__test', units: defs.map(d => ({ defId: d.id, name: d.name })) };
  const g = new Game({ size: 2000, rounds: 5, missionId: 'takeandhold', deployId: 'dawn',
                       layoutId: 'l3', armies: [army, army] });
  g.terrain = [];                       // isolate from terrain effects (Phase B)
  g.units.forEach((u, i) => { u.deployed = true; u.x = 10 + i * 6; u.y = u.owner === 0 ? 10 : 34; });
  return g;
}
const place = (u, x, y) => { u.x = x; u.y = y; };

/* ============ C5 — engagement range is 2" ============ */
console.log('--- C5: engagement range 2" ---');
ok(typeof ENGAGEMENT_RANGE === 'number' && ENGAGEMENT_RANGE === 2, 'ENGAGEMENT_RANGE constant is 2', ENGAGEMENT_RANGE);
{
  const g = mkGame([D({ id: 'a', name: 'A' }), D({ id: 'b', name: 'B' })]);
  const [a] = g.units.filter(u => u.owner === 0);
  const [e] = g.units.filter(u => u.owner === 1);
  const setGap = gp => place(e, a.x + a.radius + e.radius + gp, a.y);
  place(a, 30, 22);
  setGap(1.5); ok(g.isEngaged(a), 'engaged at a 1.5" gap (was NOT under 1")');
  setGap(2.5); ok(!g.isEngaged(a), 'not engaged at a 2.5" gap');
  setGap(0.5); ok(g.isEngaged(a), 'engaged at a 0.5" gap');
  // canStandAt must refuse to end a move inside engagement range
  setGap(8);
  const err = g.canStandAt(a, e.x - a.radius - e.radius - 1.2, e.y);
  ok(!!err && /Engagement Range/.test(err), 'cannot end a move 1.2" from an enemy', err);
  ok(!g.canStandAt(a, e.x - a.radius - e.radius - 2.6, e.y), 'can end a move 2.6" away');
}

/* ============ charge distance (11.04) ============ */
console.log('\n--- charge: full distance to target ---');
{
  const g = mkGame([D({ id: 'a', name: 'A' }), D({ id: 'b', name: 'B' })]);
  g.gap = () => 8.5;
  ok(g.chargeNeed({}, [{}]) === 8.5, 'an 8.5" gap needs 8.5" (not 7.5")', g.chargeNeed({}, [{}]));
  g.gap = () => 0.9;
  ok(g.chargeNeed({}, [{}]) === 0.9, 'sub-inch gap still needs its full distance');
}

/* ============ C4 — shooting targets must be unengaged ============ */
console.log('\n--- C4: targets must be unengaged (04.02) ---');
{
  const gun = W('gun', 'R', { rng: 36, a: 2, sk: 3, s: 4, ap: 0, d: 1 });
  const pist = W('pistol', 'R', { rng: 12, a: 1, sk: 3, s: 4, ap: 0, d: 1, kw: ['Pistol'] });
  const cq = W('cqb', 'R', { rng: 12, a: 1, sk: 3, s: 4, ap: 0, d: 1, kw: ['Close-Quarters'] });
  const g = mkGame([D({ id: 'sh', name: 'Shooter', weapons: [gun, pist, cq] }),
                    D({ id: 'tg', name: 'Target' }), D({ id: 'br', name: 'Brawler' })]);
  const shooter = g.units.find(u => u.name === 'Shooter' && u.owner === 0);
  const target  = g.units.find(u => u.name === 'Target'  && u.owner === 1);
  const mine    = g.units.find(u => u.name === 'Brawler' && u.owner === 0);
  const other   = g.units.find(u => u.name === 'Brawler' && u.owner === 1);
  const targetB = g.units.find(u => u.name === 'Target'  && u.owner === 0);
  // park the irrelevant units far away
  [g.units.find(u => u.name === 'Shooter' && u.owner === 1), targetB].forEach(u => place(u, 5, 40));
  place(shooter, 30, 22); place(target, 30, 12); place(mine, 55, 40); place(other, 55, 5);

  ok(g.validTargets(shooter, gun).includes(target), 'unengaged target is shootable');

  // now lock the target in combat with one of OUR units
  place(mine, target.x + target.radius + mine.radius + 1, target.y);
  ok(g.isEngaged(target), 'target is engaged');
  ok(!g.validTargets(shooter, gun).includes(target), 'engaged target NOT shootable (was allowed in 10e)');

  // (engagement only ever exists between opposing units, so an enemy is "engaged"
  //  precisely when one of our own units is in contact with it)
  place(mine, 55, 40);
  ok(!g.isEngaged(target), 'combat ends when our unit withdraws');
  ok(g.validTargets(shooter, gun).includes(target), 'target is shootable again once disengaged');

  // an engaged shooter may use Pistols / Close-Quarters against what it is engaged with
  place(other, 5, 40);
  place(target, shooter.x + shooter.radius + target.radius + 1, shooter.y);
  ok(g.isEngaged(shooter), 'shooter is now engaged');
  /* M1 made shooting a TYPE selection, not a target filter (10.02, 10.04-10.07).
     An engaged shooter's only available type is close-quarters, and 10.06 lets
     that type shoot the unit it is engaged with — so validTargets alone no
     longer answers this. The refusal now lives at the weapon level, and callers
     combine the two (js/ai.js filters on weaponUsable before asking for
     targets). Asserted at both levels so the contract is pinned, not just the
     outcome. */
  ok(g.shootingTypes(shooter).every(t => t === 'close-quarters'),
     'an engaged shooter has only close-quarters shooting available',
     JSON.stringify(g.shootingTypes(shooter)));
  ok(!g.weaponUsable(shooter, gun), 'and a normal gun is not usable in it');
  ok(g.validTargets(shooter, pist).includes(target), 'engaged shooter CAN use a Pistol');
  ok(g.validTargets(shooter, cq).includes(target), '[CLOSE-QUARTERS] behaves as a Pistol (24.07)');
}

/* ============ C3 — one melee weapon per model ============ */
console.log('\n--- C3: one melee weapon + Extra Attacks (04.01) ---');
{
  const big = W('big axe', 'M', { a: 4, sk: 3, s: 8, ap: 2, d: 3 });
  const small = W('knife', 'M', { a: 2, sk: 4, s: 4, ap: 0, d: 1 });
  const extra = W('spikes', 'M', { a: 1, sk: 4, s: 4, ap: 0, d: 1, kw: ['Extra Attacks'] });
  const g = mkGame([D({ id: 'f', name: 'Fighter', weapons: [small, big, extra] })]);
  const u = g.units[0];
  ok(g.choosableMelee(u).length === 2, 'two choosable melee profiles (Extra Attacks excluded)', g.choosableMelee(u).length);
  ok(g.extraAttackWeapons(u).length === 1, 'one [Extra Attacks] weapon');
  ok(g.bestMelee(u) === big, 'best-profile default picks the big axe', g.bestMelee(u).n);
  const load = g.meleeLoadout(u, null);
  ok(load.length === 2 && load[0] === big && load[1] === extra,
     'loadout = chosen profile + Extra Attacks (NOT all three)', load.map(w => w.n).join('+'));
  const load2 = g.meleeLoadout(u, small);
  ok(load2[0] === small && load2.length === 2, 'an explicit choice is honoured', load2.map(w => w.n).join('+'));
}

/* ============ H4 — Fights First ============ */
console.log('\n--- H4: Fights First is an ability; charging grants it ---');
{
  const claw = W('claw', 'M', { a: 3, sk: 3, s: 5, ap: 1, d: 1 });
  const g = mkGame([
    D({ id: 'ff', name: 'Banshees', weapons: [claw], abilities: [{ n: 'Banshee Mask', d: 'This unit always has the Fights First ability.' }] }),
    D({ id: 'pl', name: 'Plain', weapons: [claw] })]);
  const ff = g.units.find(u => u.name === 'Banshees' && u.owner === 0);
  const pl = g.units.find(u => u.name === 'Plain' && u.owner === 0);
  ok(g.hasFightsFirst(ff), 'intrinsic Fights First detected from the ability text');
  ok(!g.hasFightsFirst(pl), 'a plain unit does not have it');
  pl.charged = true;
  ok(g.hasFightsFirst(pl), 'charging grants Fights First (11.04)');
  pl.charged = false;
  // ordering: while an intrinsic FF unit is pending, plain units may not fight
  const e1 = g.units.find(u => u.name === 'Plain' && u.owner === 1);
  place(ff, 30, 22); place(pl, 34, 22);
  place(e1, ff.x + ff.radius + e1.radius + 1, ff.y);
  /* 12.04 added the alternation state (fightStep / fightTurn), and canFightNow
     reads it. A fixture that positions units and asks the question directly has
     to enter the phase the way the engine does, or every unit is correctly
     refused because the sequence is still 'done' from construction. */
  g.phase = 'fight'; g.fightOrder();
  ok(g.isEngaged(ff) && g.canFightNow(ff), 'the Fights First unit may fight');
  const e2 = g.units.find(u => u.name === 'Banshees' && u.owner === 1);
  place(e2, pl.x + pl.radius + e2.radius + 1, pl.y);
  ok(g.isEngaged(pl) && !g.canFightNow(pl), 'plain unit must wait while a Fights First unit is pending');
  /* markFought is the engine's own "this unit has finished" call: it sets the
     flag AND advances the 12.04 sequence. Setting u.fought by hand leaves the
     step and the turn where they were, so the Fights First step never ends and
     the plain unit is correctly still refused. */
  g.markFought(ff); g.markFought(e2);
  ok(g.canFightNow(pl), 'once they have fought, the plain unit may fight',
     `step=${g.fightStep} turn=${g.fightTurn} pl.owner=${pl.owner}`);
}

/* ============ M4 — new abilities ============ */
console.log('\n--- M4: [CLEAVE X], [CLOSE-QUARTERS], [ONE SHOT] ---');
{
  const g = mkGame([D({ id: 'x', name: 'X' })]);
  const cleave = W('cleaver', 'M', { a: 3, sk: 3, s: 6, ap: 1, d: 1, kw: ['Cleave 1'] });
  const cleave2 = W('cleaver2', 'M', { a: 3, sk: 3, s: 6, ap: 1, d: 1, kw: ['Cleave 2'] });
  const att = { def: D({ models: 1 }), charged: false, models: 1 };
  const tgt10 = { def: D({ models: 10 }), models: 10 };
  const tgt4 = { def: D({ models: 4 }), models: 4 };
  g.gap = () => 0;
  ok(g.attackCount(att, cleave, tgt10).total === 3 + 2, '[CLEAVE 1] vs 10 models: 3 + 2 dice',
     g.attackCount(att, cleave, tgt10).total);
  ok(g.attackCount(att, cleave2, tgt10).total === 3 + 4, '[CLEAVE 2] vs 10 models: 3 + 4 dice',
     g.attackCount(att, cleave2, tgt10).total);
  ok(g.attackCount(att, cleave, tgt4).total === 3, '[CLEAVE 1] vs 4 models: no bonus',
     g.attackCount(att, cleave, tgt4).total);

  ok(hasKw({ kw: ['Close-Quarters'] }, 'Pistol'), '[CLOSE-QUARTERS] satisfies a Pistol check');
  ok(hasKw({ kw: ['Pistol'] }, 'Pistol'), '[PISTOL] still satisfies it');
  ok(!hasKw({ kw: ['Heavy'] }, 'Pistol'), 'an unrelated keyword does not');

  // [ONE SHOT] fires once per battle
  const os = W('rocket', 'R', { rng: 36, a: 1, sk: 2, s: 12, ap: 3, d: 6, kw: ['One Shot'] });
  const g2 = mkGame([D({ id: 'os', name: 'Launcher', weapons: [os] }), D({ id: 'v', name: 'Victim', w: 999 })]);
  const shooter = g2.units.find(u => u.name === 'Launcher' && u.owner === 0);
  const victim = g2.units.find(u => u.name === 'Victim' && u.owner === 1);
  g2.gap = () => 10; g2.hasLos = () => true;
  const r1 = g2.resolveAttacks(shooter, victim, [os], false);
  ok(r1.blocks.length === 1, 'first [ONE SHOT] use resolves');
  const r2 = g2.resolveAttacks(shooter, victim, [os], false);
  ok(r2.blocks.length === 0, 'second use is refused');
  ok(!g2.weaponUsable(shooter, os), 'weaponUsable reports it spent');
}

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall Phase A checks passed');
