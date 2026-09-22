#!/usr/bin/env python3
"""
Pull Munitorum Field Manual points into data/mfm.json.

Source: https://github.com/BSData/wh40k-11e-mfm — a community repo that scrapes
https://mfm.warhammer-community.com into versioned YAML, one file per faction,
on a scheduled job. We read the YAML directly from raw.githubusercontent.

    python tools/update_mfm.py            # fetch everything
    python tools/update_mfm.py --check    # report whether a newer version exists
    python tools/update_mfm.py --faction world-eaters

Output is a single compact JSON the app loads at start-up. It is written to
data/mfm.json, which is gitignored — this is a local working cache of GW points
data, kept out of the app source so the app itself stays distributable.

No third-party packages required: the YAML subset used by that repo is parsed by
the small reader below (validated against all 30 faction files).
"""

import argparse
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone

RAW = "https://raw.githubusercontent.com/BSData/wh40k-11e-mfm/main/data/{}"
API = "https://api.github.com/repos/BSData/wh40k-11e-mfm/commits?path=data&per_page=1"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "mfm.json")


# --------------------------------------------------------------------------
# minimal YAML reader — block maps/lists, flow maps/lists, block scalars
# --------------------------------------------------------------------------
def _scalar(tok):
    t = tok.strip()
    if not t or t in ("null", "~"):
        return None
    if len(t) >= 2 and t[0] == t[-1] and t[0] in "\"'":
        return t[1:-1]
    if t in ("true", "True"):
        return True
    if t in ("false", "False"):
        return False
    if re.fullmatch(r"-?\d+", t):
        return int(t)
    if re.fullmatch(r"-?\d+\.\d+", t):
        return float(t)
    return t


def _split_flow(body):
    """
    Split a flow collection body on commas that are neither nested nor inside a
    quoted scalar.

    Quote tracking matters: enhancement names really do contain commas, e.g.
    {name: "Through Unity, Devastation", points: 30}. Ignoring quotes cut that
    to '"Through Unity' and lost the rest of the entry.

    But a quote only OPENS a scalar where a scalar can start — right after a
    comma or a colon. "Assassins' Eye (Upgrade)" is an unquoted name with an
    apostrophe in it, and treating that apostrophe as an opening quote swallowed
    the rest of the entry just as badly.
    """
    parts, depth, quote, cur, fresh = [], 0, "", "", True
    for ch in body:
        if quote:
            cur += ch
            if ch == quote:
                quote = ""
            continue
        if ch in "\"'" and fresh:
            quote = ch
            cur += ch
            fresh = False
            continue
        if ch in "{[":
            depth += 1
        elif ch in "}]":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(cur)
            cur = ""
            fresh = True
            continue
        cur += ch
        if ch in ":,":
            fresh = True
        elif ch.strip():
            fresh = False
    if cur.strip():
        parts.append(cur)
    return parts


def _split_kv(part):
    """Split "key: value" on the first colon outside a quoted scalar."""
    quote, fresh = "", True
    for i, ch in enumerate(part):
        if quote:
            if ch == quote:
                quote = ""
            continue
        if ch in "\"'" and fresh:
            quote = ch
            fresh = False
            continue
        if ch == ":":
            return part[:i], part[i + 1:]
        if ch.strip():
            fresh = False
    return part, ""


def _flow(text):
    t = text.strip()
    if t.startswith("{"):
        out = {}
        for part in _split_flow(t[1:-1]):
            if ":" not in part:
                continue
            k, v = _split_kv(part)
            out[k.strip()] = _flow(v) if v.strip()[:1] in "{[" else _scalar(v)
        return out
    if t.startswith("["):
        return [_flow(p) if p.strip()[:1] in "{[" else _scalar(p)
                for p in _split_flow(t[1:-1])]
    return _scalar(t)


def _lines(text):
    out = []
    for raw in text.replace("\r", "").split("\n"):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        out.append((len(raw) - len(raw.lstrip(" ")), raw.strip(), raw))
    return out


def _parse(lines, i, indent):
    """Return (value, next_index) for the block starting at lines[i]."""
    if i >= len(lines):
        return None, i
    if lines[i][0] < indent:
        return None, i

    if lines[i][1].startswith("- "):
        items = []
        while i < len(lines) and lines[i][0] == indent and lines[i][1].startswith("- "):
            body = lines[i][1][2:].strip()
            if body[:1] in "{[":
                items.append(_flow(body))
                i += 1
            elif ":" in body and not body.startswith(("\"", "'")):
                # inline first key of a block map item
                k, v = body.split(":", 1)
                item = {}
                child_indent = indent + 2
                if v.strip():
                    item[k.strip()] = _flow(v) if v.strip()[:1] in "{[" else _scalar(v)
                    i += 1
                else:
                    i += 1
                    sub, i = _parse(lines, i, lines[i][0] if i < len(lines) else child_indent)
                    item[k.strip()] = sub
                while i < len(lines) and lines[i][0] > indent:
                    rest, i = _parse(lines, i, lines[i][0])
                    if isinstance(rest, dict):
                        item.update(rest)
                items.append(item)
            else:
                items.append(_scalar(body))
                i += 1
        return items, i

    out = {}
    while i < len(lines) and lines[i][0] == indent:
        line = lines[i][1]
        if line.startswith("- "):
            break
        if ":" not in line:
            i += 1
            continue
        k, v = _split_kv(line)
        k, v = k.strip(), v.strip()
        if v in ("|", "|-", ">", ">-"):          # block scalar: consume and discard
            i += 1
            buf = []
            while i < len(lines) and lines[i][0] > indent:
                buf.append(lines[i][2])
                i += 1
            out[k] = "\n".join(buf)
        elif v:
            out[k] = _flow(v) if v[:1] in "{[" else _scalar(v)
            i += 1
        else:
            i += 1
            if i < len(lines) and lines[i][0] > indent:
                out[k], i = _parse(lines, i, lines[i][0])
            else:
                out[k] = None
    return out, i


