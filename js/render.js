/* =====================================================================
   render.js — canvas drawing for the battlefield and the setup preview
   ===================================================================== */

/* Terrain feature categories (13.02-13.05). Dense reads as solid architecture,
   light as low walls, exposed as barely-there rubble. */
const FEATURE_STYLE = {
  dense:   { fill: 'rgba(96,140,110,0.55)', stroke: '#5f9c78', label: 'DENSE' },
  light:   { fill: 'rgba(214,150,60,0.60)', stroke: '#d69640', label: 'LIGHT' },
  exposed: { fill: 'rgba(150,120,80,0.22)', stroke: '#8a6f45', label: 'EXPOSED' }
};
// the baseplate of a terrain area
const AREA_STYLE = { fill: 'rgba(210,208,196,0.10)', stroke: 'rgba(190,190,180,0.55)' };
const OBJ_ICON = { home: '\u2302', centre: '\u2716', noman: '\u2691' };
const PCOL = ['#3d7fd6', '#c0392b'];
const PCOL_LIGHT = ['#8ab6ee', '#ea8a7d'];

class Renderer {
  constructor(canvas, game) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.g = game;
    this.opts = { los: true, ranges: true, grid: false };
    this.hover = null;          // {x,y} in inches
    this.selected = null;       // unit
    this.ghost = null;          // {x,y,valid,label} preview position
    this.measureFrom = null;
    this.highlight = [];        // units to outline (valid targets)
    this.resize();
  }

  resize() {
    const r = this.cv.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.cv.width = Math.max(300, r.width * dpr);
    this.cv.height = Math.max(200, r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.vw = r.width; this.vh = r.height;
    const pad = 18;
    this.scale = Math.min((this.vw - pad * 2) / this.g.w, (this.vh - pad * 2) / this.g.h);
    this.ox = (this.vw - this.g.w * this.scale) / 2;
    this.oy = (this.vh - this.g.h * this.scale) / 2;
  }

  X(ix) { return this.ox + ix * this.scale; }
  Y(iy) { return this.oy + iy * this.scale; }
  S(i)  { return i * this.scale; }
  toBoard(px, py) { return { x: (px - this.ox) / this.scale, y: (py - this.oy) / this.scale }; }

  /* ------------------------------ main draw ------------------------------ */
  draw() {
    const c = this.ctx, g = this.g;
    c.clearRect(0, 0, this.vw, this.vh);

    // table
    c.fillStyle = '#1a1e24';
    c.fillRect(this.X(0), this.Y(0), this.S(g.w), this.S(g.h));
    this.drawFelt();

    if (this.opts.grid) this.drawGrid();
    this.drawZones();
    g.areas.forEach(a => this.drawArea(a));
    g.areas.forEach(a => a.features.forEach(f => this.drawFeature(f)));
    g.objectives.forEach(o => this.drawObjective(o));

    if (this.selected) this.drawSelectionAids(this.selected);

    g.units.forEach(u => { if (!u.dead && u.deployed) this.drawUnit(u); });

    if (this.ghost) this.drawGhost();
    if (this.measureFrom && this.hover) this.drawMeasure();

    // border
    c.strokeStyle = '#4a5563'; c.lineWidth = 2;
    c.strokeRect(this.X(0), this.Y(0), this.S(g.w), this.S(g.h));

    /* Everything that changes what the board shows ends in a draw() -- a click,
       a hover, an undo, a phase -- so this is the one place a second view of the
       same state can be told to catch up. The 3D table (js/view3d.js) hangs off
       it rather than off each of the thirty-odd call sites. */
    if (this.onDraw) this.onDraw();
  }

  drawFelt() {
    const c = this.ctx, g = this.g;
    c.save();
    c.beginPath(); c.rect(this.X(0), this.Y(0), this.S(g.w), this.S(g.h)); c.clip();
    const grd = c.createRadialGradient(this.X(g.w / 2), this.Y(g.h / 2), 10,
                                       this.X(g.w / 2), this.Y(g.h / 2), this.S(g.w * 0.7));
    grd.addColorStop(0, 'rgba(255,255,255,0.035)');
    grd.addColorStop(1, 'rgba(0,0,0,0.25)');
    c.fillStyle = grd; c.fillRect(this.X(0), this.Y(0), this.S(g.w), this.S(g.h));
    c.restore();
  }

  drawGrid() {
    const c = this.ctx, g = this.g;
    c.strokeStyle = 'rgba(255,255,255,0.05)'; c.lineWidth = 1;
    c.beginPath();
    for (let x = 0; x <= g.w; x += 6) { c.moveTo(this.X(x), this.Y(0)); c.lineTo(this.X(x), this.Y(g.h)); }
    for (let y = 0; y <= g.h; y += 6) { c.moveTo(this.X(0), this.Y(y)); c.lineTo(this.X(g.w), this.Y(y)); }
    c.stroke();
  }

  drawZones() {
    const c = this.ctx;
    this.g.zones.forEach((z, p) => {
      c.save();
      c.beginPath();
      z.forEach((pt, i) => i ? c.lineTo(this.X(pt.x), this.Y(pt.y)) : c.moveTo(this.X(pt.x), this.Y(pt.y)));
      c.closePath();
      c.fillStyle = p === 0 ? 'rgba(61,127,214,0.09)' : 'rgba(192,57,43,0.09)';
      c.fill();
      c.setLineDash([6, 5]);
      c.strokeStyle = p === 0 ? 'rgba(61,127,214,0.55)' : 'rgba(192,57,43,0.55)';
      c.lineWidth = 1.5; c.stroke();
      c.restore();
    });
  }

  /* a terrain area — the baseplate. Objectives sit on these (14.01). */
  drawArea(a) {
    const c = this.ctx;
    const poly = (a.poly && a.poly.length > 2) ? a.poly : rectPoly(a);
    c.save();
    c.beginPath();
    poly.forEach((p, k) => k ? c.lineTo(this.X(p.x), this.Y(p.y)) : c.moveTo(this.X(p.x), this.Y(p.y)));
    c.closePath();
    c.fillStyle = AREA_STYLE.fill; c.fill();
    c.setLineDash([3, 3]);
    c.strokeStyle = a.objective ? 'rgba(201,162,39,0.65)' : AREA_STYLE.stroke;
    c.lineWidth = a.objective ? 1.6 : 1;
    c.stroke();
    c.restore();
  }

  /* an individual terrain feature, coloured by category */
  drawFeature(f) {
    const c = this.ctx, st = FEATURE_STYLE[f.cat] || FEATURE_STYLE.exposed;
    const poly = (f.poly && f.poly.length > 2) ? f.poly : rectPoly(f);
    c.save();
    c.beginPath();
    poly.forEach((p, k) => k ? c.lineTo(this.X(p.x), this.Y(p.y)) : c.moveTo(this.X(p.x), this.Y(p.y)));
    c.closePath();
    c.fillStyle = st.fill; c.fill();
    if (f.cat === 'exposed') { c.setLineDash([2, 3]); c.lineWidth = 1; }
    else c.lineWidth = 1.4;
    c.strokeStyle = st.stroke; c.stroke();
    c.restore();
  }

  drawObjective(o) {
    const c = this.ctx, x = this.X(o.x), y = this.Y(o.y);
    c.save();
    if (o.razed) {
      c.fillStyle = 'rgba(120,120,120,0.6)'; c.font = '10px sans-serif'; c.textAlign = 'center';
      c.fillText('RAZED', x, y + 3); c.restore(); return;
    }
    const col = o.held === null ? '#c9a227' : PCOL[o.held];
    // control is by presence in the AREA now, so highlight the area itself
    const poly = (o.area.poly && o.area.poly.length > 2) ? o.area.poly : rectPoly(o.area);
    c.beginPath();
    poly.forEach((p, k) => k ? c.lineTo(this.X(p.x), this.Y(p.y)) : c.moveTo(this.X(p.x), this.Y(p.y)));
    c.closePath();
    c.fillStyle = o.held === null ? 'rgba(201,162,39,0.06)'
                                  : (o.held === 0 ? 'rgba(61,127,214,0.14)' : 'rgba(192,57,43,0.14)');
    c.fill();
    c.setLineDash([5, 4]); c.strokeStyle = col; c.lineWidth = 1.6; c.stroke();
    c.setLineDash([]);
    // marker
    c.beginPath(); c.arc(x, y, Math.max(6, this.S(1.0)), 0, 7);
    c.fillStyle = col; c.fill();
    c.strokeStyle = '#0d0f12'; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = '#0d0f12'; c.font = 'bold 11px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(OBJ_ICON[o.kind] || '?', x, y + 0.5);
    c.restore();
  }

  drawUnit(u) {
    const c = this.ctx, x = this.X(u.x), y = this.Y(u.y), r = Math.max(6, this.S(u.radius));
    const sel = this.selected === u;
    const hl = this.highlight.includes(u);
    c.save();

    /* footprint — an oriented rectangle (F1b). Drawn by rotating the canvas
       rather than by transforming four corners, so the pips and the facing mark
       below come out in the unit's own frame for free. */
    const hw = Math.max(4, this.S(u.hw != null ? u.hw : u.radius * 0.8862));
    const hh = Math.max(4, this.S(u.hh != null ? u.hh : u.radius * 0.8862));
    const ang = u.facing || 0;
    c.translate(x, y); c.rotate(ang);

    c.beginPath(); c.rect(-hw, -hh, hw * 2, hh * 2);
    c.fillStyle = u.owner === 0 ? 'rgba(61,127,214,0.28)' : 'rgba(192,57,43,0.28)';
    c.fill();
    c.lineWidth = sel ? 3 : hl ? 2.5 : 1.6;
    c.strokeStyle = sel ? '#c9a227' : hl ? '#ffd95e' : PCOL[u.owner];
    c.stroke();

    /* 12.04 — in the Fight phase, say on the BOARD who may still swing. The
       phase alternates between players and runs Fights First units first, so
       "can this one fight yet?" had three answers and the board showed none of
       them; you had to click each unit and read the refusal. */
    if (this.g.phase === 'fight' && !u.merged) {
      const can = this.g.canFightNow(u);
      if (u.fought) {
        c.globalAlpha = 0.55;                       // spent
      } else if (can) {
        c.save();
        c.strokeStyle = '#7df0a8'; c.lineWidth = 2.5;
        c.setLineDash([5, 3]);
        c.strokeRect(-hw - 3, -hh - 3, (hw + 3) * 2, (hh + 3) * 2);
        c.restore();
      }
      if (!u.fought && this.g.canFight(u) && this.g.hasFightsFirst(u)) {
        c.beginPath();                              // chevron: fights first
        c.moveTo(-5, hh + 8); c.lineTo(0, hh + 3); c.lineTo(5, hh + 8);
        c.strokeStyle = '#ffd95e'; c.lineWidth = 2; c.stroke();
      }
    }

    /* facing mark: a notch on the front edge. Only meaningful once a unit is in
       something other than a huddle, so it is drawn only then -- a facing pip on
       a square would suggest the shape cares which way it points, and it does
       not. */
    if (u.formation && u.formation !== 'huddle') {
      c.beginPath();
      c.moveTo(-hw * 0.25, -hh); c.lineTo(0, -hh - Math.min(7, hh * 0.5)); c.lineTo(hw * 0.25, -hh);
      c.closePath();
      c.fillStyle = PCOL[u.owner]; c.fill();
    }

    // model pips, laid out in ranks like the sampling the engine uses
    const n = Math.min(u.models, 12);
    if (n > 1) {
      const pr = Math.max(1.6, Math.min(hw, hh) * 0.22);
      const cols = Math.max(1, Math.round(Math.sqrt(n * (hw / (hh || 1)))));
      const rows = Math.max(1, Math.ceil(n / cols));
      let i = 0;
      for (let rw = 0; rw < rows && i < n; rw++) {
        const inRow = Math.min(cols, n - i);
        for (let q = 0; q < inRow; q++, i++) {
          const px = hw * (inRow === 1 ? 0 : (2 * q / (inRow - 1) - 1)) * 0.62;
          const py = hh * (rows === 1 ? 0 : (2 * rw / (rows - 1) - 1)) * 0.62;
          c.beginPath(); c.arc(px, py, pr, 0, 7);
          c.fillStyle = PCOL_LIGHT[u.owner]; c.fill();
        }
      }
    }
    c.rotate(-ang); c.translate(-x, -y);
    // core
    c.beginPath(); c.arc(x, y, Math.max(3, r * 0.28), 0, 7);
    c.fillStyle = PCOL[u.owner]; c.fill();

    // role glyph
    const glyph = { Character: '★', Vehicle: '▲', Monster: '✦', Transport: '▬', Elite: '◆' }[u.def.role] || '';
    if (glyph) {
      c.fillStyle = '#fff'; c.font = `bold ${Math.max(8, r * 0.42)}px sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(glyph, x, y + 0.5);
    }

    // status ring
    if (u.battleShocked) {
      c.beginPath(); c.arc(x, y, r + 3, 0, 7);
      c.setLineDash([3, 3]); c.strokeStyle = '#e05a5a'; c.lineWidth = 1.5; c.stroke(); c.setLineDash([]);
    }
    if (u.moveMode || u.shot) { c.globalAlpha = 0.25; c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = '#000'; c.fill(); c.globalAlpha = 1; }

    // label
    c.font = '10px "Segoe UI",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top';
    const label = `${u.name} (${u.models})`;
    const tw = c.measureText(label).width;
    c.fillStyle = 'rgba(13,15,18,0.78)';
    c.fillRect(x - tw / 2 - 4, y + r + 3, tw + 8, 13);
    c.fillStyle = sel ? '#ffd95e' : '#c8d0da';
    c.fillText(label, x, y + r + 4);
    c.restore();
  }

  /* --------------------------- overlays --------------------------- */
  /**
   * The 2" Engagement Range boundary (03.04), drawn as an offset outline around
   * the footprint rather than a circle around the centre.
   *
   * This exists because 2" "seems pretty big" in play, and it does -- but not
   * for the reason it looks. Engagement is measured from the footprint EDGE, and
   * a 10-model unit's footprint is already several inches across, so the zone
   * that actually stops you is footprint + 2" and there was nothing on the board
   * saying so. Drawing the boundary makes the size legible instead of surprising.
   */
  drawEngagementZone(u, colour) {
    const c = this.ctx;
    const er = (typeof Game !== 'undefined' && Game.ENGAGEMENT_RANGE) || 2;
    const hw = this.S((u.hw != null ? u.hw : u.radius) + er);
    const hh = this.S((u.hh != null ? u.hh : u.radius) + er);
    const r = Math.min(hw, hh, this.S(er));
    c.save();
    c.translate(this.X(u.x), this.Y(u.y));
    c.rotate(u.facing || 0);
    c.setLineDash([3, 4]);
    c.strokeStyle = colour; c.lineWidth = 1.4;
    c.beginPath();
    if (c.roundRect) c.roundRect(-hw, -hh, hw * 2, hh * 2, r);
    else c.rect(-hw, -hh, hw * 2, hh * 2);
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  drawSelectionAids(u) {
    const c = this.ctx, g = this.g;
    /* The engagement boundary is drawn even with range rings off. It is not a
       range ring -- it is the line that decides whether this unit is stuck in
       combat, which is the thing the Fight and Charge phases turn on. */
    if (g.phase === 'fight' || g.phase === 'charge') {
      this.drawEngagementZone(u, u.owner === 0 ? 'rgba(120,170,235,0.75)' : 'rgba(226,120,110,0.75)');
      for (const e of this.g.units)
        if (!e.dead && e.deployed && !e.merged && e.owner !== u.owner && this.g.gap(u, e) <= 12)
          this.drawEngagementZone(e, 'rgba(200,200,210,0.30)');
    }
    if (!this.opts.ranges) return;
    const x = this.X(u.x), y = this.Y(u.y);

    if (g.phase === 'movement' && !u.moveMode && u.owner === g.activePlayer) {
      this.ring(x, y, this.S(u.def.m) + Math.max(6, this.S(u.radius)), '#4caf7d', 'M ' + u.def.m + '"');
      this.ring(x, y, this.S(u.def.m + 6) + Math.max(6, this.S(u.radius)), 'rgba(76,175,125,0.35)', 'Adv max');
    }
    if (g.phase === 'shooting' && u.owner === g.activePlayer) {
      const rngs = [...new Set(u.def.weapons.filter(w => w.type === 'R').map(w => w.rng))].sort((a, b) => a - b);
      rngs.forEach((rg, i) => this.ring(x, y, this.S(rg) + Math.max(6, this.S(u.radius)),
        i === rngs.length - 1 ? '#c9a227' : 'rgba(201,162,39,0.35)', rg + '"'));
    }
    if (g.phase === 'charge' && g.canCharge(u) && u.owner === g.activePlayer) {
      this.ring(x, y, this.S(12) + Math.max(6, this.S(u.radius)), '#e0a020', '12" charge');
      this.ring(x, y, this.S(7) + Math.max(6, this.S(u.radius)), 'rgba(224,160,32,0.35)', 'avg 7"');
    }

    // LOS lines to enemies
    if (this.opts.los && (g.phase === 'shooting' || g.phase === 'charge')) {
      g.units.forEach(t => {
        if (t.owner === u.owner || t.dead || !t.deployed) return;
        const ok = g.hasLos(u, t);
        c.save();
        c.beginPath(); c.moveTo(x, y); c.lineTo(this.X(t.x), this.Y(t.y));
        c.strokeStyle = ok ? 'rgba(120,220,160,0.35)' : 'rgba(220,90,90,0.22)';
        c.lineWidth = 1; if (!ok) c.setLineDash([3, 4]);
        c.stroke(); c.restore();
      });
    }
  }

  ring(x, y, r, col, label) {
    const c = this.ctx;
    c.save();
    c.beginPath(); c.arc(x, y, r, 0, 7);
    c.strokeStyle = col; c.lineWidth = 1.2; c.setLineDash([5, 5]); c.stroke();
    if (label) {
      c.setLineDash([]); c.font = '9px Consolas,monospace'; c.textAlign = 'center';
      c.fillStyle = 'rgba(13,15,18,0.8)'; const tw = c.measureText(label).width;
      c.fillRect(x - tw / 2 - 3, y - r - 12, tw + 6, 12);
      c.fillStyle = col; c.fillText(label, x, y - r - 3);
    }
    c.restore();
  }

  drawGhost() {
    const c = this.ctx, gh = this.ghost, u = this.selected;
    if (!u) return;
    const x = this.X(gh.x), y = this.Y(gh.y), r = Math.max(6, this.S(u.radius));
    c.save();
    c.setLineDash([4, 4]);
    c.strokeStyle = gh.valid ? '#4caf7d' : '#d15b5b'; c.lineWidth = 2;
    c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke();
    c.beginPath(); c.moveTo(this.X(u.x), this.Y(u.y)); c.lineTo(x, y); c.stroke();
    c.setLineDash([]);
    const d = dist(u, gh).toFixed(1) + '"';
    c.font = '11px monospace'; c.textAlign = 'center';
    const mx = (this.X(u.x) + x) / 2, my = (this.Y(u.y) + y) / 2;
    const tw = c.measureText(d).width;
    c.fillStyle = 'rgba(13,15,18,0.9)'; c.fillRect(mx - tw / 2 - 5, my - 8, tw + 10, 15);
    c.fillStyle = gh.valid ? '#8fe0b4' : '#e59a9a'; c.fillText(d, mx, my + 3);
    if (gh.label) {
      c.fillStyle = gh.valid ? '#8fe0b4' : '#e59a9a'; c.font = '10px sans-serif';
      c.fillText(gh.label, x, y + r + 16);
    }
    c.restore();
  }

  drawMeasure() {
    const c = this.ctx, a = this.measureFrom, b = this.hover;
    c.save();
    c.strokeStyle = '#c9a227'; c.lineWidth = 1.5; c.setLineDash([6, 4]);
    c.beginPath(); c.moveTo(this.X(a.x), this.Y(a.y)); c.lineTo(this.X(b.x), this.Y(b.y)); c.stroke();
    c.setLineDash([]);
    const d = dist(a, b).toFixed(1) + '"';
    c.font = 'bold 12px monospace'; c.textAlign = 'center';
    const mx = (this.X(a.x) + this.X(b.x)) / 2, my = (this.Y(a.y) + this.Y(b.y)) / 2;
    const tw = c.measureText(d).width;
    c.fillStyle = 'rgba(13,15,18,0.92)'; c.fillRect(mx - tw / 2 - 6, my - 10, tw + 12, 18);
    c.strokeStyle = '#c9a227'; c.lineWidth = 1; c.strokeRect(mx - tw / 2 - 6, my - 10, tw + 12, 18);
    c.fillStyle = '#c9a227'; c.fillText(d, mx, my + 4);
    c.restore();
  }

  /* The two hit tests take a BOARD position, in inches, and the pixel forms are
     that plus toBoard(). The 3D view has no X()/Y() to invert -- it finds its
     board position by casting a ray at the table -- so the question has to be
     askable without a canvas pixel. */
  unitAt(px, py) { return this.unitAtBoard(this.toBoard(px, py)); }
  unitAtBoard(b) {
    let best = null, bd = Infinity;
    this.g.units.forEach(u => {
      if (u.dead || !u.deployed) return;
      const d = dist(b, u);
      if (d <= Math.max(u.radius, 0.8) + 0.4 && d < bd) { bd = d; best = u; }
    });
    return best;
  }
  objectiveAt(px, py) { return this.objectiveAtBoard(this.toBoard(px, py)); }
  objectiveAtBoard(b) {
    return this.g.objectives.find(o => pointInPoly(b, rectPoly(o.area)));
  }
}

/* ------------------- static preview for the setup screen ------------------- */
function drawPreview(canvas, layoutId, deployId, size) {
  const ctx = canvas.getContext('2d');
  const sz = BOARD_SIZES[size] || BOARD_SIZES[2000];
  const layout = TERRAIN_LAYOUTS.find(l => l.id === layoutId) || TERRAIN_LAYOUTS[0];
  const dep = DEPLOYMENTS.find(d => d.id === deployId) || DEPLOYMENTS[0];

  const pad = 8;
  const W = canvas.width, H = canvas.height;
  const sc = Math.min((W - pad * 2) / sz.w, (H - pad * 2) / sz.h);
  const ox = (W - sz.w * sc) / 2, oy = (H - sz.h * sc) / 2;
  const X = i => ox + i * sc, Y = i => oy + i * sc, S = i => i * sc;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#1a1e24'; ctx.fillRect(X(0), Y(0), S(sz.w), S(sz.h));

  dep.zones(sz.w, sz.h).forEach((z, p) => {
    ctx.beginPath();
    z.forEach((pt, i) => i ? ctx.lineTo(X(pt.x), Y(pt.y)) : ctx.moveTo(X(pt.x), Y(pt.y)));
    ctx.closePath();
    ctx.fillStyle = p === 0 ? 'rgba(61,127,214,0.14)' : 'rgba(192,57,43,0.14)'; ctx.fill();
    ctx.setLineDash([5, 4]); ctx.strokeStyle = p === 0 ? '#3d7fd6' : '#c0392b';
    ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
  });

  const sx = sz.w / 60, sy = sz.h / 44;
  const draw = (o, style, dashed) => {
    const t = { x: o.x * sx, y: o.y * sy, w: o.w * sx, h: o.h * sy, rot: o.rot || 0 };
    // published layouts carry irregular baseplates as polygons; the preview has to
    // honour them or a transcribed card looks nothing like its card
    const poly = (o.poly && o.poly.length > 2)
      ? o.poly.map(q => ({ x: q.x * sx, y: q.y * sy }))
      : rectPoly(t);
    ctx.beginPath();
    poly.forEach((q, i) => i ? ctx.lineTo(X(q.x), Y(q.y)) : ctx.moveTo(X(q.x), Y(q.y)));
    ctx.closePath();
    ctx.fillStyle = style.fill; ctx.fill();
    ctx.setLineDash(dashed ? [3, 3] : []);
    ctx.strokeStyle = style.stroke; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.setLineDash([]);
  };
  layout.areas.forEach(a => draw(a, AREA_STYLE, true));
  layout.areas.forEach(a => a.features.forEach(f => draw(f, FEATURE_STYLE[f.cat] || FEATURE_STYLE.exposed)));

  layout.areas.filter(a => a.objective).forEach(a => {
    const x = X(a.x * sx), y = Y(a.y * sy);
    ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fillStyle = '#c9a227'; ctx.fill();
    ctx.fillStyle = '#14181d'; ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(OBJ_ICON[a.objective] || '?', x, y + 0.5);
  });

  ctx.strokeStyle = '#4a5563'; ctx.lineWidth = 2;
  ctx.strokeRect(X(0), Y(0), S(sz.w), S(sz.h));
}
