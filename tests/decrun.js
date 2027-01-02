/* H11 `deploy`, H12 `cards`, H13 `reroll` -- three decisions a player makes and the policy did not --
 * and `zone`, which is a rule and not a decision: set up wholly inside the deployment zone.
 * All default OFF. `pvp` turns on `cards`, `reroll` and `zone` with H8-H10. It does not turn on
 * `deploy`, which lost its duels (docs/GLIDEPATH.md, 2027-01-01 night) and stays its own switch.
 *
 *   H11 set-up: the cheap units go down first and the ones the game turns on go down last; a
 *       unit is set up out of sight of the enemy's zone in proportion to how much of the enemy
 *       army is guns; scout moves are chosen once the roll for first turn is known.
 *   H12 the secondary cards in hand: what a square, an objective, a kill or an action is worth
 *       to them, asked of the engine's own scorer (SECONDARY.scoreCard) and never restated here.
 *   H13 15.02 Command Re-roll on a charge that was worth making and fell short.
 *
 * What is tested is that each does what it says on a table small enough to check by hand.
 * Whether any of them WINS more is tools/duel.js, and whether a game looks more like a real one
 * is tools/playstyle.js; docs/GLIDEPATH.md records both.
 *
 * The card tests need the transcribed cards (data/missions/secondaries.json, which is not in
 * the repository). Without them they are skipped and say so.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const MISSION_ACTIONS = require(ROOT + '/js/actions.js');
const PRIMARY = require(ROOT + '/js/primaries.js');
const SECONDARY = require(ROOT + '/js/secondaries.js');
const have = f => fs.existsSync(ROOT + '/data/missions/' + f);
const CARDS = have('secondaries.json') && have('primaries.json');
if (CARDS) {
  PRIMARY.loadSync(JSON.parse(fs.readFileSync(ROOT + '/data/missions/primaries.json', 'utf8')));
  SECONDARY.loadSync(JSON.parse(fs.readFileSync(ROOT + '/data/missions/secondaries.json', 'utf8')));
}
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map,
                               PRIMARY, SECONDARY, MISSION_ACTIONS });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };
const SWITCHES = ['ride', 'stage', 'ingress', 'pvp', 'deploy', 'cards', 'reroll', 'zone'];
const off = () => { for (const k of SWITCHES) AI.CFG[k] = false; AI.CFG.stratagems = true; };
const mean = a => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);

const AXE    = { n: 'Chainaxe', type: 'M', a: '3', sk: 3, s: 5, ap: 1, d: '1', kw: [] };
const FIST   = { n: 'Fists', type: 'M', a: '1', sk: 4, s: 4, ap: 0, d: '1', kw: [] };
const GUN    = { n: 'Lasgun', type: 'R', rng: 24, a: '1', sk: 4, s: 3, ap: 0, d: '1', kw: [] };
const CANNON = { n: 'Cannon', type: 'R', rng: 48, a: '4', sk: 3, s: 9, ap: 2, d: '3', kw: [] };
const D = o => Object.assign({ role: 'Infantry', pts: 100, models: 5, base: 32, kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 2,
                               ld: 7, oc: 1, weapons: [FIST], abilities: [] }, o);
const HAMMER = D({ id: 'hm', name: 'Hammer', models: 10, m: 8, weapons: [AXE], pts: 250 });
const SQUAD  = D({ id: 'sq', name: 'Squad', models: 10, m: 8, weapons: [AXE], pts: 200 });
const LINE   = D({ id: 'ln', name: 'Gunline', models: 5, weapons: [CANNON, FIST] });
const LINE2  = D({ id: 'l2', name: 'Battery', models: 5, weapons: [CANNON, FIST] });
const LINE3  = D({ id: 'l3', name: 'Redoubt', models: 5, weapons: [CANNON, FIST] });
const CHAFF  = D({ id: 'cf', name: 'Chaff', models: 5, weapons: [GUN, FIST], pts: 50 });
const CHAFF2 = D({ id: 'c2', name: 'Fodder', models: 5, weapons: [GUN, FIST], pts: 50 });
const BRAWL  = D({ id: 'bw', name: 'Brawlers', models: 5, m: 6, weapons: [AXE], pts: 150 });
const BRAWL2 = D({ id: 'b2', name: 'Bruisers', models: 5, m: 6, weapons: [AXE], pts: 150 });
const HERD   = D({ id: 'hd', name: 'Herd', models: 10, oc: 2, sv: 6, w: 1, weapons: [FIST] });
const SCOUT  = D({ id: 'sc', name: 'Outriders', models: 3, m: 10, weapons: [GUN, FIST],
                   abilities: [{ n: 'Scouts 6"', d: '', src: 'Core' }] });
const CHAMP  = D({ id: 'ch', name: 'Champion', models: 1, w: 5, kw: ['INFANTRY', 'CHARACTER'], weapons: [AXE] });
const CHAMP2 = D({ id: 'c3', name: 'Herald', models: 1, w: 5, kw: ['INFANTRY', 'CHARACTER'], weapons: [AXE] });
const TANK   = D({ id: 'tk', name: 'Tank', role: 'Vehicle', models: 1, base: 120, kw: ['VEHICLE'], m: 10, t: 10, w: 14, weapons: [CANNON, FIST] });

/* A layout with ruins on it: the exposure tests are about what the ruins hide. */
const BOARD = TERRAIN_LAYOUTS.find(l => (l.features || l.areas || l.terrain || []).length > 3) || TERRAIN_LAYOUTS[0];
function fresh(mine, theirs, seed, extra) {
  FACTIONS.__decA = mine; FACTIONS.__decB = theirs;
  const army = (f, defs) => ({ name: f, faction: f, units: defs.map(d => ({ defId: d.id, name: d.name })) });
  return new Game(Object.assign({ size: 2000, rounds: 5, seed: seed || 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id,
                                  layoutId: BOARD.id, armies: [army('__decA', mine), army('__decB', theirs)] }, extra || {}));
}
function empty(mine, theirs, seed) {                       // deployed, then everything but the units removed
  const g = fresh(mine, theirs, seed);
  AI.deployAll(g);
  g.areas = []; g._features = null; g.objectives = [];
  return g;
}
const MODELS = { sight: 'models' };                       // 06.01, the rule as written: what the ruins hide depends on it
/* Every unit set up by hand, wholly inside its zone, in a fixed order -- so a unit with Scouts
   is eligible to scout (24.32) whatever the AI would have done with it. */
