/* =====================================================================
   ai.js — an opponent that plays to the mission
   ---------------------------------------------------------------------
   Everything upstream of this file is scaffolding for one question: is my
   list any good? `tools/simulate.js` could already play real tournament
   lists head to head, but both sides acted at random, so the win rates
   were noise. This is the piece that turns them into a measurement.

   It is a GREEDY heuristic, not a search. Each phase it scores the options
   in front of it and takes the best one, with no lookahead and no model of
   what the opponent will do next. That is deliberate: the engine already
   exposes a clean action API (tryMove / validTargets / resolveAttacks /
   rollCharge / commitCharge / canFightNow), so a greedy scorer is cheap to
   write, cheap to run in a 200-game batch, and — the part that matters —
   beats random play by a margin large enough to be obviously not noise.
   A search can replace the policy later without touching the interface.

   The valuation is the one the glidepath proposed:

       value = objective control + expected damage dealt - expected damage taken

   WHAT IT DOES NOT DO
   -------------------
   * No lookahead. It will happily walk into a countercharge.
   * No target priority across units. Each unit picks its own best target,
     so two units may overkill one thing while ignoring another. The
     overkill CAP below softens this but does not solve it.
   * No stratagems, no CP economy.
   * It does not read the primary mission. It plays generic objective
     control, which is right for most of the 25 cards and wrong for the
     ones that ask for something specific (kill in a zone, hold your
     opponent's home). Mission-aware play is the obvious next increment.
   * Damage estimates ignore cover and most conditional abilities. They are
     good enough to rank targets, which is all they are used for.
   ===================================================================== */

