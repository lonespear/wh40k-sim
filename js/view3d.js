/* =====================================================================
   view3d.js — the battlefield in three dimensions
   ---------------------------------------------------------------------
   The same table js/render.js draws, from the same Game object, with the
   vertical dimension the engine already models made visible:

       dense   a ruin wall at Game.featureHeight (5"), and its upper floor
               where Game.decksOf says one exists, at FIRST_FLOOR (3")
       light   a barricade at STEP_OVER (2")
       exposed rubble on the plate

   NOTHING HERE DECIDES A HEIGHT. Every number comes from the engine, so
   a wall that looks tall enough to hide a unit is one hasLos treats that
   way. What IS invented is surface detail -- the window openings and the
   broken top line of a ruin are a painted pattern, not data, and a gap
   in a wall here says nothing about the gap in a real piece of terrain.

   THIS FILE HOLDS NO GAME STATE AND MAKES NO RULINGS. Selection, valid
   targets, the move ghost and the ruler all live on the Renderer exactly
   as before; this reads them. A click is turned into a board position
   and handed to the same two functions the canvas calls (boardHover and
   boardClick in js/ui.js), so a move made in 3D is the same engine call
   as one made flat, and there is no second path to keep in step.

   Units are the engine's own derived model positions (Game.modelPoints)
   on bases of the datasheet's size. The figures are generic shapes by
   keyword -- a trooper, a rider, a walker, a tank. No miniature is
   modelled.

   It is an ES module, loaded on demand by the 3D button, so a page that
   never presses it loads nothing extra and the headless tests never see
   it. three.js and OrbitControls are vendored in ../vendor (MIT).
   ===================================================================== */

import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';

const IN = 1 / 25.4;
const OWNER = [
  { body: 0x2f6fc4, trim: 0xc7ced6, line: 0x3d7fd6, label: 'rgba(38,84,150,0.92)' },
  { body: 0xb0342a, trim: 0xcaa24a, line: 0xc0392b, label: 'rgba(150,40,32,0.92)' },
];
const GOLD = 0xc9a227, HILITE = 0xffd95e;

/* ------------------------------------------------------------------ small helpers */
function rng(seed) {                       // deterministic, so a board always looks the same
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }
function centroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], f = p.x * q.y - q.x * p.y;
    a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
  }
  return Math.abs(a) < 1e-9 ? { x: poly[0].x, y: poly[0].y } : { x: cx / (3 * a), y: cy / (3 * a) };
}
function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/* ------------------------------------------------------------------ painted textures */
function canvasTex(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function speckle(g, w, h, r, n, lo, hi, alpha) {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(lo + r() * (hi - lo));
    g.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
  }
}
function matTexture() {
  return canvasTex(1396, 1024, (g, w, h) => {
    const r = rng(7);
    g.fillStyle = '#464b48'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {                       // large soft stains
      const x = r() * w, y = r() * h, rad = 30 + r() * 120, v = Math.floor(50 + r() * 50);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(${v},${v + 4},${v},0.16)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    speckle(g, w, h, r, 26000, 40, 120, 0.22);
    g.strokeStyle = 'rgba(20,22,21,0.35)'; g.lineWidth = 1.2;   // cracks
    for (let i = 0; i < 70; i++) {
      let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 70; y += (r() - 0.5) * 70; g.lineTo(x, y); }
      g.stroke();
    }
  });
}
/** A ruined wall face, 8" wide by the wall's height: panel joints, window openings and a broken top line. */
function ruinTexture(seed) {
  return canvasTex(512, 320, (g, w, h) => {
    const r = rng(seed);
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgb(132,136,132)'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 9000, 60, 200, 0.16);
    for (let y = 0; y < h; y += 40) { g.fillStyle = 'rgba(30,32,30,0.28)'; g.fillRect(0, y, w, 2); }     // courses
    for (let x = 0; x < w; x += 64) { g.fillStyle = 'rgba(30,32,30,0.22)'; g.fillRect(x, 0, 2, h); }      // panel joints
    g.fillStyle = 'rgba(25,20,15,0.30)'; g.fillRect(0, h - 26, w, 26);                                    // grime at the foot
    for (let i = 0; i < 40; i++) { const x = r() * w; g.fillStyle = 'rgba(40,30,22,0.10)'; g.fillRect(x, r() * h * 0.5, 2 + r() * 4, 40 + r() * 140); }
    // openings, punched through. Surface detail only: see the header.
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
    for (const row of [0.30, 0.62]) {
      for (let x = 20; x < w - 20; x += 64) {
        if (r() < 0.6) {
          const ww = 26, wh = 50, top = h * row - wh / 2 + (r() - 0.5) * 6;
          g.beginPath(); g.moveTo(x, top + wh); g.lineTo(x, top + 12);
          g.quadraticCurveTo(x + ww / 2, top - 8, x + ww, top + 12); g.lineTo(x + ww, top + wh); g.closePath(); g.fill();
        }
      }
    }
    // the broken top: everything above a jagged line is gone. The line tiles (it ends where it starts).
    const y0 = h * (0.04 + r() * 0.1);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, y0);
    let x = 0;
    while (x < w - 24) { x += 10 + r() * 34; g.lineTo(Math.min(x, w - 12), h * (0.02 + r() * 0.3)); }
    g.lineTo(w, y0); g.lineTo(w, 0); g.closePath(); g.fill();
    g.globalCompositeOperation = 'source-over';
  });
}
function metalTexture(seed, rgb) {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 5000, 30, 170, 0.18);
    for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(120,62,24,0.20)'; g.fillRect(r() * w, r() * h, 3 + r() * 10, 20 + r() * 80); }   // rust runs
    for (let y = 0; y < h; y += 64) { g.fillStyle = 'rgba(0,0,0,0.30)'; g.fillRect(0, y, w, 2); }
    for (let x = 8; x < w; x += 32) for (let y = 8; y < h; y += 64) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); } // rivets
  });
}

/* A text tag that faces the camera and keeps ONE SIZE ON SCREEN: `px` tall however far the
   camera is, so names stay readable with the whole table in view and do not fill the screen at
   eye level. One canvas per tag, redrawn in place when its words change, so a label that updates
   every mouse move (the ruler, the move ghost) costs no new texture. */
