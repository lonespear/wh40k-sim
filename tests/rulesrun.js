/* The army rules (js/armyrules.js), each on a table small enough to check by hand.
 *
 *   World Eaters   the dice and what they can buy; the roll each battle round; the gifts' effects
 *   Orks           advance re-rolls, riled up, the war cry, leaders who rile, a wagon detachment
 *   Custodes       readied units, the stances and when each may be taken, the ward against mortals
 *   Knights        the oath, its three deeds, its three qualities, honour
 *   Space Marines  the three doctrines, once each; a detachment's single re-roll
 *
 * And the two things everything else in this project rests on: a game that was not asked to play
 * army rules plays none, and a game that was saves, loads and replays.
 *
 * The armies here are invented. They carry the NAMES of the faction abilities, which is all the
 * rules module reads to decide who has a rule; no rule text is in this file.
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

const AXE    = { n: 'Chainaxe', type: 'M', a: '3', sk: 3, s: 5, ap: 1, d: '1', kw: [] };
const FIST   = { n: 'Fists', type: 'M', a: '1', sk: 4, s: 4, ap: 0, d: '1', kw: [] };
const SPEAR  = { n: 'Spear', type: 'M', a: '5', sk: 2, s: 7, ap: 2, d: '2', kw: [] };
const GUN    = { n: 'Gun', type: 'R', rng: 24, a: '2', sk: 3, s: 4, ap: 1, d: '1', kw: [] };
const CANNON = { n: 'Cannon', type: 'R', rng: 48, a: '2', sk: 3, s: 9, ap: 2, d: 'D6', kw: [] };
const F = n => ({ n, d: '', src: 'Faction' });
const D = o => Object.assign({ role: 'Infantry', pts: 100, models: 5, base: 32, kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 2,
                               ld: 7, oc: 1, weapons: [FIST], abilities: [] }, o);
// World Eaters
const ZERK  = D({ id: 'zk', name: 'Zerks', models: 10, m: 6, weapons: [AXE], kw: ['INFANTRY', 'WORLD EATERS'], abilities: [F('Blessings of Khorne')] });
const ICON  = D({ id: 'ic', name: 'Icons', models: 10, weapons: [AXE, GUN], kw: ['INFANTRY', 'WORLD EATERS'],
                  abilities: [F('Blessings of Khorne'), { n: 'Icon of Khorne', d: '', src: 'Wargear' }] });
const LORD  = D({ id: 'ld', name: 'Lord', models: 1, w: 6, weapons: [AXE], kw: ['INFANTRY', 'CHARACTER', 'WORLD EATERS'],
                  abilities: [F('Blessings of Khorne'), { n: 'Favour', src: 'Enhancement',
                    d: 'On a Blessings of Khorne roll with this model on the table: re-roll up to two of the D6.' }] });   // invented wording; the module reads the number
const OLDWE = D({ id: 'ow', name: 'Stand-in', models: 5, weapons: [AXE], kw: ['INFANTRY', 'WORLD EATERS'], abilities: [F('Blessings of Khorne')],
                  fx: [{ src: 'Blessings of Khorne', who: 'att', phase: 'M', aura: null, weapon: null, cond: {}, kwReq: ['WORLD EATERS'],
                         eff: { grant: ['Sustained Hits 1', 'Lethal Hits'] }, approx: true }] });
// Orks
const BOYZ  = D({ id: 'bz', name: 'Boyz', models: 10, weapons: [AXE, GUN], kw: ['INFANTRY', 'ORKS', 'BEAST SNAGGA'], abilities: [F('Waaagh!')] });
const NOBZ  = D({ id: 'nz', name: 'Nobz', models: 5, inv: 4, weapons: [AXE], kw: ['INFANTRY', 'ORKS'], abilities: [F('Waaagh!')] });
const WAGON = D({ id: 'wg', name: 'Wagon', role: 'Vehicle', models: 1, base: 120, t: 10, w: 16, m: 10, weapons: [GUN, FIST], kw: ['VEHICLE', 'ORKS', 'WAGON'], abilities: [F('Waaagh!')] });
const BOSS  = D({ id: 'bs', name: 'Boss', models: 1, w: 8, weapons: [AXE], kw: ['INFANTRY', 'CHARACTER', 'ORKS'],
                  abilities: [F('Waaagh!'), { n: 'Banner (Once per battle, per army)', src: 'Datasheet',
                    d: 'Pick friendly units, no more than the current battle round number: they are riled up until the start of your next turn.' }] });   // invented wording
// Custodes
const GUARD = D({ id: 'gd', name: 'Guard', models: 4, t: 6, sv: 2, w: 4, inv: 4, weapons: [SPEAR, GUN], kw: ['INFANTRY', 'ADEPTUS CUSTODES'],
                  abilities: [F("Martial Ka\u2019tah"), F('Aegis of the Emperor')] });
// Knights
const KNIGHT = D({ id: 'kn', name: 'Knight', role: 'Vehicle', models: 1, base: 120, t: 12, w: 24, m: 10, oc: 10, weapons: [CANNON, SPEAR],
                   kw: ['VEHICLE', 'TITANIC', 'IMPERIAL KNIGHTS'], abilities: [F('Code Chivalric')] });
// Space Marines
const MARINE = D({ id: 'mr', name: 'Marines', models: 5, weapons: [GUN, FIST], kw: ['INFANTRY', 'ADEPTUS ASTARTES'], abilities: [F('Combat Doctrines')] });
const FATHER = D({ id: 'fa', name: 'Father', models: 1, w: 6, weapons: [GUN, FIST], kw: ['INFANTRY', 'CHARACTER', 'ADEPTUS ASTARTES', 'IRON FATHER FEIRROS'], abilities: [F('Combat Doctrines')] });
// and somebody with no army rule at all
const PLAIN = D({ id: 'pl', name: 'Plain', models: 10, weapons: [GUN, FIST] });
const HERO  = D({ id: 'hr', name: 'Hero', models: 1, w: 5, weapons: [FIST], kw: ['INFANTRY', 'CHARACTER'] });
const TANK  = D({ id: 'tk', name: 'Tank', role: 'Vehicle', models: 1, base: 120, t: 10, w: 14, weapons: [CANNON, FIST], kw: ['VEHICLE'] });

function game(mine, theirs, o) {
  o = o || {};
  FACTIONS.__ruA = mine; FACTIONS.__ruB = theirs;
  const army = (f, defs, det) => ({ name: f, faction: f, detachments: det || [], units: defs.map(d => ({ defId: d.id, name: d.name })) });
  const g = new Game({ size: 2000, rounds: 5, seed: o.seed || 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
                       armies: [army('__ruA', mine, o.detA), army('__ruB', theirs, o.detB)], armyRules: o.rules !== false });
  if (o.chooser) g.ruleChooser = o.chooser;
  if (o.raw) return g;
  AI.deployAll(g);
  g.areas = []; g._features = null; g.objectives = [];          // an empty table: nothing but the units
  return g;
}
const unit = (g, name, owner) => g.units.find(u => u.name === name && u.owner === owner);
const put = (u, x, y) => { u.x = x; u.y = y; u.deployed = true; u.inReserve = false; u.embarkedIn = null; u._pts = null; u._ptKey = null; u._spC = null; u._spF = null; };
const phase = (g, p, ph, round) => { g.activePlayer = p; g.phase = ph; if (round) g.round = round;
  g.units.forEach(u => { if (u.owner === p) { u.moveMode = null; u.shot = false; u.charged = false; u.chargeRoll = 0; u.advanceRoll = 0; u.noChargeThisTurn = false; u.arrivedThisTurn = false; } }); };
const txt = l => JSON.stringify(l);
const since = (g, mark) => { const i = g.log.indexOf(mark); return g.log.slice(0, i < 0 ? g.log.length : i); };   // the log is newest-first                              // a log entry, whatever its shape
const silent = () => undefined;                                  // a chooser that never answers: the module's plain defaults
AI.CFG.pvp = false;

/* ================================================================== off */
console.log('== a game that was not asked to play army rules plays none ==');
{
  const g = game([ZERK], [BOYZ], { rules: false });
  ok(g.rules === null, 'no `armyRules`: g.rules is null');
  const z = unit(g, 'Zerks', 0), b = unit(g, 'Boyz', 1);
  put(z, 20, 22); put(b, 26, 22);
  ok(g.fxFor(z, b, AXE, true).any === false, '  and the effects an army rule gives a datasheet never hold');
  ok(R.chargeBonus(g, z) === 0 && R.inv(g, b, 0) === 0 && R.pileMax(g, z, 3) === 3 && !R.riled(g, b), '  and every question the engine asks gets the old answer');
  const h = game([ZERK], [BOYZ]);
  ok(!!h.rules && !!h.rules.p[0].blessings && !!h.rules.p[1].waaagh && !h.rules.p[0].waaagh, '`armyRules: true`: each player has the rule its datasheets list, and only that');
  const k = game([PLAIN], [TANK]);
  ok(!!k.rules && Object.keys(R.NAMES).every(n => k.rules.p[0][n] === null && k.rules.p[1][n] === null), '  an army with no such ability has no rule');
}

