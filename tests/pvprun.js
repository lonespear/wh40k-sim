/* H8 `ride`, H9 `stage`, H10 `ingress`, and `pvp` (all three): the three things tools/playstyle.js
 * showed the policy never doing. All default OFF.
 *
 *   H8  a big squad in a transport gets out -- it never did, because every spot tried overlapped
 *       the hull -- and gets out when 18.04's Tactical mode puts a charge in reach, not before.
 *   H9  a melee unit weighs the charge it can make next turn against the one an enemy can make
 *       on it first.
 *   H10 15.07 Rapid Ingress: a melee unit arrives at the end of the opponent's Movement phase.
 *
 * What is tested here is that each does what it says on a table small enough to check by hand.
 * Whether any of them WINS more is tools/duel.js, and whether a game looks more like a real one
 * is tools/playstyle.js; docs/GLIDEPATH.md records both.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };
const off = () => { for (const k of ['ride', 'stage', 'ingress', 'pvp']) AI.CFG[k] = false; };

const AXE  = { n: 'Chainaxe', type: 'M', a: '3', sk: 3, s: 5, ap: 1, d: '1', kw: [] };
const FIST = { n: 'Fists', type: 'M', a: '1', sk: 4, s: 4, ap: 0, d: '1', kw: [] };
const SPEAR = { n: 'Spear', type: 'M', a: '5', sk: 2, s: 7, ap: 2, d: '2', kw: [] };
const BOLT = { n: 'Spear bolter', type: 'R', rng: 24, a: '2', sk: 2, s: 4, ap: 1, d: '2', kw: [] };
const GUN  = { n: 'Lasgun', type: 'R', rng: 24, a: '1', sk: 4, s: 3, ap: 0, d: '1', kw: [] };
const CANNON = { n: 'Cannon', type: 'R', rng: 48, a: '4', sk: 3, s: 9, ap: 2, d: '3', kw: [] };
const D = o => Object.assign({ role: 'Infantry', pts: 100, models: 5, base: 32, kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 2,
                               ld: 7, oc: 1, weapons: [FIST], abilities: [] }, o);
const SQUAD = D({ id: 'sq', name: 'Squad', models: 11, m: 8, weapons: [AXE], pts: 200 });
const RHINO = D({ id: 'rh', name: 'Rhino', role: 'Transport', models: 1, base: 120, kw: ['VEHICLE', 'TRANSPORT'], m: 12, t: 9, w: 10,
                  weapons: [GUN, FIST], pts: 80,
                  abilities: [{ n: 'Transport', d: 'This model has a transport capacity of 12 INFANTRY models.', src: 'Datasheet' }] });
const PREY  = D({ id: 'pr', name: 'Prey', models: 5, weapons: [GUN, FIST] });
const GUARD = D({ id: 'gd', name: 'Guardians', models: 4, m: 6, t: 6, sv: 2, w: 4, weapons: [BOLT, SPEAR], pts: 200 });
const LINE  = D({ id: 'ln', name: 'Gunline', models: 5, weapons: [CANNON, FIST] });
const BRAWL = D({ id: 'bw', name: 'Brawlers', models: 5, m: 6, weapons: [AXE], pts: 150 });
const DROP  = D({ id: 'dp', name: 'Droppers', models: 5, m: 8, weapons: [AXE], pts: 150,
                  abilities: [{ n: 'Deep Strike', d: '', src: 'Core' }] });

function table(mine, theirs, seed) {
  FACTIONS.__pvpA = mine; FACTIONS.__pvpB = theirs;
  const army = (f, defs) => ({ name: f, faction: f, units: defs.map(d => ({ defId: d.id, name: d.name })) });
  const g = new Game({ size: 2000, rounds: 5, seed: seed || 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id,
                       layoutId: TERRAIN_LAYOUTS[0].id, armies: [army('__pvpA', mine), army('__pvpB', theirs)] });
  AI.deployAll(g);
  g.areas = []; g._features = null; g.objectives = [];          // an empty table: nothing but the units
  return g;
}
const unit = (g, name, owner) => g.units.find(u => u.name === name && u.owner === owner);
const put = (u, x, y) => { u.x = x; u.y = y; u.deployed = true; u._pts = null; u._ptKey = null; };
const myMove = (g, p, round) => { g.round = round; g.phase = 'movement'; g.activePlayer = p;
  g.units.forEach(u => { if (u.owner === p) { u.moveMode = null; u.embarkedThisPhase = false; u.arrivedThisTurn = false; u.disembarkedThisTurn = null; u.noChargeThisTurn = false; } }); };

console.log('== all four switches exist and are off ==');
ok(['ride', 'stage', 'ingress', 'pvp'].every(k => AI.CFG[k] === false), 'ride, stage, ingress and pvp default to false');

console.log('\n== a unit is a melee unit by what it deals, not by owning a gun ==');
{
  const g = table([GUARD, LINE, SQUAD, RHINO], [PREY]);
  ok(AI.fights(g, unit(g, 'Guardians', 0)) === true, 'four spears with a 24" bolter on each: fights');
  ok(AI.isMeleeUnit(g, unit(g, 'Guardians', 0)) === false, '  (the old test, "longest range 12 or less", calls it a gun unit)');
  ok(AI.fights(g, unit(g, 'Gunline', 0)) === false, 'a squad of cannons: does not');
  ok(AI.fights(g, unit(g, 'Squad', 0)) === true, 'eleven axes: fights');
}

console.log('\n== H8: the squad in the transport ==');
{
  const setup = () => {
    const g = table([SQUAD, RHINO], [PREY], 5);
    const sq = unit(g, 'Squad', 0), rh = unit(g, 'Rhino', 0), prey = unit(g, 'Prey', 1);
    put(rh, 15, 22); put(prey, 30, 22);
    return { g, sq, rh, prey };
  };
  let { g, sq, rh, prey } = setup();
  ok(sq.embarkedIn === rh, 'the AI loads the squad at deployment', sq.embarkedIn && sq.embarkedIn.name);
  ok(g.gap(rh, prey) < 18, 'the enemy is a disembark, a move and a likely charge away', g.gap(rh, prey).toFixed(1) + '"');

  off(); myMove(g, 0, 2);
  AI.takeDisembark(g, 0);
  ok(sq.embarkedIn === rh, 'switch off: the squad stays in, because no spot the old search tries fits eleven models');

  ({ g, sq, rh, prey } = setup());
  AI.CFG.ride = true; myMove(g, 0, 2);
  AI.takeDisembark(g, 0);
  ok(!sq.embarkedIn && sq.deployed, 'switch on: it gets out');
  ok(sq.disembarkedThisTurn === 'tactical' && sq.moveMode == null && !sq.noChargeThisTurn, 'by Tactical Disembark, so it may still move and charge (18.04)', sq.disembarkedThisTurn);
  ok(g.gap(sq, prey) < g.gap(rh, prey), 'on the side of the transport nearest what it is after', g.gap(sq, prey).toFixed(1) + '" v ' + g.gap(rh, prey).toFixed(1) + '"');
  ok(!g.canStandAt(sq, sq.x, sq.y), 'somewhere the engine accepts it standing');

  ({ g, sq, rh, prey } = setup());
  put(prey, 55, 22); AI.CFG.ride = true; myMove(g, 0, 2);
  AI.takeDisembark(g, 0);
  ok(sq.embarkedIn === rh, 'with nothing in reach it rides', g.gap(rh, prey).toFixed(1) + '" away');

  ({ g, sq, rh, prey } = setup());
  AI.CFG.ride = true; myMove(g, 0, 2); rh.moveMode = 'normal';
  ok(g.disembarkMode(sq) === 'rapid', 'once the transport has moved the only mode left is Rapid');
  AI.takeDisembark(g, 0);
  ok(sq.embarkedIn === rh, 'and a melee squad does not take it: Rapid forbids the charge');

  // the transport is drawn toward what its passengers want
  ({ g, sq, rh, prey } = setup());
  put(prey, 50, 22); myMove(g, 0, 1);
  off(); const T0 = AI.buildTables(g, 0);
  const nearOff = AI.posScore(g, rh, 27, 22, T0, 0), farOff = AI.posScore(g, rh, 15, 22, T0, 0);
  AI.CFG.ride = true; const T1 = AI.buildTables(g, 0);
  const nearOn = AI.posScore(g, rh, 27, 22, T1, 0), farOn = AI.posScore(g, rh, 15, 22, T1, 0);
  ok((nearOn - farOn) > (nearOff - farOff) + 1e-9, 'a loaded transport is paid for carrying its squad toward a charge',
     `on ${(nearOn - farOn).toFixed(2)} v off ${(nearOff - farOff).toFixed(2)}`);
  off();
}

console.log('\n== a battle with a loaded transport can be saved and undone ==');
{
  /* Found by letting the AI play on the game screen once transports worked: a transport points
     at its passengers and they point back, and Game.packUnit wrote both as live objects, so every
     undo snapshot and every autosave threw. */
  const g = table([SQUAD, RHINO], [PREY], 5);
  const sq = unit(g, 'Squad', 0), rh = unit(g, 'Rhino', 0), prey = unit(g, 'Prey', 1);
  put(rh, 15, 22); put(prey, 30, 22);
  let threw = null;
  try { g.snapshot(); } catch (e) { threw = e; }
  ok(!threw, 'an undo snapshot is taken with a squad embarked', threw ? String(threw.message).split('\n')[0] : '');
  AI.CFG.ride = true; myMove(g, 0, 2); AI.takeDisembark(g, 0); off();
  ok(!sq.embarkedIn && !(rh.cargo || []).length, 'the squad gets out');
  ok(g.undo() === true && sq.embarkedIn === rh && (rh.cargo || []).includes(sq) && !sq.deployed === !unit(g, 'Squad', 0).deployed,
     'and undo puts it back in: both ends of the link restored');
  let json = null; threw = null;
  try { json = g.serialise(); } catch (e) { threw = e; }
  ok(!threw && typeof json === 'string', 'the battle saves', threw ? String(threw.message).split('\n')[0] : (json.length + ' chars'));
  ok(!/"_spC"|"_spF"|"_aiFights"|"_pts"/.test(json), 'without the derived caches');
  const h = Game.deserialise(json);
  const sq2 = unit(h, 'Squad', 0), rh2 = unit(h, 'Rhino', 0);
  ok(sq2.embarkedIn === rh2 && (rh2.cargo || []).length === 1 && rh2.cargo[0] === sq2, 'and loads with the squad still aboard');
  ok(h.capacityLeft(rh2) === 12 - 11, 'with the capacity it had', h.capacityLeft(rh2));
}

