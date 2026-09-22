#!/usr/bin/env python3
"""
Turn the hand-transcribed terrain layout cards into machine-readable JSON.

    python tools/build_layouts.py            # layouts/*.layout -> data/missions/layouts.json
    python tools/build_layouts.py --check    # validate only

Source of truth is `layouts/<slug>.layout`, one plain-text file per card,
transcribed from the dimensioned plans in
`data/missions/layouts/with-measurements/`.

Reading the cards
-----------------
Every measurement on a card is a leader line from a dot on a piece's edge to a
board edge, labelled with the distance. So `5 ^` above a baseplate means its top
edge sits 5" from the top of the board, and `20 ^` below it means its bottom edge
sits 20" from the top -- the plate is 15" tall. The transcription records the
resulting absolute coordinates, with the card's own numbers kept in a comment so
the arithmetic can be rechecked.

Coordinates are inches from the TOP-LEFT of the board AS DRAWN (attacker's edge
at the top). The engine's own boards are landscape, so `orient` records how to
rotate this into play.

A note on interpretation
------------------------
The cards give baseplates, ruin walls and obstacles. The engine models terrain as
areas containing dense / light / exposed features (13.01-13.11). The mapping used
here -- baseplate becomes an area, ruin wall becomes a dense feature, obstacle
becomes a light feature -- is a reading of the rules, not something the card
states. It is applied in one place so it can be argued with.
"""

import argparse
import io
import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "layouts")
OUT = os.path.join(ROOT, "data", "missions", "layouts.json")

DISPOSITIONS = {"take and hold", "purge the foe", "disruption",
                "reconnaissance", "priority assets"}
DEPLOYMENTS = {"dawn of war", "hammer and anvil", "search and destroy",
               "crucible of battle", "tipping point", "sweeping engagement",
               "the crucible", "no mercy"}
OBJ_KINDS = {"home", "centre", "noman"}
PIECES = {"plate", "wall", "obstacle"}


class LayoutError(Exception):
    pass


NUM = r"-?\d+(?:\.\d+)?"
RECT = re.compile(
    rf"^(?P<kind>plate|wall|obstacle)\s*:\s*(?P<tag>[a-z]*)\s*"
    rf"x1\s*(?P<x1>{NUM})\s+y1\s*(?P<y1>{NUM})\s+"
    rf"x2\s*(?P<x2>{NUM})\s+y2\s*(?P<y2>{NUM})"
    rf"(?:\s+rot\s*(?P<rot>{NUM}))?\s*$", re.I)