/* ================================================================== World Eaters */
console.log('\n== World Eaters: what the dice can buy ==');
{
  const can = (dice, ids) => R.payable(dice, ids);
  ok(can([1, 2, 2, 2, 3, 4, 6, 6], ['warpblades', 'bloodlust']), 'the published example: two 6s and two 2s buy Warp Blades and Unbridled Bloodlust');
  ok(can([1, 1, 2, 2, 3, 4, 5, 6], ['bloodlust', 'invigoration']) && !can([1, 1, 2, 2, 3, 4, 5, 6], ['carnage']), 'a double 1 and a double 2: the two cheapest, and not the third');
  ok(can([3, 3, 3, 1, 2, 4, 5, 6], ['decapitating']) && can([3, 3, 3, 1, 2, 4, 5, 6], ['excellence']) && !can([3, 3, 3, 1, 2, 4, 5, 6], ['decapitating', 'excellence']),
     'one triple 3 buys either of the two dearest, and not both');
  ok(can([4, 4, 4, 4, 4, 1, 2, 3], ['excellence', 'warpblades']) && !can([4, 4, 4, 4, 1, 2, 3, 6], ['excellence', 'warpblades']), 'five 4s are a double and a triple; four are not');
  ok(can([6, 6, 1, 2, 3, 4, 5, 1], ['decapitating']) && !can([6, 6, 2, 3, 4, 5, 1, 1], ['decapitating', 'warpblades']), 'two 6s buy one of them, never two: no die is spent twice');
  ok(!can([1, 1, 2, 2, 3, 3, 4, 4], ['bloodlust', 'invigoration', 'carnage']) && !can([1, 1, 1, 1, 2, 3, 4, 5], ['bloodlust', 'bloodlust']), 'never three, and never the same one twice');
  ok(!can([1, 1, 1, 2, 3, 4, 5, 6], ['invigoration']) && can([1, 1, 1, 2, 3, 4, 5, 6], ['excellence']), 'three 1s are not a double 2, and are a triple of anything');
  const opts = R.blessingOptions([1, 2, 2, 2, 3, 4, 6, 6]);
  ok(opts.every(o => R.payable([1, 2, 2, 2, 3, 4, 6, 6], o)) && opts.some(o => o.length === 0) && opts.some(o => o.length === 2), 'every option offered is payable, and "nothing" is always one of them', opts.length + ' options');
}

