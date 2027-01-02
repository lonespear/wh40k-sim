#!/usr/bin/env node
/*
 * Does an AI game LOOK like a game two people play?
 *
 *   node tools/playstyle.js --a chop --b custodes_bikes --games 20
 *   node tools/playstyle.js --a chop --b custodes_bikes --games 20 --sight models --strip approx
 *   node tools/playstyle.js --a chop --b custodes_bikes --heur stage=both --json out.json
 *
 * WHY THIS EXISTS. Every other tool here asks who wins. A win rate cannot tell a game that
 * was played from a game that was merely resolved: two armies can run at each other in round
 * 1, fight until one is gone, and still produce a sensible-looking 55%. What a person watching
 * on the 3D table sees is the SHAPE of the game -- when the first charge lands, how much of an
 * army is standing in the open after its first move, whether anything was held in reserve,
 * whether the squad in the transport got out before it needed to, how fast units die and how
 * the score builds. This tool measures that shape, per side, from AI-v-AI games.
 *
 * THE REFERENCE COLUMN is one real game between two experienced players, read off its published
 * commentary: World Eaters against Adeptus Custodes, both on Purge the Foe, televised in
 * November 2026 ("40k in 40m", Play On Tabletop). World Eaters values are printed against side
 * A and Custodes against side B, so the column means most when --a is a World Eaters list and
 * --b a Custodes one. It is ONE game: a yardstick for "is this the right order of magnitude",
 * not a distribution to fit. REF below says where each number comes from.
 *
 * Nothing here changes the engine or the AI. Same set-up as tools/matchup.js: published boards,
 * each player's own primary card, seats swapped every game, one seed per pairing of seats.
 */
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const ARG = { a: 'chop', b: null, games: 20, seed: 11, strip: '', heur: '', sight: '', rules: '', json: '', file: 'data/chop/armies.json' };
for (let i = 2; i < process.argv.length; i++) { const k = process.argv[i].replace(/^--/, ''); ARG[k] = process.argv[++i]; }
if (!ARG.b) { console.error('usage: node tools/playstyle.js --a <army> --b <army> [--games 20] [--seed 11] [--sight models] [--strip approx|fx] [--heur name=a|b|both,...] [--json out.json]'); process.exit(1); }
const GAMES = +ARG.games, SEED = +ARG.seed;
const CTX = require('./engine_ctx.js');
const E = CTX.engine(['Game', 'FACTIONS', 'MISSIONS', 'DEPLOYMENTS', 'TERRAIN_LAYOUTS', 'AI', 'PRIMARY', 'SECONDARY'], ['data.js', 'engine.js', 'ai.js']);
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } = E;
if (ARG.sight === 'models' || ARG.sight === 'centre') Game.SIGHT = ARG.sight;
if (ARG.rules && ARG.rules !== 'off') Game.ARMY_RULES = ARG.rules === 'full' ? 'full' : true;       // --rules written | full
if (ARG.slate && ARG.slate !== 'off') Game.SLATE = ARG.slate;             // --slate dec2026
if (!fs.existsSync(path.join(ROOT, ARG.file))) { console.error('no ' + ARG.file + ' -- this tool plays the armies in that file'); process.exit(1); }
const pack = JSON.parse(fs.readFileSync(path.join(ROOT, ARG.file), 'utf8'));
for (const k of [ARG.a, ARG.b]) if (!pack.armies[k]) { console.error('no army "' + k + '" in ' + ARG.file + '; it has: ' + Object.keys(pack.armies).join(', ')); process.exit(1); }
if (ARG.strip === 'approx' || ARG.strip === 'fx') for (const d of pack.defs) {
  d.fx = ARG.strip === 'fx' ? [] : (d.fx || []).filter(x => !x.approx);
  d.abilities = (d.abilities || []).map(a => (ARG.strip === 'fx' && a.src !== 'Core') || a.approx ? Object.assign({}, a, { d: '' }) : a);
}
FACTIONS['CHOP:defs'] = pack.defs;
// --boards pairing: the three cards this pair of Force Dispositions is dealt (tools/engine_ctx.js)
const OWN = ARG.boards === 'pairing' ? CTX.pairBoards(TERRAIN_LAYOUTS, pack.armies[ARG.a].disposition, pack.armies[ARG.b].disposition) : [];
const BOARDS = OWN.length ? OWN : CTX.boardSet(TERRAIN_LAYOUTS, 'published');

