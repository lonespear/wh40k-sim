const fs = require('fs');
const ROOT = require('path').resolve(__dirname, '..');
const SECONDARY = require(ROOT + '/js/secondaries.js');
SECONDARY.loadSync(JSON.parse(fs.readFileSync(ROOT + '/data/missions/secondaries.json','utf8')));
const r = SECONDARY.report();
console.log(`${r.matched}/${r.total} secondary clauses compile (${(100*r.matched/r.total).toFixed(0)}%)`);
const part = Object.entries(r.missions).filter(([,m]) => m.matched < m.total);
console.log(`fully scoreable: ${18 - part.length}/18`);
if (part.length) { console.log('partial:'); part.forEach(([k,m]) => console.log(`  ${k}: ${m.matched}/${m.total}`)); }
if (r.unmatched.length) { console.log('\nunmatched:'); r.unmatched.forEach(u => console.log(`  [${u.mission}] ${u.text.slice(0,95)}`)); }