def yaml_load(text):
    ls = _lines(text)
    val, _ = _parse(ls, 0, ls[0][0] if ls else 0)
    return val or {}


# --------------------------------------------------------------------------
def get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": "grimdark-tabletop"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8")


def norm(name):
    """Normalise a unit name for lookup: casefold, strip punctuation."""
    s = str(name).lower()
    s = s.replace("’", "'").replace("‘", "'")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def parse_range(txt):
    """'[1,)' -> [1, None];  '[1,2]' -> [1, 2]"""
    m = re.match(r"^\s*\[\s*(\d+)\s*,\s*(\d*)\s*[\]\)]\s*$", str(txt or ""))
    if not m:
        return [1, None]
    return [int(m.group(1)), int(m.group(2)) if m.group(2) else None]


def build(factions, verbose=True):
    meta = yaml_load(get(RAW.format("meta.yaml")))
    slugs = meta.get("factions") or []
    if factions:
        slugs = [s for s in slugs if s in factions]

    out = {
        "version": str(meta.get("version") or ""),
        "lastUpdated": str(meta.get("lastUpdated") or ""),
        "fetchedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "https://github.com/BSData/wh40k-11e-mfm",
        "factions": {},
    }

    total_units = 0
    for slug in slugs:
        try:
            doc = yaml_load(get(RAW.format(slug + ".yaml")))
        except Exception as e:
            print("  !! %-26s %s" % (slug, e), file=sys.stderr)
            continue

        units = {}
        for u in doc.get("units") or []:
            if not isinstance(u, dict) or not u.get("name"):
                continue
            tiers = []
            for pr in u.get("pricing") or []:
                if not isinstance(pr, dict):
                    continue
                costs = [
                    {"models": c.get("models"), "points": c.get("points")}
                    for c in (pr.get("costs") or [])
                    if isinstance(c, dict) and c.get("points") is not None
                ]
                if costs:
                    tiers.append({"range": parse_range(pr.get("range")), "costs": costs})
            if not tiers:
                continue
            rec = {"name": u["name"], "tiers": tiers}
            # per-item wargear costs, applied on top of the unit's own points
            wg = [{"item": w.get("item"), "points": w.get("points")}
                  for w in (u.get("wargear") or [])
                  if isinstance(w, dict) and w.get("item") and w.get("points") is not None]
            if wg:
                rec["wargear"] = wg
            for extra in ("role", "groupTitle", "legends"):
                if u.get(extra) is not None:
                    rec[extra] = u[extra]
            if u.get("attachTo"):
                rec["attachTo"] = u["attachTo"]     # Leader/Support attachment targets
            units[norm(u["name"])] = rec

        dets = []
        for d in doc.get("detachments") or []:
            if not isinstance(d, dict) or not d.get("name"):
                continue
            dets.append({
                "name": d.get("name"),
                "dp": d.get("dp"),
                "objective": d.get("objective"),
                "enhancements": [
                    {"name": e.get("name"), "points": e.get("points")}
                    for e in (d.get("enhancements") or [])
                    if isinstance(e, dict) and e.get("name")
                ],
            })

        out["factions"][slug] = {
            "name": doc.get("name") or slug,
            "slug": slug,
            "units": units,
            "detachments": dets,
        }
        total_units += len(units)
        if verbose:
            print("  %-26s %3d units  %2d detachments" % (slug, len(units), len(dets)))

    out["unitCount"] = total_units
    out["wargearCount"] = sum(len(u.get("wargear", []))
                              for f in out["factions"].values() for u in f["units"].values())
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--faction", action="append", help="limit to these faction slugs")
    ap.add_argument("--check", action="store_true", help="only report if an update is available")
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()

    if args.check:
        meta = yaml_load(get(RAW.format("meta.yaml")))
        remote = "%s (%s)" % (meta.get("version"), meta.get("lastUpdated"))
        local = "none"
        if os.path.exists(args.out):
            with open(args.out, encoding="utf-8") as f:
                cur = json.load(f)
            local = "%s (%s)" % (cur.get("version"), cur.get("lastUpdated"))
        print("local :", local)
        print("remote:", remote)
        print("UPDATE AVAILABLE" if local != remote else "up to date")
        return 0 if local == remote else 2

    print("Fetching Munitorum Field Manual points from BSData/wh40k-11e-mfm ...")
    data = build(args.faction)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    kb = os.path.getsize(args.out) / 1024.0
    print("\nMFM v%s (%s) — %d factions, %d units -> %s (%.0f KB)"
          % (data["version"], data["lastUpdated"], len(data["factions"]),
             data["unitCount"], os.path.relpath(args.out, ROOT), kb))
    return 0


if __name__ == "__main__":
    sys.exit(main())
