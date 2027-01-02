#!/usr/bin/env node
/*
 * Turn recorded human games into a behavioural-cloning dataset.
 *
 *   node tools/build_demos.js                 -> data/demos.jsonl
 *   node tools/build_demos.js --report        just the diagnostics
 *
 * Replays each transcript in data/recordings/ through the engine and emits one
 * line per decision: the observation js/env.js would have produced, and the
 * index of the action the human took within legalActions().
 *
 * THE DIAGNOSTIC MATTERS MORE THAN THE DATASET, at least at first.
 *
 * A human moves a unit to an arbitrary point. The agent chooses among ~50
 * candidate positions from AI.candidates(). So a demonstration has to be
 * PROJECTED onto the agent's action space, and the projection has an error --
 * how far the nearest candidate is from where you actually went.
 *
 * If that error is small, the discrete action space can express how you play
 * and cloning is worth doing. If it is large, the agent is handicapped by
 * construction: it cannot represent good play no matter how well it learns, and
 * the action space needs widening before any training happens. Either way it is
 * better to know before spending GPU time, so the snap distance is reported
 * rather than quietly applied.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

function args() {
  const a = { report: false, out: 'data/demos.jsonl', dir: 'data/recordings' };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'report') a.report = true;
    else if (k in a) a[k] = v[++i];
  }
  return a;
}
const A = args();

/* Through tools/engine_ctx.js, so the twenty published layout cards are in the
   context. A browser game is played on a card; replaying it on data.js's
   invented `l1` puts walls where the player saw open ground, and every move
   after the first refusal is measured from a position the game never held. */
const E = require('./engine_ctx.js').engine(
  ['Game', 'FACTIONS', 'MISSIONS', 'DEPLOYMENTS', 'TERRAIN_LAYOUTS', 'AI', 'ENV']);

/** Which legalActions() entry best matches what the human did, and how far off. */
function project(acts, a) {
  let best = -1, dist = Infinity;
  for (let i = 0; i < acts.length; i++) {
    const c = acts[i];
    if (a.kind === 'move' || a.kind === 'deploy') {
      if (c.kind !== 'move') continue;
      if (c.uid !== a.uid) continue;
      const d = Math.hypot(c.x - a.x, c.y - a.y);
      if (d < dist) { dist = d; best = i; }
    } else if (a.kind === 'stay') {
      if (c.kind === 'stay' && c.uid === a.uid) { return { index: i, dist: 0 }; }
    } else if (a.kind === 'shoot') {
      if (c.kind === 'shoot' && c.uid === a.uid && c.target === a.target) return { index: i, dist: 0 };
    } else if (a.kind === 'charge') {
      if (c.kind === 'charge' && c.uid === a.uid && (a.targets || []).includes(c.target))
        return { index: i, dist: 0 };
    } else if (a.kind === 'fight') {
      if (c.kind === 'fight' && c.uid === a.uid && (a.targets || []).includes(c.target))
        return { index: i, dist: 0 };
    } else if (a.kind === 'formation') {
      /* Match on the SHAPE, not the facing. The env derives facing (toward the
         nearest enemy) rather than offering it as a free parameter, so a human's
         exact angle will never appear in the candidate list — insisting on it
         would discard every formation demonstration. */
      if (c.kind === 'formation' && c.uid === a.uid && c.formation === a.formation)
        return { index: i, dist: 0 };
    } else if (a.kind === 'passFight') {
      if (c.kind === 'passFight') return { index: i, dist: 0 };
    } else if (a.kind === 'endPhase') {
      if (c.kind === 'endPhase') return { index: i, dist: 0 };
    }
  }
  return { index: best, dist: best >= 0 ? dist : Infinity };
}

