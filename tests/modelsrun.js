/* The figures on the 3D table (js/models3d.js), without a browser.
 *
 *   what to draw      a datasheet's keywords, size and weapons decide the figure, and nothing else
 *   the weapon shown  the one most of a squad carries; the few who carry another are drawn with it
 *   the geometry      every kind builds, in every pose, with finite numbers and sane size
 *   the baking        a figure is built once and reused; many figures become one mesh
 *
 * The module is an ES module written for the page, so it is run here in a child process against
 * copies in a temporary folder, with its one import pointed at the vendored three.js.
 * The datasheets below are invented.
 */
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'models-'));
fs.copyFileSync(path.join(ROOT, 'vendor', 'three.module.min.js'), path.join(dir, 'three.mjs'));
fs.writeFileSync(path.join(dir, 'models3d.mjs'),
  fs.readFileSync(path.join(ROOT, 'js', 'models3d.js'), 'utf8').replace("'../vendor/three.module.min.js'", "'./three.mjs'"));
fs.writeFileSync(path.join(dir, 'body.mjs'), `
import * as M from './models3d.mjs';
import { Matrix4 } from './three.mjs';
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };
const W = (n, type, rng, s, ap, d, bearers) => ({ n, type, rng: rng || 0, s: s || 4, ap: ap || 0, d: d || 1, bearers: bearers || 1 });
const D = o => Object.assign({ name: 'x', models: 1, base: 32, t: 4, sv: 3, w: 2, kw: ['INFANTRY'], weapons: [] }, o);
const S = {
  line:    D({ models: 10, weapons: [W('Rifle', 'R', 24, 4, 1, 1, 9), W('Heavy cannon', 'R', 48, 9, 3, 3, 1), W('Knife', 'M', 0, 4, 0, 1, 10)] }),
  assault: D({ models: 10, t: 5, weapons: [W('Chain blade', 'M', 0, 5, 1, 1, 10), W('Pistol', 'R', 12, 4, 0, 1, 10)] }),
  rabble:  D({ models: 8, base: 28, t: 3, sv: 6, weapons: [W('Hand axe', 'M', 0, 3, 0, 1, 8), W('Harpoon launcher', 'R', 12, 5, 1, 2, 1)] }),
  guard:   D({ models: 5, base: 40, t: 6, sv: 2, weapons: [W('Guard spear', 'M', 0, 7, 2, 2, 5)] }),
  brutes:  D({ models: 10, t: 5, sv: 5, kw: ['INFANTRY', 'ORKS'], weapons: [W('Big axe', 'M', 0, 5, 1, 1, 10), W('Pistol', 'R', 12, 4, 0, 1, 10)] }),
  runts:   D({ models: 10, base: 25, t: 2, sv: 7, kw: ['INFANTRY', 'ORKS'], weapons: [W('Pistol', 'R', 12, 3), W('Shiv', 'M')] }),
  hero:    D({ base: 40, t: 5, sv: 2, kw: ['INFANTRY', 'CHARACTER'], weapons: [W('Great hammer', 'M', 0, 8, 2, 3)] }),
  winged:  D({ base: 100, t: 11, sv: 2, w: 16, kw: ['MONSTER', 'FLY', 'CHARACTER'], weapons: [W('Twin blades – strike', 'M', 0, 14, 4, 6)] }),
  monster: D({ base: 80, t: 9, w: 10, kw: ['MONSTER'], weapons: [W('Rending claws', 'M', 0, 8, 2, 3)] }),
  rider:   D({ base: 80, t: 6, sv: 2, kw: ['MOUNTED', 'CHARACTER'], weapons: [W('War axe', 'M', 0, 7, 2, 2)] }),
  bikes:   D({ models: 3, base: 60, t: 5, kw: ['MOUNTED'], sheet: 'Bike squad', weapons: [W('Twin rifle', 'R', 24, 4, 1, 1, 3)] }),
  hover:   D({ models: 2, base: 90, t: 7, sv: 2, kw: ['MOUNTED', 'FLY'], weapons: [W('Lance', 'M', 0, 7, 2, 2, 2)] }),
  beasts:  D({ models: 5, base: 40, sv: 6, kw: ['BEASTS'], weapons: [W('Fangs', 'M')] }),
  tank:    D({ base: 120, t: 11, sv: 2, w: 13, kw: ['VEHICLE'], weapons: [W('Battle cannon', 'R', 48, 10, 1, 3), W('Heavy stubber', 'R', 36), W('Heavy stubber', 'R', 36), W('Armoured hull', 'M')] }),
  carrier: D({ base: 110, t: 9, w: 10, kw: ['VEHICLE', 'TRANSPORT'], weapons: [W('Storm gun', 'R', 24, 4, 0, 2), W('Armoured tracks', 'M')] }),
  skimmer: D({ base: 110, t: 8, w: 10, kw: ['VEHICLE', 'FLY'], weapons: [W('Missile launcher', 'R', 48, 10, 2, 3)] }),
  jet:     D({ base: 120, t: 9, w: 12, kw: ['VEHICLE', 'AIRCRAFT', 'FLY'], weapons: [W('Twin cannon', 'R', 36, 8, 1, 2)] }),
  walker:  D({ base: 90, t: 9, sv: 2, w: 10, kw: ['VEHICLE', 'WALKER'], weapons: [W('Gatling gun', 'R', 24, 6, 1, 1), W('Power fist', 'M', 0, 12, 2, 3)] }),
  crawler: D({ base: 160, t: 10, w: 16, kw: ['VEHICLE', 'WALKER'], weapons: [W('Battle cannon', 'R', 48, 10, 1, 3), W('Shearing claws', 'M', 0, 12, 2, 4)] }),
  engine:  D({ base: 170, t: 12, w: 26, kw: ['VEHICLE', 'WALKER', 'TITANIC'], weapons: [W('Thermal cannon', 'R', 24, 12, 4, 6), W('Rocket pod', 'R', 48, 8, 2, 3), W('Great chainsword – strike', 'M', 0, 14, 4, 6)] }),
  burden:  D({ base: 170, t: 10, w: 16, kw: ['MONSTER', 'TRANSPORT', 'ORKS'], weapons: [W('Stikka kannon', 'R', 24, 12, 2, 6), W('Horns', 'M')] }),
};
const P = Object.fromEntries(Object.entries(S).map(([k, d]) => [k, M.profile(d)]));

console.log('== what to draw ==');
const kinds = { line: 'foot', assault: 'foot', guard: 'foot', hero: 'foot', winged: 'monster', monster: 'monster', rider: 'rider', bikes: 'bike', hover: 'hoverbike',
                beasts: 'beast', tank: 'tank', carrier: 'tank', skimmer: 'skimmer', jet: 'flyer', walker: 'mech', crawler: 'crawler', engine: 'engine', burden: 'behemoth' };
for (const [k, want] of Object.entries(kinds)) ok(P[k].kind === want, k + ' is drawn as a ' + want, P[k].kind);
ok(P.winged.wings && !P.monster.wings, 'a monster that can fly has wings, one that cannot has none');
ok(P.carrier.transport && !P.tank.transport, 'a transport is drawn as one');
ok(P.line.build === 'plate' && P.rabble.build === 'light' && P.guard.build === 'heavy' && P.brutes.build === 'brute', 'build follows Toughness, Save and base',
   [P.line.build, P.rabble.build, P.guard.build, P.brutes.build].join(' '));
ok(P.runts.build === 'light' && P.runts.small, 'the smallest troops are drawn small, whatever their faction');
ok(P.hero.hero && !P.line.hero, 'a Character is marked as one');
ok(JSON.stringify(M.profile(S.line)) === JSON.stringify(M.profile(JSON.parse(JSON.stringify(S.line)))), 'the same datasheet always gets the same answer');

console.log('== the weapon shown ==');
ok(P.line.gun === 'rifle', 'a squad is drawn with the gun most of it carries', P.line.gun);
ok(P.line.alt && P.line.alt.n === 1 && P.line.alt.spec.gun === 'cannon', '  and the one model with the heavy weapon is drawn with it', JSON.stringify(P.line.alt && { n: P.line.alt.n, gun: P.line.alt.spec.gun }));
ok(P.assault.melee === 'saw' && P.assault.fighty && P.assault.gun === 'pistol', 'chain weapons and pistols: a toothed blade in one hand, a pistol in the other');
ok(P.rabble.gun === null && P.rabble.fighty && P.rabble.alt && P.rabble.alt.n === 1, 'a gun one model in eight carries does not arm the squad');
ok(P.guard.melee === 'spear' && P.hero.melee === 'hammer' && P.monster.melee === 'claw' && P.winged.melee === 'blade', 'the name of the weapon decides its shape',
   [P.guard.melee, P.hero.melee, P.monster.melee, P.winged.melee].join(' '));
ok(P.engine.gun === 'melta' && P.engine.melee === 'saw', 'a machine is drawn with its hardest-hitting gun, not its longest', P.engine.gun);
ok(P.tank.bigGun && P.tank.gun === 'cannon', 'a battle tank has a big gun');

console.log('== the geometry ==');
let nan = 0, empty = 0, tall = [], tris = 0;
for (const [k, d] of Object.entries(S)) {
  const r = d.base / 25.4 / 2;
  for (let v = 0; v < M.VARIANTS; v++) {
    const t = M.template(P[k], r, v);
    let n = 0;
    for (const a of t.pos) { n += a.length; for (const x of a) if (!Number.isFinite(x)) nan++; }
    for (const a of t.nor) for (const x of a) if (!Number.isFinite(x)) nan++;
    if (!n) empty++;
    if (v === 0) { tris += n / 9; let top = 0, low = 0; for (const a of t.pos) for (let i = 1; i < a.length; i += 3) { top = Math.max(top, a[i]); low = Math.min(low, a[i]); }
      if (low < -0.01 || Math.abs(top - t.top) > 0.01) tall.push(k + ' top ' + top.toFixed(1) + ' says ' + t.top.toFixed(1)); }
    if (t.pos.length !== M.SLOTS) empty++;
  }
}
ok(nan === 0, 'every figure in every pose is made of finite numbers', nan);
ok(empty === 0, 'no figure is empty, and each has a list for every material slot', empty);
ok(tall.length === 0, 'nothing sinks below the table, and the height a figure reports is the height it is', tall.join('; '));
ok(tris / Object.keys(S).length < 2600, 'a figure stays within a sensible number of triangles', Math.round(tris / Object.keys(S).length) + ' on average');
const footTop = M.template(P.line, 32 / 25.4 / 2, 0).top, bigTop = M.template(P.engine, 170 / 25.4 / 2, 0).top;
ok(footTop > 1 && footTop < 2.2 && bigTop > 5.5 && bigTop < 10, 'a trooper is an inch or two tall and a war engine towers over it', footTop.toFixed(1) + ' and ' + bigTop.toFixed(1));

console.log('== the baking ==');
ok(M.template(P.line, 0.63, 1) === M.template(P.line, 0.63, 1), 'a figure is built once and handed out again');
ok(M.template(P.line, 0.63, 1) !== M.template(P.line, 0.63, 2), '  and a different pose is a different figure');
const a = M.template(P.line, 0.63, 0), g = M.assemble([{ tpl: a, m: new Matrix4() }, { tpl: a, m: new Matrix4().makeRotationY(1).setPosition(5, 0, 2) }]);
const one = a.pos.reduce((n, x) => n + x.length, 0) / 3;
ok(g.attributes.position.count === one * 2, 'two figures assemble into one mesh with both in it', g.attributes.position.count + ' vertices');
ok(g.groups.length >= 4 && g.groups.every(x => x.materialIndex < M.SLOTS), 'with a group for each material slot it uses', g.groups.length + ' groups');
let far = 0; const pa = g.attributes.position.array; for (let i = 0; i < pa.length; i += 3) far = Math.max(far, pa[i]);
ok(far > 4 && far < 6.5, 'and the second one stands where it was put', far.toFixed(1));
ok(M.palette('WORLD EATERS').length === 6 && M.palette('x:SOME NEW ARMY').length === 6 && String(M.palette('x:A')) === String(M.palette('x:A')),
   'every faction has colours, and one with no scheme of its own gets the same ones every time');
console.log('\\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
`);
const r = cp.spawnSync(process.execPath, [path.join(dir, 'body.mjs')], { encoding: 'utf8' });
process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || '');
try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* a temp folder left behind is harmless */ }
process.exit(r.status == null ? 1 : r.status);
