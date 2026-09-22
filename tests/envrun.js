/* js/env.js — the RL environment.
 *
 * The properties a learner depends on, stated as assertions. The mask one is
 * the load-bearing assertion: an agent that has to discover the rules by being
 * refused wastes most of its samples, and every leak found while building this
 * was a real rules detail the enumerator had wrong (advance rolls its D6 before
 * the move is committed; an engaged unit may only Fall Back).
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const SEED = require('./_seed.js');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map, Float32Array });
for (const f of ['data.js', 'engine.js', 'ai.js', 'env.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { FACTIONS, ENV } = vm.runInContext('({ FACTIONS, ENV })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const FACS = Object.keys(FACTIONS);
const mk = f => ({ name: f, faction: f,
                   units: FACTIONS[f].slice(0, 6).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
const makeEnv = (a, b, seat) => new ENV.Env({ armies: [mk(FACS[a]), mk(FACS[b])], seat: seat || 0 });
const rollout = (env, seed, rnd) => {
  env.reset(seed);
  const trace = [];
  while (!env.done) {
    const A = env.legalActions();
    const i = Math.floor(rnd() * A.length);
    const out = env.step(i);
    trace.push([A.length, i, +out.reward.toFixed(6), out.info.phase, out.info.vp.join('-')]);
  }
  return trace;
};

console.log('== the observation is well formed ==');
{
  const env = makeEnv(0, 1);
  const obs = env.reset(1);
  ok(obs.length === ENV.OBS_SIZE, 'width matches OBS_SIZE', `${obs.length} vs ${ENV.OBS_SIZE}`);
  ok(obs.every(Number.isFinite), 'every feature is finite — no NaN reaches the net');
  const lo = Math.min(...obs), hi = Math.max(...obs);
  ok(lo >= -1.001 && hi <= 1.001, 'scaled into [-1,1]', `[${lo.toFixed(2)}, ${hi.toFixed(2)}]`);
  ok(env.observe().length === obs.length, 'observe() is stable in width');
}

console.log('== the action mask never proposes an illegal action ==');
{
  /* Broad sweep: several faction pairings, both seats. A leak here means the
     agent is being taught that legal moves get refused. */
  const leaks = {};
  let steps = 0, failedCharges = 0;
  for (let ep = 0; ep < 40; ep++) {
    const env = makeEnv(ep % FACS.length, (ep + 2) % FACS.length, ep % 2);
    const rnd = SEED.rng(ep);
    env.reset(SEED.seedFor(ep));
    while (!env.done && steps < 40000) {
      const A = env.legalActions();
      const out = env.step(Math.floor(rnd() * A.length));
      if (out.info.illegal) leaks[out.info.action.kind + ': ' + out.info.error] =
        (leaks[out.info.action.kind + ': ' + out.info.error] || 0) + 1;
      if (out.info.failed) failedCharges++;
      steps++;
    }
  }
  ok(steps > 2000, 'the sweep was long enough to mean something', steps + ' steps');
  ok(Object.keys(leaks).length === 0, 'no proposed action was refused as illegal',
     Object.keys(leaks).length ? JSON.stringify(leaks) : 'none');
  // a charge that rolls short is a legal play with a bad outcome, not a leak
  ok(failedCharges > 0, 'failed charges are reported as outcomes, not as illegal', failedCharges);
}

console.log('== episodes are reproducible ==');
{
  const a = rollout(makeEnv(0, 1), 77, SEED.rng(1));
  const b = rollout(makeEnv(0, 1), 77, SEED.rng(1));
  ok(JSON.stringify(a) === JSON.stringify(b), 'same seed and same choices replay exactly',
     a.length + ' steps');
  const c = rollout(makeEnv(0, 1), 78, SEED.rng(1));
  ok(JSON.stringify(a) !== JSON.stringify(c), 'a different seed gives a different episode');
}

console.log('== envs in one process do not interfere ==');
{
  /* The reason the RNG is per-Game. A training harness runs many envs together;
     if they shared a stream, none of them would be individually reproducible. */
  const solo = rollout(makeEnv(0, 1), 5, SEED.rng(2));
  const e1 = makeEnv(0, 1), e2 = makeEnv(1, 2);
  e1.reset(5);
  rollout(e2, 9, SEED.rng(3));                       // a whole episode in between
  const rnd = SEED.rng(2), inter = [];
  while (!e1.done) {
    const A = e1.legalActions();
    const i = Math.floor(rnd() * A.length);
    const out = e1.step(i);
    inter.push([A.length, i, +out.reward.toFixed(6), out.info.phase, out.info.vp.join('-')]);
  }
  ok(JSON.stringify(solo) === JSON.stringify(inter),
     'an episode is unaffected by another env running alongside it');
}

console.log('== reward is the VP differential, and sums to the final margin ==');
{
  const env = makeEnv(0, 1);
  const rnd = SEED.rng(4);
  env.reset(3);
  let total = 0;
  while (!env.done) { const A = env.legalActions(); total += env.step(Math.floor(rnd() * A.length)).reward; }
  const margin = (env.g.vp[env.seat] - env.g.vp[1 - env.seat]) / 10;
  ok(Math.abs(total - margin) < 1e-6, 'summed reward equals the final margin — it cannot be farmed',
     `${total.toFixed(3)} vs ${margin.toFixed(3)}`);
}

console.log('== the episode terminates ==');
{
  let ended = 0;
  for (let ep = 0; ep < 6; ep++) {
    const env = makeEnv(ep % FACS.length, (ep + 1) % FACS.length, ep % 2);
    const rnd = SEED.rng(50 + ep);
    env.reset(SEED.seedFor(50 + ep));
    let n = 0;
    while (!env.done && n < 5000) { const A = env.legalActions(); env.step(Math.floor(rnd() * A.length)); n++; }
    if (env.g.gameOver) ended++;
  }
  ok(ended === 6, 'every episode reaches a real game over, not the step cap', ended + '/6');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
