#!/usr/bin/env node
/*
 * Rank cached tournament lists against each other, with uncertainty.
 *
 *   node tools/rank_lists.js --lists 16 --games 6 --workers 4
 *   node tools/rank_lists.js --shard 2/4 ...      one slice, prints JSON
 *   --anon            print "Player 01" instead of the corpus's real names
 *   --dump FILE       write the per-pairing results and fitted strengths as JSON,
 *                     so a re-analysis does not need a re-run
 *
 * WHY THIS REPLACES tools/archetype.js AS THE BALANCE METRIC.
 *
 * archetype.js samples ONE list per faction -- whichever corpus.find returns
 * first -- and reports the melee-vs-shooting split of those six. Three separate
 * engine changes were built to explain the 73% it reported and none of them
 * moved it, because the number was never measuring archetype: within-archetype
 * matchups came out MORE lopsided than cross-archetype ones (77.8% vs 70.4%),
 * which no archetype effect can produce. See docs/GLIDEPATH.md 3F.
 *
 * So this does two things instead:
 *
 *   A. SAMPLES PROPERLY. Several lists per faction, chosen by record, reported
 *      with the sample so the reader can see what was actually compared.
 *   B. RANKS LISTS, not archetypes. A Bradley-Terry fit over every pairing,
 *      with bootstrap confidence intervals, because "is my list any good" is
 *      the question this project actually asks and a transitive strength
 *      ordering was the only real signal in the old data.
 *
 * The archetype split is still reported -- but as a DERIVED statistic with a
 * confidence interval next to the within-archetype control, so it can be read
 * for what it is rather than as a headline.
 *
 * AND IT IS REPORTED TWICE, on purpose. The game-level interval it printed until
 * 2026-09-18 treats games as independent when archetype is assigned once per
 * LIST, so it describes a sample of ~470 games when the design supplies ~7 lists
 * per arm. `archetypeClusterCI` below resamples lists instead. Read that one.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const { execFile } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const CTX = require('./engine_ctx.js');

function args() {
  const a = { lists: 12, games: 6, workers: 1, seed: 1, shard: null, perFaction: 2,
              boards: 'published', primaries: 'card', dump: null, anon: false };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'shard') a.shard = v[++i];
    else if (k === 'anon') a.anon = true;                          // a flag, no value
    else if (k === 'boards' || k === 'primaries' || k === 'dump') a[k] = v[++i];   // names, not numbers
    else if (k in a) a[k] = +v[++i];
  }
  return a;
}
const A = args();

/* The cached corpus is real tournament data and every entry carries a real
   person's name. --anon prints a role label instead, so a run can be quoted in a
   document without republishing them. The faction is kept; it is not personal. */
const label = (b, i) => A.anon ? `Player ${String(i + 1).padStart(2, '0')}` : b.entry.player;


/* The corpus loader lives in tools/lists.js, so tools/duel.js plays the same
   armies through the same build-or-reject rules rather than a second copy. */
const { corpus, sample, buildArmies, makeCtx, archetypeOf } = require('./lists.js');

/* --boards published|builtin|all. See tools/engine_ctx.js: until 2026-09-10 the
   node side could not see the published cards at all, so every number this tool
   has ever printed was measured on the eight invented layouts in data.js. */
const boardsFor = E =>
  require('./engine_ctx.js').boardSet(E.TERRAIN_LAYOUTS, A.boards);

/* C8 — how many of the sampled lists declare a Force Disposition, and so can be
   dealt the primary card they would actually play. The rest fall back to the
   single shared mission, as js/ui.js does when either army lacks one. */
function primaryLine(built) {
  const n = built.filter(b => b.disp).length;
  return A.primaries === 'card'
    ? `primaries: real cards for ${n} of ${built.length} lists ` +
      `(the rest fall back to the shared mission)`
    : 'primaries: shared mission only (--primaries card deals the real cards)';
}

