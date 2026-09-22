#!/usr/bin/env python3
"""
Extract DETACHMENT stratagems from the faction pack PDFs.

    python tools/extract_stratagems.py            # -> data/stratagems.json
    python tools/extract_stratagems.py --list     # print what was found
    python tools/extract_stratagems.py --join     # check against the compendium

WHY THIS EXISTS. The engine ships the ten CORE stratagems (15.02-15.12) and
nothing else, so a detachment's own stratagems -- the ones a list is actually
built around -- were invisible. They are published in the faction packs in a
fully structured form:

    APOPLECTIC CLARITY
    1CP
    BRAZEN ENGINES STRATAGEM
    <flavour>
    WHEN:   Your Shooting phase or the Fight phase, ...
    TARGET: That DAEMON VEHICLE unit.
    EFFECT: Your unit's attacks can ignore modifiers to: BS, WS, hit rolls ...

so the name, the cost, the detachment that owns it and its three clauses all
come off one block of text.

WHAT THIS IS AND IS NOT. It is a REFERENCE EXTRACTION. `Game.useStratagem`
resolves effects through a hand-written switch, so a stratagem in this file is
something a player can read, not something the engine plays: adding 226 rows
does not add 226 playable abilities. Wiring an effect is a separate, per-
stratagem job, and the honest reason to pull the text first is that you cannot
implement what you cannot read.

COVERAGE IS PARTIAL AND THAT IS THE SOURCE'S DOING. Each faction pack is an
eight-page sampler carrying about three detachments, not a codex, so most
detachments in `data/compendium/armies.json` have no stratagems here at all.
--join reports exactly how many join, so nobody has to guess.

data/ is gitignored: the output regenerates from PDFs you already have.
"""

import argparse
import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDFS = os.path.join(ROOT, "data", "pdf")
OUT = os.path.join(ROOT, "data", "stratagems.json")

# NAME / nCP / "<DETACHMENT> STRATAGEM" -- the three lines that open every entry.
# Names carry apostrophes, commas and hyphens ("A TROPHY FOR THE THRONE",
# "DESTROYER'S WRATH"), so the class is wider than plain A-Z.
CAPS = r"[A-Z][A-Z ‘’'’,\-‑]"
HEAD = re.compile(rf"^({CAPS}{{3,44}})\n(\d)CP\n({CAPS}{{3,48}}) STRATAGEM", re.M)

# the labelled clauses, in the order the cards print them
LABELS = ("WHEN", "TARGET", "EFFECT", "RESTRICTIONS")


def clean(t):
    """Collapse the PDF's soft hyphens, bullets and hard wrapping."""
    t = t.replace("‑", "-").replace("­", "")
    t = re.sub(r"[▪▫•■]\s*", "", t)
    t = re.sub(r"\s*\n\s*", " ", t)
    return re.sub(r"\s{2,}", " ", t).strip()


def clauses(body):
    """Split a stratagem body into WHEN / TARGET / EFFECT / RESTRICTIONS."""
    hits = [(m.start(), m.group(1)) for m in re.finditer(r"\b(" + "|".join(LABELS) + r"):", body)]
    out = {}
    for i, (pos, label) in enumerate(hits):
        end = hits[i + 1][0] if i + 1 < len(hits) else len(body)
        out[label.lower()] = clean(body[pos + len(label) + 1:end])
    if hits:
        out["flavour"] = clean(body[:hits[0][0]])
    return out


def titlecase(t):
    """Title-case a SHOUTED name without breaking possessives.

    str.title() turns "MARSHAL’S HOUSEHOLD" into "Marshal’S Household" -- it
    treats the apostrophe as a word break -- and that one capital was enough to
    miss the detachment when joining against the compendium. Three of the 77 were
    lost to it, all of them possessives.
    """
    t = t.strip().replace("’", "'").replace("‘", "'")
    out = t.title()
    return re.sub(r"'S", "'s", out)


def faction_of(path):
    name = os.path.basename(path)[len("faction_pack_"):-len(".pdf")]
    return titlecase(name.replace("_", " "))


def extract(path):
    import fitz
    doc = fitz.open(path)
    text = "\n".join(pg.get_text() for pg in doc)
    doc.close()

    found, marks = [], list(HEAD.finditer(text))
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        body = text[m.end():end]
        row = {"name": m.group(1).strip(), "cp": int(m.group(2)),
               "detachment": titlecase(m.group(3)),
               "faction": faction_of(path)}
        row.update(clauses(body))
        # a row with no WHEN is a mis-parse, not a stratagem
        if row.get("when"):
            found.append(row)
    return found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--join", action="store_true")
    a = ap.parse_args()

    if not os.path.isdir(PDFS):
        print("data/pdf/ is missing — run tools/fetch_gw_pdfs.py first")
        return 2

    rows = []
    for f in sorted(os.listdir(PDFS)):
        if f.startswith("faction_pack_") and f.endswith(".pdf"):
            rows += extract(os.path.join(PDFS, f))

    dets = sorted({r["detachment"] for r in rows})
    facs = sorted({r["faction"] for r in rows})
    print(f"{len(rows)} detachment stratagems, {len(dets)} detachments, {len(facs)} factions")

    if a.list:
        cur = None
        for r in sorted(rows, key=lambda r: (r["faction"], r["detachment"], r["name"])):
            key = (r["faction"], r["detachment"])
            if key != cur:
                cur = key
                print(f"\n  {r['faction']} — {r['detachment']}")
            print(f"    {r['name']:<28} {r['cp']}CP  {r.get('when','')[:64]}")

    if a.join:
        army_path = os.path.join(ROOT, "data", "compendium", "armies.json")
        if not os.path.exists(army_path):
            print("\ndata/compendium/armies.json missing — run tools/build_compendium.py")
        else:
            armies = json.load(open(army_path, encoding="utf-8"))
            armies = armies if isinstance(armies, list) else armies.get("armies", [])
            known = {}
            for army in armies:
                for d in army.get("detachments", []):
                    known.setdefault(d["name"].lower(), army.get("name"))
            hit = [d for d in dets if d.lower() in known]
            print(f"\njoin against the compendium: {len(hit)} of {len(dets)} detachments match "
                  f"({len(known)} detachments known)")
            for d in dets:
                if d.lower() not in known:
                    print(f"    no compendium detachment named: {d}")

    payload = {"_README": "GENERATED by tools/extract_stratagems.py — do not edit by hand.",
               "note": "DETACHMENT stratagems, extracted from the faction pack PDFs. "
                       "REFERENCE ONLY: Game.useStratagem resolves effects through a "
                       "hand-written switch, so nothing here is playable until its effect "
                       "is implemented. Coverage is partial because each faction pack is "
                       "an eight-page sampler carrying about three detachments, not a codex.",
               "count": len(rows), "detachments": len(dets),
               "stratagems": rows}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(payload, open(OUT, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"\nwrote {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
