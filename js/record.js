/* =====================================================================
   record.js — capture a human game as a replayable transcript
   ---------------------------------------------------------------------
   For behavioural cloning: play normally, and this writes down what you
   did so a policy can be pretrained on it before reinforcement learning
   has to discover the same things by trial.

   IT RECORDS ACTIONS, NOT OBSERVATIONS. The obvious design logs the
   1,204-float observation at each decision — about 3 MB a game, and
   frozen against whatever js/env.js encoded on the day. Instead this
   stores the seed and the raw action stream, and tools/build_demos.js
   replays it through the engine to derive (observation, action) pairs.
   Files are a few KB, and when the encoding changes the dataset is
   regenerated rather than thrown away.

   That only works because the engine is deterministic given a seed, so a
   recorded battle MUST be seeded. Arming the recorder seeds the battle.

   IT HOOKS THE ENGINE, NOT THE UI. Wrapping tryMove/resolveAttacks/
   commitCharge/... on the Game instance catches every decision however it
   was made — a click, a keyboard shortcut, auto-deploy — where hooking the
   six UI call sites would miss whatever route was added next.

   UNDO REWINDS THE TAPE. A retracted decision is not a demonstration; it
   is the opposite of one. Undo pops the samples it covers.
   ===================================================================== */

const REC = (() => {
  const WRAP = ['tryMove', 'remainStationary', 'resolveAttacks', 'rollCharge', 'rollAdvance',
                'commitCharge', 'resolveMelee', 'markFought', 'passFight',
                'setFormation', 'useStratagem', 'startAction', 'ingress',
                'setReserve', 'deployUnit', 'nextPhase', 'overrunPileIn',
                'pileIn', 'consolidate', 'takeToTheSkies', 'declareMobile',
                'embarkAtStart', 'embark', 'disembark', 'armyRile', 'armyKatah',
                'pileInStep', 'consolidateStep', 'undo'];

  let on = false, g = null, orig = null, tape = null;
  /** Which entries of the unit's datasheet a list of weapons is: two weapons can share a name. */
  function which(u, ws) {
    const all = (u && u.def && u.def.weapons) || [];
    // a weapon weighed against a target is a copy of the one on the datasheet, which it names in `_of`
    const wi = (ws || []).map(w => { const i = all.indexOf(w); return i >= 0 || !w || !w._of ? i : all.indexOf(w._of); });
    return wi.length && wi.every(i => i >= 0) ? { wi } : {};
  }
  /** A call's options, when it has any that survive JSON. */
  function plain(o) {
    if (!o || typeof o !== 'object') return {};
    try { const c = JSON.parse(JSON.stringify(o)); return Object.keys(c).length ? { opts: c } : {}; } catch (e) { return {}; }
  }
  /* resolveMelee resolves each weapon through resolveAttacks, and both are
     wrapped, so a fight made through the UI would be written down twice. Only
     the outermost recorded call is a decision; the rest is the engine working. */
  let depth = 0;

  const uid = u => (u && u.uid) || null;

  /** What a call looked like, in terms the replayer can reapply. */
  function describe(name, args) {
    const a = args;
    switch (name) {
      /* 09.07 / 21.03 / 24.35 — the decisions 11th edition makes BEFORE a move.
         None of them can be read back off the board afterwards: a unit that took
         to the skies is standing where a unit that walked could not have got to,
         and a Desperate Escape looks exactly like an Ordered Retreat once the
         mortal wounds have been taken. A transcript without them cannot replay. */
      case 'tryMove':          return { kind: 'move', uid: uid(a[0]), x: a[1], y: a[2], mode: a[3],
                                        opts: a[4] || null };
      /* 18 — a unit that got into a transport is off the board, and one that
         got out is somewhere the tape has to state: the disembark position is a
         choice, not a consequence of the transport's position. */
      /* An army's own actions (js/engine.js armyRile, armyKatah): which units were riled up and by
         whom, and the ka'tah a unit entered. Neither shows on the board. */
      case 'armyRile':         return { kind: 'rile', uid: uid(a[0]), how: a[1], targets: (a[2] || []).map(uid) };
      case 'armyKatah':        return { kind: 'katah', uid: uid(a[0]), id: a[1] };
      case 'embarkAtStart':    return { kind: 'embarkStart', uid: uid(a[0]), into: uid(a[1]) };
      case 'embark':           return { kind: 'embark', uid: uid(a[0]), into: uid(a[1]) };
      case 'disembark':        return { kind: 'disembark', uid: uid(a[0]), x: a[1], y: a[2] };
      case 'takeToTheSkies':   return { kind: 'skies', uid: uid(a[0]), on: a[1] !== false };
      case 'declareMobile':    return { kind: 'mobile', uid: uid(a[0]), on: a[1] !== false };
      case 'remainStationary': return { kind: 'stay', uid: uid(a[0]) };
      case 'deployUnit':       return { kind: 'deploy', uid: uid(a[0]), x: a[1], y: a[2] };
      /* isMelee decides the KIND, not a flag on it. Recording every
         resolveAttacks as a "shoot" put melee attacks in the shooting bucket:
         14 of 76 shoot records in the first real transcript were fight-phase
         attacks that no shooting action could ever match, and there were zero
         fight records because js/ai.js resolves melee through resolveAttacks
         directly rather than through resolveMelee. */
      /* A fight made as one call with a list of weapons (js/ai.js does) is written down as
         that: every weapon, which entry of the datasheet each is, and the call's own options.
         It used to keep the first weapon's name alone and replay through resolveMelee, which
         resolves each weapon as its own sequence: the same attacks, but rules that wait for
         "the attacking unit's attacks" then rolled in a different order. */
      case 'resolveAttacks':   return a[3]
        ? Object.assign({ kind: 'fight', via: 'attacks', uid: uid(a[0]), targets: [uid(a[1])],
            weapon: (a[2] && a[2][0] && a[2][0].n) || null,
            weapons: (a[2] || []).map(w => w && w.n) }, which(a[0], a[2]), plain(a[4]))
        : Object.assign({ kind: 'shoot', uid: uid(a[0]), target: uid(a[1]) }, which(a[0], a[2]), plain(a[4]), {
            weapons: (a[2] || []).map(w => w && w.n),
            /* 10.02 — which shooting type was chosen decides which weapons may
               fire and what they may target, so a transcript that omits it
               cannot be replayed: the replay infers a default and then finds the
               recorded target "not valid". */
            shootType: a[0] && a[0].shootType });
      case 'rollCharge':       return { kind: 'rollCharge', uid: uid(a[0]) };
      /* 09.06 — the Advance roll is made BEFORE the move, and js/ui.js makes it
         from a separate button so the player can see the range before choosing
         where to go. tryMove then REUSES the stored roll. The replay had no such
         call and no stored roll, so it rolled its own from a stream position the
         recorder had already advanced past, and got a different D6: two of the
         three surviving desyncs in the first human transcript were one Wulfen
         pack refused as "too far - 12.8\" of 10\"" for exactly that reason.
         js/ai.js never hit it because it lets tryMove do the rolling. */
      case 'rollAdvance':      return { kind: 'advanceRoll', uid: uid(a[0]) };
      case 'commitCharge':     return { kind: 'charge', uid: uid(a[0]),
                                        targets: (a[1] || []).map(uid) };
      case 'resolveMelee':     return { kind: 'fight', uid: uid(a[0]),
                                        targets: (a[1] || []).map(uid),
                                        weapon: a[2] && a[2].n };
      /* 12.06 — the extra pile-in an overrun fight grants. It MOVES the unit,
         and js/ai.js calls it on the engine directly rather than through any
         wrapped method, so a transcript without it replays every overrunning
         unit from the wrong position. That one omission was the whole of the
         1.3% replay desync: the drift surfaced 30-60 actions later as
         "overlapping a friendly unit" and "too far" refusals in the Movement
         phase, three rounds after the overrun that caused them. */
      case 'overrunPileIn':    return { kind: 'overrun', uid: uid(a[0]) };
      /* 12.02/12.07 — pile in and consolidate. The STEP functions run inside
         recorded calls (fightOrder inside nextPhase, normaliseFight inside
         markFought), where the depth guard keeps them off the tape and the
         outer call replays them. But a driver may also invoke them directly —
         js/ai.js re-runs pileInStep every takeFight iteration, which moves any
         unit that became engaged mid-phase (dragged in by an enemy's overrun).
         Those calls are depth 0, on no tape, and were the residual 0.1" of
         position drift after the overrun fix. */
      /* The steps themselves, when a driver runs one (js/ai.js does, each time round its fight
         loop): the step announces itself in the log, so a replay that made only its pile-ins
         came back a line short. Run inside nextPhase or markFought they are off the tape. */
      case 'pileInStep':       return { kind: 'pileInStep', sides: a[0] || null };
      case 'consolidateStep':  return { kind: 'consolidateStep', sides: a[0] || null };
      case 'pileIn':           return { kind: 'pileIn', uid: uid(a[0]) };
      case 'consolidate':      return { kind: 'consolidate', uid: uid(a[0]) };
      case 'markFought':       return { kind: 'markFought', uid: uid(a[0]) };
      case 'passFight':        return { kind: 'passFight', player: a[0] };
      case 'setFormation':     return { kind: 'formation', uid: uid(a[0]),
                                        formation: a[1], facing: a[2] };
      /* 15.01 selects targets BEFORE paying, and the target line is what
         `ctx` carries: {unit}, or {unit, target}. Recording only the id and the
         player replays as "select a unit first" and refuses. This was invisible
         while no driver used a stratagem -- the same shape as the five that sat
         listed, clickable and impossible for months -- and it broke the moment
         js/ai.js started spending CP. */
      case 'useStratagem':     return { kind: 'stratagem', id: a[0], player: a[1],
                                        unit: uid(a[2] && a[2].unit),
                                        target: uid(a[2] && a[2].target) };
      /* The whole target, not just its id. MISSION_ACTIONS.start matches on
         `id` AND `kind` (and `slug` when the target carries one), so an id on
         its own finds no option and the action replays as "no legal objective
         action for that unit". */
      case 'startAction':      return { kind: 'action', uid: uid(a[0]),
                                        target: a[1] ? { id: a[1].id != null ? a[1].id : null,
                                                         kind: a[1].kind || null,
                                                         slug: a[1].slug || null } : null };
      case 'ingress':          return { kind: 'ingress', uid: uid(a[0]), x: a[1], y: a[2] };
      case 'setReserve':       return { kind: 'reserve', uid: uid(a[0]), on: !!a[1] };
      case 'nextPhase':        return { kind: 'endPhase' };
      default:                 return null;
    }
  }

  function start(game, info) {
    if (on) stop();
    g = game;
    if (g.seed == null)
      throw new Error('a recorded battle must be seeded — arm the recorder before deploying');
    tape = {
      version: 1,
      startedAt: new Date().toISOString(),
      seed: g.seed,
      config: {
        w: g.w, h: g.h, pointsLimit: g.pointsLimit, maxRounds: g.maxRounds,
        missionId: g.mission && g.mission.id,
        deployId: g.deployMap && g.deployMap.id,
        layoutId: g.layout && g.layout.id,
        armyNames: g.armyNames.slice(),
        // 06.01 — the sight rule the battle was played under; a replay must use the same one
        sight: g.sightRule ? g.sightRule() : 'centre',
        // whether the army rules were played (js/armyrules.js); a replay must match
        armyRules: g.rules ? (g.rules.full ? 'full' : true) : false,
        // the rules update the battle was played under (null = the rulebook as launched)
        slate: g.slate || null,
        /* Each player's own primary mission, by its slug, and how each set up their
           secondaries. The game screen builds a battle with all three; without them a
           replay scored the shared mission and drew both players tactical cards. */
        primary: (g.primary || [null, null]).map(m => (m && m.slug) || null),
        secondaryMode: (g.secondarySetup && g.secondarySetup.mode) || null,
        secondaryFixed: (g.secondarySetup && g.secondarySetup.fixed) || null,
      },
      /* WHO DROVE EACH SEAT. The whole point of the corpus is to clone a HUMAN,
         and until now a transcript did not say whether one was involved: the
         four shipped recordings turned out to be AI self-play and nothing in
         the file said so, which took a regeneration experiment to establish.
         Worse, human games would land in the same directory and build_demos.js
         would blend both into one demos.jsonl with no way to separate them —
         an agent cloning "how I play" would be part-cloning the AI it is meant
         to beat. The caller declares it because only the caller knows: js/ui.js
         is hotseat, so both seats are human; tools/record_selfplay.js is neither.
         'unknown' is deliberately the default and deliberately ugly. */
      drivers: (info && info.drivers) || ['unknown', 'unknown'],
      /* The armies are stored in full. A transcript that cannot be replayed
         without the exact localStorage that produced it is not a transcript. */
      armies: (info && info.armies) || null,
      datasheets: (info && info.datasheets) || null,
      actions: [],
    };
    orig = {};
    g.answerLog = [];
    for (const name of WRAP) {
      if (typeof g[name] !== 'function') continue;
      orig[name] = g[name].bind(g);
      const fn = orig[name];
      g[name] = function (...args) {
        if (name === 'undo') {
          const before = g.phase, r = fn(...args);
          rewind();
          return r;
        }
        /* The RNG position is stored with every decision so a replay can resync.
           Replaying the action stream alone is not enough whenever anything
           unrecorded consumes randomness -- js/ai.js samples candidate
           positions, so any game with an AI opponent drifts: the dice diverge,
           casualties differ, and later moves land on "overlapping a friendly
           unit". One integer per decision removes the whole class of problem. */
        const before = { phase: g.phase, round: g.round, active: g.activePlayer,
                         fightTurn: g.fightTurn, fightStep: g.fightStep,
                         rng: (g.rand && g.rand.getState) ? g.rand.getState() : null };
        /* An army's own choices made while this call ran (a stratagem taken, a Blessing picked):
           js/armyrules.js writes each answer to g.answerLog, and they ride on the action that
           asked for them, so a replay can feed them back whoever gave them. */
        if (depth === 0 && g.answerLog) g.answerLog.length = 0;
        depth++;
        let err;
        try { err = fn(...args); } finally { depth--; }
        /* Only successful decisions are demonstrations. The engine returns a
           string (or {err}) when it refuses, and a refusal tells a learner
           nothing about what a good player does. */
        const refused = (typeof err === 'string' && err) || (err && err.err);
        if (!refused && depth === 0) {
          const d = describe(name, args);
          if (d && g.answerLog && g.answerLog.length) d.answers = g.answerLog.splice(0);
          /* Where the dice stream stood when the call returned. A replay that ends an action
             anywhere else has rolled different dice inside it, and this is how it is caught at
             the action it happened in rather than thirty actions later. */
          if (d && g.rand && g.rand.getState) d.rngAfter = g.rand.getState() >>> 0;
          if (d) tape.actions.push(Object.assign(d, { at: tape.actions.length, before }));
        }
        /* A call the engine refused is no demonstration, but one that rolled dice before it was
           refused has changed the battle: the roll stays where it was made. It goes on the tape
           marked `refused`, so a replay makes the same refused call and is left in the same
           state; a learner skips it. */
        else if (refused && depth === 0 && before.rng != null && (g.rand.getState() >>> 0) !== (before.rng >>> 0)) {
          const d = describe(name, args);
          if (d && g.answerLog && g.answerLog.length) d.answers = g.answerLog.splice(0);
          if (d) tape.actions.push(Object.assign(d, { refused: true, rngAfter: g.rand.getState() >>> 0, at: tape.actions.length, before }));
        }
        /* AUTO-SAVE WHEN THE BATTLE ENDS.
           The first version only saved when you pressed the button a second
           time, so a game you played to the end and then walked away from was
           lost -- which is exactly the game worth keeping, and exactly what
           happened the first time this was used for real. A recording that
           requires a closing ritual is a recording you will lose. */
        if (g.gameOver && !tape.autoSaved) {
          tape.autoSaved = true;
          Promise.resolve().then(() => save().then(r => {
            const n = tape.actions.length;
            if (typeof notice === 'function')
              notice(r && r.saved
                ? (r.saved === 'download'
                    ? 'Battle over \u2014 recording downloaded (' + n + ' decisions), because '
                      + 'serve.py is not running to store it.'
                    : 'Battle over \u2014 recording saved to data/recordings/' + r.saved
                      + ' (' + n + ' decisions).')
                : 'Battle over, but the recording could not be saved.');
            /* And say it somewhere that does not fade. A message that vanishes
               after four seconds is no use to someone who walked away from a
               finished battle, which is exactly who this path is for. */
            if (typeof onRecordingSaved === 'function') onRecordingSaved(r, n);
          }));
        }
        return err;
      };
    }
    on = true;
    return tape;
  }

  /** Undo rewinds to the last endPhase, which is as fine as the engine's own
      snapshot granularity allows. */
  function rewind() {
    if (!tape || !tape.actions.length) return;
    let i = tape.actions.length - 1;
    while (i > 0 && tape.actions[i].kind !== 'endPhase') i--;
    tape.actions.length = Math.max(0, i);
  }

  function stop() {
    if (!on) return tape;   // idempotent: autosave and the button can both land
    for (const name of Object.keys(orig || {})) g[name] = orig[name];
    g.answerLog = null;
    on = false;
    if (tape) {
      tape.endedAt = new Date().toISOString();
      tape.result = { vp: g.vp.slice(), round: g.round, gameOver: !!g.gameOver };
    }
    return tape;
  }

  const active = () => on;
  const count = () => (tape ? tape.actions.length : 0);

  /** Persist. Posts to serve.py when served; falls back to a download. */
  async function save() {
    const t = stop();
    if (!t) return null;
    const body = JSON.stringify(t);
    try {
      const r = await fetch('/rec', { method: 'POST', body });
      if (r.ok) return await r.json();
    } catch (e) { /* not served, or no endpoint — fall through */ }
    try {
      const blob = new Blob([body], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `demo-${t.seed}-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      return { saved: 'download' };
    } catch (e) { return { saved: false, error: String(e) }; }
  }

  return { start, stop, save, active, count, tape: () => tape };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = REC;
