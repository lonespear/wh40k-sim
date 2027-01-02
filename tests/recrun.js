/* The recorder and the demo replay: a transcript must REPRODUCE the game.
 *
 * The claims, in order of how expensive they were to learn:
 *
 *   1. Recording is deterministic — same seed, same config, same tape.
 *   2. The recorder captures overrun pile-ins. js/ai.js calls overrunPileIn()
 *      on the engine directly rather than through any wrapped method, and the
 *      one unrecorded 3" move it makes was the whole of the 1.3% replay desync:
 *      position drift surfacing 30-60 actions later as "overlapping a friendly
 *      unit" refusals, three rounds after the overrun that caused them.
 *   3. A replayed tape is refused NOWHERE and lands on the SAME final state,
 *      positions included. Desync zero is the weaker half of that; the
 *      fingerprint is what "reproduces the game" actually means.
 *   4. The engine owns u.shot. Every driver (ai.js, ui.js, env.js) used to set
 *      it after calling resolveAttacks, and the replay — the fourth driver —
 *      forgot: nothing ever counted as having shot, 13.09's two-turn memory
 *      never latched, and six recorded shots at 16-19" were "not offered" on
 *      replay because the target still read as Hidden behind its dense area.
 *   5. tools/build_demos.js itself reports zero desync on a fresh tape — the
 *      in-process replay below shares its apply() logic, and this is the guard
 *      against the two quietly drifting apart.
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map, Float32Array, Promise, Date });
for (const f of ['data.js', 'engine.js', 'ai.js', 'env.js', 'record.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, AI, REC } =
  vm.runInContext('({ Game, FACTIONS, AI, REC })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const mk = f => ({ name: f, faction: f,
                   units: FACTIONS[f].map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
/* A config known to produce an overrun (Tyranid melee into an Ork line — charge
   targets die, the survivor piles into the next thing). If the engine changes
   enough that this seed stops producing one, the assertion below says so rather
   than silently testing less.

   It said so: seed 3003 was the shipped demo-3003 corpus config, and it stopped
   producing an overrun when 13.06 started checking the PATH of a move rather
   than only where it ended — units that used to walk through a wall now go
   around, and every position downstream of that differs.

   Seed 3000 replaced it: two overruns, desync 0, and every action on the tape
   expressible in the env's action space. That last part is why not just any
   overrun seed will do — the env offers a formation only at four DERIVED
   facings, so a shape the AI fits at some other angle is unmatchable, and a
   tape containing one trips the UNEXPECTED check below. That limitation is
   older than this test; seed 3003 simply never hit it.

   And it said so a second time. Seed 3000 stopped producing an overrun on
   2026-09-11, when js/ai.js began spending CP by default: Heroic Intervention
   and Epic Challenge change which units are alive to pile into what. Seed 3025
   replaces it — four overruns and sixteen stratagems, so the tape now exercises
   the ctx-carrying stratagem path as well, which is the thing that broke when
   stratagems became reachable. A fixture that has to be rechosen twice for two
   different reasons is a fixture that is doing its job.

   A third time, 2026-12-31: datasheet abilities are now read off their wording and
   applied (FX in js/engine.js), so built-in datasheets with a re-roll or a modifier
   roll different dice, and seed 3025 no longer produces an overrun. Seed 3027 is the
   next one after it that does, with every other assertion here still passing.

   A fourth, 2027-01-02: the AI now completes an advance after its roll, takes its next-best
   spot when the first is refused, goes round dense terrain and falls back to the best legal
   place, so units are where they were not. Seed 3030 has two overruns and ten stratagems. */
const CFG = { seed: 3030, missionId: 'linchpin', deployId: 'crucible', layoutId: 'l4' };

function recordGame() {
  const g = new Game({ size: 2000, rounds: 5, seed: CFG.seed,
                       missionId: CFG.missionId, deployId: CFG.deployId, layoutId: CFG.layoutId,
                       armies: [mk('Orks'), mk('Tyranids')] });
  REC.start(g, { drivers: ['ai', 'ai'],
                 armies: [mk('Orks'), mk('Tyranids')],
                 datasheets: [FACTIONS['Orks'], FACTIONS['Tyranids']] });
  AI.deployAll(g);
  AI.playGame(g);
  return { g, tape: REC.stop() };
}

// a fingerprint that would move if anything about the game did — positions included
const print = g => JSON.stringify({
  vp: g.vp, round: g.round, alive: g.units.filter(u => !u.dead).length,
  pos: g.units.filter(u => !u.merged).map(u =>
    [+u.x.toFixed(4), +u.y.toFixed(4), u.models, !!u.shot, !!u.dead]),
  held: g.objectives.map(o => o.held) });
const stripTimes = t => JSON.stringify(Object.assign({}, t, { startedAt: 0, endedAt: 0 }));

