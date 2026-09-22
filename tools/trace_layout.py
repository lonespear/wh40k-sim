#!/usr/bin/env python3
"""
Measure a dimensioned terrain layout card in pixels and propose `.layout` lines.

    python tools/trace_layout.py <slug>              # proposed transcription
    python tools/trace_layout.py <slug> --overlay    # + an overlay PNG to check by eye
    python tools/trace_layout.py --all               # every card, one line each

This is the "seeded outline tracing" the glidepath asked for, done as colour
segmentation. It exists because of the trap recorded there: a measurement label
belongs to a *dot*, and the dot is not always on the piece you assume. Measure
pixels; use the printed numbers only as the check.

It proposes, it does not transcribe. Paste the output into `layouts/<slug>.layout`
and correct it against the printed labels. It cannot tell which of the six
objectives a plate hosts -- it only locates the icon and says so.


CALIBRATION  (this is the load-bearing part; getting it wrong poisons every card)
--------------------------------------------------------------------------------
Two choices matter, and both were settled by checking against printed labels:

  1. The board frame is the *centre line* of the printed border, not its outer
     edge. Border centres give 25.42 px/in across and 25.375 down -- 0.18%
     agreement between two independently measured axes. Taking the outer edge
     instead gives 25.64 / 25.55, which agree only to 0.34% and put every
     measurement ~0.11" long.

  2. A piece's edge is the OUTER edge of its black outline, which is where the
     card's own leader-line dots sit. The colour mask finds the *fill*, which
     stops at the outline's inner edge, so the mask is grown back out into its
     own outline (`_grow_into_outline`).

     Checked on take-and-hold-vs-purge-the-foe-2:
         home plate left   5.04"  vs printed "5 <-"
         home plate top    4.99"  vs printed "5 ^"

The strongest check is free: the layouts are 180-degree rotationally symmetric,
so every piece is measured twice, independently. `--all` reports that residual.


HOW THE COLOURS SEPARATE
------------------------
Six fills, two pairs of which will silently merge under plain RGB distance:

    paper        (239,236,227)      board surface
    plate fill   (230,227,219)      only 26 from paper in L1
    paper grid   (193,183,156)
    ruin wall    ( 47,107, 76)      green
    obstacle     (221,133, 21)      orange
    red zone     (154, 74, 72)      within 67 of orange  -> merges
    blue zone    ( 56, 79, 98)      within 28 of green   -> merges

So walls and obstacles are matched by channel *ordering* (green has G>B, blue has
B>G; orange's red-to-blue spread is ~200, red zone's is ~82), never by distance.
Plates are matched on fill only -- never on the black outline, because the sector
grid lines are that same black and will bridge every plate into one component.
"""

import argparse
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CARDS = os.path.join(ROOT, "data", "missions", "layouts", "with-measurements")

BOARD_W, BOARD_H = 44.0, 60.0     # inches, AS DRAWN (portrait, attacker at the top)
POLY_FILL = 0.82                  # below this bbox fill ratio, emit a polygon
SIMPLIFY = 0.55                   # Douglas-Peucker tolerance, inches
MAX_POLY_PTS = 20                 # beyond this the trace is following noise, not a shape
DEBUG = False


# ---------------------------------------------------------------- geometry
def hull(pts):
    """Convex hull, monotone chain. Counter-clockwise, no repeated endpoint.

    Baseplates are traced by their hull rather than their true outline. The card's
    plates are convex or near-convex -- rectangles, and rectangles with 45-degree
    corner cutouts, which is exactly what a hull reproduces faithfully. A genuinely
    concave plate (an L) comes out filled in; that over-covers by a corner, and is
    called out in the report so it can be split by hand.

    The alternative, a Moore-neighbour boundary trace, is not robust here: the
    diagonal hatch fill leaves the mask patchy, and the trace wanders into the
    interior through the gaps."""
    P = sorted(set(map(tuple, pts)))
    if len(P) < 3:
        return P

    def half(ps):
        h = []
        for p in ps:
            while len(h) >= 2:
                (ax, ay), (bx, by) = h[-2], h[-1]
                if (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax) > 0:
                    break
                h.pop()
            h.append(p)
        return h

    return half(P)[:-1] + half(P[::-1])[:-1]


