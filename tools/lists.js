/* =====================================================================
   lists.js — the cached tournament corpus, parsed into playable armies
   ---------------------------------------------------------------------
   Lifted out of tools/rank_lists.js so a second tool can play the same
   armies without a second implementation of "build an army from a
   roster". There is exactly one place where a list becomes units, and
   exactly one place that decides a list is too broken to count.

   MELEE/shooting labels and the archetype split live here too, because
   they are a property of the corpus rather than of any one measurement.
   ===================================================================== */

const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const ROSTER = require(path.join(ROOT, 'js', 'roster.js'));
const CTX = require('./engine_ctx.js');

const CORPUS = path.join(ROOT, 'data', 'meta', 'lists.json');

const MELEE = ['World Eaters', 'Orks', 'Adeptus Custodes', 'Tyranids', 'Blood Angels',
               'Genestealer Cult', 'Drukhari', 'Chaos Daemons', 'Space Wolves',
               "Emperor's Children", 'Black Templars'];
const archetypeOf = f => MELEE.some(m => String(f).toLowerCase().includes(m.toLowerCase()))
                         ? 'melee' : 'shooting';

/** The cached corpus, or null with a message the caller can print. */
function corpus() {
  if (!fs.existsSync(CORPUS)) return null;
  return JSON.parse(fs.readFileSync(CORPUS, 'utf8')).lists;
}

/* ------------------------------------------------------------- selection */
/**
 * A stratified sample: the best-record lists from each faction, round-robining
 * across factions so a deep faction cannot dominate. Deterministic given the
 * corpus, so two runs compare the same armies.
 */
function sample(corpus, n, perFaction) {
  const byFaction = new Map();
  for (const l of corpus) {
    if (!byFaction.has(l.faction)) byFaction.set(l.faction, []);
    byFaction.get(l.faction).push(l);
  }
  for (const [, v] of byFaction)
    v.sort((x, y) => ((x.record || [0, 0, 9])[2] - (y.record || [0, 0, 9])[2]) ||
                     ((y.record || [0])[0] - (x.record || [0])[0]));
  const facs = [...byFaction.keys()].sort();
  const out = [];
  for (let round = 0; round < perFaction && out.length < n; round++)
    for (const f of facs) {
      if (out.length >= n) break;
      const l = byFaction.get(f)[round];
      if (l) out.push(l);
    }
  return out;
}

/* --------------------------------------------------------------- engine */
/** The engine, with the published cards and the mission globals in it. */
function makeCtx() {
  return CTX.engine(['Game', 'FACTIONS', 'MISSIONS', 'DEPLOYMENTS', 'TERRAIN_LAYOUTS',
                     'AI', 'PRIMARY', 'SECONDARY'], ['data.js', 'engine.js', 'ai.js']);
}

async function buildArmies(E, entries) {
  global.location = { protocol: 'http:' };
  global.fetch = async (url) => {
    const f = path.join(ROOT, url.replace(/^\//, ''));
    if (!fs.existsSync(f)) return { ok: false, status: 404 };
    return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
  };
  if (!global.COMP)
    eval(fs.readFileSync(path.join(ROOT, 'js', 'compendium.js'), 'utf8')
           .replace(/if \(typeof module[\s\S]*$/, '') + ';global.COMP = COMP;');
  await COMP.loadArmies();
  const built = [], rejected = [];
  for (const e of entries) {
    try {
      const r = ROSTER.parse(e.listText);
      const label = 'RANK:' + e.listUid;
      E.FACTIONS[label] = [];
      const { army, report } = await COMP.armyFromRoster(r, {
        army: COMP.armyForFaction(e.faction, r.faction),
        register: d => {
          const i = E.FACTIONS[label].findIndex(x => x.id === d.id);
          if (i >= 0) E.FACTIONS[label][i] = d; else E.FACTIONS[label].push(d);
        },
        findDef: id => E.FACTIONS[label].find(d => d.id === id)
      });
      army.faction = label;
      army.name = `${e.player} (${e.faction})`;
      /* Reject anything that did not build into a real army.
         `report.missing.length === 0` is NOT enough, and trusting it cost a
         whole run: about 6% of the corpus parses to ZERO units (the documented
         474/503 figure), and an empty army reports no missing units because
         there were none to fail to match. One got into the first ranking, lost
         all 84 of its games, and handed six free wins to every other list --
         which inflates every strength estimate above it. A silent build failure
         looks exactly like a result, which is the same lesson the roster
         importer taught. */
      const units = (army.units || []).length;
      if (report.missing.length || units === 0 || report.builtPoints < 1500) {
        rejected.push({ player: e.player, faction: e.faction, units,
                        pts: report.builtPoints, missing: report.missing.length });
        continue;
      }
      /* C8 -- the Force Disposition the list declares, which is what decides
         the primary mission each player is dealt. See tools/engine_ctx.js. */
      built.push({ entry: e, army, arch: archetypeOf(e.faction), pts: report.builtPoints,
                   disp: CTX.dispositionOf(r, e.faction) });
    } catch (err) { /* skip lists that will not build */ }
  }
  return { built, rejected };
}
module.exports = { corpus, sample, buildArmies, makeCtx, archetypeOf, MELEE, CORPUS };
