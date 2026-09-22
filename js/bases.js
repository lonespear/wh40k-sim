/* =====================================================================
   bases.js — the one place that decides how wide a model's base is
   ---------------------------------------------------------------------
   `base` is a diameter in mm and it is load-bearing geometry, not flavour:

       Game.fpDerive(rBase, models)  -> the unit's blob radius, which drives
                                        engagement range, movement and terrain
       Engine.baseRadius(u)          -> the 2" model-to-model coherency edge

   There used to be THREE independent guessers, and they disagreed. The same
   Daemon Prince of Khorne came out 40mm imported from a share link (an
   archetype-by-role default), 90mm from a JSON export (keyword guess), and
   80mm added from the compendium panel (keyword + wounds guess). Its real base
   is 60mm, so all three were wrong, differently, and which one you got
   depended only on how the unit happened to enter the app.

   This module replaces all three. Order of preference:

     1. data/base_sizes.json — a real per-datasheet table (see
        tools/fetch_base_sizes.py for where it comes from and why no source we
        already pull carries base sizes at all). Matched on datasheet name,
        exactly -- see lookup() for why nothing looser is safe. Covers ~62% of
        compendium datasheets.
     2. derive() — the old keyword/wounds heuristic, kept as the fallback for
        everything the table misses. Measured against the table it is right 39%
        of the time with a mean error of 9.8mm, so it is a floor, not a source.

   Anything resolved by step 2 is flagged `estimated: true` rather than passed
   off as real — a wrong base is a silently wrong game, so it should be visible.

   OVALS: 126 entries are oval and carry both dimensions. The engine models a
   unit as one circle, so `mm` is the AREA-EQUIVALENT diameter sqrt(w*h). The
   real w/h ride along untouched, so true elliptical footprints remain possible
   later without re-fetching anything.
   ===================================================================== */

const BASES = (() => {
  let DB = null;
  let state = 'unloaded';               // unloaded | ok | missing | blocked

  const norm = s => String(s || '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();

  // Node 18+ ships a global fetch, so "no fetch" is NOT how you spot Node --
  // that check silently sent headless runs down the browser path, where a
  // relative URL cannot resolve and the table never loaded.
  const isNode = typeof process !== 'undefined' && !!(process.versions || {}).node
                 && typeof window === 'undefined';

  function adopt(doc) {
    DB = doc;
    state = 'ok';
    return state;
  }

  async function load(force) {
    if (DB && !force) return state;
    // Node (the test suites, tools/) has no fetch and no page to be relative
    // to. Read the file directly there so headless runs exercise the SAME
    // table the app does, instead of silently falling through to the
    // heuristic and asserting guesses.
    if (isNode) {
      try {
        const fs = require('fs'), path = require('path');
        return adopt(JSON.parse(fs.readFileSync(
          path.join(__dirname, '..', 'data', 'base_sizes.json'), 'utf8')));
      } catch (e) { state = 'missing'; return state; }
    }
    try {
      const r = await fetch('data/base_sizes.json',
                            { cache: force ? 'reload' : 'default' });
      if (!r.ok) { state = 'missing'; return state; }
      return adopt(await r.json());
    } catch (e) {
      state = (typeof location !== 'undefined' && location.protocol === 'file:')
        ? 'blocked' : 'missing';
    }
    return state;
  }

  // Browsers await load(); headless callers that never await anything still
  // get the table, because a missing base is a silently wrong game.
  if (isNode) { try { load(); } catch (e) {} }

  /**
   * Exact name match only.
   *
   * Prefix matching was tried and removed. It bought ~7 percentage points of
   * coverage and paid for them in silent errors, because a prefix relation
   * between two datasheet names says nothing about their bases:
   *
   *   "Jakhals" matched "Jakhals: Dishonoured" and took its 40mm -- the
   *   Dishonoured is ONE model in a ten-model unit of 32mm Jakhals.
   *   "Chaos Lord" and "Chaos Lord in Terminator Armour" are 32mm and 40mm.
   *
   * A wrong base is a silently wrong game: it moves engagement range, coherency
   * and footprint. An honest `estimated: true` is worth more than a confident
   * wrong number, which is the same call rule_links() makes for conditional
   * grants and core_from_catalogue() makes for wargear.
   */
  function lookup(name) {
    if (!DB || !DB.sizes) return null;
    const k = norm(name);
    return (k && DB.sizes[k]) || null;
  }

  /* ---- the fallback heuristic, unchanged in behaviour from compendium.js ----
     Kept because the table covers roughly two thirds of datasheets and a
     missing base is worse than an approximate one. */
  function derive(keywords, wounds) {
    const k = (keywords || []).map(x => String(x).toUpperCase());
    const w = +wounds || 1;
    if (k.includes('TITANIC')) return 160;
    if (k.includes('MONSTER') || k.includes('VEHICLE')) {
      if (k.includes('AIRCRAFT')) return 120;
      if (w >= 20) return 120;
      if (w >= 12) return 100;
      if (w >= 8) return 80;
      return 60;
    }
    if (k.includes('CAVALRY') || k.includes('MOUNTED')) return 60;
    if (k.includes('BEAST') || k.includes('SWARM')) return 50;
    if (k.includes('TERMINATOR') || k.includes('GRAVIS') || k.includes('JUMP PACK')) return 40;
    if (k.includes('CHARACTER') && w >= 5) return 40;
    return 32;
  }

  /**
   * The answer for one datasheet.
   * @returns {{mm:number, w:number, h:number, oval:boolean, estimated:boolean}}
   */
  function forUnit(name, keywords, wounds) {
    const hit = lookup(name);
    if (hit) return { mm: hit.mm, w: hit.w, h: hit.h, oval: !!hit.oval,
                      estimated: false, matched: hit.name };
    const mm = derive(keywords, wounds);
    return { mm, w: mm, h: mm, oval: false, estimated: true, matched: null };
  }

  /** Just the number, for the many callers that only want a diameter. */
  const mmFor = (name, keywords, wounds) => forUnit(name, keywords, wounds).mm;

  return {
    load, adopt, forUnit, mmFor, derive, lookup, norm,
    get state() { return state; },
    get count() { return DB ? DB.count : 0; },
    get source() { return DB ? DB.source : null; },
    get fetchedAt() { return DB ? DB.fetchedAt : null; }
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = BASES;
