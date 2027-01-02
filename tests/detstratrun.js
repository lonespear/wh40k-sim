/* A detachment's own stratagems, and the choices printed on datasheets and enhancements
 * (js/armyrules.js), each on a table small enough to check by hand.
 *
 *   Berzerker Warband   +1 AP for a unit that charged; -1 Damage for a unit picked as a target;
 *                       a Blessings roll after killing a Character; an objective kept by the dead
 *   Vessels of Wrath    a champion's extra Attack and Strength
 *   enhancements        every Blessing for one unit, once a battle; a charge rolled again
 *   a datasheet         a lord's once-a-battle frenzy
 *
 * And what all of them share: they cost what they cost, once a phase, only for the detachment
 * that owns them, only when asked for, and a saved battle remembers them.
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

const AXE  = { n: 'Chainaxe', type: 'M', a: '3', sk: 3, s: 5, ap: 1, d: '2', kw: [] };
const FIST = { n: 'Fists', type: 'M', a: '2', sk: 4, s: 4, ap: 0, d: '1', kw: [] };
const MAUL = { n: 'Maul', type: 'M', a: '4', sk: 3, s: 8, ap: 2, d: '3', kw: [] };
const F = n => ({ n, d: '', src: 'Faction' }), A = (n, src) => ({ n, d: '', src: src || 'Datasheet' });
const D = o => Object.assign({ role: 'Infantry', pts: 100, models: 5, base: 32, kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 2,
                               ld: 7, oc: 1, weapons: [FIST], abilities: [] }, o);
const WE = ['INFANTRY', 'WORLD EATERS'], BK = F('Blessings of Khorne');
const ZERK  = D({ id: 'zk', name: 'Zerks', models: 10, weapons: [AXE], kw: WE, abilities: [BK] });
const ZERK2 = D({ id: 'z2', name: 'More Zerks', models: 10, weapons: [AXE], kw: WE, abilities: [BK] });
const LORD  = D({ id: 'ld', name: 'Lord', models: 1, w: 6, weapons: [AXE], kw: WE.concat('CHARACTER'), abilities: [BK, A('Archslaughterer', 'Enhancement')] });
const LUSTY = D({ id: 'lu', name: 'Lusty', models: 1, w: 6, weapons: [AXE], kw: WE.concat('CHARACTER'), abilities: [BK, A('Battle-lust', 'Enhancement')] });
const FIEND = D({ id: 'fd', name: 'Fiend', models: 1, w: 7, weapons: [AXE], kw: WE.concat('CHARACTER'), abilities: [BK, A('Possessed Lord')] });
const HERO  = D({ id: 'eh', name: 'Epic', models: 1, w: 8, weapons: [AXE], kw: WE.concat('CHARACTER', 'EPIC HERO'), abilities: [BK] });
const FOE   = D({ id: 'fo', name: 'Foe', models: 10, weapons: [FIST] });
const BRUTE = D({ id: 'br', name: 'Brute', models: 3, w: 4, weapons: [MAUL] });
const CHIEF = D({ id: 'cf', name: 'Chief', models: 1, w: 5, kw: ['INFANTRY', 'CHARACTER'], weapons: [FIST] });
const BOTH = ['Berzerker Warband', 'Vessels of Wrath'];

function game(mine, theirs, o) {
  o = o || {};
  FACTIONS.__stA = mine; FACTIONS.__stB = theirs;
  const army = (f, defs, det) => ({ name: f, faction: f, detachments: det || [], units: defs.map((d, i) => Object.assign({ defId: d.id, name: d.name }, (o.leads && f === '__stA' && o.leads[i] != null) ? { leads: [o.leads[i]] } : {})) });
  const g = new Game({ size: 2000, rounds: 5, seed: o.seed || 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
                       armies: [army('__stA', mine, o.detA === undefined ? BOTH : o.detA), army('__stB', theirs, o.detB)], armyRules: o.rules === undefined ? 'full' : o.rules });
  g.ruleChooser = o.chooser || ((gg, p, q) => (q.rule === 'strat' || q.rule === 'ability') ? true : undefined);
  AI.deployAll(g);
  g.areas = []; g._features = null; g.objectives = [];
  g.cp = [o.cp == null ? 3 : o.cp, 3];
  return g;
}
const unit = (g, name, owner) => g.units.find(u => u.name === name && u.owner === owner);
const put = (u, x, y) => { u.x = x; u.y = y; u.deployed = true; u.inReserve = false; u.embarkedIn = null; u._pts = null; u._ptKey = null; u._spC = null; u._spF = null; };
const fight = (g, p, turn) => { g.activePlayer = p; g.phase = 'fight'; if (turn != null) g.turnNo = turn; };
const fx = (g, a, t, w) => g.fxFor(a, t, w, true);
const said = (g, what) => g.log.some(l => JSON.stringify(l).includes(what));
AI.CFG.pvp = false;

/* ============================================================ Hack and Slash */
console.log('== +1 AP for a unit that charged ==');
{
  const g = game([ZERK, ZERK2], [FOE]);
  const z = unit(g, 'Zerks', 0), z2 = unit(g, 'More Zerks', 0), f = unit(g, 'Foe', 1);
  put(z, 20, 22); put(z2, 20, 26); put(f, 22, 24); fight(g, 0, 3);
  ok(fx(g, z, f, AXE).ap === 0, 'before anything is spent, the axe is the axe');
  z.charged = false; R.onAttack(g, z, f, true);
  ok(g.cp[0] === 3 && fx(g, z, f, AXE).ap === 0, 'a unit that did not charge is not offered it');
  z.selKey = null; z.charged = true; R.onAttack(g, z, f, true);
  ok(g.cp[0] === 2, 'a unit that charged pays 1 CP', g.cp[0]);
  ok(fx(g, z, f, AXE).ap === 1, '  and its melee weapons have +1 AP');
  ok(said(g, 'Hack and Slash'), '  and the log says so');
  z2.charged = true; R.onAttack(g, z2, f, true);
  ok(g.cp[0] === 2 && fx(g, z2, f, AXE).ap === 0, 'a second unit in the same phase cannot: once a phase');
  g.phase = 'shooting';
  ok(fx(g, z, f, AXE).ap === 0, 'the bonus ends with the phase');
  fight(g, 1, 4); z2.selKey = null; R.onAttack(g, z2, f, true);
  ok(g.cp[0] === 1 && fx(g, z2, f, AXE).ap === 1, 'in the next Fight phase it can be used again, on either player\'s turn');
  const h = game([ZERK], [FOE], { detA: ['Vessels of Wrath'] });
  const hz = unit(h, 'Zerks', 0), hf = unit(h, 'Foe', 1); put(hz, 20, 22); put(hf, 22, 24); fight(h, 0, 3); hz.charged = true; R.onAttack(h, hz, hf, true);
  ok(h.cp[0] === 3 && fx(h, hz, hf, AXE).ap === 0, 'an army without that detachment does not have it');
  const k = game([ZERK], [FOE], { cp: 0 });
  const kz = unit(k, 'Zerks', 0), kf = unit(k, 'Foe', 1); put(kz, 20, 22); put(kf, 22, 24); fight(k, 0, 3); kz.charged = true; R.onAttack(k, kz, kf, true);
  ok(k.cp[0] === 0 && fx(k, kz, kf, AXE).ap === 0, 'nor one with no Command points');
  const n = game([ZERK], [FOE], { chooser: () => false });
  const nz = unit(n, 'Zerks', 0), nf = unit(n, 'Foe', 1); put(nz, 20, 22); put(nf, 22, 24); fight(n, 0, 3); nz.charged = true; R.onAttack(n, nz, nf, true);
  ok(n.cp[0] === 3, 'and it is only used when the player says yes');
}

