
/* Army building: default wargear, Force Dispositions, and layout pairing.
 *
 * All three are RULES questions the builder was answering wrongly:
 *   - a datasheet's default loadout left required choices unmade, so a T'au
 *     Strike Team was armed with nothing but its Support turret;
 *   - the Force Disposition was a free dropdown when it is granted by the
 *     army's primary detachment;
 *   - every terrain layout was offered when a disposition pairing has three.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');

global.location = { protocol: 'http:' };
global.fetch = async (url) => {
  const f = path.join(ROOT, url.replace(/^\//, ''));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
};
eval(fs.readFileSync(ROOT + '/js/bases.js', 'utf8') + ';global.BASES = BASES;');
eval(fs.readFileSync(ROOT + '/js/compendium.js', 'utf8')
       .replace(/if \(typeof module[\s\S]*$/, '') + ';global.COMP = COMP;');

// LAYOUTS needs TERRAIN_LAYOUTS, which is a `const` in data.js -> same vm context
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map });
for (const f of ['data.js', 'layouts.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { LAYOUTS } = vm.runInContext('({ LAYOUTS })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };
const mkey = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

(async () => {
  await COMP.loadIndex();
  await COMP.loadArmies();

  /* ------------------------------------------------ default wargear ----- */
  console.log('== a datasheet\'s default loadout settles every required choice ==');
  const st = await COMP.unit('xenos-t-au-empire', 'Strike Team');
  ok(!!st, 'the T\'au Strike Team datasheet loads');
  const stDef = COMP.toDatasheet(st, { picks: COMP.defaultPicks(st), models: 10 });
  const names = stDef.weapons.map(w => w.n);
  ok(names.length > 1, 'it has more than just its Support turret', JSON.stringify(names));
  ok(names.some(n => /pulse (rifle|carbine)/i.test(n)),
     'the Fire Warriors carry a pulse weapon', JSON.stringify(names));
  ok(names.some(n => /support turret/i.test(n)), 'and still have the turret');

  // the bug in general: no option-bearing datasheet should come out unarmed,
  // and none should keep every weapon in its entry because nothing was chosen
  let unarmed = [], everything = [];
  let checked = 0;
  for (const f of COMP.factions) {
    let doc; try { doc = await COMP.faction(f.slug || f); } catch (e) { continue; }
    for (const u of doc.units) {
      if (!(u.options || []).length) continue;
      const all = COMP.toDatasheet(u, {});
      if (!all.weapons.length) continue;            // genuinely weaponless
      checked++;
      const picked = COMP.defaultPicks(u);
      const d = COMP.toDatasheet(u, { picks: picked });
      if (!d.weapons.length) unarmed.push(u.name);
      /* The invariant this fix is about: a group the catalogue says you MUST
         choose from never comes out with the choice unmade. That is the Strike
         Team bug — "Fire Warriors" required nine models and picked none, so the
         weapon filter dropped every pulse weapon.

         The opposite check — that at most one alternative is chosen — cannot be
         asserted here, because picks are keyed by NAME and the same weapon name
         appears at several places in a tree. A Cultist Mob's champion may choose
         a bolt pistol, but "Autopistol" is separately mandatory for the rank and
         file, so the champion's autopistol option reads as picked too. Harmless
         for weapons (identical profile), but it means a name-keyed pick set
         cannot express "this one, not that one" for a repeated name. */
      /* Only REACHED groups count. "Kabalite Agent with special weapon" is
         {max1} with no min — you need not take one at all — so the
         {min1,max1} "Weapon Choice" beneath it binds only if the parent was
         taken. A node is reached when its parent was reached and it is either
         picked or unconstrained. */
      (function chk(o, reached) {
        const kids = o.options || [];
        const armedKids = kids.filter(c => (c.weapons || []).length
                                        || (c.options || []).some(g => (g.weapons || []).length));
        const needs = (o.limits || []).some(l => l.type === 'min' && l.value > 0);
        /* The invariant is that the choice gets MADE. Whether the chosen entry
           carries a weapon node is a property of the catalogue, not of this
           code: a "Plague Marine w/ boltgun" entry has no weapon beneath it
           because the boltgun sits on the base profile. Asserting that an armed
           alternative is always picked would push every such squad onto its
           special weapon instead, which is worse and wrong. */
        if (reached && needs && armedKids.length && !kids.some(c => picked.has(c.name))) {
          everything.push(`${u.name}/${o.name}`);
        }
        kids.forEach(c => chk(c, reached && (picked.has(c.name) || !(c.limits || []).length)));
      })({ options: u.options || [], limits: [] }, true);
    }
  }
  ok(unarmed.length === 0, `no option-bearing datasheet is left unarmed (${checked} checked)`,
     unarmed.slice(0, 5).join(', ') || 'none');
  ok(everything.length === 0,
     'a required weapon choice is never left unmade',
     everything.slice(0, 6).join(', ') || 'none');

  /* --------------------------------------- roster picks keep the chain --- */
  console.log('\n== an imported loadout keeps the weapons the roster names ==');
  const rosterUnit = {
    wargear: [{ n: 'Pulse rifle', count: 9 }, { n: 'Pulse pistol', count: 9 },
              { n: 'Close combat weapon', count: 10 }, { n: 'Support turret', count: 1 }],
    profiles: []
  };
  const picks = COMP.pickSetFor(rosterUnit, st);
  ok(!!picks && picks.size > 0, 'the roster produced a pick set', picks && picks.size);
  const imported = COMP.toDatasheet(st, { picks, models: 10 }).weapons.map(w => w.n);
  ok(imported.some(n => /pulse rifle/i.test(n)),
     'a roster listing pulse rifles gets pulse rifles', JSON.stringify(imported));
  ok(!imported.some(n => /pulse carbine/i.test(n)),
     'and not the carbines it did not list', JSON.stringify(imported));

  /* ------------------------------------------------ dispositions -------- */
  console.log('\n== a Force Disposition is granted by a detachment ==');
  const armies = COMP.armyList;
  ok(armies.length > 0, 'armies.json loaded', armies.length);
  let noDisp = [], multi = 0, dets = 0;
  for (const a of armies) {
    for (const d of (a.detachments || [])) {
      dets++;
      if (!d.disposition) noDisp.push(`${a.name}/${d.name}`);
      if (Array.isArray(d.disposition)) multi++;
    }
  }
  ok(noDisp.length === 0, `all ${dets} detachments name a disposition`,
     noDisp.slice(0, 3).join(', ') || 'none missing');
  ok(multi === 0, 'each grants exactly one, so the choice is forced');

  const we = armies.find(a => /world eaters/i.test(a.name));
  ok(!!we, 'World Eaters is in the compendium');
  const bw = we && (we.detachments || []).find(d => /berzerker warband/i.test(d.name));
  ok(!!bw, 'Berzerker Warband is one of its detachments');
  ok(bw && /purge the foe/i.test(bw.disposition),
     'and it grants Purge the Foe — the only option that army should offer',
     bw && bw.disposition);

  /* ------------------------------------------------ layout pairing ------ */
  console.log('\n== a disposition pairing offers only its own layouts ==');
  const doc = JSON.parse(fs.readFileSync(ROOT + '/data/missions/layouts.json', 'utf8'));
  LAYOUTS.loadSync(doc);
  const all = LAYOUTS.all;
  ok(all.length > 0, 'published layouts installed', all.length);
  ok(all.every(l => (l.dispositions || []).length === 2),
     'every published layout carries its disposition pair');

  const sample = all[0];
  const [a0, a1] = sample.dispositions;
  const forPair = LAYOUTS.forPair(a0, a1);
  ok(forPair.includes(sample), `forPair(${a0}, ${a1}) finds its own layout`, forPair.length);
  ok(LAYOUTS.forPair(a1, a0).length === forPair.length,
     'the pairing is unordered — the same either way round');
  ok(forPair.length <= 3, 'a pairing never offers more than its three layouts', forPair.length);
  ok(forPair.every(l => {
    const k = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
    return l.dispositions.map(k).sort().join('|') === [a0, a1].map(k).sort().join('|');
  }), 'and offers nothing from another pairing');

  /* Whether a given pairing has cards depends on how many have been transcribed: twenty left some
     pairings with none, a full set of forty-five leaves none without. Ask about one that cannot
     exist instead, which is the same question and does not move with the data. */
  const other = LAYOUTS.forPair('Take and Hold', 'No Such Disposition');
  ok(other.length === 0, 'a pairing with no transcribed card returns nothing', other.length);
  ok(LAYOUTS.forPair('', '').length === 0, 'and an army with no disposition returns nothing');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
