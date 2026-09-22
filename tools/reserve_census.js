#!/usr/bin/env node
/*
 * How many units in real tournament armies can actually Deep Strike, Scout or
 * Infiltrate — asked of the ENGINE, not of the JSON.
 *
 *   node tools/reserve_census.js                  the current data build
 *   node tools/reserve_census.js --compendium DIR another build, for an A/B
 *   node tools/reserve_census.js --lists 40       how many cached lists to build
 *
 * Coverage in data/compendium/ is not the same claim as "the game plays it".
 * The ability has to survive COMP.toDatasheet into def.abilities and then match
 * the engine's own anchored regexes (Game.canDeepStrike, Game.scoutDistance,
 * Game.canInfiltrate). This asks those three functions directly, over armies
 * built from the cached corpus, which is the only form of the question that
 * matters for a battle.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));
const ROSTER = require(path.join(ROOT, 'js', 'roster.js'));

function args() {
  const a = { lists: 40, compendium: null };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    a[k] = (k === 'lists') ? +v[++i] : v[++i];
  }
  return a;
}
const A = args();

// see tools/engine_ctx.js: a hand-built context has no published layout cards
const ctx = require('./engine_ctx.js').engineContext(['data.js', 'engine.js', 'ai.js']);
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

const CXDIR = A.compendium ? path.resolve(A.compendium) : path.join(ROOT, 'data', 'compendium');
global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const rel = url.replace(/^\//, '');
  const f = rel.startsWith('data/compendium/')
    ? path.join(CXDIR, rel.slice('data/compendium/'.length))
    : path.join(ROOT, rel);
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
};
eval(fs.readFileSync(path.join(ROOT, 'js', 'compendium.js'), 'utf8')
       .replace(/if \(typeof module[\s\S]*$/, '') + ';global.COMP = COMP;');

(async () => {
  const corpus = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'meta', 'lists.json'), 'utf8')).lists;
  await COMP.loadArmies();

  let units = 0, ds = 0, sc = 0, inf = 0, built = 0;
  const byFaction = {};

  for (const entry of corpus.slice(0, A.lists)) {
    let army;
    try {
      const r = ROSTER.parse(entry.listText);
      const label = 'CENSUS:' + entry.listUid;
      FACTIONS[label] = [];
      const out = await COMP.armyFromRoster(r, {
        army: COMP.armyForFaction(entry.faction, r.faction),
        register: d => {
          const i = FACTIONS[label].findIndex(x => x.id === d.id);
          if (i >= 0) FACTIONS[label][i] = d; else FACTIONS[label].push(d);
        },
        findDef: id => FACTIONS[label].find(d => d.id === id)
      });
      army = out.army; army.faction = label;
    } catch (e) { continue; }

    // a Game is needed because the predicates are instance methods
    let g;
    try {
      g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                     deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
                     armies: [JSON.parse(JSON.stringify(army)),
                              JSON.parse(JSON.stringify(army))] });
    } catch (e) { continue; }
    built++;

    const mine = g.units.filter(u => u.owner === 0 && !u.merged);
    const f = byFaction[entry.faction] || (byFaction[entry.faction] = { u: 0, d: 0, s: 0, i: 0 });
    for (const u of mine) {
      units++; f.u++;
      if (g.canDeepStrike(u)) { ds++; f.d++; }
      if (g.scoutDistance(u) > 0) { sc++; f.s++; }
      if (g.canInfiltrate(u)) { inf++; f.i++; }
    }
  }

  const pc = n => units ? (100 * n / units).toFixed(1) + '%' : '—';
  console.log(`compendium: ${path.relative(ROOT, CXDIR) || CXDIR}`);
  console.log(`${built} armies built, ${units} units on the board\n`);
  console.log(`  can Deep Strike : ${String(ds).padStart(4)}  ${pc(ds)}`);
  console.log(`  can Scout       : ${String(sc).padStart(4)}  ${pc(sc)}`);
  console.log(`  can Infiltrate  : ${String(inf).padStart(4)}  ${pc(inf)}`);
  console.log('\n  by faction (units / DS / Scout / Infil):');
  for (const [k, v] of Object.entries(byFaction).sort((a, b) => b[1].d - a[1].d).slice(0, 12))
    console.log(`    ${k.padEnd(26)} ${String(v.u).padStart(3)} ${String(v.d).padStart(4)}`
              + ` ${String(v.s).padStart(5)} ${String(v.i).padStart(5)}`);
})();