/* ============================================================ Aspire to Infamy */
console.log("== a champion's extra Attack and Strength ==");
{
  const g = game([LORD, HERO, ZERK], [FOE]);
  const l = unit(g, 'Lord', 0), e = unit(g, 'Epic', 0), z = unit(g, 'Zerks', 0), f = unit(g, 'Foe', 1);
  put(l, 20, 22); put(e, 20, 26); put(z, 20, 30); put(f, 22, 24); fight(g, 0, 3);
  R.onAttack(g, z, f, true);
  ok(g.cp[0] === 3, 'a unit with no Character is not offered it');
  R.onAttack(g, e, f, true);
  ok(g.cp[0] === 3 && fx(g, e, f, AXE).att === 0, 'nor is an Epic Hero');
  R.onAttack(g, l, f, true);
  const r = fx(g, l, f, AXE);
  ok(g.cp[0] === 2 && r.att === 1 && r.str === 2, 'a champion pays 1 CP for +1 Attack and +2 Strength', JSON.stringify({ cp: g.cp[0], att: r.att, str: r.str }));
}

/* ============================================================ Frenzied Resilience */
console.log('== -1 Damage for a unit picked as a target ==');
{
  const g = game([ZERK], [BRUTE]);
  const z = unit(g, 'Zerks', 0), b = unit(g, 'Brute', 1);
  put(z, 20, 22); put(b, 22, 24); fight(g, 1, 4);
  ok(g.fxFor(b, z, MAUL, true).dmg === 0, 'before it is used, the blow does its damage');
  R.onAttack(g, b, z, true);
  ok(g.cp[0] === 1, 'the defender pays 2 CP when the enemy is selected to fight it', g.cp[0]);
  ok(g.fxFor(b, z, MAUL, true).dmg === -1, '  and every attack allocated to it does 1 less Damage');
  g.phase = 'command';
  ok(g.fxFor(b, z, MAUL, true).dmg === 0, 'it ends with the phase');
  const h = game([ZERK], [BRUTE], { cp: 1 });
  const hz = unit(h, 'Zerks', 0), hb = unit(h, 'Brute', 1); put(hz, 20, 22); put(hb, 22, 24); fight(h, 1, 4); R.onAttack(h, hb, hz, true);
  ok(h.cp[0] === 1 && h.fxFor(hb, hz, MAUL, true).dmg === 0, 'with 1 CP it cannot be afforded');
}

