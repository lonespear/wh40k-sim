#!/usr/bin/env python3
"""
Turn a traced card into a half-board `.layout` draft, using the card's own
180-degree symmetry as the measurement.

    python tools/pair_layout.py <slug>        # write layouts/<slug>.layout
    python tools/pair_layout.py --all         # every card that has none yet
    python tools/pair_layout.py <slug> --stdout

WHY THIS EXISTS. `trace_layout.py` measures a card and prints every piece it
found, both halves, flagging the ones whose 180-degree partner sits far away. It
proposes; a person corrects. That is the right division of labour for one card
and hopeless for nineteen: the residual runs 0.6-3.3" and the flagged pieces are
the majority on some cards.

But the residual is not noise to be tolerated -- it is TWO INDEPENDENT
MEASUREMENTS OF THE SAME PIECE, which is exactly what an average is for. The
card is 180-degree symmetric by construction, so a piece in the top half and its
partner in the bottom are the same printed rectangle photographed twice. Pairing
them and averaging halves the error and, more importantly, produces a board that
is symmetric BY CONSTRUCTION rather than by luck -- which is what
`mirror: yes` in the .layout format already assumes.

What it does NOT do, and what still needs eyes on the card:

  * name the six objectives. It classifies by POSITION -- inside a deployment
    zone is `home`, near the centre is `centre`, otherwise `noman` -- and says
    so in the file. Where the icon detector missed one, the file says that too.
  * name the deployment map. That is printed on the card as words.
  * decide whether a piece whose partner is 3" away is one badly-measured piece
    or two different pieces that happen to be nearly opposite. Those are marked
    `# CHECK` and left in.

The output is a draft. Everything it could not verify is a comment in the file
saying so, which is the same standard the hand-transcribed card holds itself to.
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import trace_layout as T                                   # noqa: E402

ROOT = T.ROOT
CARDS = T.CARDS
OUT = os.path.join(ROOT, "layouts")
BW, BH = T.BOARD_W, T.BOARD_H

PAIR_OK = 2.5        # inches: beyond this, a "pair" is probably two pieces
CENTRE_R = 11.0      # inches from board centre for an objective to read as `centre`


DISPOSITIONS = {
    "take-and-hold": "Take and Hold",
    "purge-the-foe": "Purge the Foe",
    "priority-assets": "Priority Assets",
    "reconnaissance": "Reconnaissance",
    "disruption": "Disruption",
}


def disposition(part):
    """The five Force Dispositions, spelled the way data/mfm.json spells them."""
    return DISPOSITIONS.get(part, part.replace("-", " ").title())


def rot(x, y):
    """The 180-degree partner of a point, about the board centre."""
    return BW - x, BH - y


def rot_rect(c):
    x1, y1 = rot(c["x2"], c["y2"])
    x2, y2 = rot(c["x1"], c["y1"])
    d = dict(c)
    d["x1"], d["y1"], d["x2"], d["y2"] = x1, y1, x2, y2
    if c.get("poly"):
        d["poly"] = [(round(a, 1), round(b, 1))
                     for a, b in (rot(x, y) for x, y in c["poly"])]
    if c.get("rot"):
        d["rot"] = c["rot"]          # a 180-degree turn leaves an angle unchanged
    return d


def centre(c):
    return (c["x1"] + c["x2"]) / 2, (c["y1"] + c["y2"]) / 2


def dist(a, b):
    ax, ay = centre(a)
    bx, by = centre(b)
    return ((ax - bx) ** 2 + (ay - by) ** 2) ** 0.5


def pair_up(items):
    """Mutual-nearest matching between each piece and the rotated others."""
    rots = [rot_rect(c) for c in items]
    pairs, used = [], set()
    for i, a in enumerate(items):
        if i in used:
            continue
        best, bd = None, 1e9
        for j, b in enumerate(rots):
            if j == i or j in used:
                continue
            d = dist(a, b)
            if d < bd:
                best, bd = j, d
        if best is None:
            pairs.append((i, None, None))
            used.add(i)
            continue
        # mutual?
        back, bd2 = None, 1e9
        for k, c in enumerate(items):
            if k == best:
                continue
            d = dist(rots[best], c)
            if d < bd2:
                back, bd2 = k, d
        if back == i and bd <= PAIR_OK:
            pairs.append((i, best, bd))
            used.add(i)
            used.add(best)
        else:
            pairs.append((i, None, bd))
            used.add(i)
    return pairs


def merge(a, b):
    """Average two measurements of the same piece; `b` is already rotated."""
    out = dict(a)
    for k in ("x1", "y1", "x2", "y2"):
        out[k] = round((a[k] + b[k]) / 2, 1)
    if a.get("poly") and b.get("poly") and len(a["poly"]) == len(b["poly"]):
        # match b's vertices to a's by nearest, then average
        pts = []
        for (x, y) in a["poly"]:
            bx, by = min(b["poly"], key=lambda p: (p[0] - x) ** 2 + (p[1] - y) ** 2)
            pts.append((round((x + bx) / 2, 1), round((y + by) / 2, 1)))
        out["poly"] = pts
    return out


def icon_type(card, pt, r=26):
    """Which of the six objectives this is, read off the ICON, not its position.

    The card colours each objective ring to say what it is, and the legend spells
    it out: a home objective is tinted with its owner's zone colour (red for the
    attacker, blue for the defender), no man's land is teal, and the centre is a
    neutral grey skull. Sampling that ring is exact.

    Position is not. The first version asked which deployment zone the icon sat
    in, and on a card whose zones are diagonal halves the no-man's-land plate in
    the top-right corner sampled red and came out `home`.

    Returns "home", "noman", "centre", or None when nothing legible is there."""
    px = int(card.fx0 + pt[0] * card.px)
    py = int(card.fy0 + pt[1] * card.py)
    a = card.a
    H, W = a.shape[:2]
    y0, y1 = max(0, py - r), min(H, py + r)
    x0, x1 = max(0, px - r), min(W, px + r)
    win = a[y0:y1, x0:x1].reshape(-1, 3)
    # the disc is near-white and the outline near-black; the ring is what is left
    keep = [q for q in win if q.min() <= 200 and q.max() >= 70]
    if len(keep) < 40:
        return None
    R, G, B = (sum(q[k] for q in keep) / len(keep) for k in (0, 1, 2))
    if R > G + 40 and R > B + 40:
        return "home"                     # attacker red
    if B > R + 20 and B > G + 8:
        return "home"                     # defender blue
    if G > R + 30 and B > R + 30:
        return "noman"                    # teal flag
    if max(R, G, B) - min(R, G, B) < 25:
        return "centre"                   # grey skull
    return None


def draft(card):
    plates = card.plates()
    card.symmetry(plates)
    zones = card.zones()
    pairs = pair_up(plates)

    lines = []
    W = lines.append
    slug = card.slug
    parts = slug.rsplit("-", 1)
    variant = parts[1] if len(parts) == 2 and parts[1].isdigit() else "?"
    you, opp = (parts[0].split("-vs-") + ["?"])[:2]
    title = f"{disposition(you)} vs {disposition(opp)}"

    W(f"# {title} · {variant}")
    W(f"# Card: data/missions/layouts/with-measurements/{slug}.png")
    W("#")
    W("# DRAFT from `python tools/pair_layout.py " + slug + "`, which measures the card")
    W("# with tools/trace_layout.py and then uses the card's own 180-degree symmetry as a")
    W("# second measurement of every piece: each is paired with its partner and the two")
    W("# are averaged. Only the top half is written; `mirror: yes` regenerates the rest,")
    W("# so the board is symmetric by construction rather than by luck.")
    W("#")
    W(f"# Calibration: {card.px:.3f} px/in across, {card.py:.3f} down "
      f"({abs(card.px - card.py) / card.py * 100:.2f}% axis disagreement).")
    W("#")
    W("# WHAT A PERSON STILL HAS TO CHECK, against the card image:")
    W("#   * the deployment map, which is printed on the card in words")
    W("#   * every `objective:` line -- typed by POSITION here, not read off the icon")
    W("#   * every `# CHECK` line, where the two measurements disagreed")
    W("")
    W(f"layout: {title} {variant}")
    W(f"you: {disposition(you)}")
    W(f"opponent: {disposition(opp)}")
    W(f"variant: {variant}")
    W("deployment: TODO -- read it off the card")
    W(f"board: {BW:.0f} x {BH:.0f}")
    W("mirror: yes")
    W(f"image: data/missions/layouts/with-measurements/{slug}.png")
    W("")

    if zones:
        W("# Deployment zones, straight off the red and blue fills. The real boundary is a")
        W("# shallow S-curve through the centre; these boxes are the straight-quadrant")
        W("# approximation the format has always used.")
        for name in ("attacker", "defender"):
            z = zones.get(name)
            if z:
                W(f"zone: {name:<12s} x1 {z['x1']:5.1f}  y1 {z['y1']:5.1f}  "
                  f"x2 {z['x2']:5.1f}  y2 {z['y2']:5.1f}")
        W("")

    # ---- gather every piece IN THE TOP-HALF FRAME, then de-duplicate ----
    #
    #  `mirror: yes` regenerates the bottom half, so writing a piece twice draws
    #  it twice. Two ways that happened before this pass existed: a plate whose
    #  partner the matcher missed was written once as itself and once as the
    #  partner rotated up, and a plate lying across the centre line is its own
    #  mirror. Both come out as two pieces sitting on top of each other. */
    cand = []
    for i, j, d in pairs:
        a = plates[i]
        b = rot_rect(plates[j]) if j is not None else None
        piece = merge(a, b) if b else dict(a)

        # Which measured plate owns the pixels the walls, obstacles and objective
        # icon are read from -- and whether THAT plate has to be turned 180
        # degrees to sit beside the piece being written.
        #
        # The first version decided this with `centre(piece) == centre(a)`, and an
        # averaged piece never equals either half exactly, so it was false every
        # time: every top-half plate came out wearing the BOTTOM half's walls.
        # Decide it once, from the geometry.
        flip = centre(piece)[1] > BH / 2
        if flip:
            piece = rot_rect(piece)
        src, src_flip = a, flip
        if flip and j is not None and centre(plates[j])[1] <= BH / 2:
            src, src_flip = plates[j], False      # the partner is already up here
        cand.append({"piece": piece, "src": src, "flip": src_flip, "j": j, "d": d,
                     "from_bottom": flip})

    keep = []
    for c in sorted(cand, key=lambda c: (c["from_bottom"], centre(c["piece"])[1])):
        twin = rot_rect(c["piece"])
        if any(dist(c["piece"], k["piece"]) < 2.0 or dist(twin, k["piece"]) < 2.0
               for k in keep):
            continue                              # already written, or its mirror is
        keep.append(c)

    notes = []
    for c in keep:
        piece, src, src_flip, j, d = c["piece"], c["src"], c["flip"], c["j"], c["d"]
        tag = ""
        icons = card.icons(src["mask"])
        obj = ""
        if icons:
            pt = rot(*icons[0]) if src_flip else icons[0]
            obj = icon_type(card, icons[0]) or ""
            tag = (f"    # objective icon at ({pt[0]:.1f}, {pt[1]:.1f})"
                   + (f" -> `{obj}`, read off the icon's own colour"
                      if obj else " -> UNREADABLE, name it by eye"))
        if centre(piece)[1] > BH / 2:
            tag += ("    " if not tag else "; ") + "# CHECK: measured in the bottom half only"
        if j is None:
            tag += ("    " if not tag else "; ") + "# CHECK: no 180-degree partner found"
        elif d and d > 0.9:
            tag += ("    " if not tag else "; ") + f"# CHECK: halves disagreed by {d:.1f}\""

        # The format has no inline comments: a note goes on its own line above the
        # piece it is about, or build_layouts.py refuses the whole file.
        if tag:
            W("# " + tag.replace("    #", "").replace("#", "").strip())
        W(T.fmt("plate", piece, obj))
        for w in card.sub(card.green, src["mask"]):
            W("  " + T.fmt("wall", rot_rect(w) if src_flip else w))
        for o in card.sub(card.obstacle, src["mask"]):
            W("  " + T.fmt("obstacle", rot_rect(o) if src_flip else o))
        W("")
        if obj:
            notes.append(obj)

    kept = len(keep)
    W(f"# {kept} pieces in the top half; {len(plates)} measured across the whole card.")
    W(f"# Objectives typed here: {', '.join(notes) if notes else 'NONE FOUND -- name all three by eye'}."
      f"  The format needs exactly three in this half (mirrored to six).")
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("slug", nargs="?")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--stdout", action="store_true")
    ap.add_argument("--force", action="store_true", help="overwrite an existing .layout")
    a = ap.parse_args()

    slugs = []
    if a.all:
        slugs = [f[:-4] for f in sorted(os.listdir(CARDS)) if f.endswith(".png")]
    elif a.slug:
        slugs = [a.slug]
    else:
        ap.error("give a card slug, or --all")

    os.makedirs(OUT, exist_ok=True)
    for slug in slugs:
        path = os.path.join(CARDS, slug + ".png")
        if not os.path.exists(path):
            raise SystemExit(f"no such card: {slug}")
        dest = os.path.join(OUT, slug + ".layout")
        if os.path.exists(dest) and not a.stdout:
            existing = open(dest, encoding="utf-8").read()
            is_draft = "DRAFT from `python tools/pair_layout.py" in existing
            # --force overwrites a DRAFT. It must never overwrite a transcription
            # a person made: `--all --force` did exactly that to the one
            # hand-checked card, whose every measurement carried the printed
            # label it had to reproduce, and only git had it back.
            if not is_draft:
                print(f"{slug}: hand-transcribed, left alone (--force will not touch it)")
                continue
            if not a.force:
                print(f"{slug}: draft exists, left alone (--force to redraft)")
                continue
        text = draft(T.Card(path))
        if a.stdout:
            print(text)
        else:
            with open(dest, "w", encoding="utf-8") as f:
                f.write(text)
            print(f"{slug}: draft -> {os.path.relpath(dest, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
