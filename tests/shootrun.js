
/* M1 — shooting types (10.02, 10.04-10.07).
 *
 * A unit selects ONE shooting type, and the type decides which weapons it may
 * select, what they may target, and how they hit. Before this the engine had no
 * notion of a type: "Pistols while engaged" stood in for close-quarters, and the
 * two halves disagreed — weaponUsable rejected every non-Pistol weapon while
 * engaged, so the MONSTER/VEHICLE branch in validTargets could never run.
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
const W = (n, kw, extra) => Object.assign(
  { n, type: 'R', rng: 24, a: '2', sk: 3, s: 4, ap: 0, d: '1', kw: kw || [] }, extra || {});

function board() {
  const mk = f => ({ name: f, faction: f,
                     units: FACTIONS[f].slice(0, 3).map((d, i) => ({ defId: d.id, name: d.name + ' ' + i })) });
  const g = new Game({ size: 2000, rounds: 5, missionId: MISSIONS[0].id,
                       deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[2].id,
                       armies: [mk(FACS[0]), mk(FACS[1])] });
  let a = 0, b = 0;
  g.units.forEach(u => { u.deployed = true;
    if (u.owner === 0) { u.x = 5 + (a++) * 12; u.y = 5; } else { u.x = 5 + (b++) * 12; u.y = 39; } });
  g.activePlayer = 0; g.round = 2; g.phase = 'shooting';
  return g;
}
const park = (g, keep) => g.units.forEach(u => { if (!keep.includes(u)) { u.x = 56; u.y = 20; } });
/* put the two units at a chosen edge-to-edge gap, clear of terrain */
function place(g, u, t, gap) {
  u.x = 30; u.y = 8;
  t.x = 30; t.y = u.y + u.radius + t.radius + gap;
}

console.log('== 10.02: eligibility picks the types ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  place(g, u, t, 10);
  u.def = Object.assign({}, u.def, { kw: ['INFANTRY'], weapons: [W('Rifle'), W('Sidearm', ['Pistol'])] });

  u.moveMode = 'stationary';
  ok(g.shootingTypes(u).includes('normal'), 'unengaged and not Advanced -> normal');
  ok(!g.shootingTypes(u).includes('close-quarters'), 'and not close-quarters while unengaged');

  u.moveMode = 'advance';
  ok(!g.shootingTypes(u).includes('normal'), 'having Advanced, normal is gone');
  ok(!g.shootingTypes(u).includes('assault'), 'and assault needs an [Assault] weapon',
     JSON.stringify(g.shootingTypes(u)));
  u.def = Object.assign({}, u.def, { weapons: [W('Rifle'), W('Assault gun', ['Assault'])] });
  ok(g.shootingTypes(u).includes('assault'), 'with one, assault is available');

  u.moveMode = 'fallback';
  ok(g.shootingTypes(u).length === 0, '09.07 — a unit that Fell Back cannot shoot at all');
}

console.log('\n== 10.06: close-quarters, non-MONSTER/VEHICLE ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  place(g, u, t, 1);                                  // engaged: gap 1" < 2"
  u.moveMode = 'stationary';
  u.def = Object.assign({}, u.def, { kw: ['INFANTRY'],
    weapons: [W('Rifle'), W('Sidearm', ['Pistol'])] });

  ok(g.isEngaged(u), 'the unit is engaged', g.gap(u, t).toFixed(2));
  const types = g.shootingTypes(u);
  ok(types.includes('close-quarters') && !types.includes('normal'),
     'engaged -> close-quarters only', JSON.stringify(types));

  const rifle = u.def.weapons[0], pistol = u.def.weapons[1];
  ok(!g.weaponUsable(u, rifle, 'close-quarters'), 'a rifle may not be selected');
  ok(g.weaponUsable(u, pistol, 'close-quarters'), 'the sidearm may');
  ok(g.validTargets(u, pistol, 'close-quarters').includes(t),
     'and it can shoot the unit it is engaged with');
}