/* ============================================================ Skulls, and the offering */
console.log('== a Blessings roll after killing a Character; an objective kept by the dead ==');
{
  const g = game([ZERK], [CHIEF, FOE]);
  const z = unit(g, 'Zerks', 0), c = unit(g, 'Chief', 1), f = unit(g, 'Foe', 1);
  put(z, 20, 22); put(c, 22, 24); put(f, 40, 24); fight(g, 0, 3);
  const B = g.rules.p[0].blessings; B.active = [];
  R.onKill(g, z, f);
  ok(g.cp[0] === 3, 'destroying an ordinary unit earns no roll');
  R.onKill(g, z, c);
  ok(g.cp[0] === 2 && said(g, 'Skulls for the Skull Throne'), 'destroying a Character in the Fight phase: 1 CP for a Blessings roll', g.cp[0]);
  ok(B.active.length <= 1 && B.active.every(id => R.BLESSINGS.some(b => b.id === id)), '  which activates at most one more Blessing, a real one', JSON.stringify(B.active));
  const n = B.active.length; R.onKill(g, z, c);
  ok(g.cp[0] === 2 && B.active.length === n, '  once a phase');
  g.phase = 'shooting'; g.turnNo = 5; R.onKill(g, z, c);
  ok(g.cp[0] === 2, '  and not for a kill outside the Fight phase');

  const h = game([ZERK, ZERK2], [FOE]);
  const hz = unit(h, 'Zerks', 0), h2 = unit(h, 'More Zerks', 0), hf = unit(h, 'Foe', 1);
  put(hz, 20, 22); put(h2, 50, 30); put(hf, 22, 24); fight(h, 1, 4);
  const area = { x: 20, y: 22, w: 16, h: 16, poly: null, features: [] }; h.areas.push(area);
  const o = { id: 0, area, kind: 'noman', x: 20, y: 22, held: 0, secured: null }; h.objectives = [o];
  R.onKill(h, hf, hz);
  ok(h.cp[0] === 2 && o.secured === 0, 'a unit destroyed on an objective its side holds: 1 CP and the objective stays held', JSON.stringify({ cp: h.cp[0], secured: o.secured }));
  o.secured = null; o.held = 1; h.turnNo = 6; R.onKill(h, hf, hz);
  ok(h.cp[0] === 2 && o.secured === null, '  but not an objective the other side holds');
  o.held = 0; put(h2, 21, 23); R.onKill(h, hf, hz);
  ok(h.cp[0] === 2 && o.secured === null, '  and not while another of its units still stands there: nothing would be lost');
}

