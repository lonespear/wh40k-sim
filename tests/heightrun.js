/* =====================================================================
   heightrun.js — 13.06 vertical movement, and the rules that read a height.
   ---------------------------------------------------------------------
   Height was the last open engine item, and the reason it mattered is not
   the 3D view that prompted it: four rules carry a vertical term and the
   engine had no z at all, so each was answering the flat question.

       03.04 engagement    2" horizontally AND 5" vertically
       03.03 coherency     2"h/5"v and 9"h/5"v
       A.13  objectives    3" horizontally, 5" vertically
       22.05 plunging fire the attacker on a section 3" or more in height

   The numbers are sourced; which piece is how tall is not, and that
   convention is recorded in docs/GLIDEPATH.md's invented ledger.
   ===================================================================== */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map });
for (const f of ['data.js', 'engine.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

/* the engine's pointInPoly is module-local, so the tests carry their own */
const pointInPolyJS = (pt, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) &&
        pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++;
  console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

function board() {
  const facs = Object.keys(FACTIONS);
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, 3).map((d, i) => ({ defId: d.id, name: d.name + i })) });
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                       deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[2].id,
                       armies: [mk(facs[0]), mk(facs[1])] });
  g.units.forEach((u, i) => { u.deployed = true; u.z = 0; u.moveMode = null;
                              u.x = 50; u.y = 2 + i * 3; });
  g.phase = 'movement'; g.activePlayer = 0; g.round = 2;
  return g;
}
/* A ruin big enough to carry a firing deck, injected rather than hunted for.
   The built-in layouts are made of thin wall segments that enclose very little,
   so `find an area with a dense feature` gives one with no upper storey -- which
   is correct behaviour and a useless fixture. This builds the condition: two
   wall legs, 12" and 9", enclosing about 54 square inches. */
function addRuin(g, cx, cy) {
  const a = { x: cx, y: cy, w: 0, h: 0, poly: null,
              features: [ { x: cx + 6, y: cy + 0.2, w: 12, h: 0.4, cat: 'dense' },
                          { x: cx + 0.2, y: cy + 4.5, w: 0.4, h: 9, cat: 'dense' } ] };
  g.areas.push(a);
  g._features = null;          // the feature list is cached off the areas
  return a;
}
const ruinOf = g => g.areas.find(a => g.decksOf(a).length);

console.log('== how tall a piece is: the wall, and the floor it carries ==');
{
  /* A wall and a floor are different numbers. A ruin is 5-6" walls with the
     upper deck at 3"; one number for both either makes ruins too short to
     obscure or stands models on top of a wall. */
  ok(Game.featureHeight({ cat: 'dense' }) === 5, 'a dense wall stands 5"');
  ok(Game.featureDeck({ cat: 'dense' }) === 3, 'and carries its floor at 3" (13.11)');
  ok(Game.featureHeight({ cat: 'light' }) === 2,
     'a barricade is 2" — 13.06\'s "2 inches or less", so anyone crosses it');
  ok(Game.featureDeck({ cat: 'light' }) === 0, 'and is not something to stand on');
  ok(Game.featureHeight({ cat: 'exposed' }) === 0, 'exposed terrain has no height');
  ok(Game.featureHeight({ cat: 'dense', height: 9 }) === 9, 'a stated height wins');
  ok(Game.featureDeck({ cat: 'dense', height: 1.5 }) === 1.5,
     'and a deck never sits above its own wall', Game.featureDeck({ cat: 'dense', height: 1.5 }));
}

console.log('\n== the deck belongs to the ruin, not to a wall panel ==');
{
  /* A dense FEATURE is one wall -- 0.4" x 4.9" is typical -- so asking each
     feature for a standing surface balances models along a wall instead of on
     the floor it encloses. The AREA is the ruin; its features are its walls. */
  const g = board();
  const ruin = addRuin(g, 20, 20);
  ok(!!ruin, 'a ruin whose walls enclose a floor');
  ok(g.decksOf(ruin).length === 1, 'carries exactly one firing deck', g.decksOf(ruin).length);
  ok(g.deckAt(ruin.x + 3, ruin.y + 2) === 3, 'at 3 inches', g.deckAt(ruin.x + 3, ruin.y + 2));
  ok(g.deckAt(0.5, 0.5) === 0, 'open ground has none');

  const wall = (ruin.features || []).find(f => f.cat === 'dense');
  ok(!!wall && wall.w * wall.h < 12,
     'and the wall itself is a thin panel, not a floor',
     wall && `${wall.w}" x ${wall.h}"`);
}

