# Which cards these transcriptions describe

> **The `.layout` files are no longer committed.** They are dimensioned descriptions of Games
> Workshop's printed terrain cards, so they are derived third-party content and sit under the
> same rule as everything in `data/`: built locally, never redistributed. `layouts/*.layout` is
> gitignored as of 2026-09-18. A fresh clone therefore has no published boards and falls back to
> the eight invented layouts in `js/data.js`; `--boards published` needs a local transcription
> set. This file stays because it records what the transcriptions were measured from.

**The 20 `.layout` files in this directory describe the terrain layouts as published on
2026-08-03. Those boards have since been revised and the site no longer serves them.**

That is not a small caveat, so it is written down here rather than left in a commit message.

## What happened

The mission and layout assets were fetched from <https://gdmissions.app> on **2026-08-03**
(`data/missions/manifest.json` carries the timestamp), and the 20 cards were transcribed and
audited by hand between then and 2026-09-02. GW revised the terrain maps in the July and August
2026 balance passes; our capture sits after the July one and, it turns out, before the August one.

Re-checked on **2026-09-09**. All 20 cards differ from our copies, and the differences are real
geometry, not a re-render. The checks, in the order they were run — each one alone could have
been misleading, which is why it did not stop at the first:

| check | result | what it ruled out |
|---|---|---|
| SHA-256 | 20 of 20 differ | nothing; a re-encode looks the same |
| pixel dimensions | identical, 1653×2833 | a resolution change |
| palette (top fills) | match within ~0.5% | a colour restyle |
| ruin-wall mask IoU | **0.15–0.73**, at comparable mask area | same terrain, moved |
| board-area pieces | 401 → 406, **48% within 1"** | a wholesale redraw |
| looking at a card | **a different board** | everything else |

The visual settled it. On `disruption-vs-priority-assets-3`, ours has two rectangular ruins
flanking the centre skull objective where the current card has one cross-shaped ruin; our
top-right piece is axis-aligned where the current one is a large **angled** piece; and the printed
dimensions disagree throughout (ours 19.5 / 13.7 / 26.5 / 17.7, theirs 18.5 / 16.4 / 24 / 27).

## Where the images are now

    data/missions/layouts/with-measurements/              the CURRENT cards (refreshed 2026-09-09)
    data/missions/layouts/with-measurements-2026-08-03/   the cards these .layout files describe

Every `image:` line in these transcriptions points at the **archive**, so nothing reads a
transcription against a card it was not measured from.

**The archive is local-only and cannot be re-obtained.** `data/missions/` is gitignored, and the
site no longer serves the old assets. If that directory is lost, these 20 transcriptions can never
again be checked against their source. Back it up before clearing derived data.

## Only the terrain moved

The rest of the mission data was re-checked the same day and is **current**:

| assets | result |
|---|---|
| 36 primary mission cards | **all unchanged** |
| 36 secondary cards (attacker + defender) | **all unchanged** |
| 20 terrain layouts | **all 20 revised** |

So the 25 primaries with their 100 scored clauses, and the 18 secondaries with their 32, still
describe the current game. The revision was a terrain pass and nothing else, which is worth
knowing before anyone re-transcribes something that did not change.

## What this does and does not affect

**Does not affect rules correctness.** The engine reads footprints, categories and objectives; a
superseded board is still a legal, coherent board and every rule keyed off it behaves identically.
The test suite, `tools/validate.js` and the conformance work are all board-independent.

**Does affect anything that claims to measure the meta.** Balance figures, list rankings and any
"which army is better" statement computed on these boards describe the August terrain pass, not
the current one. Say so wherever such a number is published.

## Re-transcribing, when it is worth doing

The pipeline is unchanged and `tools/trace_layout.py` already reads the refreshed directory:

    python tools/trace_layout.py --card <slug>      # measure a current card; it PROPOSES
    python tools/pair_layout.py  --card <slug>      # draft a half-board file from the pairing
    # then correct the flagged pieces by hand against the printed labels, as before
    python tools/build_layouts.py                   # -> data/missions/layouts.json

Read GLIDEPATH §4b first. The traps that cost the most last time are all still there: the tool
proposes rather than transcribes, a label chip's edge is not a piece's edge, and two of the twenty
cards had **invented geometry** in the first draft that only a second pass over the image caught.

Do them one at a time and keep the old file until its replacement is audited: a half-migrated set,
where some boards are current and some are not, is worse than either set on its own.

## A second way in: tools/ec_layouts.py

The cards above were measured by hand from the cards published in the summer of 2026. The Event
Companion has redrawn most of its cards since. `tools/ec_layouts.py --from FILE` builds the same
`data/missions/layouts.json` from a polygon transcription of a later set (terrain areas, features
and objectives as polygons, deployment zones by name), so a newer Companion does not have to be
re-measured by hand. What that tool interprets is written at its top and printed when it runs.
The polygon file, like the `.layout` files, is a transcription of published cards and is not in
this repository.
