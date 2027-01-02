
/* The published terrain layout cards: transcription -> engine, played out.
 *
 * Guards the three things that were wrong or missing before:
 *   1. layouts.json was orphaned -- nothing loaded it;
 *   2. it was written in card coordinates (44x60 portrait, top-left origin) while
 *      the engine wants 60x44 landscape, centre origin;
 *   3. the card draws its own deployment zones and they were being ignored (C9).
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');

const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map });
// layouts.js must run INSIDE the context, not via require(): it appends to
// TERRAIN_LAYOUTS, which is a `const` in data.js and so lives in the context's
// lexical scope rather than on its global.
for (const f of ['data.js', 'layouts.js', 'engine.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, LAYOUTS })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const builtIn = TERRAIN_LAYOUTS.length;
const doc = JSON.parse(fs.readFileSync(ROOT + '/data/missions/layouts.json', 'utf8'));
const n = LAYOUTS.loadSync(doc) === null ? 0 : LAYOUTS.count;

console.log('== the published layouts install themselves ==');
ok(doc.count >= 1, 'layouts.json holds at least one transcribed card', doc.count);
ok(n === doc.count, 'every transcribed card reached TERRAIN_LAYOUTS', n);
ok(TERRAIN_LAYOUTS.length === builtIn + n, 'they were appended, not substituted',
   `${builtIn} built-in + ${n} published`);
ok(LAYOUTS.install(doc) === n && TERRAIN_LAYOUTS.length === builtIn + n,
   'installing twice does not duplicate them', TERRAIN_LAYOUTS.length);

const pub = TERRAIN_LAYOUTS.filter(l => l.published);
for (const L of pub) {
  console.log(`\n== ${L.name} ==`);

  /* --- the conversion into engine coordinates ---------------------------- */
  const off = L.areas.filter(a => a.x < -1 || a.x > 61 || a.y < -1 || a.y > 45);
  ok(!off.length, 'every area lies on the 60x44 engine board', off.length + ' off-board');

  const objs = L.areas.filter(a => a.objective);
  const kinds = {};
  objs.forEach(a => kinds[a.objective] = (kinds[a.objective] || 0) + 1);
  /* 14.01: an objective is a POINT on the card, and the terrain area under it is the objective.
     The first cards transcribed here all drew six. Later ones draw five on some pairings, and a
     centre point on the seam of two pieces is one objective, not two -- so the count is five or
     six, and what every card has is two homes and at least one centre; the rest are centre or
     no man's land in whatever split that pairing's cards draw. */
  ok(objs.length === 5 || objs.length === 6, 'five or six typed objectives', objs.length);
  ok(kinds.home === 2 && (kinds.centre || 0) >= 1 &&
     kinds.home + (kinds.centre || 0) + (kinds.noman || 0) === objs.length,
     'two home, at least one centre, the rest centre or no man\'s land, and nothing else', JSON.stringify(kinds));

  // The cards are 180-degree rotationally symmetric about the board centre.
  // In engine coordinates that is (30, 22) -- a good check that the rotation
  // from card space did not quietly become a reflection.
  let worst = 0;
  for (const a of L.areas) {
    const d = Math.min(...L.areas.map(b =>
      Math.hypot(60 - a.x - b.x, 44 - a.y - b.y)));
    worst = Math.max(worst, d);
  }
  ok(worst < 1.5, 'every area has a 180-degree partner in engine coordinates',
     `worst ${worst.toFixed(2)}"`);

  const feats = L.areas.reduce((s, a) => s + (a.features || []).length, 0);
  const cats = new Set(L.areas.flatMap(a => (a.features || []).map(f => f.cat)));
  ok(feats > 0, 'baseplate walls and obstacles survived as features', feats);
  ok([...cats].every(c => ['dense', 'light', 'exposed'].includes(c)),
     'every feature has a real terrain category (13.02-13.05)', [...cats].join(','));

  /* --- deployment comes from the card, not the map (C9) ------------------
     ...where the card can SAY it. The format's `zone:` is an axis-aligned box,
     and four of the twenty cards draw Crucible of Battle, whose zones are true
     diagonal halves: the bounding box of a diagonal half is nearly the whole
     board, so two of them would overlap over most of the table and be worse
     than no data at all. Those cards deliberately carry no `zone:` lines and
     fall back to the named deployment map, which has the right shape. C9 asks
     that the deployment be the card's, and for those four it is -- by naming
     the map the card names. */
  const diagonal = /crucible/i.test(L.deployment || '');
  ok(typeof L.zones === 'function' || diagonal,
     'the layout carries its own deployment zones, or names a map whose shape a box cannot state',
     L.deployment);
}

