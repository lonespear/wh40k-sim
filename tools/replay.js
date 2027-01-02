/*
 * replay.js — play a tape back, and say whether it came back the same battle.
 *
 * A tape (js/record.js) is a battle's seed, its settings, both armies in full, and every engine
 * call that was a decision, each with the position of the dice stream before it and the answers
 * given to an army's own questions while it ran. That is everything the battle was: put the same
 * calls to a fresh engine in the same order and the same battle comes out.
 *
 *   rebuild(E, tape)          a fresh game with the tape's settings, nothing played
 *   apply(g, action)          one recorded decision, put to the engine
 *   replay(E, tape, opts)     the whole tape; { g, refused, firstRefused, drift, firstOff }
 *   print(g)                  the state of a battle as one string, for comparing two
 *
 * opts.strict: do not put the dice stream back before each action. The battle then has to
 * reproduce from its seed and its decisions alone. `drift` is the first action at which the
 * stream was not where the recording had it (-1 if it never left).
 */
/** The weapons an action names: by their place on the datasheet when the tape has it, else by name. */
function weapons(u, a) {
  const all = (u.def && u.def.weapons) || [];
  if (Array.isArray(a.wi) && a.wi.every((i, k) => all[i] && (!a.weapons || all[i].n === a.weapons[k]))) return a.wi.map(i => all[i]);
  // by name, an older tape's way: and only weapons of the kind the action uses, since a spear can
  // be on the datasheet twice under one name, once to shoot with and once to fight with
  const type = a.kind === 'fight' ? 'M' : 'R';
  return all.filter(w => w.type === type && (a.weapons || []).includes(w.n));
}

function apply(g, a) {
  const by = id => g.units.find(u => u.uid === id);
  switch (a.kind) {
    case 'move':       return g.tryMove(by(a.uid), a.x, a.y, a.mode, a.opts || {});
    case 'embarkStart': return g.embarkAtStart(by(a.uid), by(a.into));
    case 'embark':     return g.embark(by(a.uid), by(a.into));
    case 'disembark':  return g.disembark(by(a.uid), a.x, a.y);
    case 'skies':      return g.takeToTheSkies(by(a.uid), a.on !== false);
    case 'mobile':     return g.declareMobile(by(a.uid), a.on !== false);
    case 'stay':       return g.remainStationary(by(a.uid));
    case 'deploy':     return g.deployUnit(by(a.uid), a.x, a.y);
    case 'shoot': {
      const u = by(a.uid), t = by(a.target);
      if (!u || !t) return 'missing unit';
      if (a.shootType) u.shootType = a.shootType;
      const use = weapons(u, a);
      return g.resolveAttacks(u, t, use.length ? use : u.def.weapons.filter(w => w.type === 'R'), false, a.opts);
    }
    case 'rollCharge': return g.rollCharge(by(a.uid));
    /* 09.06 — reapplied so the roll comes off the stream where the recording
       took it. Without it tryMove rolls its own and the unit is refused as
       "too far" for a move it plainly made. */
    case 'advanceRoll': { const u = by(a.uid); return u ? (g.rollAdvance(u), null) : 'no unit'; }
    case 'charge':     return g.commitCharge(by(a.uid), (a.targets || []).map(by).filter(Boolean));
    case 'fight': {
      const u = by(a.uid);
      if (!u) return 'missing unit';
      // made as one call with a list of weapons: put to the engine the same way
      if (a.via === 'attacks') {
        const t = by((a.targets || [])[0]);
        return t ? g.resolveAttacks(u, t, weapons(u, a), true, a.opts) : 'missing unit';
      }
      const w = (u.def.weapons || []).find(x => x.n === a.weapon) || g.bestMelee(u);
      return g.resolveMelee(u, (a.targets || []).map(by).filter(Boolean), w);
    }
    case 'overrun':    return g.overrunPileIn(by(a.uid));
    case 'pileInStep': return g.pileInStep(a.sides || undefined);
    case 'consolidateStep': return g.consolidateStep(a.sides || undefined);
    case 'pileIn':     return g.pileIn(by(a.uid));
    case 'consolidate': return g.consolidate(by(a.uid));
    case 'markFought': return g.markFought(by(a.uid));
    case 'passFight':  return g.passFight(a.player);
    case 'formation':  return g.setFormation(by(a.uid), a.formation, a.facing);
    case 'stratagem':  return g.useStratagem(a.id, a.player,
                         { unit: by(a.unit), target: by(a.target) });
    case 'rile':       return g.armyRile(by(a.uid), a.how, (a.targets || []).map(by).filter(Boolean));
    case 'katah':      return g.armyKatah(by(a.uid), a.id);
    case 'ingress':    return g.ingress(by(a.uid), a.x, a.y);
    case 'reserve':    return g.setReserve(by(a.uid), a.on);
    /* M8 — an objective action. Older transcripts stored the target's id alone;
       MISSION_ACTIONS.start needs its `kind` too, so those replay as the first
       legal option rather than being refused outright. */
    case 'action':     return g.startAction(by(a.uid),
                         a.target == null ? null
                         : (typeof a.target === 'object' ? a.target : { id: a.target }));
    case 'endPhase':   return g.nextPhase();
    default:           return 'unknown action ' + a.kind;
  }
}