/** One pairing, seats swapped every other game. Returns wins for a, b, draws. */
function playPair(E, a, b, games, seed0) {
  const { Game, MISSIONS, DEPLOYMENTS, AI } = E;
  const BOARDS = boardsFor(E);

  let wa = 0, wb = 0, dr = 0;
  for (let i = 0; i < games; i++) {
    const swap = i % 2 === 1;
    const A0 = swap ? b : a, B0 = swap ? a : b;
    try {
      const g = new Game({
        size: 2000, rounds: 5, seed: (seed0 + i * 7919) >>> 0,
        missionId: MISSIONS[i % MISSIONS.length].id,
        deployId: DEPLOYMENTS[i % DEPLOYMENTS.length].id,
        layoutId: BOARDS[i % BOARDS.length].id,
        armies: [JSON.parse(JSON.stringify(A0.army)), JSON.parse(JSON.stringify(B0.army))],
        /* C8 -- each player's OWN primary, from the ordered pair of Force
           Dispositions, exactly as js/ui.js deals them. Batch games ran
           [null, null] until 2026-09-11 and scored the single shared mission
           instead of the cards the two armies were actually dealt. */
        primary: A.primaries === 'card' ? CTX.primaryPair(E, A0.disp, B0.disp) : [null, null],
      });
      AI.deployAll(g); AI.playGame(g, { sides: [0, 1] });
      if (!g.gameOver) continue;
      const vpA = swap ? g.vp[1] : g.vp[0], vpB = swap ? g.vp[0] : g.vp[1];
      if (vpA > vpB) wa++; else if (vpB > vpA) wb++; else dr++;
    } catch (e) { /* a game that throws is not a result */ }
  }
  return { wa, wb, dr };
}

/* -------------------------------------------------------- Bradley-Terry */
/**
 * Strengths from pairwise wins, by the standard MM iteration:
 *     p_i <- W_i / sum_j n_ij / (p_i + p_j)
 * Draws count as half a win to each side. Normalised to a geometric mean of 1,
 * so the numbers are ratios: 2.0 beats 1.0 two times in three.
 */
function bradleyTerry(n, results, prior = 2) {
  const W = new Array(n).fill(0), N = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const r of results) {
    W[r.i] += r.wa + r.dr / 2; W[r.j] += r.wb + r.dr / 2;
    const t = r.wa + r.wb + r.dr;
    N[r.i][r.j] += t; N[r.j][r.i] += t;
  }
  let p = new Array(n).fill(1);
  for (let it = 0; it < 500; it++) {
    const q = p.slice();
    for (let i = 0; i < n; i++) {
      /* `prior` games, half of them won, against a virtual opponent of strength
         1. Without it the fit is unbounded: a list that wins every game against
         some opponent has an infinite maximum-likelihood strength, and one that
         loses every game has zero. At two games a pairing that happens
         constantly, and the first run came out 5268.4 down to 0.000, which is
         not a ranking. The prior costs a little shrinkage toward the middle and
         makes every estimate finite. */
      let denom = prior / (p[i] + 1);
      for (let j = 0; j < n; j++) if (j !== i && N[i][j]) denom += N[i][j] / (p[i] + p[j]);
      q[i] = Math.max(1e-9, (W[i] + prior / 2) / denom);
    }
    // geometric-mean normalisation keeps the scale from drifting
    const gm = Math.exp(q.reduce((s, v) => s + Math.log(v), 0) / n);
    p = q.map(v => v / gm);
  }
  return p;
}

function bootstrapCI(n, results, reps, rand) {
  const draws = [];
  for (let r = 0; r < reps; r++) {
    const res = results.map(x => x);            // resample pairings with replacement
    const boot = [];
    for (let k = 0; k < res.length; k++) boot.push(res[Math.floor(rand() * res.length)]);
    draws.push(bradleyTerry(n, boot));
  }
  return (i) => {
    const col = draws.map(d => d[i]).sort((a, b) => a - b);
    return [col[Math.floor(col.length * 0.025)], col[Math.floor(col.length * 0.975)]];
  };
}