def parse(path):
    lines = io.open(path, encoding="utf-8").read().replace("\r", "").split("\n")
    L = {"slug": os.path.splitext(os.path.basename(path))[0],
         "name": None, "you": None, "opponent": None, "variant": None,
         "deployment": None, "board": None, "image": None,
         "mirror": False, "plates": [], "walls": [], "obstacles": [], "zones": []}

    def err(i, msg):
        raise LayoutError(f"{os.path.basename(path)}:{i + 1}: {msg}")

    for i, raw in enumerate(lines):
        t = raw.strip()
        if not t or t.startswith("#"):
            continue

        head = re.match(r"^(layout|you|opponent|variant|deployment|board|image|mirror)\s*:\s*(.*)$",
                        t, re.I)
        if head:
            k, v = head.group(1).lower(), head.group(2).strip()
            if k == "board":
                m = re.match(rf"^({NUM})\s*[x×]\s*({NUM})$", v)
                if not m:
                    err(i, f"board must look like '44 x 60', got {v!r}")
                L["board"] = [float(m.group(1)), float(m.group(2))]
            elif k == "layout":
                L["name"] = v
            elif k == "mirror":
                L["mirror"] = v.strip().lower() in ("yes", "true", "1", "180")
            elif k == "variant":
                L["variant"] = int(re.sub(r"\D", "", v) or 0)
            else:
                L[k] = v
            continue

        # zone: the deployment zones the card itself draws. Listed attacker first.
        # Having these means deployment comes from the layout rather than from a
        # separately chosen map, which is what C9 asks for.
        zm = re.match(rf"^zone\s*:\s*(?P<who>attacker|defender)\s+"
                      rf"x1\s*(?P<x1>{NUM})\s+y1\s*(?P<y1>{NUM})\s+"
                      rf"x2\s*(?P<x2>{NUM})\s+y2\s*(?P<y2>{NUM})\s*$", t, re.I)
        if zm:
            x1, y1, x2, y2 = (float(zm.group(g)) for g in ("x1", "y1", "x2", "y2"))
            if x2 <= x1 or y2 <= y1:
                err(i, "zone x2/y2 must exceed x1/y1")
            L["zones"].append({"who": zm.group("who").lower(), "x": x1, "y": y1,
                               "w": round(x2 - x1, 2), "h": round(y2 - y1, 2)})
            continue

        # poly: <kind> (x,y) (x,y) ... -- for the large footprints whose corners
        # are cut at 45 degrees, which a rectangle cannot express
        pm = re.match(rf"^(?P<kind>plate|wall|obstacle)poly\s*:\s*(?P<tag>[a-z]*)\s*(?P<pts>.+)$",
                      t, re.I)
        if pm:
            pts = re.findall(rf"\(\s*({NUM})\s*,\s*({NUM})\s*\)", pm.group("pts"))
            if len(pts) < 3:
                err(i, "a polygon needs at least three (x,y) points")
            poly = [{"x": float(a), "y": float(b)} for a, b in pts]
            xs = [q["x"] for q in poly]; ys = [q["y"] for q in poly]
            rect = {"x": min(xs), "y": min(ys),
                    "w": round(max(xs) - min(xs), 2), "h": round(max(ys) - min(ys), 2),
                    "rot": 0, "poly": poly}
            kind = pm.group("kind").lower(); tag = (pm.group("tag") or "").lower()
            if kind == "plate":
                if tag and tag not in OBJ_KINDS:
                    err(i, f"unknown objective kind {tag!r}")
                rect["objective"] = tag or None
                L["plates"].append(rect)
            elif kind == "wall":
                L["walls"].append(rect)
            else:
                L["obstacles"].append(rect)
            continue

        m = RECT.match(t)
        if not m:
            err(i, f"cannot read {t!r}. Expected 'plate: <kind> x1 N y1 N x2 N y2 N', "
                   "or one of layout: you: opponent: variant: deployment: board: image:")
        x1, y1, x2, y2 = (float(m.group(g)) for g in ("x1", "y1", "x2", "y2"))
        if x2 <= x1 or y2 <= y1:
            err(i, f"x2/y2 must exceed x1/y1 (got {x1},{y1} -> {x2},{y2})")
        kind = m.group("kind").lower()
        tag = (m.group("tag") or "").lower()
        rect = {"x": x1, "y": y1, "w": round(x2 - x1, 2), "h": round(y2 - y1, 2),
                "rot": float(m.group("rot") or 0)}
        if kind == "plate":
            if tag and tag not in OBJ_KINDS:
                err(i, f"unknown objective kind {tag!r} -- expected home, centre or noman")
            rect["objective"] = tag or None
            L["plates"].append(rect)
        elif kind == "wall":
            L["walls"].append(rect)
        else:
            L["obstacles"].append(rect)

    # The cards are 180-degree rotationally symmetric. With `mirror: yes` only half
    # is transcribed and the partner of every piece is generated -- half the numbers
    # to read by eye, and symmetry exact by construction rather than by luck.
    if L["mirror"]:
        bw, bh = L["board"]
        for grp in ("plates", "walls", "obstacles"):
            for r in list(L[grp]):
                twin = {"x": round(bw - r["x"] - r["w"], 2),
                        "y": round(bh - r["y"] - r["h"], 2),
                        "w": r["w"], "h": r["h"],
                        "rot": -r.get("rot", 0)}
                if "objective" in r:
                    twin["objective"] = r["objective"]
                if r.get("poly"):
                    twin["poly"] = [{"x": round(bw - q["x"], 2), "y": round(bh - q["y"], 2)}
                                    for q in reversed(r["poly"])]
                L[grp].append(twin)

    for k in ("name", "you", "opponent", "deployment", "board"):
        if not L[k]:
            raise LayoutError(f"{os.path.basename(path)}: missing '{k}:'")
    if L["you"].lower() not in DISPOSITIONS:
        raise LayoutError(f"{os.path.basename(path)}: unknown disposition {L['you']!r}")
    if L["opponent"].lower() not in DISPOSITIONS:
        raise LayoutError(f"{os.path.basename(path)}: unknown disposition {L['opponent']!r}")
    if L["deployment"].lower() not in DEPLOYMENTS:
        raise LayoutError(f"{os.path.basename(path)}: unknown deployment map "
                          f"{L['deployment']!r}. Known: " + ", ".join(sorted(DEPLOYMENTS)))
    if not L["plates"]:
        raise LayoutError(f"{os.path.basename(path)}: no baseplates")

    # every card states six objectives; check the transcription agrees
    objs = [p for p in L["plates"] if p["objective"]]
    if len(objs) != 6:
        raise LayoutError(f"{os.path.basename(path)}: {len(objs)} objectives, "
                          "the cards all have 6")
    homes = sum(1 for o in objs if o["objective"] == "home")
    if homes != 2:
        raise LayoutError(f"{os.path.basename(path)}: {homes} home objectives, expected 2")

    # nothing may fall off the board
    bw, bh = L["board"]
    for grp in ("plates", "walls", "obstacles"):
        for r in L[grp]:
            if r["x"] < -0.6 or r["y"] < -0.6 or \
               r["x"] + r["w"] > bw + 0.6 or r["y"] + r["h"] > bh + 0.6:
                raise LayoutError(f"{os.path.basename(path)}: a {grp[:-1]} at "
                                  f"({r['x']},{r['y']}) {r['w']}x{r['h']} is off a "
                                  f"{bw}x{bh} board")

    if L["zones"]:
        if len(L["zones"]) != 2 or {z["who"] for z in L["zones"]} != {"attacker", "defender"}:
            raise LayoutError(f"{os.path.basename(path)}: give both an attacker and a "
                              "defender zone, or neither")
        L["zones"].sort(key=lambda z: z["who"] != "attacker")   # attacker first

    # the layouts are 180-degree rotationally symmetric; warn if badly off
    L["symmetryError"] = symmetry_error(L)
    L["engine"] = to_engine(L)
    return L