console.log('\n== 10.06: a MONSTER/VEHICLE may fire anything, at -1 ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  place(g, u, t, 1);
  u.moveMode = 'stationary';
  u.def = Object.assign({}, u.def, { kw: ['VEHICLE'],
    weapons: [W('Big gun', [], { sk: 3 }), W('Blast gun', ['Blast'])] });
  const big = u.def.weapons[0], blast = u.def.weapons[1];

  ok(g.shootingTypes(u).includes('close-quarters'),
     'a VEHICLE gets close-quarters with no [Close-Quarters] weapon at all');
  ok(g.weaponUsable(u, big, 'close-quarters'), 'it may select a non-close-quarters weapon');
  ok(g.validTargets(u, big, 'close-quarters').includes(t), 'and target what it is engaged with');
  ok(!g.validTargets(u, blast, 'close-quarters').includes(t),
     '[BLAST] still may not target an engaged unit');

  u.shootType = 'close-quarters';
  const rep = g.resolveAttacks(u, t, [big], false);
  const note = rep.blocks[0].note.join(' ');
  ok(/close-quarters: -1/.test(note), 'and it hits at -1', note);
}

console.log('\n== the two halves used to disagree ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  place(g, u, t, 1);
  u.moveMode = 'stationary';
  u.def = Object.assign({}, u.def, { kw: ['VEHICLE'], weapons: [W('Big gun')] });
  const big = u.def.weapons[0];
  // the old weaponUsable rejected every non-Pistol weapon while engaged, which
  // made the MONSTER/VEHICLE branch of validTargets unreachable
  ok(g.weaponUsable(u, big) && g.validTargets(u, big).length > 0,
     'a VEHICLE engaged in melee can now actually shoot',
     `${g.validTargets(u, big).length} target(s)`);
}

console.log('\n== 24.07: outside close-quarters, a model fires guns OR sidearms ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  place(g, u, t, 10);
  u.moveMode = 'stationary';
  u.def = Object.assign({}, u.def, { kw: ['INFANTRY'],
    weapons: [W('Rifle'), W('Sidearm', ['Pistol'])] });
  const rifle = u.def.weapons[0], pistol = u.def.weapons[1];
  ok(g.weaponUsable(u, rifle, 'normal'), 'the rifle fires in normal shooting');
  ok(!g.weaponUsable(u, pistol, 'normal'),
     'the sidearm does not — the model cannot use both (24.07)');

  // a unit whose ONLY weapons are sidearms still fires them
  const g2 = board();
  const u2 = g2.live(0)[0], t2 = g2.live(1)[0];
  park(g2, [u2, t2]); place(g2, u2, t2, 10); u2.moveMode = 'stationary';
  u2.def = Object.assign({}, u2.def, { kw: ['INFANTRY'], weapons: [W('Sidearm', ['Pistol'])] });
  ok(g2.weaponUsable(u2, u2.def.weapons[0], 'normal'),
     'unless they are all it has');
}

console.log('\n== 10.07: indirect shooting ==');
{
  const g = board();
  const u = g.live(0)[0], t = g.live(1)[0];
  park(g, [u, t]);
  place(g, u, t, 10);
  u.moveMode = 'stationary';
  u.def = Object.assign({}, u.def, { kw: ['INFANTRY'],
    weapons: [W('Mortar', ['Indirect Fire'], { sk: 3 })] });
  const mortar = u.def.weapons[0];
  ok(g.shootingTypes(u).includes('indirect'), 'an [Indirect Fire] weapon unlocks indirect');

  u.shootType = 'indirect';
  const rep = g.resolveAttacks(u, t, [mortar], false);
  const note = rep.blocks[0].note.join(' ');
  const label = rep.blocks[0].steps.map(s => s.label).join(' | ');
  ok(/indirect/.test(note), 'the report says it was indirect', note);
  ok(/Hit roll — [46]\+/.test(label),
     'and it hits on 6, or 4+ when stationary and spotted — not on its BS', label);
  ok(/cover/.test(note), 'the target has the benefit of cover (10.07)', note);
}

console.log('\n== per-phase state ==');
{
  const g = board();
  const u = g.live(0)[0];
  u.shootType = 'indirect';
  g.activePlayer = 0;
  g.startTurn();
  ok(!u.shootType, 'the chosen type is cleared at the start of the turn');
}

