/* Deadly Demise (24.08), and the detachment stratagems of four more armies (js/armyrules.js), each
 * on a table small enough to check by hand.
 *
 *   core 24.08          a destroyed model with the ability, a 6, and everything within 6"
 *   core 15.01          one stratagem on a unit in a phase
 *   Freeblade Company   re-rolls for a Knight alone; -1 to wound for one shot at; a flat advance;
 *                       a wreck that goes off on a 4+
 *   Medusa's Wrath      Sustained Hits and +1 to wound; a Feel No Pain against mortal wounds; a wreck
 *                       that always goes off; a vehicle that shoots back
 *   Phobos Shadow Force +1 Strength and Lethal Hits from hiding; a snared objective
 *   Custodes            -1 Damage for Terminators; +2 to charge after coming down; re-rolls near a
 *                       Dreadnought; shooting after a fall back; -1 to an enemy charge
 *   Orks                re-rolls against flyers; a plane that comes down on somebody; battle-shock
 *                       after a Wagon's charge; a fall back made desperate
 *
 * The armies are invented and carry ability NAMES only; no rule text is in this file.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ARMY_RULES = require(ROOT + '/js/armyrules.js');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map, WeakMap, ARMY_RULES });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };
const R = ARMY_RULES;

const FIST = { n: 'Fists', type: 'M', a: '2', sk: 4, s: 4, ap: 0, d: '1', kw: [] };
const GUN  = { n: 'Gun', type: 'R', rng: 24, a: '4', sk: 3, s: 5, ap: 0, d: '1', kw: [] };
const BOLT = { n: 'Bolt', type: 'R', rng: 24, a: '4', sk: 3, s: 5, ap: 1, d: '1', kw: [] };
const LANCE = { n: 'Lance', type: 'R', rng: 48, a: '2', sk: 3, s: 14, ap: 3, d: '6', kw: [] };
const F = n => ({ n, d: '', src: 'Faction' }), A = n => ({ n, d: '', src: 'Datasheet' });
const D = o => Object.assign({ role: 'Infantry', pts: 100, models: 5, base: 32, kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 2,
                               ld: 7, oc: 1, weapons: [FIST, GUN], abilities: [] }, o);
const ONE = o => D(Object.assign({ models: 1, w: 12, t: 10, base: 100, role: 'Vehicle' }, o));
const FOE   = D({ id: 'fo', name: 'Foe', models: 10 });
const FOE2  = D({ id: 'f2', name: 'Other Foe', models: 10 });
const SOFT  = D({ id: 'so', name: 'Soft', models: 10, sv: 6 });
const FLYER = D({ id: 'fy', name: 'Flyer', models: 3, w: 4, kw: ['INFANTRY', 'FLY'] });
const TANK  = ONE({ id: 'tk', name: 'Tank', kw: ['VEHICLE'], weapons: [LANCE], abilities: [A('Deadly Demise D3')] });
const BOMB  = ONE({ id: 'bm', name: 'Bomb', kw: ['VEHICLE'], abilities: [A('Deadly Demise 1')] });
// Knights
const IK = ['VEHICLE', 'WALKER', 'IMPERIAL KNIGHTS'], CC = F('Code Chivalric');
const KNIGHT  = ONE({ id: 'kn', name: 'Knight', w: 22, t: 12, kw: IK.concat('TITANIC'), abilities: [CC, A('Deadly Demise D6')] });
const ARMIGER = ONE({ id: 'ar', name: 'Armiger', kw: IK.concat('ARMIGER'), abilities: [CC, A('Deadly Demise D3')] });
// Space Marines
const AA = ['ADEPTUS ASTARTES'], CD = F('Combat Doctrines');
const SQUAD   = D({ id: 'sq', name: 'Squad', kw: ['INFANTRY'].concat(AA), abilities: [CD] });
const PHOBOS  = D({ id: 'ph', name: 'Phobos', kw: ['INFANTRY', 'PHOBOS'].concat(AA), abilities: [CD] });
const SPEEDER = ONE({ id: 'sp', name: 'Speeder', kw: ['VEHICLE'].concat(AA), weapons: [BOLT], abilities: [CD, A('Deadly Demise D3')] });
// Custodes
const AC = ['ADEPTUS CUSTODES'], MK = F("Martial Ka'tah");
const TERMS  = D({ id: 'tm', name: 'Terminators', models: 3, w: 4, kw: ['INFANTRY', 'TERMINATOR'].concat(AC), abilities: [MK] });
const GUARD  = D({ id: 'gd', name: 'Guard', models: 3, w: 3, kw: ['INFANTRY'].concat(AC), abilities: [MK] });
const DREAD  = ONE({ id: 'dr', name: 'Dreadnought', kw: ['VEHICLE', 'WALKER', 'DREADNOUGHT'].concat(AC), abilities: [MK] });
// Orks
const OK = ['ORKS'], WG = F('Waaagh!');
const JET   = ONE({ id: 'jt', name: 'Jet', kw: ['VEHICLE', 'AIRCRAFT', 'FLY'].concat(OK), abilities: [WG, A('Deadly Demise D3')] });
const WAGON = ONE({ id: 'wg', name: 'Wagon', kw: ['VEHICLE', 'WAGON', 'BEAST SNAGGA'].concat(OK), abilities: [WG] });
const SNAGGA = D({ id: 'sn', name: 'Snaggas', models: 10, kw: ['INFANTRY', 'BEAST SNAGGA'].concat(OK), abilities: [WG] });
// a leader with the ability, for the attached case
const HOST  = D({ id: 'ho', name: 'Host', models: 5, w: 1 });
const BOSS  = D({ id: 'bo', name: 'Boss', models: 1, w: 4, kw: ['INFANTRY', 'CHARACTER'], abilities: [A('Leader'), A('Deadly Demise D3')] });

function game(mine, theirs, o) {
  o = o || {};
  FACTIONS.__osA = mine; FACTIONS.__osB = theirs;
  const army = (f, defs, det) => ({ name: f, faction: f, detachments: det || [], units: defs.map((d, i) => { const L = f === '__osA' ? o.leads : o.leadsB; return Object.assign({ defId: d.id, name: d.name }, (L && L[i] != null) ? { leads: [L[i]] } : {}); }) });
  const g = new Game({ size: 2000, rounds: 5, seed: o.seed || 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
                       armies: [army('__osA', mine, o.detA), army('__osB', theirs, o.detB)], armyRules: o.rules === undefined ? 'full' : o.rules });
  g.ruleChooser = o.chooser || ((gg, p, q) => q.rule !== 'strat' ? undefined : q.options ? q.options[0] : true);
  AI.deployAll(g);
  g.areas = []; g._features = null; g.objectives = [];
  g.cp = [o.cp == null ? 3 : o.cp, o.cpB == null ? 3 : o.cpB];
  g.units.forEach((u, i) => put(u, 4 + 6 * i, u.owner ? 40 : 4));       // everybody far apart until a test says otherwise
  return g;
}
const unit = (g, name, owner) => g.units.find(u => u.name === name && u.owner === owner);
function put(u, x, y) { u.x = x; u.y = y; u.deployed = true; u.inReserve = false; u.embarkedIn = null; u._pts = null; u._ptKey = null; u._spC = null; u._spF = null; }
const at = (g, p, phase, turn) => { g.activePlayer = p; g.phase = phase; if (turn != null) g.turnNo = turn; g.stratTargets = {}; };
const said = (g, what) => g.log.some(l => JSON.stringify(l).includes(what));
const wounds = u => Game.ensureGroups(u).reduce((s, x) => s + Math.max(0, (x.n - 1) * x.w + x.cur), 0);
const dice = (g, v) => { g.rand = () => (v - 0.5) / 6; };                // every D6 shows v
const kill = (g, u) => g.applyDamage(u, [], 999);
AI.CFG.pvp = false;

/* ================================================================ 24.08 */
console.log('== Deadly Demise ==');
{
  const g = game([TANK, FOE2], [FOE, FOE2], { detA: [], detB: [] });
  const t = unit(g, 'Tank', 0), mine = unit(g, 'Other Foe', 0), near = unit(g, 'Foe', 1), far = unit(g, 'Other Foe', 1);
  put(t, 20, 20); put(mine, 20, 25); put(near, 24, 20); put(far, 40, 20);
  const w0 = [mine, near, far].map(wounds);
  dice(g, 5); kill(g, t);
  ok(t.dead && wounds(near) === w0[1] && g.rules.demise.rolls === 1 && g.rules.demise.blasts === 0, 'a 5 is not a 6: one roll, no blast');
  ok(said(g, 'Deadly Demise (24.08)'), 'and the log says the roll was made');
}
{
  const g = game([TANK, FOE2], [FOE, FOE2], { detA: [], detB: [] });
  const t = unit(g, 'Tank', 0), mine = unit(g, 'Other Foe', 0), near = unit(g, 'Foe', 1), far = unit(g, 'Other Foe', 1);
  put(t, 20, 20); put(mine, 20, 25); put(near, 24, 20); put(far, 40, 20);
  const w0 = [mine, near, far].map(wounds);
  dice(g, 6); kill(g, t);
  ok(g.rules.demise.blasts === 1, 'on a 6 it goes off');
  ok(wounds(near) === w0[1] - 3, 'an enemy unit within 6" suffers D3 mortal wounds, a 6 making 3', w0[1] - wounds(near));
  ok(wounds(mine) === w0[0] - 3, 'and so does a friendly one', w0[0] - wounds(mine));
  ok(wounds(far) === w0[2], 'a unit further off is untouched');
}
{
  const g = game([BOMB], [FOE], { detA: [], detB: [] });
  const b = unit(g, 'Bomb', 0), f = unit(g, 'Foe', 1);
  put(b, 20, 20); put(f, 24, 20);
  const w0 = wounds(f); dice(g, 6); kill(g, b);
  ok(wounds(f) === w0 - 1, 'a fixed number is that number', w0 - wounds(f));
}
{
  const g = game([TANK], [FOE], { detA: [], detB: [], rules: true });
  const t = unit(g, 'Tank', 0), f = unit(g, 'Foe', 1);
  put(t, 20, 20); put(f, 24, 20);
  const w0 = wounds(f); dice(g, 6); kill(g, t);
  ok(wounds(f) === w0 && !g.rules.demise, 'with army rules at the first level it is not played');
}
{
  const g = game([HOST, BOSS], [FOE], { detA: [], detB: [], leads: { 1: 0 } });
  const h = g.units.find(u => u.owner === 0 && !u.merged), f = unit(g, 'Foe', 1);
  put(h, 20, 20); put(f, 24, 20);
  ok(!!(h.leaders && h.leaders.length === 1), 'a leader with the ability joins a unit without it');
  dice(g, 6);
  g.applyDamage(h, [], 3);
  ok(!g.rules.demise, 'three of the bodyguard fall: no roll, the ability is the leader\'s');
  const w0 = wounds(f);
  g.applyDamage(h, [], 2 + 4);
  ok(h.dead && g.rules.demise && g.rules.demise.rolls === 1, 'the leader falls with the last of them: one roll');
  ok(wounds(f) === w0 - 3, 'and the blast lands', w0 - wounds(f));
}

