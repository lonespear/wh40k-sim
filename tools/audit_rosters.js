#!/usr/bin/env node
/*
 * Do imported armies have the right number of models in each unit?
 *
 *   node tools/audit_rosters.js            # sample of the corpus
 *   node tools/audit_rosters.js -n 60      # more lists
 *   node tools/audit_rosters.js --faction orks --verbose
 *
 * WHY THIS EXISTS
 * ---------------
 * A tournament roster prints a unit header and then its wargear:
 *
 *     Beast Snagga Boyz (85 points)
 *       9x Choppa
 *       9x Slugga
 *       1x Nob's big choppa
 *
 * Every model carries a body weapon, so the largest "Nx" under a header is a
 * sound LOWER BOUND on that unit's model count. Comparing it against the unit
 * the compendium actually builds found that most multi-model units are being
 * built at their datasheet's MINIMUM squad size instead of the size the roster
 * declares -- a 9-model Beast Snagga Boyz mob arriving as 3 models.
 *
 * That matters more than it sounds. The under-building is not uniform: some
 * factions' cached lists come out almost intact while others lose most of their
 * bodies, so a head-to-head between two imported lists is comparing one army at
 * full strength against another at a third of it. It invalidates list-vs-list
 * comparison outright, and it is invisible from the points total, which is read
 * from the roster text rather than recomputed.
 *
 * FALSE POSITIVES, and why the bound is only a lower bound
 * --------------------------------------------------------
 * A single-model VEHICLE or MONSTER can carry "2x Heavy bolter", which this
 * would read as two models. Those are skipped by keyword. A unit whose models
 * carry two body weapons each (pistol + close-combat weapon) is *under*counted
 * by this rule, never over -- so a MISMATCH it reports is real, while a unit it
 * passes may still be wrong.
 */

const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));
const ROSTER = require(path.join(ROOT, 'js', 'roster.js'));

// see tools/engine_ctx.js: a hand-built context has no published layout cards
const ctx = require('./engine_ctx.js').engineContext(['data.js', 'engine.js']);
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const f = path.join(ROOT, url.replace(/^\//, ''));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
};
eval(fs.readFileSync(path.join(ROOT, 'js', 'compendium.js'), 'utf8')
       .replace(/if \(typeof module[\s\S]*$/, '') + ';global.COMP = COMP;');

const CORPUS = path.join(ROOT, 'data', 'meta', 'lists.json');
const nrm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function args() {
  const a = { n: 24 };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'verbose') a.verbose = true;
    else if (k === 'n') a.n = +v[++i];
    else a[k] = v[++i];
  }
  return a;
}

/* Wargear that is NOT carried one-per-model, and so must not contribute to the
   bound. Drones are the big one: they are wargear rather than models in this
   edition -- a real T'au roster contains no drone model profiles -- so three
   Crisis Battlesuits listing "4x Shield Drone" would otherwise read as a
   4-model unit built as 3. */
const NOT_PER_MODEL = /\bdrone\b|\bdrones\b/i;

/**
 * How many models each unit header declares.
 *
 * Two readings, in order of trust:
 *
 *   1. SUM THE MODEL PROFILES. Where a block names its model types, that is the
 *      answer and it is exact:
 *          • 1x Crisis Sunforge Shas'vre
 *          • 2x Crisis Sunforge Shas'ui        -> 3 models
 *      A profile is a bulleted "Nx Name" line whose next line is also bulleted;
 *      a wargear bullet is followed by bare continuation lines.
 *
 *   2. Otherwise fall back to the largest "Nx wargear" count, which is a LOWER
 *      bound -- every model carries a body weapon.
 *
 * Reading 2 alone is not sound, which is why 1 exists: two Crisis suits with two
 * fusion blasters each print "4x Fusion blaster" and would read as four models.
 *
 * This is deliberately a second, independent implementation of the same
 * question js/roster.js answers. If it simply called the parser it would agree
 * with it by construction and would be checking nothing.
 */