ENG_W, ENG_H = 60.0, 44.0


def to_engine(L):
    """Card coordinates -> engine coordinates.

    The two differ in three ways at once, which is why `layouts.json` was
    unusable by the engine until this existed:

      card    44 wide x 60 tall, portrait, attacker along the TOP edge,
              x/y = a piece's TOP-LEFT corner
      engine  60 wide x 44 tall, landscape,
              x/y = a piece's CENTRE (see rectPoly in js/engine.js)

    The map is  (x, y) -> (y, 44 - x).  Its determinant is +1, so it is a proper
    rotation: the layout is turned a quarter turn, not mirrored. That matters --
    a reflected board is a different board, and reflecting one silently would be
    exactly the kind of invented data this project tries not to ship.

    Under that map a rectangle keeps its w and h and its angle shifts by -90
    (worked through: the card's x-axis maps to engine direction (0,-1)).

    Deployment zones are carried through the same transform rather than taken
    from DEPLOYMENTS, because the card states them -- which is what C9 asks for.
    """
    def pt(p):
        return {"x": round(p["y"], 2), "y": round(ENG_H - p["x"], 2)}

    def conv(r):
        out = {"x": round(r["y"] + r["h"] / 2, 2),
               "y": round(ENG_H - (r["x"] + r["w"] / 2), 2),
               "w": r["w"], "h": r["h"],
               "rot": round(r.get("rot", 0) - 90, 2)}
        if r.get("poly"):
            out["poly"] = [pt(q) for q in r["poly"]]
        return out

    def centre(r):
        if r.get("poly"):
            xs = [q["x"] for q in r["poly"]]; ys = [q["y"] for q in r["poly"]]
            return sum(xs) / len(xs), sum(ys) / len(ys)
        return r["x"] + r["w"] / 2, r["y"] + r["h"] / 2

    def inside(r, plate):
        cx, cy = centre(r)
        return (plate["x"] - .5 <= cx <= plate["x"] + plate["w"] + .5
                and plate["y"] - .5 <= cy <= plate["y"] + plate["h"] + .5)

    # A feature belongs to the baseplate it sits on. Anything that lands on no
    # plate is attached to the nearest one rather than dropped, and counted.
    orphans = 0
    buckets = [[] for _ in L["plates"]]
    for cat, grp in (("dense", "walls"), ("light", "obstacles")):
        for r in L[grp]:
            hits = [i for i, p in enumerate(L["plates"]) if inside(r, p)]
            if not hits:
                orphans += 1
                cx, cy = centre(r)
                hits = [min(range(len(L["plates"])),
                            key=lambda i: (L["plates"][i]["x"] + L["plates"][i]["w"] / 2 - cx) ** 2
                                          + (L["plates"][i]["y"] + L["plates"][i]["h"] / 2 - cy) ** 2)]
            f = conv(r)
            f["cat"] = cat
            buckets[hits[0]].append(f)

    areas = []
    for p, feats in zip(L["plates"], buckets):
        a = conv(p)
        a["objective"] = p.get("objective")
        a["features"] = feats
        areas.append(a)

    zones = None
    if L.get("zones"):
        zones = []
        for z in L["zones"]:
            corners = [{"x": z["x"], "y": z["y"]},
                       {"x": z["x"] + z["w"], "y": z["y"]},
                       {"x": z["x"] + z["w"], "y": z["y"] + z["h"]},
                       {"x": z["x"], "y": z["y"] + z["h"]}]
            zones.append([pt(c) for c in corners])

    return {"board": [ENG_W, ENG_H], "areas": areas, "zones": zones,
            "orphanFeatures": orphans}