/* ============================================================ enhancements and a datasheet */
console.log('== every Blessing for one unit; a charge rolled again; a lord\'s frenzy ==');
{
  const g = game([LORD, ZERK, LUSTY, FIEND], [FOE]);
  const l = unit(g, 'Lord', 0), z = unit(g, 'Zerks', 0), lu = unit(g, 'Lusty', 0), fd = unit(g, 'Fiend', 0), f = unit(g, 'Foe', 1);
  put(l, 20, 22); put(z, 20, 28); put(lu, 30, 22); put(fd, 40, 22); put(f, 41.5, 23.5);
  const B = g.rules.p[0].blessings; B.active = [];
  // the battle has begun by now and a chooser that always says yes has already spent these: give them back
  g.rules.p[0].archUsed = false; l.allBless = 0; fd.usedPossessed = false;
  g.turnNo = 3; g.activePlayer = 0; g.phase = 'command';
  ok(!R.blessed(g, l, 'warpblades'), 'with nothing rolled, no Blessing is active');
  R.startTurn(g, 0);
  ok(R.BLESSINGS.every(b => R.blessed(g, l, b.id)), 'the enhancement, once in the Command phase: every Blessing is active for its unit');
  ok(!R.blessed(g, z, 'warpblades'), '  and for nobody else');
  ok(R.chargeBonus(g, l) === 1, '  so that unit has +1 to charge, among the rest');
  g.turnNo = 4;
  ok(R.blessed(g, l, 'carnage'), '  through the opponent\'s turn');
  g.turnNo = 5; R.startTurn(g, 0);
  ok(!R.blessed(g, l, 'carnage'), '  and not at the start of its next turn, nor ever again: once per battle');
  ok(R.chargeReroll(g, lu) === true && R.chargeReroll(g, z) === false, 'the charge enhancement: a charge that reached nothing may be rolled again');
  B.active = ['bloodlust'];
  ok(R.chargeBonus(g, lu) === 2 && R.chargeBonus(g, z) === 1, '  and +1 more to charge while that Blessing is active', R.chargeBonus(g, lu));

  fight(g, 0, 5);
  ok(fx(g, fd, f, AXE).att === 0, 'before the Fight phase starts, the lord is as written');
  R.startFight(g);
  const r = fx(g, fd, f, AXE);
  ok(fd.usedPossessed === true && r.att === 3 && r.grant.includes('Devastating Wounds'), 'engaged at the start of a Fight phase: +3 Attacks and Devastating Wounds', JSON.stringify({ att: r.att, grant: r.grant }));
  fight(g, 1, 6); R.startFight(g);
  ok(fx(g, fd, f, AXE).att === 0, '  once per battle');
  const h = game([FIEND], [FOE]); const hf = unit(h, 'Fiend', 0); hf.usedPossessed = false; put(hf, 10, 10); put(unit(h, 'Foe', 1), 50, 30); fight(h, 0, 3); R.startFight(h);
  ok(!hf.usedPossessed, '  and it is not spent on a phase it is not fighting in');
}

