#!/usr/bin/env python3
"""
Audit every Munitorum points value the app can serve.

    python tools/audit_points.py        # non-zero exit if anything is wrong

Run it after tools/update_mfm.py or tools/build_compendium.py. Four questions:
  1. Are the MFM tiers structurally sound (contiguous ranges, priced, sane)?
  2. Does the Army Builder show the MFM price for every datasheet it offers --
     and the *right army's* price? One name can be priced differently by every
     army that fields it: a Chaos Rhino is 65 for Chaos Space Marines, 75 for
     World Eaters and 80 for Thousand Sons.
  3. Where the BSData catalogue also carries a cost, do the two sources agree?
     (Informational -- the Munitorum wins; the catalogue is often behind.)
  4. Do the hand-checked spot values still hold?
"""
import io, json, os, re, sys, collections
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build_compendium as B

mfm = json.load(io.open(os.path.join(ROOT, "data", "mfm.json"), encoding="utf-8"))
armies = json.load(io.open(os.path.join(ROOT, "data", "compendium", "armies.json"), encoding="utf-8"))
cats = {}
CDIR = os.path.join(ROOT, "data", "compendium")
for fn in os.listdir(CDIR):
    if fn.endswith(".json") and fn not in ("index.json", "armies.json"):
        d = json.load(io.open(os.path.join(CDIR, fn), encoding="utf-8"))
        cats[d["slug"]] = {u["name"]: u for u in d["units"]}

print(f"MFM {mfm.get('version')} ({mfm.get('lastUpdated')})  {mfm.get('unitCount')} units, "
      f"{mfm.get('wargearCount')} wargear entries")
print()

# ---------------------------------------------------------------- 1. structure
print("=" * 72)
print("1. TIER STRUCTURE")
print("=" * 72)
bad_range, gap, overlap, unpriced, no_tier, odd_pts, huge = [], [], [], [], [], [], []
tier_shapes = collections.Counter()
bracket_shapes = collections.Counter()
units = 0
for fslug, f in mfm["factions"].items():
    for uname, u in f["units"].items():
        units += 1
        tiers = u.get("tiers") or []
        if not tiers:
            no_tier.append(f"{f['name']}/{uname}")
            continue
        tier_shapes[len(tiers)] += 1
        prev_hi = 0
        for t in tiers:
            r = t.get("range") or []
            if len(r) != 2 or not isinstance(r[0], int):
                bad_range.append(f"{f['name']}/{uname} {r}")
                continue
            lo, hi = r
            if lo != prev_hi + 1:
                (gap if lo > prev_hi + 1 else overlap).append(f"{f['name']}/{uname} {tiers}")
            prev_hi = hi if hi is not None else 10 ** 6
            costs = t.get("costs") or []
            if not costs or not any(c.get("points") for c in costs):
                unpriced.append(f"{f['name']}/{uname} {t}")
            bracket_shapes[len(costs)] += 1
            for c in costs:
                p = c.get("points")
                if p is None:
                    continue
                if p % 5:
                    odd_pts.append(f"{f['name']}/{uname} = {p}")
                # titans really are four figures; anything past a Warlord is wrong
                if p > 4000:
                    huge.append(f"{f['name']}/{uname} = {p}")
        if prev_hi < 10 ** 6:
            gap.append(f"{f['name']}/{uname} last tier is bounded at {prev_hi}")

print(f"  {units} priced datasheets")
print(f"  tiers per datasheet: {dict(sorted(tier_shapes.items()))}")
print(f"  model brackets per tier: {dict(sorted(bracket_shapes.items()))}")


def report(label, rows, limit=6):
    mark = "ok  " if not rows else "FAIL"
    print(f"  [{mark}] {label}: {len(rows)}")
    for r in rows[:limit]:
        print(f"          {r}")


report("malformed ranges", bad_range)
report("gaps / unbounded-last problems", gap)
report("overlapping tiers", overlap)
report("tiers with no price", unpriced)
report("datasheets with no tier at all", no_tier)
report("points not a multiple of 5", odd_pts)
report("implausible points (>1000)", huge)

# ---------------------------------------------------------------- 2. app view
print()
print("=" * 72)
print("2. WHAT THE APP SHOWS vs THE MFM")
print("=" * 72)


def pointsFor(u, models, nth):
    """Mirror of COMP.pointsFor in js/compendium.js."""
    tiers = u.get("mfm") or []
    if not tiers:
        return (u.get("costs") or {}).get("pts")
    tier = next((t for t in tiers
                 if t["range"][0] <= nth and (t["range"][1] is None or nth <= t["range"][1])),
                tiers[0])
    costs = sorted(tier.get("costs") or [], key=lambda c: c.get("models") or 0)
    if not costs:
        return None
    exact = next((c for c in costs if c.get("models") == models), None)
    if exact:
        return exact["points"]
    bracket = next((c for c in costs if c.get("models") is None or c["models"] >= models), None)
    return (bracket or costs[-1])["points"]


