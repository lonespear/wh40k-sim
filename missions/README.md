# Transcribing the primary mission cards

> **Edit the `.mission` files, never `data/missions/primaries.json`.** That JSON is generated
> output — `build_missions.py` overwrites it, so anything typed there is lost on the next run.
> (It also has to be valid JSON, which is exactly the kind of fiddly the `.mission` format exists
> to avoid.)

25 cards, one file each, in `missions/primary/<slug>.mission`. The card images are
already downloaded next to each one — the path is in the `image:` line of every stub.

Two are already filled in as worked examples: **`consecrate.mission`** (the awkward one —
a standing rule, an OR pair, and three blocks) and **`battlefield-dominance.mission`**
(the common shape — per-objective scoring with a cumulative bonus). Read those two and
the format will be obvious.

Check your work at any point:

```
python tools/build_missions.py --check
```

It reports how many are done, which are still blank, and points at the exact line of
anything it cannot read. When all 25 parse:

```
python tools/build_missions.py        # -> data/missions/primaries.json
```

---

## The format

No quotes, no commas, no brackets. Blank lines and `#` comments are ignored.

### Header — already filled in for you

```
mission: Consecrate
you: Purge the Foe
opponent: Reconnaissance
image: data/missions/primary/purge-the-foe/consecrate.png
```

Leave these alone. The builder cross-checks `you`/`opponent` against the recovered
5×5 matrix and will complain if a card ends up in the wrong slot.

### `rule:` — the paragraph above the scoring boxes, if there is one

Only some cards have one. Indent the continuation lines by two spaces:

```
rule:
  Each time a friendly unit destroys a unit, that friendly unit becomes a
  consecration unit. At the end of your turn, for each of your consecration
  units, you can select one objective it is within range of.
```

Transcribe it verbatim, line breaks wherever is convenient — it gets joined into
one paragraph. **This text is for the record, not for the engine.** I map it to
engine behaviour separately; you do not need to think about how it will be
implemented.

### `block:` — one per coloured scoring box

The header of the box, lowercased. Must be one of:

```
any battle round                  second battle round
first battle round                third battle round
first & second battle round       fourth battle round
second battle round onwards       fifth battle round
third battle round onwards        second to third battle round
fourth battle round onwards       second to fourth battle round
end of battle                     third to fifth battle round
```

If a card prints a window that is not here, say so and I will add it — the check
will tell you it is unknown rather than guessing.

### `when:` — the black WHEN pill inside the box

Must be one of:

```
end of your turn
end of your command phase
start of your turn
```

The cards usually print "End of your Command phase (or the end of your turn in the
fifth battle round)" — the long form is accepted too, but `end of your command phase`
is enough. `end of battle` blocks need no `when:`.

### Scoring clauses — one per line, indented two spaces

```
  <N>vp  <the text on the card>
```

Four prefixes, matching how the card lays the box out:

| Prefix | Card looks like | Meaning |
|---|---|---|
| *(none)* | two conditions stacked, each with its own VP box | both can score |
| `or` | conditions separated by a black **OR** pill | only the best one scores |
| `each` | "For each objective you control" | N VP per qualifying thing |
| `plus` | a stacked VP box marked **+ CUMULATIVE** | added on top of the `each` above it |

Copy the condition text as printed. Drop the bold and the highlight; keep the words.

---

## Worked example — the hard one

`data/missions/primary/purge-the-foe/consecrate.png`:

```
mission: Consecrate
you: Purge the Foe
opponent: Reconnaissance
image: data/missions/primary/purge-the-foe/consecrate.png

rule:
  Each time a friendly unit destroys a unit, that friendly unit becomes a
  consecration unit. At the end of your turn, for each of your consecration units,
  you can select one objective it is within range of (excluding your home objective)
  that has not been consecrated. If you do, place one of your operation markers
  within range of that objective - that objective is consecrated and that unit is
  no longer a consecration unit.

block: any battle round
when: end of your turn
  or 3vp  One or two objectives are consecrated.
  or 6vp  Three or more objectives are consecrated.

block: second battle round onwards
when: end of your command phase
  4vp  You control one or more objectives (excluding your home objective).
  4vp  You control more objectives than your opponent.

block: end of battle
  5vp  Your opponent's home objective is consecrated.
```

## Worked example — the common shape

`data/missions/primary/take-and-hold/battlefield-dominance.png`:

```
mission: Battlefield Dominance
you: Take and Hold
opponent: Take and Hold
image: data/missions/primary/take-and-hold/battlefield-dominance.png

block: first & second battle round
when: end of your turn
  2vp  You control more objectives than your opponent.

block: second battle round onwards
when: end of your command phase
  each 3vp  For each objective you control.
  plus 2vp  For each of those objectives (excluding your home objective) if you control your home objective.
```

---

## Things that will trip you up

- **Mirror matches.** Five cards say `OPPONENT: TAKE AND HOLD — MIRROR` and so on.
  Write just the disposition — `opponent: Take and Hold`. The stub already has it right.
- **A box with two conditions and no OR pill** means both can score in the same turn.
  A box *with* an OR pill means you take the better. That distinction is the one thing
  the engine genuinely cannot recover from the text, so it is worth a second look.
- **`+ CUMULATIVE`** is always a `plus` line and always follows an `each` line.
- **Apostrophes and en-dashes** are fine. Type whatever is easiest; the parser does not
  care and nothing is quoted.
- **A card can repeat the same window with a different `when:`.** Purge and Secure has two
  *second battle round onwards* boxes, one on the Command phase and one at end of turn. Write
  them as two separate `block:` sections — that is expected, not a mistake.
- **Half-finished blocks fail the check** rather than importing empty. If you want to stop
  mid-card, delete the unfinished `block:` line; the check will just report the card as blank.
- If a card does something none of this covers, **write the text on a `# NOTE:` comment
  line and leave the clause out.** A gap I know about is much better than a guess.

---

**Public copy of this repository:** the `.mission` transcriptions are not included,
because they are derived from the published cards. Without them, `tools/build_missions.py`
has nothing to build and the mission-scoring suites cannot run from a fresh clone.
