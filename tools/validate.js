#!/usr/bin/env node
/*
 * validate.js — play games to a stated doctrine, and check the engine against
 * itself while it happens.
 *
 *   node tools/validate.js                    12 games across archetype pairings
 *   node tools/validate.js -n 40              more games
 *   node tools/validate.js --seed 1234        reproduce a run exactly
 *   node tools/validate.js --list             the premade lists and how they classify
 *   node tools/validate.js --meta "<player>,<player>"      names from simulate.js --list
 *                                             two real listhammer lists, imported
 *                                             through ROSTER.parse + the compendium
 *   node tools/validate.js --verbose          print every violation, not a summary
 *
 * WHY THIS EXISTS, AND HOW IT DIFFERS FROM tools/simulate.js
 *
 * simulate.js asks "who wins". This asks "did the engine ever contradict
 * itself", which is a different and much cheaper question to answer honestly,
 * because it needs no ground truth. Every check here is one of:
 *
 *   AGREEMENT   the engine was asked whether an action was legal, said yes, and
 *               then refused to perform it (or said no and performed it). One of
 *               the two answers is wrong and it does not matter which -- a
 *               disagreement is a bug by construction. This is the strongest
 *               class of finding here and needs no knowledge of 40K at all.
 *   INVARIANT   something that must be true of any legal board state, checked
 *               after every action: nobody moved further than their allowance,
 *               no dead unit is on the table, wounds are within bounds, a merged
 *               leader is not also standing on its own, CP never goes negative.
 *   REFUSAL     an action that MUST be refused actually is. Guards that quietly
 *               stop guarding are invisible to a driver that only does legal
 *               things, so they are probed directly.
 *   COVERAGE    what never happened. Five stratagems in this project were
 *               listed, tested and impossible to reach for months; the way that
 *               shows up here is a stratagem whose fire count stays at zero
 *               across hundreds of opportunities. Coverage is reported, never
 *               asserted -- a zero is a question, not a failure.
 *
 * The doctrines are deliberately simple and NOT the greedy scorer in js/ai.js.
 * A validator that shares its opponent's judgement only ever visits the states
 * that judgement likes; a melee doctrine that always charges when it legally
 * can will drive the charge, pile-in, consolidate and fight-activation code far
 * harder than a scorer that charges only when the trade looks good.
 */

const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));

/* ---- the engine runs in its own context; `const` there is not a global ---- */
// see tools/engine_ctx.js: a hand-built context has no published layout cards
const ctx = require('./engine_ctx.js').engineContext(['data.js', 'engine.js', 'ai.js']);
const { Game, FACTIONS, STRATAGEMS, AI } =
  vm.runInContext('({ Game, FACTIONS, STRATAGEMS, AI })', ctx);

/* ----------------------------------------------------------------- args */
function args() {
  const a = { n: 12, seed: 0 };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'list') a.list = true;
    else if (k === 'verbose') a.verbose = true;
    else if (k === 'n') a.n = +v[++i];
    else if (k === 'seed') a.seed = +v[++i];
    else a[k] = v[++i];
  }
  return a;
}
const A = args();

/* A seeded stream for the HARNESS itself -- which lists, which pairings. The
   Game owns its own dice; if this used Math.random a failing run could not be
   replayed from the seed the report prints. */