console.log('\n== H9: staging ==');
{
  /* Eleven axes (Move 8) against five Brawlers with the same axe (Move 6) and no guns: a fight
     the squad wins if it strikes first and pays for if it is struck first. */
  const g = table([SQUAD], [BRAWL]);
  const sq = unit(g, 'Squad', 0), gd = unit(g, 'Brawlers', 1);
  put(gd, 40, 22); put(sq, 10, 22); myMove(g, 0, 2);
  const at = gapWanted => { let x = 40; while (x > 2) { sq.x = x; if (g.gap(sq, gd) >= gapWanted) break; x -= 0.1; } const X = sq.x; sq.x = 10; return X; };
  const x10 = at(10), x17 = at(17), x30 = at(30);
  off(); const T0 = AI.buildTables(g, 0);
  const o10 = AI.posScore(g, sq, x10, 22, T0, 0), o17 = AI.posScore(g, sq, x17, 22, T0, 0), o30 = AI.posScore(g, sq, x30, 22, T0, 0);
  AI.CFG.stage = true; const T1 = AI.buildTables(g, 0);
  const s10 = AI.posScore(g, sq, x10, 22, T1, 0), s17 = AI.posScore(g, sq, x17, 22, T1, 0), s30 = AI.posScore(g, sq, x30, 22, T1, 0);
  ok(Math.abs(o17 - o30) < 1e-9, 'switch off: 17" from the enemy is worth exactly what 30" is -- nothing past 12" is seen', `${o17.toFixed(2)} v ${o30.toFixed(2)}`);
  ok(s17 > s30 + 1e-9, 'switch on: 17" is worth more than 30", because the charge is on next turn', `${s17.toFixed(2)} v ${s30.toFixed(2)}`);
  ok(s17 > s30 && s17 > 0, '  (their reach from 17" is a 9 on 2D6 after a 6" move; the squad\'s is a 7 after 8")');
  const x5 = at(5), o5 = AI.posScore(g, sq, x5, 22, T0, 0), s5 = AI.posScore(g, sq, x5, 22, T1, 0);
  ok(Math.abs(s5 - o5) < 1e-9, 'inside 5", where the charge this turn is certain, nothing changes', `${s5.toFixed(2)} v ${o5.toFixed(2)}`);
  const x11 = at(11), o11 = AI.posScore(g, sq, x11, 22, T0, 0), s11 = AI.posScore(g, sq, x11, 22, T1, 0);
  ok((s17 - s11) > (o17 - o11) + 1e-9, 'and standing off at 17" gains on standing at 11", where they are sure to arrive and the squad is not',
     `by ${((s17 - s11) - (o17 - o11)).toFixed(2)}`);
  // and against something it should not fight at all, it does not walk up
  const g3 = table([SQUAD], [GUARD]);
  const sq3 = unit(g3, 'Squad', 0), gd3 = unit(g3, 'Guardians', 1);
  put(gd3, 40, 22); put(sq3, 10, 22); myMove(g3, 0, 2);
  AI.CFG.stage = true; const V1 = AI.buildTables(g3, 0);
  ok(AI.posScore(g3, sq3, 28.5, 22, V1, 0) < AI.posScore(g3, sq3, 10, 22, V1, 0), 'four Guardians, who win that fight: 10" from them is worse than staying away');
  off();
  // against something that cannot hurt it, there is nothing to stand off from
  const g2 = table([SQUAD], [PREY]);
  const sq2 = unit(g2, 'Squad', 0), pr = unit(g2, 'Prey', 1);
  put(pr, 40, 22); put(sq2, 10, 22); myMove(g2, 0, 2);
  off(); const U0 = AI.buildTables(g2, 0); const p0 = AI.posScore(g2, sq2, 28, 22, U0, 0);
  AI.CFG.stage = true; const U1 = AI.buildTables(g2, 0); const p1 = AI.posScore(g2, sq2, 28, 22, U1, 0);
  ok(p1 >= p0 - 0.15, 'five lasguns with fists are not worth standing off from', `${p1.toFixed(2)} v ${p0.toFixed(2)}`);
  off();
}