/* One real game, as its commentary tells it. Counted the way the engine counts: a leader and
   its bodyguard are one unit, and a squad riding in a transport is a unit that is embarked.
   `w` = World Eaters (went second), `c` = Custodes (went first). Approximate where the
   commentary is: the captions are machine-made and a unit "destroyed" is sometimes a judgement. */
const REF = {
  source: 'Adeptus Custodes vs World Eaters, "40k in 40m", Play On Tabletop, 17 Nov 2026 (youtu.be/KybP-fRXUHk)',
  firstCharge:      { w: 2, c: 1 },                 // the World Eaters' first charge was in their second turn
  chargedRound1:    { w: 0, c: 1 },                 // one Custodes unit, into a screening unit, and nothing else moved
  unitsAtStart:     { w: 10, c: 5 },
  reserveAtStart:   { w: 2, c: 1 },                 // both hammer units of the melee army began off the table
  embarkedAtStart:  { w: 1, c: 0 },
  embarkedAfterT1:  { w: 1, c: 0 },                 // the squad stayed in its transport until the turn it charged
  arrivalRound:     { w: 2.5, c: 2 },               // one by Rapid Ingress in round 2, one by Deep Strike in round 3
  rapidIngress:     { w: 1, c: 1 },
  ownTurnCharges:   { w: [0, 3, 1, 3, 3], c: [1, 1, 2, 0, 2] },   // charges that landed; three more were rolled and failed
  lostByRound:      { w: [1, 1, 4, 5, 5], c: [0, 2, 2, 3, 4] },   // cumulative
  vpByRound:        { w: [0, 17, 26, 38, 57], c: [8, 22, 34, 51, 58] },
  primary:          { w: 27, c: 33 },               // the rest was secondary cards: 30 and 25
  stratagems:       { w: 10, c: 11 },               // uses, core and faction together; about
  unitsLeft:        { w: 5, c: 1 },
};

const live = (g, p) => g.units.filter(u => u.owner === p && !u.dead && u.deployed && !u.merged && !u.embarkedIn);
const roster = (g, p) => g.units.filter(u => u.owner === p && !u.merged);
const reach = u => Math.max(0, ...(u.def.weapons || []).filter(w => w.type === 'R').map(w => w.rng || 0));
/* A melee threat is a unit that deals more in melee than at range (AI.fights), not one with no
   long gun: a Custodian carries a 24" spear and is nobody's idea of a gunline. */
let GAME = null;
const isMelee = u => AI.fights(GAME, u);
const LIKELY_CHARGE = 7;                             // the mean of 2D6: a charge this far lands about six times in ten