let _s = (A.seed || 0x2545F491) >>> 0;
const rnd = () => (_s = (_s * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = arr => arr[Math.floor(rnd() * arr.length) % arr.length];

/* ---------------------------------------------- the cached tournament corpus
   `--meta "<player>,<player>"` plays real listhammer lists instead of
   the premade ones. They arrive as TEXT rosters, so this walks the same road the
   app does -- ROSTER.parse then COMP.armyFromRoster -- which means a run also
   exercises the import, the datasheet join and the 19.01 pairings the list
   states, none of which premade.json touches (it ships pre-built armies). */
const ROSTER = require(path.join(ROOT, 'js', 'roster.js'));
global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const f = path.join(ROOT, String(url).replace(/^\//, ''));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
};
eval(fs.readFileSync(path.join(ROOT, 'js', 'compendium.js'), 'utf8')
       .replace(/if \(typeof module[\s\S]*$/, '') + ';global.COMP = COMP;');
COMP.setFactionRegistry && COMP.setFactionRegistry(FACTIONS);

/** Import one corpus entry the way the app does, and register its datasheets. */
async function loadMeta(entry) {
  const r = ROSTER.parse(entry.listText);
  await COMP.loadArmies();
  const cx = COMP.armyForFaction(r.faction, r.detachmentText);
  const label = (cx && cx.name) || r.faction || 'Imported';
  FACTIONS[label] = FACTIONS[label] || [];
  const bucket = FACTIONS[label];
  const built = await COMP.armyFromRoster(r, {
    army: cx,
    register: d => { const i = bucket.findIndex(x => x.id === d.id); if (i >= 0) bucket[i] = d; else bucket.push(d); },
    findDef: id => bucket.find(d => d.id === id)
  });
  built.army.faction = label;
  return { army: built.army, report: built.report, entry };
}

/* ------------------------------------------------------------- armies */
const PREMADE = path.join(ROOT, 'data', 'premade.json');
if (!fs.existsSync(PREMADE)) {
  console.error('data/premade.json is missing — run: node tools/build_premade.js');
  process.exit(2);
}
const LISTS = JSON.parse(fs.readFileSync(PREMADE, 'utf8')).lists;

/** Register a premade list's datasheets exactly as an import does. */
function loadList(entry) {
  const label = entry.factionLabel || (entry.faction + ' (premade)');
  FACTIONS[label] = FACTIONS[label] || [];
  const bucket = FACTIONS[label];
  for (const d of entry.datasheets) {
    const i = bucket.findIndex(x => x.id === d.id);
    if (i >= 0) bucket[i] = d; else bucket.push(d);
  }
  return Object.assign({}, entry.army, { faction: label });
}

/**
 * Classify an army by what it is EQUIPPED to do, not by the label the corpus
 * carries. premade.json stores an archetype, but it only has two values and it
 * was assigned by a different tool for a different purpose; the doctrines here
 * need a third ("balanced") and need to be able to justify the call.
 *
 * The measure is share of offensive weight: a unit's melee threat against its
 * ranged threat, weighted by what it costs, so a list is "melee" when most of
 * what it paid for wants to be in combat.
 */
function meleeShare(army) {
  /* Offensive weight, not presence. Nearly every unit in 40K carries both a gun
     and a fist, so "has a melee weapon" classifies an entire army as melee --
     the first cut of this called an Adepta Sororitas gunline melee for exactly
     that reason. What separates the archetypes is where the DAMAGE is, so each
     weapon is scored as attacks x strength x damage and summed per model. */
  const avg = v => {
    if (typeof v === 'number') return v;
    const m = /^(\d*)d(\d+)\s*(?:\+\s*(\d+))?$/i.exec(String(v || '').trim());
    if (!m) return parseFloat(v) || 1;
    return (+m[1] || 1) * ((+m[2] + 1) / 2) + (+m[3] || 0);
  };
  const power = w => avg(w.a) * (w.s || 1) * avg(w.d);

  let melee = 0, ranged = 0;
  for (const e of army.units) {
    const d = Game.findDef(e.defId);
    if (!d) continue;
    const n = Math.max(1, d.models || 1);
    for (const w of d.weapons || []) {
      const p = power(w) * n;
      if (w.type === 'M') melee += p;
      /* A pistol is not a gunline. Sub-12" guns are what a melee unit shoots on
         the way in, so they do not count toward standing off. */
      else if ((w.rng || 0) > 12) ranged += p;
    }
  }
  const tot = melee + ranged;
  return tot ? melee / tot : 0.5;
}

/* Thresholds are CALIBRATED ON THE CORPUS rather than fixed, and the reason is
   worth stating because it changes what the labels mean.

   Melee weapons out-score guns on raw attacks x strength x damage almost
   everywhere -- a chainsword swings five times, a bolter twice -- so any
   absolute cut on that ratio calls nearly every army melee, which is what the
   first two attempts here did. Comparing each list against the others removes
   the bias without inventing a fudge factor, and it guarantees what this tool
   actually needs: all three doctrines get exercised, on lists that really do
   sit at opposite ends of the corpus.

   So "ranged" means "shootiest third of these 24 lists", not "a gunline by some
   external standard". That is the honest reading and it is the useful one. */
let BANDS = null;
function calibrate() {
  const shares = LISTS.map(e => meleeShare(loadList(e))).sort((a, b) => a - b);
  BANDS = { lo: shares[Math.floor(shares.length / 3)],
            hi: shares[Math.floor(shares.length * 2 / 3)] };
}
function classify(army) {
  if (!BANDS) calibrate();
  const s = meleeShare(army);
  return s >= BANDS.hi ? 'melee' : s <= BANDS.lo ? 'ranged' : 'balanced';
}

/* ================================================================= checks */
const V = [];                       // violations
const seen = new Map();             // code -> count, for the summary
function fail(code, msg, extra) {
  seen.set(code, (seen.get(code) || 0) + 1);
  if (V.length < 400) V.push({ code, msg, extra });
}
const ok = (cond, code, msg, extra) => { if (!cond) fail(code, msg, extra); };

const EPS = 0.05;                   // inches of float slop we allow

/**
 * Everything that must be true of ANY legal board state. Run after every phase
 * and at the end of every action that moves a model.
 */
function invariants(g, where) {
  for (const u of g.units) {
    const tag = `${u.name}[p${u.owner}]`;

    /* A destroyed unit keeps its `deployed` flag -- applyDamage sets `dead` and
       live() filters on that, so the flag is stale bookkeeping by design, not a
       bug. What must hold is that nothing destroyed is ever PLAYABLE. */
    /* `models` is likewise not zeroed on every death path -- a leader destroyed
       with its host (19.04) keeps its count -- so that is not asserted either.
       Only reachability is. */
    if (u.dead) ok(!g.live(u.owner).includes(u), 'DEAD_IS_LIVE',
                   `${tag} is destroyed but still live()`, where);
    if (u.merged) ok(!g.live(u.owner).includes(u), 'MERGED_IS_LIVE',
                     `${tag} is merged into a host but still live()`, where);

    // wounds and model counts stay within their own bounds
    if (u.models != null) {
      ok(u.models >= 0, 'NEG_MODELS', `${tag} has ${u.models} models`, where);
      const start = (u.baseDef || u.def).models;
      if (start != null && !u.leaders?.length)
        ok(u.models <= start, 'MODEL_GAIN', `${tag} has ${u.models} of a starting ${start}`, where);
    }
    if (u.deployed && !u.dead) {
      ok(u.models > 0, 'ALIVE_NO_MODELS', `${tag} is deployed with ${u.models} models`, where);

      // on the board, and not standing inside an enemy unless it charged in
      ok(g.fpOnBoard(u, u.x, u.y), 'OFF_BOARD', `${tag} is off the battlefield`, where);
      if (!g.isEngaged(u)) {
        const why = g.canStandAt(u, u.x, u.y);
        ok(!why, 'ILLEGAL_POSITION',
           `${tag} occupies a position the engine calls illegal: ${why}`, where);
      }
    }
    // a unit in reserve is nowhere
    if (u.inReserve) ok(!u.deployed, 'RESERVE_DEPLOYED', `${tag} is in reserve and deployed`, where);
  }
  for (const p of [0, 1])
    ok(g.cp[p] >= 0, 'NEG_CP', `player ${p} has ${g.cp[p]} CP`, where);
}

/* ================================================================ doctrine */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const bestRange = d => Math.max(0, ...(d.weapons || [])
  .filter(w => w.type === 'R').map(w => w.rng || 0));

/**
 * MOVEMENT, by doctrine.
 *   melee     close, as fast as the rules allow
 *   ranged    get a target inside the guns, then keep as much air as possible
 *   balanced  close to gun range, no further
 *
 * Every destination is offered to canStandAt FIRST and the engine's answer is
 * then checked against what tryMove does -- that pairing is the whole point.
 */
function doctrineMove(g, p, doctrine) {
  for (const u of g.live(p).slice()) {
    if (u.moveMode || u.dead) continue;
    if (g.isAircraft(u)) { g.remainStationary(u); continue; }

    const foes = g.live(1 - p);
    if (!foes.length) { g.remainStationary(u); continue; }

    if (g.isEngaged(u)) {
      // a shooting army wants out; a melee army stays and swings
      if (doctrine === 'ranged') {
        for (const c of AI.candidates(g, u, 'normal')) {
          if (g.canStandAt(u, c.x, c.y)) continue;
          if (!guardedMove(g, u, c.x, c.y, 'fallback')) break;
        }
      }
      if (!u.moveMode) g.remainStationary(u);
      continue;
    }

    const rng = bestRange(u.def);
    const near = foes.reduce((b, e) => !b || g.gap(u, e) < g.gap(u, b) ? e : b, null);
    const score = (x, y) => {
      const at = { x, y };
      const dmin = Math.min(...foes.map(e => dist(at, e)));
      const inRange = foes.some(e => dist(at, e) <= Math.max(6, rng));
      if (doctrine === 'melee') return -dmin;                       // straight at them
      if (doctrine === 'ranged') return (inRange ? 1000 : 0) + Math.min(dmin, 30);
      return (inRange ? 1000 : 0) - dmin * 0.25;                     // balanced
    };

    let best = { s: score(u.x, u.y), x: u.x, y: u.y, mode: 'stationary' };
    const modes = doctrine === 'ranged' ? ['normal'] : ['normal', 'advance'];
    for (const mode of modes) {
      for (const c of AI.candidates(g, u, mode)) {
        if (g.canStandAt(u, c.x, c.y)) continue;
        if (g.pathCrossesEnemy(u, u.x, u.y, c.x, c.y, { mode })) continue;
        const s = score(c.x, c.y) - (mode === 'advance' ? 0.5 : 0);
        if (s > best.s + 0.01) best = { s, x: c.x, y: c.y, mode };
      }
    }
    if (best.mode === 'stationary') { g.remainStationary(u); continue; }
    guardedMove(g, u, best.x, best.y, best.mode);
    if (!u.moveMode) g.remainStationary(u);
  }
}

/**
 * The agreement check for movement, and the movement-allowance invariant.
 * canStandAt has already said the destination is fine; if tryMove then refuses
 * for a reason that is about the DESTINATION rather than the unit's state, the
 * two disagree.
 */
function guardedMove(g, u, x, y, mode) {
  const why = g.canStandAt(u, x, y);
  const before = { x: u.x, y: u.y };
  const err = g.tryMove(u, x, y, mode);
  if (!why && err) {
    /* Legitimate refusals about the UNIT rather than the square. canStandAt is
       purely a position test -- it never looks at how far away the unit is --
       so "too far" is not a contradiction: AI.candidates() sizes an advance with
       an ESTIMATED roll of 3.5 and the real one is made inside tryMove.

       It also judges only the DESTINATION, while tryMove additionally validates
       the PATH (03.01/13.06, added 2026-08-28), so "must move around it" is a
       refusal about the route rather than about the square. */
    const aboutUnit = /already moved|not your unit|not the Movement phase|Fall Back|AIRCRAFT|reserves|Advance roll|coherency|too far|in the way|move around/i.test(err);
    ok(aboutUnit, 'MOVE_DISAGREE',
       `canStandAt allowed (${x.toFixed(1)},${y.toFixed(1)}) for ${u.name} but tryMove refused: ${err}`, mode);
  }
  if (!err) {
    const allow = (mode === 'advance' ? u.def.m + (u.advanceRoll || 0) : u.def.m) + EPS + 0.5;
    const went = Math.hypot(u.x - before.x, u.y - before.y);
    ok(went <= allow, 'OVER_MOVE',
       `${u.name} moved ${went.toFixed(2)}" on a ${mode} move with ${allow.toFixed(2)}" allowed`);
    if (mode !== 'fallback')
      ok(!g.isEngaged(u) || mode === 'charge', 'MOVE_INTO_ENGAGEMENT',
         `${u.name} ended a ${mode} move within engagement range`);
  }
  return err;
}

/** SHOOTING. Melee doctrines still shoot — it is free — ranged ones pick best. */
function doctrineShoot(g, p, doctrine) {
  for (const u of g.live(p).slice()) {
    if (u.dead || !g.canShoot(u)) continue;
    let best = null;
    for (const ty of g.shootingTypes(u)) {
      const weps = (u.def.weapons || []).filter(w => w.type === 'R' && g.weaponUsable(u, w, ty));
      if (!weps.length) continue;
      const byTarget = new Map();
      for (const w of weps) for (const t of g.validTargets(u, w, ty)) {
        if (!byTarget.has(t)) byTarget.set(t, []);
        byTarget.get(t).push(w);
      }
      for (const [t, ws] of byTarget) {
        // AGREEMENT: a target the engine offered must still be offered by each
        // weapon it was offered for. A target list that disagrees with itself
        // between calls is a bug regardless of what the right answer is.
        for (const w of ws)
          ok(g.validTargets(u, w, ty).includes(t), 'TARGET_UNSTABLE',
             `${u.name}'s ${w.n} offered ${t.name} then withdrew it`, ty);
        const v = AI.damage(g, u, t, ws, false) * (doctrine === 'ranged' ? 1.2 : 1);
        if (!best || v > best.v) best = { v, t, ws, ty };
      }
    }
    if (!best) continue;
    ok(!best.t.dead, 'SHOOT_DEAD', `${u.name} was offered the destroyed ${best.t.name}`);
    ok(best.t.owner !== u.owner, 'SHOOT_FRIEND', `${u.name} was offered friendly ${best.t.name}`);
    u.shootType = best.ty;
    const rep = g.resolveAttacks(u, best.t, best.ws, false);
    u.shot = true;
    ok(rep && rep.blocks, 'NO_REPORT', `${u.name} shot ${best.t.name} and produced no report`);
    invariants(g, 'after shooting');
  }
}

/** CHARGING. melee: always if reachable. ranged: never. balanced: if it profits. */
function doctrineCharge(g, p, doctrine) {
  if (doctrine === 'ranged') return;
  for (const u of g.live(p).slice()) {
    if (u.dead || !g.canCharge(u)) continue;
    const near = g.chargeTargets(u);
    if (!near.length) continue;

    const r = g.rollCharge(u);
    if (r.err) continue;
    const reachable = r.reachable || g.reachableChargeTargets(u);
    if (!reachable.length) continue;

    let t = reachable[0];
    if (doctrine === 'balanced') {
      let best = null;
      for (const c of reachable) {
        const v = AI.damage(g, u, c, g.meleeLoadout(u, null), true) - 0.4 *
                  AI.damage(g, c, u, g.meleeLoadout(c, null), true);
        if (!best || v > best.v) best = { v, c };
      }
      if (!best || best.v <= 0) continue;
      t = best.c;
    }
    /* AGREEMENT: the engine listed this target as reachable with the roll it
       just made, so refusing to charge it now is a contradiction.
       commitCharge returns an OBJECT either way -- {ok:true,...} or {err,...} --
       never a bare string, so the result must be read through .err. */
    const res = g.commitCharge(u, [t]) || {};
    const err = res.err;
    ok(!err, 'CHARGE_DISAGREE',
       `${u.name}: ${t.name} was in reachableChargeTargets but commitCharge said "${err}"`);
    if (!err) {
      ok(g.isEngaged(u), 'CHARGE_NOT_ENGAGED',
         `${u.name} completed a charge on ${t.name} but is not engaged`);
      ok(g.gap(u, t) <= 2 + EPS, 'CHARGE_GAP',
         `${u.name} charged ${t.name} and ended ${g.gap(u, t).toFixed(2)}" away`);
    }
    invariants(g, 'after charge');
  }
}

/* ============================================================= stratagems */
const STRAT = new Map(STRATAGEMS.map(s => [s.id, { name: s.name, when: s.when, phase: s.phase,
                                                   tried: 0, fired: 0, poor: 0, why: new Map() }]));
/**
 * Try every stratagem that this phase allows, for whichever player is entitled
 * to use it. This is the part that would have caught the when:'foe' bug: those
 * five could never fire from the UI for months while the engine was perfectly
 * willing, and a coverage line reading "0 fired / 300 tried" says so loudly.
 */
function exerciseStratagems(g) {
  /* Order is SHUFFLED per call, because a fixed order starves the tail. Trying
     them alphabetically meant the early ones drank the CP and Crushing Impact
     reported "0 fired / 397 tried" with "not enough CP" as its commonest
     refusal -- indistinguishable, in the report, from a rule nothing can reach. */
  const order = STRATAGEMS.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (const s of order) {
    if (!(s.phase === 'any' || s.phase === g.phase)) continue;
    const player = s.when === 'foe' ? 1 - g.activePlayer : g.activePlayer;
    const mine = g.live(player), foes = g.live(1 - player);
    if (!mine.length) continue;
    const rec = STRAT.get(s.id);
    /* Not being able to AFFORD a stratagem says nothing about whether it can be
       reached, and counting those as attempts drowns the signal: doubling the
       exercise rate pushed Counteroffensive (2 CP) to "0 fired / 796 tried" with
       790 of the refusals being CP. Unaffordable is recorded separately and is
       not an attempt. */
    if (g.cp[player] < s.cp) { rec.poor++; continue; }
    /* Offer each stratagem units it could PLAUSIBLY use, not one at random.
       A single random pick makes the coverage line meaningless: Rapid Ingress
       reported "0 fired / 60 tried" purely because the unit handed to it was
       never one of the two in reserve, which looks exactly like an unreachable
       rule and is not. Reserves are included because that is where several of
       these live, and the first candidate that works is taken. */
    const pool = mine.concat(g.units.filter(x => x.owner === player && x.inReserve && !x.dead));
    const cands = [];
    for (let k = 0; k < Math.min(8, pool.length); k++) cands.push(pool[(Math.floor(rnd() * pool.length) + k) % pool.length]);
    const target = foes.length ? pick(foes) : null;

    rec.tried++;
    const before = g.cp[player];
    let err = 'no candidate unit';
    for (const unit of cands) {
      err = g.useStratagem(s.id, player, { unit, target });
      if (!err) break;
    }
    if (!err) {
      rec.fired++;
      ok(g.cp[player] === before - s.cp, 'STRAT_CP',
         `${s.name} cost ${before - g.cp[player]} CP, should cost ${s.cp}`);
    } else {
      rec.why.set(err, (rec.why.get(err) || 0) + 1);
      ok(g.cp[player] === before, 'STRAT_CP_LEAK',
         `${s.name} was refused ("${err}") but still took ${before - g.cp[player]} CP`);
    }
    invariants(g, 'after stratagem ' + s.id);
  }
}

/* ======================================================== refusal probes */
/**
 * Guards that stop guarding are invisible to a driver that only does legal
 * things, so each is asked directly for a refusal it MUST give. Run once per
 * game, in the movement phase, on a live unit.
 */
function probeRefusals(g) {
  const p = g.activePlayer;
  const mine = g.live(p), foes = g.live(1 - p);
  if (!mine.length || !foes.length || g.phase !== 'movement') return;
  const u = mine[0], foe = foes[0];

  ok(!!g.tryMove(foe, foe.x + 1, foe.y, 'normal'), 'GUARD_OWNER',
     'the inactive player was allowed to move in their opponent\'s turn');
  ok(!!g.canStandAt(u, 9999, 9999), 'GUARD_BOARD',
     'a position far off the battlefield was called legal');
  ok(!!g.canStandAt(u, foe.x, foe.y), 'GUARD_OVERLAP',
     'standing on top of an enemy unit was called legal');

  const saved = { mode: u.moveMode, x: u.x, y: u.y };
  u.moveMode = 'normal';
  ok(!!g.tryMove(u, u.x + 1, u.y, 'normal'), 'GUARD_DOUBLE_MOVE',
     'a unit that had already moved was allowed to move again');
  u.moveMode = saved.mode; u.x = saved.x; u.y = saved.y;

  // 15.01 — a stratagem nobody can pay for must be refused
  const cpSaved = g.cp[p];
  g.cp[p] = 0;
  const costly = STRATAGEMS.find(s => s.cp > 0 && (s.phase === 'any' || s.phase === g.phase)
                                   && s.when !== 'foe');
  if (costly) ok(!!g.useStratagem(costly.id, p, { unit: u }), 'GUARD_CP',
                 `${costly.name} was allowed with 0 CP`);
  g.cp[p] = cpSaved;
}

/* ================================================================== a game */
function playOne(i, over) {
  const eA = over ? null : pick(LISTS), eB = over ? null : pick(LISTS);
  const a0 = over ? over.a0 : loadList(eA), a1 = over ? over.a1 : loadList(eB);
  const doc = [classify(a0), classify(a1)];
  const seed = ((A.seed || 1) * 7919 + i * 104729) >>> 0;

  const g = new Game({ armies: [a0, a1], seed, size: 2000, rounds: 5 });
  invariants(g, 'after muster');

  // deployment is the AI's, because a doctrine has nothing to say about it and
  // a badly deployed army just ends the game early
  AI.deployAll(g);
  invariants(g, 'after deployment');

  let steps = 0, probed = false;
  while (!g.gameOver && steps++ < 400) {
    const p = g.activePlayer;
    const d = doc[p];
    if (!probed && g.phase === 'movement') { probeRefusals(g); probed = true; }
    exerciseStratagems(g);

    if (g.phase === 'movement') {
      AI.takeReserves(g, p); AI.takeDisembark(g, p);
      doctrineMove(g, p, d);
    } else if (g.phase === 'shooting') {
      doctrineShoot(g, p, d);
    } else if (g.phase === 'charge') {
      doctrineCharge(g, p, d);
    } else if (g.phase === 'fight') {
      // 12.04 alternates between players, so both policies run until it settles
      for (let k = 0; k < 400 && !g.fightStepOver(); k++) {
        const before = `${g.fightTurn}:${g.fightStep}:${g.units.filter(x => x.fought).length}`;
        AI.takeFight(g, [0, 1]);
        if (before === `${g.fightTurn}:${g.fightStep}:${g.units.filter(x => x.fought).length}`) break;
      }
      g.consolidateStep([0, 1]);
    }
    /* Again, AFTER the phase has been played. Several stratagems key on
       something having just happened -- Crushing Impact wants a MONSTER or
       VEHICLE that has just ENDED a charge -- and trying them only at the top of
       the phase means that condition is never true when they are asked. */
    exerciseStratagems(g);
    invariants(g, `end of ${g.phase} (p${p}, ${d})`);
    g.nextPhase();
  }
  ok(g.gameOver || steps < 400, 'NO_END', `game ${i} did not finish in 400 phases`);
  return { doc, vp: g.vp ? g.vp.slice() : null, rounds: g.round,
           factions: over ? over.factions : [eA.faction, eB.faction] };
}

/* =================================================================== main */
if (A.list) {
  console.log(`${LISTS.length} premade lists\n`);
  const tally = {};
  for (const e of LISTS) {
    const c = classify(loadList(e));
    tally[c] = (tally[c] || 0) + 1;
    console.log(`  ${e.faction.slice(0, 26).padEnd(26)} stored=${String(e.archetype).padEnd(9)} measured=${c}`);
  }
  console.log('\n ', JSON.stringify(tally));
  process.exit(0);
}

const games = [];
const t0 = Date.now();

async function main() {
  let over = null;
  if (A.meta) {
    const corpus = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'meta', 'lists.json'), 'utf8')).lists;
    const want = String(A.meta).split(',').map(x => x.trim()).filter(Boolean);
    const chosen = want.map(name => {
      const hits = corpus.filter(x => String(x.player).toLowerCase().includes(name.toLowerCase()));
      if (!hits.length) { console.error(`no cached list for "${name}"`); process.exit(2); }
      return hits.sort((a, b) => (b.record[0] - b.record[1]) - (a.record[0] - a.record[1]))[0];
    });
    const built = [];
    for (const e of chosen) built.push(await loadMeta(e));

    console.log('META LISTS');
    for (const b of built) {
      const miss = b.report.missing || [];
      console.log(`  ${b.entry.player} — ${b.entry.faction}, record ${JSON.stringify(b.entry.record)}, ` +
                  String(b.entry.date).slice(0, 10));
      console.log(`    ${b.report.matched}/${b.army.units.length} datasheets matched, ` +
                  `${b.report.pairings || 0} stated pairings, doctrine ${classify(b.army)}` +
                  (miss.length ? `, MISSING: ${miss.join(', ')}` : ''));
    }
    console.log('');
    over = { a0: built[0].army, a1: built[1].army,
             factions: [built[0].entry.faction, built[1].entry.faction] };
  }

  console.log(`validate: ${A.n} games, seed ${A.seed || 'default'}\n`);
  for (let i = 0; i < A.n; i++) {
    games.push(playOne(i, over));
    process.stdout.write(`\r  played ${i + 1}/${A.n}`);
  }
  console.log(`\r  played ${A.n} games in ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
  report();
}

function report() {
/* ---- doctrine sanity: did the doctrines actually behave differently? ---- */
const byDoc = {};
for (const gm of games) gm.doc.forEach((d, p) => {
  byDoc[d] = byDoc[d] || { n: 0, vp: 0 };
  byDoc[d].n++; byDoc[d].vp += gm.vp ? gm.vp[p] : 0;
});
console.log('DOCTRINES');
for (const d of Object.keys(byDoc).sort())
  console.log(`  ${d.padEnd(9)} ${String(byDoc[d].n).padStart(3)} armies   mean VP ${(byDoc[d].vp / byDoc[d].n).toFixed(1)}`);

/* ---- stratagem coverage: the zeros are the interesting rows ---- */
console.log('\nSTRATAGEM COVERAGE  (a zero after many tries is the shape of an unreachable rule)');
const rows = [...STRAT.values()].sort((a, b) => a.fired - b.fired || b.tried - a.tried);
for (const r of rows) {
  const top = [...r.why.entries()].sort((a, b) => b[1] - a[1])[0];
  /* Flag a zero only once there have been enough real chances for it to mean
     something. Counteroffensive costs 2 CP and got 2 affordable attempts in 40
     games -- "never fired" out of two is noise, not a finding. */
  const flag = r.fired === 0 && r.tried >= 20 ? '  <-- NEVER FIRED' : '';
  console.log(`  ${r.name.padEnd(22)} ${String(r.fired).padStart(4)} fired / ${String(r.tried).padStart(5)} affordable` +
              (r.poor ? ` (+${r.poor} unaffordable)` : '') +
              `  ${r.when === 'foe' ? "[opponent's turn]" : ''}${flag}` +
              (r.fired === 0 && top ? `
      commonest refusal: ${top[0]} (${top[1]}x)` : ''));
}

/* ---- the verdict ---- */
console.log('\nCHECKS');
if (!seen.size) {
  console.log('  no violations');
} else {
  const codes = [...seen.entries()].sort((a, b) => b[1] - a[1]);
  for (const [code, n] of codes) console.log(`  ${String(n).padStart(5)}  ${code}`);
  console.log(`\n${V.length} recorded (${A.verbose ? 'all' : 'first 3 per code'}):`);
  const shown = new Map();
  for (const v of V) {
    const c = shown.get(v.code) || 0;
    if (!A.verbose && c >= 3) continue;
    shown.set(v.code, c + 1);
    console.log(`  [${v.code}] ${v.msg}${v.extra ? '  (' + v.extra + ')' : ''}`);
  }
}
console.log(`\nseed ${A.seed || 'default'} — rerun with --seed ${A.seed || 0x2545F491} to reproduce`);
process.exit(seen.size ? 1 : 0);
}

main().catch(e => { console.error(e.stack); process.exit(2); });
