#!/usr/bin/env python3
"""
Fetch the 11th-edition mission data from Game Data Missions (gdmissions.app).

The site renders each card as a PNG at a predictable path; the HTML body text is a
placeholder, so the images are the payload:

    /assets/11th/primary-missions/<disposition>/<mission>.png
    /assets/11th/layouts/{with,no}-measurements/<a>-vs-<b>-<1..3>.png

    python tools/fetch_missions.py              # primaries + layouts
    python tools/fetch_missions.py --layouts-only
    python tools/fetch_missions.py --delay 2.0

Writes to data/missions/ (gitignored) plus data/missions/manifest.json holding the
5x5 matrix, so the rest of the app never has to re-derive it.

BE POLITE. This is a small community site. Requests are serialised with a delay and
back off on failure; hammering it returns 404s for assets that exist.
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "missions")
BASE = "https://gdmissions.app"
UA = {"User-Agent": "grimdark-tabletop/1.0 (personal research; contact via repo)"}

DISPOSITIONS = ["take-and-hold", "purge-the-foe", "disruption", "reconnaissance", "priority-assets"]

# MATRIX[you][opponent] -> your primary mission.
# Transcribed from /11th/matrix; cross-checked against each card's own "OPPONENT" footer.
MATRIX = {
    "take-and-hold": {
        "take-and-hold": "battlefield-dominance", "purge-the-foe": "immovable-object",
        "disruption": "determined-acquisition", "reconnaissance": "purge-and-secure",
        "priority-assets": "inescapable-dominion"},
    "purge-the-foe": {
        "take-and-hold": "unstoppable-force", "purge-the-foe": "meatgrinder",
        "disruption": "punishment", "reconnaissance": "consecrate",
        "priority-assets": "destroyers-wrath"},
    "disruption": {
        "take-and-hold": "death-trap", "purge-the-foe": "delaying-action",
        "disruption": "outmanoeuvre", "reconnaissance": "smoke-and-mirrors",
        "priority-assets": "locate-and-deny"},
    "reconnaissance": {
        "take-and-hold": "reconnaissance-sweep", "purge-the-foe": "triangulation",
        "disruption": "surveil-the-foe", "reconnaissance": "gather-intel",
        "priority-assets": "search-and-scour"},
    "priority-assets": {
        "take-and-hold": "secure-asset", "purge-the-foe": "vital-link",
        "disruption": "extract-relic", "reconnaissance": "vanguard-operation",
        "priority-assets": "sabotage"},
}

TITLES = {
    "battlefield-dominance": "Battlefield Dominance", "immovable-object": "Immovable Object",
    "determined-acquisition": "Determined Acquisition", "purge-and-secure": "Purge and Secure",
    "inescapable-dominion": "Inescapable Dominion", "unstoppable-force": "Unstoppable Force",
    "meatgrinder": "Meatgrinder", "punishment": "Punishment", "consecrate": "Consecrate",
    "destroyers-wrath": "Destroyer's Wrath", "death-trap": "Death Trap",
    "delaying-action": "Delaying Action", "outmanoeuvre": "Outmanoeuvre",
    "smoke-and-mirrors": "Smoke and Mirrors", "locate-and-deny": "Locate and Deny",
    "reconnaissance-sweep": "Reconnaissance Sweep", "triangulation": "Triangulation",
    "surveil-the-foe": "Surveil the Foe", "gather-intel": "Gather Intel",
    "search-and-scour": "Search and Scour", "secure-asset": "Secure Asset",
    "vital-link": "Vital Link", "extract-relic": "Extract Relic",
    "vanguard-operation": "Vanguard Operation", "sabotage": "Sabotage",
}


def fetch(url, dest, delay, tries=4):
    """Download one asset, backing off on failure. Returns 'ok' | 'skip' | 'fail'."""
    if os.path.exists(dest) and os.path.getsize(dest) > 1024:
        return "skip"
    wait = delay
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
            if len(body) < 1024:
                raise ValueError("suspiciously small response")
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as f:
                f.write(body)
            time.sleep(delay)
            return "ok"
        except Exception as e:
            if attempt == tries - 1:
                print("      ! %s -> %s" % (os.path.basename(url), e))
                return "fail"
            wait *= 2
            print("      … retry in %.0fs (%s)" % (wait, e))
            time.sleep(wait)
    return "fail"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--delay", type=float, default=1.5, help="seconds between requests")
    ap.add_argument("--layouts-only", action="store_true")
    ap.add_argument("--primaries-only", action="store_true")
    ap.add_argument("--no-measurements", action="store_true", help="also grab the clean layouts")
    args = ap.parse_args()

    tally = {"ok": 0, "skip": 0, "fail": 0}

    def run(url, dest, label):
        r = fetch(url, dest, args.delay)
        tally[r] += 1
        print("   %-5s %s" % (r, label))

    if not args.layouts_only:
        print("Primary mission cards (25):")
        for you in DISPOSITIONS:
            for opp in DISPOSITIONS:
                m = MATRIX[you][opp]
                run("%s/assets/11th/primary-missions/%s/%s.png" % (BASE, you, m),
                    os.path.join(OUT, "primary", you, m + ".png"),
                    "%s vs %s -> %s" % (you, opp, m))

    if not args.primaries_only:
        print("\nTerrain layouts (unordered pairs x3):")
        seen = set()
        for a in DISPOSITIONS:
            for b in DISPOSITIONS:
                key = tuple(sorted((a, b)))
                if key in seen:
                    continue
                seen.add(key)
                for variant in (["with-measurements"] +
                                (["no-measurements"] if args.no_measurements else [])):
                    for n in (1, 2, 3):
                        # the site names layouts in one canonical order only
                        for x, y in ((a, b), (b, a)):
                            name = "%s-vs-%s-%d" % (x, y, n)
                            dest = os.path.join(OUT, "layouts", variant, name + ".png")
                            if os.path.exists(dest):
                                break
                            r = fetch("%s/assets/11th/layouts/%s/%s.png" % (BASE, variant, name),
                                      dest, args.delay, tries=2)
                            tally[r] += 1
                            if r in ("ok", "skip"):
                                print("   %-5s %s/%s" % (r, variant, name))
                                break
                        else:
                            print("   fail  neither ordering of %s/%s-vs-%s-%d" % (variant, a, b, n))

    manifest = {
        "source": BASE,
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "dispositions": DISPOSITIONS,
        "titles": TITLES,
        "matrix": MATRIX,
        "note": ("Primary is keyed on the ORDERED pair (you x opponent) — both players play "
                 "different primaries. Terrain layout is keyed on the UNORDERED pair."),
    }
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)

    print("\n%d downloaded, %d already present, %d failed -> %s"
          % (tally["ok"], tally["skip"], tally["fail"], os.path.relpath(OUT, ROOT)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