/** Reapply a recorded action to the live game. */
function apply(g, a) {
  const by = id => g.units.find(u => u.uid === id);
  switch (a.kind) {
    case 'move':       return g.tryMove(by(a.uid), a.x, a.y, a.mode, a.opts || {});
    case 'embarkStart': return g.embarkAtStart(by(a.uid), by(a.into));
    case 'embark':     return g.embark(by(a.uid), by(a.into));
    case 'disembark':  return g.disembark(by(a.uid), a.x, a.y);
    case 'skies':      return g.takeToTheSkies(by(a.uid), a.on !== false);
    case 'mobile':     return g.declareMobile(by(a.uid), a.on !== false);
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
    /* 09.06 — reapplied so the roll comes off the stream where the recording
       took it. Without it tryMove rolls its own and the unit is refused as
       "too far" for a move it plainly made. */
    case 'advanceRoll': { const u = by(a.uid); return u ? (g.rollAdvance(u), null) : 'no unit'; }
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
    case 'stratagem':  return g.useStratagem(a.id, a.player,
                         { unit: by(a.unit), target: by(a.target) });
    case 'rile':       return g.armyRile(by(a.uid), a.how, (a.targets || []).map(by).filter(Boolean));
    case 'katah':      return g.armyKatah(by(a.uid), a.id);
    case 'ingress':    return g.ingress(by(a.uid), a.x, a.y);
    case 'reserve':    return g.setReserve(by(a.uid), a.on);
    /* M8 — an objective action. Older transcripts stored the target's id alone;
       MISSION_ACTIONS.start needs its `kind` too, so those replay as the first
       legal option rather than being refused outright. */
    case 'action':     return g.startAction(by(a.uid),
                         a.target == null ? null
                         : (typeof a.target === 'object' ? a.target : { id: a.target }));
    case 'endPhase':   return g.nextPhase();
    default:           return 'unknown action ' + a.kind;
  }
}

const dir = path.join(ROOT, A.dir);
if (!fs.existsSync(dir)) {
  console.error(`no ${A.dir}/ — play a battle with the Rec button armed first.`);
  process.exit(1);
}
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
if (!files.length) { console.error(`${A.dir}/ is empty.`); process.exit(1); }

const rows = [];
const snaps = [];
let desync = 0, unmatched = 0, replayed = 0;
const byKind = {}, unmatchedBy = {}, desyncBy = {};
/* Provenance, per SEAT rather than per file: one transcript can hold a human
   and an AI, and the unit of training data is a decision, not a game. */
const byDriver = {};
const refusals = [];   // one entry per refused reapplication, with enough context to diagnose it
let recovered = 0;     // 09.06 rolls reconstructed for transcripts written before they were recorded

