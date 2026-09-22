#!/usr/bin/env python3
"""
Turn the hand-transcribed primary mission cards into machine-readable JSON.

    python tools/build_missions.py            # missions/primary/*.mission -> data/missions/primaries.json
    python tools/build_missions.py --check    # validate only, print what is still missing

Source of truth is `missions/primary/<slug>.mission`, one plain-text file per
card, hand-transcribed from the images in `data/missions/primary/`. The format
is documented in `missions/README.md` and is deliberately quote-free and
comma-free so it is quick to type and hard to get subtly wrong.

Everything the parser understands is validated: unknown block windows, unknown
triggers, VP values that are not numbers, `plus` with no preceding `each`, and
missions whose disposition pair disagrees with the recovered 5x5 matrix are all
hard errors, because a silently mis-parsed mission is worse than a missing one.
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
SRC = os.path.join(ROOT, "missions", "primary")
OUT = os.path.join(ROOT, "data", "missions", "primaries.json")
MANIFEST = os.path.join(ROOT, "data", "missions", "manifest.json")

# Secondaries are the same card grammar with two differences: a block is tagged
# FIXED or TACTICAL (the same card scores differently depending on how it was
# taken), and there is a WHEN DRAWN clause instead of a disposition pair.
SEC_SRC = os.path.join(ROOT, "missions", "secondary")
SEC_OUT = os.path.join(ROOT, "data", "missions", "secondaries.json")
SEC_MANIFEST = os.path.join(ROOT, "data", "missions", "secondary", "manifest.json")

# The scoring window a block applies in, normalised to the rounds it covers.
WINDOWS = {
    "any battle round":            [1, 2, 3, 4, 5],
    "first battle round":          [1],
    "first & second battle round": [1, 2],
    "first and second battle round": [1, 2],
    "second battle round onwards": [2, 3, 4, 5],
    "third battle round onwards":  [3, 4, 5],
    "fourth battle round onwards": [4, 5],
    # cards that split the late game rather than running to the end
    "second to fourth battle round": [2, 3, 4],
    "second to third battle round": [2, 3],
    "second & third battle round": [2, 3],
    "second and third battle round": [2, 3],
    "third & fourth battle round": [3, 4],
    "fourth & fifth battle round": [4, 5],
    "third to fifth battle round": [3, 4, 5],
    "fifth battle round":          [5],
    "fourth battle round":         [4],
    "third battle round":          [3],
    "second battle round":         [2],
    "end of battle":               ["end"],
}

# When in the turn the block is checked.
TRIGGERS = {
    "end of your turn": "end-of-turn",
    "end of your command phase": "end-of-command",
    # the cards spell this out; accept the long form and normalise it
    "end of your command phase (or the end of your turn in the fifth battle round)":
        "end-of-command",
    "end of battle": "end-of-battle",
    "start of your turn": "start-of-turn",
    # "a turn" rather than "your turn" -- it fires on either player's turn
    "end of a turn": "end-of-any-turn",
    "end of either player's turn": "end-of-any-turn",
    "end of either player’s turn": "end-of-any-turn",
    "start of a turn": "start-of-any-turn",
    # secondaries can score continuously rather than at a fixed moment
    "while this card is active": "continuous",
    "end of your opponent's turn": "end-of-opponent-turn",
    "end of your opponent’s turn": "end-of-opponent-turn",
    "end of your opponent's turn or the end of the fifth battle round (whichever comes first)":
        "end-of-opponent-turn",
    "end of your opponent’s turn or the end of the fifth battle round (whichever comes first)":
        "end-of-opponent-turn",
}

# "each 3vp max 5  For each friendly unit ..." -- some per-each clauses carry a
# MAX NVP badge capping what the whole clause can score in one go.
CLAUSE = re.compile(r"""^(?P<kind>or|each|plus)?\s*
                        (?P<vp>[+-]?\d+)\s*vp
                        (?:\s+max\s*(?P<max>\d+)\s*(?:vp)?)?\s+
                        (?P<text>\S.*)$""", re.I | re.X)


class MissionError(Exception):
    pass


def parse(path):
    """One .mission file -> a dict, or raise MissionError with a line number."""
    lines = io.open(path, encoding="utf-8").read().replace("\r", "").split("\n")
    m = {"slug": os.path.splitext(os.path.basename(path))[0],
         "name": None, "you": None, "opponent": None, "image": None,
         "imageBack": None, "rule": "", "action": None, "blocks": [],
         "type": "primary", "whenDrawn": ""}
    block = None
    mode = None                      # None | 'rule' | 'drawn' | 'act:<field>'
    rule_buf, drawn_buf = [], []

    def err(i, msg):
        raise MissionError(f"{os.path.basename(path)}:{i + 1}: {msg}")

    def close_block():
        if block is not None:
            if not block["clauses"]:
                raise MissionError(f"{os.path.basename(path)}: block "
                                   f"'{block['window']}' has no scoring clauses. "
                                   "Delete the block, or finish it.")
            m["blocks"].append(block)

    for i, raw in enumerate(lines):
        line = raw.rstrip()
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue

        # a continuation of the free-text rule block
        if mode == "rule" and raw[:1] in (' ', '\t'):
            rule_buf.append(stripped)
            continue
        if mode == "drawn" and raw[:1] in (' ', '\t'):
            drawn_buf.append(stripped)
            continue
        # ...or of the action field above it, indented one level further
        if mode and mode.startswith('act:') and raw[:4] in ('    ', '\t\t  ', '\t\t'):
            k = mode[4:]
            m['action'][k] = (m['action'][k] + ' ' + stripped).strip()
            continue
        mode = None

        head = re.match(r"^(mission|you|opponent|image|imageback|rule|block|when|action|"
                        r"starts|units|limit|completes|effect|restrictions?|"
                        r"type|mode|whendrawn)\s*:\s*(.*)$",
                        stripped, re.I)
        if head:
            key, val = head.group(1).lower(), head.group(2).strip()
            if key == "rule":
                mode = "rule"
                if val:
                    rule_buf.append(val)
                continue
            if key == "whendrawn":
                mode = "drawn"
                if val:
                    drawn_buf.append(val)
                continue
            if key == "mode":
                if block is None:
                    err(i, "'mode:' before any 'block:'")
                v = val.strip().lower()
                if v not in ("fixed", "tactical", "both"):
                    err(i, f"unknown mode {val!r} -- expected fixed, tactical or both")
                block["mode"] = v
                continue
            # 11 of the 25 cards are two-sided. Side 2 is an Objective Action, in
            # the same STARTS / UNITS / USE LIMIT / COMPLETES / EFFECT shape the
            # core rules give every action.
            if key == "action":
                close_block()
                block = None
                m["action"] = {"name": val, "starts": "", "units": "",
                               "limit": "", "completes": "", "effect": "",
                               "restriction": ""}
                continue
            if key in ("starts", "units", "limit", "completes", "effect", "restriction","restrictions"):
                if not m.get("action"):
                    err(i, f"'{key}:' appears outside an 'action:' block")
                k = "restriction" if key.startswith("restriction") else key
                m["action"][k] = val
                mode = "act:" + k
                continue
            if key == "block":
                close_block()
                win = val.lower().rstrip(".")
                if win not in WINDOWS:
                    err(i, f"unknown block window {val!r}. Known: "
                           + ", ".join(sorted(WINDOWS)))
                block = {"window": win, "rounds": WINDOWS[win],
                         "trigger": "end-of-battle" if win == "end of battle" else None,
                         "clauses": []}
                continue
            if key == "when":
                if block is None:
                    err(i, "'when:' before any 'block:'")
                t = val.lower().rstrip(".")
                if t not in TRIGGERS:
                    err(i, f"unknown trigger {val!r}. Known: " + "; ".join(sorted(TRIGGERS)))
                block["trigger"] = TRIGGERS[t]
                continue
            m["name" if key == "mission" else
              ("imageBack" if key == "imageback" else key)] = val
            continue

        c = CLAUSE.match(stripped)
        if not c:
            err(i, f"cannot read {stripped!r}. Expected 'NNvp <text>', "
                   "optionally prefixed with or / each / plus, "
                   "or one of mission: you: opponent: image: rule: block: when:")
        if block is None:
            err(i, "scoring clause before any 'block:'")
        kind = (c.group("kind") or "flat").lower()
        # A "+ CUMULATIVE" box adds to the clause above it, which is usually an
        # 'each' but not always: Vital Link stacks one on a flat clause.
        if kind == "plus" and not block["clauses"]:
            err(i, "'plus' must follow another clause in the same block")
        entry = {
            "kind": kind,                       # flat | or | each | plus
            "vp": int(c.group("vp")),
            "text": c.group("text").strip(),
        }
        if c.group("max"):
            entry["max"] = int(c.group("max"))
        block["clauses"].append(entry)

    close_block()
    m["rule"] = " ".join(rule_buf).strip()
    m["whenDrawn"] = " ".join(drawn_buf).strip()

    required = ("name",) if m["type"] == "secondary" else ("name", "you", "opponent")
    for k in required:
        if not m[k]:
            raise MissionError(f"{os.path.basename(path)}: missing '{k}:'")
    if m["type"] == "secondary":
        for b in m["blocks"]:
            if not b.get("mode"):
                raise MissionError(f"{os.path.basename(path)}: block '{b['window']}' "
                                   "needs a 'mode: fixed' or 'mode: tactical' line")
    if not m["blocks"]:
        raise MissionError(f"{os.path.basename(path)}: no 'block:' sections")
    for b in m["blocks"]:
        if not b["trigger"]:
            raise MissionError(f"{os.path.basename(path)}: block '{b['window']}' "
                               "needs a 'when:' line")
    return m


def build_secondaries(check):
    """missions/secondary/*.mission -> data/missions/secondaries.json"""
    if not os.path.isdir(SEC_SRC):
        return 0
    man = json.load(io.open(SEC_MANIFEST, encoding="utf-8")) if os.path.exists(SEC_MANIFEST) else {}
    fixed = set(man.get("fixed", []))
    files = sorted(f for f in os.listdir(SEC_SRC) if f.endswith(".mission"))
    done, todo, errors, out = [], [], [], []
    for fn in files:
        path = os.path.join(SEC_SRC, fn)
        body = io.open(path, encoding="utf-8").read()
        if not re.search(r"^\s*block\s*:", body, re.M):
            todo.append(fn[:-8]); continue
        try:
            m = parse(path)
        except MissionError as e:
            errors.append(str(e)); continue
        if m["type"] != "secondary":
            errors.append(f"{fn}: needs 'type: secondary'"); continue
        m["fixedEligible"] = m["slug"] in fixed
        done.append(m["slug"]); out.append(m)

    total = len(man.get("slugs", [])) or len(files)
    print(f"\n{len(done)}/{total} secondaries transcribed"
          + (f", {len(todo)} still blank" if todo else ""))
    if todo:
        print("  still to do: " + ", ".join(sorted(todo)))
    for e in errors:
        print("  ERROR " + e)
    if errors:
        return 1
    if check or not out:
        return 0
    doc = {"_README": "GENERATED FILE - do not edit. Edit missions/secondary/*.mission "
                      "and re-run tools/build_missions.py.",
           "source": "hand-transcribed from the secondary mission cards",
           "note": "The attacker and defender printings of every card are identical "
                   "except for their livery, verified by pixel comparison.",
           "count": len(out),
           "missions": {m["slug"]: m for m in out}}
    with io.open(SEC_OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    cl = sum(len(b["clauses"]) for m in out for b in m["blocks"])
    fx = sum(1 for m in out for b in m["blocks"] if b.get("mode") == "fixed")
    tc = sum(1 for m in out for b in m["blocks"] if b.get("mode") == "tactical")
    print(f"-> {os.path.relpath(SEC_OUT, ROOT)}  ({len(out)} secondaries, {cl} clauses, "
          f"{fx} fixed / {tc} tactical blocks)")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true",
                    help="validate and report progress without writing output")
    args = ap.parse_args()

    manifest = json.load(io.open(MANIFEST, encoding="utf-8")) if os.path.exists(MANIFEST) else {}
    titles = manifest.get("titles", {})
    matrix = manifest.get("matrix", {})
    disp_name = {d: d.replace("-", " ").title().replace(" The ", " the ").replace(" And ", " and ")
                 for d in manifest.get("dispositions", [])}

    if not os.path.isdir(SRC):
        print(f"no {os.path.relpath(SRC, ROOT)} — nothing to build")
        return 1

    files = sorted(f for f in os.listdir(SRC) if f.endswith(".mission"))
    done, todo, errors, out = [], [], [], []
    for fn in files:
        path = os.path.join(SRC, fn)
        body = io.open(path, encoding="utf-8").read()
        # a stub still carries the template commented out; only a live 'block:'
        # at the start of a line counts as transcribed
        if not re.search(r"^\s*block\s*:", body, re.M):
            todo.append(fn[:-8])
            continue
        try:
            m = parse(path)
        except MissionError as e:
            errors.append(str(e))
            continue

        # cross-check the disposition pair against the recovered 5x5 matrix
        you = m["you"].lower().replace(" ", "-")
        opp = m["opponent"].lower().replace(" ", "-").replace("-—-mirror", "").replace("-mirror", "")
        if opp in ("", "mirror"):
            opp = you
        expect = (matrix.get(you) or {}).get(opp)
        if expect and expect != m["slug"]:
            errors.append(f"{fn}: the matrix says {you} vs {opp} is '{expect}', "
                          f"not '{m['slug']}'")
        m["youSlug"], m["opponentSlug"] = you, opp
        done.append(m["slug"])
        out.append(m)

    total = len(titles) or len(files)
    print(f"{len(done)}/{total} missions transcribed"
          + (f", {len(todo)} still blank" if todo else ""))
    if todo:
        print("  still to do: " + ", ".join(sorted(todo)))
    for e in errors:
        print("  ERROR " + e)
    if errors:
        return 1
    if args.check:
        return build_secondaries(True)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    doc = {"_README": "GENERATED FILE - do not edit. Edit missions/primary/*.mission "
                      "and re-run tools/build_missions.py; anything typed here is lost.",
           "source": "hand-transcribed from the primary mission cards",
           "dispositions": manifest.get("dispositions", []),
           "matrix": matrix,
           "count": len(out),
           "missions": {m["slug"]: m for m in out}}
    with io.open(OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    clauses = sum(len(b["clauses"]) for m in out for b in m["blocks"])
    actions = sum(1 for m in out if m.get("action"))
    print(f"-> {os.path.relpath(OUT, ROOT)}  ({len(out)} missions, {clauses} scoring "
          f"clauses, {actions} objective actions)")
    return build_secondaries(args.check)


if __name__ == "__main__":
    sys.exit(main())
