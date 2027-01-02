#!/usr/bin/env node
/*
 * fxrun — abilities read off their wording (FX), conditional weapon abilities, and
 * mixed-weapon melee. Seeded and headless; needs no data/ directory.
 *
 * Every datasheet here is written in this file, in the wording 11th edition prints.
 */
const CTX = require('../tools/engine_ctx.js');
const E = CTX.engine(['Game', 'FACTIONS', 'MISSIONS', 'DEPLOYMENTS', 'TERRAIN_LAYOUTS'], ['data.js', 'engine.js', 'ai.js']);
const { Game, FACTIONS } = E;
let pass = 0, fail = 0;
const ok = (cond, label, detail) => { if (cond) pass++; else { fail++; console.log('    FAIL  ' + label + (detail ? '  ' + detail : '')); } };

const W = (n, type, o) => Object.assign({ n, type, rng: type === 'M' ? 0 : 24, a: 1, sk: 3, s: 4, ap: 0, d: 1, kw: [] }, o);
const def = (id, o) => Object.assign({ id, name: id, role: 'Infantry', pts: 100, models: 1, base: 32, kw: ['INFANTRY'],
                                       m: 6, t: 4, sv: 3, w: 2, ld: 6, oc: 1, weapons: [], abilities: [] }, o);
const unit = (d, o) => Object.assign({ def: d, name: d.name, models: d.models, owner: 0, charged: false, leaders: [], dead: false, deployed: true }, o);
const A = (n, d) => ({ n, d });

/* ---- 1. the reader -------------------------------------------------------------------- */
const rd = d => Game.readAbility(A('x', d));
let r = rd("If this unit made a charge move this turn, this unit's melee attacks have +1 S.");
ok(r.status === 'modelled' && r.fx[0].eff.str === 1 && r.fx[0].cond.charged && r.fx[0].phase === 'M', '+1 S on the charge');
r = rd("This unit's ranged attacks that target a MONSTER / VEHICLE unit have +1 to wound rolls.");
ok(r.fx[0].eff.wound === 1 && r.fx[0].phase === 'R' && r.fx[0].cond.tgtKw.includes('VEHICLE'), '+1 to wound against MONSTER / VEHICLE');
r = rd("Attacks that target this unit with a S greater than this unit's T have -1 to wound rolls.");
ok(r.fx[0].who === 'def' && r.fx[0].eff.wound === -1 && r.fx[0].cond.sGtT, 'defensive -1 to wound when S exceeds T');
r = rd('Ranged attacks that target this unit have -1 D .');
ok(r.fx[0].who === 'def' && r.fx[0].eff.dmg === -1 && r.fx[0].phase === 'R', 'defensive -1 Damage against shooting');
r = rd('Friendly Adeptus Custodes units (excluding Monster/Vehicle units) within 6" of this model can: Re-roll hit rolls of 1. Re-roll wound rolls of 1.');
ok(r.fx.length === 2 && r.fx[0].aura.r === 6 && r.fx[0].aura.notBig && r.fx[0].eff.rrHit === 1 && r.fx[1].eff.rrWound === 1, 'an aura with a bulleted list');
r = rd('While a friendly WORLD EATERS unit is within 6" of this unit, each time a model in that unit makes a melee attack that targets a unit (excluding MONSTERS and VEHICLES ), add 1 to the Hit roll. If that attack targets a unit (excluding MONSTERS and VEHICLES ) that is Below Half-strength, add 1 to the Wound roll as well.');
ok(r.fx.length === 2 && r.fx[0].eff.hit === 1 && !r.fx[0].cond.tgtHalf && r.fx[1].eff.wound === 1 && r.fx[1].cond.tgtHalf, 'two sentences keep their own conditions');
r = rd("If this unit made a charge move this turn, this unit's melee attacks have [Sustained Hits 1].");
ok(r.fx[0].eff.grant[0] === 'Sustained Hits 1', 'a granted weapon ability');
r = rd('Once per battle, at the start of the Fight phase, this model can use this ability. If it does, add 3 to the Attacks characteristic of melee weapons equipped by this model.');
ok(r.status === 'decision' && r.fx.length === 0, 'once per battle is reported as a decision and not applied');
r = rd('Each time this model makes a ranged attack that targets a unit within range of one or more objective markers, that attack has the [IGNORES COVER] ability.');
ok(r.status === 'unread' && r.fx.length === 0, 'a condition the engine cannot check is reported unread, not applied');
r = rd('This unit can make a surge move of up to D6".');
ok(r.status === 'other', 'an ability with no dice in it is left alone');

/* ---- 2. conditional weapon abilities ---------------------------------------------------- */
const gun = W('gun', 'R', { kw: ['Anti-MONSTER 3', 'Anti-VEHICLE 3'], kwIf: [{ kw: 'Lethal Hits', on: 'NON-MONSTER/VEHICLE' }] });
const tank = unit(def('tank', { kw: ['VEHICLE'] })), man = unit(def('man'));
ok(Game.weaponVs(gun, tank).kw.join() === 'Anti-VEHICLE 3', 'of two [ANTI-] the one the target answers to is kept', Game.weaponVs(gun, tank).kw.join());
ok(Game.weaponVs(gun, man).kw.includes('Lethal Hits'), '[LETHAL HITS: non-MONSTER/VEHICLE] applies to infantry');
ok(!Game.weaponVs(gun, tank).kw.includes('Lethal Hits'), '...and not to a vehicle');
const plain = W('plain', 'R');
ok(Game.weaponVs(plain, tank) === plain, 'an unconditional weapon comes back as itself');

