/* =====================================================================
   compendium.js — browse every faction, unit and wargear option
   ---------------------------------------------------------------------
   Backed by data/compendium/, built by tools/build_compendium.py from the
   BSData 11th-edition catalogues (the same data New Recruit loads), with
   points cross-referenced against the Munitorum Field Manual.

   Two small files drive the app; the bulky per-catalogue files are fetched only
   when you open something in them:
     armies.json  the 30 Munitorum armies, their detachments (Detachment Points,
                  Force Disposition, enhancements) and the datasheets each fields
     index.json   a name search index across every catalogue

   Legends, Crusade and Crucible datasheets are excluded at build time.

   Everything is BASE values: BattleScribe `modifiers` (conditional cost and
   stat changes) are not applied, so a unit's listed points are its own and do
   not include paid wargear you select here.
   ===================================================================== */

const COMP = (() => {
  let index = null;
  const cache = new Map();
  let state = 'unloaded';          // unloaded | ok | missing | blocked

  async function loadIndex(force) {
    if (index && !force) return state;
    try {
      const r = await fetch('data/compendium/index.json', { cache: force ? 'reload' : 'default' });
      if (!r.ok) { state = 'missing'; return state; }
      index = await r.json();
      state = 'ok';
    } catch (e) {
      state = location.protocol === 'file:' ? 'blocked' : 'missing';
    }
    return state;
  }

  /* ---------- armies.json: the 30 playable armies ----------
     Each entry joins a Munitorum army (its name, detachments, Force Dispositions
     and enhancements) to the catalogue datasheets that army can field, already
     stripped of Legends and Crusade entries. */
  let armies = null;
  async function loadArmies() {
    if (armies) return armies;
    try {
      const r = await fetch('data/compendium/armies.json');
      if (!r.ok) return null;
      armies = await r.json();
      armies.bySlug = new Map(armies.armies.map(a => [a.slug, a]));
    } catch (e) { return null; }
    return armies;
  }
  function army(slug) { return armies && armies.bySlug.get(slug); }

  /**
   * An army's datasheets for one battlefield role ('' = all), name-sorted.
   * Rows are [name, catalogueSlug, role, tiers] — the tiers are THIS army's
   * price, which is not always the catalogue's: a Chaos Rhino costs 65 for
   * Chaos Space Marines, 75 for World Eaters and 80 for Thousand Sons.
   */
  function armyUnits(a, role, q) {
    const needle = norm(q || '');
    return (a.units || []).filter(u =>
      (!role || u[2] === role) && (!needle || norm(u[0]).includes(needle)));
  }

  /** Cheapest price in a tier list — what a unit row advertises. */
  function cheapest(tiers) {
    let lo = null;
    (tiers || []).forEach(t => (t.costs || []).forEach(c => {
      if (c.points && (lo == null || c.points < lo)) lo = c.points;
    }));
    return lo;
  }

  async function faction(slug) {
    if (cache.has(slug)) return cache.get(slug);
    const r = await fetch('data/compendium/' + encodeURIComponent(slug) + '.json');
    if (!r.ok) throw new Error('faction not found: ' + slug);
    const doc = await r.json();
    // Stamp the source catalogue on every unit. The same datasheet can live in
    // more than one file (army catalogues import shared "Library" ones), so the
    // slug is what makes a generated datasheet id unique.
    doc.units.forEach(u => { u._slug = doc.slug || slug; });
    cache.set(slug, doc);
    return doc;
  }

  async function unit(slug, name) {
    const doc = await faction(slug);
    return doc.units.find(u => u.name === name) || null;
  }

  const norm = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

  /** Fuzzy search across every faction. Returns [{name, slug, role, priced}] */
  function search(q, limit) {
    if (!index) return [];
    const terms = norm(q).split(' ').filter(Boolean);
    if (!terms.length) return [];
    const out = [];
    for (const [name, slug, role, priced] of index.search) {
      const n = norm(name);
      let score = 0;
      for (const t of terms) {
        if (n === t) score += 100;
        else if (n.startsWith(t)) score += 40;
        else if (n.includes(t)) score += 20;
        else if (norm(slug).includes(t)) score += 5;
        else { score = -1; break; }
      }
      if (score > 0) out.push({ name, slug, role, priced: !!priced, score });
    }
    out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return out.slice(0, limit || 60);
  }

  /* ---------- points ---------- */
  /** Points an individual wargear option costs, 0 if it is free. */
  const optPts = o => (o.costs && o.costs.pts) || 0;

  /** Points for a given model count and Nth-of-its-kind, from the MFM tiers. */
  function pointsFor(u, models, nth, tiers) {
    const list = (tiers && tiers.length) ? tiers : u.mfm;
    if (!list || !list.length) return (u.costs && u.costs.pts) || null;
    const tier = list.find(t => {
      const [lo, hi] = t.range || [1, null];
      return (nth || 1) >= lo && (hi == null || (nth || 1) <= hi);
    }) || list[0];
    const costs = (tier.costs || []).slice().sort((a, b) => (a.models || 0) - (b.models || 0));
    if (!costs.length) return null;
    const exact = costs.find(c => c.models === models);
    if (exact) return exact.points;
    const bracket = costs.find(c => c.models == null || c.models >= models);
    return (bracket || costs[costs.length - 1]).points;
  }

  /** The model counts this datasheet is sold at, e.g. [5, 10]. */
  function modelSizes(u, tiers) {
    const sizes = new Set();
    ((tiers && tiers.length ? tiers : u.mfm) || [])
      .forEach(t => (t.costs || []).forEach(c => { if (c.models) sizes.add(c.models); }));
    if (!sizes.size) {
      // fall back to the body group's own max constraint in the catalogue,
      // e.g. "Crisis Shas'ui (min 2 max 2)"
      (u.options || []).forEach(o => {
        (o.limits || []).forEach(l => { if (l.type === 'max' && l.value > 0 && l.value < 40) sizes.add(l.value); });
      });
    }
    return [...sizes].sort((a, b) => a - b);
  }

  /* ---------- converting a compendium unit into a simulator datasheet ---------- */
  const num = v => { const m = /-?\d+/.exec(String(v == null ? '' : v)); return m ? +m[0] : null; };

  /* A squad that mixes model types -- one sergeant and nine troopers -- has one
     datasheet profile per type but a single squad size. Splitting that size
     across the profiles is genuinely ambiguous from the catalogue alone, so the
     roster is asked first and a convention is used only as a fallback. */
  const LEADERISH = /sergeant|sarge|champion|superior|\balpha\b|\bnob\b|exarch|shas'?vre|leader|pack leader|marshal/i;

  function spreadModels(sheetProfiles, total, rosterProfiles) {
    const n = sheetProfiles.length;
    const out = new Array(n).fill(0);
    if (n === 1) { out[0] = total; return out; }
    const nm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

    /* 1. The roster usually names its own profiles and counts them
          ("1x Infernus Sergeant", "9x Infernus Marine"). Match by name -- that
          is authoritative and needs no guessing. */
    const taken = new Set();
    if (rosterProfiles && rosterProfiles.length) {
      sheetProfiles.forEach((p, k) => {
        const pn = nm(p.name);
        for (let r = 0; r < rosterProfiles.length; r++) {
          if (taken.has(r)) continue;
          const rn = nm(rosterProfiles[r].name);
          if (rn === pn || (rn.length > 4 && pn.includes(rn)) || (pn.length > 4 && rn.includes(pn))) {
            out[k] = rosterProfiles[r].count; taken.add(r); return;
          }
        }
      });
    }

    /* 2. Whatever is left over goes to the bulk profile. The trooper entry is
          often named after the unit itself ("Infernus Squad") while the leader
          is named as one, so "not leader-ish" identifies the bulk reliably. */
    let rest = total - out.reduce((a, b) => a + b, 0);
    if (rest > 0) {
      let bulk = sheetProfiles.findIndex((p, k) => !out[k] && !LEADERISH.test(p.name));
      if (bulk < 0) bulk = sheetProfiles.findIndex((p, k) => !out[k]);
      if (bulk < 0) bulk = sheetProfiles.findIndex((p) => !LEADERISH.test(p.name));
      if (bulk < 0) bulk = 0;
      out[bulk] += rest;
    } else if (rest < 0) {
      // the roster claimed more models than this size allows; trim the bulk down
      let bulk = out.indexOf(Math.max(...out));
      out[bulk] = Math.max(1, out[bulk] + rest);
    }

    /* 3. Nothing was matched and nothing looked like a leader: one of each, and
          the remainder on the first. */
    if (!out.some(v => v > 0)) { out.fill(1); out[0] += Math.max(0, total - n); }
    return out;
  }

  function toWeapon(w) {
    const kw = (w.keywords || []).map(k => {
      const anti = /^anti-(.+?)\s*(\d)\+?$/i.exec(k);
      if (anti) return `Anti-${anti[1].trim().toUpperCase()} ${anti[2]}`;
      if (/^close[- ]quarters$/i.test(k)) return 'Pistol';
      return k;
    });
    const melee = w.type === 'melee';
    const a = /^\d+$/.test(String(w.a)) ? +w.a : (w.a || 1);
    const d = /^\d+$/.test(String(w.d)) ? +w.d : (w.d || 1);
    return {
      n: w.name, type: melee ? 'M' : 'R',
      rng: melee ? 0 : (num(w.range) || 12),
      a, sk: num(w.skill) || 4, s: num(w.s) || 4,
      ap: Math.abs(num(w.ap) || 0), d, kw
    };
  }

  /* Base diameter in mm. BASES owns this now -- a real per-datasheet table
     first, the old keyword/wounds heuristic only as a fallback. See js/bases.js
     for why there used to be three of these and why they disagreed. */
  function baseFor(u) {
    const w = (u.profiles[0] && u.profiles[0].w) || 1;
    return (typeof BASES !== 'undefined')
      ? BASES.mmFor(u.name, u.keywords, w)
      : 32;
  }
  /** The full record, so callers can tell a real base from an estimate. */
  function baseInfoFor(u) {
    const w = (u.profiles[0] && u.profiles[0].w) || 1;
    return (typeof BASES !== 'undefined')
      ? BASES.forUnit(u.name, u.keywords, w)
      : { mm: 32, w: 32, h: 32, oval: false, estimated: true, matched: null };
  }

  const ROLE = {
    'epic hero': 'Character', 'character': 'Character', 'battleline': 'Battleline',
    'infantry': 'Infantry', 'beast': 'Fast', 'beasts': 'Fast', 'mounted': 'Fast',
    'vehicle': 'Vehicle', 'monster': 'Monster', 'dedicated transport': 'Transport',
    'fortification': 'Vehicle', 'swarm': 'Infantry', 'aircraft': 'Fast'
  };

  /**
   * Build a simulator datasheet. `picks` is a Set of selected option names; any
   * weapon carried by an unselected option is left out, so you get the loadout
   * you actually chose.
   */
  /** Index of the MFM pricing tier the Nth copy of this datasheet falls into. */
  function tierIndex(u, nth, tiers) {
    const list = (tiers && tiers.length) ? tiers : u.mfm;
    if (!list || list.length < 2) return 0;
    const i = list.findIndex(t => {
      const [lo, hi] = t.range || [1, null];
      return (nth || 1) >= lo && (hi == null || (nth || 1) <= hi);
    });
    return i < 0 ? 0 : i;
  }

  function toDatasheet(u, opts) {
    opts = opts || {};
    const tiers = opts.tiers || null;          // this army's price, if known
    const models = opts.models || modelSizes(u, tiers)[0] || 1;
    const nth = opts.nth || 1;
    const picks = opts.picks || null;
    const tier = tierIndex(u, nth, tiers);

    const prof = u.profiles[0] || {};
    const roleKey = String(u.role || '').toLowerCase();
    const role = ROLE[roleKey] || ROLE[roleKey.replace(/s$/, '')] || 'Infantry';

    /* Weapons: everything, or only what the selected options actually carry.
       BattleScribe interleaves two kinds of node — containers ("Wargear",
       "Drones (0-2)", the model group itself) and real choices ("Fusion
       blaster", "Gun Drone"). A container passes its parent's state through;
       a choice must be ticked. Without that split, ticking the mandatory
       "Crisis Shas'ui (min 2)" model group would switch on every drone
       weapon hanging beneath it. */
    let weapons = u.weapons;
    if (picks && picks.size) {
      const keep = new Set();
      const isContainer = o => (o.kind === 'group' || o.kind === 'selectionEntryGroup') &&
                               !(o.weapons || []).length;
      const walk = (o, parentOn) => {
        const on = isContainer(o) ? parentOn : (parentOn && picks.has(o.name));
        if (on) (o.weapons || []).forEach(w => keep.add(w.name));
        (o.options || []).forEach(c => walk(c, on));
      };
      (u.options || []).forEach(o => walk(o, true));
      if (keep.size) weapons = u.weapons.filter(w => keep.has(w.name));
    }

    // one profile per weapon name — alternate profiles would double-count
    const byBase = new Map();
    for (const w of weapons) {
      const base = w.name.split(' - ')[0].replace(/\s*\([^)]*\)\s*$/, '').trim();
      if (!byBase.has(base)) byBase.set(base, Object.assign({}, w, { name: base }));
    }

    const fnp = (u.abilities || []).find(a => /feel no pain\s*(\d)\+/i.test(a.name));
    const def = {
      // The Nth copy of a datasheet can cost more than the first, so the tier is
      // part of the identity — otherwise adding a third unit would silently
      // re-price the first two.
      id: 'cx_' + (u._slug || (u.faction || 'x').toLowerCase()).replace(/[^a-z0-9]+/g, '_') + '_' +
          u.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + models + (tier ? '_t' + tier : ''),
      name: u.name,
      role,
      pts: pointsFor(u, models, nth, tiers) || 0,
      models,
      base: baseFor(u),
      baseInfo: baseInfoFor(u),
      kw: (u.keywords || []).map(x => x.toUpperCase()),
      m: num(prof.m) || 6, t: prof.t || 4, sv: prof.sv || 4,
      w: prof.w || 1, ld: prof.ld || 7, oc: prof.oc == null ? 1 : prof.oc,
      weapons: [...byBase.values()].map(toWeapon),
      /* Ten was an arbitrary cap and it silently dropped rules the engine reads:
         the Hyperadapted Raveners' SYNAPSE sits at ability 25 of its datasheet,
         so a Tyranid army lost the auto-pass it projects. The engine matches
         abilities by name and by non-conditional text, so a longer list costs a
         little memory and nothing else. */
      abilities: (u.abilities || []).slice(0, 40).map(a => ({ n: a.name, d: a.text })),
      fromCompendium: true,
      /* Where this datasheet came from, so it can be rebuilt at a different
         squad size later. Model count is baked into the id, the points and
         (via spreadModels) profileMix, so "resize" means building a NEW def
         rather than editing this one -- and that needs the catalogue unit
         back. Carrying the slug, the army's tiers and the ticked wargear is
         enough to reproduce this call with a different `models`. `sizes` is
         cached because the roster list renders synchronously and fetching the
         catalogue just to know whether to show a dropdown is not worth it. */
      src: {
        slug: u._slug || null,
        name: u.name,
        tiers: tiers || null,
        picks: picks ? [...picks] : null,
        sizes: modelSizes(u, tiers)
      }
    };
    if (prof.inv) def.inv = prof.inv;
    if (fnp) def.fnp = +/(\d)\+/.exec(fnp.name)[1];
    if (u.profiles.length > 1) {
      /* One model per profile is wrong, and it silently capped every mixed squad
         at its profile count: a 10-model Infernus Squad has two profiles
         ("Infernus Squad" and "Infernus Sergeant") and so arrived as 2 models.
         The engine builds its 05.03 allocation groups from profileMix, so this
         is the number that actually reaches the board -- def.models alone is not
         enough. Spread the real squad size across the profiles instead. */
      const counts = spreadModels(u.profiles, models, opts.profiles);
      def.profileMix = u.profiles.map((p, k) => ({
        name: p.name, models: counts[k], t: p.t, sv: p.sv, w: p.w, oc: p.oc, inv: p.inv || 0
      })).filter(p => p.models > 0);
      def.models = def.profileMix.reduce((s, p) => s + p.models, 0) || models;
    }
    // a leader's attachment targets, so 19.01 can pair it up
    const lead = (u.abilities || []).find(a => /^leader$/i.test(a.name));
    if (lead) {
      const body = String(lead.text).split(/attached to the following units?:?/i)[1];
      if (body) {
        const list = body.split(/[\n•\-,]/).map(x => x.replace(/[*^_]/g, '').trim())
                         .filter(x => x.length > 2);
        if (list.length) def.leaderTargets = list;
      }
    }
    if (!def.weapons.some(w => w.type === 'M')) def.noMelee = true;
    return def;
  }


  /* =====================================================================
     Turning a parsed tournament roster into a playable army.

     A roster names its units in prose; the compendium has the datasheets.
     Matching is army-first, then allies: 2% of units in a real tournament
     corpus are borrowed from another army (Chaos Space Marines taking
     Nurglings, Imperial Knights taking a Callidus Assassin, Custodes taking
     an Inquisitor), and refusing those would throw away one list in eight.
     ===================================================================== */
  const mkey = s => String(s || '').toLowerCase()
    .replace(/[\u2018\u2019']/g, '').replace(/\bwith\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();

  let _armyIndex = null;
  function armyIndex(a) {
    if (!a._index) a._index = new Map(a.units.map(u => [mkey(u[0]), u]));
    return a._index;
  }

  /** Every datasheet name across every army, for the allied fallback. */
  function globalIndex() {
    if (_armyIndex) return _armyIndex;
    _armyIndex = new Map();
    for (const a of (armies ? armies.armies : [])) {
      for (const u of a.units) {
        const k = mkey(u[0]);
        if (!_armyIndex.has(k)) _armyIndex.set(k, u);
      }
    }
    return _armyIndex;
  }

  /**
   * Find the datasheet row [name, catalogueSlug, role, tiers] for a unit name.
   * Returns {row, allied} or null.
   */
  /**
   * The shapes a roster writes a unit's name in that are not the datasheet's.
   *
   * Measured over the 503 cached tournament lists: 15 of them carry an entry the
   * importer could not match, and most of those are not missing datasheets at
   * all -- they are a name with something stuck to it. `Char1 : Gaunt's Ghosts`
   * (the WTC label, with a space before the colon the label regex did not
   * expect), `3x Hernkyn Pioneers` (a count the bulleted dialect leaves on),
   * `2x Sydonian Dragoons with taser lances` (a count AND a loadout), and
   * `BEREHK'S BREAKERS (Cthonian Beserks)` (a player's own name for a squad,
   * with the real datasheet in brackets).
   */
  function nameVariants(name) {
    const out = [];
    const push = t => { t = String(t || '').trim(); if (t && !out.includes(t)) out.push(t); };
    push(name);
    let t = String(name || '');
    push(t.replace(/^\s*\[?char\d*\]?\s*:\s*/i, ''));          // Char1 : Name
    t = out[out.length - 1];
    push(t.replace(/^\s*\d+\s*[x\u00d7]?\s+/i, ''));            // 3x Name / 5 Name
    const paren = /\(([^)]{4,})\)\s*$/.exec(t);
    if (paren) push(paren[1]);                                    // MY NAME (Real Datasheet)
    const noParen = t.replace(/\s*\([^)]*\)\s*$/, '');
    push(noParen);
    push(noParen.replace(/\s+with\s+.*$/i, ''));                  // ...with taser lances
    push(noParen.replace(/s$/i, ''));                             // Blight-haulers -> -hauler
    return out;
  }

  function matchDatasheet(army, name) {
    for (const v of nameVariants(name)) {
      const hit = matchOne(army, v);
      if (hit) return hit;
    }
    return null;
  }

  function matchOne(army, name) {
    const k = mkey(name);
    if (!k) return null;
    if (army) {
      const idx = armyIndex(army);
      const exact = idx.get(k);
      if (exact) return { row: exact, allied: false };
      for (const [key, row] of idx) {
        if (key.startsWith(k) || k.startsWith(key)) return { row, allied: false };
      }
    }
    const g = globalIndex();
    const hit = g.get(k);
    if (hit) return { row: hit, allied: true };
    for (const [key, row] of g) {
      if (key.startsWith(k) || k.startsWith(key)) return { row, allied: true };
    }
    return null;
  }

  /**
   * Build a playable army from a roster parsed by js/roster.js.
   *
   * `register(def)` is called for each datasheet built, so the caller can put
   * it wherever its FACTIONS table lives. Returns the army plus a report of
   * what matched, what was borrowed from an ally, and what could not be found.
   */
  /**
   * What a named enhancement costs, from the army's own detachment data.
   *
   * armies.json carries every detachment's enhancements with their prices, so
   * an imported list that names one can be charged for it even when the export
   * omitted the number. The detachments the list actually took are checked
   * first; failing that, any detachment in the army, because a list may name an
   * enhancement from a detachment this importer could not resolve.
   */
  function enhancementPrice(army, taken, name) {
    if (!army || !name) return 0;
    const want = norm(name);
    const inTaken = (army.detachments || []).filter(d => (taken || []).includes(d.name));
    for (const pool of [inTaken, army.detachments || []]) {
      for (const d of pool) {
        const hit = (d.enhancements || []).find(e => norm(e.name) === want);
        if (hit) return hit.points || 0;
      }
    }
    return 0;
  }

  async function armyFromRoster(roster, opts) {
    opts = opts || {};
    await loadArmies();
    const army = opts.army || (opts.armySlug ? COMPAPI.army(opts.armySlug) : null);
    const out = {
      name: roster.title || (army && army.name) || roster.faction || 'Imported list',
      faction: (army && army.name) || roster.faction || 'Imported',
      armySlug: army ? army.slug : '',
      detachments: army ? resolveDetachmentNames(roster, army) : roster.detachments.slice(),
      disposition: roster.disposition || '',
      enhancements: [],
      units: []
    };
    const report = { matched: 0, allied: [], missing: [], units: [] };
    // roster unit -> its index in out.units, so a leader can name its bodyguard
    const byRosterUnit = new Map();

    for (const u of roster.units) {
      const hit = matchDatasheet(army, u.name);
      if (!hit) { report.missing.push(u.name); continue; }
      report.matched++;
      if (hit.allied) report.allied.push(u.name);

      const [dsName, cslug, role, tiers] = hit.row;
      const sheet = await unit(cslug, dsName);
      if (!sheet) { report.missing.push(u.name); continue; }

      /* The roster knows the model count; prefer it over the datasheet default.
         Where the count was INFERRED from wargear counts rather than stated
         (see roster.js flush()), it is only a lower bound, so clamp it up to the
         smallest legal squad size that covers it. That fixes the two failure
         modes of the inference at once: a squad whose models carry two body
         weapons is rounded up to its real size, and a single-model vehicle with
         "2x Heavy bolter" is pulled back down to 1. */
      const sizes = modelSizes(sheet, tiers);
      let models = u.models && u.models > 0 ? u.models : (sizes[0] || 1);
      if (u.modelsInferred && sizes.length) {
        models = sizes.find(s => s >= models) || sizes[sizes.length - 1];
      }
      const nth = out.units.filter(e => e._sheet === dsName).length + 1;
      const def = toDatasheet(sheet, { models, nth, tiers, picks: pickSetFor(u, sheet),
                                       profiles: u.profiles });
      // the roster's own points are authoritative -- they are what was paid
      if (u.points) def.pts = u.points;
      if (opts.register) opts.register(def, sheet);

      const entry = { defId: def.id, name: u.name, _sheet: dsName };
      out.units.push(entry);
      byRosterUnit.set(u, out.units.length - 1);
      report.units.push({ name: u.name, matched: dsName, models, pts: def.pts,
                          allied: hit.allied });
      if (u.enhancement) {
        /* An enhancement COSTS POINTS, and this used to book every one of them
           at zero. Measured over the 503 cached tournament lists that was 236
           of the 275 that failed to reach their own printed total, in gaps of
           exactly 5, 10, 15, 20, 25, 30 and 35 -- the enhancement price list.
           The roster usually prints the number; where it does not, the army's
           own detachment data has it. */
        const price = u.enhancementPoints || enhancementPrice(army, out.detachments, u.enhancement);
        /* ...but only when nobody has paid for it yet, and the corpus says who
           usually has. Classifying all 503 cached tournament lists by which
           total lands on the printed one: 163 print the bearer at a price that
           ALREADY INCLUDES its enhancement, and 17 charge it separately. So a
           unit whose price came from the roster text is taken as paid in full,
           and the price is only added where the roster gave no unit price at
           all -- a New Recruit share link, where every unit is costed from the
           MFM and an enhancement would otherwise be free. */
        out.enhancements.push({ name: u.enhancement, points: 0, _price: price,
                                detachment: out.detachments[0] || '', unit: null,
                                unitName: u.name });
      }
    }
    /* 19.01 — WHO LEADS WHOM, as the LIST states it.
       The roster parser reads the pairing in both dialects ("Attached as:
       Leader" over an Attached Unit block, and "Leader of :" in the WTC one)
       and hands it over as a `group` on each unit. Nothing passed it on, so
       every imported army reached the engine with no pairing at all and
       Game.attachLeaders() fell back to matching the leader's datasheet PROSE
       against squad names. That is a guess, and the engine's own comment says
       why it is not good enough: it cannot tell Khârn's Berzerkers from Lord
       Invocatus's when a list fields two identical squads, and the two grant
       different things. Over 55 cached lists the parser found 150 pairings and
       passed on 0 of them.

       `leads` is a list of ROSTER INDICES, which is what Game.addUnit stores as
       rosterIdx and attachLeaders matches on. */
    for (const u of roster.units) {
      if (!u.group || u.group.leader !== u) continue;
      const li = byRosterUnit.get(u);
      if (li == null) continue;
      const leads = (u.group.members || [])
        .map(m => byRosterUnit.get(m))
        .filter(i => i != null);
      if (leads.length) out.units[li].leads = leads;
    }
    report.pairings = out.units.filter(e => e.leads).length;

    out.units.forEach(e => delete e._sheet);
    /* 20.01-ish arithmetic, settled per list rather than by a rule.
       Exporters disagree about whether the price printed against a unit already
       includes the enhancement it carries, and the corpus says both are common:
       classifying all 503 cached lists, 163 print the bearer at a price that
       includes it and 17 charge it separately. Guessing globally is wrong 17 or
       163 times.

       But each list states its own total, so ask IT. If the unit lines already
       sum to the declared total the enhancements are inside those prices; if
       they sum short by exactly the enhancements, they are not. Anything else
       (a list whose own arithmetic does not close -- 159 of 479 do not) keeps
       the safe reading and says so in the report. */
    const unitSum = out.units.reduce((s, e) => {
      const d = (opts.findDef || (() => null))(e.defId); return s + (d ? d.pts : 0);
    }, 0);
    /* An enhancement whose price nothing could look up can still be priced by
       the list's own arithmetic: if the unit lines fall short of the declared
       total by a plausible enhancement cost, that shortfall IS the cost. 177 of
       the 263 lists that missed their total named an enhancement the army data
       could not price -- a localised name, a parenthetical, or a detachment the
       importer could not resolve -- and this closes them without inventing a
       number, because the number is stated by the list itself. */
    const unpriced = out.enhancements.filter(e => !e._price);
    if (unpriced.length && roster.points) {
      const known = out.enhancements.reduce((s, e) => s + (e._price || 0), 0);
      const short = roster.points - unitSum - known;
      // one enhancement is 5-45 points, so a shortfall outside that per unpriced
      // enhancement is something else and must not be dressed up as one
      if (short >= 5 * unpriced.length && short <= 50 * unpriced.length && short % 5 === 0) {
        const each = short / unpriced.length;
        unpriced.forEach(e => {
          e._price = each;
          e.pricedFrom = unpriced.length > 1 ? 'the list total, split evenly' : 'the list total';
        });
      }
    }
    const enhFull = out.enhancements.reduce((s, e) => s + (e._price || 0), 0);
    const declared = roster.points || 0;
    let enhMode = 'in the unit prices';
    if (!declared || !enhFull) {
      // no total to check against: a share link prices from the MFM, so charge
      if (!declared) { out.enhancements.forEach(e => { e.points = e._price || 0; }); enhMode = 'charged (no list total to check)'; }
    } else if (unitSum === declared) {
      enhMode = 'in the unit prices (the list already adds up)';
    } else if (unitSum + enhFull === declared) {
      out.enhancements.forEach(e => { e.points = e._price || 0; });
      enhMode = 'charged separately (that is what closes the list total)';
    } else {
      const near = Math.abs(unitSum + enhFull - declared) < Math.abs(unitSum - declared);
      if (near) out.enhancements.forEach(e => { e.points = e._price || 0; });
      enhMode = near ? 'charged separately (closer to the list total)'
                     : 'in the unit prices (closer to the list total)';
    }
    out.enhancements.forEach(e => { delete e._price; });
    report.enhancements = enhMode;
    report.unitSum = unitSum;

    report.rosterPoints = roster.unitPoints || roster.points || null;
    report.builtPoints = out.units.reduce((s, e) => {
      const d = (opts.findDef || (() => null))(e.defId); return s + (d ? d.pts : 0);
    }, 0);
    return { army: out, report };
  }

  /**
   * The default loadout for a datasheet: every mandatory option, plus a choice
   * settled wherever the catalogue demands one but does not make it.
   *
   * Lives here rather than in the builder UI because it is a rules question, not
   * a presentation one, and because it needs to be testable without a DOM.
   *
   * The subtle case is a GROUP that requires n selections whose children each
   * carry only a max. A T'au Strike Team is exactly that: "Fire Warriors" needs
   * 9, but "Fire Warrior w/ pulse carbine" and "w/ pulse rifle" are each merely
   * permitted, so nothing was chosen and the weapon filter left the squad armed
   * with nothing but its Support turret. Settle it on the first variant.
   */
  function defaultPicks(u) {
    const picks = new Set();
    const mandatory = o => (o.limits || []).some(l => l.type === 'min' && l.value > 0);

    /* Which alternative to take when the catalogue demands a choice and makes
       none. The rank-and-file variant is the one you are allowed most of — a
       Plague Marine squad may take nine w/ boltgun but only two w/ plague
       spewer — so the largest max wins, and a variant that actually carries a
       weapon breaks the tie. Preferring "has a weapon" outright would default
       every squad to its special weapon, because the basic variants often carry
       no weapon node at all (their gun sits on the base profile). */
    // An unconstrained alternative ranks highest, but as a finite number: two of
    // them subtract to NaN, which leaves Array.sort free to return anything.
    const maxOf = o => {
      const m = (o.limits || []).filter(l => l.type === 'max').map(l => l.value);
      return m.length ? Math.max.apply(null, m) : Number.MAX_SAFE_INTEGER;
    };
    const armed = o => !!(o.weapons || []).length || (o.options || []).some(armed);
    /* Two different questions wear the same shape. A group of {min1,max1} is a
       WEAPON CHOICE between alternatives, so take one that is actually a weapon
       — otherwise a Vanguard Veteran defaults to his Storm Shield and carries no
       pistol, because the shield is unconstrained while every pistol is {max1}.
       A group of {min n>1, max m} is SQUAD COMPOSITION, where the rank and file
       is whichever variant you may take most of. */
    const chooseOne = o => {
      const lim = o.limits || [];
      const mn = lim.find(l => l.type === 'min'), mx = lim.find(l => l.type === 'max');
      return !!mn && !!mx && mn.value === 1 && mx.value === 1;
    };
    const bestOf = (kids, parent) => kids.slice().sort((a, b) =>
      chooseOne(parent)
        ? ((armed(b) ? 1 : 0) - (armed(a) ? 1 : 0))
        : ((maxOf(b) - maxOf(a)) || ((armed(b) ? 1 : 0) - (armed(a) ? 1 : 0))))[0];
    /* Take an option, everything mandatory beneath it, and — the part that is
       easy to miss — settle any required choice further down. A Corsair
       Voidreaver's heavy-weapon model has a mandatory "Weapon" group whose
       alternatives carry no limits of their own, so recursing on mandatory
       children alone gave it a close combat weapon and no gun. */
    /* "Has this child been chosen?" must be asked of the NODE, not its name.
       Names repeat freely in these trees — a Vanguard Veteran Squad nests a
       group inside another group of the same name — so a name-keyed test let a
       parent see itself in the pick set, conclude a child was already chosen,
       and skip settling the choice. `picks` stays name-keyed because that is
       what toDatasheet's weapon filter matches on. */
    const chosen = new Set();
    const mark = o => { picks.add(o.name); chosen.add(o); };
    /* A weapon choice is settled as soon as ANY alternative is taken. A squad,
       though, needs its rank and file: a Vanguard Veteran Squad requires 5-10
       models, and picking only the one-model Sergeant satisfies "some child was
       chosen" while leaving the nine actual veterans — and their weapons —
       unselected. So for composition groups the body variant itself must be in. */
    const unmade = (o, kids) => {
      if (!mandatory(o) || !kids.length) return false;
      if (chooseOne(o)) return !kids.some(c => chosen.has(c));
      return !chosen.has(bestOf(kids, o));
    };

    const take = o => {
      mark(o);
      const kids = o.options || [];
      kids.forEach(c => { if (mandatory(c)) take(c); });
      if (unmade(o, kids)) take(bestOf(kids, o));
    };
    const walk = (o, parentOn) => {
      const on = parentOn && mandatory(o);
      if (on) mark(o);
      const kids = o.options || [];
      const kidsOn = on || (parentOn && !(o.limits || []).length);
      kids.forEach(c => walk(c, kidsOn));
      if (kidsOn && unmade(o, kids)) take(bestOf(kids, o));
    };
    (u.options || []).forEach(o => walk(o, true));
    return picks;
  }

  /** Wargear the roster actually lists, as a pick set for toDatasheet. */
  function pickSetFor(u, sheet) {
    const names = new Set();
    (u.wargear || []).forEach(w => names.add(mkey(w.n)));
    (u.profiles || []).forEach(p => (p.wargear || []).forEach(w => names.add(mkey(w.n))));
    if (!names.size) return null;
    const picks = new Set();
    /* Pick the whole ANCESTOR CHAIN of every match, not just the leaf. The
       weapon filter in toDatasheet walks down from the root and stops at the
       first unpicked non-container, so a weapon hanging under a model variant
       is dropped unless that variant is picked too. A roster lists "9x Pulse
       rifle" and never names the "Fire Warrior w/ pulse rifle" node above it,
       so the rifles were being filtered out of every imported Strike Team. */
    const walk = (o, chain) => {
      const c = chain.concat(o);
      if (names.has(mkey(o.name))) c.forEach(a => picks.add(a.name));
      (o.options || []).forEach(k => walk(k, c));
    };
    (sheet.options || []).forEach(o => walk(o, []));
    return picks.size ? picks : null;
  }

  /** Best-effort mapping of the roster's detachment text onto real names. */
  function resolveDetachmentNames(roster, army) {
    const known = (army.detachments || []).map(d => d.name);
    const hay = ' ' + mkey(roster.detachmentText || roster.detachments.join(' ')) + ' ';
    const hits = known.filter(n => hay.includes(mkey(n)))
                      .sort((a, b) => b.length - a.length);
    const out = [];
    for (const n of hits) if (!out.some(o => mkey(o).includes(mkey(n)))) out.push(n);
    return out.length ? out : roster.detachments.slice();
  }

  /** The compendium army a roster's faction name refers to. */
  const FACTION_ALIAS = {
    'space marines astartes': 'space-marines', 'genestealer cult': 'genestealer-cults',
    'adeptus astartes': 'space-marines', 'imperium': 'imperial-agents',
    'legiones daemonica': 'chaos-daemons', 'heretic astartes': 'chaos-space-marines',
    'asuryani': 'aeldari', 'ynnari': 'aeldari', 'harlequins': 'aeldari',
    'tau empire': 'tau-empire', 'emperors children': 'emperors-children'
  };
  function armyForFaction(name, subfaction) {
    if (!armies) return null;
    for (const cand of [subfaction, name]) {
      if (!cand) continue;
      const k = mkey(cand);
      const direct = armies.armies.find(a => mkey(a.name) === k);
      if (direct) return direct;
      const alias = FACTION_ALIAS[k];
      if (alias) {
        const a = COMPAPI.army(alias);
        if (a) return a;
      }
      // New Recruit names the catalogue, not the army: a World Eaters list
      // arrives as "Chaos - World Eaters", which no army name matches but the
      // army's own catalogue slug does.
      const cat = armies.armies.find(a => (a.catalogues || []).some(c => mkey(c) === k));
      if (cat) return cat;
    }
    return null;
  }

  const COMPAPI = {
    optPts, tierIndex, cheapest, loadIndex, loadArmies, army, armyUnits, faction, unit, search, pointsFor, modelSizes, toDatasheet,
    defaultPicks, pickSetFor,
    get state() { return state; },
    get index() { return index; },
    get factions() { return index ? index.factions : []; },
    get unitCount() { return index ? index.unitCount : 0; },
    get builtAt() { return index ? index.builtAt : null; },
    get armyList() { return armies ? armies.armies : []; },
    get dispositions() { return armies ? armies.dispositions : []; },
    get roleOrder() { return armies ? armies.roleOrder : []; }
  };
  COMPAPI.matchDatasheet = matchDatasheet;
  COMPAPI.armyFromRoster = armyFromRoster;
  COMPAPI.armyForFaction = armyForFaction;
  return COMPAPI;
})();

if (typeof module !== 'undefined' && module.exports) module.exports = COMP;
