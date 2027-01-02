#!/usr/bin/env node
/*
 * Give the transports in an armies file their transport capacity.
 *
 *   node tools/pack_transports.js                       data/chop/armies.json, in place
 *   node tools/pack_transports.js --file my.json --dry  say what would change, write nothing
 *
 * WHY. The engine learns that a model is a transport from one place only: an ability whose
 * text reads "...has a transport capacity of N ..." (Game.transportProfile, 18.01). An armies
 * file built from a list export carries the TRANSPORT keyword and not that sentence, so every
 * Rhino, Impulsor and Kill Rig in it was an ordinary vehicle and the squad it exists to carry
 * walked. tools/playstyle.js shows it as "embarked at the start: 0.0".
 *
 * The sentence is taken from the compendium (data/compendium/), matched on the datasheet's
 * name, and where several factions share a name (five Rhinos) on the faction in the
 * datasheet's own id. Nothing is invented: a transport with no match is reported and left.
 */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const A = { file: 'data/chop/armies.json', dry: false };
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i].replace(/^--/, '');
  if (k === 'dry') { A.dry = true; continue; }
  A[k] = process.argv[++i];
}
const file = path.resolve(ROOT, A.file), dir = path.join(ROOT, 'data', 'compendium');
if (!fs.existsSync(file)) { console.error('no ' + A.file); process.exit(1); }
if (!fs.existsSync(dir)) { console.error('no data/compendium -- this tool copies the capacity sentence from it'); process.exit(1); }

const CAP = /transport capacity of/i;
const known = {};                                    // datasheet name -> [{ slug, text }]
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json') && x !== 'index.json' && x !== 'armies.json').sort()) {
  let c; try { c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { continue; }
  for (const u of (c.units || [])) {
    const a = (u.abilities || []).find(x => CAP.test(x.text || ''));
    if (a) (known[u.name.toLowerCase()] = known[u.name.toLowerCase()] || []).push({ slug: f.replace(/\.json$/, ''), text: a.text });
  }
}
const clean = t => t.replace(/\^\^|\*\*/g, '').replace(/\s+/g, ' ').trim();

const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
let added = 0, missing = 0;
for (const d of pack.defs || []) {
  if (!(d.kw || []).some(k => /^TRANSPORT$/i.test(k))) continue;
  if ((d.abilities || []).some(a => CAP.test(a.d || ''))) continue;
  const options = known[String(d.name).toLowerCase()];
  if (!options) { console.log(`no match   ${d.id} (${d.name})`); missing++; continue; }
  // several factions publish a datasheet of this name: take the one whose name is in the id
  const idWords = new Set(String(d.id).toLowerCase().split(/[^a-z]+/));
  const score = o => o.slug.split('-').filter(w => idWords.has(w)).length;
  const best = options.slice().sort((x, y) => score(y) - score(x))[0];
  (d.abilities = d.abilities || []).push({ n: 'Transport', d: clean(best.text), src: 'Datasheet' });
  console.log(`${A.dry ? 'would add' : 'added'}  ${d.id}: ${clean(best.text)}   [${best.slug}]`);
  added++;
}
if (!A.dry && added) fs.writeFileSync(file, JSON.stringify(pack, null, 1));
console.log(`${added} transport${added === 1 ? '' : 's'} ${A.dry ? 'would be ' : ''}given a capacity${missing ? ', ' + missing + ' had no match in the compendium' : ''}${A.dry || !added ? '' : '; wrote ' + A.file}`);