/* ============================== A.08, 24.08 variants, 24.17, 24.24, 08.01-08.04, 09.06 */
console.log('== destroyed by an attack; the other printed forms; Hover; Lone Operative; the Command phase in order ==');
{
  const SPIKE = { n: 'Spike', type: 'R', rng: 48, a: '2', sk: 3, s: 14, ap: 4, d: '6', kw: [] };
  const SHOOTER = D({ id: 'sh', name: 'Shooter', models: 5, weapons: [SPIKE] });
  const g = game([SHOOTER], [TANK, FOE], { detA: [], detB: [] });
  const s = unit(g, 'Shooter', 0), t = unit(g, 'Tank', 1), f = unit(g, 'Foe', 1);
  put(s, 20, 20); put(t, 40, 20); put(f, 44, 20); at(g, 0, 'shooting', 2);
  dice(g, 6);
  let rolledWhenItFell = null;
  const inner = g.applyDamage.bind(g);
  g.applyDamage = function (u, ...rest) { const r = inner(u, ...rest); if (u === t && t.dead && rolledWhenItFell === null) rolledWhenItFell = !!g.rules.demise; return r; };
  const w0 = wounds(f);
  g.resolveAttacks(s, t, [SPIKE], false);
  ok(t.dead && rolledWhenItFell === false, 'A.08: a model destroyed by an attack does not roll for Deadly Demise as it falls');
  ok(g.rules.demise && g.rules.demise.rolls === 1 && wounds(f) === w0 - 3, 'it rolls once the attacking unit\'s attacks are resolved, and the blast lands then', w0 - wounds(f));
}
{
  const HULK = ONE({ id: 'hk', name: 'Hulk', kw: ['VEHICLE'], abilities: [A('Deadly Demise 2D6')] }), TITAN = ONE({ id: 'tt', name: 'Titan', kw: ['VEHICLE'], abilities: [A('Deadly Demise 2D6+6')] });
  const BIGFOE = D({ id: 'bf', name: 'Big Foe', models: 20, w: 2 });
  const g = game([HULK, TITAN], [BIGFOE], { detA: [], detB: [] });
  const h = unit(g, 'Hulk', 0), tt = unit(g, 'Titan', 0), f = unit(g, 'Big Foe', 1);
  put(h, 20, 20); put(tt, 20, 50); put(f, 24, 20);
  let w0 = wounds(f); dice(g, 6); kill(g, h);
  ok(w0 - wounds(f) === 12, 'Deadly Demise 2D6 is two dice', w0 - wounds(f));
  put(tt, 28, 20); w0 = wounds(f); kill(g, tt);
  ok(w0 - wounds(f) === 18, 'and 2D6+6 is two dice and six', w0 - wounds(f));
}
{
  const FLY = ['VEHICLE', 'FLY'];
  const SKIMMER = ONE({ id: 'sk', name: 'Skimmer', m: 12, kw: FLY }), HOVERER = ONE({ id: 'hv', name: 'Hoverer', m: 12, kw: FLY, abilities: [A('Hover')] });
  const g = game([SKIMMER, HOVERER], [FOE], { detA: [], detB: [] });
  const a = unit(g, 'Skimmer', 0), b = unit(g, 'Hoverer', 0);
  a.skies = true; b.skies = true;
  ok(g.moveAllowance(a) === 10 && g.moveAllowance(b) === 12, '24.17 Hover: taking to the skies costs 2" of Move, and a unit that hovers nothing');
  const g1 = game([HOVERER], [FOE], { detA: [], detB: [], rules: true });
  const c = unit(g1, 'Hoverer', 0); c.skies = true;
  ok(g1.moveAllowance(c) === 10, 'below the second level of army rules it is not played');
}
{
  const AGENT = D({ id: 'ag', name: 'Agent', models: 1, w: 4, kw: ['INFANTRY', 'CHARACTER'], abilities: [A('Lone Operative')] });
  const SPY = D({ id: 'sy', name: 'Spy', models: 1, w: 4, kw: ['INFANTRY', 'CHARACTER'], abilities: [A('Lone Operative 18"')] });
  const LEADER = D({ id: 'ld', name: 'Leading Agent', models: 1, w: 4, kw: ['INFANTRY', 'CHARACTER'], abilities: [A('Leader'), A('Lone Operative')] });
  const g = game([FOE], [AGENT, SPY, HOST, LEADER], { detA: [], detB: [] });
  const s = unit(g, 'Foe', 0), ag = unit(g, 'Agent', 1), sy = unit(g, 'Spy', 1);
  put(s, 20, 20); put(ag, 36, 20); put(sy, 20, 36); at(g, 0, 'shooting', 2);
  const can = x => g.validTargets(s, GUN).includes(x);
  ok(!can(ag) && can(sy), '24.24 Lone Operative: not a target from more than 12" away; the 18" form is, at 15"');
  put(ag, 30, 20);
  ok(can(ag), 'from within 12" it is');
  put(sy, 20, 42);
  ok(!can(sy), 'and the 18" form is not a target from further than that');
  const g2 = game([FOE], [HOST, LEADER], { detA: [], detB: [] });
  ok(g2.units.filter(u => u.owner === 1 && !u.merged).length === 2, 'a lone operative that leads nothing stands alone');
  const s2 = unit(g2, 'Foe', 0), la = unit(g2, 'Leading Agent', 1);
  put(s2, 20, 20); put(la, 40, 20); at(g2, 0, 'shooting', 2);
  ok(!g2.validTargets(s2, GUN).includes(la), 'and is hidden by the ability');
  const g3 = game([FOE], [HOST, LEADER], { detA: [], detB: [], leadsB: { 1: 0 } });
  const host = g3.units.find(u => u.owner === 1 && !u.merged), s3 = unit(g3, 'Foe', 0);
  put(s3, 20, 20); put(host, 40, 20); at(g3, 0, 'shooting', 2);
  ok(g3.validTargets(s3, GUN).includes(host), 'part of an attached unit, it is not');
}
{
  const PACK = D({ id: 'pk2', name: 'Pack', models: 3, w: 3, kw: ['INFANTRY', 'WORLD EATERS'], abilities: [F('Blessings of Khorne')] });
  const LORD = D({ id: 'lo2', name: 'Bound Lord', models: 1, w: 6, kw: ['INFANTRY', 'WORLD EATERS', 'CHARACTER'], abilities: [F('Blessings of Khorne'), A('Leader'), A('Rage Eternal')] });
  const g = game([PACK, LORD], [FOE], { detA: ['Berzerker Warband'], detB: [], leads: { 1: 0 }, cp: 0, cpB: 0 });
  const h = g.units.find(u => u.owner === 0 && !u.merged);
  g.applyDamage(h, [], 6);                              // two of the three fall: half strength
  ok(h.models === 2, 'a pack of three and its lord, two of the pack destroyed');
  g.activePlayer = 0; g.phase = 'command'; dice(g, 1);
  g.startTurn();
  ok(g.cp[0] === 1 && g.cp[1] === 1, '08.02: both players gain a Command point');
  ok(h.battleShocked === true, '08.03: at half strength it tests for battle-shock, and 1+1 fails');
  ok(h.models === 3, '08.04: only then does Rage Eternal return a model, too late to spare it the test');
}
{
  const g = game([SQUAD], [FOE], { detA: [], detB: [] });
  const s = unit(g, 'Squad', 0);
  at(g, 0, 'movement', 2);
  g.remainStationary(s);
  ok(s.moveMode === 'stationary', '09.04: a unit that remains stationary has not moved');
  s.moveMode = null; g.rollAdvance(s); g.remainStationary(s);
  ok(s.moveMode === 'advance', '09.06: a unit whose advance roll was made has advanced, even if it then goes nowhere');
}