for (const f of files) {
  const t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  // register the datasheets the transcript carries, so it replays standalone
  (t.datasheets || []).forEach((ds, i) => {
    const label = t.armies && t.armies[i] && t.armies[i].faction;
    if (label && ds) E.FACTIONS[label] = ds;
  });
  let g;
  try {
    g = new E.Game({
      size: 2000, rounds: t.config.maxRounds || 5, seed: t.seed,
      missionId: t.config.missionId, deployId: t.config.deployId, layoutId: t.config.layoutId,
      sight: t.config.sight,                       // 06.01 — the rule it was played under; older tapes name none
      armyRules: t.config.armyRules === 'full' ? 'full' : !!t.config.armyRules,   // army rules as written; older tapes played none
      slate: t.config.slate || null,               // the rules update; older tapes were played at launch rules
      armies: [JSON.parse(JSON.stringify(t.armies[0])), JSON.parse(JSON.stringify(t.armies[1]))],
    });
  } catch (e) { console.error(`  ${f}: could not rebuild — ${e.message}`); continue; }
  const drivers = t.drivers || ['unknown', 'unknown'];

  let prevRng = null;
  for (const a of t.actions) {
    /* The seat is the ACTING UNIT'S owner, not the active player. In the Fight
       phase both players activate units (12.04 alternates between them), so
       enumerating the active player's actions for a fight made by the other side
       asks the wrong seat and finds nothing — 16 of the 25 unmatched actions were
       exactly that, and they looked like an action-space gap. */
    const actor = a.uid ? g.units.find(x => x.uid === a.uid) : null;
    const seat = actor ? actor.owner : (a.before ? a.before.active : g.activePlayer);
    /* Restore the shooting type before enumerating. 10.02 makes the type decide
       which weapons may fire and at what, so leaving the replay to infer a
       default made the recorded target come back "not valid". */
    if (a.kind === 'shoot' && a.shootType) {
      const su = g.units.find(x => x.uid === a.uid);
      if (su) su.shootType = a.shootType;
    }
    let obs = null, acts = null, proj = { index: -1, dist: Infinity };
    try {
      acts = E.ENV.legalActions(g, seat);
      proj = project(acts, a);
      if (proj.index >= 0) obs = E.ENV.encode(g, seat);
    } catch (e) { /* fall through as unmatched */ }

    if (proj.index >= 0 && obs) {
      /* `driver` rides on every sample so training can filter. Without it a
         human corpus and a self-play corpus in the same directory merge into
         one file and cannot be told apart afterwards. */
      const driver = drivers[seat] || 'unknown';
      rows.push({ obs: Array.from(obs, v => +v.toFixed(5)), action: proj.index,
                  n: acts.length, kind: a.kind, phase: a.before && a.before.phase, seat, driver });
      if (a.kind === 'move' || a.kind === 'deploy') snaps.push(proj.dist);
      byKind[a.kind] = (byKind[a.kind] || 0) + 1;
      byDriver[driver] = (byDriver[driver] || 0) + 1;
    } else {
      unmatched++;
      unmatchedBy[a.kind] = (unmatchedBy[a.kind] || 0) + 1;
    }
    /* Resync the dice before reapplying. See the note in js/record.js: anything
       unrecorded that draws from the stream (the AI opponent, most obviously)
       would otherwise put the replay on a different trajectory than the game
       that was recorded. */
    if (a.before && a.before.rng != null && g.rand && g.rand.setState)
      g.rand.setState(a.before.rng);
    // an army's own choices made during this action, fed back in the order they were given
    g.answerFeed = a.answers ? a.answers.slice() : null;
    /* RECOVER AN ADVANCE ROLL A TRANSCRIPT PREDATES.
       js/record.js now writes the 09.06 roll down as its own decision, but the
       recordings made before it do not have one: the D6 was drawn between two
       recorded actions and only the stream position AFTER it survives. It is
       still recoverable, and provably so -- rewind to the position the previous
       decision left, roll, and the stream must land exactly on the position
       this action recorded. If it does, that D6 is the one the game rolled and
       no other; if it does not, nothing is assumed and the replay proceeds as
       before. Nothing is invented either way. */
    if (a.kind === 'move' && a.mode === 'advance' && prevRng != null &&
        a.before && a.before.rng != null && g.rand && g.rand.setState) {
      const u = g.units.find(x => x.uid === a.uid);
      if (u && !u.advanceRoll) {
        g.rand.setState(prevRng);
        g.rollAdvance(u);
        if (g.rand.getState() === a.before.rng) recovered++;
        else { u.advanceRoll = 0; g.rand.setState(a.before.rng); }
      }
    }
    if (a.before && a.before.rng != null) prevRng = a.before.rng;
    const err = apply(g, a);
    if (typeof err === 'string' && err) {
      desync++;
      desyncBy[a.kind + ': ' + err] = (desyncBy[a.kind + ': ' + err] || 0) + 1;
      const u = a.uid ? g.units.find(x => x.uid === a.uid) : null;
      refusals.push({
        file: f, at: a.at, kind: a.kind, uid: a.uid || null,
        unit: u ? u.def.name : null,
        round: a.before && a.before.round, phase: a.before && a.before.phase,
        err,
      });
    }
    replayed++;
  }
}

const pct = (n, d) => d ? (100 * n / d).toFixed(1) + '%' : '—';
console.log(`${files.length} recording(s), ${replayed} actions replayed`);
console.log(`  matched to a legal action : ${rows.length} (${pct(rows.length, replayed)})`);
console.log(`  unmatched                 : ${unmatched} (${pct(unmatched, replayed)})`);
/* Split the unmatched into what the env deliberately does not model and what it
   simply missed. Reporting one number hides the difference between "deployment
   is out of scope" and "the action space has a hole in it", and only the second
   is a problem. */
