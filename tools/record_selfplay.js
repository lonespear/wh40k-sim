#!/usr/bin/env node
/*
 * Generate (or regenerate) the synthetic self-play recordings in data/recordings/.
 *
 *   node tools/record_selfplay.js --regen             rebuild every existing recording
 *                                                     in place, from its own config+seed
 *   node tools/record_selfplay.js --seed 3000 --count 4   mint recordings from scratch;
 *                                                     this invocation reproduces the
 *                                                     shipped corpus exactly
 *
 * WHY THIS EXISTS. The four recordings this repo's demo pipeline was measured on
 * were made by an uncommitted scratch script — AI self-play with the recorder
 * armed — which meant nobody could re-make them after a recorder fix. That bit
 * on 2026-08-09: closing the replay desync required RECORDING MORE (overrun
 * pile-ins), and a recording format change is worthless to a corpus that cannot
 * be regenerated. Human games, when they come, cannot be re-made either — but
 * they will be recorded by the fixed recorder. Synthetic ones now can be too.
 *
 * The games are deterministic: same seed + config -> byte-identical transcript
 * (tests/recrun.js asserts this). Each i-th recording of a batch cycles the
 * mission, deployment, layout and demo-faction pair by i, which is the scheme
 * the original scratch script used.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

function args() {
  const a = { regen: false, seed: null, count: 1, dir: 'data/recordings', boards: 'published' };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'regen') a.regen = true;
    else if (k === 'seed' || k === 'count') a[k] = +v[++i];
    else if (k in a) a[k] = v[++i];
  }
  return a;
}
const A = args();

// see tools/engine_ctx.js: a hand-built context has no published layout cards
const ctx = require('./engine_ctx.js').engineContext(
  ['data.js', 'engine.js', 'ai.js', 'record.js'], { Promise, Date });
const E = vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI, REC })', ctx);
/* --boards published|builtin|all. See tools/engine_ctx.js: until 2026-09-10 the
   node side could not see the published cards at all, so every number this tool
   has ever printed was measured on the eight invented layouts in data.js. */
const BOARDS = require('./engine_ctx.js').boardSet(E.TERRAIN_LAYOUTS, A.boards);

const dir = path.join(ROOT, A.dir);
fs.mkdirSync(dir, { recursive: true });

/** Play one seeded self-play game with the recorder armed; return the tape. */
function play(cfg, armies, datasheets) {
  // a transcript may carry datasheets for factions data.js no longer has (or
  // has changed); registering them is what makes old files self-contained
  (datasheets || []).forEach((ds, i) => {
    const label = armies && armies[i] && armies[i].faction;
    if (label && ds) E.FACTIONS[label] = ds;
  });
  const g = new E.Game({
    size: 2000, rounds: cfg.maxRounds || 5, seed: cfg.seed,
    missionId: cfg.missionId, deployId: cfg.deployId, layoutId: cfg.layoutId,
    armies: [JSON.parse(JSON.stringify(armies[0])), JSON.parse(JSON.stringify(armies[1]))],
  });
  E.REC.start(g, { drivers: ['ai', 'ai'], armies, datasheets });
  E.AI.deployAll(g);
  E.AI.playGame(g);
  return E.REC.stop();
}

if (A.regen) {
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  if (!files.length) { console.error(`${A.dir}/ is empty — nothing to regenerate.`); process.exit(1); }
  for (const f of files) {
    const t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    /* NEVER regenerate a tape a person played. --regen replays each recording
       with AI.playGame, so on a human game it does not "rebuild" anything: it
       overwrites an unrepeatable record with self-play and relabels the seats
       'ai'. That happened once, on 2026-09-01, to the only human recording in
       the corpus, from a command run to refresh the four synthetic ones after
       a rules change. The tool's own header already said human games cannot be
       re-made; it just did not act on it. Now it does. */
    const drivers = t.drivers || ['unknown', 'unknown'];
    if (!drivers.every(d => d === 'ai')) {
      console.log(`${f}: SKIPPED — drivers ${JSON.stringify(drivers)}; only ai/ai tapes can be regenerated.`);
      continue;
    }
    const tape = play(Object.assign({ seed: t.seed }, t.config), t.armies, t.datasheets);
    fs.writeFileSync(path.join(dir, f), JSON.stringify(tape));
    console.log(`${f}: ${t.actions.length} -> ${tape.actions.length} actions, ` +
                `vp ${JSON.stringify(tape.result.vp)} (was ${JSON.stringify(t.result.vp)})`);
  }
} else {
  if (A.seed == null) { console.error('need --regen or --seed N [--count K]'); process.exit(1); }
  const FACS = Object.keys(E.FACTIONS).slice(0, 5);   // the five demo factions the corpus uses
  const mk = f => ({ name: f, faction: f,
                     units: E.FACTIONS[f].map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  for (let i = 0; i < A.count; i++) {
    const seed = A.seed + i;
    const f0 = FACS[i % FACS.length], f1 = FACS[(i + 1) % FACS.length];
    const cfg = { seed, maxRounds: 5,
                  missionId: E.MISSIONS[i % E.MISSIONS.length].id,
                  deployId: E.DEPLOYMENTS[i % E.DEPLOYMENTS.length].id,
                  layoutId: BOARDS[i % BOARDS.length].id };
    const armies = [mk(f0), mk(f1)];
    const datasheets = [E.FACTIONS[f0], E.FACTIONS[f1]];
    const tape = play(cfg, armies, datasheets);
    const out = path.join(dir, `demo-${seed}-x.json`);
    fs.writeFileSync(out, JSON.stringify(tape));
    console.log(`demo-${seed}-x.json: ${tape.actions.length} actions, ${f0} vs ${f1}, ` +
                `vp ${JSON.stringify(tape.result.vp)}`);
  }
}