function setUp(g) {
  for (const p of [0, 1]) {
    const z = g.zones[p], xs = z.map(q => q.x), ys = z.map(q => q.y);
    const spots = [];
    for (let i = 0; i < 14; i++) for (let j = 0; j < 10; j++)
      spots.push([Math.min(...xs) + (i + 0.5) * (Math.max(...xs) - Math.min(...xs)) / 14, Math.min(...ys) + (j + 0.5) * (Math.max(...ys) - Math.min(...ys)) / 10]);
    g._todo = (g._todo || []).concat(g.units.filter(u => u.owner === p).map(u => ({ u, spots })));
  }
  let guard = 0;
  while (!g.allDeployed() && guard++ < 50) {
    const p = g.nextDeployer(), job = g._todo.find(j => j.u.owner === p && !j.u.deployed);
    if (!job) break;
    const u = job.u;
    for (const [x, y] of job.spots) {
      if (!g.inZone(x, y, p)) continue;
      const ox = u.x, oy = u.y; u.x = x; u.y = y;
      const whole = g.whollyInZone(u, p); u.x = ox; u.y = oy;
      if (whole && !g.canStandAt(u, x, y) && !g.deployUnit(u, x, y)) break;
    }
    if (!u.deployed) break;
  }
  return g;
}
const unit = (g, name, owner) => g.units.find(u => u.name === name && u.owner === owner);
const put = (u, x, y) => { u.x = x; u.y = y; u.deployed = true; u.inReserve = false; u._pts = null; u._ptKey = null; u._spC = null; u._spF = null; };

console.log('== the four switches exist and are off ==');
ok(['deploy', 'cards', 'reroll', 'zone'].every(k => AI.CFG[k] === false), 'deploy, cards, reroll and zone default to false');
off();