const AI = (() => {

  /* Randomness here draws from the game's THINKING stream (g.thinkRand), never Math.random and
     never the dice (g.rand). The AI's own sampling -- candidate positions, deployment spots,
     ingress points -- is part of what makes a game turn out the way it does, so it is seeded
     with the battle; but it is not a roll, and it used to be drawn from the dice stream, which
     made the next roll of the battle depend on how many spots the AI had looked at. */
  const think = g => g.thinkRand || g.rand || Math.random;

  /* ---------------------------------------------------------------- dice */
  /* A d6 roll of 1 always fails and a 6 always succeeds, so every
     probability here is clamped into [1/6, 5/6] by construction. */
  const pRoll = n => (7 - Math.max(2, Math.min(6, n))) / 6;
  const CRIT = 1 / 6;

  function avgDice(expr) {
    // "D6+1" / "2D3" / "3" -> mean. Mirrors parseDice in engine.js.
    const s = String(expr == null ? 1 : expr).trim().toUpperCase();
    const m = /^(\d*)D(\d+)\s*([+-]\s*\d+)?$/.exec(s);
    if (!m) { const v = parseFloat(s); return isNaN(v) ? 1 : v; }
    const n = m[1] ? +m[1] : 1, sides = +m[2];
    const flat = m[3] ? +m[3].replace(/\s+/g, '') : 0;
    return n * (sides + 1) / 2 + flat;
  }

  /**
   * Mean of min(damage, cap): what one unsaved attack removes from a model with `cap` wounds
   * left. "D6+1" against a 2-wound model is 2, not 4.5. `add` is a flat change made before the
   * cap (Melta's bonus, a -1 Damage ability), and the result is never below 1 unless cap is.
   */
  function avgCapped(expr, cap, add) {
    const s = String(expr == null ? 1 : expr).trim().toUpperCase();
    const m = /^(\d*)D(\d+)\s*([+-]\s*\d+)?$/.exec(s);
    const lim = v => Math.min(cap, Math.max(1, v + (add || 0)));
    if (!m) { const v = parseFloat(s); return lim(isNaN(v) ? 1 : v); }
    const n = Math.min(3, m[1] ? +m[1] : 1), sides = +m[2];
    const flat = m[3] ? +m[3].replace(/\s+/g, '') : 0;
    let sum = 0, count = 0;
    const walk = (k, acc) => {
      if (k === n) { sum += lim(acc + flat); count++; return; }
      for (let f = 1; f <= sides; f++) walk(k + 1, acc + f);
    };
    walk(0, 0);
    return sum / count;
  }

  /* Whose decision is being made right now. The damage model is asked about both sides -- what
     I deal and what I take -- by whichever seat is choosing, so a per-seat switch on it has to
     follow the chooser, not the attacker. Set wherever a seat starts deciding. */
  let DECIDER = 0;
  /** Is this game playing the army rules (js/armyrules.js)? Nothing below asks that file anything unless it is. */
  const RULES_ON = g => !!(g && g.rules && typeof ARMY_RULES !== 'undefined');
  function capOn() {
    const m = CFG.modelCap;
    return Array.isArray(m) ? !!m[DECIDER] : !!m;
  }

  const has = (w, k) => (w.kw || []).some(x => x.toUpperCase().startsWith(k.toUpperCase()));
  function kwNum(w, name) {
    const k = (w.kw || []).find(x => x.toUpperCase().startsWith(name.toUpperCase()));
    if (!k) return 0;
    const m = /(\d+)\s*$/.exec(k);
    return m ? +m[1] : 1;
  }
  function woundOn(S, T) {
    if (S >= 2 * T) return 2;
    if (S > T) return 3;
    if (S === T) return 4;
    if (S * 2 <= T) return 6;
    return 5;
  }

  /* ------------------------------------------------------- damage model */
  /**
   * Expected damage from one weapon, as a mean. Deliberately analytic rather
   * than simulated: this is called for every attacker/target pair every phase
   * and a Monte Carlo estimate would dominate the runtime of a batch.
   *
   * Modelled: attack count, hit/wound/save/invulnerable, AP, Torrent,
   * Sustained Hits, Lethal Hits, Devastating Wounds, Twin-linked, Anti-X,
   * Melta, Feel No Pain. Not modelled: cover, and anything conditional on
   * datasheet ability text.
   */
  function weaponDamage(g, att, tgt, w, melee) {
    let ac;
    try { ac = g.attackCount(att, w, tgt, undefined, true); } catch (e) { return 0; }      // the average: the AI never rolls the game's dice
    if (!ac || !ac.total) return 0;
    const attacks = ac.total;

    let S = w.s;
    if (melee && att.charged && (att.def.abilities || []).some(a => /add 1 to its Strength/i.test(a.d))) S += 1;

    // hits
    let hits, crits;
    /* What the engine's effect system adds to the dice themselves -- a modifier to the hit or
       wound roll, a re-roll -- rides on the weapon as `_fx`. This estimate never read it: it saw
       Strength, AP and granted abilities and nothing else. It reads it in a game that plays the
       army rules, where two stances are nothing BUT such effects; doing so everywhere moves every
       seeded game and is a change for its own entry. */
    const fxd = (RULES_ON(g) && w._fx) ? w._fx : null;
    if (has(w, 'Torrent')) { hits = attacks; crits = 0; }
    else {
      let p = pRoll(Math.max(2, Math.min(6, w.sk - (fxd ? Math.max(-1, Math.min(1, fxd.hit || 0)) : 0))));
      if (fxd && fxd.rrHit) p += (fxd.rrHit === 'all' ? (1 - p) : 1 / 6) * p;
      crits = attacks * CRIT;
      hits = attacks * p;
      const sus = kwNum(w, 'Sustained Hits');
      if (sus) hits += crits * sus;
    }

    // wounds
    const T = (tgt.def && tgt.def.t) || 4;
    let need = woundOn(S, T);
    if (has(w, 'Lance') && att.charged) need -= 1;
    if (fxd && fxd.wound) need = Math.max(2, Math.min(6, need - Math.max(-1, Math.min(1, fxd.wound))));
    let pW = pRoll(need);
    if (has(w, 'Twin-linked')) pW = pW + (1 - pW) * pW;      // one reroll
    else if (fxd && fxd.rrWound) pW += (fxd.rrWound === 'all' ? (1 - pW) : 1 / 6) * pW;

    // Anti-X raises the critical-wound threshold against a matching keyword
    const anti = (w.kw || []).map(k => /^Anti-(.+?)\s+(\d)\+?$/i.exec(k)).find(Boolean);
    let pCritW = CRIT;
    if (anti && (tgt.def.kw || []).includes(anti[1].toUpperCase())) pCritW = pRoll(+anti[2]);

    let normalWounds, mortalWounds = 0;
    const lethal = has(w, 'Lethal Hits');
    const effHits = lethal ? hits - crits : hits;
    if (has(w, 'Devastating Wounds')) {
      mortalWounds = effHits * pCritW;
      normalWounds = effHits * Math.max(0, pW - pCritW) + (lethal ? crits : 0);
    } else {
      normalWounds = effHits * pW + (lethal ? crits : 0);
    }

    // saves — read off the group that will actually be allocated to
    const grp = (g.currentGroup && g.currentGroup(tgt)) || null;
    const sv = grp ? grp.sv : (tgt.def.sv || 4);
    let inv = grp ? (grp.inv || 0) : (tgt.def.inv || 0);
    if (RULES_ON(g) && tgt.owner != null) inv = ARMY_RULES.inv(g, tgt, inv);
    let saveNeed = Math.min(7, Math.max(2, sv + (w.ap || 0)));
    if (inv && inv < saveNeed) saveNeed = inv;
    const pFail = saveNeed > 6 ? 1 : 1 - pRoll(saveNeed);

    let dmg = avgDice(w.d);
    if (has(w, 'Melta') && !melee && g.gap(att, tgt) <= (w.rng || 0) / 2) dmg += kwNum(w, 'Melta');
    if ((tgt.def.abilities || []).some(a => /subtract 1 from the Damage/i.test(a.d))) dmg = Math.max(1, dmg - 1);
    /* H7 -- A WOUND DOES NOT CARRY OVER. 05.04 allocates each attack to one model and loses the
       excess, and the engine does exactly that; this model multiplied wounds by mean Damage as
       if a lascannon's six could be spent on three Berzerkers. Measured over every volley of 12
       games on the published boards, shooting into squads of 1-3 wound models delivered 0.54 of
       what this function promised, while melee and shooting into big models delivered 0.89-0.96.
       The bias is one-sided: it only ever flatters multi-damage guns pointed at infantry. */
    if (capOn()) {
      const per = Math.max(1, (grp && grp.w) || (tgt.def && tgt.def.w) || 1);
      let add = 0;
      if (has(w, 'Melta') && !melee && g.gap(att, tgt) <= (w.rng || 0) / 2) add += kwNum(w, 'Melta');
      if ((tgt.def.abilities || []).some(a => /subtract 1 from the Damage/i.test(a.d))) add -= 1;
      dmg = avgCapped(w.d, per, add);
    }

    let total = (normalWounds * pFail + mortalWounds) * dmg;

    const fnp = tgt.def.fnp || 0;
    if (fnp) total *= (1 - pRoll(fnp));
    return total;
  }

  /** Expected damage from a whole loadout. */
  function damage(g, att, tgt, weapons, melee) {
    let t = 0;
    const vs = (typeof Game !== 'undefined' && Game.weaponVs) ? Game.weaponVs : (w => w);
    const fx = (g && g.fxWeapon) ? (w => g.fxWeapon(att, tgt, w, melee)) : (w => w);   // S, AP and granted abilities
    for (const w of weapons) t += weaponDamage(g, att, tgt, fx(vs(w, tgt)), melee);
    return t;
  }

  const remainingWounds = u => {
    const gs = (typeof Game !== 'undefined' && Game.ensureGroups) ? Game.ensureGroups(u) : (u.groups || []);
    return gs.reduce((s, x) => s + Math.max(0, (x.n - 1) * x.w + x.cur), 0) || (u.models * u.def.w) || 1;
  };

  /* ---------------------------------------------------------- valuation */
  /** A generic "how dangerous is this unit" number, used to rank what to kill. */
  function threat(g, u) {
    if (u._aiThreat != null) return u._aiThreat;
    const dummy = { def: { t: 5, sv: 3, inv: 0, kw: [], abilities: [], fnp: 0, w: 2, models: 5 },
                    models: 5, groups: null, x: u.x, y: u.y, radius: 1, owner: 1 - u.owner };
    let t = 0;
    for (const w of (u.def.weapons || [])) {
      // range/LoS-free estimate; only used for ranking
      try { t += weaponDamage(g, u, dummy, w, w.type === 'M'); } catch (e) { /* ignore */ }
    }
    u._aiThreat = t;
    return t;
  }

  /**
   * Does this unit do its work in melee? Judged on what it deals, not on whether it owns a gun.
   * isMeleeUnit below says "longest range 12 or less", which calls a Custodian with a 24" spear
   * a gun unit and sends a whole melee army to stand off. H8-H10 ask this instead; the older
   * terms keep the older test so that nothing measured with them moves.
   */
  function fights(g, u) {
    if (u._aiFights != null) return u._aiFights;
    const dummy = { def: { t: 5, sv: 3, inv: 0, kw: [], abilities: [], fnp: 0, w: 2, models: 5 },
                    models: 5, groups: null, x: u.x, y: u.y, radius: 1, owner: 1 - u.owner };
    let m = 0, r = 0;
    try { for (const w of g.meleeLoadout(u, null)) m += weaponDamage(g, u, dummy, w, true); } catch (e) { /* ignore */ }
    for (const w of (u.def.weapons || [])) {
      if (w.type !== 'R') continue;
      try { r += weaponDamage(g, u, dummy, w, false); } catch (e) { /* ignore */ }
    }
    u._aiFights = (Number.isFinite(m) ? m : 0) >= (Number.isFinite(r) ? r : 0) && m > 0;
    return u._aiFights;
  }

  /** What a unit is worth to destroy: what it can do, plus what it holds. */
  function killValue(g, u) {
    return threat(g, u) * 2 + g.unitOC(u) * 1.5 + 1;
  }

  /**
   * How much this player wants this objective right now.
   * Contested and enemy-held objectives are worth more than ones already
   * safely held, which is what stops the whole army sitting on its home.
   */
  /* ------------------------------------------------- H1: read the card
     The header above says this file "does not read the primary mission. It
     plays generic objective control, which is right for most of the 25 cards
     and wrong for the ones that ask for something specific". That was not only
     a policy choice: js/primaries.js reached no node context until 2026-09-10,
     so outside the browser there was no card to read.

     The trick is that PRIMARY.score(g, p, trigger) is PURE -- it reads the
     board and returns VP without touching it -- so the card can be asked what
     an objective is worth instead of the question being hand-coded per card.
     For each objective, hold it counterfactually, score, concede it, score
     again, and the difference is its value THIS ROUND on THIS card:

         swing(o) = (my VP with o) - (my VP without o)
                  + (their VP with o) - (their VP without o)

     The second line is the denial half, and it is why taking one off them is
     worth more than holding one more. Cached per (player, round): the card and
     the round decide the swing, and nothing inside a phase changes it.

     It falls back to the constants below whenever there is no card, the round
     scores nothing (deployment), or every swing is zero -- a card the clause
     compiler cannot read must not flatten the AI's objective play to nothing. */
  /* false | true | 'invert', per seat. 'invert' deliberately wants the ground
     the card pays LEAST for. It is a control, not a policy: if inverted play
     scores the same as card-aware play, then what the AI wants is not what
     decides its games, and tuning objective valuation is the wrong place to
     spend effort. Cheap to run and it answers a question a null result on its
     own cannot. */
  function missionMode(p) {
    const m = CFG.missionAware;
    const v = Array.isArray(m) ? m[p] : m;
    return v === 'invert' ? 'invert' : (v ? 'on' : false);
  }
  function missionOn(p) { return !!missionMode(p); }
  /* Per seat, like missionAware, so tools/duel.js can put one policy against
     the other in the same game. Default off. */
  function focusOn(p) {
    const m = CFG.focusFire;
    return Array.isArray(m) ? !!m[p] : !!m;
  }
  function stratOn(p) {
    const m = CFG.stratagems;
    return Array.isArray(m) ? !!m[p] : !!m;
  }
  function standoffOn(p) {
    const m = CFG.standoff;
    return Array.isArray(m) ? !!m[p] : !!m;
  }
  const seatOn = k => p => { const m = CFG[k]; return Array.isArray(m) ? !!m[p] : !!m; };
  /* `pvp` is all three at once: what tools/duel.js needs to measure them together, and what
     the game screen's "AI plays" control sets. */
  const pvpOn = seatOn('pvp');
  const rideOn = p => seatOn('ride')(p) || pvpOn(p);
  const stageOn = p => seatOn('stage')(p) || pvpOn(p);
  const ingressOn = p => seatOn('ingress')(p) || pvpOn(p);
  const deployOn = p => seatOn('deploy')(p);                       // NOT under pvp: it loses (GLIDEPATH, 2027-01-01 night)
  const zoneOn = p => seatOn('zone')(p) || deployOn(p) || pvpOn(p);
  const cardsOn = p => seatOn('cards')(p) || pvpOn(p);
  const rerollOn = p => seatOn('reroll')(p) || pvpOn(p);

  /* ==================================================================
     H11, H12, H13 — SET-UP, THE CARDS, AND THE RE-ROLL
     ------------------------------------------------------------------
     After H8-H10 the score built the way a real game's does and the
     opening got worse: three games in four had a charge in round 1, where
     the real melee army made none. Staging starts from where the armies
     were set up, and both set up at the front of their zones, in roster
     order, in the open.

     H11 `deploy`. Three things a player does at set-up and this did not.
     ORDER: the cheap units go down first and the ones the game turns on
     go down last, when most of the enemy is on the table to be read.
     SIGHT: a unit is charged for how much of the enemy's deployment zone
     can see the spot, by what it is worth -- at set-up that zone is the
     only thing known about where the enemy's guns will be -- and for
     every enemy gun and enemy charge already on the table. So the hammer
     goes behind a ruin and the screen does not. SCOUTS: the engine moved
     every scout straight at the nearest objective. The roll for first
     turn is made before scout moves, so a scout now goes forward if its
     side has the first turn and to cover if it has not.

     H12 `cards`. The secondary cards were scored when they happened to
     be true. A player reads the two in hand and spends units on them.
     Position cards are asked the direct question -- SECONDARY.scoreCard,
     the function the engine itself scores with, on the board as it would
     be with this unit on this square -- so there is no second copy of any
     card's wording here to drift from the first. Cards about holding
     particular objectives raise what those objectives are worth, and
     cards about kills raise what those targets are worth to shoot and
     charge.

     H13 `reroll`. 15.02 Command Re-roll, the first of the five H5 left
     out ("needs a hook at the moment of a roll"). takeCharge makes the
     roll, so the hook is there: a charge worth making that fell short is
     rolled again for 1 CP when the second roll has a fair chance.

     Per seat, default OFF.

     `pvp` is H8, H9, H10, H12, H13 and `zone` (set up wholly inside the deployment zone, which
     is the rule and which Game.deployUnit does not insist on). It is NOT H11. `deploy` was
     built twice and lost the corpus duel both times, and again with both seats set up legally
     -- docs/GLIDEPATH.md, 2027-01-01 (night), has the three duels and what they say about the
     simulator. It stays as its own switch for that reason and for the next attempt. */

  /* ==================================================================
     H8, H9, H10 — THREE THINGS A PERSON DOES THAT THIS POLICY DID NOT
     ------------------------------------------------------------------
     tools/playstyle.js measures the SHAPE of a game rather than who won it,
     and sets it beside one real game between two experienced players
     (World Eaters against Custodes, both Purge the Foe, televised November
     2026). Three differences were not matters of degree. They were things
     the policy never did at all, which is where the 2026-09-11 addendum
     said the gains would be.

     H8 `ride`. A BIG squad put in a transport never got out. takeDisembark
     tried sixteen spots 1.8" and 2.7" from the transport's centre; a
     squad of eleven has a footprint wider than that, so every spot
     overlapped the hull, disembarkLegal refused all sixteen, and the
     Berzerkers rode the Rhino for five rounds. (Squads of five fit, and
     in the corpus they did get out.) H8 finds a spot that fits,
     and decides WHEN by the mode 18.04 offers: a melee squad gets out
     before its transport moves (Tactical: it may still move and charge)
     and only when that walk puts a charge in reach, so until then it
     rides; a shooting squad gets out where it can shoot. The transport
     is drawn toward what its passengers want to reach.

     H9 `stage`. A melee unit was paid for standing inside 12" of
     something it could hurt and charged NOTHING for standing where that
     thing, or its friends, would charge it first -- only gun units paid
     for that. So it walked into the countercharge the header of this file
     admits to. H9 gives a melee unit the two numbers a player weighs when
     a charge is not on this turn: the chance it reaches a target NEXT turn
     (it moves, then charges) and the chance each enemy reaches IT in
     between. Standing just outside their reach and inside its own is what
     staging is.

     H10 `ingress`. 15.07 Rapid Ingress was one of the five stratagems H5
     left out, "because it would need a reason to prefer the opponent's
     turn". The reason is the charge: a unit that arrives in its own
     Movement phase is 8" from everything and cannot move again, so its
     charge is a nine on 2D6; one that arrives at the end of the
     opponent's Movement phase moves in its own turn and charges at the
     odds everything else does. H10 brings a melee unit on that way when
     there is a point to spend and a landing spot worth having.

     All three are per seat and default OFF, measured the usual way. */

  /* ==================================================================
     H6 — STANDOFF MEASURED FROM WHERE THE ENEMY CAN GET TO
     ------------------------------------------------------------------
     posScore already charges a shooting unit for standing where it can be
     charged, but it measures from where the enemy IS: anything more than
     12" away costs nothing. A charge is declared after a move. A unit with
     Move 8 that stands 19" off is 11" away when it declares, and a unit 13"
     off is 5" away and all but certain to arrive.

     Measured on the published boards, Chop against the Iron Hands gunline,
     12 games, at the start of each of Chop's Movement phases: 31% of the
     gunline's units stood inside 12" of a melee unit in round 1, and 84%
     stood inside that unit's Move + 12". The existing term saw the first
     number and was blind to the second. Every one of those games had a
     charge land in round 1.

     So: the distance a charge has to cover is the gap LESS the charger's
     Move and LESS engagement range, and the odds are the 2D6 tail on what
     is left. The same quantity is used when setting up -- a gun unit is
     paid for depth, and charged for standing inside the first-turn reach
     of an enemy melee unit that is already on the table.

     Per seat and default OFF, like H1 and H2, until a duel says otherwise. */
  const TWO_D6 = [1, 1, 1, 35 / 36, 33 / 36, 30 / 36, 26 / 36, 21 / 36, 15 / 36, 10 / 36, 6 / 36, 3 / 36, 1 / 36];
  /** Chance a charge from `gap` inches away arrives next turn, for a charger with Move `m`. */
  function reachOdds(gap, m) {
    const ER = (typeof Game !== 'undefined' && Game.ENGAGEMENT_RANGE) || 2;
    const need = Math.ceil(gap - m - ER);
    return need <= 2 ? 1 : need > 12 ? 0 : TWO_D6[need];
  }
  /** Inches from a point to a zone's boundary; 0 inside it. Coarse on purpose: it ranks set-up spots. */
  function zoneGap(g, x, y, z) {
    if (!z || z.length < 3) return 0;
    let best = Infinity;
    for (let k = 0; k < z.length; k++) {
      const a = z[k], b = z[(k + 1) % z.length];
      const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L));
      const d = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
      if (d < best) best = d;
    }
    return best;
  }

  /* ==================================================================
     H5 — STRATAGEMS AND THE CP ECONOMY
     ------------------------------------------------------------------
     "No stratagems, no CP economy" is the third gap the header lists, and
     the AI has been ending games on a full bank. CP scores nothing at the
     end of a battle, so an unspent point is a wasted one: the economy
     here is to SPEND, subject to 15.01's two limits, which the engine
     already enforces (a stratagem once per phase, and one stratagem per
     unit per phase). Every refusal is allowed to simply fall through.

     Five of the ten are wired, the ones whose value and timing are both
     unambiguous:

       15.05 Explosives  own shooting  6 dice, ~3 mortal wounds for 1 CP
       15.06 Crushing    own charge    free damage after a charge landed
       15.03 Epic        own fight     [PRECISION] on a CHARACTER
       15.09 Overwatch   foe movement  a free round of shooting
       15.11 Heroic      foe charge    a countercharge, on our terms

     Five are not, and for reasons rather than for effort:
       15.02 Command Re-roll needs a hook at the moment of a roll, and the
             AI's rolls happen inside engine calls it does not wrap.
       15.04 Insane Bravery must fire BEFORE a battle-shock roll, in the
             Command phase, which this policy does not act in.
       15.07 Rapid Ingress overlaps chooseReserves, which already decides
             arrival, and would need a reason to prefer the opponent's turn.
       15.08 Smokescreen and 15.12 Counteroffensive are both defensive
             judgements -- "is this unit about to die" -- and the AI has no
             lookahead to make them with. Guessing would be measured as a
             heuristic and it would deserve to lose.

     REACTIONS RUN AFTER THE ACTIVE PLAYER HAS ACTED, which is what makes
     Fire Overwatch mean anything: its window is a unit that has finished
     a move, so firing at the start of the enemy's Movement phase would be
     shooting at where they were. See takePhase. */

  /** The best (shooter, target) pair for a stratagem that shoots. */
  function bestGunPair(g, p, range, filter) {
    let best = null;
    for (const u of g.live(p)) {
      if (filter && filter(u)) continue;
      if (!(u.def.weapons || []).some(w => w.type === 'R')) continue;
      for (const t of g.live(1 - p)) {
        if (g.gap(u, t) > range) continue;
        const rw = Math.max(1, remainingWounds(t));
        const dm = damage(g, u, t, (u.def.weapons || []).filter(w => w.type === 'R'), false);
        const v = Math.min(dm / rw, 1) * killValue(g, t);
        if (!best || v > best.v) best = { v, u, t };
      }
    }
    return best;
  }

  /** Own-turn stratagems for the phase we are in. */
  function takeStratagems(g, p) {
    if (!stratOn(p)) return;
    if (g.phase === 'shooting') {
      /* 15.05 — the target line is an enemy within 8", and the damage is
         mortal, so cover and toughness do not blunt it. Aim it at whatever is
         worth the most rather than at whatever is closest. */
      let best = null;
      for (const u of g.live(p)) {
        if (!u.def.kw.some(k => /GRENADES|EXPLOSIVES/i.test(k))) continue;
        for (const t of g.live(1 - p)) {
          if (g.gap(u, t) > 8) continue;
          const v = Math.min(3 / Math.max(1, remainingWounds(t)), 1) * killValue(g, t);
          if (!best || v > best.v) best = { v, u, t };
        }
      }
      if (best) g.useStratagem('explosives', p, { unit: best.u, target: best.t });
    } else if (g.phase === 'charge') {
      // 15.06 — it costs nothing to be wrong: the charge already happened.
      for (const u of g.live(p)) {
        if (!u.charged) continue;
        if (!g.useStratagem('crushing', p, { unit: u })) break;   // once per phase
      }
    } else if (g.phase === 'fight') {
      // 15.03 — on the CHARACTER with the most to hit.
      let best = null;
      for (const u of g.live(p)) {
        if (!u.def.kw.includes('CHARACTER') || !g.canFight(u)) continue;
        const foe = g.engagedWith(u)[0];
        if (!foe) continue;
        const v = killValue(g, foe);
        if (!best || v > best.v) best = { v, u };
      }
      if (best) g.useStratagem('epic', p, { unit: best.u });
    }
  }

  /** Stratagems used in the OPPONENT'S turn, after they have acted. */
  function takeReactions(g, p) {
    if (!stratOn(p)) return;
    if (g.phase === 'movement') {
      if (ingressOn(p)) takeIngress(g, p);            // H10, 15.07
      // 15.09 — a free round of shooting at something that just moved up.
      const pick = bestGunPair(g, p, 24, u => g.isEngaged(u) || u.def.kw.includes('TITANIC'));
      if (pick && pick.v > 0.15 && g.hasLos(pick.u, pick.t))
        g.useStratagem('overwatch', p, { unit: pick.u, target: pick.t });
    } else if (g.phase === 'charge') {
      /* 15.11 — a countercharge. Only worth it when the fight is one we win:
         a Heroic Intervention into something that kills us is a stratagem spent
         on losing a unit a turn earlier. */
      let best = null;
      for (const u of g.live(p)) {
        if (g.isEngaged(u)) continue;
        for (const e of g.live(1 - p)) {
          if (g.gap(u, e) > 12) continue;
          const out = damage(g, u, e, g.meleeLoadout(u, null), true);
          const back = damage(g, e, u, g.meleeLoadout(e, null), true);
          const net = Math.min(out / Math.max(1, remainingWounds(e)), 1) * killValue(g, e)
                    - Math.min(back / Math.max(1, remainingWounds(u)), 1) * killValue(g, u);
          if (net > 0.25 && (!best || net > best.v)) best = { v: net, u };
        }
      }
      if (best) g.useStratagem('heroic', p, { unit: best.u });
    }
  }

  function cardSwings(g, p) {
    if (!missionOn(p)) return null;
    if (typeof PRIMARY === 'undefined' || !PRIMARY || !PRIMARY.score) return null;
    if (!g.primary || !g.primary[p] || !g.primary[1 - p]) return null;
    const key = 'c' + p + 'r' + g.round;
    const cache = g._aiSwing || (g._aiSwing = {});
    if (cache[key]) return cache[key];

    const opp = 1 - p, live = g.objectives.filter(o => !o.razed);
    const out = new Map();
    let sum = 0, n = 0;
    for (const o of live) {
      const saved = o.held;
      o.held = p;
      const mineYes = PRIMARY.score(g, p, 'end-of-turn').vp;
      const theirsNo = PRIMARY.score(g, opp, 'end-of-turn').vp;
      o.held = opp;
      const mineNo = PRIMARY.score(g, p, 'end-of-turn').vp;
      const theirsYes = PRIMARY.score(g, opp, 'end-of-turn').vp;
      o.held = saved;
      const swing = (mineYes - mineNo) + (theirsYes - theirsNo);
      out.set(o.id, swing);
      if (swing > 0) { sum += swing; n++; }
    }
    /* Normalised to the same scale as the constants below (mean ~8), because
       every other term in posScore is tuned against that scale and a card
       whose swings run 0-5 would quietly stop the AI caring about ground. */
    const mean = n ? sum / n : 0;
    let max = 0;
    for (const v of out.values()) if (v > max) max = v;
    const res = mean > 0 ? { map: out, mean, max } : null;
    cache[key] = res || { map: null, mean: 0 };
    return cache[key];
  }

  function objWeight(g, o, p) {
    if (o.razed) return 0;
    const sw = cardSwings(g, p);
    if (sw && sw.map) {
      let v = sw.map.get(o.id);
      if (v != null && missionMode(p) === 'invert') v = sw.max - v + 0.5;
      if (v != null && v > 0) {
        let w = Math.max(1, Math.min(24, 8 * v / sw.mean));
        /* The held-state multipliers still apply. The swing already counts
           denial, so enemy-held is counted twice -- deliberately: the swing
           says what the objective is worth at the end of THIS turn and the
           multiplier says which ones are worth walking toward now. */
        if (o.held === p) w *= 0.55;
        else if (o.held === (1 - p)) w *= 1.35;
        return w;
      }
      if (v != null && v <= 0) return 1;   // the card pays nothing for it
    }
    let w = o.kind === 'centre' ? 10 : o.kind === 'noman' ? 9 : 7;
    if (o.held === p) w *= 0.55;                 // already ours: worth holding, not piling onto
    else if (o.held === (1 - p)) w *= 1.35;      // taking one off them swings two ways
    if (o.homeOf === p) w *= 0.9;
    if (o.homeOf === (1 - p)) w *= 0.8;          // deep in their zone: usually a trap
    return w;
  }

  /* ------------------------------------------------------------ caching */
  /* Expected damage is position-independent apart from range and line of
     sight, so it is computed once per phase and then gated by geometry.
     Without this the movement search is O(units x candidates x enemies)
     full damage evaluations and a 200-game batch crawls. */
  function buildTables(g, p) {
    const mine = g.live(p), foes = g.live(1 - p);
    const shoot = new Map(), melee = new Map(), incoming = new Map(), incomingMelee = new Map();
    for (const u of mine) {
      const rw = (u.def.weapons || []).filter(w => w.type === 'R');
      for (const t of foes) {
        const mw = g.meleeLoadout(u, null, t);        // strike or sweep depends on the target
        shoot.set(u.uid + '>' + t.uid, damage(g, u, t, rw, false));
        melee.set(u.uid + '>' + t.uid, damage(g, u, t, mw, true));
      }
    }
    for (const e of foes) {
      const rw = (e.def.weapons || []).filter(w => w.type === 'R');
      for (const t of mine) {
        const mw = g.meleeLoadout(e, null, t);
        incoming.set(e.uid + '>' + t.uid, damage(g, e, t, rw, false));
        incomingMelee.set(e.uid + '>' + t.uid, damage(g, e, t, mw, true));
      }
    }
    return { shoot, melee, incoming, incomingMelee, mine, foes };
  }
  const look = (m, a, b) => m.get(a.uid + '>' + b.uid) || 0;

  /** Longest ranged weapon, used to know where a unit wants to stand. */
  function reach(u) {
    let r = 0;
    for (const w of (u.def.weapons || [])) if (w.type === 'R' && w.rng > r) r = w.rng;
    return r;
  }
  const isMeleeUnit = (g, u) => {
    const mw = g.meleeLoadout(u, null);
    if (!mw.length) return false;
    return reach(u) <= 12;
  };

  /* Share of a's models that can see b (04.02): all or none under the centre
     ray, a fraction under Game.SIGHT = 'models', where a squad with two models
     round a corner fires two models' worth. The capped form is used here
     because posScore asks it of every square against every enemy. */
  const sightModels = g => (g && g.sightRule) ? g.sightRule() === 'models'
                                                : (typeof Game !== 'undefined' && Game.SIGHT === 'models');
  const seeShare = (g, a, b) => (sightModels(g) && g.sightShare) ? g.sightShare(a, b, false)
                                                                : (g.hasLos(a, b) ? 1 : 0);

  /* ------------------------------------------------------ H12: the cards */
  const CARD_W = 2;               // score per VP: holding a no man's land objective weighs 9 and pays about 4
  /* The cards whose score moves when a unit does. This list is only there to save work -- every
     card could be asked -- and tests/decrun.js checks it against the cards themselves: a card
     outside it whose score changes when a unit is moved fails the suite. */
  const CARD_POS = new Set(['behind-enemy-lines', 'centre-ground', 'outflank', 'engage-on-all-fronts',
                            'display-of-might', 'beacon']);
  const AT_TURN_END = [['end-of-turn', 1], ['end-of-opponent-turn', 0.6]];    // theirs comes after they have moved
  const AT_A_KILL   = [['end-of-any-turn', 1], ['end-of-turn', 1]];           // the second is "while this card is active"
  function hand(g, p) {
    if (typeof SECONDARY === 'undefined' || !SECONDARY.data || !g.secState) return null;
    const st = g.secState[p];
    return (st && st.active && st.active.length) ? st : null;
  }
  /** What the cards in hand would pay, scored now by the engine's own scorer, at these moments. */
  function handVP(g, p, st, moments, only) {
    let v = 0;
    for (const slug of st.active) {
      if (only && !only.has(slug)) continue;
      const card = SECONDARY.data.missions[slug];
      if (!card) continue;
      for (const [when, w] of moments) v += w * SECONDARY.scoreCard(g, p, card, st.mode, when).vp;
    }
    return v;
  }
  /** VP the position cards in hand would pay with the board as it stands. */
  function cardVP(g, p) {
    const st = hand(g, p);
    return st ? handVP(g, p, st, AT_TURN_END, CARD_POS) : 0;
  }
  /* Two cards pay only once SEVERAL units are in place, so the first unit to go has nothing to
     climb: a presence in three table quarters, and more units than the enemy in no man's land.
     These give it a step. The counting is the engine's (js/secondaries.js); only the partial
     credit is ours. */
  function cardSteps(g, p) {
    const st = hand(g, p);
    if (!st) return 0;
    let v = 0;
    const mine = g.live(p).filter(u => !u.battleShocked && !g.isAircraft(u) && !u.embarkedIn);
    if (st.active.includes('engage-on-all-fronts')) {
      const q = new Set();
      for (const u of mine) {
        if (Math.hypot(u.x - g.w / 2, u.y - g.h / 2) - u.radius <= 6) continue;
        const left = u.x < g.w / 2, top = u.y < g.h / 2;
        if ((left ? u.x + u.radius < g.w / 2 : u.x - u.radius >= g.w / 2) &&
            (top ? u.y + u.radius < g.h / 2 : u.y - u.radius >= g.h / 2)) q.add((left ? 0 : 1) + (top ? 0 : 2));
      }
      v += [0, 0.5, 1.5, 0, 0][q.size];               // three and four are paid by the card itself
    }
    if (st.active.includes('display-of-might')) {
      const nml = u => !g.inZone(u.x, u.y, 0) && !g.inZone(u.x, u.y, 1);
      const a = mine.filter(nml).length;
      const b = g.live(1 - p).filter(u => !u.battleShocked && !g.isAircraft(u) && nml(u)).length;
      if (a <= b) v += Math.max(0, 1.5 - 0.5 * (b - a));   // closing the gap is worth something
    }
    return v;
  }
  /**
   * Extra weight the cards in hand put on holding this objective: what they would pay with it
   * held, less what they would pay without. Asked of the engine's scorer, so a card about "your
   * tempting target", "your home objective" or "each objective guarded" needs no line here.
   * Worked out once for each state of the table.
   */
  function cardObjective(g, o, p) {
    const st = hand(g, p);
    if (!st || o.razed) return 0;
    let h = 0;
    for (const x of g.objectives) h = h * 3 + (x.held === 0 ? 0 : x.held === 1 ? 1 : 2);
    const all = g._aiCardObj || (g._aiCardObj = [null, null]);
    let C = all[p];
    if (!C || C.h !== h || C.round !== g.round || C.turn !== g.activePlayer || C.a0 !== st.active[0] || C.a1 !== st.active[1]) {
      C = all[p] = { h, round: g.round, turn: g.activePlayer, a0: st.active[0], a1: st.active[1], by: new Map() };
      for (const x of g.objectives) {
        if (x.razed) continue;
        const was = x.held;
        let v = 0;
        try {
          x.held = p;                       const held = handVP(g, p, st, AT_TURN_END);
          x.held = was === p ? null : was;  const lost = handVP(g, p, st, AT_TURN_END);
          v = Math.max(0, held - lost) * CARD_W;
        } finally { x.held = was; }
        C.by.set(x.id, v);
      }
    }
    return C.by.get(o.id) || 0;
  }
  /**
   * Extra worth the cards in hand put on destroying this enemy unit: what they would pay with it
   * among this turn's kills, less what they pay already. So a card that wants one character is
   * worth nothing on the second, and nothing here knows which card wants what.
   */
  function cardKill(g, e, p) {
    const st = hand(g, p);
    const log = st && g.killLog && g.killLog[p];
    if (!log) return 0;
    const all = g._aiCardKill || (g._aiCardKill = [null, null]);
    let C = all[p];
    if (!C || C.n !== log.length || C.round !== g.round || C.turn !== g.activePlayer || C.a0 !== st.active[0] || C.a1 !== st.active[1])
      C = all[p] = { n: log.length, round: g.round, turn: g.activePlayer, a0: st.active[0], a1: st.active[1],
                     base: handVP(g, p, st, AT_A_KILL), by: new Map() };
    if (C.by.has(e.uid)) return C.by.get(e.uid);
    let v = 0;
    log.push(e);
    try { v = Math.max(0, handVP(g, p, st, AT_A_KILL) - C.base) * CARD_W; } finally { log.pop(); }
    C.by.set(e.uid, v);
    return v;
  }
  /**
   * What the action cards in hand pay a unit for standing where it could start one. The AI has
   * always STARTED an action it found itself able to (takeShooting); it never went anywhere to
   * be able to. Whether it could is the action system's own test, asked as if it were the
   * Shooting phase. An action costs a unit its shooting, so the units that do them are the ones
   * with least to lose: the worth falls as the unit's own output rises.
   */
  function cardAction(g, u, p) {
    const st = hand(g, p);
    if (!st || typeof MISSION_ACTIONS === 'undefined' || !g.missionState) return 0;
    const was = g.phase;
    let acts = [];
    g.phase = 'shooting';
    try { acts = MISSION_ACTIONS.available(g, p, u) || []; } catch (e) { acts = []; } finally { g.phase = was; }
    let v = 0;
    const seen = new Set();
    for (const a of acts) {
      if (!st.active.includes(a.slug) || seen.has(a.slug)) continue;
      seen.add(a.slug);
      const card = SECONDARY.data.missions[a.slug];
      let pays = 0;
      if (card) for (const b of card.blocks) if (b.mode === st.mode) for (const cl of b.clauses) pays = Math.max(pays, cl.vp || 0);
      v += pays;
    }
    return v ? v * CARD_W * 0.5 / (1 + threat(g, u) * 0.25) : 0;
  }
  /** What a target is worth to this player: what it is, plus what a card in hand pays for it. */
  const prize = (g, e, p) => killValue(g, e) + (cardsOn(p) ? cardKill(g, e, p) : 0);

  /* ------------------------------------------------------ H11: set-up */
  /** What is lost with a unit: itself and whatever rides in it. */
  function worthOf(g, u) {
    let v = killValue(g, u);
    for (const c of (u.cargo || [])) if (!c.dead) v += killValue(g, c);
    return v;
  }
  /**
   * How much of an army's killing is done at range, 0 to 1. Lists are open, so this is read
   * off the whole roster -- what is in reserve and in transports as well as what is on the
   * table -- before a model is set up. It decides how much hiding is worth: nobody hides from
   * an army with no guns, and everybody hides from a gun line.
   */
  function gunShare(g, p) {
    const c = g._aiGun || (g._aiGun = []);
    if (c[p] != null) return c[p];
    let r = 0, m = 0;
    for (const u of g.units) {
      if (u.owner !== p || u.dead || u.merged) continue;
      const dummy = { def: { t: 5, sv: 3, inv: 0, kw: [], abilities: [], fnp: 0, w: 2, models: 5 },
                      models: 5, groups: null, x: u.x || 0, y: u.y || 0, radius: 1, owner: 1 - p };
      try { for (const w of g.meleeLoadout(u, null)) { const d = weaponDamage(g, u, dummy, w, true); if (Number.isFinite(d)) m += d; } } catch (e) { /* ignore */ }
      for (const w of (u.def.weapons || [])) {
        if (w.type !== 'R') continue;
        try { const d = weaponDamage(g, u, dummy, w, false); if (Number.isFinite(d)) r += d; } catch (e) { /* ignore */ }
      }
    }
    c[p] = (r + m) > 0 ? r / (r + m) : 0.5;
    return c[p];
  }
  /** A handful of places inside a deployment zone to look out from. */
  function watchers(g, p) {
    const W = g._aiWatch || (g._aiWatch = []);
    if (W[p]) return W[p];
    const z = g.zones[p], xs = z.map(q => q.x), ys = z.map(q => q.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const out = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
      const x = x0 + (i + 0.5) * (x1 - x0) / 6, y = y0 + (j + 0.5) * (y1 - y0) / 4;
      if (!g.inZone(x, y, p)) continue;
      out.push({ x, y, radius: 0.5, models: 1, owner: p, deployed: true, formation: 'huddle', facing: 0, shot: true,
                 def: { kw: [], weapons: [], abilities: [], m: 6, models: 1, w: 1 } });
    }
    W[p] = out;
    return out;
  }
  /**
   * How much of the enemy's deployment zone can see this unit where it stands, 0 to 1; nearer
   * counts for more. Asked for every square a unit might be set up on, so under sight between
   * models it draws a line from each look-out to three of the unit's models (its two ends and
   * its middle) and not to all of them: an estimate of what can be seen, which is all set-up
   * has to go on. 13.09 Hidden is the engine's test.
   */
  function exposure(g, u) {
    const W = watchers(g, 1 - u.owner);
    const models = typeof g.sightRule === 'function' && g.sightRule() === 'models';
    let B = null, Q = null;
    if (models) {
      B = g.sightBlockers();
      Q = g.sightPoints(u, false);
      if (Q.length > 3) Q = [Q[0], Q[Q.length >> 1], Q[Q.length - 1]];
    }
    const hidden = g.isHidden(u);
    const far = (typeof Game !== 'undefined' && Game.DETECTION_RANGE) || 0;
    let seen = 0, all = 0;
    for (const o of W) {
      const d = Math.hypot(o.x - u.x, o.y - u.y), w = d <= 36 ? 1 : d <= 48 ? 0.5 : 0.2;
      all += w;
      let sees = false;
      try {
        if (hidden && g.gap(o, u) > far) sees = false;
        else if (models) {
          const from = o._eye || (o._eye = g.sightPoints(o, false)[0]);
          sees = Q.some(q => g.sightClear(from, q, B));
        } else sees = g.hasLos(o, u);
      } catch (e) { sees = false; }
      if (sees) seen += w;
    }
    return all ? seen / all : 0;
  }
  function setupDamage(g, a, b, melee) {
    const m = g._aiSetup || (g._aiSetup = new Map()), k = a.uid + '>' + b.uid + (melee ? 'm' : 'r');
    if (!m.has(k)) m.set(k, safeDamage(g, a, b, melee ? g.meleeLoadout(a, null, b) : (a.def.weapons || []).filter(w => w.type === 'R'), melee));
    return m.get(k);
  }
  /**
   * A place to stand before the battle starts: everything placeScore already weighs (the
   * objectives, forward or back by what the unit is, cover, spacing), and then what it did not.
   *
   * `tempo` says what is known about the first turn: null at set-up (nobody knows), true when
   * this unit's side has it, false when the enemy does -- which is the case for a scout move.
   *
   *   SIGHT, at set-up only: how much of the enemy's zone can see the place, by what the unit
   *   is worth and by how much of the enemy army is guns.
   *   GUNS already on the table that can see it and reach it.
   *   CHARGES from what is already on the table, for a unit that does not itself fight. A
   *   unit that does fight is not charged for standing near an enemy that fights: at set-up
   *   that threat runs both ways, and the version of this that charged for it set a melee
   *   army up at the back of its zone and lost the game on objectives (docs/GLIDEPATH.md,
   *   2027-01-01 night). Once the first turn is known the two are different questions, and a
   *   scout is paid for a charge it can make first and charged for one the enemy can.
   */
  function placeScoreSetUp(g, u, x, y, tempo) {
    const p = u.owner;
    let s = placeScore(g, u, x, y, isMeleeUnit(g, u) || reach(u) < 18);
    const risk = tempo == null ? 0.5 : tempo ? 0.25 : 1;
    const ox = u.x, oy = u.y; u.x = x; u.y = y;
    try {
      const melee = fights(g, u), worth = worthOf(g, u), rw = Math.max(1, remainingWounds(u));
      if (tempo == null) s -= exposure(g, u) * (2 + Math.min(10, worth * 0.25)) * (0.25 + 1.5 * gunShare(g, 1 - p));
      for (const e of g.live(1 - p)) {
        const gp = g.gap(u, e);
        const shot = setupDamage(g, e, u, false);
        if (shot && gp <= reach(e)) {
          const see = seeShare(g, e, u);
          if (see) s -= Math.min(shot * see / rw, 1) * worth * 0.42 * risk;
        }
        if (fights(g, e) && (!melee || tempo === false)) {
          const back = setupDamage(g, e, u, true), their = reachOdds(gp, moveOf(g, e));
          if (back && their) s -= Math.min(back / rw, 1) * worth * their * STAGE_RISK * risk;
        }
        if (melee && tempo === true) {
          const out = setupDamage(g, u, e, true), mine = reachOdds(gp, moveOf(g, u));
          if (out && mine) s += Math.min(out / Math.max(1, remainingWounds(e)), 1) * killValue(g, e) * mine * 0.8;
        }
      }
    } finally { u.x = ox; u.y = oy; }
    return s;
  }
  /** 24.32 -- where a unit scouts to, once the roll for first turn is known. false = stay. */
  function chooseScout(g, u) {
    const p = u.owner;
    if (!deployOn(p)) return undefined;                       // the engine's default
    const max = g.scoutDistance(u), first = g.firstPlayer === p;
    const SAFE = (typeof Game !== 'undefined' && Game.SCOUT_SAFE) || 8;
    let best = { s: placeScoreSetUp(g, u, u.x, u.y, first), stay: true };
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      for (const f of [1, 0.66, 0.33]) {
        const x = u.x + Math.cos(a) * max * f, y = u.y + Math.sin(a) * max * f;
        if (g.canStandAt(u, x, y)) continue;
        if (g.pathCrossesDense(u, u.x, u.y, x, y)) continue;
        const fp = g.fpFrom(u, x, y);
        if (g.units.some(t => t.owner !== p && !t.dead && t.deployed && g.fpSepBetween(fp, t) <= SAFE)) continue;
        const sc = placeScoreSetUp(g, u, x, y, first);
        if (sc > best.s + 0.25) best = { s: sc, x, y };
      }
    }
    return best.stay ? false : { x: best.x, y: best.y };
  }

  const DISEMBARK = 3;            // 18.04, rapid and tactical
  const REROLL_WORTH = 2;         // a charge has to be worth this much before a command point is spent rolling it again
  const STAGE_NEXT = 0.45;        // a charge next turn is worth less than one now: they move first
  const STAGE_RISK = 0.6;         // being charged, against charging (0.8) -- they strike first, we strike back
  /** The damage model asked about a unit that is not on the table (embarked, or in reserve). */
  function safeDamage(g, a, b, ws, melee) {
    let d = 0;
    try { d = damage(g, a, b, ws, melee); } catch (err) { d = 0; }
    return Number.isFinite(d) ? d : 0;
  }
  /** A passenger's melee into an enemy, worked out once a phase (it is not in T.mine while it rides). */
  function cargoMelee(g, T, c, e) {
    const m = T.cargo || (T.cargo = new Map()), k = c.uid + '>' + e.uid;
    if (!m.has(k)) m.set(k, safeDamage(g, c, e, g.meleeLoadout(c, null, e), true));
    return m.get(k);
  }

  /* ----------------------------------------------------------- movement */
  /**
   * Score a hypothetical position. The unit is moved there, the engine's own
   * spatial queries are asked, and it is put back — reusing overlapsArea,
   * hasLos and gap is far more trustworthy than reimplementing them here.
   */
  function posScore(g, u, x, y, T, p) {
    const ox = u.x, oy = u.y;
    u.x = x; u.y = y;
    let s = 0;
    try {
      const oc = g.unitOC(u);

      // objectives: sitting on one, or being drawn toward the best one.
      // Scored on ocInArea, not "the blob overlaps" — 14.02 counts the models
      // actually inside, so a unit parked half off the objective contributes
      // half of what it looks like it does, and the AI has to want to be ON it.
      const cards = cardsOn(p);
      // H12 -- what the position cards in hand pay with this unit standing here
      if (cards && !u.battleShocked) s += (cardVP(g, p) + cardSteps(g, p)) * CARD_W + cardAction(g, u, p);
      let bestPull = 0;
      for (const o of g.objectives) {
        let w = objWeight(g, o, p);
        if (!w) continue;
        if (cards) w += cardObjective(g, o, p);
        const held = g.ocInArea(u, o.area);
        if (held > 0) {
          s += w * (1 + Math.min(1.5, held / 4));
        } else {
          const d = g.gapToPoint(u, o);
          const pull = w / (1 + d * 0.28);
          if (pull > bestPull) bestPull = pull;
        }
      }
      s += bestPull * (oc > 0 ? 0.9 : 0.4);

      // what we can shoot from here
      for (const e of T.foes) {
        const dm = look(T.shoot, u, e);
        if (!dm) continue;
        if (g.gap(u, e) > reach(u)) continue;
        const see = seeShare(g, u, e);
        if (!see) continue;
        s += Math.min(dm * see / Math.max(1, remainingWounds(e)), 1) * killValue(g, e) * 0.55;
      }

      // what can shoot us. Weighted below our own output: this AI should be
      // willing to trade, otherwise it never leaves its deployment zone.
      for (const e of T.foes) {
        const dm = look(T.incoming, e, u);
        if (!dm) continue;
        if (g.gap(e, u) > reach(e)) continue;
        const seen = seeShare(g, e, u);
        if (!seen) continue;
        let taken = Math.min(dm * seen / Math.max(1, remainingWounds(u)), 1) * killValue(g, u) * 0.42;
        // the fast single-ray form: this runs for every candidate position
        // against every enemy, and the exact per-model test would multiply the
        // search cost by the model count for a heuristic
        if (g.hasCoverFast(e, u)) taken *= 0.6;
        s -= taken;
      }

      /* H8 -- a transport goes where its passengers want to get out: within a
         disembark (3"), a move and a likely charge of something they can hurt. */
      if (u.cargo && u.cargo.length && rideOn(p)) {
        for (const c of u.cargo) {
          if (c.dead || !fights(g, c)) continue;
          for (const e of T.foes) {
            const dm = cargoMelee(g, T, c, e);
            if (!dm) continue;
            const odds = reachOdds(Math.max(0, g.gap(u, e) - DISEMBARK), moveOf(g, c));
            if (odds) s += Math.min(dm / Math.max(1, remainingWounds(e)), 1) * killValue(g, e) * odds * 0.5;
          }
        }
      }

      // melee units want to be inside a plausible charge, not just close
      if (stageOn(p) && fights(g, u)) {
        /* H9. `now` is the old term: a charge this turn. `next` is the charge
           after one more move. `their` is the same question asked of the
           enemy, and it is only charged for the part of the time we are not
           already on them. */
        for (const e of T.foes) {
          const gp = g.gap(u, e);
          const dm = look(T.melee, u, e);
          const now = (dm && gp <= 12) ? (gp <= 5 ? 1 : gp <= 7 ? 0.7 : gp <= 9 ? 0.35 : 0.12) : 0;
          if (dm) {
            const worth = Math.min(dm / Math.max(1, remainingWounds(e)), 1) * killValue(g, e);
            if (now) s += worth * now * 0.8;
            const next = reachOdds(gp, moveOf(g, u));
            if (next > now) s += worth * (next - now) * 0.8 * STAGE_NEXT;
          }
          const back = look(T.incomingMelee, e, u);
          if (back) {
            const their = reachOdds(gp, moveOf(g, e));
            if (their) s -= Math.min(back / Math.max(1, remainingWounds(u)), 1) * killValue(g, u) * their * (1 - now) * STAGE_RISK;
          }
        }
      } else if (isMeleeUnit(g, u)) {
        for (const e of T.foes) {
          const gp = g.gap(u, e);
          if (gp > 12) continue;
          const dm = look(T.melee, u, e);
          if (!dm) continue;
          // 2D6 averages 7"; anything under that is a real threat next phase
          const odds = gp <= 5 ? 1 : gp <= 7 ? 0.7 : gp <= 9 ? 0.35 : 0.12;
          s += Math.min(dm / Math.max(1, remainingWounds(e)), 1) * killValue(g, e) * odds * 0.8;
        }
      } else {
        /* Standoff. A gunline that walks into charge range gets eaten, and the
           first version of this file did exactly that -- it scored objectives
           and outgoing fire but had no notion of being chargeable, which handed
           melee armies a win rate they had not earned. The same 2D6 odds curve
           the melee branch uses above is applied here as a cost. */
        const far = standoffOn(p);
        for (const e of T.foes) {
          const dm = look(T.incomingMelee, e, u);
          if (!dm) continue;
          const gp = g.gap(u, e);
          let odds;
          if (far) {
            odds = reachOdds(gp, moveOf(g, e));       // H6: it moves, then it charges
            if (!odds) continue;
          } else {
            if (gp > 12) continue;
            odds = gp <= 5 ? 1 : gp <= 7 ? 0.7 : gp <= 9 ? 0.35 : 0.12;
          }
          s -= Math.min(dm / Math.max(1, remainingWounds(u)), 1) * killValue(g, u) * odds * 0.75;
        }
      }

      if (g.isHidden(u)) s += 2;
    } finally {
      u.x = ox; u.y = oy;
    }
    return s;
  }

  function candidates(g, u, mode) {
    const out = [];
    /* 13.06 — coming down off a firing deck is charged against the move like any
       other vertical distance, so a unit standing 3" up reaches 3" less far.
       Without this every full-length candidate from a deck is refused by
       tryMove and the unit silently stands still. */
    const drop = u.skies ? 0 : (u.z || 0);
    const move = u.def.m + (RULES_ON(g) ? ARMY_RULES.moveBonus(g, u) : 0);
    const allow = Math.max(0,
      (mode === 'advance' ? move + (u.advanceRoll || 3.5) : move) - drop);
    const RINGS = [1, 0.72, 0.45, 0.22];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      for (const f of RINGS) out.push({ x: u.x + Math.cos(a) * allow * f, y: u.y + Math.sin(a) * allow * f });
    }
    // straight at each objective, which the ring may miss on a long board
    for (const o of g.objectives) {
      const dx = o.x - u.x, dy = o.y - u.y, d = Math.hypot(dx, dy) || 1;
      const f = Math.min(1, allow / d);
      out.push({ x: u.x + dx * f, y: u.y + dy * f });
    }
    return out;
  }

  /**
   * Pick a formation and a facing, before moving (F2).
   *
   * The choice is doctrinal rather than searched, because the payoff is
   * positional and this AI has no lookahead to see it: a unit that wants to hold
   * ground spreads across it, a unit crossing the board narrows, and a shooting
   * unit standing off presents a line so more of it can see. Facing is always
   * toward the thing the formation is FOR — the nearest enemy for a screen, the
   * objective for a line — because an oriented box that points the wrong way is
   * strictly worse than a huddle.
   *
   * setFormation refuses anything that will not fit, so an illegal choice is
   * free to attempt and simply leaves the unit as it was.
   */
  function chooseFormation(g, u, T, p) {
    if (u.moveMode || g.isEngaged(u)) return;
    // T.foes is already built for this phase; g.live() here would rebuild and
    // re-filter the whole unit list once per unit, every turn.
    const foe = (T.foes || g.live(1 - p)).reduce((b, e) => {
      const d = g.gap(u, e); return (!b || d < b.d) ? { e, d } : b; }, null);
    const obj = g.objectives.reduce((b, o) => {
      if (!objWeight(g, o, p)) return b;
      const d = g.gapToPoint(u, o); return (!b || d < b.d) ? { o, d } : b; }, null);

    const aim = (t) => Math.atan2(t.y - u.y, t.x - u.x) + Math.PI / 2;   // front edge toward t
    const melee = isMeleeUnit(g, u);
    let want = 'huddle', facing = u.facing || 0;

    if (obj && obj.d <= 3 && obj.o) {
      // sitting on an objective: spread across it so more models are inside 3"
      want = 'line'; facing = aim(obj.o);
    } else if (!melee && foe && foe.d > 12) {
      // a gunline standing off: present a frontage, and screen the lane it holds
      want = foe.d < 24 ? 'screen' : 'line'; facing = aim(foe.e);
    } else if (melee && foe && foe.d > 6) {
      // crossing the board: narrow, to thread terrain and present less to shoot
      want = 'column'; facing = aim(foe.e);
    } else if (melee && foe) {
      want = 'wedge'; facing = aim(foe.e);
    }
    /* Only re-form on a real change. Facing is recomputed from scratch every
       turn, so comparing it exactly would call setFormation -- and through it
       canStandAt -- for every unit every turn, for a fraction of a degree. */
    const turned = Math.abs(((facing - (u.facing || 0)) + Math.PI) % (2 * Math.PI) - Math.PI);
    if (want !== u.formation || turned > 0.35) g.setFormation(u, want, facing);
  }

  /* ==================================================================
     THE ARMY RULES' DECISIONS
     ------------------------------------------------------------------
     js/armyrules.js plays each army's own rule and puts every choice in
     it to a chooser. This is that chooser. Nothing here is a switch: a
     game created with `armyRules` has the rules, the rules have choices,
     and somebody has to make them; a game without asks nothing.

     Every answer is worked out the way the rest of this file works things
     out -- by asking the engine what the dice would do with the choice
     made and without it -- and never by a table of "this gift is good".
     The engine's own effect system reads the state these choices set, so
     `damage()` with a gift switched on IS the gift's value.

       World Eaters   which dice to roll again, and which two gifts to buy
       Orks           when to shout, and whom a leader riles
       Custodes       which stance a readied unit spends itself on, and when
       Knights        which deed to swear and which quality to fight with
       Space Marines  which doctrine, in which turn
     ================================================================== */
  /** Who is likely to be in a fight this round: each of p's fighting units and the enemy it is best placed to reach. */
  function fightProspects(g, p) {
    const out = [], foes = g.live(1 - p);
    for (const u of g.units) {
      if (u.owner !== p || u.dead || u.merged || !fights(g, u)) continue;
      const carrier = u.embarkedIn && !u.embarkedIn.dead ? u.embarkedIn : null;
      if (!u.deployed && !carrier) continue;
      const from = carrier || u, lift = carrier ? DISEMBARK : 0;
      let best = null;
      for (const e of foes) {
        const gp = Math.max(0, g.gap(from, e) - lift), engaged = !carrier && gp <= ((typeof Game !== 'undefined' && Game.ENGAGEMENT_RANGE) || 2);
        const pf = engaged ? 1 : reachOdds(gp, moveOf(g, u));
        if (pf <= 0) continue;
        const v = pf * killValue(g, e);
        if (!best || v > best.v) best = { v, u, e, gp, pf, engaged };
      }
      if (best) out.push(best);
    }
    return out;
  }
  const killFrac = (g, a, b, melee) => Math.min(safeDamage(g, a, b, melee ? g.meleeLoadout(a, null, b) : (a.def.weapons || []).filter(w => w.type === 'R'), melee) / Math.max(1, remainingWounds(b)), 1);
  /* How likely an attack is to finish what it is pointed at, from the damage it expects to do.
     Not capped at "expects to kill it": dice vary, and damage past the expected kill is what
     makes the kill sure. That is the whole value of a gift to a unit already strong enough. */
  const killOdds = (g, a, b, melee) => 1 - Math.exp(-1.2 * safeDamage(g, a, b, melee ? g.meleeLoadout(a, null, b) : (a.def.weapons || []).filter(w => w.type === 'R'), melee) / Math.max(1, remainingWounds(b)));

  /* ---- World Eaters ---- */
  /** What a set of gifts is worth this round, on the table as it stands. */
  function blessingWorth(g, p, ids, pros) {
    const B = g.rules.p[p].blessings, keep = B.active;
    let v = 0;
    B.active = ids;
    try {
      for (const x of pros) {
        const pf = (ids.includes('bloodlust') && !x.engaged) ? reachOdds(Math.max(0, x.gp - 1), moveOf(g, x.u)) : x.pf;
        v += pf * killOdds(g, x.u, x.e, true) * killValue(g, x.e);
      }
      if (ids.includes('carnage')) {
        /* The slain swing back on a 4+, but only where the enemy strikes before the unit
           has fought, and an enemy can only be in so many places: the three worst cases. */
        const each = [];
        for (const u of g.live(p)) {
          if (!ARMY_RULES.has(u, 'blessings')) continue;
          let worst = 0;
          for (const e of g.live(1 - p)) {
            if (!fights(g, e)) continue;
            const gp = g.gap(u, e), pe = gp <= 2 ? 1 : reachOdds(gp, moveOf(g, e));
            if (pe <= 0) continue;
            worst = Math.max(worst, pe * killFrac(g, e, u, true) * 0.5 * 0.5 * killFrac(g, u, e, true) * killValue(g, e));
          }
          if (worst) each.push(worst);
        }
        v += each.sort((a, b) => b - a).slice(0, 3).reduce((t, x) => t + x, 0);
      }
      if (ids.includes('invigoration')) v += 0.15 * pros.filter(x => x.pf > 0.3).length;   // reach after the fight: an objective, a second unit
    } finally { B.active = keep; }
    return v + ids.length * 0.01;                 // and never leave a pair unspent for nothing
  }
  function blessPick(g, p, q) {
    const pros = fightProspects(g, p);
    let best = null;
    for (const opt of q.options) {
      const v = blessingWorth(g, p, opt, pros);
      if (!best || v > best.v + 1e-9) best = { v, opt };
    }
    return best ? best.opt : [];
  }
  /** The dice a set of gifts would be paid with: the lowest that will do, a double before a triple. */
  function blessPayment(dice, ids) {
    const used = new Set();
    const order = ids.map(id => ARMY_RULES.BLESSINGS.find(b => b.id === id)).sort((a, b) => b.need[0][1] - a.need[0][1]);   // dearest first
    for (const b of order) {
      let paid = false;
      for (const [k, min] of b.need) {
        for (let v = min; v <= 6 && !paid; v++) {
          const idx = dice.map((d, i) => (d === v && !used.has(i)) ? i : -1).filter(i => i >= 0);
          if (idx.length >= k) { idx.slice(0, k).forEach(i => used.add(i)); paid = true; }
        }
        if (paid) break;
      }
    }
    return used;
  }
  /** Which dice to roll again: none if the roll already buys the best pair there is; otherwise the loose ones, lowest first. */
  function blessReroll(g, p, q) {
    const pros = fightProspects(g, p), ids = ARMY_RULES.BLESSINGS.map(b => b.id);
    let ideal = 0;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) ideal = Math.max(ideal, blessingWorth(g, p, [ids[i], ids[j]], pros));
    let best = { v: -1, opt: [] };
    for (const opt of ARMY_RULES.blessingOptions(q.dice)) {
      const v = blessingWorth(g, p, opt, pros);
      if (v > best.v) best = { v, opt };
    }
    if (best.v >= ideal * 0.97) return [];
    const kept = blessPayment(q.dice, best.opt);
    // a loose pair or a loose high die is half a gift already: roll the singletons, the lowest first
    const count = [0, 0, 0, 0, 0, 0, 0];
    q.dice.forEach((d, i) => { if (!kept.has(i)) count[d]++; });
    return q.dice.map((d, i) => ({ d, i })).filter(x => !kept.has(x.i) && count[x.d] === 1)
      .sort((a, b) => a.d - b.d).slice(0, q.max).map(x => x.i);
  }
  function wrathChoice(g, p, q) {
    const u = q.unit, t = q.target, keep = u.wrath;
    const score = id => { u.wrath = { id, turn: g.turnNo || 0, phase: g.phase }; return safeDamage(g, u, t, g.meleeLoadout(u, null, t), true); };
    try { return score('cleave') > score('ap') ? 'cleave' : 'ap'; } finally { u.wrath = keep; }
  }

  /* ---- Orks ---- */
  /** How much an advance-and-charge would add to a unit's chance of a charge this turn, 0 to 1. */
  function advanceGain(g, u) {
    if (g.isEngaged(u) || !fights(g, u)) return 0;
    let best = 0;
    const m = moveOf(g, u);
    for (const e of g.live(1 - u.owner)) {
      const gp = g.gap(u, e);
      best = Math.max(best, reachOdds(Math.max(0, gp - 3.5), m) - reachOdds(gp, m));
    }
    return best;
  }
  /* The shout is spent once. It is worth most in the turn it turns the most advances into
     charges; by the third round it is worth spending on less, and by the fourth on anything. */
  function warCryNow(g, p, q) {
    const mine = g.live(p).filter(u => ARMY_RULES.has(u, 'waaagh'));
    const gain = mine.reduce((s, u) => s + advanceGain(g, u), 0);
    const moveNext = q.own || g.firstPlayer !== p;          // is the turn it helps ours, this round?
    if (!moveNext) return false;
    if (gain >= 1) return true;
    if (!q.own) return false;                               // in their Command phase, only for the full wave
    return (g.round >= 3 && gain >= 0.3) || g.round >= 4;
  }
  /** Leaders who can rile a few units: on the units that gain a charge by it. */
  function rilePhase(g, p) {
    for (const r of ARMY_RULES.rilers(g, p)) {
      const ok = u => ARMY_RULES.has(u, 'waaagh') && !ARMY_RULES.riled(g, u) &&
        (r.kind === 'many' || ((u.def.kw || []).includes(r.kw) && (u === r.unit || g.gap(r.unit, u) <= r.range)));
      const cand = g.live(p).filter(ok).map(u => ({ u, gain: advanceGain(g, u) })).filter(x => x.gain > 0.15).sort((a, b) => b.gain - a.gain);
      if (!cand.length) continue;
      if (r.kind === 'many' && g.round < 4 && cand.length < Math.min(2, r.max)) continue;   // once a battle: wait for two
      g.armyRile(r.unit, r.kind, cand.slice(0, r.max).map(x => x.u));
    }
  }

  /* ---- Adeptus Custodes ---- */
  /** What a stance is worth to a unit in the fight it is in: damage gained, or damage not taken. */
  function stanceWorth(g, u, id) {
    const keep = u.katah, foes = g.engagedWith(u);
    const out = () => foes.reduce((m, e) => Math.max(m, killOdds(g, u, e, true) * killValue(g, e)), 0);
    const inc = () => foes.reduce((s, e) => s + (e.fought ? 0 : killOdds(g, e, u, true)), 0) * killValue(g, u) * 0.5;
    try {
      u.katah = null;
      const o0 = out(), i0 = inc();
      u.katah = { id, turn: g.turnNo || 0 };
      return id === 'kaptaris' ? Math.max(0, i0 - inc()) : Math.max(0, out() - o0);
    } finally { u.katah = keep; }
  }
  function katahChoice(g, p, q) {
    const u = q.unit;
    if (q.kind === 'fight-start') {
      const d = stanceWorth(g, u, 'dacatarai'), k = stanceWorth(g, u, 'kaptaris'), r = stanceWorth(g, u, 'rendax');
      if (r > Math.max(d, k)) return null;                  // keep it for when the unit is selected to fight
      if (Math.max(d, k) <= 0.01) return null;
      return d >= k ? 'dacatarai' : 'kaptaris';
    }
    if (q.kind === 'fight-select') return stanceWorth(g, u, 'rendax') > 0.01 ? 'rendax' : null;
    if (q.kind === 'shoot') {
      // worth a stance only when something is being ignored, and the unit is not about to need one in melee
      if (!q.cover) return null;
      const close = g.live(1 - p).some(e => g.gap(u, e) <= 14);
      return (fights(g, u) && close) ? null : 'salvus';
    }
    return null;
  }
  /** Calistus, in a detachment that gives it 2" of Move: when those 2" are what turns a hope of a charge into a likelihood. */
  function calistusNow(g, u) {
    if (!RULES_ON(g) || !u.readied || !ARMY_RULES.has(u, 'katah') || !fights(g, u) || g.isEngaged(u)) return;
    if (!g.rules.p[u.owner].det.includes('solar watch')) return;
    let best = 0, with2 = 0;
    const m = g.moveAllowance(u);
    for (const e of g.live(1 - u.owner)) {
      const gp = g.gap(u, e), v = killValue(g, e), o = reachOdds(gp, m) * v;
      if (o >= best) { best = o; with2 = Math.max(with2, reachOdds(gp, m + 2) * v); }
      else with2 = Math.max(with2, reachOdds(gp, m + 2) * v);
    }
    const top = Math.max(1, ...g.live(1 - u.owner).map(e => killValue(g, e)));
    if (best / top < 0.6 && (with2 - best) / top >= 0.2) g.armyKatah(u, 'calistus');
  }

  /* ---- Imperial Knights ---- */
  function oathChoice(g, p, q) {
    if (q.kind === 'quality') return 'valour';              // one hit and one wound again, every time a Knight attacks
    const chars = g.units.filter(u => u.owner !== p && !u.dead && !u.merged && (u.def.kw || []).includes('CHARACTER'));
    const frail = chars.map(u => ({ u, w: (u.def.w || 1) * (u.def.models || 1) })).sort((a, b) => a.w - b.w);
    if (q.kind === 'tyrant') return frail.length ? frail[0].u : undefined;
    // a character that a Knight's guns can simply remove is the surest deed; failing that, the table
    return (frail.length && frail[0].w <= 9) ? 'tyrant' : 'realm';
  }

  /* ---- Space Marines ---- */
  function doctrineChoice(g, p, q) {
    const mine = g.live(p).filter(u => ARMY_RULES.has(u, 'doctrines'));
    const can = id => q.options.includes(id);
    const stuck = mine.filter(u => g.isEngaged(u) && !fights(g, u) && reach(u) > 12);
    if (can('tactical') && (stuck.length >= 2 || (stuck.length === 1 && g.round >= 3))) return 'tactical';
    const charge = mine.reduce((s, u) => s + advanceGain(g, u), 0);
    if (can('assault') && charge >= 0.8) return 'assault';
    const short = mine.filter(u => !g.isEngaged(u) && !fights(g, u) && reach(u) > 0 && (() => {
      const near = Math.min(...g.live(1 - p).map(e => g.gap(u, e)).concat([99]));
      return near > reach(u) + moveOf(g, u) && near <= reach(u) + moveOf(g, u) + 3.5;
    })());
    if (can('devastator') && short.length >= 2) return 'devastator';
    return null;
  }

  /* ---- a detachment's stratagems and the choices on datasheets ---------------------------------
     Small, stated rules rather than a search: each says when the thing is worth its Command
     points. One point is kept back for a re-roll until the fourth battle round, when there is
     little left to save it for. */
  /* The Move a unit really has. A rule can change it (a lord whose unit keeps his pace), and the
     planner has to reckon with the same number the mover uses, or it stages a unit for a charge it
     thinks is out of reach and walks it 2" too far. Only at the second level of army rules, so
     every earlier run plays as it did. */
  function moveOf(g, u) { return (u.def.m || 6) + ((RULES_ON(g) && g.rules.full) ? ARMY_RULES.moveBonus(g, u) : 0); }
  const spare = (g, p, cost) => (g.cp[p] || 0) - cost >= (g.round >= 4 ? 0 : 1);
  const woundsLeft = u => (u.models || 1) * ((u.def && u.def.w) || 1);
  const bigPrize = u => !!u && (u.def.kw.includes("CHARACTER") || u.def.kw.includes("MONSTER") || u.def.kw.includes("VEHICLE"));
  function blessOne(g, p, q) {
    const pros = fightProspects(g, p);
    return q.options.slice().sort((a, b) => blessingWorth(g, p, [b], pros) - blessingWorth(g, p, [a], pros))[0] || null;
  }
  function stratChoice(g, p, q) {
    const u = q.unit, t = q.target;
    if (q.id === 'hack') {                       // +1 AP: only where armour is what is saving them
      const sv = (t && t.def.sv) || 7, inv = (t && t.def.inv) || 7;
      return spare(g, p, 1) && sv <= 4 && inv > sv + 1 && (woundsLeft(t) >= 6 || bigPrize(t)) && (u.models >= 3 || bigPrize(u));
    }
    if (q.id === 'aspire') return spare(g, p, 1) && !!t && (bigPrize(t) || woundsLeft(t) >= 8);
    if (q.id === 'resil') {                      // -1 Damage: against blows that do 2 or more, on something worth keeping
      const a = q.attacker, big = (a.def.weapons || []).some(w => w.type === 'M' && avgDice(w.d) >= 2);
      return spare(g, p, 2) && big && (bigPrize(u) || ((u.def.w || 1) >= 3 && woundsLeft(u) >= 6));
    }
    if (q.id === 'skulls') return spare(g, p, 1) && g.round <= 5;
    if (q.id === 'offering') return spare(g, p, 1) && g.round >= 2;
    // an advance that still ends in a charge: only when a normal move would not have got there
    if (q.id === 'frenzy') return spare(g, p, 1) && q.need > moveOf(g, u) + 6 && q.need <= moveOf(g, u) + 3.5 + 9;
    // a surge of 8" in place of D6+2": when the extra reach is what puts a charge on next turn
    if (q.id === 'bwrath') return spare(g, p, 1) && q.need >= 6 && q.need <= 20;
    if (q.id === 'scorn') return spare(g, p, 1) && q.mortals >= 2 && (bigPrize(u) || q.mortals * 2 >= woundsLeft(u));
    if (q.id === 'craven') return spare(g, p, 1) && !!t && (q.shocked || bigPrize(t) || woundsLeft(t) >= 5);
    const worth = x => !!x && (bigPrize(x) || woundsLeft(x) >= 8);
    const onObjective = x => (g.objectives || []).some(o => o.area && g.overlapsArea(x, o.area));
    const foesOf = list => list.filter(o => o.owner !== p), friendsOf = list => list.filter(o => o.owner === p);
    // better dice on an attack: only when the target is worth a Command point
    if (q.id === 'exile' || q.id === 'brutal' || q.id === 'interred' || q.id === 'bursts') return spare(g, p, 1) && worth(t);
    if (q.id === 'shadows') return spare(g, p, 1) && !!t && (bigPrize(t) || woundsLeft(t) >= 6);
    if (q.id === 'survivor') {                   // -1 to wound: against guns stronger than the hull and heavy enough to matter
      const a = q.attacker;
      return spare(g, p, 1) && (a.def.weapons || []).some(w => w.type === 'R' && (w.s || 0) > u.def.t && avgDice(w.d) >= 3);
    }
    if (q.id === 'vigil') {                      // -1 Damage, 2 CP: against blows or shots that do 2 or more
      const a = q.attacker;
      return spare(g, p, 2) && (a.def.weapons || []).some(w => w.type === (q.melee ? 'M' : 'R') && avgDice(w.d) >= 2) && (bigPrize(a) || woundsLeft(a) >= 6);
    }
    if (q.id === 'tilt') return spare(g, p, 1) && g.round <= 3;
    if (q.id === 'fury') return spare(g, p, 1) && q.need >= 6 && q.need <= 12;
    if (q.id === 'spear') return spare(g, p, 1) && (u.def.weapons || []).some(w => w.type === 'R' && (avgDice(w.d) >= 2 || avgDice(w.a) >= 4));
    if (q.id === 'spirits') return spare(g, p, 1) && q.mortals >= 3 && (bigPrize(u) || q.mortals * 2 >= woundsLeft(u));
    if (q.id === 'machine') return spare(g, p, 1) && (q.half || q.weapons.reduce((n, w) => n + avgDice(w.a) * (w.bearers || 1), 0) >= 8);
    if (q.id === 'snares') {                     // where somebody is coming to take it
      const o = q.objective;
      return spare(g, p, 1) && g.units.some(e => e.owner !== p && !e.dead && e.deployed && !e.embarkedIn && !e.merged && o.area && g.gap(e, u) <= 18);
    }
    if (q.id === 'krunch') return spare(g, p, 1) && q.foes.some(onObjective);
    if (q.id === 'fink') return spare(g, p, 1) && !!t && (bigPrize(t) || woundsLeft(t) >= 5);
    // a wreck that takes somebody with it: more of theirs than of ours in the blast
    if (q.id === 'noble' || q.id === 'animus') {
      const theirs = foesOf(q.near), ours = friendsOf(q.near);
      return (g.cp[p] || 0) >= 1 && theirs.length > ours.length && (theirs.some(bigPrize) || theirs.length >= 2 || q.id === 'noble');
    }
    if (q.id === 'headbutt') {                   // 8 dice, a 4+ each: the wounded first, then the biggest
      if ((g.cp[p] || 0) < 1) return null;
      return q.options.slice().sort((a, b) => (woundsLeft(a) <= 4 ? 0 : 1) - (woundsLeft(b) <= 4 ? 0 : 1) || (bigPrize(b) ? 1 : 0) - (bigPrize(a) ? 1 : 0) || woundsLeft(a) - woundsLeft(b))[0] || null;
    }
    if (q.id === 'grav') {                       // -1 to a charge: on the most dangerous unit whose charge is not already certain
      if (!spare(g, p, 1)) return null;
      const c = q.options.filter(o => o.need >= 5 && (o.unit.def.weapons || []).some(w => w.type === 'M'));
      return c.sort((a, b) => (bigPrize(b.unit) ? 1 : 0) - (bigPrize(a.unit) ? 1 : 0) || woundsLeft(b.unit) - woundsLeft(a.unit))[0] || null;
    }
    return false;
  }
  function abilityChoice(g, p, q) {
    const u = q.unit, foes = g.units.filter(e => e.owner !== p && !e.dead && e.deployed && !e.merged && !e.embarkedIn);
    if (q.id === 'duty') {                       // to the Armiger nearest the fight; the one that lets it run, to the furthest
      const near = a => foes.reduce((m, e) => Math.min(m, g.gap(a, e)), 99);
      const by = q.options.slice().sort((a, b) => near(a) - near(b));
      return (q.duty === 'errant' ? by[by.length - 1] : by[0]) || null;
    }
    if (q.id === 'loping') {                     // a screen keeps its distance, unless it is holding something
      if (q.onObjective) return null;
      const m = q.mover, melee = (m.def.weapons || []).some(w => w.type === 'M' && avgDice(w.a) * Math.max(1, m.models || 1) >= 5);
      const find = k => q.options.find(o => o.kind === k) || null;
      if (melee) return find('away');
      return find('objective');
    }
    if (q.id === 'unleash')                      // free: the newcomer with the most to lose
      return q.options.slice().sort((a, b) => (bigPrize(b) ? 1 : 0) - (bigPrize(a) ? 1 : 0) || woundsLeft(b) - woundsLeft(a))[0] || null;
    if (q.id === 'possessed') {                  // once a battle: on the first fight against something worth it
      const eng = g.engagedWith(u);
      return eng.some(e => bigPrize(e) || woundsLeft(e) >= 6) || g.round >= 4;
    }
    if (q.id === 'arch') {                       // once a battle: the turn the unit will reach a fight
      const near = foes.reduce((m, e) => Math.min(m, g.gap(u, e)), 99);
      return g.isEngaged(u) || near <= (moveOf(g, u) + 7.5) || (g.round >= 4 && near <= 24);
    }
    return true;
  }

  function ruleChoice(g, p, q) {
    if (!RULES_ON(g)) return undefined;
    const was = DECIDER;
    DECIDER = p;
    try {
      if (q.rule === 'blessings' && q.kind === 'one') return blessOne(g, p, q);
      if (q.rule === 'strat') return stratChoice(g, p, q);
      if (q.rule === 'ability') return abilityChoice(g, p, q);
      if (q.rule === 'blessings') return q.kind === 'reroll' ? blessReroll(g, p, q) : blessPick(g, p, q);
      if (q.rule === 'waaagh') return warCryNow(g, p, q);
      if (q.rule === 'katah') return katahChoice(g, p, q);
      if (q.rule === 'oath') return oathChoice(g, p, q);
      if (q.rule === 'doctrine') return doctrineChoice(g, p, q);
      if (q.rule === 'wrath') return wrathChoice(g, p, q);
    } catch (e) { return undefined; }
    finally { DECIDER = was; }
    return undefined;
  }
  if (typeof ARMY_RULES !== 'undefined') ARMY_RULES.chooser = ruleChoice;

  function takeMovement(g, p) {
    const T = buildTables(g, p);
    if (RULES_ON(g)) rilePhase(g, p);
    for (const u of T.mine) {
      if (u.moveMode) continue;
      // 23.02 — an AIRCRAFT cannot make any move type but an ingress move
      if (g.isAircraft(u)) { g.remainStationary(u); continue; }
      chooseFormation(g, u, T, p);

      if (g.isEngaged(u)) {
        // Fall back only when we cannot hurt what is on us; otherwise stay and fight.
        const foes = g.engagedWith(u);
        const out = foes.reduce((s, e) => s + look(T.melee, u, e), 0);
        const inc = foes.reduce((s, e) => s + damage(g, e, u, g.meleeLoadout(e, null), true), 0);
        const free = RULES_ON(g) && ARMY_RULES.shootAfterFallBack(g, u) && !fights(g, u) && reach(u) > 12;
        if (free || (out * 1.15 < inc && !u.def.kw.includes('VEHICLE'))) {
          /* Falling back, the AI took the first spot the engine would accept, in the order the
             candidates happen to be listed: due east, at full stretch, if that was legal. A person
             falls back to the best place open to them. Same spots, best first. */
          let done = false;
          const spots = candidates(g, u, 'normal').filter(c => !g.canStandAt(u, c.x, c.y))
            .map(c => ({ c, s: posScore(g, u, c.x, c.y, T, p) })).sort((a, b) => b.s - a.s);
          for (const { c } of spots) {
            if (!g.tryMove(u, c.x, c.y, 'fallback')) { done = true; break; }
          }
          if (!done) g.remainStationary(u);
        } else g.remainStationary(u);
        continue;
      }

      calistusNow(g, u);
      const stay = posScore(g, u, u.x, u.y, T, p);
      let best = { s: stay, x: u.x, y: u.y, mode: 'stationary' };
      // every spot that beats standing still, kept so that a refused first choice has a second
      const ranked = { normal: [], advance: [] };

      for (const c of candidates(g, u, 'normal')) {
        if (g.canStandAt(u, c.x, c.y)) continue;
        // 03.01 — do not score a destination the engine will refuse the path to
        if (g.pathCrossesEnemy(u, u.x, u.y, c.x, c.y, { mode: 'normal' })) continue;
        const s = posScore(g, u, c.x, c.y, T, p);
        if (s > stay) ranked.normal.push({ s, x: c.x, y: c.y });
        if (s > best.s) best = { s, x: c.x, y: c.y, mode: 'normal' };
      }

      // Advancing costs most shooting, so only consider it when standing still
      // is clearly not paying and the unit is not a gunline piece.
      /* An army rule can make an advance free: the unit may still charge after it, or every
         gun it has counts as an Assault weapon. Then it is weighed as the longer move it is. */
      const freeAdvance = RULES_ON(g) && (ARMY_RULES.chargeAfter(g, u, 'advance') || ARMY_RULES.assaultAll(g, u) ||
                                          (ARMY_RULES.freeAdvance(g, u) && spare(g, p, 1)));
      if (freeAdvance || (best.mode === 'stationary' && reach(u) <= 18)) {
        for (const c of candidates(g, u, 'advance')) {
          if (g.canStandAt(u, c.x, c.y)) continue;
          if (g.pathCrossesEnemy(u, u.x, u.y, c.x, c.y, { mode: 'advance' })) continue;
          const s = posScore(g, u, c.x, c.y, T, p) * (freeAdvance ? 1 : 0.85);
          if (s > stay) ranked.advance.push({ s, x: c.x, y: c.y });
          if (s > best.s + (freeAdvance ? 0.25 : 1)) best = { s, x: c.x, y: c.y, mode: 'advance' };
        }
      }

      /* 13.06 / 22.05 — go upstairs when it pays. A unit that is already
         standing in a ruin and has nowhere better to walk climbs to the deck if
         that buys Plunging Fire on somebody at ground level: +1 BS for the whole
         unit is worth more than a 3" reposition it did not want anyway.

         This exists so the rule is REACHABLE from every driver and not just from
         js/ui.js. Five stratagems in this project were implemented, tested and
         impossible to reach for months because only one driver knew about them,
         and a climb nothing ever performs is the same defect. */
      if (best.mode === 'stationary' && !u.z && g.canClimb(u) && g.deckAt(u.x, u.y) > 0) {
        const prey = T.foes.some(e => !e.z && g.gap(u, e) <= Game.PLUNGING_RANGE && g.hasLos(u, e));
        if (prey && !g.tryMove(u, u.x, u.y, 'normal', { climb: true })) continue;
      }
      if (best.mode === 'stationary') { g.remainStationary(u); continue; }
      /* 21.03 — take to the skies only when a wall is actually in the way. It
         costs 2" of the move, so a FLYING unit crossing open ground pays for
         nothing; and the price can put the chosen spot out of reach, so the
         destination is pulled back down the same line rather than abandoned. */
      if (g.canFly(u) && g.pathCrossesDense(u, u.x, u.y, best.x, best.y) &&
          !g.takeToTheSkies(u)) {
        const base = best.mode === 'advance' ? u.def.m + (u.advanceRoll || 0) : u.def.m;
        const allow = Math.max(0, base - 2);
        const d = Math.hypot(best.x - u.x, best.y - u.y);
        if (d > allow) {
          const f = allow / d;
          best.x = u.x + (best.x - u.x) * f;
          best.y = u.y + (best.y - u.y) * f;
        }
      }
      /* The spot was chosen before the advance roll, for an average roll. A person rolls and then
         moves as far toward it as the dice allow; the AI used to find the spot out of reach and
         stand still, having advanced nowhere. Pull the destination back down the same line. */
      /* 03 — a move need not be a straight line. When dense terrain lies across the straight path
         a person goes round it, counting every inch: one bend, on whichever side gets the unit
         nearest the spot it wanted, stopping short if the way round is longer than the move. */
      const bend = (c, mode) => {
        const bonus = RULES_ON(g) ? ARMY_RULES.moveBonus(g, u) : 0;
        const allow = Math.max(0, u.def.m + bonus + (mode === 'advance' ? (u.advanceRoll || 0) : 0) - (u.skies ? 2 : 0) - (u.skies ? 0 : (u.z || 0)));
        const dx = c.x - u.x, dy = c.y - u.y, L = Math.hypot(dx, dy);
        if (L < 1) return null;
        const nx = -dy / L, ny = dx / L;
        let pick = null;
        for (const f of [0.5, 0.3, 0.7]) for (const k of [2.5, -2.5, 5, -5, 8, -8, 11, -11]) {
          const v = { x: u.x + dx * f + nx * k, y: u.y + dy * f + ny * k };
          if (v.x < 0.5 || v.y < 0.5 || v.x > g.w - 0.5 || v.y > g.h - 0.5) continue;
          const l1 = Math.hypot(v.x - u.x, v.y - u.y), l2 = Math.hypot(c.x - v.x, c.y - v.y);
          if (l1 >= allow - 0.5) continue;
          if (g.pathCrossesDense(u, u.x, u.y, v.x, v.y) || g.pathCrossesEnemy(u, u.x, u.y, v.x, v.y, { mode })) continue;
          let ex = c.x, ey = c.y, tot = l1 + l2;
          if (tot > allow - 0.01) { const r = (allow - 0.01 - l1) / l2; ex = v.x + (c.x - v.x) * r; ey = v.y + (c.y - v.y) * r; tot = allow - 0.01; }
          if (g.pathCrossesDense(u, v.x, v.y, ex, ey) || g.pathCrossesEnemy(u, v.x, v.y, ex, ey, { mode })) continue;
          if (g.canStandAt(u, ex, ey)) continue;
          const gain = L - Math.hypot(c.x - ex, c.y - ey);          // how much nearer the spot it ends
          if (gain < 1) continue;
          if (!pick || gain > pick.gain + 0.01 || (Math.abs(gain - pick.gain) <= 0.01 && tot < pick.tot)) pick = { via: [v], x: ex, y: ey, tot, gain };
        }
        return pick;
      };
      const go = c => {
        /* 09.06: the roll is made, then the move. Made as its own call it is on the tape; rolled
           inside a move that was then refused, it stayed on the unit and was on no tape at all. */
        if (best.mode === 'advance' && !u.advanceRoll) g.rollAdvance(u);
        let no = g.tryMove(u, c.x, c.y, best.mode);
        if (no && /dense terrain is in the way/.test(no) && !u.skies) {
          const b = bend(c, best.mode);
          if (b) {
            no = g.tryMove(u, b.x, b.y, best.mode, { via: b.via });
            if (!no) { const st = g.aiStats || (g.aiStats = { moves: 0, stuck: 0, second: 0 }); st.bent = (st.bent || 0) + 1; return no; }
          }
        }
        if (no && best.mode === 'advance' && u.advanceRoll) {
          const bonus = RULES_ON(g) ? ARMY_RULES.moveBonus(g, u) : 0;
          const allow = Math.max(0, u.def.m + bonus + u.advanceRoll - (u.skies ? 2 : 0) - (u.skies ? 0 : (u.z || 0)));
          const d = Math.hypot(c.x - u.x, c.y - u.y) || 1;
          for (const f of [1, 0.85, 0.7, 0.5, 0.3]) {
            const k = Math.min(1, (allow * f - 0.01) / d);
            if (k <= 0) break;
            no = g.tryMove(u, u.x + (c.x - u.x) * k, u.y + (c.y - u.y) * k, 'advance');
            if (!no) break;
          }
        }
        return no;
      };
      let refused = go(best);
      const firstRefused = !!refused;
      /* A person whose first choice of spot turns out not to be legal (a wall across the path, a
         base that will not fit) picks the next best one. The AI stood the unit still. */
      if (refused) {
        const rest = ranked[best.mode].filter(c => c.x !== best.x || c.y !== best.y).sort((a, b) => b.s - a.s).slice(0, 10);
        for (const c of rest) { refused = go(c); if (!refused) break; }
      }
      const stats = g.aiStats || (g.aiStats = { moves: 0, stuck: 0, second: 0 });
      stats.moves++;
      if (firstRefused) stats.second++;
      if (refused) { stats.stuck++; g.remainStationary(u); }
    }
  }

  /* ----------------------------------------------------------- shooting */
  function takeShooting(g, p) {
    const T = buildTables(g, p);
    /* H2 FOCUS FIRE. The header calls this out: "No target priority across
       units. Each unit picks its own best target, so two units may overkill one
       thing while ignoring another. The overkill CAP below softens this but
       does not solve it."

       The cap cannot solve it, because it is computed per unit against a target
       that is still at full wounds as far as this unit knows. What every unit
       after the first needs is the MARGINAL value of its shooting: how much of
       the target this volley kills that the volleys already fired this phase
       did not. Book-keeping is one number per target.

         before = min(committed / wounds, 1)
         after  = min((committed + mine) / wounds, 1)
         frac   = after - before

       Both halves matter. A target already committed to death returns frac ~ 0,
       so the unit looks elsewhere instead of tipping a corpse; and a target one
       volley short of dying returns nearly its whole value to the unit that can
       finish it, which is the concentration half. A dead unit shoots back for
       nothing, so killing one outright is worth more than wounding two. */
    const committed = focusOn(p) ? new Map() : null;
    for (const u of T.mine) {
      // M8 objective actions are usually worth more than a round of shooting
      const acts = g.availableActions(u);
      if (acts.length && !g.startAction(u, acts[0].target)) continue;

      if (!g.canShoot(u)) continue;

      /* 10.02 — a unit selects ONE shooting type. Try each it is eligible for
         and keep the best target found across all of them. The damage model
         does not know about the close-quarters -1 or the indirect thresholds,
         so this compares types on which weapons and targets they unlock rather
         than on their exact hit chance — enough to prefer close-quarters over
         nothing when engaged, and to reach for indirect at a target it cannot
         see. */
      let best = null;
      for (const ty of g.shootingTypes(u)) {
        const weps = (u.def.weapons || []).filter(w => w.type === 'R' && g.weaponUsable(u, w, ty));
        if (!weps.length) continue;
        const seen = new Map();
        for (const w of weps) for (const t of g.validTargets(u, w, ty)) {
          if (!seen.has(t)) seen.set(t, []);
          seen.get(t).push(w);
        }
        for (const [t, ws] of seen) {
          let dm = damage(g, u, t, ws, false);
          // 04.02 — under model-to-model sight only the models that can see it fire
          const share = (ty !== 'indirect' && sightModels(g)) ? g.sightShare(u, t, true) : 1;
          dm *= share;
          const rw = Math.max(1, remainingWounds(t));
          const prior = committed ? (committed.get(t.uid) || 0) : 0;
          // cap the fraction at 1 so a unit does not chase an already-doomed target
          const frac = committed
            ? Math.min((prior + dm) / rw, 1) - Math.min(prior / rw, 1)
            : Math.min(dm / rw, 1);
          let v = frac * prize(g, t, p);
          if (g.hasCoverFast(u, t)) v *= 0.8;
          if (ty === 'indirect') v *= 0.5;          // hits on 6 unless spotted
          // finishing a unit off is worth more than spreading damage around
          if (prior + dm >= rw && prior < rw) v *= 1.25;
          if (!best || v > best.v) best = { v, t, ws, ty, share };
        }
      }
      if (best && best.v > 0) {
        u.shootType = best.ty;                      // read by resolveAttacks
        /* Booked BEFORE the dice, on the expectation rather than the result.
           Booking the actual damage afterwards would be the same greedy
           allocation with extra steps: the next unit chooses on what it expects
           to happen, and the engine has already applied the real casualties to
           remainingWounds() by then, so counting both would double-count. */
        if (committed)
          committed.set(best.t.uid, (committed.get(best.t.uid) || 0) +
                                    damage(g, u, best.t, best.ws, false) * best.share);
        /* 10.02 — every weapon has a target of its own, and all of them are chosen before any
           dice are rolled. The AI fired what could reach its chosen target and left the rest of
           the unit's guns silent: a squad whose heavy weapon picked something 30" off did
           nothing with its rifles while another enemy stood in front of it. Each weapon that
           cannot shoot the chosen target now takes the best target it can. */
        const others = new Map();
        const spare = (u.def.weapons || []).filter(w => w.type === 'R' && g.weaponUsable(u, w, best.ty) && !best.ws.includes(w));
        for (const w of spare) {
          let pick = null;
          for (const t of g.validTargets(u, w, best.ty)) {
            if (t === best.t) continue;
            const share = (best.ty !== 'indirect' && sightModels(g)) ? g.sightShare(u, t, true) : 1;
            const v = Math.min(damage(g, u, t, [w], false) * share / Math.max(1, remainingWounds(t)), 1) * prize(g, t, p);
            if (v > 0 && (!pick || v > pick.v)) pick = { v, t, share };
          }
          if (!pick) continue;
          if (!others.has(pick.t)) others.set(pick.t, { ws: [], share: pick.share });
          others.get(pick.t).ws.push(w);
        }
        if (committed) for (const [t, o] of others)
          committed.set(t.uid, (committed.get(t.uid) || 0) + damage(g, u, t, o.ws, false) * o.share);
        g.resolveAttacks(u, best.t, best.ws, false);
        for (const [t, o] of others) {
          if (u.dead || t.dead || !t.deployed) continue;
          const st = g.aiStats || (g.aiStats = { moves: 0, stuck: 0, second: 0 });
          st.split = (st.split || 0) + 1;
          g.resolveAttacks(u, t, o.ws, false);
        }
        u.shot = true;
      }
    }
  }

  /* ------------------------------------------------------------- charge */
  function takeCharge(g, p) {
    const T = buildTables(g, p);
    for (const u of g.live(p)) {
      if (!g.canCharge(u)) continue;
      const near = g.chargeTargets(u);
      if (!near.length) continue;

      // Is any of this worth it? Compare our melee output against what the
      // target will swing back, and do not charge purely to die.
      let worth = 0;
      for (const t of near) {
        if (g.gap(u, t) > 11) continue;
        const out = look(T.melee, u, t);
        const back = damage(g, t, u, g.meleeLoadout(t, null), true);
        const net = Math.min(out / Math.max(1, remainingWounds(t)), 1) * prize(g, t, p)
                  - Math.min(back / Math.max(1, remainingWounds(u)), 1) * killValue(g, u) * 0.5;
        if (net > worth) worth = net;
      }
      if (worth <= 0.5) continue;

      // C6 / 11.02 — roll first, then choose from what the roll actually reaches.
      const r = g.rollCharge(u);
      if (r.err) continue;
      let reachable = r.reachable || g.reachableChargeTargets(u);
      /* H13 — 15.02. The roll fell short of everything. Roll again if the charge was worth
         making, there is a point to pay for it, and what it needed is no worse than an 8. */
      if (!reachable.length && rerollOn(p) && stratOn(p) && worth > REROLL_WORTH && (g.cp[p] || 0) >= 1 && !u.chargeRerolled) {
        const ER = (typeof Game !== 'undefined' && Game.ENGAGEMENT_RANGE) || 2;
        const need = Math.min(...near.map(t => Math.ceil(g.gap(u, t) - ER)));
        if (need <= 8 && !g.useStratagem('reroll', p, { unit: u })) reachable = g.reachableChargeTargets(u);
      }
      if (!reachable.length) continue;

      let best = null;
      for (const t of reachable) {
        const out = look(T.melee, u, t);
        const back = damage(g, t, u, g.meleeLoadout(t, null), true);
        const v = Math.min(out / Math.max(1, remainingWounds(t)), 1) * prize(g, t, p)
                - Math.min(back / Math.max(1, remainingWounds(u)), 1) * killValue(g, u) * 0.5;
        if (!best || v > best.v) best = { v, t };
      }
      if (best && best.v > 0) g.commitCharge(u, [best.t]);
    }
  }

  /* -------------------------------------------------------------- fight */
  /**
   * BOTH players fight in the Fight phase, so this is scoped to the sides the
   * AI actually controls. Without that scoping an AI-vs-random comparison has
   * the AI resolving its opponent's melee as well, and the result is garbage.
   */
  function takeFight(g, sides) {
    const owns = u => sides.includes(u.owner);

    // 12.02 — pile in before anyone swings
    g.pileInStep(sides);

    /* 12.04 — players ALTERNATE selecting one unit each. So this acts only
       while the sequence is on one of our sides, and returns the moment it is
       not; playGame calls both policies round-robin until the step is done. */
    let guard = 0;
    while (guard++ < 200) {
      if (g.fightStepOver() || !sides.includes(g.fightTurn)) break;
      DECIDER = g.fightTurn;
      const able = g.units.filter(u => !u.dead && owns(u) && g.canFightNow(u));
      if (!able.length) {
        // nothing to select: pass if the rules allow it, else let normalise move on
        if (g.canPassFight(g.fightTurn)) g.passFight(g.fightTurn); else break;
        continue;
      }
      // resolve the hardest hitter first — it may remove models before they swing
      let best = null;
      const weigh = u => {
        const foes = g.engagedWith(u);
        const mw = foes.length ? g.meleeLoadout(u, null) : [];
        if (!mw.length) return;
        for (const t of foes) {
          const dm = damage(g, u, t, mw, true);
          const v = Math.min(dm / Math.max(1, remainingWounds(t)), 1) * killValue(g, t);
          if (!best || v > best.v) best = { v, u, t, mw };
        }
      };
      for (const u of able) weigh(u);
      if (!best) {
        /* 12.06 — a unit that is eligible to fight but is NOT engaged makes an overrun fight,
           which grants an extra pile-in first. That is how a unit whose charge target died
           reaches a new enemy instead of standing idle. The pile-in belongs to that unit's
           fight: it is made when the unit is selected, one unit at a time. The AI used to move
           every such unit while it was still weighing which to select, ahead of fights the
           other player had yet to make. */
        const runner = able.find(u => !g.engagedWith(u).length && g.canOverrun(u));
        if (runner) {
          g.overrunPileIn(runner);
          weigh(runner);
          if (!best) { g.markFought(runner); continue; }
        } else {
          // eligible but with nothing to swing at — spend the activation
          g.markFought(able[0]);
          continue;
        }
      }
      g.resolveAttacks(best.u, best.t, best.mw, true);
      g.markFought(best.u);          // hands the sequence to the opponent
    }
  }

  /* --------------------------------------------------------- deployment */
  /** How good a spot this is to stand in, before the battle starts. */
  function placeScore(g, u, x, y, forward) {
    const p = u.owner, cx = g.w / 2, cy = g.h / 2;
    const ox = u.x, oy = u.y; u.x = x; u.y = y;
    let s = 0;
    try {
      for (const o of g.objectives) {
        const w = objWeight(g, o, p);
        if (!w) continue;
        if (g.overlapsArea(u, o.area)) s += w * 1.6;
        else s += w / (1 + g.gapToPoint(u, o) * 0.22);
      }
      // forward units push toward the middle, gunlines hang back
      const toCentre = Math.hypot(x - cx, y - cy);
      s += forward ? -toCentre * 0.12 : toCentre * 0.05;
      if (!forward && standoffOn(p)) {
        /* H6. Depth is paid for directly, because at set-up most of the enemy is not on the
           table yet and the only thing known about it is which zone it will start in. What
           IS on the table is charged for at its first-turn reach. */
        s += Math.min(30, zoneGap(g, x, y, g.zones[1 - p])) * 0.25;
        for (const e of g.live(1 - p)) {
          if (!isMeleeUnit(g, e)) continue;
          s -= 6 * reachOdds(g.gap(u, e), moveOf(g, e));
        }
      }
      if (g.areasContaining(u, false).length) s += 2.5;      // cover / obscuring
      // spacing: crowding wastes board control and invites blast
      for (const o of g.live(p)) {
        if (o === u) continue;
        const d = g.gap(u, o);
        if (d < 3) s -= (3 - d) * 1.2;
      }
    } finally { u.x = ox; u.y = oy; }
    return s;
  }

  /**
   * Deployment is a placement problem, not a movement one: spread out, stay in
   * the zone, and favour ground that is near the objectives we will want.
   * Shooty units want range and cover; melee units want to be as far forward
   * as the zone allows. An INFILTRATORS unit is the one exception to "stay in
   * the zone" — see the 24.20 block below.
   */
  function deployOne(g, u) {
    const p = u.owner, z = g.zones[p];
    DECIDER = p;
    const xs = z.map(q => q.x), ys = z.map(q => q.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    const forward = isMeleeUnit(g, u) || reach(u) < 18;
    // H11 -- the same search, asked a fuller question
    const place = deployOn(p) ? ((x, y) => placeScoreSetUp(g, u, x, y, null))
                              : ((x, y) => placeScore(g, u, x, y, forward));

    /* `zone` -- and a stricter one. Game.deployUnit accepts a unit whose CENTRE is in the
       zone, so a unit set up at the front edge stands half outside it; the rule is wholly
       within, and 24.32 then refuses that unit its scout move (canScout asks for the whole
       footprint). With `zone` on (or `deploy`, or `pvp`) the AI sets up wholly inside. The
       engine's looser test is left as it is -- see docs/GLIDEPATH.md, 2027-01-01 (night). */
    const strict = zoneOn(p);
    const inside = (x, y) => {
      const ox = u.x, oy = u.y; u.x = x; u.y = y;
      try { return g.whollyInZone(u, p); } finally { u.x = ox; u.y = oy; }
    };

    let best = null;
    for (const whole of (strict ? [true, false] : [false])) {
      for (let i = 0; i < 400; i++) {
        const x = x0 + think(g)() * (x1 - x0);
        const y = y0 + think(g)() * (y1 - y0);
        if (!g.inZone(x, y, p)) continue;
        if (whole && !inside(x, y)) continue;
        if (g.canStandAt(u, x, y)) continue;
        const s = place(x, y);
        if (!best || s > best.s) best = { s, x, y };
      }
      if (best) break;                     // a unit too big to fit wholly inside falls back to the old test
    }

    /* 24.20 — an INFILTRATORS unit may set up anywhere more than 8" from the
       enemy zone and every enemy unit, which is usually much closer to the
       midfield objectives. Scored on the same scale as an in-zone spot and only
       taken if it genuinely wins, so this can never make deployment worse.

       Known gap: a unit with BOTH Infiltrators and Scouts forfeits its scout
       move by infiltrating, because 24.32 is eligible only while the unit is
       wholly within its own zone — and placeScore does not know that, so it
       compares a forward spot against an in-zone one that would also have got a
       free move. Infiltrating usually still lands further up, so this is a
       mis-scoring rather than a mistake, but it is a real one. Aeldari Rangers
       and Space Marine Scout Squads are both this shape. */
    if (g.canInfiltrate(u)) {
      for (let i = 0; i < 500; i++) {
        const x = think(g)() * g.w, y = think(g)() * g.h;
        if (g.inZone(x, y, p)) continue;          // in-zone is the loop above
        if (g.infiltrateLegal(u, x, y)) continue;
        if (g.canStandAt(u, x, y)) continue;
        const s = place(x, y);
        if (!best || s > best.s) best = { s, x, y, infil: true };
      }
    }

    if (best && !g.deployUnit(u, best.x, best.y)) return true;

    // fall back to anywhere legal rather than leaving the unit undeployed
    for (let i = 0; i < 600; i++) {
      const x = x0 + think(g)() * (x1 - x0);
      const y = y0 + think(g)() * (y1 - y0);
      if (!g.inZone(x, y, p)) continue;
      if (!g.deployUnit(u, x, y)) return true;
    }
    return false;
  }

  /* ----------------------------------------------------------- reserves */
  /**
   * The share of the army the AI is willing to hold in Strategic Reserves.
   *
   * 20.01 caps reserves at half the army. Committing all of that is a trap:
   * primary scoring starts in battle round 2 and reserves cannot arrive before
   * it, so everything held back concedes the opening objectives. A third is a
   * starting point, not a result — it is a number to be measured with
   * tools/archetype.js, not argued about.
   *
   * Mutable so a harness can sweep it: `node tools/archetype.js --reserve 0.5`.
   * Setting it to 0 turns reserves off entirely, which is the control.
   */
  /* missionAware: false | true | [p0, p1]. Per seat, so one policy can be
     duelled against the other in the same game -- see tools/duel.js. Default
     off, so every existing suite and every recorded number is unchanged. */
  /* stratagems DEFAULTS ON, and it is the only one of the three that does.
     It is the only one measured better: 54.6% [50.6, 58.6] over 600 duelled
     games, +4.69 VP and +3.19 primary VP a game, every interval clear of its
     null (tools/duel.js, and the addendum of 2026-09-11). missionAware and
     focusFire were measured and are null, so they stay off -- a heuristic that
     cannot be shown to help is not a default.

     TURNING THIS ON MOVES THE BASELINE. Any batch number taken before
     2026-09-11 was measured against an opponent that spent no CP at all. */
  const CFG = { reserveShare: 0.33, missionAware: false, focusFire: false,
                stratagems: true, standoff: false, modelCap: false,
                ride: false, stage: false, ingress: false, pvp: false,
                deploy: false, cards: false, reroll: false, zone: false };

  /**
   * 20.01 / 24.09 — decide what to hold back, before anything is deployed.
   *
   * Only DEEP STRIKE units are worth reserving. Without it a unit arrives wholly
   * within 6" of a battlefield edge (20.04), which is nearly always further from
   * the fight than where it would have deployed, so reserving it is a straight
   * loss. With it, the unit picks its spot anywhere more than 8" from the enemy.
   *
   * Shortest reach first: a melee or close-range unit gains most from choosing
   * where it appears, while a 48" gunline profits nothing from arriving late.
   */
  function chooseReserves(g, p) {
    if (g.phase !== 'deploy' || CFG.reserveShare <= 0) return 0;
    const cap = Math.min(g.reserveCap(), (g.pointsLimit || 2000) * CFG.reserveShare);
    const cands = g.units
      .filter(u => u.owner === p && !u.merged && !u.deployed && g.canDeepStrike(u))
      .sort((a, b) => reach(a) - reach(b));
    let spent = 0;
    for (const u of cands) {
      const pts = u.def.pts || 0;
      if (spent + pts > cap) continue;
      if (g.setReserve(u, true)) continue;   // engine refused: FORTIFICATION, or the 20.01 cap
      spent += pts;
    }
    return spent;
  }

  /**
   * 20.03 / 20.04 — bring reserves on during the Movement phase.
   *
   * cullReserves destroys anything still in reserve at the end of round 3, so
   * arriving somewhere mediocre beats not arriving. The random sample is backed
   * by a coarse grid scan for exactly that reason: on a crowded board a legal
   * arrival point can be a small target, and losing the unit outright is far
   * worse than landing it in a poor spot.
   */
  function takeReserves(g, p) {
    // ai.js does not assume the engine's globals are in scope (see line ~150)
    const SAFE = (typeof Game !== 'undefined' && Game.RESERVE_SAFE) || 8;
    /* H10 -- in round 2 the player who goes first has the opponent's Movement
       phase still to come, so its best melee unit waits for Rapid Ingress there
       and charges in round 3 on a full move. Anything still off the table in
       its own round-3 Movement phase comes on, because 20.04 destroys what has
       not arrived by the end of that round. */
    let held = null;
    if (ingressOn(p) && g.round === 2 && g.firstPlayer === p && (g.cp[p] || 0) >= 1) {
      for (const x of g.units) {
        if (x.owner !== p || !g.canIngress(x) || g.isAircraft(x) || !fights(g, x)) continue;
        if (!held || killValue(g, x) > killValue(g, held)) held = x;
      }
    }
    for (const u of g.units.filter(x => x.owner === p && g.canIngress(x))) {
      if (u === held) continue;
      let best = null;
      const consider = (x, y) => {
        if (g.ingressLegal(u, x, y)) return;
        let s = placeScore(g, u, x, y, true);
        // a deep striker arrives to do something: reward landing near a target
        const ox = u.x, oy = u.y; u.x = x; u.y = y;
        try {
          let near = Infinity;
          for (const e of g.live(1 - p)) near = Math.min(near, g.gap(u, e));
          if (near < Infinity) s += 8 / (1 + Math.max(0, near - SAFE) * 0.25);
        } finally { u.x = ox; u.y = oy; }
        if (!best || s > best.s) best = { s, x, y };
      };
      for (let i = 0; i < 400; i++) consider(think(g)() * g.w, think(g)() * g.h);
      if (!best) for (let x = 2; x < g.w; x += 2) for (let y = 2; y < g.h; y += 2) consider(x, y);
      if (best) g.ingress(u, best.x, best.y);
    }
  }

  /**
   * Deploy everybody. `sides` are the players this AI will go on to PLAY, and
   * it only reserves for those.
   *
   * That distinction is load-bearing. deployAll places both armies even in a
   * mixed-policy game — tests/airun.js deploys with it and then plays only one
   * side, leaving the other to randomPolicy, which has no ingress logic. Holding
   * units back for a player who will never bring them on means 20.04 destroys
   * them at the end of round 3 without their ever arriving: measured at 13 of 48
   * reserved units silently deleted, all on the side the AI was being scored
   * against. Reserving only for the sides being played makes that impossible.
   */
  function deployAll(g, sides) {
    let guard = 0;
    // reserves are declared before anything is set up (20.01)
    for (const p of (sides || [0, 1])) chooseReserves(g, p);
    // ...and so is who rides in what (18.01)
    for (const p of [0, 1]) loadTransports(g, p);
    // H11 -- scout moves are the driver's to choose, once the roll for first turn is known
    if (!g.scoutChooser && (deployOn(0) || deployOn(1))) g.scoutChooser = u => chooseScout(g, u);
    while (!g.allDeployed() && guard++ < 3000) {
      const p = g.nextDeployer();
      // 23.01 / 18.01 — an AIRCRAFT is already in reserves, and a unit that
      // starts embarked is already placed; neither is set up on the board
      const waiting = x => x.owner === p && !x.deployed && !x.merged && !x.inReserve && !x.embarkedIn;
      let u = g.units.find(waiting);
      /* H11 -- cheapest first, so that what the game turns on is set up last, with the most
         of the enemy on the table to be read. */
      if (u && deployOn(p)) {
        for (const x of g.units) if (waiting(x) && worthOf(g, x) < worthOf(g, u)) u = x;
      }
      if (!u) break;
      if (!deployOne(g, u)) {
        // give up on this one so the battle can still start
        u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 3 : g.h - 3;
        g.deployTurn = 1 - g.deployTurn;
        if (g.allDeployed()) g.beginBattle();
      }
    }
    return g.allDeployed();
  }

  /**
   * 18.01 — fill the transports before the battle.
   *
   * A list that paid for a Rhino paid for it to carry something, and the squad
   * that walks beside it is the squad that arrives late. The rule the AI plays
   * is deliberately plain: each transport takes the largest eligible unit that
   * still fits, shortest reach first, because a 48" gunline gains nothing from
   * riding and a melee squad gains the board.
   */
  function loadTransports(g, p) {
    if (g.phase !== 'deploy') return 0;
    const mine = g.units.filter(u => u.owner === p && !u.merged && !u.dead);
    const transports = mine.filter(u => g.isTransport(u) && !u.inReserve);
    let loaded = 0;
    for (const t of transports) {
      const riders = mine
        .filter(u => !u.deployed && !u.inReserve && !u.embarkedIn && !g.canCarry(t, u))
        .sort((a, b) => reach(a) - reach(b) || b.models - a.models);
      for (const u of riders) {
        if (g.canCarry(t, u)) continue;             // no longer fits
        if (!g.embarkAtStart(u, t)) loaded++;
        if (g.capacityLeft(t) <= 0) break;
      }
    }
    return loaded;
  }

  /**
   * 18.04 — get out when there is something to get out for.
   *
   * The transport is a delivery system, so the passengers leave when the ride
   * has arrived: an objective or an enemy within a short walk. Otherwise they
   * stay aboard, which is what keeps them alive on the way across.
   */
  function takeDisembark(g, p) {
    if (rideOn(p)) return takeDisembarkRide(g, p);
    for (const u of g.units) {
      if (u.owner !== p || u.dead || u.merged || !u.embarkedIn) continue;
      const mode = g.disembarkMode(u);
      if (!mode) continue;
      const t = u.embarkedIn;
      const near = g.objectives.some(o => !o.razed && g.gapToArea(t, o.area) <= 9) ||
                   g.live(1 - p).some(e => g.gap(t, e) <= 12);
      if (!near) continue;
      // a combat disembark costs models; only take one to reach an objective
      if (mode === 'combat' && !g.objectives.some(o => !o.razed && g.gapToArea(t, o.area) <= 6)) continue;
      const reach = mode === 'combat' ? 6 : 3;
      let best = null;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        for (const f of [0.9, 0.6]) {
          const x = t.x + Math.cos(a) * reach * f, y = t.y + Math.sin(a) * reach * f;
          if (g.disembarkLegal(u, x, y, mode)) continue;
          const s = placeScore(g, u, x, y, false);
          if (!best || s > best.s) best = { s, x, y };
        }
      }
      if (best) g.disembark(u, best.x, best.y);
    }
  }

  /**
   * H8 -- 18.04 read for what each mode is FOR.
   *
   *   Tactical (the transport has not moved): the squad sets up within 3" and
   *     may then move and charge. This is the delivery. A melee squad takes it
   *     when that walk puts a likely charge on something worth charging.
   *   Rapid (the transport has moved): no charge this turn. Worth it for a
   *     squad that shoots, or to stand on an objective late in the game.
   *   Combat: battle-shocked and no charge. Never chosen.
   *
   * Otherwise the squad rides, which is what keeps it alive on the way.
   */
  function takeDisembarkRide(g, p) {
    const foes = g.live(1 - p).filter(e => !g.isAircraft(e));
    for (const u of g.units) {
      if (u.owner !== p || u.dead || u.merged || !u.embarkedIn) continue;
      const mode = g.disembarkMode(u);
      if (!mode || mode === 'combat') continue;
      const t = u.embarkedIn, melee = fights(g, u), walk = mode === 'tactical' ? moveOf(g, u) : 0;

      let aim = null;
      if (melee) {
        if (mode === 'tactical') {
          for (const e of foes) {
            const odds = reachOdds(Math.max(0, g.gap(t, e) - DISEMBARK), moveOf(g, u));
            if (odds < 0.5) continue;
            const out = safeDamage(g, u, e, g.meleeLoadout(u, null, e), true);
            const back = safeDamage(g, e, u, g.meleeLoadout(e, null, u), true);
            const v = (Math.min(out / Math.max(1, remainingWounds(e)), 1) * killValue(g, e)
                     - Math.min(back / Math.max(1, remainingWounds(u)), 1) * killValue(g, u) * 0.5) * odds;
            if (v > 0.5 && (!aim || v > aim.v)) aim = { v, e };
          }
        }
      } else {
        for (const e of foes) {
          const d = g.gap(t, e);
          if (d <= reach(u) + DISEMBARK + walk && (!aim || d < aim.d)) aim = { d, e };
        }
      }
      // an objective to stand on: a shooting squad any time, a melee squad once the game is being decided
      let ground = null;
      if (!aim && (!melee || g.round >= 4)) {
        for (const o of g.objectives) {
          if (o.razed) continue;
          const d = g.gapToArea(t, o.area);
          if (d <= DISEMBARK + walk && (!ground || d < ground.d)) ground = { d, o };
        }
      }
      if (!aim && !ground) continue;

      /* Somewhere that FITS. The old search stood the squad's centre inside the
         transport; walk outward along each bearing until the engine accepts. */
      const goal = aim ? aim.e : ground.o;
      let best = null;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        for (let r = 1; r <= 9; r += 0.5) {
          const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r;
          if (g.disembarkLegal(u, x, y, mode)) continue;
          const d = Math.hypot(x - goal.x, y - goal.y);
          if (!best || d < best.d) best = { d, x, y };
          break;                                   // the nearest legal spot on this bearing is the one within 3"
        }
      }
      if (best) g.disembark(u, best.x, best.y);
    }
  }

  /**
   * H10 -- 15.07 Rapid Ingress, at the end of the opponent's Movement phase.
   *
   * One melee unit from reserve, set down where its charge NEXT turn is likely
   * and where as little as possible can see it or reach it first. Returns true
   * if a unit arrived.
   */
  function takeIngress(g, p) {
    if (g.round < 2 || (g.cp[p] || 0) < 1) return false;
    const waiting = g.units.filter(u => u.owner === p && !u.dead && !u.merged && u.inReserve &&
                                        !u.embarkedIn && !g.isAircraft(u) && fights(g, u));
    if (!waiting.length) return false;
    const foes = g.live(1 - p).filter(e => !g.isAircraft(e));
    if (!foes.length) return false;
    let best = null;
    for (const u of waiting) {
      if (g.canStratagem('ingress', p, { unit: u })) continue;
      const out = new Map(), back = new Map(), shot = new Map();
      const ox = u.x, oy = u.y;
      // a unit in reserve is nowhere; give the damage model a position to measure from while it is asked
      u.x = g.w / 2; u.y = g.h / 2;
      try {
        for (const e of foes) {
          out.set(e, safeDamage(g, u, e, g.meleeLoadout(u, null, e), true));
          back.set(e, safeDamage(g, e, u, g.meleeLoadout(e, null, u), true));
          shot.set(e, safeDamage(g, e, u, (e.def.weapons || []).filter(w => w.type === 'R'), false));
        }
      } finally { u.x = ox; u.y = oy; }
      const rw = Math.max(1, remainingWounds(u)), kv = killValue(g, u);
      const consider = (x, y) => {
        if (g.ingressLegal(u, x, y)) return;
        u.x = x; u.y = y;
        let s = 0;
        try {
          for (const e of foes) {
            const gp = g.gap(u, e);
            const mine = reachOdds(gp, moveOf(g, u));
            if (mine && out.get(e)) s += Math.min(out.get(e) / Math.max(1, remainingWounds(e)), 1) * killValue(g, e) * mine;
            // they still have this turn's Shooting and Charge phases, and it is standing 8" away
            const need = Math.ceil(gp - ((typeof Game !== 'undefined' && Game.ENGAGEMENT_RANGE) || 2));
            const their = need <= 2 ? 1 : need > 12 ? 0 : TWO_D6[need];
            if (their && back.get(e)) s -= Math.min(back.get(e) / rw, 1) * kv * their * STAGE_RISK;
            if (shot.get(e) && gp <= reach(e) && seeShare(g, e, u)) s -= Math.min(shot.get(e) / rw, 1) * kv * 0.42;
          }
        } finally { u.x = ox; u.y = oy; }
        if (!best || s > best.s) best = { s, u, x, y };
      };
      for (let i = 0; i < 300; i++) consider(think(g)() * g.w, think(g)() * g.h);
    }
    if (!best || best.s <= 0.5) return false;
    if (g.useStratagem('ingress', p, { unit: best.u })) return false;
    return !g.ingress(best.u, best.x, best.y);
  }

  /* ---------------------------------------------------------- the phase */
  /**
   * Play the current phase for the sides this AI controls (default: whoever is
   * active). Never advances the phase itself — the caller owns nextPhase(), so
   * this composes with a different policy on the other side.
   *
   * Movement, Shooting and Charge belong to the active player and the engine
   * enforces that; only Fight is shared, and it is scoped explicitly.
   */
  function takePhase(g, sides) {
    const mine = sides || [g.activePlayer];
    g.units.forEach(u => { u._aiThreat = null; u._aiFights = null; });
    const p = g.activePlayer;
    /* Reactions belong to whichever of our seats is NOT the active player, and
       they run after the active player has acted -- Fire Overwatch's window is
       a unit that has finished a move, so firing first would be shooting at
       where it used to be. In the branch where we do not drive the active
       player at all, the other policy has not moved yet when this runs; that
       path is not what tools/duel.js exercises and the timing there is a
       known approximation. */
    const react = () => { for (const s of mine) if (s !== p) { DECIDER = s; takeReactions(g, s); } DECIDER = p; };
    DECIDER = p;
    if (g.phase === 'fight') { takeStratagems(g, p); takeFight(g, mine); return; }
    if (!mine.includes(p)) { react(); return; }
    // 20.04 — reserves arrive in the Movement phase, before anything else moves
    /* 18.04 — twice, because both orders are real. Before the transports move,
       a TACTICAL disembark lets the passengers get out and still walk; after
       they move, a RAPID one is the Rhino delivering its squad, which is the
       whole point of owning one. The first pass only fires when the ride has
       already arrived somewhere worth standing, so nobody gets out at home. */
    if (g.phase === 'movement') {
      takeReserves(g, p); takeDisembark(g, p); takeMovement(g, p); takeDisembark(g, p);
    }
    else if (g.phase === 'shooting') { takeStratagems(g, p); takeShooting(g, p); }
    else if (g.phase === 'charge') { takeCharge(g, p); takeStratagems(g, p); }
    react();
  }

  /**
   * Play a whole game out. `opts.sides` are the players this AI runs;
   * `opts.other(g, sides)` is an optional policy for everyone else, called for
   * the same phase so the two can share the Fight phase properly.
   */
  /**
   * One phase, start to finish: act, then advance the game.
   *
   * This is the body of playGame's loop and nothing else. It exists on its own
   * so a caller can step a battle a phase at a time -- the game screen's "AI
   * phase" button does, to let a game be watched instead of only counted --
   * and it is what playGame itself runs, so a game stepped by hand and a game
   * run in one call make the same engine calls in the same order and draw the
   * same dice from the same seed.
   */
  function playPhase(g, sides, opts = {}) {
    const rest = [0, 1].filter(s => !sides.includes(s));
    if (g.phase === 'fight') {
      /* 12.04 alternation: each policy acts only while the sequence is on one
         of its own sides, so drive them round-robin until the step is done or
         neither can make progress. */
      for (let k = 0; k < 400 && !g.fightStepOver(); k++) {
        const before = `${g.fightTurn}:${g.fightStep}:${g.units.filter(u => u.fought).length}`;
        takePhase(g, sides);
        if (rest.length && opts.other) opts.other(g, rest);
        if (before === `${g.fightTurn}:${g.fightStep}:${g.units.filter(u => u.fought).length}`) break;
      }
      // consolidation happens after all the fighting (12.07)
      g.consolidateStep(sides);
      if (rest.length) g.consolidateStep(rest);
    } else {
      takePhase(g, sides);
      if (rest.length && opts.other) opts.other(g, rest);
    }
    g.nextPhase();
  }

  function playGame(g, opts = {}) {
    const sides = opts.sides || [0, 1];
    let steps = 0;
    while (!g.gameOver && steps++ < (opts.maxSteps || 600)) playPhase(g, sides, opts);
    return g;
  }

  return { takePhase, takeFight, playGame, playPhase, deployAll, deployOne, loadTransports,
           takeDisembark, chooseReserves, takeReserves, placeScore, chooseFormation,
           CFG, candidates,
           damage, weaponDamage, threat, killValue, objWeight, posScore,
           buildTables, remainingWounds, avgDice, woundOn, reach, isMeleeUnit,
           avgCapped, reachOdds, zoneGap, takeIngress, fights,
           placeScoreSetUp, exposure, chooseScout, cardVP, cardSteps, cardObjective, cardKill, cardAction, CARD_POS,
           worthOf, gunShare, takeCharge, ruleChoice, fightProspects, blessingWorth, advanceGain };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AI;
