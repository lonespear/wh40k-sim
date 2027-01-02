#!/usr/bin/env node
/*
 * Why does one army lose? An instrumented run of a single pairing.
 *
 *   node tools/diagnose.js --a chop --b iron_hands_gunline --games 12 --seed 11
 *   node tools/diagnose.js --a chop --b iron_hands_gunline --strip fx
 *   node tools/diagnose.js --a chop --b iron_hands_gunline --heur modelCap=both,standoff=b
 *
 * tools/matchup.js says WHO won. This says what happened on the way. It is the same set-up --
 * the armies of data/chop/armies.json, the published boards, each player's own primary, seats
 * swapped every game -- stepped a phase at a time through AI.playPhase with resolveAttacks and
 * commitCharge wrapped, so every volley, swing and charge is counted. Nothing is changed: the
 * games are the games matchup.js would have played on the same seed.
 *
 * Side A is --a and side B is --b; B is the one being asked about. It prints, per battle round:
 *
 *   - how many of B's gun units had an enemy in range, and how many could SEE one;
 *   - the wounds B's shooting could have done with every gun on its best target in range, the
 *     same requiring line of sight, and the wounds it actually did;
 *   - volleys, swings, charges and kills for both sides, units and wounds left, and VP;
 *
 * and over the whole run:
 *
 *   - CALIBRATION: what js/ai.js expected from each volley and swing against what came off;
 *   - LINE OF SIGHT: the share of (gun unit, enemy in range) pairs the engine's centre-to-centre
 *     ray sees, against what an any-model-to-any-model test would see;
 *   - where A's chargers started the turn they charged in, and how much of B stood inside a
 *     melee unit's Move + 12" when A's Movement phase began;
 *   - how deep each side set up.
 *
 * --heur takes AI.CFG switches as name=a|b|both, following the seat swap.
 *
 * WRITTEN FOR ONE QUESTION, on 2027-01-01: Chop beat the Iron Hands gunline 60-0 on the
 * published boards, and a list that won a 46-player GT does not lose sixty games in sixty.
 * docs/GLIDEPATH.md has what this found.
 */
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const ARG = { a: 'chop', b: null, games: 12, seed: 11, strip: '', heur: '', sight: '', file: 'data/chop/armies.json' };
for (let i = 2; i < process.argv.length; i++) { const k = process.argv[i].replace(/^--/, ''); ARG[k] = process.argv[++i]; }
if (!ARG.b) { console.error('usage: node tools/diagnose.js --a <army> --b <army> [--games 12] [--seed 11] [--strip approx|fx] [--heur name=a|b|both,...] [--sight models]'); process.exit(1); }
const [aKey, bKey] = [ARG.a, ARG.b];
const GAMES = +ARG.games, SEED = +ARG.seed, STRIP = ARG.strip || '';
const CTX = require('./engine_ctx.js');
const E = CTX.engine(['Game', 'FACTIONS', 'MISSIONS', 'DEPLOYMENTS', 'TERRAIN_LAYOUTS', 'AI', 'PRIMARY', 'SECONDARY'], ['data.js', 'engine.js', 'ai.js']);
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } = E;
if (ARG.sight === 'models' || ARG.sight === 'centre') Game.SIGHT = ARG.sight;
if (!fs.existsSync(path.join(ROOT, ARG.file))) { console.error('no ' + ARG.file + ' -- this tool plays the armies in that file'); process.exit(1); }
const pack = JSON.parse(fs.readFileSync(path.join(ROOT, ARG.file), 'utf8'));
for (const k of [aKey, bKey]) if (!pack.armies[k]) { console.error('no army "' + k + '" in ' + ARG.file + '; it has: ' + Object.keys(pack.armies).join(', ')); process.exit(1); }
if (STRIP === 'approx' || STRIP === 'fx') for (const d of pack.defs) {
  d.fx = STRIP === 'fx' ? [] : (d.fx || []).filter(x => !x.approx);
  d.abilities = (d.abilities || []).map(a => (STRIP === 'fx' && a.src !== 'Core') || a.approx ? Object.assign({}, a, { d: '' }) : a);
}
FACTIONS['CHOP:defs'] = pack.defs;
const BOARDS = CTX.boardSet(TERRAIN_LAYOUTS, 'published');

