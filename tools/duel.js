#!/usr/bin/env node
/*
 * Two AI policies, same game, seats swapped. Does the heuristic actually win?
 *
 *   node tools/duel.js --games 200
 *   node tools/duel.js --games 200 --heur off      # A/A control: should be ~50%
 *   node tools/duel.js --games 600 --heur pvp --sight models   # under sight between models (06.01)
 *   node tools/duel.js --base ride,stage,ingress --heur deploy,cards   # several at once, on top of a shared base
 *
 * WHY A DUEL AND NOT A WIN RATE AGAINST THE CORPUS. `tools/rank_lists.js`
 * measures lists with the AI held fixed. This measures the AI with the lists
 * held fixed, which is the only way to say whether a change to js/ai.js made it
 * play better rather than differently. AI.playGame already takes
 * `{ sides, other }` so two policies can share one game, including the Fight
 * phase, which 12.04 alternates between them.
 *
 * SEATS SWAP EVERY GAME. Going first is worth about nine points of win rate in
 * this engine (tools/archetype.js prints it), so a policy tested only in seat 0
 * measures the deployment map as much as itself. Every pairing is played twice,
 * once from each side, on the same seed.
 *
 * THE A/A CONTROL IS NOT OPTIONAL. `--heur off` gives both seats the same
 * policy and must come back at 50% within noise. It is the check that the
 * harness itself is not handing one seat an advantage; run it before believing
 * any result the real duel prints.
 */
const { corpus, sample, buildArmies, makeCtx } = require('./lists.js');
const CTX = require('./engine_ctx.js');
const { execFile } = require('child_process');

function args() {
  const a = { games: 100, lists: 8, perFaction: 2, seed: 1, heur: 'missionAware',
              boards: 'published', rounds: 5, workers: 1, shard: null, mode: 'true', sight: 'centre', base: '', rules: '' };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'heur' || k === 'boards' || k === 'shard' || k === 'mode' || k === 'sight' || k === 'base' || k === 'rules') a[k] = v[++i];
    else if (k in a) a[k] = +v[++i];
  }
  return a;
}
const A = args();

/** Wilson score interval — honest at the small n a duel runs at. */
function wilson(k, n, z = 1.96) {
  if (!n) return [0, 100];
  const p = k / n, d = 1 + z * z / n;
  const c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [100 * (c - m) / d, 100 * (c + m) / d];
}