/* ================================================================== H11 */
console.log('\n== H11: the order units are set up in ==');
{
  const order = sw => {
    off(); AI.CFG.deploy = sw;
    const g = fresh([HAMMER, LINE, CHAFF, CHAFF2], [LINE2, BRAWL, HERD], 7);
    const seen = [[], []], real = g.deployUnit.bind(g);
    g.deployUnit = (u, x, y) => { const r = real(u, x, y); if (!r && u.deployed) seen[u.owner].push({ n: u.name, w: AI.worthOf(g, u) }); return r; };
    AI.deployAll(g);
    return seen;
  };
  const a = order(false), b = order(true);
  ok(a[0].length >= 3 && a[0][0].n === 'Hammer', 'switch off: roster order, so the most valuable unit goes down first', a[0].map(x => x.n).join(', '));
  ok(b[0].length === a[0].length, 'switch on: the same units are set up', b[0].map(x => x.n).join(', '));
  ok(b[0].every((x, i) => i === 0 || x.w >= b[0][i - 1].w - 1e-9), '  cheapest first, and never a dearer unit before a cheaper one', b[0].map(x => x.w.toFixed(1)).join(' '));
  const dearest = a[0].slice().sort((x, y) => y.w - x.w)[0].n;
  ok(b[0][b[0].length - 1].n === dearest, '  what the AI values most goes down last', dearest);
  ok(b[1].every((x, i) => i === 0 || x.w >= b[1][i - 1].w - 1e-9), '  the other seat the same');
  const c = (off(), AI.CFG.deploy = [true, false], order([true, false]));
  ok(c[0][c[0].length - 1].n === dearest && c[1].map(x => x.n).join() === a[1].map(x => x.n).join(), 'the switch is per seat: seat 0 sorted, seat 1 in roster order');
}

console.log('\n== H11: how much of the enemy army is guns, read off its roster ==');
{
  off();
  const g = fresh([LINE, LINE2, CHAFF], [BRAWL, BRAWL2, HERD], 3);
  ok(AI.gunShare(g, 0) > 0.8, 'cannons and lasguns: nearly all of it', AI.gunShare(g, 0).toFixed(2));
  ok(AI.gunShare(g, 1) < 0.1, 'axes and fists: none of it', AI.gunShare(g, 1).toFixed(2));
  ok(g.units.every(u => !u.deployed), '  and it is known before a model is on the table');
}

console.log('\n== H11: out of sight of the enemy deployment zone ==');
{
  off();
  const g0 = empty([HAMMER, CHAFF], [LINE, LINE2], 5), h0 = unit(g0, 'Hammer', 0);
  ok(Math.abs(AI.exposure(g0, h0) - 1) < 1e-9, 'a bare table hides nothing: exposure 1', AI.exposure(g0, h0).toFixed(2));

  const g = fresh([HAMMER, CHAFF], [LINE, LINE2], 5, MODELS);
  AI.deployAll(g);
  const h = unit(g, 'Hammer', 0), z = g.zones[0];
  const x0 = Math.min(...z.map(q => q.x)), x1 = Math.max(...z.map(q => q.x)), y0 = Math.min(...z.map(q => q.y)), y1 = Math.max(...z.map(q => q.y));
  const home = { x: h.x, y: h.y }, ex = [];
  for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) {
    const x = x0 + (i + 0.5) * (x1 - x0) / 12, y = y0 + (j + 0.5) * (y1 - y0) / 8;
    if (!g.inZone(x, y, 0) || g.canStandAt(h, x, y)) continue;
    put(h, x, y); ex.push(AI.exposure(g, h));
  }
  put(h, home.x, home.y);
  ok(ex.every(e => e >= 0 && e <= 1), 'on a board with ruins: always between 0 and 1', ex.length + ' places tried');
  ok(Math.min(...ex) < Math.max(...ex) - 0.2, '  and the ruins make a difference to it', Math.min(...ex).toFixed(2) + ' to ' + Math.max(...ex).toFixed(2));

  // what the switch does with that, against a gun line, over several set-ups
  const run = (sw, seed) => {
    off(); AI.CFG.deploy = sw;
    const q = fresh([HAMMER, CHAFF, CHAFF2], [LINE, LINE2, LINE3], seed, MODELS);
    AI.deployAll(q);
    const top = q.live(0).slice().sort((a, b) => AI.worthOf(q, b) - AI.worthOf(q, a))[0];
    const guns = q.live(1).filter(e => AI.reach(e) > 12);
    return { ex: AI.exposure(q, top), seen: guns.filter(e => q.gap(e, top) <= AI.reach(e) && q.hasLos(e, top)).length / Math.max(1, guns.length) };
  };
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const A = seeds.map(s => run(false, s)), B = seeds.map(s => run([true, false], s));
  ok(mean(B.map(r => r.ex)) < mean(A.map(r => r.ex)) - 0.05, 'against three batteries, the most valuable unit is set up where less of their zone can see it',
     mean(A.map(r => r.ex)).toFixed(2) + ' off, ' + mean(B.map(r => r.ex)).toFixed(2) + ' on, over ' + seeds.length + ' set-ups');
  ok(mean(B.map(r => r.seen)) <= mean(A.map(r => r.seen)), '  and no more of the batteries themselves can see it than before',
     (100 * mean(A.map(r => r.seen))).toFixed(0) + '% off, ' + (100 * mean(B.map(r => r.seen))).toFixed(0) + '% on');
}