const wounds = u => u.dead ? 0 : (Game.ensureGroups(u) || []).reduce((s, x) => s + Math.max(0, (x.n - 1) * x.w + x.cur), 0);
const sideWounds = (g, p) => g.units.filter(u => u.owner === p && !u.merged).reduce((s, u) => s + wounds(u), 0);
const reach = u => Math.max(0, ...(u.def.weapons || []).filter(w => w.type === 'R').map(w => w.rng || 0));
const live = (g, p) => g.units.filter(u => u.owner === p && !u.dead && u.deployed && !u.merged);

// per round, per side ("A"/"B"), summed over games
const R = {}; const add = (r, k, v) => { R[r] = R[r] || {}; R[r][k] = (R[r][k] || 0) + v; };
const CAL = {}; const perGame = [], CH = [], CHPTS = [], DEPTH = { A: [], B: [] };
let nGames = 0;

for (let i = 0; i < GAMES; i++) {
  const swap = i % 2 === 1, pair = i >> 1;
  const armies = swap ? [pack.armies[bKey], pack.armies[aKey]] : [pack.armies[aKey], pack.armies[bKey]];
  const seatA = swap ? 1 : 0, seatB = 1 - seatA;
  const tag = p => p === seatA ? 'A' : 'B';
  const g = new Game({ size: 2000, rounds: 5, seed: (SEED + pair * 7919) >>> 0,
    missionId: MISSIONS[pair % MISSIONS.length].id, deployId: DEPLOYMENTS[pair % DEPLOYMENTS.length].id,
    layoutId: BOARDS[pair % BOARDS.length].id, armies: armies.map(x => JSON.parse(JSON.stringify(x))),
    primary: CTX.primaryPair(E, armies[0].disposition, armies[1].disposition) });

  const origCommit = g.commitCharge.bind(g);
  g.commitCharge = (u, ts, ...rest) => {
    const res = origCommit(u, ts, ...rest);
    if (u.charged && u.owner === seatA && g.__startGap) for (const t of ts) {
      const d = g.__startGap.get(u.uid + '>' + t.uid);
      if (d != null) { CH.push(d); CHPTS.push(t.def.pts || 0); }
    }
    return res;
  };
  // --heur modelCap=both,standoff=b: AI.CFG switches for side A, side B or both, following the seat swap
  for (const kv of String(ARG.heur || '').split(',').filter(Boolean)) {
    const [k, who] = kv.split('=');
    AI.CFG[k] = [0, 1].map(s => who === 'both' || (who === 'a') === (s === seatA));
  }
  const orig = g.resolveAttacks.bind(g);
  g.resolveAttacks = (att, tgt, ws, melee, ...rest) => {
    const before = wounds(tgt), r = g.round;
    // what the AI's own damage model expects from this exact volley, before the dice
    let exp = 0; try { exp = AI.damage(g, att, tgt, ws, melee); } catch (e) {}
    const perModel = (Game.ensureGroups(tgt)[0] || {}).w || tgt.def.w || 1;
    const kind = (melee ? 'melee' : 'shoot') + (tgt.models > 1 && perModel <= 3 ? ' into a squad of 1-3 wound models' : ' into big or single models');
    const out = orig(att, tgt, ws, melee, ...rest);
    const took = before - wounds(tgt);
    CAL[kind] = CAL[kind] || { n: 0, exp: 0, expCap: 0, got: 0 };
    CAL[kind].n++; CAL[kind].exp += exp; CAL[kind].expCap += Math.min(exp, before); CAL[kind].got += took;
    const k = tag(att.owner) + (melee ? '.melee' : '.shoot');
    add(r, k + '.n', 1); add(r, k + '.w', took);
    if (tgt.dead) add(r, k + '.kills', 1);
    return out;
  };

  AI.deployAll(g);
  const start = { A: sideWounds(g, seatA) + g.units.filter(u => u.owner === seatA && !u.deployed && !u.dead && !u.merged).reduce((s, u) => s + wounds(u), 0),
                  B: sideWounds(g, seatB) + 0 };
  // how far apart the armies set up: nearest pair, and the median nearest-enemy gap for side B
  const gapsB = live(g, seatB).map(u => Math.min(...live(g, seatA).map(e => g.gap(u, e)).concat([99])));
  gapsB.sort((x, y) => x - y);
  const zoneDist = (u, z) => { let best = 99; for (let k = 0; k < z.length; k++) { const a = z[k], b = z[(k + 1) % z.length];
      for (let t = 0; t <= 1; t += 0.05) best = Math.min(best, Math.hypot(u.x - (a.x + (b.x - a.x) * t), u.y - (a.y + (b.y - a.y) * t)) - u.radius); } return best; };
  for (const u of live(g, seatB)) if (g.inZone(u.x, u.y, seatB)) DEPTH.B.push(zoneDist(u, g.zones[seatA]));
  for (const u of live(g, seatA)) if (g.inZone(u.x, u.y, seatA)) DEPTH.A.push(zoneDist(u, g.zones[seatB]));
  const firstContact = { round: null };
  let steps = 0;
  while (!g.gameOver && steps++ < 600) {
    const r = g.round, ph = g.phase, ap = g.activePlayer;
    if (ph === 'movement' && ap === seatA) {
      g.__startGap = new Map();
      for (const u of live(g, seatA)) for (const e of live(g, seatB)) g.__startGap.set(u.uid + '>' + e.uid, g.gap(u, e));
      // how exposed is B at the start of A's turn: B units with an A melee unit inside 12", inside move+12"
      let in12 = 0, inThreat = 0;
      for (const e of live(g, seatB)) {
        const ds = live(g, seatA).filter(u => (u.def.weapons || []).some(w => w.type === 'M')).map(u => [g.gap(u, e), u.def.m || 6]);
        if (ds.some(([d]) => d <= 12)) in12++;
        if (ds.some(([d, m]) => d <= m + 12)) inThreat++;
      }
      add(r, 'B.in12', in12); add(r, 'B.inThreat', inThreat); add(r, 'B.liveAtAMove', live(g, seatB).length);
    }
    if (ph === 'shooting') {
      // what the side about to shoot can actually see
      const me = live(g, ap), foe = live(g, 1 - ap), t = tag(ap);
      let guns = 0, inRange = 0, sees = 0, engaged = 0, hidden = 0;
      for (const u of me) {
        if (!(u.def.weapons || []).some(w => w.type === 'R')) continue;
        guns++;
        if (g.isEngaged(u)) { engaged++; continue; }
        const near = foe.filter(e => g.gap(u, e) <= reach(u));
        if (near.length) inRange++;
        if (near.some(e => g.hasLos(u, e))) sees++;
      }
      for (const e of foe) if (!me.some(u => g.hasLos(u, e))) hidden++;
      // what this phase COULD do: every gun at its best target in range, with and without line of sight
      let pot = 0, vis = 0, cant = 0, adv = 0, fell = 0;
      for (const u of me) {
        const rw = (u.def.weapons || []).filter(w => w.type === 'R');
        if (!rw.length || g.isEngaged(u)) continue;
        if (u.moveMode === 'advance') adv++;
        if (u.moveMode === 'fallback') fell++;
        if (!g.canShoot(u)) { cant++; }
        let bp = 0, bv = 0;
        for (const e of foe) {
          const ws = rw.filter(w => g.gap(u, e) <= (w.rng || 0));
          if (!ws.length) continue;
          const d = Math.min(AI.damage(g, u, e, ws, false), AI.remainingWounds(e));
          if (d > bp) bp = d;
          if (d > bv && g.hasLos(u, e)) bv = d;
        }
        pot += bp; vis += bv;
      }
      // LINE OF SIGHT, two ways: the engine's (one ray, unit centre to unit centre) and model to model
      // (any of up to 6 of the shooter's derived model positions to any of up to 6 of the target's)
      const pick = u => { const ps = g.modelPoints(u); if (ps.length <= 6) return ps; const o = []; for (let k = 0; k < 6; k++) o.push(ps[Math.floor(k * (ps.length - 1) / 5)]); return o; };
      const at = (u, q) => { const o = Object.create(u); o.x = q.x; o.y = q.y; return o; };
      // ...and a third: the engine's own model-to-model rule (Game.SIGHT = 'models'), whichever rule the game is being played under
      let pairs = 0, centre = 0, anyModel = 0, byRule = 0;
      const playedUnder = Game.SIGHT;
      for (const u of me) {
        const rw = (u.def.weapons || []).filter(w => w.type === 'R');
        if (!rw.length || g.isEngaged(u)) continue;
        for (const e of foe) {
          if (g.gap(u, e) > reach(u)) continue;
          pairs++;
          Game.SIGHT = 'models';
          if (g.hasLos(u, e)) byRule++;
          Game.SIGHT = 'centre';
          const c = g.hasLos(u, e);
          if (c) { centre++; anyModel++; continue; }
          const pu = pick(u), pe = pick(e);
          if (pu.some(a => pe.some(b => g.hasLos(at(u, a), at(e, b))))) anyModel++;
        }
      }
      Game.SIGHT = playedUnder;
      add(r, t + '.pairs', pairs); add(r, t + '.losCentre', centre); add(r, t + '.losAny', anyModel); add(r, t + '.losRule', byRule);
      add(r, t + '.pot', pot); add(r, t + '.vis', vis); add(r, t + '.cant', cant); add(r, t + '.adv', adv); add(r, t + '.fell', fell);
      add(r, t + '.guns', guns); add(r, t + '.gunsInRange', inRange); add(r, t + '.gunsSee', sees); add(r, t + '.gunsEngaged', engaged);
      add(r, t + '.foeUnits', foe.length); add(r, t + '.foeUnseen', hidden); add(r, t + '.shootPhases', 1);
    }
    if (ph === 'fight') {
      const ch = g.units.filter(u => u.owner === ap && !u.dead && u.charged).length;
      add(r, tag(ap) + '.charged', ch);
      if (ch && firstContact.round == null && ap === seatA) firstContact.round = r;
    }
    AI.playPhase(g, [0, 1]);
    if (g.round !== r || g.gameOver) {            // a round just ended
      add(r, 'A.unitsLeft', live(g, seatA).length); add(r, 'B.unitsLeft', live(g, seatB).length);
      add(r, 'A.woundsLeft', sideWounds(g, seatA)); add(r, 'B.woundsLeft', sideWounds(g, seatB));
      add(r, 'A.vp', g.vp[seatA]); add(r, 'B.vp', g.vp[seatB]); add(r, 'games', 1);
    }
  }
  nGames++;
  perGame.push({ board: BOARDS[pair % BOARDS.length].id, seatA, vp: [g.vp[seatA], g.vp[seatB]], firstChargeRound: firstContact.round,
                 setupGapMin: +gapsB[0].toFixed(1), setupGapMedian: +gapsB[gapsB.length >> 1].toFixed(1), aWentFirst: g.firstPlayer === seatA });
}