/* ================================================================ 15.01 */
console.log('== one stratagem on a unit in a phase ==');
{
  const g = game([KNIGHT], [FOE], { detA: ['Freeblade Company'], detB: [] });
  const k = unit(g, 'Knight', 0), f = unit(g, 'Foe', 1);
  put(k, 20, 20); put(f, 40, 20); at(g, 1, 'shooting', 3);
  R.onAttack(g, f, k, false);
  ok(g.cp[0] === 2 && g.stratTargets[k.uid], 'Survivor of Strife is used on the Knight');
  g.stratTargets[k.uid] = true; g.phase = 'fight'; g.activePlayer = 0; g.stratTargets = { [k.uid]: true };
  R.onAttack(g, k, f, true);
  ok(g.cp[0] === 2, 'a unit already the target of a stratagem this phase is not offered another');
}

/* ======================================================= Freeblade Company */
console.log('== Knights ==');
{
  const g = game([KNIGHT, ARMIGER], [FOE], { detA: ['Freeblade Company'], detB: [] });
  const k = unit(g, 'Knight', 0), a = unit(g, 'Armiger', 0), f = unit(g, 'Foe', 1);
  put(k, 20, 20); put(a, 20, 26); put(f, 40, 20); at(g, 0, 'shooting', 3);
  R.onAttack(g, k, f, false);
  ok(g.cp[0] === 3 && !g.fxFor(k, f, GUN, false).rrHit, 'a Knight with a friend within 9" is not offered Strength from Exile');
  put(a, 20, 40); k.selKey = null;
  R.onAttack(g, k, f, false);
  const e = g.fxFor(k, f, GUN, false);
  ok(g.cp[0] === 2 && e.rrHit === 1 && e.rrWound === 1, 'alone, it pays 1 CP and re-rolls hit rolls of 1 and wound rolls of 1');
  put(a, 20, 26);
  ok(!g.fxFor(k, f, GUN, false).rrHit, 'and loses them the moment a friend is within 9" again');
}
{
  const g = game([KNIGHT], [TANK, FOE], { detA: ['Freeblade Company'], detB: [] });
  const k = unit(g, 'Knight', 0), t = unit(g, 'Tank', 1), f = unit(g, 'Foe', 1);
  put(k, 20, 20); put(t, 40, 20); put(f, 40, 30);
  at(g, 0, 'shooting', 2); R.onAttack(g, t, k, false);
  ok(g.cp[0] === 3, 'Survivor of Strife is not offered in the Knight\'s own turn');
  at(g, 1, 'shooting', 3); t.selKey = null; R.onAttack(g, t, k, false);
  ok(g.cp[0] === 2, 'shot at in the other player\'s Shooting phase, the Knight pays 1 CP');
  ok(g.fxFor(t, k, LANCE, false).wound === -1, 'a Strength 14 shot at Toughness 12 wounds at -1');
  ok(g.fxFor(f, k, GUN, false).wound === 0, 'a Strength 5 shot does not');
}
{
  const g = game([KNIGHT, ARMIGER], [FOE], { detA: ['Freeblade Company'], detB: [] });
  const k = unit(g, 'Knight', 0), a = unit(g, 'Armiger', 0);
  at(g, 0, 'movement', 2);
  ok(R.advanceRoll(g, k, 2) === 6 && g.cp[0] === 2, 'Full Tilt: a Knight advances 6" without a roll, for 1 CP');
  ok(R.advanceRoll(g, a, 2) === 2 && g.cp[0] === 2, 'once a phase: the Armiger rolls as usual');
  at(g, 0, 'movement', 4);
  ok(R.advanceRoll(g, a, 2) === 9 && g.cp[0] === 1, 'next turn the Armiger takes it: 9"');
}
{
  const mk = (cp, v, who) => {
    const g = game([KNIGHT, ARMIGER], [FOE], { detA: ['Freeblade Company'], detB: [], cp });
    const k = unit(g, who, 0), f = unit(g, 'Foe', 1);
    put(k, 20, 20); put(f, 24, 20); at(g, 1, 'fight', 3);
    const w0 = wounds(f); dice(g, v); kill(g, k);
    return { g, lost: w0 - wounds(f) };
  };
  let r = mk(0, 4, 'Knight');
  ok(r.lost === 0, 'with no Command points a 4 is nothing');
  r = mk(3, 4, 'Knight');
  ok(r.lost === 4 && r.g.cp[0] === 2, 'Noble Sacrifice: a 4 sets the Knight off, D6 mortal wounds, 1 CP', r.lost);
  r = mk(3, 3, 'Knight');
  ok(r.lost === 0 && r.g.cp[0] === 2, 'a 3 does not, and the point is spent all the same');
  r = mk(3, 3, 'Armiger');
  ok(r.lost === 2, 'an Armiger goes off on a 3', r.lost);
}

