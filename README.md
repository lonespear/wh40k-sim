# Grimdark Tabletop — rules-engine V&V and Monte Carlo force-pairing analysis

A seeded, dependency-free simulator of a full tabletop wargame ruleset (Warhammer 40,000, 11th
edition), built to answer one question honestly: **which force compositions win, and how far
can the answer be trusted?**

That splits into the two halves of model V&V, and this repo is mostly about the second one being
worthless without the first:

- **Verification — is the model the rules?** A rule-numbered conformance ledger, 45 seeded
  headless test suites, reachability audits that ask whether any driver can *call* a rule that
  passes its own tests, a roster-build audit, an independent-doctrine validator, and record/replay
  determinism used as a conformance oracle.
- **Validation — do its outcomes mean anything?** Round-robin list tournaments with seats
  swapped, Bradley-Terry strength with bootstrap intervals, head-to-head policy duels with A/A
  and inverted positive controls, Wilson intervals, and a power calculation run *before* tuning
  anything.

It is a hobby wargame, and the analysis problems are the ones a combat model has: a plausible
headline that turned out to be a sampling artifact, silent input substitutions that biased every
batch result for a month, and a confidence interval that quoted a precision the design could not
supply.

**Every number below names the script that produces it and the command line that was run.**
Where a number has no such line, it has been removed rather than repeated.

---

## Results, and what happened to them

### 1. "Melee armies win 73%" was an artifact of sampling one list per faction

The original balance tool (`tools/archetype.js`) took **one** army list per faction — whichever
the corpus returned first — and reported the melee-vs-shooting split of those six. Three separate
engine features were built to explain the 73% it printed (core abilities, reserves and Deep
Strike, screening formations) and **none of them moved it**.

The check that killed it was the control: if archetype were the effect, matchups *within* an
archetype should be closer than matchups across it. They were not — they were **more** lopsided
(65.7% vs 63.1%). A strength ordering over individual lists was mimicking an archetype effect.
`tools/rank_lists.js` replaced the tool: several lists per faction, every pairing played, seats
swapped, and the archetype split reported as a derived statistic beside that control.

This finding still stands, and it is the one worth reading.

### 2. The replacement's headline was then overturned by the repo's own bug-hunting

`rank_lists.js` first reported "no archetype effect: 54.7% [48.9, 60.4]". On 2026-09-10 and
2026-09-11 two silent input substitutions were found — **every headless tool had been building
its own JS context out of 3 of the app's 13 files**, so outside the browser the 20 transcribed
terrain cards did not exist and `new Game({layoutId})` fell back to `TERRAIN_LAYOUTS[0]` without
a word; and no batch tool ever dealt each player their own primary mission, so every batch game
scored a single shared mission instead. The headless side had been playing a reduced game on
invented terrain for a month, and it never failed — it just was not the game.

Re-run on the real inputs, with the same 13 lists, the same seeds and the same pairings:

| what the run measured | melee win rate | 95% CI, games | 95% CI, **lists** | decided cross-archetype games |
|---|---|---|---|---|
| invented boards + shared mission — *the original claim* | 55.5% | [49.2, 61.8] | not computed | 236 |
| published cards + shared mission | 58.4% | [52.1, 64.7] | not computed | 238 |
| published cards + real primaries, against the pre-09-11 AI | 64.4% | [58.3, 70.5] | not computed | 238 |
| **published cards + real primaries, against the current AI** | **61.5%** | **[55.3, 67.7]** | **[39.1, 82.1]** | **147 / 239** |

The first three rows are `docs/GLIDEPATH.md`, addenda 2026-09-10 and 2026-09-11. The fourth was
re-run on 2026-09-18 for this README and reproduces the third against the stronger opponent the
AI became on 09-11, when stratagem use was switched on by default:

```
# 13 lists, 78 pairings, 6 games each = 468 games, seed 1 (the default), ~20 min on 10 workers
node tools/rank_lists.js --lists 14 --games 6 --workers 10 --anon \
     --boards published --primaries card --dump run.json

# the original setting, for contrast
node tools/rank_lists.js --lists 14 --games 6 --workers 10 --anon \
     --boards builtin --primaries shared
```

