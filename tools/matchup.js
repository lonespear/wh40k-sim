#!/usr/bin/env node
/*
 * Play one named army against others, headless, seats swapped.
 *
 *   node tools/matchup.js --file data/chop/armies.json --a chop --b knights_freeblade --games 40
 *   node tools/matchup.js --file data/chop/armies.json --a chop --games 40        chop against every other army in the file
 *   node tools/matchup.js --a chop --games 40 --strip approx                      without the simplified army rules
 *   node tools/matchup.js --a chop --games 40 --sight models                      sight between models, not unit centres (06.01, 13.10)
 *   node tools/matchup.js --a chop --games 40 --rules written                     each army's own army rule, played as written
 *
 * The armies file holds engine-format datasheets ("defs") and armies that name them, so this
 * tool needs neither the compendium nor the cached tournament corpus. It is the path for a list
 * that is not in the corpus (your own) and for data built outside tools/build_compendium.py.
 *
 * Each game gets its own seed; game i and i+1 are the same pairing with the seats swapped.
 * Reported: win rate of --a with a Wilson interval, mean VP difference, and units left alive.
 */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const CTX = require('./engine_ctx.js');

const A = { games: 20, seed: 1, rounds: 5, file: 'data/chop/armies.json', boards: 'published', primaries: 'card', verbose: false };
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i].replace(/^--/, '');
  if (k === 'verbose') { A.verbose = true; continue; }
  if (k === 'replay') { A.replay = true; continue; }
  A[k] = process.argv[++i];
}
A.games = +A.games; A.seed = +A.seed; A.rounds = +A.rounds;

const E = CTX.engine(['Game', 'FACTIONS', 'MISSIONS', 'DEPLOYMENTS', 'TERRAIN_LAYOUTS', 'AI', 'PRIMARY', 'SECONDARY', 'REC'], ['data.js', 'engine.js', 'ai.js', 'record.js']);
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI, REC } = E;
/* --replay: every game is recorded, its tape is written out and read back as text, and the tape
   is played into a fresh engine. Reported: how many came back the same battle to the last roll
   in the log (tools/replay.js `print`), and how many did so from the seed and the decisions alone,
   without the dice stream being put back before each action. */
const REPLAY = require('./replay.js');
const RP = { games: 0, same: 0, strict: 0, refused: 0, actions: 0, answers: 0, bad: [] };
/* --preset tabletop: everything the engine knows how to play, in one word. Sight between models
   (06.01), army rules in full, and the December 2026 update. Anything named separately wins. */
if (A.preset === 'tabletop') { A.sight = A.sight || 'models'; A.rules = A.rules || 'full'; A.slate = A.slate || 'dec2026'; }
else if (A.preset) { console.error('--preset takes tabletop'); process.exit(1); }
if (A.sight) {
  if (A.sight !== 'models' && A.sight !== 'centre') { console.error('--sight takes models or centre'); process.exit(1); }
  Game.SIGHT = A.sight;
}
// --rules written | full: play each army's own rules (js/armyrules.js). Off, a game is the game it always was.
if (A.rules && A.rules !== 'off') Game.ARMY_RULES = A.rules === 'full' ? 'full' : true;   // written: army and detachment rules. full: and detachment stratagems, enhancements, datasheet choices
// --slate dec2026: read the core rules at the 9 December 2026 update. Unset, they are the rulebook as launched.
if (A.slate && A.slate !== 'off') {
  if (A.slate !== 'dec2026') { console.error('--slate takes dec2026'); process.exit(1); }
  Game.SLATE = A.slate;
}
const pack = JSON.parse(fs.readFileSync(path.join(ROOT, A.file), 'utf8'));
/* Controls. --strip approx removes every effect that is applied under a stated simplification
   (an army rule played as always on); --strip fx removes every read or encoded effect, which
   leaves the core rules and the weapon profiles. Both apply to both armies. */
