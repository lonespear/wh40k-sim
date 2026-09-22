/* ---- Phase B: C7 terrain model, C1 cover, C2 objectives, H5 hidden ---- */
let fails = 0;
const ok = (c, l, x) => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${x !== undefined ? '  ' + x : ''}`); };

const D = o => Object.assign({ id: 'z', name: 'Z', role: 'Infantry', pts: 0, models: 1, base: 32,
  kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 3, ld: 7, oc: 1, weapons: [], abilities: [] }, o);

function mk(defs, layoutId) {
  FACTIONS.__t = defs;
  const army = { name: 'T', faction: '__t', units: defs.map(d => ({ defId: d.id, name: d.name })) };
  const g = new Game({ size: 2000, rounds: 5, missionId: 'takeandhold', deployId: 'dawn',
                       layoutId: layoutId || 'l1', armies: [army, army] });
  g.units.forEach((u, i) => { u.deployed = true; u.x = 3 + i * 0.5; u.y = 2; });
  return g;
}
const put = (u, x, y) => { u.x = x; u.y = y; };

/* ================= C7 — the two-level model ================= */
console.log('--- C7: terrain areas containing categorised features ---');
{
  const g = mk([D({ id: 'a', name: 'A' })]);
  ok(Array.isArray(g.areas) && g.areas.length > 0, 'game exposes terrain areas', g.areas.length);
  ok(g.areas.every(a => Array.isArray(a.features)), 'every area carries features');
  const cats = new Set(g.features.map(f => f.cat));
  ok(cats.has('dense') && cats.has('light'), 'dense AND light features exist', [...cats].join('/'));
  ok(g.features.every(f => ['dense', 'light', 'exposed'].includes(f.cat)), 'only the three legal categories');
  ok(typeof g.terrain === 'undefined', 'the old flat terrain list is gone');

  // 13.10 obscuring is an AREA property, driven by light OR dense
  const withLight = g.areas.find(a => a.features.some(f => f.cat === 'light') &&
                                      !a.features.some(f => f.cat === 'dense'));
  if (withLight) ok(g.isObscuring(withLight), 'an area with only LIGHT terrain is still obscuring (13.10)');
  const onlyExposed = { features: [{ cat: 'exposed' }] };
  ok(!g.isObscuring(onlyExposed), 'an area with only EXPOSED terrain is not obscuring');
  ok(!g.hasDense(onlyExposed), 'exposed-only area has no dense feature');
}

/* ================= movement (13.06) ================= */
console.log('\n--- 13.06: dense blocks non-infantry, light/exposed block nobody ---');
{
  const g = mk([D({ id: 'inf', name: 'Inf', kw: ['INFANTRY'] }),
                D({ id: 'veh', name: 'Veh', kw: ['VEHICLE'], base: 80 }),
                D({ id: 'mob', name: 'Mob', kw: ['VEHICLE', 'MOBILE'], base: 80 })]);
  const dn = g.features.find(f => f.cat === 'dense');
  const lt = g.features.find(f => f.cat === 'light');
  const ex = g.features.find(f => f.cat === 'exposed' &&
    !g.features.some(o => o.cat === 'dense' && pointInPoly({ x: f.x, y: f.y }, rectPoly(o))));
  const inf = g.units.find(u => u.name === 'Inf' && u.owner === 0);
  const veh = g.units.find(u => u.name === 'Veh' && u.owner === 0);
  const mob = g.units.find(u => u.name === 'Mob' && u.owner === 0);
  g.units.filter(u => u.owner === 1).forEach(u => put(u, 55, 40));

  ok(!/dense/.test(g.canStandAt(inf, dn.x, dn.y) || ''), 'INFANTRY may stand in dense terrain');
  ok(/dense/.test(g.canStandAt(veh, dn.x, dn.y) || ''), 'VEHICLE may NOT stand in dense terrain',
     g.canStandAt(veh, dn.x, dn.y));
  ok(!/dense/.test(g.canStandAt(mob, dn.x, dn.y) || ''), 'a MOBILE vehicle may pass through dense');
  if (lt) ok(!/dense/.test(g.canStandAt(veh, lt.x, lt.y) || ''), 'LIGHT terrain never blocks movement');
  if (ex) ok(!/dense/.test(g.canStandAt(veh, ex.x, ex.y) || ''), 'EXPOSED terrain never blocks movement');
}

/* ================= C1 — cover worsens BS, not the save ================= */
console.log('\n--- C1: cover is -1 BS (13.08) ---');
{
  const g = mk([D({ id: 'a', name: 'A' })]);
  g.areas = []; g._features = null;                       // clean board
  const gun = W('gun', 'R', { rng: 48, a: 12, sk: 3, s: 4, ap: 0, d: 1 });
  const att = { def: D({ models: 1, weapons: [gun] }), name: 'A', owner: 0, models: 1,
                x: 10, y: 10, radius: 1, moveMode: 'stationary', charged: false, def_: null };
  const mkTgt = () => ({ def: D({ t: 4, sv: 3, w: 1e9, models: 1 }), name: 'B', owner: 1,
                         models: 1, wounds: 1e9, dead: false, x: 30, y: 10, radius: 1 });
  g.gap = () => 20; g.hasLos = () => true;

  g.hasCover = () => false;
  let tot = 0; const N = 20000;
  for (let i = 0; i < N; i++) tot += g.resolveAttacks(att, mkTgt(), [gun], false).totalDamage;
  const open = tot / N;
  const expOpen = 12 * (4 / 6) * (1 / 2) * (1 / 3);      // hit 3+, wound 4+, save 3+ -> fail 1/3
  ok(Math.abs(open - expOpen) / expOpen < 0.06, 'no cover: 12 x BS3+ x W4+ x Sv3+',
     `got ${open.toFixed(2)} expect ${expOpen.toFixed(2)}`);

  g.hasCover = () => true;
  tot = 0;
  for (let i = 0; i < N; i++) tot += g.resolveAttacks(att, mkTgt(), [gun], false).totalDamage;
  const cov = tot / N;
  const expCov = 12 * (3 / 6) * (1 / 2) * (1 / 3);        // BS worsened to 4+; save UNCHANGED
  ok(Math.abs(cov - expCov) / expCov < 0.06, 'cover: hit roll worsens to 4+, save unchanged at 3+',
     `got ${cov.toFixed(2)} expect ${expCov.toFixed(2)}`);
  ok(cov < open, 'cover reduces damage');

  // the 10th-edition carve-out is gone: a 3+ save vs AP0 DOES benefit now
  ok(Math.abs(cov / open - (3 / 4)) < 0.05,
     'a Sv3+ target vs AP0 still benefits (the 10e carve-out is gone)', (cov / open).toFixed(3));

  // [IGNORES COVER] restores the open-field result
  const igc = W('igc', 'R', { rng: 48, a: 12, sk: 3, s: 4, ap: 0, d: 1, kw: ['Ignores Cover'] });
  att.def.weapons = [igc];
  tot = 0;
  for (let i = 0; i < N; i++) tot += g.resolveAttacks(att, mkTgt(), [igc], false).totalDamage;
  ok(Math.abs(tot / N - expOpen) / expOpen < 0.06, '[Ignores Cover] cancels the penalty',
     (tot / N).toFixed(2));
}

/* ================= C2 — objectives are terrain areas ================= */
console.log('\n--- C2: objectives are terrain areas (14.01-14.02) ---');
{
  const g = mk([D({ id: 'a', name: 'A', oc: 2, models: 5 })]);
  ok(g.objectives.length === 6, 'six objectives', g.objectives.length);
  ok(g.objectives.every(o => o.area), 'every objective is backed by an area');
  const kinds = g.objectives.map(o => o.kind).sort().join(',');
  ok(kinds === 'centre,centre,home,home,noman,noman', 'typed home/centre/no-man\'s-land', kinds);

  const o = g.objectives[0];
  const a = g.units.find(u => u.owner === 0), b = g.units.find(u => u.owner === 1);
  g.units.forEach(u => put(u, 58, 42));
  put(a, o.area.x, o.area.y);
  g.scoreObjectives();
  ok(o.held === 0, 'a unit standing in the area controls it');

  // outside the area = no control, however close
  put(a, o.area.x + o.area.w / 2 + a.radius + 2, o.area.y);
  g.scoreObjectives();
  ok(o.held === null, 'just outside the area controls nothing (no 3" bubble any more)');

  // higher OC total wins
  put(a, o.area.x, o.area.y); put(b, o.area.x + 0.4, o.area.y);
  const loc = g.levelOfControl(o);
  ok(loc[0] === 10 && loc[1] === 10, 'level of control totals OC x models', JSON.stringify(loc));
  g.scoreObjectives();
  ok(o.held === null, 'equal level of control leaves it uncontrolled');
  // models are derived from allocation groups (05.03) — set the group, not the field
  a.groups[0].n = 5; b.groups[0].n = 2; Game.syncUnit(a); Game.syncUnit(b);
  g.scoreObjectives();
  ok(o.held === 0, 'the higher total controls it');

  // battle-shocked models contribute nothing
  a.battleShocked = true;
  g.scoreObjectives();
  ok(o.held === 1, 'battle-shocked models have OC 0');
  a.battleShocked = false;
}

/* ================= H5 — Hidden ================= */
console.log('\n--- H5: Hidden (13.09) ---');
{
  const g = mk([D({ id: 'i', name: 'Inf', kw: ['INFANTRY'] }),
                D({ id: 'v', name: 'Veh', kw: ['VEHICLE'], base: 80 })]);
  const denseArea = g.areas.find(a => g.hasDense(a) && a.w > 6 && a.h > 5);
  const inf = g.units.find(u => u.name === 'Inf' && u.owner === 0);
  const veh = g.units.find(u => u.name === 'Veh' && u.owner === 0);
  const foe = g.units.find(u => u.name === 'Inf' && u.owner === 1);
  g.units.forEach(u => put(u, 58, 42));
  put(inf, denseArea.x, denseArea.y);

  ok(g.isHidden(inf), 'INFANTRY wholly inside an area with a dense feature is hidden');
  put(veh, denseArea.x, denseArea.y);
  ok(!g.isHidden(veh), 'a VEHICLE cannot hide');
  inf.shot = true;
  ok(!g.isHidden(inf), 'shooting this turn breaks hiding');
  /* 13.09's window is "this turn or the previous TURN", and a turn is either
     player's. The flags this used to set were cleared at the start of the unit's
     OWN turn, so the memory ran a full battle round too long: a unit that fired
     in its turn 1 was still denied Hidden throughout its turn 2, when the
     previous turn was its opponent's and it had not fired in it. */
  g.turnNo = 6;
  inf.shot = false; inf.shotTurn = 5;
  ok(!g.isHidden(inf), 'shooting on the PREVIOUS turn still breaks hiding (13.09)');
  inf.shotTurn = 4;
  ok(g.isHidden(inf), 'and the turn after that it is hidden again — the window is two turns');
  inf.shotLastTurn = false;
  ok(g.isHidden(inf), 'hiding returns once two turns have passed');

  // detection range
  put(veh, 58, 42);
  const dir = { x: 1, y: 0 };
  put(foe, denseArea.x + 10, denseArea.y);
  ok(g.gap(foe, inf) <= Game.DETECTION_RANGE, 'foe within detection range', g.gap(foe, inf).toFixed(1));
  ok(g.hasLos(foe, inf), 'hidden unit IS visible inside 15"');
  put(foe, denseArea.x + 26, denseArea.y);
  ok(g.gap(foe, inf) > Game.DETECTION_RANGE, 'foe beyond detection range', g.gap(foe, inf).toFixed(1));
  ok(!g.hasLos(foe, inf), 'hidden unit is NOT visible beyond 15" (13.09)');
}

/* ================= 13.10 obscuring exempts occupied areas ================= */
console.log('\n--- 13.10: obscuring areas exempt models standing in them ---');
{
  const g = mk([D({ id: 'a', name: 'A' })]);
  // a PURE-LIGHT obscuring area: no dense feature, so Solid (13.11) cannot interfere
  const area = g.areas.find(a => g.isObscuring(a) && !g.hasDense(a) && a.w > 6);
  const a = g.units.find(u => u.owner === 0), b = g.units.find(u => u.owner === 1);
  g.units.forEach(u => put(u, 58, 42));
  a.shot = b.shot = true;                       // suppress Hidden so we isolate obscuring
  // sight line runs horizontally so both points stay on the board
  const side = area.x > 30 ? -1 : 1;
  put(a, area.x, area.y);
  put(b, area.x + side * (area.w / 2 + 12), area.y);
  ok(g.hasLos(a, b), 'a model INSIDE the obscuring area can see out of it');
  put(a, area.x - side * (area.w / 2 + 12), area.y);
  ok(!g.hasLos(a, b), 'two models on opposite sides cannot see through it');

  // and the consequence of Solid (13.11): a dense wall blocks even a model
  // standing inside the same area, unless it is inside the wall itself
  const denseArea = g.areas.find(x => g.hasDense(x) && x.w > 6);
  const wall = denseArea.features.find(f => f.cat === 'dense');
  put(a, denseArea.x, denseArea.y);
  put(b, wall.x + (wall.x - denseArea.x) * 4 || denseArea.x, wall.y + (wall.y - denseArea.y) * 4);
  ok(!g.hasLos(a, b), 'Solid: a dense wall blocks sight even from inside the same area (13.11)');
}

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall Phase B checks passed');