Every correctness fix moved melee **up**, and coherently: the real cards pay for objectives
*taken* and *denied*, while the generic shared mission pays for standing on what you already
hold, which is a gunline's game. The AI was not playing to the cards in any of these runs; only
the scoring changed.

**Now read the last two columns against each other, because that is the actual lesson.**
Archetype is not assigned per game — it is one tag per **list**, assigned once, and every game a
list plays carries that list's strength with it. This run has **5 melee and 8 shooting lists**
whose fitted strengths span more than an order of magnitude, so the independent units are lists,
not games. The game-level interval describes a sample of 239 games. The design supplies 13 lists.
`archetypeClusterCI` in `tools/rank_lists.js` resamples lists instead, stratified by arm, and
rebuilds the win rate from the pairings the resampled lists actually played.

It widens the interval from **6.2 points either side to 22.4 and 20.6**, and it contains 50%.

> **So the honest headline is: no archetype effect is established, in either direction.** Melee's
> point estimate has been above 50% in every setting measured, and the direction is consistent —
> but with this many lists the experiment cannot distinguish a real archetype effect from five
> melee lists that happen to be good. Resolving it needs more *lists*, not more games per pairing.
> Earlier versions of this README claimed first that there was no effect and then that there was
> one; both were read off an interval that assumed 468 independent observations where there were
> 13.

### 3. What is real is the spread between individual lists, and its order

The Bradley-Terry ordering is the robust part: the published-card and invented-board runs put the
same lists at the top and the same two at the bottom, and the extremes have non-overlapping
intervals. The *magnitudes* are not robust, and the ratio between best and worst — which earlier
versions of this README reported as "~138x" — is a **selection statistic**: it is the largest over
the smallest of 13 noisy estimates, so it grows with the sample whether or not the underlying
spread does. The same experiment gives ~92x on the cards and ~30x on the invented boards.

`rank_lists.js` now reports the **SD of log-strength** and the **top-3 vs bottom-3** separation
instead, both of which use every list rather than two. From the 2026-09-18 run above:

```
  rank  strength  95% CI            arch      list
     1     8.474  [4.52, 34.85]     melee     Player 08 (Chaos Daemons)
     2     3.104  [1.62,  8.19]     shooting  Player 10 (Chaos Space Marines)
     3     2.057  [1.00,  6.52]     shooting  Player 09 (Chaos Knights)
   ...
    12     0.297  [0.11,  0.54]     shooting  Player 04 (Aeldari)
    13     0.133  [0.05,  0.25]     shooting  Player 05 (Astra Militarum)

  spread: SD of log-strength 1.01 (a 1-SD gap is a 2.8x strength ratio); top-3 vs bottom-3 12x
  max/min is 64x and is not reported as the spread: it is the extremes of 13 noisy estimates.
```

The ends are stable across every setting run so far — Chaos Daemons top, Aeldari and Astra
Militarum bottom — and both archetypes appear at both ends. The middle is not: ranks 5–11 have
overlapping intervals and churn between runs, Black Templars 9th to 4th and Dark Angels 5th to
11th. **Read the order, and only the ends of it.**

The ranking is internally consistent and **has never been validated against reality.** Every list
in the corpus went undefeated or lost one, so tournament record barely discriminates and there is
almost no outcome variance to correlate against.

### 4. Three AI heuristics, measured the same way: two nulls and one win

`tools/duel.js` plays two policies in one game, seats swapped every game, 600 games each, on the
published cards with real primaries. The A/A control runs the identical policy in both seats and
must come back at 50%; it is run before anything else is believed.

