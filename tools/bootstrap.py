#!/usr/bin/env python3
"""Make a fresh clone runnable, and say what is missing when it is not.

    python tools/bootstrap.py            # report what exists and what does not
    python tools/bootstrap.py --build    # build everything that is missing
    python tools/bootstrap.py --force    # rebuild everything

Every data directory is gitignored -- points, catalogues, rules text and cached
tournament lists are third-party content the repo deliberately does not carry --
so a fresh clone has the code and none of the data, and the app half-works in
ways that are not obviously about missing data. The Army Builder shows no
armies; the compendium is empty; simulate.js exits saying "no corpus".

The order matters and is not guessable: build_compendium.py cross-references
data/mfm.json for per-army points tiers, so running it first produces a
compendium with every unit at 0 points and no error. build_premade.js needs both
the compendium and the cached lists. That ordering is the reason this file
exists rather than a list of commands in the README.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# (label, produces, command, required-for, why-it-must-come-here)
STEPS = [
    ("Munitorum points", "data/mfm.json",
     [sys.executable, "tools/update_mfm.py"],
     "the Army Builder, and per-army points tiers everywhere",
     "must precede the compendium: build_compendium.py reads it for pricing, and "
     "without it every unit builds at 0 points without complaining"),

    ("core rules text", "data/rules_core.json",
     [sys.executable, "tools/extract_rules.py"],
     "nothing at runtime; it is the sourcing reference for rules work",
     "needs the core rules PDF in data/pdf/, which is not shipped"),

    ("base sizes", "data/base_sizes.json",
     [sys.executable, "tools/fetch_base_sizes.py"],
     "unit footprints: engagement range, coherency and terrain all read `base`",
     "independent of everything else, but js/bases.js falls back to a keyword "
     "heuristic without it that is right only 39% of the time"),

    ("compendium", "data/compendium/index.json",
     [sys.executable, "tools/build_compendium.py"],
     "the Army Builder, the Compendium screen, roster import",
     "downloads BSData catalogues on first run; needs data/mfm.json"),

    ("missions", "data/missions/primaries.json",
     [sys.executable, "tools/build_missions.py"],
     "per-player primary and secondary scoring",
     "reads the .mission files in missions/, which ARE in the repo"),

    ("terrain layouts", "data/missions/layouts.json",
     [sys.executable, "tools/build_layouts.py"],
     "the published terrain layout cards",
     "reads layouts/*.layout, which are NOT in the repo (gitignored, derived from the\n"
     "      published cards) -- without them the app uses the 8 invented built-in layouts"),

    ("tournament lists", "data/meta/lists.json",
     [sys.executable, "tools/fetch_meta_lists.py"],
     "simulate.js, archetype.js, build_premade.js",
     "~29 polite requests to listhammer.info"),

    ("pre-made lists", "data/premade.json",
     ["node", "tools/build_premade.js"],
     "Army Builder -> Pre-made top lists",
     "needs BOTH the compendium and the cached tournament lists"),
]


def exists(rel: str) -> bool:
    return os.path.exists(os.path.join(ROOT, rel))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--build", action="store_true", help="build what is missing")
    ap.add_argument("--force", action="store_true", help="rebuild everything")
    a = ap.parse_args()

    print(f"repo: {ROOT}")
    print(f"python: {sys.version.split()[0]}")
    try:
        node = subprocess.run(["node", "--version"], capture_output=True, text=True).stdout.strip()
    except FileNotFoundError:
        node = "NOT FOUND — node is required for the engine, the tests and the RL bridge"
    print(f"node: {node}\n")

    missing = []
    for label, produces, cmd, needed_for, why in STEPS:
        have = exists(produces)
        mark = "ok     " if have else "MISSING"
        print(f"  {mark}  {label:<18} {produces}")
        if not have:
            print(f"           needed for: {needed_for}")
            print(f"           note:       {why}")
            missing.append((label, produces, cmd))

    if not missing and not a.force:
        print("\nEverything present. `npm test` to check the engine, `python serve.py` to play.")
        return 0

    if not (a.build or a.force):
        print(f"\n{len(missing)} missing. Re-run with --build to fetch and build them, in order.")
        print("Some steps reach the network; none of what they produce is committed.")
        return 1

    # keep STEPS order even when only some are missing: the dependencies run
    # one way, and building them in discovery order would not be the same thing
    missing_paths = {p for _, p, _ in missing}
    todo = STEPS if a.force else [s for s in STEPS if s[1] in missing_paths]
    print()
    for label, produces, cmd, _needed, _why in todo:
        print(f"--- {label} ---")
        r = subprocess.run(cmd, cwd=ROOT)
        if r.returncode != 0:
            print(f"\n{label} failed (exit {r.returncode}).")
            print("Later steps depend on earlier ones, so stopping here rather than "
                  "producing data that looks built and is not.")
            return r.returncode
    print("\nDone.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
