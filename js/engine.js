/* =====================================================================
   engine.js — dice, geometry, line of sight, the attack sequence,
   phase flow and victory point scoring.
   ===================================================================== */

/* ------------------------------ dice ------------------------------ */
/*
 * Every random draw takes an optional generator, and each Game owns one.
 *
 * PER-INSTANCE, not a module-level seed. A global seed is simpler and wrong for
 * the thing this is for: a training harness runs many games inside one process,
 * and a shared stream means their draws interleave, so no single game is
 * reproducible even though the process as a whole is. Threading the generator
 * through costs about fifteen call sites and buys independent, replayable
 * streams per game.
 *
 * Unseeded games keep using Math.random, so nothing about existing behaviour
 * changes unless a seed is actually asked for.
 */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A seeded stream that can report and restore its position. */
function makeRng(seed) {
  let state = (seed >>> 0) || 1;
  const f = () => { const r = mulberry32(state)(); state = (state + 0x6D2B79F5) | 0; return r; };
  f.getState = () => state >>> 0;          // one spelling of a position: it used to be signed after a draw and unsigned after a restore
  f.setState = (v) => { state = (v >>> 0) || 1; };
  f.seeded = true;
  return f;
}
const d6 = (r) => 1 + Math.floor((r || Math.random)() * 6);
const d3 = (r) => 1 + Math.floor((r || Math.random)() * 3);

// "3" | "D6" | "2D6" | "D3+1" | "D6+2"
function parseDice(expr) {
  if (typeof expr === 'number') return { n: 0, sides: 0, flat: expr };
  const m = /^(\d*)D(\d+)(?:\+(\d+))?$/i.exec(String(expr).trim());
  if (!m) return { n: 0, sides: 0, flat: parseInt(expr, 10) || 0 };
  return { n: m[1] ? +m[1] : 1, sides: +m[2], flat: m[3] ? +m[3] : 0 };
}
function rollDice(expr, rng) {
  const p = parseDice(expr);
  const rand = rng || Math.random;
  let t = p.flat, rolls = [];
  for (let i = 0; i < p.n; i++) { const r = 1 + Math.floor(rand() * p.sides); rolls.push(r); t += r; }
  return { total: t, rolls };
}
/** Deterministic in-place shuffle. `sort(() => rand() - 0.5)` is not a shuffle. */
function shuffled(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor((rand || Math.random)() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function diceMax(expr) { const p = parseDice(expr); return p.flat + p.n * p.sides; }

/* ---------------------------- geometry ---------------------------- */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Shoelace area of a polygon, always positive. */
function polyArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** Convex hull, Andrew's monotone chain. */
function hullOf(pts) {
  if (pts.length < 4) return pts.slice();
  const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = src => {
    const out = [];
    for (const q of src) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return half(p).concat(half(p.slice().reverse()));
}

/** Shortest distance between two rectangles' outlines, in inches. */
function rectGap(a, b) {
  const A = rectPoly(a), B = rectPoly(b);
  const segPt = (p, u, v) => {
    const dx = v.x - u.x, dy = v.y - u.y, L = dx * dx + dy * dy;
    let t = L ? ((p.x - u.x) * dx + (p.y - u.y) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (u.x + dx * t), p.y - (u.y + dy * t));
  };
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      best = Math.min(best, segPt(A[i], B[j], B[(j + 1) % 4]));
      best = Math.min(best, segPt(B[i], A[j], A[(j + 1) % 4]));
    }
  }
  return best;
}

/** Shrink a polygon toward its centroid by `d` inches. *//** Shrink a polygon toward its centroid by `d` inches. */
function insetPoly(pts, d) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return pts.map(p => {
    const dx = cx - p.x, dy = cy - p.y, len = Math.hypot(dx, dy) || 1;
    const k = Math.min(d, len * 0.4) / len;      // never collapse a small shape
    return { x: p.x + dx * k, y: p.y + dy * k };
  });
}

function rectPoly(t) {
  const hw = t.w / 2, hh = t.h / 2, r = (t.rot || 0) * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]
    .map(([px, py]) => ({ x: t.x + px * c - py * s, y: t.y + px * s + py * c }));
}
function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) &&
        pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