| | win rate | total VP / game | primary VP / game |
|---|---|---|---|
| A/A control (identical policies) | 50.7% [46.7, 54.7] | +1.16 [-1.89, 4.20] | +0.89 [-1.29, 3.07] |
| H1 mission-aware objective valuation | 51.5% [47.5, 55.5] | +0.59 [-2.54, 3.72] | +0.44 [-1.82, 2.70] |
| H2 focus fire | 48.8% [44.8, 52.8] | +0.51 [-2.53, 3.55] | +0.37 [-1.79, 2.54] |
| **H5 stratagem use** | **54.6% [50.6, 58.6]** | **+4.69 [1.66, 7.72]** | **+3.19 [1.00, 5.38]** |
| **inverted control** (want the ground the card pays *least* for) | **44.6% [40.6, 48.6]** | **-4.15 [-7.08, -1.22]** | **-3.67 [-5.77, -1.57]** |

Wilson intervals, n = 600 seat-swapped games per row (`docs/GLIDEPATH.md`, addenda 2026-09-11):

```
node tools/duel.js --games 600 --heur off                      # the A/A control
node tools/duel.js --base ride,stage,ingress --heur cards,reroll   # several switches, on top of ones both seats share
node tools/matchup.js --a chop --games 60 --sight models --rules written   # each army's own army rule played (js/armyrules.js)
node tools/matchup.js --a chop --games 60 --sight models --rules written --slate dec2026   # and the core rules at the 9 December 2026 update
node tools/matchup.js --a chop --b custodes_bikes --games 60 --boards pairing           # on the three cards that pairing is dealt, not every card
node tools/matchup.js --a chop --games 60 --rules full                                  # and each detachment's own stratagems, datasheet choices and Deadly Demise (node tools/fx_report.js says which)
node tools/matchup.js --a chop --games 60 --preset tabletop                             # everything the engine plays: model sight, full army rules, the December update
node tools/matchup.js --a chop --b orks_rigs --games 12 --preset tabletop --refusals    # what the AI asked the engine for and was refused
node tools/matchup.js --a chop --b orks_rigs --games 12 --preset tabletop --replay      # record every game, replay its tape, compare to the last roll in the log
node tools/matchup.js --a chop --b iron_hands_gunline --games 60 --rules full --watch Juggernaut   # follow one unit: when it charged, when it died, where its moves left it
python3 tools/ec_layouts.py --from path/to/polygon-layouts.json                        # build data/missions/layouts.json from a later set of cards
node tools/duel.js --games 600 --heur missionAware             # H1
node tools/duel.js --games 600 --heur focusFire                # H2
node tools/duel.js --games 600 --heur stratagems               # H5
node tools/duel.js --games 600 --heur missionAware --mode invert   # the positive control
```

The pattern is the finding. H1 and H2 refine *choices the AI was already making*; both are null.
H5 adds *actions it was never taking at all* — the AI was ending games on a full command-point
bank, and unspent CP fell from about 8 per seat per game to 1.2 — and it is the only one that
wins.

The **inverted control is what makes the nulls worth anything**. Deliberately wanting the wrong
ground costs 5.5 points of win rate, so objective valuation does decide these games; the channel
is real and measurable. The null therefore does not say the AI's preferences are irrelevant. It
says the generic scorer was already close to the card's answer, and bounds the remaining headroom
at a point or two. Two nulls and a positive control are worth more than a win, because they say
where not to look.

This duel resolves about four points of win rate, so what the nulls establish is bounded, not
absolute. The matching power calculation — **~450 decided games per arm to resolve a 6-point
difference at 95%** — is what stopped an earlier constant from being tuned on a z = -1.85 cell
(`docs/GLIDEPATH.md` §3E).

---

## Verification: how the engine is checked