{
  const LANCER  = ONE({ id: 'kl', name: 'Lancer', w: 22, t: 12, kw: IK.concat('TITANIC'), abilities: [CC, A("Lancer's Duty (Bondsman)")] });
  const PALADIN = ONE({ id: 'kp', name: 'Paladin', w: 22, t: 12, kw: IK.concat('TITANIC'), abilities: [CC, A("Paladin's Duty (Bondsman)")] });
  const ERRANT  = ONE({ id: 'ke', name: 'Errant', w: 22, t: 12, kw: IK.concat('TITANIC'), abilities: [CC, A("Errant's Duty (Bondsman)")] });
  const ARM2 = ONE({ id: 'a2', name: 'Armiger Two', kw: IK.concat('ARMIGER'), abilities: [CC] }), ARM3 = ONE({ id: 'a3', name: 'Armiger Three', kw: IK.concat('ARMIGER'), abilities: [CC] });
  const g = game([LANCER, PALADIN, ERRANT, ARMIGER, ARM2, ARM3], [FOE], { detA: ['Freeblade Company'], detB: [], chooser: (gg, p, q) => q.options ? q.options[0] : undefined });
  const [l, pa, e, a1, a2, a3] = ['Lancer', 'Paladin', 'Errant', 'Armiger', 'Armiger Two', 'Armiger Three'].map(n => unit(g, n, 0)), f = unit(g, 'Foe', 1);
  put(l, 10, 10); put(a1, 10, 18); put(pa, 30, 10); put(a2, 30, 18); put(e, 50, 10); put(a3, 50, 36); put(f, 30, 40);
  // the battle may already have had a Command phase, with the units where they were deployed
  [l, pa, e, a1, a2, a3].forEach(u => { u.duty = null; });
  at(g, 0, 'command', 2); R.commandAbilities(g, 0);
  ok(a1.duty && a1.duty.id === 'lancer' && R.chargeAfter(g, a1, 'advance') && !R.chargeAfter(g, a2, 'advance'), "Lancer's Duty: the Armiger within 12\" may charge after advancing");
  const x = g.fxFor(a2, f, GUN, false), m = g.fxFor(a2, f, FIST, true);
  ok(a2.duty.id === 'paladin' && x.grant.includes('Lethal Hits') && !x.grant.includes('Lance') && m.grant.includes('Lance'), "Paladin's Duty: Lethal Hits on every weapon, Lance on the melee ones");
  ok(!a3.duty && !R.assaultAll(g, a3), 'an Armiger more than 12" from its Knight gets nothing');
  put(a3, 50, 18); g.turnNo = 4; R.commandAbilities(g, 0);
  ok(a3.duty.id === 'errant' && R.assaultAll(g, a3), "Errant's Duty: every gun an Assault weapon");
  dice(g, 5); ok(R.advanceRoll(g, a3, 2) >= 5, 'and a low advance roll is made again');
  g.turnNo = 6;
  ok(!R.assaultAll(g, a3) && !R.chargeAfter(g, a1, 'advance'), 'a duty lasts until the next Command phase and no longer');
}