if (A.strip === 'approx' || A.strip === 'fx') {
  for (const d of pack.defs) {
    d.fx = A.strip === 'fx' ? [] : (d.fx || []).filter(x => !x.approx);
    d.abilities = (d.abilities || []).map(a => (A.strip === 'fx' && a.src !== 'Core') || a.approx ? Object.assign({}, a, { d: '' }) : a);
  }
}
FACTIONS['CHOP:defs'] = pack.defs;
/* Boards and primaries, as tools/rank_lists.js does it: the published layout cards when
   data/missions/ holds them, and each player's own primary dealt from the two Force
   Dispositions. On a clone without data/ both fall back, and the first line printed says so. */
const ALL_BOARDS = CTX.boardSet(TERRAIN_LAYOUTS, A.boards);
let dealt = 0;

const wilson = (k, n) => {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - h) / d, (c + h) / d];
};
const pct = x => (100 * x).toFixed(0).padStart(3) + '%';
const mean = xs => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;

const RULES = (typeof ARMY_RULES !== 'undefined') ? ARMY_RULES : (() => { try { return require('../js/armyrules.js'); } catch (e) { return null; } })();
const WATCH = [], REFUSED = {}, STUCK = { moves: 0, stuck: 0, second: 0 };
const REFUSABLE = ['tryMove', 'resolveAttacks', 'rollCharge', 'commitCharge', 'resolveMelee', 'useStratagem', 'startAction', 'ingress',
                   'deployUnit', 'pileIn', 'consolidate', 'overrunPileIn', 'embark', 'disembark', 'takeToTheSkies', 'declareMobile', 'armyRile', 'armyKatah'];
