/* =====================================================================
   primaries.js — per-player primary mission scoring
   ---------------------------------------------------------------------
   In 11th edition the primary mission is NOT shared. Each player's Force
   Disposition is crossed with their opponent's and the ordered pair names
   the primary THAT player scores, so the two of you are usually chasing
   different objectives at the same time.

   data/missions/primaries.json holds all 25 cards, hand-transcribed from
   the mission images: 100 scoring clauses across scoring blocks, plus the
   11 Objective Actions printed on the reverse of the two-sided cards.

   This file turns those clauses into something the engine can evaluate.
   Rather than invent a condition language for the transcription to target,
   the clause TEXT is compiled here against a table of explicit patterns.
   That keeps the transcription honest (it says what the card says) and puts
   every interpretation in one reviewable place.

   Anything that does not match a pattern is reported as unscored rather
   than silently counting zero — see `report()`. Today that is the clauses
   which depend on a mission's Objective Action (trapped / decoyed /
   triangulated / consecrated / surveilled / secured / sabotaged) and on
   operation markers, because the engine has no action system yet.
   ===================================================================== */

const PRIMARY = (() => {

  let DATA = null;

  async function load() {
    if (DATA) return DATA;
    try {
      const r = await fetch('data/missions/primaries.json');
      if (!r.ok) return null;
      DATA = await r.json();
    } catch (e) { return null; }
    return DATA;
  }
  function loadSync(doc) { DATA = doc; return DATA; }

  /** The mission `mine` scores when facing `theirs`. */
  function forDispositions(mine, theirs) {
    if (!DATA || !mine || !theirs) return null;
    const key = s => String(s).toLowerCase().replace(/[^a-z]+/g, '-');
    const row = DATA.matrix[key(mine)];
    const slug = row && row[key(theirs)];
    return slug ? DATA.missions[slug] : null;
  }

  /* ------------------------------------------------------------------
     Context: everything a clause can ask about, computed once per scoring.
     ------------------------------------------------------------------ */
  function context(g, p) {
    const opp = 1 - p;
    const live = g.objectives.filter(o => !o.razed);
    const mine = live.filter(o => o.held === p);
    const theirs = live.filter(o => o.held === opp);
    return {
      g, p, opp,
      objs: live,
      mine,
      theirs,
      // 14.01 objective types. The layouts type each objective home / centre /
      // no man's land; the cards call the last of those "expansion objectives".
      central: mine.filter(o => o.kind === 'centre'),
      expansion: mine.filter(o => o.kind === 'noman'),
      homeMine: live.find(o => o.kind === 'home' && o.homeOf === p) || null,
      homeOpp: live.find(o => o.kind === 'home' && o.homeOf === opp) || null,
      exclHome(list) { return list.filter(o => !(o.kind === 'home' && o.homeOf === p)); },
      // M8 state: markers and the flags the Objective Actions set
      ms: (g.missionState && g.missionState[p]) || null,
      msOpp: (g.missionState && g.missionState[1 - p]) || null,
      killsThisTurn: g.killsThisTurn[p] || 0,
      killsPrevTurn: (g.killsPrevTurn || [0, 0])[p] || 0,
      lostPrevTurn: (g.killsPrevTurn || [0, 0])[opp] || 0,
      killed: (g.killLog[p] || []),           // enemy units destroyed by p this turn
      liveUnits: g.live(p),
      enemyUnits: g.live(opp)
    };
  }

  const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const num = w => (N[String(w).toLowerCase()] != null ? N[String(w).toLowerCase()] : +w);

  /* ------------------------------------------------------------------
     Clause patterns. Each returns either a boolean (a flat condition) or
     an array (an "each" clause — one entry per qualifying thing).
     Order matters: the first match wins, so the more specific go first.
     ------------------------------------------------------------------ */
  const PATTERNS = [
    // ---- per-objective counting ("For each objective you control…") ----
    [/^for each objective you control that you did not control at the start of the turn \(excluding your home objective\)/i,
     c => c.exclHome(c.mine).filter(o => o.heldAtStart !== c.p)],

    [/^for each objective you control \(excluding your home objective\)/i,
     c => c.exclHome(c.mine)],

    [/^for each objective you control\b/i, c => c.mine],

    // ---- cumulative add-ons, which filter the set the previous clause made ----
    [/^for each of those objectives that is within your opponent'?s territory/i,
     (c, prev) => (prev || []).filter(o => inTerritory(c.g, o, c.opp))],

    [/^for each of those objectives \(excluding your home objective\) if you control your home objective/i,
     (c, prev) => (c.homeMine && c.homeMine.held === c.p) ? c.exclHome(prev || []) : []],

    [/^one or more of those objectives is a central objective/i,
     (c, prev) => (prev || []).some(o => o.kind === 'centre')],

    // ---- straight control checks ----
    [/^you control (\w+) or more objectives \(excluding your home objective\)/i,
     (c, _p, m) => c.exclHome(c.mine).length >= num(m[1])],

    [/^you control (\w+) or more objectives you did not control at the start of the turn \(excluding your home objective\)/i,
     (c, _p, m) => c.exclHome(c.mine).filter(o => o.heldAtStart !== c.p).length >= num(m[1])],

    [/^you control (\w+) or more central objectives and (\w+) or more expansion objectives/i,
     (c, _p, m) => c.central.length >= num(m[1]) && c.expansion.length >= num(m[2])],

    [/^you control (\w+) or more central objectives/i,
     (c, _p, m) => c.central.length >= num(m[1])],

    [/^you control (\w+) or more objectives\b/i,
     (c, _p, m) => c.mine.length >= num(m[1])],

    [/^you control more objectives than your opponent/i,
     c => c.mine.length > c.theirs.length],

    [/^you control your opponent'?s home objective/i,
     c => !!(c.homeOpp && c.homeOpp.held === c.p)],

    // ---- kills ----
    [/^for each enemy unit destroyed this turn/i, c => c.killed.slice()],

    [/^more enemy units were destroyed this turn than friendly units were destroyed in the previous turn/i,
     c => c.killsThisTurn > c.lostPrevTurn],

    [/^(\w+) or more enemy units were destroyed this turn by a friendly unit that was within range of (\w+) or more objectives/i,
     (c, _p, m) => c.killed.filter(k => k.killedByUnitOnObjective).length >= num(m[1])],

    [/^(\w+) or more enemy units that started the turn within range of (\w+) or more central objectives (are|were) destroyed/i,
     (c, _p, m) => c.killed.filter(k => k.startedTurnOnCentral).length >= num(m[1])],

    [/^(\w+) or more enemy units that started the turn within range of (\w+) or more objectives (are|were) destroyed/i,
     (c, _p, m) => c.killed.filter(k => k.startedTurnOnObjective).length >= num(m[1])],

    [/^(\w+) or more enemy units that started the turn within a terrain area (are|were) destroyed/i,
     (c, _p, m) => c.killed.filter(k => k.startedTurnInArea).length >= num(m[1])],

    [/^(\w+) or more enemy units were destroyed this turn/i,
     (c, _p, m) => c.killsThisTurn >= num(m[1])],

    // ---- positional ----
    [/^(\w+) or more friendly units are wholly within (\w+) different table quarters and not within 6" of the centre/i,
     (c, _p, m) => {
       const q = new Set();
       for (const u of c.liveUnits) {
         if (dist(u, { x: c.g.w / 2, y: c.g.h / 2 }) - u.radius <= 6) continue;
         const qq = quarter(c.g, u);
         if (qq != null && whollyInQuarter(c.g, u, qq)) q.add(qq);
       }
       return q.size >= num(m[2]) && c.liveUnits.length >= num(m[1]);
     }],

    [/^no enemy units are wholly within your territory/i,
     c => !c.enemyUnits.some(u => whollyInTerritory(c.g, u, c.p))],

    /* ================================================================
       M8 — clauses that depend on an Objective Action having been done,
       or on where the operation markers are.
       ================================================================ */

    // ---- Consecrate ----
    [/^(\w+) or (\w+) objectives are consecrated/i,
     (c, _p, m) => { const n = c.ms ? c.ms.consecrated.size : 0;
                     return n >= num(m[1]) && n <= num(m[2]); }],
    [/^(\w+) or more objectives are consecrated/i,
     (c, _p, m) => (c.ms ? c.ms.consecrated.size : 0) >= num(m[1])],
    [/^your opponent'?s home objective is consecrated/i,
     c => !!(c.ms && c.homeOpp && c.ms.consecrated.has(c.homeOpp.id))],

    // ---- Death Trap ----
    [/^for each terrain area trapped this turn/i,
     c => (c.ms ? c.ms.trappedThisTurn.slice() : [])],
    [/^for each of those terrain areas that is an objective/i,
     (c, prev) => (prev || []).filter(id => {
       const a = c.g.areas[id]; return a && a.objective; })],

    // ---- Smoke and Mirrors ----
    [/^for each objective that is decoyed/i,
     c => (c.ms ? [...c.ms.decoyed] : [])],
    [/^(\w+) or more objectives are decoyed/i,
     (c, _p, m) => (c.ms ? c.ms.decoyed.size : 0) >= num(m[1])],

    // ---- Triangulation ----
    [/^(\w+) objectives? (is|are) triangulated/i,
     (c, _p, m) => {
       const n = c.ms ? c.ms.triangulated.size : 0;
       return /or more/i.test(m[0]) ? n >= num(m[1]) : n === num(m[1]);
     }],
    [/^(\w+) or more objectives are triangulated/i,
     (c, _p, m) => (c.ms ? c.ms.triangulated.size : 0) >= num(m[1])],

    // ---- actions whose effect is on the unit ----
    [/^a friendly unit performed a sensor sweep this turn/i,
     c => !!(c.ms && c.ms.sensorSweepThisTurn > 0)],
    [/^a friendly unit secured the asset this turn/i,
     c => !!(c.ms && c.ms.securedAssetThisTurn > 0)],
    [/^a friendly unit performed a vanguard operation this turn/i,
     c => !!(c.ms && c.ms.vanguardOpThisTurn > 0)],
    [/^for each friendly unit that completed the extract intelligence action this turn/i,
     c => (c.ms ? c.ms.extractIntelUnits.slice() : [])],
    [/^for each friendly unit that committed sabotage this turn/i,
     c => (c.ms ? c.ms.sabotageUnits.slice() : [])],
    [/^for each of those units that is within range of (\w+) or more objectives in your opponent'?s territory/i,
     (c, prev) => (prev || []).filter(u =>
       !u.dead && u.deployed && c.objs.some(o =>
         inTerritory(c.g, o, c.opp) && c.g.overlapsArea(u, o.area)))],

    // ---- Punishment ----
    [/^(\w+) or more condemned enemy units left the battlefield this turn/i,
     (c, _p, m) => (c.ms ? c.ms.condemnedLeftThisTurn : 0) >= num(m[1])],

    // ---- Surveil the Foe ----
    [/^(\w+) or more enemy units were surveilled this turn, unless each of those units is within range of (\w+) or more objectives that have (\w+) or more operation markers within range of them/i,
     (c, _p, m) => {
       const list = c.ms ? c.ms.surveilledThisTurn : [];
       if (list.length < num(m[1])) return false;
       // the "unless" only cancels it when EVERY surveilled unit is covered
       const covered = u => c.objs.some(o =>
         c.g.overlapsArea(u, o.area) &&
         (c.ms.markers.concat(c.msOpp ? c.msOpp.markers : []))
           .some(mk => mk.objId === o.id));
       return !list.every(covered);
     }],

    // ---- operation markers ----
    [/^(\w+) or more of your operation markers are on the battlefield/i,
     (c, _p, m) => (c.ms ? c.ms.markers.length : 0) >= num(m[1])],
    [/^(\w+) of your operation markers is within range of your opponent'?s home objective/i,
     c => !!(c.ms && c.homeOpp && c.ms.markers.some(mk => mk.objId === c.homeOpp.id))],
    [/^none of your opponent'?s operation markers are on the battlefield/i,
     c => !c.msOpp || c.msOpp.markers.length === 0],
    [/^for each of your operation markers within range of one of those objectives/i,
     (c, prev) => {
       if (!c.ms) return [];
       const ids = new Set((prev || []).map(o => o.id));
       return c.ms.markers.filter(mk => ids.has(mk.objId));
     }],

    // "Only one of your (opponent's) operation markers is on the battlefield, if
    // one or more of your units are within the same terrain area as that marker,
    // and no enemy units are within that terrain area."
    [/^only one of your opponent'?s operation markers is on the battlefield, if/i,
     c => loneMarkerHeld(c, c.msOpp)],
    [/^only one of your operation markers is on the battlefield, if/i,
     c => loneMarkerHeld(c, c.ms)]
  ];

  /** The lone-marker condition shared by Locate and Deny and Extract Relic. */
  function loneMarkerHeld(c, pool) {
    if (!pool || pool.markers.length !== 1) return false;
    const mk = pool.markers[0];
    const area = c.g.areas[mk.areaId];
    if (!area) return false;
    const mine = c.liveUnits.some(u => c.g.overlapsArea(u, area));
    const foes = c.enemyUnits.some(u => c.g.overlapsArea(u, area));
    return mine && !foes;
  }

  /* ---------- geometry helpers ---------- */
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  /** Each player's territory is their half of the board, split across the long axis. */
  function inTerritory(g, pt, player) {
    const mid = g.h / 2;
    return player === 0 ? pt.y < mid : pt.y >= mid;
  }
  function whollyInTerritory(g, u, player) {
    const mid = g.h / 2;
    return player === 0 ? (u.y + u.radius) < mid : (u.y - u.radius) >= mid;
  }
  function quarter(g, u) {
    return (u.x < g.w / 2 ? 0 : 1) + (u.y < g.h / 2 ? 0 : 2);
  }
  function whollyInQuarter(g, u, q) {
    const left = q % 2 === 0, top = q < 2;
    return (left ? u.x + u.radius < g.w / 2 : u.x - u.radius >= g.w / 2) &&
           (top  ? u.y + u.radius < g.h / 2 : u.y - u.radius >= g.h / 2);
  }

  /** Compile one clause's text. Returns null when nothing matches. */
  function compile(text) {
    const t = String(text || '').trim();
    for (const [re, fn] of PATTERNS) {
      const m = re.exec(t);
      if (m) return (c, prev) => fn(c, prev, m);
    }
    return null;
  }

  /* ------------------------------------------------------------------
     Scoring one mission for one player at one trigger.
     ------------------------------------------------------------------ */
  function score(g, p, trigger) {
    const mission = g.primary && g.primary[p];
    if (!mission) return { vp: 0, lines: [], unscored: [] };
    const c = context(g, p);
    let vp = 0;
    const lines = [], unscored = [];

    for (const b of mission.blocks) {
      if (b.trigger !== trigger) continue;
      const rounds = b.rounds || [];
      const applies = trigger === 'end-of-battle'
        ? rounds.includes('end')
        : rounds.includes(g.round);
      if (!applies) continue;

      let prevSet = null;       // the set an 'each' produced, for a following 'plus'
      let orBest = null;        // best value among an 'or' group

      for (const cl of b.clauses) {
        const fn = compile(cl.text);
        if (!fn) { unscored.push(cl.text); continue; }
        let r;
        try { r = fn(c, prevSet); } catch (e) { unscored.push(cl.text); continue; }

        if (cl.kind === 'each') {
          const n = Array.isArray(r) ? r.length : (r ? 1 : 0);
          prevSet = Array.isArray(r) ? r : null;
          if (n) { vp += cl.vp * n; lines.push({ text: cl.text, vp: cl.vp * n, n }); }
        } else if (cl.kind === 'plus') {
          const n = Array.isArray(r) ? r.length : (r ? 1 : 0);
          if (n) { vp += cl.vp * n; lines.push({ text: cl.text, vp: cl.vp * n, n }); }
        } else if (cl.kind === 'or') {
          const ok = Array.isArray(r) ? r.length > 0 : !!r;
          if (ok && (orBest == null || cl.vp > orBest.vp)) orBest = { text: cl.text, vp: cl.vp };
        } else {                                  // flat
          const ok = Array.isArray(r) ? r.length > 0 : !!r;
          prevSet = Array.isArray(r) ? r : null;
          if (ok) { vp += cl.vp; lines.push({ text: cl.text, vp: cl.vp }); }
        }
      }
      if (orBest) { vp += orBest.vp; lines.push(orBest); }
    }
    return { vp, lines, unscored };
  }

  /* ------------------------------------------------------------------
     Coverage report — which of the 100 clauses this engine can evaluate.
     ------------------------------------------------------------------ */
  function report() {
    if (!DATA) return null;
    const out = { total: 0, matched: 0, missions: {}, unmatched: [] };
    for (const [slug, m] of Object.entries(DATA.missions)) {
      let tot = 0, ok = 0;
      for (const b of m.blocks) for (const cl of b.clauses) {
        tot++; out.total++;
        if (compile(cl.text)) { ok++; out.matched++; }
        else out.unmatched.push({ mission: slug, text: cl.text });
      }
      out.missions[slug] = { total: tot, matched: ok };
    }
    return out;
  }

  return { load, loadSync, forDispositions, score, compile, report, context,
           get data() { return DATA; } };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PRIMARY;