/** A fresh game with everything the tape says the battle was set up with. */
function rebuild(E, t) {
  (t.datasheets || []).forEach((ds, i) => {
    const label = t.armies && t.armies[i] && t.armies[i].faction;
    if (label && ds && E.FACTIONS) E.FACTIONS[label] = ds;
  });
  const c = t.config || {};
  const missions = (E.PRIMARY && E.PRIMARY.data && E.PRIMARY.data.missions) || {};
  const primary = (c.primary || [null, null]).map(s => (s && missions[s]) || null);
  return new E.Game({
    size: c.pointsLimit || 2000, rounds: c.maxRounds || 5, seed: t.seed,
    missionId: c.missionId, deployId: c.deployId, layoutId: c.layoutId,
    sight: c.sight,                                                    // 06.01; older tapes name none
    armyRules: c.armyRules === 'full' ? 'full' : !!c.armyRules,        // older tapes played none
    slate: c.slate || null,                                            // older tapes were played at launch rules
    armies: [JSON.parse(JSON.stringify(t.armies[0])), JSON.parse(JSON.stringify(t.armies[1]))],
    primary: (primary[0] && primary[1]) ? primary : [null, null],      // each player's own primary
    secondaryMode: c.secondaryMode || undefined,
    secondaryFixed: c.secondaryFixed || undefined,
  });
}

function replay(E, t, opts = {}) {
  const g = rebuild(E, t);
  let refused = 0, firstRefused = -1, drift = -1, firstOff = -1;
  t.actions.forEach((a, i) => {
    const want = a.before && a.before.rng, has = g.rand && g.rand.getState;
    if (want != null && has && drift < 0 && (g.rand.getState() >>> 0) !== (want >>> 0)) drift = i;
    if (!opts.strict && want != null && g.rand && g.rand.setState) g.rand.setState(want);
    g.answerFeed = a.answers ? a.answers.slice() : null;
    let err;
    try { err = apply(g, a); } catch (e) { err = 'threw: ' + e.message; }
    // an entry marked `refused` was refused when it was recorded too, and is there for what it rolled
    if (!a.refused && ((typeof err === 'string' && err) || (err && err.err))) { refused++; if (firstRefused < 0) firstRefused = i; }
    // the first action that left the dice stream somewhere the recording did not
    if (firstOff < 0 && a.rngAfter != null && has && (g.rand.getState() >>> 0) !== (a.rngAfter >>> 0)) firstOff = i;
  });
  g.answerFeed = null;
  return { g, refused, firstRefused, drift, firstOff };
}

/** Everything about a battle that two people looking at the table and the score sheet could
    compare: the score, Command points, every unit and objective, the cards, the dice stream,
    and the whole of the log (which has every roll in it). */
function print(g) {
  const unit = u => [u.uid, +(+u.x).toFixed(4), +(+u.y).toFixed(4), u.models, u.wounds, !!u.dead, !!u.deployed,
                     !!u.battleShocked, u.embarkedIn ? u.embarkedIn.uid : null, !!u.inReserve,
                     (u.groups || []).map(x => [x.n, x.cur])];
  return JSON.stringify({
    vp: g.vp, cp: g.cp, round: g.round, turn: g.turnNo, phase: g.phase, over: !!g.gameOver,
    units: g.units.map(unit),
    held: (g.objectives || []).map(o => [o.held, !!o.razed]),
    cards: (g.secState || []).map(s => s ? [s.mode, s.active, s.deck.length, s.discard.length] : null),
    rng: (g.rand && g.rand.getState) ? g.rand.getState() >>> 0 : null,
    log: (g.log || []).map(l => (l && (l.html || l.text || l.msg)) || String(l)),
  });
}

module.exports = { apply, rebuild, replay, print };
