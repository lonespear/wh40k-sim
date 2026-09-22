#!/usr/bin/env node
/*
 * Run every suite. `npm test`.
 *
 *   node tools/run_tests.js
 *   node tools/run_tests.js --skip simtest,cx_soak    omit the slow ones
 *   node tools/run_tests.js --only fightrun,formrun
 *
 * The README used to carry a shell one-liner for this, with a warning that a
 * bare tests/*.js glob pulls in fixture files that are not standalone programs
 * and "fail" misleadingly. A script that knows which files are suites removes
 * the trap instead of documenting it.
 */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'tests');

/* Which files are suites, stated rather than guessed.
 *
 * A pattern is not enough. Several suites are GENERATED concatenations of
 * data.js + engine.js + a body, and the body is a separate file sitting right
 * beside them -- tests/allocA.js next to tests/allocrun.js, tests/h3.js next to
 * tests/h3run.js. Those bodies assume globals their host provides, so running
 * one directly "fails" in a way that means nothing.
 *
 * This is the set tests/README documents: everything ending in run.js, plus
 * six named extras. */
const EXTRAS = ['simtest', 'cx_test', 'cx_soak', 'phaseA', 'phaseB', 'nrtest'];
const isSuite = (f) => f.endsWith('.js') &&
  (/run\.js$/.test(f) || EXTRAS.includes(f.replace(/\.js$/, '')));

function args() {
  const a = { skip: [], only: [] };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'skip' || k === 'only') a[k] = String(v[++i] || '').split(',').filter(Boolean);
  }
  return a;
}
const A = args();

let suites = fs.readdirSync(DIR).filter(isSuite).map(f => f.replace(/\.js$/, '')).sort();
if (A.only.length) suites = suites.filter(s => A.only.includes(s));
if (A.skip.length) suites = suites.filter(s => !A.skip.includes(s));

const t0 = Date.now();
const failed = [];
for (const s of suites) {
  process.stdout.write(s.padEnd(16));
  const started = Date.now();
  try {
    execFileSync(process.execPath, [path.join(DIR, s + '.js')],
                 { cwd: ROOT, stdio: 'pipe', timeout: 20 * 60 * 1000 });
    console.log(`PASS  ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } catch (e) {
    failed.push(s);
    console.log('FAIL');
    String(e.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).slice(0, 5)
      .forEach(l => console.log('    ' + l));
    if (!String(e.stdout || '').match(/^FAIL/m)) {
      String(e.stderr || e.message || '').split('\n').slice(0, 4).forEach(l => console.log('    ' + l));
    }
  }
}
console.log(`\n${suites.length} suites, ${failed.length} failed, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
if (failed.length) console.log('failed: ' + failed.join(', '));
process.exit(failed.length ? 1 : 0);
