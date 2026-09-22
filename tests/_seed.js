/* Shared seeding policy for the suites that play games.
 *
 * Deterministic by default so a failure is reproducible and CI does not flake;
 * explorable on demand, because pinning a single seed forever would stop these
 * suites doing the thing they are actually good at. tests/airun.js and
 * tests/actrun.js each failed about one sweep in four before this, and the
 * random walk that caused it is the same random walk that found real bugs.
 *
 * So: fixed base normally, overridable with WH40K_SEED, and `node
 * tools/nightly.js` sweeps random bases and PRINTS the one it used — a nightly
 * failure comes with the seed that reproduces it, which an unseeded run cannot
 * give you.
 */
const FROM_ENV = process.env.WH40K_SEED != null && process.env.WH40K_SEED !== '';
const BASE = FROM_ENV ? (Number(process.env.WH40K_SEED) >>> 0) : 20260806;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = {
  base: BASE,
  fromEnv: FROM_ENV,
  /** A distinct seed per game index. The stride keeps consecutive games from
      sharing a prefix of the stream, which would correlate them. */
  seedFor: (i) => ((BASE + (i >>> 0) * 7919) >>> 0) || 1,
  banner: () => `seed base ${BASE}${FROM_ENV ? ' (WH40K_SEED)' : ' (default)'}`,
  /** A stream for the DRIVER, separate from the Game's own.
      The suites choose armies and deployment spots before a Game exists, so
      they cannot borrow g.rand for that part — they need their own seeded
      stream or the run still will not replay. */
  rng: (i) => {
    let state = ((BASE + (i >>> 0) * 104729) >>> 0) || 1;
    return () => { const r = mulberry32(state)(); state = (state + 0x6D2B79F5) | 0; return r; };
  },
};