console.log('\n== World Eaters: the roll ==');
{
  const asked = [];
  const chooser = (g, p, q) => { asked.push(q); if (q.rule === 'blessings' && q.kind === 'pick') return q.options.find(o => o.length === 2) || q.options[q.options.length - 1]; if (q.kind === 'reroll') return [0, 1, 2, 3]; return undefined; };
  const g = game([ZERK, ICON, LORD], [PLAIN], { chooser, raw: true });
  AI.deployAll(g);
  const picks = asked.filter(q => q.rule === 'blessings' && q.kind === 'pick'), rer = asked.filter(q => q.kind === 'reroll');
  ok(picks.length === 1 && picks[0].dice.length === 8, 'at the start of the first battle round, eight dice', picks[0] && picks[0].dice.join(' '));
  ok(rer.length === 1 && rer[0].max === 2, 'a model on the table that allows two dice to be rolled again is asked which', rer[0] && rer[0].by);
  ok(g.rules.p[0].blessings.active.length <= 2 && R.payable(g.rules.p[0].blessings.dice, g.rules.p[0].blessings.active), 'what is active is what those dice pay for');
  ok(!asked.some(q => q.rule === 'blessings' && q.kind === 'pick' && g.units.some(u => u.owner === 1 && u === q.unit)) && g.rules.p[1].blessings === null, 'the player without the rule rolls nothing');
  // bloodshed: a kill by a unit with an icon is a die on the next roll, and only the next
  const icons = unit(g, 'Icons', 0), zerks = unit(g, 'Zerks', 0), plain = unit(g, 'Plain', 1);
  R.onKill(g, zerks, plain);
  ok(g.rules.p[0].blessings.bloodshed === 0, 'a kill by a unit with no icon earns nothing');
  R.onKill(g, icons, plain); R.onKill(g, icons, plain);
  ok(g.rules.p[0].blessings.bloodshed === 2, 'two kills by a unit with an icon: two Bloodshed points');
  asked.length = 0; g.round = 2; R.endRound(g);
  ok(g.rules.p[0].blessings.active.length === 0, 'the gifts end with the battle round');
  R.startRound(g);
  ok(asked.find(q => q.kind === 'pick').dice.length === 10 && g.rules.p[0].blessings.bloodshed === 0, 'the next roll is ten dice, and the points are spent');
  // the bearer has to be on the table
  unit(g, 'Lord', 0).dead = true; asked.length = 0; R.startRound(g);
  ok(!asked.some(q => q.kind === 'reroll'), 'with the bearer gone nobody is asked to roll dice again');
  // an illegal answer is no answer
  const bad = game([ZERK], [PLAIN], { chooser: (gg, p, q) => q.kind === 'pick' ? ['decapitating', 'warpblades', 'excellence'] : undefined });
  ok(bad.rules.p[0].blessings.active.length === 0, 'an answer the dice cannot pay for activates nothing');
}

