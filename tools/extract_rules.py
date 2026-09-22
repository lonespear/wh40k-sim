#!/usr/bin/env python3
"""
Extract the Core Rules PDF into structured, section-numbered JSON.

The core rules are written with reference numbers on every subsection
(01.04 Measuring Distances, 05.01 Hit Rolls, 24.03 [ANTI], ...). Those
numbers are stable and are exactly what we need to (a) diff the engine
against the rules and (b) drive an in-app reference.

    python tools/extract_rules.py                       # -> data/rules_core.json
    python tools/extract_rules.py --pdf other.pdf --out data/x.json
    python tools/extract_rules.py --index               # print the section index
    python tools/extract_rules.py --show 05.01          # print one section

The source PDFs live in `data/pdf/` and are gitignored, as is the output: both are
derived from your own copies and stay local.
Requires PyMuPDF (`pip install pymupdf`), which is already present here.
"""

import argparse
import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):          # Windows consoles default to cp1252
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

try:
    import fitz  # PyMuPDF
except ImportError:
    sys.exit("PyMuPDF is required:  pip install pymupdf")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_PDF = os.path.join(ROOT, "data", "pdf", "new40k_core_rules.pdf")
DEFAULT_OUT = os.path.join(ROOT, "data", "rules_core.json")

# "MEASURING DISTANCES 01.04" / "[ANTI] 24.03" / bare "07.01"
SECTION_RE = re.compile(r"^(?P<title>.*?)\s*(?P<num>\d{2}\.\d{2})\s*$")
BARE_NUM_RE = re.compile(r"^(\d{2}\.\d{2})$")


def clean(s):
    s = s.replace("­", "").replace("ﬁ", "fi").replace("ﬂ", "fl")
    s = s.replace("’", "'").replace("‘", "'")
    s = s.replace("“", '"').replace("”", '"')
    s = s.replace("\t", " ")
    s = re.sub(r"[  ]+", " ", s)
    return s.strip()


# The Rules Appendix (the last few pages) carries no section numbers at all, so
# the numbered-section scanner below cannot see it -- and every line of it was
# being appended to whichever numbered section came last. In the shipped
# extraction that was 24.32 SCOUT MOVE, which silently swallowed the whole of
# Destroyed, Different Move Characteristics, Eligible to Fight but Unable to
# Fight, Revived, Mixed Keywords, Objectives Not Within a Terrain Area and every
# FAQ. Three separate rules sweeps searched that text by heading and found
# nothing, because the heading was inside another section's body.
#
# Appendix entries are given numbers of their own, `A.01` upward, so they can be
# cited and searched like any other section.
APPENDIX_START = re.compile(r"^RULES APPENDIX$")
APPENDIX_HEAD = re.compile(r"^[A-Z][A-Z0-9''\u2018\u2019 ,\u2011\u2013/\-]{2,60}$")   # 3 chars minimum, so a heading as short as FAQS is caught
# lines that look like headings but are page furniture or a quote banner
APPENDIX_SKIP = re.compile(r"^(RULES APPENDIX|SEE ALSO|\+\+.*\+\+|CONTINUED IN THE APP)$")


def extract_appendix(doc, first_page):
    """Every unnumbered entry from `first_page` on, as its own section."""
    out, cur = [], None
    for pno in range(first_page, doc.page_count):
        for raw in doc[pno].get_text().split("\n"):
            line = clean(raw)
            if not line or APPENDIX_SKIP.match(line):
                continue
            if APPENDIX_HEAD.match(line) and not line.isdigit():
                # A heading wraps: "STARTING STRENGTH" and "AND HALF-STRENGTH"
                # are two lines of one title, and treating them as two entries
                # gave a section called "AND HALF-STRENGTH" whose body was a
                # table cell. Consecutive heading lines are one heading.
                if cur is not None and not cur["lines"]:
                    cur["title"] = (cur["title"] + " " + line).strip()
                else:
                    cur = {"title": line, "page": pno, "lines": []}
                    out.append(cur)
            elif cur is not None:
                cur["lines"].append(line)
    secs = []
    for i, s in enumerate(out, 1):
        body = re.sub(r"\s+", " ", " ".join(s["lines"])).strip()
        if len(body) < 40:                       # a heading with no body under it
            continue
        secs.append({"num": f"A.{len(secs) + 1:02d}", "title": s["title"],
                     "page": s["page"], "chapter": "A", "text": body})
    return secs


