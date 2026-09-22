#!/usr/bin/env python3
"""
Fetch recent tournament lists from listhammer.info into data/meta/.

    python tools/fetch_meta_lists.py              # front page + every faction page
    python tools/fetch_meta_lists.py --faction tau-empire
    python tools/fetch_meta_lists.py --analyse    # report on what is already cached

listhammer.info is a Nuxt site, so every page ships its data as a flat
`_payload.json` next to it. That means one HTTP request per faction rather than
one per list -- ~31 requests for the whole corpus. Requests are cached on disk,
spaced out, and only re-fetched with --refresh.

Each list row carries the player, event, W-D-L, faction, detachment(s), Force
Disposition and the full roster text (units, per-unit points, wargear with model
counts, declared attached units, and enhancements named against their bearer) --
which is everything the army builder models.
"""

import argparse
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "meta")
CACHE = os.path.join(OUT, ".payload-cache")
BASE = "https://listhammer.info"
DELAY = 1.5                                    # seconds between requests

# the site's faction slugs; these very nearly match data/compendium/armies.json
FACTIONS = [
    "adepta-sororitas", "adeptus-custodes", "adeptus-mechanicus", "aeldari",
    "astra-militarum", "black-templars", "blood-angels", "chaos-daemons",
    "chaos-knights", "chaos-space-marines", "dark-angels", "death-guard",
    "deathwatch", "drukhari", "emperors-children", "genestealer-cult",
    "grey-knights", "imperial-agents", "imperial-knights", "leagues-of-votann",
    "necrons", "orks", "space-marines", "space-wolves", "tau-empire",
    "thousand-sons", "tyranids", "world-eaters",
]

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36",
      "Accept": "application/json,text/plain,*/*"}


def fetch(path, refresh=False):
    """GET <BASE><path>/_payload.json, cached on disk."""
    key = re.sub(r"[^a-z0-9]+", "_", path.lower()).strip("_") or "index"
    cached = os.path.join(CACHE, key + ".json")
    if os.path.exists(cached) and not refresh and os.path.getsize(cached) > 64:
        return io.open(cached, encoding="utf-8").read()
    url = f"{BASE}{path}/_payload.json" if path != "/" else f"{BASE}/_payload.json"
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        print(f"  !! {url} -> HTTP {e.code}")
        return None
    except Exception as e:
        print(f"  !! {url} -> {e}")
        return None
    os.makedirs(CACHE, exist_ok=True)
    io.open(cached, "w", encoding="utf-8").write(body)
    time.sleep(DELAY)
    return body


def rehydrate(payload_text):
    """
    Nuxt flattens its payload into one array where every value is either a
    literal or an integer index into that same array. Walk it back into real
    objects, then pick out the rows that look like list entries.
    """
    try:
        flat = json.loads(payload_text)
    except Exception:
        return []
    if not isinstance(flat, list):
        return []

    # In a Nuxt payload EVERY value inside an object is an index into `flat` --
    # including the plain numbers. Resolve one hop, then recurse into whatever
    # comes back. Treating small integers as literals produced nonsense like a
    # 17-171-128 win/draw/loss record.
    def deref(v, depth=0):
        if depth > 12 or not isinstance(v, int):
            return deref_value(v, depth)
        if 0 <= v < len(flat):
            return deref_value(flat[v], depth + 1)
        return v

    def deref_value(v, depth=0):
        if depth > 12:
            return v
        if isinstance(v, dict):
            return {k: deref(x, depth + 1) for k, x in v.items()}
        if isinstance(v, list):
            return [deref(x, depth + 1) for x in v]
        return v

    rows = []
    for o in flat:
        if isinstance(o, dict) and "listText" in o and "faction" in o:
            rows.append({k: deref(v) for k, v in o.items()})
    return rows


DISPOSITIONS = {"Take and Hold", "Purge the Foe", "Disruption",
                "Reconnaissance", "Priority Assets"}