const games = [];
for (let i = 0; i < GAMES; i++) {
  const swap = i % 2 === 1, pair = i >> 1;
  const armies = swap ? [pack.armies[ARG.b], pack.armies[ARG.a]] : [pack.armies[ARG.a], pack.armies[ARG.b]];
  const seatA = swap ? 1 : 0;
  const tag = p => p === seatA ? 'A' : 'B';
  const g = new Game({ size: 2000, rounds: 5, seed: (SEED + pair * 7919) >>> 0,
    missionId: MISSIONS[pair % MISSIONS.length].id, deployId: DEPLOYMENTS[pair % DEPLOYMENTS.length].id,
    layoutId: BOARDS[pair % BOARDS.length].id, armies: armies.map(x => JSON.parse(JSON.stringify(x))),
    primary: CTX.primaryPair(E, armies[0].disposition, armies[1].disposition) });
  for (const kv of String(ARG.heur || '').split(',').filter(Boolean)) {
    const [k, who] = kv.split('=');
    AI.CFG[k] = [0, 1].map(s => who === 'both' || (who === 'a') === (s === seatA));
  }

  const side = () => ({ units: 0, reserve: 0, embarked: 0, firstCharge: null, chargedByRound: [0, 0, 0, 0, 0], ownTurnCharges: [0, 0, 0, 0, 0],
                        turnEnd: [], lostByRound: [0, 0, 0, 0, 0], vpByRound: [], primary: 0, strat: {}, stratN: 0, cpLeft: 0,
                        arrivals: [], ingress: 0, disembarkRound: [], unitsLeft: 0, wentFirst: false });
  const S = { A: side(), B: side() };

  const origCommit = g.commitCharge.bind(g);
  g.commitCharge = (u, ts, ...rest) => {
    const was = !!u.charged, res = origCommit(u, ts, ...rest);
    if (u.charged && !was) {
      const s = S[tag(u.owner)], r = Math.min(5, g.round) - 1;
      if (s.firstCharge == null) s.firstCharge = g.round;
      s.chargedByRound[r]++;
      if (g.activePlayer === u.owner) s.ownTurnCharges[r]++;
    }
    return res;
  };
  const origStrat = g.useStratagem.bind(g);
  g.useStratagem = (id, player, ctx) => {
    const res = origStrat(id, player, ctx);
    if (res == null) { const s = S[tag(player)]; s.strat[id] = (s.strat[id] || 0) + 1; s.stratN++; if (id === 'ingress') s.ingress++; }
    return res;
  };

  AI.deployAll(g);
  const began = new Map();
  for (const p of [0, 1]) {
    const s = S[tag(p)];
    for (const u of roster(g, p)) {
      s.units++;
      if (u.inReserve) s.reserve++;
      if (u.embarkedIn) s.embarked++;
      began.set(u.uid, { reserve: !!u.inReserve, embarked: !!u.embarkedIn, dead: false, arrived: false, out: false });
    }
  }
  S[tag(g.activePlayer)].wentFirst = true;
  // how the armies stand when the battle starts: after set-up and scout moves, before anything has moved
  for (const p of [0, 1]) {
    GAME = g;
    const mine = live(g, p), foes = live(g, 1 - p);
    let open = 0, reached = 0, hammerOpen = 0, hammers = 0;
    const byWorth = mine.slice().sort((a, b) => AI.worthOf(g, b) - AI.worthOf(g, a));
    const top = new Set(byWorth.slice(0, Math.max(1, Math.round(mine.length / 3))));
    for (const u of mine) {
      const seen = foes.some(e => reach(e) > 12 && g.gap(e, u) <= reach(e) && g.hasLos(e, u));
      if (seen) open++;
      if (foes.some(e => isMelee(e) && g.gap(e, u) <= (e.def.m || 6) + LIKELY_CHARGE)) reached++;
      if (top.has(u)) { hammers++; if (seen) hammerOpen++; }
    }
    const gaps = mine.map(u => Math.min(...foes.map(e => g.gap(u, e)).concat([99]))).sort((a, b) => a - b);
    S[tag(p)].setUp = { onTable: mine.length, open, reached, hammers, hammerOpen, nearest: gaps[0], median: gaps[gaps.length >> 1] };
  }

  const turnEnd = (r, p) => {
    GAME = g;
    const mine = live(g, p), foes = live(g, 1 - p);
    let exposed = 0, chargeable = 0, forward = 0;
    for (const u of mine) {
      if (foes.some(e => reach(e) > 12 && !g.isEngaged(e) && g.gap(e, u) <= reach(e) && g.hasLos(e, u))) exposed++;
      if (foes.some(e => isMelee(e) && g.gap(e, u) <= (e.def.m || 6) + LIKELY_CHARGE)) chargeable++;
      if (!g.whollyInZone(u, p)) forward++;
    }
    S[tag(p)].turnEnd.push({ round: r, onTable: mine.length, exposed, chargeable, forward,
                             embarked: roster(g, p).filter(u => !u.dead && u.embarkedIn).length,
                             reserve: roster(g, p).filter(u => !u.dead && u.inReserve).length });
  };

  let steps = 0, lastRound = g.round;
  while (!g.gameOver && steps++ < 600) {
    const r = g.round, ap = g.activePlayer;
    AI.playPhase(g, [0, 1]);
    for (const p of [0, 1]) for (const u of roster(g, p)) {
      const b = began.get(u.uid); if (!b) continue;
      const s = S[tag(p)];
      if (u.dead && !b.dead) { b.dead = true; s.lostByRound[Math.min(5, r) - 1]++; }
      if (b.reserve && !b.arrived && u.deployed) { b.arrived = true; s.arrivals.push(r); }
      if (b.embarked && !b.out && !u.embarkedIn && !u.dead) { b.out = true; s.disembarkRound.push(r); }
    }
    if (g.gameOver || g.activePlayer !== ap || g.round !== r) turnEnd(r, ap);
    if (g.gameOver || g.round !== lastRound) {
      for (const p of [0, 1]) S[tag(p)].vpByRound.push(g.vp[p]);
      lastRound = g.round;
    }
  }
  for (const p of [0, 1]) {
    const s = S[tag(p)];
    s.primary = ((g.primaryLog && g.primaryLog[p]) || []).reduce((t, e) => t + (e.vp || 0), 0);
    s.cpLeft = g.cp[p];
    s.unitsLeft = roster(g, p).filter(u => !u.dead).length;
    s.vp = g.vp[p];
    while (s.vpByRound.length < 5) s.vpByRound.push(g.vp[p]);
  }
  games.push({ i, seatA, board: g.layout.id, A: S.A, B: S.B });
  for (const k of Object.keys(AI.CFG)) if (Array.isArray(AI.CFG[k])) AI.CFG[k] = false;
}
AI.CFG.stratagems = true;