console.log('\n== World Eaters: what the gifts do ==');
{
  const g = game([ZERK, OLDWE], [PLAIN, TANK], { chooser: (gg, p, q) => q.kind === 'pick' ? [] : undefined });
  const z = unit(g, 'Zerks', 0), old = unit(g, 'Stand-in', 0), inf = unit(g, 'Plain', 1), tank = unit(g, 'Tank', 1);
  put(z, 20, 22); put(inf, 34, 22); put(tank, 20, 36); put(old, 40, 6);
  const B = g.rules.p[0].blessings, grant = (a, t, w, melee) => g.fxFor(a, t, w, melee).grant.join(',');
  B.active = [];
  ok(grant(z, inf, AXE, true) === '', 'nothing active: nothing granted');
  ok(grant(old, inf, AXE, true) === '', 'the "always on" stand-in in the army data is switched off once the real rule is played');
  B.active = ['excellence'];
  ok(grant(z, inf, AXE, true) === 'Sustained Hits 1' && grant(z, inf, GUN, false) === '', 'Martial Excellence: Sustained Hits 1 on melee attacks, not on guns');
  ok(grant(inf, z, FIST, true) === '', '  and not for the enemy');
  B.active = ['warpblades'];
  ok(grant(z, tank, AXE, true) === 'Lethal Hits', 'Warp Blades: Lethal Hits');
  B.active = ['decapitating'];
  ok(grant(z, inf, AXE, true) === 'Devastating Wounds' && grant(z, tank, AXE, true) === '', 'Decapitating Strikes: Devastating Wounds against INFANTRY, and not against a tank');
  B.active = ['bloodlust'];
  phase(g, 0, 'charge', 2);
  const r = g.rollCharge(z);
  ok(R.chargeBonus(g, z) === 1 && r.roll === r.a + r.b + 1, 'Unbridled Bloodlust: +1 to the charge roll', `${r.a}+${r.b}+1 = ${r.roll}`);
  B.active = ['invigoration'];
  ok(g.pileMax(z, 3) === 6 && g.pileMax(inf, 3) === 3, 'Rage-Fuelled Invigoration: pile in and consolidate up to 6"');
  // the slain fight
  let fought = 0, dealt = 0, games = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const q = game([ZERK], [GUARD], { seed, chooser: (gg, p, qq) => qq.kind === 'pick' ? [] : null });
    const zz = unit(q, 'Zerks', 0), gd = unit(q, 'Guard', 1);
    put(zz, 20, 22); put(gd, 20 + 1.5 + zz.radius + gd.radius, 22);
    q.rules.p[0].blessings.active = ['carnage'];
    phase(q, 1, 'fight', 2); zz.fought = false;
    const before = q.constructor.ensureGroups(gd).reduce((s, x) => s + Math.max(0, (x.n - 1) * x.w + x.cur), 0);
    const n0 = q.log[0];
    q.resolveAttacks(gd, zz, [SPEAR], true);
    const lines = since(q, n0).map(l => txt(l)).filter(t => /Total Carnage/.test(t));
    if (lines.length) { games++; const m = /(\d+) fights? before/.exec(lines[0].replace(/<[^>]+>/g, '')); fought += m ? +m[1] : 0; }
    dealt += before - q.constructor.ensureGroups(gd).reduce((s, x) => s + Math.max(0, (x.n - 1) * x.w + x.cur), 0);
  }
  ok(games >= 8 && fought > 0, 'Total Carnage: models slain in melee before their unit has fought roll to fight first', `${fought} fought over ${games} fights`);
  ok(dealt > 0, '  and their attacks land', dealt + ' wounds dealt back');
  const q = game([ZERK], [GUARD], { seed: 3, chooser: (gg, p, qq) => qq.kind === 'pick' ? [] : null });
  const zz = unit(q, 'Zerks', 0), gd = unit(q, 'Guard', 1);
  put(zz, 20, 22); put(gd, 20 + 1.5 + zz.radius + gd.radius, 22);
  q.rules.p[0].blessings.active = ['carnage']; phase(q, 1, 'fight', 2); zz.fought = true;
  const n0 = q.log[0]; q.resolveAttacks(gd, zz, [SPEAR], true);
  ok(!since(q, n0).some(l => /Total Carnage/.test(txt(l))), '  a unit that has already fought this phase does not');
}