function declaredCounts(text) {
  const raw = String(text).split('\n');
  const HEAD = /^(.+?)\s*\((\d+)\s*points?\)$/i;
  /* A sub-bullet glyph is unambiguous: a line starting with one is always a
     child, whatever the indentation. Only where the SAME glyph is reused at
     every level does indentation have to arbitrate. */
  const isSub = s => /^[◦▪·‣]\s*/.test(s);
  const isTop = s => /^[•●*\-]\s*/.test(s);
  const isBullet = s => isTop(s) || isSub(s);
  const strip = s => s.replace(/^[•●*\-◦▪·‣]\s*/, '');
  const indentOf = s => /^\s*/.exec(s)[0].length;
  const out = [];
  let cur = null, bareBlock = false;

  const peek = (k) => {
    for (let j = k + 1; j < raw.length; j++) {
      const s = raw[j];
      if (!s.trim()) continue;
      return { ind: indentOf(s), t: s.trim() };
    }
    return null;
  };
  /* Does this unit's block contain BARE (unbulleted) wargear lines? Only then is
     "next line is bulleted at the same indent" safe evidence of a model profile;
     in a block where every line is bulleted, that rule would count wargear as
     models and a 20-strong mob would declare 79. */
  const hasBare = (k) => {
    for (let j = k; j < raw.length; j++) {
      const t2 = raw[j].trim();
      if (!t2) continue;
      if (HEAD.test(t2)) return false;
      if (!isBullet(t2) && /^(\d+)x\s+/.test(t2)) return true;
    }
    return false;
  };

  for (let i = 0; i < raw.length; i++) {
    const t = raw[i].trim();
    if (!t) continue;
    const head = HEAD.exec(t);
    if (head) {
      cur = { name: head[1].trim(), max: 0, profileSum: 0 };
      out.push(cur);
      bareBlock = hasBare(i + 1);
      continue;
    }
    if (!cur) continue;

    const wep = /^(\d+)x\s+(.+)$/.exec(strip(t));
    if (!wep) continue;

    const ind = indentOf(raw[i]);
    const nx = peek(i);
    const profile = isTop(t) && nx &&
      (isSub(nx.t) || (isTop(nx.t) && (nx.ind > ind || (nx.ind === ind && bareBlock))));
    if (profile) cur.profileSum += +wep[1];
    else if (!NOT_PER_MODEL.test(wep[2])) cur.max = Math.max(cur.max, +wep[1]);
  }
  out.forEach(u => { if (u.profileSum > 0) u.max = u.profileSum; });
  return out;
}

/* Units that are one model by definition, and so cannot be "short". They have to
   be excluded because the largest-wargear-count rule over-reads them: Commander
   Shadowsun is a single model carrying "2x High-energy fusion blaster", which
   this would otherwise report as a 2-model unit built as 1. */
const SINGLE = ['VEHICLE', 'MONSTER', 'TITANIC', 'TOWERING', 'EPIC HERO'];

