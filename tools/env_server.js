#!/usr/bin/env node
/*
 * Host N environments in one node process and step them together.
 *
 *   node tools/env_server.js --n 16 [--a Astartes --b Orks] [--premade] [--units 6]
 *
 * Spoken to over stdin/stdout by tools/wh40k_env.py. One round-trip per BATCH
 * step, never per env: the engine does roughly 3.5 ms of work per step, so a
 * per-env round-trip would be dominated by pipe latency and the whole bridge
 * would be slower than the thing it wraps.
 *
 * Protocol. Commands arrive as one JSON object per line. Replies are a single
 * length-prefixed binary frame:
 *
 *     uint32LE  headerLength
 *     headerLength bytes of JSON   { rewards, dones, nActions, truncated, ... }
 *     N * OBS_SIZE float32LE       observations, row-major
 *
 * Observations go as raw float32 rather than JSON because they are 1,204 floats
 * per env per step; encoding those as decimal text costs more than the
 * simulation does.
 *
 * stdout is the data channel and nothing else may write to it. The engine's own
 * console output is redirected to stderr below, because a stray log line would
 * corrupt a binary frame and desynchronise the stream in a way that is
 * miserable to debug.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));

function args() {
  const a = { n: 8, a: null, b: null, units: 6, premade: false, maxActions: 512 };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'premade') a.premade = true;
    else if (k === 'n' || k === 'units' || k === 'maxActions') a[k] = +v[++i];
    else a[k] = v[++i];
  }
  return a;
}
const A = args();

/* The engine writes to console in a few places; keep stdout clean for frames. */
const realLog = console.log;
const ctxConsole = { log: (...m) => process.stderr.write(m.join(' ') + '\n'),
                     warn: (...m) => process.stderr.write(m.join(' ') + '\n'),
                     error: (...m) => process.stderr.write(m.join(' ') + '\n') };

// see tools/engine_ctx.js: a hand-built context has no published layout cards,
// and none of the three globals js/engine.js reads by name — so the RL agent
// was training on a reduced game
const ctx = require('./engine_ctx.js').engineContext(
  ['data.js', 'engine.js', 'ai.js', 'env.js'], { console: ctxConsole });
const { FACTIONS, ENV } = vm.runInContext('({ FACTIONS, ENV })', ctx);

/* ---------------------------------------------------------------- armies */
function builtinArmy(name, nUnits) {
  const f = FACTIONS[name] ? name : Object.keys(FACTIONS)[0];
  return { name: f, faction: f,
           units: FACTIONS[f].slice(0, nUnits).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) };
}
let ARMIES;
if (A.premade) {
  const pm = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'premade.json'), 'utf8'));
  for (const l of pm.lists) FACTIONS[l.factionLabel] = l.datasheets;
  ARMIES = [pm.lists[0].army, pm.lists[1 % pm.lists.length].army];
} else {
  const keys = Object.keys(FACTIONS);
  ARMIES = [builtinArmy(A.a || keys[0], A.units), builtinArmy(A.b || keys[1], A.units)];
}

/* ------------------------------------------------------------------ envs */
const envs = [];
for (let i = 0; i < A.n; i++) envs.push(new ENV.Env({ armies: ARMIES, seat: i % 2 }));
const OBS = ENV.OBS_SIZE;
let cachedActions = envs.map(() => []);

function frame(header, obs) {
  /* The header states the payload length explicitly rather than letting the
     reader infer it from n * obsSize. The info reply carries no observations
     while still reporting both, and inferring left the client blocked on bytes
     that were never sent -- a desync that looks like a hang, not an error. */
  header = Object.assign({}, header, { floats: obs.length });
  const h = Buffer.from(JSON.stringify(header), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(h.length, 0);
  process.stdout.write(Buffer.concat([len, h, Buffer.from(obs.buffer, obs.byteOffset, obs.byteLength)]));
}

/* `pre` lets the caller hand in observations it already has. step() computes
   and returns one, so recomputing it here encoded every env twice per step --
   1,204 floats and a full pass over the unit list, for nothing. */
function gather(rewards, dones, extra, pre) {
  const obs = new Float32Array(envs.length * OBS);
  const nActions = new Array(envs.length);
  let truncated = 0;
  for (let i = 0; i < envs.length; i++) {
    obs.set((pre && pre[i]) || envs[i].observe(), i * OBS);
    const acts = envs[i].legalActions();
    cachedActions[i] = acts;
    /* The mask width is fixed on the Python side, so an env offering more
       options than that has to be cut. Report it rather than silently
       narrowing the action space: measured max is ~310 against a cap of 512,
       but a bigger army would change that. */
    if (acts.length > A.maxActions) truncated++;
    nActions[i] = Math.min(acts.length, A.maxActions);
  }
  frame(Object.assign({ ok: true, n: envs.length, obsSize: OBS,
                        rewards, dones, nActions, truncated }, extra || {}), obs);
}

/* --------------------------------------------------------------- command */
function handle(msg) {
  if (msg.cmd === 'info') {
    return frame({ ok: true, n: envs.length, obsSize: OBS, maxActions: A.maxActions,
                   armies: ARMIES.map(a => a.name) }, new Float32Array(0));
  }
  if (msg.cmd === 'reset') {
    const seeds = msg.seeds || [];
    envs.forEach((e, i) => e.reset(seeds[i] == null ? null : seeds[i]));
    return gather(new Array(envs.length).fill(0), new Array(envs.length).fill(false));
  }
  if (msg.cmd === 'step') {
    const acts = msg.actions || [];
    const rewards = new Array(envs.length).fill(0);
    const dones = new Array(envs.length).fill(false);
    const seeds = msg.seeds || [];
    const pre = new Array(envs.length);
    for (let i = 0; i < envs.length; i++) {
      const out = envs[i].step(acts[i] | 0);
      rewards[i] = out.reward;
      dones[i] = out.done;
      /* Auto-reset on termination, the convention every vectorised RL API
         expects: the observation returned for a finished env is the FIRST
         observation of the next episode, and `done` tells the learner to cut
         the bootstrap there. */
      pre[i] = out.done ? envs[i].reset(seeds[i] == null ? null : seeds[i]) : out.obs;
    }
    return gather(rewards, dones, null, pre);
  }
  if (msg.cmd === 'close') { process.exit(0); }
  return frame({ ok: false, error: 'unknown command ' + msg.cmd }, new Float32Array(0));
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buf += chunk;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
    if (!line.trim()) continue;
    try { handle(JSON.parse(line)); }
    catch (e) { frame({ ok: false, error: String(e && e.message || e) }, new Float32Array(0)); }
  }
});
process.stdin.on('end', () => process.exit(0));
