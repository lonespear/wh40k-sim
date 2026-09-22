#!/usr/bin/env node
/*
 * Build a handful of ready-to-play tournament lists for the Army Builder.
 *
 *   node tools/build_premade.js            -> data/premade.json
 *   node tools/build_premade.js --survey   just report the candidates
 *   node tools/build_premade.js --n 4      keep more than the default two
 *
 * The point is to get to a battle without building an army first. Each entry
 * carries BOTH the army and the datasheets it refers to, because a unit is a
 * `defId` pointing at a compendium-derived datasheet that only exists once
 * something registers it -- which is exactly what a New Recruit import does at
 * runtime. So the shape written here is the shape `wh40k.imported` already uses,
 * and loading a pre-made list walks the same code path as an import rather than
 * a second one that could drift from it.
 *
 * Selection is by rule, not by taste, so re-running reproduces it: the list must
 * build with every unit resolved and land inside Strike Force points, and the
 * best tournament record wins. One shooting army and one melee army by default,
 * because the first thing anyone wants to troubleshoot is whether shooting and
 * charging both behave.
 *
 * data/premade.json is gitignored with the rest of the derived data. Regenerate
 * it after `python tools/fetch_meta_lists.py`.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));
const ROSTER = require(path.join(ROOT, 'js', 'roster.js'));

function args() {
  const a = { n: 2, survey: false };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--?/, '');
    if (k === 'survey') a.survey = true;
    else if (k === 'n') a.n = +v[++i];
  }
  return a;
}
const A = args();

const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number,
                               Error, isNaN, Set, Map });
for (const f of ['data.js', 'engine.js'])
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), ctx, { filename: f });
const { Game, FACTIONS } = vm.runInContext('({ Game, FACTIONS })', ctx);

global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const f = path.join(ROOT, url.replace(/^\//, ''));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
};
eval(fs.readFileSync(path.join(ROOT, 'js', 'compendium.js'), 'utf8')
       .replace(/if \(typeof module[\s\S]*$/, '') + ';global.COMP = COMP;');

/* The same coarse split tools/archetype.js uses. A label, not a claim about any
   individual list -- but it is what makes the default pair contrast. */
const MELEE = ['World Eaters', 'Orks', 'Adeptus Custodes', 'Tyranids', 'Blood Angels',
               'Genestealer Cult', 'Drukhari', 'Chaos Daemons', 'Space Wolves',
               "Emperor's Children", 'Black Templars'];
const archetypeOf = f => MELEE.some(m => String(f).toLowerCase().includes(m.toLowerCase()))
                         ? 'melee' : 'shooting';

const PTS_MIN = 1900, PTS_MAX = 2100;

async function build(entry) {
  const r = ROSTER.parse(entry.listText);
  const label = 'Pre-made: ' + entry.player + ' (' + entry.faction + ')';
  FACTIONS[label] = [];
  const { army, report } = await COMP.armyFromRoster(r, {
    army: COMP.armyForFaction(entry.faction, r.faction),
    register: d => {
      const i = FACTIONS[label].findIndex(x => x.id === d.id);
      if (i >= 0) FACTIONS[label][i] = d; else FACTIONS[label].push(d);
    },
    findDef: id => FACTIONS[label].find(d => d.id === id)
  });
  army.faction = label;
  army.name = `${entry.player} — ${entry.faction}`;
  return { army, report, label, datasheets: FACTIONS[label] };
}