/** Mirrors tools/build_demos.js apply(); claim 5 runs the real tool as the drift guard. */
function apply(g, a) {
  const by = id => g.units.find(u => u.uid === id);
  switch (a.kind) {
    case 'move':       return g.tryMove(by(a.uid), a.x, a.y, a.mode, a.opts || {});
    case 'stay':       return g.remainStationary(by(a.uid));
    case 'deploy':     return g.deployUnit(by(a.uid), a.x, a.y);
    case 'shoot': {
      const u = by(a.uid), t = by(a.target);
      if (!u || !t) return 'missing unit';
      if (a.shootType) u.shootType = a.shootType;
      const use = (u.def.weapons || []).filter(w => (a.weapons || []).includes(w.n));
      return g.resolveAttacks(u, t, use.length ? use : u.def.weapons.filter(w => w.type === 'R'), false);
    }
    case 'rollCharge': return g.rollCharge(by(a.uid));
    case 'charge':     return g.commitCharge(by(a.uid), (a.targets || []).map(by).filter(Boolean));
    case 'fight': {
      const u = by(a.uid);
      const w = (u.def.weapons || []).find(x => x.n === a.weapon) || g.bestMelee(u);
      return g.resolveMelee(u, (a.targets || []).map(by).filter(Boolean), w);
    }
    case 'overrun':    return g.overrunPileIn(by(a.uid));
    case 'pileIn':     return g.pileIn(by(a.uid));
    case 'consolidate': return g.consolidate(by(a.uid));
    case 'markFought': return g.markFought(by(a.uid));
    case 'passFight':  return g.passFight(a.player);
    case 'formation':  return g.setFormation(by(a.uid), a.formation, a.facing);
    // 15.01 — the target line rides in ctx; without it the replay is refused
    case 'stratagem':  return g.useStratagem(a.id, a.player,
                         { unit: by(a.unit), target: by(a.target) });
    case 'rile':       return g.armyRile(by(a.uid), a.how, (a.targets || []).map(by).filter(Boolean));
    case 'katah':      return g.armyKatah(by(a.uid), a.id);
    case 'ingress':    return g.ingress(by(a.uid), a.x, a.y);
    case 'reserve':    return g.setReserve(by(a.uid), a.on);
    case 'endPhase':   return g.nextPhase();
    default:           return 'unknown action ' + a.kind;
  }
}

console.log('== recording is deterministic ==');
const A = recordGame();
{
  const B = recordGame();
  ok(stripTimes(A.tape) === stripTimes(B.tape), 'same seed twice gives the identical tape',
     A.tape.actions.length + ' actions');
  ok(A.tape.actions.length > 100, 'the game is long enough to mean anything', A.tape.actions.length);
}

console.log('== the recorder captures overrun pile-ins ==');
{
  const n = A.tape.actions.filter(a => a.kind === 'overrun').length;
  ok(n >= 1, 'at least one overrun on the tape — the unwrapped-call path is exercised', n);
}

console.log('== the tape replays without a single refusal, onto the same game ==');
{
  const g = new Game({ size: 2000, rounds: A.tape.config.maxRounds || 5, seed: A.tape.seed,
                       missionId: A.tape.config.missionId, deployId: A.tape.config.deployId,
                       layoutId: A.tape.config.layoutId,
                       armies: [JSON.parse(JSON.stringify(A.tape.armies[0])),
                                JSON.parse(JSON.stringify(A.tape.armies[1]))] });
  let refused = 0, flow = 0;
  for (const a of A.tape.actions) {
    if (a.before && (a.before.phase !== g.phase || a.before.round !== g.round ||
                     a.before.active !== g.activePlayer)) flow++;
    if (a.before && a.before.rng != null && g.rand && g.rand.setState)
      g.rand.setState(a.before.rng);
    const err = apply(g, a);
    if (typeof err === 'string' && err) { refused++; console.log('  refused: ' + a.kind + ' — ' + err); }
  }
  ok(refused === 0, 'zero refusals — the desync stays at zero', refused);
  ok(flow === 0, 'phase/round/active agree with the recorded before-state at every action', flow);
  ok(print(g) === print(A.g), 'final state is identical — VP, positions, models, shot flags');
}

console.log('== the engine owns u.shot ==');
{
  const g = new Game({ size: 2000, rounds: 5, seed: 7,
                       missionId: CFG.missionId, deployId: CFG.deployId, layoutId: CFG.layoutId,
                       armies: [mk('Orks'), mk('Tyranids')] });
  AI.deployAll(g);
  g.phase = 'shooting';
  const att = g.units.find(u => u.owner === 0 && !u.dead &&
                                u.def.weapons.some(w => w.type === 'R'));
  const tgt = g.units.find(u => u.owner === 1 && !u.dead);
  g.activePlayer = att.owner;
  att.shot = false;
  g.resolveAttacks(att, tgt, att.def.weapons.filter(w => w.type === 'R'), false);
  ok(att.shot === true, 'a ranged resolveAttacks sets u.shot without any driver helping');
  const m = g.units.find(u => u.owner === 0 && !u.dead &&
                              u.def.weapons.some(w => w.type === 'M'));
  m.shot = false;
  g.resolveAttacks(m, tgt, m.def.weapons.filter(w => w.type === 'M').slice(0, 1), true);
  ok(m.shot === false, 'a melee resolveAttacks does not — fighting is not shooting');
}