/* ================================================ Medusa's Wrath, Phobos */
console.log('== Space Marines ==');
{
  const g = game([SQUAD, SPEEDER], [FOE], { detA: ["Medusa's Wrath"], detB: [] });
  const s = unit(g, 'Squad', 0), v = unit(g, 'Speeder', 0), f = unit(g, 'Foe', 1);
  put(f, 30, 20); at(g, 0, 'shooting', 2);
  R.onAttack(g, s, f, false);
  let e = g.fxFor(s, f, GUN, false);
  ok(g.cp[0] === 2 && e.grant.includes('Sustained Hits 1') && e.wound === 0, 'Methodical Brutality: Sustained Hits 1 for infantry, and no more');
  R.onAttack(g, v, f, false);
  ok(g.cp[0] === 2, 'once a phase');
  at(g, 0, 'shooting', 4); R.onAttack(g, v, f, false);
  e = g.fxFor(v, f, GUN, false);
  ok(g.cp[0] === 1 && e.grant.includes('Sustained Hits 1') && e.wound === 1, 'a Vehicle has +1 to wound as well');
}
{
  const g = game([SQUAD], [FOE], { detA: ["Medusa's Wrath"], detB: [] });
  const s = unit(g, 'Squad', 0);
  at(g, 1, 'shooting', 3);
  const w0 = wounds(s); dice(g, 5);
  g.applyDamage(s, [], 4);
  ok(g.cp[0] === 2 && wounds(s) === w0, 'Spirits of Iron: 1 CP, and every mortal wound is shrugged off on a 5', w0 - wounds(s));
  dice(g, 4); g.applyDamage(s, [], 2);
  ok(g.cp[0] === 2 && wounds(s) === w0 - 2, 'it lasts the phase and is paid for once; a 4 saves nothing');
  at(g, 1, 'fight', 3); g.cp[0] = 0; dice(g, 6); g.applyDamage(s, [], 2);
  ok(wounds(s) === w0 - 4, 'next phase, with nothing to pay with, it is gone');
}
{
  const g = game([SPEEDER], [FOE], { detA: ["Medusa's Wrath"], detB: [], chooser: (gg, p, q) => q.rule === 'strat' ? q.id !== 'spirits' : undefined });
  const v = unit(g, 'Speeder', 0), f = unit(g, 'Foe', 1);
  put(v, 20, 20); put(f, 24, 20); at(g, 1, 'fight', 3);
  const w0 = wounds(f); dice(g, 2); kill(g, v);
  ok(g.cp[0] === 2 && w0 - wounds(f) === 1, 'Vengeful Animus: the wreck goes off without a 6 (D3 on a 2 is 1)', w0 - wounds(f));
}
{
  const g = game([SPEEDER], [SOFT], { detA: ["Medusa's Wrath"], detB: [] });
  const v = unit(g, 'Speeder', 0), f = unit(g, 'Soft', 1);
  put(v, 20, 20); put(f, 32, 20); at(g, 1, 'shooting', 3);
  dice(g, 5);
  const w0 = wounds(f); R.afterShot(g, f, v);
  ok(g.cp[0] === 2 && said(g, 'Power of the Machine Spirit') && wounds(f) === w0, 'the Speeder shoots back, snap shooting: 5s hit nothing');
  at(g, 1, 'shooting', 5); dice(g, 6);
  R.afterShot(g, f, v);
  ok(g.cp[0] === 1 && w0 - wounds(f) === 4, 'and 6s do: four shots, four wounds', w0 - wounds(f));
  at(g, 0, 'shooting', 6); const cp = g.cp[0];
  R.afterShot(g, f, v);
  ok(g.cp[0] === cp, 'not in its own Shooting phase');
}
{
  const g = game([PHOBOS, SQUAD], [FOE], { detA: ['Phobos Shadow Force'], detB: [] });
  const ph = unit(g, 'Phobos', 0), f = unit(g, 'Foe', 1);
  put(f, 30, 20); at(g, 0, 'shooting', 2);
  R.onAttack(g, ph, f, false);
  ok(g.cp[0] === 3, 'a Phobos unit in the open is not offered Strike from the Shadows');
  g.isHidden = u => u === ph; ph.selKey = null;
  R.onAttack(g, ph, f, false);
  const e = g.fxFor(ph, f, GUN, false);
  ok(g.cp[0] === 2 && e.str === 1 && e.grant.includes('Lethal Hits'), 'hidden, it pays 1 CP for +1 Strength and Lethal Hits');
}
{
  const g = game([PHOBOS], [FOE, FOE2], { detA: ['Phobos Shadow Force'], detB: [] });
  const ph = unit(g, 'Phobos', 0), f = unit(g, 'Foe', 1), f2 = unit(g, 'Other Foe', 1);
  const area = { x: 20, y: 22, w: 16, h: 16, poly: null, features: [] }; g.areas.push(area);
  const o = { id: 0, area, kind: 'noman', x: 20, y: 22, held: 0, secured: null }; g.objectives = [o];
  put(ph, 22, 24); put(f, 50, 24); put(f2, 50, 34);
  at(g, 0, 'movement', 2); R.endPhase(g);
  ok(g.cp[0] === 2 && o.snared === 0, 'Mortis Snares: at the end of its Movement phase the objective it holds is snared');
  at(g, 0, 'movement', 2); R.onMoveEnd(g, ph);
  ok(o.snared === 0, 'its own side walks on it freely');
  put(f, 50, 24); R.onMoveEnd(g, f);
  ok(o.snared === 0 && wounds(f) === 20, 'an enemy unit that ends a move elsewhere sets nothing off');
  put(f, 30, 30); const w0 = wounds(f); dice(g, 4); R.onMoveEnd(g, f);
  ok(o.snared == null && w0 - wounds(f) === 4, 'one that ends a move on it takes D6 mortal wounds on a 2+, and the snare is spent', w0 - wounds(f));
  const saved = Game.deserialise(JSON.parse(JSON.stringify(g.serialise())));
  ok(saved.objectives[0].snared == null, 'a saved battle remembers that');
}