console.log('\n== H10: Rapid Ingress ==');
{
  const setup = (round, cp) => {
    const g = table([DROP, SQUAD], [PREY, LINE], 9);
    const dr = unit(g, 'Droppers', 0);
    put(unit(g, 'Prey', 1), 40, 14); put(unit(g, 'Gunline', 1), 44, 34); put(unit(g, 'Squad', 0), 8, 22);
    g.round = round; g.phase = 'movement'; g.activePlayer = 1; g.cp = [cp, 0];
    return { g, dr };
  };
  let { g, dr } = setup(2, 1);
  ok(dr.inReserve && !dr.deployed, 'the AI holds its Deep Strike unit in reserve', 'inReserve ' + dr.inReserve);
  AI.CFG.ingress = true;
  const came = AI.takeIngress(g, 0);
  ok(came === true && dr.deployed && !dr.inReserve, 'end of the opponent\'s Movement phase, round 2: it arrives');
  ok(g.cp[0] === 0, 'for one command point (15.07)', 'CP ' + g.cp[0]);
  ok(g.live(1).every(e => g.gap(dr, e) > 8), 'more than 8" from every enemy (20.04)', g.live(1).map(e => g.gap(dr, e).toFixed(1)).join(', '));
  const nearest = Math.min(...g.live(1).map(e => g.gap(dr, e)));
  ok(nearest <= 8 + (dr.def.m || 6), 'and close enough to move and charge next turn', nearest.toFixed(1) + '"');
  ok(AI.takeIngress(g, 0) === false, 'once a phase: a second call does nothing');

  ({ g, dr } = setup(1, 1));
  ok(AI.takeIngress(g, 0) === false && dr.inReserve, 'not in the first battle round');
  ({ g, dr } = setup(2, 0));
  ok(AI.takeIngress(g, 0) === false && dr.inReserve, 'not without a command point');
  off();
  ({ g, dr } = setup(2, 1));
  AI.playPhase(g, [0, 1]);
  ok(dr.inReserve, 'switch off: the reaction step leaves it in reserve');
}

