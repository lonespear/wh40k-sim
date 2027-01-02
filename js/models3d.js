/* =====================================================================
   models3d.js — the figures on the 3D table
   ---------------------------------------------------------------------
   Every figure here is ORIGINAL and GENERIC. It is built from a
   datasheet's keywords, base size, statistics and the kind of weapons it
   carries, and from nothing else: a winged monster with two blades, a
   tracked transport with a hatch, a squad with chain weapons and
   pistols. It is enough to tell at a glance what a unit is and what it
   is armed with. It is not a copy of any miniature, and no miniature was
   looked at to make it -- there is no sculpt, texture or measurement of
   anyone's model in this file or anywhere in this repository.

   HOW IT IS PUT TOGETHER
     profile(def)          what to draw, from the datasheet alone
     template(spec, v)     one figure, baked once into flat arrays and
                           cached; `v` is one of a few poses so a squad
                           is not ten copies of one man
     assemble(instances)   many figures -> ONE geometry with a group per
                           material slot, so a unit is still a handful of
                           draw calls however many parts its models have
     palette(def)          colours for the slots, by faction keyword

   SLOTS (material groups)
     0 base    the base disc          4 glow    lenses, muzzles, engines
     1 armour  the army's colour      5 flesh   skin, hide, membrane
     2 trim    metal edging, blades   6 cloth   cloaks, straps, banners
     3 dark    joints, tracks, guns   7 owner   the ring that says whose
   ===================================================================== */

import * as THREE from '../vendor/three.module.min.js';

export const SLOTS = 8;
const BASE = 0, ARMOUR = 1, TRIM = 2, DARK = 3, GLOW = 4, FLESH = 5, CLOTH = 6, OWNER = 7;
const BY = 0.13;                                   // top of a base, inches
const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();

