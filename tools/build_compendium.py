#!/usr/bin/env python3
"""
Build an exhaustive compendium of every faction, unit and wargear option.

Source: https://github.com/BSData/wh40k-11e — the BattleScribe catalogues that
New Recruit itself loads. 46 JSON files, ~64 MB. Points are cross-checked against
data/mfm.json (the Munitorum Field Manual) where the names line up.

    python tools/build_compendium.py                 # everything
    python tools/build_compendium.py --faction "T'au Empire"
    python tools/build_compendium.py --refresh       # ignore the local cache

Output (all gitignored):
    data/compendium/index.json        faction list + counts + unit search index
    data/compendium/<slug>.json       full datasheets for one faction

A catalogue is a tree of `selectionEntries` (units, models, wargear) linked by
`entryLinks` into `sharedSelectionEntries`. Resolving those links is most of the
work: a unit's weapons usually live in a shared pool referenced by id, and one
catalogue can pull entries from another through `catalogueLinks`.

What we extract per unit
    name, roles/keywords, unit characteristics (M/T/Sv/W/Ld/OC/InSv)
    every weapon profile it can ever take, ranged and melee, with keywords
    the wargear OPTION TREE: choose-one groups, per-item costs, min/max limits
    abilities and rules text
    points, from MFM where matched, else the catalogue's own cost

Deliberately NOT modelled: BattleScribe `modifiers` (conditional cost/stat
changes driven by other selections). They are a small rules interpreter of their
own; every extracted value is therefore the *base* value.
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "compendium")
CACHE = os.path.join(ROOT, "data", ".catalogue-cache")
API = "https://api.github.com/repos/BSData/wh40k-11e/git/trees/main?recursive=1"
RAW = "https://raw.githubusercontent.com/BSData/wh40k-11e/main/"
UA = {"User-Agent": "grimdark-tabletop/1.0 (personal research)"}

PROFILE_UNIT = "Unit"
PROFILE_RANGED = "Ranged Weapons"
PROFILE_MELEE = "Melee Weapons"


# ----------------------------------------------------------------- fetching
def get(url, timeout=120):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def cached(path, url, refresh=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path) and not refresh and os.path.getsize(path) > 512:
        return open(path, "rb").read()
    body = get(url)
    with open(path, "wb") as f:
        f.write(body)
    time.sleep(0.3)                       # be polite to raw.githubusercontent
    return body


def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", str(s).lower()).strip("-")


def norm(s):
    s = str(s or "").lower().replace("’", "'")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", s)).strip()


# ----------------------------------------------------------------- catalogue
class Catalogue:
    """One faction file, plus every shared entry reachable from it."""

    def __init__(self, doc, name):
        self.name = name
        self.doc = doc
        self.by_id = {}
        self.index(doc)

    def index(self, node):
        if isinstance(node, dict):
            i = node.get("id")
            if i and ("profiles" in node or "selectionEntries" in node or
                      "entryLinks" in node or "costs" in node or "characteristics" in node):
                self.by_id.setdefault(i, node)
            for v in node.values():
                if isinstance(v, (dict, list)):
                    self.index(v)
        elif isinstance(node, list):
            for v in node:
                self.index(v)


class Library:
    """All catalogues, so entryLinks can cross file boundaries."""

    def __init__(self):
        self.by_id = {}
        self.cats = []

    def add(self, cat):
        self.cats.append(cat)
        for k, v in cat.by_id.items():
            self.by_id.setdefault(k, v)

    def resolve(self, node, depth=0):
        """Follow an entryLink/infoLink to its target, at most a few hops."""
        if depth > 6 or not isinstance(node, dict):
            return node
        tgt = node.get("targetId")
        if tgt and tgt in self.by_id:
            base = self.resolve(self.by_id[tgt], depth + 1)
            merged = dict(base)
            # a link may override the name and add its own costs/constraints
            for k in ("name", "costs", "constraints"):
                if node.get(k):
                    merged[k] = node[k]
            # Categories are additive, NOT an override. Chaos Daemons links to a
            # Chaos Space Marines datasheet and tags it "Shadow Legion"; replacing
            # here dropped the target's battlefield role and Faction: entry, which
            # is why 369 datasheets had no role and 272 no faction.
            if node.get("categoryLinks"):
                seen_c = {c.get("id") or c.get("name") for c in base.get("categoryLinks") or []}
                merged["categoryLinks"] = (base.get("categoryLinks") or []) + [
                    c for c in node["categoryLinks"]
                    if (c.get("id") or c.get("name")) not in seen_c]
            merged["_linked"] = True
            return merged
        return node

    def children(self, node):
        """Direct child entries of a node, with links resolved."""
        out = []
        for key in ("selectionEntries", "selectionEntryGroups", "entryLinks"):
            for c in node.get(key) or []:
                out.append(self.resolve(c))
        return out

    def profiles(self, node, depth=0, seen=None):
        """All profiles on a node, including those reached through infoLinks."""
        if seen is None:
            seen = set()
        out = list(node.get("profiles") or [])
        for il in node.get("infoLinks") or []:
            t = il.get("targetId")
            if t and t in self.by_id and t not in seen:
                seen.add(t)
                tgt = self.by_id[t]
                if tgt.get("characteristics"):
                    out.append(tgt)
                else:
                    out.extend(self.profiles(tgt, depth + 1, seen))
        return out


# ----------------------------------------------------------------- extraction
def chars(prof):
    d = {}
    for c in prof.get("characteristics") or []:
        d[c.get("name")] = (c.get("$text") if c.get("$text") is not None else c.get("text")) or ""
    return d


def numof(v):
    m = re.search(r"-?\d+", str(v or ""))
    return int(m.group(0)) if m else None


def weapon_from(prof):
    tn = prof.get("typeName")
    if tn not in (PROFILE_RANGED, PROFILE_MELEE):
        return None
    c = chars(prof)
    a, s, d = c.get("A"), c.get("S"), c.get("D")
    blank = lambda v: v in (None, "", "-", "–")
    if blank(a) and blank(s) and blank(d):
        return None
    melee = tn == PROFILE_MELEE
    kw = [k.strip() for k in re.split(r",", c.get("Keywords") or "") if k.strip() and k.strip() != "-"]
    return {
        "name": re.sub(r"^[➤▶▸]\s*", "", prof.get("name") or "").strip(),
        "type": "melee" if melee else "ranged",
        "range": "Melee" if melee else (c.get("Range") or ""),
        "a": a or "1",
        "skill": c.get("WS") if melee else c.get("BS"),
        "s": s, "ap": c.get("AP"), "d": d,
        "keywords": kw,
    }


def costs_of(node):
    out = {}
    for c in node.get("costs") or []:
        v = c.get("value")
        if v:
            out[c.get("name") or "pts"] = v
    return out


def constraints_of(node):
    out = []
    for c in node.get("constraints") or []:
        out.append({"type": c.get("type"), "value": c.get("value"), "scope": c.get("field")})
    return out


# The battlefield roles an 11e datasheet can carry, in the order armies list them.
ROLES = ["Epic Hero", "Character", "Battleline", "Infantry", "Mounted", "Beast",
         "Swarm", "Monster", "Vehicle", "Dedicated Transport", "Fortification"]

# Datasheets that are not part of a matched-play army: Legends are unsupported,
# Crusade/Crucible entries are narrative-campaign only. Names carry the tag in
# brackets, e.g. "Bonesinger [Legends]".
LEGENDS = re.compile(r"\[\s*(legends|crusade|crucible|forge world|imperial armour)\s*\]", re.I)

# Campaign / bookkeeping subtrees that are not wargear
SKIP_OPTION = re.compile(
    r"^(crusade|battle (honours|scars|tallies|traits)|experience points|legendary veterans|"
    r"show/hide|warlord|battles played|battles survived|enemy units destroyed|"
    r"weapon modifications|.*crusade relics|strains|.*blackstone upgrades)$", re.I)
SKIP_COST = re.compile(r"crusade", re.I)

# ---------------------------------------------------------------------------
# CORE abilities, lifted from the faction pack PDFs by
# tools/extract_core_abilities.py. Optional: without the file the build simply
# produces datasheets with no core abilities, which is what it always did.
_CORE_OVERLAY = {}
_CORE_HITS = set()
_CORE_FROM_CAT = set()   # distinct CORE ability names read from the catalogues


def load_core_overlay():
    p = os.path.join(ROOT, "data", "core_abilities.json")
    if not os.path.exists(p):
        return 0
    with open(p, encoding="utf-8") as f:
        doc = json.load(f)
    for key, row in (doc.get("datasheets") or {}).items():
        _CORE_OVERLAY[key] = row.get("core") or []
    return len(_CORE_OVERLAY)


def _corekey(s):
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def core_overlay_for(name):
    k = _corekey(name)
    if k in _CORE_OVERLAY:
        _CORE_HITS.add(k)
        return _CORE_OVERLAY[k]
    return []


# ---------------------------------------------------------------------------
# CORE abilities, read from the catalogues themselves.
#
# This was long believed impossible — the comment in extract_unit used to say
# BSData carried no core abilities "in any form reachable from here", and the
# PDF overlay above exists because of that belief. It is wrong. BSData carries
# them as infoLinks with type="rule":
#
#     {"name": "Deep Strike", "type": "rule", "targetId": "7cb5-dd6b-dd"}
#
# Two compounding reasons they were invisible. Lib.index() only indexes a node
# that has profiles / selectionEntries / entryLinks / costs / characteristics,
# and a rule node has none of those — it is {id, name, description} — so rule
# targets are absent from by_id. And Lib.profiles() keeps a link target only if
# it has "characteristics", which a rule never does. So every rule infoLink was
# dropped twice over. The link's own "name" is all the engine needs, and no
# targetId resolution is required.
#
# The parameter on Scouts X" / Feel No Pain X+ is an unconditional append-to-
# name modifier on the link, which is the one BattleScribe modifier this build
# does apply — it has no condition to interpret.
RULE_LINK = "rule"


def rule_links(node):
    """CORE ability names declared directly on this node, parameters applied.

    Conditional grants are skipped. A rule a datasheet only has in certain
    circumstances is still an infoLink with `hidden: false`; what makes it
    conditional is a modifier that flips `hidden` when the circumstance does not
    hold. Khorne Berzerkers carry Deep Strike "hidden unless Lord Invocatus is
    attached", Eightbound the same, Ork Boyz and Nobz the same for Ufthak
    Blackhawk. Reading the flat field hands those units a rule they only get
    when a particular leader joins them -- and Exalted Eightbound, whose Deep
    Strike carries no modifier at all, shows the difference is real and
    detectable. Under-counting a conditional grant is the safe direction to be
    wrong in, which is the call core_from_catalogue already makes for wargear.
    """
    out = []
    for il in node.get("infoLinks") or []:
        if il.get("type") != RULE_LINK:
            continue
        if il.get("hidden"):
            continue
        if any(m.get("field") == "hidden" and m.get("value") is True
               for m in (il.get("modifiers") or [])):
            continue
        nm = il.get("name")
        if not nm:
            continue
        for m in (il.get("modifiers") or []):
            if (m.get("field") == "name" and m.get("type") == "append"
                    and m.get("value")):
                nm = nm + (m.get("join") or " ") + str(m["value"])
        out.append(nm)
    return out


def core_from_catalogue(node):
    """
    Rule infoLinks on the datasheet and on its model-level children only.

    NOT the whole option subtree. Wargear grants core abilities conditionally —
    a Reiver Squad's Deep Strike comes from grav-chutes it may not have taken,
    and Artificer Armour carries Feel No Pain 5+ — and hoisting those onto the
    unit is the same failure mode as the Crusade Battle Trait leak that gave 814
    datasheets a free Scouts 9". Measured, the subtree read would add 4 spurious
    Deep Strikes, 6 Feel No Pains, 3 Stealths, 2 Scouts and 1 Lone Operative.
    Under-counting a conditional grant is the safe direction to be wrong in,
    which is the same call Game.abilityGrant makes for ability text.
    """
    out = list(rule_links(node))
    for c in node.get("selectionEntries") or []:
        if c.get("type") in ("model", "unit"):
            nm = (c.get("name") or "").strip()
            if nm and SKIP_OPTION.match(nm):
                continue
            out.extend(rule_links(c))
    seen, uniq = set(), []
    for nm in out:
        if nm.lower() not in seen:
            seen.add(nm.lower())
            uniq.append(nm)
    return uniq


def walk_options(lib, node, depth=0, seen=None):
    """
    The wargear option tree. Each node is either a choice GROUP (selectionEntryGroup)
    or a concrete ITEM, and items carry their own weapon profiles and costs.
    """
    if depth > 5:
        return []
    if seen is None:
        seen = set()
    out = []
    for c in lib.children(node):
        cid = c.get("id")
        if cid and cid in seen:
            continue
        if cid:
            seen.add(cid)
        weps = [w for w in (weapon_from(p) for p in lib.profiles(c)) if w]
        kids = walk_options(lib, c, depth + 1, seen)
        entry = {
            "name": c.get("name"),
            "kind": "group" if c.get("selectionEntryGroups") is not None or
                    (not weps and kids and c.get("type") not in ("model", "upgrade")) else (c.get("type") or "option"),
        }
        cst = costs_of(c)
        if cst:
            entry["costs"] = cst
        con = constraints_of(c)
        if con:
            entry["limits"] = con
        if weps:
            entry["weapons"] = weps
        if kids:
            entry["options"] = kids
        if entry.get("name") and not SKIP_OPTION.match(entry["name"].strip()):
            if entry.get("costs"):
                entry["costs"] = {k: v for k, v in entry["costs"].items() if not SKIP_COST.search(k)}
                if not entry["costs"]:
                    del entry["costs"]
            out.append(entry)
    return out


def extract_unit(lib, node):
    profs = []

    def gather(n, depth=0, seen=None):
        if depth > 5:
            return
        if seen is None:
            seen = set()
        profs.extend(lib.profiles(n))
        for c in lib.children(n):
            cid = c.get("id")
            if cid and cid in seen:
                continue
            if cid:
                seen.add(cid)
            # SKIP_OPTION was applied to the option tree but NOT here, so the
            # Crusade subtrees were still walked for ABILITIES. Battle Traits are
            # offered to any unit in any faction, which is how a Leman Russ ended
            # up with "Born Hunter" (Scouts 9"), "Bio-acid Burns" (Feel No Pain)
            # and "Shadow Stalker" (Stealth). 814 of 1,524 datasheets carried a
            # Scouts grant they have no right to, and the engine reads ability
            # TEXT for Feel No Pain, Stealth, Fights First and Scouts — so this
            # was quietly inflating most of the game.
            nm = (c.get("name") or "").strip()
            if nm and SKIP_OPTION.match(nm):
                continue
            gather(c, depth + 1, seen)

    gather(node)

    unit_profs = [p for p in profs if p.get("typeName") == PROFILE_UNIT]
    weapons, wseen = [], set()
    for p in profs:
        w = weapon_from(p)
        if w and (w["name"], w["type"]) not in wseen:
            wseen.add((w["name"], w["type"]))
            weapons.append(w)

    abilities, aseen = [], set()
    for p in profs:
        tn = p.get("typeName")
        if tn in (PROFILE_UNIT, PROFILE_RANGED, PROFILE_MELEE):
            continue
        nm = p.get("name")
        if nm and nm not in aseen:
            aseen.add(nm)
            txt = " ".join(v for v in chars(p).values() if v)
            abilities.append({"name": nm, "text": txt[:600], "type": tn})
    for r in node.get("rules") or []:
        nm = r.get("name")
        if nm and nm not in aseen:
            aseen.add(nm)
            abilities.append({"name": nm, "text": (r.get("description") or "")[:600], "type": "Rule"})

    cats, primary = [], None
    for c in node.get("categoryLinks") or []:
        nm = c.get("name")
        if not nm:
            continue
        if nm not in cats:
            cats.append(nm)
        if c.get("primary") and primary is None and not nm.startswith("Faction:"):
            primary = nm
    # some links mark no primary at all; fall back to the first recognised role
    if primary is None:
        primary = next((c for c in cats if c in ROLES), None)

    stats, sseen = [], set()
    for p in unit_profs:
        c = chars(p)
        sig = (p.get("name"), c.get("M"), c.get("T"), c.get("Sv"), c.get("W"), c.get("OC"), c.get("InSv"))
        if sig in sseen:
            continue
        sseen.add(sig)
        stats.append({
            "name": p.get("name"), "m": c.get("M"), "t": numof(c.get("T")),
            "sv": numof(c.get("Sv")), "w": numof(c.get("W")),
            "ld": numof(c.get("LD")), "oc": numof(c.get("OC")),
            "inv": numof(c.get("InSv")),
        })

    abilities = abilities[:24]
    # CORE abilities. Primary source is the catalogue's own rule infoLinks (see
    # core_from_catalogue); the faction-pack PDF overlay is now a supplement for
    # anything they miss, rather than the only source. Both are appended AFTER
    # the [:24] truncation so a wordy datasheet cannot crowd them out — the
    # engine reads these by name and silently plays a different game without them.
    for a in core_from_catalogue(node):
        if not any(x["name"].lower() == a.lower() for x in abilities):
            abilities.append({"name": a, "text": "", "type": "Core"})
            _CORE_FROM_CAT.add(a)
    for a in core_overlay_for(node.get("name")):
        if not any(x["name"].lower() == a.lower() for x in abilities):
            abilities.append({"name": a, "text": "", "type": "Core"})

    return {
        "name": node.get("name"),
        "role": primary,
        "keywords": [c for c in cats if not c.startswith("Faction:")],
        "faction": next((c[9:].strip() for c in cats if c.startswith("Faction:")), None),
        "profiles": stats,
        "weapons": weapons,
        "abilities": abilities,
        "options": walk_options(lib, node),
        "costs": costs_of(node),
    }


def find_detachments(lib, cat):
    """
    The Detachment choices a catalogue offers. BSData models these as a shared
    "Detachment" upgrade linking a selectionEntryGroup whose children are the
    detachment names — the same list a New Recruit army roster picks from.
    """
    doc = cat.doc.get("catalogue", cat.doc)
    names, seen = [], set()

    def collect(group):
        for c in (group.get("selectionEntries") or []) + (group.get("entryLinks") or []):
            n = lib.resolve(c).get("name") or c.get("name")
            if n and n not in seen and not SKIP_OPTION.match(n.strip()):
                seen.add(n)
                names.append(n)

    for e in (doc.get("sharedSelectionEntries") or []) + (doc.get("entryLinks") or []):
        if str(e.get("name", "")).strip().lower() != "detachment":
            continue
        for link in e.get("entryLinks") or []:
            tgt = lib.by_id.get(link.get("targetId"))
            if tgt:
                collect(tgt)
        collect(e)
    for g in doc.get("sharedSelectionEntryGroups") or []:
        if str(g.get("name", "")).strip().lower() == "detachment":
            collect(g)
    return names


def find_detachment_rules(cat, names):
    """
    The rule each detachment grants, by detachment name.

    armies.json builds its detachment list from the MFM, which carries the name,
    the DP cost, the Force Disposition and the enhancements -- but no rules text,
    because it is a points document. The catalogues DO carry it, hanging off the
    detachment's own entry, and nothing was reading it: a Berzerker Warband came
    out knowing it costs 3DP without knowing it grants Relentless Rage.

    Indexed by name over every rule-bearing entry EXCEPT the datasheets, whose
    rules are already carried on the unit. It cannot be narrowed to this
    catalogue's own detachment list, because find_detachments() returns nothing
    for most catalogues -- armies.json gets its detachment names from the MFM,
    and the filtering therefore happens at merge time against those. 322 of 346
    detachments match (93%); the rest are absent from BSData entirely and keep
    name and points only.
    """
    doc = cat.doc.get("catalogue", cat.doc)
    skip = {norm(n) for n in names}          # datasheet names, handled elsewhere
    out = {}

    def walk(n):
        if isinstance(n, dict):
            nm, rs = n.get("name"), n.get("rules")
            if nm and rs and norm(nm) not in skip and norm(nm) not in out:
                got = [{"name": r.get("name"), "text": (r.get("description") or "").strip()}
                       for r in rs if r.get("name")]
                if got:
                    out[norm(nm)] = got
            for k, v in n.items():
                if k != "characteristics":
                    walk(v)
        elif isinstance(n, list):
            for v in n:
                walk(v)

    walk(doc)
    return out


def find_units(lib, cat):
    """Every entry that is a unit or a standalone model datasheet."""
    found, seen = [], set()

    def walk(n, depth=0):
        if depth > 4 or not isinstance(n, (dict, list)):
            return
        if isinstance(n, list):
            for v in n:
                walk(v, depth)
            return
        if n.get("type") in ("unit", "model") and n.get("name") and n.get("id") not in seen:
            # a model nested inside a unit is not its own datasheet
            seen.add(n.get("id"))
            found.append(n)
            return
        for key in ("selectionEntries", "sharedSelectionEntries", "entryLinks"):
            for c in n.get(key) or []:
                walk(lib.resolve(c), depth + 1)

    walk(cat.doc.get("catalogue", cat.doc))
    return found


DISPOSITIONS = ["Take and Hold", "Purge the Foe", "Disruption",
                "Reconnaissance", "Priority Assets"]


def title_disposition(v):
    """'PURGE THE FOE' -> 'Purge the Foe' (matched against the known five)."""
    n = norm(v)
    for d in DISPOSITIONS:
        if norm(d) == n:
            return d
    return None


# The name join reaches 28 of the 30 armies on its own. The Titan Legions are the
# exception: the MFM prefixes every sheet ("Chaos Reaver Titan") while the
# catalogue does not ("Reaver Titan"), and stripping the prefix generally would
# merge "Chaos Lord" into "Lord". Pin those two by hand.
CATALOGUE_ALIAS = {
    "chaos-titan-legions": ["chaos-titanicus-traitoris"],
    "titan-legions": ["imperium-adeptus-titanicus"],
}


def join_key(s):
    """
    Name key for the MFM <-> catalogue join. BSData and the Munitorum Field
    Manual disagree on spelling in ways that are never meaningful: "Armor" vs
    "Armour", curly vs straight apostrophes, "and" vs "&".
    """
    k = norm(s)
    k = k.replace(" and ", " ")
    k = re.sub(r"(armor)", "armour", k)
    k = re.sub(r"(defender|defence)", "defense", k)
    return k


def cheapest(tiers):
    vals = [c["points"] for t in (tiers or []) for c in (t.get("costs") or []) if c.get("points")]
    return min(vals) if vals else 0


def best_mfm_faction(cat, lib, mfm_doc):
    """
    Which Munitorum army is this catalogue mostly about? Used only to break ties
    when a datasheet name is priced by several armies. The Space Marines file
    serves six armies at once, so this is a best guess and armies.json overrides
    it with the certain answer.
    """
    if not mfm_doc:
        return None
    n = join_key(cat.name)
    best, score = None, 0
    for fslug, f in mfm_doc["factions"].items():
        fn = join_key(f["name"])
        s = 3 if fn in n else (2 if join_key(fslug.replace("-", " ")) in n else 0)
        if s > score:
            best, score = fslug, s
    return best


def write_armies(mfm_doc):
    """
    data/compendium/armies.json — the army-builder spine.

    The Munitorum Field Manual names the 30 playable armies and, for each, its
    detachments with a Detachment Points cost, a Force Disposition and a list of
    enhancements. The catalogues have the datasheets. Nothing links the two, so
    each MFM army is matched to the catalogues whose datasheet names overlap it
    — a name join, but on 20-180 names per army it is unambiguous.

    Space Marine successors need several catalogues (Blood Angels ships 16 of its
    own datasheets and shares the other ~90 with the generic Space Marines file),
    so catalogues are chained until they stop contributing.

    Note the MFM prices [Legends] datasheets without tagging them, so an army's
    MFM list is always larger than what a matched-play compendium should show.
    That gap is expected, not a failed match.
    """
    if not mfm_doc:
        print("  no data/mfm.json — skipping armies.json "
              "(run tools/update_mfm.py first)")
        return

    cats = {}
    for fn in sorted(os.listdir(OUT)):
        if not fn.endswith(".json") or fn in ("index.json", "armies.json"):
            continue
        doc = json.load(open(os.path.join(OUT, fn), encoding="utf-8"))
        doc["_keys"] = {join_key(u["name"]): u for u in doc["units"]}
        cats[doc["slug"]] = doc

    ALL_DET_RULES = {}
    for doc in cats.values():
        for k, v in (doc.get("detachmentRules") or {}).items():
            ALL_DET_RULES.setdefault(k, v)

    armies, unmatched = [], []
    for slug, fac in sorted(mfm_doc["factions"].items(), key=lambda kv: kv[1]["name"]):
        by_join = {join_key(n): v for n, v in fac["units"].items()}
        want = set(by_join)

        scored = sorted(((len(want & set(d["_keys"])), cslug)
                         for cslug, d in cats.items()), reverse=True)
        scored = [(h, c) for h, c in scored if h >= 2]
        if slug in CATALOGUE_ALIAS:
            scored = [(999, c) for c in CATALOGUE_ALIAS[slug] if c in cats]
            want = set()          # take the aliased catalogue whole
            # ...and price it by suffix, since the MFM prefixes those names
            # ("Chaos Reaver Titan" in the manual, "Reaver Titan" in the file)
            for n, v in list(by_join.items()):
                for part in n.split():
                    pass
                by_join.setdefault(" ".join(n.split()[1:]), v)
        if not scored:
            unmatched.append(fac["name"])
            continue

        # take the best catalogue, then any other that still adds datasheets
        chosen, covered = [], set()
        for hits, cslug in scored:
            keys = set(cats[cslug]["_keys"])
            fresh = (keys if not want else (want & keys)) - covered
            if not chosen or len(fresh) >= 2:
                chosen.append(cslug)
                covered |= fresh
            if want and covered >= want:
                break

        roles, units, seen = {}, [], set()
        for cslug in chosen:
            doc = cats[cslug]
            keys = set(doc["_keys"])
            for k in sorted(keys if not want else (want & keys)):
                if k in seen:
                    continue
                seen.add(k)
                u = doc["_keys"][k]
                r = u.get("role") or "Other"
                roles[r] = roles.get(r, 0) + 1
                # This army's own price, not whatever the catalogue happened to
                # inherit. src is keyed by the MFM's normalisation, so try both.
                src = fac["units"].get(k) or by_join.get(k)
                tiers = (src or {}).get("tiers") or u.get("mfm") or []
                if not tiers and u.get("costs", {}).get("pts"):
                    tiers = [{"range": [1, None], "costs": [{"models": None,
                                                             "points": u["costs"]["pts"]}]}]
                units.append([u["name"], cslug, r, tiers])
        units.sort(key=lambda x: x[0])

        # The MFM names the detachment; the catalogues say what it does. This
        # army's own catalogues win, then anything else -- BSData keeps shared
        # content in "… Library" files, and 42 detachments (most of the Aeldari
        # ones) have their rule there rather than in the army's own catalogue.
        det_rules = dict(ALL_DET_RULES)
        for cslug in chosen:
            det_rules.update(cats[cslug].get("detachmentRules") or {})

        dets = sorted(
            ({"name": d.get("name"), "dp": d.get("dp"),
              "disposition": title_disposition(d.get("objective")),
              "rules": det_rules.get(norm(d.get("name"))) or [],
              "enhancements": d.get("enhancements") or []}
             for d in fac.get("detachments") or []),
            key=lambda d: d["name"] or "")

        armies.append({
            "name": fac["name"], "slug": slug, "catalogues": chosen,
            "detachments": dets, "roles": roles, "units": units,
            "mfmUnits": len(want) or len(covered), "matched": len(covered),
            "unpriced": [u[0] for u in units if not cheapest(u[3])],
        })

    out = {"builtAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
           "source": "MFM army/detachment list joined to BSData datasheets by name",
           "note": "Legends/Crusade datasheets excluded; MFM prices them untagged, "
                   "so matched < mfmUnits is expected.",
           "dispositions": DISPOSITIONS, "roleOrder": ROLES, "armies": armies}
    with open(os.path.join(OUT, "armies.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    tot = sum(len(a["units"]) for a in armies)
    dtot = sum(len(a["detachments"]) for a in armies)
    nodet = [a["name"] for a in armies if not a["detachments"]]
    print(f"  armies.json: {len(armies)} armies, {tot} datasheets, {dtot} detachments")
    weak = [a for a in armies if a["matched"] < a["mfmUnits"] * 0.4]
    for a in weak:
        print(f"    ! {a['name']}: only {a['matched']}/{a['mfmUnits']} MFM units matched "
              f"in {', '.join(a['catalogues'])}")
    if nodet:
        print("    ! no detachments listed: " + ", ".join(nodet))
    if unmatched:
        print("    ! no catalogue matched: " + ", ".join(unmatched))


# ----------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--faction", action="append")
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--include-legends", action="store_true",
                    help="keep [Legends] / [Crusade] datasheets (excluded by default)")
    ap.add_argument("--core-overlay", action="store_true",
                    help="merge data/core_abilities.json (off by default -- see note)")
    args = ap.parse_args()

    # The PDF overlay is OFF by default. tools/extract_core_abilities.py keys a
    # datasheet by the LAST entry on its KEYWORDS line, which for variant sheets
    # is a shared keyword rather than the sheet's own name: four different Chaos
    # Lords all end "..., Chaos Lord," so they collapse onto one key and their
    # CORE lines merge. That handed a plain Chaos Lord, Sorcerer and Inquisitor a
    # Deep Strike they do not have, across four factions. The catalogues carry
    # core abilities directly now and are the source; the overlay was worth 14
    # extra datasheets against roughly half that many wrong ones. Re-enable it
    # only once the extractor keys on the datasheet title instead.
    if args.core_overlay:
        n = load_core_overlay()
        if n:
            print(f"CORE abilities overlay: {n} datasheets from the faction packs")
        else:
            print("no data/core_abilities.json — run tools/extract_core_abilities.py")
    else:
        print("CORE abilities overlay: skipped (--core-overlay to merge it)")

    print("Listing catalogues …")
    tree = json.loads(get(API))
    files = [b["path"] for b in tree["tree"]
             if b["type"] == "blob" and b["path"].endswith(".json")]
    if args.faction:
        want = [norm(f) for f in args.faction]
        files = [f for f in files if any(w in norm(f) for w in want)]
    if args.limit:
        files = files[:args.limit]
    print(f"  {len(files)} catalogue file(s)")

    # load everything first so entryLinks can cross catalogues
    lib = Library()
    cats = []
    for path in files:
        try:
            raw = cached(os.path.join(CACHE, path.replace("/", "_")),
                         RAW + urllib.request.quote(path), args.refresh)
            doc = json.loads(raw.decode("utf-8"))
        except Exception as e:
            print(f"  !! {path}: {e}")
            continue
        c = Catalogue(doc, doc.get("catalogue", {}).get("name") or path[:-5])
        lib.add(c)
        cats.append(c)
        print(f"  loaded {c.name}  ({len(c.by_id)} entries)")

    # MFM points, if present
    # One datasheet name can be priced differently by every army that fields it:
    # a Chaos Rhino is 65 for Chaos Space Marines, 75 for World Eaters, 80 for
    # Thousand Sons. Keying the index by name alone made whichever faction
    # happened to load last win, so 65 datasheets carried another army's price.
    # Index by (faction, name) and resolve per army.
    mfm, mfm_doc = {}, None
    mfm_path = os.path.join(ROOT, "data", "mfm.json")
    if os.path.exists(mfm_path):
        mfm_doc = json.load(open(mfm_path, encoding="utf-8"))
        for fslug, f in mfm_doc["factions"].items():
            for k, u in f["units"].items():
                mfm.setdefault(k, {})[fslug] = u
        shared = sum(1 for v in mfm.values() if len(v) > 1)
        print(f"  MFM points available for {len(mfm)} datasheet names "
              f"({shared} priced by more than one army)")

    os.makedirs(OUT, exist_ok=True)
    index = {"source": "https://github.com/BSData/wh40k-11e",
             "builtAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
             "factions": [], "note": "Base values only; BattleScribe modifiers are not applied."}
    grand = 0

    skipped_legends = 0
    for c in cats:
        cat_mfm_faction = best_mfm_faction(c, lib, mfm_doc)
        units = []
        for node in find_units(lib, c):
            try:
                u = extract_unit(lib, node)
            except Exception as e:
                continue
            if not u["name"] or not u["profiles"]:
                continue
            if not args.include_legends and LEGENDS.search(u["name"] or ""):
                skipped_legends += 1
                continue
            key = norm(u["name"])
            by_fac = mfm.get(key)
            if by_fac:
                # Prefer the army this catalogue is really about; fall back only
                # when exactly one army prices the name. Anything still ambiguous
                # is left for armies.json, which knows the army for certain.
                pick = by_fac.get(cat_mfm_faction) or (
                    list(by_fac.values())[0] if len(by_fac) == 1 else None)
                if pick:
                    u["mfm"] = pick["tiers"]
                    if pick.get("wargear"):
                        u["mfmWargear"] = pick["wargear"]
                else:
                    u["mfmShared"] = sorted(by_fac)
            units.append(u)
        # de-duplicate by name, keeping the richest entry
        best = {}
        for u in units:
            k = norm(u["name"])
            score = len(u["weapons"]) + len(u["options"]) + len(u["abilities"])
            if k not in best or score > best[k][0]:
                best[k] = (score, u)
        units = [v[1] for v in best.values()]
        units.sort(key=lambda x: x["name"])
        if not units:
            continue

        slug = slugify(c.name)
        dets = find_detachments(lib, c)
        det_rules = find_detachment_rules(c, [u["name"] for u in units])
        with open(os.path.join(OUT, slug + ".json"), "w", encoding="utf-8") as f:
            json.dump({"faction": c.name, "slug": slug, "detachments": dets,
                       "detachmentRules": det_rules, "units": units},
                      f, ensure_ascii=False, separators=(",", ":"))
        wcount = sum(len(u["weapons"]) for u in units)
        ocount = sum(len(u["options"]) for u in units)
        index["factions"].append({
            "name": c.name, "slug": slug, "units": len(units),
            "weapons": wcount, "optionGroups": ocount,
            "withPoints": sum(1 for u in units if u.get("mfm")),
        })
        grand += len(units)
        print(f"  {c.name:<44} {len(units):>4} units  {wcount:>5} weapons  {ocount:>5} option groups")

    # A partial rebuild (--faction) must not throw away the factions it did not
    # touch: fold the new entries into whatever index.json already describes.
    prev_path = os.path.join(OUT, "index.json")
    if os.path.exists(prev_path):
        try:
            prev = json.load(open(prev_path, encoding="utf-8"))
        except Exception:
            prev = {}
        fresh = {fe["slug"] for fe in index["factions"]}
        for fe in prev.get("factions", []):
            if fe["slug"] not in fresh and os.path.exists(os.path.join(OUT, fe["slug"] + ".json")):
                index["factions"].append(fe)
    # drop entries whose faction file has since been deleted
    index["factions"] = [fe for fe in index["factions"]
                         if os.path.exists(os.path.join(OUT, fe["slug"] + ".json"))]
    index["factions"].sort(key=lambda x: x["name"])
    index["unitCount"] = sum(fe["units"] for fe in index["factions"])

    # Lightweight search index so the app can find a unit without loading 20 MB.
    #
    # The same datasheet appears in several catalogues: BSData keeps shared
    # content in "... Library" files that the army catalogues import, and some
    # armies genuinely borrow another's datasheets (Genestealer Cults take 125
    # Astra Militarum sheets). Browsing a faction should still show everything
    # that army can field, so the faction files keep their copies -- but search
    # lists each datasheet once, from the army catalogue rather than the library.
    def rank(slug):
        return (1 if "library" in slug or slug.startswith("library-") else 0, slug)

    seen, search, dropped = {}, [], 0
    rows = []
    for fe in index["factions"]:
        doc = json.load(open(os.path.join(OUT, fe["slug"] + ".json"), encoding="utf-8"))
        for u in doc["units"]:
            rows.append((u.get("faction") or doc["faction"], u["name"], fe["slug"],
                         u.get("role") or "", 1 if (u.get("mfm") or u.get("costs")) else 0))
    for fac, name, slug, role, priced in sorted(rows, key=lambda r: rank(r[2])):
        k = (fac, norm(name))
        if k in seen:
            dropped += 1
            continue
        seen[k] = slug
        search.append([name, slug, role, priced])
    search.sort(key=lambda r: r[0])
    index["search"] = search
    index["searchNote"] = (f"{dropped} duplicate datasheet rows collapsed; "
                           "faction files still list every sheet that army can take.")
    with open(prev_path, "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)
    print(f"  search index: {len(search)} unique datasheets ({dropped} duplicates collapsed)")
    if skipped_legends:
        print(f"  {skipped_legends} [Legends]/[Crusade] datasheets excluded "
              f"(pass --include-legends to keep them)")
    grand = index["unitCount"]

    write_armies(mfm_doc)

    size = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) / 1048576
    print(f"\n{grand} datasheets across {len(index['factions'])} factions "
          f"-> {os.path.relpath(OUT, ROOT)} ({size:.1f} MB)")
    print(f"  CORE abilities from the catalogues: {len(_CORE_FROM_CAT)} distinct names "
          f"({', '.join(sorted(_CORE_FROM_CAT)[:6])}...)")
    if _CORE_OVERLAY:
        miss = len(_CORE_OVERLAY) - len(_CORE_HITS)
        print(f"  CORE abilities from the PDF overlay: {len(_CORE_HITS)} of "
              f"{len(_CORE_OVERLAY)} overlay names matched; {miss} did not. "
              f"The overlay is now a supplement — the catalogues are the source.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
