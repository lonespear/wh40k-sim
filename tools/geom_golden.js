#!/usr/bin/env node
/*
 * A golden record of every geometric answer the engine gives.
 *
 *   node tools/geom_golden.js > /tmp/before.json     # before a change
 *   node tools/geom_golden.js > /tmp/after.json      # after it
 *   node tools/geom_golden.js --diff /tmp/before.json /tmp/after.json
 *
 * This exists for F1, the oriented-footprint change. GLIDEPATH §2's success
 * criterion for it is "the soaks produce results statistically indistinguishable
 * from today" -- which is not good enough on its own, because a small systematic
 * geometry error hides comfortably under dice noise across 40 games. A refactor
 * that is *meant* to preserve behaviour should be provable to the last bit, and
 * only the step that deliberately changes the shape should need statistics.
 *
 * So: fixed board, fixed unit set, fixed sample positions, no RNG anywhere. It
 * asks every geometry accessor the same questions in the same order and prints
 * the answers. F1a (introduce the accessor layer, keep circle semantics) must
 * produce a byte-identical file. F1b (make the footprint a rectangle) is
 * expected to differ, and then the diff itself becomes the review artifact --
 * you can see exactly which predicates moved and by how much.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(path.dirname(path.resolve(__filename)));

/* ---- diff mode ---------------------------------------------------------- */
if (process.argv[2] === '--diff') {
  const a = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const b = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  let same = 0;
  const moved = [];
  for (const k of keys) {
    const x = JSON.stringify(a[k]), y = JSON.stringify(b[k]);
    if (x === y) { same++; continue; }
    // numeric arrays: report the largest absolute movement
    let worst = null;
    if (Array.isArray(a[k]) && Array.isArray(b[k]) && a[k].length === b[k].length) {
      worst = 0;
      for (let i = 0; i < a[k].length; i++) {
        const p = a[k][i], q = b[k][i];
        if (typeof p === 'number' && typeof q === 'number') worst = Math.max(worst, Math.abs(p - q));
        else if (p !== q) worst = Math.max(worst, Infinity);
      }
    }
    moved.push({ probe: k, worst });
  }
  console.log(`${same}/${keys.length} probes identical`);
  if (!moved.length) { console.log('IDENTICAL — this change is a provable no-op.'); process.exit(0); }
  console.log(`${moved.length} probes moved:`);
  for (const m of moved.slice(0, 40))
    console.log(`  ${m.probe.padEnd(34)} ${m.worst === null ? '(shape changed)'
                 : m.worst === Infinity ? '(boolean/string flipped)' : 'max Δ ' + m.worst.toFixed(6) + '"'}`);
  if (moved.length > 40) console.log(`  ... and ${moved.length - 40} more`);
  process.exit(1);
}

/* ---- capture mode ------------------------------------------------------- */
// see tools/engine_ctx.js: a hand-built context has no published layout cards
const ctx = require('./engine_ctx.js').engineContext(['data.js', 'engine.js']);
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

const FACS = Object.keys(FACTIONS).sort();
const out = {};
const put = (k, v) => { out[k] = v; };
const r6 = n => (typeof n === 'number' && isFinite(n)) ? +n.toFixed(6) : n;

// a deterministic board: fixed mission, deployment, layout, armies
const mk = f => ({ name: f, faction: f,
                   units: FACTIONS[f].slice(0, 6).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                     deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[2].id,
                     armies: [mk(FACS[0]), mk(FACS[1])] });

// place every unit on a fixed lattice — no RNG
const units = g.units.filter(u => !u.merged);
units.forEach((u, i) => {
  u.deployed = true;
  u.x = 6 + (i % 6) * 8.5;
  u.y = u.owner === 0 ? 7 + Math.floor(i / 6) * 5 : g.h - 7 - Math.floor(i / 6) * 5;
});
g.activePlayer = 0; g.round = 2; g.phase = 'movement';

put('board', [r6(g.w), r6(g.h), units.length]);
put('radius', units.map(u => r6(u.radius)));
put('baseRadius', units.map(u => r6(g.baseRadius(u))));

/* a fixed grid of probe points covering the board */
const PTS = [];
for (let x = 2; x <= g.w - 2; x += 5.5) for (let y = 2; y <= g.h - 2; y += 4.5) PTS.push({ x, y });
put('probePoints', PTS.length);

/* --- unit-to-unit --- */
const pairs = [];
for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) pairs.push([i, j]);
put('gap', pairs.map(([i, j]) => r6(g.gap(units[i], units[j]))));
put('isEngaged', units.map(u => !!g.isEngaged(u)));
put('engagedWith', units.map(u => g.engagedWith(u).length));

/* --- unit-to-point --- */
put('gapToPoint', units.slice(0, 6).flatMap(u => PTS.map(p => r6(g.gapToPoint(u, p)))));

/* --- unit-vs-area polygons --- */
put('overlapsArea', units.slice(0, 6).flatMap(u => g.areas.map(a => !!g.overlapsArea(u, a))));
put('whollyInArea', units.slice(0, 6).flatMap(u => g.areas.map(a => !!g.whollyInArea(u, a))));
put('areasContaining', units.map(u => g.areasContaining(u, false).length));

/* --- board legality over the whole grid --- */
put('canStandAt', units.slice(0, 4).flatMap(u => PTS.map(p => String(g.canStandAt(u, p.x, p.y) || 'ok'))));

/* --- zones --- */
put('inZone', PTS.map(p => [g.inZone(p.x, p.y, 0), g.inZone(p.x, p.y, 1)]));
put('whollyInZone', units.map(u => [!!g.whollyInZone(u, 0), !!g.whollyInZone(u, 1)]));

/* --- line of sight and cover --- */
const los = [], cov = [];
for (const a of units.slice(0, 5)) for (const b of units) {
  if (a === b || a.owner === b.owner) continue;
  los.push(!!g.hasLos(a, b));
  cov.push(!!g.hasCover(a, b));
}
put('hasLos', los);
put('hasCover', cov);
put('hasCoverFast', (() => { const o = []; for (const a of units.slice(0, 5)) for (const b of units) {
  if (a === b || a.owner === b.owner) continue; o.push(!!g.hasCoverFast(a, b)); } return o; })());

/* --- model sampling, coherency, objective control --- */
put('modelPoints', units.slice(0, 8).map(u => g.modelPoints(u).map(p => [r6(p.x), r6(p.y)])));
put('coherencyOf', units.map(u => { const c = g.coherencyOf(u); return [r6(c.nearest), r6(c.spread)]; }));
put('levelOfControl', g.objectives.map(o => { const l = g.levelOfControl(o); return [l[0], l[1]]; }));
put('ocInArea', g.objectives.map(o => units.slice(0, 6).map(u => r6(g.ocInArea(u, o.area)))));

/* --- reserves / infiltrate / scout legality over the grid --- */
const u0 = units.find(u => u.owner === 0);
put('ingressLegal', PTS.map(p => String(g.ingressLegal(u0, p.x, p.y) || 'ok')));
put('infiltrateLegal', PTS.map(p => String(g.infiltrateLegal(u0, p.x, p.y) || 'ok')));
put('gapToArea', units.slice(0, 6).flatMap(u => g.areas.map(a => r6(g.gapToArea(u, a)))));

console.log(JSON.stringify(out));