console.log('\n== H11: hiding is worth what the enemy\'s guns are worth ==');
{
  off();
  const spot = (theirs) => {
    const g = fresh([HAMMER, CHAFF], theirs, 5, MODELS), h = unit(g, 'Hammer', 0), z = g.zones[0];
    const xs = z.map(q => q.x), ys = z.map(q => q.y);
    let best = null;                                        // the most exposed legal place in our zone
    for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) {
      const x = Math.min(...xs) + (i + 0.5) * (Math.max(...xs) - Math.min(...xs)) / 12, y = Math.min(...ys) + (j + 0.5) * (Math.max(...ys) - Math.min(...ys)) / 8;
      if (!g.inZone(x, y, 0) || g.canStandAt(h, x, y)) continue;
      h.x = x; h.y = y; const e = AI.exposure(g, h);
      if (!best || e > best.e) best = { e, x, y };
    }
    let hid = null;                                         // and the least
    for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) {
      const x = Math.min(...xs) + (i + 0.5) * (Math.max(...xs) - Math.min(...xs)) / 12, y = Math.min(...ys) + (j + 0.5) * (Math.max(...ys) - Math.min(...ys)) / 8;
      if (!g.inZone(x, y, 0) || g.canStandAt(h, x, y)) continue;
      h.x = x; h.y = y; const e = AI.exposure(g, h);
      if (!hid || e < hid.e) hid = { e, x, y };
    }
    const cost = e => e * (2 + Math.min(10, AI.worthOf(g, h) * 0.25)) * (0.25 + 1.5 * AI.gunShare(g, 1));
    return { gap: best.e - hid.e, paid: cost(best.e) - cost(hid.e), share: AI.gunShare(g, 1) };
  };
  const guns = spot([LINE, LINE2]), axes = spot([BRAWL, BRAWL2]);
  ok(guns.gap > 0.2 && Math.abs(guns.gap - axes.gap) < 1e-9, 'the same two places, one in the open and one hidden, against two different armies', guns.gap.toFixed(2));
  ok(guns.paid > axes.paid * 3, 'standing in the open costs several times more against a gun line than against an army of axes',
     guns.paid.toFixed(1) + ' v ' + axes.paid.toFixed(1) + ' (gun share ' + guns.share.toFixed(2) + ' v ' + axes.share.toFixed(2) + ')');
}

console.log('\n== H11: what is already on the table ==');
{
  off();
  const g = empty([LINE, HAMMER], [BRAWL, HERD, LINE2], 5);
  const line = unit(g, 'Gunline', 0), ham = unit(g, 'Hammer', 0), br = unit(g, 'Brawlers', 1), herd = unit(g, 'Herd', 1), bat = unit(g, 'Battery', 1);
  for (const e of [br, herd, bat]) e.deployed = false;
  put(ham, 5, 5);
  const at = (u, x, y, tempo) => AI.placeScoreSetUp(g, u, x, y, tempo);

  const alone = at(line, 22, 22, false);
  put(br, 32, 22);
  const near = at(line, 22, 22, false), nearFirst = at(line, 22, 22, true);
  put(line, 22, 22); const gp = g.gap(line, br);
  ok(near < alone, 'a gun unit ' + gp.toFixed(0) + '" from enemy axes: the place is worth less with them there', alone.toFixed(1) + ' -> ' + near.toFixed(1));
  ok(alone - nearFirst < alone - near, '  and less again if they have the first turn than if we do', (alone - near).toFixed(1) + ' v ' + (alone - nearFirst).toFixed(1));
  br.deployed = false;

  const lone = at(ham, 22, 22, true);
  put(herd, 34, 22);
  const prey = at(ham, 22, 22, true), preyLate = at(ham, 22, 22, false);
  ok(prey > lone, 'a melee unit within reach of something it can kill: the place is worth more', lone.toFixed(1) + ' -> ' + prey.toFixed(1));
  ok(prey - lone > preyLate - lone, '  and most when it has the first turn to do it in', (prey - lone).toFixed(1) + ' v ' + (preyLate - lone).toFixed(1));
  herd.deployed = false;

  const quiet = at(ham, 22, 22, false);
  put(bat, 40, 22);
  ok(at(ham, 22, 22, false) < quiet, 'in range and sight of a battery already set up: worth less', quiet.toFixed(1) + ' -> ' + at(ham, 22, 22, false).toFixed(1));
}