/* ---- 17.03 and the Rules Appendix FAQ (A.15) -----------------------------
   "In your Shooting phase, enemy MONSTER/VEHICLE units that are engaged can be
   selected as targets of ranged attacks... subtract 1 from the hit roll." The
   target filter refused every engaged unit, so the whole exception was missing
   and the -1 added for it was unreachable. The FAQ in the appendix carves out
   the one weapon type that still may not: "Q: When my unit shoots at an engaged
   MONSTER/VEHICLE unit, can models in my unit target that unit with [BLAST]
   weapons? A: No." */
console.log('\n== 17.03 shooting an engaged MONSTER/VEHICLE, and the [BLAST] FAQ ==');
{
  const g = board();
  const shooter = g.live(0)[0], knight = g.live(1)[0], squad = g.live(1)[1];
  const brawler = g.live(0)[1], brawler2 = g.live(0)[2];
  park(g, [shooter, knight, squad, brawler, brawler2]);
  g.hasLos = () => true;
  const gun = W('Bolter', [], { rng: 48 });
  const blast = W('Mortar', ['Blast'], { rng: 48 });
  shooter.def = Object.assign({}, shooter.def, { weapons: [gun, blast] });
  knight.def = Object.assign({}, knight.def, { kw: ['VEHICLE'] });
  squad.def = Object.assign({}, squad.def, { kw: ['INFANTRY'] });
  shooter.x = 5; shooter.y = 20;
  knight.x = 30; knight.y = 20;   brawler.x = knight.x + 1.5; brawler.y = 20;
  squad.x = 44; squad.y = 20;     brawler2.x = squad.x + 1.5; brawler2.y = 20;
  shooter.moveMode = 'stationary';

  const names = w => g.validTargets(shooter, w).map(t => t.name);
  ok(g.isEngaged(knight) && g.isEngaged(squad), 'both enemy units are engaged');
  ok(names(gun).includes(knight.name), '17.03: an engaged MONSTER/VEHICLE can be shot at');
  ok(!names(gun).includes(squad.name), 'but an engaged INFANTRY unit still cannot (04.02)');
  ok(!names(blast).includes(knight.name),
     'and not with a [BLAST] weapon — the appendix FAQ (A.15)');
}

console.log('\n== BS-characteristic and hit-roll modifiers are two buckets (24.29) ==');
{
  /* 24.29 [PSYCHIC] can "ignore any or all modifiers to that attack's BS or WS
     characteristic AND any or all modifiers to the hit roll" -- a sentence that
     only means something if those are two categories. Sorted by what each rule
     says: cover (13.08) and plunging fire (22.05) modify the BS CHARACTERISTIC;
     [HEAVY] (24.16), close-quarters (10.06) and 17.03 modify the HIT ROLL. They
     were being summed into one bucket and clamped once, so a -1 and a +1 in
     different categories cancelled, and two -1s capped at -1. */
  const fire = (opts) => {
    const g = board();
    const a = g.live(0)[0], t = g.live(1)[0];
    park(g, [a, t]);
    g.hasLos = () => true;
    g.hasCover = () => !!opts.cover;
    const w = W('Gun', opts.heavy ? ['Heavy'] : [], { rng: 48, a: '1', sk: 3 });
    a.def = Object.assign({}, a.def, { weapons: [w] });
    t.def = Object.assign({}, t.def, { kw: opts.bulk ? ['VEHICLE'] : ['INFANTRY'] });
    a.x = 5; a.y = 20; a.moveMode = 'stationary'; a.movedDist = 0;
    t.x = 30; t.y = 20;
    if (opts.engaged) { const b = g.live(0)[1]; b.x = t.x + 1.4; b.y = 20; }
    const rep = g.resolveAttacks(a, t, [w], false);
    const step = rep.blocks[0].steps.find(x => /Hit roll/.test(x.label));
    return (step.label.match(/(\d)\+/) || [])[1];
  };
  ok(fire({}) === '3', 'BS3 with nothing applying hits on 3+', fire({}));
  ok(fire({ cover: true }) === '4', 'cover alone worsens the BS to 4+', fire({ cover: true }));
  ok(fire({ heavy: true }) === '2', '[HEAVY] alone improves the hit roll to 2+', fire({ heavy: true }));
  ok(fire({ cover: true, heavy: true }) === '3',
     'cover and [HEAVY] are different buckets, so they land in different places',
     fire({ cover: true, heavy: true }));
  ok(fire({ cover: true, bulk: true, engaged: true }) === '5',
     'cover (BS) plus an engaged MONSTER/VEHICLE (hit roll) stack to -2 net, not -1',
     fire({ cover: true, bulk: true, engaged: true }));
}

