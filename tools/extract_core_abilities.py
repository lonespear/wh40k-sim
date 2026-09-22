#!/usr/bin/env python3
"""
Pull each datasheet's CORE abilities out of the faction pack PDFs.

    python tools/extract_core_abilities.py            # -> data/core_abilities.json
    python tools/extract_core_abilities.py --check    # report only, write nothing

WHY THIS EXISTS
---------------
The BSData 11e catalogues do not carry a datasheet's core abilities in any form
`tools/build_compendium.py` can see. A Space Marine Scout Squad comes out of
BSData with keywords `Infantry, Grenades, Imperium, Smoke, Scout Squad` and one
ability, "Guerrilla Tactics"; an Aeldari Rangers datasheet contains the string
"scout" nowhere at all. So Scouts, Deep Strike, Infiltrators, Lone Operative and
Stealth were simply absent, and every rule keyed on them (M7 reserves and scout
moves, Stealth in `hasCover`, Feel No Pain) had nothing to read.

The faction packs do carry them, in a form that parses cleanly. Every datasheet
page has a KEYWORDS line whose LAST entry is the datasheet's own name, and an
ABILITIES block whose first line is the core list:

    KEYWORDS: Infantry, Aeldari, Character, Epic Hero, Anhrathe, Prince Yriel
    ...
    ABILITIES
    CORE: Leader, Scouts 7"
    FACTION: Battle Focus

So a CORE line belongs to the most recent KEYWORDS line, provided no other
KEYWORDS line intervenes -- a datasheet with no core abilities has no CORE line
at all, and without that bound its neighbour's would be stolen.

COVERAGE
--------
Only the faction packs actually in `data/pdf/` can contribute, and there are 13
of them against 30 Munitorum armies. This closes the gap for those and reports
honestly on the rest; it does not invent anything for a faction whose pack is
missing.
"""

import argparse
import io
import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

try:
    import fitz  # PyMuPDF
except ImportError:
    sys.exit("PyMuPDF is required:  pip install pymupdf")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF_DIR = os.path.join(ROOT, "data", "pdf")
OUT = os.path.join(ROOT, "data", "core_abilities.json")

CORE_RE = re.compile(r"^CORE:\s*(.+)$", re.M)

# A datasheet's own name is the LAST entry on its KEYWORDS line. Two things make
# that harder than it sounds, and both appear in these files:
#   * the line wraps, so the name continues on the following line(s) -- read to
#     the FACTION KEYWORDS line rather than to the end of the line;
#   * Dark Angels prints CORE *above* KEYWORDS, so a CORE line has to be able to
#     attach to the block below it as well as the one above.
# Anchoring on the page's capitalised title instead does not work: the running
# header matches too, and every CORE line on the page collapses onto it.
KW_BLOCK = re.compile(
    r"^KEYWORDS:[ \t]*(.+?)(?=^FACTION KEYWORDS:|^[A-Z][A-Z ]{5,}$|\Z)", re.M | re.S)

# The core abilities that mean something to the engine. Anything else on a CORE
# line (Leader, Support, Deadly Demise, Firing Deck...) is kept in the file for
# completeness but is not what this was built for.
INTERESTING = re.compile(
    r"^(scouts?\s*\d+\s*\"?|deep strike|infiltrators?|lone operative(\s*\d+\s*\"?)?|"
    r"stealth|fights first|feel no pain\s*\d\+)$", re.I)


def norm(s):
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def split_core(line):
    """'Leader, Scouts 7", Deadly Demise 1' -> the individual abilities."""
    out = []
    for part in line.split(","):
        p = part.strip().rstrip(".").strip()
        # a trailing inch mark can be lost to the split when it ends the line
        if p:
            out.append(p)
    return out


def keyword_blocks(text):
    """(offset, datasheet name) for every KEYWORDS block on the page."""
    out = []
    for m in KW_BLOCK.finditer(text):
        body = re.sub(r"\s+", " ", m.group(1)).strip()
        parts = [p.strip() for p in body.split(",") if p.strip()]
        if parts:
            out.append((m.start(), parts[-1]))
    return out


def parse_pdf(path):
    """{datasheet name -> [core abilities]} for one faction pack."""
    doc = fitz.open(path)
    found = {}
    for page in doc:
        text = page.get_text()
        blocks = keyword_blocks(text)
        if not blocks:
            continue
        for m in CORE_RE.finditer(text):
            pos = m.start()
            before = [b for b in blocks if b[0] < pos]
            after = [b for b in blocks if b[0] > pos]
            # prefer the block this CORE line follows; fall back to the one it
            # precedes, which is the Dark Angels layout
            name = before[-1][1] if before else (after[0][1] if after else None)
            if not name:
                continue
            row = found.setdefault(name, [])
            for a in split_core(m.group(1)):
                if a not in row:
                    row.append(a)
    doc.close()
    return found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    if not os.path.isdir(PDF_DIR):
        print(f"no {os.path.relpath(PDF_DIR, ROOT)} — nothing to read")
        return 1
    packs = sorted(f for f in os.listdir(PDF_DIR)
                   if f.startswith("faction_pack_") and f.endswith(".pdf"))
    if not packs:
        print("no faction pack PDFs in data/pdf/")
        return 1

    table, per_pack = {}, []
    for fn in packs:
        got = parse_pdf(os.path.join(PDF_DIR, fn))
        interesting = 0
        for name, abils in got.items():
            k = norm(name)
            if not k:
                continue
            row = table.setdefault(k, {"name": name, "core": []})
            for a in abils:
                if a not in row["core"]:
                    row["core"].append(a)
                if INTERESTING.match(a):
                    interesting += 1
        per_pack.append((fn.replace("faction_pack_", "").replace(".pdf", ""),
                         len(got), interesting))

    print(f"{'faction pack':<26} {'datasheets':>10} {'engine-relevant':>16}")
    for name, n, i in per_pack:
        print(f"{name:<26} {n:>10} {i:>16}")

    tally = {}
    for row in table.values():
        for a in row["core"]:
            if INTERESTING.match(a):
                key = re.sub(r"\s*\d+\s*\"?$", "", a).strip().title()
                tally[key] = tally.get(key, 0) + 1
    print(f"\n{len(table)} datasheets carry a CORE line")
    print("engine-relevant abilities found:")
    for k in sorted(tally, key=lambda x: -tally[x]):
        print(f"   {tally[k]:>4}  {k}")

    if args.check:
        return 0
    doc = {"_README": "GENERATED - do not edit. Rebuild with "
                      "tools/extract_core_abilities.py, then tools/build_compendium.py.",
           "source": "CORE: lines from the faction pack PDFs in data/pdf/",
           "packs": [p[0] for p in per_pack],
           "count": len(table),
           "datasheets": table}
    with io.open(OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print(f"\n-> {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