console.log('\n== H11: scout moves come after the roll for first turn, and are the driver\'s to choose ==');
{
  off();
  const make = seed => fresh([SCOUT, LINE, CHAFF], [BRAWL, LINE2], seed);
  let g = make(9), asked = [];
  g.scoutChooser = u => { asked.push({ n: u.name, first: g.firstPlayer, x: u.x, y: u.y }); return false; };
  setUp(g);
  const sc = unit(g, 'Outriders', 0);
  ok(asked.length === 1 && asked[0].n === 'Outriders', 'the engine asks the chooser about each unit that may scout', asked.map(a => a.n).join());
  ok(asked.length === 1 && (asked[0].first === 0 || asked[0].first === 1), '  and by then the first turn is decided', asked.length ? 'first player ' + asked[0].first : '');
  ok(asked.length === 1 && !sc.scouted && sc.x === asked[0].x && sc.y === asked[0].y, '  "stay" (false) leaves it where it was set up');
  ok(g.round === 1, '  and the battle starts');

  const plainG = setUp(make(9)), plain = unit(plainG, 'Outriders', 0);
  ok(plain.scouted === true, 'with no chooser the engine moves it, as it always has');
  g = make(9); g.scoutChooser = () => undefined; setUp(g);
  const dflt = unit(g, 'Outriders', 0);
  ok(dflt.x === plain.x && dflt.y === plain.y && dflt.scouted === true, 'no answer from the chooser: exactly that move');
  g = make(9); g.scoutChooser = () => ({ x: 999, y: 999 }); setUp(g);
  const bad = unit(g, 'Outriders', 0);
  ok(bad.x === plain.x && bad.y === plain.y, 'a point the rules refuse: the same');
  g = make(9); let want = null;
  g.scoutChooser = u => (want = { x: u.x, y: u.y + (u.y < g.h / 2 ? 2 : -2) });
  setUp(g);
  const moved = unit(g, 'Outriders', 0);
  ok(want && moved.scouted === true && moved.x === want.x && moved.y === want.y, 'a legal point: the unit goes there and nowhere else');
  ok(g.serialise().length > 0, '  and a game with a chooser on it still saves');

  off();
  ok(AI.chooseScout(plainG, plain) === undefined, 'the AI, switch off: no opinion (the engine\'s move stands)');
  // the AI's own choice, with the unit still free to scout
  g = make(9); g.scoutChooser = () => false; setUp(g);
  const free = unit(g, 'Outriders', 0);
  AI.CFG.deploy = true;
  for (const first of [0, 1]) {
    g.firstPlayer = first;
    const c = AI.chooseScout(g, free);
    const x = free.x, y = free.y;
    const legal = c === false || (!!c && g.scoutMove(free, c.x, c.y) === null);
    ok(legal, 'switch on, ' + (first === 0 ? 'we' : 'they') + ' have the first turn: it stays, or names a move the engine accepts', c === false ? 'stays' : c ? 'moves ' + Math.hypot(c.x - x, c.y - y).toFixed(1) + '"' : String(c));
    put(free, x, y); free.scouted = false;
  }
  // and through a whole set-up
  const whole = seed => { off(); AI.CFG.deploy = true; const q = make(seed); AI.deployAll(q); return q; };
  const w1 = whole(11), w2 = whole(11);
  ok(w1.round === 1 && w1.units.filter(u => u.deployed).every(u => Number.isFinite(u.x) && Number.isFinite(u.y)), 'a whole set-up with the switch on reaches round 1 with every unit somewhere');
  ok(w1.serialise() === w2.serialise(), '  and the same seed sets up the same way twice');
  const s = unit(w1, 'Outriders', 0);
  ok(!s.scouted || w1.live(1).every(e => w1.gap(s, e) > Game.SCOUT_SAFE), '  a scout that moved ended more than ' + Game.SCOUT_SAFE + '" from every enemy (24.32)');
  ok(w1.units.filter(u => u.deployed && !u.scouted).every(u => w1.whollyInZone(u, u.owner)), '  and every unit was set up wholly inside its zone, which the engine\'s own test does not insist on');
  off(); AI.CFG.zone = true;
  const wz = make(11), zOrder = [], zReal = wz.deployUnit.bind(wz);
  wz.deployUnit = (u, x, y) => { const r = zReal(u, x, y); if (!r && u.owner === 0) zOrder.push(u.name); return r; };
  AI.deployAll(wz);
  ok(wz.units.filter(u => u.deployed && !u.scouted).every(u => wz.whollyInZone(u, u.owner)), '`zone` alone: every unit wholly inside its zone');
  ok(zOrder.join() === wz.units.filter(u => u.owner === 0 && zOrder.includes(u.name)).map(u => u.name).join(), '  and nothing else about set-up changes: roster order', zOrder.join(', '));
  ok(AI.chooseScout(wz, unit(wz, 'Outriders', 0)) === undefined, '  and scout moves are still the engine\'s');
  off();
  const w0 = make(11); AI.deployAll(w0);
  console.log('      (switch off, same seed: ' + w0.units.filter(u => u.deployed && !u.scouted && !w0.whollyInZone(u, u.owner)).length + ' of ' + w0.units.filter(u => u.deployed).length + ' units stand partly outside their zone)');
}

