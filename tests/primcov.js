/* How much of the 25 cards can the engine actually evaluate? */
const fs = require('fs');
const ROOT = require('path').resolve(__dirname, '..');
global.MISSION_ACTIONS = require(ROOT + '/js/actions.js');
const PRIMARY = require(ROOT + '/js/primaries.js');
PRIMARY.loadSync(JSON.parse(fs.readFileSync(ROOT + '/data/missions/primaries.json', 'utf8')));
const r = PRIMARY.report();
console.log(`${r.matched}/${r.total} clauses compile (${(100*r.matched/r.total).toFixed(0)}%)\n`);
const full = Object.entries(r.missions).filter(([, m]) => m.matched === m.total);
const part = Object.entries(r.missions).filter(([, m]) => m.matched < m.total);
console.log(`fully scoreable missions: ${full.length}/25`);
console.log('  ' + full.map(([k]) => k).join(', '));
console.log(`\npartially scoreable: ${part.length}`);
part.forEach(([k, m]) => console.log(`  ${k}: ${m.matched}/${m.total}`));
console.log('\nunmatched clauses:');
const by = {};
r.unmatched.forEach(u => (by[u.text] = (by[u.text] || 0) + 1));
Object.entries(by).sort((a,b)=>b[1]-a[1]).forEach(([t,n]) => console.log(`  ${n}x ${t.slice(0,100)}`));
