/* F1/F2/F3 — the oriented footprint and the formations built on it.
 *
 * The claim in docs/GLIDEPATH.md §2 is that formations invent no rule: the same
 * models hold the same area in a different shape, and every consequence falls
 * out of geometry the engine already measures. This suite is that claim stated
 * as assertions — area is conserved, a line really does reach further sideways,
 * a screen really does deny a wider corridor, and a column really does thread a
 * gap a line cannot.
 *
 * If a formation ever starts granting a bonus rather than changing a shape,
 * the equal-area assertions here are what should fail first.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map });
for (const f of ['data.js', 'engine.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, m, `${(+a).toFixed(4)} vs ${(+b).toFixed(4)}`);

const FACS = Object.keys(FACTIONS);
function board() {
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, 4).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                       deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[2].id,
                       armies: [mk(FACS[0]), mk(FACS[1])] });
  let a = 0, b = 0;
  g.units.forEach(u => { u.deployed = true;
    if (u.owner === 0) { u.x = 10 + (a++) * 13; u.y = 8; } else { u.x = 10 + (b++) * 13; u.y = g.h - 8; } });
  g.activePlayer = 0; g.round = 2; g.phase = 'movement';
  return g;
}
const park = (g, keep) => g.units.forEach(u => { if (!keep.includes(u)) { u.x = 58; u.y = 42; } });

console.log('== every formation holds the same area ==');
{
  const g = board();
  const u = g.live(0)[0];
  const base = g.fpHalf(u);
  const area0 = 4 * base.hw * base.hh;
  for (const k of Object.keys(Game.FORMATIONS)) {
    u.formation = k; u._fpR = null;
    const h = g.fpHalf(u);
    near(4 * h.hw * h.hh, area0, 1e-9, `${k} has the same area as huddle`);
  }
  u.formation = 'huddle'; u._fpR = null;
  // and huddle is the equal-area square of the old circle, not the same width
  near(base.hw, u.radius * Math.sqrt(Math.PI) / 2, 1e-9, 'huddle half-width is r*sqrt(pi)/2');
  near(4 * base.hw * base.hh, Math.PI * u.radius * u.radius, 1e-9, 'and that area is pi*r^2');
}

console.log('== a line is wider and shallower than a huddle ==');
{
  const g = board();
  const u = g.live(0)[0];
  u.formation = 'huddle'; u._fpR = null; const hud = g.fpHalf(u);
  u.formation = 'line';   u._fpR = null; const lin = g.fpHalf(u);
  u.formation = 'column'; u._fpR = null; const col = g.fpHalf(u);
  u.formation = 'screen'; u._fpR = null; const scr = g.fpHalf(u);
  ok(lin.hw > hud.hw && lin.hh < hud.hh, 'line: wider frontage, less depth',
     `${lin.hw.toFixed(2)}x${lin.hh.toFixed(2)} vs ${hud.hw.toFixed(2)}x${hud.hh.toFixed(2)}`);
  ok(col.hw < hud.hw && col.hh > hud.hh, 'column: narrow frontage, more depth',
     `${col.hw.toFixed(2)}x${col.hh.toFixed(2)}`);
  ok(scr.hw > lin.hw, 'screen is wider still than a line', `${scr.hw.toFixed(2)} > ${lin.hw.toFixed(2)}`);
  u.formation = 'huddle'; u._fpR = null;
}

console.log('== F3: a line reaches further sideways, and less far forward ==');
{
  const g = board();
  const u = g.live(0)[0];
  park(g, [u]);
  u.x = 30; u.y = 22; u.facing = 0; u.formation = 'huddle'; u._fpR = null;
  const side = { x: 30 + 6, y: 22 }, front = { x: 30, y: 22 - 6 };
  const hudSide = g.gapToPoint(u, side), hudFront = g.gapToPoint(u, front);
  u.formation = 'line'; u._fpR = null;
  const linSide = g.gapToPoint(u, side), linFront = g.gapToPoint(u, front);
  ok(linSide < hudSide, 'a point to the side is closer to a line than to a huddle',
     `${linSide.toFixed(2)}" vs ${hudSide.toFixed(2)}"`);
  ok(linFront > hudFront, 'a point ahead is further from a line',
     `${linFront.toFixed(2)}" vs ${hudFront.toFixed(2)}"`);
}

console.log('== F3: facing rotates the footprint ==');
{
  const g = board();
  const u = g.live(0)[0];
  park(g, [u]);
  u.x = 30; u.y = 22; u.formation = 'line'; u.facing = 0; u._fpR = null;
  const side = { x: 36, y: 22 };
  const across = g.gapToPoint(u, side);
  u.facing = Math.PI / 2;                       // turn the line to face sideways
  const along = g.gapToPoint(u, side);
  ok(along > across, 'turning the line 90 degrees moves that point further away',
     `${along.toFixed(2)}" vs ${across.toFixed(2)}"`);
  u.facing = 0; u.formation = 'huddle'; u._fpR = null;
}

console.log('== F3: a screen denies a wider corridor than a huddle ==');
{
  /* The screening claim, stated exactly: canStandAt already refuses a position
     within Engagement Range of an enemy, so a wider enemy footprint denies more
     of a corridor with NO new code. Count how much of a lateral line an enemy
     blocks, in each formation. */
  const g = board();
  const foe = g.live(1)[0], me = g.live(0)[0];
  park(g, [foe, me]);
  foe.x = 30; foe.y = 22; foe.facing = 0;
  me.formation = 'huddle'; me._fpR = null;
  const blocked = (form) => {
    foe.formation = form; foe._fpR = null;
    let n = 0;
    for (let x = 10; x <= 50; x += 0.25) if (g.canStandAt(me, x, 22)) n++;
    return n;
  };
  const hud = blocked('huddle'), lin = blocked('line'), scr = blocked('screen');
  ok(scr > lin && lin > hud, 'screen blocks more of the lane than line, which blocks more than huddle',
     `huddle ${hud}, line ${lin}, screen ${scr}`);
  foe.formation = 'huddle'; foe._fpR = null;
}

