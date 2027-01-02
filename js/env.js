/* =====================================================================
   env.js — a reinforcement-learning environment over the engine
   ---------------------------------------------------------------------
   reset() / step(action) / legalActions(), plus a fixed-width observation.
   No policy lives here; this is the interface a learner drives.

   THE SHAPE OF THE PROBLEM, and the three decisions it forces:

   1. THE ACTION SPACE IS NOT FLAT. A turn is "pick a unit, pick what it
      does, pick the parameters" — and movement's parameter is a POSITION on
      a 60x44 board, which is continuous. Discretising the board directly
      gives thousands of mostly-illegal actions.

      Instead the action is a (unit, option) pair drawn from a per-unit
      candidate list, and the candidates come from AI.candidates() — the same
      generator the scripted opponent scores. That is 12 directions x 4
      distances plus one straight at each objective, so the agent chooses
      among ~50 concrete moves rather than learning continuous control. It
      also means the agent and the baseline see the same choice set, which is
      what makes "did it beat the greedy scorer" a fair question.

   2. EVERY ACTION MUST CARRY A MASK. The engine already answers legality
      (canStandAt, validTargets, canCharge, canFightNow), so the mask is read
      off the engine rather than learned. An agent that has to discover the
      rules by being refused wastes most of its samples.

   3. ONE AGENT, ONE SEAT. The opponent is whatever policy you pass in —
      js/ai.js by default. Self-play is the same thing with a learner on both
      seats, so nothing here assumes which.

   Determinism comes from the seeded Game (see the dice block in engine.js):
   env.reset(seed) replays exactly, and many envs in one process stay
   independent because each Game owns its stream.
   ===================================================================== */