/* ---- 3. mixed-weapon melee and effects, in a real game ---------------------------------- */
FACTIONS['FXRUN'] = [
  def('fx_zerks', { name: 'Berzerkers', models: 10, t: 5, kw: ['INFANTRY', 'WORLD EATERS'],
        weapons: [W('Chainblade', 'M', { a: 4, s: 5, ap: 1, bearers: 8 }), W('Eviscerator', 'M', { a: 3, s: 8, ap: 2, d: 2, bearers: 2 })],
        abilities: [A('Murderous Charge', "If this unit made a charge move this turn, this unit's melee attacks have +1 S.")],
        fx: [{ src: 'Relentless Rage', who: 'att', phase: 'M', aura: null, weapon: null, cond: {}, kwReq: ['WORLD EATERS'], eff: { att: 1 } }] }),
  def('fx_kharn', { name: 'Kharn', role: 'Character', t: 5, w: 5, kw: ['INFANTRY', 'CHARACTER', 'WORLD EATERS'],
        weapons: [W('Gorechild', 'M', { a: 8, sk: 2, s: 7, ap: 2, d: 3, bearers: 1 })],
        abilities: [A('Leader', 'This model can be attached to the following units: Berzerkers'),
                    A('Legendary Killer', 'While this model is leading a unit, each time a model in that unit makes a melee attack, re-roll a Hit roll of 1 and re-roll a Wound roll of 1.')],
        fx: [{ src: 'Relentless Rage', who: 'att', phase: 'M', aura: null, weapon: null, cond: {}, kwReq: ['WORLD EATERS'], eff: { att: 1 } }] }),
  def('fx_knight', { name: 'Knight', role: 'Vehicle', kw: ['VEHICLE'], t: 11, sv: 3, w: 26, inv: 5, invRanged: true, base: 170,
        weapons: [W('Sword – strike', 'M', { a: 4, s: 14, ap: 4, d: 'D6', bearers: 1, alt: 'sword' }), W('Sword – sweep', 'M', { a: 12, s: 9, ap: 3, d: 2, bearers: 1, alt: 'sword' })],
        abilities: [A('Thunderstrike', "This unit's ranged attacks that target a MONSTER / VEHICLE unit have +1 to wound rolls.")] })
];
const g = new Game({ size: 2000, rounds: 5, seed: 11, missionId: E.MISSIONS[0].id, deployId: E.DEPLOYMENTS[0].id, layoutId: E.TERRAIN_LAYOUTS[0].id,
  armies: [{ name: 'A', faction: 'FXRUN', units: [{ defId: 'fx_kharn', name: 'Kharn', leads: [1] }, { defId: 'fx_zerks', name: 'Berzerkers' }] },
           { name: 'B', faction: 'FXRUN', units: [{ defId: 'fx_knight', name: 'Knight' }] }] });
const host = g.units.find(u => u.owner === 0 && u.def.name === 'Berzerkers'), knight = g.units.find(u => u.owner === 1);
if (g.attachLeaders) g.attachLeaders();
const H = g.units.find(u => u.owner === 0 && u.leaders && u.leaders.length) || host;
ok(H.leaders && H.leaders.length === 1, 'the leader attached');
const lo = g.meleeLoadout(H, null, knight).map(w => w.n);
ok(lo.length === 3, 'chainblades, eviscerators AND the leader fight', lo.join(' / '));
const fxm = Game.readFx(H.def).fx.filter(f => f.src === 'Relentless Rage');
ok(fxm.length === 1, 'an army rule on both datasheets counts once after attaching', String(fxm.length));
const cb = H.def.weapons.find(w => w.n === 'Chainblade');
H.charged = false;
ok(g.attackCount(H, cb, knight).total === 8 * 5, '8 bearers x (4 + 1 Relentless Rage) attacks', String(g.attackCount(H, cb, knight).total));
H.charged = true;
ok(g.fxWeapon(H, knight, cb, true).s === 6, 'Murderous Charge: S5 becomes S6 on the charge');
ok(g.fxWeapon(H, knight, cb, true)._fx.rrHit === 1, "the leader's re-rolls reach the bodyguard's weapons");
H.charged = false;
ok(g.fxWeapon(H, knight, cb, true).s === 5, '...and not otherwise');
const kl = g.meleeLoadout(knight, null, H).map(w => w.n), kk = g.meleeLoadout(knight, null, knight).map(w => w.n);
ok(kl[0] === 'Sword – sweep' && kk[0] === 'Sword – strike', 'strike or sweep is chosen against the target', kl[0] + ' / ' + kk[0]);
// a ranged-only invulnerable save does nothing in melee: AP-4 into a 3+ with a 5++ must save on nothing
let saved = 0, n = 0;
for (let i = 0; i < 300; i++) {
  const rep = g.resolveAttacks(H, knight, [W('test', 'M', { a: 1, sk: 2, s: 20, ap: 4, d: 1, bearers: 1 })], true, { attacks: 1 });
  for (const st of rep.blocks.flatMap(b => b.steps).filter(s => /^Saving/.test(s.label))) for (const d of st.dice) { n++; if (d.res === 'pass') saved++; }
  knight.dead = false; if (knight.groups) knight.groups.forEach(x => { x.cur = x.w; x.n = Math.max(1, x.n); });
}
ok(n > 50 && saved === 0, 'an invulnerable save "against ranged attacks only" is not used in melee', `${saved}/${n}`);

console.log(`fxrun: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