| | |
|---|---|
| **Conformance ledger** | `docs/ENGINE_DELTA_11E.md` — every rule by its printed number, with its implementation state. Closing an item means finding a caller, not passing a test |
| **Test suites** | **56 headless suites**, seeded, no dependencies. `npm test`, or `npm run test:fast` to skip the three long game-playing soaks. One of them (`uirun`) boots the real `index.html` through a dependency-free DOM shim and plays a whole battle through the UI |
| **Replay determinism** | A transcript stores the seed and the action stream, not observations. Replaying it must reproduce the game exactly: **0 desyncs across 1,535 actions in six recordings**, two of them human games, with the replayed final state identical to the recorded one, positions to four decimals (`tests/recrun.js`, `node tools/build_demos.js --report`). On the real lists with everything on, `tools/matchup.js --replay` replays every game it plays and compares the whole state and log; the dice are drawn by the engine alone, so a battle also replays from its seed and its decisions with the dice stream never put back (`tests/taperun.js`, `docs/SEQUENCE.md`) |
| **Reachability audit** | Five rules were implemented, tested and callable by **no driver** — reserves/infiltrate, transports, objective actions, surge moves, and strategic reserves in the UI. "Implemented and tested" is not "reachable"; see `docs/USER_GUIDE.md` |
| **Roster audit** | `node tools/audit_rosters.js` builds every cached tournament list and compares it against what the roster declares: **0 of 9,190 models missing across 179 lists**, exits non-zero on any shortfall. It was written after a suspicious result exposed the importer building most squads at minimum size — 64% of models missing, unevenly by faction, and invisible in the points total because points are read from the roster text rather than recomputed |
| **Independent-doctrine validator** | `node tools/validate.js` plays to stated doctrines that are deliberately *not* `js/ai.js`, and checks the engine against itself: agreement (it said an action was legal, then refused it), invariants after every action, refusal probes, and coverage of what never happened. It found the stratagem CP leak and a charge-target disagreement that neither the suites nor hand-play had found |
| **Geometry golden file** | `node tools/geom_golden.js` records every geometric answer on a fixed board; `--diff` two runs |

Replay determinism is the oracle that earns the most. Three defects surfaced through it and
nothing else: the wrong-board substitution above, a D6 rolled between two recorded decisions and
never written down (**a gap only the human play path could reach** — `js/ai.js` never hit it), and
a stratagem's target context dropped by the recorder, which had been wrong since the recorder was
written and could not be seen because no driver had ever used a stratagem.

---

## Design of the balance experiment

- **Sampling.** Several lists per faction from a cached tournament corpus, chosen by record and
  printed with the sample, so a reader can see what was compared. A run that changes what it
  measures has to say so: `--boards published|builtin|all` and `--primaries card|shared` are both
  printed in the header, because the whole class of defect above was a silent substitution.
- **Every pairing, seats swapped.** 13 lists, 78 pairings, 6 games each = 468 games. Going first
  matters in this engine, so seats alternate within every pairing.
- **Bradley-Terry** with a two-game prior against a virtual opponent of strength 1 — without it
  the fit is unbounded and an undefeated list has infinite strength. 200-resample bootstrap
  intervals over pairings for the ranking; a **list-level cluster bootstrap** for the archetype
  split.
- **Controls.** The within-archetype split is the control for the cross-archetype one, computed as
  the same statistic — measuring the two buckets different ways is exactly what let a
  list-selection effect read as an archetype effect for a month. For the AI duels, an A/A control
  and an inverted positive control.
- **Rejection, loudly.** An early run included a list that built to *zero units* (`missing.length`
  is 0 for an empty army, because there were no units to fail to match), lost all 84 of its games
  and handed free wins to everything above it. The tool now rejects on unit count and points and
  prints what it rejected. That was the third time a silent build failure read as a result.

---

## Limitations and threats to validity

- **The AI is a greedy one-ply scorer** with no lookahead. Outcomes partly measure its blind
  spots. The one check against this: making it measurably better (+4.6 points head to head) moved
  the melee figure by ~3 points and did not change the sign.
- **The archetype tag is one crude label per faction**, so faction design, the AI's competence per
  archetype and board density all ride along with it. The repo's own runs show terrain (+2.9 pt)
  and mission scoring (+6 pt) moving the split.
- **The three settings are one experiment at three settings**, not three independent samples. The
  intervals are each run's own, not the difference's.
- **The ranking is unvalidated** against real tournament outcomes, and the corpus is truncated
  (every list is undefeated or X-1).
- **A unit is one oriented rectangle**, not player-placed models — though model positions are
  derived from a lattice inside it for objective control, cover and coherency.
- **Base sizes, the 5 deployment maps and the 8 built-in layouts are invented.** The published
  terrain transcriptions describe an **August 2026 card revision that has since been superseded
  and cannot be re-obtained** (`layouts/PROVENANCE.md`).
