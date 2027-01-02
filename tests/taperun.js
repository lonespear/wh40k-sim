/* A recorded battle with army rules replays exactly, whoever made the army's choices.
 *
 * js/record.js writes down the engine calls a battle was made of, and a replay makes them again.
 * With army rules on there is more to a battle than those calls:
 *
 *   - an army's own choices (a stratagem taken, a Blessing picked, who to aim an ability at) are
 *     asked for in the middle of an engine call and answered by a chooser. If a person answers,
 *     or an AI that is not the one doing the replay, the tape has to carry the answers;
 *   - two army actions are not part of any engine call: riling Ork units up and entering a
 *     ka'tah. They now go through the engine (armyRile, armyKatah) so the recorder sees them.
 *
 * So: record a battle in which a chooser that is nothing like the AI answers every question, then
 * replay its tape with the AI standing by as chooser. It has to land on the same final state, and
 * it has to be the answers on the tape that got it there.
 *
 * The replay step is the one in tools/replay.js, which every tool uses, so this cannot drift
 * from the tool. The armies are invented and carry ability NAMES only.
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const ARMY_RULES = require(ROOT + '/js/armyrules.js');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map, WeakMap,
                               Float32Array, Promise, Date, ARMY_RULES });
for (const f of ['data.js', 'engine.js', 'ai.js', 'env.js', 'record.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI, REC } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI, REC })', ctx);

// the replay step every tool uses
const REPLAY = require(ROOT + '/tools/replay.js');
const { apply } = REPLAY;

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const AXE  = { n: 'Axe', type: 'M', a: '3', sk: 3, s: 5, ap: 1, d: '1', kw: [] };
const GUN  = { n: 'Gun', type: 'R', rng: 24, a: '2', sk: 4, s: 4, ap: 0, d: '1', kw: [] };
const BIG  = { n: 'Cannon', type: 'R', rng: 36, a: '3', sk: 3, s: 9, ap: 2, d: '3', kw: [] };
// a random number of attacks: weighing it must not roll for it
const MORTAR = { n: 'Mortar', type: 'R', rng: 36, a: 'D6', sk: 4, s: 6, ap: 1, d: '1', kw: [] };
// a second weapon in every fight, and a weapon that is on the datasheet twice under one name
const TAIL = { n: 'Tail', type: 'M', a: '2', sk: 3, s: 5, ap: 0, d: '1', kw: ['Extra Attacks'] };
const THROWN = { n: 'Axe', type: 'R', rng: 12, a: '1', sk: 3, s: 5, ap: 1, d: '1', kw: [] };
const F = n => ({ n, d: '', src: 'Faction' }), A = n => ({ n, d: '', src: 'Datasheet' });
const D = o => Object.assign({ role: 'Infantry', pts: 100, models: 10, base: 32, kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 1,
                               ld: 7, oc: 2, weapons: [AXE, TAIL, GUN], abilities: [] }, o);
const BK = F('Blessings of Khorne'), WG = F('Waaagh!');
const WE = ['INFANTRY', 'WORLD EATERS'];
FACTIONS.__tpA = [
  D({ id: 'ta1', name: 'Zerks', kw: WE.concat('KHORNE BERZERKERS'), abilities: [BK, A('Blood Surge')] }),
  D({ id: 'ta2', name: 'More Zerks', kw: WE.concat('KHORNE BERZERKERS'), abilities: [BK] }),
  D({ id: 'ta3', name: 'Champion', models: 1, w: 6, kw: WE.concat('CHARACTER'), weapons: [AXE, TAIL, THROWN], abilities: [BK, A('Possessed Lord')] }),
  D({ id: 'ta4', name: 'Pack', models: 3, w: 3, m: 9, kw: WE, weapons: [AXE, TAIL, GUN], abilities: [BK, A('Loping Speed'), { n: 'Scouts 6"', d: '', src: 'Core' }] }),
  D({ id: 'ta5', name: 'Engine', models: 1, w: 14, t: 10, base: 120, m: 8, role: 'Vehicle', kw: ['VEHICLE', 'WORLD EATERS'],
      weapons: [BIG, MORTAR, AXE], abilities: [BK, A('Deadly Demise D3')] }),
];
FACTIONS.__tpB = [
  D({ id: 'tb1', name: 'Boyz', models: 20, t: 5, sv: 5, kw: ['INFANTRY', 'ORKS', 'BEAST SNAGGA'], abilities: [WG] }),
  D({ id: 'tb2', name: 'More Boyz', models: 20, t: 5, sv: 5, kw: ['INFANTRY', 'ORKS', 'BEAST SNAGGA'], abilities: [WG] }),
  D({ id: 'tb3', name: 'Boss', models: 1, w: 7, t: 6, kw: ['INFANTRY', 'ORKS', 'BEAST SNAGGA', 'CHARACTER'], abilities: [WG,
      // a description in this file's own words, because the module finds a riling ability by what it says it does
      { n: "Keep Huntin'!", src: 'Datasheet', d: 'In the Movement phase, select one friendly Beast Snagga unit within 6": it is riled up until the start of your next turn.' }] }),
  D({ id: 'tb4', name: 'Wagon', models: 1, w: 16, t: 10, base: 130, m: 10, role: 'Vehicle', kw: ['VEHICLE', 'ORKS', 'WAGON', 'BEAST SNAGGA'],
      weapons: [BIG, MORTAR, AXE], abilities: [WG, A('Deadly Demise D6')] }),
  D({ id: 'tb5', name: 'Jet', models: 1, w: 12, t: 9, base: 120, m: 20, role: 'Vehicle', kw: ['VEHICLE', 'ORKS', 'AIRCRAFT', 'FLY'],
      weapons: [BIG], abilities: [WG, A('Deadly Demise D3')] }),
];
const army = (f, det) => ({ name: f, faction: f, detachments: det, units: FACTIONS[f].map(d => ({ defId: d.id, name: d.name })) });
const ARMIES = () => [army('__tpA', ['Berzerker Warband', 'Vessels of Wrath']), army('__tpB', ['Blitz Brigade', 'Da Big Hunt', 'Flyboyz'])];
const CFG = { size: 2000, rounds: 5, seed: 4107, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
              armyRules: 'full', slate: 'dec2026' };

/* A chooser with a mind of its own: it says yes to every other yes-or-no question and walks the
   lists, which is not what js/ai.js does with any of them. Everything else it leaves to the AI. */