console.log('== a transcript says who drove each seat ==');
{
  /* The corpus exists to clone a HUMAN. The first four recordings were AI
     self-play and nothing in the file said so — it took regenerating them to
     find out. A human game and a self-play game land in the same directory, so
     without this the two merge into one demos.jsonl and cannot be separated
     afterwards. 'unknown' is the default so an unlabelled tape is loud. */
  const bare = new Game({ size: 2000, rounds: 5, seed: 11,
                          missionId: CFG.missionId, deployId: CFG.deployId, layoutId: CFG.layoutId,
                          armies: [mk('Orks'), mk('Tyranids')] });
  REC.start(bare, { armies: [mk('Orks'), mk('Tyranids')] });
  const t0 = REC.stop();
  ok(JSON.stringify(t0.drivers) === '["unknown","unknown"]',
     'an undeclared recording is unknown, not silently human', JSON.stringify(t0.drivers));

  ok(JSON.stringify(A.tape.drivers) === '["ai","ai"]',
     'a declared one carries what the caller said', JSON.stringify(A.tape.drivers));

  // and the shipped corpus is labelled — this is what would rot if someone
  // regenerated it with an older recorder, or hand-dropped a file in
  const dir = path.join(ROOT, 'data', 'recordings');
  const corpus = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')) : [];
  const unlabelled = corpus.filter(f => {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).drivers;
    return !Array.isArray(d) || d.some(x => x === 'unknown' || x == null);
  });
  ok(unlabelled.length === 0, 'every recording in data/recordings/ declares its drivers',
     unlabelled.length ? unlabelled.join(', ') : corpus.length + ' file(s)');
}

console.log('== tools/build_demos.js agrees, end to end ==');
{
  const tmp = path.join(ROOT, 'data', 'recordings', '.recrun_tmp');
  fs.mkdirSync(tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, 'recrun.json'), JSON.stringify(A.tape));
  let out = '';
  try {
    out = execFileSync(process.execPath,
      [path.join(ROOT, 'tools', 'build_demos.js'), '--report', '--dir', 'data/recordings/.recrun_tmp'],
      { cwd: ROOT, encoding: 'utf8' });
  } catch (e) { out = String((e.stdout || '') + (e.stderr || e.message)); }
  fs.rmSync(tmp, { recursive: true, force: true });
  ok(/refused on replay \(desync\): 0 /.test(out), 'the real tool reports desync 0 on a fresh tape');
  ok(!/UNEXPECTED/.test(out), 'and no unexpected-unmatched actions');
}

console.log('== the tape carries the sight rule (06.01), and a replay needs it ==');
{
  const record = sight => {
    const g = new Game({ size: 2000, rounds: 5, seed: CFG.seed, sight,
                         missionId: CFG.missionId, deployId: CFG.deployId, layoutId: CFG.layoutId,
                         armies: [mk('Orks'), mk('Tyranids')] });
    REC.start(g, { drivers: ['ai', 'ai'], armies: [mk('Orks'), mk('Tyranids')],
                   datasheets: [FACTIONS['Orks'], FACTIONS['Tyranids']] });
    AI.deployAll(g); AI.playGame(g);
    return { g, tape: REC.stop() };
  };
  const replay = (tape, sight) => {
    const g = new Game({ size: 2000, rounds: tape.config.maxRounds || 5, seed: tape.seed, sight,
                         missionId: tape.config.missionId, deployId: tape.config.deployId, layoutId: tape.config.layoutId,
                         armies: [JSON.parse(JSON.stringify(tape.armies[0])), JSON.parse(JSON.stringify(tape.armies[1]))] });
    let refused = 0;
    for (const a of tape.actions) {
      if (a.before && a.before.rng != null && g.rand && g.rand.setState) g.rand.setState(a.before.rng);
      const err = apply(g, a);
      if (typeof err === 'string' && err) refused++;
    }
    return { g, refused };
  };
  ok(A.tape.config.sight === 'centre', 'a battle that names no rule is recorded as the centre ray', A.tape.config.sight);
  const M = record('models');
  ok(M.tape.config.sight === 'models' && M.g.sightRule() === 'models', 'a battle played under sight between models says so on its tape');
  ok(print(M.g) !== print(A.g), 'and it is a different battle from the same seed under the centre ray');
  const same = replay(M.tape, M.tape.config.sight);
  ok(same.refused === 0 && print(same.g) === print(M.g), 'replayed under its own rule: no refusals, identical final state', same.refused + ' refused');
  const wrong = replay(M.tape, 'centre');
  ok(wrong.refused > 0 || print(wrong.g) !== print(M.g), 'replayed under the other rule it does not reproduce, which is why the tape has to say',
     wrong.refused + ' refused');
  const saved = Game.deserialise(M.g.serialise());
  ok(saved.sightRule() === 'models', 'a save keeps the rule too');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
