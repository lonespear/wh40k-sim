/* ---- statistical verification of the attack sequence ---- */
function fakeGame(gapInches) {
  const g = Object.create(Game.prototype);
  g.objectives = []; g.killsThisTurn = [0, 0]; g.killLog = [[], []];
  g.terrain = []; g.units = []; g.log = [];
  g.gap = () => gapInches;
  g.hasCover = () => false;
  g.hasLos = () => true;
  g.live = () => [];
  g.say = () => {};
  return g;
}
function unit(def, owner) {
  return { uid: 'x', def, owner, name: def.name, x: 0, y: 0, deployed: true, dead: false,
           models: def.models, wounds: def.w, radius: 1, moveMode: 'stationary', charged: false };
}
const D = (o) => Object.assign({ id: 'z', name: 'Z', role: 'Infantry', pts: 0, models: 1, base: 32,
  kw: [], m: 6, t: 4, sv: 3, w: 100000, ld: 7, oc: 1, weapons: [], abilities: [] }, o);

const N = 30000;
let fails = 0;
function check(label, weapon, tgtDef, expected, opts = {}) {
  const g = fakeGame(opts.gap === undefined ? 100 : opts.gap);
  const attDef = D({ models: opts.models || 1, weapons: [weapon] });
  let total = 0;
  for (let i = 0; i < N; i++) {
    const a = unit(attDef, 0), t = unit(tgtDef, 1);
    if (opts.charged) a.charged = true;
    total += g.resolveAttacks(a, t, [weapon], weapon.type === 'M').totalDamage;
  }
  const mean = total / N;
  const err = Math.abs(mean - expected) / expected;
  const ok = err < 0.05;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(42)} got ${mean.toFixed(3)}  expect ${expected.toFixed(3)}  (${(err * 100).toFixed(1)}% off)`);
}

const T4SV3 = D({ t: 4, sv: 3 });
const T4SV6 = D({ t: 4, sv: 6 });
const T10SV2 = D({ t: 10, sv: 2 });

// 1. baseline: 10 models x A2, BS3+, S4 vs T4, AP-1 vs Sv3+ (->4+), D1
check('10x boltgun A2 BS3 S4 AP1 D1 vs T4/3+',
  W('bolt', 'R', { rng: 24, a: 2, sk: 3, s: 4, ap: 1, d: 1 }), T4SV3,
  20 * (4 / 6) * (1 / 2) * (1 / 2) * 1, { models: 10 });

// 2. Torrent auto-hits
check('Torrent A6 S4 AP0 D1 vs T4/6+',
  W('flame', 'R', { rng: 12, a: 6, sk: 5, s: 4, ap: 0, d: 1, kw: ['Torrent'] }), T4SV6,
  6 * 1 * (1 / 2) * (5 / 6) * 1);

// 3. Sustained Hits 2: hits = A*(4/6) + A*(1/6)*2
check('Sustained Hits 2, A10 BS3 S4 vs T4/6+',
  W('tesla', 'R', { rng: 24, a: 10, sk: 3, s: 4, ap: 0, d: 1, kw: ['Sustained Hits 2'] }), T4SV6,
  (10 * (4 / 6) + 10 * (1 / 6) * 2) * (1 / 2) * (5 / 6));

// 4. Lethal Hits: crit hits auto-wound; non-crit hits (3..5 = 3/6) roll to wound.
//    S3 vs T6 is 2S <= T, so it needs 6+ to wound.
check('Lethal Hits, A12 BS3 S3 vs T6/6+ (wound 6+)',
  W('gauss', 'R', { rng: 24, a: 12, sk: 3, s: 3, ap: 0, d: 1, kw: ['Lethal Hits'] }), D({ t: 6, sv: 6 }),
  (12 * (1 / 6) + 12 * (3 / 6) * (1 / 6)) * (5 / 6));

// 5. Devastating Wounds bypass a 2+ save entirely
check('Devastating Wounds vs T10/2+ (crit wounds unsaved)',
  W('dev', 'R', { rng: 24, a: 12, sk: 3, s: 10, ap: 0, d: 1, kw: ['Devastating Wounds'] }), T10SV2,
  12 * (4 / 6) * ((1 / 6) * 1 + (2 / 6) * (1 / 6))); // crit=6 unsaved; 4,5 wound then 2+ save fails on 1

// 6. Twin-linked: wound prob = 1-(1-p)^2
check('Twin-linked A12 BS3 S4 vs T4/6+',
  W('tw', 'R', { rng: 24, a: 12, sk: 3, s: 4, ap: 0, d: 1, kw: ['Twin-linked'] }), T4SV6,
  12 * (4 / 6) * (1 - Math.pow(1 - 1 / 2, 2)) * (5 / 6));

// 7. Melta 2 inside half range (24" weapon, gap 5")
check('Melta 2 at half range, D3+2 effective',
  W('melta', 'R', { rng: 24, a: 1, sk: 3, s: 9, ap: 4, d: 3, kw: ['Melta 2'] }), T4SV6,
  1 * (4 / 6) * (5 / 6) * 1 * (3 + 2), { gap: 5 });

// 8. Melta outside half range — no bonus
check('Melta 2 beyond half range, D3',
  W('melta', 'R', { rng: 24, a: 1, sk: 3, s: 9, ap: 4, d: 3, kw: ['Melta 2'] }), T4SV6,
  1 * (4 / 6) * (5 / 6) * 1 * 3, { gap: 20 });

// 9. Anti-INFANTRY 4: wound roll 4+ is a crit (but not Devastating, so just a wound)
check('Anti-INFANTRY 4 vs T10 INFANTRY (else 6+ to wound)',
  W('anti', 'R', { rng: 24, a: 12, sk: 3, s: 4, ap: 0, d: 1, kw: ['Anti-INFANTRY 4'] }),
  D({ t: 10, sv: 6, kw: ['INFANTRY'] }),
  12 * (4 / 6) * (3 / 6) * (5 / 6)); // 4,5,6 all wound

// 10. Rapid Fire 1 doubles a A1 weapon at half range
check('Rapid Fire 1 at half range (A1 -> A2)',
  W('lasgun', 'R', { rng: 24, a: 1, sk: 4, s: 3, ap: 0, d: 1, kw: ['Rapid Fire 1'] }), T4SV6,
  10 * 2 * (3 / 6) * (2 / 6) * (5 / 6), { models: 10, gap: 6 });

// 11. Blast vs a 10-model unit (+2 attacks)
check('Blast A2 vs 10-model target (+2 A)',
  W('blast', 'R', { rng: 24, a: 2, sk: 3, s: 5, ap: 0, d: 1, kw: ['Blast'] }), D({ t: 4, sv: 6, models: 10, w: 100000 }),
  4 * (4 / 6) * (4 / 6) * (5 / 6));

// 12. Invulnerable save is used when better than the modified save
check('AP-4 vs Sv3+/4++ uses the 4++',
  W('lance', 'R', { rng: 24, a: 12, sk: 3, s: 8, ap: 4, d: 1 }), D({ t: 4, sv: 3, inv: 4 }),
  12 * (4 / 6) * (5 / 6) * (1 / 2));

// 13. Lance on the charge: +1 to wound
check('Lance melee on the charge, S8 vs T8 (4+ -> 3+)',
  W('lance', 'M', { a: 12, sk: 3, s: 8, ap: 0, d: 1, kw: ['Lance'] }), D({ t: 8, sv: 6 }),
  12 * (4 / 6) * (4 / 6) * (5 / 6), { charged: true });

// 14. wound chart spot-checks
const wt = [[8, 4, 2], [5, 4, 3], [4, 4, 4], [4, 5, 5], [4, 8, 6], [4, 9, 6], [3, 6, 6], [3, 7, 6], [6, 3, 2]];
wt.forEach(([s, t, exp]) => {
  const got = woundTarget(s, t);
  const ok = got === exp;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  wound chart S${s} vs T${t} -> ${got}+ (expect ${exp}+)`);
});