const ENV = (() => {

  /* ------------------------------------------------------------ config */
  const MAX_UNITS = 32;        // per side; observation is padded to this
  const UNIT_FEATS = 18;
  const GLOBAL_FEATS = 12;
  const MAX_OBJ = 8;
  const OBJ_FEATS = 5;

  const OBS_SIZE = GLOBAL_FEATS + MAX_OBJ * OBJ_FEATS + MAX_UNITS * 2 * UNIT_FEATS;

  /* ------------------------------------------------------- observation */
  /**
   * A fixed-width float vector. Everything is scaled into roughly [-1, 1]:
   * unnormalised inches and wound counts on the same vector as a phase flag
   * make the first layer do work that belongs in the encoding.
   *
   * Padded rather than ragged because a fixed width is what a plain MLP wants.
   * A set encoder over live units would be better and is a drop-in change --
   * the per-unit block below is already the per-element feature vector.
   */
  function encode(g, me) {
    const o = new Float32Array(OBS_SIZE);
    let k = 0;
    const foe = 1 - me;

    // ---- global
    const phaseIdx = Game.PHASES.indexOf(g.phase);
    for (let i = 0; i < 5; i++) o[k++] = phaseIdx === i ? 1 : 0;
    o[k++] = g.round / (g.maxRounds || 5);
    o[k++] = g.activePlayer === me ? 1 : 0;
    o[k++] = (g.vp[me] - g.vp[foe]) / 50;
    o[k++] = g.vp[me] / 100;
    o[k++] = (g.cp[me] || 0) / 10;
    o[k++] = g.firstPlayer === me ? 1 : 0;
    o[k++] = g.fightStep === 'ff' ? 1 : (g.fightStep === 'remaining' ? 0.5 : 0);

    // ---- objectives
    for (let i = 0; i < MAX_OBJ; i++) {
      const ob = g.objectives[i];
      if (!ob) { k += OBJ_FEATS; continue; }
      o[k++] = ob.x / g.w * 2 - 1;
      o[k++] = ob.y / g.h * 2 - 1;
      o[k++] = ob.held === me ? 1 : ob.held === foe ? -1 : 0;
      o[k++] = ob.razed ? 1 : 0;
      o[k++] = ob.homeOf === me ? 1 : ob.homeOf === foe ? -1 : 0;
    }

    // ---- units, mine then theirs
    for (const side of [me, foe]) {
      const us = g.units.filter(u => u.owner === side && !u.merged);
      for (let i = 0; i < MAX_UNITS; i++) {
        const u = us[i];
        if (!u) { k += UNIT_FEATS; continue; }
        const d = u.def;
        o[k++] = u.dead ? 0 : 1;
        o[k++] = u.deployed ? 1 : 0;
        o[k++] = u.inReserve ? 1 : 0;
        o[k++] = u.dead ? 0 : (u.x / g.w * 2 - 1);
        o[k++] = u.dead ? 0 : (u.y / g.h * 2 - 1);
        o[k++] = u.models / Math.max(1, d.models);
        o[k++] = u.wounds / Math.max(1, d.w);
        o[k++] = Math.min(1, (d.m || 6) / 14);
        o[k++] = Math.min(1, (d.t || 4) / 12);
        o[k++] = Math.min(1, (d.sv || 4) / 7);
        o[k++] = Math.min(1, (d.oc || 1) / 6);
        o[k++] = u.battleShocked ? 1 : 0;
        o[k++] = u.moveMode ? 1 : 0;
        o[k++] = u.shot ? 1 : 0;
        o[k++] = (u.charged || u.chargeAttempted) ? 1 : 0;
        o[k++] = u.fought ? 1 : 0;
        o[k++] = g.isEngaged(u) ? 1 : 0;
        o[k++] = Math.min(1, (g.unitOC(u) || 0) / 12);
      }
    }
    return o;
  }

  /* ----------------------------------------------------- action space */
  /**
   * The legal actions for the side to act, as a flat list.
   *
   * Each entry is a plain object the learner never has to interpret -- it
   * picks an index, step() applies it. The index is NOT stable across calls,
   * which is why legalActions() must be read every step; a fixed global action
   * table would need the board discretised, which is the thing being avoided.
   */
  function legalActions(g, me) {
    const acts = [];
    if (g.gameOver) return acts;

    if (g.phase === 'fight') {
      for (const u of g.units) {
        if (u.owner !== me || !g.canFightNow(u)) continue;
        const foes = g.engagedWith(u);
        /* Eligible to fight with nobody in reach (its target died, or it charged
           and the enemy fell back out). js/ai.js spends that activation with
           markFought(); without the same option here the learner could only pass,
           the unit stayed pending, and the Fight phase never ended. */
        if (!foes.length) { acts.push({ kind: 'skipFight', uid: u.uid }); continue; }
        for (const t of foes) acts.push({ kind: 'fight', uid: u.uid, target: t.uid });
      }
      if (g.canPassFight(me)) acts.push({ kind: 'passFight' });
      if (!acts.length) acts.push({ kind: 'endPhase' });
      return acts;
    }

    if (g.activePlayer !== me) return [{ kind: 'endPhase' }];

    if (g.phase === 'movement') {
      /* 18.04 — an embarked unit is not in live(), because it is not on the
         battlefield, but it is still one of this player's decisions: getting
         out is a move, and one the agent has to be able to express. */
      for (const u of g.units) {
        if (u.owner !== me || u.dead || u.merged || !u.embarkedIn) continue;
        const mode = g.disembarkMode(u);        // asked once: it walks the unit list
        if (!mode) continue;
        const t = u.embarkedIn;
        const reach = mode === 'combat' ? 6 : 3;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const x = t.x + Math.cos(a) * reach * 0.8, y = t.y + Math.sin(a) * reach * 0.8;
          if (g.disembarkLegal(u, x, y, mode)) continue;
          acts.push({ kind: 'disembark', uid: u.uid, x, y });
        }
      }
      for (const u of g.live(me)) {
        if (u.moveMode) continue;
        // 23.02 — an AIRCRAFT has no move to offer; it arrives by ingress only
        if (g.isAircraft(u)) continue;
        /* 21.03 — taking to the skies is its own action for the same reason the
           advance roll is: it changes what the following moves cost (2" off the
           maximum) and which of them are legal (through terrain), so it cannot
           be folded into a destination. Offered only while it would buy
           something -- a FLYING unit that no wall is standing in front of would
           just be paying 2" for nothing. */
        if (g.canFly(u) && !u.skies && blockedByTerrain(g, u)) acts.push({ kind: 'skies', uid: u.uid });
        acts.push({ kind: 'stay', uid: u.uid });
        /* F2 formations. Without these the agent can never change shape, while
           the engine and the scripted opponent both do -- it would be
           handicapped by construction, and a human demonstration that formed up
           could not even be expressed in the action space.

           Facing is DERIVED (toward the nearest enemy) rather than offered as a
           free parameter. Five formations times eight facings per unit would
           multiply the action count by forty for a choice the greedy AI already
           makes this way. */
        if (!g.isEngaged(u)) {
          const foe = g.live(1 - me).reduce((b, e) => {
            const d = g.gap(u, e); return (!b || d < b.d) ? { e, d } : b; }, null);
          const aim = foe ? Math.atan2(foe.e.y - u.y, foe.e.x - u.x) + Math.PI / 2 : (u.facing || 0);
          /* Try a FEW facings, not one. legalFormations tests fit at a single
             angle, so a line that does not fit broadside to the enemy was simply
             not offered even where turning it 90 degrees would have fitted --
             which is most of what a player does with a line. Offering each shape
             at the first facing that fits keeps the action count at one per
             formation while making the shape reachable. */
          const facings = [aim, aim + Math.PI / 2, aim + Math.PI / 4, aim - Math.PI / 4];
          const seen = new Set();
          for (const facing of facings) {
            for (const f of g.legalFormations(u, facing)) {
              if (seen.has(f)) continue;
              seen.add(f);
              acts.push({ kind: 'formation', uid: u.uid, formation: f, facing });
            }
          }
        }
        /* An engaged unit may only Fall Back (or stay). Offering it a normal
           move was the last mask leak -- 623 refusals in a 12-episode sweep,
           because most units spend the late game in combat. */
        if (g.isEngaged(u)) {
          const cs = (typeof AI !== 'undefined' && AI.candidates) ? AI.candidates(g, u, 'normal') : [];
          // 21.03 — a fall back can be made in the skies too, and costs the same 2"
          const allow = Math.max(0, u.def.m - (u.skies ? 2 : 0));
          for (let i = 0; i < cs.length; i++) {
            if (Math.hypot(cs[i].x - u.x, cs[i].y - u.y) > allow + 1e-9) continue;
            if (g.canStandAt(u, cs[i].x, cs[i].y)) continue;
            if (g.pathCrossesDense(u, u.x, u.y, cs[i].x, cs[i].y)) continue;
            /* 03.01 — and not THROUGH an enemy. An Ordered Retreat may not; a
               Desperate Escape may, but the mask offers the safe mode. */
            /* 17.01's pass-through is for a NORMAL or ADVANCE move only, so the
               mode has to travel with the question -- without it a MONSTER was
               offered a fall back straight through the unit it was falling back
               from, and tryMove then refused it. */
            if (g.pathCrossesEnemy(u, u.x, u.y, cs[i].x, cs[i].y, { mode: 'fallback' })) continue;
            acts.push({ kind: 'move', uid: u.uid, mode: 'fallback', x: cs[i].x, y: cs[i].y });
          }
          continue;
        }
        // the scripted opponent's own candidate set, so both see one choice set
        /* 09.02 — and once the roll is made the move type is chosen: the unit advances. Normal
           moves were still offered after the roll, which let a policy look at the die and then
           decide whether it had advanced. */
        const modes = u.advanceRoll ? [] : ['normal'];
        /* Advance is a TWO-STEP decision, because the D6 is rolled before the
           move is committed and the engine enforces the real roll. Enumerating
           advance candidates against an assumed roll produced actions the mask
           called legal and tryMove then refused with `too far -- 11.5" of 11"`.
           So: offer the roll as its own action, and only enumerate advance
           destinations once the roll is known. That is also the real sequence. */
        if (u.advanceRoll) modes.push('advance');
        else acts.push({ kind: 'advanceRoll', uid: u.uid });
        for (const mode of modes) {
          const cs = (typeof AI !== 'undefined' && AI.candidates) ? AI.candidates(g, u, mode) : [];
          let allow = mode === 'advance' ? u.def.m + u.advanceRoll : u.def.m;
          if (u.skies) allow = Math.max(0, allow - 2);          // 21.03
          /* 13.06 — a unit standing on a firing deck pays the DESCENT out of the
             same allowance, so its horizontal reach shrinks by its own height.
             Offering the full distance leaked a mask refusal the moment decks
             existed: "too far -- 9.0 of 6 (including 3.0 climbed)". */
          if (!u.skies) allow = Math.max(0, allow - (u.z || 0));
          for (let i = 0; i < cs.length; i++) {
            if (Math.hypot(cs[i].x - u.x, cs[i].y - u.y) > allow + 1e-9) continue;
            if (g.canStandAt(u, cs[i].x, cs[i].y)) continue;
            /* 13.06 — the destination being clear is not enough: a unit that
               cannot enter dense terrain cannot cross it either, and offering
               the far side of a wall was a fresh mask leak (26 refusals in a
               12-episode sweep) the moment the engine started checking paths. */
            if (g.pathCrossesDense(u, u.x, u.y, cs[i].x, cs[i].y)) continue;
            // 03.01 — a base cannot be moved through an enemy model
            if (g.pathCrossesEnemy(u, u.x, u.y, cs[i].x, cs[i].y, { mode })) continue;
            acts.push({ kind: 'move', uid: u.uid, mode, x: cs[i].x, y: cs[i].y });
          }
        }
        /* 13.06 MOVING VERTICALLY. A climb is an ordinary move that ends where
           it started, higher or lower, and 13.06 charges its height against the
           allowance. It has to be OFFERED or the seat cannot express it: js/ui.js
           and js/ai.js both gained a climb when height landed and this did not,
           which is the half-wired shape that left five stratagems unreachable
           for months. Without it an agent can never take a firing deck, and
           22.05 plunging fire is invisible to the policy. */
        const deck = g.deckAt(u.x, u.y);
        if (deck > 0 && g.canClimb(u)) {
          const up = (u.z || 0) < deck;
          if (deck <= (u.def.m || 0))
            acts.push({ kind: 'move', uid: u.uid, mode: 'normal',
                        x: u.x, y: u.y, opts: { climb: up } });
        }
      }
    } else if (g.phase === 'shooting') {
      /* 16.01 — an Objective Action is a decision made in the Shooting phase
         INSTEAD of shooting, and the RL seat could not make it: startAction had
         one caller in the whole repo, js/ai.js. On the cards whose scoring
         depends on actions, the agent was playing a different game from its
         opponent. */
      for (const u of g.live(me)) {
        const opts = g.availableActions(u);
        for (let i = 0; i < Math.min(opts.length, 3); i++) {
          acts.push({ kind: 'action', uid: u.uid, idx: i });
        }
      }
      for (const u of g.live(me)) {
        if (!g.canShoot(u)) continue;
        const weps = u.def.weapons.filter(w => w.type === 'R' && g.weaponUsable(u, w));
        const seen = new Set();
        for (const w of weps)
          for (const t of g.validTargets(u, w))
            if (!seen.has(t.uid)) { seen.add(t.uid); acts.push({ kind: 'shoot', uid: u.uid, target: t.uid }); }
      }
    } else if (g.phase === 'charge') {
      for (const u of g.live(me)) {
        if (!g.canCharge(u)) continue;
        for (const t of g.chargeTargets(u)) acts.push({ kind: 'charge', uid: u.uid, target: t.uid });
      }
    }
    acts.push({ kind: 'endPhase' });
    return acts;
  }

  /**
   * Is any candidate destination on the far side of dense terrain? That is the
   * only thing taking to the skies buys, so it is the only thing that makes the
   * action worth offering.
   */
  function blockedByTerrain(g, u) {
    const cs = (typeof AI !== 'undefined' && AI.candidates) ? AI.candidates(g, u, 'normal') : [];
    for (let i = 0; i < cs.length; i++)
      if (g.pathCrossesDense(u, u.x, u.y, cs[i].x, cs[i].y)) return true;
    return false;
  }

  /* ------------------------------------------------------------- apply */
  function apply(g, me, a) {
    const by = uid => g.units.find(u => u.uid === uid);
    switch (a.kind) {
      case 'stay':      { const u = by(a.uid); if (u) g.remainStationary(u); return null; }
      case 'advanceRoll': { const u = by(a.uid); if (u) g.rollAdvance(u); return null; }
      case 'formation': { const u = by(a.uid); return u ? g.setFormation(u, a.formation, a.facing) : 'no unit'; }
      case 'move':      { const u = by(a.uid); return u ? g.tryMove(u, a.x, a.y, a.mode, a.opts || {}) : 'no unit'; }
      case 'skies':     { const u = by(a.uid); return u ? g.takeToTheSkies(u, a.on !== false) : 'no unit'; }
      case 'disembark': { const u = by(a.uid); return u ? g.disembark(u, a.x, a.y) : 'no unit'; }
      case 'action': {                                   // 16.01
        const u = by(a.uid);
        if (!u) return 'no unit';
        const opts = g.availableActions(u);
        const pick = opts[a.idx || 0];
        return pick ? g.startAction(u, pick.target) : 'no action available';
      }
      case 'shoot': {
        const u = by(a.uid), t = by(a.target);
        if (!u || !t) return 'no unit';
        const use = u.def.weapons.filter(w => w.type === 'R' && g.weaponUsable(u, w) &&
                                              g.validTargets(u, w).includes(t));
        if (!use.length) return 'no weapon can reach';
        g.resolveAttacks(u, t, use, false); u.shot = true; return null;
      }
      case 'charge': {
        const u = by(a.uid), t = by(a.target);
        if (!u || !t) return 'no unit';
        g.rollCharge(u);
        const res = g.commitCharge(u, [t]);
        /* commitCharge returns {err} objects, and a charge that rolls short is
           a LEGAL play with a bad outcome, not an illegal action -- declaring a
           charge you might fail is part of the game. Report it as an outcome so
           it does not read as a mask leak. */
        if (res && res.err) return { failed: res.err };
        return null;
      }
      case 'fight': {
        const u = by(a.uid), t = by(a.target);
        if (!u || !t) return 'no unit';
        g.resolveMelee(u, [t], g.bestMelee(u));
        g.markFought(u);
        return null;
      }
      case 'skipFight': { const u = by(a.uid); if (!u) return 'no unit'; g.markFought(u); return null; }
      case 'passFight': return g.passFight(me);
      case 'endPhase':  g.nextPhase(); return null;
      default:          return 'unknown action';
    }
  }

  /* --------------------------------------------------------------- env */
  class Env {
    /**
     * @param opts.armies    [armyA, armyB]
     * @param opts.seat      which side the learner plays (default 0)
     * @param opts.opponent  fn(g, sides) driving the other seat; defaults to js/ai.js
     * @param opts.cfg       extra Game config (mission, deployment, layout, rounds)
     */
    constructor(opts = {}) {
      this.opts = opts;
      this.seat = opts.seat || 0;
      this.maxSteps = opts.maxSteps || 2000;
    }

    reset(seed) {
      const o = this.opts, cfg = o.cfg || {};
      this.g = new Game(Object.assign({
        size: 2000, rounds: 5,
        missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
      }, cfg, {
        seed: seed == null ? cfg.seed : seed,
        armies: [JSON.parse(JSON.stringify(o.armies[0])), JSON.parse(JSON.stringify(o.armies[1]))],
      }));
      // deployment is not part of the decision problem yet; the scripted
      // deployer places both sides so an episode starts at battle round 1
      if (typeof AI !== 'undefined') AI.deployAll(this.g);
      this.steps = 0;
      this.lastVp = this.g.vp.slice();
      this._runOpponent();
      return this.observe();
    }

    observe() { return encode(this.g, this.seat); }
    legalActions() { return legalActions(this.g, this.seat); }
    get done() { return !!this.g.gameOver || this.steps >= this.maxSteps; }

    /** Let the other seat act until it is our turn again, or the game ends. */
    _runOpponent() {
      const g = this.g, foe = 1 - this.seat;
      const drive = this.opts.opponent ||
        ((gg, sides) => { if (typeof AI !== 'undefined') AI.takePhase(gg, sides); });
      let guard = 0;
      while (!g.gameOver && guard++ < 200) {
        const mineToAct = (g.phase === 'fight')
          ? legalActions(g, this.seat).some(a => a.kind !== 'endPhase')
          : g.activePlayer === this.seat;
        if (mineToAct) return;
        drive(g, [foe]);
        g.nextPhase();
      }
    }

    /**
     * Apply one action. Reward is the change in VP differential, which is
     * dense enough to learn from -- the missions score every turn -- and sums
     * over an episode to the final margin, so it cannot be farmed.
     */
    step(index) {
      const acts = this.legalActions();
      const a = acts[index] || { kind: 'endPhase' };
      const err = apply(this.g, this.seat, a);
      this.steps++;
      if (a.kind === 'endPhase') this._runOpponent();

      const g = this.g, foe = 1 - this.seat;
      const now = (g.vp[this.seat] - g.vp[foe]);
      const was = (this.lastVp[this.seat] - this.lastVp[foe]);
      this.lastVp = g.vp.slice();
      return {
        obs: this.observe(),
        reward: (now - was) / 10,
        done: this.done,
        info: { illegal: !!err && typeof err === 'string',
                failed: (err && err.failed) || null,
                error: (typeof err === 'string' ? err : (err && err.failed)) || null, action: a,
                vp: g.vp.slice(), round: g.round, phase: g.phase },
      };
    }
  }

  return { Env, encode, legalActions, apply, OBS_SIZE, MAX_UNITS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ENV;