/* ------------------------------------------------------------------ parts */
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, seg) => new THREE.CylinderGeometry(r, r, h, seg || 8);
const tcyl = (rt, rb, h, seg) => new THREE.CylinderGeometry(rt, rb, h, seg || 8);
const ball = (r, ws, hs) => new THREE.SphereGeometry(r, ws || 8, hs || 6);
const dome = (r, ws) => new THREE.SphereGeometry(r, ws || 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
const cone = (r, h, seg) => new THREE.ConeGeometry(r, h, seg || 6);

function mat(x, y, z, rx, ry, rz, sx, sy, sz) {
  _e.set(rx || 0, ry || 0, rz || 0);
  return new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(_e),
                                     new THREE.Vector3(sx || 1, sy || 1, sz || 1));
}
/** A part at a place. x is forward, y is up, z is to the figure's left. */
function P(out, geo, slot, x, y, z, rx, ry, rz, sx, sy, sz) { out.push({ geo, slot, m: mat(x, y, z, rx, ry, rz, sx, sy, sz) }); }
/** A round limb from point a to point b, radius r0 at a and r1 at b. */
function limb(out, slot, a, b, r0, r1, seg) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = Math.max(1e-4, d.length());
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.multiplyScalar(1 / len));
  out.push({ geo: new THREE.CylinderGeometry(r1 == null ? r0 : r1, r0, len, seg || 6), slot,
             m: new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, ONE) });
}
/** A flat bar from a to b: `w` across, `t` thick. Blades, fins, struts. */
function bar(out, slot, a, b, w, t) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = Math.max(1e-4, d.length());
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.multiplyScalar(1 / len));
  out.push({ geo: box(w, len, t), slot,
             m: new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, ONE) });
}
/** A thin two-sided sheet through the given points (a fan from the first). Wings, cloaks, banners. */
function sheet(out, slot, pts) {
  const pos = [], nor = [];
  const tri = (a, b, c) => {
    const n = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a))
      .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a))).normalize();
    for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); nor.push(n.x, n.y, n.z); }
  };
  for (let i = 1; i + 1 < pts.length; i++) { tri(pts[0], pts[i], pts[i + 1]); tri(pts[0], pts[i + 1], pts[i]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.push({ geo: g, slot, m: new THREE.Matrix4() });
}
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** The base: a dark disc with the owner's ring on its rim. */
function baseDisc(out, r) {
  P(out, cyl(r, BY, 28), BASE, 0, BY / 2, 0);
  P(out, new THREE.TorusGeometry(r * 0.97, Math.min(0.045, r * 0.07), 5, 28), OWNER, 0, BY, 0, Math.PI / 2);
}

/* ------------------------------------------------------------------ what to draw */
const MELEE = [
  [/claw|talon|klaw|pincer|shear|snappa/i, 'claw'], [/lance|spear|halberd|glaive|stikk|trident/i, 'spear'],
  [/chain|saw|evisc|reaper/i, 'saw'], [/axe|cleaver|chopp|gore/i, 'axe'], [/hammer|maul|mace|club|crozius|flail/i, 'hammer'],
  [/sword|blade|sabre|knife|scythe|dagger|shiv|strike|sweep/i, 'blade'], [/fist|gauntlet|feet|hooves|horn|impact|tracks|hull/i, 'fist'],
];
const GUNS = [
  [/flam|burn|incend|scorch|skorch/i, 'flamer'], [/melta|fusion|thermal/i, 'melta'], [/plasma|ecto/i, 'plasma'],
  [/missile|rocket|launcher|rokkit|pod|lobba|harpoon|grenade/i, 'launcher'],
  [/gatling|rotor|assault cannon|onslaught|shoota|stubber|heavy bolter|supa|punisher|autocannon|storm bolter|combi/i, 'rotary'],
  [/cannon|kannon|bombard|demolisher|battle|tellyport|smasha|lascannon|las-talon|projector/i, 'cannon'],
  [/fusil|sniper|long|lance/i, 'long'], [/pistol|slugga|blasta|firearm/i, 'pistol'],
  [/rifle|bolter|boltgun|carbine|gun|blaster|spear|shoota/i, 'rifle'],
];
const num = x => { const n = parseFloat(String(x == null ? '' : x).replace(/[^0-9.]/g, '')); return isFinite(n) ? n : 0; };
const classify = (table, name, fallback) => { for (const [re, k] of table) if (re.test(name)) return k; return fallback; };

/**
 * What to draw for a datasheet. Everything comes from the sheet: keywords say what kind of thing
 * it is, the base says how big, Toughness and Save how heavily built, and the weapons' names what
 * it holds. Two sheets with the same answers get the same figure, which is the point.
 */
export function profile(def) {
  def = def || {};
  const kw = def.kw || [], has = k => kw.includes(k), name = String(def.sheet || def.name || '');
  const W = def.weapons || [], melee = W.filter(w => w.type === 'M'), guns = W.filter(w => w.type !== 'M');
  const models = Math.max(1, def.models || 1);
  const mScore = w => num(w.s) + num(w.ap) * 2 + num(w.d) * 1.5, gScore = w => (num(w.rng) || 12) * (num(w.s) + num(w.d));
  /* The weapon a unit is DRAWN with is the one most of its models carry; between equals, the best.
     The name decides the shape, and a name that says nothing is passed over for the next one. */
  const pick = (list, table, score) => {
    const ranked = list.slice().sort((a, b) => (Math.min(models, b.bearers || 1) - Math.min(models, a.bearers || 1)) || (score(b) - score(a)));
    for (const w of ranked) { const k = classify(table, w.n || '', null); if (k) return { w, k }; }
    return ranked.length ? { w: ranked[0], k: null } : null;
  };
  const base = def.base || 32, t = num(def.t) || 4, sv = num(def.sv) || 4;
  let kind;
  if (has('AIRCRAFT')) kind = 'flyer';
  else if (has('TITANIC')) kind = 'engine';
  else if (has('VEHICLE')) kind = has('WALKER') ? (base >= 120 ? 'crawler' : 'mech') : (has('FLY') ? 'skimmer' : 'tank');
  else if (has('MONSTER')) kind = (has('TRANSPORT') || has('DEDICATED TRANSPORT')) ? 'behemoth' : 'monster';
  else if (has('MOUNTED')) kind = has('FLY') ? 'hoverbike' : (/bike|outrider|trike/i.test(name) ? 'bike' : 'rider');
  else if (has('BEASTS') || has('SWARM')) kind = 'beast';
  else kind = 'foot';
  const build = (has('ORKS') && t >= 4) ? 'brute' : (t <= 3 && sv >= 5) ? 'light' : (base >= 40 || t >= 6) ? 'heavy' : (sv <= 3 ? 'plate' : 'light');
  /* On foot the gun that reaches furthest is the one a squad is known by; on a machine it is the
     one that hits hardest, which is the one on its arm or in its turret. */
  const bigScore = w => num(w.s) * 2 + num(w.d) * 2 + num(w.rng) / 12;
  const pm = pick(melee, MELEE, mScore), pg = pick(guns, GUNS, kind === 'foot' ? gScore : bigScore), bm = pm && pm.w, bg = pg && pg.w;
  const m = pm ? (pm.k || (kind === 'foot' && !has('CHARACTER') ? null : (kind === 'monster' || kind === 'foot' || kind === 'rider' ? 'blade' : 'fist'))) : null;
  const g = pg ? (pg.k || 'rifle') : null;
  const bigGun = !!bg && (num(bg.rng) >= 36 || /cannon|kannon|bombard|battle/i.test(bg.n || ''));
  const fighty = !!m && (!bg || num(bg.rng) <= 14 || (bm && num(bm.s) + num(bm.ap) >= num(bg.s) + num(bg.ap) + 2));
  /* A few models in a squad carry something else: the special weapon. They are drawn with it.
     And a gun that fewer than half the squad carries is that, not what the squad is armed with. */
  let alt = null, g2 = g;
  if (kind === 'foot' && bg && (bg.bearers || 1) * 2 < models) { alt = { gun: g, n: Math.max(1, bg.bearers || 1) }; g2 = null; }
  else if (kind === 'foot' && g) {
    const sp2 = guns.filter(w => (w.bearers || 1) < models && classify(GUNS, w.n || '', 'rifle') !== g && classify(GUNS, w.n || '', 'rifle') !== 'pistol')
                    .sort((a, b) => gScore(b) - gScore(a))[0];
    if (sp2) alt = { gun: classify(GUNS, sp2.n || '', 'rifle'), n: Math.min(models - 1, sp2.bearers || 1) };
  }
  const small = t <= 2 && kind === 'foot';
  const fighty2 = fighty || (!g2 && !!m);
  const key = [kind, build, m, g2, bigGun ? 1 : 0, fighty2 ? 1 : 0, has('CHARACTER') ? 1 : 0, has('FLY') ? 1 : 0,
               (has('TRANSPORT') || has('DEDICATED TRANSPORT')) ? 1 : 0, Math.min(3, guns.length), base, small ? 1 : 0].join('|');
  const spec = {
    kind, build, melee: m, gun: g2, bigGun, fighty: fighty2, small,
    hero: has('CHARACTER'), wings: has('FLY') && (kind === 'monster' || kind === 'foot'),
    transport: has('TRANSPORT') || has('DEDICATED TRANSPORT'), guns: guns.length, base,
    palette: paletteKey(kw), key,
  };
  if (alt) spec.alt = { n: alt.n, spec: Object.assign({}, spec, { gun: alt.gun, fighty: false, alt: null, key: key + '|alt:' + alt.gun }) };
  return spec;
}

/* ------------------------------------------------------------------ colours */
const PALETTES = {
  // armour, trim, dark, glow, flesh, cloth
  'WORLD EATERS':     [0x8a1b1b, 0xb58a3c, 0x1c1a1b, 0xff7a2a, 0xb07a62, 0x2c1714],
  'ORKS':             [0x6a4a2c, 0x8f9498, 0x1d1c1a, 0xffd24a, 0x4f8c3a, 0x3a2e22],
  'ADEPTUS CUSTODES': [0xc7a12a, 0x9a2028, 0x22201d, 0x66e0ff, 0xc49a7c, 0x7a1420],
  'ANATHEMA PSYKANA': [0xb9bcc0, 0xc7a12a, 0x22201d, 0x66e0ff, 0xc49a7c, 0x7a1420],
  'IMPERIAL KNIGHTS': [0x2c4f86, 0xd9c78a, 0x1b1d21, 0x8fe3ff, 0xc49a7c, 0x8a1c24],
  'IRON HANDS':       [0x22252a, 0xbfc6cd, 0x101113, 0x43f08a, 0xc49a7c, 0xe7e7e2],
  'ADEPTUS ASTARTES': [0x27508f, 0xd2b55a, 0x17191d, 0x7ef0a0, 0xc49a7c, 0x8a1c24],
  'AGENTS OF THE IMPERIUM': [0x4a4650, 0xc0a254, 0x151517, 0xff5a4a, 0xc49a7c, 0x5a1620],
};
function paletteKey(kw) {
  for (const k of ['IRON HANDS', 'WORLD EATERS', 'ORKS', 'ANATHEMA PSYKANA', 'ADEPTUS CUSTODES', 'IMPERIAL KNIGHTS', 'ADEPTUS ASTARTES', 'AGENTS OF THE IMPERIUM'])
    if (kw.includes(k)) return k;
  return 'x:' + (kw.find(k => /^[A-Z' -]{4,}$/.test(k) && !/^(INFANTRY|VEHICLE|MONSTER|CHARACTER|FLY|WALKER|TITANIC|MOUNTED|BEASTS|SWARM|TRANSPORT|AIRCRAFT|BATTLELINE|EPIC HERO|IMPERIUM|CHAOS|GRENADES|SMOKE|PSYKER|TOWERING|DEDICATED TRANSPORT)$/.test(k)) || 'ARMY');
}
/** Colours for slots 1 to 6. A faction with no scheme here gets one from its own name, always the same. */
export function palette(key) {
  if (PALETTES[key]) return PALETTES[key];
  let h = 2166136261; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const hue = ((h >>> 0) % 360) / 360, c = new THREE.Color().setHSL(hue, 0.5, 0.33), t2 = new THREE.Color().setHSL((hue + 0.45) % 1, 0.35, 0.68);
  return [c.getHex(), t2.getHex(), 0x1b1c1f, 0x9ff0ff, 0xc49a7c, new THREE.Color().setHSL((hue + 0.5) % 1, 0.45, 0.25).getHex()];
}

/* ------------------------------------------------------------------ hand weapons */
/** A hand weapon gripped at `h`, pointing along unit vector `d`. `s` is the bearer's height. */
function handWeapon(out, kind, h, d, s, big) {
  const k = big ? 1.5 : 1, to = t => add(h, [d[0] * t * s, d[1] * t * s, d[2] * t * s]);
  if (kind === 'blade') {
    bar(out, DARK, to(-0.1), to(0.05), 0.035 * s * k, 0.035 * s * k);
    bar(out, TRIM, to(0.04), to(0.07), 0.16 * s * k, 0.03 * s);
    bar(out, TRIM, to(0.07), to(0.62 * k), 0.07 * s * k, 0.02 * s);
  } else if (kind === 'saw') {                                      // a broad blade with a toothed edge
    bar(out, DARK, to(-0.1), to(0.1), 0.05 * s * k, 0.06 * s * k);
    bar(out, ARMOUR, to(0.08), to(0.2 * k + 0.02), 0.13 * s * k, 0.06 * s);
    bar(out, TRIM, to(0.18 * k), to(0.66 * k), 0.1 * s * k, 0.028 * s);
    const e = [d[1] * 0.055 * s * k, -d[0] * 0.055 * s * k, 0];
    for (let i = 0; i < 6; i++) { const q = to((0.22 + i * 0.075) * k); P(out, cone(0.022 * s * k, 0.05 * s * k, 4), DARK, q[0] + e[0], q[1] + e[1], q[2] + e[2], 0, 0, Math.atan2(-e[0], e[1])); }
  } else if (kind === 'axe') {
    limb(out, DARK, to(-0.18), to(0.5 * k), 0.022 * s * k, 0.022 * s * k, 5);
    const a = to(0.34 * k), b = to(0.52 * k), side = [d[1] * 0.13 * s * k, -d[0] * 0.13 * s * k, 0];
    bar(out, TRIM, add(a, side), add(b, side), 0.2 * s * k, 0.03 * s);
    bar(out, DARK, add(lerp(a, b, 0.5), [side[0] * 2.1, side[1] * 2.1, 0]), add(lerp(a, b, 0.5), [side[0] * 2.4, side[1] * 2.4, 0]), 0.21 * s * k, 0.034 * s);
  } else if (kind === 'spear') {
    limb(out, DARK, to(-0.55), to(0.62 * k), 0.02 * s * k, 0.02 * s * k, 5);
    bar(out, TRIM, to(0.6 * k), to(0.95 * k), 0.09 * s * k, 0.02 * s);
    bar(out, TRIM, to(0.55 * k), to(0.6 * k), 0.16 * s * k, 0.03 * s);
  } else if (kind === 'hammer') {
    limb(out, DARK, to(-0.2), to(0.55 * k), 0.024 * s * k, 0.024 * s * k, 5);
    P(out, box(0.2 * s * k, 0.16 * s * k, 0.16 * s * k), TRIM, ...to(0.55 * k));
  } else if (kind === 'claw') {
    for (const o of [-1, 0, 1]) bar(out, TRIM, add(to(0.02), [0, 0, o * 0.045 * s * k]), add(to(0.42 * k), [0, 0, o * 0.075 * s * k]), 0.03 * s * k, 0.02 * s);
    P(out, box(0.13 * s * k, 0.12 * s * k, 0.16 * s * k), ARMOUR, ...h);
  } else if (kind === 'fist') {
    P(out, box(0.16 * s * k, 0.16 * s * k, 0.17 * s * k), ARMOUR, ...to(0.04));
    P(out, box(0.06 * s * k, 0.13 * s * k, 0.18 * s * k), TRIM, ...to(0.13));
  }
}
/** A gun with its grip at `h`, barrel along `d`. */
function handGun(out, kind, h, d, s, scale) {
  const k = scale || 1, to = t => add(h, [d[0] * t * s, d[1] * t * s, d[2] * t * s]);
  const body = (len, w, slot) => bar(out, slot == null ? DARK : slot, to(-0.08 * k), to(len * k), w * s * k, w * s * k);
  if (kind === 'pistol') { body(0.16, 0.055); limb(out, TRIM, to(0.16 * k), to(0.22 * k), 0.018 * s, 0.018 * s, 5); return; }
  if (kind === 'flamer') { body(0.3, 0.07); limb(out, TRIM, to(0.3 * k), to(0.46 * k), 0.03 * s * k, 0.038 * s * k, 6); P(out, ball(0.03 * s * k, 6, 4), GLOW, ...to(0.47 * k));
    P(out, cyl(0.04 * s * k, 0.16 * s * k, 6), TRIM, ...add(to(0.1 * k), [0, -0.08 * s * k, 0])); return; }
  if (kind === 'melta') { body(0.26, 0.075); limb(out, TRIM, to(0.26 * k), to(0.42 * k), 0.042 * s * k, 0.042 * s * k, 6); P(out, ball(0.03 * s * k, 6, 4), GLOW, ...to(0.43 * k)); return; }
  if (kind === 'plasma') { body(0.3, 0.07); for (const t of [0.12, 0.2, 0.28]) P(out, ball(0.045 * s * k, 6, 4), GLOW, ...to(t * k)); limb(out, TRIM, to(0.3 * k), to(0.44 * k), 0.025 * s * k, 0.03 * s * k, 6); return; }
  if (kind === 'launcher') { limb(out, DARK, to(-0.3 * k), to(0.4 * k), 0.055 * s * k, 0.055 * s * k, 7); limb(out, TRIM, to(0.36 * k), to(0.42 * k), 0.065 * s * k, 0.065 * s * k, 7); return; }
  if (kind === 'rotary') { body(0.24, 0.085); for (const o of [[0, 0.025], [0.022, -0.012], [-0.022, -0.012]])
      limb(out, TRIM, add(to(0.24 * k), [0, o[1] * s * k, o[0] * s * k]), add(to(0.5 * k), [0, o[1] * s * k, o[0] * s * k]), 0.014 * s * k, 0.014 * s * k, 5);
    P(out, cyl(0.06 * s * k, 0.1 * s * k, 7), DARK, ...add(to(0.08 * k), [0, -0.09 * s * k, 0])); return; }
  if (kind === 'cannon') { body(0.3, 0.09); limb(out, TRIM, to(0.3 * k), to(0.7 * k), 0.03 * s * k, 0.026 * s * k, 6); limb(out, DARK, to(0.64 * k), to(0.72 * k), 0.04 * s * k, 0.04 * s * k, 6); return; }
  if (kind === 'long') { body(0.3, 0.055); limb(out, TRIM, to(0.3 * k), to(0.78 * k), 0.014 * s * k, 0.014 * s * k, 5); P(out, cyl(0.022 * s * k, 0.14 * s * k, 6), DARK, ...add(to(0.12 * k), [0, 0.055 * s * k, 0]), 0, 0, Math.PI / 2); return; }
  body(0.3, 0.065);                                             // a rifle
  limb(out, TRIM, to(0.3 * k), to(0.44 * k), 0.018 * s * k, 0.018 * s * k, 5);
  P(out, box(0.05 * s * k, 0.12 * s * k, 0.04 * s * k), DARK, ...add(to(0.1 * k), [0, -0.08 * s * k, 0]));
}

/* ------------------------------------------------------------------ figures on foot */
/**
 * A figure on two legs, `H` inches tall, standing at `ox, oz` on a floor at `y0`.
 * `half` leaves the legs off for a rider. Returns nothing; parts go to `out`.
 */
function humanoid(out, sp, H, v, ox, y0, oz, half) {
  const b = sp.build, wide = b === 'heavy' ? 1.32 : b === 'brute' ? 1.28 : b === 'plate' ? 1.12 : 0.86;
  const armoured = b !== 'light' && b !== 'brute', s = H, X = x => ox + x, Z = z => oz + z, Y = y => y0 + y * H;
  const lean = b === 'brute' ? 0.05 : 0, step = [0.07, -0.06, 0.03, -0.02][v % 4] * H;
  const hipY = half ? 0.02 : 0.46, bodySlot = armoured ? ARMOUR : (b === 'brute' ? FLESH : CLOTH);
  if (!half) for (const side of [-1, 1]) {
    const z = Z(side * 0.1 * H * wide), f = side * step;
    const hip = [X(0), Y(0.46), z], knee = [X(f * 0.6 + 0.03 * H), Y(0.25), z], ankle = [X(f), Y(0.06), z];
    limb(out, armoured ? ARMOUR : CLOTH, hip, knee, 0.075 * H * wide, 0.06 * H * wide, 6);
    limb(out, armoured ? ARMOUR : DARK, knee, ankle, 0.062 * H * wide, 0.05 * H * wide, 6);
    if (armoured) P(out, ball(0.06 * H * wide, 6, 4), TRIM, knee[0] + 0.02 * H, knee[1], z);
    P(out, box(0.17 * H, 0.06 * H, 0.1 * H * wide), DARK, X(f + 0.035 * H), Y(0.03), z);
  }
  // pelvis, torso, chest detail
  P(out, box(0.17 * H * wide, 0.1 * H, 0.27 * H * wide), DARK, X(0), Y(hipY + 0.04), Z(0));
  P(out, tcyl(0.2 * H * wide, 0.14 * H * wide, 0.3 * H, 8), bodySlot, X(lean * H), Y(hipY + 0.24), Z(0), 0, 0, -lean * 2, 0.78, 1, 1.12);
  if (armoured) {
    P(out, box(0.05 * H, 0.1 * H, 0.2 * H * wide), TRIM, X(0.13 * H * wide), Y(hipY + 0.3), Z(0));
    P(out, box(0.03 * H, 0.05 * H, 0.08 * H), TRIM, X(0.1 * H * wide), Y(hipY + 0.07), Z(0));
  } else P(out, box(0.18 * H * wide, 0.035 * H, 0.29 * H * wide), DARK, X(0), Y(hipY + 0.11), Z(0));
  const shY = hipY + 0.36, shZ = 0.23 * H * wide, headY = hipY + (b === 'brute' ? 0.4 : 0.47);
  // head
  if (b === 'light' || b === 'brute') {
    P(out, ball(0.085 * H * (b === 'brute' ? 1.25 : 1), 8, 6), FLESH, X(0.02 * H + lean * 2 * H), Y(headY), Z(0));
    if (b === 'brute') P(out, box(0.1 * H, 0.05 * H, 0.15 * H), FLESH, X(0.09 * H), Y(headY - 0.05), Z(0));
    else P(out, dome(0.09 * H, 8), DARK, X(0.02 * H), Y(headY + 0.01), Z(0));
  } else {
    P(out, ball(0.095 * H, 8, 6), ARMOUR, X(0.015 * H), Y(headY), Z(0), 0, 0, 0, 1.05, 1, 0.92);
    P(out, box(0.03 * H, 0.03 * H, 0.1 * H), GLOW, X(0.1 * H), Y(headY + 0.01), Z(0));
    P(out, box(0.07 * H, 0.05 * H, 0.09 * H), DARK, X(0.085 * H), Y(headY - 0.045), Z(0));
  }
  if (sp.hero) {
    if (armoured) bar(out, CLOTH, [X(-0.04 * H), Y(headY + 0.07), Z(0)], [X(0.02 * H), Y(headY + 0.22), Z(0)], 0.13 * H, 0.03 * H);
    sheet(out, CLOTH, [[X(-0.11 * H * wide), Y(shY + 0.04), Z(-shZ * 0.9)], [X(-0.11 * H * wide), Y(shY + 0.04), Z(shZ * 0.9)],
                       [X(-0.26 * H), Y(0.08), Z(shZ * 1.25)], [X(-0.3 * H), Y(0.05), Z(0)], [X(-0.26 * H), Y(0.08), Z(-shZ * 1.25)]]);
  }
  // shoulders
  for (const side of [-1, 1]) {
    if (armoured) {
      P(out, dome(0.125 * H * (b === 'heavy' ? 1.25 : 1), 8), ARMOUR, X(0), Y(shY - 0.015), Z(side * shZ), 0, 0, 0, 1, 1.05, 1);
      P(out, cyl(0.128 * H * (b === 'heavy' ? 1.25 : 1), 0.02 * H, 8), TRIM, X(0), Y(shY - 0.015), Z(side * shZ));
    } else P(out, ball(0.07 * H * wide, 6, 4), b === 'brute' ? FLESH : CLOTH, X(0), Y(shY - 0.02), Z(side * shZ));
  }
  if (b === 'plate' && !sp.hero) {                                // a pack and its two vents
    P(out, box(0.12 * H, 0.22 * H, 0.26 * H), ARMOUR, X(-0.17 * H), Y(hipY + 0.3), Z(0));
    for (const side of [-1, 1]) P(out, ball(0.06 * H, 6, 4), DARK, X(-0.19 * H), Y(hipY + 0.44), Z(side * 0.12 * H));
  }
  if (b === 'heavy') P(out, box(0.2 * H, 0.2 * H, 0.42 * H * wide), ARMOUR, X(-0.12 * H), Y(hipY + 0.36), Z(0));
  // arms and what they hold
  const armSlot = armoured ? ARMOUR : (b === 'brute' ? FLESH : CLOTH), ar = 0.052 * H * wide * (b === 'brute' ? 1.25 : 1);
  const R = [X(0), Y(shY - 0.04), Z(-shZ)], L = [X(0), Y(shY - 0.04), Z(shZ)];
  const arm = (sh, el, ha) => { limb(out, armSlot, sh, el, ar, ar * 0.9, 6); limb(out, armoured ? ARMOUR : armSlot, el, ha, ar * 0.95, ar * 0.85, 6); P(out, ball(ar * 1.05, 6, 4), DARK, ...ha); };
  const raise = [0.0, 0.18, -0.08, 0.1][v % 4];
  const melee = sp.melee && (sp.fighty || !sp.gun), gun = sp.gun && !(melee && sp.gun !== 'pistol' && sp.fighty);
  if (melee) {
    const two = sp.melee === 'spear' || (sp.melee === 'hammer' && b === 'heavy');
    if (two && !sp.gun) {                                          // both hands on the haft, held across the body
      const hr = [X(0.2 * H), Y(hipY + 0.12), Z(-0.12 * H)], hl = [X(0.24 * H), Y(hipY + 0.28), Z(0.1 * H)];
      arm(R, [X(0.08 * H), Y(hipY + 0.16), Z(-shZ * 1.05)], hr); arm(L, [X(0.12 * H), Y(hipY + 0.2), Z(shZ * 1.05)], hl);
      handWeapon(out, sp.melee, lerp(hr, hl, 0.5), [0.25, 0.93, 0.28], s, sp.hero || b === 'heavy');
    } else {
      const hr = [X(0.2 * H), Y(shY + 0.02 + raise), Z(-shZ * 1.2)];
      arm(R, [X(0.04 * H), Y(shY - 0.16 + raise * 0.5), Z(-shZ * 1.35)], hr);
      const up = sp.melee === 'spear' ? [0.18, 0.98, 0] : [0.55, 0.8 - raise, -0.1];
      const n = Math.hypot(...up);
      handWeapon(out, sp.melee, hr, [up[0] / n, up[1] / n, up[2] / n], s, sp.hero || b === 'heavy');
      const hl = [X(0.26 * H), Y(hipY + 0.2), Z(shZ * 0.9)];
      arm(L, [X(0.06 * H), Y(hipY + 0.16), Z(shZ * 1.2)], hl);
      if (sp.gun) handGun(out, sp.gun === 'pistol' ? 'pistol' : sp.gun, hl, [1, 0.05, 0], s, sp.gun === 'pistol' ? 1 : 0.8);
    }
  } else if (gun) {
    const heavyGun = sp.gun === 'cannon' || sp.gun === 'launcher' || sp.gun === 'rotary';
    if (sp.gun === 'launcher') {                                   // on the shoulder
      const hr = [X(0.14 * H), Y(shY + 0.03), Z(-shZ * 0.75)];
      arm(R, [X(0.1 * H), Y(shY - 0.14), Z(-shZ * 1.1)], hr); arm(L, [X(0.1 * H), Y(hipY + 0.2), Z(shZ * 1.1)], [X(0.2 * H), Y(shY - 0.02), Z(-shZ * 0.2)]);
      handGun(out, 'launcher', add(hr, [0, 0.06 * H, 0]), [1, 0.06, 0], s, 1);
    } else {
      const y = heavyGun ? hipY + 0.13 : hipY + 0.24 + raise * 0.3;
      const hr = [X(0.12 * H), Y(y), Z(-0.1 * H)], hl = [X(0.32 * H), Y(y + 0.02), Z(0.03 * H)];
      arm(R, [X(0.0), Y(y + 0.02), Z(-shZ * 1.15)], hr); arm(L, [X(0.16 * H), Y(y + 0.03), Z(shZ * 1.1)], hl);
      handGun(out, sp.gun, hr, [0.995, heavyGun ? 0.02 : 0.06, 0.08], s, heavyGun ? 1.15 : 1);
    }
  } else {
    arm(R, [X(0.02 * H), Y(hipY + 0.2), Z(-shZ * 1.2)], [X(0.08 * H), Y(hipY + 0.04), Z(-shZ * 1.1)]);
    arm(L, [X(0.02 * H), Y(hipY + 0.2), Z(shZ * 1.2)], [X(0.08 * H), Y(hipY + 0.04), Z(shZ * 1.1)]);
  }
  dress(out, sp, H, { X, Y, Z, hipY, shY, shZ, headY, wide, armoured, b, half });
  if (sp.wings) wings(out, [X(-0.1 * H), Y(shY), Z(0)], H * 0.95, CLOTH);
}
/* What marks one army's figures out from another's, past colour: a handful of small parts in one of
   five manners. Each manner is a general idea (spikes and crests, scrap and tusks, tall helms and
   plumes, plain soldiers, hats and coats) and none is taken from any maker's miniature. */
const MANNER = { 'WORLD EATERS': 'spiked', 'ORKS': 'scrap', 'ADEPTUS CUSTODES': 'gilded', 'ANATHEMA PSYKANA': 'gilded', 'AGENTS OF THE IMPERIUM': 'coated' };
function dress(out, sp, H, f) {
  const m = MANNER[sp.palette], { X, Y, Z, hipY, shY, shZ, headY, wide, armoured, b, half } = f;
  if (!m) return;
  if (m === 'spiked') {
    if (armoured) {
      // a ridge of plates over the crown, a rack of spikes on the back, a tabard from the belt
      for (let i = 0; i < 3; i++) P(out, box(0.05 * H, 0.07 * H - i * 0.012 * H, 0.022 * H), TRIM, X(0.05 * H - i * 0.05 * H), Y(headY + 0.11 - i * 0.008), Z(0), 0, 0, -0.25);
      for (const s of [-1, 0, 1]) P(out, cone(0.022 * H, 0.2 * H, 5), TRIM, X(-0.2 * H), Y(shY + 0.12 + (s ? 0 : 0.04)), Z(s * 0.1 * H), 0, 0, 0.35);
      if (!half) sheet(out, CLOTH, [[X(0.11 * H * wide), Y(hipY + 0.08), Z(-0.07 * H)], [X(0.11 * H * wide), Y(hipY + 0.08), Z(0.07 * H)],
                                    [X(0.15 * H), Y(0.2), Z(0.06 * H)], [X(0.15 * H), Y(0.16), Z(0)], [X(0.15 * H), Y(0.2), Z(-0.06 * H)]]);
      for (const s of [-1, 1]) P(out, cone(0.03 * H, 0.1 * H, 5), TRIM, X(0), Y(shY + 0.1), Z(s * shZ * 1.12), s * 0.5, 0, 0);
    } else if (b === 'brute') {
      for (const s of [-1, 1]) limb(out, TRIM, [X(0.04 * H), Y(headY + 0.06), Z(s * 0.07 * H)], [X(0.16 * H), Y(headY + 0.22), Z(s * 0.2 * H)], 0.035 * H, 0.008 * H, 5);
      for (let i = 0; i < 4; i++) P(out, cone(0.03 * H, 0.09 * H, 4), TRIM, X(-0.13 * H - i * 0.01 * H), Y(hipY + 0.42 - i * 0.09), Z(0), 0, 0, 1.1);
    } else {
      // a crest of hair, a strap of trophies, one spiked shoulder
      bar(out, CLOTH, [X(-0.06 * H), Y(headY + 0.07), Z(0)], [X(0.07 * H), Y(headY + 0.13), Z(0)], 0.1 * H, 0.02 * H);
      limb(out, TRIM, [X(0.1 * H * wide), Y(shY), Z(-shZ * 0.7)], [X(0.12 * H * wide), Y(hipY + 0.1), Z(shZ * 0.7)], 0.018 * H, 0.018 * H, 4);
      P(out, cone(0.03 * H, 0.1 * H, 5), DARK, X(0), Y(shY + 0.07), Z(shZ), 0.5, 0, 0);
    }
  } else if (m === 'scrap') {
    // tusks, one oversized shoulder plate bolted on, a pole and a plate behind a boss
    for (const s of [-1, 1]) P(out, cone(0.018 * H, 0.06 * H, 4), TRIM, X(0.13 * H), Y(headY - 0.03), Z(s * 0.05 * H));
    P(out, dome(0.16 * H * wide, 6), DARK, X(0), Y(shY), Z(shZ * 1.05), 0, 0, 0, 1, 0.8, 1.1);
    for (let i = 0; i < 3; i++) P(out, ball(0.018 * H, 4, 3), TRIM, X(0.1 * H - i * 0.1 * H), Y(shY + 0.06), Z(shZ * 1.3));
    if (sp.hero || b === 'brute' && !sp.small && sp.fighty && H > 2) {
      limb(out, DARK, [X(-0.16 * H), Y(hipY + 0.2), Z(0)], [X(-0.2 * H), Y(headY + 0.5), Z(0)], 0.02 * H, 0.02 * H, 5);
      P(out, box(0.03 * H, 0.2 * H, 0.26 * H), TRIM, X(-0.2 * H), Y(headY + 0.42), Z(0));
      for (const s of [-1, 1]) P(out, cone(0.03 * H, 0.1 * H, 4), DARK, X(-0.2 * H), Y(headY + 0.57), Z(s * 0.09 * H));
    }
  } else if (m === 'gilded') {
    // a tall helm and a plume; a cloak for everybody, a longer one for a captain
    if (armoured) {
      P(out, cone(0.075 * H, 0.2 * H, 8), ARMOUR, X(0.0), Y(headY + 0.15), Z(0));
      if (!sp.hero) limb(out, CLOTH, [X(-0.02 * H), Y(headY + 0.2), Z(0)], [X(-0.16 * H), Y(headY + 0.12), Z(0)], 0.03 * H, 0.012 * H, 5);
      P(out, box(0.02 * H, 0.14 * H, 0.14 * H), TRIM, X(0.14 * H * wide), Y(hipY + 0.28), Z(0));
    } else bar(out, CLOTH, [X(-0.03 * H), Y(headY + 0.08), Z(0)], [X(-0.12 * H), Y(headY + 0.26), Z(0)], 0.05 * H, 0.03 * H);
    if (!sp.hero && !half) sheet(out, CLOTH, [[X(-0.11 * H * wide), Y(shY + 0.02), Z(-shZ * 0.8)], [X(-0.11 * H * wide), Y(shY + 0.02), Z(shZ * 0.8)],
                                              [X(-0.2 * H), Y(0.3), Z(shZ * 0.9)], [X(-0.22 * H), Y(0.27), Z(0)], [X(-0.2 * H), Y(0.3), Z(-shZ * 0.9)]]);
  } else if (m === 'coated') {
    // a brimmed hat and the skirts of a long coat
    P(out, cyl(0.15 * H, 0.015 * H, 10), DARK, X(0.02 * H), Y(headY + 0.07), Z(0));
    P(out, cyl(0.085 * H, 0.08 * H, 8), DARK, X(0.02 * H), Y(headY + 0.11), Z(0));
    if (!half) for (const s of [-1, 1]) sheet(out, CLOTH, [[X(0.02 * H), Y(hipY + 0.1), Z(s * 0.14 * H * wide)], [X(-0.12 * H), Y(hipY + 0.1), Z(s * 0.1 * H)],
                                                           [X(-0.16 * H), Y(0.14), Z(s * 0.12 * H)], [X(0.04 * H), Y(0.16), Z(s * 0.17 * H * wide)]]);
  }
}
/** Two wings from a point on the back. */
function wings(out, root, span, slot) {
  for (const side of [-1, 1]) {
    const a = add(root, [0, 0, side * span * 0.1]), tip = add(root, [-span * 0.35, span * 0.85, side * span * 1.05]);
    const mid = add(root, [-span * 0.1, span * 0.55, side * span * 0.45]);
    limb(out, DARK, a, mid, span * 0.035, span * 0.028, 5); limb(out, DARK, mid, tip, span * 0.028, span * 0.012, 5);
    sheet(out, slot, [mid, tip, add(root, [-span * 0.5, span * 0.2, side * span * 0.95]), add(root, [-span * 0.42, -span * 0.1, side * span * 0.6]),
                      add(root, [-span * 0.2, -span * 0.12, side * span * 0.18]), a]);
  }
}
function foot(out, sp, r, v) {
  let H = sp.build === 'heavy' ? Math.min(2.3, 1.05 + r * 0.75) : sp.build === 'brute' ? Math.min(2.6, 0.62 + r * 1.2) : sp.build === 'light' ? 0.72 + r * 0.8 : 0.78 + r * 0.82;
  if (sp.small) H *= 0.74;
  baseDisc(out, r);
  humanoid(out, sp, sp.hero ? H * 1.08 : H, v, 0, BY, 0, false);
  return H * (sp.hero ? 1.3 : 1.12) + BY + (sp.wings ? H * 0.5 : 0);
}

/* ------------------------------------------------------------------ riders and beasts */
function quadruped(out, L, y0, slot, horned) {
  const h = L * 0.55;
  P(out, ball(L * 0.26, 8, 6), slot, 0, y0 + h, 0, 0, 0, 0, 1.7, 1, 1.05);
  P(out, ball(L * 0.2, 8, 6), slot, L * 0.42, y0 + h * 1.12, 0, 0, 0, 0, 1.2, 1, 1);
  P(out, box(L * 0.22, L * 0.16, L * 0.22), slot, L * 0.62, y0 + h * 0.98, 0);
  P(out, box(L * 0.1, L * 0.05, L * 0.2), TRIM, L * 0.72, y0 + h * 0.9, 0);
  for (const s of [-1, 1]) {
    if (horned) limb(out, TRIM, [L * 0.5, y0 + h * 1.28, s * L * 0.12], [L * 0.72, y0 + h * 1.55, s * L * 0.2], L * 0.035, L * 0.008, 5);
    for (const f of [-1, 1]) {
      const hip = [f * L * 0.3, y0 + h * 0.85, s * L * 0.2], knee = [f * L * 0.34 + L * 0.04, y0 + h * 0.42, s * L * 0.22];
      limb(out, slot, hip, knee, L * 0.09, L * 0.065, 6); limb(out, DARK, knee, [f * L * 0.3, y0, s * L * 0.22], L * 0.06, L * 0.07, 6);
    }
  }
  limb(out, slot, [-L * 0.4, y0 + h * 1.0, 0], [-L * 0.68, y0 + h * 0.7, 0], L * 0.05, L * 0.015, 5);
}
function rider(out, sp, r, v) {
  baseDisc(out, r);
  const L = r * 1.25;
  if (sp.kind === 'bike') {
    for (const f of [-1, 1]) { P(out, cyl(L * 0.3, L * 0.16, 12), DARK, f * L * 0.55, BY + L * 0.3, 0, Math.PI / 2); P(out, cyl(L * 0.14, L * 0.18, 8), TRIM, f * L * 0.55, BY + L * 0.3, 0, Math.PI / 2); }
    P(out, box(L * 0.95, L * 0.22, L * 0.26), ARMOUR, 0, BY + L * 0.42, 0);
    P(out, box(L * 0.3, L * 0.26, L * 0.5), ARMOUR, L * 0.5, BY + L * 0.52, 0, 0, 0, 0.35);
    P(out, box(L * 0.06, L * 0.06, L * 0.62), DARK, L * 0.42, BY + L * 0.78, 0);
    for (const s of [-1, 1]) { limb(out, TRIM, [-L * 0.2, BY + L * 0.3, s * L * 0.17], [-L * 0.75, BY + L * 0.36, s * L * 0.17], L * 0.035, L * 0.045, 6);
      handGun(out, sp.gun || 'rifle', [L * 0.5, BY + L * 0.42, s * L * 0.3], [1, 0, 0], L * 0.9, 1); }
    P(out, ball(L * 0.06, 6, 4), GLOW, L * 0.68, BY + L * 0.55, 0);
    humanoid(out, sp, L * 1.0, v, -L * 0.1, BY + L * 0.5, 0, true);
    return BY + L * 1.65;
  }
  if (sp.kind === 'hoverbike') {
    const y = BY + L * 0.55;
    P(out, cyl(L * 0.03, L * 0.55, 5), DARK, 0, BY + L * 0.27, 0);
    P(out, ball(L * 0.3, 8, 6), ARMOUR, L * 0.2, y, 0, 0, 0, 0, 2.6, 0.7, 0.9);
    P(out, cone(L * 0.16, L * 0.6, 6), ARMOUR, L * 1.05, y, 0, 0, 0, -Math.PI / 2);
    for (const s of [-1, 1]) { sheet(out, TRIM, [[L * 0.3, y, s * L * 0.2], [-L * 0.5, y + L * 0.05, s * L * 0.75], [-L * 0.75, y + L * 0.12, s * L * 0.7], [-L * 0.55, y, s * L * 0.2]]);
      P(out, cyl(L * 0.1, L * 0.3, 8), DARK, -L * 0.6, y, s * L * 0.2, 0, 0, Math.PI / 2); P(out, ball(L * 0.08, 6, 4), GLOW, -L * 0.77, y, s * L * 0.2); }
    handGun(out, sp.gun || 'rifle', [L * 0.6, y - L * 0.12, 0], [1, 0, 0], L, 1.1);
    humanoid(out, sp, L * 1.0, v, -L * 0.05, y + L * 0.08, 0, true);
    return y + L * 1.25;
  }
  quadruped(out, L * 1.35, BY, sp.build === 'brute' ? FLESH : ARMOUR, true);
  P(out, box(L * 0.5, L * 0.08, L * 0.5), CLOTH, -L * 0.05, BY + L * 1.02, 0);
  humanoid(out, sp, L * 1.05, v, -L * 0.05, BY + L * 1.04, 0, true);
  return BY + L * 2.15;
}
function beast(out, sp, r) { baseDisc(out, r); quadruped(out, r * 1.5, BY, FLESH, true); return BY + r * 1.5; }

/* ------------------------------------------------------------------ monsters */
function monster(out, sp, r, v) {
  baseDisc(out, r);
  const H = r * 2.1, Y = y => BY + y * H, fl = FLESH;
  for (const s of [-1, 1]) {                                       // three-part legs, hooves planted wide
    const z = s * H * 0.14, st = s * [0.05, -0.04, 0.02, 0][v % 4] * H;
    const hip = [0, Y(0.5), z], knee = [H * 0.14 + st, Y(0.3), z * 1.25], hock = [-H * 0.06 + st, Y(0.14), z * 1.3], hoof = [H * 0.05 + st, Y(0.0), z * 1.35];
    limb(out, fl, hip, knee, H * 0.085, H * 0.065, 7); limb(out, fl, knee, hock, H * 0.06, H * 0.045, 6); limb(out, DARK, hock, hoof, H * 0.045, H * 0.06, 6);
    P(out, ball(H * 0.075, 6, 4), ARMOUR, knee[0] + H * 0.02, knee[1], knee[2]);
  }
  P(out, ball(H * 0.15, 8, 6), fl, -H * 0.01, Y(0.53), 0, 0, 0, 0, 1, 0.8, 1.25);
  P(out, tcyl(H * 0.2, H * 0.12, H * 0.3, 8), fl, H * 0.03, Y(0.7), 0, 0, 0, -0.18, 0.9, 1, 1.25);
  P(out, box(H * 0.1, H * 0.16, H * 0.3), ARMOUR, H * 0.15, Y(0.73), 0, 0, 0, -0.18);
  P(out, box(H * 0.06, H * 0.05, H * 0.12), TRIM, H * 0.19, Y(0.6), 0);
  const head = [H * 0.1, Y(0.93), 0];
  P(out, ball(H * 0.085, 8, 6), fl, ...head, 0, 0, 0, 1.25, 1, 1);
  P(out, box(H * 0.1, H * 0.045, H * 0.11), DARK, head[0] + H * 0.08, head[1] - H * 0.04, 0);
  for (const s of [-1, 1]) {
    P(out, ball(H * 0.014, 5, 4), GLOW, head[0] + H * 0.09, head[1] + H * 0.015, s * H * 0.04);
    limb(out, TRIM, [head[0] - H * 0.01, head[1] + H * 0.05, s * H * 0.06], [head[0] + H * 0.02, head[1] + H * 0.2, s * H * 0.16], H * 0.028, H * 0.006, 5);
    const sh = [H * 0.03, Y(0.82), s * H * 0.27];
    P(out, dome(H * 0.12, 8), ARMOUR, sh[0], sh[1], sh[2]); P(out, cyl(H * 0.123, H * 0.018, 8), TRIM, sh[0], sh[1], sh[2]);
    limb(out, TRIM, [sh[0], sh[1] + H * 0.09, sh[2]], [sh[0] - H * 0.02, sh[1] + H * 0.2, sh[2] * 1.15], H * 0.025, H * 0.004, 5);
    const up = s < 0 ? [0.14, 0.1][v % 2] : -0.06;
    const el = [sh[0] + H * 0.05, sh[1] - H * 0.16 + up * H, sh[2] * 1.3], ha = [sh[0] + H * 0.24, sh[1] - H * 0.1 + up * 2 * H, sh[2] * 1.25];
    limb(out, fl, sh, el, H * 0.065, H * 0.055, 6); limb(out, fl, el, ha, H * 0.055, H * 0.05, 6); P(out, ball(H * 0.06, 6, 4), DARK, ...ha);
    const kind = sp.melee || 'claw', d = kind === 'claw' || kind === 'fist' ? [0.9, -0.1, 0] : (s < 0 ? [0.45, 0.89, -0.05] : [0.75, 0.6, 0.25]);
    const n = Math.hypot(...d);
    handWeapon(out, kind, ha, [d[0] / n, d[1] / n, d[2] / n], H * 0.78, true);
  }
  limb(out, fl, [-H * 0.1, Y(0.5), 0], [-H * 0.32, Y(0.3), 0], H * 0.06, H * 0.035, 6);
  limb(out, fl, [-H * 0.32, Y(0.3), 0], [-H * 0.5, Y(0.36), 0], H * 0.035, H * 0.01, 5);
  if (sp.wings) wings(out, [-H * 0.08, Y(0.8), 0], H * 0.62, FLESH);
  return BY + H * (sp.wings ? 1.4 : 1.12);
}
/** A great beast of burden with a fighting platform on its back. */
function behemoth(out, sp, r, v) {
  baseDisc(out, r);
  const L = r * 1.45;
  quadruped(out, L, BY, FLESH, true);
  const py = BY + L * 0.86;
  P(out, box(L * 0.95, L * 0.1, L * 0.62), ARMOUR, -L * 0.08, py, 0);
  for (const s of [-1, 1]) { P(out, box(L * 0.95, L * 0.18, L * 0.04), TRIM, -L * 0.08, py + L * 0.13, s * L * 0.3);
    limb(out, DARK, [L * 0.3, py - L * 0.05, s * L * 0.28], [L * 0.28, BY + L * 0.5, s * L * 0.3], L * 0.02, L * 0.02, 4); }
  P(out, box(L * 0.04, L * 0.18, L * 0.62), TRIM, -L * 0.55, py + L * 0.13, 0);
  P(out, tcyl(L * 0.13, L * 0.16, L * 0.16, 7), DARK, L * 0.12, py + L * 0.13, 0);
  mount(out, sp.bigGun ? 'cannon' : (sp.gun || 'launcher'), [L * 0.16, py + L * 0.24, 0], [1, 0.08, 0], L * 0.75);
  const crew = Object.assign({}, sp, { kind: 'foot', build: sp.build, hero: false, wings: false, melee: null, gun: 'rifle', fighty: false });
  humanoid(out, crew, L * 0.5, v, -L * 0.25, py + L * 0.05, -L * 0.14, false);
  humanoid(out, crew, L * 0.5, v + 1, -L * 0.38, py + L * 0.05, L * 0.12, false);
  return py + L * 0.75;
}

/* ------------------------------------------------------------------ machines */
function mount(out, kind, at, d, s) { handGun(out, kind || 'cannon', at, d, s, 1); }
/** The same five manners on a hull: spikes and a ram, stacks and teeth, banners, or aerials and a lamp. */
function dressHull(out, sp, r, L, Wd, hy, hh, top) {
  const m = MANNER[sp.palette];
  if (m === 'spiked') {
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) P(out, cone(r * 0.045, r * 0.26, 5), TRIM, -L * 0.3 + i * L * 0.17, top + r * 0.12, s * Wd * 0.3);
    P(out, box(r * 0.1, hh * 0.55, Wd * 0.9), DARK, L * 0.55, hy + hh * 0.12, 0, 0, 0, 0.35);
    for (let i = -2; i <= 2; i++) P(out, cone(r * 0.05, r * 0.2, 4), TRIM, L * 0.6, hy + hh * 0.18, i * Wd * 0.19, 0, 0, -1.3);
    for (const s of [-1, 1]) { limb(out, DARK, [-L * 0.42, top, s * Wd * 0.12], [-L * 0.44, top + r * 0.55, s * Wd * 0.12], r * 0.02, r * 0.02, 4);
      P(out, ball(r * 0.07, 6, 4), TRIM, -L * 0.44, top + r * 0.6, s * Wd * 0.12); }
  } else if (m === 'scrap') {
    for (const s of [-1, 1]) { limb(out, DARK, [-L * 0.4, top - r * 0.05, s * Wd * 0.2], [-L * 0.46, top + r * 0.6, s * Wd * 0.22], r * 0.07, r * 0.09, 6);
      P(out, box(r * 0.3, r * 0.24, r * 0.04), TRIM, L * 0.1 + s * L * 0.12, hy + hh * 0.6, s * Wd * 0.33, 0, 0, s * 0.2); }
    P(out, box(r * 0.12, hh * 0.7, Wd * 1.0), DARK, L * 0.56, hy + hh * 0.15, 0, 0, 0, 0.25);
    for (let i = -3; i <= 3; i++) P(out, cone(r * 0.06, r * 0.18, 4), TRIM, L * 0.6, hy + hh * 0.5, i * Wd * 0.14, 0, 0, -0.6);
  } else if (m === 'gilded') {
    for (const s of [-1, 1]) { limb(out, TRIM, [-L * 0.36, top, s * Wd * 0.26], [-L * 0.36, top + r * 0.7, s * Wd * 0.26], r * 0.02, r * 0.02, 4);
      sheet(out, CLOTH, [[-L * 0.36, top + r * 0.7, s * Wd * 0.26], [-L * 0.36, top + r * 0.3, s * Wd * 0.26], [-L * 0.52, top + r * 0.36, s * Wd * 0.26], [-L * 0.5, top + r * 0.68, s * Wd * 0.26]]); }
  } else {
    limb(out, DARK, [-L * 0.3, top, Wd * 0.24], [-L * 0.34, top + r * 0.7, Wd * 0.24], r * 0.012, r * 0.008, 4);
    P(out, box(r * 0.1, r * 0.1, r * 0.12), TRIM, L * 0.22, top + r * 0.06, -Wd * 0.22); P(out, ball(r * 0.045, 6, 4), GLOW, L * 0.28, top + r * 0.06, -Wd * 0.22);
    P(out, box(L * 0.2, r * 0.1, Wd * 0.16), DARK, -L * 0.3, top + r * 0.05, -Wd * 0.18);
  }
}
function tank(out, sp, r) {
  const L = r * 2.05, Wd = r * 1.28, y0 = 0, th = r * 0.42;       // no base: it stands on its tracks
  for (const s of [-1, 1]) {
    const z = s * Wd * 0.42;
    P(out, box(L * 0.8, th, Wd * 0.2), DARK, 0, y0 + th / 2, z);
    for (const f of [-1, 1]) P(out, cyl(th / 2, Wd * 0.2, 10), DARK, f * L * 0.4, y0 + th / 2, z, Math.PI / 2);
    for (let i = 0; i < 5; i++) P(out, cyl(th * 0.3, Wd * 0.22, 8), TRIM, (i - 2) * L * 0.18, y0 + th * 0.42, z, Math.PI / 2);
    P(out, box(L * 0.84, th * 0.18, Wd * 0.24), ARMOUR, 0, y0 + th * 1.02, z);
  }
  const hy = y0 + th * 0.55, hh = r * 0.5;
  P(out, box(L * 0.86, hh, Wd * 0.62), ARMOUR, -L * 0.02, hy + hh / 2, 0);
  P(out, box(L * 0.24, hh * 0.9, Wd * 0.62), ARMOUR, L * 0.4, hy + hh * 0.42, 0, 0, 0, -0.55);
  P(out, box(L * 0.03, hh * 0.3, Wd * 0.5), TRIM, L * 0.5, hy + hh * 0.2, 0, 0, 0, -0.55);
  for (const s of [-1, 1]) { P(out, ball(r * 0.06, 6, 4), GLOW, L * 0.47, hy + hh * 0.55, s * Wd * 0.22);
    limb(out, DARK, [-L * 0.38, hy + hh * 0.7, s * Wd * 0.26], [-L * 0.48, hy + hh * 1.25, s * Wd * 0.26], r * 0.05, r * 0.06, 6); }
  const top = hy + hh;
  dressHull(out, sp, r, L, Wd, hy, hh, top);
  if (sp.transport) {
    P(out, box(L * 0.5, r * 0.06, Wd * 0.46), TRIM, -L * 0.08, top + r * 0.03, 0);
    P(out, cyl(r * 0.2, r * 0.07, 10), DARK, L * 0.18, top + r * 0.035, 0);
    for (const s of [-1, 1]) { P(out, box(L * 0.26, hh * 0.72, r * 0.03), TRIM, -L * 0.02, hy + hh * 0.5, s * Wd * 0.315);
      P(out, box(L * 0.03, hh * 0.1, r * 0.05), DARK, L * 0.06, hy + hh * 0.5, s * Wd * 0.33); }
    P(out, box(r * 0.04, hh * 0.8, Wd * 0.44), TRIM, -L * 0.455, hy + hh * 0.48, 0);
    limb(out, DARK, [L * 0.18, top + r * 0.07, 0], [L * 0.18, top + r * 0.22, 0], r * 0.03, r * 0.03, 5);
    mount(out, sp.gun === 'cannon' ? 'rotary' : (sp.gun || 'rotary'), [L * 0.16, top + r * 0.24, 0], [1, 0, 0], r * 0.8);
    return top + r * 0.4;
  }
  const ty = top + r * 0.16;
  P(out, tcyl(r * 0.42, r * 0.5, r * 0.32, 8), ARMOUR, -L * 0.04, ty, 0, 0, Math.PI / 8);
  P(out, cyl(r * 0.16, r * 0.06, 8), DARK, -L * 0.1, ty + r * 0.19, r * 0.16);
  P(out, box(r * 0.3, r * 0.26, r * 0.44), TRIM, r * 0.38 - L * 0.04, ty, 0);
  mount(out, sp.bigGun ? 'cannon' : (sp.gun || 'cannon'), [r * 0.45 - L * 0.04, ty, 0], [1, 0.03, 0], r * (sp.bigGun ? 1.75 : 1.25));
  if (sp.guns >= 3) for (const s of [-1, 1]) { P(out, box(r * 0.3, r * 0.26, r * 0.2), ARMOUR, L * 0.1, hy + hh * 0.5, s * Wd * 0.38);
    mount(out, 'rotary', [L * 0.16, hy + hh * 0.5, s * Wd * 0.42], [1, 0, 0], r * 0.8); }
  return ty + r * 0.35;
}
function skimmer(out, sp, r) {
  baseDisc(out, Math.min(r, 1.2));
  const L = r * 1.9, y = BY + r * 0.75;
  P(out, cyl(r * 0.04, r * 0.75, 5), DARK, 0, BY + r * 0.37, 0);
  P(out, ball(r * 0.5, 10, 6), ARMOUR, 0, y, 0, 0, 0, 0, 1.9, 0.5, 1.15);
  P(out, box(L * 0.3, r * 0.2, r * 0.5), ARMOUR, L * 0.36, y - r * 0.02, 0, 0, 0, -0.2);
  P(out, ball(r * 0.24, 8, 5), GLOW, L * 0.12, y + r * 0.2, 0, 0, 0, 0, 1.5, 0.7, 0.9);
  for (const s of [-1, 1]) {
    P(out, box(L * 0.5, r * 0.12, r * 0.28), ARMOUR, -L * 0.08, y - r * 0.05, s * r * 0.72);
    P(out, cyl(r * 0.17, r * 0.4, 8), DARK, -L * 0.36, y, s * r * 0.72, 0, 0, Math.PI / 2); P(out, ball(r * 0.13, 6, 4), GLOW, -L * 0.48, y, s * r * 0.72);
    P(out, cyl(r * 0.16, r * 0.05, 8), GLOW, L * 0.1, y - r * 0.26, s * r * 0.5);
    mount(out, sp.gun || 'rotary', [L * 0.12, y - r * 0.08, s * r * 0.95], [1, 0, 0], r * 0.9);
  }
  if (sp.bigGun) { P(out, box(r * 0.4, r * 0.2, r * 0.4), TRIM, -L * 0.1, y + r * 0.32, 0); mount(out, 'cannon', [-L * 0.02, y + r * 0.34, 0], [1, 0.04, 0], r * 1.3); }
  return y + r * 0.75;
}
function flyer(out, sp, r) {
  baseDisc(out, Math.min(r * 0.5, 1.2));
  const L = r * 1.9, y = 2.3;
  P(out, cyl(0.06, y - BY, 6), DARK, 0, BY + (y - BY) / 2, 0);
  P(out, ball(r * 0.28, 10, 6), ARMOUR, 0, y, 0, 0, 0, 0, 3.3, 0.8, 0.9);
  P(out, cone(r * 0.2, L * 0.3, 8), ARMOUR, L * 0.58, y, 0, 0, 0, -Math.PI / 2);
  P(out, ball(r * 0.17, 8, 5), GLOW, L * 0.26, y + r * 0.14, 0, 0, 0, 0, 1.9, 0.75, 0.8);
  for (const s of [-1, 1]) {
    sheet(out, ARMOUR, [[L * 0.22, y, s * r * 0.2], [-L * 0.18, y + r * 0.03, s * r * 1.25], [-L * 0.36, y + r * 0.03, s * r * 1.25], [-L * 0.3, y, s * r * 0.2]]);
    sheet(out, TRIM, [[-L * 0.18, y + r * 0.035, s * r * 1.25], [-L * 0.36, y + r * 0.035, s * r * 1.25], [-L * 0.34, y + r * 0.2, s * r * 1.3]]);
    P(out, cyl(r * 0.12, L * 0.34, 8), DARK, -L * 0.3, y - r * 0.05, s * r * 0.3, 0, 0, Math.PI / 2); P(out, ball(r * 0.1, 6, 4), GLOW, -L * 0.48, y - r * 0.05, s * r * 0.3);
    sheet(out, ARMOUR, [[-L * 0.34, y + r * 0.1, s * r * 0.1], [-L * 0.5, y + r * 0.62, s * r * 0.3], [-L * 0.58, y + r * 0.62, s * r * 0.3], [-L * 0.52, y + r * 0.1, s * r * 0.1]]);
    mount(out, sp.gun || 'rotary', [L * 0.1, y - r * 0.12, s * r * 0.55], [1, 0, 0], r * 0.8);
  }
  if (sp.bigGun) mount(out, 'cannon', [L * 0.2, y - r * 0.24, 0], [1, 0, 0], r * 1.1);
  return y + r * 0.75;
}
/** One machine leg from a hip, with a clawed foot. */
function mechLeg(out, hip, knee, ankle, fat) {
  limb(out, ARMOUR, hip, knee, fat, fat * 0.8, 6); P(out, ball(fat * 1.05, 6, 4), DARK, ...knee);
  limb(out, ARMOUR, knee, ankle, fat * 0.8, fat * 0.65, 6);
  P(out, box(fat * 3.2, fat * 0.9, fat * 2.4), DARK, ankle[0] + fat * 0.5, ankle[1] - fat * 0.2, ankle[2]);
  P(out, box(fat * 0.5, fat * 0.5, fat * 2.6), TRIM, ankle[0] + fat * 2.0, ankle[1] - fat * 0.4, ankle[2]);
}
function armWeapon(out, sp, sh, side, s, useGun) {
  const el = [sh[0] + s * 0.12, sh[1] - s * 0.22, sh[2] + side * s * 0.06], ha = [sh[0] + s * 0.42, sh[1] - s * 0.26, sh[2] + side * s * 0.04];
  limb(out, ARMOUR, sh, el, s * 0.1, s * 0.09, 6); P(out, ball(s * 0.1, 6, 4), DARK, ...el); limb(out, DARK, el, ha, s * 0.09, s * 0.1, 6);
  if (useGun) mount(out, sp.bigGun ? 'cannon' : (sp.gun || 'rotary'), ha, [1, 0, 0], s * 1.5);
  else handWeapon(out, sp.melee || 'fist', ha, sp.melee === 'claw' || sp.melee === 'fist' || !sp.melee ? [1, -0.05, 0] : [0.55, 0.83, 0], s * 1.6, true);
}
function mech(out, sp, r, v) {
  baseDisc(out, r);
  const s = r * 1.2, hy = BY + s * 0.95, st = [0.12, -0.1, 0.05, 0][v % 4] * s;
  for (const side of [-1, 1]) mechLeg(out, [0, hy, side * s * 0.4], [-s * 0.16 + side * st * 0.5, BY + s * 0.55, side * s * 0.5], [side * st, BY + s * 0.18, side * s * 0.5], s * 0.11);
  P(out, box(s * 0.5, s * 0.22, s * 0.7), DARK, 0, hy, 0);
  P(out, box(s * 0.85, s * 0.75, s * 0.95), ARMOUR, s * 0.02, hy + s * 0.5, 0);
  P(out, box(s * 0.3, s * 0.5, s * 0.8), ARMOUR, s * 0.42, hy + s * 0.42, 0, 0, 0, -0.3);
  P(out, box(s * 0.05, s * 0.09, s * 0.4), GLOW, s * 0.52, hy + s * 0.62, 0);
  P(out, box(s * 0.9, s * 0.08, s * 1.0), TRIM, 0, hy + s * 0.9, 0);
  for (const side of [-1, 1]) { limb(out, DARK, [-s * 0.36, hy + s * 0.8, side * s * 0.25], [-s * 0.42, hy + s * 1.25, side * s * 0.25], s * 0.07, s * 0.08, 6);
    P(out, box(s * 0.45, s * 0.42, s * 0.3), ARMOUR, 0, hy + s * 0.6, side * s * 0.64);
    armWeapon(out, sp, [s * 0.05, hy + s * 0.58, side * s * 0.72], side, s * 0.8, side < 0 ? !!sp.gun && !(sp.fighty && !sp.bigGun) : !!sp.gun && !sp.melee); }
  return hy + s * 1.35;
}
function crawler(out, sp, r, v) {
  baseDisc(out, r);
  const s = r * 0.95, hy = BY + s * 0.75;
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1, k = (i % 3) - 1, a = k * 0.75 + (side < 0 ? 0 : 0), lift = ((i + v) % 3 === 0) ? s * 0.08 : 0;
    const hip = [k * s * 0.32, hy, side * s * 0.4], knee = [k * s * 0.55 + Math.sin(a) * s * 0.2, hy + s * 0.55, side * s * 0.95], footp = [k * s * 0.8, BY + lift + s * 0.05, side * s * 1.25];
    limb(out, ARMOUR, hip, knee, s * 0.1, s * 0.08, 6); P(out, ball(s * 0.11, 6, 4), DARK, ...knee); limb(out, ARMOUR, knee, footp, s * 0.085, s * 0.04, 6);
    P(out, cone(s * 0.07, s * 0.16, 5), TRIM, footp[0], footp[1] + s * 0.02, footp[2], Math.PI);
  }
  P(out, ball(s * 0.55, 10, 6), ARMOUR, -s * 0.05, hy + s * 0.15, 0, 0, 0, 0, 1.3, 0.62, 1.0);
  P(out, box(s * 0.5, s * 0.3, s * 0.7), ARMOUR, s * 0.5, hy + s * 0.05, 0, 0, 0, -0.25);
  P(out, box(s * 0.05, s * 0.07, s * 0.36), GLOW, s * 0.74, hy + s * 0.1, 0);
  P(out, tcyl(s * 0.3, s * 0.38, s * 0.3, 8), ARMOUR, -s * 0.1, hy + s * 0.6, 0);
  P(out, cyl(s * 0.4, s * 0.05, 8), TRIM, -s * 0.1, hy + s * 0.46, 0);
  mount(out, 'cannon', [s * 0.15, hy + s * 0.62, 0], [1, 0.05, 0], s * 1.55);
  for (const side of [-1, 1]) { limb(out, DARK, [-s * 0.45, hy + s * 0.45, side * s * 0.3], [-s * 0.55, hy + s * 1.0, side * s * 0.3], s * 0.06, s * 0.075, 6);
    const sh = [s * 0.55, hy + s * 0.12, side * s * 0.42], el = [s * 0.95, hy + s * 0.32, side * s * 0.6], ha = [s * 1.3, hy + s * 0.02, side * s * 0.5];
    limb(out, ARMOUR, sh, el, s * 0.09, s * 0.08, 6); P(out, ball(s * 0.1, 6, 4), DARK, ...el); limb(out, DARK, el, ha, s * 0.08, s * 0.09, 6);
    handWeapon(out, sp.melee === 'axe' || sp.melee === 'blade' ? sp.melee : 'claw', ha, [0.92, -0.38, 0], s * 1.35, true); }
  if (sp.guns >= 3) mount(out, sp.gun === 'cannon' ? 'rotary' : (sp.gun || 'rotary'), [s * 0.6, hy - s * 0.12, 0], [1, 0, 0], s * 0.9);
  return hy + s * 1.15;
}
function engine(out, sp, r, v) {
  baseDisc(out, r);
  const s = r * 0.7, hy = BY + s * 1.55, st = [0.16, -0.12, 0.06, 0][v % 4] * s;
  for (const side of [-1, 1]) {
    mechLeg(out, [0, hy, side * s * 0.5], [s * 0.14 + side * st * 0.4, BY + s * 0.85, side * s * 0.6], [side * st, BY + s * 0.24, side * s * 0.62], s * 0.15);
    P(out, box(s * 0.3, s * 0.6, s * 0.4), ARMOUR, s * 0.2 + side * st * 0.4, BY + s * 1.15, side * s * 0.6, 0, 0, 0.12);
    P(out, box(s * 0.05, s * 0.5, s * 0.3), TRIM, s * 0.36 + side * st * 0.4, BY + s * 1.15, side * s * 0.6, 0, 0, 0.12);
  }
  P(out, box(s * 0.6, s * 0.3, s * 0.95), DARK, 0, hy, 0);
  P(out, box(s * 0.25, s * 0.45, s * 0.5), ARMOUR, s * 0.3, hy - s * 0.25, 0);
  P(out, box(s * 0.9, s * 0.9, s * 1.25), ARMOUR, -s * 0.02, hy + s * 0.65, 0);
  P(out, box(s * 0.35, s * 0.55, s * 0.8), ARMOUR, s * 0.5, hy + s * 0.55, 0, 0, 0, -0.3);
  P(out, ball(s * 0.75, 10, 5), ARMOUR, -s * 0.12, hy + s * 1.02, 0, 0, 0, 0, 0.95, 0.5, 1.2);
  P(out, cyl(s * 0.86, s * 0.05, 12), TRIM, -s * 0.12, hy + s * 1.02, 0, 0, 0, 0, 0.95, 1, 1.2);
  P(out, box(s * 0.36, s * 0.3, s * 0.34), DARK, s * 0.55, hy + s * 0.95, 0);
  P(out, box(s * 0.06, s * 0.08, s * 0.26), GLOW, s * 0.74, hy + s * 0.98, 0);
  for (const side of [-1, 1]) {
    limb(out, DARK, [-s * 0.5, hy + s * 1.0, side * s * 0.35], [-s * 0.62, hy + s * 1.7, side * s * 0.35], s * 0.09, s * 0.11, 6);
    const sh = [s * 0.05, hy + s * 0.95, side * s * 0.95];
    P(out, ball(s * 0.38, 8, 5), ARMOUR, sh[0], sh[1] + s * 0.05, sh[2], 0, 0, 0, 1.15, 0.7, 0.9);
    P(out, box(s * 0.1, s * 0.75, s * 0.75), ARMOUR, sh[0] - s * 0.1, sh[1] - s * 0.25, sh[2] + side * s * 0.38);
    P(out, box(s * 0.12, s * 0.3, s * 0.3), CLOTH, sh[0] - s * 0.1, sh[1] - s * 0.2, sh[2] + side * s * 0.45);
    armWeapon(out, sp, [sh[0], sh[1] - s * 0.1, sh[2]], side, s * 1.05, side < 0 ? !!sp.gun && !(sp.fighty && !sp.bigGun && sp.guns < 2) : !!sp.gun && (!sp.melee || sp.guns >= 2 && !sp.fighty));
  }
  if (sp.guns >= 3) { P(out, box(s * 0.5, s * 0.3, s * 0.5), DARK, -s * 0.25, hy + s * 1.5, 0); mount(out, 'launcher', [-s * 0.1, hy + s * 1.52, 0], [1, 0.15, 0], s * 1.1); }
  return hy + s * 1.8;
}

/* ------------------------------------------------------------------ baking */
const BUILD = { foot, rider, bike: rider, hoverbike: rider, beast, monster, behemoth, tank, skimmer, flyer, mech, crawler, engine };
const CACHE = new Map();
export const VARIANTS = 4;

/** One figure as flat arrays per slot: { pos: [Float32Array x SLOTS], nor: [...], top }. Cached. */
export function template(spec, r, variant) {
  const key = spec.key + '|' + r.toFixed(3) + '|' + (variant % VARIANTS);
  let t = CACHE.get(key);
  if (t) return t;
  const parts = [];
  (BUILD[spec.kind] || foot)(parts, spec, r, variant % VARIANTS);
  const pos = Array.from({ length: SLOTS }, () => []), nor = Array.from({ length: SLOTS }, () => []);
  let top = 0;                                       // the height a figure reports is the height it is
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    g.applyMatrix4(p.m);
    const a = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < a.length; i++) { pos[p.slot].push(a[i]); nor[p.slot].push(n[i]); if (i % 3 === 1 && a[i] > top) top = a[i]; }
    if (g !== p.geo) g.dispose();
    p.geo.dispose();
  }
  t = { pos: pos.map(a => new Float32Array(a)), nor: nor.map(a => new Float32Array(a)), top };
  CACHE.set(key, t);
  return t;
}