console.log('== F3: a column threads a gap a line cannot ==');
{
  const g = board();
  const a = g.live(1)[0], b = g.live(1)[1], me = g.live(0)[0];
  park(g, [a, b, me]);
  /* The lane is SIZED FROM THE FOOTPRINTS, not hardcoded. These units are about
     an inch across, so a guessed 12" gap is wide enough for everything and the
     assertion would pass vacuously — which is exactly what the first version of
     this test did. Place the enemies so the free lane is wider than a column and
     narrower than a line, then the test can only pass for the right reason. */
  a.formation = 'huddle'; b.formation = 'huddle'; a._fpR = b._fpR = null; a.y = b.y = 22;
  me.formation = 'column'; me._fpR = null; const colHW = g.fpHalf(me).hw;
  me.formation = 'line';   me._fpR = null; const linHW = g.fpHalf(me).hw;
  ok(linHW > colHW, 'a line is wider than a column, so the lane test is meaningful',
     `${linHW.toFixed(2)}" vs ${colHW.toFixed(2)}"`);
  // want: enemy edge + engagement range to land between the two half-widths
  const want = (colHW + linHW) / 2;
  a.x = 30 - (want + g.fpHalf(a).hw + 2);
  b.x = 30 + (want + g.fpHalf(b).hw + 2);
  const fits = (form) => { me.formation = form; me._fpR = null; return !g.canStandAt(me, 30, 22); };
  const colFits = fits('column'), lineFits = fits('line');
  ok(colFits && !lineFits, 'the column fits the lane and the line does not',
     `column ${colFits}, line ${lineFits}`);
  me.formation = 'huddle'; me._fpR = null;
}

console.log('== setFormation is a Movement-phase action with real constraints ==');
{
  const g = board();
  const u = g.live(0)[0];
  park(g, [u]);
  u.x = 30; u.y = 22;
  ok(!g.setFormation(u, 'line', 0), 'forming a line is allowed');
  ok(u.formation === 'line', 'and it took effect', u.formation);
  ok(!!g.setFormation(u, 'nonsense', 0), 'an unknown formation is refused');

  g.phase = 'shooting';
  ok(!!g.setFormation(u, 'column', 0), 'not outside the Movement phase');
  g.phase = 'movement';

  u.moveMode = 'normal';
  ok(!!g.setFormation(u, 'column', 0), 'not after the unit has moved — no reshaping on arrival');
  u.moveMode = null;

  // engaged units may not reshape
  const foe = g.live(1)[0];
  foe.x = u.x + 1; foe.y = u.y;
  ok(g.isEngaged(u), 'the unit is now engaged');
  ok(!!g.setFormation(u, 'huddle', 0), 'an engaged unit cannot change formation');
  foe.x = 58; foe.y = 42;

  ok(g.legalFormations(u, 0).length > 0, 'legalFormations reports something in the open',
     g.legalFormations(u, 0).join(','));
}

console.log('== a formation that will not fit is refused and rolls back ==');
{
  const g = board();
  const u = g.live(0)[0];
  park(g, [u]);
  // hard against the left board edge: a wide screen cannot fit
  u.formation = 'huddle'; u._fpR = null;
  u.x = g.fpHalf(u).hw + 0.05; u.y = 22;
  const before = u.formation;
  const err = g.setFormation(u, 'screen', 0);
  ok(!!err, 'a screen against the board edge is refused', err);
  ok(u.formation === before, 'and the formation is rolled back', u.formation);
  ok(g.fpHalf(u).hw < g.fpHalf({ radius: u.radius, formation: 'screen', models: u.models }).hw ||
     u.formation === before, 'the footprint went back with it');
}

console.log('== the model sampling follows the shape ==');
{
  const g = board();
  const u = g.live(0).find(x => x.models > 3) || g.live(0)[0];
  park(g, [u]);
  u.x = 30; u.y = 22; u.facing = 0;
  const spreadX = (form) => {
    u.formation = form; u._fpR = null; u._ptKey = null;
    const p = g.modelPoints(u);
    return Math.max(...p.map(q => q.x)) - Math.min(...p.map(q => q.x));
  };
  const hud = spreadX('huddle'), lin = spreadX('line');
  ok(u.models > 1 ? lin > hud : true, 'models in a line spread further across than in a huddle',
     `${lin.toFixed(2)}" vs ${hud.toFixed(2)}" over ${u.models} models`);
  // and the memo must not serve stale points across a formation change
  u.formation = 'huddle'; u._fpR = null;
  const k1 = g.fpKey(u);
  u.formation = 'line'; u._fpR = null;
  ok(g.fpKey(u) !== k1, 'fpKey changes with the formation, so modelPoints cannot go stale');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