/* ============================================================ what they share */
console.log('== off, defaults, and a saved battle ==');
{
  const g = game([ZERK], [FOE], { rules: false });
  const z = unit(g, 'Zerks', 0), f = unit(g, 'Foe', 1); put(z, 20, 22); put(f, 22, 24); fight(g, 0, 3); z.charged = true;
  R.onAttack(g, z, f, true); R.onKill(g, z, f); R.startTurn(g, 0); R.startFight(g);
  ok(g.rules === null && g.cp[0] === 3 && fx(g, z, f, AXE).ap === 0, 'a game that does not play army rules plays none of this');
  const w = game([ZERK, LORD, FIEND], [FOE], { rules: true });
  const wz = unit(w, 'Zerks', 0), wl = unit(w, 'Lord', 0), wf = unit(w, 'Foe', 1), wd = unit(w, 'Fiend', 0);
  put(wz, 20, 22); put(wl, 20, 28); put(wd, 24, 22); put(wf, 22, 24); w.rules.p[0].blessings.active = []; w.turnNo = 3; w.activePlayer = 0; w.phase = 'command';
  R.startTurn(w, 0); fight(w, 0, 3); wz.charged = true; R.startFight(w); R.onAttack(w, wz, wf, true); R.onKill(w, wz, wf);
  ok(!!w.rules && !w.rules.full && w.cp[0] === 3 && fx(w, wz, wf, AXE).ap === 0 && !wl.allBless && !wd.usedPossessed,
     'nor does a game that plays army rules as first written (`armyRules: true`): the stratagems and choices are `armyRules: \'full\'`');
  ok(R.fallback(g, 0, { rule: 'ability', id: 'arch' }) === true, 'with nobody choosing, a free ability is used at the first chance');
  g.cp = [1, 1]; const one = R.fallback(g, 0, { rule: 'strat', id: 'hack' }); g.cp = [2, 2]; const two = R.fallback(g, 0, { rule: 'strat', id: 'hack' });
  ok(one === false && two === true, '  and a stratagem only while a Command point is left over for a re-roll');
  const h = game([ZERK], [FOE]);
  const hz = unit(h, 'Zerks', 0), hf = unit(h, 'Foe', 1); put(hz, 20, 22); put(hf, 22, 24); fight(h, 0, 3); hz.charged = true; R.onAttack(h, hz, hf, true);
  const back = Game.deserialise(JSON.parse(JSON.stringify(h.serialise())));
  const bz = back.units.find(u => u.name === 'Zerks'), bf = back.units.find(u => u.name === 'Foe');
  ok(back.cp[0] === 2 && back.fxFor(bz, bf, AXE, true).ap === 1, 'a saved battle comes back with the stratagem paid for and still in force');
  ok(back.turnNo === 3, '  because it comes back knowing how many turns have been played', back.turnNo);
  ok(Object.keys(R.STRATS).every(k => /CP/.test(R.played(R.STRATS[k].n) || '')) && /once per battle/.test(R.played('Archslaughterer') || ''),
     'the rules checklist lists each of them as played');
}

/* ============================================ the rest of the two detachments, and five datasheets */
console.log('== mortal wounds shrugged off; a fall back made desperate; an advance that still charges; a longer surge ==');
const wounds = u => Game.ensureGroups(u).reduce((s, x) => s + Math.max(0, (x.n - 1) * x.w + x.cur), 0);
const dice = (g, v) => { g.rand = () => (v - 0.5) / 6; };
const at = (g, p, phase, turn) => { g.activePlayer = p; g.phase = phase; if (turn != null) g.turnNo = turn; g.stratTargets = {}; };
const KB = ['INFANTRY', 'WORLD EATERS', 'KHORNE BERZERKERS'];
const BZ    = D({ id: 'bz', name: 'Berzerkers', models: 10, weapons: [AXE], kw: KB, abilities: [BK, A('Blood Surge')] });
const KHARN = D({ id: 'kh', name: 'Betrayer', models: 1, w: 5, weapons: [AXE], kw: WE.concat('CHARACTER', 'EPIC HERO'),
                  abilities: [BK, A('Leader'), A('The Betrayer'), A('Berzerker Frenzy')] });
const BOUND = D({ id: 'sb', name: 'Bound Lord', models: 1, w: 6, weapons: [AXE], kw: WE.concat('CHARACTER'), abilities: [BK, A('Leader'), A('Rage Eternal')] });
const PACK  = D({ id: 'pk', name: 'Pack', models: 3, w: 3, weapons: [AXE], kw: WE, abilities: [BK] });
const CANNON = { n: 'Cannon', type: 'R', rng: 36, a: '6', sk: 3, s: 8, ap: 2, d: '2', kw: [] };
const ENGINE = D({ id: 'en', name: 'Engine', models: 1, w: 14, t: 10, base: 120, kw: ['VEHICLE', 'WORLD EATERS'], weapons: [CANNON, AXE], abilities: [BK, A('Unleash Wrath')] });
const PRIMARCH = D({ id: 'pr', name: 'Primarch', models: 1, w: 16, weapons: [AXE], kw: ['MONSTER', 'WORLD EATERS', 'CHARACTER', 'EPIC HERO'],
                     abilities: [BK, A('Wrathful Presence'), A('Driven by Ultimate Rage (Aura)')] });