- **No corpus snapshot is pinned.** The tournament-list corpus drifts, so an exact re-run of the
  tables above needs the same cached `data/meta/lists.json`. Numbers are reproducible on one
  machine from the seed; across a corpus refresh they are not.

---

## Running it

```
python tools/bootstrap.py            # what is present, what is missing, and why each matters
python tools/bootstrap.py --build    # fetch and build it, in the order that works
npm test                             # 56 suites (npm run test:fast skips the 3 long soaks)
python serve.py                      # http://127.0.0.1:8731/
```

Requirements: **node ≥ 18** and **Python 3**, with no third-party packages for the app or its
build tools (`numpy` only for the reinforcement-learning bridge). No build step, no npm
dependencies, no hosted URL; the server listens on `127.0.0.1` only.

Every data directory is gitignored, so a fresh clone has the code and **none** of the data, and
the app half-works in ways that do not look like missing data — an empty Army Builder, a
compendium with nothing in it. `bootstrap.py` exists because the build order is not guessable:
`build_compendium.py` reads `data/mfm.json` for points tiers, so running it first produces a
compendium with every unit at 0 points **and no error**.

`docs/USER_GUIDE.md` is the manual: how the game is played, the Army Builder, roster import, the
data pipelines and the engine's known simplifications. `docs/GLIDEPATH.md` is the lab notebook —
what was measured, what was disconfirmed, and what to build next. Read it first in a new session.

---

## Legal, data provenance and what is not redistributed

This is an unofficial fan project, not endorsed by or affiliated with Games Workshop. Warhammer
40,000 and all associated names are trademarks of Games Workshop Limited.

**The code is MIT (see `LICENSE`). None of the game content is redistributed here.** The
repository contains no rules text, no points values, no datasheets, no mission or terrain card
content and no tournament-list corpus. The build tools fetch or derive all of it into gitignored
directories on the user's own machine:

| what the app reads | where it comes from | in the repo? |
|---|---|---|
| ~1,524 datasheets across 44 catalogues | BSData catalogues, built by `tools/build_compendium.py` | no |
| points values, ~30 factions | Munitorum Field Manual, `tools/update_mfm.py` | no |
| core rules text, 144 sections | publisher rules PDFs, `tools/extract_rules.py` | no |
| primary and secondary mission scoring | transcribed mission cards in `missions/` | **yes** — see below |
| 20 published terrain layouts | hand transcriptions, `layouts/*.layout` | **no** — gitignored 2026-09-18 |
| ~179 tournament lists | listhammer.info, `tools/fetch_meta_lists.py` | no |

The terrain transcriptions are dimensioned descriptions of printed cards, so they are derived
third-party content and are not distributed here; a clone falls back to the eight invented
built-in layouts. The `missions/` scoring transcriptions are still tracked and are the remaining
open question on this posture.

The tournament corpus keys each list by the real person who played it. Those names are not
printed in this repository's documents: `tools/rank_lists.js --anon` prints role labels, and the
tables here use them.

*An earlier version of this section claimed the project "contains no official rules text, points
values or datasheets" and that "every profile shipped here is an original approximation". That
described the project as it was in its first weeks and stopped being true once it started
building from published catalogues and PDFs. It is corrected here rather than quietly deleted.*

---

## Layout