function segInt(p1, p2, p3, p4) {
  const d = (p4.y - p3.y) * (p2.x - p1.x) - (p4.x - p3.x) * (p2.y - p1.y);
  if (Math.abs(d) < 1e-9) return false;
  const ua = ((p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x)) / d;
  const ub = ((p2.x - p1.x) * (p1.y - p3.y) - (p2.y - p1.y) * (p1.x - p3.x)) / d;
  return ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1;
}
function segCrossesPoly(a, b, poly) {
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if (segInt(a, b, poly[i], poly[j])) return true;
  return false;
}
function clampToPoly(pt, poly) {           // nearest point inside polygon (approximate)
  if (pointInPoly(pt, poly)) return pt;
  let best = null, bd = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = dist(pt, q);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

/* ------------------------- rules constants ------------------------- */
// 03.04 — a model's engagement range is 2" horizontally (5" vertically, which a
// two-dimensional board cannot express). 10th edition used 1"; this is the single
// most far-reaching numeric change in the edition.
const ENGAGEMENT_RANGE = 2;
/* =====================================================================
   TERRAIN HEIGHT — the numbers, and which of them are sourced.
   ---------------------------------------------------------------------
   Height was the last genuinely open item in the engine, and the reason it
   mattered is not the view: FOUR live rules read a vertical distance and
   the engine had no z at all, so each was silently answering the flat
   question instead.

       03.04 engagement    2" horizontally AND 5" vertically
       03.03 coherency     2"h/5"v, and 9"h/5"v
       A.13  objectives    3" horizontally, 5" vertically
       22.05 plunging fire the attacker on a section 3" or more in height

   SOURCED. VERTICAL_RANGE is 5", written into 03.03, 03.04 and A.13 alike.
   STEP_OVER is 13.06's "2 inches or less in height", the threshold below
   which any model crosses a dense section horizontally. FIRST_FLOOR is
   13.11: "3 inches is the height of the first floor of many terrain
   features", which is also exactly 22.05's plunging-fire threshold.

   A WALL AND A FLOOR ARE DIFFERENT NUMBERS, and the first cut of this
   conflated them. A ruin is built as walls of 5-6" -- above every infantry
   model, so the piece actually blocks sight and reads correctly for
   Plunging Fire -- with the upper DECK at 3", which is the surface a model
   stands on. So a dense feature has two heights and the rules ask for each
   separately: the wall is what you cannot see through and must climb, the
   deck is where you end up. Reading one number for both either makes ruins
   too short to obscure or puts models on top of a 5" wall.

   INVENTED, and recorded as such in docs/GLIDEPATH.md: the layout cards
   publish FOOTPRINTS ONLY -- no card in
   data/missions/layouts/with-measurements/ prints a height -- so which
   number a given piece gets is a convention. The convention follows the
   standard 11e terrain build:

       dense   wall WALL_HEIGHT (5"), deck FIRST_FLOOR (3")
       light   STEP_OVER (2") -- a barricade, crossed by anyone, stood on by
               nobody
       exposed 0

   Chosen so CURRENT MOVEMENT BEHAVIOUR IS UNCHANGED: light at 2" stays
   crossable under 13.06's "2 inches or less", dense stays above it and
   still stops whatever cannot climb. The vertical dimension is added
   without re-deciding a settled rule, so tools/geom_golden.js should not
   move because of these defaults. A feature may override with its own
   `height` (the wall) and `deck`. */
const VERTICAL_RANGE = 5;       // 03.03 / 03.04 / A.13
const STEP_OVER = 2;            // 13.06 — crossed horizontally by any model
const FIRST_FLOOR = 3;          // 13.11 first floor; 22.05's plunging threshold
const WALL_HEIGHT = 5;          // above infantry: Obscuring, and blocks sight
/* Which wall groups carry an upper storey, and how the groups are found.

   A large footprint typically holds TWO separate L-shaped wall groups and each
   has its own firing deck, so the walls are clustered before any deck is drawn:
   two walls join a group when their outlines come within WALL_JOIN, which is
   true of the legs of an L and false of two groups standing apart on the plate.

   DECK_MIN_AREA is what a group must ENCLOSE to carry a floor. Measured over
   the 289 wall groups in the 20 transcribed layouts, the enclosed area runs
   1.2 to 95.5 square inches with a median of 11.9, so the threshold is about
   where a platform stops being able to hold models: 10 square inches is roughly
   six 32mm bases with room to place them. A lone wall encloses nothing and is
   excluded by construction.

   Both numbers are INVENTED -- no card states a height, a storey count or a
   wall grouping -- and are recorded in docs/GLIDEPATH.md's ledger. */
const DECK_MIN_AREA = 10;       // square inches a wall group must enclose
const DECK_INSET = 0.25;        // the deck stops short of the wall ends
const WALL_JOIN = 2.0;          // walls this close belong to the same L-group


/* ---------------------- weapon keyword helpers ---------------------- */
function kwVal(weapon, name) {              // "Sustained Hits 2" -> 2
  const k = (weapon.kw || []).find(k => k.startsWith(name));
  if (!k) return null;
  const m = /(\d+)\s*$/.exec(k);
  return m ? +m[1] : 1;
}
function hasKw(weapon, name) {
  // 24.07 — [CLOSE-QUARTERS] and [PISTOL] are identical for all rules purposes.
  const aliases = name === 'Pistol' ? ['Pistol', 'Close-Quarters', 'Close‑Quarters'] : [name];
  return (weapon.kw || []).some(k => aliases.some(a => k === a || k.startsWith(a + ' ')));
}
function antiSpec(weapon) {                 // "Anti-INFANTRY 4" -> {kw:'INFANTRY', on:4}
  const k = (weapon.kw || []).find(k => k.startsWith('Anti-'));
  if (!k) return null;
  const m = /^Anti-(.+?)\s+(\d)\+?$/.exec(k);
  return m ? { kw: m[1].toUpperCase(), on: +m[2] } : null;
}
function woundTarget(S, T) {
  if (S >= 2 * T) return 2;
  if (S > T) return 3;
  if (S === T) return 4;
  if (S * 2 <= T) return 6;
  return 5;
}

/* ============================== GAME ============================== */
class Game {
  constructor(cfg) {
    /* `seed` makes this game's dice reproducible. Omit it and the game draws
       from Math.random exactly as before, so nothing existing changes. Each
       Game owns its stream, so many games in one process stay independently
       replayable -- which is the point, for a training harness. */
    this.seed = (cfg.seed == null) ? null : (cfg.seed >>> 0);
    this.rand = this.seed == null ? Math.random : makeRng(this.seed);
    /* A second stream, for whatever is THINKING about the battle rather than playing it: the
       candidate spots js/ai.js samples. The dice are then drawn by the engine alone, so a battle
       is its seed and its decisions and nothing else, and a driver can think as much or as
       little as it likes without changing the next roll. Seeded from the same seed, so a
       seeded AI battle is still the same battle twice. */
    this.thinkRand = this.seed == null ? Math.random : makeRng((this.seed ^ 0x5bd1e995) >>> 0);
    const size = BOARD_SIZES[cfg.size] || BOARD_SIZES[2000];
    this.w = size.w; this.h = size.h;
    this.pointsLimit = cfg.size;
    this.maxRounds = cfg.rounds || 5;
    /* 06.01 — which sight rule this game is played under. Named here, it belongs to the game:
       it is saved with it (serialise) and recorded with it (js/record.js), so a battle played
       under sight between models replays under it. Left out, the game follows Game.SIGHT,
       which is how the headless tools choose one for a whole run. */
    if (cfg.sight === 'models' || cfg.sight === 'centre') this.sight = cfg.sight;
    /* The army rules (js/armyrules.js) are played only by a game created with `armyRules: true`.
       `this.rules` is null otherwise, every call into that file is behind `if (this.rules)`, and
       no seeded game rolls a die it did not roll before. */
    this.rules = null;
    /* false: none.  true: each army's own army and detachment rules.  'full': those, and a
       detachment's own stratagems and the choices on datasheets and enhancements. */
    this._wantRules = cfg.armyRules != null ? (cfg.armyRules === 'full' ? 'full' : !!cfg.armyRules) : (Game.ARMY_RULES === 'full' ? 'full' : !!Game.ARMY_RULES);
    /* Which rules update the core rules are read at. null is the rulebook as it
       launched, which is what every number in the ledger before this setting
       was played under; 'dec2026' is the 9 December 2026 update. */
    this.slate = cfg.slate !== undefined ? (cfg.slate || null) : (Game.SLATE || null);

    // 12.04 fight-sequence state, re-stamped by fightOrder() each phase
    this.fightStep = 'done'; this.fightTurn = 0; this.fightPassed = [false, false];

    /* NAME SOMETHING THAT IS NOT THERE AND HEAR ABOUT IT. These three read
       `|| [0]`, which is the right default for a caller that asked for nothing
       and a silent lie for one that asked for something specific. The first
       human recording replayed for days on the wrong terrain because of it:
       it was played on `card-take-and-hold-vs-purge-the-foe-3`, and every
       node-side tool builds a context without js/layouts.js, so the twenty
       published cards did not exist and the game quietly became `l1`. Only a
       caller that names an id gets the error; omitting one still defaults. */
    const pick = (list, id, what) => {
      if (id == null) return list[0];
      const hit = list.find(x => x.id === id);
      if (!hit) throw new Error(`unknown ${what} "${id}" — ` +
        `${list.length} loaded (${list.slice(0, 4).map(x => x.id).join(', ')}...). ` +
        (what === 'layoutId' ? 'The published cards come from js/layouts.js; outside the ' +
                               'browser build the context with tools/engine_ctx.js.' : ''));
      return hit;
    };
    this.mission   = pick(MISSIONS, cfg.missionId, 'missionId');
    this.deployMap = pick(DEPLOYMENTS, cfg.deployId, 'deployId');
    this.layout    = pick(TERRAIN_LAYOUTS, cfg.layoutId, 'layoutId');

    // A published layout card draws its own deployment zones, and in 11th edition
    // the layout and the deployment map ship together — so when the layout states
    // them they win over the separately chosen map (C9).
    this.zones = (typeof this.layout.zones === 'function')
      ? this.layout.zones(this.w, this.h)
      : this.deployMap.zones(this.w, this.h);
    this.areas = this.scaleAreas(this.layout.areas);
    // 14.01 — an objective IS a terrain area.
    this.objectives = this.areas.filter(a => a.objective).map((a, i) => ({
      id: i, area: a, kind: a.objective, x: a.x, y: a.y,
      central: a.objective === 'centre',
      // A "home objective" belongs to whoever deploys around it. The missions
      // distinguish YOUR home objective from your opponent's constantly, so the
      // ownership has to be settled at setup rather than guessed at scoring time.
      homeOf: null,
      held: null, prevHeld: null, heldAtStart: null, razed: false, secured: null
    }));
    this.objectives.forEach(o => {
      if (o.kind !== 'home') return;
      if (this.inZone(o.x, o.y, 0)) o.homeOf = 0;
      else if (this.inZone(o.x, o.y, 1)) o.homeOf = 1;
      else o.homeOf = o.y < this.h / 2 ? 0 : 1;   // fall back to the nearer half
    });

    this.armyNames = [cfg.armies[0].name || 'Player 1', cfg.armies[1].name || 'Player 2'];
    this.units = [];
    cfg.armies.forEach((army, p) => army.units.forEach((entry, i) => this.addUnit(entry, p, i)));

    this.vp = [0, 0];
    this.cp = [0, 0];
    this.killsThisTurn = [0, 0];
    this.killsPrevTurn = [0, 0];
    this.killLog = [[], []];
    // per-player primary missions, set by the setup screen from the two Force
    // Dispositions; null means fall back to the single shared mission
    this.primary = cfg.primary || [null, null];
    // how each player's secondaries were set up, kept so a recording can say so
    this.secondarySetup = { mode: cfg.secondaryMode ? cfg.secondaryMode.slice() : null,
                            fixed: cfg.secondaryFixed ? cfg.secondaryFixed.map(x => (x || []).slice()) : null };
    this.primaryLog = [[], []];
    // M8 — Objective Actions and operation markers
    if (typeof MISSION_ACTIONS !== 'undefined') MISSION_ACTIONS.init(this);
    this.actionsThisPhase = [[], []];
    this.actionsThisTurn = [[], []];
    this.round = 0;
    this.phase = 'deploy';
    this.activePlayer = 0;
    this.deployTurn = 0;
    this.firstPlayer = 0;
    this.log = [];
    this.secondaries = [[], []];
    this.secDeck = [[], []];
    this.gameOver = false;
    this.undoStack = [];
    this.pendingCharge = null;

    this.autoAttachLeaders();          // 19.01 Muster Armies, before deployment
    this.dealSecondaries(cfg);
    if (this._wantRules && typeof ARMY_RULES !== 'undefined') ARMY_RULES.init(this, cfg, this._wantRules === 'full');
    this.say('sys', `<b>${this.mission.name}</b> — ${this.deployMap.name} — ${this.layout.name}`);
    this.say('sys', 'Deployment: players alternate placing units in their own zone.');
  }

  /* ---------------- setup helpers ---------------- */
  // Layouts are authored on a 60x44 reference board and scaled to the board in play.
  scaleAreas(areas) {
    const sx = this.w / 60, sy = this.h / 44;
    const scale = f => {
      const out = { x: f.x * sx, y: f.y * sy, w: f.w * sx, h: f.h * sy, rot: f.rot || 0 };
      if (f.poly) out.poly = f.poly.map(pt => ({ x: pt.x * sx, y: pt.y * sy }));
      return out;
    };
    return areas.map((a, i) => Object.assign(scale(a), {
      id: i, objective: a.objective || null,
      features: (a.features || []).map((f, j) =>
        Object.assign(scale(f), { id: i + '-' + j, cat: f.cat }))
    }));
  }

  /* every feature on the board, with a back-reference to its area */
  get features() {
    if (!this._features) {
      this._features = [];
      for (const a of this.areas) for (const f of a.features) this._features.push(Object.assign({ area: a }, f));
    }
    return this._features;
  }

  addUnit(entry, owner, idx) {
    const def = Game.findDef(entry.defId);
    if (!def) return;
    const rBase = (def.base / 25.4) / 2;
    const rad = Game.fpDerive(rBase, def.models);
    const u = {
      uid: 'u' + this.units.length, defId: def.id, def, owner,
      name: entry.name || def.name,
      x: -100, y: -100, deployed: false, dead: false,
      models: def.models, wounds: def.w,
      radius: rad,
      formation: 'huddle', facing: 0,
      /* 13.06 — how high off the ground this unit is standing. 0 is the
         battlefield floor; anything else is the top surface of a dense feature
         it has ascended. Every rule with a vertical term (03.03 coherency,
         03.04 engagement, A.13 objectives, 22.05 plunging fire) reads it. */
      z: 0,
      moveMode: null, advanceRoll: 0, shot: false, charged: false,
      // 21.03 / 24.35 — declared per move, and read by movesThroughTerrain
      skies: false, mobileMove: false,
      // 18 — who is aboard, and what this unit is aboard
      cargo: null, embarkedIn: null, embarkedThisPhase: false,
      // 23.01 — an AIRCRAFT is never deployed; it starts in strategic reserves
      inReserve: def.kw.includes('AIRCRAFT'),
      chargeRoll: 0, chargeDice: null,
      fought: false, battleShocked: false, diedOnObjective: false,
      /* Where this unit sat in its army list, and who the LIST said it leads.
         An imported roster records the real pairing; without it the engine can
         only guess from the Leader ability's prose, which cannot tell two
         identical squads apart when different leaders join them. */
      rosterIdx: idx == null ? null : idx,
      leadsIdx: Array.isArray(entry.leads) ? entry.leads.slice() : null,
      // The list names one WARLORD. Read by rules that pay out while it lives.
      warlord: !!entry.warlord
    };
    Game.initGroups(u);
    this.units.push(u);
  }

  /**
   * 05.03 step 1 — Create Groups. One group per CHARACTER model, one group for all
   * other models sharing W, Sv and InSv. An imported roster tells us the real mix
   * (a T'au Crisis team is battlesuits plus shield drones); everything else is one
   * homogeneous group.
   */
  static initGroups(u) {
    const d = u.def;
    const isChar = d.kw.includes('CHARACTER');
    const mk = (name, n, w, sv, inv, oc) => ({
      name, n, start: n, w, sv, inv: inv || 0, oc: oc == null ? d.oc : oc,
      cur: w, isChar
    });

    const mix = (d.profileMix && d.profileMix.length)
      ? d.profileMix
      : [{ name: d.name, models: d.models, w: d.w, sv: d.sv, inv: d.inv || 0, oc: d.oc }];

    /* 05.03 groups on W / Sv / InSv — NOT on the profile's name. Champions and
       troopers with the same characteristics are one group, which is the usual
       case: a T'au Shas'vre and Shas'ui are statistically identical. Only a
       genuine difference (or a CHARACTER model) splits the unit. */
    const byStat = new Map();
    for (const m of mix) {
      const w = m.w || d.w, sv = m.sv || d.sv, inv = m.inv || d.inv || 0;
      const key = w + '/' + sv + '/' + inv + '/' + (m.oc == null ? d.oc : m.oc);
      const existing = byStat.get(key);
      if (existing) { existing.n += m.models; existing.start += m.models; }
      else byStat.set(key, mk(m.name, m.models, w, sv, inv, m.oc));
    }
    u.groups = [...byStat.values()];
    // when several profiles merged, name the group after the unit rather than
    // whichever profile happened to come first
    if (u.groups.length === 1) u.groups[0].name = d.name;
    Game.syncUnit(u);
  }

  /** keep the legacy `models` / `wounds` fields in step with the groups */
  static syncUnit(u) {
    if (!u.groups) return;
    u.models = u.groups.reduce((s, g) => s + g.n, 0);
    const cur = u.groups.find(g => g.n > 0);
    u.wounds = cur ? cur.cur : 0;
    if (u.models <= 0) { u.dead = true; u.models = 0; u.wounds = 0; }
  }

  /**
   * 05.03 step 2 — Allocation Order.
   *   - a wounded non-CHARACTER group must be first
   *   - no CHARACTER group may precede a non-CHARACTER group
   *   - wounded CHARACTER groups precede unwounded ones
   */
  /** units built outside addUnit() (tests, restores) may not have groups yet */
  static ensureGroups(u) { if (!u.groups || !u.groups.length) Game.initGroups(u); return u.groups; }

  allocationOrder(u) {
    const live = Game.ensureGroups(u).filter(g => g.n > 0);
    const wounded = g => g.cur < g.w;
    const nonChar = live.filter(g => !g.isChar);
    const chars = live.filter(g => g.isChar);
    nonChar.sort((a, b) => (wounded(b) ? 1 : 0) - (wounded(a) ? 1 : 0));
    chars.sort((a, b) => (wounded(b) ? 1 : 0) - (wounded(a) ? 1 : 0));
    return nonChar.concat(chars);
  }

  /** the group attacks are currently being allocated to */
  currentGroup(u) { return this.allocationOrder(u)[0] || null; }

  /** total OC across the surviving mix (14.02) */
  unitOC(u) {
    const extra = this.rules ? ARMY_RULES.ocBonus(this, u) : 0;
    return Game.ensureGroups(u).reduce((s, g) => s + g.n * (g.oc + (g.oc > 0 ? extra : 0)), 0);
  }

  /* =====================================================================
     19.01-19.04 — ATTACHED UNITS
     A Leader unit attaches to a Bodyguard unit before the battle and they
     fight as one. The leader's models become a CHARACTER allocation group,
     which 05.03 places LAST in the allocation order — so bodyguards soak
     attacks until they are gone. Keywords and weapons combine.
     ===================================================================== */

  /** Units this leader may attach to, from the datasheet's Leader ability. */
  static leaderTargets(def) {
    if (def.leaderTargets) return def.leaderTargets;
    const ab = (def.abilities || []).find(a => /^leader$/i.test(a.n));
    if (!ab) return [];
    // "This model can be attached to the following units: X, Y" (bullets or commas)
    const body = String(ab.d).split(/attached to the following units?:?/i)[1];
    if (!body) return [];
    return body.split(/[\n•\-,]/)
      .map(t => t.replace(/[*^_]/g, '').trim())
      .filter(t => t.length > 2 && !/^and$/i.test(t));
  }
  static isLeader(def) { return Game.leaderTargets(def).length > 0; }

  /** Attach `leader` to `host`, merging groups, weapons and keywords. */
  attachLeader(leader, host) {
    if (leader.dead || host.dead || leader.attachedTo || host.leaders && host.leaders.includes(leader)) return false;
    Game.ensureGroups(leader); Game.ensureGroups(host);
    // 19.04 needs the bodyguard's OWN datasheet back when a leader dies, and
    // mergeDef is destructive, so keep the pre-merge one before the first join
    if (!host.baseDef) host.baseDef = host.def;
    host.leaders = host.leaders || [];
    host.leaders.push(leader);
    leader.attachedTo = host;
    leader.deployed = false;              // it no longer exists as its own unit
    leader.merged = true;

    // the leader's models become CHARACTER groups, which sort last (05.03)
    for (const g of leader.groups) {
      host.groups.push(Object.assign({}, g, { isChar: true, fromLeader: leader.uid }));
    }
    host.def = Game.mergeDef(host.def, leader);
    Game.fpAbsorb(host, leader);
    Game.syncUnit(host);
    this.say('p' + host.owner,
      `<b>${leader.name}</b> joins <b>${host.name}</b> (19.01) — attached unit of ${host.models} models.`);
    return true;
  }

  /**
   * 19.04 — "abilities/rules that affect a unit apply to every model in an
   * attached unit, UNTIL the last model in that leader/support unit is
   * destroyed."
   *
   * The merge was permanent, so a dead Khârn went on granting his abilities and
   * his weapons to the squad he had been leading for the rest of the battle —
   * the attached unit kept swinging Gorechild with nobody holding it. The
   * leader's MODELS were correctly gone (they are their own allocation group);
   * it was the merged datasheet that outlived them.
   *
   * Rebuilt rather than un-merged, because mergeDef is not invertible: start
   * from the bodyguard's own datasheet and re-merge only the leaders that still
   * have a model standing.
   */
  refreshAttached(host) {
    if (!host || !host.baseDef || !host.leaders || !host.leaders.length) return;
    const groups = Game.ensureGroups(host);
    const alive = host.leaders.filter(l => groups.some(g => g.fromLeader === l.uid && g.n > 0));
    if (alive.length === host.leaders.length) return;          // nobody has fallen
    const gone = host.leaders.filter(l => !alive.includes(l));
    let def = host.baseDef;
    for (const l of alive) def = Game.mergeDef(def, l);
    host.def = def;
    for (const l of gone) {
      if (l.dead) continue;
      l.dead = true;
      this.say('p' + host.owner,
        `<b>${l.name}</b> is destroyed — <b>${host.name}</b> loses what it was granting (19.04).`);
    }
    host.leaders = alive;
    Game.syncUnit(host);
  }

  /**
   * 19.03/19.04 — the attached unit has every keyword, weapon and ability of
   * its components. Kept separate from attachLeader so a saved game can rebuild
   * the combined datasheet on load without re-running the whole attachment.
   */
  /**
   * Abilities a leader hands to the unit it is leading.
   *
   * abilityGrant() deliberately refuses to read a conditional sentence — "While
   * this model is leading a unit, models in that unit have the Deep Strike
   * ability" — because on a loose read that handed 816 of 1,524 datasheets a
   * free pre-battle move. But attachment is the exact moment that condition
   * becomes TRUE, so this is the one place the grant can be resolved instead of
   * skipped: Lord Invocatus leading Khorne Berzerkers really does give them
   * Deep Strike, and Khârn leading the identical squad next to it does not.
   *
   * Only the leading clause is read. Anything conditional on something else
   * ("while within 6\"", "once per battle") is left alone, which under-counts —
   * the safe direction, as everywhere else in this file.
   */
  static leaderGrants(leaderDef) {
    const out = [];
    const LEADING = /while this (?:model|unit) is leading/i;
    const HANDS = /\bha(?:s|ve) the (.+?) abilit/i;
    for (const a of (leaderDef.abilities || [])) {
      for (const sent of String(a.d || '').split(/(?<=[.;:\n])\s+/)) {
        if (!LEADING.test(sent)) continue;
        const m = HANDS.exec(sent);
        if (!m) continue;
        // "the Infiltrators, Scouts 7" and Stealth abilities"
        for (const nm of m[1].split(/,| and /i)) {
          const clean = nm.replace(/^the\s+/i, '').trim();
          if (clean && clean.length < 32 && !out.some(x => x.n === clean))
            out.push({ n: clean, d: `Granted by ${leaderDef.name} while leading (${a.n}).`,
                       fromLeader: true });
        }
      }
    }
    return out;
  }

  static mergeDef(hostDef, leader) {
    return Object.assign({}, hostDef, {
      kw: [...new Set(hostDef.kw.concat(leader.def.kw))],
      // the leader's weapons are carried by the leader's own models
      weapons: hostDef.weapons.concat(
        leader.def.weapons.map(w => Object.assign({}, w,
          { n: w.n + ' (' + leader.name + ')', bearers: w.bearers || leader.def.models, fromLeader: true }))),
      abilities: hostDef.abilities.concat(leader.def.abilities,
                                          Game.leaderGrants(leader.def)),
      // an army-wide rule sits on both datasheets; it must not count twice once they are one unit
      fx: (hostDef.fx || []).concat(leader.def.fx || [])
            .filter((x, i, all) => all.findIndex(y => JSON.stringify(y) === JSON.stringify(x)) === i)
    });
  }

  /* ---------------------------------------------------------------------
     Attachment is stored as object references (host.leaders <-> leader.attachedTo),
     which is a cycle JSON cannot express — stringifying one threw and silently
     killed both autosave and undo. Both paths swap the references for uids on
     the way out and put them back on the way in.
     --------------------------------------------------------------------- */
  static packUnit(u) {
    const p = Object.assign({}, u, { def: undefined });
    // an in-progress objective action points at a live area/objective object
    if (u.action) {
      p.action = { slug: u.action.slug, name: u.action.name, startedRound: u.action.startedRound,
                   targetKind: u.action.target.kind, targetId: u.action.target.id };
    }
    if (u.leaders && u.leaders.length) p.leaderUids = u.leaders.map(l => l.uid);
    if (u.attachedTo) p.attachedToUid = u.attachedTo.uid;
    delete p.leaders; delete p.attachedTo;
    /* 18 — a transport points at its passengers and each passenger points back, which is a
       circle JSON cannot write. Left as live objects, the first undo snapshot or autosave
       taken while anything was embarked threw "Converting circular structure to JSON": no
       undo, no save, and on the game screen no AI phase, for any battle with a loaded
       transport. Packed by uid and re-linked, exactly as a leader and its bodyguard are. */
    if (u.embarkedIn) p.embarkedInUid = u.embarkedIn.uid;
    if (u.cargo && u.cargo.length) p.cargoUids = u.cargo.map(c => c.uid);
    delete p.embarkedIn; delete p.cargo;
    // derived caches — recomputed on demand, and `_pts` would otherwise put a
    // point per model into every autosave
    delete p._pts; delete p._ptKey; delete p._aiThreat; delete p._aiFights;
    delete p._spC; delete p._spF;                       // sight points (Game.SIGHT = 'models')
    delete p._fpR; delete p._fpF; delete p._fpA; delete p._c; delete p._s;
    return p;
  }
  static relink(units, g) {
    const by = new Map(units.map(u => [u.uid, u]));
    if (g) for (const u of units) {
      if (!u.action || !u.action.targetKind) continue;
      const t = u.action.targetKind;
      u.action.target = t === 'area'      ? { kind: t, id: u.action.targetId, area: g.areas[u.action.targetId] }
                      : t === 'objective' ? { kind: t, id: u.action.targetId,
                                              obj: g.objectives.find(o => o.id === u.action.targetId) }
                      : { kind: t, id: u.action.targetId,
                          unit: units.find(x => x.uid === u.action.targetId) };
    }
    for (const u of units) {
      const ls = (u.leaderUids || []).map(id => by.get(id)).filter(Boolean);
      if (ls.length) u.leaders = ls; else delete u.leaders;
      const host = by.get(u.attachedToUid);
      if (host) u.attachedTo = host; else delete u.attachedTo;
      delete u.leaderUids; delete u.attachedToUid;
      // 18 — transports and their passengers, both directions
      const ride = by.get(u.embarkedInUid);
      if (ride) u.embarkedIn = ride; else delete u.embarkedIn;
      const riders = (u.cargoUids || []).map(id => by.get(id)).filter(Boolean);
      if (riders.length) u.cargo = riders; else delete u.cargo;
      delete u.embarkedInUid; delete u.cargoUids;
    }
  }

  /**
   * Pair every leader with a legal bodyguard during Muster (19.01).
   * The leader/bodyguard split is decided from the ORIGINAL datasheets before any
   * merging happens — attaching copies the leader's abilities onto the host, so a
   * host inspected afterwards would wrongly look like a leader itself.
   * 19.01 also allows each bodyguard only one leader.
   */
  autoAttachLeaders() {
    const norm = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    for (const p of [0, 1]) {
      const mine = this.units.filter(u => u.owner === p && !u.dead && !u.merged);
      const leaders = mine.filter(u => Game.isLeader(u.def));
      const hosts = mine.filter(u => !Game.isLeader(u.def));   // snapshot, pre-merge
      const taken = new Set();

      /* An imported roster says who leads whom. Honour that first: name matching
         cannot tell Khârn's Berzerkers from Lord Invocatus's when a list fields
         two identical squads, and the two leaders grant different things.

         This pass deliberately does NOT filter on isLeader(). That reads the
         datasheet's Leader prose, and a SUPPORT character has none -- a Master
         of Executions carries the Support keyword and an ability named Support,
         so it was skipped here and left standing on its own while the list it
         came from said plainly which squad it had joined. When the roster
         states an attachment, the roster is the authority. */
      const stated = mine.filter(u => u.leadsIdx && u.leadsIdx.length);
      for (const l of stated) {
        if (l.attachedTo) continue;
        const host = mine.find(h => h !== l && !h.attachedTo && !taken.has(h) &&
                                    l.leadsIdx.includes(h.rosterIdx));
        if (host && this.attachLeader(l, host)) taken.add(host);
      }

      // everything the list did not pin down falls back to the datasheet's prose
      for (const l of leaders) {
        if (l.attachedTo) continue;
        const targets = Game.leaderTargets(l.def).map(norm);
        const host = hosts.find(h => !taken.has(h) && h !== l && !h.attachedTo &&
          targets.some(t => { const n = norm(h.def.name);
                              return n === t || n.includes(t) || t.includes(n); }));
        if (host && this.attachLeader(l, host)) taken.add(host);
      }
    }
  }

  static findDef(id) {
    for (const f in FACTIONS) { const d = FACTIONS[f].find(u => u.id === id); if (d) return d; }
    return null;
  }

  /**
   * Set up each player's secondaries. With the real cards loaded, a player
   * either NAMES two Fixed missions up front (only four cards are eligible) or
   * DRAWS two from a shuffled Tactical deck and redraws as they score. Without
   * them, fall back to the engine's own invented list.
   */
  dealSecondaries(cfg) {
    cfg = cfg || {};
    const real = typeof SECONDARY !== 'undefined' && SECONDARY.data;
    this.secState = [null, null];
    for (let p = 0; p < 2; p++) {
      if (!real) {
        this.secDeck[p] = shuffled(SECONDARIES, this.rand);
        this.secondaries[p] = [this.secDeck[p].pop(), this.secDeck[p].pop()];
        continue;
      }
      const mode = (cfg.secondaryMode && cfg.secondaryMode[p]) || 'tactical';
      const st = { mode, active: [], deck: [], discard: [],
                   cleansedThisTurn: [], plunderedThisTurn: 0,
                   guarded: [], beacon: null, temptingTarget: null };
      if (mode === 'fixed') {
        const pool = SECONDARY.fixedEligible().map(m => m.slug);
        const want = (cfg.secondaryFixed && cfg.secondaryFixed[p]) || [];
        st.active = want.filter(s => pool.includes(s)).slice(0, 2);
        while (st.active.length < 2 && pool.length) {
          const s = pool[Math.floor(this.rand() * pool.length)];
          if (!st.active.includes(s)) st.active.push(s);
        }
      } else {
        st.deck = shuffled(SECONDARY.list().map(m => m.slug), this.rand);
        st.active = [st.deck.pop(), st.deck.pop()].filter(Boolean);
      }
      this.secState[p] = st;
      this.secondaries[p] = [];
      this.secDeck[p] = [];
    }
  }

  /** Per-turn secondary bookkeeping: the WHEN DRAWN / start-of-turn clauses. */
  resetSecondaryTurn(p) {
    const st = this.secState && this.secState[p];
    if (!st) return;
    st.cleansedThisTurn = [];
    st.plunderedThisTurn = 0;
    // Burden of Trust: at the start of your turn you may guard each objective
    if (st.active.includes('burden-of-trust')) {
      st.guarded = this.objectives.filter(o => !o.razed &&
        this.live(p).some(u => this.overlapsArea(u, o.area))).map(o => o.id);
    }
    // Beacon / A Tempting Target are chosen when the card becomes active
    if (st.active.includes('beacon') && st.beacon == null) {
      const u = this.live(p)[0];
      if (u) st.beacon = u.uid;
    }
    if (st.active.includes('a-tempting-target') && st.temptingTarget == null) {
      // your OPPONENT picks it; take a no man's land objective they would least like you on
      const cand = this.objectives.filter(o => !o.razed && o.kind !== 'home');
      if (cand.length) st.temptingTarget = cand[cand.length - 1].id;
    }
  }

  say(cls, html) { this.log.unshift({ cls, html }); if (this.log.length > 400) this.log.pop(); }

  /* ---------------- spatial queries ---------------- */
  inZone(x, y, player) { return pointInPoly({ x, y }, this.zones[player]); }
  live(p) { return this.units.filter(u => u.owner === p && !u.dead && u.deployed && !u.merged); }
  /* ==================== the footprint (F1a) ====================
     The space a unit occupies. Every geometric question in the engine goes
     through one of the primitives below, and nothing else reads `u.radius`
     for a distance.

     Today a footprint is a circle and each primitive is the same arithmetic
     that used to be written inline, so introducing this layer is a provable
     no-op -- `node tools/geom_golden.js` records 1,731 answers and they do not
     move. That is the point: F1's real risk is the 24 scattered call sites, not
     the maths, so the plumbing is changed first while the shape is held fixed.

     F1b then makes the footprint an oriented rectangle by rewriting ONLY these
     six functions plus fpFrom, and the golden diff shows exactly which
     predicates moved and by how much. See docs/GLIDEPATH.md §2.

     SEPARATION IS SIGNED, GAP IS CLAMPED. The three fpSep* primitives return a
     NEGATIVE number when the two things overlap, and the gap()/gapToPoint()
     wrappers clamp that at zero. Both forms are needed and they are not
     interchangeable: canStandAt tests `d < -0.4` to detect friendly units
     sitting on top of each other, which a clamped value cannot express, while
     whollyInArea wants a strict `< 0` that would differ from a clamped `<= 0`
     at the tangent point. Neither difference shows up in a soak, or in the
     golden file — they are the kind of thing you only get right by reading.

     The primitives:
       fpFrom(u,x,y)        the footprint u would have centred at (x,y)
       fpSepToPoint         signed separation, footprint edge -> point
       fpSepBetween         signed separation, edge -> edge
       fpSepToSegment       signed separation, edge -> line segment
       fpContainsPoint      is a point inside the footprint
       fpBounds / fpOnBoard axis-aligned extent, for board-edge tests
     ============================================================ */

  /**
   * The footprint a unit would have if it stood at (x,y).
   *
   * `hw`/`hh` are the half-width and half-depth of an oriented rectangle and
   * `facing` its rotation. A unit that has never been given a formation has
   * neither, and falls back to the square that circumscribes nothing — see
   * fpHalf, which derives huddle from the radius so an un-migrated unit (a
   * saved game, a hand-built test fixture, a compendium unit before muster)
   * still has a sane footprint rather than a zero-size one.
   */
  fpFrom(u, x, y) {
    this.fpSync(u);
    /* The derived footprint must be SELF-DESCRIBING. It carries the formation
       and the cache provenance, not just the numbers, because everything
       downstream runs it back through fpAt/fpSync — and a footprint with hw/hh
       but no `formation` re-derives as a huddle, silently discarding the shape.
       That bug made fpOnBoard accept a screen hanging 1.5" off the board edge. */
    return { x, y, hw: u.hw, hh: u.hh, facing: u.facing || 0, radius: u.radius,
             formation: u.formation || 'huddle', _fpR: u.radius, _fpF: u.formation || 'huddle',
             _fpA: u._fpA, _c: u._c, _s: u._s };
  }

  /* Units are themselves footprints — gap(a,b) is called with two units — so
     anything reading hw/hh off an object must tolerate one that predates this
     change (a restored save, a hand-built test fixture). fpAt normalises. */
  fpAt(u) { return (u.radius != null) ? this.fpSync(u) : u; }

  /**
   * Half-width and half-depth of a unit's footprint, in inches.
   *
   * huddle is deliberately the SAME AREA as the old circle rather than the same
   * width: πr² = (2·hw)(2·hh) with hw = hh gives hw = r·√π/2 ≈ 0.886r. So a
   * huddle reaches slightly less far along its axes than the circle did and
   * slightly further on the diagonal. That is the one intended behaviour change
   * in F1b, and tools/geom_golden.js measures exactly how much it moves.
   */
  fpHalf(u) { this.fpSync(u); return { hw: u.hw, hh: u.hh }; }

  /**
   * Bring u.hw/u.hh into line with u.radius and u.formation, cheaply.
   *
   * The half-extents are DERIVED, never independently authoritative — they are
   * cached on the unit only to keep gap() allocation-free, and the cache carries
   * the radius and formation it was built from so it self-heals the moment
   * either changes. Without that, `u.radius = 12` (which tests/conformrun.js
   * does, and which fpAbsorb did) would silently leave the old footprint in
   * place: two sources of truth for one quantity, which is exactly the
   * def.models / def.profileMix trap this project has already been bitten by.
   */
  fpSync(u) {
    /* Trig cache. gap() is the hottest function in the engine and the rotated
       path needs cos/sin of both facings; computing them per call measured 17.6x
       slower than the axis-aligned path. Keyed on the facing itself, so it is
       correct by construction however the facing is set -- including directly,
       as tests and the AI both do. */
    const fa = u.facing || 0;
    if (u._fpA !== fa) { u._fpA = fa; u._c = Math.cos(fa); u._s = Math.sin(fa); }
    const form = u.formation || 'huddle';
    if (u.hw != null && u._fpR === u.radius && u._fpF === form) return u;
    if (u.hw != null && u.radius == null) return u;   // extents given directly; nothing to derive from
    const h = Game.fpShape(form, u.radius, u.models || 1);
    u.hw = h.hw; u.hh = h.hh; u._fpR = u.radius; u._fpF = form;
    return u;
  }

  /** Local-space offset of `pt` relative to the footprint's own axes. */
  fpLocal(f, pt) {
    const c = Math.cos(f.facing || 0), s = Math.sin(f.facing || 0);
    const dx = pt.x - f.x, dy = pt.y - f.y;
    return { x: dx * c + dy * s, y: -dx * s + dy * c };
  }

  /**
   * Signed separation from the footprint's edge to a point; <0 if inside.
   *
   * Outside the box this is the true Euclidean distance to it. Inside, it is
   * the negative distance to the nearest edge, which is what the `d < -0.4`
   * overlap test in canStandAt wants.
   */
  fpSepToPoint(f0, pt) {
    const f = this.fpAt(f0);
    let ax, ay;
    if (!f.facing) {                       // fast path: axis-aligned, no trig, no alloc
      ax = Math.abs(pt.x - f.x) - f.hw; ay = Math.abs(pt.y - f.y) - f.hh;
    } else {                               // inline the rotation: fpLocal allocates
      const c = f._c, sn = f._s;
      const dx = pt.x - f.x, dy = pt.y - f.y;
      ax = Math.abs(dx * c + dy * sn) - f.hw;
      ay = Math.abs(-dx * sn + dy * c) - f.hh;
    }
    if (ax <= 0 && ay <= 0) return Math.max(ax, ay);          // inside
    return Math.hypot(Math.max(ax, 0), Math.max(ay, 0));
  }

  /**
   * Signed separation between two footprints, edge to edge; <0 if overlapping.
   *
   * Exact for two boxes would be a full separating-axis test with edge-edge
   * cases. This samples each box's outline against the other and takes the best
   * of the two directions, which is exact when either centre is outside the
   * other box — the case every rule here actually asks about — and slightly
   * conservative for deep overlaps, where only the sign is used anyway.
   */
  fpSepBetween(a0, b0) {
    // a bare {x,y,radius:R} probe point has no extent of its own
    const aBox = a0.hw != null || a0.def || a0.radius != null;
    const bBox = b0.hw != null || b0.def || b0.radius != null;
    if (!aBox || !bBox) {
      const f = aBox ? a0 : b0, p = aBox ? b0 : a0;
      return this.fpSepToPoint(f, p) - (p.radius || 0);
    }
    const a = this.fpAt(a0), b = this.fpAt(b0);
    /* Fast path, and it is the one that matters: while nothing has been rotated
       both boxes are axis-aligned, and box-to-box separation is then exact in a
       handful of operations with no allocation. gap() is the hottest function in
       the engine -- the AI calls it for every unit pair every phase -- and the
       general corner-sampling path below allocates a dozen objects per call. */
    if (!a.facing && !b.facing) {
      const dx = Math.abs(a.x - b.x) - a.hw - b.hw;
      const dy = Math.abs(a.y - b.y) - a.hh - b.hh;
      if (dx <= 0 && dy <= 0) return Math.max(dx, dy);
      return Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
    }
    /* Rotated: separating-axis, over the four face normals of the two boxes.
       No allocation, no corner arrays, four cheap axis tests.

       The corner-sampling version this replaces allocated a dozen objects per
       call, which did not matter while everything was axis-aligned and the fast
       path above caught it -- and then mattered enormously the moment the AI
       started facing units, because gap() is called for every unit pair every
       phase. tests/airun.js went from about two minutes to over ten.

       SAT gives the exact separation whenever the closest features are a face
       and a point, and a slight under-estimate in the corner-to-corner case.
       Under-estimating a gap is the conservative direction here: it can only
       make the engine think two units are closer than they are, never further. */
    const ca = a._c, sa = a._s, cb = b._c, sb = b._s;
    const dx = b.x - a.x, dy = b.y - a.y;
    /* Along a box's OWN axis its half-extent is just hw or hh -- the projection
       collapses. So the whole test needs only the angle BETWEEN the two boxes,
       and reduces to four inline expressions with no calls and no allocation.
       Written out rather than looped: this is the hot path, and a per-axis
       helper measured 14x slower than the axis-aligned case on its own. */
    const cd = ca * cb + sa * sb;              // cos(b.facing - a.facing)
    const sd = ca * sb - sa * cb;              // sin(b.facing - a.facing)
    const acd = Math.abs(cd), asd = Math.abs(sd);
    const bx = b.hw * acd + b.hh * asd, by = b.hw * asd + b.hh * acd;
    const ax2 = a.hw * acd + a.hh * asd, ay2 = a.hw * asd + a.hh * acd;
    let best = Math.abs(dx * ca + dy * sa) - a.hw - bx;
    let v = Math.abs(-dx * sa + dy * ca) - a.hh - by; if (v > best) best = v;
    v = Math.abs(dx * cb + dy * sb) - b.hw - ax2;      if (v > best) best = v;
    v = Math.abs(-dx * sb + dy * cb) - b.hh - ay2;     if (v > best) best = v;
    return best;
  }

  /** The four corners of an oriented footprint, in world space. */
  fpCorners(f0) {
    const f = this.fpAt(f0);
    const c = Math.cos(f.facing || 0), s = Math.sin(f.facing || 0);
    const out = [];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = sx * f.hw, ly = sy * f.hh;
      out.push({ x: f.x + lx * c - ly * s, y: f.y + lx * s + ly * c });
    }
    return out;
  }

  /** Signed separation from the footprint's edge to the segment pq. */
  fpSepToSegment(f0, p, q) {
    const f = this.fpAt(f0);
    const dx = q.x - p.x, dy = q.y - p.y;
    const t = Math.max(0, Math.min(1, ((f.x - p.x) * dx + (f.y - p.y) * dy) / (dx * dx + dy * dy || 1)));
    let best = this.fpSepToPoint(f, { x: p.x + dx * t, y: p.y + dy * t });
    // the closest point on a BOX to a segment is not always the one nearest its
    // centre, so also test each corner against the segment
    for (const c of this.fpCorners(f)) {
      const tt = Math.max(0, Math.min(1, ((c.x - p.x) * dx + (c.y - p.y) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(c.x - (p.x + dx * tt), c.y - (p.y + dy * tt));
      best = Math.min(best, this.fpContainsPoint(f, { x: p.x + dx * tt, y: p.y + dy * tt }) ? -d : d);
    }
    return best;
  }

  /** Is this point inside the footprint? */
  fpContainsPoint(f, pt) { return this.fpSepToPoint(f, pt) <= 0; }

  /** Axis-aligned extent {x0,y0,x1,y1} of the footprint. */
  fpBounds(f0) {
    const f = this.fpAt(f0);
    if (!f.facing)
      return { x0: f.x - f.hw, y0: f.y - f.hh, x1: f.x + f.hw, y1: f.y + f.hh };
    const cs = this.fpCorners(f);
    const xs = cs.map(c => c.x), ys = cs.map(c => c.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys),
             x1: Math.max(...xs), y1: Math.max(...ys) };
  }

  /**
   * Everything about the footprint's SHAPE that a memo key must capture.
   *
   * modelPoints caches its derived positions against this. F1b must extend it
   * with the width, depth and facing, or a unit that changes formation without
   * moving would silently keep the old model positions — and those feed 14.02
   * level of control, 13.08 cover and 03.03 coherency, so the staleness would
   * show up as scoring drift rather than as anything obviously geometric.
   */
  fpKey(u) {
    const h = this.fpHalf(u);
    return `${h.hw.toFixed(3)}x${h.hh.toFixed(3)}@${(u.facing || 0).toFixed(3)}`;
  }

  /** Does the footprint at (x,y) fit inside the battlefield? */
  fpOnBoard(u, x, y) {
    /* Allocation-free: the AABB half-extent of an oriented box is
       hw*|cos| + hh*|sin| across and hw*|sin| + hh*|cos| down. Going through
       fpBounds(fpFrom(...)) would allocate two objects per call, and canStandAt
       calls this for every candidate position the AI considers. */
    this.fpSync(u);
    const c = Math.abs(u._c), sn = Math.abs(u._s);
    const ex = u.hw * c + u.hh * sn, ey = u.hw * sn + u.hh * c;
    return x - ex >= 0 && y - ey >= 0 && x + ex <= this.w && y + ey <= this.h;
  }

  /** How far the footprint reaches from its centre toward `pt`. */
  fpReachToward(u, pt) { return dist(u, pt) - this.fpSepToPoint(u, pt); }

  gap(a, b) { return Math.max(0, this.fpSepBetween(a, b)); }   // edge-to-edge inches
  gapToPoint(u, pt) { return Math.max(0, this.fpSepToPoint(u, pt)); }

  /* ---------------- terrain queries (13) ---------------- */
  /**
   * Areas and features are rectangles unless they carry an explicit `poly`.
   * The real terrain layouts include large footprints with 45-degree corner
   * cutouts that a box cannot express, so those are transcribed as polygons.
   * Everything downstream -- cover, Hidden, objective control, movement -- has
   * always worked on a polygon, so this costs nothing.
   */
  areaPoly(a) { return (a.poly && a.poly.length > 2) ? a.poly : rectPoly(a); }

  /** Is any part of the unit inside this area? (used for objective control) */
  overlapsArea(u, a) {
    const poly = this.areaPoly(a);
    if (pointInPoly(u, poly)) return true;
    // footprint edge within the area: nearest polygon point inside the footprint
    const near = clampToPoly(u, poly);
    return near ? this.fpContainsPoint(u, near) : false;
  }

  /** Is the WHOLE unit inside this area? (cover and Hidden need every model) */
  whollyInArea(u, a) {
    const poly = this.areaPoly(a);
    if (!pointInPoly(u, poly)) return false;
    // no polygon edge may cut the footprint
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
      if (this.fpSepToSegment(u, poly[i], poly[j]) < 0) return false;
    return true;
  }

  areasContaining(u, wholly) {
    return this.areas.filter(a => wholly ? this.whollyInArea(u, a) : this.overlapsArea(u, a));
  }

  /* =====================================================================
     DERIVED MODEL POSITIONS
     ---------------------------------------------------------------------
     14.02 totals the OC of the models WITHIN a terrain area, and its worked
     example counts six of a unit's models inside. A unit here is one circle,
     so it has no models to count — and the engine used to award the unit's
     ENTIRE OC the moment any part of that circle clipped the area. That is a
     systematic over-count, and it is the most scoring-relevant thing the blob
     abstraction was getting wrong.

     This is the sampling idea from GLIDEPATH §2 F4: lay `n` points out inside
     the footprint and use them only for questions that are genuinely about
     where individual models are. The positions are DERIVED, never placed by a
     player, so this costs no UI and no pathing — it is not a step toward
     per-model movement.

     The layout is a sunflower/Vogel spiral: r ∝ √(i/n) with a golden-angle
     step. That spreads points evenly across the disc, where the naive polar
     grid clumps them at the centre and would report a unit as "inside" long
     after its edge had left the area. It is deterministic, so control does not
     flicker between phases for a unit that has not moved.
     ===================================================================== */
  static GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

  modelPoints(u) {
    const n = Math.max(1, u.models | 0);
    // cheap memo: a unit that has not moved or lost a model reuses its points
    const key = `${u.x.toFixed(3)},${u.y.toFixed(3)},${this.fpKey(u)},${n}`;
    if (u._ptKey === key && u._pts) return u._pts;
    const pts = this.fpSample(u, n);
    u._ptKey = key; u._pts = pts;
    return pts;
  }

  /**
   * n derived model positions spread evenly inside the footprint.
   *
   * A sunflower spiral: equal-area rings, so the density is uniform rather than
   * bunched at the centre. F1b replaces this body with a lattice inside the
   * oriented rectangle and everything built on it — 14.02 level of control,
   * 13.08 cover, 03.03 coherency — follows without further change.
   */
  fpSample(u, n) {
    const pts = [];
    if (n === 1) { pts.push({ x: u.x, y: u.y }); return pts; }
    const f = this.fpAt(u);
    const c = Math.cos(f.facing || 0), s = Math.sin(f.facing || 0);
    /* A rank-and-file lattice, sized to the box's aspect so the spacing comes
       out roughly even in both axes. This replaces the sunflower spiral, which
       only made sense in a disc: a line of 20 models must sample as a LINE, or
       13.08 cover and 14.02 control would still see a blob. */
    const cols = Math.max(1, Math.round(Math.sqrt(n * (f.hw / (f.hh || 1e-6)))));
    const rows = Math.max(1, Math.ceil(n / cols));
    let i = 0;
    for (let r = 0; r < rows && i < n; r++) {
      const inRow = Math.min(cols, n - i);
      for (let q = 0; q < inRow; q++, i++) {
        // centre each rank, and each file within its rank
        const lx = f.hw * (inRow === 1 ? 0 : (2 * q / (inRow - 1) - 1)) * 0.92;
        const ly = f.hh * (rows === 1 ? 0 : (2 * r / (rows - 1) - 1)) * 0.92;
        pts.push({ x: f.x + lx * c - ly * s, y: f.y + lx * s + ly * c });
      }
    }
    return pts;
  }

  /** How many of this unit's models are inside the area (14.02 "within range"). */
  modelsInArea(u, a) {
    const poly = this.areaPoly(a);
    let n = 0;
    for (const p of this.modelPoints(u)) if (pointInPoly(p, poly)) n++;
    return n;
  }

  /**
   * The OC this unit contributes to an objective: the OC of its models that are
   * actually within the area, not all of them.
   *
   * A unit's OC can differ model to model once a CHARACTER is attached (19), and
   * the blob cannot say which models are where — so a partially-inside unit has
   * its OC scaled by the fraction inside. Rounded, because 14.02 compares whole
   * numbers and a fractional level of control would change how ties resolve.
   */
  ocInArea(u, a) {
    const total = Math.max(1, u.models | 0);
    const inside = this.modelsInArea(u, a);
    if (!inside) return 0;
    /* A.13 — "within 3 inches horizontally AND 5 inches vertically of that
       objective marker". C2 makes the objective the AREA, so the horizontal half
       is containment; the vertical half is this. A unit standing on a ruin's
       upper storey directly above the marker is 3" up and still controls it,
       which is the answer 5" is chosen to give. One on a taller structure -- a
       feature carrying its own `deck` above 5" -- is over the objective and not
       on it. */
    if ((u.z || 0) > VERTICAL_RANGE) return 0;
    const oc = this.unitOC(u);
    if (inside >= total) return oc;
    return Math.round(oc * inside / total);
  }

  // 13.10 — an area containing one or more LIGHT or DENSE features is obscuring.
  isObscuring(a) { return a.features.some(f => f.cat === 'light' || f.cat === 'dense'); }
  hasDense(a)    { return a.features.some(f => f.cat === 'dense'); }

  // 13.09 — INFANTRY/BEASTS/SWARM inside an area with a dense feature, whose unit
  // has not shot this turn or last, are visible only within 15".
  static HIDE_KW = ['INFANTRY', 'BEASTS', 'BEAST', 'SWARM'];
  static DETECTION_RANGE = 15;
  canHide(u) { return Game.HIDE_KW.some(k => u.def.kw.includes(k)); }
  isHidden(u) {
    /* 13.09 — "that model's unit did not make one or more ranged attacks during
       this turn or during the previous turn."

       This read `u.shot || u.shotLastTurn`, and both are cleared at the start of
       the unit's OWN turn, so the memory spanned two of its own turns: a unit
       that shot in its turn 1 was still denied Hidden through the whole of its
       turn 2, when the "previous turn" was its opponent's and it had not fired
       in it. A full battle round too long. Counted in turns now. */
    if (!this.canHide(u)) return false;
    if (!(this.rules && ARMY_RULES.keepsHidden(this, u))) {
      if (u.shot) return false;                                  // this turn
      if (u.shotTurn != null && (this.turnNo || 0) - u.shotTurn <= 1) return false;
    }
    /* The December 2026 update widened the first condition from "one or more
       dense terrain features" to "one or more light/dense terrain features". */
    const hides = this.since('dec2026') ? a => this.isObscuring(a) : a => this.hasDense(a);
    return this.areas.some(a => hides(a) && this.whollyInArea(u, a));
  }

  /**
   * 23.02 / 23.04 — an AIRCRAFT is out of reach of anything that cannot FLY. It
   * is ignored when picking a target to charge, pile in toward, consolidate
   * into or surge at, and it can only be fought by, and only fight, FLYING
   * units. Every one of those is the same question, asked once here.
   */
  canReach(u, t) { return !this.isAircraft(t) || this.canFly(u); }

  engagedWith(u) {
    /* 03.04 — "within 2 inches horizontally AND 5 inches vertically". The
       vertical half was unenforceable while nothing had a height; now that a
       unit can stand on a ruin's 3" deck it is real, and a model on a high
       enough surface is not engaged with what walks beneath it. */
    return this.units.filter(o => o.owner !== u.owner && !o.dead && o.deployed &&
                                  this.gap(u, o) <= ENGAGEMENT_RANGE &&
                                  this.gapV(u, o) <= VERTICAL_RANGE);
  }
  isEngaged(u) { return this.engagedWith(u).length > 0; }

  /**
   * Visibility (06.01, 13.07, 13.09–13.11).
   *   Obscuring (13.10) is an AREA test, and areas either model stands in are exempt.
   *   Solid (13.11) belongs to dense FEATURES and blocks sight at ground level.
   *   Hidden (13.09) caps visibility at the 15" detection range.
   */
  hasLos(a, b) {
    /* TOWERING used to short-circuit this to `true`, in either direction: a
       Titan saw, and was seen, through every ruin on the board -- past Obscuring
       (13.10), past Solid (13.11) and past Hidden (13.09), all three at once,
       for 65 datasheets.
       No section of data/rules_core.json grants TOWERING any visibility
       exception. Its only appearance is 22.05, where it is one of the two ways
       to qualify for Plunging Fire, and that is implemented separately. A rule
       the sourced text does not contain is an invented one, so it is gone; if
       the real 11th-edition rulebook grants large models a sight exception, it
       is not in the 129 sections extracted here and wants transcribing before
       it goes back in. */

    if (this.isHidden(b) && this.gap(a, b) > Game.DETECTION_RANGE) return false;

    // 06.01 / 13.10 between MODELS rather than between unit centres — opt-in, see below
    if (this.sightRule() === 'models') return this.sightCount(a, b, false) > 0;

    for (const area of this.areas) {
      if (!this.isObscuring(area)) continue;
      const poly = this.areaPoly(area);
      // 13.10 explicitly excludes obscuring areas that either model is within
      if (pointInPoly(a, poly) || pointInPoly(b, poly)) continue;
      if (segCrossesPoly(a, b, poly)) return false;
    }
    // 13.11 Solid — a dense feature blocks sight unless a model is inside it
    for (const f of this.features) {
      if (f.cat !== 'dense') continue;
      const poly = rectPoly(f);
      if (pointInPoly(a, poly) || pointInPoly(b, poly)) continue;
      if (segCrossesPoly(a, b, poly)) return false;
    }
    return true;
  }

  /* =====================================================================
     SIGHT BETWEEN MODELS — 06.01, 04.02, 13.10.   Game.SIGHT = 'models'
     ---------------------------------------------------------------------
     hasLos above draws ONE line, unit centre to unit centre. The sourced text
     asks a different question three times over:

       06.01  line of sight runs "from any part of that model to any part of
              the model being observed" — models, and any part of them;
       13.10  two models are unseen only "if EVERY line of sight drawn between"
              them crosses an obscuring area — one clear line is enough;
       04.02  a target must be visible "to the model that has that weapon" —
              so the models that cannot see do not shoot.

     The centre ray errs almost entirely one way: it denies a great many
     sight lines the rules allow. A ten-model squad with three models round the corner of
     a ruin sees nothing; a Knight with its base centre behind a wall and half
     its hull in the open cannot be shot. On the 20 published boards the centre
     ray connects 15% of (gun unit, enemy in range) pairs; the rule below
     connects 38% of the same pairs (docs/GLIDEPATH.md, 2027-01-01, later).

     WHAT THIS DOES. Each unit gets SIGHT POINTS — its derived model positions
     (modelPoints), or for a single large model its centre and eight points of
     its footprint, which is the "any part of that model" half that one point
     per model cannot say. A unit is visible if any sight point of one has a
     clear line to any sight point of the other; the exemption for an area a
     model stands in is applied per point, as 13.10 words it. sightShare is the
     fraction of the firer's models that have such a line, and attackCount
     scales the bearers of a ranged weapon by it, which is 04.02.

     WHAT IT DOES NOT DO. Model bases have no width here (a 32mm base is 0.6"
     from centre to edge), other units do not block sight (they barely do in
     the rules: a 1mm line between any two parts nearly always exists), Hidden
     (13.09) is still asked of the unit, and Solid (13.11) is still "a dense
     feature blocks at every height", exactly as above.

     OFF BY DEFAULT, because every recorded game and every number in
     GLIDEPATH was produced with the centre ray and a different sight rule is
     a different game. A game can name its own rule (`new Game({ sight })`,
     the Battle Setup screen), and then carries it through a save and a
     recording; one that names none follows this static, which is what
     `--sight models` on the headless tools sets. What it does to results is
     in GLIDEPATH, 2027-01-01 (later).
     ===================================================================== */
  /** Whether a game plays the army rules when its creator does not say (see the constructor). */
  static ARMY_RULES = false;
  static SLATE = null;            // null | 'dec2026' — the default for a game that names none
  /** True when the game is played at or after the named rules update. */
  since(slate) { return slate === 'dec2026' ? this.slate === 'dec2026' : false; }
  static SIGHT = 'centre';        // 'centre' | 'models' — the default for a game that names none
  static SIGHT_CAP = 9;           // sight points per unit when asking "can it see at all"
  /** The rule THIS game is played under. */
  sightRule() { return this.sight || Game.SIGHT; }

  /** Everything that stops a line: obscuring areas and dense features, boxed. */
  sightBlockers() {
    const F = this.features;
    if (this._sb && this._sbFor === F) return this._sb;
    const out = [];
    const add = (poly, kind) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of poly) {
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
        if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
      }
      out.push({ poly, kind, x0, y0, x1, y1 });
    };
    for (const a of this.areas) if (this.isObscuring(a)) add(this.areaPoly(a), 'area');   // 13.10
    for (const f of F) if (f.cat === 'dense') add(rectPoly(f), 'dense');                  // 13.11
    this._sbFor = F; this._sb = out;
    return out;
  }

  /**
   * The points a unit sees and is seen from. `full` returns every derived model
   * position (for 04.02, which counts models); otherwise at most SIGHT_CAP of
   * them — the ends and middle of the front, middle and rear ranks, which are
   * the models that see round a corner first.
   *
   * Each point carries `in`: the blockers it stands inside, which 13.10 and
   * 13.11 both exempt. Cached against position, footprint and model count, the
   * same key modelPoints uses, because the AI asks this of every candidate
   * position against every enemy.
   */
  sightPoints(u, full) {
    const n = Math.max(1, u.models | 0);
    const B = this.sightBlockers();
    const sized = u.radius != null || u.hw != null;
    const key = sized ? `${u.x.toFixed(3)},${u.y.toFixed(3)},${this.fpKey(u)},${n}` : null;
    const slot = full ? '_spF' : '_spC';
    const hit = u[slot];
    if (hit && key && hit.key === key && hit.for === B) return hit.pts;

    let pts;
    if (!sized) {
      pts = [{ x: u.x, y: u.y }];                       // a bare point: tests, tools
    } else if (n === 1) {
      /* One model, so "any part of that model" is its whole footprint. The
         edge midpoints sit on the box; the diagonals are pulled in to 0.7 so
         they stay inside a round base of the same area (0.7·√2·0.886r = 0.88r). */
      const f = this.fpAt(u);
      const c = Math.cos(f.facing || 0), s = Math.sin(f.facing || 0);
      const at = (lx, ly) => ({ x: f.x + lx * c - ly * s, y: f.y + lx * s + ly * c });
      const hw = f.hw || 0, hh = f.hh || 0, k = 0.7;
      pts = [at(0, 0), at(hw, 0), at(-hw, 0), at(0, hh), at(0, -hh),
             at(hw * k, hh * k), at(-hw * k, hh * k), at(hw * k, -hh * k), at(-hw * k, -hh * k)];
    } else {
      const all = this.modelPoints(u);
      if (full || all.length <= Game.SIGHT_CAP) pts = all.map(p => ({ x: p.x, y: p.y }));
      else {
        /* modelPoints lays ranks out in order, `cols` to a rank with a short
           last one. Take first / middle / last of the first, middle and last
           ranks. */
        const f = this.fpAt(u);
        const cols = Math.max(1, Math.round(Math.sqrt(n * (f.hw / (f.hh || 1e-6)))));
        const rows = Math.max(1, Math.ceil(n / cols));
        const pick = new Set();
        for (const r of [0, rows >> 1, rows - 1]) {
          const start = r * cols, len = Math.min(cols, n - start);
          if (len <= 0) continue;
          pick.add(start); pick.add(start + (len >> 1)); pick.add(start + len - 1);
        }
        pts = [...pick].sort((i, j) => i - j).map(i => ({ x: all[i].x, y: all[i].y }));
      }
    }
    for (const p of pts) {
      p.in = null;
      for (let i = 0; i < B.length; i++) {
        const b = B[i];
        if (p.x < b.x0 || p.x > b.x1 || p.y < b.y0 || p.y > b.y1) continue;
        if (pointInPoly(p, b.poly)) (p.in || (p.in = [])).push(i);
      }
    }
    if (key) u[slot] = { key, for: B, pts };
    return pts;
  }

  /** One line between two sight points: clear unless it crosses a blocker neither stands in. */
  sightClear(p, q, B) {
    const x0 = p.x < q.x ? p.x : q.x, x1 = p.x < q.x ? q.x : p.x;
    const y0 = p.y < q.y ? p.y : q.y, y1 = p.y < q.y ? q.y : p.y;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      if (b.x1 < x0 || b.x0 > x1 || b.y1 < y0 || b.y0 > y1) continue;
      if ((p.in && p.in.includes(i)) || (q.in && q.in.includes(i))) continue;
      if (segCrossesPoly(p, q, b.poly)) return false;
    }
    return true;
  }

  /**
   * How many of a's sight points have a clear line to any of b's.
   * `full` asks every model of a rather than the capped set. `every` counts
   * them all; without it the answer stops at the first, which is all "is it
   * visible" needs.
   */
  sightCount(a, b, full, every) {
    const B = this.sightBlockers();
    const P = this.sightPoints(a, full), Q = this.sightPoints(b, false);
    let n = 0;
    for (const p of P) {
      for (const q of Q) if (this.sightClear(p, q, B)) { n++; break; }
      if (n && !every) return n;
    }
    return n;
  }

  /**
   * 04.02 — the share of a's models that can see b, 0 to 1. Under the centre
   * ray this is all of them or none, which is what the engine has always done.
   * `full` asks every model; the AI passes false and settles for the capped set,
   * since it asks for every square it considers standing on.
   */
  sightShare(a, b, full) {
    if (this.sightRule() !== 'models') return this.hasLos(a, b) ? 1 : 0;
    if (this.isHidden(b) && this.gap(a, b) > Game.DETECTION_RANGE) return 0;   // 13.09
    if (Math.max(1, a.models | 0) === 1) return this.sightCount(a, b, false) > 0 ? 1 : 0;
    const P = this.sightPoints(a, !!full);
    return this.sightCount(a, b, !!full, true) / P.length;
  }

  /**
   * 13.08 Benefit of Cover. **EVERY** model in the target unit must meet one of:
   *   - it has INFANTRY/BEASTS/SWARM and is within a terrain area, or
   *   - it is not fully visible to the attacker through intervening terrain.
   * Cover worsens the attack's BS by 1 — it does NOT improve the save, which is
   * what 10th edition did.
   *
   * "Every model" is the whole point of the rule and a blob cannot express it,
   * so this asks the question of each DERIVED model position (see modelPoints).
   * The previous version granted the whole unit cover if a single centre-to-
   * centre ray happened to clip any terrain, which is far too generous: a squad
   * with one toe behind a wall was as protected as one entirely behind it.
   *
   * The attacker is still treated as a point. "Not fully visible to the
   * attacking model" is per-attacking-model in the rules; sampling both ends
   * would square the cost for a distinction that the blob cannot really honour.
   */
  hasStealth(u) { return (u.def.abilities || []).some(x => /\bStealth\b/i.test(x.n)); }
  /** 24.17 Hover: taking to the skies costs this unit nothing. Played with army rules in full. */
  hovers(u) { return !!(this.rules && this.rules.full) && (u.def.abilities || []).some(x => /^Hover\b/i.test(x.n)); }
  /** 24.24 Lone Operative: unless it is part of an attached unit, this unit is not visible to enemy
      models further off than 12" (or the X" the ability names), and Indirect Fire cannot reach it
      from further either. Returns that distance, or 0 when the ability does not apply. */
  loneOperative(u) {
    if (!(this.rules && this.rules.full) || (u.leaders && u.leaders.length) || u.merged) return 0;
    for (const x of (u.def.abilities || [])) {
      const m = /^Lone Operative(?:\s+(\d+))?/i.exec(x.n || '');
      if (m) return m[1] ? +m[1] : 12;
    }
    return 0;
  }
  hasCover(shooter, target) {
    // Stealth (24.33) confers the benefit of cover outright
    if (this.hasStealth(target)) return true;
    const infantry = this.canHide(target);
    return this.modelPoints(target).every(pt => this.pointInCover(shooter, pt, infantry));
  }

  /** 13.08 for a single model position. */
  pointInCover(shooter, pt, infantry) {
    // first clause — an infantry-type model standing in a terrain area
    if (infantry && this.areas.some(a => pointInPoly(pt, this.areaPoly(a)))) return true;
    // second clause — terrain between the shooter and this model
    for (const f of this.features) {
      if (f.cat === 'exposed') continue;           // exposed terrain protects nothing
      const poly = rectPoly(f);
      if (pointInPoly(shooter, poly) || pointInPoly(pt, poly)) continue;
      if (segCrossesPoly(shooter, pt, poly)) return true;
    }
    for (const a of this.areas) {
      if (!this.isObscuring(a)) continue;
      const poly = this.areaPoly(a);
      if (pointInPoly(shooter, poly) || pointInPoly(pt, poly)) continue;
      if (segCrossesPoly(shooter, pt, poly)) return true;
    }
    return false;
  }

  /**
   * A single-ray approximation of hasCover, for callers that ask the question
   * thousands of times per phase while searching (js/ai.js scores every
   * candidate position against every enemy). Sampling there would multiply the
   * work by the model count for a heuristic that only needs to be roughly
   * right; the attack itself always uses the exact test above.
   */
  hasCoverFast(shooter, target) {
    if ((target.def.abilities || []).some(x => /\bStealth\b/i.test(x.n))) return true;
    return this.pointInCover(shooter, { x: target.x, y: target.y }, this.canHide(target));
  }

  /* =====================================================================
     03.03 COHERENCY
     A unit of more than one model must be set up, and end every move, with
     every model within 2" of another model in its unit AND within 9" of every
     other model in it. Distances are between models, so base to base.

     Measured on the derived positions. As it happens this never currently
     binds — all 1,524 compendium datasheets come out in coherency, because the
     footprint radius grows as √models while the 9" limit is on the diameter —
     so this is a guard rather than a fix. It is worth having precisely because
     it is invisible: a change to the radius formula (formations, F1) could
     break it silently, and `enforceCoherency` would catch it.
     ===================================================================== */
  static COHERENCY_NEAR = 2;
  static COHERENCY_SPREAD = 9;

  /* 03.03's vertical term is NOT implemented here, and that is deliberate rather
     than an omission. Coherency is "within 2 inches horizontally and 5 inches
     vertically of at least one other model in that unit" -- a rule about models
     of the SAME unit standing at different heights, some on a ruin's floor and
     some below it. This engine carries z on the UNIT, so every model in a unit
     is at the same height by construction and the vertical term can only ever
     compare a height with itself. Adding it would be a clause that cannot fail.

     It becomes real the day models are placed individually, which is already on
     the list as per-model placement; until then this is the unit-level
     approximation showing, in the same way it shows in 05.03 allocation and in
     keyword reads. */
  coherencyOf(u) {
    const n = Math.max(1, u.models | 0);
    if (n < 2) return { ok: true, nearest: 0, spread: 0 };
    const P = this.modelPoints(u);
    const edge = 2 * this.baseRadius(u);          // model-to-model, not centre-to-centre
    let spread = 0, worstNear = 0;
    for (let i = 0; i < P.length; i++) {
      let near = Infinity;
      for (let j = 0; j < P.length; j++) {
        if (i === j) continue;
        const d = Math.hypot(P[i].x - P[j].x, P[i].y - P[j].y) - edge;
        if (d < near) near = d;
        if (j > i && d > spread) spread = d;
      }
      if (near > worstNear) worstNear = near;
    }
    return {
      ok: worstNear <= Game.COHERENCY_NEAR && spread <= Game.COHERENCY_SPREAD,
      nearest: worstNear, spread
    };
  }

  /** The base radius a single model of this unit occupies, in inches. */
  baseRadius(u) { return ((u.def && u.def.base) || 32) / 2 / 25.4; }

  /**
   * 03.03 Regaining Coherency — at the End of Turn step, a unit not in coherency
   * loses models one at a time until it is. Those models are destroyed but do
   * not trigger on-destroyed rules, so this deliberately does not go through the
   * kill log or `diedOnObjective`.
   */
  enforceCoherency() {
    for (const u of this.units) {
      if (u.dead || !u.deployed || u.merged || u.models < 2) continue;
      let guard = 0;
      while (u.models > 1 && !this.coherencyOf(u).ok && guard++ < 60) {
        const groups = Game.ensureGroups(u).filter(g => g.n > 0);
        if (!groups.length) break;
        const g = groups.reduce((a, b) => (b.n > a.n ? b : a));
        g.n--; g.cur = g.w;
        Game.syncUnit(u);
        this.say('p' + u.owner, `<b>${u.name}</b> loses a model to coherency (03.03).`);
      }
    }
  }

  /**
   * 13.06 — who may move horizontally through a DENSE terrain feature.
   *
   *   INFANTRY/BEASTS/SWARM/MOBILE   always
   *   FLY                            only while taking to the skies (21.03)
   *   SUPER-HEAVY WALKER             only by taking MOBILE for the move (24.35)
   *   everything else                never, here
   *
   * The last line is an approximation in the strict direction: 13.06 lets any
   * model cross a dense feature whose every section is 2" or less in height, and
   * features in this engine have a footprint but no height, so every dense
   * feature reads as taller than that. A MONSTER is therefore never let through
   * a low wall it could step over. VERTICAL movement is not modelled at all, for
   * the same reason: that costs the second half of 13.06 (INFANTRY climb dense
   * terrain, everyone else pays the ascent in inches) and the rule about ending
   * a move on an upper surface.
   *
   * The ability text is read too, and only through abilityGrant(), which matches
   * per sentence and skips a sentence carrying a conditional. A bare
   * `/as if they were not there/` over the whole ability blob is the same loose
   * read that once handed 816 of 1,524 datasheets a free Scouts move — and it
   * missed the commoner phrasing ("can move horizontally through models and
   * terrain features") anyway.
   *
   * A leader that grants this to the unit it leads is NOT modelled: the clause
   * is conditional and stays conditional after mergeDef copies it onto the host,
   * so abilityGrant skips it. That under-counts, which is the safe direction and
   * the same call leaderGrants() makes for everything but named abilities.
   */
  static DENSE_KW = ['INFANTRY', 'BEASTS', 'BEAST', 'SWARM', 'MOBILE'];
  static SKIES_COST = 2;          // 21.03 — the price of taking to the skies

  /** 21.03 — a unit with the FLY keyword is a FLYING unit. It is not airborne. */
  canFly(u) {
    return u.def.kw.includes('FLY') || this.hasAbility(u, /^(?:fly|flying)$/i, null);
  }

  /** 23 — AIRCRAFT are a category of their own, not merely FLYING VEHICLES. */
  isAircraft(u) { return u.def.kw.includes('AIRCRAFT'); }

  /**
   * 24.35 SUPER-HEAVY WALKER — a titanic engine strides over models and low
   * terrain, and may CHOOSE to take MOBILE for the duration of one move at the
   * risk of battle-shock. The choice is the interesting half: without it a
   * Warlord Titan is stopped dead by a ruin, which is not what happens on a
   * table; taken for free there would be no decision to make.
   */
  superHeavyWalker(u) {
    return this.hasAbility(u, /^super[\s-]?heavy walker$/i,
                              /\bha(?:s|ve) the super[\s-]?heavy walker abilit/i);
  }

  movesThroughTerrain(u) {
    if (u.skies) return true;          // 21.03 — declared for THIS move, and paid for
    if (u.mobileMove) return true;     // 24.35 — MOBILE for the duration of this move
    if (Game.DENSE_KW.some(k => u.def.kw.includes(k))) return true;
    return this.hasAbility(u, null,
      /\b(?:as if (?:they|it) (?:were|was) not there|move (?:horizontally )?through (?:models and )?terrain)/i);
  }

  /**
   * 21.03 — declare that a FLYING unit takes to the skies for its next move.
   *
   * This is the rule the engine had most wrong. FLY used to be an unconditional
   * pass through terrain, checked in movesThroughTerrain alongside INFANTRY, so
   * every Battlesuit, bike and flyer walked through walls all game for free.
   * 11th edition makes it a decision taken BEFORE the move, costing 2" of the
   * maximum distance, and only for a normal, advance, fall-back or charge move.
   * Nothing else in the game — pile-in, consolidate, surge, scout, ingress — can
   * be made in the skies, so nothing else consults the flag.
   *
   * The other half of the rule, moving through models, needs no code: the engine
   * checks a move's endpoint for overlap and engagement, never its path against
   * other units, so passing over a model is already free for everyone.
   */
  takeToTheSkies(u, on = true) {
    if (u.owner !== this.activePlayer) return 'not your unit';
    if (this.phase !== 'movement' && this.phase !== 'charge')
      return 'a unit takes to the skies before a normal, advance, fall-back or charge move';
    if (!this.canFly(u)) return 'this unit cannot FLY';
    if (this.phase === 'movement' && u.moveMode) return 'this unit has already moved';
    if (this.phase === 'charge' && u.charged) return 'this unit has already charged';
    if (this.phase === 'charge' && u.chargeRoll) return 'take to the skies before the charge roll';
    u.skies = !!on;
    if (on) this.say('p' + u.owner,
      `<b>${u.name}</b> takes to the skies (21.03) — ${Game.SKIES_COST}" off this move.`);
    return null;
  }

  /**
   * 24.35 — take the MOBILE keyword for the duration of one move. The D6 is
   * rolled when the move ENDS, which is why the flag has to outlive the move
   * rather than be consumed by it.
   */
  declareMobile(u, on = true) {
    if (u.owner !== this.activePlayer) return 'not your unit';
    if (this.phase !== 'movement') return 'MOBILE is declared before a move in the Movement phase';
    if (!this.superHeavyWalker(u)) return 'this unit does not have SUPER-HEAVY WALKER';
    if (u.moveMode) return 'this unit has already moved';
    u.mobileMove = !!on;
    if (on) this.say('p' + u.owner, `<b>${u.name}</b> takes the MOBILE keyword for this move (24.35).`);
    return null;
  }

  /** 24.35 — the D6 a Super-Heavy Walker pays for MOBILE, when the move ends. */
  endMobileMove(u) {
    if (!u.mobileMove) return;
    u.mobileMove = false;
    const r = d6(this.rand);
    u.battleShocked = u.battleShocked || r === 1;
    this.say('p' + u.owner, `<b>${u.name}</b> MOBILE (24.35): <span class="dice">D6 = ${r}</span> — `
      + (r === 1 ? '<b>battle-shocked</b>.' : 'steady.'));
  }

  /**
   * Does the straight line from (x0,y0) to (x1,y1) cross dense terrain?
   *
   * canStandAt only ever asked whether a unit ENDS inside a dense feature, so a
   * unit that could not enter one could still finish the move on the far side of
   * it — walking through the wall rather than round it. Every move is a straight
   * line here, so the swept path is a segment and segCrossesPoly answers exactly,
   * with no sampling to tunnel through.
   *
   * Like the endpoint test this follows the unit's CENTRE, not its footprint:
   * stricter on the path than at the destination would be incoherent. A wide unit
   * can still clip a corner it should not.
   */
  /**
   * 03.01 — "Its base cannot be moved through enemy models."
   *
   * Screening did not work. canStandAt refuses a DESTINATION inside an enemy's
   * engagement range, but nothing looked at the path, so a unit could walk
   * straight through the squad screening a lane and end up behind it — which is
   * exactly the thing a screen exists to prevent, and the reason the formations
   * work claimed screening was real when it was not.
   *
   * The exceptions the rules name, all already modelled elsewhere:
   *   21.03  a FLYING unit that took to the skies moves through all models
   *   24.35  SUPER-HEAVY WALKER moves through models (not TITANIC ones)
   *   09.07  a Desperate Escape may be moved through enemy models
   * Everything else goes around.
   */
  pathCrossesEnemy(u, x0, y0, x1, y1, opts = {}) {
    if (u.skies) return false;                       // 21.03
    if (opts.throughModels) return false;            // 09.07 desperate escape
    if (this.superHeavyWalker(u)) return false;      // 24.35
    /* 17.01 — "Each time you make a normal or advance move with a unit,
       MONSTER/VEHICLE models in that unit can be moved through friendly and
       enemy models (excluding other MONSTER/VEHICLE models)." A Knight is not
       stopped by a screen of infantry; it walks over them. This was missed when
       03.01 landed, which made every screen work against everything -- the
       opposite error to the one it fixed, and worth more to a horde army than
       the original bug was. */
    const bulk = this.isBulk(u) && (opts.mode === undefined ||
                                    opts.mode === 'normal' || opts.mode === 'advance');
    if (Math.abs(x1 - x0) < 1e-9 && Math.abs(y1 - y0) < 1e-9) return false;
    for (const e of this.units) {
      if (e === u || e.owner === u.owner || e.dead || !e.deployed || e.merged) continue;
      if (bulk && !this.isBulk(e)) continue;         // 17.01, and only past smaller things
      /* Sampled along the segment rather than solved: fpSepBetween is the
         engine's one authority on whether two footprints touch (it handles the
         rotated case with the inlined separating-axis test), and re-deriving an
         enemy's polygon here would be a second answer to the same question.
         Half-inch steps are finer than any base in the game. */
      /* An enemy the unit is ALREADY overlapping cannot be "moved through" --
         it is a state the board should not be in (a test fixture, or a unit
         dragged in by a pile-in), and refusing every move out of it would trap
         the unit there. Only a crossing that STARTS clear counts. */
      if (this.fpSepBetween(this.fpFrom(u, x0, y0), e) < 0) continue;
      const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.5));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const fp = this.fpFrom(u, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
        if (this.fpSepBetween(fp, e) < 0) return true;      // bases overlapping
      }
    }
    return false;
  }

  pathCrossesDense(u, x0, y0, x1, y1) {
    if (this.movesThroughTerrain(u)) return false;
    if (Math.abs(x1 - x0) < 1e-9 && Math.abs(y1 - y0) < 1e-9) return false;
    const a = { x: x0, y: y0 }, b = { x: x1, y: y1 };
    for (const f of this.features) {
      if (f.cat !== 'dense') continue;
      const poly = rectPoly(f);
      if (segCrossesPoly(a, b, poly)) return true;
      // wholly inside counts too: a segment buried in a feature crosses no edge
      if (pointInPoly(a, poly) || pointInPoly(b, poly)) return true;
    }
    return false;
  }

  // Can this unit legally stand here?
  canStandAt(u, x, y, opts = {}) {
    const pt = { x, y }, fp = this.fpFrom(u, x, y);
    if (!this.fpOnBoard(u, x, y)) return 'off the battlefield';
    if (!this.movesThroughTerrain(u)) {
      for (const f of this.features) {
        if (f.cat !== 'dense') continue;
        if (pointInPoly(pt, rectPoly(f))) return 'dense terrain blocks this model';
      }
    }
    for (const o of this.units) {
      if (o === u || o.dead || !o.deployed) continue;
      const d = this.fpSepBetween(fp, o);
      if (o.owner !== u.owner) {
        if (!opts.allowEngage && d < ENGAGEMENT_RANGE)
          return `within Engagement Range (${ENGAGEMENT_RANGE}") of an enemy`;
      }
      else if (d < -0.4) return 'overlapping a friendly unit';
    }
    return null;
  }

  /* ---------------- deployment ---------------- */
  deployUnit(u, x, y) {
    // 23.01 — in the Declare Battle Formations step, all AIRCRAFT go into
    // strategic reserves. They are never set up on the battlefield.
    if (this.isAircraft(u)) { u.inReserve = true; return 'an AIRCRAFT must start in strategic reserves (23.01)'; }
    // 24.20 — INFILTRATORS may set up outside the zone. Everyone else may not,
    // so the ordinary path is unchanged and this cannot loosen normal deployment.
    let infil = false;
    if (!this.inZone(x, y, u.owner)) {
      if (!this.canInfiltrate(u)) return 'outside your deployment zone';
      const bad = this.infiltrateLegal(u, x, y);
      if (bad) return bad;
      infil = true;
    }
    const save = { x: u.x, y: u.y, deployed: u.deployed };
    u.x = x; u.y = y; u.deployed = true;
    const err = this.canStandAt(u, x, y);
    if (err) { Object.assign(u, save); return err; }
    this.say('p' + u.owner, `<b>${u.name}</b> deploys${infil ? ' by Infiltrators' : ''}.`);
    this.deployTurn = 1 - this.deployTurn;
    if (this.allDeployed()) this.beginBattle();
    return null;
  }

  /**
   * 24.20 INFILTRATORS — "During deployment, if every model in a unit has this
   * ability, it can be set up anywhere on the battlefield that is more than 8"
   * horizontally from your opponent's deployment zone and all enemy units."
   *
   * Note 8", not 9" — that is the 11th-edition distance, and it is the same
   * Game.RESERVE_SAFE that 24.09 Deep Strike and 24.32 Scouts use.
   *
   * Measured from the footprint edge, as ingressLegal measures 24.09. "Every
   * model in a unit" is read at unit level, which is the approximation the whole
   * engine makes for core abilities (see 24.13 in docs/ENGINE_DELTA_11E.md).
   * Deployment alternates, so only enemies already on the board can be checked;
   * that is what the rule says too — it constrains set-up at the moment of setup.
   */
  infiltrateLegal(u, x, y) {
    if (!this.fpOnBoard(u, x, y)) return 'off the battlefield';
    const fp = this.fpFrom(u, x, y);
    const foe = this.zones[1 - u.owner];
    if (foe && foe.length) {
      // clampToPoly returns the point itself when it is inside, so a position in
      // the enemy zone measures 0" away and is refused.
      const q = clampToPoly({ x, y }, foe);
      if (this.fpSepToPoint(fp, q) <= Game.INFILTRATE_SAFE) {
        return `must be set up more than ${Game.INFILTRATE_SAFE}" from your opponent's deployment zone`;
      }
    }
    for (const t of this.units) {
      if (t.owner === u.owner || t.dead || t.merged || !t.deployed) continue;
      if (this.fpSepBetween(fp, t) <= Game.INFILTRATE_SAFE) {
        return `must be set up more than ${Game.INFILTRATE_SAFE}" from every enemy unit`;
      }
    }
    return null;
  }
  // 20.01 — a unit in strategic reserves is not set up during deployment
  // 18.01 — a unit that starts embarked is placed, though it is not on the board
  allDeployed() {
    return this.units.every(u => u.deployed || u.merged || u.inReserve || u.embarkedIn);
  }
  /**
   * Whose turn it is to place a unit. "Awaiting deployment" means a unit that
   * will actually be SET UP: a unit in strategic reserves or embarked within a
   * transport is already placed, and counting it here stalls deployment
   * outright -- the finder that picks the next unit skips it, so the caller
   * asks for a player who has nothing left to do and gets nothing back. That
   * is exactly what happened the moment units began starting embarked: one
   * Noise Marine squad short, the battle never started, and every driver sat
   * in the deploy phase until its step limit.
   */
  nextDeployer() {
    const waiting = p => this.units.some(u => u.owner === p && !u.deployed && !u.merged &&
                                              !u.inReserve && !u.embarkedIn);
    return waiting(this.deployTurn) ? this.deployTurn : 1 - this.deployTurn;
  }

  beginBattle() {
    /* Determine the first turn, THEN resolve pre-battle abilities. The two used to run the other
       way round. 24.32 only says a scout move happens in "the Resolve Pre-battle Abilities step",
       and the mission sequence is not among the sections in data/rules_core.json, so the order
       here is taken from play: in a real 11th-edition game (docs/GLIDEPATH.md, 2027-01-01
       evening) the roll-off comes first and each player scouts knowing who has the first turn,
       which is most of what a scout move is decided on. A scout move rolls nothing, so the dice
       are drawn at the same point in the stream either way and no seeded game changes. */
    if (this.rules) ARMY_RULES.beginBattle(this);            // an oath is sworn before the roll-off
    const r0 = d6(this.rand), r1 = d6(this.rand);
    this.firstPlayer = r0 >= r1 ? 0 : 1;
    this.say('sys', `Roll-off for first turn: ${r0} vs ${r1} — <b>${this.armyNames[this.firstPlayer]}</b> takes the first turn.`);
    this.resolveScoutMoves();
    this.round = 1;
    this.activePlayer = this.firstPlayer;
    this.phase = 'command';
    if (this.rules) ARMY_RULES.startRound(this);             // "at the start of the battle round"
    this.startTurn();
  }

  /* ---------------- turn / phase flow ---------------- */
  startTurn() {
    const p = this.activePlayer;
    /* Every turn either player takes, counted once. 13.09 asks whether a unit
       shot "during this turn or during the previous turn", and the previous turn
       is usually the OPPONENT'S -- which per-unit, per-own-turn flags cannot
       express. */
    this.turnNo = (this.turnNo || 0) + 1;
    /* 08.02 — "Both players gain 1 Command Point (CP)." BOTH. This granted one
       to the active player only, so the whole CP economy ran at half rate: over
       ten turns each side finished on 5 CP instead of 10, which halves how often
       anything that costs CP can happen. */
    /* 08.01 to 08.04, in the order printed: rules for the start of the phase, then Core CP, then
       battle-shock, then the abilities used "in your Command phase". The engine gained CP first
       and ran every army rule before battle-shock, which let a model returned in the Command
       phase lift its unit over half strength before the test it should have taken. The printed
       order is played at the second level of army rules; below it the old order stands, so
       earlier runs replay. */
    const printed = !!(this.rules && this.rules.full);
    if (!printed) { this.cp[0] += 1; this.cp[1] += 1; }
    this.killsThisTurn[p] = 0;
    this.killLog[p] = [];
    this.objectives.forEach(o => { o.prevHeld = o.held; o.heldAtStart = o.held; });
    this.snapshotForMissions(p);
    if (typeof MISSION_ACTIONS !== 'undefined') MISSION_ACTIONS.startTurn(this, p);
    this.resetSecondaryTurn(p);
    this.units.filter(u => u.owner === p).forEach(u => {
      u.shotLastTurn = !!u.shot;          // 13.09 Hidden needs a two-turn memory
      u.moveMode = null; u.shot = false; u.charged = false; u.chargeAttempted = false;
      u.shootType = null;                 // 10.02 — chosen fresh each phase
      u.chargeRoll = 0; u.chargeDice = null;      // C6 — the roll is per-turn state
      u.arrivedThisTurn = false;                  // 20.04
      u.fought = false; u.advanceRoll = 0; u.movedDist = 0;
      u.skies = false; u.mobileMove = false;      // 21.03 / 24.35, per move
      u.embarkedThisPhase = false;                // 18.02/18.04
      u.disembarkedThisTurn = null; u.noChargeThisTurn = false;
      // 12.01-12.08 fight-phase state, re-stamped by fightOrder() each phase
      u.engagedAtFightStart = false; u.unengagedAtFightStart = false;
      u.piledIn = false; u.consolidated = false; u.eligibleToFightThisPhase = false;
    });
    // units of the inactive player may still fight, so clear their fight flag too
    this.units.filter(u => u.owner !== p).forEach(u => { u.fought = false; });
    this.say('sys', `— Battle Round ${this.round}: <b>${this.armyNames[p]}</b>'s turn — both players +1 CP (08.02)`);
    if (this.rules) ARMY_RULES.startTurn(this, p);           // 08.01 "at the start of your Command phase"
    if (printed) { this.cp[0] += 1; this.cp[1] += 1; }       // 08.02
    this.battleShockTests(p);                                // 08.03
    if (printed) ARMY_RULES.commandAbilities(this, p);       // 08.04 "in your Command phase"
  }

  /**
   * Several primaries ask about where a unit was at the START of the turn --
   * "enemy units that started the turn within range of an objective are
   * destroyed" -- which cannot be reconstructed once the unit is dead. Stamp it
   * on every unit while they are all still standing.
   */
  snapshotForMissions(p) {
    this.killsPrevTurn[p] = this.killsThisTurn[p] || 0;
    (this.primaryScoredThisTurn || (this.primaryScoredThisTurn = [0, 0]))[p] = 0;
    for (const u of this.units) {
      if (u.dead || !u.deployed) continue;
      const areas = this.objectives.filter(o => !o.razed && this.overlapsArea(u, o.area));
      u.startedTurnOnObjective = areas.length > 0;
      u.startedTurnOnCentral = areas.some(o => o.kind === 'centre');
      u.startedTurnInArea = this.areas.some(a => this.overlapsArea(u, a));
      u.killedSomethingLastTurn = (this.killLog[u.owner] || []).some(k => k.killedByUid === u.uid);
    }
  }

  /* ---------------- M8: Objective Actions ---------------- */

  /** What objective action, if any, this unit could start right now. */
  availableActions(u) {
    if (typeof MISSION_ACTIONS === 'undefined') return [];
    return MISSION_ACTIONS.available(this, u.owner, u);
  }

  /** Start one. Returns an error string, or null on success. */
  startAction(u, target) {
    if (typeof MISSION_ACTIONS === 'undefined') return 'no action system';
    if (u.owner !== this.activePlayer) return 'not your unit';
    if (this.phase !== 'shooting') return 'actions start in the Shooting phase';
    return MISSION_ACTIONS.start(this, u.owner, u, target);
  }

  /**
   * 08.03 — the active player rolls for each unit that is EITHER at/below
   * half-strength OR already battle-shocked, and a shocked unit recovers only
   * if its roll succeeds.
   *
   * This used to clear battle-shock outright from any unit that was not below
   * half strength, with no roll at all — so a shocked unit that clawed back
   * above half recovered for free. 01.07 spells out the exact counter-example:
   * "…is not at or below half-strength, but it is currently battle-shocked, so
   * a battle-shock roll must be made for it."
   */
  battleShockTests(p) {
    this.live(p).forEach(u => {
      const startingModels = u.groups.reduce((s, g) => s + (g.start != null ? g.start : 0), 0) || u.def.models;
      const half = u.def.models > 1 ? u.models <= startingModels / 2
                                    : u.wounds <= u.def.w / 2;
      if (!half && !u.battleShocked) return;      // no test is called for
      this.battleShockRoll(u);
    });
  }

  /**
   * 01.07 — one battle-shock roll for one unit. Extracted from battleShockTests
   * because the Command phase is no longer the only caller: 09.07 Desperate
   * Escape and 24.35 MOBILE both demand a roll mid-turn, and a second copy of
   * the Synapse and Mob Rule handling would have drifted from this one.
   */
  battleShockRoll(u, mod) {
    const p = u.owner;
    // 15.04 Insane Bravery — declared before the roll, so it lands here
    if (u.autoPassShock) {
      u.autoPassShock = false;
      u.battleShocked = false;
      this.say('p' + p, `<b>${u.name}</b> holds — Insane Bravery (15.04).`);
      return false;
    }
    const synapse = this.live(p).some(o => o !== u &&
      o.def.abilities.some(a => /Synapse/i.test(a.n)) && this.gap(u, o) <= 9);
    if (synapse) {
      u.battleShocked = false;
      this.say('p' + p, `<b>${u.name}</b> is within Synapse — auto-pass.`);
      return false;
    }
    const a = d6(this.rand), b = d6(this.rand), tot = a + b + (mod || 0);
    // Mob Rule lowers the number the roll has to reach, because Ld is a target
    // number (01.06). Adding to it, which is what this did, made a bigger mob
    // break MORE often.
    const mob = u.def.abilities.some(x => /Mob Rule/i.test(x.n)) ? Math.min(2, Math.floor(u.models / 5)) : 0;
    const ld = Math.max(2, u.def.ld - mob - (this.rules ? ARMY_RULES.ldBonus(this, u) : 0));
    u.battleShocked = tot < ld;
    this.say('p' + p, `<b>${u.name}</b> Battle-shock: <span class="dice">${a}+${b}${mod ? (mod > 0 ? '+' : '') + mod : ''}=${tot} vs Ld ${ld}+</span> — ${u.battleShocked ? '<b>SHAKEN</b>' : 'holds'}`);
    return u.battleShocked;
  }

  /**
   * 06.03 HAZARD ROLLS — one D6 each, all rolled simultaneously; each 1-2 costs
   * the unit 1 mortal wound, or 3 instead if every model in it is a
   * MONSTER/VEHICLE. The engine's unit-level approximation shows here: "each
   * model" is the model COUNT, and the mortal wounds land through the ordinary
   * allocation groups, so a squad loses its rank and file first.
   */
  hazardRolls(u, count, mod) {
    const many = u.def.kw.includes('MONSTER') || u.def.kw.includes('VEHICLE');
    const rolls = [];
    let mortal = 0;
    for (let i = 0; i < (count == null ? u.models : count); i++) {
      const r = d6(this.rand) + (mod || 0);
      rolls.push(r);
      if (r <= 2) mortal += many ? 3 : 1;
    }
    if (!mortal) {
      this.say('p' + u.owner, `<b>${u.name}</b> hazard rolls (06.03): <span class="dice">${rolls.join(', ')}</span> — no losses.`);
      return 0;
    }
    const before = u.models;
    this.applyDamage(u, [], mortal);
    this.say('p' + u.owner, `<b>${u.name}</b> hazard rolls (06.03): <span class="dice">${rolls.join(', ')}</span> — `
      + `${mortal} mortal wound${mortal === 1 ? '' : 's'}, ${before - u.models} model${before - u.models === 1 ? '' : 's'} lost.`);
    return mortal;
  }

  static PHASES = ['command', 'movement', 'shooting', 'charge', 'fight'];

  nextPhase() {
    if (this.gameOver) return;
    if (this.phase === 'deploy') return;
    if (this.rules) ARMY_RULES.endPhase(this);
    this.scoreObjectives();          // 14.02 — determined at the end of EACH phase
    this.applySecuring();            // 14.03
    // most primaries score at the end of the Command phase; the fifth battle
    // round is the exception the cards call out, and that lands on end-of-turn
    if (this.phase === 'command' && this.round < 5) this.scorePrimary('end-of-command');
    if (this.phase === 'shooting' && typeof MISSION_ACTIONS !== 'undefined') MISSION_ACTIONS.endPhase(this);
    /* 15.01 — "cannot use the same stratagem more than once in the same phase",
       and "cannot target the same unit with more than one stratagem in the same
       phase". Both are per PHASE, so both are cleared here. */
    this.stratUsed = {}; this.stratTargets = {};
    this.units.forEach(u => { u.epicChallenge = false; });
    const i = Game.PHASES.indexOf(this.phase);
    if (i < Game.PHASES.length - 1) {
      this.phase = Game.PHASES[i + 1];
      // 20.04 — the restriction on an arriving unit lifts at the Charge phase
      if (this.phase === 'charge') this.units.forEach(u => { u.arrivedThisTurn = false; });
      if (this.phase === 'fight') this.fightOrder();
      return;
    }
    this.endTurn();
  }

  /** 12.01 — start of the Fight phase: stamp everything the phase's rules ask about. */
  fightOrder() {
    this.units.forEach(u => {
      const live = !u.dead && u.deployed;
      // 12.04 stamps eligibility at the START of the step, so a unit that becomes
      // unengaged part-way through still gets to swing.
      u.engagedAtFightStart = live && this.isEngaged(u);
      // 12.06 overrun asks the opposite question
      u.unengagedAtFightStart = live && !u.engagedAtFightStart;
      // 12.02 / 12.07 — one pile-in and one consolidation each, per phase
      u.piledIn = false; u.consolidated = false;
      // 12.08 consolidation is open to anything that was eligible to FIGHT
      u.eligibleToFightThisPhase = live && (u.engagedAtFightStart || !!u.charged);
    });
    // 12.04 — the sequence starts with the player whose turn it is, in the
    // Fights First step
    this.fightStep = 'ff';
    this.fightTurn = this.activePlayer;
    this.fightPassed = [false, false];
    if (this.rules) ARMY_RULES.startFight(this);             // stances taken "at the start of the Fight phase"
    /* 12.02 PILE IN is step 2 of the phase -- BOTH players move all their
       eligible units, the active player first -- and it happens before anyone
       fights. Running it here rather than leaving it to each driver is what
       makes it real for every one of them: js/ai.js called pileInStep, the
       hotseat UI never did, so a human playthrough never saw a pile-in happen
       at all. pileIn() guards on u.piledIn, so the AI's own call is now a
       harmless no-op rather than a double move. */
    this.pileInStep();
    this.normaliseFight();
    const chargers = this.units.filter(u => !u.dead && u.charged && this.isEngaged(u));
    if (chargers.length) this.say('sys', `${chargers.length} unit(s) that charged fight first.`);
  }

  /**
   * 12.02 / 12.07 — both players move, the player whose turn it is first.
   * Exposed as one call because the blob has no per-model decisions to make;
   * a driver that wants finer control can use canPileIn / pileIn directly.
   */
  pileInStep(sides) {
    const who = sides || [this.activePlayer, 1 - this.activePlayer];
    let n = 0;
    for (const p of [this.activePlayer, 1 - this.activePlayer]) {
      if (!who.includes(p)) continue;
      for (const u of this.units) if (u.owner === p && this.canPileIn(u)) { this.pileIn(u); n++; }
    }
    /* Announce the STEP, not only the moves. A pile-in of 0" is legal and common
       -- a unit already in base contact has nowhere to go -- and the per-unit
       message only fires when something actually moved, so the step could run
       over every eligible unit and say nothing at all. That is indistinguishable
       from it never running, which is exactly what it looked like in play. */
    if (n) this.say('sys', `<b>Pile In</b> (12.02) — ${n} unit${n === 1 ? '' : 's'} eligible.`);
  }

  consolidateStep(sides) {
    const who = sides || [this.activePlayer, 1 - this.activePlayer];
    let n = 0;
    for (const p of [this.activePlayer, 1 - this.activePlayer]) {
      if (!who.includes(p)) continue;
      for (const u of this.units) if (u.owner === p && this.canConsolidate(u)) { this.consolidate(u); n++; }
    }
    if (n) this.say('sys', `<b>Consolidate</b> (12.07) — ${n} unit${n === 1 ? '' : 's'} eligible.`);
  }

  endTurn() {
    this.enforceCoherency();          // 03.03, before anything is scored
    this.scoreObjectives();
    const p = this.activePlayer;

    // M8 — actions complete at the end of the turn, before anything is scored
    if (typeof MISSION_ACTIONS !== 'undefined') MISSION_ACTIONS.resolve(this, p);

    if (this.primary && this.primary[p]) {
      // 11e: each player scores their OWN primary, from the ordered pair of
      // Force Dispositions. In the fifth battle round the Command-phase blocks
      // resolve here instead (the cards say so on every one of them).
      if (this.round === 5) this.scorePrimary('end-of-command');
      this.scorePrimary('end-of-turn');
    } else {
      const prim = this.mission.score(this, p);
      const capped = Math.min(prim.vp, 20);
      if (this.round > 1) {
        this.vp[p] += capped;
        this.say('p' + p, `Primary — <b>${this.mission.name}</b>: +${capped} VP <span class="dice">(${prim.note})</span>`);
      } else {
        this.say('sys', 'No primary scored in Battle Round 1.');
      }
    }

    /* Secondaries score at the moment their card names, and one of those
       moments was never reached. Four cards -- Beacon, Burden of Trust, Defend
       Stronghold, Display of Might -- say "end of your OPPONENT'S turn", and
       nothing ever fired that trigger, so all four were unscoreable for the
       whole battle.

       The turn that just ended is the opponent's turn as seen from the other
       seat, so it fires here, for 1 - p. */
    if (this.secState && this.secState[p]) {
      this.scoreSecondary('end-of-turn', p);
      this.scoreSecondary('end-of-any-turn', p);
      this.cycleSecondaries(p);
      if (this.secState[1 - p]) {
        this.scoreSecondary('end-of-opponent-turn', 1 - p);
        this.cycleSecondaries(1 - p);
      }
    } else {
      const kept = [];
      this.secondaries[p].forEach(s => {
        const v = s.score(this, p);
        if (v > 0) {
          this.vp[p] += v;
          this.say('p' + p, `Secondary — <b>${s.name}</b>: +${v} VP`);
        } else kept.push(s);
      });
      while (kept.length < 2 && this.secDeck[p].length) kept.push(this.secDeck[p].pop());
      if (!this.secDeck[p].length) this.secDeck[p] = shuffled(SECONDARIES, this.rand);
      this.secondaries[p] = kept.slice(0, 2);
    }

    /* 23.02 — "at the end of your opponent's turn, all AIRCRAFT units in your
       army that are on the battlefield must be placed in strategic reserves".
       They come screaming over, strafe, and are gone again; nothing else in the
       game leaves the board of its own accord. */
    for (const u of this.units) {
      if (u.owner === p || u.dead || !u.deployed || !this.isAircraft(u)) continue;
      u.deployed = false; u.inReserve = true; u.moveMode = null;
      this.say('p' + u.owner, `<b>${u.name}</b> streaks off the battlefield and returns to reserves (23.02).`);
    }

    if (this.rules) ARMY_RULES.endTurn(this, p);
    // hand over
    if (this.activePlayer === this.firstPlayer) {
      this.activePlayer = 1 - this.firstPlayer;
    } else {
      // 20.04 — reserves that never arrived are destroyed at the end of round 3
      if (this.round === 3) this.cullReserves();
      if (this.rules) ARMY_RULES.endRound(this);
      this.round++;
      this.activePlayer = this.firstPlayer;
      if (this.round > this.maxRounds) return this.finish();
      if (this.rules) ARMY_RULES.startRound(this);
    }
    this.phase = 'command';
    this.startTurn();
  }

  finish() {
    if (this.primary && (this.primary[0] || this.primary[1])) {
      // an End of Battle block scores for BOTH players, not just the active one
      for (const p of [0, 1]) this.scorePrimary('end-of-battle', p);
    }
    /* Three of the four cards read "end of your opponent's turn OR THE END OF
       THE FIFTH BATTLE ROUND, whichever comes first", and that second half is
       not decoration: the player who takes the LAST turn of the battle never
       gets an opponent's turn after it, so without this their card scores one
       fewer time than the other player's identical card. Fire it once more for
       everyone; scoreSecondary's own per-turn bookkeeping stops a card that
       already scored this turn from scoring twice. */
    if (this.secState) {
      for (const p of [0, 1]) if (this.secState[p]) this.scoreSecondary('end-of-opponent-turn', p);
    }
    this.gameOver = true;
    this.phase = 'over';
    const [a, b] = this.vp;
    const res = a === b ? 'The battle ends in a <b>draw</b>.'
      : `<b>${this.armyNames[a > b ? 0 : 1]}</b> wins ${Math.max(a, b)} – ${Math.min(a, b)}.`;
    this.say('sys', `--- BATTLE OVER --- ${res}`);
  }

  /**
   * 14.02 Level of Control. A model is within range of a terrain objective while
   * it is within that terrain area. Total the OC of every model in range; the
   * higher total controls it. Ties leave it uncontrolled unless it is secured
   * (14.03), in which case control persists until the opponent exceeds you.
   * Battle-shocked models have OC 0.
   */
  levelOfControl(o) {
    const oc = [0, 0];
    for (const u of this.units) {
      if (u.dead || !u.deployed || u.battleShocked) continue;
      // only the models within the area count — see ocInArea
      oc[u.owner] += this.ocInArea(u, o.area);
    }
    return oc;
  }

  /**
   * 14.03 Secured Objectives. A secured objective stays controlled even after you
   * leave, until the opponent's level of control exceeds yours at the end of a phase.
   * Units whose datasheet says they secure an objective do so while controlling it.
   */
  applySecuring() {
    for (const o of this.objectives) {
      if (o.razed || o.held == null) continue;
      // 14.02 — a unit is "controlling" an objective while it has one or more
      // models with OC 1+ within range, so this is a model test too
      const securer = this.units.some(u => !u.dead && u.deployed && u.owner === o.held &&
        !u.battleShocked && this.modelsInArea(u, o.area) > 0 && this.unitOC(u) > 0 &&
        (u.def.abilities || []).some(a => /secure[sd]?\b|objective secured|remains under your control/i
                                            .test(a.n + ' ' + a.d)));
      if (securer && o.secured !== o.held) {
        o.secured = o.held;
        this.say('p' + o.held, `<b>${o.kind === 'home' ? 'Home' : o.kind === 'centre' ? 'Centre' : 'No man\'s land'} objective</b> secured.`);
      }
    }
  }

  scoreObjectives() {
    for (const o of this.objectives) {
      if (o.razed) { o.held = null; continue; }
      const oc = this.levelOfControl(o);
      if (oc[0] > oc[1]) o.held = 0;
      else if (oc[1] > oc[0]) o.held = 1;
      else if (o.secured != null && oc[1 - o.secured] <= oc[o.secured]) o.held = o.secured;
      else o.held = null;
    }
  }

  /**
   * Score the active player's own primary at one trigger. Capped at 20 VP a
   * turn, as the primary always is. Silent when there is nothing to score, so
   * the log is not full of zeroes.
   */
  scorePrimary(trigger, forPlayer) {
    const p = forPlayer == null ? this.activePlayer : forPlayer;
    const m = this.primary && this.primary[p];
    if (!m || typeof PRIMARY === 'undefined') return 0;
    if (this.round < 1) return 0;

    const r = PRIMARY.score(this, p, trigger);

    // The 20 VP ceiling is per turn. An End of Battle award is not part of a
    // turn, so it is not squeezed by whatever the last turn already scored.
    let gained = r.vp;
    if (trigger !== 'end-of-battle') {
      const already = this.primaryScoredThisTurn || (this.primaryScoredThisTurn = [0, 0]);
      gained = Math.min(r.vp, Math.max(0, 20 - already[p]));
      already[p] += gained;
    }
    if (gained) {
      this.vp[p] += gained;
      const why = r.lines.map(l => `${l.vp}`).join(' + ');
      this.say('p' + p, `Primary — <b>${m.name}</b>: +${gained} VP ` +
                        `<span class="dice">(${why})</span>`);
    }
    // log every evaluation, scoring or not -- otherwise a trigger that fired and
    // found nothing is indistinguishable from one that never fired at all
    (this.primaryLog[p] = this.primaryLog[p] || []).push({
      round: this.round, trigger, vp: gained, raw: r.vp,
      lines: r.lines, unscored: r.unscored
    });
    return gained;
  }

  /** Score every active secondary for `p` at one trigger. */
  scoreSecondary(trigger, forPlayer) {
    const p = forPlayer == null ? this.activePlayer : forPlayer;
    const st = this.secState && this.secState[p];
    if (!st || typeof SECONDARY === 'undefined' || !SECONDARY.data) return 0;
    if (this.round < 1) return 0;
    const r = SECONDARY.score(this, p, trigger);
    if (r.vp) {
      this.vp[p] += r.vp;
      r.scored.forEach(s =>
        this.say('p' + p, `Secondary — <b>${s.name}</b>: +${s.vp} VP`));
    }
    (this.secLog = this.secLog || [[], []])[p].push({
      round: this.round, trigger, vp: r.vp, scored: r.scored, unscored: r.unscored
    });
    st._scoredThisTurn = (st._scoredThisTurn || []).concat(r.scored.map(s => s.slug));
    return r.vp;
  }

  /**
   * A Tactical mission is discarded once it scores and a replacement drawn.
   * Fixed missions stay for the whole battle.
   */
  cycleSecondaries(p) {
    const st = this.secState && this.secState[p];
    if (!st || st.mode !== 'tactical') { if (st) st._scoredThisTurn = []; return; }
    const done = new Set(st._scoredThisTurn || []);
    st._scoredThisTurn = [];
    if (!done.size) return;
    st.active = st.active.filter(s => !done.has(s));
    done.forEach(s => st.discard.push(s));
    while (st.active.length < 2) {
      if (!st.deck.length) {
        st.deck = shuffled(st.discard.splice(0), this.rand);
        if (!st.deck.length) break;
      }
      const next = st.deck.pop();
      if (next && !st.active.includes(next)) st.active.push(next);
    }
    if (done.size) {
      this.say('p' + p, `Secondary — drew ${st.active.length} new card(s).`);
    }
  }

  /* ---------------- a move in the other player's turn ----------------
     A Normal move a rule grants in the opponent's Movement phase (a unit that lopes off as the
     enemy closes). The distance is rolled first; the unit then goes toward (x, y) as far as the
     roll allows. 09.05 applies: unengaged before, and unengaged after. It is only ever made from
     inside the enemy's own move, so it rides on that move's line of the tape. */
  reactionMove(u, x, y, dice) {
    if (!u || u.dead || !u.deployed || u.embarkedIn) return 'that unit is not on the battlefield';
    if (this.phase !== 'movement' || u.owner === this.activePlayer) return "only in the other player's Movement phase";
    if (this.isEngaged(u)) return 'engaged units cannot make a Normal move';
    const roll = dice === 'D6' ? d6(this.rand) : Math.max(0, +dice || 0);
    const d = dist(u, { x, y });
    if (d < 0.01 || roll <= 0) return 'nowhere to go';
    for (const f of [1, 0.8, 0.6, 0.4]) {
      const k = Math.min(1, (roll * f) / d), tx = u.x + (x - u.x) * k, ty = u.y + (y - u.y) * k;
      if (this.canStandAt(u, tx, ty)) continue;
      if (this.pathCrossesDense(u, u.x, u.y, tx, ty) || this.pathCrossesEnemy(u, u.x, u.y, tx, ty, { mode: 'normal' })) continue;
      const ox = u.x, oy = u.y;
      u.x = tx; u.y = ty;
      if (this.isEngaged(u)) { u.x = ox; u.y = oy; continue; }
      this.say('p' + u.owner, `<b>${u.name}</b> moves ${Math.hypot(tx - ox, ty - oy).toFixed(1)}" in the enemy's Movement phase <span class="dice">(D6 = ${roll})</span>.`);
      return null;
    }
    this.say('p' + u.owner, `<b>${u.name}</b> rolls a ${roll} to move in the enemy's Movement phase and finds nowhere to go.`);
    return 'no legal move';
  }

  /* ---------------- an army's own actions ----------------
     Two things a player does with an army rule are not part of any engine call: riling units up
     (Orks) and entering a ka'tah before a move (Custodes). They go through the engine so that the
     recorder sees them, and a tape of the battle replays them. */
  armyRile(unit, kind, targets) {
    if (!this.rules || !unit) return 'army rules are off';
    const r = ARMY_RULES.rilers(this, unit.owner).find(x => x.unit === unit && x.kind === kind);
    return r ? ARMY_RULES.rile(this, r, targets || []) : 'that ability cannot be used now';
  }
  armyKatah(unit, id) { return (this.rules && unit) ? ARMY_RULES.useKatah(this, unit, id) : 'army rules are off'; }

  /* ---------------- movement ---------------- */
  moveAllowance(u) {
    let m = u.def.m;
    if (this.rules) m += ARMY_RULES.moveBonus(this, u);
    if (u.moveMode === 'advance') m += u.advanceRoll;
    if (u.skies && !this.hovers(u)) m = Math.max(0, m - Game.SKIES_COST);      // 21.03, 24.17
    return m;
  }

  // Rolled up front so the player knows the allowance before committing.
  /**
   * 09.06 BEFORE MOVING: "Make an advance roll by rolling one D6."
   *
   * One. This re-rolled every time it was called, and the hotseat UI calls it
   * on every click of the Advance button -- so a player could click until the
   * D6 came up 6, and then decline to move at all. The roll is per-turn state
   * (startTurn clears it), so honour the one already on the table.
   */
  rollAdvance(u) {
    if (u.advanceRoll) return u.advanceRoll;
    u.advanceRoll = d6(this.rand);
    this.say('p' + u.owner, `<b>${u.name}</b> Advance roll: <span class="dice">D6 = ${u.advanceRoll}</span> — ${u.def.m + u.advanceRoll}" available.`);
    if (this.rules) { u.advanceRerolled = false; u.advanceRoll = ARMY_RULES.advanceRoll(this, u, u.advanceRoll); }
    return u.advanceRoll;
  }

  /**
   * 09.02 — one unit, one move type, resolved before the next unit is selected.
   *
   * `opts` carries the choices 11th edition makes BEFORE a move rather than
   * after it, so they cannot be inferred from where the unit ended up:
   *   opts.fallback  'ordered' | 'desperate'   09.07
   * Taking to the skies (21.03) and MOBILE (24.35) are declared through their
   * own calls instead, because both are legal to declare and then not move.
   */
  tryMove(u, x, y, mode, opts = {}) {
    if (u.owner !== this.activePlayer) return 'not your unit';
    if (this.phase !== 'movement') return 'not the Movement phase';
    // 23.02 — an AIRCRAFT is only ever eligible to make an ingress move
    if (this.isAircraft(u)) return 'an AIRCRAFT may only make an ingress move (23.02)';
    // 20.04 — after an ingress move, no other move type until the Charge phase.
    // Checked before the generic "already moved", because arriving sets a move
    // mode and the reserves rule is the reason that actually applies.
    if (u.arrivedThisTurn) return 'arrived from reserves — it may not move again this turn';
    if (u.moveMode) return 'this unit has already moved';

    const engagedBefore = this.isEngaged(u);
    /* 23.02 — "being engaged solely with one or more AIRCRAFT units does not
       prevent a unit from being eligible to make a normal or advance move".
       Fall Back still keys on plain engagement: a unit pinned only by an
       aircraft is not required to fall back, but it is allowed to. */
    const pinned = this.engagedWith(u).some(o => !this.isAircraft(o));
    if ((mode === 'normal' || mode === 'advance') && pinned) return 'engaged — you must Fall Back';
    // 09.02 — the move type is selected before the roll; a unit that has rolled to advance advances
    if (mode === 'normal' && u.advanceRoll) return 'this unit has rolled to advance — it makes an advance move (09.06)';
    if (mode === 'fallback' && !engagedBefore) return 'only an engaged unit can Fall Back';

    /* 09.07 BEFORE MOVING — pick the fall-back mode. Ordered Retreat is open
       only to a steady unit; a battle-shocked one has no choice but to make a
       Desperate Escape, and a steady unit may still choose one to move through
       enemy models. The caller's choice is honoured except where the rule
       forbids it, so a driver that passes nothing gets the safe mode. */
    let escape = null;
    if (mode === 'fallback') {
      escape = (u.battleShocked || opts.fallback === 'desperate') ? 'desperate' : 'ordered';
      if (u.battleShocked && opts.fallback === 'ordered') {
        this.say('p' + u.owner, `<b>${u.name}</b> is battle-shocked — Ordered Retreat is not available (09.07).`);
      }
    }

    /* A rule's bonus to Move counts here as it does in moveAllowance(). It did not: the check read
       the printed Move alone, so a unit given 2" by its army rule was refused the last 2" of every
       move, and a driver that planned with the bonus had its best destination turned down. */
    let allowance = u.def.m + (this.rules ? ARMY_RULES.moveBonus(this, u) : 0), roll = 0;
    if (mode === 'advance') { roll = u.advanceRoll || this.rollAdvance(u); allowance += roll; }
    // 21.03 — taking to the skies costs 2" off whatever the maximum would be
    if (u.skies && !this.hovers(u)) allowance = Math.max(0, allowance - Game.SKIES_COST);

    /* 13.06 MOVING VERTICALLY — "add the distance moved vertically up, and the
       distance moved vertically down, to any other distance that model has moved
       since its unit began that move". So climbing is not free: the horizontal
       distance and the change in height are both charged against the allowance.

       opts.climb asks to END the move on the deck of a ruin. Without it a unit
       that walks into a ruin stays at ground level, which is the strict reading
       and keeps 22.05's plunging fire something a player CHOOSES to go and get
       rather than something a footprint hands out.

       21.03 — a FLYING model "ignores all vertical distance for the purposes of
       how far it has moved", so taking to the skies makes the climb free. */
    const deck = this.deckAt(x, y);
    let toZ = 0;
    if (opts.climb && deck > 0) {
      if (!this.canClimb(u))
        return 'only INFANTRY, BEASTS and SWARM can climb a dense terrain feature (13.06)';
      toZ = deck;
    }
    const vertical = u.skies ? 0 : Math.abs(toZ - (u.z || 0));
    /* 03 — a move need not be a straight line: models go round things, and every inch of the way
       round is counted. `opts.via` is the corners of the path, in order; without it the move is
       the straight line it always was. */
    const via = Array.isArray(opts.via) ? opts.via.filter(v => v && isFinite(v.x) && isFinite(v.y)).slice(0, 4) : [];
    for (const v of via) if (v.x < 0 || v.y < 0 || v.x > this.w || v.y > this.h) return 'off the battlefield';
    const path = [{ x: u.x, y: u.y }].concat(via, [{ x, y }]);
    let flat = 0;
    for (let i = 1; i < path.length; i++) flat += dist(path[i - 1], path[i]);
    const d = flat + vertical;
    if (d > allowance + 0.001)
      return `too far — ${d.toFixed(1)}" of ${allowance}"` +
             (vertical ? ` (including ${vertical.toFixed(1)}" climbed)` : '');

    const err = this.canStandAt(u, x, y);
    if (err) return err;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      if (this.pathCrossesDense(u, a.x, a.y, b.x, b.y))
        return 'dense terrain is in the way — this unit must move around it';
      // 03.01 — and a base cannot be moved THROUGH an enemy model, which is what
      // makes a screen a screen. A Desperate Escape is the exception (09.07).
      if (this.pathCrossesEnemy(u, a.x, a.y, b.x, b.y,
                               { throughModels: escape === 'desperate', mode }))
        return 'an enemy unit is in the way — this unit cannot move through it (03.01)';
    }

    /* 09.07 — the hazard rolls are made BEFORE moving, so a unit can be wiped
       out by its own retreat and never move at all. Rolled after the
       destination is validated, because an illegal move was never made and
       must not cost anything. */
    const wasShocked = u.battleShocked;
    if (mode === 'fallback' && this.rules) {
      if (ARMY_RULES.forceDesperate(this, u, escape) && escape === 'ordered') escape = 'desperate';
      ARMY_RULES.onFallBack(this, u);
    }
    if (escape === 'desperate') {
      this.say('p' + u.owner, `<b>${u.name}</b> makes a Desperate Escape (09.07).`);
      this.hazardRolls(u, null, this.rules ? ARMY_RULES.hazardMod(this, u) : 0);
      if (this.rules && !u.dead) { const extra = ARMY_RULES.extraHazards(this, u); if (extra) this.hazardRolls(u, extra.count, extra.mod); }
      if (u.dead) { u.moveMode = mode; u.movedDist = 0; this.endMobileMove(u); u.skies = false; return null; }
    }

    const ox = u.x, oy = u.y, oz = u.z || 0;
    u.x = x; u.y = y; u.moveMode = mode; u.advanceRoll = roll;
    /* Height is set BY THE ENGINE, here, and never by a driver. The replay
       desync of 2026-08-09 was three instances of the opposite -- state the
       engine read but each driver wrote -- and z is exactly that shape of
       state, so it gets one writer. A unit that walks off a deck comes down. */
    u.z = toZ;
    u.movedDist = d;                 // 24.16 [HEAVY] cares how far, not whether
    if (mode === 'fallback' && engagedBefore && this.isEngaged(u)) {
      u.x = ox; u.y = oy; u.z = oz; u.moveMode = null;
      return 'Fall Back must leave Engagement Range';
    }
    const tag = { normal: 'moves', advance: 'Advances', fallback: 'Falls Back', stationary: 'holds position' }[mode];
    this.say('p' + u.owner, `<b>${u.name}</b> ${tag} ${d.toFixed(1)}"` +
      (u.skies ? ' <span class="dice">(in the skies)</span>' : '') +
      (via.length ? ' <span class="dice">(round a corner)</span>' : '') +
      (roll ? ` <span class="dice">(Advance D6=${roll})</span>` : ''));
    // 09.07 AFTER MOVING — a steady unit that chose Desperate Escape tests nerve
    if (escape === 'desperate' && !wasShocked) this.battleShockRoll(u);
    if (this.rules) ARMY_RULES.onMoveEnd(this, u);
    this.endMobileMove(u);           // 24.35 — the D6 is rolled when the move ends
    u.skies = false;                 // 21.03 — declared per move
    return null;
  }

  /* 09.02 — a move type is selected and then resolved. A unit whose advance roll has been made
     selected an advance; if it then goes nowhere it has still advanced (09.06: no charge, no
     action, Assault weapons only), and is not a unit that remained stationary (09.04). */
  remainStationary(u) {
    u.movedDist = 0;
    if (u.advanceRoll) { u.moveMode = 'advance'; this.say('p' + u.owner, `<b>${u.name}</b> advanced and did not move.`); return; }
    u.moveMode = 'stationary';
    this.say('p' + u.owner, `<b>${u.name}</b> Remains Stationary.`);
  }

  /* ---------------- formations (F2) ---------------- */

  /**
   * Adopt a formation and a facing, in the Movement phase, before moving.
   *
   * This invents no rule. A formation is the same models holding the same area
   * in a different shape, so every consequence falls out of geometry the engine
   * already measures: a line genuinely does reach further sideways, genuinely
   * does cover more of an objective, and genuinely is harder to hide wholly
   * inside a ruin. Nothing here grants a bonus to anything.
   *
   * It is free but not unconstrained. It must happen before the unit moves, so
   * it cannot be used to re-shape after seeing where a move ends; and the new
   * footprint has to be legal where the unit already stands, which is what stops
   * a unit spreading into a line through a wall or across an enemy.
   */
  setFormation(u, formation, facing) {
    if (this.phase !== 'movement') return 'formations change in the Movement phase';
    if (u.owner !== this.activePlayer) return 'not your unit';
    if (u.dead || u.merged || !u.deployed) return 'this unit is not on the battlefield';
    if (!Game.FORMATIONS[formation]) return 'no such formation';
    if (u.moveMode) return 'this unit has already moved';
    if (this.isEngaged(u)) return 'engaged units cannot change formation';

    const oldF = u.formation, oldA = u.facing;
    u.formation = formation;
    if (facing != null) u.facing = facing;
    u._fpR = null;                       // force the derived half-extents to rebuild
    const err = this.canStandAt(u, u.x, u.y);
    if (err) {
      u.formation = oldF; u.facing = oldA; u._fpR = null;
      return `no room to form ${Game.FORMATIONS[formation].label} here — ${err}`;
    }
    if (formation !== oldF)
      this.say('p' + u.owner, `<b>${u.name}</b> forms ${Game.FORMATIONS[formation].label}.`);
    return null;
  }

  /** The formations this unit could legally adopt right now, with a facing. */
  legalFormations(u, facing) {
    const out = [];
    const keep = { f: u.formation, a: u.facing };
    for (const k of Object.keys(Game.FORMATIONS)) {
      u.formation = k; if (facing != null) u.facing = facing; u._fpR = null;
      if (!this.canStandAt(u, u.x, u.y)) out.push(k);
    }
    u.formation = keep.f; u.facing = keep.a; u._fpR = null;
    return out;
  }

  /* =====================================================================
     M1 — SHOOTING TYPES (10.02, 10.04-10.07)
     ---------------------------------------------------------------------
     A unit does not simply "shoot": it selects ONE shooting type it is
     eligible for, and that type decides which of its weapons may be
     selected, what they may target, and how they hit.

         normal          unengaged, did not Advance
         assault         unengaged, DID Advance, has an [ASSAULT] weapon
         close-quarters  ENGAGED, did not Advance, has a [CLOSE-QUARTERS]
                         weapon or is a MONSTER/VEHICLE
         indirect        unengaged, did not Advance, has an [INDIRECT FIRE]
                         weapon

     The engine previously had no notion of a type. "Pistols while engaged"
     approximated close-quarters, and the two halves disagreed: weaponUsable
     rejected every non-Pistol weapon while engaged, which made the
     MONSTER/VEHICLE branch in validTargets unreachable. Indirect fire was a
     -1 to hit, which is the 10th-edition rule.
     ===================================================================== */
  static SHOOTING_TYPES = ['normal', 'assault', 'close-quarters', 'indirect'];

  /** MONSTER/VEHICLE models are the exception throughout 10.06. */
  isBulk(u) { return u.def.kw.includes('MONSTER') || u.def.kw.includes('VEHICLE'); }

  /** 24.27 — [PISTOL] and [CLOSE-QUARTERS] are identical for all rules purposes. */
  static isCQ(w) { return hasKw(w, 'Close-Quarters') || hasKw(w, 'Close Quarters') || hasKw(w, 'Pistol'); }

  /** 10.02 — every shooting type this unit could select right now. */
  shootingTypes(u) {
    if (u.dead || u.shot || u.owner !== this.activePlayer) return [];
    if (u.moveMode === 'fallback' && !(this.rules && ARMY_RULES.shootAfterFallBack(this, u))) return [];   // 09.07 — cannot shoot
    const R = (u.def.weapons || []).filter(w => w.type === 'R');
    if (!R.length) return [];
    const eng = this.isEngaged(u);
    // some datasheets are explicitly allowed to shoot after Advancing
    const advOk = u.def.abilities.some(a => /eligible to shoot .*Advanced/i.test(a.d));
    const adv = u.moveMode === 'advance' && !advOk;
    const out = [];
    if (!eng && !adv) out.push('normal');
    if (!eng && u.moveMode === 'advance' && (R.some(w => hasKw(w, 'Assault')) || (this.rules && ARMY_RULES.assaultAll(this, u)))) out.push('assault');
    if (eng && !adv && (R.some(Game.isCQ) || this.isBulk(u))) out.push('close-quarters');
    if (!eng && !adv && R.some(w => hasKw(w, 'Indirect Fire'))) out.push('indirect');
    return out;
  }

  /** The type a unit uses when the caller does not choose one. */
  defaultShootingType(u) {
    const t = this.shootingTypes(u);
    if (!t.length) return null;
    // prefer the type that is not a fallback: engaged units close-quarters,
    // Advanced units assault, everyone else normal
    return t.includes('close-quarters') ? 'close-quarters'
         : t.includes('normal') ? 'normal'
         : t[0];
  }

  shootType(u, type) { return type || u.shootType || this.defaultShootingType(u); }

  canShoot(u) { return this.shootingTypes(u).length > 0; }

  weaponUsable(u, w, type) {
    if (w.type !== 'R') return false;
    if (hasKw(w, 'One Shot') && u.oneShotUsed && u.oneShotUsed[w.n]) return false;
    const t = this.shootType(u, type);
    if (!t) return false;
    const cq = Game.isCQ(w);

    if (t === 'assault') return hasKw(w, 'Assault') || !!(this.rules && ARMY_RULES.assaultAll(this, u));       // 10.05
    if (t === 'close-quarters') {
      // 10.06 — non-MONSTER/VEHICLE models may only select [CLOSE-QUARTERS]
      return this.isBulk(u) ? true : cq;
    }
    /* 24.07 — outside close-quarters shooting, each model selects EITHER its
       [CLOSE-QUARTERS] weapons OR its other ranged weapons. A blob cannot make
       that choice per model, so it is collapsed to a unit-level one: a unit
       with real guns fires them rather than its sidearms. MONSTER/VEHICLE
       models are exempt from the restriction entirely. */
    if (cq && !this.isBulk(u)) {
      const others = (u.def.weapons || []).filter(x => x.type === 'R' && !Game.isCQ(x));
      if (others.length) return false;
    }
    return true;
  }

  validTargets(u, w, type) {
    const t = this.shootType(u, type);
    if (!t) return [];
    const cq = Game.isCQ(w);
    const bulk = this.isBulk(u);
    const indirect = t === 'indirect' && hasKw(w, 'Indirect Fire');
    return this.units.filter(tg => {
      if (tg.owner === u.owner || tg.dead || !tg.deployed) return false;
      if (this.gap(u, tg) > w.rng) return false;
      const lone = this.loneOperative(tg);                    // 24.24
      if (lone && this.gap(u, tg) > lone) return false;
      const engagedWithUs = this.gap(u, tg) <= ENGAGEMENT_RANGE;

      if (t === 'close-quarters') {
        // 10.06 — [BLAST] still may not target a unit we are engaged with
        if (engagedWithUs && hasKw(w, 'Blast')) return false;
        if (!bulk) {
          // non-MONSTER/VEHICLE: only units engaged with us
          if (!engagedWithUs) return false;
        } else if (!engagedWithUs && this.isEngaged(tg)) {
          // anything else still obeys 04.02
          return false;
        }
      } else if (this.isEngaged(tg)) {
        /* 17.03 — "enemy MONSTER/VEHICLE units that are engaged CAN be selected
           as targets of ranged attacks". Everyone else obeys 04.02 and must be
           unengaged. This branch refused all of them, so the whole of 17.03 was
           missing from target selection -- and the -1 to hit added for it on
           2026-09-02 was unreachable code, because the target could never be
           chosen in the first place.

           The exception to the exception is the FAQ in the Rules Appendix
           (A.15), which the extractor was swallowing until today: "Q: When my
           unit shoots at an engaged MONSTER/VEHICLE unit, can models in my unit
           target that unit with [BLAST] weapons? A: No." */
        if (!this.isBulk(tg)) return false;                // 04.02
        if (hasKw(w, 'Blast')) return false;               // A.15 FAQ
      }

      // 10.07 — indirect weapons may target units that are not visible
      if (!indirect && !this.hasLos(u, tg)) return false;
      return true;
    });
  }

  /* 04.01 — while fighting, each model selects exactly ONE melee weapon.
     [EXTRA ATTACKS] weapons (24.11) are resolved in addition to it. */
  meleeWeapons(u) { return u.def.weapons.filter(w => w.type === 'M'); }
  extraAttackWeapons(u) { return this.meleeWeapons(u).filter(w => hasKw(w, 'Extra Attacks')); }
  choosableMelee(u) { return this.meleeWeapons(u).filter(w => !hasKw(w, 'Extra Attacks')); }

  // Rough "best" profile, used as the default selection.
  bestMelee(u) {
    const score = w => {
      const a = parseDice(w.a), d = parseDice(w.d);
      const avgA = a.flat + a.n * (a.sides + 1) / 2;
      const avgD = d.flat + d.n * (d.sides + 1) / 2;
      return avgA * avgD * (w.s + w.ap * 0.75) * (7 - Math.min(6, w.sk));
    };
    return this.choosableMelee(u).slice().sort((x, y) => score(y) - score(x))[0] || null;
  }

  /** The weapons a unit actually fights with: one chosen profile + any Extra Attacks. */
  meleeLoadout(u, chosen, target) {
    const all = this.choosableMelee(u);
    /* 04.01 is per MODEL, not per unit: "each model ... selects one of its melee
       weapons". Picking one profile for the whole unit is only right when every
       model carries the same weapon. A datasheet that says how many models carry
       each weapon (`bearers`, from a roster) is a mixed unit -- a squad with
       special weapons, or a Bodyguard with its Leader's weapons merged in -- and
       picking one profile there silently dropped everyone else's attacks: ten
       Berzerkers led by Kharn fought with Gorechild's 8 attacks and nothing else.
       So when every choosable weapon states its bearers, each GROUP of bearers
       fights. Profiles of one weapon (`alt`: strike / sweep) are alternatives for
       the same models, so one of them is taken, the better against `target`. */
    const counted = all.length > 1 && all.every(w => typeof w.bearers === 'number');
    if (!counted) {
      const pick = chosen && all.includes(chosen) ? chosen : this.bestMelee(u);
      return (pick ? [pick] : []).concat(this.extraAttackWeapons(u));
    }
    const tk = (target && target.def && target.def.kw) || null;
    const legal = w => !w.only || !tk || String(w.only).split('/').some(k => tk.includes(k));
    const groups = new Map();
    for (const w of all) {
      const k = w.alt ? (w.fromLeader ? 'L:' : 'U:') + w.alt : 'W:' + w.n;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(w);
    }
    const out = [];
    for (const ws of groups.values()) {
      if (chosen && ws.includes(chosen)) { out.push(chosen); continue; }
      const ok = ws.filter(legal);
      if (!ok.length) continue;
      out.push(ok.length === 1 ? ok[0]
        : ok.slice().sort((x, y) => this.meleeWorth(y, target) - this.meleeWorth(x, target))[0]);
    }
    return out.concat(this.extraAttackWeapons(u));
  }

  /** Expected damage of one bearer's attacks with `w`, against `t` when given. Ranks profiles only. */
  meleeWorth(w, t) {
    const a = parseDice(w.a), d = parseDice(w.d);
    const avgA = a.flat + a.n * (a.sides + 1) / 2, avgD = d.flat + d.n * (d.sides + 1) / 2;
    if (!t || !t.def) return avgA * avgD * (w.s + w.ap * 0.75) * (7 - Math.min(6, w.sk));
    const hit = (7 - Math.max(2, Math.min(6, w.sk))) / 6;
    const wound = (7 - woundTarget(w.s, t.def.t)) / 6;
    const sv = Math.min(t.def.sv + w.ap, t.def.inv || 7);
    const fail = Math.min(1, Math.max(0, (sv - 1) / 6));
    const cleave = hasKw(w, 'Cleave') ? (kwVal(w, 'Cleave') || 1) * Math.floor((t.models || 1) / 5) : 0;
    return (avgA + cleave) * hit * wound * fail * Math.min(avgD, t.def.w || 1);
  }

  /**
   * A weapon as it applies against ONE target. 11th edition prints conditional
   * weapon abilities -- "[LETHAL HITS: non-MONSTER/VEHICLE]", "[SUSTAINED HITS 2:
   * MONSTER/VEHICLE]" -- and datasheets with two [ANTI-] abilities. Conditional
   * ones live in `w.kwIf` ({kw, on}), so nothing that reads `w.kw` sees them
   * until they are resolved here; of several [ANTI-] abilities only the one the
   * target answers to is kept, because antiSpec() reads the first it finds.
   * Returns `w` ITSELF when nothing is conditional: bearers() compares weapons
   * by identity.
   */
  static weaponVs(w, tgt) {
    const antis = (w.kw || []).filter(k => k.startsWith('Anti-'));
    if (!w.kwIf && antis.length < 2) return w;
    const tk = (tgt && tgt.def && tgt.def.kw) || [];
    const holds = cond => {
      const neg = /^non-/i.test(cond);
      const any = String(cond).replace(/^non-/i, '').split('/').some(k => tk.includes(k.trim().toUpperCase()));
      return neg ? !any : any;
    };
    let kw = (w.kw || []).slice();
    if (antis.length > 1) {
      const hit = antis.find(k => { const m = /^Anti-(.+?)\s+\d/.exec(k); return m && tk.includes(m[1].toUpperCase()); });
      kw = kw.filter(k => !k.startsWith('Anti-')).concat([hit || antis[0]]);
    }
    for (const c of (w.kwIf || [])) if (holds(c.on)) kw.push(c.kw);
    const out = Object.assign({}, w, { kw, _of: w._of || w });
    delete out.kwIf;
    return out;
  }

  /* =====================================================================
     M6 — MELEE MULTI-TARGETING (04.02)
     ---------------------------------------------------------------------
     "Select one or more enemy units to be the targets of that weapon: each
      target must be engaged with the model that has that weapon. You cannot
      select more targets than that weapon's A characteristic."

     This sat deferred for a long time on the grounds that the rules never say
     how the attacks divide between the targets. Re-reading, that is because
     the division is the ATTACKER'S CHOICE, not a hidden rule — and the target
     limit is the tell. "No more targets than A" only constrains anything if
     each target must receive at least one attack out of a pool of A; under a
     reading where every target gets the full A, the limit would be arbitrary.

     So the engine takes the split as an input and defaults to an even one.
     ===================================================================== */

  /** 04.02 — how many units this weapon may be pointed at. */
  meleeTargetCap(u, w) {
    // A can be random ("D6"); the cap has to be known before it is rolled, so
    // take the average and round down. One target is always allowed.
    const p = parseDice(w.a);
    const avg = p.flat + p.n * (p.sides + 1) / 2;
    return Math.max(1, Math.floor(avg));
  }

  /** Enemy units this unit could point a melee weapon at. */
  meleeTargets(u) {
    // 23.04 — only FLYING models may fight an AIRCRAFT, and an AIRCRAFT may
    // only fight FLYING units
    return this.engagedWith(u).filter(t => this.canReach(u, t) && this.canReach(t, u));
  }

  /** Divide n attacks over k targets as evenly as possible, biggest share first. */
  static splitAttacks(n, k) {
    const out = new Array(k).fill(Math.floor(n / k));
    for (let i = 0; i < n % k; i++) out[i]++;
    return out;
  }

  /**
   * Resolve a fight against one or more targets. Returns one report per target.
   * `chosen` is the melee profile to use (04.01 — one per model), and every
   * [EXTRA ATTACKS] weapon comes along with it (24.11).
   */
  resolveMelee(u, targets, chosen) {
    const tg = (targets || []).filter(t => t && !t.dead && this.meleeTargets(u).includes(t));
    if (!tg.length) return [];
    const weapons = this.meleeLoadout(u, chosen, tg[0]);
    if (!weapons.length) return [];
    const reports = [];
    for (const w of weapons) {
      const picks = tg.slice(0, this.meleeTargetCap(u, w));
      // Cleave needs to know whether this weapon was split (24.06)
      u._meleeTargets = picks.length;
      const total = this.attackCount(u, w, picks[0]).total;
      const shares = Game.splitAttacks(total, picks.length);
      picks.forEach((t, i) => {
        if (shares[i] <= 0 || t.dead) return;
        reports.push(this.resolveAttacks(u, t, [w], true, { attacks: shares[i] }));
      });
      u._meleeTargets = 0;
    }
    if (tg.length > 1) {
      this.say('p' + u.owner, `<b>${u.name}</b> splits its attacks across ${tg.length} units (04.02).`);
    }
    return reports;
  }
  canCharge(u) {
    if (u.dead || u.owner !== this.activePlayer || u.charged) return false;
    if (this.isAircraft(u)) return false;         // 23.04 — never eligible to charge
    if (u.noChargeThisTurn) return false;         // 18.04/18.05 disembark, this turn
    if ((u.moveMode === 'advance' || u.moveMode === 'fallback') &&
        !(this.rules && ARMY_RULES.chargeAfter(this, u, u.moveMode))) return false;
    if (this.isEngaged(u)) return false;
    return true;
  }
  chargeTargets(u) {
    // 23.04 — only a FLYING unit can select an AIRCRAFT as a charge target
    return this.units.filter(t => t.owner !== u.owner && !t.dead && t.deployed &&
                                  this.canReach(u, t) && this.gap(u, t) <= 12);
  }
  /* 12.04 — a unit is eligible to fight if it is engaged, OR it was engaged at
     the start of this step, OR it made a charge move this turn. Requiring it to
     be engaged *right now* lost the attacks of a unit whose only engager was
     killed earlier in the step, and of a charger whose target died before it
     swung. */
  canFight(u) {
    if (u.dead || u.fought) return false;
    if (!this.isEngaged(u) && !u.engagedAtFightStart && !u.charged) return false;
    // 03.04 — a model with no melee weapons cannot make melee attacks. Such a unit
    // is still *eligible* to fight, but has nothing to resolve, so it never enters
    // the alternating activation sequence.
    return this.meleeLoadout(u, null).length > 0;
  }

  // Both players fight in the Fight phase. Units that charged this turn go first;
  // once every charger has fought, anyone still engaged may be selected.
  // 24.13 — a unit whose every model has Fights First is a Fights First unit.
  // 11.04 — after a charge move, every model in the charging unit has it until end of turn.
  /**
   * 24.13 — does this unit have Fights First?
   *
   * This asked whether the word appeared ANYWHERE in any ability's name or text,
   * which is the loose read this engine has been burned by twice before (Scouts
   * over 816 datasheets, "Infiltrator" matching a comms array). 166 of 1,532
   * datasheets mention "fights first" somewhere in their prose -- "each time
   * this unit fights, if it fought first...", "while a unit with Fights First is
   * within 6\"" -- against the ~30 that actually have the ability. Every one of
   * those 136 was activating before the rest of the Fight phase.
   *
   * abilityGrant asks the right question: is the ability NAMED that, or does a
   * non-conditional sentence say this unit HAS it.
   */
  hasFightsFirst(u) {
    if (u.charged) return true;                        // 11.04, after a charge move
    return this.hasAbility(u, /^fights\s*first$/i,
                              /\bha(?:s|ve) the fights\s*first abilit/i);
  }
  /* =====================================================================
     12.04 — THE FIGHT SEQUENCE
     ---------------------------------------------------------------------
     Players ALTERNATE selecting one unit each, Fights First units before
     anything else:

       1. Resolve Fights First Combats — starting with the active player,
          alternate selecting one eligible Fights First unit. If a player
          cannot, and neither player has one, move to step 2 with THAT player
          still to select; otherwise the other player selects.
       2. Resolve Remaining Combats — same alternation over everything else.
          After a fight here, if any Fights First unit has become eligible,
          go back to step 1.

     The old canFightNow enforced only "Fights First before others" and let
     one player resolve every combat before the opponent swung. Alternation
     is not a detail: it decides who removes models before the other side
     gets to strike back, which is most of what the Fight phase is.
     ===================================================================== */
  eligibleFighters(p, step) {
    return this.units.filter(u => u.owner === p && this.canFight(u) &&
      (step === 'ff' ? this.hasFightsFirst(u) : true));
  }

  /** Settle whose selection it is, moving through the steps as they empty. */
  normaliseFight() {
    for (let guard = 0; guard < 8; guard++) {
      if (this.fightStep === 'done') return;
      if (this.eligibleFighters(this.fightTurn, this.fightStep).length) return;
      if (this.eligibleFighters(1 - this.fightTurn, this.fightStep).length) {
        this.fightTurn = 1 - this.fightTurn;
        return;
      }
      // 12.04 — nobody can act in this step. Moving to Remaining keeps the
      // same player on the clock ("where this player will select their next").
      if (this.fightStep === 'ff') { this.fightStep = 'remaining'; continue; }
      this.fightStep = 'done';
      /* 12.07 CONSOLIDATE is step 4, after ALL fighting is resolved -- not
         something a unit does at the end of its own activation. Same reasoning
         as the pile-in above: doing it here means every driver gets it. */
      this.consolidateStep();
      return;
    }
  }

  fightStepOver() { return this.phase !== 'fight' || this.fightStep === 'done'; }

  canFightNow(u) {
    if (!this.canFight(u)) return false;
    if (this.fightStepOver()) return false;
    if (u.owner !== this.fightTurn) return false;
    if (this.fightStep === 'ff' && !this.hasFightsFirst(u)) return false;
    return true;
  }

  /**
   * A unit has been selected to fight and has resolved its attacks. Hand the
   * sequence to the opponent. Drivers that set `u.fought` directly keep the old
   * behaviour and simply do not advance the sequence.
   */
  markFought(u) {
    u.fought = true;
    this.advanceFight(false);
  }

  advanceFight(passed) {
    if (this.fightStep === 'done') return;
    const other = 1 - this.fightTurn;

    if (passed) {
      this.fightPassed[this.fightTurn] = true;
      // rules appendix: both passing in succession ends the step...
      if (this.fightPassed[0] && this.fightPassed[1]) { this.fightStep = 'done'; return; }
      // ...and so does passing when the opponent has nothing left to select
      const theirs = this.eligibleFighters(other, this.fightStep).length ||
                     this.eligibleFighters(other, 'remaining').length;
      if (!theirs) { this.fightStep = 'done'; return; }
      this.fightTurn = other;
      this.normaliseFight();
      return;
    }

    this.fightPassed = [false, false];
    // 12.04 — a fight in the Remaining step can make a Fights First unit
    // eligible again (an overrun or consolidation drags one in), and the
    // sequence returns to step 1 when it does
    if (this.fightStep === 'remaining' &&
        [0, 1].some(p => this.eligibleFighters(p, 'ff').length)) {
      this.fightStep = 'ff';
    }
    this.fightTurn = other;
    this.normaliseFight();
  }

  /**
   * Rules appendix, "Eligible to Fight, but Unable to Fight" — a player whose
   * eligible units are all more than 5" from every enemy may pass rather than
   * waste an activation, and wait to see if a pile-in brings someone closer.
   */
  canPassFight(p) {
    if (this.fightStepOver() || p !== this.fightTurn) return false;
    const elig = this.eligibleFighters(p, this.fightStep);
    if (!elig.length) return false;
    return elig.every(u => this.units.every(t =>
      t.owner === p || t.dead || !t.deployed || this.gap(u, t) > 5));
  }

  passFight(p) {
    if (!this.canPassFight(p)) return 'this player cannot pass';
    this.say('p' + p, `<b>${this.armyNames[p]}</b> passes — nothing is close enough to fight.`);
    this.advanceFight(true);
    return null;
  }

  /* =====================================================================
     M3 / M5 — PILE IN, FIGHT TYPES, CONSOLIDATE (12.02-12.03, 12.05-12.08)
     ---------------------------------------------------------------------
     The Fight phase is five steps, not one:

         1. start   2. PILE IN   3. fight   4. CONSOLIDATE   5. end

     Both players move in steps 2 and 4, the active player first, and each
     unit gets at most one move in each. None of it existed here: units
     fought where they stood.

     A blob moves as one circle, so "each model that is moved must end closer
     to the closest target" becomes "the unit closes on its target", and
     "models in base contact cannot be moved" has no meaning. What survives
     is what actually matters tactically: a unit that killed what it charged
     can reach a new enemy (overrun), and a unit that wins a combat can walk
     onto an objective (objective consolidation). Both are real scoring
     mechanics that the engine simply did not have.
     ===================================================================== */
  /** How far a unit may pile in or consolidate: 3", or what an army rule makes it. */
  pileMax(u, base) { return this.rules ? ARMY_RULES.pileMax(this, u, base) : base; }
  /** One model's attacks with a weapon, rolled. */
  rollWeaponAttacks(w) { return rollDice(w.a, this.rand).total; }
  static PILE_IN_MAX = 3;
  static PILE_IN_REACH = 5;
  static CONSOLIDATE_MAX = 3;

  /**
   * Close on a target, up to `maxDist`, without breaking away from anything we
   * are required to stay engaged with. Returns how far the unit actually moved.
   */
  moveToward(u, t, maxDist, keepEngaged, stopAt) {
    const dx = t.x - u.x, dy = t.y - u.y;
    const len = Math.hypot(dx, dy) || 1;
    // aim to finish inside engagement range, as the rules ask ("engaged with it
    // if possible"), but never travel further than the move allows. stopAt of 0
    // closes all the way, which is what moving onto an objective wants.
    const stop = stopAt != null ? stopAt
                 : (dist(u, t) - this.fpSepBetween(u, t) + ENGAGEMENT_RANGE * 0.6);
    const want = Math.max(0, len - stop);
    const full = Math.min(maxDist, want);
    if (full <= 0.01) return 0;
    for (let k = 10; k >= 1; k--) {
      const f = full * (k / 10);
      const nx = u.x + dx / len * f, ny = u.y + dy / len * f;
      if (this.canStandAt(u, nx, ny, { allowEngage: true })) continue;   // blocked
      if (this.pathCrossesDense(u, u.x, u.y, nx, ny)) continue;          // wall in the way
      // 12.03/12.08 — a model that started engaged must still be engaged
      if (keepEngaged && keepEngaged.some(e =>
          this.fpSepBetween(this.fpFrom(u, nx, ny), e) > ENGAGEMENT_RANGE)) continue;
      u.x = nx; u.y = ny;
      return f;
    }
    return 0;
  }

  /** 12.03 — every enemy we are engaged with, or any within 5" if we are not. */
  pileInTargets(u) {
    // 23.02 — a pile-in ignores AIRCRAFT entirely unless the unit can FLY
    const eng = this.engagedWith(u).filter(t => this.canReach(u, t));
    if (eng.length) return eng;
    return this.units.filter(t => t.owner !== u.owner && !t.dead && t.deployed &&
                                  this.canReach(u, t) && this.gap(u, t) <= Game.PILE_IN_REACH);
  }

  canPileIn(u) {
    if (this.phase !== 'fight' || u.dead || !u.deployed || u.piledIn) return false;
    /* 12.03 — engaged, or charged this turn. The third clause is "was SELECTED
       to make an overrun fight this phase", and that selection happens in the
       Fight step, not this one — so it is not an eligibility test here. It is
       granted by the fight type instead, through overrunPileIn(). */
    if (!this.isEngaged(u) && !u.charged) return false;
    return this.pileInTargets(u).length > 0;
  }

  /** 12.03 — up to 3" toward the closest pile-in target. */
  pileIn(u) {
    if (!this.canPileIn(u)) return 'this unit cannot pile in';
    return this.pileInMove(u);
  }

  pileInMove(u) {
    const started = this.engagedWith(u);
    const tgt = this.pileInTargets(u).slice().sort((a, b) => this.gap(u, a) - this.gap(u, b))[0];
    if (!tgt) return 'nothing to pile in toward';
    const moved = this.moveToward(u, tgt, this.pileMax(u, Game.PILE_IN_MAX), started);
    u.piledIn = true;
    // 12.03 AFTER MOVING — the unit must end engaged; if it could not get there,
    // the move simply achieved nothing, which is legal (it may move 0")
    if (moved > 0.01) {
      this.say('p' + u.owner, `<b>${u.name}</b> piles in ${moved.toFixed(1)}" toward <b>${tgt.name}</b>.`);
    }
    return null;
  }

  /** 12.06 — unengaged now, or unengaged when the Fight step began. */
  canOverrun(u) {
    return !this.isEngaged(u) || u.unengagedAtFightStart === true;
  }

  /** 12.05/12.06 — the fight types this unit may select. */
  fightTypes(u) {
    if (!this.canFight(u)) return [];
    const out = [];
    if (this.isEngaged(u)) out.push('normal');
    if (this.canOverrun(u)) out.push('overrun');
    return out;
  }

  /**
   * Distance from a unit to a terrain objective, measured to the AREA.
   * 14.02 defines "within range of a terrain objective" as being *within that
   * terrain area*, so distance to one is distance to the area, not to the
   * marker at its centre. Measuring to the centre made objective consolidation
   * unreachable on any area wider than 6": a unit standing just outside such an
   * area is already more than 3" from the middle of it.
   */
  gapToArea(u, a) {
    const poly = this.areaPoly(a);
    if (pointInPoly(u, poly)) return 0;
    const near = clampToPoly(u, poly);
    return near ? this.gapToPoint(u, near) : Infinity;
  }

  /** 12.08 — the mode is forced; the first that applies is the one you use. */
  consolidateMode(u) {
    if (this.isEngaged(u)) return 'ongoing';
    const near = this.units.filter(t => t.owner !== u.owner && !t.dead && t.deployed &&
                                        this.canReach(u, t) &&
                                        this.gap(u, t) <= this.pileMax(u, Game.CONSOLIDATE_MAX));
    if (near.length) return 'engaging';
    const obj = this.objectives.filter(o => !o.razed &&
                                            this.gapToArea(u, o.area) <= this.pileMax(u, Game.CONSOLIDATE_MAX));
    if (obj.length) return 'objective';
    return null;
  }

  canConsolidate(u) {
    if (this.phase !== 'fight' || u.dead || !u.deployed || u.consolidated) return false;
    // 12.08 ELIGIBLE IF: it was eligible to FIGHT this phase. A unit dragged in
    // by an engaging consolidation qualifies too, and having fought proves it.
    if (!u.eligibleToFightThisPhase && !u.fought) return false;
    return this.consolidateMode(u) !== null;
  }

  /* =====================================================================
     M7 — RESERVES, INGRESS, SCOUT AND SURGE MOVES, PLUNGING FIRE
     (20.01-20.04, 21.02, 22.05, 24.09, 24.20, 24.31-24.32)
     ---------------------------------------------------------------------
     These are the ways a unit reaches the battlefield other than by being
     deployed on it, plus the two attack rules that depend on height. Real
     lists lean on them heavily -- Scout moves and Deep Strike in particular
     are the reason a list looks the way it does -- and none of it existed.
     ===================================================================== */
  static INGRESS_EDGE = 6;      // 20.04 set-up distance from a battlefield edge
  static RESERVE_SAFE = 8;      // 20.04 / 24.09 — more than 8" from all enemies
  static SCOUT_SAFE = 8;        // 24.32 after a scout move
  static INFILTRATE_SAFE = 8;   // 24.20 — from the enemy zone AND all enemy units
  static ENGAGEMENT_RANGE = ENGAGEMENT_RANGE;   // 03.04, exposed for the renderer
  static VERTICAL_RANGE = VERTICAL_RANGE;       // 03.03 / 03.04 / A.13
  static STEP_OVER = STEP_OVER;                 // 13.06
  static FIRST_FLOOR = FIRST_FLOOR;             // 13.11 / 22.05

  /* ---------------- height (13.06, 13.11, 22.05) ----------------
     See the constants block at the top of the file for what is sourced here
     and what is convention. */

  /** How tall a feature stands — the WALL. What blocks sight and must be climbed. */
  static featureHeight(f) {
    if (!f) return 0;
    if (typeof f.height === 'number') return f.height;      // a card that states one
    return f.cat === 'dense' ? WALL_HEIGHT
         : f.cat === 'light' ? STEP_OVER
         : 0;
  }

  /**
   * The DECK — the surface a model stands on, which is not the top of the wall.
   * A dense feature is a ruin with its upper floor at 3"; a barricade has no
   * deck at all. Returns 0 for anything a model cannot stand on.
   */
  static featureDeck(f) {
    if (!f || f.cat !== 'dense') return 0;
    if (typeof f.deck === 'number') return f.deck;
    // never above its own wall, for a piece that states a low custom height
    return Math.min(FIRST_FLOOR, Game.featureHeight(f));
  }

  /**
   * The height of the surface a model at (x,y) would stand on.
   *
   * Only DENSE features are stood upon. A light feature is a barricade at
   * STEP_OVER or less, which 13.06 says every model crosses horizontally --
   * standing on top of one is not a thing the rules describe, and treating it
   * as a platform would hand every unit behind a barricade the 22.05 plunging
   * fire bonus, which is emphatically not the intent.
   *
   * Where features overlap, the tallest wins: that is the surface a model
   * ascending from the ground would come to rest on.
   */
  deckAt(x, y) {
    /* THE DECK BELONGS TO THE RUIN, NOT TO A WALL PANEL, and the 3D preview is
       what made that obvious. A dense FEATURE is one wall -- 0.4" x 4.9" is a
       typical one -- so asking each feature for a standing surface put models
       balanced along the line of a wall instead of on the floor it encloses.
       13.06's "end its move on the top surface of this terrain feature" is the
       ruin's upper storey, which spans the footprint.

       The engine already draws that distinction: an AREA is the baseplate (the
       ruin), its FEATURES are the walls and obstacles standing on it. So a ruin
       is an area carrying at least one dense feature -- hasDense(), which 13.09
       and 13.10 already use -- and its deck covers the whole plate. */
    for (const a of this.areas)
      for (const deck of this.decksOf(a))
        if (pointInPoly({ x, y }, deck)) return FIRST_FLOOR;
    return 0;
  }

  /**
   * The upper storey of a ruin, as a polygon — or null where there is none.
   *
   * Two things this is NOT. It is not every dense area: a single-storey box, a
   * long wall and a barricade have no floor above them, so a footprint has to be
   * big enough to carry one. And it is not the footprint's own outline: an
   * L-shaped plate handed its own shape as a deck gives a walkway a base cannot
   * stand on, while the CONVEX HULL spans the corner, which is the triangular
   * deck an L-ruin is really built with.
   *
   * Cached on the area: this is asked per move and the answer never changes.
   */
  decksOf(a) {
    if (a._decks !== undefined) return a._decks;
    /* ONE DECK PER GROUP OF WALLS, not one per plate. A large footprint usually
       carries TWO separate L-shaped wall groups, and each has its own upper
       storey -- hulling every wall on the plate together merged them into a
       single deck spanning ground the ruin does not actually cover.

       So the walls are clustered first: two walls belong to the same group when
       their outlines come within WALL_JOIN of each other, which is true of the
       legs of an L (they meet) and false of two groups standing apart on the
       same plate. Each group's deck is then its own wall outline, closed by a
       straight line between the free ends -- the hull of that group's corners.

       The plate is not consulted at all. It is the ground floor's extent; the
       walls carry the storey above and state its shape. */
    const walls = (a.features || []).filter(f => f.cat === 'dense');
    const group = walls.map((_, i) => i);
    const find = i => (group[i] === i ? i : (group[i] = find(group[i])));
    for (let i = 0; i < walls.length; i++)
      for (let j = i + 1; j < walls.length; j++)
        if (rectGap(walls[i], walls[j]) <= WALL_JOIN) group[find(i)] = find(j);

    const byRoot = new Map();
    walls.forEach((w, i) => {
      const r = find(i);
      if (!byRoot.has(r)) byRoot.set(r, []);
      byRoot.get(r).push(w);
    });

    const out = [];
    for (const set of byRoot.values()) {
      const pts = [];
      for (const w of set) for (const p of rectPoly(w)) pts.push(p);
      const hull = hullOf(pts);
      if (hull.length > 2 && polyArea(hull) >= DECK_MIN_AREA)
        out.push(insetPoly(hull, DECK_INSET));
    }
    try { Object.defineProperty(a, '_decks', { value: out, enumerable: false, writable: true }); }
    catch (e) { a._decks = out; }
    return out;
  }

  /**
   * 13.06 — may this unit climb? INFANTRY, BEASTS and SWARM "can move vertically
   * through dense terrain features"; everyone else must go around. A VEHICLE may
   * ascend and descend but explicitly may NOT end its move on top, so it can
   * never take a deck.
   */
  canClimb(u) {
    const kw = u.def.kw || [];
    return kw.includes('INFANTRY') || kw.includes('BEASTS') || kw.includes('SWARM');
  }

  /** The vertical distance between two units, in inches. */
  gapV(a, b) { return Math.abs((a.z || 0) - (b.z || 0)); }

  /**
   * 03.04 — engagement is 2" HORIZONTALLY and 5" VERTICALLY, and both apply.
   * Kept as one predicate so no caller can check the horizontal half alone,
   * which is what every caller did while there was no z to read.
   */
  withinEngagement(a, b) {
    return this.gap(a, b) <= ENGAGEMENT_RANGE && this.gapV(a, b) <= VERTICAL_RANGE;
  }

  /* The Rules Appendix glossary >Modifying Dice Rolls: "Hit rolls and wound rolls
     can never be modified by more than -1 or +1." That entry is APP-ONLY -- the
     printed book cross-references it from 01.07, 05.02, 05.03 and 09.07 but page
     86 says the material is "CONTINUED IN THE APP", so it is in none of the 144
     extracted sections and none of the 30 PDFs in data/pdf/. It is the one rule
     here sourced from outside the local corpus; see the two-bucket note in the
     hit sequence. It caps ROLLS, not the BS/WS characteristic. */
  static MOD_CAP = 1;

  /* ---- footprint DERIVATION (F1a) ----
     How big a footprint is, as opposed to what it answers. Kept apart from the
     query primitives because F1b changes both, but for different reasons: the
     queries change shape, these change what "size" even means (a radius becomes
     a width and a depth chosen by the formation). */

  /**
   * FORMATIONS (F2). Frontage x depth for a unit of `models` models whose
   * circular footprint had radius `r`.
   *
   * Every formation holds the SAME AREA as that circle. That is the whole
   * design: a line is not "better", it is the same models arranged differently,
   * so a wider frontage is paid for with a shallower depth and the consequences
   * fall out of geometry the engine already measures. Nothing here grants a
   * bonus to anything.
   *
   * huddle is the square of equal area (hw = hh = r*sqrt(pi)/2), and the others
   * stretch that square by a fixed aspect ratio, area preserved: scaling one
   * axis by k and the other by 1/k leaves hw*hh alone.
   */
  static HUDDLE_K = Math.sqrt(Math.PI) / 2;      // 0.8862...
  static FORMATIONS = {
    huddle: { aspect: 1,  label: 'Huddle' },     // today's blob
    line:   { aspect: 4,  label: 'Line'   },     // wide, shallow: guns to bear, straddles two objectives
    column: { aspect: 0.35, label: 'Column' },   // narrow, deep: threads terrain
    screen: { aspect: 8,  label: 'Screen' },     // very wide, very shallow: denies a corridor
    wedge:  { aspect: 1.6, label: 'Wedge'  },    // modest frontage, charge posture
  };

  /** Half-width and half-depth for a formation, preserving the circle's area. */
  static fpShape(formation, radius, models) {
    const k = Math.sqrt((Game.FORMATIONS[formation] || Game.FORMATIONS.huddle).aspect);
    const s = radius * Game.HUDDLE_K;
    return { hw: s * k, hh: s / k };
  }

  /** The footprint size for `models` models on `rBase`-inch bases. */
  static fpDerive(rBase, models) { return Math.max(0.7, rBase * Math.sqrt(models) * 1.25); }

  /** 19.01 — a host absorbing an attached leader grows to hold both. */
  static fpAbsorb(host, leader) {
    host.radius = Math.max(host.radius, Math.hypot(host.radius, leader.radius * 0.5));
    host._fpR = null;      // radius moved: let fpSync rebuild the half-extents
  }
  static PLUNGING_RANGE = 12;   // 22.05 TOWERING clause

  /** Text of every ability on a unit, for the keyword-ish lookups below. */
  abilityText(u) { return (u.def.abilities || []).map(a => a.n + ' ' + (a.d || '')).join(' | '); }

  /**
   * Does this unit UNCONDITIONALLY have an ability, by its rules text?
   *
   * Matching the whole blob of text is not good enough, and getting this wrong
   * is expensive. Datasheets routinely grant abilities under a condition the
   * engine cannot evaluate — "While this model is leading a Striking Scorpions
   * unit, it has the Infiltrators, Scouts 7" and Stealth abilities" — and a
   * naive search reads that as the model simply having Scouts. On the first
   * pass that handed **816 of 1,524** datasheets a free 9" pre-battle move.
   *
   * So the match is made per SENTENCE, and a sentence carrying a conditional is
   * skipped. A conditional grant is not modelled at all, which under-counts;
   * that is the safe direction to be wrong in.
   */
  abilityGrant(u, nameRe, phraseRe) {
    // Either half may be null: 13.06 asks only about the TEXT of an ability
    // (nothing is named "moves through terrain"), and 21.03 asks only about a
    // name, because a sentence mentioning flight is not a grant of FLY.
    for (const a of (u.def.abilities || [])) {
      // the ability IS the one we are looking for, by name
      if (nameRe && nameRe.test(String(a.n || '').trim())) return a;
      if (!phraseRe) continue;
      // ...or its text hands it over: "This unit has the Scouts 9" ability."
      for (const s of String(a.d || '').split(/(?<=[.;:\n])\s+/)) {
        if (!phraseRe.test(s)) continue;
        if (/\b(while|if|unless|instead|each time|can be|could)\b/i.test(s)) continue;
        return a;
      }
    }
    return null;
  }
  hasAbility(u, nameRe, phraseRe) { return !!this.abilityGrant(u, nameRe, phraseRe); }

  /**
   * 24.31 — "Scouts X"". Returns X, or 0.
   *
   * Matching loose substrings does not work in either direction. Searching the
   * whole ability blob for "Scouts" caught Crusade Battle Traits and gave 814
   * datasheets a free 9" move; searching for "Infiltrator" anywhere matches an
   * "Infiltrator Comms Array", which is a piece of wargear. So an ability
   * counts only if it IS the named ability, or if its text says a unit *has*
   * that ability — which is exactly how a datasheet grants one.
   */
  scoutDistance(u) {
    const a = this.abilityGrant(u, /^scouts?\s*\d+\s*"?$/i, /\bhas the scouts?\s*\d+\s*"?\s*abilit/i);
    if (!a) return 0;
    const m = /scouts?\s*(\d+)/i.exec(a.n + ' ' + (a.d || ''));
    return m ? +m[1] : 0;
  }
  canDeepStrike(u) {
    return this.hasAbility(u, /^deep\s*strike$/i, /\bha(?:s|ve) the deep\s*strike abilit/i);
  }
  canInfiltrate(u) {
    return this.hasAbility(u, /^infiltrators?$/i, /\bha(?:s|ve) the infiltrators? abilit/i);
  }


  /* =====================================================================
     18 — TRANSPORTS
     ---------------------------------------------------------------------
     A Rhino used to drive around empty while the squad that paid for it
     walked. 110 datasheets carry the TRANSPORT keyword and real lists lean
     on them: the transport IS the movement plan for half the armies in the
     corpus.

     An embarked unit is simply not on the battlefield -- `deployed` false,
     exactly as a unit in strategic reserves is -- so every question the
     engine asks through live() (targeting, objectives, visibility, fight
     eligibility) excludes it without a single extra check.

     What the datasheet says, and where. BSData publishes capacity as prose
     on an ability named "Transport": "This model has a transport capacity of
     12 ADEPTUS ASTARTES INFANTRY models. It cannot transport JUMP PACK,
     WULFEN, ... models". 108 of the 110 TRANSPORT datasheets parse (the two
     that do not are a Stompa and a Manta, whose abilities never state one).
     So the number, the keywords a passenger must have, and the keywords that
     bar it are all read from that one sentence.

     Deliberately not modelled: firing decks, and the parenthetical
     exceptions-to-exceptions some datasheets carry ("excluding TACTICUS
     CHARACTER models that began the battle attached to a non-TACTICUS
     unit"). The first does not exist in the core rules; the second is read
     as a plain exclusion, which is the strict direction.
     ===================================================================== */
  static EMBARK_RANGE = 3;        // 18.02 — every model within 3" of the transport
  static DISEMBARK_NEAR = 3;      // 18.04 — rapid and tactical
  static DISEMBARK_FAR = 6;       // 18.04 combat, 18.05 emergency

  /** Strip the markup BSData wraps emphasis in (^^**KEYWORD**^^). */
  static plainText(t) { return String(t || '').replace(/[\^*_]+/g, ' ').replace(/[ ]+/g, ' ').trim(); }

  /**
   * {cap, need, deny} for a TRANSPORT datasheet, or null. Cached on the def,
   * because this is read on every embark check and the answer never changes.
   */
  transportProfile(u) {
    const def = u.def || u;
    if (def._tp !== undefined) return def._tp;
    /* Keywords are matched as WORD SETS, not as strings. BSData writes the same
       restriction three ways -- "ADEPTUS ASTARTES INFANTRY", "^^**Asuryani
       Infantry**^^", "ORKS INFANTRY" -- and a unit carries its keywords
       separately ("INFANTRY", "ADEPTUS ASTARTES"), so neither case nor phrase
       order can be relied on. A passenger qualifies when every word of the
       requirement appears somewhere in its keywords. */
    const words = t => Game.plainText(t).toUpperCase().replace(/[^A-Z' ]+/g, ' ')
      .split(/\s+/).filter(w => w && !/^(MODELS?|AND|OR|THE|A|AN|OF|THAT|THIS|IT|CANNOT|TRANSPORT|EXCLUDING|WITHIN|OTHER)$/.test(w));
    let out = null;
    for (const a of (def.abilities || [])) {
      const txt = Game.plainText(a.d || a.text || '');
      const m = /transport capacity of\s+(\d+)\s*([^.]*)/i.exec(txt);
      if (!m) continue;
      const head = m[2].split(/[(]|excluding/i)[0];
      const denyText = (txt.match(/(?:cannot transport|excluding)([^.]*)/ig) || []).join(', ');
      const deny = denyText.split(/,| or /i).map(words).filter(w => w.length);
      out = { cap: +m[1], need: words(head), deny };
      break;
    }
    if (out && !out.need.length) out.need = ['INFANTRY'];
    try { Object.defineProperty(def, '_tp', { value: out, enumerable: false }); }
    catch (e) { def._tp = out; }
    return out;
  }

  isTransport(u) { return !!this.transportProfile(u); }

  /** Models currently aboard. Capacity is counted in MODELS, not units (18.01). */
  cargoModels(t) {
    return (t.cargo || []).reduce((s, u) => s + (u.dead ? 0 : u.models), 0);
  }
  capacityLeft(t) {
    const p = this.transportProfile(t);
    return p ? p.cap - this.cargoModels(t) : 0;
  }

  /** Every word of a unit's keywords, uppercased. */
  keywordWords(u) {
    return new Set((u.def.kw || []).join(' ').toUpperCase().split(/[^A-Z']+/).filter(Boolean));
  }

  /** ...and every word any of this player's datasheets publishes. Cached. */
  armyKeywordWords(p) {
    this._akw = this._akw || {};
    if (!this._akw[p]) {
      const out = new Set();
      for (const u of this.units) {
        if (u.owner !== p) continue;
        for (const w of this.keywordWords(u)) out.add(w);
      }
      this._akw[p] = out;
    }
    return this._akw[p];
  }

  /**
   * 18.01 — may this unit ride in this transport? Returns an error, or null.
   * Keywords are read at UNIT level, which is the approximation the engine
   * makes everywhere for keyword questions (see 24.13 in ENGINE_DELTA).
   */
  canCarry(t, u) {
    const p = this.transportProfile(t);
    if (!p) return 'that unit is not a TRANSPORT';
    if (t === u) return 'a transport cannot carry itself';
    if (t.owner !== u.owner) return 'that is not your transport';
    if (t.dead || u.dead) return 'destroyed';
    if (u.cargo && u.cargo.length) return 'a loaded transport cannot embark';
    /* 19.01 — an attached leader is not a unit any more, it is part of the
       bodyguard, so it cannot embark on its own. Without this Khârn rode in the
       Rhino while the Berzerkers he had joined walked, and the capacity check
       counted him as one model rather than the eleven of the merged unit. The
       host is the thing to embark; its `models` already includes the leader. */
    if (u.merged && u.attachedTo)
      return `${u.name} is attached to ${u.attachedTo.name} — embark that unit instead (19.01)`;
    const mine = this.keywordWords(u);
    /* A requirement can only be enforced if the DATA publishes the keyword it
       names. BSData's datasheet keyword lists carry the unit type and its
       sub-types -- INFANTRY, BATTLELINE, TERMINATOR, JUMP PACK -- but not the
       faction keywords, which live on the catalogue instead: an Emperor's
       Children squad reads INFANTRY/BATTLELINE/GRENADES/CHAOS and never
       HERETIC ASTARTES, though a Chaos Rhino asks for exactly that. Enforcing
       it anyway refused every passenger in the corpus: 70 transports across 32
       lists carried nobody at all.

       So a required word is checked only when SOMETHING in this army publishes
       it. That keeps every restriction the data can express (a Terminator squad
       is still refused a Rhino) and drops the ones it cannot, which is the
       permissive direction on faction and the strict one on everything else. */
    const published = this.armyKeywordWords(u.owner);
    for (const need of p.need) {
      if (!published.has(need)) continue;
      if (!mine.has(need)) return `it can only carry ${p.need.join(' ')} models`;
    }
    for (const bad of p.deny) {
      if (bad.length && bad.every(w => mine.has(w))) return `it cannot transport ${bad.join(' ')} models`;
    }
    if (u.models > this.capacityLeft(t)) {
      return `not enough room — ${this.capacityLeft(t)} of ${p.cap} models free, this unit is ${u.models}`;
    }
    return null;
  }

  /** Put `u` inside `t`, wherever it was. The shared half of every embark. */
  loadInto(t, u) {
    (t.cargo = t.cargo || []).push(u);
    u.embarkedIn = t;
    u.deployed = false;
    u.x = t.x; u.y = t.y;      // so a stray distance question answers sanely
  }

  /**
   * 18.01 — "Before the battle, in the Declare Battle Formations step, your
   * units can start embarked within any friendly TRANSPORT model that has
   * sufficient transport capacity remaining for the whole unit."
   */
  embarkAtStart(u, t) {
    if (this.phase !== 'deploy') return 'units start embarked before the battle';
    if (u.deployed) return 'this unit is already on the battlefield';
    if (u.inReserve) return 'this unit is in strategic reserves';
    if (u.embarkedIn) return 'this unit is already embarked';
    const err = this.canCarry(t, u);
    if (err) return err;
    this.loadInto(t, u);
    this.say('p' + u.owner, `<b>${u.name}</b> starts the battle embarked within <b>${t.name}</b> (18.01).`);
    if (this.allDeployed()) this.beginBattle();
    return null;
  }

  /**
   * 18.02 — embark after a normal, advance or fall-back move. The unit is
   * removed from the battlefield.
   */
  embark(u, t) {
    if (this.phase !== 'movement') return 'a unit embarks in the Movement phase';
    if (u.owner !== this.activePlayer) return 'not your unit';
    if (!u.deployed || u.dead) return 'this unit is not on the battlefield';
    if (u.embarkedIn) return 'this unit is already embarked';
    if (u.arrivedThisTurn) return 'a unit set up this turn cannot embark (18.02)';
    if (!t.deployed || t.dead) return 'that transport is not on the battlefield';
    const err = this.canCarry(t, u);
    if (err) return err;
    if (this.fpSepBetween(u, t) > Game.EMBARK_RANGE) {
      return `every model must be within ${Game.EMBARK_RANGE}" of the transport (18.02)`;
    }
    this.loadInto(t, u);
    u.embarkedThisPhase = true;
    this.say('p' + u.owner, `<b>${u.name}</b> embarks within <b>${t.name}</b> (18.02).`);
    return null;
  }

  /**
   * 18.04 — which disembark mode applies, or null when the unit may not
   * disembark at all. The modes are FORCED in order, they are not a choice:
   * the transport's own move this phase decides.
   */
  disembarkMode(u) {
    const t = u.embarkedIn;
    if (!t || !t.deployed || t.dead || u.dead) return null;
    if (this.phase !== 'movement' || u.owner !== this.activePlayer) return null;
    if (u.embarkedThisPhase) return null;                       // 18.04 ELIGIBLE IF
    if (t.moveMode === 'advance' || t.moveMode === 'fallback') return null;
    if (t.arrivedThisTurn || t.moveMode === 'normal') return 'rapid';
    if (!t.moveMode || t.moveMode === 'stationary') return 'tactical';
    return 'combat';
  }

  /** Where a disembarking unit may be set up (18.04 WHILE MOVING). */
  disembarkLegal(u, x, y, mode) {
    const t = u.embarkedIn;
    if (!t) return 'this unit is not embarked';
    const reach = mode === 'combat' ? Game.DISEMBARK_FAR : Game.DISEMBARK_NEAR;
    const fp = this.fpFrom(u, x, y);
    if (this.fpSepToPoint(fp, { x: t.x, y: t.y }) > reach) {
      return `must be set up wholly within ${reach}" of ${t.name}`;
    }
    /* 18.04 — a COMBAT disembark may end engaged, but only with an enemy the
       transport itself is engaged with. Every other mode obeys the ordinary
       set-up rules, which canStandAt already enforces. */
    if (mode === 'combat') {
      const theirs = this.engagedWith(t);
      for (const e of this.units) {
        if (e.owner === u.owner || e.dead || !e.deployed) continue;
        if (this.fpSepBetween(fp, e) < ENGAGEMENT_RANGE && !theirs.includes(e)) {
          return `may only end engaged with what ${t.name} is engaged with`;
        }
      }
      return this.canStandAt(u, x, y, { allowEngage: true });
    }
    /* 18.04 Rapid — "if that TRANSPORT made an ingress move this turn, each
       model must follow the same rules that TRANSPORT had to follow while
       resolving that move", i.e. 20.04's own arrival restrictions. */
    if (mode === 'rapid' && t.arrivedThisTurn) {
      for (const e of this.units) {
        if (e.owner === u.owner || e.dead || !e.deployed) continue;
        if (this.fpSepBetween(fp, e) <= Game.RESERVE_SAFE) {
          return `arriving with ${t.name} it must be set up more than ${Game.RESERVE_SAFE}" from every enemy unit`;
        }
      }
    }
    return this.canStandAt(u, x, y);
  }

  /** 18.03/18.04 — get out. */
  disembark(u, x, y) {
    const mode = this.disembarkMode(u);
    if (!mode) return 'this unit cannot disembark now';
    const t = u.embarkedIn;
    const err = this.disembarkLegal(u, x, y, mode);
    if (err) return err;

    // BEFORE MOVING — a combat disembark is a scramble out of a moving hull
    if (mode === 'combat') this.hazardRolls(u);
    if (u.dead) { this.unload(t, u); return null; }

    this.unload(t, u);
    u.x = x; u.y = y; u.deployed = true;
    u.disembarkedThisTurn = mode;
    // AFTER MOVING (18.04)
    if (mode === 'tactical') {
      u.moveMode = null;                    // "select your unit to make a normal or advance move"
    } else {
      u.moveMode = 'stationary';
      u.movedDist = 0;
      u.noChargeThisTurn = true;
      if (mode === 'combat') u.battleShocked = true;
    }
    const label = { rapid: 'Rapid', tactical: 'Tactical', combat: 'Combat' }[mode];
    this.say('p' + u.owner, `<b>${u.name}</b> makes a ${label} Disembark from <b>${t.name}</b> (18.04)`
      + (mode === 'tactical' ? ' — it may still move.' : mode === 'combat' ? ' — battle-shocked, and it cannot charge.' : ' — it cannot charge this turn.'));
    return null;
  }

  unload(t, u) {
    if (t) t.cargo = (t.cargo || []).filter(c => c !== u);
    u.embarkedIn = null;
    u.embarkedThisPhase = false;
  }

  /**
   * 18.05 — the transport is destroyed and everyone aboard bails out under
   * fire: a hazard roll each, set up within 6" and as close as possible, and
   * anything that cannot be placed is destroyed.
   */
  emergencyDisembark(t) {
    for (const u of (t.cargo || []).slice()) {
      this.unload(t, u);
      if (u.dead) continue;
      this.say('p' + u.owner, `<b>${u.name}</b> makes an emergency disembark from the wreck of <b>${t.name}</b> (18.05).`);
      this.hazardRolls(u);
      if (u.dead) continue;
      const spot = this.nearestOpenSpot(u, t.x, t.y, Game.DISEMBARK_FAR);
      if (!spot) {
        u.dead = true;
        this.say('p' + u.owner, `<b>${u.name}</b> cannot be set up and is destroyed (18.05).`);
        continue;
      }
      u.x = spot.x; u.y = spot.y; u.deployed = true;
      u.battleShocked = true;                 // AFTER MOVING
      u.noChargeThisTurn = true;
      u.moveMode = u.moveMode || 'stationary';
    }
    t.cargo = [];
  }

  /** The closest legal spot to (cx,cy) within `reach`, or null. */
  nearestOpenSpot(u, cx, cy, reach) {
    for (let r = 0.5; r <= reach + 1e-9; r += 0.5) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (!this.canStandAt(u, x, y)) return { x, y };
      }
    }
    return null;
  }

  /* ---------------- 20.01-20.03 strategic reserves ---------------- */

  /** 20.01 — reserves may not exceed half the army's points. */
  reserveCap() { return (this.pointsLimit || 2000) / 2; }
  reservePoints(p) {
    return this.units.filter(u => u.owner === p && u.inReserve && !u.merged)
                     .reduce((s, u) => s + (u.def.pts || 0), 0);
  }

  /**
   * Put a unit into strategic reserves before the battle. Returns an error
   * string, or null. FORTIFICATIONS may not go into reserve (20.01).
   */
  setReserve(u, on) {
    if (this.phase !== 'deploy') return 'reserves are declared before the battle';
    // 23.01 — an AIRCRAFT cannot be taken back out of reserves
    if (!on && this.isAircraft(u)) return 'an AIRCRAFT must start in strategic reserves (23.01)';
    if (!on) { u.inReserve = false; return null; }
    if (u.deployed) return 'this unit is already on the battlefield';
    if (u.def.kw.includes('FORTIFICATION')) return 'a FORTIFICATION cannot go into reserves';
    const would = this.reservePoints(u.owner) + (u.def.pts || 0);
    if (would > this.reserveCap()) {
      return `reserves may not exceed ${this.reserveCap()} pts (this would make ${would})`;
    }
    u.inReserve = true; u.deployed = false;
    return null;
  }

  /** 20.01 — everyone aboard a reserved TRANSPORT is in reserve with it. */
  reservedCargo(u) { return (u.cargo || []).filter(c => !c.dead); }

  /* ---------------- 20.04 ingress ---------------- */

  /** 20.03 — reserves arrive from the second battle round onwards. */
  canIngress(u) {
    return !!u.inReserve && !u.dead && !u.merged && this.round >= 2 && !this.gameOver;
  }

  /**
   * 20.04 — is this a legal arrival point for the unit? Returns an error or null.
   * DEEP STRIKE (24.09) lifts the battlefield-edge requirement entirely.
   */
  ingressLegal(u, x, y) {
    const pt = Object.assign(this.fpFrom(u, x, y), { def: u.def, owner: u.owner });
    if (!this.fpOnBoard(u, x, y)) return 'off the battlefield';
    const deep = this.canDeepStrike(u);
    if (!deep) {
      // wholly within 6" of a battlefield edge — the whole footprint, not its centre
      const e = Game.INGRESS_EDGE;
      const b = this.fpBounds(pt);
      const nearEdge = (b.x1 <= e) || (b.y1 <= e) ||
                       (b.x0 >= this.w - e) || (b.y0 >= this.h - e);
      if (!nearEdge) return `must arrive wholly within ${e}" of a battlefield edge`;
    }
    // more than 8" horizontally from ALL enemy units
    for (const t of this.units) {
      if (t.owner === u.owner || t.dead || !t.deployed) continue;
      if (this.fpSepBetween(pt, t) <= Game.RESERVE_SAFE) {
        return `must arrive more than ${Game.RESERVE_SAFE}" from every enemy unit`;
      }
    }
    // 20.04 — before the third battle round, nothing may arrive in the enemy zone
    if (this.round < 3 && this.inZone(x, y, 1 - u.owner)) {
      return "cannot arrive in your opponent's deployment zone before the third battle round";
    }
    return this.canStandAt(pt, x, y);
  }

  /** 20.04 — bring a reserves unit on. */
  ingress(u, x, y) {
    if (!this.canIngress(u)) return 'this unit cannot make an ingress move';
    const err = this.ingressLegal(u, x, y);
    if (err) return err;
    u.x = x; u.y = y;
    u.deployed = true; u.inReserve = false;
    u.everIngressed = true;            // 20.04 — the exception to the round-3 cull
    u.arrivedThisTurn = true;          // 20.04 — no other move until the Charge phase
    u.arrivedTurnNo = this.turnNo || 0;
    u.moveMode = 'stationary'; u.movedDist = 0;
    this.say('p' + u.owner, `<b>${u.name}</b> arrives from reserves${this.canDeepStrike(u) ? ' by Deep Strike' : ''}.`);
    return null;
  }

  /**
   * 20.04 — at the end of the third battle round, reserves that never arrived
   * are destroyed. Called from endTurn as the round rolls over.
   */
  cullReserves() {
    for (const u of this.units) {
      if (!u.inReserve || u.dead) continue;
      // 20.04 — a unit that HAS made an ingress move survives; that is how an
      // AIRCRAFT, which returns to reserves at the end of every opposing turn
      // (23.02), is not destroyed for being up there when the round rolls over
      if (u.everIngressed) continue;
      u.inReserve = false; u.dead = true;
      this.say('sys', `<b>${u.name}</b> never arrived and is destroyed (20.04).`);
      // anyone still aboard never arrived either
      for (const c of (u.cargo || [])) {
        if (c.dead) continue;
        c.dead = true; c.embarkedIn = null;
        this.say('sys', `<b>${c.name}</b> was aboard and is destroyed with it (20.04).`);
      }
      u.cargo = [];
    }
  }

  /* ---------------- 24.31-24.32 scout moves ---------------- */

  canScout(u) {
    if (u.dead || u.merged || !u.deployed || u.scouted) return false;
    if (!this.scoutDistance(u)) return false;
    // 24.32 ELIGIBLE IF the unit is wholly within its own deployment zone
    return this.whollyInZone(u, u.owner);
  }

  /** Is every part of the unit's footprint inside this deployment zone? */
  whollyInZone(u, p) {
    const poly = this.zones[p];
    if (!pointInPoly(u, poly)) return false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
      if (this.fpSepToSegment(u, poly[i], poly[j]) < 0) return false;
    return true;
  }

  /** 24.32 — a scout move must end more than 8" from every enemy unit. */
  scoutMove(u, x, y) {
    if (!this.canScout(u)) return 'this unit cannot make a scout move';
    const max = this.scoutDistance(u);
    if (dist(u, { x, y }) > max + 0.001) return `too far — a scout move is ${max}"`;
    const err = this.canStandAt(u, x, y);
    if (err) return err;
    if (this.pathCrossesDense(u, u.x, u.y, x, y))
      return 'dense terrain is in the way — this unit must move around it';
    for (const t of this.units) {
      if (t.owner === u.owner || t.dead || !t.deployed) continue;
      if (this.fpSepBetween(this.fpFrom(u, x, y), t) <= Game.SCOUT_SAFE) {
        return `a scout move must end more than ${Game.SCOUT_SAFE}" from every enemy unit`;
      }
    }
    u.x = x; u.y = y; u.scouted = true;
    this.say('p' + u.owner, `<b>${u.name}</b> makes a ${max}" Scout move.`);
    return null;
  }

  /**
   * The Resolve Pre-battle Abilities step. Every eligible unit advances toward
   * the nearest objective it can legally reach.
   *
   * The direction is chosen for the player rather than offered, which is a UI
   * gap rather than a rules one — but running it beats not applying the rule at
   * all, and "forward, onto the nearest objective" is what a scout move is for.
   */
  resolveScoutMoves() {
    // the player with the first turn resolves theirs first; it was always seat 0
    const first = this.firstPlayer === 1 ? 1 : 0;
    for (const p of [first, 1 - first]) {
      for (const u of this.units) {
        if (u.owner !== p || !this.canScout(u)) continue;
        /* A driver may choose where a unit scouts to (js/ai.js does, under `deploy`):
           `false` is "stay where it is", a point is tried, and anything else -- no chooser, no
           answer, or a point the rules refuse -- falls through to the default below. */
        /* Where a unit scouts to is a decision, made inside the last deployment: it is written
           to the answer log so it rides on that action of a recording, and read back from the
           feed on a replay, like an army's own answers (js/armyrules.js `ask`). */
        let c;
        const feed = this.answerFeed;
        if (feed && feed.length && feed[0] && feed[0].scout === u.uid) c = feed.shift().to;
        else if (typeof this.scoutChooser === 'function') c = this.scoutChooser(u);
        if (this.answerLog) this.answerLog.push({ scout: u.uid, to: c === false ? false : (c && c.x != null ? { x: c.x, y: c.y } : null) });
        if (c === false) continue;
        if (c && !this.scoutMove(u, c.x, c.y)) continue;
        const max = this.scoutDistance(u);
        const o = this.objectives.slice()
          .sort((a, b) => this.gapToArea(u, a.area) - this.gapToArea(u, b.area))[0];
        if (!o) continue;
        const dx = o.x - u.x, dy = o.y - u.y, len = Math.hypot(dx, dy) || 1;
        // try the full distance, then back off until something is legal
        for (let k = 10; k >= 1; k--) {
          const f = max * (k / 10);
          if (!this.scoutMove(u, u.x + dx / len * f, u.y + dy / len * f)) break;
        }
      }
    }
  }

  /* ---------------- 21.02 surge move ---------------- */

  /**
   * What grants this unit a surge move, and how far. Returns {plus, name} or null.
   *
   * 21.02 says a surge move is "granted by another rule, which also states the
   * distance", and the comment here used to say nothing in the data triggered
   * one -- so surgeMove sat with no caller outside its own test, the fourth
   * rule in this project to be implemented, tested and dead.
   *
   * The data does trigger it. 15 datasheets carry the ability, and they all
   * word it the same way: "In your opponent's Shooting phase, when an enemy
   * unit has shot, if a model in this unit was destroyed as a result of those
   * attacks, this unit can make a surge move of up to D6" (some say D6+2).
   * Khorne Berzerkers call theirs Blood Surge, Eightbound Brazen Fury, Crusader
   * Squads Righteous Zeal; the trigger and the shape are identical.
   *
   * abilityGrant is deliberately NOT used here. It skips a sentence carrying a
   * conditional, and every one of these sentences is a conditional -- the "if a
   * model was destroyed" IS the trigger rather than a condition on having the
   * ability at all. So the match is made on the phrase that names the move.
   */
  surgeGrant(u) {
    for (const a of (u.def.abilities || [])) {
      const t = String(a.d || '');
      if (!/surge move|blood surge move/i.test(t)) continue;
      if (!/shooting phase/i.test(t)) continue;              // a different rule's surge
      const m = /surge[^.]{0,40}?of up to D6\s*\+\s*(\d)/i.exec(t) || /D6\s*\+\s*(\d)/.exec(t);
      return { plus: m ? +m[1] : 0, name: a.n || 'surge move',
               onWound: /lost (?:a|one or more) wounds?/i.test(t) };
    }
    return null;
  }

  /**
   * 21.02 — a surge move is granted by another rule, which also states the
   * distance.
   */
  surgeMove(u, maxDist) {
    if (u.dead || !u.deployed) return 'not on the battlefield';
    if (u.battleShocked) return 'a battle-shocked unit cannot surge';
    if (this.isEngaged(u)) return 'an engaged unit cannot surge';
    if (u.moveMode) return 'this unit has already moved this phase';
    const foes = this.units.filter(t => t.owner !== u.owner && !t.dead && t.deployed);
    if (!foes.length) return 'no enemy to surge toward';
    // BEFORE MOVING — the surge target is the CLOSEST enemy unit, not a choice
    const tgt = foes.slice().sort((a, b) => this.gap(u, a) - this.gap(u, b))[0];
    const moved = this.moveToward(u, tgt, maxDist, null);
    u.moveMode = 'surge'; u.movedDist = moved;
    /* AFTER MOVING — it may not end engaged with anything that was not the
       surge target. With one circle per unit that is a position test. */
    const wrong = this.engagedWith(u).filter(e => e !== tgt);
    if (wrong.length) {
      this.say('p' + u.owner, `<b>${u.name}</b> surges ${moved.toFixed(1)}" but is held short of ${tgt.name}.`);
    } else {
      this.say('p' + u.owner, `<b>${u.name}</b> surges ${moved.toFixed(1)}" toward <b>${tgt.name}</b>.`);
    }
    return null;
  }

  /** 12.06 — an overrun fight grants ONE ADDITIONAL pile-in before it attacks. */
  overrunPileIn(u) {
    if (this.phase !== 'fight' || u.dead || !u.deployed) return 'not in the Fight phase';
    if (!this.canOverrun(u)) return 'this unit is not making an overrun fight';
    if (!this.pileInTargets(u).length) return 'nothing within 5" to pile in toward';
    return this.pileInMove(u);
  }

  /** 12.08 — up to 3", in whichever mode the rules force on this unit. */
  consolidate(u) {
    if (!this.canConsolidate(u)) return 'this unit cannot consolidate';
    const mode = this.consolidateMode(u);
    u.consolidated = true;
    if (mode === 'objective') {
      const o = this.objectives.filter(x => !x.razed)
        .sort((a, b) => this.gapToArea(u, a.area) - this.gapToArea(u, b.area))[0];
      // 12.08 — end within range of it if possible, or closer to it if not, so
      // close all the way rather than stopping at engagement range
      const moved = this.moveToward(u, { x: o.x, y: o.y, radius: 0 }, this.pileMax(u, Game.CONSOLIDATE_MAX), null, 0);
      if (moved > 0.01) this.say('p' + u.owner, `<b>${u.name}</b> consolidates ${moved.toFixed(1)}" onto an objective.`);
      return null;
    }
    const started = mode === 'ongoing' ? this.engagedWith(u) : null;
    const pool = mode === 'ongoing' ? this.engagedWith(u)
      : this.units.filter(t => t.owner !== u.owner && !t.dead && t.deployed &&
                               this.gap(u, t) <= this.pileMax(u, Game.CONSOLIDATE_MAX));
    const tgt = pool.slice().sort((a, b) => this.gap(u, a) - this.gap(u, b))[0];
    if (!tgt) return null;
    const moved = this.moveToward(u, tgt, this.pileMax(u, Game.CONSOLIDATE_MAX), started);
    if (moved > 0.01) {
      this.say('p' + u.owner, `<b>${u.name}</b> consolidates ${moved.toFixed(1)}" toward <b>${tgt.name}</b>.`);
    }
    /* 12.08 Engaging Consolidation — an enemy dragged into combat that has not
       fought yet becomes eligible and must be given its swing. Marking it as
       engaged-at-start is what makes canFight say yes, and the fight driver
       loops until nobody is left, so it gets picked up naturally. */
    if (mode === 'engaging') {
      for (const e of this.engagedWith(u)) {
        if (e.fought) continue;
        e.engagedAtFightStart = true;
        e.eligibleToFightThisPhase = true;
        this.say('p' + e.owner, `<b>${e.name}</b> is dragged into the fight and may strike back (12.08).`);
      }
    }
    return null;
  }
  pendingFighters() { return this.units.filter(u => this.canFightNow(u)); }

  /* ================= THE ATTACK SEQUENCE ================= */

  /* =====================================================================
     FX — DATASHEET ABILITIES READ OFF THEIR WORDING
     ---------------------------------------------------------------------
     The attack sequence below used to know a handful of datasheet abilities
     by one phrasing each ("add 1 to its Strength"). 11th edition datasheets
     are terse and regular instead -- "this unit's melee attacks have +1 S",
     "ranged attacks that target this unit have -1 D" -- so the abilities that
     only move dice can be READ rather than hand-wired one datasheet at a time.

     readFx(def) turns each ability into zero or more effects:

        who    'att' (the unit attacking) or 'def' (the unit being attacked)
        phase  'M', 'R' or null for both
        aura   { r, kw, notBig } when it reaches friendly units within r"
        cond   charged / leading / tgtKw / tgtNotKw / tGtT / sGtT / closest /
               damaged / half / equip / charWeapon / notEpic
        eff    hit, wound, ap, dmg, str, att, rrHit, rrWound, rrDmg, grant[]
        choice true when the text asks the player to decide or is once per
               battle: it is reported, and NOT applied, because a policy has
               to choose when.

     Nothing here is applied silently and nothing is dropped silently:
     fxReport(def) lists every ability as modelled / decision / unread / other,
     and tools/fx_report.js prints that per army. "unread" means the text talks
     about dice and no pattern matched -- that list is the work queue.

     A datasheet may also carry `fx` directly (already in this shape). That is
     how a detachment rule reaches every unit it names without pretending to
     be a datasheet ability.
     ===================================================================== */
  static FX_DICE = /hit roll|wound roll|\bap\b|armour penetration|damage|attacks characteristic|re-roll|\[(?:sustained|lethal|devastating|lance|ignores cover|assault)|invulnerable|[+-]\d ?(?:s|d|a)\b|strength/;
  static FX_CHOICE = /once per (?:battle|turn)|you can select one of the following|you can use this ability|select one (?:visible )?(?:enemy|friendly)|at the start of the first battle round|while a model is affected by this ability/;

  static readAbility(a) {
    const raw = String((a && a.d) || '');
    const t = raw.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u2010\u2011]/g, '-').replace(/\s+/g, ' ').replace(/ ([.,:;)])/g, '$1').replace(/\( /g, '(').trim();
    const name = String((a && a.n) || '');
    if (!t) return { fx: [], status: 'other' };
    const f = { src: name, who: 'att', phase: null, aura: null, kwReq: null, cond: {}, eff: {}, weapon: null,
                choice: Game.FX_CHOICE.test(t) || /once per/i.test(name) };
    let m;
    // ---- what the whole ability is about: who it helps, how far it reaches, which phase
    if (/attacks that target (?:this|your) unit|attack is made against this unit/.test(t)) f.who = 'def';
    if ((m = /while a friendly ([a-z' -]+?) unit is within (\d+)" of this (?:unit|model)/.exec(t))) f.aura = { r: +m[2], kw: m[1].toUpperCase(), notBig: false };
    else if ((m = /friendly ([a-z' -]+?) units (\(excluding [^)]*\) )?within (\d+)" of this (?:unit|model)/.exec(t))) f.aura = { r: +m[3], kw: m[1].toUpperCase(), notBig: !!m[2] };
    const melee = /melee attack|melee weapons|fight phase/.test(t), ranged = /ranged attack|ranged weapons|shooting phase/.test(t);
    if (melee && !ranged) f.phase = 'M'; else if (ranged && !melee) f.phase = 'R';
    const always = {};
    if ((m = /while an? ([a-z' -]+?) model is leading this unit/.exec(t))) always.ledBy = m[1].toUpperCase();
    if ((m = /if this model is equipped with an? (.+?) and an? (.+?),/.exec(t))) always.equip = [m[1], m[2]];
    const unsupported = /within range of one or more objective markers/.test(t);

    const condOf = s => {
      const c = {};
      let k;
      if (/made a charge move this turn|makes a charge move/.test(s)) c.charged = true;
      if (/while this model is leading a unit/.test(s)) c.leading = true;
      if (/targets? an? (?:monster|vehicle)\s*(?:or|\/)\s*(?:monster|vehicle)/.test(s)) c.tgtKw = ['MONSTER', 'VEHICLE'];
      if (/targets? a unit \(excluding monsters? and vehicles?\s*\)/.test(s)) c.tgtNotKw = ['MONSTER', 'VEHICLE'];
      if (/with a t greater than this unit's t/.test(s)) c.tGtT = true;
      if (/with a s greater than this unit's t/.test(s)) c.sGtT = true;
      if ((k = /targets the closest eligible target(?: within (\d+)")?/.exec(s))) c.closest = k[1] ? +k[1] : 999;
      if (/targets? a unit[^.]*that is below half-strength/.test(s)) c.tgtHalf = true;
      else if (/below half-strength/.test(s)) c.half = true; else if (/below starting strength/.test(s)) c.damaged = true;
      return c;
    };
    const effOf = s => {
      const e = {}, n = x => +x;
      let k;
      if ((k = /\+(\d) to hit rolls|add (\d) to the hit roll/.exec(s))) e.hit = n(k[1] || k[2]);
      if ((k = /-(\d) to hit rolls|subtract (\d) from the hit roll/.exec(s))) e.hit = -n(k[1] || k[2]);
      if ((k = /\+(\d) to wound rolls|add (\d) to the wound roll/.exec(s))) e.wound = n(k[1] || k[2]);
      if ((k = /-(\d) to wound rolls|subtract (\d) from the wound roll/.exec(s))) e.wound = -n(k[1] || k[2]);
      if ((k = /\+(\d) s\b/.exec(s))) e.str = n(k[1]);
      if ((k = /\+(\d) ap\b|improve the armour penetration characteristic of that attack by (\d)/.exec(s))) e.ap = n(k[1] || k[2]);
      if ((k = /improve the damage characteristic of that attack by (\d)|\+(\d) d\b/.exec(s))) e.dmg = n(k[1] || k[2]);
      if ((k = /-(\d) d\b/.exec(s))) e.dmg = -n(k[1]);
      if (/re-roll a hit roll of 1|re-roll hit rolls of 1/.test(s)) e.rrHit = 1; else if (/re-roll the hit roll/.test(s)) e.rrHit = 'all';
      if (/re-roll a wound roll of 1|re-roll wound rolls of 1/.test(s)) e.rrWound = 1;
      if (/re-roll damage rolls/.test(s)) e.rrDmg = true;
      const grants = [];
      s.replace(/\[([a-z -]+?)( \d)?\]/g, (_, g, v) => { grants.push(g.replace(/\b\w/g, c => c.toUpperCase()).replace('Twin-Linked', 'Twin-linked') + (v || '')); return ''; });
      if (grants.length) e.grant = grants;
      if ((k = /(?:improve|add) (?:the attacks characteristic of melee weapons equipped by (?:the bearer|this model) by (\d)|(\d) to the attacks characteristic of melee weapons equipped by this model)/.exec(s))) e.att = n(k[1] || k[2]);
      else if ((k = /melee attacks have \+(\d) a\b/.exec(s))) e.att = n(k[1]);
      return e;
    };

    const out = [];
    // bonuses to Attacks that name a weapon or a profile read off the whole text
    const perProfile = [...t.matchAll(/add (\d) to the attacks characteristic of this model's (.+?) profile/g)];
    if (perProfile.length) {
      const c = Object.assign({}, always, condOf(t));
      for (const p of perProfile) out.push(Object.assign({}, f, { cond: c, eff: { att: +p[1] }, weapon: p[2].replace(/\s*-\s*/g, ' ').trim() }));
    } else if ((m = /this unit's ([a-z' -]+?) weapon has \+(\d) a for each model embarked within this unit \(to a maximum of \+(\d+) a/.exec(t))) {
      out.push(Object.assign({}, f, { cond: always, eff: { attPerEmbarked: +m[2], attMax: +m[3] }, weapon: m[1].trim() }));
    } else {
      /* Sentence by sentence. A sentence with an effect and a condition of its own
         stands alone ("If that attack targets a MONSTER or VEHICLE unit, add 1 to
         the Wound roll"). One with an effect and no condition -- the second bullet
         of "...can: Re-roll hit rolls of 1. Re-roll wound rolls of 1." -- inherits
         the condition of the sentence that introduced the list. */
      let stem = {};
      for (const sent of t.split(/(?<=[.;:])\s+/)) {
        const c = condOf(sent), e = effOf(sent);
        const own = Object.keys(c).length > 0;
        if (!Object.keys(e).length) { if (own) stem = c; continue; }
        out.push(Object.assign({}, f, { cond: Object.assign({}, always, own ? c : stem), eff: e }));
        if (own) stem = c;
      }
    }
    if (out.some(x => x.eff.att) && !f.phase) out.forEach(x => { if (x.eff.att && !x.weapon) x.phase = 'M'; });

    let status;
    if (!out.length) status = f.choice ? 'decision' : (Game.FX_DICE.test(t) ? 'unread' : 'other');
    else if (f.choice) status = 'decision';
    else if (unsupported) status = 'unread';
    else status = 'modelled';
    return { fx: status === 'modelled' ? out : [], parsed: out, status };
  }

  /** Every effect a datasheet carries: its own `fx` plus what its abilities read as. Cached per def. */
  static readFx(def) {
    if (!Game._fxCache) Game._fxCache = new WeakMap();
    let c = Game._fxCache.get(def);
    if (c) return c;
    c = { fx: (def.fx || []).filter(x => !x.choice).slice(), report: [] };
    for (const x of (def.fx || [])) c.report.push({ n: x.src, status: x.choice ? 'decision' : (x.approx ? 'approximated' : 'modelled'), fx: [x] });
    const seen = new Set();
    for (const a of (def.abilities || [])) {
      if (seen.has(a.n)) continue;
      seen.add(a.n);
      const r = Game.readAbility(a);
      // a datasheet can mark an ability as one of several the player picks from (`choice`),
      // or as applied under a stated simplification (`approx`)
      const status = a.choice ? 'decision' : (a.approx && r.status === 'modelled' ? 'approximated' : r.status);
      if (!a.choice) c.fx.push(...r.fx);
      c.report.push({ n: a.n, status, fx: r.parsed || [], src: a.src || '', note: a.note || '' });
    }
    // what the army rules give this datasheet; each waits on a state only a game with `armyRules` can have
    if (typeof ARMY_RULES !== 'undefined') c.fx.push(...ARMY_RULES.fx(def));
    Game._fxCache.set(def, c);
    return c;
  }
  static fxReport(def) { return Game.readFx(def).report; }

  static fxDamaged(u) {
    const gs = Game.ensureGroups ? Game.ensureGroups(u) : (u.groups || []);
    const left = gs.reduce((s, x) => s + Math.max(0, (x.n - 1) * x.w + x.cur), 0);
    const full = (u.def.profileMix || [{ models: u.def.models, w: u.def.w }]).reduce((s, p) => s + p.models * p.w, 0) || 1;
    return left / full;
  }

  fxHolds(f, att, tgt, w, isMelee, S) {
    if (f.phase === 'M' && !isMelee) return false;
    if (f.phase === 'R' && isMelee) return false;
    const self = f.who === 'def' ? tgt : att, c = f.cond || {};
    if ((c.state || c.det) && !(this.rules && ARMY_RULES.holds(this, self, c))) return false;
    if (f.approx && this.rules && ARMY_RULES.plays(this, self.owner, f.src)) return false;
    if (f.kwReq && !f.kwReq.every(k => self.def.kw.includes(k))) return false;
    if (f.weapon && !String(w.n).toLowerCase().replace(/[^a-z0-9]+/g, ' ').includes(f.weapon.replace(/[^a-z0-9]+/g, ' ').trim())) return false;
    if (c.charged && !att.charged) return false;
    if (c.leading && !(self.leaders && self.leaders.length)) return false;
    if (c.ledBy && !(self.leaders || []).some(l => l.def.kw.includes(c.ledBy) || String(l.name).toUpperCase().includes(c.ledBy))) return false;
    if (c.tgtKw && !c.tgtKw.some(k => tgt.def.kw.includes(k))) return false;
    if (c.tgtNotKw && c.tgtNotKw.some(k => tgt.def.kw.includes(k))) return false;
    if (c.tGtT && !(tgt.def.t > att.def.t)) return false;
    if (c.sGtT && !(S > tgt.def.t)) return false;
    if (c.charWeapon && !(w.fromLeader || (att.def.kw.includes('CHARACTER') && !(att.leaders && att.leaders.length)))) return false;
    if (c.notEpic && att.def.kw.includes('EPIC HERO')) return false;
    if (c.damaged && !(Game.fxDamaged(self) < 1)) return false;
    if (c.half && !(Game.fxDamaged(self) < 0.5)) return false;
    if (c.tgtHalf && !(Game.fxDamaged(tgt) < 0.5)) return false;
    if (c.equip && !c.equip.every(nm => self.def.weapons.some(x => x.n.toLowerCase().includes(nm)))) return false;
    if (c.closest) {
      const d = this.gap(att, tgt);
      if (d > c.closest) return false;
      if (this.live(1 - att.owner).some(o => o !== tgt && this.gap(att, o) < d - 0.01)) return false;
    }
    return true;
  }

  /** What every applicable effect adds up to for one weapon of `att` against `tgt`. */
  fxFor(att, tgt, w, isMelee) {
    const out = { hit: 0, wound: 0, ap: 0, dmg: 0, str: 0, att: 0, rrHit: null, rrWound: null, rrDmg: false, grant: [], any: false, src: [] };
    if (!att || !att.def || !tgt || !tgt.def) return out;
    const take = f => {
      const e = f.eff;
      out.hit += e.hit || 0; out.wound += e.wound || 0; out.ap += e.ap || 0; out.dmg += e.dmg || 0;
      out.str += e.str || 0; out.att += e.att || 0;
      if (e.attPerEmbarked) out.att += Math.min(e.attMax || 99, e.attPerEmbarked * (att.cargo || []).reduce((s, u) => s + (u.dead ? 0 : u.models), 0));
      if (e.rrHit) out.rrHit = (out.rrHit === 'all' || e.rrHit === 'all') ? 'all' : 1;
      if (e.rrWound) out.rrWound = (out.rrWound === 'all' || e.rrWound === 'all') ? 'all' : 1;
      if (e.rrDmg) out.rrDmg = true;
      if (e.grant) out.grant.push(...e.grant);
      if (e.ignoreMods) out.ignoreMods = true;
      out.any = true; out.src.push(f.src);
    };
    const mine = Game.readFx(att.def).fx;
    for (const f of mine) if (f.who === 'att' && !f.aura && this.fxHolds(f, att, tgt, w, isMelee, w.s)) take(f);
    // auras: a unit is within range of its own aura
    for (const o of (this._fxAuraUnits(att.owner))) {
      for (const f of Game.readFx(o.def).fx) {
        if (!f.aura || f.who !== 'att') continue;
        if (!att.def.kw.includes(f.aura.kw)) continue;
        if (f.aura.notBig && (att.def.kw.includes('MONSTER') || att.def.kw.includes('VEHICLE'))) continue;
        if (o !== att && this.gap(att, o) > f.aura.r) continue;
        if (this.fxHolds(f, att, tgt, w, isMelee, w.s)) take(f);
      }
    }
    const S = w.s + out.str;
    for (const f of Game.readFx(tgt.def).fx) if (f.who === 'def' && !f.aura && this.fxHolds(f, att, tgt, w, isMelee, S)) take(f);
    return out;
  }
  _fxAuraUnits(p) {
    return this.units.filter(u => u.owner === p && !u.dead && u.deployed && !u.merged && !u.embarkedIn &&
                                  Game.readFx(u.def).fx.some(f => f.aura));
  }

  /** The weapon as this attack uses it: S, AP and granted abilities applied; the roll modifiers ride along in `_fx`. */
  fxWeapon(att, tgt, w, isMelee) {
    const fx = this.fxFor(att, tgt, w, isMelee);
    if (!fx.any) return w;
    const kw = (w.kw || []).slice();
    for (const g of fx.grant) {
      const base = g.replace(/ \d+$/, '');
      if (!kw.some(k => k === base || k.startsWith(base + ' '))) kw.push(g);
    }
    const d = parseDice(w.d);
    fx.rrAvg = d.flat + d.n * (d.sides + 1) / 2;
    return Object.assign({}, w, { s: w.s + fx.str, ap: Math.max(0, w.ap + fx.ap), kw, _fx: fx, _of: w._of || w });
  }

  bearers(u, w) {
    // An imported roster tells us exactly how many models carry each weapon.
    // Scale that down as the unit takes casualties.
    if (typeof w.bearers === 'number') {
      if (w.bearers <= 0) return 0;
      if (u.models >= u.def.models) return w.bearers;
      const scaled = Math.round(w.bearers * u.models / u.def.models);
      return Math.max(1, Math.min(scaled, Math.max(w.bearers, u.models)));
    }
    if (w.bearers === 'all') return u.models;
    const sameType = u.def.weapons.filter(x => x.type === w.type);
    // a weapon resolved against a target (weaponVs / fxWeapon) is a copy; `_of` is the one on the datasheet
    if (sameType[0] === (w._of || w)) return u.models;  // the standard weapon: everyone has it
    return Math.max(1, Math.floor(u.models / 5));      // special / heavy weapons
  }

  attackCount(u, w, target, share, mean) {
    let n = this.bearers(u, w);
    /* 04.02 — "visible to the model that has that weapon". `share` is the
       fraction of the unit's models with a line to the target (sightShare); it
       is only ever passed under Game.SIGHT = 'models'. Which model carries
       which weapon is not tracked, so the bearers are scaled in proportion,
       and a unit that can see at all always fires at least one. */
    if (share > 0 && share < 1) n = Math.max(1, Math.round(n * share));
    let bonus = 0;
    if (hasKw(w, 'Rapid Fire') && this.gap(u, target) <= w.rng / 2) bonus += kwVal(w, 'Rapid Fire');
    // 11e prints [BLAST X]: X attacks per five models. Plain [BLAST] is X = 1.
    if (hasKw(w, 'Blast')) bonus += Math.floor(target.models / 5) * (kwVal(w, 'Blast') || 1);
    /* 24.06 [CLEAVE X] — the melee analogue of Blast, but it applies only "if
       you only selected one target for all of that weapon's attacks". With
       melee multi-targeting (04.02) that is no longer always true, so a weapon
       split across two units loses its Cleave dice. */
    if (hasKw(w, 'Cleave') && !(w.type === 'M' && u._meleeTargets > 1)) {
      bonus += kwVal(w, 'Cleave') * Math.floor(target.models / 5);
    }
    if (w.type === 'M' && u.charged && u.def.abilities.some(a => /add 1 to its Attacks/i.test(a.d))) bonus += 1;
    bonus += (w._fx || this.fxFor(u, target, w, w.type === 'M')).att;   // abilities read off their wording, see FX

    /* `mean`: what the count comes to on average, and no dice. This is for anything that is
       weighing an attack rather than making one. js/ai.js used to call this without it, so
       every target it considered for a weapon with a random Attacks characteristic rolled
       the game's dice: its estimate was one sample, and the battle's next roll was not the
       one it would have been had the AI not looked. */
    if (mean) {
      const a = parseDice(w.a), avg = a.flat + a.n * (a.sides + 1) / 2;
      return { total: n * Math.max(0, avg + bonus), perModel: (w.a + (bonus ? ' +' + bonus : '')), bearers: n };
    }
    // random Attacks characteristics are rolled separately for each bearer
    let total = 0;
    for (let i = 0; i < n; i++) total += Math.max(0, rollDice(w.a, this.rand).total + bonus);
    return { total, perModel: (w.a + (bonus ? ' +' + bonus : '')), bearers: n };
  }

  /**
   * `opts.attacks` overrides the attack-dice count for this resolution. Used by
   * melee multi-targeting (04.02), where one weapon's dice are divided between
   * the units it selected.
   */
  resolveAttacks(att, tgt, weapons, isMelee, opts) {
    opts = opts || {};
    if (this.rules) ARMY_RULES.onAttack(this, att, tgt, isMelee, opts);      // "when this unit is selected to shoot / to fight"
    const rr = this.rules ? ARMY_RULES.rerolls(this, att, isMelee) : null;   // single re-rolls this activation still has
    weapons = weapons.map(w => this.fxWeapon(att, tgt, Game.weaponVs(w, tgt), isMelee));   // see weaponVs() and FX
    const report = { attacker: att.name, target: tgt.name, blocks: [], totalDamage: 0, slain: 0, mortals: 0 };
    let carriedDamage = 0;

    const shootType = isMelee ? null : this.shootType(att);
    // 10.07 — an indirect attack always grants the target the benefit of cover
    const indirectShoot = shootType === 'indirect';
    const cover = !isMelee && (this.hasCover(att, tgt) ||
      (indirectShoot && weapons.some(w => hasKw(w, 'Indirect Fire'))));

    // 04.02 under Game.SIGHT = 'models': only the models that can see the target fire
    const share = (!isMelee && !indirectShoot && this.sightRule() === 'models') ? this.sightShare(att, tgt, true) : null;

    for (const w of weapons) {
      // 24 [ONE SHOT] — this weapon may only be used once per battle.
      if (hasKw(w, 'One Shot')) {
        att.oneShotUsed = att.oneShotUsed || {};
        if (att.oneShotUsed[w.n]) continue;
        att.oneShotUsed[w.n] = true;
      }
      const blk = { weapon: w.n, steps: [], note: [] };
      const anti = antiSpec(w);

      /* --- attacks --- */
      const ac = this.attackCount(att, w, tgt, share);
      // 04.02 — a melee weapon split across targets brings only its share here
      if (opts.attacks != null) ac.total = opts.attacks;
      if (!ac.total) continue;
      blk.note.push(`${ac.bearers} model${ac.bearers === 1 ? '' : 's'} × A${ac.perModel} = ${ac.total} attacks`);
      if (share > 0 && share < 1) blk.note.push(`${Math.round(share * 100)}% of the unit's models can see the target (04.02)`);

      /* --- hits --- */
      let hits = 0, critHits = 0, autoWounds = 0;
      const hitDice = [];
      if (hasKw(w, 'Torrent')) {
        hits = ac.total;
        blk.steps.push({ label: 'Hits (Torrent — automatic)', dice: [], summary: `${hits} hits` });
        if (cover) blk.note.push('cover is irrelevant: [Torrent] makes no hit roll');
      } else {
        /* ---- TWO buckets, not one ------------------------------------
           The rules modify two different things and the engine used to add them
           together and clamp once. 24.29 [PSYCHIC] is the proof they are
           separate: it lets you "ignore any or all modifiers to that attack's BS
           or WS characteristic AND any or all modifiers to the hit roll" -- a
           sentence that only means something if those are two categories.

           Sorted by what the rule text actually says:

             BS CHARACTERISTIC   13.08 cover (worsen by 1)
                                 15.10 Smokescreen (grants the benefit of cover)
                                 22.05 plunging fire (improve by 1)
             HIT ROLL            24.16 [HEAVY] (add 1 to the hit roll)
                                 10.06 close-quarters (subtract 1)
                                 17.03 engaged MONSTER/VEHICLE (subtract 1)
                                 datasheet abilities worded "subtract 1 from the
                                 Hit roll" / "add 1 to Hit rolls"

           So a Knight in cover, shot by a braced [HEAVY] weapon, is -1 BS and
           +1 to hit: they do not cancel into a single clamped bucket, they land
           in different places and both apply.

           THE CAP IS NOW SOURCED, and it is the only rule in this engine whose
           source is NOT in data/rules_core.json. The glossary entry the book
           cross-references from 01.07, 05.02, 05.03 and 09.07 is app-only
           ("CONTINUED IN THE APP", p.86), so it is absent from all 144 extracted
           sections and from every one of the 30 PDFs in data/pdf/ -- rechecked
           2026-09-04, ten phrasings, zero hits. Its text reads:

               "Hit rolls and wound rolls can never be modified
                by more than -1 or +1."

           So the VALUE is +/-1, as assumed, and Game.MOD_CAP now carries it.

           But note WHAT it caps: hit ROLLS and wound ROLLS. It says nothing
           about the BS or WS characteristic, and 24.29 [PSYCHIC] already told us
           those are a separate category -- which is the whole reason the buckets
           were split. So clamping bsMod is NOT sourced.

           It is also, today, UNOBSERVABLE. Only three things touch bsMod: 13.08
           cover (-1), 15.10 Smokescreen (-1) and 22.05 plunging fire (+1) -- and
           cover and Smokescreen are mutually exclusive below (`else if`, because
           Smokescreen GRANTS the benefit of cover rather than adding a second
           one). The bucket therefore cannot reach +/-2 by any path, and the clamp
           can never bind. It is left in as a guard rather than removed, because
           the next BS modifier added is exactly when the question becomes real,
           and this comment is where whoever adds it should look. */
        let need = w.sk, bsMod = 0, hitMod = 0;

        /* 24.16 [HEAVY] — +1 to the hit roll while the unit is unengaged, was
           not set up this turn, and no model moved more than 3". The first
           version demanded Remain Stationary, which is stricter than the rule:
           a unit that shuffled 2" still braces. The "not set up this turn"
           condition used to be vacuous and is not any more — reserves, ingress
           and deep strike all set `arrivedThisTurn`. */
        if (hasKw(w, 'Heavy') && (att.movedDist || 0) <= 3 &&
            !this.isEngaged(att) && !att.arrivedThisTurn) hitMod += 1;

        /* 17.03 — an engaged MONSTER/VEHICLE is a legal target for ranged
           attacks, at -1 to hit; the exception is a [CLOSE-QUARTERS] weapon
           fired by a model in a unit engaged WITH that target. */
        if (!isMelee && this.isBulk(tgt) && this.isEngaged(tgt) &&
            !(hasKw(w, 'Pistol') && this.engagedWith(att).includes(tgt))) {
          hitMod -= 1;
          blk.note.push('engaged MONSTER/VEHICLE target (-1 to hit, 17.03)');
        }

        // 13.08 — the benefit of cover worsens the attack's BS by 1.
        /* 24.18 since December 2026: against a unit with Stealth the ability
           has no effect at all; against anything else it is as before. */
        const ignCover = hasKw(w, 'Ignores Cover') && !(this.since('dec2026') && this.hasStealth(tgt));
        if (cover && !ignCover) { bsMod -= 1; blk.note.push('target has cover (-1 BS)'); }
        /* 15.10 Smokescreen grants the benefit of cover, so it is the same
           bucket. `tgt.smokescreen && ...` matters: both sides are undefined on
           a bare test harness, and `undefined === undefined` handed EVERY attack
           in the statistical suite a cover penalty -- a 3+ became a 4+. */
        else if (tgt.smokescreen && tgt.smokescreen === this.phase && !ignCover) {
          bsMod -= 1; blk.note.push('Smokescreen: the target has cover (15.10)');
        }

        // datasheet abilities, sorted by their own wording
        if (w._fx && w._fx.hit) { hitMod += w._fx.hit; blk.note.push(`${w._fx.hit > 0 ? '+' : ''}${w._fx.hit} to hit (${w._fx.src.join(', ')})`); }
        if (tgt.def.abilities.some(a => /subtract 1 from the Hit roll/i.test(a.d)) && !isMelee) hitMod -= 1;
        if (isMelee && this.live(att.owner).some(o => o !== att &&
            /add 1 to Hit rolls in the Fight phase/i.test(o.def.abilities.map(x => x.d).join(' ')) &&
            this.gap(att, o) <= 9)) hitMod += 1;

        /* 10.06 — in close-quarters shooting a MONSTER/VEHICLE model subtracts 1
           from the hit roll unless the attack is made with a [CLOSE-QUARTERS]
           weapon AT a unit it is engaged with. */
        if (shootType === 'close-quarters' && this.isBulk(att) &&
            !(Game.isCQ(w) && this.gap(att, tgt) <= ENGAGEMENT_RANGE)) {
          hitMod -= 1;
          blk.note.push('close-quarters: -1 to hit (10.06)');
        }

        /* 22.05 Plunging Fire — improve the BS characteristic by 1 against a
           target containing models at ground level. Only the TOWERING clause is
           implementable: the other asks whether the attacker stands on a terrain
           feature 3" or more in height, and features here have no height.
           23.03 — no plunging fire by or against AIRCRAFT. */
        /* 22.05 has TWO ways to qualify and only the TOWERING one used to be
           implementable: the other asks whether the attacking model stands on a
           section of terrain 3" or more in height, which needed heights to
           exist. A ruin's deck is FIRST_FLOOR, which is exactly that threshold —
           13.11 and 22.05 name the same number. */
        const onHigh = (att.z || 0) >= FIRST_FLOOR;
        if (!isMelee && (att.def.kw.includes('TOWERING') || onHigh) &&
            !this.isAircraft(att) && !this.isAircraft(tgt) &&
            (tgt.z || 0) < FIRST_FLOOR &&
            this.gap(att, tgt) <= Game.PLUNGING_RANGE) {
          bsMod += 1;
          blk.note.push('plunging fire: +1 BS (22.05)');
        }

        if (w._fx && w._fx.ignoreMods && (bsMod < 0 || hitMod < 0)) {
          bsMod = Math.max(0, bsMod); hitMod = Math.max(0, hitMod);
          blk.note.push(`modifiers to BS and the hit roll ignored (${w._fx.src.join(', ')})`);
        }
        bsMod = Math.max(-Game.MOD_CAP, Math.min(Game.MOD_CAP, bsMod));
        hitMod = Math.max(-Game.MOD_CAP, Math.min(Game.MOD_CAP, hitMod));
        if (bsMod && hitMod) {
          blk.note.push(`BS ${bsMod > 0 ? '+' : ''}${bsMod} and hit roll ${hitMod > 0 ? '+' : ''}${hitMod} — separate modifiers (24.29)`);
        }
        // the BS characteristic is modified first, then the roll against it
        const bs = Math.max(2, Math.min(6, need - bsMod));
        let target = Math.max(2, Math.min(6, bs - hitMod));
        /* 15.09 SNAP SHOOTING — "each attack only hits on an unmodified hit roll
           of 6, IRRESPECTIVE of the attacking weapon's BS characteristic or any
           modifiers". So it lands after the modifiers are settled, not before
           them, or a +1 would drag it back to a 5. Fire Overwatch (15.08) is
           what grants it, and this is what makes an Overwatch a gamble. */
        if (att.snapShooting && !isMelee) {
          target = 6;
          blk.note.push('snap shooting: hits only on an unmodified 6 (15.09)');
        }
        /* 10.07 — an indirect attack does not use the weapon's BS at all: an
           unmodified 1-5 fails, or 1-3 if the unit remained stationary and the
           target is visible to a friendly unit. This replaces the old -1 to hit,
           which was the 10th-edition rule. */
        if (indirectShoot && hasKw(w, 'Indirect Fire')) {
          const spotted = att.moveMode === 'stationary' &&
            this.live(att.owner).some(o => o !== att && this.hasLos(o, tgt));
          target = spotted ? 4 : 6;
          blk.note.push(spotted
            ? 'indirect, stationary and spotted: hits on 4+ (10.07)'
            : 'indirect: hits on 6 (10.07)');
        }
        const rrHit = w._fx && w._fx.rrHit;
        for (let i = 0; i < ac.total; i++) {
          let r = d6(this.rand), again = false;
          if (rrHit && r !== 6 && (r === 1 || r < target) && (rrHit === 'all' || r === 1)) { r = d6(this.rand); again = true; }
          /* One re-roll for the whole activation (an oath, a detachment). A re-roll that may
             be spent on a hit OR a wound OR damage is kept for a wound unless this weapon has
             so few attacks, or hits so hard, that the miss is the thing to buy back. */
          if (rr && !again && r !== 6 && (r === 1 || r < target)) {
            if (rr.hit > 0) { rr.hit--; r = d6(this.rand); blk.note.push('one hit roll re-rolled'); }
            else if (rr.any > 0 && (ac.total <= 2 || parseDice(w.d).flat + parseDice(w.d).n * (parseDice(w.d).sides + 1) / 2 >= 3)) {
              rr.any--; r = d6(this.rand); blk.note.push('the one re-roll spent on a hit roll');
            }
          }
          if (r === 6) { critHits++; hits++; hitDice.push({ v: r, res: 'crit' }); }
          else if (r >= target && r !== 1) { hits++; hitDice.push({ v: r, res: 'pass' }); }
          else hitDice.push({ v: r, res: 'fail' });
        }
        const sus = kwVal(w, 'Sustained Hits');
        if (sus) { hits += critHits * sus; blk.note.push(`Sustained Hits ${sus}: +${critHits * sus}`); }
        blk.steps.push({
          label: `Hit roll — ${target}+${bsMod || hitMod
            ? ` (BS ${bsMod >= 0 ? '+' : ''}${bsMod}, roll ${hitMod >= 0 ? '+' : ''}${hitMod})` : ''}`,
          dice: hitDice, summary: `${hits} hit${hits === 1 ? '' : 's'}`
        });
      }
      /* 24.23 [LETHAL HITS] — the rule says you *can* choose to auto-wound, and
         the Designer's Note spells out why you might not: an auto-wound makes no
         wound roll, so it can never be a critical wound and can never trigger
         [DEVASTATING WOUNDS]. Taking it unconditionally silently destroyed that
         interaction on every weapon carrying both. */
      if (hasKw(w, 'Lethal Hits') && !hasKw(w, 'Devastating Wounds')) {
        autoWounds = critHits; hits -= critHits;
        blk.note.push(`Lethal Hits: ${critHits} auto-wound`);
      } else if (hasKw(w, 'Lethal Hits')) {
        blk.note.push('Lethal Hits declined — kept the crit-wound chance for Devastating Wounds');
      }

      /* --- wounds --- */
      let S = w.s;
      if (w.type === 'M' && att.charged && att.def.abilities.some(a => /add 1 to its Strength/i.test(a.d))) S += 1;
      const need = woundTarget(S, tgt.def.t);
      let wmod = 0;
      if (hasKw(w, 'Lance') && att.charged) wmod += 1;
      if (w._fx) wmod += w._fx.wound;
      /* The glossary cap names WOUND rolls as well as hit rolls (see the two-bucket
         note in the hit sequence above for the text and where it comes from). Only
         [LANCE] feeds wmod today, so this cannot bind either -- it is here so that
         the second contributor does not have to remember the rule. Unlike the hit
         sequence there is no characteristic bucket to keep apart: S vs T is
         resolved into `need` before any modifier applies. */
      if (w._fx && w._fx.ignoreMods && wmod < 0) wmod = 0;
      wmod = Math.max(-Game.MOD_CAP, Math.min(Game.MOD_CAP, wmod));
      const wTarget = Math.max(2, Math.min(6, need - wmod));
      const critWoundOn = anti && tgt.def.kw.includes(anti.kw) ? anti.on : 6;

      let wounds = autoWounds, devast = 0;
      const woundDice = [];
      const rollWound = () => {
        const r = d6(this.rand);
        if (r >= critWoundOn) { woundDice.push({ v: r, res: 'crit' }); return 'crit'; }
        if (r >= wTarget && r !== 1) { woundDice.push({ v: r, res: 'pass' }); return 'pass'; }
        woundDice.push({ v: r, res: 'fail' }); return 'fail';
      };
      for (let i = 0; i < hits; i++) {
        let res = rollWound();
        if (res === 'fail' && hasKw(w, 'Twin-linked')) { woundDice.pop(); res = rollWound(); }
        else if (res === 'fail' && w._fx && w._fx.rrWound &&
                 (w._fx.rrWound === 'all' || woundDice[woundDice.length - 1].v === 1)) { woundDice.pop(); res = rollWound(); }
        else if (res === 'fail' && rr && (rr.wound > 0 || rr.any > 0)) {
          if (rr.wound > 0) rr.wound--; else rr.any--;
          woundDice.pop(); res = rollWound(); blk.note.push('one wound roll re-rolled');
        }
        if (res === 'crit') { if (hasKw(w, 'Devastating Wounds')) devast++; else wounds++; }
        else if (res === 'pass') wounds++;
      }
      blk.steps.push({
        label: `Wound roll — S${S} vs T${tgt.def.t} → ${wTarget}+` +
               (critWoundOn < 6 ? ` (crit ${critWoundOn}+)` : ''),
        dice: woundDice,
        summary: `${wounds} wound${wounds === 1 ? '' : 's'}` +
                 (autoWounds ? ` (incl. ${autoWounds} lethal)` : '') +
                 (devast ? `, ${devast} devastating` : '')
      });

      /* --- saves --- */
      let ap = w.ap;
      if (tgt.def.abilities.some(a => /Worsen the AP/i.test(a.d))) ap = Math.max(0, ap - 1);
      /* 05.03-05.04 — roll every save, then resolve them from LOWEST to HIGHEST,
         allocating each to the current allocation group. Because the group can
         change mid-sequence, the save characteristic is read per attack. */
      const rawSaves = [];
      for (let i = 0; i < wounds; i++) rawSaves.push(d6(this.rand));
      rawSaves.sort((a, b) => a - b);

      const meltaBonus = hasKw(w, 'Melta') && this.gap(att, tgt) <= w.rng / 2 ? kwVal(w, 'Melta') : 0;
      const saveDice = [];
      let failed = 0, dmgTotal = 0, slainHere = 0;
      const groupsHit = new Set();

      const precision = hasKw(w, 'Precision');
      for (const r of rawSaves) {
        // 19.02 / 24 [PRECISION] — attacks may be aimed at an attached CHARACTER
        let g = this.currentGroup(tgt);
        if (precision) {
          const chr = this.allocationOrder(tgt).find(x => x.isChar);
          if (chr) g = chr;
        }
        if (!g) { saveDice.push({ v: r, res: 'pass' }); continue; }   // unit already wiped
        groupsHit.add(g.name);
        let need = Math.min(7, Math.max(2, g.sv + ap));
        // an ion shield and its kin: "against ranged attacks only" (def.invRanged)
        const inv = this.rules ? ARMY_RULES.inv(this, tgt, g.inv) : g.inv;
        if (inv && inv < need && !(isMelee && tgt.def.invRanged && inv === g.inv)) need = inv;
        const saved = need <= 6 && r >= need && r !== 1;
        if (saved) { saveDice.push({ v: r, res: 'pass' }); continue; }
        saveDice.push({ v: r, res: 'fail' });
        failed++;
        let dmg = rollDice(w.d, this.rand).total + meltaBonus;
        let dmgAgain = false;
        if (w._fx) {
          if (w._fx.rrDmg && typeof w.d === 'string' && dmg - meltaBonus < w._fx.rrAvg) { dmg = rollDice(w.d, this.rand).total + meltaBonus; dmgAgain = true; }
        }
        if (rr && !dmgAgain && (rr.dmg > 0 || rr.any > 0) && typeof w.d === 'string' && /d/i.test(w.d)) {
          const pd = parseDice(w.d);
          if (dmg - meltaBonus < pd.flat + pd.n * (pd.sides + 1) / 2) {
            if (rr.dmg > 0) rr.dmg--; else rr.any--;
            dmg = rollDice(w.d, this.rand).total + meltaBonus; blk.note.push('one damage roll re-rolled');
          }
        }
        if (w._fx) dmg = Math.max(1, dmg + w._fx.dmg);
        if (tgt.def.abilities.some(a => /subtract 1 from the Damage/i.test(a.d))) dmg = Math.max(1, dmg - 1);
        dmgTotal += dmg;
        slainHere += this.applyDamage(tgt, [dmg], 0, g).slain;
      }
      const groupNote = Game.ensureGroups(tgt).length > 1 ? ` [${[...groupsHit].join(' -> ')}]` : '';
      blk.steps.push({
        label: `Saving throw${groupNote}`,
        dice: saveDice, summary: `${failed} failed`
      });
      const dmgRolls = [];        // damage was applied inline, group by group
      // Devastating Wounds inflict mortal wounds that bypass saves, but each
      // critical wound can only ever destroy one model — so they are applied
      // through the same no-spill path as normal damage, not as a lump sum.
      const mortalRolls = [];
      for (let i = 0; i < devast; i++) mortalRolls.push(rollDice(w.d, this.rand).total);
      const mortalDmg = mortalRolls.reduce((a, b) => a + b, 0);
      if (devast) blk.note.push(`Devastating Wounds: ${devast} × mortal (${mortalDmg} total)`);
      if (meltaBonus) blk.note.push(`Melta +${meltaBonus} at half range`);

      const applied = this.applyDamage(tgt, mortalRolls, 0);
      const totalSlain = slainHere + applied.slain;
      blk.steps.push({
        label: 'Damage',
        dice: [],
        summary: `${dmgTotal + mortalDmg} damage — ${totalSlain} model${totalSlain === 1 ? '' : 's'} slain`
      });
      report.totalDamage += dmgTotal + mortalDmg;
      report.slain += totalSlain;
      report.blocks.push(blk);

      /* --- hazardous --- */
      /* 24.15 [HAZARDOUS] is resolved with a HAZARD ROLL (06.03), and this did
         neither half of it: it failed only on a 1 where the roll fails on 1-2,
         and it destroyed a whole model where the rule inflicts 1 mortal wound
         (3 if every model in the unit is a MONSTER/VEHICLE). On a 2-wound
         Marine that is twice as safe and twice as punishing at once. The engine
         has had the correct roll since transports landed -- hazardRolls() --
         two thousand lines away and never called from here. */
      if (hasKw(w, 'Hazardous')) {
        const before = att.models;
        this.hazardRolls(att, 1);
        if (att.models < before) blk.note.push(`Hazardous (24.15): ${before - att.models} model(s) lost`);
      }

      if (tgt.dead) break;
    }

    /* 21.02 — "In your opponent's Shooting phase, when an enemy unit HAS SHOT,
       if a model in this unit was destroyed as a result of those attacks, this
       unit can make a surge move." The trigger is the end of the volley, which
       is here, and the mover is the TARGET, not the shooter.

       "Can" is resolved as "does". The move is compulsory in direction -- 21.02
       makes the closest enemy the surge target and requires each model to end
       as close to it as possible -- so the only choice it leaves is whether to
       take a free move toward the enemy that just shot you, and neither driver
       has a way to be asked. Taking it is also what the ability is for. */
    if (!isMelee && !tgt.dead && tgt.owner !== this.activePlayer) {
      const grant = this.surgeGrant(tgt);
      const hurt = grant && (grant.onWound ? report.totalDamage > 0 : report.slain > 0);
      // a rule may fix the distance in place of the roll
      const flat = (hurt && this.rules) ? ARMY_RULES.surgeFlat(this, tgt, att) : 0;
      if (hurt && !this.surgeMove(tgt, flat || (d6(this.rand) + grant.plus))) {
        this.say('p' + tgt.owner, `<b>${tgt.name}</b> surges — ${grant.name} (21.02).`);
      }
    }

    /* 10.02's once-per-turn and 13.09's two-turn memory both read `att.shot`,
       but until now only the DRIVERS wrote it — ai.js, ui.js and env.js each
       set it after calling here — so any driver that forgot got a unit that
       could shoot twice and, worse, one that stayed Hidden through its own
       muzzle flash. The demo replay was that fourth driver: nothing on replay
       ever counted as having shot, `shotLastTurn` never latched at turn end,
       and six recorded shots at 16–19" against units in dense terrain came
       back "not offered" because the replay still considered the target
       Hidden (15" detection cap). State the engine reads, the engine writes.
       Idempotent, so the drivers' own assignments stay harmless; the UI's
       split fire resolves several volleys through here in one declaration and
       nothing between them re-checks the flag. */
    if (!isMelee) { att.shot = true; att.shotTurn = this.turnNo || 0; }

    /* --- destruction bookkeeping --- */
    if (tgt.dead) {
      report.destroyed = true;
      this.killsThisTurn[att.owner]++;
      // context the primaries ask about, recorded at the moment of death
      tgt.killedByUnitOnObjective = this.objectives.some(
        o => !o.razed && this.overlapsArea(att, o.area));
      // by uid, never the object -- a unit reference here would drag the whole
      // attachment graph into the save and reintroduce the JSON cycle
      tgt.killedByUid = att.uid;
      if (typeof MISSION_ACTIONS !== 'undefined') MISSION_ACTIONS.onKill(this, att.owner, att);
      if (this.rules) ARMY_RULES.onKill(this, att, tgt);
      tgt.diedOnObjective = this.objectives.some(o => this.overlapsArea(tgt, o.area));
      this.killLog[att.owner].push(tgt);
      this.say('kill', `<b>${tgt.name}</b> is destroyed!`);
    }
    // a unit whose slain may strike before they fall
    if (this.rules && isMelee && report.slain) ARMY_RULES.carnage(this, att, tgt, report.slain, opts);
    if (this.rules && !isMelee) ARMY_RULES.afterShot(this, att, tgt);
    return report;
  }

  /**
   * 05.04 step 3 — Resolve Damage. Each attack is allocated to a model in the
   * CURRENT allocation group, preferring one that has already lost wounds.
   * Excess damage on a destroyed model is lost.
   */
  applyDamage(u, dmgRolls, mortal, group) {
    Game.ensureGroups(u);
    const stood = this.rules ? u.groups.map(g => g.n) : null;      // models standing in each group, for 24.08
    let slain = 0;
    const fnp = u.def.fnp || 0;
    for (const raw of dmgRolls) {
      if (u.dead) break;
      const g = (group && group.n > 0) ? group : this.currentGroup(u);
      if (!g) break;                                  // every model destroyed: excess lost
      let d = raw;
      if (fnp) { let saved = 0; for (let i = 0; i < d; i++) if (d6(this.rand) >= fnp) saved++; d -= saved; }
      g.cur -= d;
      if (g.cur <= 0) { g.n--; slain++; g.cur = g.w; }
      Game.syncUnit(u);
    }
    if (mortal) {
      let m = mortal;
      if (this.rules) {
        const f = Math.min(ARMY_RULES.fnpMortal(this, u, m) || 7, fnp || 7);
        if (f <= 6) { let kept = 0; for (let i = 0; i < m; i++) if (d6(this.rand) < f) kept++; m = kept; }
      }
      while (m > 0 && !u.dead) {
        const g = this.currentGroup(u); if (!g) break;
        const take = Math.min(m, g.cur);
        g.cur -= take; m -= take;
        if (g.cur <= 0) { g.n--; slain++; g.cur = g.w; }
        Game.syncUnit(u);
      }
    }
    /* 18.05 — a destroyed TRANSPORT throws its passengers out before it is
       removed. This is the only place a unit dies of damage, and syncUnit is
       static, so the hook belongs here rather than there. */
    if (u.dead && u.cargo && u.cargo.length) this.emergencyDisembark(u);
    // 24.08 — after any emergency disembark, a destroyed model with Deadly Demise rolls for it
    if (this.rules && slain) {
      // a leader's models are their own group and keep their own datasheet
      const fell = u.groups.map((g, i) => ({ n: stood[i] - g.n, g })).filter(x => x.n > 0).map(x => ({
        n: x.n, leader: x.g.fromLeader || null, def: x.g.fromLeader ? ((u.leaders || []).find(l => l.uid === x.g.fromLeader) || {}).def : (u.baseDef || u.def) }));
      ARMY_RULES.onDestroyed(this, u, fell);
    }
    // 19.04 — and a leader whose last model has fallen stops granting anything
    this.refreshAttached(u);
    return { slain };
  }

  /* ---------------- charge ---------------- */
  // 11.04 — a charge target must be "within the maximum distance" of the charging unit,
  // so the roll must cover the FULL distance to it, not the distance less engagement range.
  chargeNeed(u, targets) { return Math.max(0, Math.max(...targets.map(t => this.gap(u, t)))); }

  /* C6 — 11.02: the Charge roll is made BEFORE targets are chosen.
   *
   * This is the ordering change from 10th edition, and it is not cosmetic. Under
   * the old sequence you declared a target and then found out whether you reached
   * it, so a charge was a bet on a known number. Here the 2D6 is on the table
   * first and you then commit to whatever it can actually reach — which makes a
   * long charge a discovery rather than a gamble, and lets a good roll be spent
   * on a better target than the one you would have declared blind.
   *
   * The flow is rollCharge() -> reachableChargeTargets() -> commitCharge().
   * declareCharge() remains as the one-shot form for headless drivers.
   */
  rollCharge(u) {
    if (!this.canCharge(u)) return { err: 'this unit cannot charge' };
    if (u.chargeRoll) return { err: 'this unit has already made its charge roll' };
    let a = d6(this.rand), b = d6(this.rand);
    u.chargeBonus = this.rules ? ARMY_RULES.chargeBonus(this, u) : 0;
    u.chargeDice = [a, b];
    u.chargeRoll = a + b + u.chargeBonus;
    u.chargeAttempted = true;
    if (this.rules) u.chargeRerolled = false;
    if (this.rules && ARMY_RULES.chargeReroll(this, u) && !this.reachableChargeTargets(u).length) {
      const was = a + b;
      a = d6(this.rand); b = d6(this.rand);
      u.chargeRerolled = true;                    // a die is never rolled a third time (15.02 checks this)
      u.chargeDice = [a, b]; u.chargeRoll = a + b + u.chargeBonus;
      this.say('p' + u.owner, `<b>${u.name}</b> re-rolls the charge (${was} reached nothing).`);
    }
    const reach = this.reachableChargeTargets(u);
    this.say('p' + u.owner,
      `<b>${u.name}</b> charge roll — <span class="dice">2D6 = ${a}+${b}${u.chargeBonus ? '+' + u.chargeBonus : ''} = ${u.chargeRoll}"</span> — `
      + (reach.length ? `can reach ${reach.map(t => t.name).join(', ')}`
                      : 'nothing is within that distance'));
    return { roll: u.chargeRoll, a, b, reachable: reach };
  }

  /** Targets the roll already on the table can actually cover (11.04). */
  /* 11.03 — what this roll can ACTUALLY charge.
     ---------------------------------------------------------------------
     This used to filter on straight-line distance alone, which offered targets
     the charge could not legally complete: commitCharge also needs chargeEnd()
     to find a landing position, and there may be none within the roll that ends
     in Engagement Range without overlapping a unit, leaving the board or
     crossing dense terrain. The unit was told it could reach something and then
     refused when it tried -- "no room to complete the charge" -- which is the
     same affordance-versus-rule split the stratagem panel had, one layer down.

     tools/validate.js found it as CHARGE_DISAGREE: 8 in six games, always a
     vehicle or a big base charging into a crowd or across a ruin.

     The distance test stays as a cheap pre-filter so the expensive search only
     runs on targets that are plausibly in reach. */
  reachableChargeTargets(u) {
    const roll = u.chargeRoll || 0;
    return this.chargeTargets(u).filter(t =>
      this.gap(u, t) <= roll && !!this.chargeEnd(u, [t], roll));
  }

  /**
   * Where a charging unit can actually end up.
   *
   * 11.04 asks only that the move ends within Engagement Range of EVERY
   * declared target, is no longer than the roll, and is somewhere the unit can
   * legally stand. It does not say the unit must approach in a straight line.
   *
   * The previous version tried exactly one point -- straight down the line to
   * the first target -- and failed the whole charge if that single spot was
   * occupied. Measured over 25 games that refused 31% of charges whose roll was
   * long enough, which is not what happens on a table: a real player comes in at
   * an angle, or slides along the target's facing, and models filter into gaps
   * one at a time.
   *
   * This searches instead. It cannot model per-model filtering -- that needs the
   * unit to stop being one footprint -- so it remains stricter than the tabletop
   * where a gap is narrower than the whole unit. But it no longer refuses a
   * charge that any competent player would simply walk around into.
   *
   * The straight-line point is tried FIRST, so every charge that worked before
   * still ends in the same place; the search only adds answers where there
   * previously were none.
   */
  chargeEnd(u, targets, roll) {
    const inRangeOfAll = (x, y) => {
      const fp = this.fpFrom(u, x, y);
      return targets.every(t => this.fpSepBetween(fp, t) <= ENGAGEMENT_RANGE);
    };
    const legal = (x, y) =>
      dist(u, { x, y }) <= roll + 1e-6 && inRangeOfAll(x, y) &&
      !this.canStandAt(u, x, y, { allowEngage: true }) &&
      !this.pathCrossesDense(u, u.x, u.y, x, y);

    const t = targets[0];
    const cands = [];
    const push = (x, y) => { if (legal(x, y)) cands.push({ x, y, d: dist(u, { x, y }) }); };

    // 1. straight at the primary target, as before
    const len = Math.hypot(t.x - u.x, t.y - u.y) || 1;
    const stop = dist(u, t) - this.fpSepBetween(u, t) + ENGAGEMENT_RANGE * 0.6;
    let nx = t.x - (t.x - u.x) / len * stop, ny = t.y - (t.y - u.y) / len * stop;
    const travelled = dist(u, { x: nx, y: ny });
    if (travelled > roll) { const k = roll / travelled; nx = u.x + (nx - u.x) * k; ny = u.y + (ny - u.y) * k; }
    push(nx, ny);
    if (cands.length) return cands[0];

    /* 2. a ring around the primary target: come at it from any bearing, at a few
          standoffs. This is what "walk around into contact" looks like when the
          unit is a single footprint. */
    const base = dist(u, t) - this.fpSepBetween(u, t);   // centre-to-centre at contact
    for (const pad of [0.6, 0.3, 0.9, 0.0]) {
      const r = base + ENGAGEMENT_RANGE * pad;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        push(t.x + Math.cos(a) * r, t.y + Math.sin(a) * r);
      }
      if (cands.length) break;
    }
    if (!cands.length) return null;
    // the shortest legal move, so a charge does not wander further than it must
    cands.sort((a, b) => a.d - b.d);
    return cands[0];
  }

  commitCharge(u, targets) {
    if (!u.chargeRoll) return { err: 'roll the charge first' };
    if (u.charged) return { err: 'this unit has already charged' };
    if (!targets || !targets.length) return { err: 'choose at least one target' };
    const roll = u.chargeRoll;
    const need = this.chargeNeed(u, targets);
    // 11.04 — the move must end within Engagement Range of EVERY declared target,
    // so one unreachable target invalidates the whole declaration.
    if (need > roll) {
      return { err: `the charge roll of ${roll}" does not cover ${need.toFixed(1)}"`, roll, need };
    }
    const end = this.chargeEnd(u, targets, roll);
    if (!end) {
      return { err: 'no room to complete the charge — nowhere within ' + roll
                    + '" ends in Engagement Range of every target', roll, need };
    }
    u.x = end.x; u.y = end.y; u.charged = true;
    this.say('p' + u.owner,
      `<b>${u.name}</b> charges ${targets.map(x => x.name).join(', ')} — `
      + `<span class="dice">${roll}" covers ${need.toFixed(1)}"</span> — <b>SUCCESS</b>`);
    if (this.rules) ARMY_RULES.onCharge(this, u, targets);
    return { ok: true, roll, need, a: u.chargeDice[0], b: u.chargeDice[1] };
  }

  /** Roll and commit in one call. The declaration is made blind, so this is the
   *  10th-edition sequence and is kept only for headless drivers and save-compat. */
  declareCharge(u, targets) {
    const r = this.rollCharge(u);
    if (r.err) return r;
    const c = this.commitCharge(u, targets);
    if (c.err && c.roll !== undefined) {
      this.say('p' + u.owner,
        `<b>${u.name}</b> charges ${targets.map(t => t.name).join(', ')} — `
        + `<span class="dice">2D6 = ${r.a}+${r.b} = ${r.roll}, needed ${c.need.toFixed(1)}"</span> — failed`);
      return { ok: false, roll: r.roll, need: c.need, a: r.a, b: r.b };
    }
    return c.err ? c : Object.assign({ ok: true }, c);
  }

  /* ---------------- stratagems ---------------- */
  /* =====================================================================
     15 — STRATAGEMS
     ---------------------------------------------------------------------
     This was a CP sink: useStratagem found the entry, checked the cost,
     subtracted it, printed a line and resolved nothing. Every stratagem in
     the game was cosmetic, and the list itself was eight invented 10th-
     edition entries rather than the eleven core ones 15.02-15.12 name.

     15.01's sequence is: select targets, pay, resolve. Its two restrictions
     -- the same stratagem not twice in a phase, and not two stratagems on
     the same unit in a phase -- are enforced here rather than per stratagem,
     because they apply to all of them.

     `ctx` carries what the stratagem's TARGET line asks for: {unit}, or
     {unit, target}, or nothing. A stratagem whose window has passed, or whose
     target does not qualify, is refused with the reason.
     ===================================================================== */
  stratKey(player, id) { return player + ':' + id; }

  /** 15.01 — may this player use this stratagem right now? Error, or null. */
  canStratagem(id, player, ctx = {}) {
    const s = STRATAGEMS.find(x => x.id === id);
    if (!s) return 'unknown stratagem';
    if (this.gameOver || this.phase === 'deploy') return 'not during deployment';
    if (this.cp[player] < s.cp) return `not enough CP (${s.cp} needed)`;
    if (s.phase !== 'any' && s.phase !== this.phase) return `only in the ${s.phase} phase`;
    if (s.when === 'own' && player !== this.activePlayer) return 'only in your own turn';
    if (s.when === 'foe' && player === this.activePlayer) return "only in your opponent's turn";
    this.stratUsed = this.stratUsed || {};
    if (this.stratUsed[this.stratKey(player, id)]) return 'already used this phase (15.01)';
    if (id === 'insane' && (this.insaneUsed || {})[player]) return 'once per battle (15.04)';
    if (id === 'ingress' && this.round < 2) return 'not during the first battle round (15.07)';
    const u = ctx.unit;
    if (u) {
      if (u.owner !== player) return 'not your unit';
      this.stratTargets = this.stratTargets || {};
      if (this.stratTargets[u.uid]) return 'that unit already used a stratagem this phase (15.01)';
    }
    return this.stratLegal(id, player, ctx);
  }

  /** Each stratagem's own TARGET and RESTRICTIONS clause. */
  stratLegal(id, player, ctx) {
    const u = ctx.unit;
    const need = what => (u ? null : `select a ${what} first`);
    switch (id) {
      case 'reroll':
        if (!u) return 'select the unit whose roll you are re-rolling';
        if (!u.chargeRoll && !u.advanceRoll && !u.lastHazard) return 'that unit has no roll to re-roll';
        return null;
      case 'epic':
        return need('CHARACTER') || (u.def.kw.includes('CHARACTER') ? null : 'CHARACTER units only');
      case 'insane':
        return need('unit');
      case 'explosives': {
        const e = need('GRENADES unit'); if (e) return e;
        if (!u.def.kw.some(k => /GRENADES|EXPLOSIVES/i.test(k))) return 'GRENADES/EXPLOSIVES units only';
        if (this.isEngaged(u)) return 'that unit is engaged';
        if (u.moveMode === 'advance') return 'it Advanced this turn';
        if (!ctx.target) return 'select an enemy unit within 8"';
        if (this.gap(u, ctx.target) > 8) return 'the target is more than 8" away';
        return null;
      }
      case 'crushing': {
        const e = need('MONSTER/VEHICLE'); if (e) return e;
        if (!this.isBulk(u)) return 'MONSTER/VEHICLE units only';
        if (!u.charged) return 'it did not charge this phase';
        if (!this.engagedWith(u).length) return 'it is not engaged with anything';
        return null;
      }
      case 'ingress':
        return need('reserves unit') || (u.inReserve && !this.isAircraft(u)
          ? null : 'a unit in strategic reserves, excluding AIRCRAFT');
      case 'overwatch': {
        const e = need('unit'); if (e) return e;
        if (u.def.kw.includes('TITANIC')) return 'not a TITANIC unit';
        if (this.isEngaged(u)) return 'that unit is engaged';
        if (!ctx.target) return 'select a target within 24"';
        if (this.gap(u, ctx.target) > 24) return 'the target is more than 24" away';
        if (!this.hasLos(u, ctx.target)) return 'the target is not visible';
        return null;
      }
      case 'smoke':
        return need('SMOKE unit') || (u.def.kw.includes('SMOKE') ? null : 'SMOKE units only');
      case 'heroic': {
        const e = need('unit'); if (e) return e;
        if (this.isEngaged(u)) return 'that unit is already engaged';
        if (u.def.kw.includes('VEHICLE') &&
            !(u.def.kw.includes('CHARACTER') || u.def.kw.includes('WALKER')))
          return 'a VEHICLE may only do this if it is a CHARACTER or WALKER';
        if (!this.live(1 - player).some(e2 => this.gap(u, e2) <= 12))
          return 'no enemy unit within 12"';
        return null;
      }
      case 'counter':
        return need('unit') || (this.canFight(u) ? null : 'that unit is not eligible to fight');
      default:
        return null;
    }
  }

  /** 15.01 — select, pay, resolve. */
  useStratagem(id, player, ctx = {}) {
    const s = STRATAGEMS.find(x => x.id === id);
    const err = this.canStratagem(id, player, ctx);
    if (err) return err;
    /* canStratagem cannot see everything. A few resolvers do their own late
       check and refuse -- Fire Overwatch on a unit with no gun it can fire, or a
       Raze action the mission does not offer -- and the cost used to be paid
       before that could happen. The player was charged the CP, the once-per-
       battle flag was burned, an error came back, and nothing occurred.
       tools/validate.js found it as STRAT_CP_LEAK.

       So the spend is provisional until the resolver commits to it. Rolling the
       whole thing back is the general fix: a resolver added later inherits it
       without having to remember. */
    const cpBefore = this.cp[player];
    this.stratUsed = this.stratUsed || {};
    const key = this.stratKey(player, id);
    const usedBefore = this.stratUsed[key];
    const targetedBefore = ctx.unit && this.stratTargets && this.stratTargets[ctx.unit.uid];

    this.cp[player] -= s.cp;
    this.stratUsed[key] = true;
    if (ctx.unit) (this.stratTargets = this.stratTargets || {})[ctx.unit.uid] = true;
    const out = this.resolveStratagem(id, player, ctx);
    if (out) {
      this.cp[player] = cpBefore;
      if (usedBefore === undefined) delete this.stratUsed[key]; else this.stratUsed[key] = usedBefore;
      if (ctx.unit && this.stratTargets) {
        if (targetedBefore === undefined) delete this.stratTargets[ctx.unit.uid];
        else this.stratTargets[ctx.unit.uid] = targetedBefore;
      }
      return out;
    }
    // announced only once it has actually happened
    this.say('p' + player, `<b>${s.name}</b> (${s.cp} CP)`);
    return null;
  }

  resolveStratagem(id, player, ctx) {
    const u = ctx.unit, t = ctx.target;
    switch (id) {
      case 'reroll': {                                        // 15.02
        if (this.rules && ((u.chargeRoll && u.chargeRerolled) || (!u.chargeRoll && u.advanceRoll && u.advanceRerolled)))
          return 'that roll has already been re-rolled';
        if (u.chargeRoll) {
          const a = d6(this.rand), b = d6(this.rand);
          u.chargeDice = [a, b]; u.chargeRoll = a + b + (u.chargeBonus || 0) - (u.skies ? Game.SKIES_COST : 0);
          this.say('p' + player, `<b>${u.name}</b> re-rolls the charge — <span class="dice">${a}+${b}</span> = ${u.chargeRoll}"`);
        } else if (u.advanceRoll) {
          u.advanceRoll = d6(this.rand);
          this.say('p' + player, `<b>${u.name}</b> re-rolls the Advance — <span class="dice">D6 = ${u.advanceRoll}</span>`);
        }
        return null;
      }
      case 'epic':                                            // 15.03
        u.epicChallenge = true;
        this.say('p' + player, `<b>${u.name}</b>'s melee weapons have [PRECISION] this phase.`);
        return null;
      case 'insane':                                          // 15.04
        (this.insaneUsed = this.insaneUsed || {})[player] = true;
        u.autoPassShock = true;
        this.say('p' + player, `<b>${u.name}</b> will pass its battle-shock roll automatically.`);
        return null;
      case 'explosives': {                                    // 15.05
        let mw = 0; const rolls = [];
        for (let i = 0; i < 6; i++) { const r = d6(this.rand); rolls.push(r); if (r >= 4) mw++; }
        this.say('p' + player, `Explosives at <b>${t.name}</b>: <span class="dice">${rolls.join(', ')}</span> — ${mw} mortal wound(s)`);
        if (mw) this.applyDamage(t, [], mw);
        return null;
      }
      case 'crushing': {                                      // 15.06
        const foe = this.engagedWith(u)[0];
        const dice = Math.max(1, u.def.t | 0);
        let self = 0, them = 0; const rolls = [];
        for (let i = 0; i < dice; i++) {
          const r = d6(this.rand); rolls.push(r);
          if (r === 1) self++; else if (r >= 5) them++;
        }
        them = Math.min(6, them); self = Math.min(6, self);
        this.say('p' + player, `Crushing Impact on <b>${foe.name}</b>: <span class="dice">${rolls.join(', ')}</span> — `
          + `${them} mortal wound(s) to them, ${self} to <b>${u.name}</b>`);
        if (them) this.applyDamage(foe, [], them);
        if (self) this.applyDamage(u, [], self);
        return null;
      }
      case 'ingress':                                         // 15.07
        u.rapidIngress = true;                 // the caller then places it
        this.say('p' + player, `<b>${u.name}</b> may make an ingress move now (15.07).`);
        return null;
      case 'overwatch': {                                     // 15.08 + 15.09
        u.snapShooting = true;
        /* 15.09 is its own shooting type ("ELIGIBLE IF: as stated in the rule
           allowing this shooting type"), so it does NOT go through 10.02's
           selection — weaponUsable would ask shootType(), which answers null
           outside the Shooting phase and left an Overwatch with no guns. Every
           ranged weapon fires, minus a [ONE SHOT] already spent. */
        const weps = (u.def.weapons || []).filter(w => w.type === 'R' &&
          !(hasKw(w, 'One Shot') && u.oneShotUsed && u.oneShotUsed[w.n]));
        if (!weps.length) { u.snapShooting = false; return 'that unit has no ranged weapon it can fire'; }
        this.resolveAttacks(u, t, weps, false);
        u.snapShooting = false;
        u.shot = true;
        return null;
      }
      case 'smoke':                                           // 15.10
        u.smokescreen = this.phase;
        this.say('p' + player, `<b>${u.name}</b> is veiled in smoke — cover until the end of the phase.`);
        return null;
      case 'heroic':                                          // 15.11
        u.heroicCharge = true;
        this.say('p' + player, `<b>${u.name}</b> may resolve a charge now (15.11).`);
        return null;
      case 'counter':                                         // 15.12
        u.counterOffensive = true;
        this.say('p' + player, `<b>${u.name}</b> has Fights First and fights next.`);
        return null;
      default:
        return null;
    }
  }

  /* ---------------- raze (Scorched Earth) ---------------- */
  raze(u, obj) {
    if (!this.mission.raze) return 'this mission has no Raze action';
    if (this.round < 3) return 'Raze is only available from Battle Round 3';
    if (obj.razed) return 'already razed';
    if (obj.held !== u.owner) return 'you do not control that objective';
    if (this.inZone(obj.x, obj.y, u.owner)) return 'cannot raze an objective in your own zone';
    obj.razed = true; obj.held = null;
    this.vp[u.owner] += 5;
    this.say('p' + u.owner, `<b>${u.name}</b> razes an objective — +5 VP`);
    return null;
  }

  /* ---------------- undo ---------------- */
  snapshot() {
    const s = {
      units: this.units.map(Game.packUnit),
      objectives: this.objectives.map(o => Object.assign({}, o, { area: undefined, areaId: o.area.id })),
      vp: [...this.vp], cp: [...this.cp], round: this.round, phase: this.phase,
      activePlayer: this.activePlayer, deployTurn: this.deployTurn,
      killsThisTurn: [...this.killsThisTurn], log: this.log.slice()
    };
    this.undoStack.push(JSON.stringify(s));
    if (this.undoStack.length > 25) this.undoStack.shift();
  }
  undo() {
    if (!this.undoStack.length) return false;
    const s = JSON.parse(this.undoStack.pop());
    s.units.forEach((su, i) => Object.assign(this.units[i], su, { def: this.units[i].def }));
    Game.relink(this.units);
    this.objectives = s.objectives.map(o => Object.assign({}, o, { area: this.areas[o.areaId] }));
    this.vp = s.vp; this.cp = s.cp; this.round = s.round; this.phase = s.phase;
    this.activePlayer = s.activePlayer; this.deployTurn = s.deployTurn;
    this.killsThisTurn = s.killsThisTurn; this.log = s.log;
    return true;
  }

  /* ---------------- save / load ---------------- */
  serialise() {
    return JSON.stringify({
      w: this.w, h: this.h, pointsLimit: this.pointsLimit, maxRounds: this.maxRounds,
      missionId: this.mission.id, deployId: this.deployMap.id, layoutId: this.layout.id,
      armyNames: this.armyNames,
      units: this.units.map(Game.packUnit),
      objectives: this.objectives.map(o => Object.assign({}, o, { area: undefined, areaId: o.area.id })),
      vp: this.vp, cp: this.cp, round: this.round,
      killsPrevTurn: this.killsPrevTurn,
      primarySlugs: (this.primary || []).map(m => (m && m.slug) || null),
      missionState: (typeof MISSION_ACTIONS !== 'undefined') ? MISSION_ACTIONS.pack(this) : null,
      secState: this.secState || null,
      rules: this.rules || null,
      slate: this.slate || null,       // the rules update in force, for the same reason as `sight` below
      /* The count of turns played. Hidden (13.09) and every army rule that lasts "until the end of
         the next turn" are stamped with it, so a battle loaded without it forgot how old they were. */
      turnNo: this.turnNo || 0,
      phase: this.phase, activePlayer: this.activePlayer, firstPlayer: this.firstPlayer,
      deployTurn: this.deployTurn, log: this.log, gameOver: this.gameOver,
      /* 12.04 alternation state. Leaving this out made a battle saved during the
         Fight phase unplayable on resume: fightStep came back undefined, so
         fightStepOver() was false (undefined !== 'done') while canFightNow() was
         false for everyone (u.owner !== undefined). Nobody could swing and the
         phase never reported finished. Autosave runs constantly, so this was
         reachable simply by playing. */
      fightStep: this.fightStep, fightTurn: this.fightTurn, fightPassed: this.fightPassed,
      /* A seeded game must resume on the same stream, or a save/load in the
         middle of a replay silently forks it. */
      seed: this.seed,
      rngState: (this.rand && this.rand.getState) ? this.rand.getState() : null,
      thinkState: (this.thinkRand && this.thinkRand.getState) ? this.thinkRand.getState() : null,
      // the sight rule in force, so a resumed battle is not quietly played under the other one
      sight: this.sightRule(),
      /* The secondary DECK, not just the hand. deserialise used to rebuild it as
         `[SECONDARIES.slice(), SECONDARIES.slice()]` -- unshuffled and full --
         so resuming a battle silently reset which cards were left and in what
         order. Same class of bug as the fight state above: the visible part was
         saved and the sequencing behind it was not. Found chasing why a seeded
         game stopped replaying after a save. */
      secDeckIds: (this.secDeck || []).map(d => (d || []).map(c => c && c.id).filter(Boolean)),
      killsThisTurn: [...(this.killsThisTurn || [0, 0])],
      primaryScoredThisTurn: [...(this.primaryScoredThisTurn || [0, 0])],
      secIds: this.secondaries.map(a => a.map(s => s.id))
    });
  }
  static deserialise(json) {
    const s = JSON.parse(json);
    const g = Object.create(Game.prototype);
    Object.assign(g, s);
    g.mission   = MISSIONS.find(m => m.id === s.missionId);
    g.deployMap = DEPLOYMENTS.find(d => d.id === s.deployId);
    g.layout    = TERRAIN_LAYOUTS.find(l => l.id === s.layoutId);
    g.zones = g.deployMap.zones(g.w, g.h);
    g.areas = Game.prototype.scaleAreas.call(g, g.layout.areas);
    g._features = null;
    /* serialise() writes `areaId` and blanks `area`, so reading `o.area.id` here
       always found undefined and fell through to areas[0] -- every objective on
       the board was remapped onto the SAME terrain area on resume, which breaks
       14.02 level of control and with it every primary and several secondaries.
       Silent, because the objectives keep their own x/y and still render in the
       right places; only the area they belong to is wrong. */
    g.objectives.forEach(o => {
      const id = (o.areaId != null) ? o.areaId : (o.area && o.area.id != null ? o.area.id : 0);
      o.area = g.areas[id] || g.areas[0];
    });
    g.units.forEach(u => {
      u.def = Game.findDef(u.defId);
      if (!u.groups || !u.groups.length) Game.initGroups(u); else Game.syncUnit(u);
    });
    // restore attachments, then rebuild each host's combined datasheet (19.03)
    Game.relink(g.units, g);
    g.units.forEach(u => {
      (u.leaders || []).forEach(l => { if (l.def) u.def = Game.mergeDef(u.def, l); });
    });
    g.secondaries = s.secIds.map(ids => ids.map(id => SECONDARIES.find(x => x.id === id)).filter(Boolean));
    g.secDeck = (s.secDeckIds || []).length
      ? s.secDeckIds.map(ids => ids.map(id => SECONDARIES.find(x => x.id === id)).filter(Boolean))
      : [SECONDARIES.slice(), SECONDARIES.slice()];
    g.killsThisTurn = Array.isArray(s.killsThisTurn) ? s.killsThisTurn.slice() : [0, 0];
    g.primaryScoredThisTurn = Array.isArray(s.primaryScoredThisTurn) ? s.primaryScoredThisTurn.slice() : [0, 0];
    g.killsPrevTurn = g.killsPrevTurn || [0, 0];
    // saves written before the fight state was persisted: land somewhere legal
    // rather than in the undefined limbo described in serialise()
    g.rand = (s.seed == null) ? Math.random : makeRng(s.seed);
    if (s.rngState != null && g.rand.setState) g.rand.setState(s.rngState);
    g.thinkRand = (s.seed == null) ? Math.random : makeRng((s.seed ^ 0x5bd1e995) >>> 0);
    if (s.thinkState != null && g.thinkRand.setState) g.thinkRand.setState(s.thinkState);
    if (g.fightStep == null) g.fightStep = (g.phase === 'fight') ? 'remaining' : 'done';
    if (g.fightTurn == null) g.fightTurn = g.activePlayer || 0;
    if (!Array.isArray(g.fightPassed)) g.fightPassed = [false, false];
    g.primaryLog = [[], []];
    g.primary = (s.primarySlugs || [null, null]).map(
      slug => (slug && typeof PRIMARY !== 'undefined' && PRIMARY.data)
              ? PRIMARY.data.missions[slug] : null);
    if (typeof MISSION_ACTIONS !== 'undefined') MISSION_ACTIONS.unpack(g, s.missionState);
    g.secState = s.secState || [null, null];
    g.rules = s.rules || null;
    g.slate = s.slate || null;
    g.turnNo = s.turnNo || 0;
    g.secLog = [[], []];
    g.actionsThisPhase = [[], []];
    g.actionsThisTurn = [[], []];
    g.killLog = [[], []];
    g.undoStack = [];
    return g;
  }
}

/* A.08 — "When a model is destroyed, first resolve any rules that are triggered when it is
   destroyed, then it is removed... if the model was destroyed as the result of an attack... those
   rules are only resolved and that model is only removed after the attacking unit's attacks have
   been resolved." So a Deadly Demise roll waits for the end of the attack sequence that caused it.
   resolveMelee resolves each weapon through resolveAttacks; the count of open sequences tells the
   army-rules module when the outermost one has closed. */
for (const name of ['resolveAttacks', 'resolveMelee']) {
  const inner = Game.prototype[name];
  if (typeof inner !== 'function') continue;
  Game.prototype[name] = function (...args) {
    this._attacking = (this._attacking || 0) + 1;
    try { return inner.apply(this, args); }
    finally {
      this._attacking--;
      if (!this._attacking && this.rules && typeof ARMY_RULES !== 'undefined') ARMY_RULES.flushDestroyed(this);
    }
  };
}