const f = (x, d = 1) => (x == null ? '-' : (+x).toFixed(d));
console.log(CTX.boardLine(BOARDS));
console.log(`${pack.armies[aKey].name} (A) v ${pack.armies[bKey].name} (B): ${nGames} games, seed ${SEED}${STRIP ? ', strip ' + STRIP : ''}${ARG.heur ? ', ' + ARG.heur : ''}${Game.SIGHT !== 'centre' ? ', sight ' + Game.SIGHT : ''}`);
console.log(`A won ${perGame.filter(x => x.vp[0] > x.vp[1]).length}, B won ${perGame.filter(x => x.vp[1] > x.vp[0]).length}; ` +
            `set-up gap from B's units to nearest A unit: closest ${f(perGame.reduce((s, x) => s + x.setupGapMin, 0) / nGames)}" median ${f(perGame.reduce((s, x) => s + x.setupGapMedian, 0) / nGames)}"; ` +
            `A's first charge lands in round ${f(perGame.filter(x => x.firstChargeRound).reduce((s, x) => s + x.firstChargeRound, 0) / Math.max(1, perGame.filter(x => x.firstChargeRound).length), 2)} on average`);
console.log('\nper game averages, by battle round');
console.log('rnd | B guns  inRng  see  engaged | foe unseen by any B gun | B shoot: volleys wounds kills | A shoot: vol wnd | A melee: swings wounds kills | B melee: sw wnd kills | A charged | units left A/B | wounds left A/B | VP A/B');
for (const r of Object.keys(R).sort()) {
  const x = R[r], n = x.games || nGames, sp = x['B.shootPhases'] || 1, v = k => (x[k] || 0) / n;
  console.log(` ${r}  | ${f((x['B.guns'] || 0) / sp)}   ${f((x['B.gunsInRange'] || 0) / sp)}   ${f((x['B.gunsSee'] || 0) / sp)}   ${f((x['B.gunsEngaged'] || 0) / sp)}   | ` +
    `${f((x['B.foeUnseen'] || 0) / sp)} of ${f((x['B.foeUnits'] || 0) / sp)}        | ${f(v('B.shoot.n'))}  ${f(v('B.shoot.w'))}  ${f(v('B.shoot.kills'))}   | ${f(v('A.shoot.n'))} ${f(v('A.shoot.w'))} | ` +
    `${f(v('A.melee.n'))}  ${f(v('A.melee.w'))}  ${f(v('A.melee.kills'))}   | ${f(v('B.melee.n'))} ${f(v('B.melee.w'))} ${f(v('B.melee.kills'))} | ${f(v('A.charged'))} | ` +
    `${f(v('A.unitsLeft'))}/${f(v('B.unitsLeft'))} | ${f(v('A.woundsLeft'), 0)}/${f(v('B.woundsLeft'), 0)} | ${f(v('A.vp'), 0)}/${f(v('B.vp'), 0)}`);
}
const q = (xs, p) => { const a = xs.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN; };
console.log('\nB shooting, per shooting phase: expected wounds if every gun fired at its best target IN RANGE | the same with LINE OF SIGHT required | wounds actually dealt | guns that may not shoot (advanced / fell back / other)');
for (const r of Object.keys(R).sort()) { const x = R[r], sp = x['B.shootPhases'] || 1, n = x.games || nGames;
  console.log(` round ${r}: in range ${f((x['B.pot'] || 0) / sp)} | in sight ${f((x['B.vis'] || 0) / sp)} | dealt ${f((x['B.shoot.w'] || 0) / n)} | cannot shoot ${f((x['B.cant'] || 0) / sp)} (advanced ${f((x['B.adv'] || 0) / sp)}, fell back ${f((x['B.fell'] || 0) / sp)})`); }
