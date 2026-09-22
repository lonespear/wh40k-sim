#!/usr/bin/env node
/*
 * Sweep the game-playing suites over random seeds, and report the seed.
 *
 *   node tools/nightly.js            # 10 rounds
 *   node tools/nightly.js --n 50
 *   node tools/nightly.js --seed 123 # reproduce one round
 *
 * The suites are seeded so CI does not flake, which is right — but a fixed seed
 * also stops them exploring, and the random walk that made airun and actrun
 * flake is the same walk that found real bugs. This gets both: deterministic by
 * default, and a nightly job that wanders. The difference from simply running
 * them unseeded is that every round PRINTS its base, so a failure comes with
 * the command that reproduces it.
 */
const { execFileSync } = require('child_process');
const path = require('path');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));

const SUITES = ['airun', 'actrun', 'simtest', 'cx_soak', 'seedrun',
                'fightrun', 'reserverun', 'ingressrun', 'formrun', 'conformrun'];

function args() {
  const a = { n: 10, seed: null };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'n') a.n = +v[++i];
    else if (k === 'seed') a.seed = +v[++i];
  }
  return a;
}
const A = args();

let rounds = 0, failures = [];
for (let r = 0; r < A.n; r++) {
  // a real random base per round; reported so any failure is reproducible
  const base = A.seed != null ? A.seed : (Math.floor(Math.random() * 0xFFFFFFF) + 1);
  rounds++;
  process.stdout.write(`round ${r + 1}/${A.n}  WH40K_SEED=${base}  `);
  const bad = [];
  for (const s of SUITES) {
    try {
      execFileSync(process.execPath, [path.join(ROOT, 'tests', s + '.js')],
                   { cwd: ROOT, env: { ...process.env, WH40K_SEED: String(base) },
                     stdio: 'pipe', timeout: 15 * 60 * 1000 });
    } catch (e) {
      bad.push(s);
      failures.push({ base, suite: s,
                      tail: String(e.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).slice(0, 3) });
    }
  }
  console.log(bad.length ? `FAIL: ${bad.join(', ')}` : 'ok');
  if (A.seed != null) break;
}

console.log(`\n${rounds} round(s), ${failures.length} suite failure(s)`);
for (const f of failures) {
  console.log(`\n  ${f.suite} failed at WH40K_SEED=${f.base}`);
  f.tail.forEach(l => console.log('    ' + l));
  console.log(`    reproduce:  WH40K_SEED=${f.base} node tests/${f.suite}.js`);
}
process.exit(failures.length ? 1 : 0);