(async () => {
  const pool = corpus();
  if (!pool) { console.error('no data/meta/lists.json — run: python tools/fetch_meta_lists.py'); process.exit(1); }
  const E = makeCtx();
  const { Game, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } = E;
  if (A.sight === 'models') Game.SIGHT = 'models';
  if (A.rules && A.rules !== 'off') Game.ARMY_RULES = A.rules === 'full' ? 'full' : true;
  if (A.slate && A.slate !== 'off') Game.SLATE = A.slate;
  const BOARDS = CTX.boardSet(TERRAIN_LAYOUTS, A.boards);

  const picked = sample(pool, A.lists, A.perFaction);
  const { built } = await buildArmies(E, picked);
  if (built.length < 2) { console.error('not enough lists built'); process.exit(1); }

  const on = A.heur !== 'off';
  if (!A.shard) console.log(`duel: ${on ? A.heur + (A.mode === 'invert' ? ' (INVERTED — a control)' : '')
                                        : 'A/A control (both seats identical)'}`);
  if (!A.shard) {
    console.log(`  ${built.length} lists, ${A.games} games, ` +
                `boards: ${BOARDS.length} (${BOARDS.filter(b => b.published).length} published)` +
                (A.sight === 'models' ? ', sight between models' : ''));
    console.log(`  primaries: real cards for ${built.filter(b => b.disp).length} of ${built.length} lists\n`);
  }

  /* Shard by game index: every game is independent and its seed is derived
     from that index, so a slice plays exactly the games it would have played in
     a single run. Concurrent, not execFileSync in a loop -- see the note in
     tools/rank_lists.js about what that mistake looked like from the outside. */
  if (A.workers > 1 && !A.shard) {
    const outs = await Promise.all(Array.from({ length: A.workers }, (_, k) => new Promise((res, rej) =>
      execFile(process.execPath,
        [__filename, '--shard', (k + 1) + '/' + A.workers, '--games', String(A.games),
         '--lists', String(A.lists), '--perFaction', String(A.perFaction),
         '--seed', String(A.seed), '--heur', String(A.heur), '--boards', String(A.boards),
         '--rounds', String(A.rounds), '--mode', String(A.mode), '--sight', String(A.sight),
         ...(A.base ? ['--base', String(A.base)] : []), ...(A.rules ? ['--rules', String(A.rules)] : []), ...(A.slate ? ['--slate', String(A.slate)] : [])],
        { cwd: CTX.ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
        (e, out) => e ? rej(e) : res(out)))));
    const tot = outs.map(o => JSON.parse(o)).reduce((a, b) => ({
      win: a.win + b.win, loss: a.loss + b.loss, draw: a.draw + b.draw,
      err: a.err + b.err, noCard: a.noCard + b.noCard,
      dVP: a.dVP.concat(b.dVP), dPrim: a.dPrim.concat(b.dPrim) }),
      { win: 0, loss: 0, draw: 0, err: 0, noCard: 0, dVP: [], dPrim: [] });
    return report(tot);
  }

  let win = 0, loss = 0, draw = 0, err = 0, noCard = 0;
  /* WIN/LOSS THROWS AWAY MOST OF EACH GAME. A 400-game duel resolves a win-rate
     difference of about five points and no less, so a heuristic worth two is
     invisible to it. The VP differential uses the whole scoreline and is paired
     -- both policies played the same game -- so it separates far smaller
     effects. Primary VP is reported on its own because that is what a
     mission-aware policy is actually trying to move. */
  const dVP = [], dPrim = [];
  const [sIdx, sTot] = A.shard ? A.shard.split('/').map(Number) : [1, 1];
  for (let i = 0; i < A.games; i++) {
    if (sTot > 1 && i % sTot !== sIdx - 1) continue;
    /* The pairing walks the list so every army is seen; the seat the heuristic
       sits in alternates independently, so neither is confounded with the other. */
    const a = built[i % built.length];
    const b = built[(i + 1 + (i % (built.length - 1))) % built.length];
    if (a === b) continue;
    const heurSeat = i % 2;
    const A0 = heurSeat === 0 ? a : b, B0 = heurSeat === 0 ? b : a;
    const pp = CTX.primaryPair(E, A0.disp, B0.disp);
    if (!pp[0]) noCard++;
    try {
      const g = new Game({
        size: 2000, rounds: A.rounds, seed: (A.seed + i * 7919) >>> 0,
        missionId: MISSIONS[i % MISSIONS.length].id,
        deployId: DEPLOYMENTS[i % DEPLOYMENTS.length].id,
        layoutId: BOARDS[i % BOARDS.length].id,
        armies: [JSON.parse(JSON.stringify(A0.army)), JSON.parse(JSON.stringify(B0.army))],
        primary: pp,
      });
      /* The toggle is per SEAT, and it is set before deployment because
         deployAll scores ground with objWeight too — a policy that only
         switches on after deployment is a different policy. */
      const ON = A.mode === 'invert' ? 'invert' : true;
      /* --heur takes one switch or several (a,b,c): the seat under test has all of them.
         --base names switches BOTH seats have, so a new behaviour can be tried on top of the
         ones already accepted: --base ride,stage,ingress --heur deploy. */
      for (const h of String(A.base || '').split(',').filter(Boolean)) AI.CFG[h] = true;
      for (const h of (A.heur === 'off' ? [] : String(A.heur).split(',').filter(Boolean)))
        AI.CFG[h] = heurSeat === 0 ? [ON, false] : [false, ON];
      AI.deployAll(g);
      AI.playGame(g, { sides: [0, 1] });
      if (!g.gameOver) { err++; continue; }
      const vpH = g.vp[heurSeat], vpO = g.vp[1 - heurSeat];
      if (vpH > vpO) win++; else if (vpO > vpH) loss++; else draw++;
      dVP.push(vpH - vpO);
      const prim = k => ((g.primaryLog && g.primaryLog[k]) || [])
        .reduce((t, e) => t + (e.vp || 0), 0);
      dPrim.push(prim(heurSeat) - prim(1 - heurSeat));
    } catch (e) { err++; }
  }
  for (const h of String(A.heur + ',' + (A.base || '')).split(',').filter(x => x && x !== 'off')) AI.CFG[h] = false;

  if (A.shard) { process.stdout.write(JSON.stringify({ win, loss, draw, err, noCard, dVP, dPrim })); return; }
  report({ win, loss, draw, err, noCard, dVP, dPrim });

  function report(r) {
    const dec = r.win + r.loss;
    const [lo, hi] = wilson(r.win, dec);
    console.log(`  heuristic ${r.win}W ${r.loss}L ${r.draw}D` + (r.err ? ` (${r.err} unfinished)` : ''));
    console.log(`  win rate over decisive games: ${dec ? (100 * r.win / dec).toFixed(1) : '—'}%` +
                `   95% CI [${lo.toFixed(1)}, ${hi.toFixed(1)}]`);
    if (r.noCard) console.log(`  ${r.noCard} games had no card for one side and fell back to the shared mission`);
    for (const [label, xs] of [['total VP', r.dVP || []], ['primary VP', r.dPrim || []]]) {
      if (!xs.length) continue;
      const n = xs.length, mean = xs.reduce((a, b) => a + b, 0) / n;
      const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, n - 1));
      const se = sd / Math.sqrt(n);
      console.log(`  ${label} differential: ${mean >= 0 ? '+' : ''}${mean.toFixed(2)} ` +
                  `per game   95% CI [${(mean - 1.96 * se).toFixed(2)}, ${(mean + 1.96 * se).toFixed(2)}]`);
    }
    console.log(lo > 50 ? '\n  -> the heuristic is better.'
              : hi < 50 ? '\n  -> the heuristic is WORSE.'
              : '\n  -> not separated from the baseline. More games, or the heuristic does nothing.');
  }
})();