/* ================================================================ Custodes */
console.log('== Custodes ==');
{
  const g = game([TERMS, GUARD], [TANK, FOE], { detA: ['Lions of the Emperor'], detB: [] });
  const t = unit(g, 'Terminators', 0), gd = unit(g, 'Guard', 0), tk = unit(g, 'Tank', 1), f = unit(g, 'Foe', 1);
  put(t, 20, 20); put(gd, 20, 30); put(tk, 40, 20); put(f, 40, 30); at(g, 1, 'shooting', 3);
  R.onAttack(g, tk, gd, false);
  ok(g.cp[0] === 3, 'Vigil Unending is for Terminators only');
  R.onAttack(g, tk, t, false);
  ok(g.cp[0] === 1 && g.fxFor(tk, t, LANCE, false).dmg === -1, '2 CP: -1 Damage from the unit that targeted them');
  R.onAttack(g, f, t, false);
  ok(g.fxFor(f, t, GUN, false).dmg === 0, 'and not from the next one to shoot');
}
{
  const g = game([TERMS], [FOE], { detA: ['Lions of the Emperor'], detB: [] });
  const t = unit(g, 'Terminators', 0), f = unit(g, 'Foe', 1);
  put(t, 20, 20); put(f, 30, 20); at(g, 0, 'charge', 4);
  ok(R.chargeBonus(g, t) === 0 && g.cp[0] === 3, 'Terminators that walked get nothing on the charge');
  t.arrivedTurnNo = 4;
  ok(R.chargeBonus(g, t) === 2 && g.cp[0] === 2, 'Fury of the Emperor: +2 for 1 CP in the turn they arrive');
}
{
  const g = game([DREAD, GUARD, TERMS], [FOE], { detA: ['Might of the Moritoi'], detB: [] });
  const d = unit(g, 'Dreadnought', 0), gd = unit(g, 'Guard', 0), t = unit(g, 'Terminators', 0), f = unit(g, 'Foe', 1);
  put(d, 20, 20); put(gd, 20, 25); put(t, 20, 42); put(f, 34, 20); at(g, 0, 'shooting', 2);
  R.onAttack(g, t, f, false);
  ok(g.cp[0] === 3, 'Honoured Interred is not offered to a unit with no Dreadnought within 6"');
  R.onAttack(g, gd, f, false);
  ok(g.cp[0] === 2 && g.fxFor(gd, f, GUN, false).rrHit === 1, '1 CP: Custodes within 6" of the Dreadnought re-roll hit rolls of 1');
  ok(g.fxFor(d, f, GUN, false).rrHit === 1, 'the Dreadnought too');
  ok(!g.fxFor(t, f, GUN, false).rrHit, 'a unit further off does not');
}
{
  const g = game([GUARD], [FOE], { detA: ['Solar Watch'], detB: [] });
  const gd = unit(g, 'Guard', 0);
  at(g, 0, 'movement', 2);
  ok(!R.shootAfterFallBack(g, gd), 'a unit that fell back cannot shoot');
  R.onFallBack(g, gd);
  ok(g.cp[0] === 2 && R.shootAfterFallBack(g, gd), "At Spear's Length: 1 CP and it can");
  g.turnNo = 4;
  ok(!R.shootAfterFallBack(g, gd), 'for that turn only');
}
{
  const g = game([GUARD], [FOE, FOE2], { detA: ['Solar Watch'], detB: [] });
  const gd = unit(g, 'Guard', 0), f = unit(g, 'Foe', 1), f2 = unit(g, 'Other Foe', 1);
  put(gd, 20, 20); put(f, 29, 20); put(f2, 50, 40); at(g, 1, 'charge', 3);
  ok(R.chargeBonus(g, f2) === 0 && g.cp[0] === 2, 'Gravimetric Grenade: thrown at the unit in reach as the first charge of the phase is rolled');
  ok(R.chargeBonus(g, f) === -1, 'the unit it was thrown at has -1 to its charge roll');
  ok(g.cp[0] === 2, 'one grenade a phase');
}

