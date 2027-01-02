/* H6 and H7: the two valuation switches added on 2027-01-01, both default OFF.
 *
 *   H6 standoff  a charge is declared after a move, so the distance that matters to a unit
 *                deciding where to stand is the gap LESS the charger's Move.
 *   H7 modelCap  05.04 loses the damage one model cannot absorb, so the damage estimate must too.
 *
 * What is tested here is the arithmetic and the switches. Whether either makes the AI WIN more
 * is not a unit test's question -- that is tools/duel.js, and docs/GLIDEPATH.md records what the
 * paired runs said.
 */
const fs = require('fs'), vm = require('vm');
const SEED = require('./_seed.js');
const ROOT = require('path').resolve(__dirname, '..');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };
const near = (a, b) => Math.abs(a - b) < 1e-9;

console.log('== both switches exist and are off ==');
ok(AI.CFG.standoff === false && AI.CFG.modelCap === false, 'standoff and modelCap default to false',
   JSON.stringify({ standoff: AI.CFG.standoff, modelCap: AI.CFG.modelCap }));

console.log('\n== H7: damage beyond one model\'s wounds is lost ==');
ok(near(AI.avgCapped('D6+1', 2), 2), 'D6+1 into a 2-wound model removes 2, not 4.5', AI.avgCapped('D6+1', 2));
ok(near(AI.avgCapped('D6', 2), 11 / 6), 'D6 into a 2-wound model removes 11/6', AI.avgCapped('D6', 2).toFixed(4));
ok(near(AI.avgCapped('D3', 1), 1), 'D3 into a 1-wound model removes 1', AI.avgCapped('D3', 1));
ok(near(AI.avgCapped('2', 3), 2), 'flat 2 into a 3-wound model is still 2', AI.avgCapped('2', 3));
ok(near(AI.avgCapped('D6', 22), 3.5), 'a cap the roll cannot reach changes nothing', AI.avgCapped('D6', 22));
ok(near(AI.avgCapped('2D6', 22), 7), '2D6 uncapped is 7', AI.avgCapped('2D6', 22));
ok(near(AI.avgCapped('D6', 12, 2), 5.5), 'a flat bonus (Melta) is added before the cap', AI.avgCapped('D6', 12, 2));
ok(near(AI.avgCapped('2', 5, -1), 1), 'a -1 Damage ability is applied before the cap and floors at 1', AI.avgCapped('2', 5, -1));

// in a real game: a multi-damage gun against a squad of small models is worth less with the switch on,
// and exactly the same against a model big enough to take the whole hit
{
  const fa = Object.keys(FACTIONS);
  let shown = false, same = false;
  for (let i = 1; i <= 12 && !(shown && same); i++) {
    const mk = k => ({ name: k, faction: k, units: FACTIONS[k].map(d => ({ defId: d.id, name: d.name })).slice(0, 14) });
    const g = new Game({ size: 2000, rounds: 5, seed: SEED.seedFor(i), missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id,
                         layoutId: TERRAIN_LAYOUTS[0].id, armies: [mk(fa[i % fa.length]), mk(fa[(i + 1) % fa.length])] });
    AI.deployAll(g);
    for (const a of g.units.filter(u => u.owner === 0 && u.deployed)) for (const w of a.def.weapons.filter(w => w.type === 'R')) {
      const mean = AI.avgDice(w.d);
      for (const t of g.units.filter(u => u.owner === 1 && u.deployed)) {
        AI.CFG.modelCap = false; const off = AI.weaponDamage(g, a, t, w, false);
        AI.CFG.modelCap = true;  const on = AI.weaponDamage(g, a, t, w, false);
        AI.CFG.modelCap = false;
        if (!off) continue;
        if (!shown && mean > t.def.w + 0.4 && t.def.w <= 2) {
          ok(on < off - 1e-9, `${w.n} (D ${w.d}) into ${t.name} (${t.def.w}W models): estimate falls`, `${off.toFixed(2)} -> ${on.toFixed(2)}`);
          shown = true;
        }
        if (!same && mean + 0.01 < t.def.w && /^\d+$/.test(String(w.d))) {
          ok(near(on, off), `${w.n} (D ${w.d}) into ${t.name} (${t.def.w}W models): estimate unchanged`, on.toFixed(2));
          same = true;
        }
      }
    }
  }
  ok(shown && same, 'both cases were found among the built-in profiles');
}

console.log('\n== H6: a charge is declared after a move ==');
const ER = Game.ENGAGEMENT_RANGE;
ok(near(AI.reachOdds(8 + ER + 2, 8), 1), 'Move 8, 2" left to roll: certain', AI.reachOdds(8 + ER + 2, 8));
ok(near(AI.reachOdds(8 + ER + 7, 8), 21 / 36), 'Move 8, 7" left to roll: 21/36', AI.reachOdds(8 + ER + 7, 8).toFixed(4));
ok(near(AI.reachOdds(8 + ER + 12, 8), 1 / 36), 'Move 8, 12" left to roll: 1/36', AI.reachOdds(8 + ER + 12, 8).toFixed(4));
ok(AI.reachOdds(8 + ER + 12.5, 8) === 0, 'Move 8, more than 12" left: cannot arrive');
ok(AI.reachOdds(19, 8) > 0 && AI.reachOdds(19, 8) < 1, '19" from a Move 8 unit is inside its reach -- the old rule saw nothing past 12"', AI.reachOdds(19, 8).toFixed(3));
{ let mono = true; for (let d = 0; d < 40; d += 0.5) if (AI.reachOdds(d + 0.5, 10) > AI.reachOdds(d, 10) + 1e-12) mono = false;
  ok(mono, 'the odds never rise with distance'); }
ok(near(AI.zoneGap(null, 5, 5, [{ x: 0, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 0, y: 20 }]), 5), 'zoneGap: 5" short of a zone edge is 5"');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
