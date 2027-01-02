#!/usr/bin/env python3
"""Build data/missions/layouts.json from a set of layout cards held as polygons.

    python3 tools/ec_layouts.py --from path/to/layouts.json            write data/missions/layouts.json
    python3 tools/ec_layouts.py --from path/to/layouts.json --check    say what would be written, write nothing

WHY. tools/build_layouts.py reads this project's own hand-measured cards (layouts/*.layout).
Those were measured in the summer of 2026, and the Event Companion has redrawn most of its
cards since. Re-measuring 45 cards by hand is weeks; an open project has already rebuilt every
card of a later Companion as polygons. This reads that form and writes the same file
build_layouts.py writes, so the engine, the tools and Battle Setup need no change at all.

THE INPUT is not in this repository and must not be: it is a transcription of published cards,
like layouts/*.layout. It is a JSON document with

    board        {w: 44, h: 60}, origin top-left, inches
    dispositions [{id, name}]
    deployments  {key: {name, zones: [{player: 1|2, poly: [[x, y], ...]}, ...]}}
    layouts      [{id, matchup: "a-vs-b", variant: 1..3, deployment: key,
                   objectives: [{role: home|expansion|central, host: [area id, ...]}],
                   pieces: [{id, cls: area|feature, cat: dense|light|exposed, parent, poly}]}]

WHAT IS DECIDED HERE, each of which is an interpretation and is counted in the output:

  * A feature is given to the engine as one or more RECTANGLES, because the engine's sight and
    movement tests read a feature as a centre, a size and an angle. A four-sided wall is one
    rectangle. An L or a U is cut into the two or three rectangles it is made of, along its own
    axes. Anything that cannot be cut that way exactly becomes its smallest enclosing rectangle,
    and the count of those is printed: it should be nought.
  * An objective hosted by TWO areas (a centre objective sitting on the seam of two pieces) is
    one objective in the rules and one area in the engine, so the two hosts are joined into one
    area. Where the two make a convex shape the join is exact. Where they sit offset like two
    bricks it is their convex hull, which is a little larger than the two pieces; those are
    counted and the layouts named.
  * expansion -> "noman" and central -> "centre", the engine's names for them.
  * Heights are not carried. The input says tall, medium or low and not inches, and the engine
    already gives a dense feature a wall's height and a light one a step's.

The card frame is turned a quarter turn into the engine's, (x, y) -> (y, 44 - x), exactly as
build_layouts.py does and for the reasons given there. It is a rotation, not a reflection.
"""
import argparse, io, json, math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "missions", "layouts.json")
ENG_W, ENG_H = 60.0, 44.0
ROLE = {"home": "home", "expansion": "noman", "central": "centre"}


def area_of(poly):
    return abs(sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1]
                   for i in range(len(poly)))) / 2.0


def rot(p, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return (p[0] * c - p[1] * s, p[0] * s + p[1] * c)


def to_eng(p):
    """Card point -> engine point: a quarter turn."""
    return (p[1], ENG_H - p[0])


def hull(points):
    pts = sorted(set((round(x, 4), round(y, 4)) for x, y in points))
    if len(pts) < 3:
        return pts
    def half(seq):
        out = []
        for p in seq:
            while len(out) >= 2 and ((out[-1][0] - out[-2][0]) * (p[1] - out[-2][1])
                                     - (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0])) <= 1e-9:
                out.pop()
            out.append(p)
        return out
    lo, hi = half(pts), half(reversed(pts))
    return lo[:-1] + hi[:-1]


def axis_of(poly):
    """The angle of the polygon's longest edge, in degrees: the axis an L or a U is square to."""
    best, ang = -1.0, 0.0
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        if d > best:
            best, ang = d, math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    return ang


