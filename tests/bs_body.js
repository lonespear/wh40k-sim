/* ---- BattleScribe / New Recruit roster-export import tests ---- */
const fs = require('fs');
let fails = 0;
const ok = (c, l, x) => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${x !== undefined ? '  ' + x : ''}`); };

const raw = fs.readFileSync('tests/nr/roster_export.json', 'utf8');

// must be routed to the roster-export parser, not the share-link one
const r = NR.parse(raw);
ok(r.source === 'newrecruit-roster', 'detected as roster export', r.source);

console.log(`\n"${r.name}" | ${r.faction} | ${r.points} pts | ${r.gameSystem}`);
console.log(`battleSize=${r.battleSize} | detachment=${r.detachment}\n`);
const pad = (s, n) => String(s).padEnd(n);
console.log(pad('UNIT', 24) + pad('ROLE', 20) + pad('MDL', 5) + pad('PTS', 5) + 'M  T  Sv W  Ld OC Inv FNP  weapons');
r.units.forEach(u => {
  const s = u.stats || {};
  console.log(pad(u.name, 24) + pad(u.nrRole, 20) + pad(u.models, 5) + pad(u.points, 5) +
    pad(s.m, 3) + pad(s.t, 3) + pad(s.sv, 3) + pad(s.w, 3) + pad(s.ld, 3) + pad(s.oc, 3) +
    pad(s.inv || '-', 4) + pad(u.fnp || '-', 5) + u.weapons.map(w => `${w.n}×${w.bearers}`).join(', '));
});
console.log('');

ok(r.name === 'Berzessed', 'roster name');
ok(r.faction === 'Chaos - World Eaters', 'faction from catalogueName');
ok(r.points === 1995, 'total points', r.points);
ok(r.battleSize === 'Strike Force (2000 Point limit)', 'battle size');
ok(r.detachment === 'Berzerker Warband', 'detachment');
ok(r.hasFullStats === true, 'reports full stats available');

const U = n => r.units.find(u => u.name === n);

// --- model counts across every structural shape ---
ok(U('Angron').models === 1, 'Angron 1 model (top-level type=model)');
ok(U('Khorne Berzerkers').models === 10, 'Berzerkers 10 (champion 1 + 9)', U('Khorne Berzerkers').models);
ok(U('Jakhals').models === 10, 'Jakhals 10 (1 + 1 + nested group of 8)', U('Jakhals').models);
ok(U('Chaos Spawn').models === 2, 'Chaos Spawn 2');
ok(U('Forgefiend').models === 1, 'Forgefiend 1');
ok(U('Chaos Rhino').models === 1, 'Chaos Rhino 1');

// --- real characteristics, straight from the export ---
const a = U('Angron').stats;
ok(a.m === 14 && a.t === 11 && a.sv === 2 && a.w === 16 && a.ld === 5 && a.oc === 6 && a.inv === 4,
   'Angron stats M14 T11 Sv2+ W16 Ld5+ OC6 Inv4+', JSON.stringify(a));
const b = U('Khorne Berzerkers').stats;
ok(b.m === 8 && b.t === 4 && b.sv === 3 && b.w === 2 && b.oc === 2,
   'Berzerker stats read from the nested champion profile', JSON.stringify(b));
ok(U('Khorne Berzerkers').stats.inv === null, 'InSv "-" becomes no invuln');
ok(U('Chaos Spawn').fnp === 5, 'Feel No Pain 5+ extracted from rules', U('Chaos Spawn').fnp);
ok(U('Forgefiend').stats.inv === 5, 'Forgefiend 5+ invuln');

// --- per-unit points ---
ok(U('Angron').points === 330 && U('Khorne Berzerkers').points === 170 &&
   U('Jakhals').points === 65 && U('Forgefiend').points === 140, 'per-unit points');

// --- roles from the primary category ---
ok(U('Angron').role === 'Character', 'Epic Hero -> Character');
ok(U('Khorne Berzerkers').role === 'Battleline', 'Battleline role');
ok(U('Chaos Spawn').role === 'Fast', 'Beast -> Fast');
ok(U('Chaos Rhino').role === 'Transport', 'Dedicated Transport -> Transport');
ok(U('Forgefiend').role === 'Vehicle', 'Vehicle role');

// --- weapons ---
const bz = U('Khorne Berzerkers').weapons;
const chain = bz.find(w => /Chainblade/.test(w.n));
ok(chain && chain.bearers === 10, 'Chainblade bearers = 1 champion + 9 troopers', chain && chain.bearers);
ok(chain.type === 'M' && chain.a === 4 && chain.sk === 3 && chain.s === 4 && chain.ap === 1 && chain.d === 1,
   'Chainblade profile A4 WS3+ S4 AP-1 D1', JSON.stringify(chain));
const pistol = bz.find(w => /Bolt pistol/.test(w.n));
ok(pistol.type === 'R' && pistol.rng === 12 && pistol.kw.includes('Pistol'), 'Bolt pistol 12" [Pistol]');

const ff = U('Forgefiend').weapons.find(w => /Hades/.test(w.n));
ok(ff.bearers === 2, 'Forgefiend has 2 Hades autocannons', ff.bearers);
ok(ff.kw.includes('Rapid Fire 4'), 'Rapid Fire 4 keyword preserved', JSON.stringify(ff.kw));

const combi = U('Chaos Rhino').weapons.find(w => /Combi-weapon/.test(w.n));
ok(combi.kw.includes('Anti-INFANTRY 4'), 'Anti-Infantry 4+ normalised to engine form', JSON.stringify(combi.kw));
ok(combi.kw.includes('Devastating Wounds') && combi.kw.includes('Rapid Fire 1'), 'multi-keyword split');

const ang = U('Angron').weapons;
ok(ang.length === 1, 'strike/sweep collapse to ONE weapon (no double-counting)', ang.length);
ok(ang[0].altProfiles && ang[0].altProfiles.length === 1, 'the other profile is recorded as an alternate',
   JSON.stringify(ang[0].altProfiles));
ok(ang[0].a === 8 && ang[0].s === 14 && ang[0].ap === 3 && ang[0].d === 'D6+2', 'Angron strike profile kept');

// AP sign convention: engine stores AP positive
ok(r.units.every(u => u.weapons.every(w => w.ap >= 0)), 'AP stored as a positive magnitude');

console.log('\n--- datasheets handed to the engine ---');
const out = NR.toArmy(r);
console.log(`  ${out.army.units.length} entries, ${out.created.length} datasheets, faction "${out.factionLabel}"`);
out.created.forEach(d => console.log(`     ${pad(d.name, 24)} T${d.t} Sv${d.sv}+${d.inv ? '/' + d.inv + '++' : ''} W${d.w} OC${d.oc} ${d.models}mdl ${d.pts}pts base${d.base}`));

ok(out.created.every(d => !d.placeholder), 'NO placeholders — every unit has real stats');
ok(out.created.every(d => d.imported), 'flagged as imported');
ok(out.created.every(d => d.weapons.some(w => w.type === 'M')), 'every unit can fight in melee');
ok(Game.findDef(out.army.units[0].defId).t === 11, 'Angron datasheet resolves with T11');
const rhino = out.created.find(d => d.name === 'Chaos Rhino');
ok(rhino.base === 80 && rhino.kw.includes('VEHICLE'), 'Rhino keyworded VEHICLE on an 80mm base', rhino.base);
// 90mm was the old keyword guess. BASES now reads the real per-datasheet
// table, which puts Angron on 100mm; see js/bases.js.
ok(out.created.find(d => d.name === 'Angron').base === 100, 'Angron on his real 100mm base');
ok(out.created.find(d => d.name === 'Chaos Spawn').fnp === 5, 'FNP survives onto the datasheet');
ok(out.army.units.length === 6 && new Set(out.army.units.map(u => u.name)).size === 6, 'unique roster entries');

console.log('\n--- engine acceptance ---');
const g = new Game({ size: 2000, rounds: 5, missionId: 'takeandhold', deployId: 'dawn', layoutId: 'l1',
                     armies: [out.army, out.army] });
ok(g.units.every(u => !!u.def && u.radius > 0 && isFinite(u.radius)), 'all units build with finite radii');

// bearer scaling: Berzerkers at full strength vs half
const bzUnit = g.units.find(u => u.name === 'Khorne Berzerkers');
const chainW = bzUnit.def.weapons.find(w => /Chainblade/.test(w.n));
ok(g.bearers(bzUnit, chainW) === 10, 'full-strength Berzerkers swing 10 chainblades', g.bearers(bzUnit, chainW));
bzUnit.models = 5;
ok(g.bearers(bzUnit, chainW) === 5, 'at 5 models, 5 chainblades', g.bearers(bzUnit, chainW));
bzUnit.models = 10;
const ffUnit = g.units.find(u => u.name === 'Forgefiend');
ok(g.bearers(ffUnit, ffUnit.def.weapons.find(w => /Hades/.test(w.n))) === 2,
   '1-model Forgefiend still fires BOTH autocannons');

// expected-damage sanity: Angron vs a Rhino
const angU = g.units.find(u => u.name === 'Angron' && u.owner === 0);
const rhinoU = g.units.find(u => u.name === 'Chaos Rhino' && u.owner === 1);
angU.charged = false;
let tot = 0; const N = 20000;
for (let i = 0; i < N; i++) {
  // fresh target each iteration: spreading would share the allocation groups
  const t = Object.assign({}, rhinoU, { dead: false, groups: null });
  Game.initGroups(t);
  t.groups[0].w = 1e9; t.groups[0].cur = 1e9;   // survives so we measure raw damage
  tot += g.resolveAttacks(angU, t, [angU.def.weapons[0]], true).totalDamage;
}
const mean = tot / N;
// A8, WS2+ -> 5/6 hit. S14 vs T9: S>T (not >=2T) -> 3+ to wound.
// The weapon has [Devastating Wounds], so a wound roll of 6 bypasses the save entirely.
//   normal wounds: rolls 3,4,5 = 3/6, then Sv3+ worsened by AP-3 = 6+, so 5/6 fail
//   devastating:   roll 6 = 1/6, no save at all
// D = D6+2 -> mean 5.5
const hits = 8 * (5 / 6);
const exp = (hits * (3 / 6) * (5 / 6) + hits * (1 / 6)) * 5.5;
ok(Math.abs(mean - exp) / exp < 0.05, 'Angron vs Rhino mean damage matches theory',
   `got ${mean.toFixed(2)} expect ${exp.toFixed(2)}`);

let steps = 0;
g.units.forEach((u, i) => { u.deployed = true; u.x = 6 + (i % 6) * 8; u.y = u.owner === 0 ? 7 : g.h - 7; });
g.beginBattle();
while (!g.gameOver && steps++ < 400) {
  const p = g.activePlayer;
  if (g.phase === 'shooting') g.live(p).forEach(u => {
    if (!g.canShoot(u)) return;
    const weps = u.def.weapons.filter(w => w.type === 'R' && g.weaponUsable(u, w));
    const tg = new Set(); weps.forEach(w => g.validTargets(u, w).forEach(x => tg.add(x)));
    const arr = [...tg]; if (!arr.length) return;
    const use = weps.filter(w => g.validTargets(u, w).includes(arr[0]));
    if (use.length) { g.resolveAttacks(u, arr[0], use, false); u.shot = true; }
  });
  if (g.phase === 'fight') g.units.filter(u => !u.dead && g.canFight(u)).forEach(u => {
    const f = g.engagedWith(u); if (!f.length) { u.fought = true; return; }
    g.resolveAttacks(u, f[0], u.def.weapons.filter(w => w.type === 'M'), true); u.fought = true;
  });
  g.nextPhase();
}
ok(g.gameOver, 'imported roster plays a full battle', `vp ${g.vp[0]}-${g.vp[1]}`);

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall roster-export checks passed');