console.log('\n== a deck per wall GROUP, shaped by the walls not the plate ==');
{
  /* A large footprint typically carries TWO separate L-shaped wall groups and
     each has its own firing deck. Hulling every wall on a plate together merged
     them into one deck spanning ground the ruin does not cover, so walls are
     clustered first: the legs of an L touch, separate groups do not.

     A group's deck is its own wall outline closed by a straight line between the
     free ends. Four earlier cuts took the shape from the FOOTPRINT instead --
     outline, hull, largest triangle, bowed triangle -- and every one of them was
     answering the wrong question. */
  const g = board();
  const wall = (x, y, w, h) => ({ x, y, w, h, cat: 'dense' });
  const mkArea = features => ({ x: 0, y: 0, w: 0, h: 0, poly: null, features });
  const area = pts => { let a = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length];
      a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; };

  const one = mkArea([ wall(6, 0.2, 12, 0.4), wall(0.2, 4.5, 0.4, 9) ]);
  const d1 = g.decksOf(one);
  ok(d1.length === 1, 'two touching walls make one firing deck', d1.length);
  ok(d1.length && Math.abs(area(d1[0]) - 54) < 12,
     'shaped by what those walls enclose, not by the plate',
     d1.length && area(d1[0]).toFixed(0) + ' sq in');
  ok(d1.length && pointInPolyJS({ x: 4, y: 3 }, d1[0]), 'inside the walls is deck');
  ok(d1.length && !pointInPolyJS({ x: 9, y: 6 }, d1[0]),
     'and beyond the straight hypotenuse is not');

  /* TWO L-groups on one plate, standing well apart: two decks, and neither
     covers the open ground between them. */
  const two = mkArea([ wall(6, 0.2, 12, 0.4), wall(0.2, 4.5, 0.4, 9),
                       wall(36, 0.2, 12, 0.4), wall(30.2, 4.5, 0.4, 9) ]);
  const d2 = g.decksOf(two);
  ok(d2.length === 2, 'two separate wall groups carry TWO decks', d2.length);
  ok(!d2.some(d => pointInPolyJS({ x: 22, y: 3 }, d)),
     'and neither spans the gap between them');

  ok(g.decksOf(mkArea([ wall(5, 1.25, 10, 0.4) ])).length === 0,
     'a single wall encloses nothing, so carries no deck');

  const withPlate = { x: 0, y: 0, w: 0, h: 0, features: one.features,
                      poly: [{x:-9,y:-9},{x:30,y:-9},{x:30,y:30},{x:-9,y:30}] };
  const d3 = g.decksOf(withPlate);
  ok(d3.length === 1 && d1.length && Math.abs(area(d3[0]) - area(d1[0])) < 0.01,
     'and a much larger plate under the same walls changes nothing',
     d3.length && `${area(d3[0]).toFixed(0)} vs ${area(d1[0]).toFixed(0)} sq in`);
}

console.log('\n== 13.06 climbing: who may, and what it costs ==');
{
  const g = board();
  const ruin = addRuin(g, 20, 20);
  const inf = g.live(0).find(u => g.canClimb(u));
  ok(!!inf, 'an INFANTRY unit can climb (13.06)', inf && inf.def.kw.join(','));
  ok(!g.canClimb({ def: { kw: ['VEHICLE'] } }), 'a VEHICLE cannot end a move on top');
  ok(!g.canClimb({ def: { kw: ['MONSTER'] } }), 'nor a MONSTER');

  inf.x = ruin.x + 3; inf.y = ruin.y + 2; inf.z = 0; inf.moveMode = null;
  const before = inf.def.m;
  const err = g.tryMove(inf, inf.x, inf.y, 'normal', { climb: true });
  ok(err === null, 'it climbs onto the deck', err);
  ok(inf.z === 3, 'and is now 3" up', inf.z);
  /* 13.06: "add the distance moved vertically up ... to any other distance that
     model has moved". The climb happens in place, so the whole cost is height. */
  ok(Math.abs(inf.movedDist - 3) < 0.01, 'the 3" climb is charged against the move',
     `${inf.movedDist}" of ${before}"`);

  // and a non-climber is refused for the right reason
  const g2 = board();
  const r2 = addRuin(g2, 20, 20);
  const veh = g2.live(0)[0];
  veh.def = Object.assign({}, veh.def, { kw: ['VEHICLE'] });
  veh.x = r2.x + 3; veh.y = r2.y + 2; veh.z = 0; veh.moveMode = null;
  const e2 = g2.tryMove(veh, veh.x, veh.y, 'normal', { climb: true });
  ok(typeof e2 === 'string' && /INFANTRY|climb/i.test(e2),
     'a VEHICLE is refused the deck (13.06)', e2);

  // climbing down returns it to the ground
  const g3 = board();
  const r3 = addRuin(g3, 20, 20);
  const d = g3.live(0).find(u => g3.canClimb(u));
  d.x = r3.x + 3; d.y = r3.y + 2; d.z = 3; d.moveMode = null;
  ok(g3.tryMove(d, d.x, d.y, 'normal', { climb: false }) === null, 'it climbs down');
  ok(d.z === 0, 'and is back on the ground', d.z);
  ok(Math.abs(d.movedDist - 3) < 0.01, 'the descent is charged too (13.06)', d.movedDist);
}