def rects_of(poly):
    """A polygon in engine coordinates -> ([{x, y, w, h, rot}], exact?)."""
    ang = axis_of(poly)
    flat = [rot(p, -ang) for p in poly]
    want = area_of(poly)
    ys = sorted(set(round(p[1], 3) for p in flat))
    ys = [y for i, y in enumerate(ys) if i == 0 or y - ys[i - 1] > 0.02]
    slabs = []
    for y0, y1 in zip(ys, ys[1:]):
        mid, xs = (y0 + y1) / 2.0, []
        for i in range(len(flat)):
            a, b = flat[i], flat[(i + 1) % len(flat)]
            if (a[1] - mid) * (b[1] - mid) < 0:
                xs.append(a[0] + (mid - a[1]) * (b[0] - a[0]) / (b[1] - a[1]))
        xs.sort()
        for x0, x1 in zip(xs[0::2], xs[1::2]):
            if x1 - x0 > 0.02:
                slabs.append([x0, x1, y0, y1])
    merged = []
    for s in slabs:                                   # one rectangle where two slabs stack exactly
        for m in merged:
            if abs(m[0] - s[0]) < 0.03 and abs(m[1] - s[1]) < 0.03 and abs(m[3] - s[2]) < 0.03:
                m[3] = s[3]
                break
        else:
            merged.append(list(s))
    got = sum((m[1] - m[0]) * (m[3] - m[2]) for m in merged)
    exact = bool(merged) and abs(got - want) <= 0.03 * max(want, 0.05)
    if not exact:                                     # not square to its own axis: enclose it
        xs, ys2 = [p[0] for p in flat], [p[1] for p in flat]
        merged = [[min(xs), max(xs), min(ys2), max(ys2)]]
    out = []
    for x0, x1, y0, y1 in merged:
        cx, cy = rot(((x0 + x1) / 2.0, (y0 + y1) / 2.0), ang)
        out.append({"x": round(cx, 2), "y": round(cy, 2), "w": round(x1 - x0, 2), "h": round(y1 - y0, 2),
                    "rot": round(ang, 2)})
    return out, exact


def box(poly):
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    return {"x": round((min(xs) + max(xs)) / 2.0, 2), "y": round((min(ys) + max(ys)) / 2.0, 2),
            "w": round(max(xs) - min(xs), 2), "h": round(max(ys) - min(ys), 2), "rot": 0}


