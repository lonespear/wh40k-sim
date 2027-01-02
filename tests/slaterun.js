/* The 9 December 2026 update, on tables small enough to check by hand.
 *
 *   the setting     a game names the rules update it is played at; one that names none is played
 *                   at the rulebook as launched, which is what every earlier number was played at
 *   13.09 Hidden    the terrain a model can hide in: dense only at launch, light or dense since
 *   24.18           a weapon that ignores cover against a unit with Stealth: works at launch,
 *                   does nothing since
 *   the Warlord     one Command point at the start of each battle round while the Warlord that
 *                   carries the ability is not destroyed -- under each of its four printed names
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

const FIST   = { n: 'Fists', type: 'M', a: '1', sk: 4, s: 4, ap: 0, d: '1', kw: [] };
const GUN    = { n: 'Gun', type: 'R', rng: 36, a: '4', sk: 3, s: 5, ap: 1, d: '1', kw: [] };
const SEEKER = { n: 'Seeker', type: 'R', rng: 36, a: '4', sk: 3, s: 5, ap: 1, d: '1', kw: ['Ignores Cover'] };
const F = n => ({ n, d: '', src: 'Faction' });
const D = o => Object.assign({ role: 'Infantry', pts: 100, models: 5, base: 32, kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 2,
                               ld: 7, oc: 1, weapons: [GUN, FIST], abilities: [] }, o);
const SQUAD   = D({ id: 'sq', name: 'Squad' });
const SNEAKS  = D({ id: 'sn', name: 'Sneaks', abilities: [{ n: 'Stealth', d: '', src: 'Core' }] });
const SHOOTER = D({ id: 'sh', name: 'Shooter', weapons: [SEEKER, GUN, FIST] });
const TANK    = D({ id: 'tk', name: 'Tank', role: 'Vehicle', models: 1, base: 120, t: 10, w: 14, kw: ['VEHICLE'] });
const CHIEF   = n => D({ id: 'ch_' + n.replace(/\W+/g, ''), name: 'Chief', models: 1, w: 6, kw: ['INFANTRY', 'CHARACTER'], abilities: [F(n)] });
const NOBODY  = D({ id: 'nb', name: 'Nobody', models: 1, w: 6, kw: ['INFANTRY', 'CHARACTER'] });

function game(mine, theirs, o) {
  o = o || {};
  FACTIONS.__slA = mine; FACTIONS.__slB = theirs;
  const army = (f, defs, wl) => ({ name: f, faction: f, detachments: [],
    units: defs.map((d, i) => Object.assign({ defId: d.id, name: d.name }, i === wl ? { warlord: true } : {})) });
  const cfg = { size: 2000, rounds: 5, seed: o.seed || 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
                armies: [army('__slA', mine, o.wlA), army('__slB', theirs, o.wlB)], armyRules: !!o.rules };
  if ('slate' in o) cfg.slate = o.slate;
  const g = new Game(cfg);
  AI.deployAll(g);
  g.areas = []; g._features = null; g.objectives = [];          // an empty table: nothing but the units
  return g;
}
const unit = (g, name, owner) => g.units.find(u => u.name === name && u.owner === owner);
const put = (u, x, y) => { u.x = x; u.y = y; u.deployed = true; u.inReserve = false; u.embarkedIn = null; u._pts = null; u._ptKey = null; u._spC = null; u._spF = null; };
const area = (g, cx, cy, cat) => { const a = { x: cx, y: cy, w: 16, h: 16, poly: null, features: [{ x: cx, y: cy - 7, w: 6, h: 0.4, cat }] }; g.areas.push(a); g._features = null; return a; };
const notes = rep => JSON.stringify(rep.blocks.map(b => b.note));
AI.CFG.pvp = false;

/* ============================================================ the setting */
console.log('== a game names the rules update it is played at ==');
{
  const g = game([SQUAD], [SQUAD]);
  ok(g.slate === null && g.since('dec2026') === false, 'a game that names none is played at the rulebook as launched');
  const h = game([SQUAD], [SQUAD], { slate: 'dec2026' });
  ok(h.slate === 'dec2026' && h.since('dec2026') === true, "`slate: 'dec2026'` is the December update");
  Game.SLATE = 'dec2026';
  const k = game([SQUAD], [SQUAD]), l = game([SQUAD], [SQUAD], { slate: null });
  Game.SLATE = null;
  ok(k.slate === 'dec2026', 'the default for a game that names none can be set once, as the tools do');
  ok(l.slate === null, '  and a game that names the launch rules keeps them whatever the default');
  ok(g.since('some other update') === false, 'an update the engine does not know is never in force');
  const back = Game.deserialise(JSON.parse(JSON.stringify(h.serialise())));
  ok(back.slate === 'dec2026', 'a saved battle comes back under the update it was played at');
  ok(Game.deserialise(JSON.parse(JSON.stringify(g.serialise()))).slate === null, '  and one played at launch rules comes back at launch rules');
}