(async () => {
  if (!fs.existsSync(CORPUS)) {
    console.error('no data/meta/lists.json — run: python tools/fetch_meta_lists.py');
    process.exit(1);
  }
  const a = args();
  let corpus = JSON.parse(fs.readFileSync(CORPUS, 'utf8')).lists;
  if (a.faction) corpus = corpus.filter(l => nrm(l.faction).includes(nrm(a.faction)));
  await COMP.loadArmies();

  // spread across factions first, so the report covers the game rather than one
  // army; --per raises how many lists are taken from each
  const per = +a.per || 1;
  const byFac = new Map();
  for (const l of corpus) {
    const k = l.faction;
    if (!byFac.has(k)) byFac.set(k, []);
    if (byFac.get(k).length < per) byFac.get(k).push(l);
  }
  const picked = [].concat(...[...byFac.values()]).slice(0, a.n);

  const perFaction = [];
  let totChecked = 0, totBad = 0, totMissing = 0, totDeclared = 0;
  let totUnmatched = 0, totUnits = 0;

  for (const e of picked) {
    let r;
    try { r = ROSTER.parse(e.listText); } catch (err) { continue; }
    const decl = declaredCounts(e.listText);
    const label = 'AUD:' + e.listUid;
    FACTIONS[label] = [];
    let army;
    try {
      const built = await COMP.armyFromRoster(r, {
        army: COMP.armyForFaction(e.faction, r.faction),
        register: d => { const i = FACTIONS[label].findIndex(x => x.id === d.id);
                         if (i >= 0) FACTIONS[label][i] = d; else FACTIONS[label].push(d); },
        findDef: id => FACTIONS[label].find(d => d.id === id) });
      army = built.army;
    } catch (err) { continue; }
    army.faction = label;

    let g;
    try {
      g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
        deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
        armies: [JSON.parse(JSON.stringify(army)), JSON.parse(JSON.stringify(army))] });
    } catch (err) { continue; }

    let checked = 0, bad = 0, missing = 0, declared = 0;
    const rows = [];

    /* Pair built units to roster declarations BY SIZE, not by position.
       A list fielding four Gretchin mobs of 22/11/11/11 has four "Gretchin"
       headers, and armyFromRoster does not preserve roster order (attached
       leaders are merged into their hosts), so positional matching invented
       three shortfalls out of ordering noise. Sorting both sides descending and
       pairing index-wise is order-independent and still shows a real shortfall:
       if every mob is undersized, every pair is still short. */
    const groupBy = (arr, key) => {
      const m = new Map();
      for (const x of arr) {
        const k = key(x);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(x);
      }
      return m;
    };
    /* The SINGLE exclusion has to be qualified by the model count. Attaching a
       leader (19.03) merges its KEYWORDS into the host, so a 23-model Gretchin
       mob with a named character in it comes back tagged EPIC HERO — and
       excluding it dropped the biggest mob from the group, leaving the small
       ones to be paired against the big declaration. A unit built with more than
       one model is multi-model whatever its keywords say. */
    const mine = g.units.filter(x => x.owner === 0 &&
      !(x.models <= 1 && SINGLE.some(k => (x.def.kw || []).includes(k))));
    totUnits += mine.length;
    /* Group on the unit's ROSTER name, not its datasheet name. Attaching a
       leader (19.03) rebuilds the host's datasheet as a combined one under a
       different name, so a mob with a Runtherd attached fell out of its own
       group and got paired against the wrong declaration. `u.name` is the name
       the roster gave it and survives the merge. */
    const builtG = groupBy(mine, u => nrm(u.name || u.def.name));
    const declG = groupBy(decl, d => nrm(d.name));

    for (const [name, units] of builtG) {
      let ds = declG.get(name);
      if (!ds) {                                   // fuzzy: one name contains the other
        for (const [dn, arr] of declG) {
          if ((name.includes(dn) && dn.length > 6) || (dn.includes(name) && name.length > 6)) {
            ds = arr; break;
          }
        }
      }
      if (!ds) { totUnmatched += units.length; continue; }
      const b = units.map(u => u).sort((x, y) => y.models - x.models);
      const d = ds.slice().sort((x, y) => y.max - x.max);
      for (let k = 0; k < Math.min(b.length, d.length); k++) {
        if (d[k].max < 2) continue;
        checked++; declared += d[k].max;
        if (b[k].models < d[k].max) {
          bad++; missing += d[k].max - b[k].models;
          rows.push({ u: b[k], d: d[k] });
        }
      }
      if (b.length > d.length) totUnmatched += b.length - d.length;
    }
    if (!checked) continue;
    totChecked += checked; totBad += bad; totMissing += missing; totDeclared += declared;
    perFaction.push({ fac: e.faction, player: e.player, checked, bad, missing, declared });
    if (a.verbose && rows.length) {
      console.log(`\n${e.faction} — ${e.player}`);
      rows.forEach(({ u, d }) =>
        console.log(`   built ${String(u.models).padStart(3)}  declared >=${String(d.max).padStart(3)}`
                  + `   ${u.def.name}`));
    }
  }

  console.log(`\n${'faction'.padEnd(26)} ${'units'.padStart(6)} ${'short'.padStart(6)} `
            + `${'models missing'.padStart(15)}`);
  perFaction.sort((x, y) => (y.missing / Math.max(1, y.declared)) - (x.missing / Math.max(1, x.declared)));
  for (const f of perFaction) {
    const pct = 100 * f.missing / Math.max(1, f.declared);
    console.log(`${f.fac.slice(0, 26).padEnd(26)} ${String(f.checked).padStart(6)} `
              + `${String(f.bad).padStart(6)} ${String(f.missing).padStart(9)} (${pct.toFixed(0)}%)`);
  }
  console.log(`\n${totBad}/${totChecked} multi-model units built smaller than declared; `
            + `${totMissing} of ${totDeclared} models missing `
            + `(${(100 * totMissing / Math.max(1, totDeclared)).toFixed(0)}%).`);
  console.log(`coverage: ${totChecked} of ${totUnits} non-vehicle units audited across `
            + `${perFaction.length} lists; ${totUnmatched} could not be name-matched to a `
            + `roster entry and were skipped.`);
  if (totBad) {
    console.log('\nThe shortfall is NOT uniform across factions, which is what makes');
    console.log('list-vs-list comparison unsafe: see the spread above. Run with --verbose');
    console.log('to see the offending units.');
  }
  process.exit(totBad ? 1 : 0);
})();
