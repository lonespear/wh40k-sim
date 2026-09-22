/* ---- New Recruit importer tests ---- */
const fs = require('fs');
let fails = 0;
const ok = (cond, label, extra) => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); };

const raw = fs.readFileSync('tests/nr/share.json', 'utf8');
const r = NR.parseShareJson(raw);

console.log(`\nlist: "${r.name}" | ${r.faction} | ${r.points} pts`);
console.log(`battleSize=${r.battleSize} | detachment=${r.detachment}`);
console.log(`units=${r.units.length} models=${r.units.reduce((s, u) => s + u.models, 0)}\n`);
r.units.forEach(u => console.log(`   ${u.nrRole.padEnd(20)}${u.name.padEnd(26)}${String(u.models).padStart(2)} models | ${u.wargear.slice(0, 3).join(', ')}`));

console.log('');
ok(r.name === 'Berzessed', 'list name');
ok(r.faction === 'Chaos - World Eaters', 'faction');
ok(r.points === 1995, 'total points', r.points);
ok(r.battleSize === 'Strike Force (2000 Point limit)', 'battle size', r.battleSize);
ok(r.detachment === 'Berzerker Warband', 'detachment', r.detachment);
ok(r.units.length === 15, 'unit count', r.units.length);
ok(r.units.reduce((s, u) => s + u.models, 0) === 58, 'total models', r.units.reduce((s, u) => s + u.models, 0));

const byName = n => r.units.filter(u => u.name === n);
ok(byName('Khorne Berzerkers')[0].models === 10, 'Berzerkers = 10 models');
ok(byName('Jakhals').length === 2 && byName('Jakhals').every(u => u.models === 10), 'both Jakhals = 10 models');
ok(byName('Eightbound').every(u => u.models === 3), 'Eightbound = 3 models');
ok(byName('Chaos Spawn')[0].models === 2, 'Chaos Spawn = 2 models');
ok(byName('Angron')[0].models === 1 && byName('Angron')[0].role === 'Character', 'Angron = 1 model, Character');
ok(byName('Chaos Rhino')[0].models === 1 && byName('Chaos Rhino')[0].role === 'Transport', 'Rhino = 1 model, Transport');
ok(byName('Forgefiend')[0].role === 'Vehicle', 'Forgefiend role = Vehicle');
ok(byName('Khorne Berzerkers')[0].wargear.includes('Bolt pistol'), 'wargear captured');

// accepts the bare army object too
ok(NR.parseShareJson(JSON.parse(raw).army).units.length === 15, 'parses bare army object');

console.log('\n--- input sniffing ---');
[['https://www.newrecruit.eu/app/list/56SA7', 'url', '56SA7'],
 ['  56SA7  ', 'url', '56SA7'],
 ['https://www.newrecruit.eu/api/rpc?m=open_share_link&key=ABC12', 'url', 'ABC12'],
 ['{"army":{}}', 'json', null],
 ['My List (2000 points)\n\nCHARACTERS\n', 'text', null]
].forEach(([inp, kind, code]) => {
  const k = NR.sniff(inp), c = NR.extractCode(inp);
  ok(k === kind && c === code, `sniff ${JSON.stringify(inp.slice(0, 40))}`, `-> ${k}/${c}`);
});

console.log('\n--- text export parsing ---');
const txt = `Berzessed (1995 points)

Chaos - World Eaters
Berzerker Warband
Strike Force (2000 point limit)

CHARACTERS

Angron (435 points)
  • Warlord
  • 1x Samni'arius and Spinegrinder

Kharn the Betrayer (100 points)
  • 1x Gorechild

BATTLELINE

Khorne Berzerkers (180 points)
  • 1x Khorne Berzerker Champion
      ◦ 1x Bolt pistol
      ◦ 1x Chainblade
  • 9x Khorne Berzerker
      ◦ 9x Bolt pistol
      ◦ 9x Chainblade

VEHICLES

Forgefiend (140 points)
  • 1x Ectoplasma cannon
`;
const t = NR.parseText(txt);
console.log(`  parsed: "${t.name}" ${t.points}pts, ${t.units.length} units`);
t.units.forEach(u => console.log(`     ${u.name.padEnd(28)}${String(u.points).padStart(4)}pts  ${u.models} models  [${u.role}]`));
ok(t.name === 'Berzessed' && t.points === 1995, 'text: header name + points');
ok(t.units.length === 4, 'text: unit count', t.units.length);
ok(t.units[0].name === 'Angron' && t.units[0].points === 435, 'text: first unit');
ok(t.units.find(u => u.name === 'Khorne Berzerkers').models === 10, 'text: Berzerkers 10 models');
ok(t.units.find(u => u.name === 'Khorne Berzerkers').role === 'Battleline', 'text: role from section');
ok(t.units.find(u => u.name === 'Forgefiend').role === 'Vehicle', 'text: vehicle section');
ok(t.hasPerUnitPoints === true, 'text: reports per-unit points available');