def tidy(rows):
    out, seen = [], set()
    for r in rows:
        uid = r.get("listUid")
        if not uid or uid in seen:
            continue
        seen.add(uid)
        det = r.get("detachment") or ""
        out.append({
            "listUid": uid,
            "player": r.get("playerName"),
            "faction": r.get("faction"),
            "detachments": [d.strip() for d in str(det).split("|") if d.strip()],
            # a handful of rows resolve to something that is not one of the five;
            # drop it rather than carry a number through as a disposition
            "disposition": r.get("disposition") if r.get("disposition") in DISPOSITIONS else None,
            "event": r.get("eventName"),
            "players": r.get("numberOfPlayers"),
            "rounds": r.get("numberOfRounds"),
            "date": r.get("startDate"),
            "record": [r.get("wins"), r.get("draws"), r.get("losses")],
            "isRtt": bool(r.get("isRtt")),
            "listText": r.get("listText") or "",
        })
    return out


# ---------------------------------------------------------------- analysis
DP_RE = re.compile(r"\((\d+)\s*Detachment Points?\)", re.I)
SIZE_RE = re.compile(r"(Strike Force|Incursion|Combat Patrol|Onslaught)\s*\((\d[\d,]*)\s*Points?\)", re.I)


def analyse(lists):
    import collections
    print(f"\n{len(lists)} lists cached\n")

    fac = collections.Counter(l["faction"] for l in lists)
    print("by faction:")
    for f, n in fac.most_common(12):
        print(f"  {n:>4}  {f}")

    disp = collections.Counter(l["disposition"] for l in lists if l["disposition"])
    print("\nby Force Disposition:")
    for d, n in disp.most_common():
        print(f"  {n:>4}  {d}")

    ndet = collections.Counter(len(l["detachments"]) for l in lists)
    print("\ndetachments per list:", dict(sorted(ndet.items())))

    # the question the core rules would not answer: what is the DP budget?
    by_size = collections.defaultdict(collections.Counter)
    for l in lists:
        dp = DP_RE.search(l["listText"])
        sz = SIZE_RE.search(l["listText"])
        if dp and sz:
            by_size[sz.group(1).title()][int(dp.group(1))] += 1
    print("\nDetachment Points actually spent, by battle size:")
    for size, counts in sorted(by_size.items()):
        tot = sum(counts.values())
        spread = ", ".join(f"{dp} DP x{n}" for dp, n in sorted(counts.items()))
        print(f"  {size:<14} n={tot:<4} max={max(counts)}   {spread}")

    top = collections.Counter()
    for l in lists:
        for m in re.finditer(r"^([A-Z][^\n(•◦]{2,50}?)\s*\((\d+)\s*Points?\)\s*$",
                             l["listText"], re.M):
            top[m.group(1).strip()] += 1
    print("\nmost-taken datasheets:")
    for u, n in top.most_common(15):
        print(f"  {n:>4}  {u}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--faction", action="append", help="one site faction slug")
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--analyse", action="store_true",
                    help="report on the cached corpus without fetching")
    args = ap.parse_args()

    store = os.path.join(OUT, "lists.json")
    have = {}
    if os.path.exists(store):
        for l in json.load(io.open(store, encoding="utf-8"))["lists"]:
            have[l["listUid"]] = l

    if not args.analyse:
        paths = ["/"] + [f"/factions/{f}" for f in (args.faction or FACTIONS)]
        print(f"fetching {len(paths)} pages from {BASE} (one request each, {DELAY}s apart)")
        for p in paths:
            body = fetch(p, args.refresh)
            if not body:
                continue
            rows = tidy(rehydrate(body))
            fresh = sum(1 for r in rows if r["listUid"] not in have)
            for r in rows:
                have[r["listUid"]] = r
            print(f"  {p:<34} {len(rows):>4} lists ({fresh} new)")

        os.makedirs(OUT, exist_ok=True)
        with io.open(store, "w", encoding="utf-8") as f:
            json.dump({"source": BASE,
                       "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                       "count": len(have),
                       "lists": sorted(have.values(), key=lambda l: l["listUid"])},
                      f, ensure_ascii=False, indent=1)
        print(f"\n-> {os.path.relpath(store, ROOT)}  ({len(have)} lists)")

    analyse(list(have.values()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