/* ------------------------------------------------------------------ report */
const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
const f = (x, d = 1) => Number.isFinite(x) ? x.toFixed(d) : '—';
const pct = x => Number.isFinite(x) ? Math.round(100 * x) + '%' : '—';
const per = (t, fn) => games.map(gm => fn(gm[t])).filter(x => x != null && Number.isFinite(x));
const te = (s, n, k) => { const t = s.turnEnd[n]; return t && t.onTable ? t[k] / t.onTable : null; };
const cum = a => a.map((x, i) => a.slice(0, i + 1).reduce((p, q) => p + q, 0));

const rows = [];
const row = (label, fa, ref) => rows.push([label, fa('A'), fa('B'), ref || '']);
row('units in the army',                         t => f(mean(per(t, s => s.units))), `${REF.unitsAtStart.w} | ${REF.unitsAtStart.c}`);
row('held in reserve at the start',              t => f(mean(per(t, s => s.reserve))), `${REF.reserveAtStart.w} | ${REF.reserveAtStart.c}`);
row('  round they arrive (mean)',                t => f(mean(games.flatMap(gm => gm[t].arrivals))), `${REF.arrivalRound.w} | ${REF.arrivalRound.c}`);
row('  arrivals by Rapid Ingress, a game',       t => f(mean(per(t, s => s.ingress))), `${REF.rapidIngress.w} | ${REF.rapidIngress.c}`);
row('embarked at the start',                     t => f(mean(per(t, s => s.embarked))), `${REF.embarkedAtStart.w} | ${REF.embarkedAtStart.c}`);
row('  still embarked after own turn 1',         t => f(mean(per(t, s => s.turnEnd[0] ? s.turnEnd[0].embarked : null))), `${REF.embarkedAfterT1.w} | ${REF.embarkedAfterT1.c}`);
const su = (s, k) => s.setUp && s.setUp.onTable ? s.setUp[k] / s.setUp.onTable : null;
row('at set-up: in the open to an enemy gun',    t => pct(mean(per(t, s => su(s, 'open')))), '');
row('  the most valuable third, in the open',    t => pct(mean(per(t, s => s.setUp && s.setUp.hammers ? s.setUp.hammerOpen / s.setUp.hammers : null))), 'hidden | hidden');
row('  inside a likely charge (Move + 7")',      t => pct(mean(per(t, s => su(s, 'reached')))), '');
row('  nearest enemy, closest and median unit',  t => f(mean(per(t, s => s.setUp ? s.setUp.nearest : null))) + '" ' + f(mean(per(t, s => s.setUp ? s.setUp.median : null))) + '"', '');
row('first charge, battle round (mean)',         t => f(mean(per(t, s => s.firstCharge))), `${REF.firstCharge.w} | ${REF.firstCharge.c}`);
row('games with a charge in round 1',            t => pct(mean(per(t, s => s.chargedByRound[0] > 0 ? 1 : 0))), 'no | yes');
row('units that charged in round 1',             t => f(mean(per(t, s => s.chargedByRound[0]))), `${REF.chargedRound1.w} | ${REF.chargedRound1.c}`);
row('charges in own turn, rounds 1-5',           t => [0, 1, 2, 3, 4].map(r => f(mean(per(t, s => s.ownTurnCharges[r])))).join(' '), `${REF.ownTurnCharges.w.join(' ')} | ${REF.ownTurnCharges.c.join(' ')}`);
row('after own turn 1: out of own zone',         t => pct(mean(per(t, s => te(s, 0, 'forward')))), '');
row('  in the open to an enemy gun',             t => pct(mean(per(t, s => te(s, 0, 'exposed')))), '');
row('  inside a likely charge (Move + 7")',      t => pct(mean(per(t, s => te(s, 0, 'chargeable')))), '');
row('after own turn 2: inside a likely charge',  t => pct(mean(per(t, s => te(s, 1, 'chargeable')))), '');
row('units lost by end of rounds 1-5',           t => cum([0, 1, 2, 3, 4].map(r => mean(per(t, s => s.lostByRound[r])))).map(x => f(x)).join(' '),
    `${REF.lostByRound.w.join(' ')} | ${REF.lostByRound.c.join(' ')}`);