```
LICENSE         MIT, for the code only
index.html      screens and markup
styles.css      all styling
js/data.js        built-in factions, missions, deployments, terrain layouts
js/engine.js      dice, footprint geometry, formations, line of sight, attacks, phases, scoring
js/ai.js          the AI opponent: greedy scorer, no lookahead; reserves and formations
js/primaries.js   per-player primary scoring: clause compiler and evaluator
js/secondaries.js secondary scoring, Fixed and Tactical modes
js/actions.js     Objective Actions (M8)
js/armyrules.js   each army's own rule, played: the roll, the shout, the stance, the oath, the doctrine
js/layouts.js     published terrain layout cards; card space -> engine space
js/roster.js      full tournament roster parser (New Recruit long / WTC / GW app)
js/compendium.js  compendium data layer: search, points tiers, datasheet conversion
js/newrecruit.js  New Recruit import (roster JSON / share link / text export)
js/mfm.js         Munitorum Field Manual points lookup and reconciliation
js/render.js      canvas drawing
js/view3d.js      the battle screen's 3D table: the same Game, drawn with the engine's own
                  heights. An ES module, loaded only when the 3D button is pressed.
vendor/           three.js r160 and OrbitControls (MIT), used by js/view3d.js and nothing else.
                  The engine, the AI, the tools and the tests have no dependency.
js/env.js         Gym-style RL wrapper: reset/step/legalActions + a fixed-width observation
js/ui.js          screens, army builder, setup, battle interaction
preview3d.html    standalone pivotable 3D table: terrain heights, firing decks, model
                  silhouettes on real base sizes. No dependency, no build step.
serve.py          optional local server: New Recruit proxy + MFM update endpoint

tools/update_mfm.py            fetches Munitorum Field Manual points -> data/mfm.json
tools/build_compendium.py      builds every faction's datasheets -> data/compendium/
tools/extract_core_abilities.py  faction PDFs -> data/core_abilities.json (CORE: lines)
tools/audit_points.py          checks every points value the app can serve
tools/audit_rosters.js         declared vs built model counts; exits non-zero on shortfall
tools/fetch_meta_lists.py      fetches tournament lists -> data/meta/lists.json
tools/simulate.js              plays cached tournament lists head to head, headless
tools/validate.js              plays to a doctrine and checks the engine against ITSELF
tools/geom_golden.js           records every geometric answer on a fixed board; --diff two runs
tools/build_premade.js         ready-to-play tournament lists -> data/premade.json
tools/archetype.js             SUPERSEDED by rank_lists.js — one list per faction; kept for the record
tools/rank_lists.js            round-robin list tournament: Bradley-Terry + list-cluster bootstrap
tools/duel.js                  two AI policies in one game, seats swapped, Wilson intervals
tools/reserve_census.js        asks the ENGINE how many units can Deep Strike / Scout / Infiltrate
tools/matchup.js               one named army against others from an armies file, seats swapped;
                               --strip approx|fx removes encoded rules, --sight models asks the
                               engine for sight between models (06.01, 13.10) instead of centres
tools/diagnose.js              one pairing, instrumented: sight lines, damage potential against damage
                               dealt, calibration of the AI's estimate, where charges start
tools/paired.py                two matchup.js --dump files on the same seeds, compared game for game
tools/playstyle.js             the SHAPE of an AI game beside one real one: first charge, reserves,
                               transports, exposure after turn 1, losses and score by round
tools/pack_transports.js       gives the transports in an armies file their capacity, from the compendium
tools/build_missions.py        missions/primary|secondary/*.mission -> primaries/secondaries.json
tools/build_layouts.py         layouts/*.layout -> data/missions/layouts.json
tools/trace_layout.py          MEASURES a layout card; it proposes, it does not transcribe
tools/extract_rules.py         core rules PDF -> data/rules_core.json
tools/extract_stratagems.py    faction pack PDFs -> data/stratagems.json (REFERENCE only)
tools/fetch_missions.py        primary mission cards and terrain layouts -> data/missions/

tests/                    56 headless suites — see tests/README.md
                          uirun boots the real index.html and plays a whole battle through
                          the UI; _dom.js is a dependency-free DOM, _page.js the loader
layouts/PROVENANCE.md     WHICH terrain cards the 20 transcriptions describe — read before
                          trusting a layout: the published cards were revised after ours.
                          The .layout files themselves are gitignored, not redistributed
docs/ENGINE_DELTA_11E.md  rules-conformance audit, item by item — READ BEFORE CHANGING RULES
docs/SEQUENCE.md          the order of a battle, step by step, with the rule, the code and the test for each
docs/GLIDEPATH.md         where the project stands and what to build next — READ FIRST
docs/USER_GUIDE.md        the manual: how to play it, how to drive it, how the data is built
docs/MISSION_SOURCES.md   where the mission and disposition data came from
```