function makeTag(px) {
  const c = document.createElement('canvas'), tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  sprite.renderOrder = 10; sprite.userData.px = px; sprite.userData.aspect = 1;
  let last = '';
  sprite.userData.set = (text, bg, fg) => {
    const k = text + '|' + bg + '|' + fg;
    if (k === last) return;
    last = k;
    const pad = 12, fs = 40, font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    let g = c.getContext('2d'); g.font = font;
    c.width = Math.ceil(g.measureText(text).width) + pad * 2; c.height = fs + pad * 2;
    g = c.getContext('2d');                 // resizing resets the context, so the font is set again
    g.font = font; g.textBaseline = 'middle';
    const w = c.width, h = c.height, rr = 12;
    g.fillStyle = bg; g.beginPath();
    g.moveTo(rr, 0); g.arcTo(w, 0, w, h, rr); g.arcTo(w, h, 0, h, rr); g.arcTo(0, h, 0, 0, rr); g.arcTo(0, 0, w, 0, rr); g.fill();
    g.fillStyle = fg || '#fff'; g.fillText(text, pad, h / 2 + 2);
    tex.dispose(); tex.needsUpdate = true;
    sprite.userData.aspect = w / h;
  };
  /** Called every frame: `k` is one screen pixel in this sprite's units (see frame()). */
  sprite.userData.fit = k => sprite.scale.set(px * k * sprite.userData.aspect, px * k, 1);
  sprite.userData.dispose = () => { tex.dispose(); sprite.material.dispose(); };
  return sprite;
}

/* ------------------------------------------------------------------ figures
   A figure is a list of parts, each a geometry, a material slot and a placement. A whole unit's
   parts are merged into ONE mesh (three material groups), so forty units cost about as many draw
   calls as forty units, not as many as four hundred models. Slots: 0 base, 1 body, 2 trim. */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
function part(out, at, geo, slot, x, y, z, rx, ry, rz) {
  _e.set(rx || 0, ry || 0, rz || 0); _q.setFromEuler(_e); _p.set(x || 0, y || 0, z || 0);
  out.push({ geo, slot, m: new THREE.Matrix4().compose(_p, _q, _s).premultiply(at) });
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, seg) => new THREE.CylinderGeometry(r, r, h, seg || 18);
const cap = (r, len) => new THREE.CapsuleGeometry(r, Math.max(0.01, len), 4, 10);
const ball = r => new THREE.SphereGeometry(r, 12, 8);

/** What to draw for a datasheet, from its keywords. Generic by design: see the header. */
function kindOf(def) {
  const kw = (def && def.kw) || [], has = k => kw.includes(k);
  if (has('AIRCRAFT')) return 'flyer';
  if (has('TITANIC')) return 'titan';
  if (has('VEHICLE')) return has('WALKER') ? 'walker' : 'tank';
  if (has('MONSTER')) return 'monster';
  if (has('MOUNTED') || has('BEASTS')) return 'mounted';
  if (has('CHARACTER')) return 'hero';
  return ((def && def.base) || 32) >= 40 ? 'elite' : 'inf';
}
/** Height of a figure above the table, for labels, picking and the eye-level camera. */
function heightOf(kind, r) {
  return kind === 'titan' ? r * 2.5 : kind === 'monster' ? r * 2.9 + 0.2 : kind === 'walker' ? r * 1.15
       : kind === 'tank' ? r * 0.95 : kind === 'flyer' ? r * 0.9 + 2.2 : kind === 'mounted' ? r * 2.1 + 0.2
       : kind === 'elite' ? 1.9 : kind === 'hero' ? 2.1 : 1.45;
}
function figure(out, at, kind, r) {
  if (kind === 'tank') {
    part(out, at, box(r * 2.05, r * 0.55, r * 1.2), 1, 0, r * 0.42);
    part(out, at, box(r * 1.15, r * 0.24, r * 0.95), 1, -r * 0.2, r * 0.81);
    for (const s of [-1, 1]) part(out, at, box(r * 2.15, r * 0.4, r * 0.24), 0, 0, r * 0.2, s * r * 0.6);
    part(out, at, box(r * 0.22, r * 0.09, r * 0.8), 2, r * 0.9, r * 0.58);
    part(out, at, cyl(r * 0.05, r * 0.9, 8), 0, r * 0.5, r * 0.85, 0, 0, 0, Math.PI / 2);
    return;
  }
  if (kind === 'flyer') {
    part(out, at, cyl(r * 0.5, 0.13, 24), 0, 0, 0.065);
    part(out, at, cyl(0.06, 2.0, 6), 0, 0, 1.1);
    part(out, at, box(r * 2.0, r * 0.3, r * 0.5), 1, 0, 2.2);
    part(out, at, box(r * 0.7, r * 0.08, r * 2.2), 1, -r * 0.1, 2.2);
    part(out, at, box(r * 0.4, r * 0.4, r * 0.08), 2, -r * 0.85, 2.2 + r * 0.25);
    return;
  }
  part(out, at, cyl(r, 0.13, 24), 0, 0, 0.065);
  if (kind === 'walker') {
    const hy = r * 0.62;
    part(out, at, box(r * 1.05, r * 0.42, r * 0.78), 1, 0, hy);
    part(out, at, box(r * 0.5, r * 0.26, r * 0.46), 2, r * 0.12, hy + r * 0.34);
    part(out, at, cyl(r * 0.07, r * 0.8, 8), 0, r * 0.75, hy + r * 0.34, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1, along = (i % 3 - 1) * r * 0.42;
      part(out, at, box(r * 0.1, r * 0.85, r * 0.1), 1, along * 1.25, hy * 0.55, side * r * 0.62, -side * 0.72, 0, -(i % 3 - 1) * 0.28);
    }
  } else if (kind === 'titan') {
    for (const s of [-1, 1]) {
      part(out, at, box(r * 0.26, r * 1.0, r * 0.3), 1, 0, 0.13 + r * 0.5, s * r * 0.36);
      part(out, at, box(r * 0.5, r * 0.12, r * 0.36), 0, r * 0.08, 0.19, s * r * 0.36);
      part(out, at, box(r * 0.3, r * 0.75, r * 0.28), 1, r * 0.05, 0.13 + r * 1.5, s * r * 0.8);
      part(out, at, cyl(r * 0.08, r * 0.8, 8), 0, r * 0.5, 0.13 + r * 1.25, s * r * 0.8, 0, 0, Math.PI / 2);
    }
    part(out, at, box(r * 0.7, r * 0.7, r * 1.1), 1, 0, 0.13 + r * 1.4);
    part(out, at, box(r * 0.85, r * 0.3, r * 1.45), 2, -r * 0.05, 0.13 + r * 1.9);
    part(out, at, box(r * 0.3, r * 0.26, r * 0.3), 0, r * 0.38, 0.13 + r * 1.62);
  } else if (kind === 'monster') {
    part(out, at, cap(r * 0.42, r * 1.3), 1, 0, 0.13 + r * 1.07);
    part(out, at, ball(r * 0.3), 2, 0, 0.13 + r * 2.45);
    for (const s of [-1, 1]) part(out, at, cap(r * 0.16, r * 0.9), 1, 0, 0.13 + r * 1.45, s * r * 0.62);
  } else if (kind === 'mounted') {
    part(out, at, cap(r * 0.36, r * 1.0), 1, 0, 0.13 + r * 0.5, 0, 0, 0, Math.PI / 2);
    part(out, at, cap(r * 0.2, r * 0.5), 1, -r * 0.1, 0.13 + r * 1.2);
    part(out, at, ball(r * 0.17), 2, -r * 0.1, 0.13 + r * 1.75);
  } else {
    const tall = kind === 'elite' ? 1.55 : (kind === 'hero' ? 1.45 : 1.05), rr = r * (kind === 'inf' ? 0.5 : 0.48);
    part(out, at, cap(rr, tall - rr * 2), 1, 0, 0.13 + tall / 2);
    part(out, at, ball(rr * 0.72), 2, 0, 0.13 + tall + rr * 0.45);
    if (kind === 'hero') part(out, at, new THREE.ConeGeometry(rr * 0.5, 0.5, 8), 2, 0, 0.13 + tall + rr * 1.5);
  }
}
/** One geometry from many parts, grouped by material slot. */
function merge(parts) {
  const pos = [[], [], []], nor = [[], [], []];
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    g.applyMatrix4(p.m);
    const a = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < a.length; i++) { pos[p.slot].push(a[i]); nor[p.slot].push(n[i]); }
    if (g !== p.geo) g.dispose();
    p.geo.dispose();
  }
  const out = new THREE.BufferGeometry(), P = [], N = [];
  let start = 0;
  for (let s = 0; s < 3; s++) {
    const count = pos[s].length / 3;
    if (!count) continue;
    for (let i = 0; i < pos[s].length; i++) { P.push(pos[s][i]); N.push(nor[s][i]); }
    out.addGroup(start, count, s); start += count;
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  return out;
}