row('units left at the end',                     t => f(mean(per(t, s => s.unitsLeft))), `${REF.unitsLeft.w} | ${REF.unitsLeft.c}`);
row('VP at end of rounds 1-5',                   t => [0, 1, 2, 3, 4].map(r => f(mean(per(t, s => s.vpByRound[r])), 0)).join(' '),
    `${REF.vpByRound.w.join(' ')} | ${REF.vpByRound.c.join(' ')}`);
row('  of which primary, final',                 t => f(mean(per(t, s => s.primary)), 0), `${REF.primary.w} | ${REF.primary.c}`);
row('  of which secondary cards, final',         t => f(mean(per(t, s => s.vp - s.primary)), 0), `${57 - REF.primary.w} | ${58 - REF.primary.c}`);
row('stratagems used, a game',                   t => f(mean(per(t, s => s.stratN))), `~${REF.stratagems.w} | ~${REF.stratagems.c}`);
row('CP unspent at the end',                     t => f(mean(per(t, s => s.cpLeft))), '');
const margin = games.map(gm => Math.abs(gm.A.vp - gm.B.vp));
const wins = games.filter(gm => gm.A.vp > gm.B.vp).length, losses = games.filter(gm => gm.B.vp > gm.A.vp).length;

console.log(`boards: ${BOARDS.length} published cards; ${games.length} games, seed ${SEED}${ARG.strip ? ', strip ' + ARG.strip : ''}${ARG.heur ? ', ' + ARG.heur : ''}${Game.SIGHT !== 'centre' ? ', sight ' + Game.SIGHT : ''}`);
console.log(`A = ${pack.armies[ARG.a].name}, B = ${pack.armies[ARG.b].name}. A won ${wins}, B won ${losses}; mean winning margin ${f(mean(margin), 0)} VP (the real game: 1).`);
console.log(`The last column is ONE real game, World Eaters | Custodes: ${REF.source}.\n`);
const w0 = Math.max(...rows.map(r => r[0].length)), w1 = Math.max(6, ...rows.map(r => r[1].length)), w2 = Math.max(6, ...rows.map(r => r[2].length));
console.log(''.padEnd(w0) + '  ' + 'A'.padEnd(w1) + '  ' + 'B'.padEnd(w2) + '  a real game (WE | Custodes)');
for (const r of rows) console.log(r[0].padEnd(w0) + '  ' + r[1].padEnd(w1) + '  ' + r[2].padEnd(w2) + '  ' + r[3]);
const strat = t => { const o = {}; for (const gm of games) for (const [k, v] of Object.entries(gm[t].strat)) o[k] = (o[k] || 0) + v; return Object.entries(o).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${f(v / games.length)}`).join(', ') || 'none'; };
console.log(`\nstratagems a game, A: ${strat('A')}\nstratagems a game, B: ${strat('B')}`);
if (ARG.json) fs.writeFileSync(ARG.json, JSON.stringify({ a: ARG.a, b: ARG.b, seed: SEED, sight: Game.SIGHT, strip: ARG.strip, heur: ARG.heur, ref: REF, games }, null, 1));
