#!/usr/bin/env python3
"""
Build data/base_sizes.json -- the real base diameter for each datasheet.

    python tools/fetch_base_sizes.py            # fetch and write
    python tools/fetch_base_sizes.py --check    # report only, write nothing

WHY THIS EXISTS
---------------
`base` is not cosmetic. It feeds Game.fpDerive(rBase, models), which is the
unit's blob radius, and Engine.baseRadius, which is the 2" model-to-model
coherency edge -- so a wrong base is a wrong engagement range, a wrong
coherency check and a wrong footprint on the table.

Nothing we already pull carries it. Measured, not assumed:
  * data/mfm.json          -- a points document; zero millimetre values
  * BSData catalogues      -- 2 millimetre values across all 46 files, and both
                              are markers (a 32mm Cult Ambush marker and a 40mm
                              objective marker), not model bases
  * the 31 GW rules PDFs   -- 4 millimetre values, all of them markers too
Games Workshop simply does not print base sizes in the free rules; they are on
the box and in the paid Codexes.

So this reads the Spikey Bits community reference guide, which lists them per
datasheet, grouped by faction. Measured against the compendium: 688 of 1106
unique datasheet names match exactly (62%), 69% with prefix matching.

OVALS
-----
137 entries are ovals and carry both dimensions. The engine models a unit as one
circular blob, so `mm` is the AREA-EQUIVALENT diameter, sqrt(w*h) -- exact for
area, forgiving on footprint. The real `w`/`h` are kept alongside it so true
elliptical geometry stays possible later without re-fetching.

Output is data/base_sizes.json, gitignored like the rest of data/ -- third-party
reference material, regenerated rather than committed.
"""

import argparse
import html
import json
import math
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "base_sizes.json")
SRC = "https://spikeybits.com/base-size-reference-guide/"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/126 Safari/537.36"}

# "120x92mm Oval Base", "150mmx95mm Oval Base", "105x70mm", "32mm"
SIZE = re.compile(r"^(?P<w>\d{2,3})\s*(?:mm)?\s*[x×]\s*(?P<h>\d{2,3})\s*mm"
                  r"|^(?P<d>\d{2,3})\s*mm", re.I)
# any size-looking text, used to skip list items that are prose
HAS_SIZE = re.compile(r"\d{2,3}\s*(?:mm)?\s*[x×]?\s*\d{0,3}\s*mm", re.I)
TAGS = re.compile(r"<[^>]+>")


def norm(s):
    """Lookup key: lowercase, punctuation folded to single spaces."""
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def clean(s):
    return html.unescape(TAGS.sub("", s)).replace(" ", " ").strip()


def parse(page):
    """Walk headings and list items in document order so each entry keeps its
       faction. The size sits at the END of the item, and unit names contain
       dashes of their own ("Caladius Grav-tank"), so split on the LAST
       separator whose right-hand side actually parses as a size."""
    out, faction = [], None
    for hd, li in re.findall(r"<h[23][^>]*>(.*?)</h[23]>|<li[^>]*>(.*?)</li>",
                             page, re.S):
        if hd:
            faction = clean(hd)
            continue
        text = clean(li)
        if not HAS_SIZE.search(text):
            continue
        parts = re.split(r"\s[–—-]\s", text)
        for i in range(len(parts) - 1, 0, -1):
            m = SIZE.match(parts[i].strip())
            if not m:
                continue
            w = int(m.group("w") or m.group("d"))
            h = int(m.group("h")) if m.group("h") else w
            out.append({
                "name": " - ".join(parts[:i]).strip(),
                "faction": faction,
                "w": w, "h": h,
                "oval": bool(m.group("w")),
                "mm": round(math.sqrt(w * h)),
                "raw": parts[i].strip(),
            })
            break
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="report only")
    a = ap.parse_args()

    try:
        page = urllib.request.urlopen(
            urllib.request.Request(SRC, headers=UA), timeout=90
        ).read().decode("utf-8", "replace")
    except Exception as e:
        sys.exit(f"could not fetch {SRC}: {e}")

    rows = parse(page)
    if len(rows) < 400:
        sys.exit(f"only {len(rows)} entries parsed — the page layout probably "
                 f"changed; refusing to overwrite a good table with a bad one.")

    sizes, dupes = {}, 0
    for r in rows:
        k = norm(r["name"])
        if not k:
            continue
        if k in sizes:
            dupes += 1
            continue                      # first listing wins
        sizes[k] = {"name": r["name"], "mm": r["mm"], "w": r["w"],
                    "h": r["h"], "oval": r["oval"]}

    ovals = sum(1 for v in sizes.values() if v["oval"])
    print(f"parsed {len(rows)} entries -> {len(sizes)} unique datasheets "
          f"({ovals} ovals, {dupes} duplicate names dropped)")

    if a.check:
        print("--check: nothing written")
        return

    doc = {
        "_README": "GENERATED by tools/fetch_base_sizes.py — do not edit by hand.",
        "source": SRC,
        "fetchedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "note": "mm is the area-equivalent diameter sqrt(w*h); for a round base "
                "w == h == mm. Community-maintained data, not from Games Workshop.",
        "count": len(sizes),
        "sizes": sizes,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"-> {os.path.relpath(OUT, ROOT)} ({os.path.getsize(OUT)/1024:.0f} KB)")


if __name__ == "__main__":
    main()
