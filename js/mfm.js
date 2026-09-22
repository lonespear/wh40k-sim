/* =====================================================================
   mfm.js — Munitorum Field Manual points lookup
   ---------------------------------------------------------------------
   Reads data/mfm.json, produced by tools/update_mfm.py from
   https://github.com/BSData/wh40k-11e-mfm (a scheduled scrape of
   mfm.warhammer-community.com).

   Two jobs:
     1. supply points for units whose source did not carry any
     2. flag units whose points have CHANGED since the list was built,
        which is what actually goes stale when GW publishes an update

   The file loads over HTTP. Opened straight from the filesystem the fetch
   is blocked, and everything here degrades to "unavailable".
   ===================================================================== */

const MFM = (() => {
  let DB = null;
  let state = 'unloaded';   // unloaded | ok | missing | blocked

  const norm = s => String(s == null ? '' : s)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  /* faction name from a roster ("Chaos - World Eaters") -> MFM slug */
  const ALIASES = {
    'adeptus astartes': 'space-marines',
    'space marines': 'space-marines',
    't au empire': 'tau-empire',
    'tau empire': 'tau-empire',
    'the horus heresy': null,
    'imperium': null
  };

  function factionSlug(name) {
    if (!DB) return null;
    const slugs = Object.keys(DB.factions || {});
    let base = String(name || '');
    // drop a grouping prefix: "Chaos - World Eaters", "Imperium - Space Wolves"
    base = base.replace(/^[^-]{2,20}\s+-\s+/, '').trim();
    const candidates = [base, String(name || '')];
    for (const c of candidates) {
      const n = norm(c);
      if (ALIASES[n] !== undefined) { if (ALIASES[n]) return ALIASES[n]; continue; }
      const slug = n.replace(/\s+/g, '-');
      if (slugs.includes(slug)) return slug;
      const hit = slugs.find(s => norm(DB.factions[s].name) === n);
      if (hit) return hit;
    }
    return null;
  }

  /* which pricing tier applies to the Nth copy of this unit in the army */
  function tierFor(unit, nth) {
    const tiers = unit.tiers || [];
    for (const t of tiers) {
      const [lo, hi] = t.range || [1, null];
      if (nth >= lo && (hi == null || nth <= hi)) return t;
    }
    return tiers[0] || null;
  }

  /* You pay the cost of the smallest bracket that fits your model count. */
  function costFor(tier, models) {
    const costs = (tier.costs || []).slice().sort((a, b) => (a.models || 0) - (b.models || 0));
    if (!costs.length) return null;
    const exact = costs.find(c => c.models === models);
    if (exact) return exact.points;
    const bracket = costs.find(c => c.models == null || c.models >= models);
    return (bracket || costs[costs.length - 1]).points;
  }

  /**
   * points({faction, name, models, nth}) -> {points, unitName, tier} | null
   */
  function points(opts) {
    if (!DB) return null;
    const slug = opts.slug || factionSlug(opts.faction);
    if (!slug || !DB.factions[slug]) return null;
    const units = DB.factions[slug].units || {};
    const key = norm(opts.name);
    let u = units[key];
    if (!u) {
      // tolerate small naming differences ("Squad", plural, punctuation)
      const keys = Object.keys(units);
      const loose = keys.find(k => k === key.replace(/\bsquad\b/, '').trim() ||
                                   k.replace(/\bsquad\b/, '').trim() === key);
      if (loose) u = units[loose];
    }
    if (!u) return null;
    const tier = tierFor(u, opts.nth || 1);
    if (!tier) return null;
    const p = costFor(tier, opts.models || 1);
    return p == null ? null : { points: p, unitName: u.name, tier: tier.range };
  }

  /**
   * Reconcile an army's datasheets against the manual.
   * Returns { checked, updated[], changed[], unmatched[] }.
   * `changed` is the interesting one: points that moved since the list was made.
   */
  function reconcile(army, factionName, opts) {
    opts = opts || {};
    const res = { checked: 0, updated: [], changed: [], unmatched: [], slug: null };
    if (!DB) { res.error = 'MFM data not loaded'; return res; }
    const slug = factionSlug(factionName || army.faction);
    res.slug = slug;
    if (!slug) { res.error = 'no MFM faction matched "' + (factionName || army.faction) + '"'; return res; }

    const seen = new Map();
    for (const entry of army.units) {
      const def = Game.findDef(entry.defId);
      if (!def) continue;
      const n = (seen.get(def.name) || 0) + 1;
      seen.set(def.name, n);
      res.checked++;

      const hit = points({ slug, name: def.name, models: def.models, nth: n });
      if (!hit) { res.unmatched.push(def.name); continue; }

      if (!def.pts) {
        def.pts = hit.points;
        res.updated.push({ name: def.name, to: hit.points });
      } else if (def.pts !== hit.points) {
        res.changed.push({ name: def.name, from: def.pts, to: hit.points, models: def.models });
        if (opts.apply) def.pts = hit.points;
      }
    }
    return res;
  }

  async function load(force) {
    if (DB && !force) return state;
    try {
      const r = await fetch('data/mfm.json', { cache: force ? 'reload' : 'default' });
      if (!r.ok) { state = 'missing'; return state; }
      DB = await r.json();
      state = 'ok';
    } catch (e) {
      state = location.protocol === 'file:' ? 'blocked' : 'missing';
    }
    return state;
  }

  /* Ask the local server to re-run tools/update_mfm.py, then reload. */
  async function update() {
    const r = await fetch('/mfm/update', { method: 'POST' });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || ('HTTP ' + r.status));
    await load(true);
    return body;
  }

  return {
    load, update, points, reconcile, factionSlug,
    get state() { return state; },
    get db() { return DB; },
    get version() { return DB ? DB.version : null; },
    get lastUpdated() { return DB ? DB.lastUpdated : null; },
    get unitCount() { return DB ? DB.unitCount : 0; },
    get factions() { return DB ? Object.keys(DB.factions) : []; }
  };
})();