/**
 * The archetype split, with LISTS as the unit of analysis.
 *
 * WHY THIS EXISTS. The interval printed below the ranking is a Wald interval on
 * GAMES, and it is wrong for this design. Archetype is not assigned per game --
 * it is one tag per LIST, assigned once, and every game a list plays carries
 * that list's strength with it. With ~7 lists per arm and a strength spread of
 * one to two orders of magnitude between them, games within a list are strongly
 * correlated and the effective sample size is closer to the number of lists than
 * to the number of games. A game-level interval therefore reports a precision
 * the design cannot supply, and "the interval excludes 50%" is not a finding.
 *
 * So: resample LISTS with replacement, stratified by arm so the arm sizes stay
 * as the design fixed them, rebuild the cross-archetype win rate from the
 * pairings the resampled lists actually played, and take percentiles. A list
 * drawn twice contributes its games twice, which is the point -- that is the
 * variance the game-level interval throws away.
 */
function archetypeClusterCI(built, results, reps, rand) {
  const key = (i, j) => (i < j ? `${i},${j}` : `${j},${i}`);
  const cell = new Map();                      // pairing -> {mw, dec} melee wins / decided
  for (const r of results) {
    const ai = built[r.i].arch, aj = built[r.j].arch;
    if (ai === aj) continue;
    const dec = r.wa + r.wb;
    if (!dec) continue;
    cell.set(key(r.i, r.j), { mw: (ai === 'melee') ? r.wa : r.wb, dec });
  }
  const mel = built.map((b, i) => [b, i]).filter(([b]) => b.arch === 'melee').map(([, i]) => i);
  const sho = built.map((b, i) => [b, i]).filter(([b]) => b.arch !== 'melee').map(([, i]) => i);
  if (!mel.length || !sho.length || !cell.size) return null;

  const draws = [];
  for (let b = 0; b < reps; b++) {
    const M = mel.map(() => mel[Math.floor(rand() * mel.length)]);
    const S = sho.map(() => sho[Math.floor(rand() * sho.length)]);
    let w = 0, n = 0;
    for (const i of M) for (const j of S) {
      const c = cell.get(key(i, j));
      if (c) { w += c.mw; n += c.dec; }
    }
    if (n) draws.push(100 * w / n);
  }
  if (draws.length < 20) return null;
  draws.sort((a, b) => a - b);
  const q = (f) => draws[Math.min(draws.length - 1, Math.floor(draws.length * f))];
  return { lo: q(0.025), hi: q(0.975), reps: draws.length,
           lists: { melee: mel.length, shooting: sho.length } };
}