/* ================================================================== Orks */
console.log('\n== Orks ==');
{
  let cry = false;
  const asked = [];
  const g = game([BOYZ, NOBZ, WAGON, BOSS], [PLAIN], { detA: ['Blitz Brigade'], chooser: (gg, p, q) => { asked.push(q); return q.rule === 'waaagh' ? cry : undefined; } });
  const boyz = unit(g, 'Boyz', 0), nobz = unit(g, 'Nobz', 0), wagon = unit(g, 'Wagon', 0), boss = unit(g, 'Boss', 0), plain = unit(g, 'Plain', 1);
  put(boyz, 14, 22); put(nobz, 14, 30); put(wagon, 14, 12); put(boss, 10, 22); put(plain, 34, 22);
  ok(!R.riled(g, boyz) && R.inv(g, boyz, 0) === 0, 'before the shout nobody is riled up');
  // advance rolls
  let re = 0, low = 0;
  for (let i = 0; i < 60; i++) { boyz.advanceRoll = 0; const n0 = g.log[0]; const r = g.rollAdvance(boyz); if (since(g, n0).some(l => /re-rolls the advance/.test(txt(l)))) re++; if (r <= 3) low++; }
  ok(re > 10 && re < 50, 'an advance roll of 3 or less is rolled again, a 4 or more is kept', re + ' of 60 re-rolled');
  ok(low < 30, '  so low advances are rarer than one in two', low + ' of 60 ended 3 or less');
  wagon.advanceRoll = 0;
  ok(g.rollAdvance(wagon) === 6, 'a WAGON in the wagon detachment: the advance roll is a 6');
  plain.advanceRoll = 0; let pre = 0; for (let i = 0; i < 40; i++) { plain.advanceRoll = 0; const n0 = g.log[0]; g.rollAdvance(plain); if (since(g, n0).some(l => /re-rolls/.test(txt(l)))) pre++; }
  ok(pre === 0, '  a unit without the rule rolls once');
  // the war cry
  g.turnNo = 3; g.round = 2;
  asked.length = 0; R.startTurn(g, 1);
  ok(asked.some(q => q.rule === 'waaagh' && q.own === false), 'the shout is offered at the start of the OPPONENT\'S Command phase too');
  cry = true; g.turnNo = 4; R.startTurn(g, 0);
  ok(g.rules.p[0].waaagh.cried && R.riled(g, boyz) && R.riled(g, wagon) && !R.riled(g, plain), 'shouted: every unit with the rule is riled up, and nobody else');
  ok(R.inv(g, boyz, 0) === 5 && R.inv(g, nobz, 4) === 4 && R.inv(g, plain, 0) === 0, '  a 5+ invulnerable save, unless it already has a better one');
  phase(g, 0, 'movement'); boyz.moveMode = 'advance'; g.phase = 'charge';
  ok(g.canCharge(boyz) === true, '  a charge after an advance');
  g.phase = 'shooting';
  ok(g.shootingTypes(boyz).includes('assault') && g.weaponUsable(boyz, GUN, 'assault') === true, '  and every gun an Assault weapon: it shoots after advancing');
  plain.moveMode = 'advance'; g.activePlayer = 1;
  ok(g.shootingTypes(plain).length === 0, '  which a unit without the rule still cannot');
  g.activePlayer = 0;
  g.turnNo = 5; ok(R.riled(g, boyz), 'it lasts through the turn after');
  g.turnNo = 6; ok(!R.riled(g, boyz) && R.inv(g, boyz, 0) === 0, '  and no longer');
  asked.length = 0; R.startTurn(g, 0);
  ok(!asked.some(q => q.rule === 'waaagh'), 'once per battle: it is not offered again');
  // a leader who riles
  phase(g, 0, 'movement', 2); g.turnNo = 8;
  const rl = R.rilers(g, 0);
  ok(rl.length === 1 && rl[0].kind === 'many' && rl[0].max === 2, 'a leader whose datasheet riles "up to the battle round number" of units is found, with that number', rl.map(x => x.by).join());
  ok(R.rile(g, rl[0], [boyz, nobz, wagon]) === null && R.riled(g, boyz) && R.riled(g, nobz) && !R.riled(g, wagon), '  two in round 2, and the third is left');
  ok(R.rilers(g, 0).length === 0, '  once per battle');
  g.turnNo = 10; ok(!R.riled(g, boyz), '  until the start of their next turn');
  // the wagon's charge
  let rr = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const q = game([WAGON], [PLAIN], { seed, detA: ['Blitz Brigade'], chooser: silent });
    const w = unit(q, 'Wagon', 0), pl = unit(q, 'Plain', 1);
    put(w, 14, 22); put(pl, 14 + 10 + w.radius + pl.radius, 22);
    phase(q, 0, 'charge', 2);
    const n0 = q.log[0]; q.rollCharge(w);
    if (since(q, n0).some(l => /re-rolls the charge/.test(txt(l)))) { rr++; if (!w.chargeRerolled) rr = -999; q.cp = [3, 3]; if (q.useStratagem('reroll', 0, { unit: w }) == null) rr = -999; }
  }
  ok(rr > 5, 'a WAGON whose charge roll reached nothing rolls it again, once; and Command Re-roll (15.02) then refuses a third', rr + ' of 30');
}

/* ================================================================== Custodes */
console.log('\n== Adeptus Custodes ==');
{
  const asked = [];
  const g = game([GUARD], [PLAIN, TANK], { detA: ['Solar Watch'], chooser: (gg, p, q) => { asked.push(q); return null; } });
  const gd = unit(g, 'Guard', 0), inf = unit(g, 'Plain', 1), tank = unit(g, 'Tank', 1);
  put(gd, 20, 22); put(inf, 20 + 1.5 + gd.radius + inf.radius, 22); put(tank, 20, 22 + 1.5 + gd.radius + tank.radius);
  // the battle has begun: if this side had the first turn, its first Command phase has been and gone
  ok(gd.readied === (g.firstPlayer === 0), 'readied in its own first Command phase and not before', 'first turn: seat ' + g.firstPlayer);
  g.turnNo = 2; R.startTurn(g, 0);
  ok(gd.readied === true, 'readied at the start of its own Command phase');
  phase(g, 0, 'movement', 2);
  ok(/Fight phase/.test(R.useKatah(g, gd, 'dacatarai') || '') && gd.readied, 'a Fight-phase stance cannot be taken in the Movement phase');
  const m0 = g.moveAllowance(gd);
  ok(R.useKatah(g, gd, 'calistus') === null && !gd.readied && g.moveAllowance(gd) === m0 + 2, 'Calistus when selected to move: and in its detachment, 2" of Move', m0 + '" -> ' + g.moveAllowance(gd) + '"');
  ok(/not readied/.test(R.useKatah(g, gd, 'salvus') || ''), 'one stance per readiness');
  const fx = (a, t, w, melee) => g.fxFor(a, t, w, melee);
  gd.readied = true; gd.katah = null; g.phase = 'fight';
  ok(fx(gd, inf, SPEAR, true).rrHit == null, 'no stance: no re-roll');
  R.useKatah(g, gd, 'dacatarai');
  ok(fx(gd, inf, SPEAR, true).rrHit === 1 && fx(gd, tank, SPEAR, true).rrHit == null, 'Dacatarai: melee hit rolls of 1 re-rolled, except against a MONSTER or VEHICLE');
  gd.readied = true; R.useKatah(g, gd, 'kaptaris');
  ok(fx(inf, gd, FIST, true).hit === -1 && fx(inf, gd, GUN, false).hit === 0, 'Kaptaris: melee attacks that target the unit are at -1 to hit; shooting is not');
  gd.readied = true; R.useKatah(g, gd, 'rendax');
  ok(fx(gd, tank, SPEAR, true).grant.includes('Lethal Hits') && !fx(gd, inf, SPEAR, true).grant.includes('Lethal Hits'), 'Rendax: Lethal Hits against a MONSTER or VEHICLE only');
  gd.readied = true; g.phase = 'shooting'; R.useKatah(g, gd, 'salvus');
  ok(fx(gd, inf, GUN, false).ignoreMods === true && !fx(gd, inf, SPEAR, true).ignoreMods, 'Salvus: its shooting ignores modifiers to BS and to the hit and wound rolls');
  g.turnNo = 3;
  ok(!fx(gd, inf, GUN, false).ignoreMods && !R.inKatah(g, gd, 'salvus'), 'a stance ends with the turn');
  // readiness carries into the opponent's turn, and the Fight phase asks
  g.turnNo = 4; R.startTurn(g, 0); asked.length = 0;
  g.turnNo = 5; phase(g, 1, 'fight', 2); gd.engagedAtFightStart = true; R.startFight(g);
  ok(asked.some(q => q.rule === 'katah' && q.kind === 'fight-start' && q.unit === gd), 'still readied in the opponent\'s turn, it is asked at the start of their Fight phase');
  // Solar Watch, and the ward
  phase(g, 0, 'movement', 2); gd.moveMode = 'fallback'; g.phase = 'charge';
  put(inf, 50, 40); put(tank, 50, 10);
  ok(g.canCharge(gd) === true, 'Solar Watch: a fall back does not stop a charge');
  const h = game([GUARD], [PLAIN], { chooser: silent });
  const g2 = unit(h, 'Guard', 0); put(g2, 20, 22); phase(h, 0, 'movement', 2); g2.moveMode = 'fallback'; h.phase = 'charge';
  ok(h.canCharge(g2) === false, '  and without that detachment it does');
  let lost = 0;
  for (let i = 0; i < 300; i++) { const c = game([GUARD], [PLAIN], { seed: 100 + i, chooser: silent }); const u = unit(c, 'Guard', 0); const w0 = u.models * 4; c.applyDamage(u, [], 3);
    lost += w0 - c.constructor.ensureGroups(u).reduce((s, x) => s + Math.max(0, (x.n - 1) * x.w + x.cur), 0); }
  ok(lost > 500 && lost < 700, 'the ward: each mortal wound is ignored on a 5+', (lost / 300).toFixed(2) + ' of 3 get through (2.00 expected)');
}

