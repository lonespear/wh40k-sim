/* The CALLERS of the reserve and infiltrate rules, not the rules themselves.
 *
 *   24.20        INFILTRATORS deploy outside the zone
 *   20.01-20.04  the AI chooses reserves, and brings them on
 *
 * tests/reserverun.js already proves the engine implements 20.01-20.04 and
 * 24.09 correctly. It passed for a long time while all of it was dead code:
 * Game.setReserve had no caller outside that suite and Game.canInfiltrate had
 * no caller at all, so 121 of 460 units in real armies could Deep Strike and
 * none ever did. This suite exists so that cannot happen again — it asserts the
 * behaviour is REACHED in a real game, which is a different claim from the rule
 * being implemented. See docs/GLIDEPATH.md §3E.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error,
                               isNaN, Set, Map });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const FACS = Object.keys(FACTIONS);
const giveAbility = (u, n, d) =>
  { u.def = Object.assign({}, u.def, { abilities: (u.def.abilities || []).concat([{ n, d: d || '' }]) }); };

function fresh(nUnits = 4, seed = 0) {
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, nUnits).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  return new Game({ size: 2000, rounds: 5,
                    missionId: MISSIONS[seed % MISSIONS.length].id,
                    deployId: DEPLOYMENTS[seed % DEPLOYMENTS.length].id,
                    layoutId: TERRAIN_LAYOUTS[seed % TERRAIN_LAYOUTS.length].id,
                    armies: [mk(FACS[0]), mk(FACS[1])] });
}

console.log('== 24.20 INFILTRATORS: the engine allows it ==');
{
  const g = fresh();
  const u = g.units.find(x => x.owner === 0 && !x.merged);
  // a spot outside our own zone, near the middle of the board
  const mid = { x: g.w / 2, y: g.h / 2 };
  ok(!g.inZone(mid.x, mid.y, 0), 'board centre is outside player 0 deployment zone');
  ok(!!g.deployUnit(u, mid.x, mid.y), 'without the ability, deploying there is refused');

  giveAbility(u, 'Infiltrators');
  ok(g.canInfiltrate(u), 'the ability is now read off the datasheet');
  const err = g.infiltrateLegal(u, mid.x, mid.y);
  ok(!err, 'infiltrateLegal accepts the board centre', err);
  ok(!g.deployUnit(u, mid.x, mid.y), 'and the unit deploys there');
  ok(!g.inZone(u.x, u.y, 0), 'the unit really is outside its own zone');
}

console.log('== 24.20 the 8" restrictions actually bind ==');
{
  const g = fresh();
  const u = g.units.find(x => x.owner === 0 && !x.merged);
  giveAbility(u, 'Infiltrators');

  // inside the enemy zone measures 0" from it, so it must be refused
  const foe = g.zones[1];
  const fx = foe.reduce((s, q) => s + q.x, 0) / foe.length;
  const fy = foe.reduce((s, q) => s + q.y, 0) / foe.length;
  ok(g.inZone(fx, fy, 1), 'the sampled point is inside the enemy zone');
  ok(/opponent's deployment zone/.test(g.infiltrateLegal(u, fx, fy) || ''),
     'setting up inside the enemy zone is refused', g.infiltrateLegal(u, fx, fy));

  // and within 8" of an enemy unit
  const e = g.units.find(x => x.owner === 1 && !x.merged);
  e.deployed = true; e.x = g.w / 2; e.y = g.h / 2;
  const err = g.infiltrateLegal(u, g.w / 2 + 2, g.h / 2);
  ok(/every enemy unit/.test(err || ''), 'setting up 2" from an enemy unit is refused', err);
  ok(Game.INFILTRATE_SAFE === 8, '24.20 is 8" in 11th edition, not 9"', Game.INFILTRATE_SAFE);
}

console.log('== 20.01 the AI chooses reserves ==');
{
  // give every unit on both sides Deep Strike so the chooser has candidates
  const g = fresh(6);
  g.phase = 'deploy';
  g.units.forEach(u => giveAbility(u, 'Deep Strike'));
  const spent = AI.chooseReserves(g, 0);
  const held = g.units.filter(u => u.owner === 0 && u.inReserve);
  ok(held.length > 0, 'the AI put something in reserve', held.length + ' units');
  ok(spent <= g.reserveCap(), 'inside the 20.01 half-army cap', `${spent} <= ${g.reserveCap()}`);
  ok(spent <= (g.pointsLimit || 2000) * AI.CFG.reserveShare + 1,
     'and inside the AI its own share', `${spent} <= ${(g.pointsLimit || 2000) * AI.CFG.reserveShare}`);
  ok(g.units.filter(u => u.owner === 1 && u.inReserve).length === 0,
     'chooseReserves(0) does not touch player 1');
}

console.log('== reserveShare = 0 turns reserves off (the sweep control) ==');
{
  const g = fresh(6);
  g.phase = 'deploy';
  g.units.forEach(u => giveAbility(u, 'Deep Strike'));
  const was = AI.CFG.reserveShare;
  AI.CFG.reserveShare = 0;
  const spent = AI.chooseReserves(g, 0);
  AI.CFG.reserveShare = was;
  ok(spent === 0, 'nothing reserved at share 0', spent);
  ok(g.units.every(u => !u.inReserve), 'and nothing holds inReserve');
  ok(AI.CFG.reserveShare === was, 'the setting was restored', AI.CFG.reserveShare);
}

console.log('== a unit without Deep Strike is not reserved ==');
{
  const g = fresh(6);
  g.phase = 'deploy';
  // no Deep Strike anywhere: reserving would strand the unit at a board edge
  const spent = AI.chooseReserves(g, 0);
  ok(spent === 0, 'nothing reserved without Deep Strike', spent);
  ok(g.units.every(u => !u.inReserve), 'and nothing is holding inReserve');
}

console.log('== 20.03/20.04 reserves reach the board in a real game ==');
{
  let reserved = 0, arrived = 0, culled = 0, games = 0, stuck = 0;
  for (let s = 0; s < 6; s++) {
    const g = fresh(6, s);
    g.units.forEach(u => giveAbility(u, 'Deep Strike'));
    const realIngress = g.ingress.bind(g);
    g.ingress = (u, x, y) => { const e = realIngress(u, x, y); if (!e) arrived++; return e; };
    const realCull = g.cullReserves.bind(g);
    g.cullReserves = () => { culled += g.units.filter(u => u.inReserve && !u.dead).length; return realCull(); };
    AI.deployAll(g);
    reserved += g.units.filter(u => u.inReserve).length;
    try { AI.playGame(g, { sides: [0, 1] }); games++; } catch (e) { console.log('  threw: ' + e.message); }
    stuck += g.units.filter(u => u.inReserve && !u.dead).length;
  }
  ok(games === 6, 'six games played out', games);
  ok(reserved > 0, 'the AI reserved units across those games', reserved);
  ok(arrived > 0, 'and they arrived by ingress', arrived);
  // 20.04 destroys anything still in reserve at the end of round 3 — losing a
  // unit that way is strictly worse than arriving somewhere mediocre.
  ok(culled === 0, 'nothing was culled for never arriving', culled);
  /* The invariant that actually matters: reserving a unit must not be a way to
     lose it. Every point put into reserve either reaches the board or is culled,
     and since culled is 0 above, all of it must have arrived. */
  ok(stuck === 0, 'no unit is left sitting in reserve when the game ends', stuck);
}