const mulberry32 = (a) => () => {
  a |= 0; a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/* ------------------------------------------------------------------ main */
(async () => {
  const pool = corpus();
  if (!pool) {
    console.error('no data/meta/lists.json — run: python tools/fetch_meta_lists.py');
    process.exit(1);
  }
  const E = makeCtx();
  const picked = sample(pool, A.lists, A.perFaction);
  const { built, rejected } = await buildArmies(E, picked);

  const pairs = [];
  for (let i = 0; i < built.length; i++)
    for (let j = i + 1; j < built.length; j++) pairs.push([i, j]);

  /* --- shard mode: play a slice and print JSON for the parent to collect --- */
  if (A.shard) {
    const [idx, total] = A.shard.split('/').map(Number);
    const mine = pairs.filter((_, k) => k % total === (idx - 1));
    const out = mine.map(([i, j]) => Object.assign({ i, j },
      playPair(E, built[i], built[j], A.games, (A.seed + i * 131 + j * 17) >>> 0)));
    process.stdout.write(JSON.stringify(out));
    return;
  }

  console.log(`sampled ${built.length} lists (${pairs.length} pairings x ${A.games} games ` +
              `= ${pairs.length * A.games} games)\n`);
  built.forEach((b, i) =>
    console.log(`  ${(b.entry.record || []).join('-').padEnd(6)} ${b.arch.padEnd(8)} ` +
                `${String(b.entry.faction).padEnd(24)} ${label(b, i)}`));

  let results = [];
  if (A.workers > 1) {
    console.log('  ' + require('./engine_ctx.js').boardLine(boardsFor(E)));
    console.log('  ' + primaryLine(built));
    console.log(`\nplaying across ${A.workers} workers...`);
    /* CONCURRENTLY. This was execFileSync in a loop, which blocks -- so
       `--workers 6` spawned six children and waited for each in turn, taking
       exactly as long as `--workers 1` while looking like parallelism in the
       output. A 468-game run goes from ~78 minutes to ~13.

       --boards rides along. A worker that does not get it plays a different
       set of boards than the run asked for, and the parent reports the total
       as though it had -- the same silent substitution this option exists to
       make visible. */
    const outs = await Promise.all(Array.from({ length: A.workers }, (_, k) => {
      const s = k + 1;
      return new Promise((resolve, reject) => {
        execFile(process.execPath,
          [__filename, '--shard', `${s}/${A.workers}`, '--lists', String(A.lists),
           '--games', String(A.games), '--seed', String(A.seed),
           '--perFaction', String(A.perFaction), '--boards', String(A.boards),
           '--primaries', String(A.primaries)],
          { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
          (err, stdout) => err ? reject(err) : resolve(stdout));
      });
    }));
    results = outs.flatMap(o => JSON.parse(o));
  } else {
    console.log('  ' + require('./engine_ctx.js').boardLine(boardsFor(E)));
    console.log('  ' + primaryLine(built));
    console.log('\nplaying...');
    for (const [i, j] of pairs)
      results.push(Object.assign({ i, j },
        playPair(E, built[i], built[j], A.games, (A.seed + i * 131 + j * 17) >>> 0)));
  }

  const p = bradleyTerry(built.length, results);
  const ci = bootstrapCI(built.length, results, 200, mulberry32(A.seed || 1));
  const order = built.map((b, i) => ({ b, i, p: p[i] })).sort((x, y) => y.p - x.p);

  console.log('\n== ranking (Bradley-Terry strength, 95% CI from 200 bootstrap resamples) ==');
  console.log('  rank  strength  95% CI            arch      list');
  order.forEach((o, r) => {
    const [lo, hi] = ci(o.i);
    console.log(`  ${String(r + 1).padStart(4)}  ${o.p.toFixed(3).padStart(8)}  ` +
                `[${lo.toFixed(2)}, ${hi.toFixed(2)}]`.padEnd(18) +
                `${o.b.arch.padEnd(9)} ${label(o.b, o.i)} (${o.b.entry.faction})`);
  });

  /* The spread, reported as something other than max/min. A ratio between the
     extremes of 13 noisy estimates is a SELECTION statistic: it is the largest
     over the smallest of a set of numbers that each carry an interval spanning
     a factor of three or more, so it grows with the number of lists sampled
     whether or not the underlying spread does. The SD of log-strength uses every
     list, and the top-3/bottom-3 separation averages away the single extreme. */
  const logs = p.map(Math.log);
  const mu = logs.reduce((a, b) => a + b, 0) / logs.length;
  const sd = Math.sqrt(logs.reduce((a, b) => a + (b - mu) ** 2, 0) / (logs.length - 1));
  const srt = p.slice().sort((a, b) => b - a);
  const gmean = (arr) => Math.exp(arr.reduce((a, b) => a + Math.log(b), 0) / arr.length);
  const sep = gmean(srt.slice(0, 3)) / gmean(srt.slice(-3));
  console.log(`\n  spread: SD of log-strength ${sd.toFixed(2)} ` +
              `(a 1-SD gap is a ${Math.exp(sd).toFixed(1)}x strength ratio); ` +
              `top-3 vs bottom-3 ${sep.toFixed(0)}x`);
  console.log(`  max/min is ${(srt[0] / srt[srt.length - 1]).toFixed(0)}x and is not reported as` +
              ` the spread: it is\n  the extremes of ${p.length} noisy estimates. Read the order.`);

  /* The archetype question, as a derived statistic with its control beside it. */
  const bucket = (pred) => {
    let w = 0, n = 0;
    const margins = [];
    for (const r of results) {
      const ai = built[r.i].arch, aj = built[r.j].arch;
      if (!pred(ai, aj)) continue;
      const dec = r.wa + r.wb;
      if (!dec) continue;
      n += dec;
      w += (ai === 'melee') ? r.wa : r.wb;               // wins for the melee side
      margins.push(Math.abs(r.wa - r.wb) / dec);         // how lopsided the pairing was
    }
    const mean = margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : NaN;
    return { w, n, lopsided: mean, pairs: margins.length };
  };
  const cross = bucket((a, b) => a !== b);
  const within = bucket((a, b) => a === b);
  const pct = (w, n) => n ? (100 * w / n) : NaN;
  const se = (w, n) => n ? 100 * Math.sqrt((w / n) * (1 - w / n) / n) : NaN;

  const lo = pct(cross.w, cross.n) - 1.96 * se(cross.w, cross.n);
  const hi = pct(cross.w, cross.n) + 1.96 * se(cross.w, cross.n);
  console.log('\n== the archetype question, with its control ==');
  console.log(`  cross-archetype  melee won ${cross.w}/${cross.n} = ` +
              `${pct(cross.w, cross.n).toFixed(1)}%   95% CI [${lo.toFixed(1)}, ${hi.toFixed(1)}]`);
  /* The control, reported as the SAME statistic. Measuring the two buckets
     different ways is exactly what let a list-selection effect read as an
     archetype effect: within-archetype matchups turned out MORE lopsided than
     cross-archetype ones, which no archetype effect can produce, and nobody
     compared them because one was a win rate and the other was a game count. */
  console.log('\n  how lopsided are the pairings, either way? (0% = even, 100% = whitewash)');
  console.log(`    cross-archetype   ${(100 * cross.lopsided).toFixed(1)}%  over ${cross.pairs} pairings`);
  console.log(`    within-archetype  ${(100 * within.lopsided).toFixed(1)}%  over ${within.pairs} pairings`);
  console.log(within.lopsided >= cross.lopsided
    ? '    -> within >= cross: lists differ more than archetypes do, so the archetype\n' +
      '       label is not what is being measured. Read the ranking, not the split.'
    : '    -> cross > within: consistent with a real archetype effect. Check it against\n' +
      '       the ranking anyway, since a strength ordering can mimic one.');
  console.log(lo <= 50 && hi >= 50
    ? '\n  Game-level reading: the interval includes 50%. Not a verdict either way — see below.'
    : `\n  Game-level reading: the interval excludes 50% (${lo.toFixed(1)}–${hi.toFixed(1)}%).` +
      ' Not a verdict — see below.');

  /* The interval that answers the question the design can answer. */
  const cc = archetypeClusterCI(built, results, 2000, mulberry32((A.seed || 1) + 7));
  console.log('\n  ---- and the same number with LISTS as the unit of analysis ----');
  if (!cc) {
    console.log('  not computable: one arm is empty, or no cross-archetype pairing was decided.');
  } else {
    console.log(`  cluster bootstrap over lists (${cc.lists.melee} melee, ${cc.lists.shooting} ` +
                `shooting, ${cc.reps} resamples)`);
    console.log(`    melee win rate ${pct(cross.w, cross.n).toFixed(1)}%   ` +
                `95% CI [${cc.lo.toFixed(1)}, ${cc.hi.toFixed(1)}]`);
    console.log('  Archetype is one tag per LIST, so lists are the independent units, not games.');
    console.log(cc.lo <= 50 && cc.hi >= 50
      ? '  This interval includes 50%: with this many lists, NO archetype effect is established\n' +
        '  in either direction. The game-level interval above is overconfident by construction.'
      : '  This interval also excludes 50%, which is the only version of that claim worth making.');
  }

  if (A.dump) {
    /* Everything the intervals above were computed from, so a re-analysis does
       not need a re-run. No player names: the corpus is real people. */
    fs.writeFileSync(A.dump, JSON.stringify({
      generated: new Date().toISOString(),
      args: { lists: A.lists, games: A.games, seed: A.seed, perFaction: A.perFaction,
              boards: A.boards, primaries: A.primaries },
      lists: built.map((b, i) => ({ i, arch: b.arch, faction: b.entry.faction,
                                    record: b.entry.record || null, strength: p[i] })),
      pairings: results.map(r => ({ i: r.i, j: r.j, wa: r.wa, wb: r.wb, dr: r.dr })),
    }, null, 1));
    console.log(`\n  wrote ${A.dump}`);
  }
})();