function contrary() {
  let n = 0;
  return (g, p, q) => {
    if (Array.isArray(q.options) && q.options.length) return q.options[n++ % q.options.length];
    if (q.rule === 'strat' || q.rule === 'ability') return n++ % 2 === 0;
    return undefined;
  };
}
function record(chooser) {
  const g = new Game(Object.assign({}, CFG, { armies: ARMIES() }));
  if (chooser) g.ruleChooser = chooser;
  // and a scout move nothing else would make: a short step sideways
  if (chooser) g.scoutChooser = u => ({ x: u.x + 1.5, y: u.y });
  REC.start(g, { drivers: ['ai', 'ai'], armies: ARMIES(), datasheets: [FACTIONS.__tpA, FACTIONS.__tpB] });
  /* The unit that can scout is set up wholly inside its own zone, which 24.32 asks for and the
     AI's own choice of spot does not always give it. */
  if (chooser) {
    const dep = g.deployUnit;
    g.deployUnit = function (u, x, y) {
      if (u.name === 'Pack') for (let k = 0; k < 420; k++) {
        const px = 2 + (k % 21) * 2.8, py = 2 + Math.floor(k / 21) * 2.1, ox = u.x, oy = u.y;
        u.x = px; u.y = py; const inside = g.whollyInZone(u, u.owner); u.x = ox; u.y = oy;
        if (inside && !dep.call(g, u, px, py)) return null;
      }
      return dep.call(g, u, x, y);
    };
  }
  AI.deployAll(g);
  AI.playGame(g);
  return { g, tape: REC.stop() };
}
function replay(tape, feed) {
  const g = new Game({ size: 2000, rounds: tape.config.maxRounds || 5, seed: tape.seed, sight: tape.config.sight,
                       armyRules: tape.config.armyRules, slate: tape.config.slate,
                       missionId: tape.config.missionId, deployId: tape.config.deployId, layoutId: tape.config.layoutId,
                       armies: JSON.parse(JSON.stringify(tape.armies)) });
  let refused = 0;
  for (const a of tape.actions) {
    if (a.before && a.before.rng != null && g.rand && g.rand.setState) g.rand.setState(a.before.rng);
    g.answerFeed = (feed && a.answers) ? a.answers.slice() : null;
    const err = apply(g, a);
    if (!a.refused && typeof err === 'string' && err) refused++;      // one marked `refused` was refused when recorded
  }
  return { g, refused };
}
const print = g => JSON.stringify({
  vp: g.vp, cp: g.cp, round: g.round, alive: g.units.filter(u => !u.dead).length,
  pos: g.units.filter(u => !u.merged).map(u => [+u.x.toFixed(4), +u.y.toFixed(4), u.models, !!u.dead]),
  held: g.objectives.map(o => o.held) });