def convert(doc):
    names = {d["id"]: d["name"] for d in doc["dispositions"]}
    stats = {"layouts": 0, "areas": 0, "features": 0, "rectangles": 0, "cut": 0, "enclosed": 0,
             "joined": 0, "hulled": 0, "hulledIn": set(), "orphans": 0, "problems": []}
    out = {}
    for L in doc["layouts"]:
        mine, theirs = L["matchup"].split("-vs-")
        slug = "%s-%d" % (L["matchup"], L["variant"])
        dep = doc["deployments"][L["deployment"]]
        areas, order = {}, []
        for p in L["pieces"]:
            if p["cls"] != "area":
                continue
            poly = [to_eng(q) for q in p["poly"]]
            areas[p["id"]] = {"poly": poly, "features": [], "objective": None, "cat": p.get("cat")}
            order.append(p["id"])
        for p in L["pieces"]:
            if p["cls"] != "feature":
                continue
            poly = [to_eng(q) for q in p["poly"]]
            host = p.get("parent")
            if host not in areas:                     # a feature that names no area: the nearest one
                stats["orphans"] += 1
                cx = sum(q[0] for q in poly) / len(poly); cy = sum(q[1] for q in poly) / len(poly)
                host = min(order, key=lambda k: (box(areas[k]["poly"])["x"] - cx) ** 2 + (box(areas[k]["poly"])["y"] - cy) ** 2)
            rects, exact = rects_of(poly)
            stats["features"] += 1
            stats["rectangles"] += len(rects)
            stats["cut"] += 1 if exact and len(rects) > 1 else 0
            stats["enclosed"] += 0 if exact else 1
            for r in rects:
                r["cat"] = "dense" if p.get("cat") == "dense" else "light"
                areas[host]["features"].append(r)
        for o in L["objectives"]:
            hosts = [h for h in o.get("host", []) if h in areas]
            if not hosts:
                stats["problems"].append("%s: objective %s has no area" % (slug, o.get("id")))
                continue
            keep = hosts[0]
            for other in hosts[1:]:
                both = areas[keep]["poly"] + areas[other]["poly"]
                h = hull(both)
                exact = abs(area_of(h) - area_of(areas[keep]["poly"]) - area_of(areas[other]["poly"])) <= 0.04 * area_of(h)
                areas[keep]["poly"] = h
                areas[keep]["features"] += areas[other]["features"]
                order.remove(other); del areas[other]
                stats["joined" if exact else "hulled"] += 1
                if not exact:
                    stats["hulledIn"].add(slug)
            areas[keep]["objective"] = ROLE.get(o.get("role"))
        eng = []
        for k in order:
            a = box(areas[k]["poly"])
            a["poly"] = [{"x": round(x, 2), "y": round(y, 2)} for x, y in areas[k]["poly"]]
            a["objective"] = areas[k]["objective"]
            a["features"] = areas[k]["features"]
            eng.append(a)
        zones = sorted(dep["zones"], key=lambda z: z["player"])
        if len(zones) != 2:
            stats["problems"].append("%s: %d deployment zones" % (slug, len(zones)))
        homes = sum(1 for a in eng if a["objective"] == "home")
        if homes != 2:
            stats["problems"].append("%s: %d home objectives" % (slug, homes))
        out[slug] = {
            "slug": slug, "name": "%s vs %s %d" % (names[mine], names[theirs], L["variant"]),
            "you": names[mine], "opponent": names[theirs], "variant": L["variant"],
            "deployment": dep["name"], "board": [doc["board"]["w"], doc["board"]["h"]], "image": None,
            "engine": {"board": [ENG_W, ENG_H], "areas": eng,
                       "zones": [[{"x": round(to_eng(q)[0], 2), "y": round(to_eng(q)[1], 2)} for q in z["poly"]] for z in zones],
                       "orphanFeatures": 0},
        }
        stats["layouts"] += 1
        stats["areas"] += len(eng)
    return out, stats


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--from", dest="src", required=True, help="the polygon layouts file (not in this repository)")
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--check", action="store_true", help="write nothing")
    a = ap.parse_args()
    with io.open(a.src, encoding="utf-8") as f:
        doc = json.load(f)
    layouts, st = convert(doc)
    print("%d layouts, %d areas, %d features as %d rectangles (%d cut from an L or a U, %d enclosed whole)"
          % (st["layouts"], st["areas"], st["features"], st["rectangles"], st["cut"], st["enclosed"]))
    print("%d two-area objectives joined exactly, %d joined by a hull larger than the two pieces (%s); %d features had no area of their own"
          % (st["joined"], st["hulled"], ", ".join(sorted(st["hulledIn"])) or "none", st["orphans"]))
    for p in st["problems"]:
        print("PROBLEM  " + p)
    if a.check:
        return 1 if st["problems"] else 0
    src = doc.get("source", {})
    built = {"_README": "GENERATED FILE - do not edit. Built by tools/ec_layouts.py from a polygon transcription of the layout cards.",
             "source": src.get("layouts") if isinstance(src, dict) else str(src),
             "note": "terrain area -> area, dense feature -> dense rectangles, light feature -> light rectangles. "
                     "Objectives on two areas are joined into one. Heights are not carried. That mapping is an interpretation.",
             "count": len(layouts), "layouts": layouts}
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with io.open(a.out, "w", encoding="utf-8") as f:
        json.dump(built, f, ensure_ascii=False, indent=1)
    print("wrote %s" % os.path.relpath(a.out, ROOT))
    return 1 if st["problems"] else 0


if __name__ == "__main__":
    sys.exit(main())