def poly_area(p):
    if len(p) < 3:
        return 0.0
    x = np.array([q[0] for q in p], float)
    y = np.array([q[1] for q in p], float)
    return float(abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2)


def simplify(pts, tol):
    """Douglas-Peucker."""
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0], float), np.array(pts[-1], float)
    ab = b - a
    n = np.hypot(*ab)
    P = np.array(pts, float)
    if n < 1e-9:
        d = np.hypot(*(P - a).T)
    else:
        v = P - a
        d = np.abs(ab[0] * v[:, 1] - ab[1] * v[:, 0]) / n
    i = int(d.argmax())
    if d[i] <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[:i + 1], tol)[:-1] + simplify(pts[i:], tol)


def min_area_rect(pts):
    """Rotating-callipers-lite: try every hull edge as the rectangle's axis."""
    P = np.array(pts, float)
    if len(P) < 3:
        return None
    best = None
    for i in range(len(P)):
        e = P[(i + 1) % len(P)] - P[i]
        L = np.hypot(*e)
        if L < 1e-9:
            continue
        c, s = e / L
        R = np.array([[c, s], [-s, c]])
        Q = P @ R.T
        w, h = np.ptp(Q[:, 0]), np.ptp(Q[:, 1])
        if best is None or w * h < best[0]:
            ang = np.degrees(np.arctan2(s, c))
            best = (w * h, w, h, ((ang + 45) % 90) - 45, Q.mean(0) @ R)
    return best


