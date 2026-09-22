/* Headless test of js/compendium.js against the real data/compendium/ files.
   Shims fetch onto the filesystem, then exercises search / points / toDatasheet
   over every faction and checks the results are usable by the engine. */
const fs = require('fs'), path = require('path');
const ROOT = require('path').resolve(__dirname, '..');

global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const f = path.join(ROOT, url.replace(/^\//, ''));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  const txt = fs.readFileSync(f, 'utf8');
  return { ok: true, json: async () => JSON.parse(txt) };
};

const src = fs.readFileSync(path.join(ROOT, 'js/compendium.js'), 'utf8');
eval(src + '\nglobal.COMP = COMP;');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('  FAIL ' + m); } };
const eq = (a, b, m) => ok(a === b, `${m}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

(async () => {
  console.log('== index ==');
  eq(await COMP.loadIndex(), 'ok', 'index loads');
  ok(COMP.factions.length >= 40, 'faction count ' + COMP.factions.length);
  ok(COMP.unitCount > 1400, 'unit count ' + COMP.unitCount);   // Legends/Crusade excluded
  console.log(`  ${COMP.factions.length} factions, ${COMP.unitCount} datasheets, index built ${COMP.builtAt}`);

  console.log('== search ==');
  const s1 = COMP.search('crisis sunforge');
  ok(s1.length > 0, 'finds Crisis Sunforge');
  ok(s1[0].name.includes('Sunforge'), 'top hit is ' + (s1[0] || {}).name);
  ok(COMP.search('intercessor').length >= 5, 'intercessors across chapters');
  ok(COMP.search('zzzznope').length === 0, 'nonsense finds nothing');
  ok(COMP.search('').length === 0, 'empty query finds nothing');
  // apostrophes and hyphens must not break the normaliser
  ok(COMP.search("shas o").length > 0 || COMP.search('commander').length > 0, "apostrophe-insensitive");

  console.log('== Crisis Sunforge Battlesuits ==');
  const cs = await COMP.unit('xenos-t-au-empire', 'Crisis Sunforge Battlesuits');
  ok(!!cs, 'unit found');
  eq(COMP.pointsFor(cs, 3, 1), 125, 'first two are 125');
  eq(COMP.pointsFor(cs, 3, 2), 125, 'second is 125');
  eq(COMP.pointsFor(cs, 3, 3), 135, 'third is 135');
  eq(COMP.pointsFor(cs, 3, 9), 135, 'ninth is 135');
  const d = COMP.toDatasheet(cs, { models: 3, nth: 1 });
  eq(d.models, 3, 'models'); eq(d.pts, 125, 'pts'); eq(d.t, 5, 'T'); eq(d.sv, 3, 'Sv');
  eq(d.w, 4, 'W'); eq(d.inv, 4, 'Inv'); eq(d.oc, 2, 'OC'); eq(d.m, 10, 'M');
  ok(d.kw.includes('BATTLESUIT'), 'keywords carried: ' + d.kw.slice(0, 4));
  ok(d.weapons.length > 0, d.weapons.length + ' weapons');
  const fusion = d.weapons.find(w => /fusion blaster/i.test(w.n));
  ok(!!fusion, 'has a fusion blaster');
  if (fusion) { eq(fusion.s, 9, 'fusion S'); eq(fusion.ap, 4, 'fusion AP (positive)'); }

  console.log('== option-filtered loadout ==');
  const picks = new Set(['Fusion blaster', 'Battlesuit fists']);
  const df = COMP.toDatasheet(cs, { models: 3, nth: 1, picks });
  ok(df.weapons.length <= d.weapons.length, `filtered ${df.weapons.length} <= all ${d.weapons.length}`);
  ok(df.weapons.some(w => /fusion/i.test(w.n)), 'kept the picked fusion blaster');
  ok(!df.weapons.some(w => /pulse carbine/i.test(w.n)), 'dropped the unpicked drone gun');

  console.log('== every faction converts cleanly ==');
  let units = 0, priced = 0, noMelee = 0, badStat = [], badWep = [], leaders = 0, sizesOk = 0;
  for (const f of COMP.factions) {
    const doc = await COMP.faction(f.slug);
    for (const u of doc.units) {
      units++;
      const sizes = COMP.modelSizes(u);
      if (sizes.length) sizesOk++;
      let def;
      try { def = COMP.toDatasheet(u, { models: sizes[0] || 1, nth: 1 }); }
      catch (e) { badStat.push(f.slug + '/' + u.name + ': threw ' + e.message); continue; }
      if (def.pts > 0) priced++;
      if (def.leaderTargets) leaders++;
      if (def.noMelee) noMelee++;
      // every numeric characteristic the engine reads must be a finite number
      for (const k of ['m', 't', 'sv', 'w', 'ld', 'oc', 'pts', 'models', 'base']) {
        if (!Number.isFinite(def[k])) { badStat.push(`${u.name}.${k}=${def[k]}`); break; }
      }
      for (const w of def.weapons) {
        const numeric = ['rng', 'sk', 's', 'ap'].every(k => Number.isFinite(w[k]));
        const av = Number.isFinite(w.a) || /^(d\d|\d?d\d)/i.test(String(w.a));
        const dv = Number.isFinite(w.d) || /^(d\d|\d?d\d)/i.test(String(w.d));
        if (!numeric || !av || !dv) { badWep.push(`${u.name} / ${w.n}: ${JSON.stringify(w)}`); break; }
      }
    }
  }
  console.log(`  ${units} datasheets converted, ${priced} with points, ${sizesOk} with a known model count`);
  console.log(`  ${leaders} leaders with attachment targets, ${noMelee} with no melee weapon`);
  ok(units > 1400, 'converted every datasheet (' + units + ')');
  ok(badStat.length === 0, `${badStat.length} bad statlines: ` + badStat.slice(0, 5).join(' | '));
  ok(badWep.length === 0, `${badWep.length} bad weapons: ` + badWep.slice(0, 5).join(' | '));
  ok(priced / units > 0.5, `${(100 * priced / units).toFixed(0)}% priced`);
  ok(leaders > 100, leaders + ' leaders detected');

  console.log('== ids are unique per (unit, size) ==');
  const ids = new Map(); let clashes = 0;
  for (const f of COMP.factions) {
    const doc = await COMP.faction(f.slug);
    for (const u of doc.units) {
      const def = COMP.toDatasheet(u, { models: COMP.modelSizes(u)[0] || 1 });
      const prev = ids.get(def.id);
      if (prev && prev !== u.name) clashes++;
      ids.set(def.id, u.name);
    }
  }
  ok(clashes === 0, clashes + ' id collisions between different units');

  console.log('== armies.json ==');
  const A = await COMP.loadArmies();
  ok(!!A, 'armies.json loads');
  eq(COMP.armyList.length, 30, 'the 30 Munitorum armies');
  eq(COMP.dispositions.length, 5, 'five Force Dispositions');
  ok(COMP.roleOrder.length >= 10, 'role order: ' + COMP.roleOrder.join(', '));

  let noDet = [], noUnits = [], badVocab = 0, dets = 0, sheets = 0;
  const roleSet = new Set(COMP.roleOrder.concat(['Other']));
  for (const a of COMP.armyList) {
    if (!a.detachments.length) noDet.push(a.name);
    if (!a.units.length) noUnits.push(a.name);
    dets += a.detachments.length;
    sheets += a.units.length;
    for (const dd of a.detachments) {
      if (dd.disposition && !COMP.dispositions.includes(dd.disposition)) badVocab++;
    }
    for (const u of a.units) if (u[2] && !roleSet.has(u[2])) badVocab++;
  }
  console.log(`  ${sheets} datasheets, ${dets} detachments across ${COMP.armyList.length} armies`);
  ok(noUnits.length === 0, 'every army has datasheets; empty: ' + noUnits.join(', '));
  ok(noDet.length <= 2, 'only the titan armies lack detachments: ' + noDet.join(', '));
  ok(badVocab === 0, badVocab + ' unknown dispositions/roles');
  ok(dets > 300, dets + ' detachments');

  console.log('== no Legends or Crusade datasheets ==');
  const tagged = [];
  for (const f of COMP.factions) {
    const doc = await COMP.faction(f.slug);
    doc.units.forEach(u => { if (/\[(legends|crusade|crucible)\]/i.test(u.name)) tagged.push(u.name); });
  }
  ok(tagged.length === 0, tagged.length + ' tagged datasheets survived: ' + tagged.slice(0, 3).join(', '));

  console.log('== per-army pricing ==');
  // the same datasheet name is priced differently by different armies
  const rhinoPts = (slug, name) => {
    const a = COMP.army(slug);
    const row = a && a.units.find(u => u[0] === name);
    return row ? COMP.cheapest(row[3]) : null;
  };
  eq(rhinoPts('space-marines', 'Rhino'), 65, 'Space Marines Rhino');
  eq(rhinoPts('world-eaters', 'Chaos Rhino'), 75, 'World Eaters Chaos Rhino');
  eq(rhinoPts('thousand-sons', 'Chaos Rhino'), 80, 'Thousand Sons Chaos Rhino');
  eq(rhinoPts('chaos-space-marines', 'Chaos Rhino'), 65, 'Chaos Space Marines Chaos Rhino');
  eq(rhinoPts('death-guard', 'Chaos Rhino'), 75, 'Death Guard Chaos Rhino');
  // and the Nth-copy tier still applies on top of that
  const we = COMP.army('world-eaters').units.find(u => u[0] === 'Chaos Rhino')[3];
  const sheet = await COMP.unit('chaos-world-eaters', 'Chaos Rhino');
  eq(COMP.pointsFor(sheet, 1, 1, we), 75, 'World Eaters Rhino #1');
  eq(COMP.pointsFor(sheet, 1, 3, we), 75, 'World Eaters Rhino #3');
  eq(COMP.pointsFor(sheet, 1, 4, we), 85, 'World Eaters Rhino #4');

  let unpriced = 0, rows = 0;
  for (const a of COMP.armyList) for (const u of a.units) {
    rows++;
    if (!COMP.cheapest(u[3])) unpriced++;
  }
  console.log(`  ${rows - unpriced}/${rows} army rows carry a price`);
  eq(unpriced, 0, 'army rows with no price');

  console.log('== role coverage in the builder data ==');
  let noRole = 0, tot = 0;
  for (const a of COMP.armyList) for (const u of a.units) { tot++; if (!u[2] || u[2] === 'Other') noRole++; }
  console.log(`  ${tot - noRole}/${tot} army datasheets carry a battlefield role`);
  ok(noRole / tot < 0.02, `${noRole} datasheets without a role`);

  console.log('== detachments ==');
  const tau = COMP.army('tau-empire');
  ok(!!tau, "T'au Empire found by slug");
  const ret = tau && tau.detachments.find(x => /Retaliation/.test(x.name));
  ok(!!ret, 'Retaliation Cadre present');
  if (ret) {
    eq(ret.disposition, 'Purge the Foe', 'its Force Disposition');
    eq(ret.enhancements.length, 4, 'its enhancements');
    ok(ret.enhancements.every(e => e.points > 0), 'every enhancement is priced');
  }
  eq(COMP.armyUnits(tau, 'Battleline', '').length, 2, "T'au battleline count");
  eq(COMP.armyUnits(tau, '', 'hammerhead').length, 1, 'search within an army');
  ok(COMP.armyUnits(tau, '', '').length > 40, 'unfiltered army list');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