(async () => {
  const corpusPath = path.join(ROOT, 'data', 'meta', 'lists.json');
  if (!fs.existsSync(corpusPath)) {
    console.error('no data/meta/lists.json — run: python tools/fetch_meta_lists.py');
    process.exit(1);
  }
  const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8')).lists;
  await COMP.loadArmies();

  const cands = [];
  for (const e of corpus) {
    let b;
    try { b = await build(e); } catch (err) { continue; }
    const rec = e.record || [0, 0, 0];
    const unresolved = b.report.missing.length;
    const pts = b.report.builtPoints;
    const models = b.army.units.reduce((s, u) => {
      const d = b.datasheets.find(x => x.id === u.defId);
      return s + ((d && d.models) || 1);
    }, 0);
    cands.push({ e, b, rec, unresolved, pts, models,
                 wins: rec[0] || 0, losses: rec[2] || 0,
                 disposition: b.army.disposition || null,
                 arch: archetypeOf(e.faction) });
  }

  /* A Force Disposition is REQUIRED, not preferred. Battle Setup derives each
     player's primary mission from the ordered pair of dispositions, so a list
     without one cannot start a battle -- it would sit in the dropdown looking
     usable and then refuse. Some detachments genuinely carry none in the source
     data (Librarius Conclave, Invasion Fleet, Renegade Raiders); that is a gap
     in the corpus rather than in the list, so it is reported, not hidden. */
  const noDisp = cands.filter(c => c.unresolved === 0 && c.pts >= PTS_MIN &&
                                   c.pts <= PTS_MAX && !c.disposition).length;
  const ok = cands.filter(c => c.unresolved === 0 && c.pts >= PTS_MIN &&
                               c.pts <= PTS_MAX && c.disposition);
  // undefeated first, then most wins, then most models (a fuller board is a
  // better thing to troubleshoot on than a five-model list)
  ok.sort((a, b) => (a.losses - b.losses) || (b.wins - a.wins) || (b.models - a.models));

  if (A.survey) {
    console.log(`${cands.length} lists built, ${ok.length} usable `
              + `(all units resolved, ${PTS_MIN}-${PTS_MAX} pts)\n`);
    for (const c of ok.slice(0, 20))
      console.log(`  ${c.rec.join('-')}  ${String(c.arch).padEnd(8)} `
                + `${String(c.e.faction).padEnd(22)} ${String(c.e.player).padEnd(22)} `
                + `${c.pts} pts, ${c.army ? '' : ''}${c.b.army.units.length} units, ${c.models} models`);
    return;
  }

  // one of each archetype, best first, then fill by rank
  const picked = [];
  for (const arch of ['shooting', 'melee']) {
    const hit = ok.find(c => c.arch === arch && !picked.includes(c));
    if (hit) picked.push(hit);
  }
  for (const c of ok) { if (picked.length >= A.n) break; if (!picked.includes(c)) picked.push(c); }

  const out = {
    source: 'data/meta/lists.json (listhammer.info)',
    builtAt: new Date().toISOString().slice(0, 10),
    note: 'Generated by tools/build_premade.js. Each entry carries its own datasheets, '
        + 'so loading one registers them exactly as a New Recruit import does.',
    lists: picked.map(c => ({
      id: c.e.listUid,
      label: `${c.e.player} — ${c.e.faction}`,
      faction: c.e.faction,
      archetype: c.arch,
      record: c.rec.join('-'),
      event: c.e.event || '',
      points: c.pts,
      units: c.b.army.units.length,
      models: c.models,
      detachments: c.b.army.detachments || [],
      disposition: c.b.army.disposition || null,
      factionLabel: c.b.label,
      army: c.b.army,
      datasheets: c.b.datasheets,
    })),
  };

  const dest = path.join(ROOT, 'data', 'premade.json');
  fs.writeFileSync(dest, JSON.stringify(out), 'utf8');
  console.log(`${cands.length} lists built, ${ok.length} usable, ${picked.length} kept`);
  if (noDisp) console.log(`  (${noDisp} otherwise-usable skipped: their detachment carries no Force ` +
                          `Disposition, so Battle Setup cannot derive a mission for them)`);
  console.log();
  for (const l of out.lists)
    console.log(`  ${l.record}  ${l.archetype.padEnd(8)} ${l.label.padEnd(42)} `
              + `${l.points} pts, ${l.units} units, ${l.models} models`);
  console.log(`\n-> ${path.relative(ROOT, dest)} `
            + `(${(fs.statSync(dest).size / 1024).toFixed(0)} KB, gitignored)`);
})();