/* ================================================================== Knights */
console.log('\n== Imperial Knights ==');
{
  const answers = { deed: 'tyrant', quality: 'valour' };
  const chooser = (g, p, q) => q.rule === 'oath' ? (q.kind === 'tyrant' ? q.options.find(u => u.name === 'Hero') : answers[q.kind]) : undefined;
  const mk = (o) => { const g = game([KNIGHT], [HERO, PLAIN, TANK], Object.assign({ chooser, detA: ['Freeblade Company'] }, o || {})); return g; };
  let g = mk();
  const C = () => g.rules.p[0].chivalric;
  let kn = unit(g, 'Knight', 0), hero = unit(g, 'Hero', 1), plain = unit(g, 'Plain', 1), tank = unit(g, 'Tank', 1);
  ok(C().deed === 'tyrant' && C().quality === 'valour' && C().tyrant === hero.uid && !C().random, 'the oath is sworn before the battle: a deed, a quality, and for this deed a CHARACTER');
  put(kn, 20, 22); put(hero, 40, 22); put(plain, 20, 22 + 2 + kn.radius + plain.radius); put(tank, 50, 8);
  phase(g, 0, 'shooting', 2); g.turnNo = 2;
  g.resolveAttacks(kn, plain, [CANNON], false);
  ok(kn.rr && kn.rr.hit + kn.rr.wound <= 2, 'martial valour: one hit roll and one wound roll may be rolled again each time the Knight shoots or fights');
  // count re-rolls over many activations: never more than one of each
  let maxHit = 0, maxWound = 0, some = 0;
  for (let i = 0; i < 40; i++) {
    g.turnNo = 10 + i; plain.dead = false; plain.models = 10; g.constructor.ensureGroups(plain).forEach(x => { x.n = 10; x.cur = x.w; });
    const rep = g.resolveAttacks(kn, plain, [CANNON, GUN], false);
    const notes = rep.blocks.map(b => b.note.join('|')).join('|');
    const h = (notes.match(/one hit roll re-rolled/g) || []).length, w = (notes.match(/one wound roll re-rolled/g) || []).length;
    maxHit = Math.max(maxHit, h); maxWound = Math.max(maxWound, w); if (h || w) some++;
  }
  ok(maxHit === 1 && maxWound === 1 && some > 20, '  over 40 activations with two weapons: used most times, and never twice', `${some} of 40`);
  ok(C().honoured === false, 'not Honoured yet');
  const cp = g.cp[0];
  R.endTurn(g, 0); ok(!C().honoured, '  the CHARACTER lives: the deed is not done');
  hero.dead = true; R.endTurn(g, 1);
  ok(C().honoured && g.cp[0] === cp + 1, 'the CHARACTER is destroyed: Honoured at the end of the turn, +1 CP');
  R.endTurn(g, 0); ok(g.cp[0] === cp + 1, '  once');
  // random, and the other two deeds
  answers.deed = 'random'; answers.quality = 'eager';
  g = mk({ seed: 8 }); kn = unit(g, 'Knight', 0);
  ok(C().random === true && R.DEEDS.includes(C().deed), 'left to the dice: a deed is rolled', C().deed);
  ok(R.quality(g, kn, 'eager') && g.moveAllowance(kn) === KNIGHT.m + 2 && R.chargeBonus(g, kn) === 1, 'eager for the challenge: +2" Move and +1 to charge rolls');
  let adv = 0; for (let i = 0; i < 30; i++) { kn.advanceRoll = 0; adv = Math.max(adv, g.rollAdvance(kn)); }
  ok(adv === 7, '  and +1 to advance rolls', 'best of 30: ' + adv);
  C().deed = 'tally'; C().honoured = false; C().lost = 0; g.round = 2;
  R.onKill(g, kn, unit(g, 'Plain', 1)); R.onKill(g, kn, unit(g, 'Tank', 1)); R.endRound(g);
  ok(!C().honoured, 'a great tally: two units destroyed in round 2 is not more than the round number');
  C().lost = 0; R.onKill(g, kn, unit(g, 'Plain', 1)); R.onKill(g, kn, unit(g, 'Tank', 1)); R.onKill(g, kn, unit(g, 'Hero', 1));
  const cp2 = g.cp[0]; R.endRound(g);
  ok(C().honoured && g.cp[0] === cp2 + 2, '  three is: Honoured, and 2 CP because the oath was left to the dice');
  answers.deed = 'realm'; answers.quality = 'unsullied';
  g = mk(); kn = unit(g, 'Knight', 0);
  g.objectives = [{ id: 1, held: 0 }, { id: 2, held: 0 }, { id: 3, held: 1 }];
  R.endTurn(g, 0); ok(!C().honoured, 'reclaim the realm is judged at the end of the OPPONENT\'S turn, not our own');
  R.endTurn(g, 1); ok(C().honoured, '  holding more objectives than they do then: Honoured');
  g.objectives = [];
  ok(g.unitOC(kn) === KNIGHT.oc + 2, 'a legacy unsullied: +2 Objective Control a model', g.unitOC(kn));
  // the detachment
  put(kn, 20, 22); const grp = g.constructor.ensureGroups(kn)[0]; grp.cur = grp.w - 5; g.constructor.syncUnit(kn);
  g.turnNo = 4; R.startTurn(g, 0);
  ok(grp.cur === grp.w - 4, 'Freeblade Company: a wounded Knight regains 1 wound at the start of its Command phase');
  R.startTurn(g, 1); ok(grp.cur === grp.w - 4, '  its own, not the opponent\'s');
}