def symmetry_error(L):
    """Mean distance from each plate to its rotational partner, in inches."""
    bw, bh = L["board"]
    pts = [(p["x"] + p["w"] / 2, p["y"] + p["h"] / 2) for p in L["plates"]]
    if not pts:
        return 0.0
    tot = 0.0
    for x, y in pts:
        mx, my = bw - x, bh - y
        tot += min((abs(mx - a) ** 2 + abs(my - b) ** 2) ** 0.5 for a, b in pts)
    return round(tot / len(pts), 2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    if not os.path.isdir(SRC):
        print(f"no {os.path.relpath(SRC, ROOT)} — nothing to build")
        return 1
    files = sorted(f for f in os.listdir(SRC) if f.endswith(".layout"))
    done, todo, errors, out = [], [], [], []
    for fn in files:
        path = os.path.join(SRC, fn)
        body = io.open(path, encoding="utf-8").read()
        if not re.search(r"^\s*plate\s*:", body, re.M):
            todo.append(fn[:-7])
            continue
        try:
            L = parse(path)
        except LayoutError as e:
            errors.append(str(e))
            continue
        done.append(L["slug"])
        out.append(L)

    print(f"{len(done)}/{len(files)} layouts transcribed"
          + (f", {len(todo)} still blank" if todo else ""))
    if todo:
        print("  still to do: " + ", ".join(sorted(todo)))
    for e in errors:
        print("  ERROR " + e)
    if errors:
        return 1
    for L in out:
        if L["symmetryError"] > 3.0:
            print(f"  ! {L['slug']}: baseplates are {L['symmetryError']}\" off rotational "
                  "symmetry — worth rechecking the numbers")
    if args.check or not out:
        return 0

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    doc = {"_README": "GENERATED FILE - do not edit. Edit layouts/*.layout and re-run "
                      "tools/build_layouts.py.",
           "source": "hand-transcribed from the dimensioned terrain layout cards",
           "note": "baseplate -> terrain area, ruin wall -> dense feature, "
                   "obstacle -> light feature. That mapping is an interpretation.",
           "count": len(out),
           "layouts": {L["slug"]: L for L in out}}
    with io.open(OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    plates = sum(len(L["plates"]) for L in out)
    walls = sum(len(L["walls"]) for L in out)
    obs = sum(len(L["obstacles"]) for L in out)
    print(f"-> {os.path.relpath(OUT, ROOT)}  ({len(out)} layouts, {plates} baseplates, "
          f"{walls} walls, {obs} obstacles)")
    for L in out:
        e = L["engine"]
        print(f"   {L['slug']}: {len(e['areas'])} engine areas, "
              f"{sum(len(a['features']) for a in e['areas'])} features, "
              f"zones {'from the card' if e['zones'] else 'from ' + L['deployment']}"
              + (f", {e['orphanFeatures']} features sat on no baseplate and were "
                 "attached to the nearest" if e["orphanFeatures"] else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