/* ================================================================== H12 */
console.log('\n== H12: the cards in hand ==');
if (!CARDS) {
  console.log('SKIP  the secondary cards are not in this checkout (data/missions/secondaries.json); 0 of the card tests ran');
} else {
  off();
  const deal = (g, p, cards, mode) => { const st = g.secState[p]; st.mode = mode || 'tactical'; st.active = cards.slice(); g._aiCardObj = null; g._aiCardKill = null; return st; };
  const game = seed => { off(); const g = fresh([HAMMER, LINE, CHAFF], [CHAMP, CHAMP2, TANK, HERD, BRAWL], seed || 5); AI.deployAll(g); g.round = 2; g.activePlayer = 0; g.phase = 'movement'; return g; };
  const all = Object.keys(SECONDARY.data.missions);

  let g = game();
  const chaff = unit(g, 'Chaff', 0), ham = unit(g, 'Hammer', 0), foe = g.live(1)[0];
  ok(!!g.secState && !!g.secState[0], 'a game with the cards loaded deals each player a hand');

  // -- position
  deal(g, 0, ['behind-enemy-lines', 'no-prisoners']);
  const home = { x: chaff.x, y: chaff.y };
  const atHome = AI.cardVP(g, 0);
  const deep = (() => {                                     // a place well inside the enemy zone
    const z = g.zones[1], cx = mean(z.map(q => q.x)), cy = mean(z.map(q => q.y));
    let best = null;
    for (let i = 0; i < 14; i++) for (let j = 0; j < 10; j++) {
      const x = g.w * (i + 0.5) / 14, y = g.h * (j + 0.5) / 10;
      put(chaff, x, y);
      if (!g.whollyInZone(chaff, 1)) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (!best || d < best.d) best = { d, x, y };
    }
    put(chaff, home.x, home.y);
    return best;
  })();
  foe.x = foe.x; put(chaff, deep.x, deep.y);
  const inTheirs = AI.cardVP(g, 0);
  ok(inTheirs > atHome, 'a card that pays for units in the enemy deployment zone: the hand is worth more with a unit there', atHome + ' -> ' + inTheirs + ' VP');
  const T = AI.buildTables(g, 0);
  const diff = sw => { AI.CFG.cards = sw; const a = AI.posScore(g, chaff, deep.x, deep.y, T, 0), b = AI.posScore(g, chaff, home.x, home.y, T, 0); AI.CFG.cards = false; return a - b; };
  ok(diff(true) > diff(false) + 1, '  and with the switch on the square itself is worth that much more to the unit', diff(false).toFixed(1) + ' off, ' + diff(true).toFixed(1) + ' on');
  put(chaff, home.x, home.y);

  // -- the list of position cards is checked against the cards themselves
  {
    const q = game(6), mover = unit(q, 'Chaff', 0);
    const spots = []; for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) spots.push([q.w * (i + 0.5) / 6, q.h * (j + 0.5) / 5]);
    const moves = (slug, mode) => {
      const st = deal(q, 0, [slug], mode); st.beacon = mover.uid;
      const card = SECONDARY.data.missions[slug], seen = new Set(), at = { x: mover.x, y: mover.y };
      for (const [x, y] of spots) { put(mover, x, y); seen.add(['end-of-turn', 'end-of-opponent-turn'].map(t => SECONDARY.scoreCard(q, 0, card, st.mode, t).vp).join('/')); }
      put(mover, at.x, at.y);
      return seen.size > 1;
    };
    const stray = all.filter(s => !AI.CARD_POS.has(s) && (moves(s, 'tactical') || moves(s, 'fixed')));
    ok(stray.length === 0, 'no card outside the AI\'s list of position cards changes its score when a unit is moved', stray.join(', ') || all.length + ' cards checked');
    const live = [...AI.CARD_POS].filter(s => all.includes(s) && moves(s, 'tactical'));
    ok(live.length >= 4, '  and the cards on the list do', live.length + ' of ' + AI.CARD_POS.size);
  }

  // -- objectives
  g = game();
  const objs = g.objectives.filter(o => !o.razed);
  const st = deal(g, 0, ['a-tempting-target', 'no-prisoners']);
  st.temptingTarget = objs[objs.length - 1].id;
  const worth = objs.map(o => AI.cardObjective(g, o, 0));
  ok(worth[worth.length - 1] > 0 && worth.slice(0, -1).every(v => v === 0), 'a card about one named objective raises that objective and no other', worth.map(v => v.toFixed(0)).join(' '));
  const before = objs.map(o => o.held);
  ok(objs.every((o, i) => o.held === before[i]), '  asking leaves the table as it was');
  AI.CFG.cards = [true, false];
  ok(AI.cardObjective(g, objs[objs.length - 1], 1) === 0 || g.secState[1].active.length > 0, '  it is the asker\'s own hand that is read');
  off();
  deal(g, 0, ['no-prisoners', 'assassination']);
  ok(objs.every(o => AI.cardObjective(g, o, 0) === 0), 'a hand of kill cards raises no objective');

  // -- kills
  g = game();
  const champ = unit(g, 'Champion', 1), herald = unit(g, 'Herald', 1), tank = unit(g, 'Tank', 1), herd = unit(g, 'Herd', 1);
  deal(g, 0, ['assassination', 'bring-it-down']);
  g.killLog = [[], []];
  const kc = AI.cardKill(g, champ, 0), kt = AI.cardKill(g, tank, 0), kh = AI.cardKill(g, herd, 0);
  ok(kc > 0 && kt > 0 && kh === 0, 'a hand that wants a character and a big model: both are worth more dead, a herd of one-wound models is not', [kc, kt, kh].join(' '));
  ok(g.killLog[0].length === 0, '  asking leaves the kill log as it was');
  g.killLog[0].push(champ);
  ok(AI.cardKill(g, herald, 0) === 0, 'tactical: once one character is dead this turn, a second pays nothing more');
  g.killLog[0].length = 0;
  deal(g, 0, ['assassination', 'bring-it-down'], 'fixed');
  const f1 = AI.cardKill(g, champ, 0);
  g.killLog[0].push(champ); g._aiCardKill = null;
  const f2 = AI.cardKill(g, herald, 0);
  g.killLog[0].length = 0;
  ok(f1 > 0 && f2 > 0, 'fixed: the same card pays for every character, and the AI reads that off the card', f1 + ' then ' + f2);
  deal(g, 0, ['behind-enemy-lines', 'centre-ground']);
  ok(AI.cardKill(g, champ, 0) === 0, 'a hand of position cards puts no price on a kill');

  // -- actions
  g = game();
  deal(g, 0, ['plunder', 'no-prisoners']);
  const c0 = { x: chaff.x, y: chaff.y };
  const mover = unit(g, 'Chaff', 0), big = unit(g, 'Hammer', 0);
  let found = null, open = null;
  for (let i = 0; i < 20 && !(found && open); i++) for (let j = 0; j < 14 && !(found && open); j++) {
    const x = g.w * (i + 0.5) / 20, y = g.h * (j + 0.5) / 14;
    put(mover, x, y);
    const v = AI.cardAction(g, mover, 0), inTerrain = g.areasContaining(mover, false).length > 0;
    if (v > 0 && !found) found = { x, y, v };
    if (!inTerrain && !open) open = { x, y, v };
  }
  put(mover, c0.x, c0.y);
  ok(g.phase === 'movement', 'asking whether an action could be started does not change the phase');
  ok(!!found, 'with the terrain-action card in hand, there is terrain worth standing in', found ? found.v.toFixed(1) : 'none found');
  ok(!!open && open.v === 0, '  and open ground is worth nothing to it', open ? String(open.v) : 'no open ground');
  if (found) {
    const at = { x: big.x, y: big.y };
    put(big, found.x, found.y); const vb = AI.cardAction(g, big, 0); put(big, at.x, at.y);
    ok(vb < found.v, '  the terrain is worth more to a cheap unit than to the hammer, which has better things to do', found.v.toFixed(1) + ' v ' + vb.toFixed(1));
    deal(g, 0, ['no-prisoners', 'assassination']);
    put(mover, found.x, found.y);
    ok(AI.cardAction(g, mover, 0) === 0, '  and worth nothing once the card is not in hand');
    put(mover, c0.x, c0.y);
  }

  // -- no hand, no effect
  g = game(); g.secState = null;
  ok(AI.cardVP(g, 0) === 0 && AI.cardKill(g, unit(g, 'Champion', 1), 0) === 0 && g.objectives.every(o => AI.cardObjective(g, o, 0) === 0) && AI.cardAction(g, unit(g, 'Chaff', 0), 0) === 0,
     'a game with no cards: every one of these is zero');
}

