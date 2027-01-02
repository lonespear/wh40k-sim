# Glidepath

Where Grimdark Tabletop stands, what the honest gaps are, and what is worth building
next. Written 2026-08-04, last revised 2026-09-09.

**Start here, then run it:** `python serve.py` and open <http://127.0.0.1:8731/>. There is no
hosted URL and opening `index.html` directly is broken — see the README's *Running it*.

Companion documents:

| | |
|---|---|
| `docs/ENGINE_DELTA_11E.md` | rules-conformance audit, item by item, with what is done |
| `docs/MISSION_SOURCES.md` | where the mission/disposition data came from and how it was cross-checked |
| `README.md` | how to run and use the thing |

---

## 1. Where we actually are

### Verified by test, not by assertion

| | |
|---|---|
| Engine | **4,694** lines. Full turn sequence, attack sequence, allocation groups, attached units, two-level terrain, five-step Fight phase with alternating activation, reserves/ingress/scout, transports, AIRCRAFT, terrain height and climbing |
| Datasheets | **1,524** matched-play sheets across 44 catalogues; **1,435** offered by the Army Builder across **30 armies** |
| Detachments | **346**, each with Detachment Points, a Force Disposition and its enhancements (**1,199** enhancements) |
| Points | 100% of builder datasheets priced, per-army, tier-aware. `tools/audit_points.py` exits clean |
| Rosters | **0 of 9,190 models missing across 179 tournament lists**. `node tools/audit_rosters.js` exits non-zero on any shortfall |
| Test suites | **42 headless suites, all passing** (2026-09-10) — including `uirun`, which boots the real page and plays a battle through the UI. See `tests/README.md` for the list and the run-all one-liner |
| AI | `js/ai.js`, a greedy scorer. Beats the random driver 29–1 |
| Sources | BSData `wh40k-11e` catalogues, BSData `wh40k-11e-mfm` (Munitorum), core rules PDF → **144** sections (129 numbered + the A.01-A.15 appendix, recovered 2026-09-03), gdmissions/game-datamissions for the mission matrix |

### The conformance ledger

**The ledger has no open items as of 2026-09-01.** M13 TRANSPORTS (18.01-18.05) closed that
day too, and it had never been on the ledger at all: `embark` appeared zero times in the engine
while 32 of 80 cached tournament lists field a transport. Four more closed the same day — M9 taking to
the skies (21.03), M10 the two fall-back modes (09.07), M11 AIRCRAFT (23), M12 SUPER-HEAVY
WALKER (24.35) — all found by re-reading the movement sections against the code. See the
movement audit at the end of `docs/ENGINE_DELTA_11E.md`; the short version is that FLY was an
unconditional pass through terrain for 271 datasheets, a fall back cost nothing, and AIRCRAFT
played as tanks.

The 2026-08-05 statement follows.

**The ledger had no open items as of 2026-08-05.** Every Critical, High and Medium item is
implemented and tested: C1 cover-as-BS, C2 objectives-are-areas, C3 one melee weapon,
C4 unengaged targets, C5 engagement range 2", C6 charge ordering, C7 two-level terrain,
C8 per-player primaries, C9 deployment-as-part-of-layout (for published layouts),
H1 allocation groups, H2 level of control, H3 attached units, H4 Fights First, H5 Hidden,
M1 shooting types, M3 pile-in/consolidate, M4 weapon keywords, M5 overrun,
M6 melee multi-targeting, M7 reserves/ingress/scout/plunging fire, M8 Objective Actions,
S1 real secondaries — plus 12.04 alternating fight activation, which was not on the ledger
at all until a question about fight-phase sequencing exposed it.

`docs/ENGINE_DELTA_11E.md` is the authority here and carries the reasoning per item.
**Read it before changing engine rules** — several items look like bugs and are not
(24.10 [DEVASTATING WOUNDS] really does cap at one model per critical wound).

**What is left is not rules conformance.** Three things, in value order:

1. ~~**Data.** BSData carries no core abilities.~~ **Wrong, and closed 2026-08-05.** BSData
   carries them all along, as `infoLinks` with `type: "rule"` on the datasheet — the parameter
   on `Scouts X"` / `Feel No Pain X+` riding along as an unconditional append-to-name modifier.
   Two compounding reasons they were invisible: `Lib.index()` indexes a node only if it has
   profiles / selectionEntries / entryLinks / costs / characteristics, and a rule node has none
   of those (it is `{id, name, description}`), so rule targets never entered `by_id`; and
   `Lib.profiles()` keeps a link target only if it has `characteristics`, which a rule never has.
   Every rule infoLink was therefore dropped twice over. The link's own `name` is all the engine
   needs — no `targetId` resolution required.

   | | before | after |
   |---|---|---|
   | datasheets with ≥1 core ability | 398 | **1,113** of 1,524 |
   | Deep Strike | 30 | 332 |
   | Deadly Demise | 63 | 490 |
   | Stealth | 5 | 116 |
   | Feel No Pain | 12 | 113 |
   | Scouts | 13 | 104 |
   | Infiltrators | 3 | 69 |
   | Lone Operative | 2 | 57 |
   | Fights First | 1 | 34 |

   Counted by ability the engine can *act on*. 1,114 carry one by name: 8 datasheets have a bare
   `Feel No Pain` that BSData never gives a value (`Broadside Battlesuits`, `Custodian Wardens`,
   the `Primaris Psyker`s), usually because the grant is conditional. `tests/corerun.js` asserts
   that count stays ≤ 20 so it cannot grow quietly. No datasheet has a valueless `Scouts`.

   The PDF overlay survives as a supplement and still matches 75. **The index/codex PDFs are no
   longer needed for this** — the item that sat at the top of §4 as "highest value per unit of
   effort, and it is not code" was in fact a two-function bug in `tools/build_compendium.py`.

   > **The lesson worth keeping.** "The upstream data does not have it" was asserted in a code
   > comment, propagated into the README and GLIDEPATH, and drove a whole PDF-extraction tool —
   > and nobody had grepped the cache for `"Deep Strike"`. It is there 523 times. Check the raw
   > data before building a pipeline around its absence.
2. **Terrain height.** Features have a footprint but no height, which plunging fire's second
   clause (22.05) and vertical engagement both want.
3. ~~**The blob** (§2).~~ **Closed 2026-08-06.** The footprint is an oriented rectangle with
   five formations (F1a/F1b/F2/F3, see §2 and §3F). What remains is *player-placed models* —
   a shape and a facing are chosen, not where each model stands — which is a different and
   much larger thing than the blob was.

