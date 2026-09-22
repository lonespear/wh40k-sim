#!/usr/bin/env python3
"""
Download the free Warhammer 40,000 rules PDFs from Warhammer Community.

    python tools/fetch_gw_pdfs.py --check          # report what changed, write nothing
    python tools/fetch_gw_pdfs.py                  # faction packs + core downloads
    python tools/fetch_gw_pdfs.py --all            # every 40k English download
    python tools/fetch_gw_pdfs.py --category faction-packs
    python tools/fetch_gw_pdfs.py --force          # re-download even if unchanged

WHY THIS EXISTS
---------------
`tools/extract_core_abilities.py` reads the faction packs for each datasheet's
CORE line -- Scouts, Deep Strike, Infiltrators, Lone Operative, Stealth, Feel No
Pain -- which the BSData catalogues do not carry in any form. Those abilities
drive reserves, scout moves, `hasCover` and FNP in the engine, so a stale pack is
a gameplay bug, not just old text. Until now the packs were downloaded by hand.

WHERE THE LIST COMES FROM
-------------------------
The downloads page renders client-side, so its HTML contains no PDF links. It
calls one endpoint:

    POST https://www.warhammer-community.com/api/search/downloads/
    {"index":"downloads_v2","searchTerm":"","gameSystem":"...","language":"english"}

`downloads_v2` matters: the older `downloads` index still answers, but returns a
stale 1000-row slab that ignores every filter and pagination argument, and it is
missing most of the current faction packs. Each hit carries the asset filename,
its size and its last-updated date; the file itself lives at ASSETS + filename.

Local names are derived from the ASSET FILENAME, not the entry slug, because the
slugs are not unique: Leagues of Votann is published under a duplicate
"faction-pack-drukhari" slug, so keying on it would silently overwrite Drukhari.
The `faction_pack_<name>.pdf` convention is what extract_core_abilities.py globs
for, so it must be preserved.

Output goes to data/pdf/, which is gitignored -- these are Games Workshop's
files, local reference material only, never committed.
"""

import argparse
import json
import os
import re
import sys
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "pdf")
API = "https://www.warhammer-community.com/api/search/downloads/"
ASSETS = "https://assets.warhammer-community.com/"
UA = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/126 Safari/537.36",
    "Content-Type": "application/json",
}

DEFAULT_CATEGORIES = ("faction-packs", "core-rules-and-key-downloads")

# The two core documents predate this script; keep their existing filenames so a
# refresh overwrites them instead of leaving an orphaned second copy.
PINNED = {
    "new40k_core_rules": "new40k_core_rules.pdf",
    "core&key_universal_rules_updates": "warhammer_40,000_universal_rules_updates.pdf",
}

# "eng_wh40k_faction_pack_world_eaters-5cgvc5tjcb-nipfvwkpo5.pdf" -> the hashes
HASH_SUFFIX = re.compile(r"(?:-[a-z0-9]{8,12}){1,2}\.pdf$", re.I)
# every publishing-date / edition prefix GW has used on these files
PREFIX = re.compile(
    r"^eng_(?:\d{2}-\d{2}_)?(?:warhammer[_ ]?40[,.]?000_|warhammer40000_|warhammer40k_|wh40k_)?",
    re.I,
)


def api(game_system, language="english"):
    body = {"index": "downloads_v2", "searchTerm": "",
            "gameSystem": game_system, "language": language}
    req = urllib.request.Request(API, data=json.dumps(body).encode(),
                                 headers=UA, method="POST")
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


def local_name(asset):
    """data/pdf/ filename for an asset filename, preserving the old convention."""
    stem = HASH_SUFFIX.sub("", asset)
    stem = PREFIX.sub("", stem)
    if stem in PINNED:
        return PINNED[stem]
    stem = stem.replace("-", "_")
    m = re.search(r"faction_pack_(.+)$", stem, re.I)
    if m:
        return "faction_pack_" + m.group(1).lower() + ".pdf"
    return re.sub(r"[^A-Za-z0-9_,.]+", "_", stem).lower() + ".pdf"


