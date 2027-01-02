/* =====================================================================
   newrecruit.js — import army lists from newrecruit.eu
   ---------------------------------------------------------------------
   New Recruit share links look like https://www.newrecruit.eu/app/list/56SA7
   and are backed by an undocumented RPC endpoint:

       GET https://www.newrecruit.eu/api/rpc?m=open_share_link&key=<code>

   That endpoint sends no Access-Control-Allow-Origin header, so a page
   loaded from file:// or localhost CANNOT read it directly — the browser
   blocks the response. We therefore accept three inputs:

     1. a share URL / code, fetched through a same-origin proxy
        (serve.py provides one at /nr/<code>); tried directly first in
        case a proxy or permissive extension is present
     2. the raw JSON from that endpoint, pasted in
     3. New Recruit's plain-text export, pasted in

   IMPORTANT: the share payload carries the roster *structure* only —
   unit names, battlefield roles, model counts and wargear names. It does
   NOT carry datasheet statistics or per-unit points; those live in the
   Games Workshop catalogue that New Recruit renders client-side. So any
   unit we cannot match to an existing simulator datasheet is imported as
   an editable placeholder with archetype stats, clearly flagged.
   ===================================================================== */

const NR = (() => {

  const RPC = code => `https://www.newrecruit.eu/api/rpc?m=open_share_link&key=${encodeURIComponent(code)}`;

  /* ---------------- input sniffing ---------------- */
  function extractCode(input) {
    const s = String(input || '').trim();
    let m = /newrecruit\.eu\/app\/list\/([A-Za-z0-9_-]+)/i.exec(s);
    if (m) return m[1];
    m = /[?&]key=([A-Za-z0-9_-]+)/i.exec(s);
    if (m) return m[1];
    if (/^[A-Za-z0-9]{4,12}$/.test(s)) return s;          // bare share code
    return null;
  }

  function sniff(input) {
    const s = String(input || '').trim();
    if (!s) return 'empty';
    if (s[0] === '{' || s[0] === '[') return 'json';
    if (extractCode(s)) return 'url';
    return 'text';
  }

  /* ---------------- role normalisation ---------------- */
  const ROLE_MAP = {
    'epic hero': 'Character', 'character': 'Character', 'characters': 'Character',
    'battleline': 'Battleline',
    'infantry': 'Infantry', 'other datasheets': 'Infantry', 'allied units': 'Infantry',
    'swarm': 'Infantry', 'mounted': 'Fast', 'beast': 'Fast', 'beasts': 'Fast',
    'vehicle': 'Vehicle', 'vehicles': 'Vehicle', 'walker': 'Vehicle',
    'monster': 'Monster', 'monsters': 'Monster',
    'dedicated transport': 'Transport', 'dedicated transports': 'Transport',
    'transport': 'Transport', 'fortification': 'Vehicle', 'fortifications': 'Vehicle',
    'aircraft': 'Fast'
  };
  const normRole = r => ROLE_MAP[String(r || '').trim().toLowerCase().replace(/s$/, '')] ||
                        ROLE_MAP[String(r || '').trim().toLowerCase()] || 'Infantry';

  /* ---------------- archetype stat blocks for placeholders ----------------
     These are deliberately generic. They exist so an imported list is
     immediately playable; edit them in the datasheet JSON box.          */
  const ARCHETYPE = {
    Character:  { m:6,  t:4,  sv:3, inv:4, w:5,  ld:6, oc:1, base:40 },
    Battleline: { m:6,  t:4,  sv:3,        w:2,  ld:6, oc:2, base:32 },
    Infantry:   { m:6,  t:4,  sv:3,        w:2,  ld:6, oc:1, base:32 },
    Fast:       { m:10, t:5,  sv:4,        w:3,  ld:7, oc:1, base:50 },
    Vehicle:    { m:10, t:9,  sv:3,        w:10, ld:6, oc:3, base:80 },
    Monster:    { m:8,  t:9,  sv:3,        w:10, ld:7, oc:3, base:90 },
    Transport:  { m:12, t:9,  sv:3,        w:10, ld:6, oc:2, base:70 }
  };
  const ROLE_KW = {
    Character:  ['CHARACTER', 'INFANTRY'], Battleline: ['INFANTRY', 'BATTLELINE'],
    Infantry:   ['INFANTRY'], Fast: ['BEAST'], Vehicle: ['VEHICLE'],
    Monster:    ['MONSTER'],  Transport: ['VEHICLE', 'TRANSPORT']
  };

  /* ---------------- wargear -> rough weapon profiles ----------------
     Names only ever hint at a profile. These heuristics give a playable
     starting point; they are NOT the real characteristics.            */
  function guessWeapons(wargear, role) {
    const out = [];
    const seen = new Set();
    const has = re => wargear.some(w => re.test(w));

    const heavy = has(/cannon|lascannon|melta|missile|plasma|battle cannon|autocannon|laser/i);
    const rapid = has(/bolt|shoota|rifle|gun|blaster|pistol|carbine|catapult/i);
    const flame = has(/flame|burna|torrent/i);

    const add = w => { if (!seen.has(w.n)) { seen.add(w.n); out.push(w); } };

    if (heavy) add(W('Heavy weapon (placeholder)', 'R',
      { rng:36, a:2, sk: role==='Vehicle'?3:4, s:9, ap:3, d:3, kw:['Heavy'] }));
    if (flame) add(W('Flame weapon (placeholder)', 'R',
      { rng:12, a:'D6', sk:4, s:5, ap:1, d:1, kw:['Torrent','Ignores Cover'] }));
    if (rapid || (!heavy && !flame)) add(W('Ranged weapon (placeholder)', 'R',
      { rng:24, a:2, sk: role==='Character'?2:3, s:4, ap:1, d:1, kw:['Rapid Fire 1'] }));

    const melee = has(/blade|sword|axe|claw|fist|chain|talon|hammer|maul|klaw|mangler|scythe|spear|mutation|tread|track|ram/i);
    add(W('Melee weapon (placeholder)', 'M', {
      a: role==='Character' ? 5 : role==='Vehicle' ? 4 : melee ? 3 : 2,
      sk: role==='Character' ? 2 : 3,
      s: role==='Vehicle' || role==='Monster' ? 10 : melee ? 5 : 4,
      ap: melee ? 1 : 0,
      d: role==='Vehicle' || role==='Monster' ? 3 : melee ? 1 : 1
    }));
    return out;
  }

  /* ================= JSON (share payload) parsing ================= */

  /* New Recruit files a model's paid options under a "Wargear" (or
     "Enhancements") group, and a bundle in there -- "2 Hades autocannons",
     "Ectoplasma cannon and claws" -- is shaped EXACTLY like a model node: a
     name, an amount, weapon children. Nothing tells them apart, so a
     single-model unit used to be counted once per weapon slot: a Forgefiend
     with an arm slot and a head slot came out as two models. Nothing below
     those groups is ever a model. */
  const NON_MODEL_GROUP = /^(wargear|enhancements?)$/i;

  // A node is a model if it carries wargear and has no model descendants.
  // Group/selector wrappers multiply whatever sits beneath them.
  function countModels(node) {
    const kids = (node.options || []).filter(c => !NON_MODEL_GROUP.test(c.name || ''));
    let below = 0;
    for (const c of kids) below += countModels(c);
    if (below > 0) return below * (node.amount == null ? 1 : node.amount);
    if (kids.length && node.amount != null) return node.amount;
    return 0;
  }

  function collectGear(node, out) {
    out = out || [];
    for (const c of node.options || []) {
      if (!(c.options || []).length) { if (c.name) out.push(c.name); }
      else collectGear(c, out);
    }
    return out;
  }

  function pickConfig(cfgNode, label) {
    const grp = (cfgNode.options || []).find(o => o.name === label);
    if (!grp) return null;
    const inner = (grp.options || [])[0];
    const chosen = inner && (inner.options || [])[0];
    return chosen ? chosen.name : (inner ? inner.name : null);
  }

  function parseShareJson(raw) {
    const payload = typeof raw === 'string' ? JSON.parse(raw) : raw;
    // accept either the full RPC row or just the `army` object
    const army = payload.army || payload;
    if (!army || !army.options) throw new Error('This does not look like a New Recruit list payload.');

    const factionNode = (army.options || [])[0];
    if (!factionNode) throw new Error('No faction node found in the payload.');
    const faction = factionNode.name || 'Imported';

    // the roster node holds the battlefield-role categories
    let rosterNode = (factionNode.options || []).find(o => (o.options || []).length) || factionNode;
    let cats = rosterNode.options || [];
    // some rosters nest one level deeper ("Army Roster")
    if (cats.length === 1 && (cats[0].options || []).length) { rosterNode = cats[0]; cats = rosterNode.options; }

    const cfgNode = cats.find(c => c.name === 'Configuration');
    const roster = {
      source: 'newrecruit-json',
      name: payload.name || army.customName || army.name || 'Imported list',
      faction,
      points: payload.totalCost != null ? payload.totalCost
            : (payload.totalCosts && payload.totalCosts[0] ? payload.totalCosts[0].value : null),
      battleSize:  cfgNode ? pickConfig(cfgNode, 'Battle Size') : null,
      detachment:  cfgNode ? pickConfig(cfgNode, 'Detachment')  : null,
      units: [],
      hasPerUnitPoints: false
    };

    for (const cat of cats) {
      if (!cat.name || cat.name === 'Configuration') continue;
      const role = normRole(cat.name);
      for (const u of cat.options || []) {
        const models = Math.max(1, countModels(u));
        roster.units.push({
          name: u.name || 'Unnamed unit',
          role, nrRole: cat.name, models,
          points: null,
          wargear: [...new Set(collectGear(u))]
        });
      }
    }
    if (!roster.units.length) throw new Error('The payload parsed, but contained no units.');
    return roster;
  }

  /* =====================================================================
     BattleScribe / New Recruit ROSTER EXPORT  ({"roster":{forces:[...]}})
     ---------------------------------------------------------------------
     This is what New Recruit's "Export → JSON" produces, and it is by far
     the richest input: unlike a share link it embeds the full datasheet —
     unit characteristics, every weapon profile with its keywords, per-unit
     points, and the battlefield-role categories. Units imported this way
     need no placeholder stats at all.
     ===================================================================== */

  const chr = (prof, name) => {
    const c = (prof.characteristics || []).find(c => c.name === name);
    return c ? String(c.$text == null ? c.text : c.$text).trim() : null;
  };
  const numOf = s => { const m = /-?\d+/.exec(s || ''); return m ? parseInt(m[0], 10) : null; };

  // walk every node in a selection subtree
  function walk(node, fn, depth) {
    fn(node, depth || 0);
    for (const c of node.selections || []) walk(c, fn, (depth || 0) + 1);
  }

  // Models: a `type:"model"` node contributes its own `number` and we do not
  // descend into it (its children are wargear). Group wrappers multiply.
  function countModelsBS(node, mult) {
    mult = mult === undefined ? 1 : mult;
    if (node.type === 'model') return (node.number == null ? 1 : node.number) * mult;
    const m = mult * (node.number == null ? 1 : node.number);
    let s = 0;
    for (const c of node.selections || []) s += countModelsBS(c, m);
    return s;
  }

  const WEAPON_TYPES = { 'Ranged Weapons': 'R', 'Melee Weapons': 'M' };

  // GW keyword text -> engine keyword
  function normKeywords(text) {
    if (!text || text === '-') return [];
    return text.split(',').map(s => s.trim()).filter(Boolean).map(k => {
      if (/^close[- ]quarters$/i.test(k)) return 'Pistol';        // identical for rules purposes
      const anti = /^anti-(.+?)\s*(\d)\+?$/i.exec(k);
      if (anti) return `Anti-${anti[1].trim().toUpperCase()} ${anti[2]}`;
      // title-case the known families so hasKw()/kwVal() match
      const known = ['Rapid Fire', 'Sustained Hits', 'Devastating Wounds', 'Lethal Hits',
                     'Twin-linked', 'Ignores Cover', 'Indirect Fire', 'Extra Attacks',
                     'Precision', 'Hazardous', 'Torrent', 'Assault', 'Heavy', 'Pistol',
                     'Blast', 'Lance', 'Melta', 'Psychic', 'One Shot'];
      for (const kw of known) {
        const re = new RegExp('^' + kw.replace(/[-]/g, '[- ]') + '(\\s+\\d+)?$', 'i');
        const m = re.exec(k);
        if (m) return kw + (m[1] ? m[1] : '');
      }
      return k;
    });
  }

  function weaponFromProfile(prof) {
    const type = WEAPON_TYPES[prof.typeName];
    if (!type) return null;
    // Some entries exist only to carry a rule and have a blank profile
    // (a T'au Shield Drone's "shield", for instance). Those are not weapons.
    const aTxt = chr(prof, 'A'), sTxt = chr(prof, 'S'), dTxt = chr(prof, 'D');
    const blank = v => v == null || v === '' || v === '-' || v === '–';
    if (blank(aTxt) && blank(sTxt) && blank(dTxt)) return null;
    const rangeTxt = chr(prof, 'Range') || '';
    const w = {
      n: String(prof.name || 'Weapon').replace(/^[➤►▸]\s*/, '').trim(),
      type,
      rng: type === 'M' ? 0 : (numOf(rangeTxt) || 12),
      a: chr(prof, 'A') || '1',
      sk: numOf(chr(prof, type === 'M' ? 'WS' : 'BS')) || 4,
      s: numOf(chr(prof, 'S')) || 4,
      ap: Math.abs(numOf(chr(prof, 'AP')) || 0),
      d: chr(prof, 'D') || '1',
      kw: normKeywords(chr(prof, 'Keywords'))
    };
    if (/^\d+$/.test(String(w.a))) w.a = +w.a;
    if (/^\d+$/.test(String(w.d))) w.d = +w.d;
    // "Weapon - strike" / "- sweep" are alternate profiles of one weapon
    const dash = w.n.split(' - ');
    if (dash.length > 1) { w.base = dash[0].trim(); w.variant = dash.slice(1).join(' - ').trim(); }
    else w.base = w.n;
    w.base = w.base.replace(/\s*\([^)]*\)\s*$/, '').trim();
    return w;
  }

  function parseUnitBS(sel) {
    const cats = sel.categories || [];
    const primary = cats.find(c => c.primary);
    const role = normRole(primary ? primary.name : 'Infantry');
    const kw = cats.map(c => c.name)
      .filter(n => !/^Faction:/i.test(n))
      .map(n => n.toUpperCase());

    /* Unit characteristics. A unit may carry SEVERAL Unit profiles — T'au are the
       worst case: drones, turrets and battlesuits in one unit, with different
       W/Sv/OC. The simulator models a unit as one blob, so we must choose the
       profile that covers the most models rather than whichever appears first. */
    const unitProfiles = [];
    walk(sel, n => { for (const p of n.profiles || []) if (p.typeName === 'Unit') unitProfiles.push(p); });

    // count models per named model-node so profiles can be attributed
    const modelCounts = [];
    walk(sel, n => { if (n.type === 'model' && n.name) modelCounts.push({ name: norm(n.name), n: n.number == null ? 1 : n.number }); });
    const totalModels = Math.max(1, countModelsBS(sel));

    /* Attribute each model node to exactly ONE profile — the most specific match.
       Names nest ("Breacher Fire Warrior" is a prefix of "Breacher Fire Warrior
       Shas'ui"), so letting every profile claim every partial match double-counts. */
    function attributeAll(profiles) {
      const tally = new Map(profiles.map(p => [p, 0]));
      for (const m of modelCounts) {
        let best = null, bestLen = -1;
        for (const p of profiles) {
          const pn = norm(p.name);
          if (m.name === pn || m.name.includes(pn) || pn.includes(m.name)) {
            // prefer the longest profile name that still matches
            if (pn.length > bestLen) { bestLen = pn.length; best = p; }
          }
        }
        if (best) tally.set(best, tally.get(best) + m.n);
      }
      return tally;
    }
    let unitProf = null, profileMix = [];
    if (unitProfiles.length === 1) {
      unitProf = unitProfiles[0];
      profileMix = [{ profile: unitProfiles[0], models: totalModels }];
    } else if (unitProfiles.length > 1) {
      const tally = attributeAll(unitProfiles);
      const scored = unitProfiles.map(p => ({ profile: p, models: tally.get(p) }));
      const claimed = scored.reduce((s, x) => s + x.models, 0);
      // whatever is unaccounted for belongs to the profile named after the unit
      const main = scored.find(x => norm(x.profile.name) === norm(sel.name)) || scored[0];
      if (claimed < totalModels) main.models += totalModels - claimed;
      scored.sort((a, b) => b.models - a.models);
      profileMix = scored.filter(x => x.models > 0);
      unitProf = profileMix.length ? profileMix[0].profile : unitProfiles[0];
    }

    // weapons, with exact bearer counts taken from each selection's `number`
    const byBase = new Map();
    walk(sel, n => {
      const bearers = n.number == null ? 1 : n.number;
      for (const p of n.profiles || []) {
        const w = weaponFromProfile(p);
        if (!w) continue;
        const key = w.type + '|' + w.base;
        const prev = byBase.get(key);
        // `variants` lists only the profiles we did NOT keep
        if (!prev) { w.bearers = bearers; w.variants = []; byBase.set(key, w); }
        else {
          // same weapon seen again: sum bearers, or record an alternate profile
          if (w.variant && prev.variant && w.variant !== prev.variant) prev.variants.push(w.variant);
          else prev.bearers += bearers;
        }
      }
    });
    const weapons = [...byBase.values()].map(w => {
      const out = { n: w.base + (w.variant ? ` (${w.variant})` : ''), type: w.type, rng: w.rng,
                    a: w.a, sk: w.sk, s: w.s, ap: w.ap, d: w.d, kw: w.kw, bearers: w.bearers };
      if (w.variants && w.variants.length) out.altProfiles = w.variants;
      return out;
    });

    // abilities and rules
    const abilities = [];
    const seenAb = new Set();
    walk(sel, n => {
      for (const p of n.profiles || []) {
        if (p.typeName === 'Unit' || WEAPON_TYPES[p.typeName]) continue;
        const desc = (p.characteristics || []).map(c => c.$text == null ? c.text : c.$text)
          .filter(Boolean).join(' ');
        if (p.name && !seenAb.has(p.name)) { seenAb.add(p.name); abilities.push({ n: p.name, d: desc }); }
      }
      for (const r of n.rules || []) {
        if (r.name && !seenAb.has(r.name)) { seenAb.add(r.name); abilities.push({ n: r.name, d: r.description || '' }); }
      }
    });

    const fnpRule = abilities.find(a => /^Feel No Pain\s*(\d)\+/i.test(a.n));

    /* Points. The unit node's own cost excludes paid wargear, which is priced on
       the nested selection that carries it (a T'au Crisis team's missile pods, for
       instance). Sum every "pts" cost in the subtree or the army total comes up short. */
    let points = null;
    walk(sel, n => {
      for (const c of n.costs || []) {
        if (c.name === 'pts' && typeof c.value === 'number' && c.value !== 0) {
          points = (points || 0) + c.value;
        }
      }
    });

    /* Who leads whom. BattleScribe records an attachment on BOTH ends -- an
       outgoing "Leading" association on the leader and an incoming one on the
       bodyguard -- and it is the only place the real pairing is written down.
       Without it the engine has to GUESS from the Leader ability's prose, which
       cannot tell Khârn's Berzerkers from Lord Invocatus's when a list fields
       two identical squads and the two leaders grant different things. */
    const leadRel = rel => (rel || [])
      .filter(a => /^leading$/i.test(String(a.name || '')))
      .map(a => a.to || a.from).filter(Boolean);

    /* The list names its Warlord as a selection called "Warlord" under the unit
       (or under the model in it). The engine pays a Warlord's Command point on
       that and nothing else, so a list that loses the mark loses the point. */
    const isWarlord = s => (s.selections || []).some(x => /^warlord$/i.test(String(x.name || '').trim()) || isWarlord(x));

    return {
      name: sel.name || 'Unnamed unit',
      rosterId: sel.id || null,
      warlord: isWarlord(sel),
      leads: leadRel(sel.associations),
      ledBy: leadRel(sel.incomingAssociations),
      role, nrRole: primary ? primary.name : role,
      models: Math.max(1, countModelsBS(sel)),
      points,
      keywords: kw,
      stats: unitProf ? {
        name: unitProf.name,
        m:  numOf(chr(unitProf, 'M')),
        t:  numOf(chr(unitProf, 'T')),
        sv: numOf(chr(unitProf, 'Sv')),
        w:  numOf(chr(unitProf, 'W')),
        ld: numOf(chr(unitProf, 'LD')),
        oc: numOf(chr(unitProf, 'OC')),
        inv: numOf(chr(unitProf, 'InSv'))
      } : null,
      fnp: fnpRule ? +/(\d)\+/.exec(fnpRule.n)[1] : null,
      weapons, abilities,
      // Objective control is per model and drives scoring directly, so weight it
      // across the mix rather than assuming every model shares the main profile.
      ocWeighted: profileMix.length > 1
        ? profileMix.reduce((s, x) => s + x.models * (numOf(chr(x.profile, 'OC')) || 0), 0) / totalModels
        : null,
      profileMix: profileMix.length > 1
        ? profileMix.map(x => ({ name: x.profile.name, models: x.models,
                                 t: numOf(chr(x.profile, 'T')), sv: numOf(chr(x.profile, 'Sv')),
                                 w: numOf(chr(x.profile, 'W')), oc: numOf(chr(x.profile, 'OC')),
                                 inv: numOf(chr(x.profile, 'InSv')) || 0 }))
        : null,
      wargear: weapons.map(w => w.n)
    };
  }

  function parseRosterExport(raw) {
    const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const roster = p.roster || p;
    if (!roster.forces || !roster.forces.length) throw new Error('No "forces" in this roster export.');

    const units = [];
    let faction = null, battleSize = null, detachment = null;

    for (const force of roster.forces) {
      if (!faction) faction = force.catalogueName || force.name || null;
      for (const sel of force.selections || []) {
        const isConfig = (sel.categories || []).some(c => c.name === 'Configuration');
        if (isConfig) {
          const pick = (sel.selections || [])[0];
          if (/battle size/i.test(sel.name) && pick) battleSize = pick.name;
          if (/detachment/i.test(sel.name) && pick) detachment = pick.name;
          continue;
        }
        if (sel.type !== 'unit' && sel.type !== 'model') continue;
        units.push(parseUnitBS(sel));
      }
    }
    if (!units.length) throw new Error('The roster export parsed, but contained no units.');

    const ptsCost = (roster.costs || []).find(c => c.name === 'pts');
    return {
      source: 'newrecruit-roster',
      name: roster.name || 'Imported list',
      faction: faction || 'Imported',
      points: ptsCost ? ptsCost.value : units.reduce((s, u) => s + (u.points || 0), 0),
      battleSize, detachment,
      gameSystem: roster.gameSystemName || null,
      units,
      hasPerUnitPoints: true,
      hasFullStats: true
    };
  }

  /* ================= plain-text export parsing ================= */
  const SECTION = /^(EPIC HEROE?S?|CHARACTERS?|BATTLELINE|INFANTRY|MOUNTED|BEASTS?|MONSTERS?|VEHICLES?|SWARMS?|DEDICATED TRANSPORTS?|FORTIFICATIONS?|ALLIED UNITS|OTHER DATASHEETS|AIRCRAFT)\s*$/i;
  const UNIT_LINE = /^(.+?)\s*[\(\[](\d+)\s*(?:pts|points?)[\)\]]\s*$/i;

  function parseText(text) {
    const lines = String(text).replace(/\r/g, '').split('\n');
    const roster = { source: 'newrecruit-text', name: null, faction: null, points: null,
                     battleSize: null, detachment: null, units: [], hasPerUnitPoints: true };
    let role = 'Infantry', nrRole = 'Infantry', cur = null;

    const flush = () => { if (cur) { cur.models = Math.max(1, cur.models || 1); roster.units.push(cur); } cur = null; };

    for (const rawLine of lines) {
      const line = rawLine.replace(/\t/g, '  ');
      const t = line.trim();
      if (!t) continue;

      const indented = /^\s/.test(line) || /^[•◦*\-•◦]/.test(t);

      if (!indented && SECTION.test(t)) { flush(); nrRole = t; role = normRole(t); continue; }

      const um = !indented ? UNIT_LINE.exec(t) : null;
      if (um) {
        const nm = um[1].trim(), pts = +um[2];
        if (!roster.name) { roster.name = nm; roster.points = pts; continue; }   // header line
        flush();
        cur = { name: nm, role, nrRole, models: 0, points: pts, wargear: [] };
        continue;
      }

      if (!indented && !cur && !roster.faction && /[A-Za-z]/.test(t) && !UNIT_LINE.test(t)) {
        if (/detachment|warband|host|company|spearhead|task force|onslaught|conclave|brigade/i.test(t) && !roster.detachment)
          roster.detachment = t;
        else if (/^(strike force|incursion|combat patrol|onslaught)/i.test(t)) roster.battleSize = t;
        else if (!roster.faction) roster.faction = t;
        continue;
      }

      if (cur && indented) {
        const body = t.replace(/^[•◦*\-•◦]\s*/, '').trim();
        const cm = /^(\d+)\s*x\s*(.+)$/i.exec(body);
        const qty = cm ? +cm[1] : 1;
        const nm = cm ? cm[2].trim() : body;
        // a top-level bullet naming models (not a marker like "Warlord")
        const topLevel = /^[••]/.test(t) || /^\s{1,4}\S/.test(line);
        if (topLevel && cm && !/^warlord$/i.test(nm)) cur.models += qty;
        cur.wargear.push(nm);
      }
    }
    flush();
    if (!roster.units.length) throw new Error('No units found — is this a New Recruit text export?');
    roster.units.forEach(u => { u.wargear = [...new Set(u.wargear)]; });
    if (roster.points == null) roster.points = roster.units.reduce((s, u) => s + (u.points || 0), 0);
    if (!roster.name) roster.name = 'Imported list';
    return roster;
  }

  function parse(input) {
    const kind = sniff(input);
    if (kind === 'json') {
      const obj = typeof input === 'string' ? JSON.parse(input) : input;
      // "Export -> JSON" gives a BattleScribe roster (full stats);
      // the share-link API gives an option tree (structure only).
      if ((obj.roster && obj.roster.forces) || obj.forces) return parseRosterExport(obj);
      return parseShareJson(obj);
    }
    if (kind === 'text') return parseText(input);
    throw new Error('Paste the list JSON or a text export, or use the URL field.');
  }

  /* ================= fetching ================= */
  // Tries a same-origin proxy first (serve.py exposes /nr/<code>), then the
  // upstream endpoint directly, which normally fails CORS from a browser.
  async function fetchList(codeOrUrl) {
    const code = extractCode(codeOrUrl);
    if (!code) throw new Error('Could not find a share code in that URL.');
    const attempts = [
      { url: `/nr/${encodeURIComponent(code)}`, why: 'local proxy' },
      { url: RPC(code), why: 'newrecruit.eu directly' }
    ];
    const errs = [];
    for (const a of attempts) {
      try {
        const r = await fetch(a.url, { headers: { 'Accept': 'application/json' } });
        if (!r.ok) { errs.push(`${a.why}: HTTP ${r.status}`); continue; }
        const txt = await r.text();
        if (!txt || txt === 'null') { errs.push(`${a.why}: list not found`); continue; }
        return parseShareJson(txt);
      } catch (e) { errs.push(`${a.why}: ${e.message}`); }
    }
    const err = new Error('Could not fetch the list in the browser (' + errs.join('; ') + ').');
    err.code = code; err.rpcUrl = RPC(code); err.corsBlocked = true;
    throw err;
  }

  /* ================= mapping onto simulator datasheets ================= */
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  function matchDef(name, role) {
    const target = norm(name);
    const tokens = new Set(target.split(' ').filter(w => w.length > 2));
    let best = null, bestScore = 0;
    for (const f in FACTIONS) for (const d of FACTIONS[f]) {
      // only ever match against built-in datasheets — never against a
      // placeholder created by an earlier import (those dedupe by id)
      if (String(d.id).startsWith('nr_')) continue;
      const dn = norm(d.name);
      let score = 0;
      if (dn === target) score = 100;
      else {
        const dt = new Set(dn.split(' ').filter(w => w.length > 2));
        let overlap = 0; tokens.forEach(t => { if (dt.has(t)) overlap++; });
        if (!overlap) continue;
        score = overlap / Math.max(1, Math.max(tokens.size, dt.size)) * 60;
        if (d.role === role) score += 12;
      }
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return bestScore >= 55 ? best : null;      // only accept confident matches
  }

  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); }

  // Base size in mm. Delegated to BASES so a share link, a JSON export and the
  // compendium panel all give one datasheet the SAME base -- they used to give
  // three different answers, none of which was the real one.
  function guessBase(unit) {
    const w = unit.stats && unit.stats.w;
    return (typeof BASES !== 'undefined')
      ? BASES.mmFor(unit.name, unit.keywords, w)
      : 32;
  }

  // Full datasheet from a roster export — real characteristics, no guessing.
  function makeDefFromStats(unit, factionLabel) {
    const s = unit.stats;
    const def = {
      id: 'nr_' + slug(factionLabel) + '_' + slug(unit.name) + '_' + unit.models,
      name: unit.name,
      role: unit.role,
      pts: unit.points || 0,
      models: unit.models,
      base: guessBase(unit),
      kw: unit.keywords.slice(),
      m: s.m || 6, t: s.t || 4, sv: s.sv || 4,
      w: s.w || 1, ld: s.ld || 7, oc: s.oc == null ? 1 : s.oc,
      weapons: unit.weapons.map(w => ({ ...w })),
      abilities: unit.abilities.slice(0, 12),
      imported: true
    };
    if (s.inv) def.inv = s.inv;
    if (unit.fnp) def.fnp = unit.fnp;
    // hand the real per-profile mix to the engine so it can build allocation
    // groups (05.03) instead of treating the unit as homogeneous
    // 19.01 — who this leader may attach to, straight off the datasheet
    const leaderAb = (unit.abilities || []).find(a => /^leader$/i.test(a.n));
    if (leaderAb) {
      const body = String(leaderAb.d).split(/attached to the following units?:?/i)[1];
      if (body) {
        const list = body.split(/[\n\u2022\-,]/).map(x => x.replace(/[*^_]/g, '').trim())
                         .filter(x => x.length > 2 && !/^and$/i.test(x));
        if (list.length) def.leaderTargets = list;
      }
    }
    if (unit.profileMix) def.profileMix = unit.profileMix.map(m => ({
      name: m.name, models: m.models, t: m.t, sv: m.sv, w: m.w, oc: m.oc, inv: m.inv || 0
    }));
    // 03.04 — "a model that does not have any melee weapons cannot make melee
    // attacks". Never invent one; many T'au units genuinely have none.
    if (unit.ocWeighted != null) def.oc = Math.round(unit.ocWeighted * 100) / 100;
    if (unit.profileMix) def.abilities.unshift({
      n: 'Mixed model profiles — simplified',
      d: 'This unit contains models with different characteristics (' +
         unit.profileMix.map(p => `${p.models}x ${p.name} T${p.t} Sv${p.sv}+ W${p.w} OC${p.oc}`).join('; ') +
         `). The simulator uses one blob profile, so the majority profile (${s.name || unit.name}) is ` +
         'applied to every model; only OC is averaged across the mix. Wound allocation across ' +
         'differing profiles needs allocation groups (delta item H1).'
    });
    if (!def.weapons.some(w => w.type === 'M')) def.noMelee = true;
    const alts = unit.weapons.filter(w => w.altProfiles && w.altProfiles.length);
    if (alts.length) def.abilities.unshift({
      n: 'Alternate weapon profiles',
      d: alts.map(w => `${w.n} also has: ${w.altProfiles.join(', ')}`).join('; ') +
         '. The simulator uses one profile per weapon — edit the JSON to switch.'
    });
    return def;
  }

  // Build an editable placeholder datasheet from role + model count.
  function makeDef(unit, factionLabel) {
    const a = ARCHETYPE[unit.role] || ARCHETYPE.Infantry;
    const def = {
      id: 'nr_' + slug(factionLabel) + '_' + slug(unit.name) + '_' + unit.models,
      name: unit.name,
      role: unit.role,
      pts: unit.points || 0,
      models: unit.models,
      // the roster's own role keywords are all a share link gives us; BASES
      // still prefers the real table when it knows the datasheet by name
      base: (typeof BASES !== 'undefined')
        ? BASES.mmFor(unit.name, ROLE_KW[unit.role] || ['INFANTRY'], a.w)
        : a.base,
      // 19.x -- an EPIC HERO cannot carry an enhancement, and the share payload
      // is the only place that says so: normRole folds Epic Hero into Character.
      kw: [...(ROLE_KW[unit.role] || ['INFANTRY']),
           ...(/epic hero/i.test(unit.nrRole || '') ? ['EPIC HERO'] : [])],
      m: a.m, t: a.t, sv: a.sv, w: a.w, ld: a.ld, oc: a.oc,
      weapons: guessWeapons(unit.wargear, unit.role),
      abilities: [{
        n: 'Imported — stats are placeholders',
        d: `Imported from New Recruit as ${unit.nrRole}. New Recruit share links do not carry ` +
           `datasheet characteristics, so these are archetype values. Edit them in the ` +
           `datasheet JSON box.` + (unit.wargear.length ? ` Wargear listed: ${unit.wargear.join(', ')}.` : '')
      }],
      placeholder: true
    };
    if (a.inv) def.inv = a.inv;
    return def;
  }

  /* Convert a parsed roster into a simulator army, registering any new
     datasheets under an "<faction> (imported)" catalogue entry. */
  function toArmy(roster) {
    const factionLabel = (roster.faction || 'Imported') + ' (imported)';
    const created = [], matched = [];
    const bucket = FACTIONS[factionLabel] || (FACTIONS[factionLabel] = []);
    const army = { name: roster.name, faction: factionLabel, units: [] };
    const usedNames = new Map();

    for (const u of roster.units) {
      const id = 'nr_' + slug(roster.faction || 'imported') + '_' + slug(u.name) + '_' + u.models;

      // A roster export carries real characteristics — always prefer those over
      // a name match against a built-in datasheet, and over any older placeholder.
      if (u.stats) {
        const fresh = makeDefFromStats(u, roster.faction || 'imported');
        const existingIdx = bucket.findIndex(d => d.id === id);
        if (existingIdx >= 0) bucket[existingIdx] = Object.assign(bucket[existingIdx], fresh, { placeholder: false });
        else bucket.push(fresh);
        const def0 = bucket.find(d => d.id === id);
        if (!created.some(d => d.id === def0.id)) created.push(def0);
        const n0 = (usedNames.get(u.name) || 0) + 1;
        usedNames.set(u.name, n0);
        army.units.push({ defId: def0.id, name: n0 > 1 ? `${u.name} ${n0}` : u.name,
                          rosterId: u.rosterId || null });
        continue;
      }

      let def = matchDef(u.name, u.role);
      if (def) matched.push({ from: u.name, to: def.name });
      else {
        def = bucket.find(d => d.id === id) || Game.findDef(id);
        if (!def) { def = makeDef(u, roster.faction || 'imported'); bucket.push(def); }
        else if (def.placeholder) {
          // Reusing a placeholder from an earlier import: take any better data
          // this source has. A text export carries per-unit points; the JSON
          // share payload does not, so this fills the gap rather than clobbering.
          if (u.points && !def.pts) def.pts = u.points;
          if (u.wargear.length) {
            const known = new Set((def.abilities[0] && /Wargear listed: (.+)\.$/.exec(def.abilities[0].d) || [, ''])[1]
              .split(', ').filter(Boolean));
            u.wargear.forEach(w => known.add(w));
            if (def.abilities[0]) def.abilities[0].d =
              def.abilities[0].d.replace(/( Wargear listed: .+\.)?$/, ' Wargear listed: ' + [...known].join(', ') + '.');
          }
        }
        if (!created.some(d => d.id === def.id)) created.push(def);
      }
      const n = (usedNames.get(u.name) || 0) + 1;
      usedNames.set(u.name, n);
      army.units.push({ defId: def.id, name: n > 1 ? `${u.name} ${n}` : u.name,
                        rosterId: u.rosterId || null });
    }

    /* Turn the roster's own ids into roster-entry indices, so an attachment
       survives being saved, reloaded and rebuilt into a game. Recorded on the
       LEADER as `leads`, because that is the direction the engine attaches in. */
    const byRosterId = new Map();
    army.units.forEach((e, i) => { if (e.rosterId) byRosterId.set(e.rosterId, i); });
    roster.units.forEach((u, i) => {
      const entry = army.units[i];
      if (!entry) return;
      // the Warlord mark: a selection in a JSON export, a bullet in a text one
      if (u.warlord || (u.wargear || []).some(w => /^warlord$/i.test(String(w).trim()))) entry.warlord = true;
      const hosts = (u.leads || []).map(id => byRosterId.get(id))
                                   .filter(x => x != null && x !== i);
      if (hosts.length) entry.leads = hosts;
      // a bodyguard that names its leader lets us record the pair from either end
      (u.ledBy || []).forEach(id => {
        const li = byRosterId.get(id);
        if (li == null || li === i) return;
        const leader = army.units[li];
        leader.leads = leader.leads || [];
        if (!leader.leads.includes(i)) leader.leads.push(i);
      });
    });

    if (!bucket.length) delete FACTIONS[factionLabel];
    return { army, created, matched, roster, factionLabel: bucket.length ? factionLabel : null };
  }

  return { RPC, extractCode, sniff, parse, parseShareJson, parseText, parseRosterExport,
           fetchList, toArmy, matchDef, countModels, countModelsBS, normKeywords, ARCHETYPE };
})();

/* ---- persist imported datasheets across sessions ---- */
function loadImportedDatasheets() {
  try {
    const imp = JSON.parse(localStorage.getItem('wh40k.imported') || 'null');
    if (!imp) return;
    for (const f in imp) {
      FACTIONS[f] = FACTIONS[f] || [];
      imp[f].forEach(d => { if (!FACTIONS[f].some(x => x.id === d.id)) FACTIONS[f].push(d); });
    }
  } catch {}
}
function saveImportedDatasheets() {
  const imp = {};
  for (const f in FACTIONS) {
    // nr_ = New Recruit import, cx_ = added from the compendium; both are
    // user-generated and must survive a reload.
    const ds = FACTIONS[f].filter(d => /^(nr|cx)_/.test(String(d.id)));
    if (ds.length) imp[f] = ds;
  }
  try { localStorage.setItem('wh40k.imported', JSON.stringify(imp)); } catch {}
}