/* ================================================================= 13.09 */
console.log('== 13.09: what a model can hide in ==');
for (const slate of [null, 'dec2026']) {
  const label = slate ? 'December' : 'launch';
  const g = game([SQUAD, TANK], [SQUAD], { slate });
  const s = unit(g, 'Squad', 0), t = unit(g, 'Tank', 0);
  const light = area(g, 14, 14, 'light'), dense = area(g, 40, 14, 'dense');
  put(s, 14, 15); s.shot = false; s.shotTurn = null;
  ok(g.whollyInArea(s, light), `${label}: the squad stands wholly inside an area whose only feature is light`);
  ok(g.isHidden(s) === !!slate, `${label}: in light terrain it is ${slate ? 'hidden' : 'not hidden'}`);
  put(s, 40, 15);
  ok(g.whollyInArea(s, dense) && g.isHidden(s) === true, `${label}: in dense terrain it is hidden`);
  s.shot = true;
  ok(g.isHidden(s) === false, `${label}: having shot this turn, it is not`);
  s.shot = false; put(s, 28, 30);
  ok(g.isHidden(s) === false, `${label}: in the open it is not`);
  put(t, 14, 15);
  ok(g.isHidden(t) === false, `${label}: a vehicle never is, whatever it stands in`);
}

/* ================================================================= 24.18 */
console.log('== 24.18: a weapon that ignores cover, against Stealth ==');
for (const slate of [null, 'dec2026']) {
  const label = slate ? 'December' : 'launch';
  const g = game([SHOOTER], [SNEAKS, SQUAD], { slate });
  const a = unit(g, 'Shooter', 0), st = unit(g, 'Sneaks', 1), pl = unit(g, 'Squad', 1);
  put(a, 20, 12); put(st, 20, 26); put(pl, 30, 26);
  g.activePlayer = 0; g.phase = 'shooting';
  ok(g.hasStealth(st) && !g.hasStealth(pl) && g.hasCover(a, st), `${label}: Stealth gives its unit the benefit of cover`);
  const plain = notes(g.resolveAttacks(a, st, [GUN], false));
  ok(/target has cover/.test(plain), `${label}: an ordinary gun is hit by that cover`);
  const seek = notes(g.resolveAttacks(a, st, [SEEKER], false));
  ok(/target has cover/.test(seek) === !!slate, `${label}: a gun that ignores cover ${slate ? 'is hit by it too' : 'is not'}`);
  pl.smokescreen = g.phase;
  const smoke = notes(g.resolveAttacks(a, pl, [SEEKER], false));
  ok(!/cover/.test(smoke), `${label}: against a unit without Stealth, ignoring cover still ignores it`);
  ok(/Smokescreen/.test(notes(g.resolveAttacks(a, pl, [GUN], false))), `${label}:   which an ordinary gun does not`);
}

/* ============================================================ the Warlord */
console.log("== the Warlord's Command point ==");
for (const name of ['Strategic Commander', 'Da Boss', 'Aquila Commander', 'Transhuman Strategist']) {
  const C = CHIEF(name);
  const g = game([C, SQUAD], [NOBODY, SQUAD], { rules: true, wlA: 0, wlB: 0 });
  const w = unit(g, 'Chief', 0);
  ok(w.warlord === true && unit(g, 'Squad', 0).warlord === false, `${name}: the list says who the Warlord is`);
  const cp = g.cp.slice();
  R.startRound(g);
  ok(g.cp[0] === cp[0] + 1, `${name}: +1 CP at the start of the battle round`, `${cp[0]} -> ${g.cp[0]}`);
  ok(g.cp[1] === cp[1], `${name}: a Warlord without the ability earns nothing`);
  ok(/Warlord/.test(JSON.stringify(g.log[0])), `${name}: and the log says why`);
  R.startRound(g);
  ok(g.cp[0] === cp[0] + 2, `${name}: and again at the start of the next`);
  w.inReserve = true; w.deployed = false;
  R.startRound(g);
  ok(g.cp[0] === cp[0] + 3, `${name}: a Warlord in reserves is not destroyed, and is paid`);
  w.dead = true;
  R.startRound(g);
  ok(g.cp[0] === cp[0] + 3, `${name}: a destroyed Warlord earns nothing`);
}
{
  const C = CHIEF('Strategic Commander');
  const g = game([C, SQUAD], [SQUAD], { rules: true, wlA: 1 });
  const cp = g.cp[0]; R.startRound(g);
  ok(g.cp[0] === cp, 'the ability on a model that is not the Warlord earns nothing');
  const h = game([C, SQUAD], [SQUAD], { rules: true });
  const cp2 = h.cp[0]; R.startRound(h);
  ok(h.cp[0] === cp2, 'a list that names no Warlord earns nothing: data from before the update is owed nothing');
  const k = game([C, SQUAD], [SQUAD], { wlA: 0 });
  const cp3 = k.cp[0]; R.startRound(k);
  ok(k.rules === null && k.cp[0] === cp3, 'a game that does not play army rules pays nothing');
  const back = Game.deserialise(JSON.parse(JSON.stringify(game([C, SQUAD], [SQUAD], { rules: true, wlA: 0 }).serialise())));
  ok(back.units.find(u => u.name === 'Chief').warlord === true, 'a saved battle remembers its Warlord');
  ok(['Strategic Commander', 'Da Boss', 'Aquila Commander', 'Transhuman Strategist'].every(n => /Warlord/.test(R.played(n) || '')),
     'the rules checklist lists it as played, under each name');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
