
/* The AI opponent (js/ai.js).
 *
 * Two things are being checked, and only the second one really matters.
 *
 *   1. It plays LEGALLY. Every action goes through the engine's own API, so a
 *      bug here shows up as an exception or a stuck game, not as cheating.
 *   2. It BEATS RANDOM, by a margin wide enough not to be noise. That is the
 *      whole point of the file: until an opponent plays to the mission,
 *      tools/simulate.js is measuring nothing.
 */
const fs = require('fs'), vm = require('vm');
const SEED = require('./_seed.js');
/* The driver's OWN sampling -- which army to build, where to deploy, which
   target to shoot -- is part of what makes a run turn out the way it does.
   Seeding the Game alone left this suite non-reproducible, so the driver draws
   from the same stream: RND is pointed at the current game's generator. */
let RND = Math.random;
const useRng = (i) => { RND = SEED.rng(i); };
const ROOT = require('path').resolve(__dirname, '..');

const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

/* ---------------------------------------------------------------- setup */
const FACS = Object.keys(FACTIONS);
function army(f, pts) {
  const pool = FACTIONS[f], u = []; let t = 0;
  while (t < pts && u.length < 12) {
    const x = pool[Math.floor(RND() * pool.length)];
    if (t + x.pts > pts) break;
    u.push({ defId: x.id, name: x.name + ' ' + (u.length + 1) }); t += x.pts;
  }
  if (!u.length) u.push({ defId: pool[0].id, name: pool[0].name });
  return { name: f, faction: f, units: u };
}

function makeGame(seed, fa, fb) {
  useRng(seed);
  return new Game({
    size: 2000, rounds: 5, seed: SEED.seedFor(seed),
    missionId: MISSIONS[seed % MISSIONS.length].id,
    deployId: DEPLOYMENTS[seed % DEPLOYMENTS.length].id,
    layoutId: TERRAIN_LAYOUTS[seed % TERRAIN_LAYOUTS.length].id,
    armies: [army(fa, 1500), army(fb, 1500)]
  });
}

/* the same random policy tools/simulate.js used for both sides */
function randomPolicy(g, sides) {
  const p = g.activePlayer;
  if (g.phase === 'fight') {
    g.units.filter(u => !u.dead && sides.includes(u.owner) && g.canFight(u)).forEach(u => {
      const foes = g.engagedWith(u); if (!foes.length) { u.fought = true; return; }
      const melee = u.def.weapons.filter(w => w.type === 'M');
      if (!melee.length) { u.fought = true; return; }
      g.resolveAttacks(u, foes[Math.floor(RND() * foes.length)], melee, true);
      u.fought = true;
    });
    return;
  }
  if (!sides.includes(p)) return;
  const mine = g.live(p);
  if (g.phase === 'movement') mine.forEach(u => {
    if (u.moveMode) return;
    const mode = g.isEngaged(u) ? (RND() < .5 ? 'fallback' : 'stationary')
                                : ['normal', 'advance', 'stationary'][Math.floor(RND() * 3)];
    if (mode === 'stationary') { g.remainStationary(u); return; }
    for (let t = 0; t < 25; t++) {
      const a = RND() * Math.PI * 2, r = RND() * u.def.m;
      if (!g.tryMove(u, u.x + Math.cos(a) * r, u.y + Math.sin(a) * r, mode)) return;
    }
    g.remainStationary(u);
  });
  else if (g.phase === 'shooting') mine.forEach(u => {
    if (!g.canShoot(u)) return;
    const weps = u.def.weapons.filter(w => w.type === 'R' && g.weaponUsable(u, w));
    const t = new Set(); weps.forEach(w => g.validTargets(u, w).forEach(x => t.add(x)));
    const arr = [...t]; if (!arr.length) return;
    const tgt = arr[Math.floor(RND() * arr.length)];
    const use = weps.filter(w => g.validTargets(u, w).includes(tgt));
    if (use.length) { g.resolveAttacks(u, tgt, use, false); u.shot = true; }
  });
  else if (g.phase === 'charge') mine.forEach(u => {
    if (!g.canCharge(u)) return;
    const tg = g.chargeTargets(u);
    if (tg.length) g.declareCharge(u, [tg[Math.floor(RND() * tg.length)]]);
  });
}