console.log('\n== coming down costs the same as going up (13.06) ==');
{
  /* "Add the distance moved vertically up, AND the distance moved vertically
     down." A unit standing on a 3" deck therefore reaches 3" less far across the
     board, and every generator that offers destinations has to know it. The RL
     mask leaked the moment decks existed — "too far, 9.0 of 6 (including 3.0
     climbed)" — because it still offered the full horizontal distance, and
     AI.candidates had the same blind spot: every full-length candidate from a
     deck was refused and the unit silently stood still. */
  const g = board();
  const ruin = addRuin(g, 20, 20);
  const u = g.live(0).find(x => g.canClimb(x));
  u.x = ruin.x + 3; u.y = ruin.y + 2; u.z = 3; u.moveMode = null;
  const m = u.def.m;

  const far = g.tryMove(u, u.x + m, u.y, 'normal');
  ok(typeof far === 'string' && /too far/.test(far),
     'a full-length move off a deck is refused — the descent is part of it', far);

  u.moveMode = null;
  const near = g.tryMove(u, u.x + (m - 3), u.y, 'normal');
  ok(near === null, 'shortened by exactly the height, it is legal', near);
  ok(u.z === 0, 'and the unit is on the ground again', u.z);
  ok(Math.abs(u.movedDist - m) < 0.01,
     'having spent the whole allowance: horizontal plus the climb down',
     `${u.movedDist.toFixed(1)}" of ${m}"`);
}

console.log('\n== 03.04 engagement is 2" horizontally AND 5" vertically ==');
{
  const g = board();
  const [a, b] = [g.live(0)[0], g.live(1)[0]];
  a.x = 20; a.y = 20; a.z = 0;
  b.x = 20.6; b.y = 20; b.z = 0;
  ok(g.isEngaged(a), 'touching on the same level is engagement');
  b.z = 3;
  ok(g.isEngaged(a), 'a model on a 3" deck is still within 5" vertically', 'z=3');
  b.z = 6;
  ok(!g.isEngaged(a), 'but 6" up is out of engagement entirely (03.04)', 'z=6');
  ok(g.gapV(a, b) === 6, 'gapV reports the vertical distance', g.gapV(a, b));
}

console.log('\n== 22.05 plunging fire, the clause that needed a height ==');
{
  /* Only the TOWERING half was implementable before: the other asks whether the
     attacker stands on a section 3" or more in height, and nothing had one. */
  const shoot = (attZ, tgtZ) => {
    const g = board();
    const att = g.live(0)[0], tgt = g.live(1)[0];
    g.hasLos = () => true; g.hasCover = () => false;
    const w = { n: 'Gun', type: 'R', rng: 48, a: '1', sk: 3, s: 4, ap: 0, d: '1', kw: [] };
    att.def = Object.assign({}, att.def, { weapons: [w], kw: ['INFANTRY'] });
    att.x = 20; att.y = 20; att.z = attZ;
    tgt.x = 26; tgt.y = 20; tgt.z = tgtZ;
    g.phase = 'shooting';
    const rep = g.resolveAttacks(att, tgt, [w], false);
    return (rep.blocks[0].note || []).join(' | ');
  };
  ok(/plunging fire/.test(shoot(3, 0)),
     'firing down from a 3" deck at a ground target is plunging fire', shoot(3, 0));
  ok(!/plunging fire/.test(shoot(0, 0)),
     'and from ground level it is not', shoot(0, 0) || '(no notes)');
  ok(!/plunging fire/.test(shoot(3, 3)),
     'nor against a target that is up there too — 22.05 wants models at ground level',
     shoot(3, 3) || '(no notes)');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