/* ==================================================================== Orks */
console.log('== Orks ==');
{
  const g = game([JET], [FLYER, FOE], { detA: ['Flyboyz'], detB: [] });
  const j = unit(g, 'Jet', 0), fl = unit(g, 'Flyer', 1), f = unit(g, 'Foe', 1);
  put(j, 20, 20); put(fl, 34, 20); put(f, 34, 30); at(g, 0, 'shooting', 2);
  R.onAttack(g, j, f, false);
  ok(g.cp[0] === 3, 'Long, Uncontrolled Bursts is not offered against a target on foot');
  j.selKey = null; R.onAttack(g, j, fl, false);
  ok(g.cp[0] === 2 && g.fxFor(j, fl, GUN, false).rrHit === 'all', 'against a target that can Fly: 1 CP and hit rolls are re-rolled');
}
{
  const g = game([JET], [FOE, FOE2], { detA: ['Flyboyz'], detB: [] });
  const j = unit(g, 'Jet', 0), f = unit(g, 'Foe', 1), f2 = unit(g, 'Other Foe', 1);
  put(j, 20, 20); put(f, 29, 20); put(f2, 50, 40); at(g, 1, 'shooting', 3);
  const w0 = wounds(f); dice(g, 4); kill(g, j);
  ok(g.cp[0] === 2 && w0 - wounds(f) === 8, "Flyin' Headbutt: eight dice, a mortal wound for each 4+, on a unit within 12\"", w0 - wounds(f));
  ok(!g.rules.demise, 'in place of its Deadly Demise roll');
}
{
  const g = game([WAGON], [FOE, FOE2], { detA: ['Blitz Brigade'], detB: [] });
  const w = unit(g, 'Wagon', 0), f = unit(g, 'Foe', 1), f2 = unit(g, 'Other Foe', 1);
  put(w, 20, 20); put(f, 23.5, 20); put(f2, 50, 40); at(g, 0, 'charge', 2);
  dice(g, 4);                                            // 4 + 4 - 1 = 7, exactly Ld 7: holds
  R.onCharge(g, w, [f]);
  ok(g.cp[0] === 2 && said(g, 'Impending Krunch') && !f.battleShocked, 'Impending Krunch: the unit it charged tests at -1; 4+4-1 against Ld 7 holds');
  at(g, 0, 'charge', 4); dice(g, 3);
  R.onCharge(g, w, [f]);
  ok(f.battleShocked && !f2.battleShocked, '3+3-1 does not; a unit it is not engaged with is not tested');
}
{
  const g = game([SNAGGA], [FOE, TANK], { detA: ['Da Big Hunt'], detB: [] });
  const s = unit(g, 'Snaggas', 0), f = unit(g, 'Foe', 1), t = unit(g, 'Tank', 1);
  put(s, 20, 20); put(f, 23, 20); put(t, 20, 24.6); at(g, 1, 'movement', 3);
  ok(R.forceDesperate(g, f) && g.cp[0] === 2, "Where D'ya Fink You're Going?: a unit falling back from Beast Snaggas must make a desperate escape");
  ok(R.extraHazards(g, f) === null, 'infantry make no extra hazard rolls');
  at(g, 1, 'movement', 5);
  ok(R.forceDesperate(g, t) && R.extraHazards(g, t).count === 3, 'a Vehicle makes three more for the Beast Snagga unit it is engaged with');
  const g2 = game([SQUAD], [FOE], { detA: [], detB: [] });
  ok(!R.forceDesperate(g2, unit(g2, 'Foe', 1)), 'and nobody else can do it');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