// 15. excess damage is lost (D6 damage vs 1-wound models kills exactly one per failed save)
(() => {
  const g = fakeGame(10);
  const def = D({ models: 10, w: 1, t: 4, sv: 7 });
  let slain = 0;
  const wep = W('big', 'R', { rng: 24, a: 5, sk: 2, s: 10, ap: 5, d: 6 });
  const att = D({ models: 1, weapons: [wep] });
  for (let i = 0; i < 5000; i++) {
    const a = unit(att, 0), t = unit(def, 1);
    slain += g.resolveAttacks(a, t, [wep], false).slain;
  }
  const mean = slain / 5000;
  const exp = 5 * (5 / 6) * (5 / 6);   // hits x wounds, each failed save kills exactly 1
  const ok = Math.abs(mean - exp) / exp < 0.05;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  D6 damage vs W1 models kills 1 each      got ${mean.toFixed(3)} expect ${exp.toFixed(3)}`);
})();

// 16. charge distance (11.04): a target must be within the rolled distance, so an 8.5" gap needs 8.5"
(() => {
  const g = fakeGame(8.5);
  const need = g.chargeNeed({}, [{}]);
  const ok = Math.abs(need - 8.5) < 1e-6;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  charge need for an 8.5" gap = ${need}" (expect 8.5", full distance per 11.04)`);
})();

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall checks passed');