/* ================================================================== H13 */
console.log('\n== H13: 15.02 Command Re-roll on a charge that fell short ==');
{
  const go = (seed, sw, cp, dist, strat) => {
    off(); AI.CFG.reroll = sw; if (strat === false) AI.CFG.stratagems = false;
    const g = empty([SQUAD], [HERD], seed);
    const sq = unit(g, 'Squad', 0), herd = unit(g, 'Herd', 1);
    put(sq, 15, 22); put(herd, 15 + dist, 22);
    const gap0 = g.gap(sq, herd);
    g.round = 2; g.phase = 'charge'; g.activePlayer = 0; g.cp = [cp, 0];
    g.units.forEach(u => { u.moveMode = null; u.noChargeThisTurn = false; u.arrivedThisTurn = false; u.charged = false; u.chargeRoll = null; });
    AI.takeCharge(g, 0);
    return { gap0, charged: g.gap(sq, herd) <= Game.ENGAGEMENT_RANGE + 0.01, spent: cp - g.cp[0] };
  };
  const seeds = Array.from({ length: 40 }, (_, i) => i + 1);
  const probe = go(1, false, 1, 13);
  const need = Math.ceil(probe.gap0 - Game.ENGAGEMENT_RANGE);
  ok(need >= 6 && need <= 8, 'the test charge needs a roll a re-roll is worth trying for', probe.gap0.toFixed(1) + '" apart, needs ' + need + '+');
  const offRuns = seeds.map(s => go(s, false, 1, 13)), onRuns = seeds.map(s => go(s, true, 1, 13));
  const made = seeds.filter((_, i) => offRuns[i].charged).length;
  ok(made > 3 && made < seeds.length - 3, '  over ' + seeds.length + ' games it is made in some and missed in others', made + ' made');
  ok(offRuns.every(r => r.spent === 0), 'switch off: no command point is ever spent on it');
  ok(seeds.every((_, i) => !offRuns[i].charged || onRuns[i].spent === 0), 'switch on: a charge that was made the first time is never re-rolled');
  ok(seeds.every((_, i) => offRuns[i].charged || onRuns[i].spent === 1), '  and every charge that fell short is, for 1 CP');
  const saved = seeds.filter((_, i) => !offRuns[i].charged && onRuns[i].charged).length;
  ok(saved > 0 && seeds.every((_, i) => !offRuns[i].charged || onRuns[i].charged), '  some of those are then made, and none that was made is lost', saved + ' of ' + (seeds.length - made) + ' saved');
  ok(seeds.every(s => go(s, true, 0, 13).spent === 0), 'with no command point to spend: nothing is spent and nothing breaks');
  ok(seeds.every(s => go(s, true, 1, 13, false).spent === 0), 'with the seat\'s stratagems switched off: the same');
  const far = go(1, true, 1, 15.6), needFar = Math.ceil(far.gap0 - Game.ENGAGEMENT_RANGE);
  ok(needFar >= 9 && seeds.every(s => go(s, true, 1, 15.6).spent === 0), 'a charge that needs a ' + needFar + '+: not worth a point, so it is left', far.gap0.toFixed(1) + '" apart');
}