const USED = [{}, {}], DEMISE = { rolls: 0, blasts: 0 };
function play(aKey, bKey) {
  const a = pack.armies[aKey], b = pack.armies[bKey];
  USED[0] = {}; USED[1] = {}; DEMISE.rolls = DEMISE.blasts = 0;
  /* --boards pairing: the three cards this pair of Force Dispositions is dealt, not every card. */
  let BOARDS = ALL_BOARDS;
  if (A.boards === 'pairing') {
    const own = CTX.pairBoards(TERRAIN_LAYOUTS, a.disposition, b.disposition);
    if (own.length) BOARDS = own;
    else console.error(`no card for ${a.disposition} v ${b.disposition}: playing every published card instead`);
    console.log(`cards for ${a.name} v ${b.name}: ${BOARDS.map(l => l.name + ' (' + (l.deployment || '?') + ')').join('; ')}`);
  }
  let win = 0, loss = 0, draw = 0, err = 0; const dVP = [], aliveA = [], aliveB = [], errs = {}, rows = [];
  for (let i = 0; i < A.games; i++) {
    const swap = i % 2 === 1, pair = i >> 1;
    const armies = swap ? [b, a] : [a, b];
    const seatA = swap ? 1 : 0;
    const pp = A.primaries === 'card' ? CTX.primaryPair(E, armies[0].disposition, armies[1].disposition) : [null, null];
    if (pp[0]) dealt++;
    /* --heur NAME --for a|b|both: switch one of AI.CFG's per-seat heuristics on for the seat
       that army is sitting in this game, so a policy change can be tried on one army only and
       compared, game for game on the same seeds, with a run that did not have it. */
    // --heur takes one switch or several, comma-separated: --heur ride,stage,ingress --for both
    for (const h of String(A.heur || '').split(',').filter(Boolean))
      AI.CFG[h] = [0, 1].map(s => A.for === 'both' || (A.for === 'a') === (s === seatA));
    try {
      const g = new Game({
        size: 2000, rounds: A.rounds, seed: (A.seed + pair * 7919) >>> 0,
        missionId: MISSIONS[pair % MISSIONS.length].id,
        deployId: DEPLOYMENTS[pair % DEPLOYMENTS.length].id,
        layoutId: BOARDS[pair % BOARDS.length].id,
        armies: armies.map(x => JSON.parse(JSON.stringify(x))),
        primary: pp
      });
      if (A.replay) REC.start(g, { drivers: ['ai', 'ai'], armies: armies.map(x => JSON.parse(JSON.stringify(x))) });
      AI.deployAll(g);
      /* --watch NAME: follow army A's unit of that name, or the unit a leader of that name leads,
         through each game: the battle round it first charged in and the one it was destroyed in. */
      const watched = A.watch ? g.units.filter(u => u.owner === seatA && !u.merged &&
        (String(u.name).includes(A.watch) || (u.leaders || []).some(l => String(l.name).includes(A.watch)))) : [];
      if (watched.length) {
        const np = g.nextPhase.bind(g);
        g.nextPhase = function () {
          for (const w of watched) if (!w.dead) {
            w._seen = g.round; if (w.charged && w._charged == null) w._charged = g.round;
            if (g.activePlayer === seatA && g.phase === 'movement' && g.round <= 3) {      // where its move left it
              const foes = g.units.filter(e => e.owner !== seatA && !e.dead && e.deployed && !e.embarkedIn && !e.merged);
              (w._gap = w._gap || {})[g.round] = w.embarkedIn ? 'in' : Math.min(...foes.map(e => g.gap(w, e)), 99);
            }
            if (g.activePlayer === seatA && g.phase === 'charge' && w.chargeAttempted) w._tried = (w._tried || 0) + 1;
          }
          return np();
        };
      }
      /* --refusals: what the AI asked the engine to do and was refused. Each is a thing a person
         at the table would not have tried, and a refusal the AI does not recover from is a unit
         that stood still, did not shoot or did not charge. */
      if (A.refusals) for (const name of REFUSABLE) {
        const inner = g[name];
        if (typeof inner !== 'function') continue;
        g[name] = function (...args) {
          const r = inner.apply(g, args), msg = (typeof r === 'string' && r) || (r && r.err);
          if (msg) { const k = name + ': ' + String(msg).replace(/<[^>]+>/g, '').replace(/[\d.]+/g, 'N').slice(0, 70); REFUSED[k] = (REFUSED[k] || 0) + 1; }
          return r;
        };
      }
      AI.playGame(g, { sides: [0, 1] });
      if (A.replay) {
        const tape = JSON.parse(JSON.stringify(REC.stop()));
        const was = REPLAY.print(g), back = REPLAY.replay(E, tape), hard = REPLAY.replay(E, tape, { strict: true });
        RP.games++; RP.actions += tape.actions.length; RP.refused += back.refused;
        RP.answers += tape.actions.reduce((n, a) => n + ((a.answers && a.answers.length) || 0), 0);
        const same = REPLAY.print(back.g) === was;
        if (same) RP.same++;
        if (REPLAY.print(hard.g) === was) RP.strict++;
        // REPLAY_DUMP=dir: a battle that did not come back the same leaves its tape and both states there
        if (!same && process.env.REPLAY_DUMP) {
          const base = path.join(process.env.REPLAY_DUMP, `g${i}_${g.seed}`);
          fs.writeFileSync(base + '.tape.json', JSON.stringify(tape));
          fs.writeFileSync(base + '.played.json', was); fs.writeFileSync(base + '.replayed.json', REPLAY.print(back.g));
        }
        if (!same || back.refused) RP.bad.push({ game: i, seed: g.seed, refused: back.refused, at: back.firstRefused,
          kind: back.firstRefused >= 0 ? tape.actions[back.firstRefused].kind : null, drift: hard.drift,
          off: back.firstOff, offKind: back.firstOff >= 0 ? tape.actions[back.firstOff].kind + ' in the ' + tape.actions[back.firstOff].before.phase + ' phase, round ' + tape.actions[back.firstOff].before.round : null,
          vp: g.vp.join('-'), vpBack: back.g.vp.join('-') });
      }
      if (g.aiStats) { STUCK.moves += g.aiStats.moves; STUCK.stuck += g.aiStats.stuck; STUCK.second += g.aiStats.second; STUCK.bent = (STUCK.bent || 0) + (g.aiStats.bent || 0); STUCK.split = (STUCK.split || 0) + (g.aiStats.split || 0); }
      for (const w of watched) WATCH.push({ died: w.dead ? (w._seen || 1) : null, charged: w._charged == null ? null : w._charged, gap: w._gap || {}, tried: w._tried || 0 });
      if (!g.gameOver) { err++; errs['not finished'] = (errs['not finished'] || 0) + 1; continue; }
      const va = g.vp[seatA], vb = g.vp[1 - seatA];
      if (g.rules) {                                   // what each side spent its Command points on
        [seatA, 1 - seatA].forEach((seat, k) => { const used = (g.rules.p[seat] && g.rules.p[seat].used) || {}; for (const id in used) USED[k][id] = (USED[k][id] || 0) + used[id]; });
        if (g.rules.demise) { DEMISE.rolls += g.rules.demise.rolls; DEMISE.blasts += g.rules.demise.blasts; }
      }
      if (va > vb) win++; else if (vb > va) loss++; else draw++;
      dVP.push(va - vb);
      rows.push({ i, seatA, board: BOARDS[pair % BOARDS.length].id, vpA: va, vpB: vb,
                  leftA: g.units.filter(u => u.owner === seatA && !u.dead).length, leftB: g.units.filter(u => u.owner !== seatA && !u.dead).length });
      const alive = p => g.units.filter(u => u.owner === p && !u.dead).length;
      aliveA.push(alive(seatA)); aliveB.push(alive(1 - seatA));
    } catch (e) {
      err++; const m = String(e && e.message || e).slice(0, 110); errs[m] = (errs[m] || 0) + 1;
      if (A.verbose) console.error(e && e.stack || e);
    }
  }
  const n = win + loss, ci = wilson(win, n);
  console.log(`${a.name.padEnd(12)} v ${b.name.padEnd(34)} ${String(win).padStart(3)}-${String(loss).padEnd(3)} (${draw} drawn)  win ${pct(n ? win / n : 0)} [${pct(ci[0])},${pct(ci[1])}]` +
              `  VP diff ${mean(dVP).toFixed(1).padStart(6)}  units left ${mean(aliveA).toFixed(1)} v ${mean(aliveB).toFixed(1)}` + (err ? `  ERRORS ${err}` : ''));
  if (err) for (const [m, c] of Object.entries(errs)) console.log(`      ${c}x ${m}`);
  const per = o => Object.entries(o).sort((x, y) => y[1] - x[1]).map(([id, c]) => `${(RULES && RULES.STRATS[id] ? RULES.STRATS[id].n : id)} ${(c / Math.max(1, n)).toFixed(2)}`).join(', ');
  if (Object.keys(USED[0]).length || Object.keys(USED[1]).length) {
    console.log(`      own stratagems a game, ${a.name}: ${per(USED[0]) || 'none'}`);
    console.log(`      own stratagems a game, ${b.name}: ${per(USED[1]) || 'none'}`);
  }
  if (WATCH.length) {
    const died = WATCH.filter(w => w.died != null), ch = WATCH.filter(w => w.charged != null), by = r => died.filter(w => w.died === r).length;
    console.log(`      ${A.watch}: destroyed in ${died.length} of ${WATCH.length} games (round 1: ${by(1)}, 2: ${by(2)}, 3: ${by(3)}, 4: ${by(4)}, 5: ${by(5)}), mean round ${died.length ? mean(died.map(w => w.died)).toFixed(2) : '-'}; ` +
                `charged in ${ch.length} games, first in round ${ch.length ? mean(ch.map(w => w.charged)).toFixed(2) : '-'} on average`);
    for (const r of [1, 2, 3]) {
      const on = WATCH.filter(w => typeof w.gap[r] === 'number'), inside = WATCH.filter(w => w.gap[r] === 'in').length;
      console.log(`        after its move in round ${r}: ${inside} games still embarked; on foot in ${on.length}, ${on.length ? mean(on.map(w => w.gap[r])).toFixed(1) : '-'}" from the nearest enemy on average, within 12" in ${on.filter(w => w.gap[r] <= 12).length}`);
    }
    console.log(`        charge rolls made: ${(WATCH.reduce((t, w) => t + w.tried, 0) / WATCH.length).toFixed(2)} a game`);
    WATCH.length = 0;
  }
  if (A.refusals && STUCK.moves) console.log(`      units the AI meant to move: ${(STUCK.moves / Math.max(1, n)).toFixed(1)} a game; first choice of spot refused: ${(STUCK.second / Math.max(1, n)).toFixed(2)}; went round a corner: ${((STUCK.bent || 0) / Math.max(1, n)).toFixed(2)}; left standing because every spot was: ${(STUCK.stuck / Math.max(1, n)).toFixed(2)}`);
  if (A.refusals) console.log(`      second targets shot at by weapons that could not reach the first: ${((STUCK.split || 0) / Math.max(1, n)).toFixed(2)} a game`);
  STUCK.moves = STUCK.stuck = STUCK.second = STUCK.bent = STUCK.split = 0;
  if (A.refusals) {
    const rows = Object.entries(REFUSED).sort((x, y) => y[1] - x[1]);
    console.log(`      refused by the engine, a game: ${(rows.reduce((t, r) => t + r[1], 0) / Math.max(1, n)).toFixed(1)}`);
    for (const [k, c] of rows.slice(0, +A.refusals > 1 ? +A.refusals : 12)) console.log(`        ${(c / Math.max(1, n)).toFixed(2)}  ${k}`);
    for (const k in REFUSED) delete REFUSED[k];
  }
  if (A.replay && RP.games) {
    console.log(`      replayed from their tapes: ${RP.same} of ${RP.games} came back the same battle to the last roll (${(RP.actions / RP.games).toFixed(0)} decisions and ${(RP.answers / RP.games).toFixed(0)} answers a game, ${RP.refused} refused)`);
    console.log(`      from the seed and the decisions alone, the dice stream never put back: ${RP.strict} of ${RP.games}`);
    for (const b of RP.bad.slice(0, 6)) console.log(`        game ${b.game} seed ${b.seed}: ${b.vp} played, ${b.vpBack} replayed; ${b.refused} refused` + (b.at >= 0 ? `, first at action ${b.at} (${b.kind})` : '') + `; dice first differ inside action ${b.off}` + (b.offKind ? ` (${b.offKind})` : '') + `; without resets the stream is first off before action ${b.drift}`);
    RP.games = RP.same = RP.strict = RP.refused = RP.actions = RP.answers = 0; RP.bad.length = 0;
  }
  if (DEMISE.rolls) console.log(`      Deadly Demise: ${(DEMISE.rolls / Math.max(1, n)).toFixed(2)} rolls and ${(DEMISE.blasts / Math.max(1, n)).toFixed(2)} blasts a game`);
  return { a: aKey, b: bKey, win, loss, draw, err, dVP: mean(dVP), ci, games: rows, used: [USED[0], USED[1]], demise: Object.assign({}, DEMISE) };
}

const others = A.b ? [A.b] : Object.keys(pack.armies).filter(k => k !== A.a);
console.log((A.boards === 'pairing' ? 'boards: each pairing on the cards its two Force Dispositions are dealt, named with its result' : CTX.boardLine(ALL_BOARDS)) + `; ${A.games} games per pairing, seed ${A.seed}`);
const out = others.map(b => play(A.a, b));
console.log(dealt ? `primaries: each player's own card in ${dealt} games` : 'primaries: no mission cards in data/missions/, so every game scored the shared built-in mission');
if (A.dump) fs.writeFileSync(A.dump, JSON.stringify(out, null, 1));
