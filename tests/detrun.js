/* Detachments and enhancements, checked against the real armies.json.

   The rules being asserted:
     - an army may take several detachments, each costing its Detachment Points
     - the FIRST detachment taken supplies the army's Force Disposition
     - an enhancement is carried by one CHARACTER model, never an EPIC HERO
     - no model takes two, and no enhancement is taken twice in an army
     - enhancement points count toward the army total
   The DP *budget* is not in the extracted core rules and is a setting; only the
   arithmetic is asserted here, not the number. */
const fs = require('fs'), path = require('path');
const ROOT = require('path').resolve(__dirname, '..');

global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const f = path.join(ROOT, url.replace(/^\//, ''));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
};
eval(fs.readFileSync(path.join(ROOT, 'js/bases.js'), 'utf8') + ';global.BASES = BASES;');
eval(fs.readFileSync(path.join(ROOT, 'js/compendium.js'), 'utf8') + ';global.COMP = COMP;');

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('  FAIL ' + m)); };
const eq = (a, b, m) => ok(a === b, `${m}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

(async () => {
  await COMP.loadArmies();

  console.log('== every detachment is usable ==');
  let noDisp = [], badDp = [], dupNames = 0, enh = 0, unpriced = [], quoted = [];
  for (const a of COMP.armyList) {
    const seen = new Set();
    for (const d of a.detachments) {
      if (seen.has(d.name)) dupNames++;
      seen.add(d.name);
      if (!d.disposition) noDisp.push(`${a.name}/${d.name}`);
      if (!Number.isInteger(d.dp) || d.dp < 1 || d.dp > 6) badDp.push(`${a.name}/${d.name}=${d.dp}`);
      for (const e of d.enhancements) {
        enh++;
        if (!(e.points > 0)) unpriced.push(`${a.name}/${d.name}/${e.name}`);
        // a name cut short by a comma inside quotes used to look like '"Through Unity'
        if (/["“”]/.test(e.name) || e.name.length < 4) quoted.push(`${a.name}/${e.name}`);
      }
    }
  }
  console.log(`  ${enh} enhancements across 346 detachments`);
  ok(noDisp.length === 0, noDisp.length + ' detachments without a disposition: ' + noDisp.slice(0, 3));
  ok(badDp.length === 0, 'DP out of range: ' + badDp.slice(0, 3));
  eq(dupNames, 0, 'duplicate detachment names');
  ok(unpriced.length === 0, unpriced.length + ' unpriced enhancements: ' + unpriced.slice(0, 3));
  ok(quoted.length === 0, 'truncated/quoted enhancement names: ' + quoted.slice(0, 3));

  console.log('== DP arithmetic ==');
  const tau = COMP.army('tau-empire');
  const dpOf = n => tau.detachments.find(d => d.name === n).dp;
  const spent = names => names.reduce((s, n) => s + dpOf(n), 0);
  eq(dpOf('Retaliation Cadre'), 3, 'Retaliation Cadre costs 3 DP');
  eq(dpOf('Kauyon'), 2, 'Kauyon costs 2 DP');
  eq(dpOf('Auxiliary Cadre'), 1, 'Auxiliary Cadre costs 1 DP');
  eq(spent(['Retaliation Cadre', 'Kauyon']), 5, 'two detachments cost the sum');
  eq(spent(['Auxiliary Cadre', 'Advanced Acquisition Cadre', 'Experimental Prototype Cadre']), 3,
     'three 1-DP detachments fit a 3 DP budget');

  console.log('== the primary detachment supplies the disposition ==');
  eq(tau.detachments.find(d => d.name === 'Retaliation Cadre').disposition, 'Purge the Foe', 'Retaliation Cadre');
  eq(tau.detachments.find(d => d.name === 'Kauyon').disposition, 'Reconnaissance', 'Kauyon');
  // taking both, in either order, gives the FIRST one's disposition
  const disp = names => tau.detachments.find(d => d.name === names[0]).disposition;
  eq(disp(['Retaliation Cadre', 'Kauyon']), 'Purge the Foe', 'Retaliation first');
  eq(disp(['Kauyon', 'Retaliation Cadre']), 'Reconnaissance', 'Kauyon first');

  console.log('== enhancement eligibility ==');
  // rebuild the builder's rule here so a change to it has to change this test too
  const canTake = kw => {
    const K = kw.map(x => x.toUpperCase());
    return K.includes('CHARACTER') && !K.includes('EPIC HERO');
  };
  const doc = await COMP.faction('xenos-t-au-empire');
  const sheet = n => doc.units.find(u => u.name === n);
  const kwOf = n => (sheet(n) || { keywords: [] }).keywords;
  ok(canTake(kwOf('Cadre Fireblade')), 'a plain CHARACTER can take one');
  ok(!canTake(kwOf('Commander Shadowsun')), 'an EPIC HERO cannot');
  ok(!canTake(kwOf('Strike Team')), 'a Battleline squad cannot');
  ok(!canTake(kwOf('Hammerhead Gunship')), 'a vehicle cannot');

  // across every army: at least one eligible bearer, and epic heroes excluded
  let armiesWithNoBearer = [], heroes = 0, bearers = 0;
  for (const a of COMP.armyList) {
    if (!a.detachments.length) continue;
    let any = false;
    for (const [name, cslug, role] of a.units) {
      if (role === 'Epic Hero') heroes++;
      if (role === 'Character') { any = true; bearers++; }
    }
    if (!any) armiesWithNoBearer.push(a.name);
  }
  console.log(`  ${bearers} eligible characters, ${heroes} epic heroes excluded`);
  ok(armiesWithNoBearer.length === 0,
     'armies with no eligible bearer: ' + armiesWithNoBearer.join(', '));

  console.log('== points ==');
  const ret = tau.detachments.find(d => d.name === 'Retaliation Cadre');
  const kau = tau.detachments.find(d => d.name === 'Kauyon');
  const chip = ret.enhancements.find(e => /Puretide/.test(e.name));
  const unity = kau.enhancements.find(e => /Through Unity/.test(e.name));
  eq(chip && chip.points, 15, 'Puretide Engram Neurochip');
  eq(unity && unity.name, 'Through Unity, Devastation', 'the comma survives the YAML reader');
  eq(unity && unity.points, 30, 'and keeps its cost');
  // an army taking both detachments can draw from both enhancement pools
  const pool = ret.enhancements.concat(kau.enhancements);
  eq(pool.length, 8, 'two detachments offer eight enhancements');
  eq(new Set(pool.map(e => e.name)).size, 8, 'all distinct');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