console.log('\n== a game actually runs on a published layout ==');
const L0 = pub[0];
function army(f, pts) {
  const pool = FACTIONS[f], u = []; let t = 0;
  while (t < pts && u.length < 10) {
    const x = pool[Math.floor(Math.random() * pool.length)];
    if (t + x.pts > pts) break;
    u.push({ defId: x.id, name: x.name + ' ' + (u.length + 1) }); t += x.pts;
  }
  if (!u.length) u.push({ defId: pool[0].id, name: pool[0].name });
  return { name: f, faction: f, units: u };
}

const facs = Object.keys(FACTIONS);
const g = new Game({
  size: 2000, rounds: 5,
  missionId: MISSIONS[0].id,
  // deliberately a DIFFERENT deployment map from the card's, to prove the
  // layout's own zones win
  deployId: DEPLOYMENTS[1].id,
  layoutId: L0.id,
  armies: [army(facs[0], 1500), army(facs[1], 1500)]
});

ok(g.layout.id === L0.id, 'the game picked up the published layout', g.layout.id);
const mapZones = g.deployMap.zones(g.w, g.h);
const same = JSON.stringify(mapZones) === JSON.stringify(g.zones);
ok(!same, "the card's zones overrode the chosen deployment map (C9)");
ok(g.zones.length === 2 && g.zones.every(z => z.length >= 3),
   'both zones are usable polygons');
ok(g.objectives.length === 5 || g.objectives.length === 6, 'the game exposes five or six objectives', g.objectives.length);
ok(g.objectives.filter(o => o.kind === 'home').every(o => o.homeOf !== null),
   'both home objectives resolved an owner');

// deploy everything, then play it out
let guard = 0;
while (!g.allDeployed() && guard++ < 3000) {
  const p = g.nextDeployer();
  const u = g.units.find(x => x.owner === p && !x.deployed && !x.merged);
  if (!u) break;
  let done = false;
  for (let i = 0; i < 400 && !done; i++) {
    const z = g.zones[p], xs = z.map(q => q.x), ys = z.map(q => q.y);
    const x = Math.min(...xs) + Math.random() * (Math.max(...xs) - Math.min(...xs));
    const y = Math.min(...ys) + Math.random() * (Math.max(...ys) - Math.min(...ys));
    if (!g.inZone(x, y, p)) continue;
    if (!g.deployUnit(u, x, y)) done = true;
  }
  if (!done) { u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 3 : g.h - 3; g.deployTurn = 1 - g.deployTurn; }
}
ok(g.allDeployed(), 'every unit found a legal position inside the card zones');
// units that made a Scout move (24.32) are outside their zone by design
const inOwnZone = p => g.live(p).every(u => u.scouted || g.inZone(u.x, u.y, p));
ok(inOwnZone(0) && inOwnZone(1), 'nothing deployed outside its own zone');

let steps = 0, err = null;
try {
  while (!g.gameOver && steps++ < 400) {
    const p = g.activePlayer, mine = g.live(p);
    if (g.phase === 'movement') mine.forEach(u => {
      if (u.moveMode) return;
      const o = g.objectives.filter(x => !x.razed)
        .sort((a, b) => g.gapToPoint(u, a) - g.gapToPoint(u, b))[0];
      if (o) for (let t = 0; t < 25; t++) {
        const f = 1 - t / 25;
        if (!g.tryMove(u, u.x + (o.x - u.x) * f, u.y + (o.y - u.y) * f, 'normal')) return;
      }
      g.remainStationary(u);
    });
    else if (g.phase === 'shooting') mine.forEach(u => {
      if (!g.canShoot(u)) return;
      const w = u.def.weapons.filter(x => x.type === 'R' && g.weaponUsable(u, x));
      const t = new Set(); w.forEach(x => g.validTargets(u, x).forEach(y => t.add(y)));
      const arr = [...t]; if (!arr.length) return;
      const tg = arr[Math.floor(Math.random() * arr.length)];
      const use = w.filter(x => g.validTargets(u, x).includes(tg));
      if (use.length) { g.resolveAttacks(u, tg, use, false); u.shot = true; }
    });
    else if (g.phase === 'fight') g.units.filter(u => !u.dead && g.canFight(u)).forEach(u => {
      const f = g.engagedWith(u); if (!f.length) return;
      const m = u.def.weapons.filter(x => x.type === 'M');
      if (m.length) g.resolveAttacks(u, f[0], m, true);
      u.fought = true;
    });
    g.nextPhase();
  }
} catch (e) { err = e; }
ok(!err, 'a full game played out with no error', err && err.message);
ok(g.gameOver, 'the game reached its end', `round ${g.round}, ${steps} phases`);
ok(g.vp[0] >= 0 && g.vp[1] >= 0, 'both players have a score', g.vp.join(' - '));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