function randomDeploy(g) {
  let guard = 0;
  while (!g.allDeployed() && guard++ < 3000) {
    const p = g.nextDeployer();
    const u = g.units.find(x => x.owner === p && !x.deployed && !x.merged);
    if (!u) break;
    let done = false;
    for (let i = 0; i < 300 && !done; i++) {
      const z = g.zones[p], xs = z.map(q => q.x), ys = z.map(q => q.y);
      const x = Math.min(...xs) + RND() * (Math.max(...xs) - Math.min(...xs));
      const y = Math.min(...ys) + RND() * (Math.max(...ys) - Math.min(...ys));
      if (!g.inZone(x, y, p)) continue;
      if (!g.deployUnit(u, x, y)) done = true;
    }
    if (!done) { u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 3 : g.h - 3; g.deployTurn = 1 - g.deployTurn; }
  }
}

/* ------------------------------------------------------ damage estimate */
console.log('== the damage model is sane ==');
{
  const g = makeGame(0, FACS[0], FACS[1]);
  randomDeploy(g);
  const a = g.live(0)[0], b = g.live(1)[0];
  const rw = a.def.weapons.filter(w => w.type === 'R');
  const d = AI.damage(g, a, b, rw, false);
  ok(d >= 0 && isFinite(d), 'expected damage is a finite non-negative number', d.toFixed(2));
  ok(AI.avgDice('D6') === 3.5, 'avgDice D6 = 3.5', AI.avgDice('D6'));
  ok(AI.avgDice('2D3+1') === 5, 'avgDice 2D3+1 = 5', AI.avgDice('2D3+1'));
  ok(AI.avgDice('3') === 3, 'avgDice of a flat value', AI.avgDice('3'));
  ok(AI.woundOn(8, 4) === 2 && AI.woundOn(5, 4) === 3 && AI.woundOn(4, 4) === 4
     && AI.woundOn(3, 4) === 5 && AI.woundOn(2, 4) === 6, 'the wound table matches the engine');
  ok(AI.threat(g, a) > 0, 'a unit with weapons has non-zero threat', AI.threat(g, a).toFixed(1));
}

/* ------------------------------------------------------------- legality */
console.log('\n== it plays legally, and games finish ==');
{
  let errs = [], finished = 0, stuck = 0;
  for (let i = 0; i < 12; i++) {
    const g = makeGame(i, FACS[i % FACS.length], FACS[(i + 3) % FACS.length]);
    try {
      AI.deployAll(g);
      AI.playGame(g, { sides: [0, 1] });
      if (g.gameOver) finished++; else stuck++;
    } catch (e) { errs.push(e.message + ' | ' + String(e.stack).split('\n')[1]); }
  }
  ok(errs.length === 0, '12 AI-vs-AI games ran without an exception',
     errs.length ? errs[0] : '0 errors');
  ok(stuck === 0, 'every game reached its end', `${finished} finished, ${stuck} stuck`);
}

console.log('\n== AI deployment is legal ==');
{
  const g = makeGame(5, FACS[1], FACS[2]);
  const all = AI.deployAll(g);
  ok(all, 'every unit was deployed');
  // a unit that made a Scout move (24.32) is outside its zone on purpose
  const bad = g.units.filter(u => !u.merged && !u.scouted && !g.inZone(u.x, u.y, u.owner));
  ok(bad.length === 0, 'nothing was deployed outside its own zone', bad.length + ' outside');
  const overlap = g.units.filter(u => !u.merged && g.canStandAt(u, u.x, u.y));
  ok(overlap.length === 0, 'every deployed position is one the unit may legally stand in',
     overlap.length + ' illegal');
}

