
/* 08.03 Battle-shock — the recovery rule, which was never checked against the
 * extracted rules text and turned out to be wrong.
 *
 * "The active player must now make one battle-shock roll for each unit in their
 *  army that fulfils one or both of the following conditions: that unit is
 *  currently battle-shocked; that unit is at, or below, half-strength. If a unit
 *  was battle-shocked at the start of this step and its battle-shock roll during
 *  this step succeeds, it is no longer battle-shocked."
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

const FACS = Object.keys(FACTIONS);
function board() {
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, 4).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                       deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
                       armies: [mk(FACS[0]), mk(FACS[1])] });
  let n0 = 0, n1 = 0;
  g.units.forEach(u => {
    u.deployed = true;
    if (u.owner === 0) { u.x = 6 + (n0++) * 10; u.y = 6; } else { u.x = 6 + (n1++) * 10; u.y = 38; }
  });
  g.activePlayer = 0; g.round = 2;
  return g;
}
/* a unit with no Synapse friend nearby and no Mob Rule, so the roll is the roll */
function plain(g, p) {
  return g.live(p).find(u => !(u.def.abilities || []).some(a => /Synapse|Mob Rule/i.test(a.n)))
      || g.live(p)[0];
}
function isolate(g, keep) {
  g.units.forEach(u => { if (u !== keep) { u.x = 55; u.y = 40; } });
  keep.x = 5; keep.y = 5;
}

console.log('== a unit at full strength and not shocked is not tested ==');
{
  const g = board();
  const u = plain(g, 0);
  isolate(g, u);
  u.battleShocked = false;
  const before = JSON.stringify(g.log.length);
  g.battleShockTests(0);
  ok(u.battleShocked === false, 'it stays unshocked');
  ok(g.log.length === +before, 'and no roll was logged for it', g.log.length - +before);
}

console.log('\n== a SHOCKED unit above half strength must still roll (08.03) ==');
{
  // the bug: this used to clear battle-shock with no roll at all
  let rolled = 0, recovered = 0, stayed = 0;
  for (let i = 0; i < 60; i++) {
    const g = board();
    const u = plain(g, 0);
    isolate(g, u);
    u.battleShocked = true;               // shocked, but at full strength
    const n = g.log.length;
    g.battleShockTests(0);
    if (g.log.length > n) rolled++;
    if (u.battleShocked) stayed++; else recovered++;
  }
  ok(rolled === 60, 'a roll is made every time', rolled + '/60');
  ok(recovered > 0, 'it can recover on a successful roll', recovered + '/60');
  ok(stayed > 0, 'and it can stay shocked on a failed one', stayed + '/60');
  ok(recovered !== 60, 'recovery is NOT automatic — the old bug', `${recovered} auto-recoveries`);
}

console.log('\n== a unit at or below half strength is tested ==');
{
  let shocked = 0, held = 0;
  for (let i = 0; i < 60; i++) {
    const g = board();
    const u = g.live(0).find(x => x.def.models > 1) || g.live(0)[0];
    isolate(g, u);
    // halve it
    Game.ensureGroups(u).forEach(gr => { gr.n = Math.max(1, Math.floor(gr.n / 2)); });
    Game.syncUnit(u);
    u.battleShocked = false;
    g.battleShockTests(0);
    if (u.battleShocked) shocked++; else held++;
  }
  ok(shocked > 0 && held > 0, 'below half strength, it sometimes breaks and sometimes holds',
     `${shocked} shaken, ${held} held`);
}

console.log('\n== a battle-shocked unit has OC 0 (14.02) ==');
{
  const g = board();
  const u = plain(g, 0);
  isolate(g, u);
  const oc = g.unitOC(u);
  ok(oc > 0, 'the unit has objective control to begin with', oc);
  u.battleShocked = true;
  const o = g.objectives[0];
  const before = g.levelOfControl(o)[0];
  u.x = o.x; u.y = o.y;
  ok(g.levelOfControl(o)[0] === before,
     'standing on an objective while shocked contributes nothing', g.levelOfControl(o)[0]);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