def remote_size(url):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA["User-Agent"]},
                                     method="HEAD")
        with urllib.request.urlopen(req, timeout=60) as r:
            return int(r.headers.get("Content-Length", 0))
    except Exception:
        return -1


def download(url, dest):
    """Fetch to <dest>.part then rename, so an interrupted run leaves no torso."""
    tmp = dest + ".part"
    req = urllib.request.Request(url, headers={"User-Agent": UA["User-Agent"]})
    with urllib.request.urlopen(req, timeout=300) as r, open(tmp, "wb") as f:
        while True:
            chunk = r.read(262144)
            if not chunk:
                break
            f.write(chunk)
    os.replace(tmp, dest)
    return os.path.getsize(dest)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="report only, write nothing")
    ap.add_argument("--all", action="store_true", help="every category, not just rules")
    ap.add_argument("--category", action="append", help="category slug (repeatable)")
    ap.add_argument("--force", action="store_true", help="re-download unchanged files")
    ap.add_argument("--game-system", default="warhammer-40000")
    a = ap.parse_args()

    wanted = None if a.all else set(a.category or DEFAULT_CATEGORIES)

    try:
        j = api(a.game_system)
    except Exception as e:
        sys.exit(f"could not reach the downloads API: {e}")

    rows = []
    for h in j.get("hits", []):
        meta = h.get("id") or {}
        asset = meta.get("file")
        if not asset or not str(asset).lower().endswith(".pdf"):
            continue
        cats = {c.get("slug") for c in (meta.get("download_categories") or [])}
        if wanted is not None and not (cats & wanted):
            continue
        rows.append({
            "asset": asset,
            "name": local_name(asset),
            "updated": meta.get("last_updated"),
            "size_txt": meta.get("file_size"),
            "cats": ",".join(sorted(cats)),
        })

    # A duplicate local name would mean two entries collapsing onto one file.
    by_name = {}
    for r in rows:
        by_name.setdefault(r["name"], []).append(r)
    for name, group in by_name.items():
        if len(group) > 1:
            print(f"!! {len(group)} entries map to {name}: "
                  + ", ".join(g["asset"][:40] for g in group))

    os.makedirs(OUT, exist_ok=True)
    rows.sort(key=lambda r: r["name"])
    print(f"{len(rows)} document(s) from the API\n")
    print(f"{'file':<44}{'local':>11}{'remote':>11}  status")

    todo, fresh, missing = [], 0, 0
    for r in rows:
        dest = os.path.join(OUT, r["name"])
        have = os.path.getsize(dest) if os.path.exists(dest) else -1
        want = remote_size(ASSETS + r["asset"])
        r["dest"], r["have"], r["want"] = dest, want, want
        if have < 0:
            state, missing = "NEW", missing + 1
        elif want > 0 and have == want and not a.force:
            state, fresh = "up to date", fresh + 1
        else:
            state = "CHANGED"
        if state != "up to date":
            todo.append(r)
        print(f"{r['name'][:43]:<44}{have:>11}{want:>11}  {state}  upd {r['updated']}")

    print(f"\n{missing} missing, {len(todo) - missing} changed, {fresh} up to date")
    if a.check or not todo:
        if not todo:
            print("nothing to download")
        return

    total = 0
    print()
    for i, r in enumerate(todo, 1):
        try:
            n = download(ASSETS + r["asset"], r["dest"])
            total += n
            print(f"[{i}/{len(todo)}] {r['name'][:48]:<50} {n/1e6:>7.1f} MB")
        except Exception as e:
            print(f"[{i}/{len(todo)}] {r['name'][:48]:<50} FAILED: {e}")
    print(f"\nwrote {total/1e6:.0f} MB to data/pdf/")
    print("next: python tools/extract_core_abilities.py")


if __name__ == "__main__":
    main()