/* --------------------------------------------------------- does it play */
console.log('\n== it actually plays to the mission ==');
{
  // The clearest single signal that this is not random: an AI army should end
  // the game holding more objectives than a random one.
  let aiObj = 0, rndObj = 0, n = 0;
  for (let i = 0; i < 10; i++) {
    const g = makeGame(i + 20, FACS[0], FACS[1]);
    // reserve only for the side the AI actually plays — randomPolicy has no
    // ingress, so anything held back for it is culled unarrived (20.04)
    AI.deployAll(g, [0]);
    AI.playGame(g, { sides: [0], other: randomPolicy });
    if (!g.gameOver) continue;
    n++;
    aiObj += g.objectives.filter(o => o.held === 0).length;
    rndObj += g.objectives.filter(o => o.held === 1).length;
  }
  ok(n > 0, 'games completed for the objective check', n);
  ok(aiObj > rndObj, 'the AI ends games holding more objectives than random',
     `${(aiObj / Math.max(1, n)).toFixed(2)} vs ${(rndObj / Math.max(1, n)).toFixed(2)} per game`);
}

/* ------------------------------------------------------- the real check */
console.log('\n== AI vs random, both seats ==');
{
  const N = 30;
  let aiWins = 0, rndWins = 0, draws = 0, played = 0, vpAI = 0, vpRnd = 0;
  const errs = [];
  for (let i = 0; i < N; i++) {
    // alternate seats so a first-turn or deployment-zone edge cannot explain it
    const aiSeat = i % 2;
    const g = makeGame(i, FACS[i % FACS.length], FACS[(i + 2) % FACS.length]);
    try {
      AI.deployAll(g, [aiSeat]);
      AI.playGame(g, { sides: [aiSeat], other: randomPolicy });
    } catch (e) { errs.push(e.message); continue; }
    if (!g.gameOver) continue;
    played++;
    const mine = g.vp[aiSeat], theirs = g.vp[1 - aiSeat];
    vpAI += mine; vpRnd += theirs;
    if (mine > theirs) aiWins++; else if (theirs > mine) rndWins++; else draws++;
  }
  const rate = aiWins / Math.max(1, played);
  console.log(`      ${played} games: AI ${aiWins}, random ${rndWins}, ${draws} draws`);
  console.log(`      mean VP: AI ${(vpAI / Math.max(1, played)).toFixed(1)}, `
            + `random ${(vpRnd / Math.max(1, played)).toFixed(1)}`);
  ok(errs.length === 0, 'no exceptions across the matchup', errs.length ? errs[0] : '0');
  ok(played >= N * 0.9, 'nearly every game completed', `${played}/${N}`);
  ok(vpAI > vpRnd, 'the AI scores more VP than random', `${vpAI} vs ${vpRnd}`);
  // 30 games is a small sample, so the bar is set where random play cannot
  // plausibly reach it rather than at some tighter number.
  ok(rate >= 0.70, 'the AI wins at least 70% against random', (rate * 100).toFixed(0) + '%');
}