console.log('\nIs the AI\'s damage estimate right? Every volley and swing in these games: what ai.js expected, that capped at the wounds the target had, and what came off');
for (const k of Object.keys(CAL).sort()) { const c = CAL[k]; console.log(`  ${k.padEnd(48)} n=${String(c.n).padStart(4)}  expected ${f(c.exp / c.n, 2)}  capped ${f(c.expCap / c.n, 2)}  actual ${f(c.got / c.n, 2)}  actual/capped ${f(c.got / Math.max(1e-9, c.expCap), 2)}`); }
for (const t of ['B', 'A']) { let p = 0, c = 0, a = 0, m = 0; for (const r of Object.keys(R)) { p += R[r][t + '.pairs'] || 0; c += R[r][t + '.losCentre'] || 0; a += R[r][t + '.losAny'] || 0; m += R[r][t + '.losRule'] || 0; }
  console.log(`\nLine of sight for side ${t}'s guns, every (gun unit, enemy in range) pair at the start of its shooting phases: ${p} pairs; the engine's centre-to-centre ray sees ${f(100 * c / Math.max(1, p), 0)}%; any-model-to-any-model would see ${f(100 * a / Math.max(1, p), 0)}%; the engine's model-to-model rule (--sight models) sees ${f(100 * m / Math.max(1, p), 0)}%`); }
