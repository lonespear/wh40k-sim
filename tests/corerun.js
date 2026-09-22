/* CORE abilities: are they actually on the datasheets, and does the engine see them?

   BSData carries core abilities as infoLinks with type="rule". They were dropped
   for years because Lib.index() only indexes profile-ish nodes and a rule node is
   {id, name, description}, so the belief "BSData publishes no core abilities" got
   written into a comment, the README and GLIDEPATH, and a whole PDF-extraction
   tool was built around it. This suite is the guard against that regressing.

   Two things are asserted, and the second is the one that matters: coverage in
   the built data, AND that the engine's own anchored regexes match the strings
   the builder emits. A parameterised ability the engine cannot parse is worth
   nothing — 'Scouts 7"' must satisfy /^scouts?\s*\d+\s*"?$/i. */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('  FAIL ' + m); } };
const atLeast = (n, min, m) => ok(n >= min, `${m}: got ${n}, want >= ${min}`);

const CDIR = path.join(ROOT, 'data', 'compendium');
if (!fs.existsSync(path.join(CDIR, 'index.json'))) {
  console.log('SKIP — no data/compendium/. Run: python tools/build_compendium.py');
  process.exit(0);
}

const units = [];
for (const f of fs.readdirSync(CDIR)) {
  if (f === 'armies.json' || f === 'index.json' || !f.endsWith('.json')) continue;
  const doc = JSON.parse(fs.readFileSync(path.join(CDIR, f), 'utf8'));
  for (const u of (doc.units || [])) units.push(u);
}

const names = (u) => (u.abilities || []).map(a => String(a.name || ''));
const having = (re) => units.filter(u => names(u).some(n => re.test(n.trim())));

/* The floors are set well under the measured values (332 Deep Strike, 104
   Scouts, ...) so ordinary upstream churn does not fail the suite, but a
   regression to the old numbers (30, 13, 3, 1) trips every one of them. */
console.log('== coverage ==');
const DS = having(/^deep\s*strike$/i);
const SC = having(/^scouts?\s*\d+\s*"?$/i);
const IN = having(/^infiltrators?$/i);
const FN = having(/^feel no pain\s*\d\+$/i);
const ST = having(/\bstealth\b/i);
const FF = having(/^fights first$/i);
const LD = having(/^leader$/i);

atLeast(units.length, 1400, 'datasheets loaded');
atLeast(DS.length, 200, 'Deep Strike');
atLeast(SC.length, 60, 'Scouts X"');
atLeast(IN.length, 40, 'Infiltrators');
atLeast(FN.length, 70, 'Feel No Pain X+');
atLeast(ST.length, 70, 'Stealth');
atLeast(FF.length, 20, 'Fights First');
atLeast(LD.length, 250, 'Leader');
const anyCore = units.filter(u => names(u).some(n =>
  /^(deep\s*strike|infiltrators?|lone operative|leader|fights first)$/i.test(n.trim()) ||
  /^(scouts?\s*\d+\s*"?|feel no pain\s*\d\+|deadly demise .+)$/i.test(n.trim()) ||
  /\bstealth\b/i.test(n)));
atLeast(anyCore.length, 900, 'datasheets with >= 1 core ability');
console.log(`  ${anyCore.length}/${units.length} datasheets carry a core ability`);

/* The engine's own predicates, lifted verbatim from js/engine.js. If these drift
   apart, the data is right and the game still does not play it. */
console.log('== the engine can parse what the builder emits ==');
/* Match the PARAMETERISED ability specifically. A datasheet can carry both a bare
   "Feel No Pain" rule link and a "Feel No Pain 5+" one (Trajann Valoris, Aberrants,
   Abominant do), and a .find() for /^feel no pain/ can land on the bare one —
   which is a bug in the test, not the data. compendium.js gets this right: it
   searches the whole ability list with the parameterised regex. */
const scoutDistance = (n) => { const m = /scouts?\s*(\d+)/i.exec(n); return m ? +m[1] : 0; };
ok(SC.every(u => scoutDistance(names(u).find(x => /^scouts?\s*\d+\s*"?$/i.test(x.trim())) || '') > 0),
   'every Scouts X" ability yields a distance');
const fnpVal = (n) => { const m = /feel no pain\s*(\d)\+/i.exec(n); return m ? +m[1] : 0; };
ok(FN.every(u => { const v = fnpVal(names(u).find(x => /^feel no pain\s*\d\+$/i.test(x.trim())) || ''); return v >= 2 && v <= 6; }),
   'every Feel No Pain X+ ability yields a 2-6 threshold');

/* KNOWN GAP, asserted so it cannot grow silently. A few datasheets carry a bare
   "Feel No Pain" rule link with no append modifier — BSData does not state the
   value, usually because the datasheet grants it conditionally. The engine reads
   nothing from those, which under-counts. That is the safe direction, and it is
   not a regression: before the fix these sheets had no core abilities at all. */
const bareOnly = units.filter(u => {
  const ns = names(u).map(s => s.trim());
  return ns.some(n => /^feel no pain$/i.test(n)) && !ns.some(n => /^feel no pain\s*\d\+$/i.test(n));
});
ok(bareOnly.length <= 20, `bare "Feel No Pain" with no value: ${bareOnly.length} (<= 20)`);
console.log(`  ${bareOnly.length} datasheets carry an unvalued Feel No Pain — engine reads nothing`);
ok(units.filter(u => names(u).some(n => /^scouts?$/i.test(n.trim()))
                  && !names(u).some(n => /^scouts?\s*\d/i.test(n.trim()))).length === 0,
   'no datasheet has a Scouts ability without a distance');

/* Non-breaking space: BSData joins some appended parameters with U+00A0, and
   JS \s matches it while a literal ' ' does not. Assert the parse, not the byte. */
const nbsp = units.filter(u => names(u).some(n => n.includes(' ')));
console.log(`  ${nbsp.length} ability names contain U+00A0 (matched via \\s, not a literal space)`);

console.log('== wargear grants are not hoisted onto the unit ==');
/* A Reiver Squad's Deep Strike is on its grav-chutes, which it need not take;
   Artificer Armour carries Feel No Pain 5+. Reading the whole option subtree
   instead of the datasheet + its models would pull both onto the unit — the
   same failure as the Crusade Battle Trait leak. Under-count, do not over-count. */
const reiver = units.find(u => /^reiver squad$/i.test(u.name || ''));
if (reiver) ok(!names(reiver).some(n => /^deep\s*strike$/i.test(n.trim())),
               'Reiver Squad has no unconditional Deep Strike (it is wargear)');
else console.log('  (no Reiver Squad in this build — skipped)');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