const SOFT = D({ id: 'sf', name: 'Soft', models: 10, sv: 6, weapons: [FIST] });
{
  const g = game([LORD, HERO], [FOE]);
  const l = unit(g, 'Lord', 0), h = unit(g, 'Epic', 0);
  at(g, 1, 'shooting', 3); dice(g, 4);
  const w0 = wounds(l); g.applyDamage(l, [], 3);
  ok(g.cp[0] === 2 && wounds(l) === w0, 'Scorn the Witch: 1 CP and a champion shrugs off mortal wounds on a 4', w0 - wounds(l));
  const e0 = wounds(h); g.applyDamage(h, [], 3);
  ok(g.cp[0] === 2 && wounds(h) === e0 - 3, 'an Epic Hero is not offered it');
}
{
  const g = game([LORD, ZERK], [FOE, BRUTE]);
  const l = unit(g, 'Lord', 0), z = unit(g, 'Zerks', 0), f = unit(g, 'Foe', 1), b = unit(g, 'Brute', 1);
  put(l, 20, 20); put(f, 22.5, 20); put(z, 20, 34); put(b, 22.5, 34); at(g, 1, 'movement', 3);
  ok(!R.forceDesperate(g, b, 'ordered') && g.cp[0] === 3, 'a unit falling back from plain Berzerkers goes in good order');
  ok(R.forceDesperate(g, f, 'ordered') && g.cp[0] === 2, 'Punish the Craven: from a champion it must make a desperate escape, 1 CP');
  ok(R.hazardMod(g, f) === 0, 'steady, its hazard rolls are not modified');
  f.battleShocked = true;
  ok(R.hazardMod(g, f) === -1, 'battle-shocked, they are at -1');
}
{
  const g = game([BZ], [FOE]);
  const z = unit(g, 'Berzerkers', 0), f = unit(g, 'Foe', 1);
  put(z, 10, 20); put(f, 28, 20); at(g, 0, 'movement', 2);
  ok(!R.chargeAfter(g, z, 'advance') && R.freeAdvance(g, z), 'Berzerkers that advance cannot charge, but a stratagem is there to be had');
  R.advanceRoll(g, z, 3);
  ok(g.cp[0] === 2 && R.chargeAfter(g, z, 'advance'), 'Apoplectic Frenzy: 1 CP as they advance and they may still charge');
  g.turnNo = 4;
  ok(!R.chargeAfter(g, z, 'advance'), 'this turn only');
  at(g, 0, 'shooting', 4);
  ok(R.surgeFlat(g, z, f) === 0, 'no fixed surge in their own turn');
  at(g, 1, 'shooting', 5);
  ok(R.surgeFlat(g, z, f) === 8 && g.cp[0] === 1, "Berzerker's Wrath: in the other player's Shooting phase the surge is 8\", 1 CP");
  ok(R.surgeFlat(g, z, f) === 0, 'once a phase');
}
console.log('== a lord who brings his own back; a champion who kills his own, and gets back up ==');
{
  const g = game([PACK, BOUND], [FOE], { leads: { 1: 0 } });
  const h = g.units.find(u => u.owner === 0 && !u.merged);
  ok(h.models === 4, 'a lord joins a pack of three');
  g.cp[0] = 0; g.applyDamage(h, [], 6); g.cp[0] = 3;
  ok(h.models === 2, 'two of the pack fall');
  at(g, 0, 'command', 2); R.startTurn(g, 0);
  ok(h.models === 2, 'nothing returns at the start of the Command phase');
  R.commandAbilities(g, 0);
  ok(h.models === 3, 'Rage Eternal: one returns in the Command phase');
  R.commandAbilities(g, 0); R.commandAbilities(g, 0);
  ok(h.models === 4, 'and never more than it started with');
}
{
  const g = game([BZ, KHARN], [FOE], { leads: { 1: 0 } });
  const h = g.units.find(u => u.owner === 0 && !u.merged), f = unit(g, 'Foe', 1);
  put(h, 20, 20); put(f, 50, 40); at(g, 0, 'charge', 2);
  dice(g, 4); R.endPhase(g);
  ok(h.models === 11, 'The Betrayer: 4+4 against Leadership 7 and nobody dies');
  dice(g, 3); R.endPhase(g);
  ok(h.models === 10 && said(g, 'kills one of his own'), '3+3 fails, and a bodyguard model is destroyed');
  put(f, 22.5, 20); R.endPhase(g);
  ok(h.models === 10, 'engaged, there is no roll to make');
  at(g, 1, 'charge', 3); put(f, 50, 40); R.endPhase(g);
  ok(h.models === 10, "nor at the end of the other player's Charge phase");
}
{
  const g = game([BZ, KHARN], [FOE], { leads: { 1: 0 } });
  const h = g.units.find(u => u.owner === 0 && !u.merged), k = g.units.find(u => u.owner === 0 && u.merged);
  put(h, 20, 20); at(g, 1, 'shooting', 3);
  const kg = Game.ensureGroups(h).find(x => x.fromLeader === k.uid);
  g.applyDamage(h, [99], 0, kg);
  ok(kg.n === 0 && k.dead && !h.dead && !(h.leaders || []).includes(k), 'the champion falls and his unit fights on without him');
  dice(g, 2); R.endPhase(g);
  ok(kg.n === 1 && kg.cur === 3 && !k.dead && h.leaders.includes(k) && h.def.abilities.some(a => a.n === 'The Betrayer'),
     'Berzerker Frenzy: at the end of the phase, on a 2+, he is back among them with 3 wounds');
  g.applyDamage(h, [99], 0, kg); R.endPhase(g);
  ok(kg.n === 0 && k.dead, 'the second time he stays down');
}
{
  const g = game([KHARN], [FOE]);
  const k = unit(g, 'Betrayer', 0), f = unit(g, 'Foe', 1);
  put(k, 20, 20); put(f, 22, 20); at(g, 1, 'fight', 3);
  g.applyDamage(k, [], 99);
  ok(k.dead, 'alone, he is destroyed');
  dice(g, 1); R.endPhase(g);
  ok(k.dead, 'on a 1 he stays down');
  const g2 = game([KHARN], [FOE]);
  const k2 = unit(g2, 'Betrayer', 0), f2 = unit(g2, 'Foe', 1);
  put(k2, 20, 20); put(f2, 22, 20); at(g2, 1, 'fight', 3);
  g2.applyDamage(k2, [], 99); dice(g2, 5); R.endPhase(g2);
  ok(!k2.dead && k2.models === 1 && wounds(k2) === 3 && !g2.isEngaged(k2), 'on a 2+ he stands again with 3 wounds, clear of Engagement Range');
}
{
  const RIDER = D({ id: 'rd', name: 'Rider', models: 1, w: 6, m: 10, weapons: [AXE], kw: WE.concat('CHARACTER'), abilities: [BK, A('Leader'), A('Aggressive Advance')] });
  const g = game([ZERK, RIDER, ZERK2], [FOE], { leads: { 1: 0 } });
  const h = g.units.find(u => u.owner === 0 && !u.merged && u.leaders && u.leaders.length), z2 = unit(g, 'More Zerks', 0);
  ok(R.moveBonus(g, h) === 4 && R.moveBonus(g, z2) === 0, 'Aggressive Advance: a unit of Move 6 led by the rider moves 10", and only that unit');
  put(h, 10, 20); put(z2, 10, 34); put(unit(g, 'Foe', 1), 50, 40); at(g, 0, 'movement', 2);
  ok(typeof g.tryMove(z2, 17, 34, 'normal') === 'string', 'the engine refuses a 7" move to a unit of Move 6');
  ok(g.tryMove(h, 19.5, 20, 'normal') === null, 'and allows the led unit 9.5": the bonus counts in the move itself');
  const kg = Game.ensureGroups(h).find(x => x.fromLeader);
  g.cp[0] = 0; g.applyDamage(h, [99], 0, kg);
  ok(R.moveBonus(g, h) === 0, 'until the rider falls');
}
console.log('== a move in the other player\'s Movement phase ==');
{
  const HOUND = D({ id: 'hd', name: 'Hounds', models: 5, m: 9, weapons: [AXE], kw: WE, abilities: [BK, A('Loping Speed')] });
  const WALKER = D({ id: 'wk', name: 'Walker', models: 5, m: 6, weapons: [AXE, FIST] });
  const mk = (rules, chooser) => {
    const g = game([HOUND], [WALKER, FOE], { rules, chooser });
    const h = unit(g, 'Hounds', 0), w = unit(g, 'Walker', 1), f = unit(g, 'Foe', 1);
    put(h, 30, 20); put(w, 30, 34); put(f, 55, 40);
    g.activePlayer = 1; g.phase = 'movement'; g.turnNo = 3; g.stratTargets = {};
    g.units.forEach(u => { u.moveMode = null; u.advanceRoll = 0; u.arrivedThisTurn = false; });
    return { g, h, w, f };
  };
  const first = (gg, p, q) => q.options ? q.options[0] : true;
  let x = mk('full', first); dice(x.g, 4);
  ok(x.g.tryMove(x.w, 30, 28, 'normal') === null, 'an enemy unit moves to within 8" of the hounds');
  ok(Math.abs(x.h.y - 16) < 0.01 && Math.abs(x.h.x - 30) < 0.01, 'Loping Speed: they make a Normal move of D6" away from it, and a 4 is 4"', `${x.h.x.toFixed(2)}, ${x.h.y.toFixed(2)}`);
  x = mk('full', first); dice(x.g, 4);
  x.g.tryMove(x.f, 55, 34, 'normal');
  ok(x.h.y === 20, 'an enemy unit that ends its move further off than 8" sets nothing off');
  x = mk('full', first); put(x.f, 30, 17.6); dice(x.g, 4);
  x.g.tryMove(x.w, 30, 28, 'normal');
  ok(x.h.y === 20, 'engaged, the hounds cannot make the move');
  x = mk(true, first); dice(x.g, 4);
  x.g.tryMove(x.w, 30, 28, 'normal');
  ok(x.h.y === 20, 'below the second level of army rules it is not played');
  x = mk('full', (gg, p, q) => AI.ruleChoice(gg, p, q));
  ok(typeof x.g.reactionMove(x.w, 30, 30, 'D6') === 'string', 'the engine refuses such a move to the player whose turn it is');
  dice(x.g, 3); x.g.tryMove(x.w, 30, 28, 'normal');
  ok(Math.abs(x.h.y - 17) < 0.01, 'the AI\'s answer to a fighting unit closing in is to keep its distance', x.h.y.toFixed(2));
}
console.log('== a war engine that answers an arrival; the primarch\'s aura ==');
{
  const g = game([ENGINE], [SOFT, FOE], { chooser: (gg, p, q) => q.options ? q.options[0] : true });
  const e = unit(g, 'Engine', 0), s = unit(g, 'Soft', 1), f = unit(g, 'Foe', 1);
  put(e, 20, 20); put(s, 30, 20); put(f, 20, 30); at(g, 1, 'movement', 3);
  const w0 = wounds(s); dice(g, 6); R.endPhase(g);
  ok(wounds(s) === w0 && !said(g, 'Unleash Wrath'), 'units that walked up are not shot at');
  s.arrivedTurnNo = 3; R.endPhase(g);
  ok(said(g, 'Unleash Wrath') && wounds(s) < w0, 'Unleash Wrath: a unit set up within 12" this turn is shot at the end of its Movement phase', w0 - wounds(s));
  const w1 = wounds(s); at(g, 0, 'movement', 4); s.arrivedTurnNo = 4; R.endPhase(g);
  ok(wounds(s) === w1, 'not in the engine\'s own turn');
}
{
  const g = game([PRIMARCH, ZERK, ZERK2], [FOE]);
  const a = unit(g, 'Primarch', 0), z = unit(g, 'Zerks', 0), z2 = unit(g, 'More Zerks', 0), f = unit(g, 'Foe', 1);
  put(a, 20, 20); put(z, 20, 25); put(z2, 20, 42); put(f, 24, 24); fight(g, 0, 3);
  const e = fx(g, z, f, AXE);
  ok(e.rrHit === 1 && e.rrWound === 1, 'Driven by Ultimate Rage: World Eaters within 6" re-roll melee hit rolls of 1 and wound rolls of 1');
  ok(fx(g, a, f, AXE).rrHit === 1, 'the primarch too');
  ok(!fx(g, z2, f, AXE).rrHit, 'a unit further off does not');
  const g1 = game([PRIMARCH, ZERK], [FOE], { rules: true });
  const z1 = unit(g1, 'Zerks', 0); put(unit(g1, 'Primarch', 0), 20, 20); put(z1, 20, 25); fight(g1, 0, 3);
  ok(!fx(g1, z1, unit(g1, 'Foe', 1), AXE).rrHit, 'none of it at the first level of army rules');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