/* ================================================================== whole games */
console.log('\n== whole games ==');
{
  const play = (seed, cfg) => {
    off(); Object.assign(AI.CFG, cfg);
    const g = fresh([HAMMER, LINE, CHAFF, SCOUT], [BRAWL, LINE2, HERD, TANK], seed);
    AI.deployAll(g); AI.playGame(g, { sides: [0, 1] });
    return g;
  };
  for (const seed of [2, 3]) {
    const g = play(seed, { deploy: true, cards: true, reroll: true });
    ok(g.gameOver && g.vp.every(Number.isFinite), 'seed ' + seed + ': a game with all three on for both seats plays to the end', g.vp.join(' - '));
  }
  const a = play(4, { pvp: true }), b = play(4, { ride: true, stage: true, ingress: true, cards: true, reroll: true, zone: true });
  ok(a.serialise() === b.serialise(), '`pvp` is exactly ride, stage, ingress, cards, reroll and zone together');
  const e = play(4, { pvp: true, deploy: true });
  ok(e.gameOver && e.serialise() !== a.serialise(), '  and it is not `deploy`: adding that changes the game');
  const c = play(4, {}), d = play(4, {});
  ok(c.serialise() === d.serialise() && c.serialise() !== a.serialise(), 'and with everything off the game is the old one, played the same way twice');
}

off();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
