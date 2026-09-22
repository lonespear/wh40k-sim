/* =====================================================================
   layouts.js — the real, published terrain layouts
   ---------------------------------------------------------------------
   The eight layouts in data.js are inventions: plausible boards written to
   exercise the engine. These are not. They are transcribed from the
   dimensioned layout cards in data/missions/layouts/with-measurements/,
   measured in pixels by tools/trace_layout.py and checked against the
   printed dimensions, then built by tools/build_layouts.py.

   data/missions/layouts.json carries each card twice: once in CARD
   coordinates (44x60 portrait, top-left origin, attacker along the top
   edge) for auditing against the image, and once in ENGINE coordinates
   (60x44 landscape, centre origin) under `engine`. Only the latter is
   used here — the conversion, including why it is a rotation and not a
   reflection, lives in build_layouts.py's `to_engine`.

   Two things these layouts have that the invented ones do not:

     * six typed objectives placed where the card puts them, rather than
       five placed where they felt right;
     * their own deployment zones. In 11th edition the terrain layout and
       the deployment map ship together, so a layout that states its zones
       overrides the separately chosen map (C9).

   Loading follows the same shape as primaries.js: fetch when served, and
   degrade to the built-in layouts when opened over file:// where fetch of
   a local file is blocked.
   ===================================================================== */

const LAYOUTS = (() => {

  let DATA = null;
  let added = [];

  /* The published cards are all 60x44 in engine orientation; the engine scales
     that to whatever board is in play, exactly as it does for data.js layouts. */
  function zoneFn(polys) {
    if (!polys || polys.length !== 2) return null;
    return (w, h) => polys.map(p => p.map(pt => ({ x: pt.x * w / 60, y: pt.y * h / 44 })));
  }

  function toLayout(slug, L) {
    const e = L.engine;
    if (!e || !e.areas || !e.areas.length) return null;
    const out = {
      id: 'card-' + slug,
      name: L.name,
      desc: `Published layout — ${L.you} vs ${L.opponent}, ${L.deployment}. `
          + `Six typed objectives; deployment zones come from the card.`,
      areas: e.areas,
      published: true,
      card: L.image || null,
      deployment: L.deployment,
      /* The layout is keyed on the UNORDERED pair of Force Dispositions, and
         each pairing offers three variants. Carrying the pair here is what lets
         Battle Setup show only the layouts the two armies could actually play. */
      dispositions: [L.you, L.opponent],
      variant: L.variant || null
    };
    const z = zoneFn(e.zones);
    if (z) out.zones = z;
    return out;
  }

  /** Append every published layout to TERRAIN_LAYOUTS. Idempotent. */
  function install(doc) {
    if (!doc || !doc.layouts) return 0;
    DATA = doc;
    if (typeof TERRAIN_LAYOUTS === 'undefined') return 0;
    added.forEach(l => {
      const i = TERRAIN_LAYOUTS.indexOf(l);
      if (i >= 0) TERRAIN_LAYOUTS.splice(i, 1);
    });
    added = [];
    Object.keys(doc.layouts).sort().forEach(slug => {
      const l = toLayout(slug, doc.layouts[slug]);
      if (l) { TERRAIN_LAYOUTS.push(l); added.push(l); }
    });
    return added.length;
  }

  async function load() {
    if (DATA) return DATA;
    try {
      const r = await fetch('data/missions/layouts.json');
      if (!r.ok) return null;
      install(await r.json());
    } catch (e) { return null; }
    return DATA;
  }

  function loadSync(doc) { install(doc); return DATA; }

  /** The published layouts two dispositions could play, unordered pair. */
  function forPair(a, b) {
    const k = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const want = [k(a), k(b)].sort().join('|');
    if (!want.replace(/\|/g, '')) return [];
    return added.filter(l => (l.dispositions || []).length === 2 &&
      l.dispositions.map(k).sort().join('|') === want);
  }

  return { load, loadSync, install, forPair, get data() { return DATA; },
           get count() { return added.length; }, get all() { return added.slice(); } };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { LAYOUTS };