const strip = t => JSON.stringify(Object.assign({}, t, { startedAt: 0, endedAt: 0 }));

console.log('== a battle with army rules, answered by something that is not the AI ==');
const R1 = record(contrary());
const answered = R1.tape.actions.filter(a => a.answers && a.answers.length);
const total = answered.reduce((n, a) => n + a.answers.length, 0);
ok(R1.g.gameOver, 'the battle is played to the end', `round ${R1.g.round}, ${R1.g.vp.join('-')}`);
ok(R1.tape.config.armyRules === 'full' && R1.tape.config.slate === 'dec2026', 'the tape says which rules it was played under');
ok(total >= 10, 'the tape carries the answers given to the army\'s own questions', `${total} answers on ${answered.length} actions`);
ok(strip(record(contrary()).tape) === strip(R1.tape), 'the same seed and the same chooser write the same tape');

console.log('== the tape replays ==');
const back = JSON.parse(JSON.stringify(R1.tape));
const same = replay(back, true);
ok(same.refused === 0, 'no action on the tape is refused', same.refused + ' refused');
ok(print(same.g) === print(R1.g), 'and the replay ends where the battle ended: score, Command points, every unit');
const blind = replay(back, false);
ok(blind.refused > 0 || print(blind.g) !== print(R1.g), 'without the answers the AI answers differently and the battle is another one',
   blind.refused + ' refused');

console.log('== a battle is its seed and its decisions, and nothing else ==');
{
  const E = { Game, FACTIONS };
  const scouts = R1.tape.actions.reduce((n, a) => n + (a.answers || []).filter(x => x && 'scout' in x && x.to).length, 0);
  ok(scouts >= 1, 'where a unit scouted to is on the tape, with the deployment that set it off', scouts + ' scout moves');
  const multi = R1.tape.actions.filter(a => a.kind === 'fight' && a.via === 'attacks' && (a.weapons || []).length > 1 && Array.isArray(a.wi));
  ok(multi.length >= 1, 'a fight made with two weapons names both, and which entry of the datasheet each is', multi.length + ' such fights');
  ok(R1.tape.actions.every(a => a.rngAfter != null), 'every action says where the dice stream stood when it ended');
  ok('primary' in R1.tape.config && 'secondaryMode' in R1.tape.config && 'secondaryFixed' in R1.tape.config,
     'the tape says which primary each player scored and how each set up their secondaries');
  for (const [name, R] of [['the contrary battle', R1]]) {
    const hard = REPLAY.replay(E, JSON.parse(JSON.stringify(R.tape)), { strict: true });
    ok(hard.refused === 0 && hard.drift === -1 && hard.firstOff === -1,
       name + ': replayed without ever putting the dice stream back, it is never somewhere the recording was not', `drift ${hard.drift}, first off ${hard.firstOff}`);
    ok(REPLAY.print(hard.g) === REPLAY.print(R.g), 'and it is the same battle to the last line of the log: every roll, every unit, every card');
  }
  // weighing an attack rolls nothing
  const g = R1.g, eng = g.units.find(u => u.name === 'Engine'), foe = g.units.find(u => u.owner === 1 && !u.merged);
  const at = g.rand.getState(), n = g.attackCount(eng, MORTAR, foe, undefined, true);
  ok(g.rand.getState() === at && n.total === 3.5, 'the average of a D6 attacks is 3.5, and asking for it rolls no dice', String(n.total));
  g.attackCount(eng, MORTAR, foe);
  ok(g.rand.getState() !== at, 'making the attacks does roll');
}