console.log(`\nA's charges: ${CH.length} over ${nGames} games. Where the charger STARTED its turn, measured to the unit it then charged: ` +
  `quartiles ${f(q(CH, .25))}" / ${f(q(CH, .5))}" / ${f(q(CH, .75))}"; from beyond 12": ${f(100 * CH.filter(d => d > 12).length / Math.max(1, CH.length), 0)}%; points of the unit charged, median ${f(q(CHPTS, .5), 0)}`);
console.log(`B units inside 12" of an A melee unit at the start of A's move, by round: ` + Object.keys(R).sort().map(r => `${r}: ${f((R[r]['B.in12'] || 0) / Math.max(1, R[r]['B.liveAtAMove'] || 1) * 100, 0)}% (inside move+12": ${f((R[r]['B.inThreat'] || 0) / Math.max(1, R[r]['B.liveAtAMove'] || 1) * 100, 0)}%)`).join('  '));
console.log(`set-up depth, inches from the unit to the ENEMY zone (zone-deployed units only): B quartiles ${f(q(DEPTH.B, .25))} / ${f(q(DEPTH.B, .5))} / ${f(q(DEPTH.B, .75))}, A quartiles ${f(q(DEPTH.A, .25))} / ${f(q(DEPTH.A, .5))} / ${f(q(DEPTH.A, .75))}`);
console.log(JSON.stringify(perGame.slice(0, 6)));
