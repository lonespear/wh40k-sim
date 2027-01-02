/* =====================================================================
   secondaries.js — real secondary mission scoring
   ---------------------------------------------------------------------
   18 cards, hand-transcribed from the images into
   data/missions/secondaries.json. Each card scores in one of two ways
   depending on how it was taken at list building:

     FIXED     you name your missions up front and keep them all battle.
               Only four cards are Fixed-eligible.
     TACTICAL  you draw from a deck, score, discard and redraw.

   The same card carries a different condition and a different VP value in
   each mode, which is why every block is tagged `mode: fixed | tactical`.

   As with the primaries, clause TEXT is compiled here against a table of
   explicit patterns rather than the transcription targeting an invented
   condition language. Unmatched clauses are reported, never silently zero.
   ===================================================================== */

const SECONDARY = (() => {

  let DATA = null;

  async function load() {
    if (DATA) return DATA;
    try {
      const r = await fetch('data/missions/secondaries.json');
      if (!r.ok) return null;
      DATA = await r.json();
    } catch (e) { return null; }
    return DATA;
  }
  function loadSync(doc) { DATA = doc; return DATA; }

  const list = () => (DATA ? Object.values(DATA.missions) : []);
  const fixedEligible = () => list().filter(m => m.blocks.some(b => b.mode === 'fixed'));

  /* ------------------------------------------------------------------
     Context — the secondaries ask about rather different things from the
     primaries: unit counts by keyword, board geography, and the tokens
     their own actions place.
     ------------------------------------------------------------------ */
  const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const num = w => (N[String(w).toLowerCase()] != null ? N[String(w).toLowerCase()] : +w);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  /** Units that count for board-presence conditions (15.xx / card text). */
  const counts = (g, u) => !u.dead && u.deployed && !u.battleShocked &&
                           !(u.def.kw || []).map(k => k.toUpperCase()).includes('AIRCRAFT');

  function inTerritory(g, pt, player) {
    return player === 0 ? pt.y < g.h / 2 : pt.y >= g.h / 2;
  }
  function whollyInTerritory(g, u, player) {
    return player === 0 ? (u.y + u.radius) < g.h / 2 : (u.y - u.radius) >= g.h / 2;
  }
  function whollyInZone(g, u, player) {
    // conservative: the blob's extremes must all be inside the polygon
    const r = u.radius * 0.71;
    return [[0, 0], [r, r], [-r, r], [r, -r], [-r, -r]]
      .every(([dx, dy]) => g.inZone(u.x + dx, u.y + dy, player));
  }
  function quarter(g, u) { return (u.x < g.w / 2 ? 0 : 1) + (u.y < g.h / 2 ? 0 : 2); }
  function whollyInQuarter(g, u, q) {
    const left = q % 2 === 0, top = q < 2;
    return (left ? u.x + u.radius < g.w / 2 : u.x - u.radius >= g.w / 2) &&
           (top  ? u.y + u.radius < g.h / 2 : u.y - u.radius >= g.h / 2);
  }
  /** No Man's Land: outside both deployment zones. */
  const inNoMansLand = (g, u) => !whollyInZone(g, u, 0) && !whollyInZone(g, u, 1) &&
                                 !g.inZone(u.x, u.y, 0) && !g.inZone(u.x, u.y, 1);
  const edgeDist = (g, u) => Math.min(u.x, u.y, g.w - u.x, g.h - u.y) - u.radius;

  function context(g, p) {
    const opp = 1 - p;
    const live = g.objectives.filter(o => !o.razed);
    const ms = (g.missionState && g.missionState[p]) || null;
    return {
      g, p, opp, objs: live,
      mine: live.filter(o => o.held === p),
      homeMine: live.find(o => o.kind === 'home' && o.homeOf === p) || null,
      homeOpp: live.find(o => o.kind === 'home' && o.homeOf === opp) || null,
      exclHome: l => l.filter(o => !(o.kind === 'home' && o.homeOf === p)),
      myUnits: g.live(p).filter(u => counts(g, u)),
      foeUnits: g.live(opp).filter(u => counts(g, u)),
      killed: g.killLog[p] || [],
      killsThisTurn: g.killsThisTurn[p] || 0,
      ms,
      sec: (g.secState && g.secState[p]) || null
    };
  }

  /* ------------------------------------------------------------------
     Clause patterns. Boolean = a flat condition; array = an 'each'.
     ------------------------------------------------------------------ */
  const PATTERNS = [
    // ---- kills by profile ----
    [/^for each enemy unit with a starting strength of (\d+) or more that is destroyed this turn/i,
     (c, _p, m) => c.killed.filter(k => (k.def.models || 1) >= +m[1])],
    [/^(\w+) or more enemy units with a starting strength of (\d+) or more were destroyed this turn/i,
     (c, _p, m) => c.killed.filter(k => (k.def.models || 1) >= +m[2]).length >= num(m[1])],

    [/^for each enemy model with a wounds characteristic of (\d+) or more that is destroyed this turn/i,
     (c, _p, m) => c.killed.filter(k => (k.def.w || 1) >= +m[1])],
    [/^(\w+) or more enemy models with a wounds characteristic of (\d+) or more were destroyed this turn/i,
     (c, _p, m) => c.killed.filter(k => (k.def.w || 1) >= +m[2]).length >= num(m[1])],

    [/^for each enemy character model destroyed this turn/i,
     c => c.killed.filter(k => (k.def.kw || []).includes('CHARACTER'))],
    [/^for each of those models with a w of (\d+) or more/i,
     (c, prev, m) => (prev || []).filter(k => (k.def.w || 1) >= +m[1])],
    [/^(\w+) or more enemy character models were destroyed this turn/i,
     (c, _p, m) => c.killed.filter(k => (k.def.kw || []).includes('CHARACTER')).length >= num(m[1])],
    [/^all enemy character models have been destroyed during the battle/i,
     c => {
       const all = c.g.units.filter(u => u.owner === c.opp && (u.def.kw || []).includes('CHARACTER'));
       return all.length > 0 && all.every(u => u.dead);
     }],

    [/^for each enemy unit destroyed this turn/i, c => c.killed.slice()],
    [/^for each enemy unit that started the turn within range of (\w+) or more objectives and is destroyed/i,
     c => c.killed.filter(k => k.startedTurnOnObjective)],

    // ---- board presence ----
    [/^you have a presence in (\w+) table quarters/i,
     (c, _p, m) => {
       const q = new Set();
       for (const u of c.myUnits) {
         if (dist(u, { x: c.g.w / 2, y: c.g.h / 2 }) - u.radius <= 6) continue;
         const k = quarter(c.g, u);
         if (whollyInQuarter(c.g, u, k)) q.add(k);
       }
       return q.size >= num(m[1]);
     }],

    [/^for each friendly unit \(excluding aircraft and battle-shocked units\) wholly within your opponent'?s deployment zone/i,
     c => c.myUnits.filter(u => whollyInZone(c.g, u, c.opp))],

    [/^there are more friendly units than enemy units \(excluding aircraft and battle-shocked units\) wholly within no man'?s land/i,
     c => c.myUnits.filter(u => inNoMansLand(c.g, u)).length >
          c.foeUnits.filter(u => inNoMansLand(c.g, u)).length],

    [/^one or more friendly units \(excluding aircraft and battle-shocked units\) are within 3" of the centre of the battlefield, and no enemy units are within (\d+)" of the centre/i,
     (c, _p, m) => {
       const mid = { x: c.g.w / 2, y: c.g.h / 2 };
       const near = (u, r) => dist(u, mid) - u.radius <= r;
       return c.myUnits.some(u => near(u, 3)) && !c.foeUnits.some(u => near(u, +m[1]));
     }],

    [/^one or more friendly units \(excluding aircraft and battle-shocked units\) are within 6" of one or more battlefield edges and not within your territory/i,
     c => c.myUnits.some(u => edgeDist(c.g, u) <= 6 && !whollyInTerritory(c.g, u, c.p))],

    [/^two or more friendly units \(excluding aircraft and battle-shocked units\) are within 6" of opposite battlefield edges and one or more of those units is not within your territory/i,
     c => {
       const near = c.myUnits.filter(u => edgeDist(c.g, u) <= 6);
       const side = u => {
         const d = [u.x, c.g.w - u.x, u.y, c.g.h - u.y];
         return d.indexOf(Math.min(...d));            // 0/1 = left/right, 2/3 = top/bottom
       };
       const sides = new Set(near.map(side));
       const opposite = (sides.has(0) && sides.has(1)) || (sides.has(2) && sides.has(3));
       return opposite && near.some(u => !whollyInTerritory(c.g, u, c.p));
     }],

    // ---- objective control ----
    [/^you control your tempting target/i,
     c => !!(c.sec && c.sec.temptingTarget != null &&
             c.objs.some(o => o.id === c.sec.temptingTarget && o.held === c.p))],
    [/^you control your home objective/i, c => !!(c.homeMine && c.homeMine.held === c.p)],
    [/^no enemy units are within your deployment zone/i,
     c => !c.foeUnits.some(u => c.g.inZone(u.x, u.y, c.p))],
    [/^you control your opponent'?s home objective and\/or each expansion objective/i,
     c => (!!(c.homeOpp && c.homeOpp.held === c.p)) ||
          (c.objs.filter(o => o.kind === 'noman').every(o => o.held === c.p) &&
           c.objs.some(o => o.kind === 'noman'))],
    [/^you control (\w+) or more objectives within no man'?s land \(excluding your home objective\)/i,
     (c, _p, m) => c.exclHome(c.mine).filter(o => o.kind !== 'home').length >= num(m[1])],
    [/^for each objective guarded by your army/i,
     c => (c.sec ? c.sec.guarded.filter(id => {
       const o = c.objs.find(x => x.id === id); return o && o.held === c.p;
     }) : [])],

    // ---- beacon ----
    [/^your beacon unit is on the battlefield and not within your deployment zone/i,
     c => { const u = beacon(c); return !!u && !c.g.inZone(u.x, u.y, c.p); }],
    [/^your beacon unit is on the battlefield and not within your territory/i,
     c => { const u = beacon(c); return !!u && !whollyInTerritory(c.g, u, c.p); }],

    // ---- this card's own objective actions ----
    [/^(\w+) objective was cleansed by your army this turn/i,
     c => (c.sec ? c.sec.cleansedThisTurn.length : 0) === 1],
    [/^(\w+) or more objectives were cleansed by your army this turn/i,
     (c, _p, m) => (c.sec ? c.sec.cleansedThisTurn.length : 0) >= num(m[1])],
    [/^a terrain area was plundered this turn/i,
     c => !!(c.sec && c.sec.plunderedThisTurn > 0)]
  ];

  const beacon = c => {
    if (!c.sec || c.sec.beacon == null) return null;
    const u = c.g.units.find(x => x.uid === c.sec.beacon);
    return (u && !u.dead && u.deployed) ? u : null;
  };

  /* Remembered per clause text. The AI asks what a card would score from every square a unit
     might stand on (js/ai.js, H12), and matching each clause against every pattern each time
     was most of the cost of asking. */
  const COMPILED = new Map();
  function compile(text) {
    const t = String(text || '').trim();
    if (COMPILED.has(t)) return COMPILED.get(t);
    let out = null;
    for (const [re, fn] of PATTERNS) {
      const m = re.exec(t);
      if (m) { out = (c, prev) => fn(c, prev, m); break; }
    }
    COMPILED.set(t, out);
    return out;
  }

  /* ------------------------------------------------------------------
     Scoring one card for one player at one trigger.
     ------------------------------------------------------------------ */
  function scoreCard(g, p, card, mode, trigger) {
    const c = context(g, p);
    let vp = 0;
    const lines = [], unscored = [];
    for (const b of card.blocks) {
      if (b.mode !== mode) continue;
      /* A `continuous` block ("while this card is active") has no moment of
         its own, so it is scored alongside whatever moment is being resolved --
         but endTurn resolves TWO in a row for the same player, `end-of-turn`
         then `end-of-any-turn`, and the block was matching both. Every
         continuous block paid out twice a turn. Pin it to one of them. */
      const continuous = b.trigger === 'continuous' && trigger === 'end-of-turn';
      if (b.trigger !== trigger && !continuous) continue;
      if (!(b.rounds || []).includes(g.round)) continue;

      let prev = null, orBest = null;
      for (const cl of b.clauses) {
        const fn = compile(cl.text);
        if (!fn) { unscored.push(cl.text); continue; }
        let r;
        try { r = fn(c, prev); } catch (e) { unscored.push(cl.text); continue; }
        const n = Array.isArray(r) ? r.length : (r ? 1 : 0);
        if (Array.isArray(r)) prev = r;

        if (cl.kind === 'each' || cl.kind === 'plus') {
          let got = cl.vp * n;
          if (cl.max != null) got = Math.min(got, cl.max);      // the MAX NVP badge
          if (got) { vp += got; lines.push({ text: cl.text, vp: got, n }); }
        } else if (cl.kind === 'or') {
          if (n && (orBest == null || cl.vp > orBest.vp)) orBest = { text: cl.text, vp: cl.vp };
        } else if (n) {
          vp += cl.vp; lines.push({ text: cl.text, vp: cl.vp });
        }
      }
      if (orBest) { vp += orBest.vp; lines.push(orBest); }
    }
    return { vp, lines, unscored };
  }

  /** Score every active card for this player. Tactical cards discard when they score. */
  function score(g, p, trigger) {
    const st = g.secState && g.secState[p];
    if (!st || !DATA) return { vp: 0, lines: [], unscored: [], scored: [] };
    let vp = 0;
    const lines = [], unscored = [], scored = [];
    for (const slug of st.active.slice()) {
      const card = DATA.missions[slug];
      if (!card) continue;
      const r = scoreCard(g, p, card, st.mode, trigger);
      vp += r.vp;
      r.lines.forEach(l => lines.push({ ...l, card: card.name }));
      r.unscored.forEach(u => unscored.push(u));
      if (r.vp > 0) scored.push({ slug, name: card.name, vp: r.vp });
    }
    return { vp, lines, unscored, scored };
  }

  function report() {
    if (!DATA) return null;
    const out = { total: 0, matched: 0, unmatched: [], missions: {} };
    for (const [slug, m] of Object.entries(DATA.missions)) {
      let t = 0, ok = 0;
      for (const b of m.blocks) for (const cl of b.clauses) {
        t++; out.total++;
        if (compile(cl.text)) { ok++; out.matched++; }
        else out.unmatched.push({ mission: slug, text: cl.text });
      }
      out.missions[slug] = { total: t, matched: ok };
    }
    return out;
  }

  return { load, loadSync, list, fixedEligible, score, scoreCard, compile, report,
           get data() { return DATA; } };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SECONDARY;