def extract(pdf_path):
    doc = fitz.open(pdf_path)
    sections = []
    cur = None
    pending_title = None
    appendix_from = None

    for pno, page in enumerate(doc):
        for raw in page.get_text().split("\n"):
            line = clean(raw)
            if not line:
                continue

            num = None
            title = None

            if APPENDIX_START.match(line) and appendix_from is None:
                appendix_from = pno
            if appendix_from is not None:
                continue          # handled by extract_appendix, not by `cur`

            m = SECTION_RE.match(line)
            if m and m.group("title").strip():
                title, num = clean(m.group("title")), m.group("num")
            elif BARE_NUM_RE.match(line):
                num = line
                title = pending_title or ""
            else:
                # remember a possible heading (short, mostly uppercase)
                letters = [c for c in line if c.isalpha()]
                if letters and len(line) < 60 and \
                   sum(1 for c in letters if c.isupper()) / len(letters) > 0.85:
                    pending_title = line
                if cur is not None:
                    cur["lines"].append(line)
                continue

            cur = {"num": num, "title": title, "page": pno, "lines": []}
            sections.append(cur)
            pending_title = None

    appendix = extract_appendix(doc, appendix_from) if appendix_from is not None else []
    doc.close()

    out = []
    for s in sections:
        body = " ".join(s["lines"])
        body = re.sub(r"\s+", " ", body).strip()
        out.append({
            "num": s["num"],
            "title": s["title"],
            "page": s["page"],
            "chapter": s["num"].split(".")[0],
            "text": body,
        })

    # de-duplicate repeated headers, keeping the longest body per section number
    best = {}
    for s in out:
        k = s["num"]
        if k not in best or len(s["text"]) > len(best[k]["text"]):
            best[k] = s
    return [best[k] for k in sorted(best)] + appendix


CHAPTERS = {
    "01": "Core Concepts", "02": "Datasheets", "03": "Moving & Setting Up",
    "04": "Making Attacks", "05": "Attack Sequence", "06": "Additional Concepts",
    "07": "The Battle Round", "08": "Command Phase", "09": "Movement Phase",
    "10": "Shooting Phase", "11": "Charge Phase", "12": "Fight Phase",
    "13": "Fighting", "14": "End of Turn / Scoring", "15": "Stratagems & Actions",
    "16": "Army Building", "17": "Terrain", "18": "Terrain Features",
    "19": "Attached Units & Keywords", "20": "Reserves & Reinforcements",
    "21": "Transports", "22": "Advanced Attack Rules", "23": "Miscellaneous",
    "24": "Weapon & Unit Abilities", "25": "Miscellaneous",
    "A": "Rules Appendix",
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", default=DEFAULT_PDF)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--index", action="store_true", help="print the section index")
    ap.add_argument("--show", help="print one section by number, e.g. 05.01")
    ap.add_argument("--grep", help="print sections whose text matches a regex")
    args = ap.parse_args()

    if not os.path.exists(args.pdf):
        sys.exit("not found: %s" % args.pdf)

    secs = extract(args.pdf)

    if args.show:
        for s in secs:
            if s["num"] == args.show:
                print("%s  %s   (p%d)\n" % (s["num"], s["title"], s["page"]))
                print(s["text"])
                return 0
        sys.exit("no section %s" % args.show)

    if args.grep:
        rx = re.compile(args.grep, re.I)
        for s in secs:
            if rx.search(s["text"]) or rx.search(s["title"]):
                print("%s  %-42s p%-3d %s" % (s["num"], s["title"][:42], s["page"], s["text"][:150]))
        return 0

    if args.index:
        ch = None
        for s in secs:
            if s["chapter"] != ch:
                ch = s["chapter"]
                print("\n== %s  %s ==" % (ch, CHAPTERS.get(ch, "")))
            print("  %s  %-44s p%-3d %4d chars" % (s["num"], s["title"][:44], s["page"], len(s["text"])))
        return 0

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    payload = {
        "source": os.path.basename(args.pdf),
        "sectionCount": len(secs),
        "chapters": CHAPTERS,
        "sections": secs,
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print("%d sections -> %s (%.0f KB)"
          % (len(secs), os.path.relpath(args.out, ROOT), os.path.getsize(args.out) / 1024))
    return 0


if __name__ == "__main__":
    sys.exit(main())