console.log('== the AI\'s own battle, and the two actions that are not engine calls ==');
const R2 = record(null);
{
  const hard = REPLAY.replay({ Game, FACTIONS }, JSON.parse(JSON.stringify(R2.tape)), { strict: true });
  ok(hard.drift === -1 && REPLAY.print(hard.g) === REPLAY.print(R2.g),
     'the AI thinks without touching the dice: its battle replays from the seed and the decisions alone', 'drift ' + hard.drift);
}
const again = replay(JSON.parse(JSON.stringify(R2.tape)), true);
ok(again.refused === 0 && print(again.g) === print(R2.g), 'a battle the AI answered replays too', again.refused + ' refused');
ok(print(R2.g) !== print(R1.g), 'and it was a different battle from the contrary one');
{
  const g = new Game(Object.assign({}, CFG, { armies: ARMIES() }));
  REC.start(g, { drivers: ['ai', 'ai'], armies: ARMIES(), datasheets: [FACTIONS.__tpA, FACTIONS.__tpB] });
  AI.deployAll(g);
  let guard = 0;
  while (!(g.phase === 'movement' && g.activePlayer === 1) && !g.gameOver && guard++ < 40) AI.playPhase(g, [0, 1]);
  const boss = g.units.find(u => u.name === 'Boss');
  ok(typeof g.armyRile(boss, 'nonsense', [boss]) === 'string', 'the engine refuses an ability the unit does not have');
  ok(typeof g.armyKatah(boss, 'calistus') === 'string', 'and a ka\'tah for a unit with none');
  // a move the engine refuses after the advance roll has been made for it
  const walker = g.units.find(u => u.owner === 1 && u.deployed && !u.dead && !u.embarkedIn && !u.merged && !u.moveMode && !g.isEngaged(u) && u.name !== 'Jet');
  const c0 = REC.count(), no = g.tryMove(walker, walker.x, walker.y > g.h / 2 ? walker.y - 40 : walker.y + 40, 'advance');
  const lastNo = REC.tape().actions[REC.count() - 1];
  ok(typeof no === 'string' && walker.advanceRoll > 0 && REC.count() === c0 + 1 && lastNo.refused === true && lastNo.kind === 'move',
     'a move refused after its advance roll is on the tape, marked refused, because the roll stands', String(no).replace(/<[^>]+>/g, '').slice(0, 50));
  const before = REC.count();
  const err = g.armyRile(boss, 'one', [boss]);
  const n = REC.count(), tape = REC.stop(), last = tape.actions[tape.actions.length - 1];
  ok(!err && ARMY_RULES.riled(g, boss), 'riling a unit up goes through the engine', String(err));
  ok(n === before + 1 && last.kind === 'rile' && last.uid === boss.uid && last.targets[0] === boss.uid,
     'and is on the tape as an action of its own; the two refusals are not');
  const r = replay(JSON.parse(JSON.stringify(tape)), true);
  const twin = r.g.units.find(u => u.uid === boss.uid);
  ok(r.refused === 0 && twin.riledUntil === boss.riledUntil, 'a replay riles the same unit until the same turn', twin.riledUntil + ' v ' + boss.riledUntil);
  const w2 = r.g.units.find(u => u.uid === walker.uid);
  ok(w2.advanceRoll === walker.advanceRoll && w2.advanceRoll > 0, 'and the unit whose move was refused has the same advance roll on it', w2.advanceRoll + ' v ' + walker.advanceRoll);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
