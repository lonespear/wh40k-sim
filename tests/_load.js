/* Run a test body against the CURRENT engine.
 *
 * Eleven suites used to be generated concatenations of data.js + engine.js +
 * a body, and the inlined engine stopped being regenerated. They were passing
 * against an engine that no longer existed — no fpSepBetween, no setFormation,
 * no fightStep — and tests/README credited two of them (phaseA, phaseB) with
 * conformance items C1–C5, C7, H4, H5 and M4.
 *
 * They were inert in a second way too: the bodies print `N FAILURE(S)` and
 * never call process.exit, so every one of them exited 0 whatever happened.
 * A suite that cannot fail is not a test. Both halves are fixed here — the
 * modules are read from js/ at run time, and the body's own `fails` counter
 * becomes the exit code.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

module.exports = function runBody(body, modules) {
  const ctx = vm.createContext({
    console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map,
    Float32Array, parseInt, parseFloat, Date, Buffer,
    /* Several bodies read their own fixtures (tests/nr/brrrt.json and the like)
       with require('fs'), so the context needs a real require. Paths in them are
       relative to the repo root, which is where the runner and npm test both
       run from. */
    require, process, __dirname: path.join(ROOT, 'tests'),
    // js/newrecruit.js persists imported datasheets; harmless to stub out
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  for (const m of modules)
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', m), 'utf8'), ctx, { filename: m });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'tests', body), 'utf8'), ctx, { filename: body });

  // the bodies count failures in `fails`; make that the process's answer
  const fails = vm.runInContext('typeof fails === "number" ? fails : 0', ctx);
  if (fails > 0) process.exitCode = 1;
  return fails;
};