/** Many placed figures -> one geometry, a group per slot. `instances`: [{ tpl, m: Matrix4 }] (rotation and translation only). */
export function assemble(instances) {
  const counts = new Array(SLOTS).fill(0);
  for (const it of instances) for (let s = 0; s < SLOTS; s++) counts[s] += it.tpl.pos[s].length;
  const total = counts.reduce((a, b) => a + b, 0), P3 = new Float32Array(total), N3 = new Float32Array(total);
  const out = new THREE.BufferGeometry();
  let o = 0;
  for (let s = 0; s < SLOTS; s++) {
    if (!counts[s]) continue;
    out.addGroup(o / 3, counts[s] / 3, s);
    for (const it of instances) {
      const e = it.m.elements, a = it.tpl.pos[s], n = it.tpl.nor[s];
      for (let i = 0; i < a.length; i += 3, o += 3) {
        const x = a[i], y = a[i + 1], z = a[i + 2], nx = n[i], ny = n[i + 1], nz = n[i + 2];
        P3[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; P3[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P3[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        N3[o] = e[0] * nx + e[4] * ny + e[8] * nz; N3[o + 1] = e[1] * nx + e[5] * ny + e[9] * nz; N3[o + 2] = e[2] * nx + e[6] * ny + e[10] * nz;
      }
    }
  }
  out.setAttribute('position', new THREE.BufferAttribute(P3, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N3, 3));
  return out;
}

/** The eight materials for an owner and a palette. `std` makes a MeshStandardMaterial; `ownerColour` is the ring. */
export function materials(std, key, ownerColour) {
  const c = palette(key);
  return [
    std({ color: 0x17181a, roughness: 0.75 }),
    std({ color: c[0], roughness: 0.5, metalness: 0.25 }),
    std({ color: c[1], roughness: 0.38, metalness: 0.7 }),
    std({ color: c[2], roughness: 0.7, metalness: 0.35 }),
    std({ color: c[3], emissive: c[3], emissiveIntensity: 0.9, roughness: 0.4 }),
    std({ color: c[4], roughness: 0.8 }),
    std({ color: c[5], roughness: 0.9 }),
    std({ color: ownerColour, emissive: ownerColour, emissiveIntensity: 0.35, roughness: 0.5 }),
  ];
}
/** True for the kinds that do not turn to face individually (one big model, or a machine). */
export const isBig = spec => spec.kind !== 'foot' && spec.kind !== 'beast';