console.log('== reserves are only held for the sides the AI will play ==');
{
  /* The bug this pins: deployAll places BOTH armies even when the AI goes on to
     play only one (tests/airun.js does exactly that, leaving the other side to
     randomPolicy, which has no ingress). Holding units back for a player who
     will never bring them on means 20.04 destroys them at the end of round 3.
     Measured before the fix: 13 of 48 reserved units silently deleted, all on
     the side the AI was being scored against. */
  const g = fresh(6);
  g.units.forEach(u => giveAbility(u, 'Deep Strike'));
  AI.deployAll(g, [0]);
  ok(g.units.filter(u => u.owner === 0 && u.inReserve).length > 0,
     'the played side does reserve');
  ok(g.units.filter(u => u.owner === 1 && u.inReserve).length === 0,
     'the unplayed side reserves nothing',
     g.units.filter(u => u.owner === 1 && u.inReserve).length);

  // and end to end: nothing of the unplayed side's is culled unarrived
  let culled = 0;
  for (let s = 0; s < 5; s++) {
    const h = fresh(6, s);
    h.units.forEach(u => giveAbility(u, 'Deep Strike'));
    const rc = h.cullReserves.bind(h);
    h.cullReserves = () => { culled += h.units.filter(u => u.inReserve && !u.dead).length; return rc(); };
    AI.deployAll(h, [0]);
    AI.playGame(h, { sides: [0], other: () => {} });
  }
  ok(culled === 0, 'no unit is culled unarrived in a mixed-policy game', culled);
}

console.log('== deployment is not loosened for everyone else ==');
{
  // the regression that would matter most: infiltrate legality leaking into the
  // ordinary path, letting any unit set up wherever it likes
  /* Checked over many deployments, because a single one rarely exercises the
     path. NOTE deployAll ends by calling beginBattle, which runs 24.32 scout
     moves — a scouted unit is legitimately outside its zone by then, and so is
     the give-up fallback in deployAll, which parks a unit it could not place.
     Neither is the leak being tested for. */
  let outside = 0, checked = 0;
  for (let s = 0; s < 25; s++) {
    const g = fresh(6, s);
    AI.deployAll(g);
    for (const u of g.units) {
      if (u.merged || u.inReserve || !u.deployed) continue;
      if (u.scouted || g.canInfiltrate(u)) continue;
      const parked = Math.abs(u.x - g.w / 2) < 1e-6 &&
                     (Math.abs(u.y - 3) < 1e-6 || Math.abs(u.y - (g.h - 3)) < 1e-6);
      if (parked) continue;
      checked++;
      if (!g.inZone(u.x, u.y, u.owner)) outside++;
    }
  }
  ok(checked > 100, 'enough units checked for the assertion to mean something', checked);
  ok(outside === 0, 'no ordinary unit deployed outside its zone', outside);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