Known remaining approximations, none of them load-bearing: 13.10 obscuring uses one ray; the
defender does not choose allocation order; identical CHARACTER groups merge; 24.07 is collapsed
to unit level; and **`[FIGHTS FIRST]` inherits through an attached leader** — 24.13 needs every
model to have it, but 19.03 merges a leader's abilities into the host, so a Fights First leader
confers it on the whole squad (Lion El'Jonson is this shape). Fixing that needs the pre-merge
datasheet kept alongside the merged one, which is structural. Also: the Synapse auto-pass in
`battleShockTests` is **unsourced** — hardcoded 9" with no TYRANIDS check.

### What is invented rather than sourced

Be honest about these — they are the difference between "a 40k simulator" and "a simulator of
my guesses about 40k".

1. ~~**The six missions and nine secondaries.**~~ **Closed 2026-08-04.** All 25 primaries and
   all 18 secondaries are transcribed from the real cards and scored by the engine — 100/100 and
   32/32 clauses respectively. The invented secondaries remain only as a fallback.
2. **The five deployment maps and eight terrain layouts.** Original. The real layouts are
   part of the mission pack; 20 of 45 were downloadable, 25 are unpublished.
3. ~~**The Detachment Points budget.**~~ **Settled empirically 2026-08-04**: 412 Strike Force
   tournament lists spend at most 3 DP, 407 of them exactly 3. Still a user setting, but the
   default is now evidenced rather than guessed.
4. **Base diameters.** Inferred from keywords and wounds; the catalogues do not publish them.
5. ~~**The blob unit model.**~~ Closed 2026-08-06 — but note what replaced it is also
   invented: the five formations' **aspect ratios** (4, 0.35, 8, 1.6) are chosen, not sourced,
   and so is the equal-area constraint. The constraint is defensible — it is what stops a
   formation being a bonus — but the numbers are mine.
6. **`modifiers` are not applied.** BattleScribe's conditional cost/stat changes are a small
   rules interpreter of their own. Every extracted value is a base value.
7. **Terrain heights** (added 2026-09-09, branch `terrain-height`). The *rules* about height are
   thoroughly sourced — 5" vertical for engagement (03.04), coherency (03.03) and objectives
   (A.13); 2" for stepping over a dense section (13.06); 3" for the first floor (13.11) and for
   plunging fire (22.05). What is **not** sourced is how tall any particular piece is: the layout
   cards in `data/missions/layouts/with-measurements/` publish **footprints only**, and no card
   states a height. So the numbers assigned per category are a convention, following the standard
   11e terrain build rather than taste:

   | category | wall | deck |
   |---|---|---|
   | dense | 5" — above infantry, so it obscures and reads for plunging fire | 3", *if the plate is big enough* |
   | light | 2" — a barricade, crossed by anyone under 13.06 | none |
   | exposed | 0 | none |

   **Not every ruin has an upper storey, and a deck is not the footprint.** Two further invented
   numbers, both following the standard build: `DECK_MIN_AREA` (40 sq in) decides which plates
   carry a second floor at all — the large 11.5x7 and 11.5x8 pieces do, a 6x4 box, a 10x2.5 wall
   and a 6x2 barricade do not — and `DECK_INSET` (0.25") is the gap the build leaves between wall
   and wall ends. **One firing deck per GROUP OF WALLS**, shaped by the walls' own outline and
   closed with a straight line between their free ends. A large footprint typically carries two
   separate L-shaped wall groups and each has its own upper storey, so the walls are clustered
   first (`WALL_JOIN`, 2") and every group that encloses at least `DECK_MIN_AREA` (10 sq in, about
   six 32mm bases with room to place them) gets a deck. The plate is never consulted: it is the
   ground floor's extent, while the walls carry the storey above and state its shape.

   Over the 20 real layouts: **207 firing decks on 237 dense plates, 25 of them carrying two**,
   out of 289 wall groups whose enclosed areas run 1.2–95.5 sq in with a median of 11.9.

   This took five attempts and the first four were all wrong the same way — taking the shape from
   the FOOTPRINT (its outline, its convex hull, the largest triangle on that hull, then that
   triangle bowed) and treating a plate as carrying one deck. Each was corrected by looking at the
   3D view, which is what `preview3d.html` is for; the fourth was careful, measured work on the
   wrong question.

   **A wall and a floor are two different numbers** and the first cut of this conflated them. A
   ruin is walls of 5–6" with its upper deck at 3"; one number for both either makes ruins too
   short to block sight or stands models on top of a 5" wall. Both are overridable per feature
   (`height`, `deck`) the day a card states one.

   The defaults are deliberately chosen so **existing movement behaviour does not move**: light at
   2" stays crossable under 13.06's "2 inches or less", dense stays above it. `geom_golden` is
   IDENTICAL across the change.

---

## 2. The blob problem, and formations as the way out

### What the blob is

A unit is one circle: `{x, y, radius}`, with `radius = max(0.7, baseRadius × √models × 1.25)`
(`js/engine.js:178`).
Everything geometric measures from that circle — range, charge, engagement, cover, objective
control, terrain overlap, deployment legality.

It was the right first abstraction. It is now the single largest source of *unfixable*
divergence, because several real rules are explicitly about where individual models are:

| Rule | What the blob cannot express |
|---|---|
| 03.03 Coherency | models within 2" of another; a blob has no internal structure |
| 13.08 Cover | *every* model must qualify; a blob is all-or-nothing |
| 12.02 Pile-in | move each model up to 3" toward the closest enemy |
| 05.03 Allocation | resolved as groups, but the *bearer* of a wound has a position |
| 14.01 Objective control | a real unit can straddle two markers; a circle usually cannot |
| Screening | a real line denies a corridor; a circle denies a disc |

Full per-model positions would fix all of it and cost the most: model-level pathing, coherency
enforcement, wound allocation by position, a much heavier renderer, and a UI for placing 20
Guardsmen. That is a rewrite, not a feature.

### The proposal: oriented footprints with a formation

Keep one *unit* object. Replace the circle with an **oriented rectangle** whose dimensions come
from a chosen **formation**, and let the player rotate it.

```
unit = { x, y, facing, formation, w, h }        // w,h in inches, derived
```

Given `n` models on `b`-inch bases and a coherency spacing `s ≈ 2"`:

| Formation | Shape | Frontage × depth | What it is for |
|---|---|---|---|
| **Huddle** | near-square | `√n·(b+s)` × `√n·(b+s)` | today's blob; hides inside terrain, fits a tight zone |
| **Line** | wide, 1–2 ranks deep | `n·(b+s)` × `(b+s)` | maximum guns-to-bear, straddles two objectives, screens a corridor |
| **Column** | narrow, deep | `(b+s)·2` × `(n/2)·(b+s)` | threads gaps in terrain, minimal frontage, fast |
| **Screen** | very wide, 1 rank, spread to coherency | `n·(b+2s)` × `b` | board denial: blocks deep strike and charge lanes |
| **Wedge** | triangle, apex forward | `n·(b+s)·0.7` frontage | charge posture; concentrates the leading edge |

**The key design point: this invents no new rules.** Every consequence falls out of the
geometry the engine already measures. A line genuinely does reach further sideways, genuinely
does cover more of an objective, and genuinely is harder to hide wholly inside a ruin. We are
not adding "line formation gives +1 to hit"; we are making the footprint less of a lie.

### What it changes in the engine

Everything below is an existing function that switches from circle maths to
oriented-rectangle maths (separating-axis / closest-point-on-OBB):

| Function | Today | After |
|---|---|---|
| `gap(a,b)` | `dist − rA − rB` | closest distance between two oriented boxes |
| `gapToPoint` | `dist − r` | point-to-OBB distance |
| `canStandAt` | circle vs board/units/terrain | OBB overlap tests |
| `overlapsArea` / `whollyInArea` | circle vs polygon | OBB vs polygon |
| `hasLos` | centre-to-centre ray | ray from nearest facing edge |
| `hasCover` | area containment | unchanged in logic, new containment test |
| `levelOfControl` | `gapToPoint ≤ 3` | unchanged in logic, new distance |
| `render.js` | `arc()` | rotated `rect()` + a facing pip |

### Staged plan

> ## F1, F2 and F3 are DONE — 2026-08-06
>
> The plan below is kept as written, because the shape of what actually happened is
> only legible against it. Three things went differently.
>
> **F1 was split in two, and the success criterion changed.** As written, F1 was one
> step judged by "the soaks come out statistically indistinguishable". That is too weak
> to carry a 24-call-site refactor: a small systematic error in one of them hides
> comfortably under dice noise across 40 games. So **F1a** introduced the footprint
> primitives while keeping circle semantics *exactly* — provable, not plausible, via
> `tools/geom_golden.js`, which records 1,731 geometric answers on a fixed board with no
> RNG and came back byte-identical. **F1b** then changed the shape, and only the
> primitives, and the golden diff became the review artifact: `gap` moved ≤1.05",
> `modelPoints` ≤2.68", `levelOfControl` ≤4 OC, and containment predicates (`inZone`,
> `whollyInArea`, `hasLos`, `ocInArea`) did not move at all. On the archetype harness
> F1b came in at 74% melee against the 69% baseline, n=108 — 0.86 SE, indistinguishable,
> which is the criterion the plan actually asked for.
>
> **F4 did not need to come after F1.** It had already landed (see the note above), and
> the only thing F1b had to do was replace the sunflower spiral with a rank-and-file
> lattice — a spiral only makes sense in a disc, and a line of 20 models has to *sample*
> as a line or cover and control still see a blob.
>
> **The estimate was right about where the risk was, and wrong about what it was.** F1
> was indeed "a solid day of careful work" and all the risk did live there, but not in
> the geometry — that was straightforward. It was in two things the plan does not
> mention: a second source of truth (storing hw/hh alongside the radius they derive
> from, so `u.radius = 12` silently did nothing), and *performance*. Rotating units
> defeats the axis-aligned fast path, and `gap()` is the hottest function in the engine;
> `airun` went from ~2 minutes to over 10. Two guesses at the cause were both wrong
> before a benchmark showed the rotated path costing 17.6x the flat one, and that the
> cost was four method calls rather than the trigonometry. Inlining the separating-axis
> test — along a box's own axis its half-extent is just `hw`, so the whole thing reduces
> to the angle *between* the boxes — brought it to 1.15x. The full sweep is back to 461s
> against a 460s baseline.
>
> Covered by `tests/formrun.js` (29 assertions), which states F3's claims as tests:
> screening (a screen refuses 39 sample positions in a lane against a huddle's 29),
> threading (a column fits a lane a line cannot), and reach (a line is closer to a point
> at its side, further from one ahead, and rotating it 90° swaps that).

**F1 — footprint (the load-bearing change).** Add `w`, `h`, `facing` to units, derive them from
a `formation` field defaulting to `huddle` with the *same area as today's circle*. Rewrite the
six geometry functions. Success criterion: with every unit on `huddle`, the 40-game and 30-game
soaks produce results statistically indistinguishable from today. This is a pure refactor with
a behavioural no-op, which is exactly what makes it safe.

**F2 — the formations.** Add line / column / screen / wedge with the table above. A formation
change is a movement-phase action costing nothing but locking the unit's facing. Renderer draws
the box and a facing indicator.

**F3 — what formations unlock.** Screening becomes real because `canStandAt` already rejects
positions inside an enemy's engagement range — a wide screen denies a wide corridor with no new
code. Objective straddling becomes real for free. Terrain threading becomes real for free.

**F4 — optional, later.** Per-model *sampling*: represent the unit as `n` points laid out inside
the footprint, used only for cover ("every model qualifies") and coherency. Positions are derived,
never player-placed — 90% of per-model fidelity for 10% of the cost.

> **F4 has partly landed already, ahead of F1–F3** (2026-08-05). The verification pass found that
> 14.02 Level of Control totals the OC of the models *within* a terrain area while the engine
> awarded a unit's entire OC for any overlap — a systematic over-count feeding every primary and
> several secondaries. Fixing it needed models to count, so `Game.modelPoints` samples the
> footprint on a sunflower spiral and `ocInArea` counts what is inside. It works on the circle
> and will work unchanged on an oriented rectangle, so it is not throwaway work.
>
> **Cover and coherency followed the same day, and F4 is now essentially done.**
>
> - **13.08 cover** turns on *every* model qualifying. `hasCover` samples and requires all
>   positions to pass; the old single-ray test gave a whole unit cover for one model behind a
>   wall, which is a −1 to hit on every attack against it. `hasCoverFast` keeps the cheap form
>   for the AI's search, where the exact test would multiply the cost by the model count.
> - **03.03 coherency** is modelled and **never binds**: zero violations across all 1,524
>   compendium datasheets, because the radius grows as √models while the 9" limit is on the
>   diameter. `enforceCoherency` implements Regaining Coherency as a guard — F1 changes the
>   footprint, and this is what would catch a silent break.
>
> So the F4 line in the table above is understated. Sampling did not need F1, it needed about a
> hundred lines, and it removed three of the delta audit's approximations. **What is left for
> formations is genuinely about shape** — screening a corridor, straddling two objectives,
> threading terrain — and not about counting models. That is a cleaner argument for F1 than the
> one originally written here, and a smaller one.

### F1 scoping, measured 2026-08-05

Before starting, note the surface is **smaller than the table above suggests**. Counting actual
references to `.radius`:

| file | references |
|---|---|
| `js/engine.js` | 24 |
| `js/render.js` | 8 |
| `js/ai.js` | **0** |
| `js/ui.js` | **0** |

The AI and the UI never touch the footprint directly — they go through `gap`, `gapToPoint`,
`overlapsArea`, `canStandAt` and `modelPoints`. So F1 is a change to **two files and about 32
call sites**, not a project-wide rewrite, provided the accessor set stays the same shape.

Current line numbers for the functions the table names (they have moved since it was written):
`gap` 486, `gapToPoint` 487, `overlapsArea` 500, `whollyInArea` 509, `modelPoints` 550,
`hasLos` 618, `hasCover` 657, `hasCoverFast` 691, `canStandAt` 759, `levelOfControl` 1096,
and the radius is derived once at 209. Add `ingressLegal` 1857 and `infiltrateLegal` — both
new in 2026-08-05 and both measuring from the footprint edge, so both need the same treatment.

**Estimated effort:** F1 is a solid day of careful work and is where all the risk lives. F2–F3
are a few hours on top. F4 is another day.

### The honest counter-argument

The blob is not *wrong* for the parts of 40k that are about ranges between units. If the goal is
list-vs-list evaluation and mission scoring, F1 buys accuracy at the objective and in terrain,
but not a different game. If the goal is tactical play that feels like the tabletop, formations
are the single highest-leverage change available. Which goal we are chasing should decide
whether this is next or third.

---

## 3. Big next steps, ranked

Scored on impact (does it change what the app can *do*), effort, and risk.

### Tier 1 — the things that would change the project's character

**A. Formation footprints (F1–F3 above).**
Impact: high. Effort: 1–2 days. Risk: medium (core geometry).
The only change that makes the tactical layer real rather than approximate.

**B. ~~Per-player primary scoring~~ — DONE 2026-08-04.** All 25 cards transcribed, each player
scores their own mission from the ordered disposition pair, 74% of clauses implemented. What
remains is the **Objective Action system** (M8) for the other 26%: 11 two-sided cards define an
action that makes objectives *trapped* / *decoyed* / *triangulated* / *consecrated*, plus
operation markers. That is now a well-scoped, self-contained piece of work — the action text is
already transcribed for all 11.

*(original entry, for the record)*
**B. Per-player primary scoring (closes C8).**
Impact: high. Effort: medium, *if* the mission text can be made machine-readable.
The blocker is not code — dispositions, the 5×5 matrix and the detachment mapping are all
wired up and displayed. The blocker is that the 25 primary cards were only obtainable as
images. Options, in order of appeal:
1. Hand-transcribe the 25 cards into `data/missions/primaries.json`. Roughly a day of typing
   against the downloaded images; the scoring shapes repeat (hold-N, hold-more-than, kill-in-zone).
2. OCR them. Faster, needs verification anyway, and the scoring conditions must be *structured*
   not prose, so OCR only saves the typing.
3. Model the ~6 recurring scoring archetypes and map each of the 25 names onto one. Cheapest,
   ~80% right, honest if labelled as such.
   Then: `Game` grows `primary[player]`, scoring runs per player, and the setup screen stops
   saying "reported, not scored".

**C. ~~An AI opponent.~~ — FIRST CUT DONE 2026-08-05.** `js/ai.js`, a greedy scorer over
exactly the proposed valuation: objective control + expected damage dealt − expected damage
taken. No lookahead, no search. Analytic damage model (hit/wound/save/invuln/AP, Torrent,
Sustained, Lethal, Devastating, Twin-linked, Anti-X, Melta, FNP) rather than Monte Carlo,
because it is evaluated for every attacker/target pair every phase.

Measured, in `tests/airun.js` (30 games, seats alternated):

| | AI | random |
|---|---|---|
| wins | 29 | 1 |
| mean VP | 67.1 | 27.4 |
| objectives held at end, per game | 4.3 | 0.9 |

So it plays the mission. What it does **not** yet do: lookahead, cross-unit target priority
(two units will overkill one target), stratagems, or anything mission-specific — it plays
generic objective control, which is right for most of the 25 primary cards and wrong for the
ones asking for something particular. Mission-aware play is the obvious next increment.

**The open question is whether its rankings mean anything.** See §3D.

**D. Batch simulation / list evaluation.** — *harness built 2026-08-04; AI wired in 2026-08-05*
Impact: high for the stated purpose (personal research into list strength).
`tools/simulate.js` plays real tournament lists head to head and now defaults to `js/ai.js`
on both sides; `--policy random` keeps the old driver for engine sanity-checking. 503
undefeated/X-1 lists are cached in `data/meta/`, 99.8% of their units resolve to real
datasheets, and 95% of built armies land within 1700–2100 pts. Roughly 1 second per game with
the AI, against ~0.05s random.

**The win rates are no longer noise, but they are not yet validated either.** See §3D.

### 3D. Does the AI measure anything? — OPEN, and the honest answer is "unknown"

> **RE-MEASURED 2026-08-05, and two of the numbers below have changed.** The round-robin
> that produced them was never committed — it lived in a session scratchpad — so it is now
> `tools/archetype.js`, which takes `--compendium DIR` so a data build can be A/B'd against
> another with identical engine, lists and seeds.
>
> | 16 games/pair, seats swapped, 140-143 decided games | pre-§1 data | post-§1 data |
> |---|---|---|
> | melee share of cross-archetype games | 71% | **73%** |
> | whoever went first won | 55% | **54%** |
>
> **The melee skew is real and reproducible, and the core-abilities fix did not move it.**
> That is the expected result, not a disappointment: §3E shows the only ability the fix made
> *live* was Scouts, because nothing called the reserves code and nothing read `canInfiltrate`.
> The old 73% figure was sound.
>
> **The ~65% first-turn advantage does not survive a bigger sample.** It came from
> `tests/airun.js` mirror matches at 24 games a run, whose four readings were 54/78/67/61% —
> a spread that wide is the tell. Over 140 cross-archetype games it is **54-55%**, which is
> about what real tournament data shows. The practical warning still stands (a 12-game
> matchup measures the roll-off), but turn order is *not* a bigger effect than list
> difference here, and the paragraph below that says so is wrong.

Swapping random for the AI changes cross-archetype results enormously. Same two cached
tournament lists, same 12 seeds:

| | random policy | AI policy |
|---|---|---|
| T'au *Retaliation Cadre* vs World Eaters *Berzerker Warband* | 5–7 | **1–11** |
| Astra Militarum vs T'au (both shooting) | — | 2–8 |

The direction is plausible — fast melee into a gunline is a genuinely bad T'au matchup — but a
1–11 is extreme, and **there is no ground truth in the repo to check it against.** Every cached
list is undefeated or X-1, so the corpus has almost no variance in outcome to correlate with.
Until that is resolved, treat the output as a coarse ranking and nothing more.

A first hypothesis was tested and **disproved**: the idea that melee wins by shutting off
shooting (engaged units cannot shoot, 04.02) does not hold. Instrumenting 14 games:

```
shooting eligible          : 1193
shooting BLOCKED by engage : 0     (0.0% of would-be shooters)
charge rolls made          : 267 -> 181 reached something (68%)
units engaged at game end  : 23 / 185  (12%)
```

Shooting is never lost to engagement and only 12% of units are in combat when the game ends.
So the melee skew comes from somewhere else, and finding it is the next real question. Adding a
standoff term to the movement scorer (a ranged unit is penalised for standing where a melee
unit could plausibly charge it, on the same 2D6 odds curve) barely moved the result — 0–11 to
1–11 — which is itself evidence that positioning is not the lever.

#### Chased down: it was not the AI, it was the model counts

The melee reading was a symptom. Running a proper archetype round-robin instead of one pair —
three shooting lists and three melee lists, real cached rosters, 8 games each — showed melee at
only **61%** overall, not the 92% the single pair implied, and one outlier doing all the work:
**World Eaters went 39–1 against everything**, including 8–0 against *Orks* and *Custodes*,
which are melee armies themselves. An archetype effect cannot do that.

Inspecting the built armies found the cause. `tools/audit_rosters.js` compares the model count a
roster *declares* against the count actually built, and the first run said:

```
42/43 multi-model units built smaller than declared; 147 of 231 models missing (64%)
```

A 9-model Beast Snagga Boyz mob was arriving as 3 models; 5 Allarus Custodians as 2. **World
Eaters was the only army in the sample being built at full strength**, which is the whole of its
39–1. Worse, the shortfall was wildly non-uniform — 43% to 82% by faction — so every head-to-head
was one army at full strength against another at a third of it. None of it is visible from the
points total, which is read from the roster text rather than recomputed.

The root cause was in `js/roster.js`. Tournament exports print a squad as a header plus a flat
wargear list, with no model profile anywhere:

```
Beast Snagga Boyz (85 points)
  9x Choppa
  9x Slugga
  1x Nob's big choppa
```

`flush()` summed *profile* counts, got zero, and fell back to one model. Every model carries a
body weapon, so the largest wargear count is a sound lower bound; `js/compendium.js` then clamps
that up to the smallest legal squad size, which also pulls a single-model vehicle carrying
"2x Heavy bolter" back down to 1. Fixed in both roster dialects.

#### The importer is fixed, and the audit reads zero

Three separate bugs, each hiding the next:

1. **`js/roster.js` ignored wargear counts.** A squad printed as a header plus a flat wargear
   list has no model profile, so `flush()` summed profiles, got zero, and fell back to one model.
2. **Model profiles were never recognised in the nested dialect.** New Recruit's long export
   reuses the same `•` glyph at every level, so only indentation separates a model profile from
   that model's wargear — and the parser trimmed the indentation away before matching. A variant
   with no indentation at all needs a second rule: a profile is followed by a *bulleted* line,
   wargear by *bare* continuation lines.
3. **`js/compendium.js` gave every profile one model.** Even with the count correct,
   `profileMix` was built as one model per profile, and the engine derives its 05.03 allocation
   groups from `profileMix` — so a 10-model Infernus Squad with two profiles reached the board
   as 2 models. `spreadModels()` now distributes the real size, taking the roster's own per-profile
   counts where it states them and falling back to "leaders get one each, the bulk profile gets
   the rest".

```
0/1403 multi-model units built smaller than declared; 0 of 9190 models missing (0%)
coverage: 1403 of 2112 non-vehicle units audited across 179 lists
```

#### ...and the melee question is still open

| melee share of cross-archetype games | |
|---|---|
| before any fix | 61% |
| importer half-fixed | 50% |
| **importer fully fixed** | **73%** |

**The 50% was a coincidence of a half-corrected dataset, not a result.** It is recorded here
because it was briefly written up as one, and because it is a good example of why a number from
a pipeline with a known defect should not be trusted even when it looks like the answer you
wanted.

With the data right, the standings are not a simple archetype split — Necrons, a shooting army,
beats T'au 8–0 and Astra Militarum 8–0 and draws World Eaters 4–4. What is true is that the two
pure gunlines (T'au, Astra Militarum) lose badly to everything fast. The most plausible
explanation is the one §2 already argues: this engine has **no screening and no reactive fire**,
so a melee army crosses the board and arrives intact. A blob cannot deny a corridor and there is
no Overwatch. That points back at formations (F1–F3), and it should be tested by building them
rather than asserted here.

#### What the mirror match does establish

The one validation available without external ground truth is an army playing *itself*: if that
is not near even, every win rate the simulator reports inherits the bias. Added to
`tests/airun.js`, 24 games a run:

| across four runs | | |
|---|---|---|
| AI vs random | 30–0, 28–2, 28–2, 29–1 | stable, ~97% |
| mirror, P0 vs P1 | 13–11, 11–12, 8–16, 12–11 | centred on even |
| mean VP, P0 vs P1 | within 1–5% | no seat bias |
| **whoever went first won** | **54%, 78%, 67%, 61%** | **mean ~65%** |

So the harness is fair between seats, and going first is worth about the same from either seat.
Both players provably take the same number of turns — that is now asserted, and writing the
assertion found a bug in the test itself: hooking `startTurn` after `AI.deployAll()` misses the
first player's opening turn, because completing deployment calls `beginBattle()`.

**The ~65% first-turn advantage is the finding worth acting on.** Real 40k tournament data puts
it nearer 55%. Some of the gap is presumably real — this engine has no reactive play at all, no
Overwatch and no counter-stratagems, so the first player takes objectives and then shoots the
second player off them with no recourse. Whatever the cause, it is large enough that turn order
is a bigger effect than most list differences, which has a practical consequence:

> **A 12-game matchup measures the roll-off, not the lists.** `tools/simulate.js` now prints the
> first-turn split alongside the win rate so a lopsided result can be recognised for what it is.
> Use a few hundred games before believing a gap of less than about 15 points.

### 3E. The data fix is necessary but not sufficient — nothing PLAYS two of the three

Having the ability on the datasheet and having the game act on it are different claims, and
`tools/reserve_census.js` asks the second one: it builds 40 cached tournament armies and puts
`Game.canDeepStrike` / `scoutDistance` / `canInfiltrate` to the engine directly.

| on the board, 460 units across 40 armies | before §1 | after §1 | does a simulated game act on it? |
|---|---|---|---|
| can Scout | 1 (0.2%) | **50 (10.9%)** | **yes** — `resolveScoutMoves()` runs in `beginBattle()` |
| can Deep Strike | 21 (4.6%) | **121 (26.3%)** | **no** |
| can Infiltrate | 4 (0.9%) | **37 (8.0%)** | **no** |

Two dead ends, both confirmed by grep across `js/`:

1. **Nothing ever puts a unit in reserve.** `Game.setReserve` is called from `tests/reserverun.js`
   and nowhere else — not `js/ai.js`, not `js/ui.js`. The whole 20.01–20.03 strategic reserves
   implementation (reserve cap, round-2 arrival, ingress, the round-3 enemy-zone restriction,
   20.04's "more than 9\" from any enemy") is correct, tested, and unreachable in play. 121 units
   *could* Deep Strike; none do.
2. **`canInfiltrate` has no consumer at all.** It is defined at `js/engine.js:1773` and read
   nowhere. `deployUnit` gates on `inZone` alone, so Infiltrators does not widen a deployment zone.
   37 units have an ability that does literally nothing.

So the §1 fix bought a real change to *Scouts* — from one unit in forty armies to fifty, applied
automatically before every battle — and banked the other two for whenever something uses them.

#### Both are now wired up — DONE 2026-08-05

- **`Game.infiltrateLegal`** implements 24.20: set up anywhere more than **8"** (not 9" — that
  is the 11th-edition distance, the same `RESERVE_SAFE` 24.09 and 24.32 use) from the enemy
  deployment zone *and* every enemy unit. `deployUnit` takes that path only when
  `canInfiltrate` is true, so ordinary deployment is untouched and cannot be loosened.
- **`AI.chooseReserves`** holds DEEP STRIKE units back before deployment, up to
  `RESERVE_SHARE` (a third of the army — a guess, see below) and inside the 20.01 half-army
  cap, shortest reach first. **Only** Deep Strike units: without it a unit arrives within 6"
  of a battlefield edge (20.04), which is further from the fight than where it would have
  deployed, so reserving it is a straight loss.
- **`AI.takeReserves`** ingresses them in the Movement phase from round 2, scoring arrival
  spots for objectives and proximity to a target, with a grid-scan fallback because
  `cullReserves` destroys anything still in reserve at the end of round 3.
- **`AI.deployOne`** considers infiltrate positions on the same scale as in-zone ones and
  takes them only if they score higher, so this cannot make deployment worse.

Measured over 10 games of a real T'au list against a real World Eaters list: ~450 pts per
player reserved, 66 ingresses, **0 culled**, 47 units deployed outside their zone by
Infiltrators. `tests/ingressrun.js` guards all of it.

> **`RESERVE_SHARE = 0.33` is invented and flagged as such.** 20.01 permits half. Committing
> more concedes the round-2 objectives, since primary scoring starts before reserves can
> arrive; committing less wastes the ability. It is a starting point to be measured with
> `tools/archetype.js`, not a result.

#### And it did NOT rescue the gunlines — which is the useful part

Re-running the same round-robin with reserves and infiltrate live:

| 16 games/pair, same lists, same data | reserves inert | reserves live |
|---|---|---|
| melee share of cross-archetype games | 73% | **69%** |
| decided games | 143 | 142 |

**Read that as "no change".** At n≈142 the standard error on a proportion near 0.7 is about
3.8 points, so a 4-point move is one standard error. Nothing here says reserves helped.

The experiment was a fair test — the gunlines really can Deep Strike:

| list | units | Deep Strike | Infiltrators | Scouts | reserved |
|---|---|---|---|---|---|
| T'au Empire | 14 | 6 | 5 | 4 | **600 pts** |
| Astra Militarum | 14 | 1 | 2 | 0 | 150 pts |
| Necrons | 13 | 2 | 0 | 0 | 245 pts |
| World Eaters | 13 | 2 | 2 | 4 | 300 pts |
| Orks | 12 | 1 | 0 | 0 | 175 pts |
| Adeptus Custodes | 13 | 3 | 0 | 3 | **605 pts** |

T'au reserves more than anyone and still loses 3–1–12 to World Eaters. And the two biggest
per-pair swings are both *against Adeptus Custodes* (Necrons 8–1–7 → 13–0–3, Astra Militarum
8–0–8 → 11–1–4) — the army that reserves 605 pts. The most plausible reading is not that the
gunlines learned to Deep Strike; it is that **Custodes hurt itself by holding a third of its
army off the board while primary scoring runs**, which is `RESERVE_SHARE` doing real damage
and is worth a sweep before anyone trusts it.

#### The RESERVE_SHARE sweep — underpowered, and left alone because of it

`node tools/archetype.js -n 12 --reserve X`, four values, ~107 decided games each:

| reserveShare | melee share | 95% CI | vs the 0.33 default |
|---|---|---|---|
| 0.00 (control, reserves off) | 71.3% | [62.8, 79.8] | −4.6 pt, z = −0.77 |
| 0.20 | **64.5%** | [55.4, 73.6] | −11.4 pt, z = −1.85 |
| **0.33 (current)** | 75.9% | [67.9, 84.0] | — |
| 0.50 (the 20.01 maximum) | 77.1% | [69.1, 85.2] | +1.2 pt, z = +0.21 |

**Not one of these differences is significant, so the constant was left at 0.33.** Every
interval overlaps every other. The most interesting cell — 0.20 coming in 11 points below the
default — reaches only z = −1.85 (p ≈ 0.06), and acting on that would be exactly the mistake
§3D already records once: the "50/50 melee split" that was written up as a result and turned
out to be a coincidence of a half-corrected dataset.

What the sweep is good for is sizing the next one. To resolve a 6-point difference at 95%
confidence needs about **450 decided games per arm** — roughly `-n 50`, four times this run.
That is a couple of hours of wall-clock, and worth doing before anyone tunes this number.

The weak pattern, recorded so a bigger run can confirm or kill it: reserving *a little* (0.20)
looks better for the shooting armies than reserving none, and reserving *a lot* (0.50) looks
worse than either. 0.50 also has the run's odd first-turn figures (60% cross-archetype, 72%
within), which is what a high-variance, half-the-army-off-the-board configuration would look
like.

#### 3G. MEASURED PROPERLY, 2026-08-06 — there is no archetype effect

`tools/rank_lists.js` replaces `archetype.js`: a stratified sample of the corpus, every pairing
played, a Bradley-Terry fit with bootstrap intervals, and the archetype split reported as a
*derived* statistic beside its control. **14 lists, 91 pairings, 546 games.**

| | |
|---|---|
| melee share of cross-archetype games | **54.7%**, 95% CI **[48.9, 60.4]** — on the INVENTED boards; 58.4% [52.1, 64.7] on the published cards, see the 2026-09-10 addendum |
| lopsidedness, cross-archetype | 63.1% over 49 pairings |
| lopsidedness, within-archetype (the control) | **65.7%** over 42 pairings |

**The interval includes 50%, so no archetype effect is demonstrated.** And the control is
*higher* than the treatment: two lists of the same archetype differ as much as two of different
archetypes. "Melee wins 73%" is dead — it was one list per faction, and the six it happened to
pick.

What is real is the spread between lists, which is enormous:

```
  1  17.586  [7.60, 48.73]  melee     Chaos Daemons        (Player A)
  2   7.325  [4.20, 18.95]  melee     Emperor's Children   (Player B)
  3   5.987  [3.48, 12.46]  shooting  Chaos Space Marines  (Player C)
 ...
 13   0.133  [0.06, 0.22]   shooting  Aeldari              (Player L)
 14   0.127  [0.07, 0.19]   melee     Genestealer Cult     (Player M)
```

(The corpus keys each list by the real person who played it. Role labels are used wherever a
run is quoted in this repo; `tools/rank_lists.js --anon` prints them that way.)

A factor of ~138 between best and worst, with non-overlapping intervals at the extremes — and
**both archetypes at both ends**. Archetype does not order the list; the list does.

**Two cautions on the ranking itself.**

1. **It is unvalidated.** It does not track tournament record — Dark Angels went 7-0-0 and ranks
   7th, Chaos Daemons went 5-0-0 and ranks 1st. That is not evidence the ranking is wrong,
   because every cached list is undefeated or X-1 and so the records barely discriminate. It is
   the §3D ground-truth problem, still open: the corpus has almost no outcome variance to
   correlate against.
2. **The middle of the table is noise.** Ranks 5-11 have overlapping intervals. Read the top
   three and the bottom two; do not read rank 7 against rank 8.

**A run was thrown away to get here.** The first ranking included a list that built to *zero
units* — `report.missing.length` is 0 for an empty army, because there were no units to fail to
match — so it lost all 84 of its games and handed six free wins to everything above it. About
5.8% of the corpus (29/503) parses to zero units, which matches the documented 474/503 and is
not a regression. The tool now rejects on unit count and points and prints what it rejected.
Third time this project has been bitten by a silent build failure reading as a result.

#### 3F. Formations did not move it either — and the metric is the problem

F3, measured with formations live and the AI using them (`tools/archetype.js -n 12`):

| | melee share | n |
|---|---|---|
| circle footprint, reserves live | 69% | 142 |
| oriented rectangle, huddle only (F1b) | 74% | 108 |
| **formations live, AI forms up (F3)** | **74%** | 108 |

Formations changed the melee share by **nothing at all** — F1b and F3 are the same number.
That is now three hypotheses tested and three disconfirmed: core abilities (§1), Deep Strike
and reserves (§3E), and screening (here). Each was the leading candidate when it was tested.

**When three good hypotheses in a row fail to move a number, suspect the number.** It does not
survive the obvious check. If "melee beats shooting" were the effect, matchups *within* an
archetype should be roughly even. They are not — they are worse:

| | mean \|margin\| over pairs, 50% = even |
|---|---|
| cross-archetype (shooting vs melee) | 70.4% |
| **within-archetype** (shooting vs shooting, melee vs melee) | **77.8%** |

Every within-archetype pair lands between 67% and 100%. Two shooting armies playing each other
are *more* lopsided than a shooting army playing a melee one. And the cross-archetype cells are
not consistent either: T'au beats Adeptus Custodes 11–1 while losing to World Eaters 2–10, which
no archetype effect can produce.

**So the archetype label explains nothing.** What the harness measures is that these six
particular lists have a strong, largely transitive strength ordering, and "melee 73%" is an
artifact of which six were picked — one cached list per faction, chosen as `corpus.find(...)`,
i.e. whichever happened to be first. §3D has been reading a list-selection effect as an
archetype effect since it was written, and every subsequent number inherited it.

None of the work it motivated is wasted: reserves, Infiltrators and formations are all real
rules the engine was missing, and F1's footprint is a better abstraction on its own merits. But
they were justified by a measurement that could not have shown what it was asked to show.

**What to do instead**, before any further balance work:

1. **Many lists per archetype, not one.** The corpus holds ~25 per faction. Sample 5–10 a side
   and report the *distribution*; a single pair measures the pair.
2. **Report within-archetype as the control it is.** `tools/archetype.js` already prints it —
   it was there in every run above, and it contradicted the headline the whole time. A control
   that is never compared against the treatment is decoration.
3. **Rank lists, not archetypes.** The transitive ordering is the signal here, and it is the
   thing the project actually wants: *is my list any good?*

**So Deep Strike is not the missing mechanism.** It was the leading alternative to the
screening explanation, it is now live and properly exercised, and the skew did not move. That
is a genuine (if negative) result and it strengthens the case for formations F1–F3: the
remaining hypothesis in §2 — no screening, no reactive fire, so a melee army crosses the board
intact — is now the one left standing rather than merely the one preferred.

### Tier 2 — substantial, well-understood

**~~E. Close the remaining rules items.~~ — DONE 2026-08-05.** C6 charge ordering, then M1
shooting types, M3 pile-in/consolidate, M5 overrun, M6 melee multi-targeting,
M7 reserves/ingress/scout/plunging fire, and 12.04 alternating activation. The prediction that
M3/M5 would be "much easier after formations" **did not hold** — both were done without
formations, because `moveToward` on the blob centre plus derived model points was enough.
See `docs/ENGINE_DELTA_11E.md` for the per-item reasoning and
`tests/{shootrun,fightrun,reserverun,meleerun}.js` for the coverage.

**F. Wargear that costs points and changes the datasheet.**
Today the option tree filters *which weapons* a unit carries, correctly, but paid wargear does
not add its points and BattleScribe `modifiers` are ignored. Implementing the modifier
interpreter is the difference between "roughly the right list" and "the list New Recruit would
export". Effort: medium-high. Risk: medium — modifiers are a small conditional language.

**G. Army validation.** Does this list obey the rules? Points limit, one Warlord, Epic Hero
uniqueness, Battleline minimums, detachment restrictions, enhancement limits. The data to do it
is mostly present (constraints are extracted). Effort: medium. Risk: low.

### Tier 3 — valuable, not urgent

**H. Real terrain layouts.** 25 of 45 are unpublished upstream. Could be reconstructed by hand
from the 20 we have plus the layout images. Tedious, high fidelity payoff for mission play.

**~~I. Deployment as part of the layout (C9).~~ — DONE 2026-08-05** for published layouts:
a layout carries its own `dispositions` and `zones(w,h)`, and the builder offers only the
layouts legal for the two chosen Force Dispositions. Invented layouts still use the
independent deployment maps.

**J. Replay and analysis.** The engine already serialises. A turn-by-turn replay with a VP graph
would make batch results interpretable rather than just a number.

**K. New Recruit round-trip.** Import works well. *Export* to a New Recruit / BattleScribe roster
would close the loop for real-world use.

**L. Mobile/touch layout.** The board is canvas and the UI is CSS grid; it is not far off.

### Explicitly not worth doing

- **A rules-text search UI.** The rules are extracted and readable; a search box over 129
  sections is a day of work for something a PDF reader already does.
- **Multiplayer / networking.** Hotseat plus batch simulation covers the stated use.
- **Model-accurate rendering.** The abstraction level is deliberate.
  *Amended 2027-01-01.* This line used to read "3D or model-accurate rendering". A 3D **view**
  was added to the battle screen on that date (`js/view3d.js`), so the first half no longer holds
  and is struck rather than left standing beside code that contradicts it. The second half does
  hold: the view draws the abstraction as it is — one oriented footprint per unit, the engine's
  derived model positions, the engine's heights — and feeds nothing back to the rules. It also
  brought the repo's first third-party code (three.js, vendored, loaded on demand), which is a
  cost against "no dependency, no build step" and is recorded here as one.

---

## 4. Recommended sequence

The argument for this order is that each step makes the next one cheaper or more meaningful.

```
1. ~~Primary scoring (B)~~  — DONE, with Objective Actions (M8)
2. ~~Batch evaluation (D)~~ — DONE; tools/simulate.js runs real tournament lists
3. ~~AI opponent (C)~~      — FIRST CUT DONE; beats random 29-1
4. ~~The importer~~         — DONE; tools/audit_rosters.js reads zero over 179 lists
5. ~~Rules cleanup (E)~~    — DONE; the ledger has no open items. Taken BEFORE
                                 formations, at the user's explicit direction:
                                 "stop simulating just get the game right"
6. ~~Core abilities data~~  — DONE 2026-08-05, and it WAS code. Not the PDFs:
                                 BSData had them all along as rule infoLinks.
                                 398 -> 1,114 datasheets. See §1.
                                 RE-MEASURE the balance numbers below; they
                                 were taken on a board where almost nothing
                                 could Deep Strike, Scout or Infiltrate.
7. ~~AI reserves + Infiltrators~~ DONE 2026-08-05. See §3E. 24.20 infiltrate
                                 deployment, AI reserve selection and ingress.
                                 tests/ingressrun.js, 23 assertions.
8. ~~Formations F1~~        — DONE 2026-08-06, split into F1a (accessor layer,
                                 provably a no-op) and F1b (oriented rectangle).
9. ~~Formations F2-F3~~     — DONE 2026-08-06. Screening IS real and tested
                                 (tests/formrun.js) — and it did NOT move the
                                 melee skew either. That is the third failed
                                 hypothesis, and it is what exposed the metric.
10. ~~Sample the corpus properly~~ DONE 2026-08-06. It looked settled and was not:
                                 read the 09-10, 09-11 and 09-18 addenda, which
                                 overturn this entry twice. The original note follows.
                                 there is NO archetype effect. 14 lists, 546 games,
                                 melee 54.7% with a 95% interval of [48.9, 60.4],
                                 which includes 50%. The within-archetype control is
                                 MORE lopsided than the cross-archetype figure. What
                                 is real is a ~138x spread between individual lists,
                                 with both archetypes at both ends. (~138x is a
                                 selection statistic; see the 09-18 addendum.) tools/rank_lists.js
                                 reports it as a Bradley-Terry ranking with CIs.
                                 The original note follows, for the record. See
                                 3F. archetype.js takes ONE list per faction, so
                                 "melee 73%" measures list selection, not
                                 archetype. Sample 5-10 a side from the ~25 per
                                 faction already cached, report a distribution,
                                 compare against the within-archetype control
                                 that has been printed and ignored all along.
11. ~~Human recording -> demos~~ DONE 2026-08-08. Every battle is recorded and
                                 replayed into data/demos.jsonl for behavioural
                                 cloning. Doubles as the strongest conformance test
                                 in the project, because it measures what fraction
                                 of a HUMAN's decisions the action space can express.
                                 (2026-08-09: the four recordings turned out to be
                                 AI self-play, so nothing human has been measured
                                 yet — see item 12.)
12. ~~Close the replay desync~~ DONE 2026-08-09. Desync 10 -> 0, UNEXPECTED
                                 unmatched 16 -> 0, projection error 0.15" -> 0.00".
                                 Three causes, none of them the seed or the armies,
                                 and the hypothesis above held in substance but not
                                 in mechanism: none of the 16 was an action-space
                                 gap, but only 10 were downstream of the desync —
                                 the other 6 were a second replay bug the desync
                                 count could not see. Also: the four recordings
                                 turn out to be AI SELF-PLAY, not human games.
                                 The full account is under "The replay desync"
                                 below; tests/recrun.js holds the claims.
13. ~~Record a human corpus~~ DONE 2026-09-10. Two hotseat games exist, both replay
                                 with desync 0, and the move projection error on the HUMAN
                                 rows is mean 1.19" / median 0.85" / p90 2.69". Getting there
                                 found that every node tool was replaying on the wrong board —
                                 see the 2026-09-10 addendum. The original note follows.
                                 STILL NEXT, and it is not a coding task. The recorder is
                                 proven (desync 0, final state identical) and now
                                 labels who played, so the only missing ingredient
                                 is games. `python serve.py`, play hotseat, and each
                                 battle saves itself to data/recordings/ tagged
                                 ['human','human']. Then `node tools/build_demos.js
                                 --report` and read the MOVE PROJECTION ERROR: on
                                 self-play it is 0.00" by construction, because the
                                 AI only ever moves to a candidate. A human does
                                 not, so the first human game is the first real
                                 measurement of whether the action space can express
                                 human play — the question item 11 was named for and
                                 has never actually asked. If that error is large,
                                 widen AI.candidates() BEFORE spending GPU time.
14. Behavioural cloning     — then, and only then, the thing the recording was for.
                                 The user has an RTX Ada available for it. Filter
                                 demos.jsonl on `driver` first: training on the
                                 self-play rows clones the opponent, not the player.
15. ~~Terrain height~~      — DONE 2026-09-09, merged. Walls and firing decks, 13.06 climbing
                                 charged in both directions, 03.04 engagement's vertical term,
                                 A.13 objectives', and 22.05's main plunging-fire clause, which
                                 had never been implementable. Reachable from ui.js, ai.js AND
                                 env.js. What is NOT done: 03.03 coherency's vertical term is a
                                 no-op while z is per-unit, and 06.01 true line of sight needs
                                 model heights that no datasheet publishes. Both wait on
                                 per-model placement. The original note follows.
                                 the largest genuinely open engine item, and now the only
                                 one left in 13.06 as well: 22.05's second clause, 03.04's
                                 vertical component, the climb rules, the 2" clause that
                                 lets any model step over a low wall, and ending a move on
                                 an upper surface. The 2026-09-01 movement audit closed
                                 everything in 13.06 that does NOT need height.
16. Validation (G) + wargear points (F)
```

**Note the reordering.** This document long argued for formations before rules cleanup. The user
overrode that on 2026-08-05 — *"stop simulating just get the game right as close as possible, we
will setup the simulation after"* — and the override was correct: rules fidelity is a
prerequisite for believing any measurement, and two of the rules items (M3, M5) turned out not to
need formations at all. **Get the game right first, then measure it.**

### The replay desync — closed 2026-08-09 (item 12)

The diagnostic that unlocked it was embarrassingly cheap: `build_demos.js` had been
accumulating refusals into a `desyncBy` map since the day it was written and **never
printing it**. Printed — with the recording, action index, unit and the engine's own
error per refusal — all ten were one recording, all positional ("overlapping a friendly
unit", "too far — 11.9\" of 9\""), all in the Movement phases of rounds 3–5. Ten
independent failures do not look like that; one upstream position error compounding for
three rounds does.

**First finding: the corpus is not human.** Every transcript regenerates
byte-identically from `AI.deployAll` + `AI.playGame` with its stored seed and config,
so the four recordings item 11 describes as human games are **AI self-play**, made by
an uncommitted scratch script. Item 11's headline claim — "what fraction of a *human's*
decisions can the action space express" — has therefore never been measured; what was
measured is the round-trip fidelity of recording the scripted AI, which is the right
prerequisite and a weaker claim. The script is committed now
(`tools/record_selfplay.js`, `--regen` rebuilds the corpus in place), because a
recording-format change is worthless to a corpus that cannot be regenerated.

**Cause 1 — an engine call the recorder never saw (all 10 refusals).** record.js wraps
the Game methods a driver calls, and `js/ai.js:549` calls `overrunPileIn()` — the extra
pile-in a 12.06 overrun fight grants, a real move of up to 3" — on the engine
*directly*. One successful overrun in 759 actions, never on tape: on replay the unit
stayed put, and rounds 3–5 inherited the error. One unrecorded 3" move was the entire
1.3%. Recorded as its own action kind now.

**Cause 2 — the same shape, 0.1" at a time.** ai.js also re-runs `pileInStep` on every
`takeFight` iteration, which moves any unit that became engaged *mid*-phase (dragged in
by an enemy's overrun) — outside every wrapped call, so also off the tape. This one was
caught not by the desync count (the replay refused nothing) but by asserting that the
replayed game's **final state — positions included — equals the recorded game's**. A
desync of zero is necessary, not sufficient; the fingerprint is the real claim, and it
is the one `tests/recrun.js` asserts. `pileIn` and `consolidate` are wrapped now; the
recorder's depth guard keeps the engine-internal invocations (inside `nextPhase` /
`markFought`) off the tape, so only driver-initiated ones are recorded.

**Cause 3 — driver-owned state the engine reads (the 6 unmatched shoots).** `u.shot`
was written by every driver — ai.js, ui.js and env.js each set it after calling
`resolveAttacks` — and read by the engine (10.02's once-per-turn, 13.09's two-turn
Hidden memory). The replay is a fourth driver, and it forgot: on replay nothing ever
counted as having shot, `shotLastTurn` never latched, and six recorded shots at 16–19"
came back "not offered" because the target still read as Hidden behind its dense area —
in the real game it had shot the turn before and lost the protection. The engine sets
the flag itself now. State the engine reads, the engine writes.

**What the numbers now say.** 761 actions, 642 matched (84.4%), **desync 0, unexpected
unmatched 0**, and the move projection error is 0.00" at every quantile — the old 7.26"
max was drift wearing a projection-error costume. The hypothesis item 12 carried — that
the 16 unexpected-unmatched were downstream of the desync rather than an action-space
gap — **held in substance and failed in mechanism**: none of the 16 was a gap, but only
10 were the desync. The other 6 were a second replay-fidelity bug the desync count was
structurally unable to see, because `resolveAttacks` returns a report rather than a
refusal. That is the same lesson §3F taught: the number being watched was not measuring
the thing being reasoned about.

**What this does not establish** is anything about human play. The 84.4% match rate is
the scripted AI replayed against its own candidate generator, and the 119 expected
unmatched are the kinds the env deliberately does not model (deployment, markFought,
rollCharge, and now the forced overrun/pile-in moves). No human corpus exists yet; when
one is recorded, it will at least be recorded by a recorder that is proven to reproduce
the game it watched.

**Postscript, same day: a transcript now records who drove each seat.** Finding out the
corpus was synthetic took an experiment, because the files did not say. That is a fine
thing to discover once and an unacceptable thing to leave in place, since a human game
saves into the *same* `data/recordings/` directory as a synthetic one and
`build_demos.js` globs the directory — so the first real game played would have merged
into the self-play corpus with nothing to separate them afterwards, and a cloned agent
would have been part-cloning the AI it is meant to beat. `js/record.js` takes
`drivers` from whoever starts it (`['human','human']` from the hotseat app,
`['ai','ai']` from `record_selfplay.js`), defaulting to `['unknown','unknown']` because
an unlabelled tape should be loud rather than plausible; every row of `demos.jsonl`
carries its seat's driver; the report prints the mix and warns on a mixed one. The four
synthetic recordings were regenerated to carry it — same actions, same VP, so the
label is all that moved.

This is the fourth time this project has been bitten by a data artifact that did not
record where it came from (the scratch round-robin in §3D, the uncommitted recording
script above, the two silent build failures in §3G). The pattern is worth naming: **an
artifact that cannot say how it was made will eventually be assumed to have been made
the way you wanted.**

**Everything that was blocking is now unblocked, and the bottleneck has moved — twice.** The
corpus, the batch harness, the missions, an opponent that plays them and an importer that builds
armies at their true size all exist and are tested; `tools/audit_rosters.js` reads zero across
179 lists. The simulator says melee wins 73% of cross-archetype games, and the most plausible
cause looked like the one §2 argued from the start: **no screening and no reactive fire**, so a
melee army crosses the board intact.

> **That reading did not survive being tested.** Formations were built (F1–F3, 2026-08-06),
> screening is real and covered by `tests/formrun.js`, and the melee share did not move — 74%
> with formations against 74% without. It was the third hypothesis to fail, and the failures
> are what exposed the metric: the skew is an artifact of sampling one list per faction. See
> §3F. The paragraphs below are kept as the record of an argument that turned out to rest on a
> measurement that could not support it.

The original argument for putting formations first — that the AI needs a board where position
means something — still stands, and §3D contains a hint that it may be the explanation for the
melee skew. But it should be settled by measurement rather than by rewriting the geometry on a
hunch, because F1 is a day of work and all the risk in the project lives there.

---

## 4b. DONE — terrain layouts (2026-08-04 to 2026-09-02)

**State: 20 of 20 transcribed, audited and playable.** `tools/pair_layout.py`
drafts a half-board file from a card by pairing every piece with its 180-degree
partner and averaging the two independent measurements, and types each objective
off the ICON'S OWN COLOUR (the legend colours them; position is not reliable —
a no-man's-land plate in a red corner samples as `home`). Each draft was then
corrected against the printed labels and audited by a second pass over the image.

The audit is what earned its keep: two cards carried INVENTED GEOMETRY (two
baseplates transcribed as one stepped polygon, filling in real board between
them; a continuous column split in two with a slanted edge invented to close the
gap), one ruin drawn as a hollow rectangle was transcribed as a solid slab, and a
label chip's edge was read as a piece's edge — the trap this document already
records, which one transcriber's third pass used to "correct" a right value into
a wrong one.

Four cards deliberately carry no `zone:` lines: they draw Crucible of Battle,
whose zones are true diagonal halves, and the bounding box of a diagonal half is
nearly the whole board, so two boxes would overlap over most of the table and be
worse than falling back to the named deployment map.

The original state note follows.

**State (2026-08-05): 1 of 20 transcribed and now correct; the measuring tool
exists; the pipeline reaches the board.** 19 cards still to transcribe.

### What changed on 2026-08-05

**`tools/trace_layout.py` — the measuring tool that §4b said had not been built.**
Colour segmentation rather than seeded outline tracing, because the fills separate
cleanly once you stop using RGB distance. Two pairs are closer than they look and
will silently merge: the red deployment zone is within 67 of the obstacle orange,
and the blue zone within 28 of the wall green. Walls and obstacles are therefore
matched by channel *ordering* (green has G>B, blue has B>G), never by distance.
Plates are matched on fill alone — never on the black outline, because the sector
grid lines are that same black and bridge every plate on the board into one blob.

**The calibration was wrong and is now fixed.** The frame is the *centre line* of
the printed border, not its outer edge: 25.409 px/in across and 25.375 down, two
independently measured axes agreeing to **0.13%**. The old outer-edge reading gave
25.64/25.55 — 0.34% — and made every measurement ~0.11" long. A piece's edge is
the OUTER edge of its black outline, which is where the leader-line dots sit, so
the colour mask (which stops at the outline's inner edge) is grown back out into
its own outline. Checked: home plate left 5.04" and top 4.99" against printed
`5 <-` and `5 ^`.

**The symmetry check is free and is the real verifier.** The cards are 180-degree
symmetric, so every piece gets measured twice, independently. The tool reports the
residual per piece and names the ones it got wrong rather than averaging them away.
On the transcribed card the two halves agree to a mean of **0.58"**.

**`take-and-hold-vs-purge-the-foe-2.layout` re-done from those measurements.** The
two centre objectives — the known defect — are now `platepoly:` with their real
45-degree cut corners, at (18.2,23.1)…(19.4,25.4) and its mirror, not the small
rectangle at (16.2,14.2)-(22.3,19.4) the first pass invented. Every printed label
on the card is recorded in the file as the check its measurement had to reproduce.

**layouts.json was orphaned and is now wired in.** Nothing loaded it, and it could
not have been loaded: it is written in card coordinates (44x60 portrait, top-left
origin) while the engine wants 60x44 landscape, centre origin. `to_engine()` in
build_layouts.py does the conversion — the map is `(x,y) -> (y, 44-x)`, whose
determinant is +1, so the layout is *rotated*, not reflected. A reflected board is
a different board and reflecting one silently would be exactly the invented data
this project tries not to ship. `js/layouts.js` appends the published cards to
`TERRAIN_LAYOUTS` (fetch when served, degrading to the built-ins over `file://`).

**C9 is closed for published layouts.** The card draws its own deployment zones, so
a layout that states them now overrides the separately chosen deployment map.

**`tests/layoutrun.js`** — 21 assertions: the conversion lands on the board, six
typed objectives, 180-degree symmetry holds in *engine* coordinates (worst 0.00"),
the card's zones beat the chosen map, and a full game deploys and plays out on it.

### Still to do here

- **19 cards.** The tool measures them all without crashing and the frame
  calibration is consistent across every one (25.34–25.42 px/in), but the symmetry
  residual runs 0.6–3.3" — so each still needs the flagged pieces corrected by
  hand against the printed labels. It proposes; it does not transcribe.
- Objective icon detection finds 2–6 of the 6 per card; the misses have to be
  named by eye.
- Deployment zones are captured as bounding boxes. The real boundary is a shallow
  S-curve through the centre, approximated here as the straight quadrant split.
- Walls still render as filled slabs rather than thin L-shapes.

### The original note, for the record

**State: 1 of 20 transcribed, and that one is wrong in a known way.**

`data/missions/layouts/with-measurements/` holds **20 fully-dimensioned layout cards** —
downloaded 2026-08-03 and unused until now. Each gives the board size, the deployment map by
name, six typed objectives, baseplates with inch measurements, ruin walls, obstacles and both
deployment zones. The engine's own 8 layouts are still my inventions.

Built so far:
- `tools/build_layouts.py` — parses `layouts/*.layout`, validates (6 objectives, 2 homes,
  nothing off-board, rotational-symmetry error), writes `data/missions/layouts.json`.
- Format: `plate:/wall:/obstacle: x1 N y1 N x2 N y2 N [rot N]`, plus
  `platepoly:/wallpoly:/obstaclepoly: (x,y) (x,y) …` for irregular pieces, and
  `mirror: yes` which generates the 180-degree partner of every piece.
- **The engine is now polygon-native**: `Game.areaPoly(a)` returns `a.poly` when present,
  else `rectPoly(a)`. Everything downstream (cover, Hidden, objective control, movement) already
  worked on polygons, so this was a one-line change. `scaleAreas` and `render.js` handle polys.
- `layouts/take-and-hold-vs-purge-the-foe-2.layout` — FIRST PASS, do not trust.

**Known wrong in that first pass:** the two centre objectives are large irregular plates with
45-degree corner cutouts and were approximated as small rectangles — they render badly and are
the exact case `platepoly:` exists for. One plate near the top-centre `9^ / 19.6^` obstacle is
missing entirely. Walls render as filled slabs rather than thin L-shapes. The deployment-zone
shape is eyeballed and should come from the deployment map instead.

### Hard-won facts for whoever picks this up

- **Board frame** for these cards: x 262..1390, y 750..2283 px; **25.64 px/in across, 25.55
  down** (0.4% agreement, which is what confirms the frame). Board is **44 wide x 60 tall as
  drawn**, attacker at the top.
- **THE TRAP.** A measurement label belongs to a *dot*, and the dot is not always on the piece
  you assume. `20 ^` beside the home plate is the top edge of the small wall *below* it, not the
  plate's bottom. Matching labels to pieces by eye is unreliable — **measure pixels, use the
  printed numbers as the check**, not the other way round.
- Outline scanning is precise: a row/column slice for thick dark runs found the home plate's left
  edge at 5.07" and top at 5.09", matching the printed `5 <-` / `5 ^` exactly.
- **Automatic plate segmentation does not work.** Tight colour thresholds fragment on the diagonal
  hatching (179 pieces); loose ones leak through the paper grid. Plate fill is ~(224-230,…),
  paper is (239,236,227) — separable, but the hatch lines defeat flood fill. Seeded outline
  tracing per plate is the approach that should work; it has not been built.
- Walls (green) and obstacles (orange) *do* segment cleanly — 24 and 20 found automatically.
- **The layouts are 180-degree rotationally symmetric.** Verified: home plate y 5.4..16.4 mirrors
  to 43.6..54.6 exactly. So transcribe half and let `mirror: yes` do the rest.
- This work also closes **C9** (deployment is part of the layout; 6 typed objectives) — the cards
  state both.

## 5. Debt and traps

Things a future session should know before touching them.

- **Points are per-army, not per-datasheet.** A Chaos Rhino is 65 / 75 / 80 for Chaos Space
  Marines / World Eaters / Thousand Sons. `armies.json` rows carry the tiers; the catalogue's own
  `u.mfm` is a best-effort fallback and can be another army's price. Anything that prices a unit
  must take tiers from the army context. `tools/audit_points.py` guards this.
- **The MFM prices Legends datasheets without tagging them.** An army's MFM unit count is always
  larger than what the builder lists. That gap is expected; do not "fix" it.
- **`const` at the top of a `vm` script is not a property of its global.** Every headless harness
  must pull its bindings via `vm.runInContext('({Game, FACTIONS, ...})', ctx)`.
- **Chrome caches scripts aggressively.** `serve.py` now sends `no-store, must-revalidate`;
  before that, an edited `js/data.js` silently kept serving the old version.
- **Attachment is a reference cycle** (`host.leaders` ↔ `leader.attachedTo`). Anything that
  `JSON.stringify`s a unit must go through `Game.packUnit` / `Game.relink`.
- **The hand-written YAML reader in `update_mfm.py`** has been wrong twice about quoting. A quote
  only opens a scalar where a scalar can start; `Assassins' Eye` is not quoted.
- ~~**Test suites live in the session scratchpad, not the repo.**~~ Done 2026-08-05:
  all suites are in `tests/` with a README. 21 suites, all passing.
- **`layouts.json` and the engine use different coordinate systems.** The card
  transcriptions are 44x60 portrait with a top-left origin; the engine is 60x44
  landscape with a *centre* origin (see `rectPoly`). Anything that touches
  `layouts/*.layout` is in card space; anything past `to_engine()` is in engine
  space. Do not mix them — they differ by a rotation *and* an origin shift, and
  both are easy to get half-right.
- **"Implemented and tested" does not mean "reachable".** Strategic reserves
  (20.01–20.04) pass `tests/reserverun.js` in full and are dead in every real
  game, because `setReserve` has no caller outside that suite; `canInfiltrate`
  has no caller at all. A conformance ledger tracks whether the *rule* is
  written, not whether anything invokes it. When closing a ledger item, grep for
  a caller in `js/ai.js` and `js/ui.js` before calling it done — and prefer
  `tools/reserve_census.js`-style checks that ask the engine about real armies
  over checks that read the JSON.
- **BSData's rule infoLinks are not profiles, and `Lib` indexes only profile-ish
  nodes.** A rule node is `{id, name, description}` — no `profiles`,
  `selectionEntries`, `entryLinks`, `costs` or `characteristics` — so it never
  enters `by_id` and `lib.resolve()` on its `targetId` returns the link
  unchanged. Read rule links by their own `name` (`core_from_catalogue`), not by
  resolving them. This cost the project a whole PDF-extraction tool built on the
  belief the data was not there.
- **Do not hoist wargear-granted abilities onto the unit.** `core_from_catalogue`
  reads the datasheet node and its model-level children only. Walking the option
  subtree instead adds Deep Strike to a Reiver Squad (grav-chutes) and Feel No
  Pain to anything that *could* take Artificer Armour. That is the same shape as
  the Crusade Battle Trait leak that once gave 814 datasheets a free Scouts 9".
- **`tools/trace_layout.py` proposes, it does not transcribe.** Its output is a
  starting point to be corrected against the printed labels, not an answer. The
  per-piece symmetry residual tells you which pieces to distrust.
- **An imported army can be quietly undersized, and the points total will not
  show it.** A roster's points are read from its text, not recomputed, so a squad
  built at 3 models instead of 9 still reports 85 points and the army still adds
  up to 2000. `node tools/audit_rosters.js` is the check and it exits non-zero on
  any shortfall — run it after touching `js/roster.js` or `js/compendium.js`.
- **A squad's size lives in two places and both must agree.** `def.models` is not
  enough: the engine derives its 05.03 allocation groups from `def.profileMix`
  when a datasheet has more than one model profile, so that is the number which
  actually reaches the board. They are kept in step in `toDatasheet`.
- **A state-changing engine call a driver makes directly must be in record.js's
  WRAP list.** The replay desync was two instances of the same omission:
  `overrunPileIn` (ai.js calls it straight on the engine) and `pileIn` /
  `consolidate` (ai.js re-runs the step functions mid-phase). The recorder's
  depth guard already sorts driver-initiated calls from engine-internal ones —
  the only failure mode is the method not being wrapped at all. When adding an
  engine method that moves or changes units and is callable from ai.js / ui.js /
  env.js, add it to WRAP *and* to `apply()` in tools/build_demos.js; the
  final-state fingerprint in tests/recrun.js is what catches the omission, and
  the desync count alone does not (it only sees refusals, and drift refuses
  nothing until rounds later).
- **Do not add driver-side bookkeeping the engine reads.** `u.shot` was set by
  three drivers and read by 10.02 and 13.09; the fourth driver (the replay)
  forgot, and the result was six shots refused at targets that wrongly read as
  Hidden. The engine owns the flag now (`resolveAttacks` sets it); the drivers'
  own assignments remain as harmless redundancy. The same test applies to any
  new flag: if `js/engine.js` reads it, `js/engine.js` must write it.
- **`data/recordings/` is a MIXED directory, and `build_demos.js` globs it.**
  Human games and `record_selfplay.js` output land side by side. Every
  transcript carries `drivers` and every row of `demos.jsonl` carries the
  `driver` of its seat — **filter on it before training**, or an agent meant to
  clone the player clones a blend of the player and the AI. The report prints
  the mix and says so when it is mixed; `tests/recrun.js` fails on any
  unlabelled file. A tape written before 2026-08-09 reads `unknown`.
- **A move projection error of 0.00" is a red flag on a synthetic corpus, not a
  green one.** The AI only ever moves to a position `AI.candidates()` proposed,
  so projecting its moves back onto that same list is exact by construction and
  measures nothing. The metric only means something on human moves.
- **Indentation is significant in one roster dialect and absent in another.**
  New Recruit's long export reuses `•` at every nesting level, so only the indent
  separates a model profile from its wargear — but some exports of the same
  dialect are flush left, where the rule becomes "a profile is followed by a
  bulleted line, wargear by bare ones". Do not trim before parsing.

---

## 6. One-line summary

*Rewritten 2026-08-09. Each previous version of this section ended on a conclusion that the
next month's measurement overturned — the importer fix, then a 50/50 melee split, then an
archetype effect that did not exist. That is worth knowing before reading this one, because a
summary is the thing most likely to be read and least likely to be re-checked.*

**The data layer and the rules engine are both finished and verified.** 30 armies, 1,435 priced
datasheets, 346 detachments, every points value audited; the conformance ledger has no open
items; **42 test suites pass**, all seeded. Core abilities come from the catalogues, strategic
reserves and Infiltrators are reachable in play rather than merely implemented, and a unit's
footprint is an oriented rectangle with five formations rather than a circle.

**The balance question is answered, and the answer is that the question was wrong.** There is
no melee-vs-shooting effect: 14 lists over 546 games put melee at 54.7%, 95% CI [48.9, 60.4],
**— re-opened 2026-09-10 and re-opened further on the 11th. That was measured on the eight
invented layouts AND on the generic shared mission, because neither the twenty published cards
nor js/primaries.js reached a node context. On the real boards scoring the real primary cards it
is 64.4%, 95% CI [58.3, 70.5]. And then re-opened AGAIN on the 18th: that interval treats games
as independent when archetype is assigned per LIST, and the list-level cluster bootstrap gives
[39.1, 82.1], which contains 50%. **Nothing is established in either direction.** See the
2026-09-10, 2026-09-11 and 2026-09-18 addenda before quoting this paragraph; the rest of it
still holds.** The original text follows.

and the within-archetype control is *more* lopsided than the cross-archetype figure. Four
hypotheses were built and tested to explain the old 73% skew — core abilities, reserves and
Deep Strike, screening via formations, and archetype itself — and every one moved it by
nothing. It was an artifact of sampling one list per faction. What is real is a ~138x spread
between individual **lists**, with both archetypes at both ends; `tools/rank_lists.js` reports
it as a Bradley-Terry ranking with confidence intervals, and that ranking is internally
consistent but **not validated against reality** (every cached list is undefeated or X-1, so
there is almost no outcome variance to correlate against — §3G).

**The project's centre of gravity has moved from rules to learning.** Every battle is recorded
and replayed into `data/demos.jsonl` for behavioural cloning, and that replay turned out to be
the most demanding conformance test here — though of a different thing than this section
previously claimed. The four recordings are **AI self-play, not human games** (they regenerate
byte-identically from `tools/record_selfplay.js`), so what has been proven is that a recorded
game **replays exactly**: desync 0 of 761, unexpected-unmatched 0, projection error 0.00", and
the replayed final state — positions included — identical to the recorded one
(`tests/recrun.js`). The question item 11 was named for, what fraction of a *human's* decisions
the action space can express, is still unasked, because no human corpus exists yet.

**The replay desync is closed, and it was three bugs, not one** (§4, "The replay desync"):
an engine call the recorder did not wrap (`overrunPileIn` — one unrecorded 3" move was the
whole 1.3%), the same omission again at 0.1" scale (`pileIn` re-run mid-phase, caught only by
the final-state fingerprint, which is the check the desync count cannot do), and a flag every
driver wrote but the engine read (`u.shot`, which made six shot targets wrongly Hidden on
replay — that one was six of the 16 "unexpected unmatched", so the old hypothesis that all 16
were desync-downstream was right that none was an action-space gap and wrong about the
mechanism).

**The next step needs a person, not a commit: play some games.** Everything the pipeline
needs is built and proven, and a transcript now records who drove each seat, so a human
game and a synthetic one can no longer be confused for one another in the same directory
(§5). Until a real corpus exists the headline number is the AI replaying itself, and the
0.00" projection error that looks like a triumph is exact by construction — the AI only
moves to positions its own candidate generator proposed. The first human game is the first
honest reading of it. After that: behavioural cloning proper, then **terrain height** —
still the largest genuinely open engine item (22.05's second clause, 03.04's vertical
component) — and after that per-model placement, since formations chose a unit's shape and
not where each model stands.

**Addendum, 2026-09-04 — the sequence above is unchanged, but a month of rules work sits
between it and the code.** Item 13 is still next and still needs a person. What happened in the
meantime, in one place, because §1 and §6 above predate it:

- **All 20 terrain layout cards are transcribed, audited and playable** (§4b). That closed the
  only item this document ever carried as "in flight".
- **Detachment rules DO something** (`6850d31`), where before they were only a points line.
- **The movement audit** (`3e330fa`, 2026-09-01) found four rules the engine had permissive —
  FLY as a free pass through dense terrain for 271 datasheets, a fall back with no Desperate
  Escape, all 32 AIRCRAFT playing as tanks, and 24.35 SUPER-HEAVY WALKER.
- **Transports (18.01-18.05) landed** (`1ceb65b`) and had never been on the ledger at all;
  `embark` appeared zero times in the engine while 32 of 80 cached tournament lists field one.
- **The 1-3 September sweep** closed four *unreachable* rules — implemented, tested, and callable
  by no driver. That is now the commonest defect shape here, and the README carries the table.
  Check `js/ai.js`, `js/ui.js` **and `js/env.js`** for a caller before ticking an item off.
- **The extractor was eating the Rules Appendix** (`a640291`): pages 86-88 carry no section
  numbers, so all of it was appended to 24.32 SCOUT MOVE, whose body ran to 10,165 characters.
  It now extracts as A.01-A.15 and **129 sections became 144**. Three earlier sweeps had searched
  that text by heading and found nothing.
- **BS-characteristic and hit-roll modifiers are two categories** (24.29 [PSYCHIC] names them
  separately) and were being summed into one bucket and clamped once, so two penalties in
  different categories cancelled to one. Split as of `86006c0`.
- **The ±1 cap turned out to be sourced, later the same day.** It was recorded as *unsourced but
  plausible* because nine phrasings across all 144 sections and the whole 88-page PDF found it
  nowhere — a correct search with a wrong conclusion, because the rule **cannot** be in the corpus:
  the glossary entry is one of the ones page 86 leaves "CONTINUED IN THE APP". It reads *"Hit rolls
  and wound rolls can never be modified by more than -1 or +1."* The assumed value was right;
  `Game.MOD_CAP` now holds it with the citation. Two things followed: the sentence names **wound**
  rolls, which the engine clamped nowhere, and it caps **rolls, not the characteristic** — so the
  clamp on the BS bucket is unsourced, though today it provably cannot bind. See the ledger.

**The engine has roughly doubled since 2026-08-09** (2,298 → 4,694 lines) and no remaining gap
is permissive — every one left is STRICT.

---

## Addendum, 2026-09-09 — height is done, and the conformance ledger is empty

**Terrain height was the last large open engine item and it is closed.** A feature has a wall
(5" dense, 2" light) and each *group* of dense walls carries a **firing deck** at 3" — 13.11's
first floor and 22.05's plunging-fire threshold being the same number. 13.06 climbing is charged
against the move **in both directions**, INFANTRY/BEASTS/SWARM only, free in the skies (21.03).
03.04 engagement and A.13 objectives read their 5" vertical terms, and **22.05's main clause
works for the first time** — only the TOWERING half had ever been implementable, because the
other needs a 3" section and nothing had a height.

**Three things about how it went, which matter more than the feature.**

1. **The deck shape took five attempts and the first four failed the same way** — all took the
   shape from the FOOTPRINT (its outline, its convex hull, the largest triangle on that hull,
   that triangle bowed) and assumed one deck per plate. The answer is that the walls carry the
   storey and state its shape: hull of a wall *group*, closed by a straight line between the free
   ends. Every wrong version was corrected by LOOKING at `preview3d.html`. The fourth was careful,
   measured work across 133 decks on a question that had already been answered.
2. **The three test layers each caught something the others could not.** The 42 suites caught
   regressions; `tools/validate.js` caught the stratagem CP leak and the charge disagreement;
   the RL mask sweep caught a bug shipped in the height merge itself — 13.06 charges vertical
   distance DOWN as well as up, so a unit on a deck pays 3" to get off, and every move generator
   was still offering the full horizontal distance. Neither `heightrun` nor `uirun` saw it
   because nothing in those fixtures was standing on a deck when it moved.
3. **Reachability is still the commonest defect shape here.** The climb was wired into `ui.js`
   first and `ai.js`/`env.js` not at all — the same half-wired shape that left five stratagems
   listed, clickable and impossible for months. Grep all three before ticking anything off.

**What height did NOT close.** `z` is carried on the UNIT, so every model in a unit stands at
the same height. That makes 03.03 coherency's 5" vertical term a clause that cannot fail — it is
documented at `coherencyOf` rather than implemented as a no-op — and it is why 06.01 true line of
sight is out of reach: sight is drawn from any part of a model to any part of another, and no
datasheet publishes a model height (0 of 1,532). Both wait on **per-model placement**, which is
now the largest genuinely open item.

**And one finding with nothing to do with height: the terrain layouts are stale.** All 20 cards
were revised by GW after the 2026-08-03 capture. Both card sets are on disk and labelled, every
transcription cites the archive it was measured from, and `layouts/PROVENANCE.md` records that
the archive **cannot be re-obtained**. Only terrain moved — all 36 primary and all 36 secondary
cards are byte-identical — so scoring still describes the current game, but any balance number
computed on these boards describes the August terrain pass.

---

## Addendum, 2026-09-10 — the headless engine was playing a different game

**Item 13 is done, and doing it found the biggest reachability defect in the project.**

Two human hotseat games had been played and saved (2026-08-10 and 2026-09-04) — the corpus this
document has been waiting on since 6 August. `node tools/build_demos.js --report` on them came
back with **six desyncs**, all in one recording, and the first was a Chaos Rhino refused a
first-round move with *"dense terrain is in the way"*. The recorder does not write down refused
calls, so that move was legal when it was made and illegal when it was replayed, on the same
engine, from the same seed.

**The replay was on the wrong board.** `index.html` loads thirteen files. Every node-side tool
built its own vm context out of **three or four** of them, and `js/layouts.js` — the file that
turns `data/missions/layouts.json`, the twenty transcribed cards, into `TERRAIN_LAYOUTS`
entries — was in nobody's list except `tests/layoutrun.js`. So outside the browser the cards did
not exist, and `new Game({layoutId})` read

```js
this.layout = TERRAIN_LAYOUTS.find(l => l.id === cfg.layoutId) || TERRAIN_LAYOUTS[0];
```

A game played on `card-take-and-hold-vs-purge-the-foe-3` replayed on `l1` **and said nothing**.
The Rhino drove down an open lane and replayed into a wall; the next three refusals were that one
error compounding, exactly the shape of the August 2026 desync.

**It was not only the layouts.** `js/engine.js` reads three globals by name — `MISSION_ACTIONS`
(M8 objective actions), `PRIMARY` (per-player primaries, C8) and `SECONDARY` — each behind a
`typeof X !== 'undefined'` guard. None of them was ever in a node context either. So the whole
headless side of this project — `simulate.js`, `rank_lists.js`, `archetype.js`, the RL
`env_server.js` and the replay pipeline — has been playing a **reduced game on invented terrain**,
with no objective actions and no per-player primaries. It never failed; it just was not the game.

**What that costs.** Every batch number in this document was measured that way, the 546-game
Bradley-Terry ranking of §3F included. §4b's warning that the boards describe the August terrain
pass is understated: they were not the cards at all. The ranking needs re-running before it is
quoted again. `tools/{simulate,rank_lists,archetype,record_selfplay}.js` now take
`--boards published|builtin|all` and default to the twenty cards; `--boards builtin` reproduces
the old numbers.

**The fixes.**

- `tools/engine_ctx.js` builds one context with the cards installed and the three globals
  injected. Every node tool goes through it. Nothing outside the browser should build its own.
- `new Game()` **throws** on a `missionId`, `deployId` or `layoutId` it does not know. Omitting
  one still defaults, which was the only case the `|| [0]` was ever right for.
- `js/record.js` wraps `rollAdvance`. 09.06 is rolled from a separate button in the UI so the
  player can see the range before choosing where to go, and `tryMove` then reuses the stored
  roll — so the D6 was drawn between two recorded decisions and never written down. The replay
  rolled its own from a stream position the recorder had already passed, and a Wulfen pack was
  refused *"too far — 12.8" of 10""* for a move it plainly made. `js/ai.js` never hit this,
  because it lets `tryMove` do the rolling: **a gap that only the human path could reach.**
- The transcripts that predate that wrapper are still recoverable, and provably: rewind to the
  position the previous decision left, roll, and the stream must land exactly where this decision
  recorded it. Ten rolls were recovered that way and each verified. Nothing is invented.
- `js/record.js` writes the whole objective-action target, not just its id — `MISSION_ACTIONS.start`
  matches on `kind` too.
- `tests/ctxrun.js`, 14 assertions. **42 suites, all passing.**

**Desync is 0 of 1,535 across all six recordings, the two human games included.**

### And the measurement item 13 was named for

On the human game alone — 106 decisions, 53 of them moves:

```
move projection error (how far the nearest candidate was from where you went):
  mean 1.19"   median 0.85"   p90 2.69"   max 4.29"
```

Small, on the 1.5" threshold this document set in advance — so **the discrete action space can
express how a person moves**, and behavioural cloning is not handicapped by construction. That is
the first honest reading of the number: on self-play it is 0.00" by construction, because the AI
only ever moves to a position its own candidate generator proposed. Note the shape of it — the
median is 0.85" and the max 4.29", so a person is *usually* near a candidate and *never* far from
one. Five human moves (of 53) matched no candidate at all and are counted unmatched, not
projected; that is the number to watch if the cloned policy underperforms.

### Does the tape still describe the game that was played?

The recording is 4 September and terrain height merged on the 9th, so the replay above runs a
2026-09-04 game against rules it never had. Worth checking rather than assuming, and it checks
clean: `data/missions/layouts.json` and `js/data.js` are **byte-identical** since that day — only
`js/engine.js` moved (+384 lines) — and replaying the transcript on `e6475a3`, the commit that was
HEAD four minutes before the battle started, produces a **byte-identical final state**: desync 0
both ways, the same 10 advance rolls recovered, VP [22, 15], 25 units alive, every position equal
to four decimals. The height merge is behaviour-preserving for this tape, which is what one would
expect of it: nothing in the game ever climbed, `opts.climb` did not exist to be passed, so `z` is
0 throughout and every vertical term is a clause that cannot fire.

**What that does not say.** The corpus is still pre-height *play*. The player never had the option
to climb a ruin, so the demonstrations contain no climb — and behavioural cloning learns from what
was demonstrated. A game recorded today can climb and the action space now offers it. That is an
argument for recording a few more games, not for distrusting these.

**And a trap, paid for once.** `data/` is gitignored, so a `git worktree` at an old commit has no
`layouts.json` — and the old engine's `|| TERRAIN_LAYOUTS[0]` quietly put the comparison back on
`l1`, producing a confident wrong answer that the height merge had changed the rule. It had not.
The same silent fallback, one layer down, inside the experiment testing the silent fallback. Copy
`data/missions/` into any worktree used for an engine comparison.

### The balance numbers, re-run on the real boards

Done the same day. Same code, same seed, same 13 lists, same 78 pairings x 6 games — **only the
boards differ**, which is what `--boards` exists to make possible:

| | melee win rate | 95% CI | cross vs within | verdict |
|---|---|---|---|---|
| **20 published cards** | 139/238 = **58.4%** | [52.1, 64.7] | 57.2% > 55.4% | interval **excludes** 50% |
| 8 invented layouts (control) | 131/236 = 55.5% | [49.2, 61.8] | 55.4% >= 53.8% | interval includes 50% |
| §3F, 2026-08-06, for reference | 54.7% | [48.9, 60.4] | within > cross | interval includes 50% |

**Two things fall out of that, and the second matters more than the first.**

The August number was measured on the invented eight without knowing it, and today's control on
those same eight is **55.5% against August's 54.7%** — the same figure inside noise. So a month of
rules work (transports, AIRCRAFT, the movement audit, detachment rules, height, the modifier
split) **did not move the archetype split at all**, and neither did switching M8 objective actions
and per-player primaries on, which had been silently absent headless the whole time. That is a
useful negative: §3F's conclusion survives its own foundations being replaced.

What did move it is **the terrain**. The published cards are denser than the inventions, and
denser terrain helps the side that has to close: +2.9 points of melee win rate, and the
cross-archetype lopsidedness goes from *below* the within-archetype control to *above* it, which
is the direction an actual archetype effect points. **The board is a balance factor, and it was
being set by files nobody outside the browser could load.**

**Do not over-read it.** The two intervals overlap almost entirely; the 2.9-point difference
between the runs is not itself significant, and the published run's lower bound is 52.1%, which
is not far from 50 over 238 cross-archetype games. The honest statement is that the archetype
question is **open again** — it was settled as "no effect" on boards that turn out not to be the
game — and that settling it properly needs more games, not a bolder reading of these. §3G still
stands too: the ranking is internally consistent and **not validated against reality**.

The Bradley-Terry ordering is the robust part. Both runs put Chaos Daemons first, Chaos Space
Marines second and Adeptus Mechanicus third, and both put Astra Militarum and Aeldari last. The
*magnitudes* are not robust: the strength spread between best and worst list is ~92x on the cards
and ~30x on the inventions, against the ~138x §3F recorded. Read the order, not the ratio.

Two notes for whoever re-runs it. The sample is now **13 lists, not 14** — one no longer builds
from the cached corpus — so it is 468 games rather than 546. And `--workers` was not doing
anything: it spawned N children with `execFileSync` **in a loop**, so they ran strictly one after
another, and `--workers 6` cost exactly what `--workers 1` cost while the output said "playing
across 6 workers". Now `execFile` + `Promise.all`; the 468-game run went from ~78 minutes to ~6.

**What is next is unchanged in order and changed in its first step.** Item 14, behavioural
cloning, is now unblocked — filter `demos.jsonl` on `driver`, which is 8% human and 92% AI
self-play.


---

## Addendum, 2026-09-11 — mission-aware play, measured and null; and what the control rescued

**H1, "read the primary card", was built and it does nothing.** It is the increment `js/ai.js`
names in its own header — *"It does not read the primary mission. It plays generic objective
control, which is right for most of the 25 cards and wrong for the ones that ask for something
specific. Mission-aware play is the obvious next increment."* Now measured, and the answer is no.

**The mechanism, because it is reusable.** `PRIMARY.score(g, p, trigger)` is **pure** — it reads
the board and returns VP without touching it — so the card can be *asked* what an objective is
worth instead of the question being hand-coded 25 times. For each objective: hold it
counterfactually, score; concede it, score again.

```
swing(o) = (my VP with o) - (my VP without o)
         + (their VP with o) - (their VP without o)     <- the denial half
```

Cached per (player, round). It reads any card, including clauses the old constants could not
express: under *Immovable Object* a player's **own home objective drops from 5.6 to 1.0**, because
the card says "excluding your home objective" and the generic scorer had units standing on one for
nothing.

### The numbers

`tools/duel.js` — two policies, same game, seats swapped every game, because going first is worth
about nine points in this engine. 600 games each, real cards, published boards:

| run | win rate | total VP / game | primary VP / game |
|---|---|---|---|
| A/A control (both seats identical) | 50.7% [46.7, 54.7] | +1.16 [-1.89, 4.20] | +0.89 [-1.29, 3.07] |
| **mission-aware** | 51.5% [47.5, 55.5] | +0.59 [-2.54, 3.72] | +0.44 [-1.82, 2.70] |
| **inverted — a control** | **44.6% [40.6, 48.6]** | **-4.15 [-7.08, -1.22]** | **-3.67 [-5.77, -1.57]** |

Mission-aware is not separated from the baseline, and its point estimate is **below** the A/A
control on both VP measures. That is the fifth hypothesis in this project to be built, measured
and found to move nothing — after core abilities, reserves and Deep Strike, screening, and
archetype itself.

**The inverted control is what makes the null worth anything.** Set the policy to want the ground
the card pays *least* for and it loses 5.5 points of win rate and 3.7 primary VP a game, with every
interval excluding zero. So objective valuation **does** decide these games; the channel is real
and measurable. The null therefore does not say "what the AI wants does not matter". It says **the
generic scorer was already close to the card's answer**, and the whole distance between it and
deliberately-wrong is about 5.5 points, with the generic scorer sitting at the good end of it.

**That bounds the headroom, which is the useful output.** A *better* objective valuation has at
most a point or two left in it. The AI's remaining gaps are the ones to spend on — no lookahead, no
cross-unit target priority, no stratagems and no CP economy — and none of them is about wanting the
right ground. **Two nulls and a positive control are worth more than a win, because they say where
not to look.**

### Kept anyway, and default off

`AI.CFG.missionAware` is `false | true | 'invert'`, per seat, defaulting to false — so every suite
and every recorded number is unchanged, and the experiment stays runnable. `tools/duel.js --heur
off` is the A/A control and must come back at 50%; run it before believing anything the duel says.

### What was NOT null: batch games were scoring the wrong mission

Separately from the AI, and a correctness fix rather than a heuristic. `js/ui.js` deals each player
their own primary from the two Force Dispositions (C8) and passes it as `cfg.primary`. **No node
tool ever did**, so every batch game ran `primary: [null, null]` and scored the single shared
mission instead of the cards the two armies were dealt — the same shape of defect as the layouts,
found the same way, one layer along.

The disposition comes from the roster text (63% of the corpus), else the first detachment looked up
in `data/mfm.json`, where each carries its `objective` (89.5%), else that lookup with the army's own
faction name stripped off the front, because exports write "Blood Angels Liberator Assault Group"
for the MFM's "Liberator Assault Group" (**94.4%**). Every step is an exact match after
normalisation — no prefix or substring matching, which `js/bases.js` records the cost of. The
remaining 5.6% get no card and fall back to the shared mission, exactly as the app does.

`tools/rank_lists.js` takes `--primaries card|shared` and prints which it used, alongside
`--boards`. Same discipline: a run that changes what it measures has to say so.

**And it moved the balance number further than the boards did.** Same 13 lists, same seeds, same
pairings; only what is being played on and scored changed:

| what the run was measuring | melee win rate | 95% CI | cross vs within | verdict |
|---|---|---|---|---|
| invented boards + shared mission — *what §3F measured* | 55.5% | [49.2, 61.8] | 55.4% >= 53.8% | includes 50% |
| published cards + shared mission | 58.4% | [52.1, 64.7] | 57.2% > 55.4% | excludes 50%, barely |
| **published cards + real primaries** | **64.4%** | **[58.3, 70.5]** | **58.8% > 51.8%** | **excludes 50% clearly** |

Every correctness fix moved melee **up**, and the mechanism is coherent rather than coincidental:
the real cards pay for objectives *taken*, contested and denied — "for each objective you control
that you did not control at the start of the turn" — while the generic shared mission pays for
standing still on what you already hold, which is a gunline's game. Note that the AI was **not**
playing to the cards in any of these runs (`missionAware` defaults off); only the scoring changed.
Melee gains from the real missions without either side knowing they are being played.

**So §3F's "there is no archetype effect" was an artifact of measuring a reduced game** — wrong
terrain and the wrong mission. Read with care all the same: the three runs are the same experiment
at three settings rather than three independent samples, so the intervals are each run's own and
not the difference's, and the melee/shooting label is still one crude tag per faction. §3G stands
untouched: the ranking is internally consistent and has never been validated against reality. The
ranking also churns more than the headline — Black Templars 9th to 4th, Dark Angels 5th to 11th.

### Two tool bugs found on the way

- **`--workers` was not parallel.** `execFileSync` in a loop, so N children ran strictly one after
  another while the output said "playing across N workers". A 468-game run: ~78 minutes to ~6.
- **`--boards` did not reach the workers**, and `rank_lists`' arg parser coerced it with `+`, so
  `--boards builtin` silently became `NaN` and fell back to the default. The option that exists to
  stop a silent substitution had one of its own.

`tools/lists.js` now holds the corpus loader, so `duel.js` and `rank_lists.js` build armies through
one implementation rather than two.


---

## Addendum, 2026-09-11 (later) — H2 and H5: the leak was the resource, not the choice

Three heuristics built, all measured the same way on `tools/duel.js` — two policies in one game,
seats swapped every game, 600 games each, real cards on the published boards:

| | win rate | total VP / game | primary VP / game |
|---|---|---|---|
| A/A control (both seats identical) | 50.7% [46.7, 54.7] | +1.16 [-1.89, 4.20] | +0.89 [-1.29, 3.07] |
| H1 mission-aware | 51.5% [47.5, 55.5] | +0.59 [-2.54, 3.72] | +0.44 [-1.82, 2.70] |
| H2 focus fire | 48.8% [44.8, 52.8] | +0.51 [-2.53, 3.55] | +0.37 [-1.79, 2.54] |
| **H5 stratagems** | **54.6% [50.6, 58.6]** | **+4.69 [1.66, 7.72]** | **+3.19 [1.00, 5.38]** |

**The pattern is the finding.** H1 and H2 refine *choices the AI was already making* — which
objective to want, which target to shoot. Both are null. H5 adds *actions it was never taking at
all*, and it is the only one that wins, on all three measures with every interval clear of its
null. The AI was ending games on a full CP bank, and CP scores nothing: **unspent CP fell from
about 8 per seat per game to 1.2.** The biggest leak in a greedy policy was not a bad decision, it
was a resource it never touched.

H2's book-keeping is one number per target — the *marginal* fraction of a target a volley kills,
given what earlier volleys this phase already committed to it — which both stops overkill and
concentrates fire to finish a unit off. It is the obvious fix to a documented gap and it is worth
nothing measurable. The honest reading of all three nulls is bounded rather than absolute: this
duel resolves about four points of win rate and three VP a game, so what has been shown is that
neither H1 nor H2 is worth more than that.

**H5 defaults ON; H1 and H2 default off.** A heuristic that cannot be shown to help is not a
default. Note that this moves the baseline: every batch number taken before today was measured
against an opponent that spent no CP.

Five of the ten stratagems are wired — Explosives, Crushing Impact, Epic Challenge, Fire Overwatch,
Heroic Intervention — and the other five are left for reasons rather than for effort: Command
Re-roll needs a hook at the moment of a roll, Insane Bravery has to fire before a battle-shock roll
in a phase this policy does not act in, Rapid Ingress overlaps `chooseReserves`, and Smokescreen
and Counteroffensive are both "is this unit about to die" judgements that a policy with no
lookahead would only be guessing at. See `js/ai.js`.

### Two things the default flip broke, both usefully

- **The recorder dropped the stratagem's `ctx`.** 15.01 selects targets before paying, and `ctx`
  is where the target line lives — `{unit}` or `{unit, target}`. `js/record.js` stored only the id
  and the player, so a tape replayed as *"select a unit first"*: **10 desyncs on a fresh
  recording.** It had been wrong since the recorder was written and could not be seen, because no
  driver had ever used a stratagem. The same shape as the five that sat listed, clickable and
  impossible for months, and the same shape as the objective-action target found yesterday. Fixed
  in `js/record.js`, `tools/build_demos.js` and `tests/recrun.js`.
- **`tests/airun.js` seat symmetry failed at 27% against a 25% threshold.** Measured over 96 games
  the skew is **20.4% with stratagems and 14.4% without** — under the threshold either way, so the
  failure was variance in a 24-game sample. But the increase is real and worth recording:
  **stratagems amplify the first-turn advantage**, first-turn win rate 61% to 64% over those same
  96 games, because more resource to spend compounds a tempo lead. The fix was raising N to 72, not
  relaxing the tolerance. `tests/recrun.js` needed a new fixture seed for the second time, and for
  a second distinct reason — 3000 stopped producing an overrun once CP was being spent, so 3025
  (four overruns, sixteen stratagems) now exercises the ctx path too.

### The balance number survives a stronger opponent

| | melee win rate | 95% CI |
|---|---|---|
| published cards + real primaries, AI spending no CP | 64.4% | [58.3, 70.5] |
| **the same, against the stratagem-spending AI** | **61.5%** | **[55.3, 67.7]** |

The intervals overlap almost entirely, so the difference is not significant — and that is the
useful part. The standing worry about every number in this document is that it measures the AI's
blind spots rather than the lists. Making the AI measurably better (+4.6 points head to head) moved
the melee figure by about three points and did not touch the conclusion. **The melee effect is not
an artifact of a weak opponent.** §3G still stands: the ranking has never been validated against
reality.


---

## Addendum, 2026-09-18 — the archetype interval was the wrong interval, and the repo was made publishable

Two things, and the first one undoes a headline for the third time.

### The interval assumed 468 independent observations where there were 13

`tools/rank_lists.js` reported the cross-archetype split as a Wald interval **on games**. The
treatment is not assigned per game. **Archetype is one tag per LIST**, assigned once, and every
game a list plays carries that list's strength with it — and this tool's whole point is that the
strength spread between lists is enormous. With 5 melee and 8 shooting lists, games within a list
are strongly correlated and the effective sample size is near the list count, not the game count.
So the interval quoted a precision the design never supplied, and every "excludes 50%" verdict
this document has printed — 58.4%, 64.4%, 61.5% — was overconfident by construction.

That is the same error §3G is famous for in this repo, one level up. §3G's mistake was reading
"the interval includes 50%" as "there is no effect". This one is reading "the interval excludes
50%" as "there is one". Both were the interval's fault.

`archetypeClusterCI` resamples **lists** with replacement, stratified by arm so the arm sizes stay
as the design fixed them, and rebuilds the cross-archetype win rate from the pairings the
resampled lists actually played. 2000 resamples. Re-run on the default settings, seed 1:

```
node tools/rank_lists.js --lists 14 --games 6 --workers 10 --anon \
     --boards published --primaries card --dump run.json
```

| | melee win rate | 95% CI |
|---|---|---|
| game-level Wald — *what was quoted* | 61.5% (147/239) | [55.3, 67.7] |
| **list-level cluster bootstrap** | 61.5% | **[39.1, 82.1]** |

Six points either side becomes twenty-two and twenty-one, and it contains 50%. **No archetype
effect is established, in either direction.** The point estimate has been above 50% in every
setting measured and the direction is consistent, which is worth something — but with 13 lists
the experiment cannot tell a real archetype effect from five melee lists that happen to be good.
**Resolving it needs more LISTS, not more games per pairing.** Both intervals are printed now,
the game-level one labelled as not a verdict.

The run also reproduces the 09-11 addendum exactly: 61.5% [55.3, 67.7] is the "survives a stronger
opponent" row, which is what the default settings now play, stratagems having gone default-on.

### And the max/min ratio is a selection statistic

`~138x`, `~92x`, `~30x` — and 64x in today's run. It is the largest over the smallest of 13 noisy
estimates whose own intervals span a factor of three or more, so it grows with the sample whether
or not the underlying spread does. The tool now prints the **SD of log-strength** (1.01 today: a
one-SD gap is a 2.8x ratio) and the **top-3 vs bottom-3** separation (12x), both of which use
every list. max/min is still printed, labelled as what it is.

The ordering is unchanged and remains the robust part: Chaos Daemons top, Aeldari and Astra
Militarum bottom, both archetypes at both ends, the middle churning as always.

### Publication prep

The repo was being readied for its first public push, so:

- **`LICENSE`** — MIT for the code, with an explicit note that no third-party game content is
  covered or redistributed. `package.json` pointed at a licence in the README that did not exist.
- **`layouts/*.layout` is gitignored.** The 20 transcriptions are dimensioned descriptions of
  someone else's printed cards; same rule as `data/`. They stay on this machine (the archive they
  were measured from cannot be re-obtained) and `build_layouts.py` still reads them. A clone has
  no published boards and falls back to the eight invented layouts, which `bootstrap.py` now says.
- **Real tournament players' names are out of the tracked tree** — §3G's table, and the example
  command lines in `README.md`, `tools/simulate.js` and `tools/validate.js`. `rank_lists.js
  --anon` prints "Player 01" instead. **They remain in git history**: `docs/GLIDEPATH.md` from
  `636b385` onward, `README.md`, `tools/simulate.js` and `tools/validate.js` from the initial
  commit. History was deliberately not rewritten; that is the owner's call.
- **The README was rewritten and split.** It was 1,237 lines of manual and lab notebook with a
  headline the addenda above had already overturned. The manual is now `docs/USER_GUIDE.md`; the
  README is a results-first document where every number names the command that produced it.
  The Legal note, which still claimed the project "contains no official rules text, points values
  or datasheets", was replaced with a provenance table and the correction stated in the open.
- Stale counts fixed (41 → 42 suites), the ten scratch PNGs moved from the repo root to
  `docs/img/`, and the "no human games have been recorded yet" line deleted — there are two.

**Still open for the owner.** `missions/*.mission` are transcriptions of the primary and secondary
mission cards and are still tracked; they are the same kind of content as `layouts/` and the app's
scoring cannot run without them. That is a decision, not an oversight. And the charge "no room"
31% → 6% figure, quoted in the simplifications list, has no run recorded anywhere; it is now
marked as uncited rather than repeated as a measurement.

---

## Addendum, 2027-01-01 — Chop went 60-0 against a GT-winning gunline, and two AI fixes barely moved it

The six armies of `data/chop/armies.json` were put on the 20 published cards with each player's
own primary for the first time (seats swapped, seed 11, `tools/matchup.js`). Chop is a World Eaters
list; the other five are lists that placed first to fourth at events of 35 to 91 players.

| Chop against | result | win rate |
|---|---|---|
| Iron Hands gunline | 60-0 | 100% [94, 100] |
| Orks, rigs and planes | 60-0 | 100% [94, 100] |
| Imperial Knights | 58-1, 1 drawn | 98% [91, 100] |
| Custodes | 58-2 | 97% [89, 99] |
| World Eaters (the near-mirror) | 21-39 | 35% [24, 48] |

**No list that wins a 46-player GT loses sixty games in sixty.** The one army that beats Chop is
the other World Eaters list, which says the result is about how World Eaters are modelled and not
about Chop. §3D measured a 73% melee share across archetypes on the invented boards; for this one
melee list on the cards the skew is far beyond that.
`tools/diagnose.js` was written to find out why. It found three things. The first is measured in win
rate; the second is measured in sight lines and its effect on win rate is not yet known; the third
is two policy changes, each tried and each worth little.

### 1. The rules are lopsided, and that is most of it against everything but the gunline

`--strip approx` removes effects applied under a stated simplification (an army rule played as
always on); `--strip fx` removes every read or encoded effect and leaves core rules and weapon
profiles. 40 games each.

| Chop against | all rules | `--strip approx` | `--strip fx` |
|---|---|---|---|
| Imperial Knights | 98% | 79% [64, 89] | **53% [37, 67]** |
| Custodes | 97% | 74% [59, 85] | 68% [52, 80] |
| Iron Hands | 100% | 90% [77, 96] | 80% [65, 90] |

Against Knights the whole of the skew is rules: with none, the pairing is a coin flip. Chop's
Blessings of Khorne are played as Sustained Hits and Lethal Hits every round, and no opponent has
its army rule, its detachment rule or a single faction stratagem. That is a modelling debt, not an
AI one, and no policy change will pay it.

### 2. On the cards a gunline sees a seventh of what is in range

Iron Hands, special rules stripped, 12 games, per shooting phase: the wounds the army could expect
with every gun on its best target **in range**, the same requiring **line of sight**, and what it
**dealt**.

| round | in range | in sight | dealt |
|---|---|---|---|
| 1 | 65.7 | 33.6 | 14.3 |
| 2 | 81.8 | 24.2 | 12.5 |
| 3 | 51.8 | 27.2 | 11.8 |

Over 3,362 (gun unit, enemy in range) pairs, `hasLos` saw **15%**. It casts one ray, unit centre
to unit centre. Asked of up to six derived model positions a side (`Game.modelPoints`) — any model
to any model, which is what "can this unit see that one" means on a table — the same pairs come
to **24%**. The single ray costs a gunline about a third of its sight lines, and whether 13.09 to
13.11 are otherwise read correctly could not be checked here: `data/rules_core.json` was not in
this workspace. **This is the open question with the most riding on it**, and it is an engine
question.

Chop, meanwhile, charged in round 1 in 12 games of 12. At the start of its Movement phase 31% of
the gunline stood inside 12" of a melee unit and 84% inside that unit's Move + 12".

### 3. Two changes to `js/ai.js`, both measured, both left OFF

**H6 `standoff`.** The standoff term only costs a shooting unit for enemies inside 12" now; a
charge is declared after a move, so the distance that matters is the gap less the charger's Move.
H6 uses that, in movement and at set-up. On for the Iron Hands seat only, same 60 seeds, paired:

| | base | H6 | paired difference |
|---|---|---|---|
| Iron Hands units left | 3.15 | 5.80 | **+2.65 [+1.54, +3.76]** |
| Iron Hands VP | 36.97 | 33.53 | -3.43 [-7.41, +0.54] |
| VP margin | -42.43 | -47.17 | -4.73 [-11.28, +1.81] |
| games won | 0 | 1 | |

It survives and it does not score. That is the trade the comment in `posScore` predicted ("this AI
should be willing to trade, otherwise it never leaves its deployment zone"), now with a number on
it. **Off.**

**H7 `modelCap`.** `weaponDamage` multiplied unsaved wounds by mean Damage, as if a lascannon's six
could be spent on three Berzerkers; 05.04 loses the excess and the engine does. Every volley and
swing of those 12 games, what the model expected (capped at the wounds the target had) against
what came off:

| | n | actual / expected | with H7 |
|---|---|---|---|
| shooting into squads of 1-3 wound models | 187 | **0.54** | 0.84 |
| shooting into big or single models | 105 | 0.89 | 0.78 |
| melee into squads | 134 | 0.90 | 0.90 |
| melee into big or single models | 209 | 0.92 | 0.93 |

The estimate was nearly double the truth for exactly one case, and it is the case a gunline is
made of. H7 is E[min(Damage, wounds per model)]. On results, 60 paired games, all rules on:

| H7 on for | Iron Hands wins | VP margin, paired | Iron Hands units left |
|---|---|---|---|
| Iron Hands only | 3 of 60 | -0.15 [-6.84, +6.54] | +0.10 [-0.76, +0.96] |
| both seats | 7 of 60 | +5.77 [-0.65, +12.19] | +0.97 [+0.05, +1.88] |

A corrected estimate that barely moves the result is the pattern of the 2026-09-11 addendum (H1, H2
and H5) again: refining a choice the AI was already making is worth little. It is **off by default** because a default is earned on
`tools/duel.js` over the corpus, which this workspace did not have — `node tools/duel.js --heur
modelCap --games 600` is the run that decides it. It is the better estimate either way.

### What this says to do next, in order

1. **Level the rules.** Blessings of Khorne as written, and each opponent's army rule. Cause 1 says this
   is worth more than everything else here put together against three of the four armies.
2. **Decide the sight rule** against the text of 13.09 to 13.11.
3. Only then the policy — and by the 2026-09-11 pattern and H6/H7 above, the gains are in things the AI
   does not do at all (screening, holding a counter-charge, the faction stratagems), not in
   re-weighting what it does.

One gap in the cards: none of the 20 is Purge the Foe against Purge the Foe, which is the pairing
for four of these five opponents. Batch runs cycle all 20.

## Addendum, 2027-01-01 (later) — the sight rule was wrong, the fix is worth more than any AI change here, and H7 is null on the corpus

The whole local repository arrived the same afternoon: `data/rules_core.json`, the compendium and the
cached corpus. That closed the three things the entry above could not do. With the compendium in
place all 42 suites of `npm run test:fast` pass (the four that failed this morning needed it); with
`tests/sightrun.js` it is 43.

### 1. What the text says about sight, and what `hasLos` does

Read against `data/rules_core.json`:

- **06.01** draws line of sight between **models**, from any part of one to any part of the other.
- **13.10** makes two models unseen only if **every** line between them crosses an obscuring area
  that neither stands in. One clear line is enough.
- **04.02** requires a target to be visible **to the model that has the weapon**. Models that
  cannot see do not shoot.
- **13.09** (Hidden) and **13.11** (Solid) are read correctly as far as they go. Two small gaps, not
  touched here: Hidden is asked of the whole unit (`whollyInArea`) where the text asks it of each
  model, and Solid blocks at every height where the text stops at 3" from the ground, so a unit on
  a deck sees less through a ruin than the rules allow.

`hasLos` draws one line, unit centre to unit centre, and a unit that can see fires every model.
That is wrong against 06.01, 13.10 and 04.02 at once, and almost always in the same direction: it
denies sight the rules allow.

### 2. `Game.SIGHT = 'models'`, off by default

`js/engine.js`. Each unit gets sight points: its derived model positions (`modelPoints`), or for a
single large model its centre and eight points of its footprint, all inside its base. A unit is
visible if any point of one has a clear line to any point of the other, with 13.10's exemption
applied per point. `sightShare` is the fraction of the firer's models that have such a line;
`attackCount` scales a ranged weapon's bearers by it and the attack log says so. The AI reads the
same share in `posScore` and when it picks a target, so it does not think a squad with one model
round a corner fires ten.

Not modelled: the width of an infantry base (0.6"), other units blocking sight, and the two gaps in
section 1. It is a static, not a game option, because a recording and a save do not carry it yet;
it is for the headless tools (`--sight models` on `matchup.js` and `diagnose.js`) until they do.
With the switch off `tools/matchup.js` prints byte-identical output to the commit before.
`tests/sightrun.js` (38 assertions) works the geometry on a hand-built table.

On the same 3,362 (gun unit, enemy in range) pairs as this morning: the centre ray sees **15%**, six
single rays between model positions 24%, and the rule as built **38%**. The step from 24 to 38 is
mostly "any part of that model" for vehicles and monsters.

Iron Hands with special rules stripped, 12 games, expected wounds per shooting phase:

| round | in range | in sight, centre | dealt, centre | in sight, models | dealt, models |
|---|---|---|---|---|---|
| 1 | 67.7 | 37.3 | 16.3 | 61.7 | 24.1 |
| 2 | 83.5 | 30.6 | 15.4 | 62.6 | 26.2 |
| 3 | 56.9 | 29.5 | 11.7 | 42.6 | 19.7 |

("In range" is from the centre-ray games; it was 72.0, 78.6, 52.8 in the model-sight games.)

**A correction to the entry above.** Its table in section 2 printed 65.7 / 33.6 / 14.3, 81.8 / 24.2 /
12.5 and 51.8 / 27.2 / 11.8 for this pairing. Those three rows do not reproduce. The committed
`tools/diagnose.js` gives the centre columns here on the same seed, with this morning's data and
with today's, and so does the scratch script it was written from; the 15%, the 24% and the
calibration table reproduce exactly. Where the printed rows came from could not be traced. The
reading is unchanged: about half of what is in range is in sight, and about a fifth is dealt.

### 3. What it does to results

Chop against each list, 60 games, seed 11, the 20 published cards, the same seeds under both rules.
Win rate over decisive games with a Wilson interval; the last column is the paired shift in VP
margin toward the opponent.

**All rules as encoded**

| Chop against | centre ray | models | opponent's VP margin, paired |
|---|---|---|---|
| Iron Hands | 60-0, 100% | 53-7, **88% [78, 94]** | +14.2 [+7.2, +21.2] |
| Imperial Knights | 58-1, 98% | 53-7, **88% [78, 94]** | +20.3 [+12.6, +28.0] |
| Orks | 60-0, 100% | 53-7, **88% [78, 94]** | +17.9 [+11.0, +24.8] |
| Custodes | 58-2, 97% | 58-2, 97% [89, 99] | +9.3 [+1.7, +16.9] |
| World Eaters | 21-39, 35% | 26-33, 44% [32, 57] | -5.9 [-16.1, +4.2] |

**`--strip approx`** (no effect that is applied under a stated simplification)

| Chop against | centre ray | models | opponent's VP margin, paired |
|---|---|---|---|
| Iron Hands | 51-9, 85% | 40-20, **67% [54, 77]** | +12.3 [+4.0, +20.6] |
| Imperial Knights | 46-13, 78% | 31-29, **52% [39, 64]** | +16.3 [+7.8, +24.7] |
| Orks | 48-9, 84% | 34-21, **62% [49, 73]** | +15.8 [+8.0, +23.6] |
| Custodes | 45-14, 76% | 43-16, 73% [60, 83] | +0.2 [-12.3, +12.7] |
| World Eaters | 22-38, 37% | 27-33, 45% [33, 58] | -5.1 [-18.0, +7.9] |

**`--strip fx`** (core rules and weapon profiles only)

| Chop against | centre ray | models | opponent's VP margin, paired |
|---|---|---|---|
| Iron Hands | 48-11, 81% | 40-20, **67% [54, 77]** | +11.6 [+3.9, +19.3] |
| Imperial Knights | 31-29, 52% | 26-33, 44% [32, 57] | +7.5 [+0.1, +15.0] |
| Orks | 47-13, 78% | 46-12, 79% [67, 88] | +3.4 [-3.8, +10.6] |
| Custodes | 40-20, 67% | 41-18, 69% [57, 80] | -5.4 [-16.1, +5.3] |
| World Eaters | 22-37, 37% | 31-29, 52% [39, 64] | -7.3 [-17.3, +2.8] |

Pooled over the four opponents that are not World Eaters, 240 games a cell:

| | centre ray | models |
|---|---|---|
| all rules | 98.7% [96, 100] | 90.4% [86, 94] |
| `--strip approx` | 80.9% [75, 85] | **63.2% [57, 69]** |
| `--strip fx` | 69.5% [63, 75] | 64.8% [59, 71] |

(The all-rules centre column is this morning's, re-run on the repository's own built data: the same
five scores.)

Three readings.

1. **The sight rule is worth about 10 points of win rate against the three armies that shoot with
   all rules on, and 18 to 26 with the simplified army rules off.** The paired VP margins separate
   from zero for Iron Hands, Knights and Orks under every rule set but one (Orks with
   `--strip fx`). Against Custodes, who fight, the win rate does not move. That is the size H6 and
   H7 were looking for and did not find: it was in the engine.
2. **The two causes stack.** Neither fix alone brings Chop below 80% against these four; together
   they bring it to 63%, and the pairings spread out the way pairings do (52% into Knights, 73% into
   Custodes) instead of all reading 100.
3. **It is still not a forecast.** `--strip approx` leaves Chop with no Blessings of Khorne at all
   and leaves every opponent without its army rule, and the AI on both sides is the same greedy one.
   63% is what is left when the two known distortions are removed, not what Chop does at a table.

### 4. H7 on the corpus: null

`node tools/duel.js --heur modelCap --games 600 --workers 2`, eight corpus lists, the 20 cards, real
primaries for all eight:

| | W-L-D | win rate, decisive | total VP differential |
|---|---|---|---|
| H7 `modelCap` | 304-286-10 | 51.5% [47.5, 55.5] | -0.38 [-3.76, +3.00] |
| A/A control (`--heur off`) | 305-292-3 | 51.1% [47.1, 55.1] | +0.49 [-2.88, +3.85] |

H7 is not separated from the baseline and sits on top of the A/A control. **It stays off.** It is
the better estimate and it does not make the AI win, which is the 2026-09-11 pattern a fourth time.
(H6 was not duelled: the paired run above already said it survives and does not score.)

### What this says to do next

1. **Make the sight rule a game option** carried by the recording and the save, then decide whether
   it becomes the default. Every number in this file was measured under the centre ray, so the
   default is a decision about the ledger, not only about the engine.
2. **The army rules, as written.** `data/pdf/` holds the faction packs, so Blessings of Khorne and
   each opponent's army rule can be encoded from the source instead of stripped. Each
   needs state the effects table does not have (a roll each round, a target chosen each turn).
3. The policy, after both. The gains are still in what the AI does not do at all.

## Addendum, 2027-01-01 (evening) — what a real game looks like, three things the AI never did, and transports broken three ways

The ask changed from "who wins" to "does it play like two people": AI against AI, watchable on the
3D table, as the ground a learned policy is later trained and judged on. A win rate cannot say
that, so this entry adds the instrument first.

### 1. `tools/playstyle.js`: the shape of a game, beside one real one

It plays the same games `tools/matchup.js` does and reports, per side: what is held in reserve
and when it arrives, what is embarked and whether it gets out, the round of the first charge and
how many units charge each turn, how much of an army stands in the open or inside a likely
charge after its first move, units lost and VP by round, and stratagems used.

The last column is **one** real game between two experienced players, read off its published
commentary: World Eaters against Adeptus Custodes, both Purge the Foe, "40k in 40m", Play On
Tabletop, 17 November 2026. It finished 58-57. It is a yardstick for order of magnitude, not a
distribution; `REF` in the tool says where each number comes from. In that game the melee army
held its two hammer units off the table, kept its Berzerkers in their Rhino until the turn they
charged, made no charge in round 1 and three in round 2, used Rapid Ingress, and scored more from
secondary cards (30) than from the primary (27).

### 2. Transports were broken three ways

1. **In the data.** The engine knows a transport by one sentence ("...has a transport capacity of
   N ..."). The six-army pack carried the TRANSPORT keyword and not the sentence, so ten Rhinos,
   Impulsors and rigs were ordinary vehicles and their squads walked. `tools/pack_transports.js`
   copies the sentence from the compendium; it changed 10 of 81 datasheets and nothing else.
2. **In the AI.** With the data right, Chop's squad of eleven embarked and **never got out**: no
   disembark in 12 games of 12. `takeDisembark` tried sixteen spots 1.8" and 2.7" from the
   transport's centre, a squad that size is wider than that, and `disembarkLegal` refused all
   sixteen. It is a fault of big squads only: in ten corpus games the 21 embarked squads, which
   are smaller, made 20 Tactical and 1 Rapid disembark with the switch off, and none was aboard
   at the end.
3. **In the engine.** `Game.packUnit` wrote a transport's `cargo` and a passenger's `embarkedIn` as
   live objects. They point at each other, so the first undo snapshot or autosave taken with
   anything embarked threw "Converting circular structure to JSON". Found by letting the AI play
   on the game screen. Packed by uid and re-linked now, as a leader and its bodyguard are.

### 3. H8 `ride`, H9 `stage`, H10 `ingress`, and `pvp` for all three

Per seat, default off, in `js/ai.js`. `tests/pvprun.js`, 46 assertions.

- **H8 `ride`.** A spot that fits, and 18.04 read for what each mode is for: a melee squad takes a
  Tactical Disembark (before its transport moves, so it may still move and charge) when that puts
  a likely charge on something worth charging, and rides until then; a shooting squad gets out
  where it can shoot. A loaded transport is drawn toward what its passengers want to reach.
- **H9 `stage`.** A melee unit was paid for standing within 12" of a target and charged nothing for
  standing where an enemy would charge it first. It now weighs the charge it can make next turn
  (it moves, then charges) against the one each enemy can make on it in between.
- **H10 `ingress`.** 15.07, which H5 left out for want of "a reason to prefer the opponent's turn".
  The reason is the charge: arrive in your own Movement phase and the charge is a nine; arrive at
  the end of theirs and you move first. One melee unit, 1 CP, where its next charge is likely.
- **A unit's role** is judged by what it deals (`AI.fights`), not by its longest gun. The old test
  calls a Custodian with a 24" spear a gun unit. H8 to H10 use the new one; nothing older moved.

With every switch off, `tools/matchup.js` prints byte-identical output to the commit before.

### 4. What it did

Chop against each list, 60 games, seed 11, sight between models, `--strip approx`, the pack with its
transports. Behaviours off, then on for **both** sides, the same seeds.

| Chop against | off | on, both sides | opponent's VP margin, paired |
|---|---|---|---|
| Orks (three loaded rigs) | 39-20, 66% [53, 77] | 20-40, **33% [23, 46]** | **+14.9 [+7.1, +22.7]** |
| Custodes | 38-22, 63% [51, 74] | 33-26, 56% [43, 68] | +7.3 [-7.0, +21.5] |
| Iron Hands | 35-25, 58% [46, 70] | 40-20, 67% [54, 77] | **-11.5 [-20.4, -2.6]** |
| World Eaters | 27-32, 46% [34, 58] | 27-33, 45% [33, 58] | +2.5 [-7.4, +12.5] |
| Imperial Knights | 23-36, 39% [28, 52] | 24-35, 41% [29, 53] | -7.3 [-17.0, +2.4] |

Pooled over the four that are not World Eaters: 56.7% [50, 63] off, **49.2% [43, 55]** on. The
Orks pairing turns over: an army that exists to deliver squads by transport was being played
with its squads locked inside.

On the corpus, `node tools/duel.js --heur pvp --games 600 --workers 2 --sight models`:

| | W-L-D | win rate, decisive | total VP differential |
|---|---|---|---|
| `pvp` (H8 + H9 + H10) | 311-281-8 | 52.5% [48.5, 56.5] | +2.90 [-0.50, +6.29] |
| A/A control | 315-278-7 | 53.1% [49.1, 57.1] | +0.31 [-2.93, +3.55] |

**Null.** But read the sample: of the eight lists the duel draws, **one** owns a transport and four
own a melee unit that can Deep Strike, and the corpus squads already got out of their transports
(section 2). The duel can see little of H8. H8, H9 and H10 were not duelled singly. **All stay off
by default**; H8's search for a spot that fits is a repair rather than a heuristic and is the part
to make a default once a sample with big embarked squads in it says so. (The two A/A controls of today read
51.1% and 53.1%. Each includes 50; both above it is worth a third run before it is called noise.)

The shape, Chop (A) against Custodes (B), 20 games, beside the real game:

| | off: A, B | on: A, B | real: WE, Custodes |
|---|---|---|---|
| embarked after own turn 1 | 0.9, 0 | 0.1, 0 | 1, 0 |
| arrivals by Rapid Ingress | 0, 0 | 1.0, 1.0 | 1, 1 |
| first charge, battle round | 1.7, 1.4 | 1.3, 1.2 | 2, 1 |
| games with a charge in round 1 | 50%, 70% | 75%, 80% | no, yes |
| inside a likely charge after own turn 1 | 55%, 73% | 46%, 70% | |
| final VP | 67, 42 | 57, 47 | 57, 58 |
| mean winning margin | 32 | 27 | 1 |

Two readings. The score now builds the way the real one did. And the opening got **less** like a
real game, not more: with squads able to leave their transports and units staged to strike, three
games in four have a charge in round 1, where the real melee army made none. Staging cannot fix
that, because it starts from where the armies were set up, and both AIs set up at the front of
their zones (median 15" apart, the morning's entry). **Deployment is the next thing**, and after it
the secondary cards, which the real players scored 25 and 30 from.

### 5. The sight rule is now a setting of the game

`new Game({ sight: 'models' })`. A game that names a rule carries it through `serialise` and onto
its recording (`config.sight`), and `tools/build_demos.js` replays under it; `tests/recrun.js`
holds that a tape replayed under the other rule does not reproduce. A game that names none follows
`Game.SIGHT`, so `--sight models` on the tools works as it did. `tools/duel.js` takes `--sight` too.
Battle Setup has a "Sight between models" box and the battle screen an "AI stages" box
(`AI.CFG.pvp`), both off until ticked. The default is still the centre ray: that decision is
about this ledger and is not made here.

### What this says to do next

1. **Deployment.** Hammer units back and out of sight, screens forward, measured on
   `tools/playstyle.js` (charges in round 1) and on the duel.
2. **The army rules, as written**, from the faction packs in `data/pdf/`.
3. **Secondary cards as a plan**, not a by-product.
4. Then the learned policy. `js/env.js` is the environment, `tools/playstyle.js` is the check that
   what it learns is the game and not an exploit of the simulator, and every item above is
   something it would otherwise learn to exploit.

## Addendum, 2027-01-01 (night) — set-up, the cards in hand and the re-roll; and the set-up that looked right and lost

The evening entry ended with a list: deployment first, the cards as a plan third. This entry does
both and adds the Command Re-roll H5 left out. Two of the three hold up. The first version of the
third, deployment, is the most instructive result of the day, because it was the one that looked
most like a player and it lost.

### 1. Three changes outside the AI, none of which moves a seeded game

- **The roll for first turn now comes before scout moves** (`Game.beginBattle`). It came after.
  24.32 places a scout move in the step for pre-battle abilities and says nothing about the roll,
  and the mission sequence is not among the 129 sections in `data/rules_core.json`, so the order is
  taken from play: in the reference game both players scouted already knowing who had the first
  turn, and that is most of what a scout move is decided on. **This is sourced from a recording,
  not from text, and wants checking against the mission sequence when it is transcribed.** A scout
  move rolls nothing, so the dice are drawn at the same point in the stream either way.
- **`g.scoutChooser(u)`**: a driver may say where a unit scouts to. `false` is "stay", a point is
  tried, and no chooser, no answer, or a point the rules refuse all fall through to what the engine
  has always done (every scout straight at the nearest objective).
- **`SECONDARY.compile` remembers** each clause it has matched. Asking what a card would pay from
  every square a unit might stand on re-matched each clause against about forty patterns each
  time.

With every switch off, `tools/matchup.js --a chop --b knights_freeblade --games 6 --seed 3` prints
the same bytes as before the branch.

**Found, and fixed only on the AI's side: the engine does not hold set-up to the zone.**
`Game.deployUnit` tests the unit's centre. The rule is wholly within, and the old AI sets its
forward units up on the front edge, so they stand half outside: in the one set-up
`tests/decrun.js` prints, four units of five. It also costs those units their scout move, because
`canScout` (24.32) does ask for the whole footprint. A new switch, `zone`, makes the AI set up
wholly inside. The engine's looser test is left alone here because tightening it moves every
seeded game in this ledger, and that wants its own entry.

### 2. H11 `deploy`

What a player does at set-up and the policy did not. `deploy` implies `zone`.

- **Order.** Units went down in roster order. Now the cheapest goes first and what the AI values
  most goes last, with the most of the enemy on the table to read.
- **Sight.** `exposure(g, u)` is the share of the enemy's deployment zone that can see a place
  (24 look-outs; nearer ones count for more; 13.09 Hidden is the engine's test). At set-up that
  zone is all that is known about where most of the enemy's guns will be. A unit pays for it by
  what it is worth and by `gunShare`: how much of the enemy army's damage is dealt at range, read
  off the whole roster, which is open before a model is set up. Against an army of axes, standing
  in the open costs about a seventh of what it costs against a gun line.
- **What is already on the table**: guns that can see and reach the place, and, for a unit that
  does not itself fight, charges.
- **Scout moves**, chosen by the same score once the first turn is known: a charge the scout can
  make first is paid for, a charge the enemy can make first is charged for.

It was built twice. The first version also charged every unit, fighters included, for every
enemy charge and gun already on the table at the weight H9 uses in the game, and paid melee
units for targets in reach. The second, which is what is in the tree, is the old `placeScore`
with the four things above added to it, so the old forward pressure is kept. Section 5 has what
happened to each.

### 3. H12 `cards`

The cards in hand were scored when they happened to be true. Now they are asked. Every question
goes to `SECONDARY.scoreCard`, the function the engine itself scores with, so there is no second
copy of any card's wording in `js/ai.js` to drift from the first:

- **A square**: what the position cards would pay with this unit standing here, at the end of our
  turn and (at 0.6) of theirs.
- **An objective**: what the hand pays with it held, less what it pays without. A card about one
  named objective raises that objective and no other, and nothing in the AI knows which card
  that is.
- **A kill**: what the hand pays with this unit among the turn's kills, less what it pays already.
  So a tactical card that wants one character is worth nothing on the second, and the fixed
  version of the same card, which pays for each, is worth the same on every one.
- **An action**: the AI has always started an action it found itself able to. It never went
  anywhere to be able to. Now the action system is asked whether this unit could start one from
  here, and the answer is worth more to a cheap unit than to one with better things to do.

Two cards pay only once several units are in place (a presence in three table quarters; more
units than the enemy in no man's land), so the first unit to go gets partial credit. That counting
is the only card logic restated in the AI. The list of position cards (`CARD_POS`) is there only
to save work, and `tests/decrun.js` checks it against the cards: a card outside it whose score
moves when a unit is moved fails the suite.

### 4. H13 `reroll`

15.02, the first of the five stratagems H5 left out for want of "a hook at the moment of a roll".
`takeCharge` makes the roll, so the hook is there. A charge that was worth making
(`REROLL_WORTH`), reached nothing, and needs no more than an 8 is rolled again for 1 CP.

### 5. What it did

On the corpus, 8 lists, published boards, sight between models. Every row has H8-H10 on for
**both** seats (`--base ride,stage,ingress`) and the named switches on for one, so each is the new
thing against this evening's policy and not against the old one.

| one seat also has | games | W-L-D | win rate, decisive | total VP | primary VP |
|---|---|---|---|---|---|
| `deploy` (first version) + `cards` + `reroll` | 600 | 243-354-3 | **40.7% [36.8, 44.7]** | **-7.22 [-10.76, -3.67]** | **-5.74 [-8.29, -3.18]** |
| `cards` + `reroll` | 300 | 165-134-1 | 55.2% [49.5, 60.7] | +3.08 [-2.16, +8.31] | +0.78 [-2.90, +4.45] |
| `deploy` (second version) | 300 | 130-164-6 | **44.2% [38.7, 49.9]** | **-8.72 [-13.93, -3.51]** | **-6.29 [-10.01, -2.57]** |
| `deploy`, both seats with `zone` | 300 | 137-162-1 | 45.8% [40.3, 51.5] | -3.78 [-8.76, +1.19] | -3.43 [-6.99, +0.13] |
| `zone` | 300 | 148-151-1 | 49.5% [43.9, 55.1] | -1.89 [-6.91, +3.13] | -1.96 [-5.55, +1.63] |

No new A/A control was run; the evening's, under the same sight rule, read 53.1% [49.1, 57.1].

**`deploy` loses, and it loses on objectives.** The first version lost outright. One pairing, 20
games, with the switch on for one army at a time, says how: Chop alone with it on went from 15-4
to 9-10, its units out of its own zone after its first turn from 59% to 41%, its primary from 50
VP to 35. It had set a melee army up at the back of its zone. Custodes alone with it on went from
4 wins to 9, so it is not that the score is wrong for everyone; it is wrong for the army that has
to cross the table. The second version keeps the old forward pressure and does not charge a
fighter for standing near a fighter, and still reads 44.2%. Against an opponent that is also set
up legally it reads 45.8% [40.3, 51.5], which 300 games do not separate from even; but three duels
lean the same way and the primary differential leans with them. **`deploy` stays off and is not
part of `pvp`.**

**Being legal costs nothing that 300 games can see.** `zone` alone against an opponent standing
half outside its zone: 49.5%. It goes into `pvp`, because it is the rule.

**`cards` and `reroll` are not worse and are not shown to be better**: 55.2% [49.5, 60.7] against
an A/A of 53.1%. They go into `pvp` on what they do to the shape of a game, below, and on being
things a player does. They were not duelled apart.

So `pvp` is now H8, H9, H10, H12, H13 and `zone`. Chop against Custodes, 20 games, both sides,
beside the real game (`tools/playstyle.js`):

| | H8-H10 (evening) | `pvp` now | the real game |
|---|---|---|---|
| nearest enemy at set-up, median unit | 15.8", 14.6" | 19.3", 16.4" | |
| games with a charge in round 1 | 70%, 70% | 65%, 60% | no, yes |
| inside a likely charge after own turn 1 | 42%, 67% | 36%, 55% | |
| Command Re-rolls, a game | 0, 0 | 0.7, 2.4 | used by both |
| stratagems, a game | 8.4, 7.3 | 8.3, 8.3 | about 10, 11 |
| VP from secondary cards | 19, 12 | 20, 16 | 30, 25 |
| final VP | 69, 39 | 63, 48 | 57, 58 |
| units left | 4.2, 1.6 | 3.0, 2.5 | 5, 1 |

The score, the cards' share of it and stratagem use move toward the real game, and units left
moves away from it. None of them gets there: the cards still pay two thirds of what two players
took from them, most games still open with a charge, and the winner's margin is still 39 VP where
the real game's was 1.

Chop against each list, 60 games, seed 11, `--strip approx`, both sides, the same seeds as the
evening's table:

| Chop against | H8-H10, both sides | `pvp` now, both sides |
|---|---|---|
| Orks | 20-40, 33% [23, 46] | 22-36-2, 38% [27, 51] |
| Custodes | 33-26, 56% [43, 68] | 32-28, 53% [41, 65] |
| Iron Hands | 40-20, 67% [54, 77] | 45-15, 75% [63, 84] |
| Imperial Knights | 24-35, 41% [29, 53] | 30-30, 50% [38, 62] |
| World Eaters | 27-33, 45% [33, 58] | 34-24-2, 59% [46, 70] |

Pooled over the four that are not World Eaters: 49.2% [43, 55], now 54.2% [48, 60]. In no pairing
is the game-for-game difference in who wins separated from zero.

### 6. What the set-up result says about the simulator

This is a reading, not a measurement. Hiding at set-up is what a player does because exposed
units get shot off the table before they act. In this simulator they mostly do not: the (later)
entry found about a fifth of the wounds a gun line has in range are dealt, and nothing here yet
plays an army's own rules. Meanwhile primary is scored by standing on objectives, and a unit that
starts out of sight starts further from them. So hiding pays its price in
full and buys little. If that is right, the fault is in what the table punishes, not in the idea,
and **a policy trained here would learn not to hide either**: which is the case for fixing the
environment before training on it. The `deploy` duel is now the test for that: when shooting is
what it is on a table, this row should turn.

The first version failed for a second reason that is the AI's own. It knew a unit could be
charged and did not know a unit could be screened, so the only answer it had to an enemy's reach
was distance. A player's answer is a cheap unit in the way.

### Not done

- `cards` and `reroll` were duelled together, not apart; `deploy`'s parts (order, sight, scouts)
  were not separated.
- No A/A control on this tree.
- The reference is still one game.
- The order of the first-turn roll and scout moves is taken from that game, not from text.

### What this says to do next

1. **Shooting as it is on a table**: the army rules as written, from the faction packs in
   `data/pdf/`. Then re-run the `deploy` row.
2. **Set-up wholly within the zone in the engine**, for every driver, with the ledger's seeded
   numbers re-run on it.
3. **Screens**: a unit that stands where an enemy's charge would have to go.
4. Then the learned policy, as before.


## Addendum, 2027-01-01 (late night) — the army rules, played

Every entry above ends a table with "no army has its army rule". One was approximated in the army
file as always on (Blessings of Khorne: Sustained Hits and Lethal Hits, every round); the other
four were recorded as "left out: needs a decision each turn", and so were six detachment rules.
A rule that needs a decision each turn is most of what playing an army is. This entry puts them in.

### 1. Where the rules came from, and what wants checking

The faction packs in `data/pdf/` supplement each codex: detachments, datasheets and amendments.
They do not print the army rules. The compendium carries each faction ability's name with no
text. So the mechanics were read from the published rules for the edition, online, and coded from
that reading; no rule text is in the tree.

- **The dice four of the six Blessings cost** are not in any text source that could be fetched
  (the rules page shows them as pictures). They are taken from reviews of the codex that
  introduced them, which agree with each other and with the one worked example the rules give,
  and the faction pack's single amendment (what Unbridled Bloodlust does) is applied. **This is
  the one set of numbers here that is second-hand. Check it against the codex**: a double of any
  value, 2+, 3+, then a double 4+ or any triple, a double 5+ or a triple 2+, a double 6 or a
  triple 3+, in the order the gifts are printed.
- **Space Marines.** The faction pack in `data/pdf/` (August) still tags datasheets with the old
  army rule. The December data the archetype lists were built from has Combat Doctrines on every
  datasheet, and the lists are December lists, so Combat Doctrines is what is played.
- **The war cry** says "the Command phase" and not "your": it is offered at the start of either
  player's, and it lasts to the end of the turn after.

### 2. `js/armyrules.js`

The same shape as `js/actions.js`: explicit, one small function per rule, no interpreter.

A game plays army rules only when it is created with `armyRules: true` (`--rules written` on
`matchup.js`, `playstyle.js` and `duel.js`; the **Army rules** box on Battle Setup). Then
`g.rules` holds the state, it is saved and loaded with the game and named on the tape, and the
engine calls in at the moments the rules name: before the roll-off, at the start of each battle
round, at the start of each Command phase and Fight phase, when a unit is selected to shoot or
fight, at each advance and charge roll, at each save, at each kill, at the end of each turn and
round. Without it `g.rules` is null, every one of those calls is behind `if (this.rules)`, no
extra die is rolled, and `tools/matchup.js --a chop --b knights_freeblade --games 6 --seed 3`
prints the same bytes as before the branch.

Who has a rule is read off the datasheets, which is how the rules say it: a unit has the army
rule if it lists that faction ability.

The dice effects (a granted weapon ability, a re-roll, a modifier) go through the effect system
that was already there. `ARMY_RULES.fx(def)` gives each datasheet its rule's effects, and each
waits on a `state` that only a game with army rules can have. Two consequences. The AI's damage
estimate sees a gift or a stance the moment it is switched on, with no second copy of what it
does. And the army file's "always on" stand-ins for Blessings of Khorne and Vessels of Wrath are
switched off in a game that plays the real rules, so the same army file serves both.

| Army | Played | Not played |
|---|---|---|
| World Eaters | the roll of eight dice each battle round and the up to two gifts they buy; an extra die for each kill by a unit with an icon; the dice a model on the table lets you roll again; all six gifts, including models slain in melee fighting on a 4+; the Vessels of Wrath choice each time a champion fights | Angron returning on a triple 6 |
| Orks | advance re-rolls; riled up (5+ invulnerable save, every gun an Assault weapon, a charge after an advance); the war cry; the two leaders in the list who rile units; Blitz Brigade; the Flyboyz hit bonus | riling by a leader arriving from reserves; aircraft outside the reserves limit |
| Adeptus Custodes | units readied each Command phase; Calistus (its Move in Solar Watch), Salvus, Dacatarai, Kaptaris, Rendax; the ward against mortal wounds; Solar Watch's charge after a fall back | Conservai; moving through models; Lions of the Emperor |
| Imperial Knights | the oath: three deeds, three qualities, honour and its command points; Freeblade Company | Super-heavy Walker; Bondsman abilities |
| Space Marines | the three doctrines, once each; Medusa's Wrath; Phobos units shooting without losing Hidden | a doctrine for one vehicle from an enhancement; the Phobos D6" move |

`node tools/fx_report.js` prints the same, rule by rule, with a new status, `played`.

Readings taken where the engine cannot do what the table does: which model of a unit died is not
tracked, so each model that fights on under Total Carnage swings the unit's own best melee weapon;
a re-roll that may be spent on a hit or a wound or a damage roll is kept for a wound unless the
weapon has two attacks or fewer or does 3 or more damage; a wagon re-rolls a charge only when the
roll reached nothing, and 15.02 then refuses to roll it a third time.

### 3. Who chooses

Each choice is put to a chooser as a question. `js/ai.js` installs itself as the chooser, and it
answers the way the rest of that file works: by asking the engine what the dice would do with the
choice made and without it.

- **Blessings.** Every pair the dice can pay for is tried: the gifts are switched on, the
  expected melee of each unit likely to fight this round is re-read, and the pair worth most is
  taken. So it takes Warp Blades against a tank and not the gift that only works on infantry,
  without a line that says so. Dice are rolled again only when the roll does not already buy the
  best pair there is, and then the loose ones, lowest first.
- **The war cry** is spent in the turn it turns the most advances into charges; by the third
  round on less, by the fourth on anything. The player going second may shout in the first
  player's Command phase, which puts the save in their turn and the charge in its own.
- **Stances.** At the start of the Fight phase each is priced: damage gained, or damage not
  taken. Rendax is kept for the moment the unit is selected to fight. Calistus is taken in the
  Movement phase when its 2" turns a hope of a charge into a likelihood.
- **The oath.** Martial valour; the deed is a character a Knight's guns can remove, else the
  table.
- **Doctrines.** Tactical when gun units are stuck in melee, Assault when it buys charges,
  Devastator when two or more gun units are an advance short of a target.

The AI's movement now weighs an advance as the longer move it is when a rule makes it free, and
falls a gun unit back when a rule lets it shoot afterwards.

One thing had to change for any of this to work. `weaponDamage`, the AI's estimate, read
Strength, AP and granted abilities and **nothing else**: not a modifier to the hit or wound roll,
not a re-roll. Two of the Custodes stances are nothing but those, so the AI priced them at zero
and never took them. It reads them now **in a game that plays army rules only**. Reading them
everywhere is right and moves every seeded game, so it is a change for its own entry.

**Found, not fixed:** `applyDamage` does not apply Feel No Pain to mortal wounds at all. In a game
with army rules the better of the unit's Feel No Pain and the Custodes ward is applied to them;
without, the old behaviour stands.

**A human player does not choose yet.** In the browser the AI makes these choices for both seats
and the log says what it chose.

### 4. What it did

Chop against each list, 60 games, seed 11, sight between models, `--strip approx`, `pvp` on for
both sides, the same seeds with and without `--rules written`:

| Chop against | no army rules | army rules played | opponent's VP margin, paired |
|---|---|---|---|
| Custodes | 32-28, 53% [41, 65] | 48-12, **80% [68, 88]** | **-23.0 [-34.8, -11.1]** |
| Imperial Knights | 30-30, 50% [38, 62] | 38-22, 63% [51, 74] | **-10.9 [-21.3, -0.5]** |
| Orks | 22-36-2, 38% [27, 51] | 32-27-1, 54% [42, 66] | -6.2 [-14.7, +2.4] |
| Iron Hands | 45-15, 75% [63, 84] | 40-19-1, 68% [55, 78] | +6.3 [-3.2, +15.8] |
| World Eaters | 34-24-2, 59% [46, 70] | 28-30-2, 48% [36, 61] | +7.4 [-3.2, +17.9] |

Pooled over the four that are not World Eaters: 54.2% [48, 60] without, **66.4% [60, 72]** with.

**The World Eaters rule is worth more here than any of the others.** Under `--strip approx` Chop
had no Blessings at all; now it buys two gifts a round, and against a Custodes list of few
expensive infantry the gifts are exactly what that list fears. Custodes get stances worth a
re-roll of 1s or a -1 to be hit on one unit at a time. That is the direction the rules point, and
whether it is the size is not known: the same pairing in the one real game on record ended 58 to
57 for Custodes, and here the scorecard moved AWAY from it.

Chop against Custodes, 20 games, beside the real game:

| | no army rules | army rules | the real game |
|---|---|---|---|
| won | 12, 8 | 16, 4 | 0, 1 |
| final VP | 63, 48 | 74, 35 | 57, 58 |
| VP from secondary cards | 20, 16 | 24, 12 | 30, 25 |
| games with a charge in round 1 | 65%, 60% | 65%, 50% | no, yes |
| stratagems, a game | 8.3, 8.3 | 8.0, 7.5 | about 10, 11 |
| units left | 3.0, 2.5 | 4.0, 2.0 | 5, 1 |
| mean winning margin | 39 VP | 55 VP | 1 VP |

Two readings, neither settled. The rule may simply be this strong in this pairing and the real
game one result of many. Or the AI plays the Custodes army worse than it plays the World Eaters
army: the Custodes list's answer to a melee army is to shoot it, fall back and charge again, and
lift its Terminators off the table, and the last of those is not played and the first two the AI
does badly.

**Hiding at set-up, asked again.** The night entry said to re-run `deploy` once shooting was what
it is on a table. On the corpus that cannot be done yet: of the eight lists `tools/duel.js` draws,
one has an army rule this file plays. So it was asked of Chop against the two gun lists, army rules
on, `pvp` both sides, `deploy` on for Chop alone, 60 games:

| Chop against | `deploy` off | `deploy` on, Chop only | Chop's best third in the open at set-up |
|---|---|---|---|
| Iron Hands | 43-14, 75% [63, 85] | 37-23, 62% [49, 73] | 75% to 28% |
| Imperial Knights | 34-26, 57% [44, 68] | 33-24, 58% [45, 70] | 48% to 10% |

It hides what it is told to hide and it does not win more for it. `deploy` stays off. The army
rules added re-rolls to two gun lists; they did not make standing in the open cost what it costs.

### Not done

- The corpus: the rule is read off faction abilities, and of the eight duel lists one names an
  ability this file knows. Five armies have rules here; there are more than twenty.
- No duel on this tree, for that reason, and no new A/A control.
- The Blessings' dice costs against the codex (section 1).
- A picker for a human player.
- Everything in the "Not played" column.

### What this says to do next

1. **Play the Custodes list properly** before believing 80%: fall back and charge with Solar
   Watch, Terminators back into reserves, and the AI shooting a melee army on the way in.
2. **The AI's estimate reading hit modifiers and re-rolls everywhere**, with the ledger's seeded
   numbers re-run on it. It is wrong without them in every game, not only these.
3. **Feel No Pain against mortal wounds**, the same way.
4. The other armies' rules, starting with the ones the corpus draws.
5. Then set-up in the engine, screens, and the learned policy, as before.

## Addendum, 2027-01-02 — the December update

The owner pointed out that Space Marines had a big update and that there was a December dataslate.
Both were true and the simulator was behind both, in ways the last addendum did not say. This one
says which, brings it up to date, and measures it.

### 1. What the simulator was built on

| Thing | Built on | Current |
| --- | --- | --- |
| Datasheets for the six lists | a community export stamped 4 December 2026 | the 9 December update, five days later |
| Army and detachment rules in `js/armyrules.js` | the rules pages as read on 1 January 2027 | the same: already December |
| Faction packs in the owner's `data/pdf/` | July and August 2026 | packs dated 9 December 2026 |
| Core rules | the rulebook as launched | rules site v1.7, 9 December 2026 |
| Points of the five opponent lists | whatever each list cost when it was played | Munitorum Field Manual, 9 December 2026 |
| The 20 layout cards | the owner's own transcriptions, summer 2026 | Event Companion v1.4, 9 December 2026, which redrew 26 of the 45 cards |

The Space Marines update is their October codex: Combat Doctrines in place of the old army rule,
which is what the last addendum played, so that part was right. The December update is the rest.
Its source here is the publisher's own update log, read on its rules site for each of the five
armies and for the core rules. Points are second-hand: two trackers that agree for Orks, Custodes
and Knights, the owner's own list export for World Eaters, and one tracker alone for Space
Marines, which is the army whose points moved most.

**Missed last time, and not the update's fault:** three of the codex armies (Orks, Custodes, Space
Marines) already paid a Command point each battle round for a living Warlord under their own
names for it. The last addendum played none of them.

### 2. What December changed, and what was done about each

| Change | In the engine |
| --- | --- |
| A Warlord with Strategic Commander earns 1 CP at the start of each battle round, and not while destroyed. Added to Angron and the Lord on Juggernaut, and to most big Knights | **played**, with army rules on, under all four names the ability has. The list has to name its Warlord. Paid in reserves |
| 13.09: a model can be hidden in an area with light terrain, not only dense | **played**, behind the new setting |
| 24.18: a weapon that ignores cover does nothing to a unit with Stealth | **played**, behind the new setting |
| Knight Errant and Knight Paladin: more attacks on the chainsword and the gauntlet, both profiles | **data**: 4 and 12 become 5 and 15; 4 and 8 become 5 and 10 |
| Points | **data**, and see 3 |
| 17.01: monsters and vehicles pass through friendly monsters and vehicles | already so: friendly units never blocked a path here, which was generous before and is right now |
| 17.03: blast weapons cannot pick an engaged monster or vehicle | already so, from an earlier ruling |
| 18.05: an emergency disembark sets up within 3" of the wreck if it can | already so in effect: the engine takes the nearest open spot |
| 24.35: a super-heavy walker passes through enemy monsters and vehicles, not Titanic ones; the Mobile choice costs D3 mortal wounds on a 1 | passing through: already so, and too generous by the Titanic exception. The Mobile choice: not played |
| Code Chivalric pays 1 CP, or 2 if rolled for | already so: the last addendum read the December wording |
| 12.08 consolidation, 09.07 desperate escape, unit splitting, solid terrain, drawing a line | not played, or no such decision in the engine |
| Tactical Leader in place of older discounts | no unit in the six lists has it |
| Determined Acquisition scoring | the card is the owner's transcription and is not in the tracked tree; it needs the two new conditions written into it on the laptop. No matchup here uses it |
| 26 of 45 layout cards redrawn | **not done.** See "Not done" |

The setting is `slate`: `null`, the default, is the rulebook as launched, and every number in this
ledger before today was played at it; `'dec2026'` is the update. It is a tick box on Battle Setup
and `--slate dec2026` on the tools, it is saved with a battle and written on a recording. With it
off and the old army data, output is byte-identical to before (checked twice on the usual six
games, and the first four games of last night's Knights run come back to the point).

### 3. The lists are no longer legal, so they were cut

Chop was built on December points and is 2,000 exactly. The other five were not.

| List | At December points | Cut to fit | Now |
| --- | --- | --- | --- |
| Iron Hands gunline | 2,235 | one Storm Speeder Thunderstrike and one Impulsor | 1,990 |
| Top World Eaters list | 2,060 | the Jakhals | 1,995 |
| Custodes, bikes and dreadnoughts | 2,055 | the Witchseeker Squad | 1,995 |
| Orks, rigs and planes | 2,025 | the enhancement on the third Kill Rig | 1,995 |
| Imperial Knights, Freeblade | 2,000 | nothing | 2,000 |

**These cuts are mine, not a player's.** Each is the smallest cut that fits and keeps the list's
detachments. A real player would rebuild, and after a 235-point rise the Iron Hands player would
rebuild a lot. The honest fix is lists taken from events played after 9 December. The army data
before this change is kept beside the new file as `armies.2026-12-04.json` and reproduces every
earlier number with `--file`.

### 4. What it did

Chop against each list, 60 games, seed 11, model sight, both seats `pvp`, army rules on. "Before"
is last night's table. "December" is the new data with the setting on.

| Chop against | Before | December | Opponent's VP margin, paired on the same seeds |
| --- | --- | --- | --- |
| Iron Hands | 40-19-1, 68% | 50-9-1, **85%** [73, 92] | −23.0 [−32.5, −13.4] |
| Custodes | 48-12, 80% | 48-11-1, **81%** [70, 89] | −2.9 [−15.9, +10.1] |
| Imperial Knights | 38-22, 63% | 34-25-1, **58%** [45, 69] | +4.9 [−3.6, +13.3] |
| Orks | 32-27-1, 54% | 28-32, **47%** [35, 59] | +2.3 [−3.8, +8.5] |
| World Eaters | 28-30-2, 48% | 38-22, **63%** [51, 74] | −9.6 [−19.2, +0.0] |
| The four that are not World Eaters | 66% [60, 72] | **68%** [61, 73] | |

- **One change is resolved: Iron Hands.** The list that won the world championship is 23 VP a
  game worse without a Thunderstrike and an Impulsor. The top World Eaters list without its
  Jakhals sits on the edge of its interval. Nothing else clears one, and the pooled number moved
  two points.
- **The two core rules behind the setting do nothing here.** The same runs with the setting off
  end 50-9-1, 48-11-1, 34-25-1, 28-32 and 38-22: the same results to the game, and a fraction of
  a VP apart in two of them. Hiding in light terrain could matter and does not on these 20 cards
  with this AI, which is a statement about the cards and the AI as much as about the rule.
- **The Command point is now in every game for both sides**, so it moves little: all six Warlords
  have the ability. It would show against a list that loses its Warlord early.
- The Custodes number is still not to be believed, for last night's reasons. Nothing here touched
  them.
- **A run thrown away.** The first run of this table was made on an army file that had been
  regenerated without its transport capacities, so every squad walked. It read 80, 78, 57, 47 and
  58 and is not in this ledger. The tell was one line missing from the rules checklist. The
  generator now adds the capacities itself.

### Not done

- **The December layout cards.** 26 of the 45 were redrawn and the 20 the simulator plays on are
  older than that. The matchups also run every list across all 20 cards, whatever the two
  armies' dispositions are, when an event puts a pairing on its own three. This is now the
  largest known gap between the table here and the table at an event.
- Opponent lists from events after 9 December, in place of the cuts in 3.
- The datasheet export is still the 4 December one with December's changes for these six lists
  laid over it by hand. Any other army's December changes are not in it.
- The other five core-rule changes marked not played in 2.
- Checking the Warlord of the Knights list: the Lancer is assumed.

### What this says to do next

1. **The December cards, and each pairing on its own three.** The geometry exists outside the
   tracked tree; it needs turning into the engine's layout form and checking against the cards.
2. **Post-December lists** for the five opponents.
3. Then last night's list: the Custodes list played properly, the AI's estimate reading
   modifiers everywhere, Feel No Pain against mortal wounds.

## Addendum, 2027-01-02 (early hours) — the December cards, and figures on the table

Two things, both from the "Not done" list above and from the owner asking for models on the 3D
table. Neither changes a rule.

### 1. The December layout cards

`tools/ec_layouts.py` builds `data/missions/layouts.json` from a polygon transcription of the
Event Companion's cards. The transcription used is an open project's rebuild of all 45 cards of
the 9 December Companion (MIT licensed; the file is outside the tracked tree, like this
project's own cards). The engine, the tools and Battle Setup read the built file as before.

What the tool decides, each printed when it runs:

- A wall is handed to the engine as rectangles, because its sight and movement tests read a
  feature as a centre, a size and an angle. 1,260 features became 2,344 rectangles; 902 were an
  L or a U cut into the rectangles it is made of; none had to be enclosed whole.
- A centre objective on the seam of two pieces is **one objective** (14.01: the objective is a
  point, and the terrain under it is the objective), so its two pieces are joined into one
  area. 14 joins are exact. 7 are two pieces offset like bricks, joined by a hull a little
  larger than the two; they are on four cards, none of them a Purge the Foe card.
- Heights are not carried: the source says tall or medium, not inches.

**Checked against this project's own cards.** Of the 20 hand-measured cards, 9 are unchanged in
December, and on those the two transcriptions put the terrain within 0.13" to 0.73" of each
other, which is two people measuring the same card. The other 11 were redrawn: terrain moved by
1.3" to 4.6" and 7 of them changed deployment map. On all 45 cards each home objective is inside
its own deployment zone. A game was played on every card twice (90 games): no errors.

**What the old cards had wrong, by today's reading.** They drew six objectives on every card.
The December set draws five on five pairings, and where a hand-measured card marked two centre
plates that are one seam objective it counted that objective twice. Three tests asserted "six"
and now assert what 14.01 says.

`--boards pairing` on `tools/matchup.js` and `tools/playstyle.js` plays a matchup on the three
cards its two Force Dispositions are dealt. Until now every matchup ran across every card.

Chop against each list on its own three December cards, 60 games, otherwise as the table above:

| Chop against | All 20 old cards | Its own three December cards | By card (1, 2, 3) |
| --- | --- | --- | --- |
| Iron Hands | 85% | 51-9, **85%** [74, 92] | 18-2, 15-5, 18-2 |
| Custodes | 81% | 55-4-1, **93%** [84, 97] | 18-2, 19-0-1, 18-2 |
| Imperial Knights | 58% | 26-33-1, **44%** [32, 57] | 8-12, 9-10-1, 9-11 |
| Orks | 47% | 35-24-1, **59%** [47, 71] | 13-7, 12-7-1, 10-10 |
| World Eaters | 63% | 37-23, **62%** [49, 73] | 13-7, 11-9, 13-7 |
| The four that are not World Eaters | 68% [61, 73] | **70%** [64, 76] | |

These are different boards, so nothing here is paired with the column beside it. Knights and
Orks trade places and the pooled number does not move. No one card decides a matchup.

With the old cards put back and the old army data, output is byte-identical to before.

### 2. Figures on the 3D table

`js/models3d.js` replaces the capsule-and-ball figures. A figure is built from the datasheet
alone: keywords give the kind (on foot, rider, bike, hover bike, beast, monster, beast of
burden, tank, skimmer, aircraft, walker, crawler, war engine), base size gives the scale,
Toughness and Save the build, and the names of the weapons what is held: nine gun shapes and
seven hand weapons. A squad is drawn with the weapon most of it carries, and the right number of
models with its special weapon. Each figure is baked once in four poses and a unit is still one
mesh. `models.html` is a gallery of them.

**They are original and generic on purpose.** The owner asked for recognisable, specific models
from open sources. What is open and is also a recognisable copy of a manufacturer's miniature
is a fan's rip or re-sculpt of that miniature, and this repository does not take those. So the
figures say what a unit is and what it is armed with, and stop there.

A whole AI game on the 3D table takes the same 50 seconds it did, with no page errors.

### Not done

- Seven seam objectives joined by a hull instead of an exact outline.
- Terrain heights from the cards.
- The Determined Acquisition card's new wording, and any mission text that names "the six
  objectives".
- Opponent lists from after 9 December. Still the cuts above.
- Figures: no per-model wargear beyond one special weapon, no faction-specific shapes, and a
  datasheet whose weapon names say nothing gets a plain rifle or blade.

## Addendum, 2027-01-02 (before dawn) — a detachment's own stratagems, for one army

The engine has played the core stratagems since the summer and no detachment's own. This plays
the first: World Eaters, in the two detachments Chop runs. **It is one army only, and that makes
every number below flatter Chop.** Read it as "what Chop's own rules are worth to it", not as a
better estimate of how Chop does.

### 1. What is played now (with army rules on)

| Rule | When it is asked | What it does |
| --- | --- | --- |
| Hack and Slash, 1 CP | a unit that charged is selected to fight | +1 AP in melee this phase |
| Aspire to Infamy, 1 CP | a champion's unit is selected to fight | +1 Attack and +2 Strength on the champion |
| Frenzied Resilience, 2 CP | the unit is picked as a target in the Fight phase | -1 Damage this phase |
| Skulls for the Skull Throne!, 1 CP | it destroys a Character or Monster in the Fight phase | a Blessings roll for one more Blessing this round |
| Blood Offering, 1 CP | a unit dies on an objective its side holds | the objective stays held |
| Archslaughterer | once per battle, Command phase | every Blessing for that unit until its next turn |
| Battle-lust | every charge | a charge that reached nothing is rolled again; +1 more while Unbridled Bloodlust is active |
| Possessed Lord | once per battle, start of a Fight phase | +3 Attacks and Devastating Wounds on the lord's weapons |
| Objective Ravaged | every Command phase | an objective the unit stands on and its side holds is secured |

**They are a second level of the army-rules setting**: `armyRules: 'full'`, `--rules full` on
the tools, and what the "Army rules" tick box on Battle Setup now turns on. `--rules written` is
exactly what it was, so every earlier number in this ledger still reproduces: the first four
games of the first army-rules run come back to the point on the old data and old cards.

Favoured of Khorne and The Blood God's Favour were already played (they are read off the
datasheet as re-rolls of the Blessings dice) and the checklist now says so. Each stratagem is
once a phase, costs what it costs, belongs to its detachment, and is asked of the chooser at
the moment its rule names. The AI's answers are short stated rules in `js/ai.js`: what the thing
has to be aimed at to be worth its points, and one Command point kept back for a re-roll until
the fourth battle round.

Chop's checklist goes from 3 rules played and 15 waiting on a decision to **16 played and 7
waiting**. Still waiting: Apoplectic Frenzy, Berzerker's Wrath, Scorn the Witch, Punish the
Craven, Unleash Wrath, Crush All Who Stand Before Us, and Angron's choice of aura (he is played
as always choosing the re-rolls, which is a legal choice and probably the usual one).

### 2. A fault found on the way: a saved battle forgot what turn it was

`turnNo` was never saved. Hidden (13.09) and every army rule that lasts "until the end of the
next turn" are stamped with it, so a battle saved and loaded mid-game came back with those
stamps meaningless: a riled-up Ork unit could stay riled for most of the game. It is saved now,
and `tests/detstratrun.js` checks it. Batch runs never save and load, so no number moved.

### 3. What it did

Chop against each list on its own three December cards, 60 games, same seeds as the table above.
"Before" is `--rules written`; the new column is `--rules full`.

| Chop against | Before | With its own stratagems and enhancements | Opponent's VP margin, paired |
| --- | --- | --- | --- |
| Iron Hands | 85% | 55-5, **92%** [82, 96] | −4.7 [−10.7, +1.3] |
| Custodes | 93% | 58-2, **97%** [89, 99] | −10.4 [−17.6, −3.3] |
| Imperial Knights | 44% | 36-23-1, **61%** [48, 72] | −4.9 [−11.4, +1.6] |
| Orks | 59% | 34-25-1, **58%** [45, 69] | −1.1 [−6.6, +4.5] |
| World Eaters (both sides have them) | 62% | 37-23, **62%** [49, 73] | +2.0 [−3.6, +7.6] |
| The four that are not World Eaters | 70% [64, 76] | **77%** [71, 82] | −5.3 [−8.4, −2.2] |

- **They are worth about 5 VP a game to Chop**, pooled over the four other armies: −5.3 for the
  opponent [−8.4, −2.2] on 240 paired games. One matchup resolves alone (Custodes).
- **The mirror does not move**, which is what should happen when both sides gain the same thing.
- **The 77% is the least fair number in this ledger.** Chop now plays 16 of its rules and its
  four opponents play 3 or 4 of theirs. Each of them has a detachment's worth of stratagems that
  nobody is using against it.
- In six logged games against Orks: Archslaughterer once a game, Possessed Lord 9 times in 12
  chances, Hack and Slash twice, Blood Offering twice, Frenzied Resilience once, Aspire to Infamy
  and Skulls never. The core stratagems get to the Command points first.

### Not done

- **The other armies' stratagems.** Until they are in, a comparison between army rules played
  and not played is only fair inside the mirror.
- The seven Chop rules still waiting, five of which need a move made in the other player's turn.
- A picker, so that a person chooses these instead of the AI.
- Whether the AI's stated rules for spending Command points are any good. They are a first guess
  and were not tuned against anything.


## Addendum, 2027-01-02 (small hours) — the other four armies' stratagems, and Deadly Demise

**What changed.** The last entry gave one army its detachment's stratagems and said plainly that
this flattered it. This one gives the other four lists theirs, as far as the engine has a moment to
ask for them, and adds a core rule that was never played.

- **Deadly Demise (24.08)** is rolled for: a destroyed model with the ability, once its passengers
  are out, rolls a D6 and on a 6 every unit within 6", friend or foe, suffers the mortal wounds it
  names. Twenty-one datasheets in the six lists have it. A leader's model keeps its own datasheet,
  so a bodyguard model falling rolls nothing for its leader's ability. It is resolved where the
  model falls, which is before any attacks its killer has left; with one target those attacks have
  nothing left to hit.
- **One stratagem on a unit in a phase (15.01)** now covers a detachment's stratagems as well as
  the core ones. Before this a World Eaters unit could take Hack and Slash and Aspire to Infamy in
  the same Fight phase. It cannot.
- **Nineteen stratagems** for the four other lists. Knights (Freeblade Company): Strength from
  Exile, Survivor of Strife, Full Tilt, Noble Sacrifice. Space Marines (Medusa's Wrath, Phobos
  Shadow Force): Methodical Brutality, Spirits of Iron, Vengeful Animus, Power of the Machine
  Spirit, Strike from the Shadows, Mortis Snares. Custodes (Lions of the Emperor, Might of the
  Moritoi, Solar Watch): Vigil Unending, Fury of the Emperor, Honoured Interred, At Spear's Length,
  Gravimetric Grenade. Orks (Blitz Brigade, Da Big Hunt, Flyboyz): Long, Uncontrolled Bursts,
  Flyin' Headbutt, Impending Krunch, Where D'ya Fink You're Going?
- The engine gained the moments they wait for: a model destroyed, a unit that has shot, a fall
  back, a move ended, a charge ended, the end of a phase. `tools/matchup.js` now prints what each
  side spent its Command points on, a game, and how often Deadly Demise was rolled and went off.
- `tests/oppstratrun.js`, 70 assertions. 50 fast suites pass. Byte-identical with settings off, and
  `--rules written` still reproduces the first army-rules run to the point.

All of it is the second level of the setting (`--rules full`). That level means "everything the
module plays at this commit", so its numbers are comparable only within one commit or through a
paired run like the one below.

**One approximation, stated.** The Gravimetric Grenade is thrown at the start of the other
player's Charge phase. Here it is thrown as the first charge of that phase is rolled: the thrower
chooses among every enemy unit in reach before any dice are seen, but does know that somebody is
about to charge.

**Not played, by list.** Orks: Keep It Runnin', Readied Brawlers, Goaded into Action, Instinctive
Hunters, Whirligig Evasion. Custodes: Unleash the Lions, Unstoppable Momentum, Unceasing Onslaught,
Inexorable. Knights: Point-blank Barrage, Flanking Manoeuvres. Space Marines: Ancient Fury (the
list has no Dreadnought), Unbowed Conviction, Tactical Withdrawal. Nine of these fourteen are a
move or a redeployment in the other player's turn, which the engine has no way to ask for yet.

### The measurement

Chop against each list on its own three December cards, 60 games, same seeds as the two tables
before. Model sight, the PvP heuristics for both sides, the December slate.

| Chop against | No stratagems (`written`) | World Eaters' only | Everybody's, and Deadly Demise |
|---|---|---|---|
| Iron Hands gunline | 51-9, 85% | 55-5, 92% | 52-7-1, 88% [77, 94] |
| Custodes, bikes and dreadnoughts | 55-4-1, 93% | 58-2, 97% | 54-5-1, 92% [82, 96] |
| Imperial Knights, Freeblade | 26-33-1, 44% | 36-23-1, 61% | 33-27, 55% [42, 67] |
| Orks, rigs and planes | 35-24-1, 59% | 34-25-1, 58% | 39-19-2, 67% [54, 78] |
| Top World Eaters list (mirror) | 37-23, 62% | 37-23, 62% | 34-25-1, 58% [45, 69] |
| **The four that are not the mirror** | **70% [64, 76]** | **77% [71, 82]** | **74% [68, 79]** |

Paired, game for game, over the 240 games that are not the mirror: against the run with only World
Eaters' stratagems the opponents' margin rose by 3.0 VP a game [-0.6, +6.5]; against the run with
no stratagems at all it is 2.3 VP lower [-6.0, +1.3]. Neither interval excludes zero. No single
matchup moved by more than its own interval either.

**Reading.** The honest summary is that a list's own stratagems, as the AI spends them, are worth a
few VP a game to whoever has them, and that once both sides have them most of it cancels. Chop's
five points of advantage in the last entry shrank to about two, and two is inside the noise. The
Knights number is the one to watch: 44%, 61% and 55% across the three columns are three draws from
a matchup that is close to even, not a trend.

What each side spent, a game (own stratagems only, not the core ones):

| List | What it used, times a game |
|---|---|
| Chop | Blood Offering 0.2 to 0.5, Hack and Slash 0.2 to 0.4, Frenzied Resilience up to 0.3, the rest under 0.1 |
| Iron Hands | Mortis Snares 1.5, Methodical Brutality 1.4, Spirits of Iron 0.8, Vengeful Animus 0.2, Power of the Machine Spirit 0.15 |
| Custodes | Honoured Interred 3.0, Gravimetric Grenade 0.8, At Spear's Length 0.3, Vigil Unending 0.2 |
| Knights | Survivor of Strife 1.3, Noble Sacrifice 0.7, Strength from Exile 0.65, Full Tilt 0.2 |
| Orks | Impending Krunch 1.3, Long, Uncontrolled Bursts 0.5, Where D'ya Fink You're Going? 0.3, Flyin' Headbutt 0.2 |

Deadly Demise was rolled five to eight times a game and went off about 1.2 times, a little over
one roll in six because two of the stratagems load the die.

### Caveats

- **The AI does not know any of this is coming.** It does not keep its own units out of 6" of a
  Knight it is about to kill, does not avoid a snared objective, and does not count an opponent's
  -1 Damage when it picks a target. A player would. Every stratagem here is therefore a little
  stronger against the AI than against a person, on both sides.
- **The AI's rules for spending are a first guess**, untuned. Chop spends about one Command point
  a game on its own stratagems and the Custodes list about four; that gap is the rules I wrote, not
  a finding about the armies.
- The Custodes list is still played badly. Its 92% is not a statement about Custodes.
- The opponent lists are still my cuts to December points, not lists from a December event.

### Open after this

- The fourteen stratagems above, nine of which need a reaction move.
- Chop's remaining rules (next entry).
- Teaching the AI to expect a blast, a snare and a grenade.


## Addendum, 2027-01-02 (still dark) — the rest of Chop's own rules

**What changed.** Eleven more World Eaters rules are played at the second level of army rules.
Both World Eaters lists get them.

- Stratagems: Scorn the Witch, Punish the Craven, Apoplectic Frenzy, Berzerker's Wrath. That is
  all nine of the two detachments' stratagems.
- Datasheets: The Betrayer and Berzerker Frenzy (the champion who kills his own when there is
  nobody to fight, and who gets back up once on a 2+ with 3 wounds); Rage Eternal (a destroyed
  bodyguard model back each Command phase); Unleash Wrath (the war engine shoots a unit set up
  within 12" at the end of the other player's Movement phase; its charge is not played); and the
  primarch's aura, where Driven by Ultimate Rage is always the one chosen.
- Blood Surge was already played by the engine (21.02) and the checklist now says so.
- The AI weighs an advance as the longer move it is when Apoplectic Frenzy can still be paid for.
- `tests/detstratrun.js` is 79 assertions. 50 fast suites pass. Byte-identical with settings off;
  `--rules written` reproduces.

**Still not played for Chop:** Overwhelming Wrath (the aura the AI never picks), Reborn in Blood,
Crush All Who Stand Before Us, Aggressive Advance, Scuttling Walker, and the two moves made in the
other player's turn (Meet Any Challenge, Loping Speed). The checklist counts five of these as "no
dice in it", which is true and is not the same as played.

### The measurement

Same seeds, cards and settings as the last entry; the column before is that entry's last column.

| Chop against | Before | With the rest of its own rules |
|---|---|---|
| Iron Hands gunline | 52-7-1, 88% | 56-4, 93% [84, 97] |
| Custodes, bikes and dreadnoughts | 54-5-1, 92% | 59-1, 98% [91, 100] |
| Imperial Knights, Freeblade | 33-27, 55% | 33-25-2, 57% [44, 69] |
| Orks, rigs and planes | 39-19-2, 67% | 38-22, 63% [51, 74] |
| Top World Eaters list (mirror) | 34-25-1, 58% | 31-29, 52% [39, 64] |
| **The four that are not the mirror** | **74% [68, 79]** | **78% [72, 82]** |

Paired over the 240 games that are not the mirror, the opponents' margin fell by 6.1 VP a game
[-9.1, -3.1] from the entry before, and stands 8.4 VP [-12.4, -4.4] below the run with no
stratagems at all. Both intervals exclude zero. The mirror went the other way, as it should when
the other side gets the same rules: 58% to 52%.

**Reading.** These are Chop's own printed rules and the list is stronger with them, by about six
VP a game against these four opponents as the AI plays them. Nearly all of that shows against the
two lists the AI already beat (Iron Hands, Custodes); the two close matchups, Knights and Orks, did
not move outside their intervals. The rules that were used most: Punish the Craven 0.2 to 0.8 times
a game and Scorn the Witch 0.2 to 0.5. Apoplectic Frenzy and Berzerker's Wrath were not used once
in 300 games, which says the AI's rule for them is too narrow, not that they are bad.

### Caveats

- **The comparison tilts toward Chop again.** World Eaters now have every stratagem and most of
  their datasheet rules; the other four lists have four to six stratagems each and their datasheet
  choices are mostly unplayed (the checklist has 7 to 15 rows marked "needs a decision" for each of
  them, against 2 for Chop). 78% is an upper reading. 70% to 74% is the fair range from the earlier
  entries, and the truth against a person is lower than any of them.
- Rage Eternal returns a model every Command phase for as long as the lord lives, and the AI does
  not go out of its way to kill the lord first. A player would.
- Berzerker Frenzy sets the champion back up where he fell, pushed straight out of Engagement
  Range when his whole unit died with him. "As close as possible" is not searched for.

### A person can make these choices now

"No picker, so the AI chooses for both sides" has been an open item since army rules went in.
Battle Setup has an **Ask me for** list (neither side, player 1, player 2, both). For the side
chosen, a stratagem or an ability is an OK / Cancel box and a list is a numbered prompt; each says
what the AI would have done. They are the browser's own blocking boxes because the answer is
needed before the dice are rolled. Checked in the real page: a whole game with army rules, the
December slate and model sight, player 1 asked 17 times and the AI answering the rest, ran to the
end in 49 seconds with no page errors. Which dice of a Blessings roll to re-roll is still the AI's.

### The Knights' duties, and a correction to the checklist

The last entry said the comparison tilted toward Chop because the other lists' datasheet rules were
mostly unplayed. Two things since.

- **The checklist under-counted the Orks.** Keep Huntin'! and Makari, Hoist Dat Banner! have been
  played by the AI since army rules first went in (`rilers` and `rile` in `js/armyrules.js`); the
  checklist did not know their names and listed them as waiting. It knows now.
- **The Knights' three Bondsman duties are played**: Lancer's (an Armiger may charge after
  advancing), Errant's (advance re-rolled, every gun an Assault weapon) and Paladin's (Lethal Hits,
  and Lance in melee). Each is lent in the Command phase to one Armiger within 12" until the next.
  The army data carries what each duty does. That it is given in the Command phase, to one Armiger
  within 12", one duty to an Armiger at a time, is the codex's Bondsman rule **as I remember it**,
  not read from a page here: check it. `tests/oppstratrun.js` is 76 assertions.

Measured, same seeds: Chop against the Knights 38-22, 63% [51, 74], from 33-25-2. Paired, the
Knights' margin moved by -0.5 VP a game [-7.9, +6.9]: nothing. The Armigers did use the extra
reach (Full Tilt went from 0.2 to 0.9 uses a game) and it did not turn into points. The Orks run
was repeated as a check and came back identical, game for game, as it should with no Ork rule
changed. With this run the four lists that are not the mirror pool to 191 of 240, 80% [74, 84].

Still unplayed on the other lists' datasheets: the Knight Errant's Mysterious Guardian, Trajann's
Moment Shackle, the Shield-Captain's two once-a-battle abilities, the Prosecutors' Purity of
Execution, the Runtherds' That'll Learn Ya, and fourteen on the Iron Hands list (Feirros, Caanok
Var, the Techmarine, the Librarian, the Incursors' mine and auspex, the Eliminators' ammunition,
the Invictor and the Thunderstrike). The Iron Hands number is the one these would move most.

### A faster unit, a worse result: Aggressive Advance

The Lord on Juggernaut gives the unit he leads a Move of 10". In Chop that is a squad of Khorne
Berzerkers that otherwise moves 8". It is played now (the part about moving through terrain is
not), and it was measured three ways because the first result looked wrong.

| Same seeds, four lists that are not the mirror | Chop wins | Opponents' margin, paired |
|---|---|---|
| Before (the entry above) | 191 of 240, 80% [74, 84] | |
| The AI's planner made to read a unit's real Move, rule off | 191 of 240, 80% [74, 84] | -0.03 [-0.30, +0.25] |
| The rule on as well | 177 of 240, 74% [68, 79] | +5.5 [+1.9, +9.1] |

- The first run with the rule had the planner still reckoning charges from the printed Move of 8"
  while the mover used 10". That run was worse again (164 of 240) and is not in the table: it
  measured a disagreement inside the AI, not the rule. `js/ai.js` now reads one number, `moveOf`,
  in the seventeen places it used the printed Move, at the second level of army rules only.
- Fixing the planner changed nothing by itself. So the second row is a clean "before".
- **The rule costs Chop about 5 VP a game as the AI plays it.** By list: Iron Hands 93% to 85%,
  Knights 63% to 51%, Orks and Custodes unchanged. In the mirror, where it meets another melee
  army, the same unit being faster helped (52% to 60%).

**Reading.** A rule cannot make a list worse; a pilot can. The likeliest story is that 2" more
Move takes that squad out ahead of the units it used to arrive with, into guns and Knights, a turn
before anything is there to follow it up. That is a guess: I did not trace the squad through the
games, and until somebody does it should be read as "the AI mishandles a fast unit", which is
the same weakness the ledger already records for the Custodes bikes. The number at this commit is
74% [68, 79], and 3.1 VP a game [-7.1, +0.9] better for Chop than with no stratagems at all.

At this commit, each matchup on its own three December cards, 60 games: Iron Hands 51-9 (85%),
Custodes 59-1 (98%), Knights 30-29-1 (51%), Orks 37-22-1 (63%), the World Eaters mirror 35-23-2
(60%).

### Correction: it was an engine bug, and the guess above was wrong

The entry above said a faster unit made the result worse and guessed that the squad was running
out ahead of its support. I followed the squad through the games to check (`tools/matchup.js
--watch NAME` is new: it follows one unit and prints the round it first charged, the round it
died, where each of its first three moves left it, and how many charge rolls it made). The guess
was wrong in every particular.

| Chop v Iron Hands, 60 games, the Juggernaut lord's squad | Rule off | Rule on, as committed above | Rule on, fixed |
|---|---|---|---|
| Distance to the nearest enemy after its round-1 move | 9.0" | 12.8" | 7.4" |
| Within 12" of an enemy after that move | 43 games | 20 | 48 |
| Games in which it charged at all | 51 | 30 | 57 |
| Games in which it was destroyed | 21 | 14 | 33 |

With 2" more Move the squad ended its move nearly 4" *further* from the enemy and charged in barely
half the games. The cause: `tryMove` in `js/engine.js` checked a move against the printed Move
alone. `moveAllowance()` and the AI's candidate destinations both added the rule's bonus. So the
AI's full-length destinations were refused as too far and it fell back to a shorter one, or stood
still. **This has been wrong for every Move bonus since army rules went in**: the Knights' Eager
for the Challenge and the Custodes' Calistus stance, at the first level too. It is fixed, and
`tests/detstratrun.js` (83 assertions) now makes the engine itself accept the longer move.

What the fix does to the numbers, same seeds, the four lists that are not the mirror:

| | Chop wins | Paired |
|---|---|---|
| First level (`--rules written`), before the fix | 167 of 240, 70% [64, 76] | |
| First level, fixed | 164 of 240, 68% [62, 74] | opponents +0.4 VP [-1.2, +2.0]; 208 of 240 games identical |
| Second level (`--rules full`), fixed | 196 of 240, 82% [76, 86] | opponents -10.7 VP [-14.6, -6.7] against the row above |

- At the first level almost nothing moved. The Custodes list gained a little from being able to
  use its own stance (55-4-1 became 52-7-1). **Earlier first-level numbers in this ledger no
  longer reproduce exactly** wherever a unit had a Move bonus; 32 of these 240 games differ.
- With the fix, Aggressive Advance is worth what a rule should be worth: against the run with it
  off the opponents' margin is 1.7 VP lower [-5.3, +1.8], which is nothing measurable.
- At this commit, each matchup on its own three December cards: Iron Hands 56-4 (93%), Custodes
  60-0, Knights 34-26 (57%), Orks 46-14 (77%), the World Eaters mirror 34-26 (57%).

**What to take from it.** The two numbers are 68% with each army's army and detachment rules only,
and 82% with everything built. The gap is mostly Chop's own datasheet rules and stratagems, and it
is an upper reading for the reason already given: Chop has 28 rules played and 2 waiting, the
other four lists have 4 to 15 waiting. And a result that says a rule made a list worse should be
traced before it is explained. This one was explained first, in the ledger and in the crib sheet,
and the explanation was a story.


## Addendum, 2027-01-02 (midday) — the game before the player

**Direction.** The owner's instruction: build the game exactly as a person plays it, in the
printed sequence, and make a battle perfectly replayable; tuning how the AI decides comes after.
So this entry and the ones after it are about the engine and the record, not about win rates.
The stacked branches were merged into `main` and work now goes straight there.

**Method.** `data/rules_core.json` has 144 numbered sections. 85 are cited by number in the code.
The other 59 were read by title: most are definitions (what an army is, what a datasheet holds)
or the "start of phase" and "end of phase" steps that have no rule of their own. Every core
ability (24.03 to 24.38) was then checked by name. What that turned up, and what was fixed:

| Rule | What was wrong | Now |
|---|---|---|
| 09.02, 09.06 | **The AI chose an advance destination before the roll, for an average roll of 3.5". On a lower roll the engine refused the move and the unit stood still**, having advanced nowhere. A person rolls and then moves as far as the dice allow. | The destination is pulled back along the same line. In every configuration. |
| 09.04, 09.06 | A unit that rolled to advance and then did not move counted as having remained stationary. | It has advanced: no charge, no action, Assault weapons only. |
| 08.01 to 08.04 | Core CP was gained before the start-of-phase rules, and every army rule ran before battle-shock, so a model returned "in your Command phase" could lift its unit over half strength before the test. | Start-of-phase rules, then CP, then battle-shock, then Command-phase abilities (Rage Eternal, the Knights' duties). |
| A.08 | A model destroyed by an attack resolved its "when destroyed" rules as it fell. | They wait until the attacking unit's attacks are resolved (Deadly Demise, its three stratagems, the champion who gets back up). |
| 24.08 | Deadly Demise 2D6, 3D6 and 2D6+6 (12 datasheets) were not read. | Read and rolled. |
| 24.24 | **Lone Operative** was not played (11 datasheets). | Not a ranged target from further than 12", or the distance it names, unless part of an attached unit. |
| 24.17 | **Hover** was not played (20 datasheets). | Taking to the skies costs it no Move. |

The first two rows change every game the AI plays, with all settings off as well. **The
settings-off baseline this ledger has compared against since the first entry is retired**; the
new one was taken at this commit. The other five are played at the second level of army rules
(`--rules full`), like Deadly Demise before them.

### Replaying a battle with army rules

`js/record.js` writes down the engine calls a battle is made of and a replay makes them again.
With army rules on that was not the whole battle, in two ways.

- **An army's choices are answered in the middle of an engine call.** If a person answers
  ("Ask me for"), or any chooser other than the one doing the replay, the tape did not have the
  answers and the replay diverged. Each answer is now written on the action that asked for it and
  fed back on replay.
- **Two army actions were not engine calls at all**: riling Ork units up and entering a ka'tah.
  The AI called the rules module directly, so neither was on any tape. They go through the engine
  now (`armyRile`, `armyKatah`) and are recorded.

`tests/taperun.js` (14 assertions) records a whole battle in which a chooser that is nothing like
the AI answers every question, replays the tape with the AI standing by, and gets the same final
state: score, Command points, every unit's position and strength. Without the answers on the tape
the same replay is refused or ends elsewhere, which the test also checks. It was this test that
found the advance bug: the replay came back 2 Command points richer, because a stratagem paid
for on an advance that was then refused never happened again.

51 fast suites pass.

### Moving the way a person moves

The replay test above found one fault by noticing a refused engine call. So the next step was to
count them. `tools/matchup.js --refusals` now reports what the AI asked the engine to do and was
refused, and how many units it meant to move and left standing. Twelve games each of two matchups,
full rules:

| A game, both sides | Before | After |
|---|---|---|
| Units the AI meant to move | 52 | 46 to 53 |
| First choice of spot refused | 3.8 to 6.8 | 0.6 to 1.6 |
| Left standing because of it | 3.8 to 6.8 (all of them) | 0.1 to 0.3 |
| Moves refused for dense terrain in the way | 17 to 29 | under 1 |

Every one of those refusals was a unit that stood still for a turn when it had somewhere to go,
roughly one move in ten. Four changes:

- **A move may bend (03).** The engine took a move as one straight line and refused it if dense
  terrain lay across the line, so nothing ever went round a ruin in one move. `tryMove` now takes
  the corners of a path (`via`); every segment is checked as the straight line was and every inch
  is counted. The recorder already wrote a move's options to the tape, so bent moves replay; the
  copy of the replay step in `tests/recrun.js` had drifted and did not pass them, which is fixed.
- **The AI goes round.** When the straight path is refused for dense terrain it tries one bend on
  either side and takes the one that ends nearest the spot it wanted, stopping short if the way
  round is longer than the move.
- **The AI has a second choice.** If the spot is refused for any other reason it tries its next
  best spots in order, up to ten, before standing still.
- **The AI falls back to its best spot.** It took the first candidate the engine would accept, in
  the order the list happens to be built: due east at full stretch, if that was legal.

And one rule the engine now enforces (09.02): a unit that has rolled to advance makes an advance
move, not a normal one. The learning environment (`js/env.js`) offered both after the roll, so a
policy could look at the die and then decide whether it had advanced. It offers the advance only.

`tests/moverun.js` (14 assertions): the bent move in the engine, inch-counted, and the AI getting
round a wall every time in six set-ups. `tests/recrun.js` needed a new seed for its overrun, as it
does whenever the AI moves differently; the note in that file has the history. 52 fast suites pass.

**On the numbers.** Both sides now move properly, and results have shifted with it: in the twelve
games used for the table, Chop against the Orks went from 10-1 to 6-6. Twelve games is not a
measurement, and no win rate in this ledger from before today should be compared with one after.
The full table will be re-run when the sequence work stops changing the game.

### The order, written down and watched

- **`docs/SEQUENCE.md`** is new: the sequence of a battle as the engine plays it, step by step,
  with the rule each step comes from, the function that does it and the test that holds it, and
  a list of where a battle here is still not a battle at a table. It is meant to be read against
  the rulebook by someone who plays.
- **`tests/sequencerun.js`** (13 assertions) watches four whole battles through the engine calls
  they are made of and checks the order: five rounds and ten turns with the same player first;
  the five phases in order; Core CP for both players each Command phase and battle-shock after
  it; one move a unit in its own Movement phase; units shooting one at a time; a charge rolled
  before it is moved; every pile-in before the first fight and every consolidation after the
  last; the fights-first step before the rest; primaries scored only as a Command phase or a
  turn ends; and the same seed giving the same list of calls twice.
- It found one thing on its first run. **12.06: the AI made every overrun pile-in while it was
  still weighing which unit to select**, so several units moved before any of them fought and
  before fights the other player had yet to make. An overrun pile-in is now made when its unit is
  selected, one unit at a time. The test fails on the old code and passes on the new.
- Scout moves were resolved seat 0 first, whoever had the first turn. The player with the first
  turn now goes first.

53 fast suites pass.

### Every weapon gets a target; one word for the whole game

- **10.02: a weapon that could not reach the unit's chosen target was not fired.** The AI picked
  one target for a unit and shot whatever could reach it; a squad whose heavy weapon chose
  something 30" away did nothing with its rifles while another enemy stood in front of it. Each
  such weapon now takes the best target it can reach, and all the targets are chosen before any
  dice are rolled. In twenty-four games it happened 0.5 to 3.3 times a game. Weapons that can
  reach the chosen target still all fire at it: moving a gun off a target it can reach because a
  better one exists is a choice about play, left for the tuning to come.
- **`--preset tabletop`** on `tools/matchup.js` is sight between models, army rules in full and
  the December update in one word. **The game screen now starts with all three ticked**; a
  browser that has already stored a choice keeps it.
- Checked in the real page at the new defaults: a whole game to the end in 51 seconds, no page
  errors.

53 fast suites pass.

### A move in the other player's turn

- **The engine had no way for a unit to move in the enemy's Movement phase.** `reactionMove`
  is that: the distance is rolled first, the unit goes toward a named point as far as the roll
  allows, it must be unengaged before and after, and the engine refuses it to the player whose
  turn it is. It is only ever made from inside the enemy's own move, so it rides on that move's
  line of the tape and replays with it.
- **Loping Speed is played with it**, as the December army data words it: an enemy unit ends a
  move within 8" of an unengaged unit that has the rule, and that unit may make a Normal move of
  up to D6". Its owner is asked where to: away from the unit that moved, toward the nearest
  objective it is not on, toward the unit that moved, or not at all. The AI stays put on an
  objective, keeps its distance from a unit that fights, and otherwise takes an objective in
  reach. A charge move does not set it off.
- Seven assertions in `tests/detstratrun.js`; the tape test's army now carries the rule.
- **Not played, and why:** the transport's rule that lets its passengers get out in the enemy's
  Movement phase. The army data here has the wording from before December and the update
  reworded it; it is not in until the current text has been read. The nine stratagems of the
  other lists that move a unit in the enemy's turn are likewise still out.

53 fast suites pass.

### Does a real battle replay? It did not.

The claim being made for this project is that a battle can be written down and played back
exactly. `tests/taperun.js` held that for invented armies. Nothing checked it for the real lists
with everything switched on, so `tools/matchup.js --replay` now does: every game is recorded, its
tape is written out as text and read back, the tape is played into a fresh engine, and the two
battles are compared on everything (score, Command points, every unit and objective, the cards,
the dice stream, and the whole log, which has every roll in it).

**The first run: 0 of 4 games came back the same battle.** Ninety-one recorded actions were
refused on replay and two of the four replays ended on a different score. The invented armies
had passed because they never did any of the things below. Seven causes, found one at a time by
recording where the dice stream stood after every action and looking at the first action that
left it somewhere else:

1. **The tape did not say which primary each player scored**, or how each set up their
   secondaries. The game screen builds a battle with both; a replay scored the shared mission
   and drew both players tactical cards. They are on the tape now and a replay is built from them.
2. **Where a unit scouted to was on no tape.** Scout moves are made inside the last deployment
   and the driver chooses them. The choice now rides on that action, like an army's own answers.
3. **The AI rolled the game's dice while it was thinking.** Its damage estimate asked the engine
   how many attacks a weapon makes, and for a weapon with a random number of attacks the engine
   rolled for it, from the battle's own dice. So every target the AI weighed for such a weapon
   moved the stream on, its estimate was one sample in place of the average, and the next roll of
   the battle depended on how many targets the AI had looked at. The engine now gives the
   average when asked to (`attackCount(..., mean)`), with no dice, and the AI asks for that.
4. **A fight was written down as its first weapon.** The AI fights with one call and a list of
   weapons; the tape kept one name and replayed through the other entry point, which resolves
   each weapon as its own sequence. Same attacks, but a rule that waits for "the attacking
   unit's attacks" (A.08, in since this morning) then rolled in a different order. A fight is now
   recorded as it was called: every weapon, and which entry of the datasheet each is, because a
   spear can be on the datasheet twice under one name, once to shoot with and once to fight with,
   and by name alone the replay used both.
5. **An advance roll made for a move that was then refused stayed on the unit and was on no
   tape.** The AI now makes the roll as a call of its own before it moves, which is the printed
   order (09.06) and what a person does. And the recorder writes down any call the engine
   refused after rolling for it, marked `refused`, so a replay makes the same refused call.
6. **The pile-in and consolidate steps announce themselves in the log**, and when a driver ran a
   step only its moves were recorded. The replay came back a line short. The steps are recorded.
7. **A position in the dice stream was spelled two ways**, signed after a draw and unsigned after
   a restore. One spelling now.

And one change of structure that follows from 3: **the dice are drawn by the engine and by nothing
else.** The AI's own sampling of spots (where to deploy, where to arrive) used the dice stream
too, between decisions, which is why a tape had to carry the stream's position before every
action and put it back. It has its own stream now (`thinkRand`, seeded from the battle's seed).
So a battle is its seed and its decisions: a tape replays with the dice stream never put back,
and a driver can think as much or as little as it likes without changing the next roll. That is
the property a learned policy needs from the thing it plays.

- `tests/taperun.js` is 25 assertions (was 14) and now holds each of these on invented armies
  that do the things the real ones do: a scout move, two weapons in every fight, a weapon listed
  twice under one name, a D6-attacks weapon, a move refused after its advance roll.
- Two tests assumed who won the roll for the first turn and broke when the dice stream stopped
  being moved by the AI's deployment. They now say what they meant.
- `tools/replay.js` is the one replay step; `tools/build_demos.js` and the tests use it.
- **Every AI game is a different game again**, for the second time today: the AI's estimates are
  averages and its looking no longer moves the dice. No win rate from before this entry should be
  compared with one after it.

53 fast suites pass.
