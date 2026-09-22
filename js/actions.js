/* =====================================================================
   actions.js — Objective Actions and operation markers  (audit item M8)
   ---------------------------------------------------------------------
   11 of the 25 primary mission cards are two-sided. Side 2 is an Objective
   Action in the core rules' own shape (15.xx): STARTS / UNITS / USE LIMIT /
   COMPLETES / EFFECT, sometimes with a RESTRICTION. Performing it is what
   makes an objective "trapped", "decoyed", "triangulated" or "consecrated",
   and those words are the entire scoring condition on the front of the card.

   Rather than write a prose interpreter for eleven paragraphs, each action is
   implemented explicitly here against the transcribed text, which is quoted
   above it. Eleven small functions is fewer moving parts than a rules engine
   for a language with eleven sentences in it.

   Core action rules applied (15.xx "Performing Actions"): a unit that starts
   an action is not eligible to shoot or declare a charge for the rest of the
   turn; it cannot be battle-shocked, have OC 0, be engaged, or have advanced
   or fallen back; and if it moves before the action completes, it fails.

   Operation markers are the physical tokens the missions place and remove.
   Each player has a pool; markers sit at a point and remember the terrain
   area and objective they were placed in range of.
   ===================================================================== */

const MISSION_ACTIONS = (() => {

  /* ---------- per-player mission state ---------- */
  function freshState() {
    return {
      markers: [],            // {x, y, areaId, objId}
      trapped: new Set(),     // area ids  (Death Trap)
      decoyed: new Set(),     // objective ids (Smoke and Mirrors)
      triangulated: new Set(),// objective ids (Triangulation)
      consecrated: new Set(), // objective ids (Consecrate)
      trappedThisTurn: [],    // area ids trapped this turn
      // per-turn tallies the cards ask about
      sensorSweepThisTurn: 0,
      securedAssetThisTurn: 0,
      vanguardOpThisTurn: 0,
      extractIntelUnits: [],
      sabotageUnits: [],
      surveilledThisTurn: [], // enemy units
      condemned: [],          // enemy units (Punishment)
      condemnedLeftThisTurn: 0,
      consecrationUnits: []   // friendly units that destroyed something (Consecrate)
    };
  }

  function init(g) {
    g.missionState = [freshState(), freshState()];
    for (const p of [0, 1]) {
      const m = g.primary && g.primary[p];
      if (m && HOOKS[m.slug] && HOOKS[m.slug].onBattleStart) HOOKS[m.slug].onBattleStart(g, p);
    }
  }

  /** Reset the per-turn tallies at the start of a player's turn. */
  function startTurn(g, p) {
    const s = g.missionState && g.missionState[p];
    if (!s) return;
    s.trappedThisTurn = [];
    s.sensorSweepThisTurn = 0;
    s.securedAssetThisTurn = 0;
    s.vanguardOpThisTurn = 0;
    s.extractIntelUnits = [];
    s.sabotageUnits = [];
    s.surveilledThisTurn = [];
    s.condemnedLeftThisTurn = 0;
    const m = g.primary && g.primary[p];
    if (m && HOOKS[m.slug] && HOOKS[m.slug].onTurnStart) HOOKS[m.slug].onTurnStart(g, p);
  }

  /* ---------- markers ---------- */
  function placeMarker(g, p, pt, area, obj) {
    g.missionState[p].markers.push({
      x: pt.x, y: pt.y,
      areaId: area ? g.areas.indexOf(area) : (obj ? g.areas.indexOf(obj.area) : -1),
      objId: obj ? obj.id : null
    });
  }
  function removeMarker(g, p) {
    return g.missionState[p].markers.pop() || null;
  }
  function markersNear(g, p, obj) {
    return g.missionState[p].markers.filter(m => m.objId === obj.id);
  }

  /* ---------- eligibility helpers ---------- */
  const objsInRange = (g, u) => g.objectives.filter(o => !o.razed && g.overlapsArea(u, o.area));
  const areasIn = (g, u) => g.areas.filter(a => g.overlapsArea(u, a));
  const notHome = (g, p, o) => !(o.kind === 'home' && o.homeOf === p);

  /**
   * 15.xx — a unit is eligible to start an action unless it is off the board,
   * battle-shocked, OC 0, engaged, or advanced/fell back this turn. It also may
   * not already be performing one.
   */
  function canAct(g, u) {
    if (u.dead || !u.deployed || u.battleShocked) return false;
    if (u.action) return false;
    if ((u.def.oc || 0) === 0) return false;
    if (g.isEngaged(u)) return false;
    if (u.moveMode === 'advance' || u.moveMode === 'fallback') return false;
    const kw = (u.def.kw || []).map(k => k.toUpperCase());
    if (kw.includes('AIRCRAFT') || kw.includes('FORTIFICATION')) return false;
    return true;
  }

  /* =====================================================================
     The eleven actions. `targets(g,p,u)` lists what this unit could act on;
     `effect(g,p,u,t)` applies the EFFECT; `completes(g,p,u,t)` is the
     COMPLETES test, or null when the action completes immediately.
     ===================================================================== */
  const ACTIONS = {
    // Booby Trap — "One friendly unit within range of one objective (excluding
    // your home objective) or within one terrain area that is not within your
    // deployment zone, that you have not yet trapped." Completes immediately.
    'death-trap': {
      name: 'Booby Trap', immediate: true,
      targets(g, p, u) {
        const s = g.missionState[p];
        return areasIn(g, u)
          .filter(a => !g.inZone(a.x, a.y, p) && !s.trapped.has(g.areas.indexOf(a)))
          .map(a => ({ kind: 'area', area: a, id: g.areas.indexOf(a),
                       label: a.objective ? 'objective area' : 'terrain area' }));
      },
      // "Each unit that starts this action this phase must be within a different terrain area."
      distinct: t => 'area' + t.id,
      effect(g, p, u, t) {
        const s = g.missionState[p];
        s.trapped.add(t.id);
        s.trappedThisTurn.push(t.id);
        placeMarker(g, p, t.area, t.area, null);
      }
    },

    // Decoy — an objective you control at end of turn becomes decoyed.
    'smoke-and-mirrors': {
      name: 'Decoy',
      targets(g, p, u) {
        const s = g.missionState[p];
        return objsInRange(g, u).filter(o => notHome(g, p, o) && !s.decoyed.has(o.id))
                                .map(o => ({ kind: 'objective', obj: o, id: o.id, label: 'objective' }));
      },
      distinct: t => 'obj' + t.id,
      completes: (g, p, u, t) => t.obj.held === p,
      effect(g, p, u, t) {
        g.missionState[p].decoyed.add(t.obj.id);
        placeMarker(g, p, t.obj, null, t.obj);
      }
    },

    // Triangulate — same shape, from the second battle round.
    'triangulation': {
      name: 'Triangulate', fromRound: 2, oncePerTurn: true,
      targets(g, p, u) {
        return objsInRange(g, u).filter(o => notHome(g, p, o))
                                .map(o => ({ kind: 'objective', obj: o, id: o.id, label: 'objective' }));
      },
      completes: (g, p, u, t) => t.obj.held === p,
      effect(g, p, u, t) {
        g.missionState[p].triangulated.add(t.obj.id);
        placeMarker(g, p, t.obj, null, t.obj);
      }
    },

    // Extract Intelligence — place a marker on an objective that has none of yours.
    'gather-intel': {
      name: 'Extract Intelligence', fromRound: 2,
      targets(g, p, u) {
        return objsInRange(g, u)
          .filter(o => notHome(g, p, o) && markersNear(g, p, o).length === 0)
          .map(o => ({ kind: 'objective', obj: o, id: o.id, label: 'objective' }));
      },
      distinct: t => 'obj' + t.id,
      completes: (g, p, u, t) => t.obj.held === p,
      effect(g, p, u, t) {
        g.missionState[p].extractIntelUnits.push(u);
        placeMarker(g, p, t.obj, null, t.obj);
      }
    },

    // Maintain Control — a central objective, once per turn.
    'vital-link': {
      name: 'Maintain Control', oncePerTurn: true,
      targets(g, p, u) {
        return objsInRange(g, u).filter(o => o.kind === 'centre')
                                .map(o => ({ kind: 'objective', obj: o, id: o.id, label: 'central objective' }));
      },
      completes: (g, p, u, t) => t.obj.held === p,
      effect(g, p, u, t) { placeMarker(g, p, t.obj, null, t.obj); }
    },

    // Sensor Sweep — remove one of the OPPONENT's markers. Locate and Deny and
    // Extract Relic print the same action; they score it in opposite directions.
    'locate-and-deny': sensorSweep(),
    'extract-relic': sensorSweep(),

    // Secure Asset / Sabotage / Vanguard Operation — the unit itself is the effect.
    'secure-asset': {
      name: 'Secure Asset', oncePerTurn: true,
      targets(g, p, u) {
        return objsInRange(g, u).filter(o => notHome(g, p, o))
                                .map(o => ({ kind: 'objective', obj: o, id: o.id, label: 'objective' }));
      },
      completes: (g, p, u, t) => t.obj.held === p,
      effect(g, p) { g.missionState[p].securedAssetThisTurn++; }
    },

    'sabotage': {
      name: 'Sabotage',
      targets(g, p, u) {
        return objsInRange(g, u).filter(o => notHome(g, p, o))
                                .map(o => ({ kind: 'objective', obj: o, id: o.id, label: 'objective' }));
      },
      distinct: t => 'obj' + t.id,
      completes: (g, p, u, t) => t.obj.held === p,
      effect(g, p, u, t) { g.missionState[p].sabotageUnits.push(u); }
    },

    'vanguard-operation': {
      name: 'Vanguard Operation', oncePerTurn: true,
      targets(g, p, u) {
        return areasIn(g, u)
          .filter(a => inTerritory(g, a, 1 - p))
          .map(a => ({ kind: 'area', area: a, id: g.areas.indexOf(a), label: 'terrain area' }));
      },
      completes: (g, p, u, t) => !g.live(1 - p).some(e => g.overlapsArea(e, t.area)),
      effect(g, p) { g.missionState[p].vanguardOpThisTurn++; }
    },

    /* --- secondary-mission actions (Cleanse, Plunder) --- */

    // Cleanse: "One friendly unit within range of one objective (excluding your
    // home objective)", completes if that unit controls it at end of turn.
    'cleanse': {
      name: 'Cleanse',
      targets(g, p, u) {
        return objsInRange(g, u).filter(o => notHome(g, p, o))
                                .map(o => ({ kind: 'objective', obj: o, id: o.id, label: 'objective' }));
      },
      distinct: t => 'obj' + t.id,
      completes: (g, p, u, t) => t.obj.held === p,
      effect(g, p, u, t) {
        const st = g.secState && g.secState[p];
        if (st) st.cleansedThisTurn.push(t.obj.id);
      }
    },

    // Plunder: "One unit within a terrain area that is not within your
    // territory", completes immediately.
    'plunder': {
      name: 'Plunder', immediate: true, oncePerTurn: true,
      targets(g, p, u) {
        return areasIn(g, u).filter(a => !inTerritory(g, a, p))
                            .map(a => ({ kind: 'area', area: a, id: g.areas.indexOf(a),
                                         label: 'terrain area' }));
      },
      effect(g, p) {
        const st = g.secState && g.secState[p];
        if (st) st.plunderedThisTurn++;
      }
    },

    // Surveil the Foe — mark an enemy unit, resolves immediately.
    'surveil-the-foe': {
      name: 'Surveil the Foe', immediate: true,
      targets(g, p, u) {
        const s = g.missionState[p];
        return g.live(1 - p)
          .filter(e => !s.surveilledThisTurn.includes(e) &&
                       g.gap(u, e) <= 18 && g.hasLos(u, e))
          .map(e => ({ kind: 'unit', unit: e, id: e.uid, label: 'enemy unit' }));
      },
      effect(g, p, u, t) { g.missionState[p].surveilledThisTurn.push(t.unit); }
    }
  };

  function sensorSweep() {
    return {
      name: 'Sensor Sweep', oncePerTurn: true,
      // "A unit cannot start this action if there is only one operation marker
      // on the battlefield." Sweeps remove the OPPONENT's markers.
      restricted: (g, p) => g.missionState[1 - p].markers.length <= 1,
      targets(g, p, u) {
        return objsInRange(g, u).filter(o => o.kind === 'centre')
                                .map(o => ({ kind: 'objective', obj: o, id: o.id, label: 'central objective' }));
      },
      completes: (g, p, u, t) => t.obj.held === p,
      effect(g, p) {
        g.missionState[p].sensorSweepThisTurn++;
        removeMarker(g, 1 - p);
      }
    };
  }

  const inTerritory = (g, pt, player) =>
    player === 0 ? pt.y < g.h / 2 : pt.y >= g.h / 2;

  /* =====================================================================
     Standing rules — the paragraphs above the scoring boxes.
     ===================================================================== */
  const HOOKS = {
    // "START OF THE BATTLE: Select five terrain areas not within your deployment
    // zone; for each one, place one of your operation markers within it."
    'locate-and-deny': {
      onBattleStart(g, p) {
        const areas = g.areas.filter(a => !g.inZone(a.x, a.y, p));
        areas.slice(0, 5).forEach(a => placeMarker(g, p, a, a, null));
      }
    },

    // "START OF YOUR TURN: Select one to three enemy units ... those units are
    // condemned." Prefer units on objectives or that killed something last turn.
    'punishment': {
      onTurnStart(g, p) {
        const s = g.missionState[p];
        // a condemned unit that has since left the battlefield scores; count those
        s.condemnedLeftThisTurn = 0;
        const foes = g.live(1 - p);
        const pick = foes.filter(u => u.startedTurnOnObjective || u.killedSomethingLastTurn);
        s.condemned = (pick.length ? pick : foes).slice(0, 3);
      }
    },

    // "Each time a friendly unit destroys a unit, that friendly unit becomes a
    // consecration unit. At the end of your turn ... select one objective it is
    // within range of (excluding your home objective) that has not been
    // consecrated ... that objective is consecrated."
    'consecrate': {
      onKill(g, p, killer) {
        const s = g.missionState[p];
        if (killer && !s.consecrationUnits.includes(killer)) s.consecrationUnits.push(killer);
      },
      onTurnEnd(g, p) {
        const s = g.missionState[p];
        const left = [];
        for (const u of s.consecrationUnits) {
          if (u.dead || !u.deployed) continue;
          const o = objsInRange(g, u).find(x => notHome(g, p, x) && !s.consecrated.has(x.id));
          if (o) { s.consecrated.add(o.id); placeMarker(g, p, o, null, o); }
          else left.push(u);
        }
        s.consecrationUnits = left;
      }
    },

    // "Each time a friendly unit ends a move within range of one objective that
    // has any of your opponent's operation markers within range of it, remove
    // those operation markers."
    'surveil-the-foe': {
      onMoveEnd(g, p, u) {
        const foe = g.missionState[1 - p];
        for (const o of objsInRange(g, u)) {
          for (let i = foe.markers.length - 1; i >= 0; i--) {
            if (foe.markers[i].objId === o.id) foe.markers.splice(i, 1);
          }
        }
      }
    }
  };

  /* =====================================================================
     Engine-facing API
     ===================================================================== */

  /**
   * Which mission actions are open to this unit right now. A player can have
   * one from their primary and one from an active secondary (Cleanse or
   * Plunder), so this returns every option rather than the first.
   */
  function available(g, p, u) {
    const slugs = [];
    if (g.primary && g.primary[p]) slugs.push(g.primary[p].slug);
    const st = g.secState && g.secState[p];
    if (st) st.active.forEach(s => { if (ACTIONS[s]) slugs.push(s); });
    const out = [];
    for (const slug of slugs) out.push(...availableFor(g, p, u, slug));
    return out;
  }

  function availableFor(g, p, u, slug) {
    const A = ACTIONS[slug];
    if (!A || !g.missionState) return [];
    if (g.phase !== 'shooting') return [];
    if (A.fromRound && g.round < A.fromRound) return [];
    if (!canAct(g, u)) return [];
    if (A.restricted && A.restricted(g, p)) return [];

    const started = (g.actionsThisPhase && g.actionsThisPhase[p]) || [];
    const usedThisTurn = ((g.actionsThisTurn && g.actionsThisTurn[p]) || [])
      .filter(x => x === slug).length;
    if (A.oncePerTurn && usedThisTurn >= 1) return [];

    let ts = A.targets(g, p, u) || [];
    if (A.distinct) {
      const taken = new Set(started.filter(x => x.slug === slug).map(x => x.key));
      ts = ts.filter(t => !taken.has(A.distinct(t)));
    }
    return ts.map(t => ({ action: A.name, slug, target: t }));
  }

  /** Start one. Returns an error string, or null on success. */
  function start(g, p, u, target) {
    const opts = available(g, p, u);
    /* `kind` and `slug` narrow the match when the caller states them. A caller
       that states only an id gets the option with that id -- which is what a
       transcript written before js/record.js stored the whole target carries,
       and refusing those would make the one human recording unreplayable over
       a field it never wrote down. */
    const pick = target
      ? opts.find(o => o.target.id === target.id &&
                       (target.kind == null || o.target.kind === target.kind) &&
                       (!target.slug || o.slug === target.slug))
      : opts[0];
    if (!pick) return 'no legal objective action for that unit';
    const A = ACTIONS[pick.slug];

    u.action = { slug: pick.slug, name: A.name, target: pick.target, startedRound: g.round };
    // 15.xx — starting an action costs the unit its shooting and its charge
    u.shot = true;
    u.chargeAttempted = true;
    u.actionStartPos = { x: u.x, y: u.y };

    g.actionsThisPhase = g.actionsThisPhase || [[], []];
    g.actionsThisTurn = g.actionsThisTurn || [[], []];
    if (A.distinct) g.actionsThisPhase[p].push({ slug: pick.slug, key: A.distinct(pick.target) });
    g.actionsThisTurn[p].push(pick.slug);

    if (A.immediate) {
      A.effect(g, p, u, pick.target);
      u.action = null;
      g.say && g.say('p' + p, `<b>${u.name}</b> performs <b>${A.name}</b>.`);
    } else {
      g.say && g.say('p' + p, `<b>${u.name}</b> starts <b>${A.name}</b>.`);
    }
    return null;
  }

  /** End of turn: complete the actions whose COMPLETES condition now holds. */
  function resolve(g, p) {
    if (!g.missionState) return;
    const m = g.primary && g.primary[p];
    const A = m && ACTIONS[m.slug];
    for (const u of g.units) {
      if (u.owner !== p || !u.action) continue;
      const act = ACTIONS[u.action.slug];
      const t = u.action.target;
      let done = false;
      if (!u.dead && u.deployed && (!act.completes || act.completes(g, p, u, t))) {
        // a unit that moved after starting does not complete (15.xx)
        const moved = u.actionStartPos &&
          (Math.abs(u.x - u.actionStartPos.x) > 0.01 || Math.abs(u.y - u.actionStartPos.y) > 0.01);
        if (!moved) { act.effect(g, p, u, t); done = true; }
      }
      if (done) g.say && g.say('p' + p, `<b>${u.name}</b> completes <b>${act.name}</b>.`);
      u.action = null; u.actionStartPos = null;
    }
    if (m && HOOKS[m.slug] && HOOKS[m.slug].onTurnEnd) HOOKS[m.slug].onTurnEnd(g, p);
    // a condemned unit that has left the battlefield
    const s = g.missionState[p];
    s.condemnedLeftThisTurn = s.condemned.filter(u => u.dead || !u.deployed).length;
    if (g.actionsThisPhase) g.actionsThisPhase[p] = [];
    if (g.actionsThisTurn) g.actionsThisTurn[p] = [];
  }

  function onKill(g, killerOwner, killer) {
    const m = g.primary && g.primary[killerOwner];
    if (m && HOOKS[m.slug] && HOOKS[m.slug].onKill) HOOKS[m.slug].onKill(g, killerOwner, killer);
  }
  function onMoveEnd(g, p, u) {
    const m = g.primary && g.primary[p];
    if (m && HOOKS[m.slug] && HOOKS[m.slug].onMoveEnd) HOOKS[m.slug].onMoveEnd(g, p, u);
  }

  /** Clear the phase's distinct-target list when the Shooting phase ends. */
  function endPhase(g) { if (g.actionsThisPhase) g.actionsThisPhase = [[], []]; }

  /* =====================================================================
     Saving. The state holds Sets (which JSON drops silently) and direct unit
     references (which are a cycle, exactly like attached units were). Pack it
     down to arrays and uids on the way out and rebuild on the way in.
     ===================================================================== */
  const UNIT_LISTS = ['consecrationUnits', 'condemned', 'surveilledThisTurn',
                      'extractIntelUnits', 'sabotageUnits'];
  const SET_FIELDS = ['trapped', 'decoyed', 'triangulated', 'consecrated'];

  function pack(g) {
    if (!g.missionState) return null;
    return g.missionState.map(st => {
      const out = {};
      for (const [k, v] of Object.entries(st)) {
        if (SET_FIELDS.includes(k)) out[k] = [...v];
        else if (UNIT_LISTS.includes(k)) out[k] = v.map(u => u && u.uid).filter(x => x != null);
        else out[k] = v;
      }
      return out;
    });
  }

  function unpack(g, packed) {
    g.missionState = [freshState(), freshState()];
    if (!packed) return;
    const byUid = new Map(g.units.map(u => [u.uid, u]));
    packed.forEach((st, p) => {
      const cur = g.missionState[p];
      for (const [k, v] of Object.entries(st || {})) {
        if (SET_FIELDS.includes(k)) cur[k] = new Set(v || []);
        else if (UNIT_LISTS.includes(k)) cur[k] = (v || []).map(id => byUid.get(id)).filter(Boolean);
        else cur[k] = v;
      }
    });
  }

  return { init, startTurn, available, start, resolve, onKill, onMoveEnd, endPhase,
           pack, unpack,
           placeMarker, removeMarker, markersNear, freshState, ACTIONS, HOOKS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MISSION_ACTIONS;
