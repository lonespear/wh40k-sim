/* Regression for the attachment cycle in save/undo.
   host.leaders <-> leader.attachedTo is a reference cycle; JSON.stringify threw
   on it, which killed autosave and undo for any army containing a Leader. */
const fs = require('fs'), vm = require('vm');
const base = require('path').join(require('path').resolve(__dirname, '..'), 'js') + '/';
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map });
for (const f of ['data.js', 'engine.js']) vm.runInContext(fs.readFileSync(base + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } = vm.runInContext(
  '({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m + (extra !== undefined ? '  ' + extra : '')); c ? pass++ : fail++; };

// a leader and the unit it leads
FACTIONS['SaveTest'] = [
  { id: 'st_body', name: 'Line Squad', role: 'Battleline', pts: 100, models: 10, base: 32,
    kw: ['INFANTRY', 'LINE SQUAD'], m: 6, t: 4, sv: 3, w: 2, ld: 6, oc: 2,
    weapons: [{ n: 'Bolt rifle', type: 'R', rng: 24, a: 2, sk: 3, s: 4, ap: 1, d: 1, kw: [] },
              { n: 'Combat knife', type: 'M', rng: 0, a: 3, sk: 3, s: 4, ap: 0, d: 1, kw: [] }],
    abilities: [] },
  { id: 'st_lead', name: 'Captain', role: 'Character', pts: 80, models: 1, base: 40,
    kw: ['INFANTRY', 'CHARACTER', 'CAPTAIN'], m: 6, t: 4, sv: 3, w: 5, ld: 6, oc: 1, inv: 4,
    weapons: [{ n: 'Plasma pistol', type: 'R', rng: 12, a: 1, sk: 2, s: 8, ap: 3, d: 2, kw: ['Pistol'] },
              { n: 'Power sword', type: 'M', rng: 0, a: 5, sk: 2, s: 5, ap: 2, d: 2, kw: [] }],
    abilities: [{ n: 'Leader', d: 'This model can be attached to the following units: Line Squad' }] }
];

const army = { name: 'Test', faction: 'SaveTest',
  units: [{ defId: 'st_body', name: 'Line Squad' }, { defId: 'st_lead', name: 'Captain' }] };
const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id,
                     layoutId: TERRAIN_LAYOUTS[0].id, armies: [army, JSON.parse(JSON.stringify(army))] });

const host = g.units.find(u => u.defId === 'st_body' && u.owner === 0);
const lead = g.units.find(u => u.defId === 'st_lead' && u.owner === 0);
ok(!!host.leaders && host.leaders[0] === lead, 'the Captain attached to the Line Squad (19.01)');
ok(lead.attachedTo === host, 'the back-reference exists (this is the cycle)');
ok(host.def.weapons.some(w => /Power sword/.test(w.n)), 'the host carries the leader\'s weapons (19.04)');
ok(host.def.kw.includes('CAPTAIN'), 'the host has the leader\'s keywords (19.03)');
ok(host.groups.some(gr => gr.isChar), 'the leader is a CHARACTER allocation group (05.03)');

console.log('\n-- snapshot / undo --');
let threw = null;
try { g.snapshot(); } catch (e) { threw = e.message; }
ok(!threw, 'snapshot does not throw on the attachment cycle', threw || '');
const beforeVp = g.vp[0];
g.vp[0] = 99;
ok(g.undo(), 'undo restores');
ok(g.vp[0] === beforeVp, 'undo rolled the VP back', g.vp[0]);
ok(g.units.find(u => u.defId === 'st_body' && u.owner === 0).leaders[0].uid === lead.uid,
   'undo kept the attachment linked by uid');

console.log('\n-- serialise / deserialise --');
let json = null; threw = null;
try { json = g.serialise(); } catch (e) { threw = e.message; }
ok(!threw, 'serialise does not throw on the attachment cycle', threw || '');
ok(json && !/"attachedTo":\{/.test(json), 'no nested unit object was written');
ok(json && /leaderUids/.test(json), 'the link was written as uids');

const g2 = Game.deserialise(json);
const host2 = g2.units.find(u => u.defId === 'st_body' && u.owner === 0);
const lead2 = g2.units.find(u => u.defId === 'st_lead' && u.owner === 0);
ok(host2.leaders && host2.leaders[0] === lead2, 'the attachment survived the round-trip');
ok(lead2.attachedTo === host2, 'the back-reference survived');
ok(host2.def.weapons.some(w => /Power sword/.test(w.n)), 'the merged datasheet was rebuilt (19.04)');
ok(host2.def.kw.includes('CAPTAIN'), 'the merged keywords were rebuilt (19.03)');
ok(host2.models === host.models, 'model count matches', `${host2.models} vs ${host.models}`);
ok(g2.units.filter(u => u.merged).length === g.units.filter(u => u.merged).length,
   'the same units are merged out of play');

// saving twice must not double-merge the host's weapons
const g3 = Game.deserialise(g2.serialise());
const host3 = g3.units.find(u => u.defId === 'st_body' && u.owner === 0);
ok(host3.def.weapons.length === host2.def.weapons.length,
   'a second round-trip does not duplicate the leader\'s weapons',
   `${host3.def.weapons.length} vs ${host2.def.weapons.length}`);

/* 12.04 — the Fight phase alternation must survive a save.
   Found by playtesting, not by a suite: serialise() saved `phase` but not
   fightStep/fightTurn/fightPassed, so a battle saved during the Fight phase came
   back with fightStep undefined. fightStepOver() was then false (undefined is
   not 'done') while canFightNow() was false for every unit (owner !== undefined)
   -- nobody could swing and the phase never reported finished. Autosave runs
   constantly, so this was reachable just by playing. */
console.log('== 12.04 fight state survives save/load ==');
{
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id,
                       layoutId: TERRAIN_LAYOUTS[0].id,
                       armies: [JSON.parse(JSON.stringify(army)), JSON.parse(JSON.stringify(army))] });
  let a = 0, b = 0;
  g.units.forEach(u => { u.deployed = true;
    if (u.owner === 0) { u.x = 28; u.y = 10 + (a++) * 7; } else { u.x = 30; u.y = 10 + (b++) * 7; } });
  g.round = 2; g.activePlayer = 0; g.phase = 'charge';
  g.nextPhase();
  ok(g.phase === 'fight', 'reached the Fight phase', g.phase);
  const n0 = g.pendingFighters().length;
  ok(n0 > 0, 'somebody can fight before saving', n0);

  const h = Game.deserialise(g.serialise());
  ok(h.fightStep === g.fightStep, 'fightStep survives', `${h.fightStep} vs ${g.fightStep}`);
  ok(h.fightTurn === g.fightTurn, 'fightTurn survives', `${h.fightTurn} vs ${g.fightTurn}`);
  ok(h.pendingFighters().length === n0, 'the same units can still fight',
     `${h.pendingFighters().length} vs ${n0}`);
  ok(h.fightStepOver() === g.fightStepOver(), 'and the step is not stuck half-over');

  // a save written before this was persisted must still land somewhere legal
  const old = JSON.parse(g.serialise());
  delete old.fightStep; delete old.fightTurn; delete old.fightPassed;
  const legacy = Game.deserialise(JSON.stringify(old));
  ok(legacy.fightStep != null && legacy.fightTurn != null,
     'a legacy save is repaired rather than left undefined',
     `${legacy.fightStep}/${legacy.fightTurn}`);
  ok(legacy.fightStepOver() || legacy.pendingFighters().length > 0,
     'and is either finished or playable, never both-nor');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