console.log('\n== whole games with all three on ==');
{
  const defs = [SQUAD, RHINO, DROP, GUARD, LINE, PREY];
  FACTIONS.__pvpG = defs;
  const army = { name: 'G', faction: '__pvpG', units: [0, 1, 2, 3, 4, 5, 3].map(i => ({ defId: defs[i].id, name: defs[i].name })) };
  const play = (cfg, seed) => {
    off(); Object.assign(AI.CFG, cfg);
    const g = new Game({ size: 2000, rounds: 5, seed, missionId: MISSIONS[1 % MISSIONS.length].id, deployId: DEPLOYMENTS[0].id,
                         layoutId: TERRAIN_LAYOUTS[1 % TERRAIN_LAYOUTS.length].id,
                         armies: [JSON.parse(JSON.stringify(army)), JSON.parse(JSON.stringify(army))] });
    let ingress = 0; const us = g.useStratagem.bind(g);
    g.useStratagem = (id, p, c) => { const r = us(id, p, c); if (r == null && id === 'ingress') ingress++; return r; };
    let out = 0; const ds = g.disembark.bind(g);
    g.disembark = (u, x, y) => { const r = ds(u, x, y); if (r == null) out++; return r; };
    AI.deployAll(g); AI.playGame(g, { sides: [0, 1] });
    off();
    return { over: g.gameOver, ingress, out, sig: JSON.stringify([g.vp, g.units.map(u => [u.dead ? 1 : 0, u.models])]) };
  };
  const base = play({}, 31), base2 = play({}, 31), a = play({ pvp: true }, 31), b = play({ pvp: true }, 31);
  ok(base.over && a.over, 'both games finish');
  ok(a.sig === b.sig, 'the same seed plays the same game with the switches on');
  ok(base.sig === base2.sig, 'and with them off, before and after');
  ok(base.ingress === 0 && base.out === 0, 'off: nobody gets out of a transport and nobody uses Rapid Ingress', `${base.out} disembarks, ${base.ingress} ingress`);
  let outs = 0, ins = 0; for (const s of [31, 32, 33, 34]) { const r = play({ pvp: true }, s); outs += r.out; ins += r.ingress; }
  ok(outs > 0, 'on: squads get out', outs + ' disembarks in four games');
  ok(ins > 0, 'on: reserves come on in the opponent\'s turn', ins + ' in four games');
  const one = play({ pvp: [true, false] }, 31);
  ok(one.over, 'one seat on and one off share a game, which is what tools/duel.js needs');
}
off();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