/* ================================================================== Space Marines */
console.log('\n== Space Marines ==');
{
  let pick = null;
  const asked = [];
  const g = game([MARINE, FATHER], [PLAIN], { detA: ["Medusa's Wrath"], chooser: (gg, p, q) => { if (q.rule === 'doctrine') { asked.push(q.options.slice()); return pick; } return undefined; } });
  const mr = unit(g, 'Marines', 0), fa = unit(g, 'Father', 0), plain = unit(g, 'Plain', 1);
  put(mr, 20, 22); put(fa, 40, 40); put(plain, 34, 22);
  asked.length = 0; g.turnNo = 2; R.startTurn(g, 0);
  ok(asked.length === 1 && asked[0].length === 3 && g.rules.p[0].doctrines.active === null, 'at the start of the Command phase one of three doctrines may be chosen, or none');
  phase(g, 0, 'charge', 2); mr.moveMode = 'advance';
  ok(g.canCharge(mr) === false, 'no doctrine: an advance stops a charge');
  pick = 'assault'; g.turnNo = 4; R.startTurn(g, 0);
  ok(g.canCharge(mr) === true, 'Assault Doctrine: it does not');
  g.phase = 'shooting';
  ok(!g.shootingTypes(mr).includes('assault'), '  and it does not make guns Assault weapons');
  pick = 'devastator'; g.turnNo = 6; R.startTurn(g, 0); phase(g, 0, 'shooting'); mr.moveMode = 'advance';
  ok(g.shootingTypes(mr).includes('assault') && g.weaponUsable(mr, GUN, 'assault'), 'Devastator Doctrine: every gun is an Assault weapon');
  g.phase = 'charge'; ok(g.canCharge(mr) === false, '  and the Assault Doctrine ended when it began');
  pick = 'tactical'; g.turnNo = 8; R.startTurn(g, 0); phase(g, 0, 'shooting'); mr.moveMode = 'fallback';
  ok(g.shootingTypes(mr).length > 0, 'Tactical Doctrine: a unit that fell back may shoot');
  g.phase = 'charge'; ok(g.canCharge(mr) === true, '  and charge');
  asked.length = 0; pick = 'assault'; g.turnNo = 10; R.startTurn(g, 0);
  ok(asked.length === 0 && g.rules.p[0].doctrines.active === null, 'each doctrine once a battle: with all three used, nothing is offered');
  // the detachment's single re-roll
  phase(g, 0, 'shooting', 2); g.turnNo = 12; mr.moveMode = null;
  g.resolveAttacks(mr, plain, [GUN], false);
  ok(mr.rr && mr.rr.key && (mr.rr.hit + mr.rr.wound + mr.rr.dmg + mr.rr.any) <= 1, 'Medusa\'s Wrath: one re-roll, of a hit or a wound or a damage roll, each time a unit shoots or fights');
  put(fa, 20, 22 + 3 + mr.radius + fa.radius); g.turnNo = 14;
  g.resolveAttacks(mr, plain, [FIST], true); const started = Object.assign({}, mr.rr);
  g.turnNo = 16; mr.rr = null; mr.selKey = null; R.onAttack(g, mr, plain, false, {});
  ok(mr.rr.hit === 1 && mr.rr.wound === 1 && mr.rr.dmg === 1 && mr.rr.any === 0, '  within 6" of the Iron Father: one of each', JSON.stringify(started));
  const none = game([MARINE], [PLAIN], { chooser: silent }), m2 = unit(none, 'Marines', 0), p2 = unit(none, 'Plain', 1);
  put(m2, 20, 22); put(p2, 34, 22); phase(none, 0, 'shooting', 2); none.turnNo = 2; none.resolveAttacks(m2, p2, [GUN], false);
  ok(!m2.rr, '  and none without that detachment');
}