/* ------------------------------------------------------------------ the view */
/**
 * @param host  the element the canvas goes into; its size is the view's size
 * @param api   { game(), rend(), Game, rectPoly, unitAt(b), hover(b), click(b, unit), leave() }
 */
export function create(host, api) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.style.display = 'block';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171b);
  scene.fog = new THREE.Fog(0x15171b, 170, 380);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 600);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.12;
  controls.maxPolarAngle = Math.PI / 2 - 0.02; controls.minDistance = 4; controls.maxDistance = 240;
  controls.screenSpacePanning = false;

  scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x3a3630, 0.95));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
  sun.position.set(-38, 70, 34); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 10, far: 180 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  scene.add(sun);

  const std = o => new THREE.MeshStandardMaterial(o);
  const M = {
    mat: std({ map: matTexture(), roughness: 0.96, metalness: 0 }),
    table: std({ color: 0x2a2320, roughness: 0.8 }),
    plateRuin: std({ color: 0x77877e, roughness: 0.95 }),
    plateLow: std({ color: 0xb9ad7c, roughness: 0.95 }),
    plateOpen: std({ color: 0x8e8a80, roughness: 0.95 }),
    hidden: new THREE.MeshBasicMaterial({ visible: false }),
    cap: std({ color: 0x6f726e, roughness: 0.95 }),
    /* See-through on purpose. An upper floor covers a third of some ruins, and a solid one hid
       every unit standing on the ground beneath it -- which is most of them, since only INFANTRY,
       BEASTS and SWARM may end a move up there (13.06). */
    floor: std({ color: 0x8b918d, roughness: 0.95, side: THREE.DoubleSide, transparent: true, opacity: 0.42, depthWrite: false }),
    steel: std({ map: metalTexture(3, [70, 76, 82]), roughness: 0.65, metalness: 0.55 }),
    rust: std({ map: metalTexture(5, [128, 78, 44]), roughness: 0.8, metalness: 0.3 }),
    base: std({ color: 0x191a1b, roughness: 0.7 }),
    owner: OWNER.map(o => [
      std({ color: 0x191a1b, roughness: 0.7 }),
      std({ color: o.body, roughness: 0.55, metalness: 0.15 }),
      std({ color: o.trim, roughness: 0.45, metalness: 0.6 }),
    ]),
  };
  const ruinMats = {};
  function ruinMat(variant, h) {
    const k = variant + ':' + h;
    if (!ruinMats[k]) {
      const t = ruinTexture(101 + variant * 17);
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
      t.repeat.set(1 / 8, -1 / h); t.offset.set(variant * 0.23, 1 / h);      // side-wall UVs are (inches along, 1 - height)
      ruinMats[k] = std({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.93 });
    }
    return ruinMats[k];
  }

  const staticGroup = new THREE.Group(), objGroup = new THREE.Group(), unitGroup = new THREE.Group(), overGroup = new THREE.Group();
  scene.add(staticGroup, objGroup, unitGroup, overGroup);

  /* Board inches -> world. The board's top-left is (0,0) with y down the canvas; the world has
     the table centred on the origin, Y up, and board y running along +Z, so a camera to the
     south looks at the table the way the canvas shows it. */
  let HW = 30, HH = 22;
  const W2 = p => new THREE.Vector2(p.x - HW, -(p.y - HH));           // shape space (X, -Z): see prism()
  const P3 = (x, y, h) => new THREE.Vector3(x - HW, h || 0, y - HH);

  function prism(poly, h, materials, y0) {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map(W2)), { depth: h, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);               // shape (X, -Z) extruded along +Z  ->  world (X, up, Z)
    const m = new THREE.Mesh(geo, materials);
    m.position.y = y0 || 0; m.castShadow = true; m.receiveShadow = true;
    return m;
  }
  function flat(poly, color, opacity, y) {
    const geo = new THREE.ShapeGeometry(new THREE.Shape(poly.map(W2)));
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    m.position.y = y; m.renderOrder = 1; m.userData.ownMaterial = true;
    return m;
  }
  /* `ground` lines are markings ON the table -- zones, objective areas -- and are hidden by what
     stands in front of them, like anything else painted on a mat. The rest are aids for whoever
     is playing (range rings, sight lines, the move ghost) and are drawn over everything, because
     an aid you cannot see behind a ruin is not one. */
  function line(pts, color, dashed, opacity, ground) {
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const o = { color, transparent: opacity != null, opacity: opacity == null ? 1 : opacity, depthTest: !!ground };
    const l = new THREE.Line(geo, dashed ? new THREE.LineDashedMaterial(Object.assign(o, { dashSize: 0.8, gapSize: 0.5 })) : new THREE.LineBasicMaterial(o));
    if (dashed) l.computeLineDistances();
    l.renderOrder = 5; l.userData.ownMaterial = true;
    return l;
  }
  const outline = (poly, color, y, dashed, opacity, ground) => line(poly.concat([poly[0]]).map(p => P3(p.x, p.y, y)), color, dashed, opacity, ground);
  function circle(x, y, r, color, h, dashed, opacity) {
    const pts = [];
    for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2; pts.push(P3(x + Math.cos(a) * r, y + Math.sin(a) * r, h)); }
    return line(pts, color, dashed, opacity);
  }
  /** The corners of a unit's oriented footprint, grown by `grow` inches. */
  function footprint(u, grow) {
    const hw = (u.hw != null ? u.hw : u.radius * 0.8862) + (grow || 0), hh = (u.hh != null ? u.hh : u.radius * 0.8862) + (grow || 0);
    const c = Math.cos(u.facing || 0), s = Math.sin(u.facing || 0);
    return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) => ({ x: u.x + lx * c - ly * s, y: u.y + lx * s + ly * c }));
  }
  function disposeGroup(grp) {
    grp.traverse(o => {
      if (o.userData && o.userData.dispose) o.userData.dispose();
      if (o.geometry) o.geometry.dispose();
      if (o.userData && o.userData.ownMaterial && o.material) o.material.dispose();
    });
    grp.clear();
  }

  /* ---------------------------------------------------------------- the table and its terrain */
  let lastGame = null, lastStatic = '';
  const polyOf = t => (t.poly && t.poly.length > 2) ? t.poly : api.rectPoly(t);

  function buildStatic(g, opts) {
    disposeGroup(staticGroup);
    HW = g.w / 2; HH = g.h / 2;
    const span = Math.max(g.w, g.h) * 0.8;
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span }); sun.shadow.camera.updateProjectionMatrix();

    const mat = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.h), M.mat);
    mat.rotation.x = -Math.PI / 2; mat.receiveShadow = true; staticGroup.add(mat);
    const table = new THREE.Mesh(new THREE.BoxGeometry(g.w + 3, 1.2, g.h + 3), M.table);
    table.position.y = -0.62; table.receiveShadow = true; staticGroup.add(table);

    (g.zones || []).forEach((z, p) => {
      if (!z || z.length < 3) return;
      staticGroup.add(flat(z, OWNER[p].line, 0.13, 0.02), outline(z, OWNER[p].line, 0.05, true, 0.8, true));
    });
    if (opts.grid) {
      const pts = [];
      for (let x = 0; x <= g.w; x += 6) pts.push(P3(x, 0, 0.03), P3(x, g.h, 0.03));
      for (let y = 0; y <= g.h; y += 6) pts.push(P3(0, y, 0.03), P3(g.w, y, 0.03));
      const grid = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13 }));
      grid.userData.ownMaterial = true; staticGroup.add(grid);
    }

    let wallNo = 0;
    for (const a of g.areas) {
      const feats = a.features || [];
      const plate = feats.some(f => f.cat === 'dense') ? M.plateRuin : feats.some(f => f.cat === 'light') ? M.plateLow : M.plateOpen;
      const slab = prism(polyOf(a), 0.1, plate, 0); slab.castShadow = false; staticGroup.add(slab);

      for (const f of feats) {
        const poly = polyOf(f), h = api.Game.featureHeight(f);
        if (h <= 0) continue;                                            // exposed: the plate and its rubble say it
        if (f.cat === 'dense') {
          const solid = Math.min(1.6, h * 0.4);                          // intact lower courses
          staticGroup.add(prism(poly, solid, [M.cap, ruinMat(9, solid * 4)], 0));
          staticGroup.add(prism(poly, h, [M.hidden, ruinMat(wallNo++ % 5, h)], 0));   // the broken shell: sides only
        } else {
          staticGroup.add(prism(poly, h, [M.steel, M.rust], 0));        // a barricade: crossed, never stood on
        }
      }
      /* The upper floor, exactly where the engine puts one. This is the surface deckAt() answers
         for, so a unit drawn standing on it is a unit the engine has at FIRST_FLOOR. */
      for (const deck of g.decksOf(a)) {
        const y = api.Game.FIRST_FLOOR;
        const slab = prism(deck, 0.14, M.floor, y - 0.14); slab.castShadow = false; slab.renderOrder = 3; staticGroup.add(slab);
        staticGroup.add(outline(deck, 0xd8dcd9, y + 0.01, false, 0.55, true));
      }
    }

    // rubble: small blocks scattered on every plate, the same for a board every time
    const per = 14, rubble = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), M.cap, g.areas.length * per);
    const dummy = new THREE.Object3D(), rr = rng(hash(String(g.layout && g.layout.id)));
    let count = 0;
    for (const a of g.areas) {
      const poly = polyOf(a), xs = poly.map(p => p.x), ys = poly.map(p => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      for (let k = 0, tries = 0; k < per && tries < per * 12; tries++) {
        const pt = { x: x0 + rr() * (x1 - x0), y: y0 + rr() * (y1 - y0) };
        if (!inside(pt, poly)) continue;
        const sz = 0.1 + rr() * 0.28;
        dummy.position.set(pt.x - HW, 0.1 + sz * 0.45, pt.y - HH); dummy.scale.set(sz * (0.7 + rr()), sz * 0.7, sz * (0.7 + rr()));
        dummy.rotation.set(rr() * 3, rr() * 3, rr() * 3); dummy.updateMatrix();
        rubble.setMatrixAt(count++, dummy.matrix); k++;
      }
    }
    rubble.count = count; rubble.castShadow = true; rubble.receiveShadow = true; staticGroup.add(rubble);
  }

  /* ---------------------------------------------------------------- objectives */
  let lastObj = '';
  const objMats = {};
  const objMat = c => objMats[c] || (objMats[c] = std({ color: c, roughness: 0.45, metalness: 0.5, emissive: new THREE.Color(c).multiplyScalar(0.22) }));
  function syncObjectives(g) {
    const key = g.objectives.map(o => (o.razed ? 'x' : o.held) + '@' + o.x + ',' + o.y).join('|');
    if (key === lastObj) return;
    lastObj = key;
    disposeGroup(objGroup);
    for (const o of g.objectives) {
      const col = o.razed ? 0x777777 : (o.held === null || o.held === undefined ? GOLD : OWNER[o.held].line), m = objMat(col);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(20 * IN, 20 * IN, 0.1, 28), m); disc.position.copy(P3(o.x, o.y, 0.17)); objGroup.add(disc);
      if (o.razed) continue;
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 8), m); pin.position.copy(P3(o.x, o.y, 1.25)); objGroup.add(pin);
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), m); tip.position.copy(P3(o.x, o.y, 2.5)); objGroup.add(tip);
      // control is by presence in the AREA (14.01), so it is the area that is outlined
      if (o.area) objGroup.add(outline(polyOf(o.area), col, 0.13, true, 1, true));
    }
  }

  /* ---------------------------------------------------------------- units */
  const units = new Map();                   // uid -> { grp, body, fp, fill, tag, key, target, top }
  const tags = new Set();                    // every text tag, so frame() can hold them at their pixel size
  const zoneCentre = [null, null];
  /** The figure each surviving model gets: the bodyguard's own, or its leader's for a CHARACTER group. */
  function modelSpecs(g, u) {
    const specs = [];
    for (const gr of (u.groups || [])) {
      if (!(gr.n > 0)) continue;
      let def = u.baseDef || u.def;
      if (gr.fromLeader) { const L = g.units.find(x => x.uid === gr.fromLeader); if (L) def = L.baseDef || L.def; }
      for (let i = 0; i < gr.n; i++) specs.push({ kind: kindOf(def), r: ((def && def.base) || 32) * IN / 2, lead: !!gr.fromLeader });
    }
    const own = { kind: kindOf(u.baseDef || u.def), r: (((u.baseDef || u.def) || {}).base || 32) * IN / 2, lead: false };
    while (specs.length < u.models) specs.push(own);            // the engine's count is the one that is true
    specs.length = Math.max(1, u.models | 0);
    return specs;
  }
  /** Which way a unit looks: its formation's facing when it has one, otherwise toward the other side's zone. */
  function heading(u) {
    if (u.formation && u.formation !== 'huddle') return Math.PI / 2 - (u.facing || 0);
    const c = zoneCentre[1 - u.owner] || { x: HW, y: HH };
    const a = Math.atan2(-(c.y - u.y), c.x - u.x);
    return Math.round(a / (Math.PI / 12)) * (Math.PI / 12);     // in 15 degree steps, so a short move does not rebuild it
  }
  function buildBody(g, u, rec) {
    const specs = modelSpecs(g, u), pts = g.modelPoints(u).map(p => ({ x: p.x - u.x, y: p.y - u.y }));
    // leaders and the biggest bases take the points nearest the middle
    const order = pts.map((p, i) => i).sort((a, b) => Math.hypot(pts[a].x, pts[a].y) - Math.hypot(pts[b].x, pts[b].y));
    specs.sort((a, b) => (b.lead - a.lead) || (b.r - a.r));
    const head = heading(u), r = rng(hash(u.uid)), parts = [];
    let top = 1.4;
    specs.forEach((s, i) => {
      const p = pts[order[i]] || { x: 0, y: 0 };
      const big = s.kind === 'tank' || s.kind === 'walker' || s.kind === 'titan' || s.kind === 'flyer' || s.kind === 'mounted';
      _e.set(0, head + (big ? 0 : (r() - 0.5) * 0.9), 0); _q.setFromEuler(_e); _p.set(p.x, 0, p.y);
      figure(parts, new THREE.Matrix4().compose(_p, _q, _s), s.kind, s.r);
      top = Math.max(top, heightOf(s.kind, s.r));
    });
    if (rec.body) { rec.grp.remove(rec.body); rec.body.geometry.dispose(); }
    rec.body = new THREE.Mesh(merge(parts), M.owner[u.owner] || M.owner[0]);
    rec.body.castShadow = true; rec.body.receiveShadow = true;
    rec.grp.add(rec.body);
    rec.top = top;
  }
  function buildFootprint(u, rec) {
    if (rec.fp) { rec.grp.remove(rec.fp, rec.fill); rec.fp.geometry.dispose(); rec.fill.geometry.dispose(); }
    const c = footprint(u, 0).map(p => new THREE.Vector3(p.x - u.x, 0.15, p.y - u.y));   // clear of the 0.1" terrain plates
    rec.fp = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(c), new THREE.LineBasicMaterial({ color: OWNER[u.owner].line }));
    rec.fp.renderOrder = 4; rec.fp.userData.ownMaterial = true;
    const geo = new THREE.BufferGeometry().setFromPoints([c[0], c[3], c[1], c[1], c[3], c[2]]);
    rec.fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: OWNER[u.owner].line, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
    rec.fill.renderOrder = 2; rec.fill.userData.ownMaterial = true;
    rec.grp.add(rec.fp, rec.fill);
  }
  function syncUnits(g, rend) {
    (g.zones || []).forEach((z, p) => { zoneCentre[p] = z && z.length > 2 ? centroid(z) : null; });
    const live = new Set(), sel = rend && rend.selected, hl = (rend && rend.highlight) || [];
    for (const u of g.units) {
      if (u.dead || !u.deployed) continue;
      live.add(u.uid);
      let rec = units.get(u.uid);
      if (!rec) {
        rec = { grp: new THREE.Group(), target: new THREE.Vector3(), key: '', fpKey: '', fresh: true };
        rec.tag = makeTag(19); rec.grp.add(rec.tag); tags.add(rec.tag);
        rec.lift = (units.size % 3) * 0.6;               // neighbours' names at three heights, so fewer sit on each other
        units.set(u.uid, rec); unitGroup.add(rec.grp);
      }
      rec.u = u;
      const shape = [u.hw, u.hh, u.facing || 0, u.formation || ''].map(v => typeof v === 'number' ? v.toFixed(3) : v).join(',');
      const key = [u.owner, u.models, shape, heading(u).toFixed(3), (u.groups || []).map(x => x.n).join('.')].join('|');
      if (key !== rec.key) { buildBody(g, u, rec); rec.key = key; }
      if (shape + u.owner !== rec.fpKey) { buildFootprint(u, rec); rec.fpKey = shape + u.owner; }

      // where it stands. The group glides there, so a phase the AI plays can be followed by eye.
      rec.target.set(u.x - HW, u.z || 0, u.y - HH);
      if (rec.fresh) { rec.grp.position.copy(rec.target); rec.fresh = false; }

      const isSel = sel === u, isHl = hl.includes(u);
      const col = isSel ? GOLD : isHl ? HILITE : OWNER[u.owner].line;
      rec.fp.material.color.setHex(col); rec.fill.material.color.setHex(col);
      rec.fill.material.opacity = isSel ? 0.4 : isHl ? 0.45 : 0.2;

      const spent = !!(u.moveMode || u.shot || (g.phase === 'fight' && u.fought));
      const name = u.name.length > 24 ? u.name.slice(0, 23) + '…' : u.name;
      rec.tag.userData.set(`${name} (${u.models})`, isSel ? 'rgba(120,96,20,0.95)' : OWNER[u.owner].label, isSel ? '#ffe9a0' : '#fff');
      rec.tag.position.y = rec.top + 0.6 + rec.lift;
      rec.tag.material.opacity = spent ? 0.72 : 1;
      rec.grp.visible = u.uid !== eyeUid;                  // the unit whose eyes the camera is behind is not in its own way
    }
    for (const [uid, rec] of units) if (!live.has(uid)) dropUnit(uid, rec);
  }
  function dropUnit(uid, rec) {
    unitGroup.remove(rec.grp);
    tags.delete(rec.tag); rec.tag.userData.dispose();
    if (rec.body) rec.body.geometry.dispose();
    if (rec.fp) { rec.fp.geometry.dispose(); rec.fp.material.dispose(); rec.fill.geometry.dispose(); rec.fill.material.dispose(); }
    units.delete(uid);
  }

  /* ---------------------------------------------------------------- what the selected unit is shown
     The same aids Renderer.drawSelectionAids draws, in the same colours and for the same phases. */
  const ghostTag = makeTag(22), rulerTag = makeTag(22), ringTags = [];
  scene.add(ghostTag, rulerTag); tags.add(ghostTag); tags.add(rulerTag);
  function ringTag(i) { while (ringTags.length <= i) { const t = makeTag(17); ringTags.push(t); scene.add(t); tags.add(t); } return ringTags[i]; }
  function syncOverlays(g, rend) {
    disposeGroup(overGroup);
    ghostTag.visible = false; rulerTag.visible = false;
    let nTags = 0;
    const ring = (u, inches, color, label, opacity) => {
      const R = inches + u.radius;
      overGroup.add(circle(u.x, u.y, R, color, 0.08, true, opacity));
      if (label) { const t = ringTag(nTags++); t.userData.set(label, 'rgba(13,15,18,0.85)', '#' + new THREE.Color(color).getHexString()); t.position.copy(P3(u.x, u.y - R, 0.5)); t.visible = true; }
    };
    const er = api.Game.ENGAGEMENT_RANGE || 2;

    for (const u of g.units) {
      if (u.dead || !u.deployed) continue;
      if (u.battleShocked) overGroup.add(circle(u.x, u.y, u.radius + 0.35, 0xe05a5a, (u.z || 0) + 0.09, true));
      // 12.04 -- who may still swing, said on the board
      if (g.phase === 'fight' && !u.merged && !u.fought && g.canFightNow(u))
        overGroup.add(outline(footprint(u, 0.35), 0x7df0a8, (u.z || 0) + 0.09, true));
    }

    const u = rend && rend.selected;
    if (u && !u.dead && u.deployed) {
      if (g.phase === 'fight' || g.phase === 'charge') {
        overGroup.add(outline(footprint(u, er), OWNER[u.owner].line, 0.08, true, 0.8));
        for (const e of g.units)
          if (!e.dead && e.deployed && !e.merged && e.owner !== u.owner && g.gap(u, e) <= 12)
            overGroup.add(outline(footprint(e, er), 0xc8c8d2, 0.08, true, 0.4));
      }
      if (rend.opts.ranges) {
        if (g.phase === 'movement' && !u.moveMode && u.owner === g.activePlayer) {
          ring(u, u.def.m, 0x4caf7d, 'M ' + u.def.m + '"');
          ring(u, u.def.m + 6, 0x4caf7d, 'Adv max', 0.4);
        }
        if (g.phase === 'shooting' && u.owner === g.activePlayer) {
          const rngs = [...new Set(u.def.weapons.filter(w => w.type === 'R').map(w => w.rng))].sort((a, b) => a - b);
          rngs.forEach((rg, i) => ring(u, rg, GOLD, rg + '"', i === rngs.length - 1 ? 1 : 0.4));
        }
        if (g.phase === 'charge' && g.canCharge(u) && u.owner === g.activePlayer) {
          ring(u, 12, 0xe0a020, '12" charge');
          ring(u, 7, 0xe0a020, 'avg 7"', 0.4);
        }
      }
      if (rend.opts.los && (g.phase === 'shooting' || g.phase === 'charge')) {
        for (const t of g.units) {
          if (t.owner === u.owner || t.dead || !t.deployed) continue;
          const ok = g.hasLos(u, t);
          overGroup.add(line([P3(u.x, u.y, (u.z || 0) + 1.2), P3(t.x, t.y, (t.z || 0) + 1.2)], ok ? 0x78dca0 : 0xdc5a5a, !ok, ok ? 0.7 : 0.45));
        }
      }
      const gh = rend.ghost;
      if (gh) {
        const col = gh.valid ? 0x4caf7d : 0xd15b5b;
        overGroup.add(circle(gh.x, gh.y, u.radius, col, 0.1, true));
        overGroup.add(line([P3(u.x, u.y, 0.1), P3(gh.x, gh.y, 0.1)], col, true));
        const d = Math.hypot(u.x - gh.x, u.y - gh.y).toFixed(1) + '"';
        ghostTag.userData.set(gh.label ? d + '  ' + gh.label : d, 'rgba(13,15,18,0.9)', gh.valid ? '#8fe0b4' : '#e59a9a');
        ghostTag.position.copy(P3((u.x + gh.x) / 2, (u.y + gh.y) / 2, 1.4)); ghostTag.visible = true;
      }
    }
    if (rend && rend.measureFrom && rend.hover) {
      const a = rend.measureFrom, b = rend.hover;
      overGroup.add(line([P3(a.x, a.y, 0.12), P3(b.x, b.y, 0.12)], GOLD, true));
      rulerTag.userData.set(Math.hypot(a.x - b.x, a.y - b.y).toFixed(1) + '"', 'rgba(13,15,18,0.92)', '#c9a227');
      rulerTag.position.copy(P3((a.x + b.x) / 2, (a.y + b.y) / 2, 1.4)); rulerTag.visible = true;
    }
    for (let i = nTags; i < ringTags.length; i++) ringTags[i].visible = false;
  }

  /* ---------------------------------------------------------------- camera */
  function sideDir(p) {                       // unit vector from the table centre toward that player's zone
    const c = zoneCentre[p], dx = c ? c.x - HW : 0, dz = c ? c.y - HH : (p ? -1 : 1);
    if (Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) return new THREE.Vector3(0, 0, 1);
    // square-on to the nearer table edge: a stepped or diagonal zone still has one edge it sits against
    return Math.abs(dx) / HW > Math.abs(dz) / HH ? new THREE.Vector3(Math.sign(dx), 0, 0) : new THREE.Vector3(0, 0, Math.sign(dz));
  }
  /**
   * Put the camera on a bearing and back it off until the whole table is in view.
   *
   * Found by trying distances rather than solved for, because the answer depends on the bearing,
   * the tilt and the shape of the window all at once, and a preset that crops the table on a
   * narrow window is worse than one that takes forty projections to place.
   */
  /* A drag leaves the camera coasting (damping), and a preset pressed mid-coast came out a few
     degrees off square. Spend what is left of the spin before placing the camera. */
  function settle() { controls.enableDamping = false; controls.update(); controls.enableDamping = true; }
  function look(which) {
    settle();
    eyeUid = null; dirty = true;
    controls.minDistance = 4;
    // 'table' is the canvas's own point of view: from the bottom edge, looking up the board
    const d = which === 'top' || which === 'table' ? new THREE.Vector3(0, 0, 1) : sideDir(which === 'p1' ? 1 : 0);
    const tilt = (which === 'top' ? 89.4 : 50) * Math.PI / 180;
    const dir = new THREE.Vector3(d.x * Math.cos(tilt), Math.sin(tilt), d.z * Math.cos(tilt));
    const corners = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 5]) corners.push(new THREE.Vector3(sx * HW, y, sz * HH));
    controls.target.set(0, 0, 0);
    const v = new THREE.Vector3();
    for (let dist = 30; dist <= 230; dist += 3) {
      camera.position.copy(dir).multiplyScalar(dist); camera.lookAt(controls.target); camera.updateMatrixWorld();
      // room is left top and bottom for the two toolbars that sit over the table
      if (corners.every(c => { v.copy(c).project(camera); return Math.abs(v.x) <= 0.95 && v.y <= 0.8 && v.y >= -0.82; })) break;
    }
    controls.update();
  }
  /**
   * Stand where the selected unit stands and look at the nearest enemy.
   *
   * The eye is the unit's own centre, 1.7" above whatever it is standing on, and the unit itself
   * is not drawn while the camera is there -- the alternative, standing at its front edge so its
   * models are behind the eye, put the camera nose-to-masonry for any unit tucked against a ruin,
   * which is most units worth asking the question about. If the centre is over a wall (a unit on
   * an upper floor can be), the nearest clear spot inside the footprint is used instead.
   *
   * This is a way to LOOK. It is not a ruling: the LOS toggle asks the engine.
   */
  let eyeUid = null;
  function eye() {
    const rend = api.rend(), g = api.game(), u = rend && rend.selected;
    if (!g || !u || u.dead || !u.deployed) return false;
    settle();
    const h = (u.z || 0) + 1.7, walls = [];
    for (const a of g.areas) for (const f of (a.features || [])) if (api.Game.featureHeight(f) > h - 0.2) walls.push(polyOf(f));
    const clear = (x, y) => {
      for (const [ox, oy] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]])
        if (walls.some(w => inside({ x: x + ox, y: y + oy }, w))) return false;
      return true;
    };
    let ex = u.x, ey = u.y;
    search: if (!clear(ex, ey)) {
      for (let r = 0.5; r <= Math.max(0.5, u.radius); r += 0.5)
        for (let a = 0; a < 6.28; a += Math.PI / 4)
          if (clear(u.x + Math.cos(a) * r, u.y + Math.sin(a) * r)) { ex = u.x + Math.cos(a) * r; ey = u.y + Math.sin(a) * r; break search; }
    }
    // toward the nearest enemy on the table; with none, toward the other side's zone
    let aim = zoneCentre[1 - u.owner] || { x: HW, y: HH }, best = Infinity;
    for (const t of g.units) {
      if (t.owner === u.owner || t.dead || !t.deployed) continue;
      const d = Math.hypot(t.x - ex, t.y - ey);
      if (d < best) { best = d; aim = t; }
    }
    const dir = new THREE.Vector3(aim.x - ex, 0, aim.y - ey);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    const e = new THREE.Vector3(ex - HW, h, ey - HH);
    controls.minDistance = 0.5;
    camera.position.copy(e);
    controls.target.copy(e).addScaledVector(dir, 1.2);
    controls.update();
    eyeUid = u.uid; dirty = true;
    return true;
  }

  /* ---------------------------------------------------------------- pointer -> board
     A press that does not travel is a click; one that does is the camera. Hover is any movement
     with no button down. Both are handed over as board inches. */
  const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2(), hitPt = new THREE.Vector3();
  function aim(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function boardPoint() {
    if (!ray.ray.intersectPlane(ground, hitPt)) return null;
    return { x: hitPt.x + HW, y: hitPt.z + HH };
  }
  /** The unit under the pointer: the nearest whose box (footprint by figure height) the ray enters. */
  function pickUnit() {
    const o = ray.ray.origin, d = ray.ray.direction;
    let best = null, bt = Infinity;
    for (const rec of units.values()) {
      const u = rec.u, f = u.facing || 0, c = Math.cos(f), s = Math.sin(f);
      const ox = o.x + HW - u.x, oy = o.z + HH - u.y;
      const lo = [ox * c + oy * s, o.y, -ox * s + oy * c], ld = [d.x * c + d.z * s, d.y, -d.x * s + d.z * c];
      const hw = (u.hw != null ? u.hw : u.radius) + 0.25, hh = (u.hh != null ? u.hh : u.radius) + 0.25, z0 = u.z || 0;
      const min = [-hw, z0, -hh], max = [hw, z0 + rec.top, hh];
      let t0 = 0, t1 = Infinity, ok = true;
      for (let k = 0; k < 3 && ok; k++) {
        if (Math.abs(ld[k]) < 1e-9) { ok = lo[k] >= min[k] && lo[k] <= max[k]; continue; }
        let a = (min[k] - lo[k]) / ld[k], b = (max[k] - lo[k]) / ld[k];
        if (a > b) { const x = a; a = b; b = x; }
        t0 = Math.max(t0, a); t1 = Math.min(t1, b); ok = t0 <= t1;
      }
      if (ok && t0 < bt) { bt = t0; best = u; }
    }
    return best;
  }
  let downAt = null;
  function onDown(e) { downAt = e.button === 0 ? [e.clientX, e.clientY] : null; }
  function onMove(e) {
    if (e.buttons) return;
    aim(e);
    const b = boardPoint();
    if (b) api.hover(b);
  }
  function onUp(e) {
    const was = downAt; downAt = null;
    if (!was || e.button !== 0 || Math.hypot(e.clientX - was[0], e.clientY - was[1]) > 5) return;
    aim(e);
    const b = boardPoint();
    if (!b) return;
    api.click(b, pickUnit() || api.unitAt(b));
  }
  const el = renderer.domElement;
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointerleave', () => api.leave());

  /* ---------------------------------------------------------------- run */
  function resize() {
    const w = host.clientWidth || 640, h = host.clientHeight || 440;
    renderer.setSize(w, h, false); el.style.width = w + 'px'; el.style.height = h + 'px';
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function sync() {
    const g = api.game(), rend = api.rend();
    if (!g || !rend) return;
    const key = [g.layout && g.layout.id, g.w, g.h, rend.opts.grid, g.areas.length].join('|');
    const fresh = g !== lastGame;
    if (fresh || key !== lastStatic) { buildStatic(g, rend.opts); lastStatic = key; lastObj = ''; }
    if (fresh) {                                           // a different battle: nothing on the table carries over,
      for (const [uid, rec] of [...units]) dropUnit(uid, rec);   // and uids repeat from one Game to the next
      lastGame = g;
    }
    syncObjectives(g); syncUnits(g, rend); syncOverlays(g, rend);
    if (fresh) look('table');
  }
  let raf = 0, alive = true, active = false, dirty = true;
  function frame() {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    if (!active) return;
    if (eyeUid) {                                          // wheel back out of eye level and the unit is drawn again
      const rec = units.get(eyeUid);
      if (!rec || camera.position.distanceTo(rec.grp.position) > Math.max(6, rec.u.radius * 2.5)) { eyeUid = null; dirty = true; }
    }
    if (dirty) { dirty = false; sync(); }
    for (const rec of units.values()) {                    // glide toward where the engine has the unit
      if (rec.grp.position.distanceToSquared(rec.target) > 1e-5) rec.grp.position.lerp(rec.target, 0.2);
      else rec.grp.position.copy(rec.target);
    }
    controls.update();
    // one screen pixel, in the units a fixed-size sprite is scaled in: the view is 2*tan(fov/2) tall at distance 1
    const k = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, el.clientHeight);
    for (const t of tags) if (t.visible) t.userData.fit(k);
    renderer.render(scene, camera);
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(host);
  window.addEventListener('resize', resize);
  resize(); frame();

  return {
    /** Something changed: redraw from the Game on the next frame. Cheap to call on every mouse move. */
    refresh() { dirty = true; },
    setActive(on) { active = !!on; if (active) { resize(); dirty = true; } },
    look, eye, resize,
    /** Each drawn unit's place in board inches, for checking against the canvas. */
    where() { const o = {}; units.forEach((rec, uid) => { o[uid] = [+(rec.target.x + HW).toFixed(2), +(rec.target.z + HH).toFixed(2), +rec.target.y.toFixed(2)]; }); return o; },
    stats() {
      const r = v => [+(v.x + HW).toFixed(2), +(v.z + HH).toFixed(2), +v.y.toFixed(2)];       // board x, board y, height
      return { terrain: staticGroup.children.length, units: units.size, calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
               camera: r(camera.position), lookingAt: r(controls.target) };
    },
    /** For tests: the screen position of a board point, in CSS pixels inside the host. */
    project(x, y, h) { const v = P3(x, y, h || 0).project(camera); return { px: (v.x + 1) / 2 * el.clientWidth, py: (1 - v.y) / 2 * el.clientHeight }; },
    dispose() {
      alive = false; cancelAnimationFrame(raf); if (ro) ro.disconnect(); window.removeEventListener('resize', resize);
      controls.dispose(); renderer.dispose(); host.removeChild(el);
    },
  };
}