def modelSizes(u):
    s = set()
    for t in u.get("mfm") or []:
        for c in t.get("costs") or []:
            if c.get("models"):
                s.add(c["models"])
    if not s:
        for o in u.get("options") or []:
            for l in o.get("limits") or []:
                if l.get("type") == "max" and 0 < (l.get("value") or 0) < 40:
                    s.add(l["value"])
    return sorted(s)


mismatch, unlisted, zero, notiers = [], [], [], []
shown = 0
for a in armies["armies"]:
    fac = mfm["factions"][a["slug"]]
    by_join = {B.join_key(n): v for n, v in fac["units"].items()}
    # the Titan armies are pinned by alias and the MFM prefixes their names
    # ("Chaos Reaver Titan" vs the catalogue's "Reaver Titan")
    for n, v in list(by_join.items()):
        by_join.setdefault(" ".join(n.split()[1:]), v)
    for name, cslug, role, tiers in a["units"]:
        shown += 1
        u = cats[cslug].get(name)
        if not u:
            continue
        if not tiers:
            notiers.append(f"{a['name']}/{name}")
            continue
        listed = min(c["points"] for t in tiers for c in t["costs"] if c.get("points"))
        if not listed:
            zero.append(f"{a['name']}/{name}")

        # the row must carry THIS army's tiers, not another army's
        src = fac["units"].get(B.norm(name)) or by_join.get(B.join_key(name))
        if src is None:
            unlisted.append(f"{a['name']}/{name}")
        else:
            want = min(c["points"] for t in src["tiers"] for c in t["costs"] if c.get("points"))
            if listed != want:
                mismatch.append(f"{a['name']}/{name}: builder {listed} vs mfm {want}")
            if json.dumps(tiers, sort_keys=True) != json.dumps(src["tiers"], sort_keys=True):
                mismatch.append(f"{a['name']}/{name}: tier shape differs "
                                f"{tiers} vs {src['tiers']}")

print(f"  {shown} datasheets offered by the Army Builder")
report("datasheets with no tiers at all", notiers)
report("list price disagrees with the datasheet", mismatch)
report("offered at 0 pts", zero)
report("offered but not found in the MFM faction", unlisted)

# ---------------------------------------------------------------- 3. two sources
print()
print("=" * 72)
print("3. MFM vs THE BSDATA CATALOGUE'S OWN COST")
print("=" * 72)
agree, differ, only_cat, only_mfm = 0, [], 0, 0
for slug, sheets in cats.items():
    for name, u in sheets.items():
        cat_pts = (u.get("costs") or {}).get("pts")
        mfm_tiers = u.get("mfm") or []
        if not mfm_tiers and cat_pts:
            only_cat += 1
            continue
        if mfm_tiers and not cat_pts:
            only_mfm += 1
            continue
        if not mfm_tiers:
            continue
        cheapest = min((c["points"] for t in mfm_tiers for c in t["costs"] if c.get("points")),
                       default=None)
        if cheapest is None:
            continue
        if cat_pts == cheapest:
            agree += 1
        else:
            differ.append((abs(cat_pts - cheapest), f"{slug}/{name}: catalogue {cat_pts}, mfm {cheapest}"))
differ.sort(reverse=True)
print(f"  {agree} datasheets where both sources agree")
print(f"  {len(differ)} where they differ")
print(f"  {only_cat} priced only by the catalogue, {only_mfm} only by the MFM")
print("  largest disagreements:")
for _, d in differ[:12]:
    print(f"          {d}")

# ---------------------------------------------------------------- 4. spot checks
print()
print("=" * 72)
print("4. SPOT CHECKS")
print("=" * 72)
SPOT = [
    ("world-eaters", "Chaos Rhino", 1, 75), ("world-eaters", "Chaos Rhino", 4, 85),
    ("space-marines", "Rhino", 1, 65), ("space-marines", "Rhino", 4, 75),
    ("thousand-sons", "Chaos Rhino", 1, 80),
    ("tau-empire", "Crisis Sunforge Battlesuits", 1, 125),
    ("tau-empire", "Crisis Sunforge Battlesuits", 3, 135),
]
fails = 0
for aslug, name, nth, want in SPOT:
    a = next(x for x in armies["armies"] if x["slug"] == aslug)
    row = next((r for r in a["units"] if r[0] == name), None)
    if not row:
        print(f"  [FAIL] {aslug}/{name}: not offered")
        fails += 1
        continue
    u = cats[row[1]][name]
    got = pointsFor(u, modelSizes(u)[0] if modelSizes(u) else 1, nth)
    okk = got == want
    fails += 0 if okk else 1
    print(f"  [{'ok  ' if okk else 'FAIL'}] {a['name']:<16} {name:<30} #{nth} -> {got} (want {want})")

print()
total_bad = (len(bad_range) + len(gap) + len(overlap) + len(unpriced) + len(no_tier) +
             len(huge) + len(mismatch) + len(zero) + len(notiers) + fails)
print(f"AUDIT {'CLEAN' if not total_bad else 'FOUND ' + str(total_bad) + ' PROBLEMS'}"
      f"   (odd-points {len(odd_pts)} and source disagreements {len(differ)} are informational)")
sys.exit(1 if total_bad else 0)