const EXPECTED = { deploy: 'the env does not model deployment — AI.deployAll places both sides',
                   rollCharge: 'folded into the charge action, which rolls internally',
                   markFought: 'implicit in the fight action',
                   overrun: 'the extra pile-in an overrun fight grants — forced toward the closest target, not a choice',
                   pileIn: 'a 12.02 pile-in a driver ran outside the phase-start step — forced, not a choice',
                   consolidate: 'a 12.07 consolidation a driver ran outside the sequence-end step — forced, not a choice',
                   action: 'objective actions are not in the action space yet',
                   stratagem: 'stratagems are not in the action space yet',
                   advanceRoll: '09.06, made before the move and folded into it on replay',
                   reserve: 'reserves are chosen by AI.chooseReserves, not by the agent',
                   ingress: 'arrival is placed by AI.takeReserves',
                   endPhase: 'the last one ends the game, when there is nothing left to offer' };
if (unmatched) {
  for (const [k, v] of Object.entries(unmatchedBy).sort((a, b) => b[1] - a[1]))
    console.log(`      ${String(v).padStart(4)} ${k.padEnd(12)} ` +
                (EXPECTED[k] ? `expected — ${EXPECTED[k]}` : 'UNEXPECTED — the action space cannot express this'));
}
if (recovered)
  console.log(`  advance rolls recovered    : ${recovered} (transcripts older than js/record.js's
` +
              `                               rollAdvance wrapper; each verified against the
` +
              `                               stream position the next decision recorded)`);
console.log(`  refused on replay (desync): ${desync} (${pct(desync, replayed)})`);
if (desync) {
  console.log('    ^ a non-zero desync means the transcript does not reproduce the game;\n' +
              '      the dataset above it is unreliable. Check the seed and the armies.');
  /* Name every refusal. A count alone says "10 desyncs" and nothing else; the
     file, action index, unit and the engine's own words are what let each one
     be worked to root cause rather than waved at. */
  for (const r of refusals)
    console.log(`      ${r.file} #${String(r.at).padStart(3)}  r${r.round} ${String(r.phase).padEnd(8)} ` +
                `${r.kind.padEnd(10)} ${(r.unit || r.uid || '?')}: ${r.err}`);
}

if (snaps.length) {
  snaps.sort((a, b) => a - b);
  const q = p => snaps[Math.min(snaps.length - 1, Math.floor(snaps.length * p))];
  const mean = snaps.reduce((a, b) => a + b, 0) / snaps.length;
  console.log(`\n  move projection error (how far the nearest candidate was from where you went):`);
  console.log(`    mean ${mean.toFixed(2)}"   median ${q(0.5).toFixed(2)}"   ` +
              `p90 ${q(0.9).toFixed(2)}"   max ${q(1).toFixed(2)}"`);
  console.log(mean < 1.5
    ? '    -> small: the discrete action space can express how you move.'
    : '    -> large: the agent cannot represent your moves. Widen AI.candidates()\n' +
      '       before training, or it is handicapped by construction.');
}
console.log('\n  decisions by kind: ' +
  Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));

/* WHO PLAYED THESE. The corpus is for cloning a human, so a dataset that is
   silently self-play teaches the agent to imitate the AI it is meant to beat.
   That is not hypothetical: the first four recordings were exactly that and
   nothing in the files said so. Printed unconditionally, because a provenance
   line you only see when something is wrong is a line you never learn to read. */
console.log('  decisions by driver: ' +
  (Object.keys(byDriver).length
    ? Object.entries(byDriver).sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} ${v} (${pct(v, rows.length)})`).join(', ')
    : '—'));
if (byDriver.unknown)
  console.log(`    ^ ${byDriver.unknown} sample(s) from transcripts recorded before drivers were\n` +
              '      written down. Regenerate them (tools/record_selfplay.js --regen) or label them.');
if (Object.keys(byDriver).filter(k => k !== 'unknown').length > 1)
  console.log('    ^ MIXED corpus. Filter on `driver` before training, or the agent clones\n' +
              '      a blend of you and the AI opponent.');

if (!A.report) {
  const out = path.join(ROOT, A.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log(`\n-> ${A.out}  (${rows.length} samples, ` +
              `${(fs.statSync(out).size / 1048576).toFixed(1)} MB, gitignored)`);
}