/* ------------------------------------------------- is the harness fair? */
console.log('\n== mirror match: the same list on both sides ==');
{
  /* This is the one validation available without external ground truth. If an
     army playing itself does not come out near even, the simulator has a
     systematic bias -- a deployment zone, a first-turn edge, a scoring order --
     and every win rate it reports inherits that bias. It is a bug detector for
     the measurement apparatus, not for the AI's judgement. */
  /* 72, not 24. The threshold below is right and the sample was too small to
     test it: on 2026-09-11, when js/ai.js started spending CP by default, this
     came in at 27% and failed. Measured over 96 games the skew is 20.4% with
     stratagems on and 14.4% with them off — under the threshold either way, so
     the failure was variance, but the INCREASE is real and worth knowing:
     stratagems amplify the first-turn advantage (first-turn win rate 61% -> 64%
     over the same 96 games), because more resources to spend compounds a tempo
     lead. Raising N was the fix rather than relaxing the threshold; a tolerance
     loosened until it passes is a tolerance that tests nothing. */
  const N = 72;
  let p0 = 0, p1 = 0, draws = 0, played = 0;
  let firstWon = 0, firstCounted = 0;
  let vp0 = 0, vp1 = 0, turnSkew = 0;
  const bySeat = [{ w: 0, n: 0 }, { w: 0, n: 0 }];
  for (let i = 0; i < N; i++) {
    const f = FACS[i % FACS.length];
    const a = army(f, 1500);
    useRng(1000 + i);
    const g = new Game({
      size: 2000, rounds: 5, seed: SEED.seedFor(1000 + i),
      missionId: MISSIONS[i % MISSIONS.length].id,
      deployId: DEPLOYMENTS[i % DEPLOYMENTS.length].id,
      layoutId: TERRAIN_LAYOUTS[i % TERRAIN_LAYOUTS.length].id,
      // deep copy so the two sides are the same list, not the same objects
      armies: [JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(a))]
    });
    // Count turns per player. The hook must go on BEFORE deployment finishes:
    // completing deployment calls beginBattle(), which starts the first player's
    // first turn, so installing it afterwards silently loses one turn every game.
    const turns = [0, 0];
    const origStart = g.startTurn.bind(g);
    g.startTurn = () => { turns[g.activePlayer]++; return origStart(); };

    AI.deployAll(g);
    AI.playGame(g, { sides: [0, 1] });
    if (!g.gameOver) continue;
    if (turns[0] !== turns[1]) turnSkew++;
    played++;
    vp0 += g.vp[0]; vp1 += g.vp[1];
    if (g.vp[0] > g.vp[1]) p0++;
    else if (g.vp[1] > g.vp[0]) p1++;
    else { draws++; }
    if (g.firstPlayer != null && g.vp[0] !== g.vp[1]) {
      const winner = g.vp[0] > g.vp[1] ? 0 : 1;
      firstCounted++;
      if (winner === g.firstPlayer) firstWon++;
      // Raw P0-vs-P1 is confounded by the first-turn roll-off, which is random
      // and — as the number below shows — worth a great deal. Split the record
      // by who went first so seat and turn order can be told apart.
      bySeat[g.firstPlayer].n++;
      if (winner === g.firstPlayer) bySeat[g.firstPlayer].w++;
    }
  }
  const decided = p0 + p1;
  console.log(`      ${played} mirror games: P0 ${p0}, P1 ${p1}, ${draws} draws`);
  console.log(`      mean VP: P0 ${(vp0 / Math.max(1, played)).toFixed(1)}, `
            + `P1 ${(vp1 / Math.max(1, played)).toFixed(1)}`);
  console.log(`      the player who took the first turn won `
            + `${firstWon}/${firstCounted}`
            + ` (${(100 * firstWon / Math.max(1, firstCounted)).toFixed(0)}%)`);
  const rate = s => s.n ? s.w / s.n : 0.5;
  console.log(`      going first as P0: ${bySeat[0].w}/${bySeat[0].n}`
            + `   going first as P1: ${bySeat[1].w}/${bySeat[1].n}`);

  ok(played >= N * 0.9, 'the mirror games completed', `${played}/${N}`);
  ok(turnSkew === 0, 'both players took the same number of turns in every game',
     turnSkew + ' games skewed');
  ok(decided > 0, 'the mirror games produced decided results', decided);
  /* The fair-harness test. Assert on MEAN VP, not on win counts.
     Two dozen games split by a random roll-off leaves each seat with a handful
     of first turns, and a win rate over ~10 games carries a ±15pt error bar —
     wide enough that an honest harness fails the comparison about one run in
     three. Mean VP over all 24 games is the same question asked of a statistic
     with far less variance in it. The per-seat first-turn split is reported
     above because it is worth reading, not because 24 games can settle it. */
  const meanVp = (vp0 + vp1) / 2 / Math.max(1, played);
  const vpSkew = Math.abs(vp0 - vp1) / Math.max(1, played) / Math.max(1, meanVp);
  ok(vpSkew < 0.25, 'neither seat scores materially more than the other',
     `${(vp0 / Math.max(1, played)).toFixed(1)} vs ${(vp1 / Math.max(1, played)).toFixed(1)} VP `
     + `(${(vpSkew * 100).toFixed(0)}% apart)`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