console.log('\n--- mapping to simulator datasheets ---');
const out = NR.toArmy(r);
console.log(`  army "${out.army.name}" -> ${out.army.units.length} entries, faction bucket: ${out.factionLabel}`);
console.log(`  created ${out.created.length} placeholder datasheets, matched ${out.matched.length} existing`);
out.created.slice(0, 5).forEach(d =>
  console.log(`     ${d.name.padEnd(26)} ${d.role.padEnd(11)} ${d.models}mdl T${d.t} Sv${d.sv}+ W${d.w} ${d.weapons.length}wep`));

ok(out.army.units.length === 15, 'army entry count');
ok(out.created.every(d => d.placeholder), 'created defs flagged as placeholders');
ok(out.created.every(d => d.weapons.length >= 2), 'every placeholder has weapons');
ok(out.created.every(d => d.weapons.some(w => w.type === 'M')), 'every placeholder has a melee weapon');
const names = out.army.units.map(u => u.name);
ok(new Set(names).size === names.length, 'unit names are unique', names.filter((v, i, a) => a.indexOf(v) !== i).join(','));
ok(out.army.units.every(u => !!Game.findDef(u.defId)), 'every entry resolves to a datasheet');

// same list imported twice must not duplicate datasheets
const before = Object.keys(FACTIONS).reduce((s, f) => s + FACTIONS[f].length, 0);
NR.toArmy(NR.parseShareJson(raw));
const after = Object.keys(FACTIONS).reduce((s, f) => s + FACTIONS[f].length, 0);
ok(before === after, 're-importing does not duplicate datasheets', `${before} -> ${after}`);

console.log('\n--- engine acceptance ---');
const g = new Game({ size: 2000, rounds: 5, missionId: 'takeandhold', deployId: 'dawn', layoutId: 'l1',
                     armies: [out.army, out.army] });
ok(g.units.length === 30, 'game built from imported army', g.units.length);
ok(g.units.every(u => !!u.def), 'all game units have datasheets');
ok(g.units.every(u => u.radius > 0 && isFinite(u.radius)), 'all blob radii are finite');

// play it out to make sure imported profiles do not break combat
let steps = 0;
g.units.forEach((u, i) => { u.deployed = true; u.x = 5 + (i % 10) * 5; u.y = u.owner === 0 ? 6 : g.h - 6; });
g.beginBattle();
while (!g.gameOver && steps++ < 400) {
  const p = g.activePlayer;
  if (g.phase === 'shooting') g.live(p).forEach(u => {
    if (!g.canShoot(u)) return;
    const weps = u.def.weapons.filter(w => w.type === 'R' && g.weaponUsable(u, w));
    const tg = new Set(); weps.forEach(w => g.validTargets(u, w).forEach(x => tg.add(x)));
    const arr = [...tg]; if (!arr.length) return;
    const t = arr[0], use = weps.filter(w => g.validTargets(u, w).includes(t));
    if (use.length) { g.resolveAttacks(u, t, use, false); u.shot = true; }
  });
  if (g.phase === 'fight') g.units.filter(u => !u.dead && g.canFight(u)).forEach(u => {
    const f = g.engagedWith(u); if (!f.length) { u.fought = true; return; }
    g.resolveAttacks(u, f[0], u.def.weapons.filter(w => w.type === 'M'), true); u.fought = true;
  });
  g.nextPhase();
}
ok(g.gameOver, 'imported army plays a full game', `vp ${g.vp[0]}-${g.vp[1]}`);

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall importer checks passed');