# ---------------------------------------------------------------- the card
class Card:
    def __init__(self, path):
        self.path = path
        self.slug = os.path.splitext(os.path.basename(path))[0]
        a = np.asarray(Image.open(path).convert("RGB")).astype(int)
        self.a = a
        self._frame(a)
        R, G, B = a[:, :, 0], a[:, :, 1], a[:, :, 2]
        s = a.sum(2)

        self.plate_fill = ((s > 600) & (R >= 205) & (R <= 236)
                           & (np.abs(R - G) < 14) & (np.abs(G - B) < 16))
        self.green = (G > B + 15) & (G > R + 30) & (G > 60) & (G < 170)
        self.obstacle = (R > B + 120) & (G > B + 55) & (R > 150)
        self.icon = np.abs(a - 255).max(2) <= 22
        self.black = np.abs(a - np.array([13, 17, 22])).max(2) <= 60
        self.red = np.abs(a - np.array([154, 74, 72])).max(2) <= 34
        self.blue = np.abs(a - np.array([56, 79, 98])).max(2) <= 34

        chip = np.abs(a - np.array([221, 211, 182])).max(2) <= 26
        chip = ndimage.binary_closing(chip, np.ones((9, 9)))
        self.chipmask = ndimage.binary_dilation(chip, np.ones((5, 5)))

        # only what is inside the board counts
        self.inside = np.zeros(a.shape[:2], bool)
        self.inside[int(self.fy0):int(self.fy1) + 1, int(self.fx0):int(self.fx1) + 1] = True

    def _frame(self, a):
        """The printed border, measured to its CENTRE line -- see the module docstring."""
        black = np.abs(a - np.array([13, 17, 22])).max(2) <= 60
        H, W = black.shape
        col = black[int(H * 0.28):int(H * 0.79), :].mean(0)
        row = black[:, int(W * 0.18):int(W * 0.82)].mean(1)
        vs = self._groups([j for j in range(W) if col[j] > 0.55])
        hs = self._groups([i for i in range(H) if row[i] > 0.55 and i > H * 0.2])
        if len(vs) < 2 or len(hs) < 2:
            raise SystemExit(f"{self.slug}: could not find the board border")
        self.fx0, self.fx1 = vs[0], vs[-1]
        # The footer rules below the board are just as dark and just as wide as the
        # board's own border, so the outermost pair is the wrong answer. The board's
        # aspect ratio is known, so pick the pair of rules that matches it.
        want = (self.fx1 - self.fx0) * BOARD_H / BOARD_W
        self.fy0, self.fy1 = min(
            ((hs[i], hs[j]) for i in range(len(hs)) for j in range(i + 1, len(hs))),
            key=lambda p: abs((p[1] - p[0]) - want))
        self.px = (self.fx1 - self.fx0) / BOARD_W
        self.py = (self.fy1 - self.fy0) / BOARD_H

    @staticmethod
    def _groups(idx):
        if not idx:
            return []
        out, cur = [], [idx[0]]
        for j in idx[1:]:
            if j - cur[-1] <= 2:
                cur.append(j)
            else:
                out.append(sum(cur) / len(cur)); cur = [j]
        out.append(sum(cur) / len(cur))
        return out

    def xin(self, px):
        return (px - self.fx0) / self.px

    def yin(self, py):
        return (py - self.fy0) / self.py

    def _grow_into_outline(self, m, steps=7):
        """The colour mask stops at the outline's inner edge; the card's leader-line
        dots sit on its outer edge. Grow the mask through its own black outline,
        capped so it cannot run away along a sector grid line."""
        allowed = m | (self.black & self.inside)
        g = m
        for _ in range(steps):
            g = ndimage.binary_dilation(g, np.ones((3, 3))) & allowed
        return g

    # ------------------------------------------------------------- pieces
    def plates(self, min_in2=3.0):
        # The measurement chips have a near-white halo that will bridge two plates into
        # one, so they must be subtracted -- but only the chip itself. Dilating the
        # subtraction punched a hole in every plate that carried a label, and the hull
        # then read that hole as a cut corner.
        m = (self.plate_fill | self.green | self.obstacle) & ~self.chipmask & self.inside
        m = ndimage.binary_closing(m, np.ones((15, 15)))     # bridge the hatch stripes
        m = ndimage.binary_fill_holes(m)
        m = ndimage.binary_opening(m, np.ones((9, 9)))
        m = ndimage.binary_fill_holes(self._grow_into_outline(m))
        out = self._components(m, min_in2)
        return self._merge_overlapping(self._drop_nested(out))

    @staticmethod
    def _drop_nested(comps):
        keep = []
        for c in comps:
            if any(o is not c and o["x1"] <= c["x1"] + .1 and o["x2"] >= c["x2"] - .1
                   and o["y1"] <= c["y1"] + .1 and o["y2"] >= c["y2"] - .1
                   and o["in2"] > c["in2"] for o in comps):
                continue
            keep.append(c)
        return keep

    def _merge_overlapping(self, comps, frac=0.30):
        """A label chip or a sector grid line can slice one baseplate into two
        components. Two pieces whose bounding boxes genuinely overlap are almost
        always one plate, so fuse them and re-measure."""
        changed = True
        while changed and len(comps) > 1:
            changed = False
            for i in range(len(comps)):
                for j in range(i + 1, len(comps)):
                    a, b = comps[i], comps[j]
                    ox = min(a["x2"], b["x2"]) - max(a["x1"], b["x1"])
                    oy = min(a["y2"], b["y2"]) - max(a["y1"], b["y1"])
                    if ox <= 0 or oy <= 0:
                        continue
                    small = min((a["x2"] - a["x1"]) * (a["y2"] - a["y1"]),
                                (b["x2"] - b["x1"]) * (b["y2"] - b["y1"]))
                    if ox * oy < frac * small:
                        continue
                    merged = self._remeasure(a["mask"] | b["mask"])
                    comps = [c for k, c in enumerate(comps) if k not in (i, j)] + [merged]
                    comps.sort(key=lambda p: (round(p["y1"], 1), p["x1"]))
                    changed = True
                    break
                if changed:
                    break
        return comps

    def _remeasure(self, sel):
        ys, xs = np.where(sel)
        c = {"id": -1, "in2": round(sel.sum() / (self.px * self.py), 1), "mask": sel,
             "x1": self.xin(xs.min()), "x2": self.xin(xs.max()),
             "y1": self.yin(ys.min()), "y2": self.yin(ys.max())}
        c["fill"] = c["in2"] / max((c["x2"] - c["x1"]) * (c["y2"] - c["y1"]), .01)
        self._shape(c, sel)
        return c

    def _components(self, m, min_in2):
        lab, n = ndimage.label(m)
        if not n:
            return []
        sizes = ndimage.sum(m, lab, range(1, n + 1))
        out = []
        for i in range(1, n + 1):
            in2 = sizes[i - 1] / (self.px * self.py)
            if in2 < min_in2:
                continue
            sel = lab == i
            ys, xs = np.where(sel)
            c = {"id": i, "in2": round(in2, 1), "mask": sel,
                 "x1": self.xin(xs.min()), "x2": self.xin(xs.max()),
                 "y1": self.yin(ys.min()), "y2": self.yin(ys.max())}
            c["fill"] = in2 / max((c["x2"] - c["x1"]) * (c["y2"] - c["y1"]), .01)
            self._shape(c, sel)
            out.append(c)
        return sorted(out, key=lambda p: (round(p["y1"], 1), p["x1"]))

    def _shape(self, c, sel):
        """Decide between an axis-aligned rect, a rotated rect, and a polygon.

        The decision is made on the HULL's area, never on the colour mask's area:
        the diagonal hatch leaves the mask perforated, so a plate that is plainly a
        rectangle can have a mask fill of 0.5 and would be mistaken for an odd shape."""
        c["poly"] = None
        c["rot"] = 0.0
        c["npoly"] = 0
        ys, xs = np.where(sel & ~ndimage.binary_erosion(sel, np.ones((3, 3))))
        if len(xs) < 8:
            return
        pts = [(self.xin(x), self.yin(y)) for x, y in zip(xs, ys)]
        H = hull(pts)
        if len(H) > 3:
            H = simplify(H + [H[0]], SIMPLIFY)[:-1]
        if len(H) < 3:
            return
        c["npoly"] = len(H)
        ha = poly_area(H)
        bbox = (c["x2"] - c["x1"]) * (c["y2"] - c["y1"])
        c["fill"] = ha / max(bbox, .01)             # how rectangular, honestly measured

        mar = min_area_rect(H)
        if mar:
            _, w, h, ang, _ = mar
            if abs(ang) > 6 and ha / max(w * h, .01) > c["fill"] + 0.10:
                c["rot"] = round(float(ang), 1)
                c["fill"] = ha / max(w * h, .01)
        if c["fill"] < POLY_FILL and 3 <= len(H) <= MAX_POLY_PTS:
            c["poly"] = [(round(x, 1), round(y, 1)) for x, y in H]

    def sub(self, mask, within, min_in2=0.35):
        m = ndimage.binary_closing(mask & within & self.inside, np.ones((5, 5)))
        return self._components(m, min_in2)

    def icons(self, within):
        m = self.icon & within & self.inside
        m = ndimage.binary_fill_holes(ndimage.binary_closing(m, np.ones((7, 7))))
        out = []
        for c in self._components(m, 0.6):
            if 0.55 < (c["x2"] - c["x1"]) / max(c["y2"] - c["y1"], .01) < 1.8:
                out.append(((c["x1"] + c["x2"]) / 2, (c["y1"] + c["y2"]) / 2))
        return out

    def zones(self):
        z = {}
        for name, m in (("attacker", self.red), ("defender", self.blue)):
            mm = ndimage.binary_closing(m & self.inside, np.ones((13, 13)))
            mm = ndimage.binary_fill_holes(mm)
            comps = self._components(mm, 40.0)
            if comps:
                c = max(comps, key=lambda k: k["in2"])
                z[name] = c
        return z

    def symmetry(self, plates):
        """Every piece is measured twice, independently, because the card is 180-degree
        symmetric. Annotates each plate with the distance to its partner and returns
        the mean. A single bad piece should be named, not averaged away."""
        cs = [((p["x1"] + p["x2"]) / 2, (p["y1"] + p["y2"]) / 2) for p in plates]
        if len(cs) < 2:
            return None
        tot = 0.0
        for p, (x, y) in zip(plates, cs):
            mx, my = BOARD_W - x, BOARD_H - y
            p["sym"] = min(float(np.hypot(mx - a, my - b)) for a, b in cs)
            tot += p["sym"]
        return tot / len(cs)