console.log('\n== the +/-1 cap, and the half of it the engine never honoured ==');
{
  /* The cap is sourced -- Rules Appendix glossary >Modifying Dice Rolls, "Hit
     rolls and wound rolls can never be modified by more than -1 or +1" -- but the
     entry is APP-ONLY, so it is in none of the 144 extracted sections and none of
     the 30 PDFs in data/pdf/. Two things follow, and both are asserted here:
     the value belongs in one named constant, and the sentence covers WOUND rolls,
     which the engine clamped nowhere. */
  ok(Game.MOD_CAP === 1, 'the cap is one named constant, not three literals', Game.MOD_CAP);

  /* 15.10 Smokescreen GRANTS the benefit of cover -- it is not a second, stacking
     -1. That is why the two are mutually exclusive in the engine, and it is the
     reason the BS bucket cannot reach -2 by any path today. If this assertion ever
     reads 5+, the clamp on bsMod has started binding and the question of whether a
     CHARACTERISTIC may be capped at all (the glossary caps ROLLS) becomes real. */
  const smoke = (opts) => {
    const g = board();
    const a = g.live(0)[0], t = g.live(1)[0];
    park(g, [a, t]);
    g.hasLos = () => true;
    g.hasCover = () => !!opts.cover;
    const w = W('Gun', [], { rng: 48, a: '1', sk: 3 });
    a.def = Object.assign({}, a.def, { weapons: [w] });
    a.x = 5; a.y = 20; a.moveMode = 'stationary'; a.movedDist = 0;
    t.x = 30; t.y = 20;
    if (opts.smoke) t.smokescreen = g.phase;
    const rep = g.resolveAttacks(a, t, [w], false);
    const step = rep.blocks[0].steps.find(x => /Hit roll/.test(x.label));
    return (step.label.match(/(\d)\+/) || [])[1];
  };
  ok(smoke({ smoke: true }) === '4', 'Smokescreen alone is the benefit of cover: 4+', smoke({ smoke: true }));
  ok(smoke({ cover: true, smoke: true }) === '4',
     'cover AND Smokescreen is still one benefit of cover, not -2 BS',
     smoke({ cover: true, smoke: true }));

  /* [LANCE] on a charge is the only thing that modifies a wound roll here. It must
     apply, and it must apply exactly once. */
  const lance = (charged) => {
    const g = board();
    const a = g.live(0)[0], t = g.live(1)[0];
    park(g, [a, t]);
    g.hasLos = () => true;
    g.hasCover = () => false;
    const w = W('Spear', ['Lance'], { rng: 0, a: '1', sk: 3, s: 8, ap: 0, d: '1', type: 'M' });
    a.def = Object.assign({}, a.def, { weapons: [w] });
    t.def = Object.assign({}, t.def, { t: 8 });
    a.x = 30; a.y = 20; t.x = 31; t.y = 20;
    a.charged = charged;
    const rep = g.resolveAttacks(a, t, [w], true);
    const step = rep.blocks[0].steps.find(x => /Wound roll/.test(x.label));
    return (step.label.match(/(\d)\+/) || [])[1];
  };
  ok(lance(false) === '4', 'S8 vs T8 wounds on 4+ with no charge', lance(false));
  ok(lance(true) === '3', '[LANCE] on a charge improves it by exactly 1, to 3+', lance(true));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