/* ================================================================== the AI answers */
console.log('\n== the AI makes the choices ==');
{
  ok(typeof R.chooser === 'function', 'js/ai.js installs itself as the chooser');
  const g = game([ZERK, ICON, LORD], [PLAIN, TANK]);
  const B = g.rules.p[0].blessings;
  ok(R.payable(B.dice, B.active), 'its first pick of gifts is one the dice pay for', B.dice.slice().sort().join(' ') + ' -> ' + (B.active.join(' + ') || 'nothing'));
  const z = unit(g, 'Zerks', 0), tank = unit(g, 'Tank', 1), inf = unit(g, 'Plain', 1);
  put(z, 20, 22); put(unit(g, 'Icons', 0), 5, 5); put(unit(g, 'Lord', 0), 5, 40); put(tank, 20 + 1.5 + z.radius + tank.radius, 22); put(inf, 55, 40);
  const q = { rule: 'blessings', kind: 'pick', dice: [6, 6, 5, 5, 1, 2, 3, 4], options: R.blessingOptions([6, 6, 5, 5, 1, 2, 3, 4]) };
  const vsTank = AI.ruleChoice(g, 0, q);
  ok(vsTank.includes('warpblades') && !vsTank.includes('decapitating'), 'engaged with a tank, with a double 6 and a double 5: Warp Blades, and not the gift that only works on INFANTRY', vsTank.join(' + '));
  put(tank, 55, 5); put(inf, 20 + 1.5 + z.radius + inf.radius, 22);
  const vsInf = AI.ruleChoice(g, 0, q);
  ok(R.payable(q.dice, vsInf) && vsInf.length === 2, 'engaged with infantry: two gifts, both payable', vsInf.join(' + '));
  ok(AI.ruleChoice(g, 0, { rule: 'blessings', kind: 'reroll', dice: [6, 6, 5, 5, 1, 2, 3, 4], max: 2, by: 'x' }).length <= 2, 'it never asks to roll more dice again than it is allowed');
  // whole games, each army against another, AI both sides
  const pairs = [[[ZERK, ICON, LORD], [BOYZ, NOBZ, WAGON, BOSS], [], ['Blitz Brigade']], [[GUARD, GUARD], [KNIGHT, PLAIN], ['Solar Watch'], ['Freeblade Company']],
                 [[MARINE, FATHER, PLAIN], [ZERK, ICON], ["Medusa's Wrath"], ['Vessels of Wrath']]];
  for (const [a, b, da, db] of pairs) {
    FACTIONS.__ruA = a; FACTIONS.__ruB = b;
    const mk = seed => { const q = game(a, b, { raw: true, seed, detA: da, detB: db }); AI.deployAll(q); AI.playGame(q, { sides: [0, 1] }); return q; };
    const one = mk(4), two = mk(4);
    ok(one.gameOver && one.vp.every(Number.isFinite), a[0].name + ' v ' + b[0].name + ': a whole game with army rules plays to the end', one.vp.join(' - '));
    ok(one.serialise() === two.serialise(), '  and the same seed plays the same game twice');
  }
}

/* ================================================================== save, load */
console.log('\n== saved games ==');
{
  const g = game([ZERK, ICON, LORD], [BOYZ, NOBZ, BOSS], { raw: true, seed: 6 });
  AI.deployAll(g);
  for (let i = 0; i < 9 && !g.gameOver; i++) AI.playPhase(g, [0, 1]);
  const json = g.serialise(), h = Game.deserialise(json);
  ok(!!h.rules && JSON.stringify(h.rules) === JSON.stringify(g.rules), 'the army-rule state survives a save and a load');
  ok(h.serialise() === json, '  and the loaded game saves to the same bytes');
  AI.playGame(g, { sides: [0, 1] }); AI.playGame(h, { sides: [0, 1] });
  ok(g.gameOver && h.gameOver && g.vp.join() === h.vp.join(), '  and plays on to the same result as the game it was saved from', g.vp.join(' - '));
  const off = game([ZERK, ICON, LORD], [BOYZ, NOBZ, BOSS], { raw: true, seed: 6, rules: false });
  AI.deployAll(off); AI.playGame(off, { sides: [0, 1] });
  ok(off.rules === null && JSON.parse(off.serialise()).rules === null, 'a game without army rules saves none');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