# ---------------------------------------------------------------- output
def fmt(kind, c, tag=""):
    if c["poly"]:
        pts = " ".join(f"({x},{y})" for x, y in c["poly"])
        return f"{kind}poly: {tag:<7s} {pts}"
    rot = f"  rot {c['rot']}" if c["rot"] else ""
    return (f"{kind}: {tag:<11s} x1 {c['x1']:5.1f}  y1 {c['y1']:5.1f}  "
            f"x2 {c['x2']:5.1f}  y2 {c['y2']:5.1f}{rot}")


def report(card, overlay=False):
    plates = card.plates()
    sym = card.symmetry(plates)
    print(f"# {card.slug}")
    print(f"# border centres x {card.fx0:.1f}..{card.fx1:.1f}  y {card.fy0:.1f}..{card.fy1:.1f}"
          f"   {card.px:.3f} px/in across, {card.py:.3f} down"
          f"   ({abs(card.px - card.py) / card.py * 100:.2f}% axis disagreement)")
    for n, c in card.zones().items():
        print(f"# zone {n:9s} x {c['x1']:5.1f}..{c['x2']:5.1f}  y {c['y1']:5.1f}..{c['y2']:5.1f}"
              f"  ({c['in2']:.0f} in^2)")
    if sym is not None:
        print(f"# {len(plates)} plates, mean distance to 180-degree partner {sym:.2f}\" "
              f"({'good' if sym < 0.6 else 'HIGH - recheck'})")
    print()
    for p in plates:
        ic = card.icons(p["mask"])
        notes = []
        if ic:
            notes.append(f"objective icon at ({ic[0][0]:.1f}, {ic[0][1]:.1f}) "
                         "-- name it home/centre/noman")
        if p.get("sym", 0) > 0.6:
            notes.append(f"PARTNER {p['sym']:.1f}\" AWAY -- measured badly, check this one")
        if DEBUG:
            notes.append(f"fill {p['fill']:.2f}, {p.get('npoly', 0)} contour pts, {p['in2']} in^2")
        tag = ("    # " + "; ".join(notes)) if notes else ""
        print(fmt("plate", p) + tag)
        for w in card.sub(card.green, p["mask"]):
            print(fmt("wall", w))
        for o in card.sub(card.obstacle, p["mask"]):
            print(fmt("obstacle", o))
        print()

    if overlay:
        b = card.a[int(card.fy0):int(card.fy1), int(card.fx0):int(card.fx1)]
        off = (int(card.fy0), int(card.fx0))
        ov = b.copy()
        allm = np.zeros(card.a.shape[:2], bool)
        for p in plates:
            allm |= p["mask"]
        sl = allm[off[0]:int(card.fy1), off[1]:int(card.fx1)]
        ov[sl] = (ov[sl] * 0.45 + np.array([255, 0, 255]) * 0.55).astype(int)
        g = card.green[off[0]:int(card.fy1), off[1]:int(card.fx1)]
        o = card.obstacle[off[0]:int(card.fy1), off[1]:int(card.fx1)]
        ov[g] = (0, 220, 60)
        ov[o] = (255, 150, 0)
        out = os.path.join(ROOT, f"trace_{card.slug}.png")
        Image.fromarray(ov.astype(np.uint8)).save(out)
        print(f"# overlay -> {os.path.relpath(out, ROOT)}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("slug", nargs="?")
    ap.add_argument("--overlay", action="store_true")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--debug", action="store_true", help="show fill ratio and contour size")
    args = ap.parse_args()
    global DEBUG
    DEBUG = args.debug

    if args.all:
        print(f"{'card':44s} {'plates':>6} {'obj':>4} {'sym':>6}  {'px/in':>13}")
        for fn in sorted(os.listdir(CARDS)):
            if not fn.endswith(".png"):
                continue
            c = Card(os.path.join(CARDS, fn))
            ps = c.plates()
            objs = sum(1 for p in ps if c.icons(p["mask"]))
            sym = c.symmetry(ps)
            flag = "" if (sym or 0) < 0.6 else "  <-- recheck"
            print(f"{c.slug:44s} {len(ps):6d} {objs:4d} {sym:6.2f}  "
                  f"{c.px:6.3f}/{c.py:6.3f}{flag}")
        return 0

    if not args.slug:
        ap.error("give a card slug, or --all")
    path = os.path.join(CARDS, args.slug + ".png")
    if not os.path.exists(path):
        raise SystemExit(f"no such card: {os.path.relpath(path, ROOT)}")
    report(Card(path), args.overlay)
    return 0


if __name__ == "__main__":
    sys.exit(main())
