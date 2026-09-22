# Engine vs. 11th Edition Core Rules — delta audit

**Verdict: the attack *maths* is sound; the rules *framework* around it is 10th-edition.**
The dice sequence (hit → wound → save → damage) is essentially correct and already
statistically verified. What diverges is almost everything that decides *when* attacks
happen, *who* they can target, *what modifies them*, and *how the game is scored*.

Produced by diffing `data/rules_core.json` (**144** sections — 129 numbered plus the
A.01-A.15 Rules Appendix, which the extractor swallowed until 2026-09-03 — extracted from
`data/pdf/new40k_core_rules.pdf` via `tools/extract_rules.py`) against `js/engine.js`.
Rules are cited by section number and paraphrased, not reproduced.

---

## Summary

| # | Item | Rule | Severity | Effort |
|---|---|---|---|---|
| ~~C1~~ | ~~Cover worsens **BS**, not the save~~ | 13.08 | **DONE** | Phase B |
| ~~C2~~ | ~~Objectives are **terrain areas**~~ | 14.01–14.02 | **DONE** | Phase B |
| ~~C3~~ | ~~A model fights with **one** melee weapon~~ | 04.01 | **DONE** | Phase A |
| ~~C4~~ | ~~Shooting targets must be **unengaged**~~ | 04.02 | **DONE** | Phase A |
| ~~C5~~ | ~~**Engagement range is 2"**~~ | 03.04 | **DONE** | Phase A |
| ~~C6~~ | ~~Charge: roll first, then choose targets~~ | 11.02, 11.04 | **DONE** | M |
| ~~C7~~ | ~~**Terrain areas containing exposed/light/dense features**~~ | 13.01–13.11 | **DONE** | Phase B |
| ~~C8~~ | ~~**Each player plays their own primary**, from a 5x5 disposition matrix~~ | *see MISSION_SOURCES.md* | **DONE** (74% of clauses; rest need M8) | L |
| ~~M8~~ | ~~**Objective Actions** and operation markers~~ | *mission cards* | **DONE** — 100/100 primary clauses | M |
| ~~S1~~ | ~~**Real secondary missions**, Fixed and Tactical~~ | *secondary cards* | **DONE** — 32/32 clauses, 18/18 cards | M |
| C9 | Deployment is **part of the layout**; **6** objectives, typed Home/Centre/No man's land | *layout images* | **DONE for published layouts** (1/20 transcribed) | M |
| ~~H1~~ | ~~Damage allocation **groups** + lowest-save-first~~ | 05.03–05.04 | **DONE** | Phase C/D |
| ~~H2~~ | ~~Level of control each phase; secured objectives~~ | 14.02–14.03 | **DONE** | Phase C |
| ~~H3~~ | ~~**Attached units** (Leader / Bodyguard)~~ | 19.01–19.04 | **DONE** | Phase D |
| ~~H4~~ | ~~Intrinsic **Fights First** units~~ | 12.04, 24.13, 11.04 | **DONE** | Phase A |
| ~~H5~~ | ~~**Hidden** models unshootable beyond 15"~~ | 13.09 | **DONE** | Phase B |
| ~~M1~~ | ~~Close-quarters shooting as a real shooting type~~ | 10.02, 10.04–10.07 | **DONE** | M |
| ~~M3~~ | ~~Pile-in and consolidation moves~~ | 12.02–12.03, 12.07–12.08 | **DONE** | M |
| ~~M4~~ | ~~`[CLEAVE X]`, `[CLOSE-QUARTERS]`, `[ONE SHOT]`~~ | 24.06 etc. | **DONE** | Phase A |
| ~~M5~~ | ~~Overrun fight type~~ | 12.06 | **DONE** | M |
| ~~M6~~ | ~~Melee may target up to **A** different units~~ | 04.02 | **DONE** | M |
| ~~M7~~ | ~~Ingress / surge / scout / plunging fire~~ | 20.04, 21.02, 24.32, 22.05 | **DONE** (rules; the data lacks the abilities — see below) | M |
| ~~M9~~ | ~~**FLY is not a free pass through terrain** — it is declared, and costs 2"~~ | 21.03, 13.06 | **DONE** 2026-09-01 | M |
| ~~M10~~ | ~~**Fall back has two modes**: Ordered Retreat and Desperate Escape~~ | 09.07, 06.03 | **DONE** 2026-09-01 | S |
| ~~M11~~ | ~~**AIRCRAFT**: reserves only, ingress only, and unreachable by non-FLYING units~~ | 23.01–23.04 | **DONE** 2026-09-01 | M |
| ~~M12~~ | ~~**SUPER-HEAVY WALKER** may take MOBILE for one move~~ | 24.35 | **DONE** 2026-09-01 | S |
| ~~M13~~ | ~~**TRANSPORTS** — embarking, the three disembark modes, and the wreck~~ | 18.01–18.05 | **DONE** 2026-09-01 | M |
| ~~S2~~ | ~~**STRATAGEMS resolve nothing** — a pure CP sink, and the wrong list~~ | 15.01–15.12 | **DONE** 2026-09-02 | M |
| ~~S3~~ | ~~**Both players gain 1 CP**, not just the active one~~ | 08.02 | **DONE** 2026-09-02 | S |
| ~~S4~~ | ~~A base cannot be moved **through enemy models** — screening~~ | 03.01 | **DONE** 2026-09-02 | S |
| ~~S5~~ | ~~A **dead leader** goes on granting its abilities and weapons~~ | 19.04 | **DONE** 2026-09-02 | S |
| ~~S6~~ | ~~**[HAZARDOUS]** does not use the hazard roll it needs~~ | 24.15, 06.03 | **DONE** 2026-09-02 | S |
| ~~S7~~ | ~~**Fights First** granted by any prose that mentions it~~ | 24.13 | **DONE** 2026-09-02 | S |
| ~~S8~~ | ~~The **Advance roll** could be re-rolled until it was good~~ | 09.06 | **DONE** 2026-09-02 | S |
| ~~S9~~ | ~~An engaged **MONSTER/VEHICLE** is shootable at **-1 to hit**~~ | 17.03 | **DONE** 2026-09-02 | S |
| ~~S10~~ | ~~Four secondaries score at the **end of your opponent's turn**, a trigger nothing fired~~ | mission cards, 07.02 | **DONE** 2026-09-02 | S |
| ~~S11~~ | ~~A **`continuous`** secondary block scored twice every turn~~ | mission cards | **DONE** 2026-09-02 | S |
| ~~S12~~ | ~~**Objective Actions** were reachable only by the scripted AI~~ | 16.01 | **DONE** 2026-09-02 | S |
| ~~S13~~ | ~~**surgeMove** was the fourth dead rule — 15 datasheets grant one~~ | 21.02 | **DONE** 2026-09-02 | S |
| ~~S14~~ | ~~**17.01** — a MONSTER/VEHICLE moves through models that are not one~~ | 17.01 | **DONE** 2026-09-03 | S |
| ~~S15~~ | ~~**Hidden's memory ran a battle round too long**~~ | 13.09 | **DONE** 2026-09-03 | S |
| ~~S16~~ | ~~**TOWERING saw through every piece of terrain** — an invented rule~~ | 13.09–13.11 | **DONE** 2026-09-03 | S |
| ~~S17~~ | ~~An engaged **MONSTER/VEHICLE could never be targeted** — 17.03 absent from target selection~~ | 17.03, A.15 | **DONE** 2026-09-03 | S |

Effort: **S** ≈ under an hour · **M** ≈ a few hours · **L** ≈ substantial, touches core structure.

---

## The verification pass (2026-08-05)

Every item marked **DONE** above had been *implemented* but never *checked* against
`data/rules_core.json`. Battle-shock was found wrong that way, so the rest were read the same
way: pull the cited section, compare it to the code. Three more were wrong, five are correct but
approximate, and one long-standing deferral was confirmed justified.

### Wrong, now fixed

| Rule | What it says | What the engine did |
|---|---|---|
| **24.16 [HEAVY]** | +1 to hit while the unit is unengaged and **no model moved more than 3"** | demanded Remain Stationary — a unit that shuffled 2" lost the bonus it is entitled to |
| **24.23 [LETHAL HITS]** | you **can choose** to auto-wound; the Designer's Note explains that declining keeps the chance of a critical wound | always auto-wounded, which silently destroyed **[DEVASTATING WOUNDS]** on every weapon carrying both — the crit-wound can never happen if no wound roll is made |
| **12.04 Fight** | eligible if engaged, **or engaged at the start of the step, or it charged this turn** | required *currently* engaged, so a unit whose only engager died mid-step lost its attacks, and so did a charger whose target was killed before it swung |
| **14.02 Level of Control** | totals the OC of the models **within** the terrain area — the worked example counts six of a unit's models inside | awarded the unit's **entire** OC the moment any part of its circle clipped the area |

Covered by `tests/conformrun.js` (35 assertions). `movedDist` and `engagedAtFightStart` are new
per-turn unit state, cleared in `startTurn`.

**14.02 needed models, and the blob has none.** The fix is the sampling idea from GLIDEPATH §2
F4, applied only where the rule genuinely asks about individual models: `modelPoints(u)` lays
`n` points out inside the unit's footprint on a sunflower spiral (r ∝ √(i/n), golden-angle step,
which spreads evenly where a polar grid clumps at the centre), and `modelsInArea` / `ocInArea`
count the ones inside. The positions are **derived, never placed** — no UI, no pathing, and it
is not a step toward per-model movement. Deterministic, so control does not flicker between
phases for a unit that has not moved; memoised per position; stripped by `packUnit` so it never
reaches a save file. `js/ai.js` scores objectives through `ocInArea` too, or it would park units
half off an objective believing it held them.

This is the first piece of F4 to land, and it is the piece with the clearest payoff: level of
control feeds every primary and several secondaries, so the over-count was inflating scores
across the whole mission layer.

**13.08 Benefit of Cover, the same way.** The rule turns on *every* model qualifying, which is
exactly what a blob cannot say. `hasCover` now asks `pointInCover` of each derived position and
requires all of them to pass. The old test granted the whole unit cover whenever a single
centre-to-centre ray clipped any terrain — a squad with one toe behind a wall was as protected
as one entirely behind it, and cover is a −1 to hit on every attack against it, so this was
generous in the most common situation in the game. Measured in the test: a unit spread across a
dense feature has 8 of 10 models covered and now correctly gets nothing.

`hasCoverFast` keeps the old single-ray form for `js/ai.js`, which asks the question for every
candidate position against every enemy while searching; sampling there would multiply the search
by the model count for a heuristic that only needs to be roughly right. The attack itself always
uses the exact test.

**03.03 Coherency is now modelled, and it turns out never to bind.** Every model must be within
2" of another and within 9" of every other, base to base. Measured on the derived positions
across all **1,524 compendium datasheets: zero violations** — the footprint radius grows as
√models while the 9" limit applies to the diameter, so the formula keeps units legal by
accident rather than by design. `coherencyOf` reports it and `enforceCoherency` implements
*Regaining Coherency* (models removed at the End of Turn step, destroyed without triggering
on-destroyed rules). It is a guard, not a fix: a change to the radius formula — formations, F1 —
could break coherency silently, and this is what would catch it.

### Correct, but approximate

These match the rule as closely as a one-footprint-per-unit model can, and each is listed so
the gap is not mistaken for conformance.

> **Updated 2026-08-06.** The footprint is now an oriented rectangle with a formation and a
> facing, not a circle, so "the approximation is the blob" is no longer the right heading. Two
> of the items below improved as a side effect — a unit has a frontage now, so 24.07 and 12.02
> have a meaningful front and flank — but neither is *fixed*, because the remaining
> approximation is that models are DERIVED rather than placed. Formations changed the shape a
> unit occupies; they did not give the player a model to move.

- **13.10 Obscuring** quantifies over *every* line of sight between two models; the engine tests
  one centre-to-centre ray.
- **05.03 Allocation Order.** The defender chooses the order among non-CHARACTER groups — the
  rule's example has them deliberately putting the tougher group first. The engine picks for
  them (wounded first, characters last), which obeys the constraints but removes the decision.
- **05.03 Create Groups.** "One group for each CHARACTER model." The engine keys groups on
  W/Sv/InSv, so two CHARACTER models with identical profiles merge into one group.
- **24.13 [FIGHTS FIRST]** applies "while **every** model in a unit has this ability". Because
  19.03 merges an attached leader's abilities into the host, a Fights First leader currently
  confers it on the whole unit. Fixing this needs the pre-merge datasheet kept alongside the
  merged one, so it is recorded rather than patched.
- **24.07 [CLOSE-QUARTERS]** is a *per-model* choice — each model fires either its
  close-quarters weapons or its other ranged weapons. Derived model positions cannot carry a
  per-model weapon choice, so it is collapsed to a unit-level rule: a unit with real guns fires them rather than its sidearms,
  unless sidearms are all it has. MONSTER/VEHICLE models are exempt from the restriction.

### Confirmed correct

04.01 one melee weapon · 04.02 unengaged targets · 05.01 hit rolls · 05.02 wound table ·
05.03/05.04 lowest-save-first, and the "better of Sv+AP or InSv, rolled once" shortcut, which is
genuinely probability-identical to the rules' two-condition test · 05.04 no damage spill and
excess attacks lost · 06.02 mortal-wound selection order, and normal damage before mortals ·
**24.10 [DEVASTATING WOUNDS]** — the one-model-per-critical-wound cap the engine applies is
exactly what the rule says, including the worked example · 24.25 [MELTA] · 24.12 Feel No Pain,
rolled per wound · 03.04 engagement 2" · 13.09 Hidden, including the two-turn memory ·
14.02 evaluation at the end of every phase · 14.03 Secured.

### A deferral, resolved — M6 was never really ambiguous

**M6 melee multi-targeting** sat deferred on the grounds that the rules do not say how a
weapon's attacks divide between its targets. That was an overstatement, and a user question
prompted the re-read that showed why.

The rules do not say, because **the division is the attacker's choice** — and 04.02's own limit
is the evidence:

> *You cannot select more targets than that weapon's A characteristic.*

That constrains nothing unless each target must receive **at least one attack out of a pool of
A**. Under the alternative reading — every target gets the full A, which is what 04.03's "gather
a number of D6 equal to that weapon's A characteristic" says if read in isolation — the limit
would be arbitrary, and a weapon pointed at two units would make twice as many attacks.

So the split is an input, not a hidden rule, and the engine defaults to an even one.
`resolveMelee(u, targets, chosen)` returns one report per target; `meleeTargetCap` derives the
limit from A (using the average for a random A, since the cap has to be known before the roll).
**24.06 [CLEAVE] applies "if you only selected one target for all of that weapon's attacks"**, so
a split weapon loses its bonus dice — measured in the test at 6 dice single-target against 4
when split. Covered by `tests/meleerun.js` (22 assertions).

The lesson worth keeping: "the rules are ambiguous" was the wrong diagnosis. The rules were
silent on something that is a player decision, and silence on a decision is not ambiguity.

### Still unsourced

The Synapse auto-pass in `battleShockTests` uses a hardcoded 9" and applies to any nearby unit,
with no TYRANIDS keyword check. It is engine logic standing in for a datasheet ability.

---

## Already correct — no action

Worth stating, because it means the foundation is reusable:

- **Wound chart** (05.02) — the five S-vs-T bands match exactly; verified statistically.
- **Hit rolls** (05.01) — unmodified 1 always fails, unmodified 6 is a critical hit.
- **Save resolution** (05.04) — checking the invulnerable save against the unmodified roll
  and the normal save against the AP-modified roll is *probability-identical* to the
  engine's "take the better of the two and roll once". Different mechanism, same outcome.
- **No damage spill** (05.04) — excess damage on a destroyed model is lost.
- **Excess attacks lost** once every model in the target unit is destroyed.
- **Attack dice gathering** (04.03) — total dice = bearers × A, with identical weapons
  pooled. The importer's exact per-weapon bearer counts feed this correctly.
- **Mortal wounds** cap of one model per critical wound (06.02) — fixed earlier this session.
- **Battle-shocked models contribute no OC** (14.02).
- **Weapon ability coverage** is near-complete: of the abilities named in the core rules,
  only three are missing (see M4). Everything else is implemented and unit-tested.

---

## Critical

### C1 — Cover worsens the hit roll, not the save `13.08`
**Rules:** a unit with the benefit of cover worsens the attack's **BS by 1**. It qualifies
only if **every** model in it is either an INFANTRY/BEASTS/SWARM model inside a terrain
area, or is not fully visible due to intervening terrain.

**Engine:** improves the target's *save* by 1 (`sv -= 1`), with the 10th-edition
"Sv 3+ or better gains nothing against AP 0" carve-out — a rule that no longer exists.
Cover is granted if the line of sight merely clips any terrain.

**Effect:** every shooting attack involving cover resolves wrong, in both directions —
too generous to good-save units, too harsh on AP-heavy attacks. This is the single most
pervasive numerical error in the engine.

**Fix:** move the modifier from the save step to the hit step; drop the AP-0 carve-out;
require all models to qualify. The arithmetic is small, but *qualifying* for cover is
defined in terms of terrain areas and categories — so this cannot be finished correctly
before **C7**.

### C2 — Objectives are terrain areas `14.01`–`14.02`
**Rules:** each objective **coincides with a terrain area**; that area *is* the objective.
A model is within range of it while it is **within that terrain area**, and distances are
measured to the closest part of it.

**Engine:** five point markers with a 3" control radius, placed independently of terrain.

**Effect:** structural. Board setup, terrain layouts, control checks, every mission's
scoring and several secondaries all measure against the wrong geometry. Terrain layouts
would need objectives bound to specific terrain pieces.

**Fix:** largest single item. Touches `data.js` (layouts/objective sets), `engine.js`
(control + `gapToPoint`), `render.js` (drawing) and the mission definitions.

### C3 — One melee weapon per model `04.01`
**Rules:** while fighting you must select **one** melee weapon per model. (Weapons with
`[EXTRA ATTACKS]` are resolved in addition — 24.11.)

**Engine:** `doFight` resolves **every** melee weapon on the datasheet simultaneously.

**Effect:** inflates melee output for any unit with more than one melee weapon. Collapsing
strike/sweep pairs during import masked this; it still bites units with genuinely distinct
melee weapons.

**Fix:** pick one melee profile (default the highest-value, or let the player choose, as
the shooting panel already does for ranged weapons), plus Extra Attacks.

### C4 — Shooting targets must be unengaged `04.02`
**Rules:** unless a rule says otherwise, a shooting target must be visible, in range, and
**unengaged**. Firing into a combat is handled only by close-quarters shooting (10.06).

**Engine:** allows shooting an engaged enemy so long as none of *your own* units are in
that combat — the 10th-edition rule.

**Effect:** permits shots the rules forbid, which meaningfully changes tactical play.

**Fix:** small — tighten `validTargets`.

### C5 — Engagement range is 2" `03.04`
**Rules:** a model's engagement range is **2" horizontally** and 5" vertically. Opposing
models within that range are engaged.

**Engine:** 1" everywhere — `isEngaged`, `engagedWith`, the "too close to an enemy" test in
`canStandAt`, the charge-move stop distance, and the Pistol-at-1" target filter.

**Effect:** touches more of the engine than any other one-line rule. It changes who is
locked in combat, where units may legally end a move, how far a charge must travel, who may
shoot, and who may fall back. Every distance-based combat interaction is currently 1" too
tight.

**Fix:** small in code — one constant threaded through the half-dozen call sites — but it
shifts the balance of the whole game, so the soak test's outcomes will move.

### C6 — Charge: roll first, then pick targets `11.02`, `11.04`
**Rules:** the sequence is Declare Charge (no targets named) → **Make Charge Roll (2D6)** →
Attempt Charge. Targets are chosen in the *Before Moving* step of the charge move, from
enemy units within 12" **and within the rolled maximum distance**. After moving, the unit
must be engaged with **all** its charge targets and with **no** unit that is not a target.

Two consequences the engine gets wrong:
- **Order.** The engine asks the player to name a target, then rolls. The rules let you roll
  first and then decide — including deciding not to charge at all, or to charge multiple
  units. That is a genuinely different tactical decision, not a UI detail.
- **Required distance.** Because a target must be *within the maximum distance*, you need to
  roll the **full distance to the target**. The engine requires `gap − 1`, which is both the
  10th-edition convention and now 2" too generous once C5 lands.

**Fix:** medium — the charge panel becomes roll-then-select, and multi-target charges need
the "engaged with all targets, none besides" check.

### C7 — Terrain is areas containing categorised features `13.01`–`13.11`
**Rules:** terrain is modelled at **two levels**.

- A **terrain area** (13.01) is a bounded region — a mat, a base, or an agreed boundary —
  containing one or more terrain features. Missions define where they sit. Per 14.01, an
  objective *is* a terrain area.
- Each **terrain feature** inside an area belongs to one of **three categories** (13.02–13.05),
  and features in the same area may differ:
  - **Exposed** — craters, razorwire, debris. No hindrance, no protection.
  - **Light** — barricades, low walls, statuary. Gives cover; does not slow movement.
  - **Dense** — buildings, ruins, containers, **woods**. Blocks sight and big models.

Everything else about terrain derives from those two levels:

| Rule | Depends on |
|---|---|
| **Obscuring** (13.10) | a **terrain area** containing ≥1 *light or dense* feature. If every line of sight between two models crosses an obscuring area — **excluding areas either model is inside** — they cannot see each other. An *area*-level test. |
| **Solid** (13.11) | *dense features*. Line of sight cannot cross enclosed gaps ≤3" above ground, so models sheltering at ground level are hidden regardless of windows or doors. |
| **Benefit of cover** (13.08) | every model being INFANTRY/BEASTS/SWARM **within a terrain area**, or not fully visible through intervening terrain. A VEHICLE standing in an area gets nothing from the first clause. |
| **Hidden** (13.09) | being within a terrain area that contains ≥1 **dense** feature. |
| **Movement** (13.06) | category. Exposed/light: everyone passes. Dense: INFANTRY/BEASTS/SWARM/MOBILE pass horizontally; everything else only where the feature is ≤2" tall, otherwise it must climb or go around. |

**Engine:** one flat list of rectangles with four invented types — `ruin`, `woods`,
`crater`, `container` — and no notion of a terrain *area* at all. Line of sight is a
segment-versus-rectangle test per feature.

**Effect:** the mapping is wrong in both directions. Ruins, woods **and** containers are all
*dense*, so infantry may walk through all three (my engine forbids containers) and vehicles
are blocked by all three unless the feature is short (my engine lets vehicles into ruins and
woods). Craters are *exposed* and should confer nothing — mine grant cover. **Light terrain
does not exist in my engine at all**, which is precisely the category that gives cover
without blocking movement or sight. And because obscuring is an *area*-level rule that
explicitly exempts models inside the area, my per-feature LOS gives different answers around
the edges of a terrain piece.

**Effect on other items:** this is the foundation for **C1** (cover), **C2** (objectives are
terrain areas), **H5** (hidden needs a dense feature) and the movement rules. It should be
built before any of them, not after.

**Fix:** large. A new area/feature data model in `data.js`, rewritten LOS, cover and movement
predicates in `engine.js`, new drawing in `render.js`, and every one of the eight terrain
layouts re-authored as areas with categorised contents.

### C8 — The mission is determined by both players' Force Dispositions *(blocked: data not held)*
**Rules:** each **detachment** grants your army a **Force Disposition**. The mission the two
armies play is a function of **both players'** dispositions, and each mission offers a choice
of **three terrain layouts** with its own deployment map.

**Confirmed not in the core rules.** Searching all 129 extracted sections:
`Force Disposition` 0 hits, `primary` 0, `secondary` 0, `victory point` 0. The core rules only
*defer* to the mission ("if a mission uses objectives, it will state where they are located" —
14.01; "a mission's deployment map may define the location and dimensions of each terrain
area" — 13.01). Searching all 15 PDFs in the project: `PRIMARY MISSION` 0, `VICTORY POINT` 0,
`LAYOUT` 0. **The missions pack is a separate publication that we do not have.**

**What we already hold.** The disposition half of the system is in hand — every detachment in
`data/mfm.json` carries its granted disposition. Across 346 detachments there are exactly five:

| Force Disposition | Detachments granting it |
|---|---|
| TAKE AND HOLD | 100 |
| PRIORITY ASSETS | 77 |
| DISRUPTION | 64 |
| RECONNAISSANCE | 59 |
| PURGE THE FOE | 46 |

So the pairing space is 5 × 5 — at most 15 unordered match-ups. (The sample list *Berzessed*
runs Berzerker Warband, which grants PURGE THE FOE; that matches the Force Disposition
recorded in its New Recruit export, so the two data sources agree.)

**Now recovered** (see `MISSION_SOURCES.md`): the complete 5x5 matrix of 25 primary missions,
the 18 secondary names, and fully dimensioned terrain layout images — three per matchup,
carrying board size, deployment map, every terrain piece in inches, and typed objective
placements. **Still missing: the scoring text** of the 25 primaries and 18 secondaries.

**The structure is the bigger error.** There are two separate lookups: the *primary* is keyed on
the **ordered** pair (your disposition x opponent's), so **each player plays a different
primary simultaneously**; the *terrain layout* is keyed on the **unordered** pair. The engine
has one shared mission for both players.

**Engine:** six missions, five deployment maps and eight terrain layouts — **all invented by
me**, selected independently from a menu. The *structure* is wrong, not merely the content:
players do not pick a mission, their detachments determine it.

**Sequencing consequence.** Phase B can now proceed: the layout images give board size,
deployment zones, terrain areas, feature categories and objective placement — everything needed
to author boards correctly. Only the *scoring* text is still outstanding, and that affects
Phase C, not B. **Phase A remains unaffected either way.**

---

## High

### H1 — Allocation groups and lowest-save-first `05.03`–`05.04`
**Rules:** the defender divides the target unit into groups (one per CHARACTER model, one
per distinct W/Sv/InSv profile), declares an allocation order under stated constraints
(wounded non-character group first; character groups last; wounded characters before
unwounded), then resolves saves **from lowest roll to highest**, allocating each to a model
in the current group — preferring an already-wounded model — until that group is wiped.

**Engine:** treats a unit as homogeneous; no groups, no ordering, no lowest-first.

**Effect:** currently mild, because the engine has no attached units and imports collapse
each unit to a single profile. It becomes important the moment H3 lands, and it is what
makes `[PRECISION]` meaningful.

**Fix:** large, and best done *with* H3 rather than before it.

### H2 — Control is evaluated every phase, and can be secured `14.02`–`14.03`
**Rules:** level of control is determined at the end of **each phase and turn**. A secured
objective stays controlled even after you leave, until the opponent's level of control
exceeds yours at the end of a phase.

**Engine:** recomputes control only at end of turn; no concept of securing.

**Fix:** medium — hook control evaluation into phase transitions and add a secured flag.

### H3 — Attached units `19.01`–`19.04`
**Rules:** Leader units attach to Bodyguard units before the battle and fight as one unit,
with combined keywords and ability-scoping rules.

**Engine:** no support at all — every unit is independent.

**Note:** your New Recruit export already carries `metadata.leaders`, so the data to
reconstruct attachments is *in the file we are already parsing*.

**Fix:** large; a real change to the unit model. Prerequisite for H1 being worthwhile.

### H4 — Intrinsic Fights First units `12.04`, `24.13`, `11.04`
> **Correction.** An earlier revision of this document claimed charging does *not* confer
> Fights First. That was wrong: `11.04` states that after a charge move, until the end of
> the turn, **each model in the charging unit has the Fights First ability**. The engine's
> observable behaviour — chargers strike first — is therefore already correct.

**Rules:** the Fight phase resolves all Fights First units first, players alternating, then
all remaining eligible units, alternating. Fights First is an **ability** (24.13) that a
unit can have intrinsically, and that charging grants for the turn.

**Engine:** treats `u.charged` as the *only* source of first-strike priority.

**Effect:** narrower than first assessed. A unit with an intrinsic Fights First ability
(e.g. Howling Banshees) does not get it, and neither does anything granted it by a rule
other than charging.

**Fix:** small — introduce a `fightsFirst` flag set both by the charge and by the ability,
and have `canFightNow` key off that instead of `charged`.

### H5 — Hidden models `13.09`
**Rules:** a model is hidden while **both** conditions hold — it has the
INFANTRY/BEASTS/SWARM keyword and is within a terrain area containing one or more **dense**
terrain features, **and** its unit made no ranged attacks this turn or the previous turn.
A hidden model is visible only to enemy models within their **detection range**, 15" by
default.

**Engine:** no concept of hiding. Visibility is a pure line-of-sight test.

**Effect:** substantial tactically — it is what stops long-range firepower from deleting
infantry sitting in cover, and it creates a real cost to shooting (you give away the
position for two turns). Its absence makes gunlines much stronger than they should be.

**Fix:** medium, and dependent on M2 — "dense terrain feature" must exist as a terrain
category first. Also needs per-unit tracking of "made a ranged attack" across two turns.

---

## Medium

- ~~**M1 Close-quarters shooting `10.06`**~~ — **DONE.** Shooting is now a *type* selection
  (10.02), not a target filter. `shootingTypes(u)` returns what a unit may pick, and
  `weaponUsable` / `validTargets` take that type:

  | type | eligible if | while shooting |
  |---|---|---|
  | normal (10.04) | unengaged, did not Advance | everything, subject to 24.07 |
  | assault (10.05) | unengaged, **did** Advance, has an `[ASSAULT]` weapon | only `[ASSAULT]` weapons |
  | close-quarters (10.06) | **engaged**, did not Advance, has a `[CLOSE-QUARTERS]` weapon **or** is a MONSTER/VEHICLE | non-bulk: only `[CLOSE-QUARTERS]`, only at units it is engaged with. MONSTER/VEHICLE: anything, at **−1 to hit** unless it is a `[CLOSE-QUARTERS]` weapon at an engaged unit; `[BLAST]` still may not target an engaged unit |
  | indirect (10.07) | unengaged, did not Advance, has an `[INDIRECT FIRE]` weapon | those weapons may target units they cannot see; the target **always has cover**; an unmodified **1–5 fails**, or 1–3 if the unit Remained Stationary and a friendly unit can see the target |

  Two bugs fell out of building it. The old halves **disagreed**: `weaponUsable` rejected every
  non-Pistol weapon while engaged, which made the MONSTER/VEHICLE branch of `validTargets`
  unreachable — a VEHICLE locked in melee could not shoot at all, though the code read as
  though it could. And **indirect fire was still the 10th-edition rule**, a −1 to hit; in 11th
  it does not use the weapon's BS at all, so a BS 3+ mortar was hitting on 4+ where it should
  hit on 6.

  `js/ai.js` evaluates every eligible type and keeps the best target found across all of them.
  Covered by `tests/shootrun.js` (25 assertions).
- ~~**M3 Pile-in and consolidation**~~ / ~~**M5 Overrun**~~ — **DONE.** The Fight phase is five
  steps, not one: *start → pile in → fight → consolidate → end*. Both players move in the pile-in
  and consolidate steps, active player first, one move each per phase. None of it existed; units
  fought where they stood.

  | | |
  |---|---|
  | **Pile in** (12.03) | 3", eligible while engaged or having charged. The third clause — "was *selected* to make an overrun fight" — is **not** an eligibility test here, because that selection happens in the Fight step; it is granted by the fight type through `overrunPileIn()`. |
  | **Overrun fight** (12.06) | eligible while unengaged, or unengaged when the Fight step began but engaged since. Grants **one additional pile-in**, then attacks. This is how a unit whose charge target died reaches a new enemy instead of standing idle. |
  | **Consolidate** (12.08) | 3", open to anything that was eligible to fight. The mode is *forced*, first that applies: **ongoing** (engaged), **engaging** (an enemy within 3"), **objective** (an objective within 3"). |

  Engaging consolidation drags fresh enemies in: 12.08 requires that any unit it engages which has
  not fought yet becomes eligible and is given its swing, so those units are marked and the fight
  driver — which loops until nobody is left — picks them up.

  **A bug found while building it:** `consolidateMode` first measured "within 3" of an objective"
  to the objective *marker*. 14.02 defines range to a terrain objective as being *within its area*,
  so the distance is to the **area**, and measuring to the centre made objective consolidation
  unreachable on any area wider than 6" — a unit standing just outside such an area is already
  more than 3" from the middle of it. `gapToArea` fixes it. In the test the unit consolidates onto
  the objective and its level of control goes 0 → 10.

  A blob moves as one circle, so "each model that is moved must end closer to the closest target"
  becomes "the unit closes on its target", and "models in base contact cannot be moved" has no
  meaning. What survives is what decides games: reaching a new enemy, and stepping onto an
  objective after winning a combat. Covered by `tests/fightrun.js` (33 assertions).
- **M4 New abilities** — `[CLEAVE X]` (24.06: melee analogue of Blast — +X dice per five
  models in the target, if all the weapon's attacks share one target), `[CLOSE-QUARTERS]`
  (identical to Pistol for rules purposes; the importer already maps it), and `[ONE SHOT]`.
  Small, self-contained additions to the existing keyword machinery.
- **M6 Melee multi-targeting `04.02`** — a melee weapon may target up to **A** different
  engaged units; the engine allows one.
- ~~**M7 Movement extras**~~ — **DONE as rules**, but read the data caveat below.

  | | |
  |---|---|
  | **Strategic reserves** (20.01–20.03) | declared before the battle, capped at 50% of the points limit, do not block deployment from completing, arrive from round 2 |
  | **Ingress move** (20.04) | wholly within 6" of a battlefield edge, more than 8" from every enemy, out of the opponent's zone before round 3, no other move that turn; un-arrived reserves destroyed at the end of round 3 |
  | **Deep Strike** (24.09) | lifts the battlefield-edge requirement entirely |
  | **Scout move** (24.31–24.32) | pre-battle, Scouts X", must start wholly within your own zone and finish more than 8" from every enemy. Resolved in `beginBattle` |
  | **Surge move** (21.02) | the move type, ready for a rule to trigger it; nothing in the data does yet |
  | **Plunging fire** (22.05) | the TOWERING clause only — the other asks whether the attacker stands on terrain 3"+ in height, and features here have a footprint but no height |

  > **~~The data does not carry the abilities.~~ THIS WAS WRONG — corrected 2026-08-05.**
  > BSData does carry them, as `infoLinks` with `type: "rule"` on the datasheet. Both examples
  > cited below are false in exactly the cases they name:
  >
  > | datasheet | rule infoLinks BSData actually publishes |
  > |---|---|
  > | Space Marines *Scout Squad* | `Scouts`, `Infiltrators`, `Oath of Moment`, `Templar Vows` |
  > | Aeldari *Rangers* | `Infiltrators`, `Stealth`, `Battle Focus` |
  >
  > They were invisible because `Lib.index()` indexes a node only if it has profiles /
  > selectionEntries / entryLinks / costs / characteristics, and a rule node has none of those,
  > so rule targets never entered `by_id`; and `Lib.profiles()` keeps a link target only if it
  > has `characteristics`, which a rule never has. `core_from_catalogue` in
  > `build_compendium.py` now reads them, taking datasheets with ≥1 core ability from 398 to
  > **1,113 of 1,524**. See `docs/GLIDEPATH.md` §1. The PDF overlay described below still runs,
  > as a supplement rather than the source.
  >
  > The lesson is the expensive part: this claim was asserted in a code comment, propagated
  > into three documents, and drove a whole PDF-extraction tool — and it was checkable in one
  > grep against the catalogue cache the whole time.

  The faction pack PDFs do carry them too, on a line that parses cleanly:

  ```
  KEYWORDS: Infantry, Aeldari, Character, Epic Hero, Anhrathe, Prince Yriel
  ABILITIES
  CORE: Leader, Scouts 7"
  ```

  `tools/extract_core_abilities.py` reads those into `data/core_abilities.json` and
  `build_compendium.py` merges them by name. **277 datasheets** carry a CORE line across the 13
  packs. Two things about the parse were not obvious: Dark Angels prints `CORE:` *above*
  `KEYWORDS:` rather than below, so a CORE line has to be able to attach to the block beneath it
  as well; and a long KEYWORDS line wraps, so the datasheet's own name — its last keyword — is
  not on the line you matched. Anchoring on the page's capitalised title instead fails badly,
  because the running header matches too and every CORE line on the page collapses onto it
  (194 datasheets → 18).

  **The overlay's honest coverage number is 75.** Of the 277 overlay names, only 75 exist as
  matched-play datasheets; the rest are "webway gate", "karandras", "bonesinger", "wasp assault
  walker" and the like. The PDFs in `data/pdf/` are the **WARHAMMER LEGENDS** faction packs,
  whose datasheets this build excludes by design. That no longer blocks anything: the
  catalogues are the source and reach 1,113 datasheets, so dropping the index/codex PDFs in is
  now an optional top-up rather than the highest-value work in the project.

  ### 24.20 INFILTRATORS — DONE 2026-08-05

  > "During deployment, if every model in a unit has this ability, it can be set up anywhere on
  > the battlefield that is more than 8" horizontally from your opponent's deployment zone and
  > all enemy units."

  `Game.infiltrateLegal` implements it and `deployUnit` takes that branch only when
  `canInfiltrate` is true, so ordinary deployment is unchanged. **8", not 9"** — that is the
  11th-edition distance and the same `RESERVE_SAFE` that 24.09 and 24.32 use. Measured from the
  footprint edge, as 24.09 is. A position inside the enemy zone measures 0" from it and is
  refused. "Every model in a unit" is read at unit level, the same approximation this document
  records for 24.13.

  ### The rules were implemented and nothing called them

  Until 2026-08-05 all of the above was **unreachable in a real game**. `Game.setReserve` had no
  caller outside `tests/reserverun.js` and `Game.canInfiltrate` had no caller at all, so 121 of
  460 units in real tournament armies could Deep Strike and none ever did. `AI.chooseReserves`
  and `AI.takeReserves` now use them.

  **A ledger item is not closed when the rule is written — it is closed when something invokes
  it.** Grep for a caller in `js/ai.js` and `js/ui.js` before ticking one off.

  Covered by `tests/reserverun.js` (39 assertions) for the rules, and
  `tests/ingressrun.js` (29 assertions) for the callers.

---

## Proposed order

Reordered after C7: **cover cannot be finished before terrain exists**, so C1 moves out of
the first pass. What is left in Phase A is genuinely independent of everything else.

**Phase A — DONE (C3, C4, C5, H4, M4; charge distance from C6).**
Verified by a dedicated conformance suite plus the existing math, soak and importer suites.
**M6 was deferred, deliberately:** 04.02 permits a melee weapon to target up to *A* different
units, but the extracted rules do not make clear how that weapon's attack dice are divided
between them, and 04.03 resolves attacks per-enemy-unit. Guessing the split would introduce a
new error in place of a known, conservative simplification, so melee remains single-target
until the rule is confirmed.

*(original scope)* **quick wins, no dependencies (C3, C4, C5, H4, M4, M6).**
Six small changes, none of which touch terrain. Between them they fix melee output,
illegal shooting, engagement distance and first-strike ordering. Expect the 40-game soak's
*outcomes* to shift noticeably from C5 alone — units will lock into combat far more readily.

**Phase A′ — charge rework (C6).** Roll-then-select, full-distance requirement,
multi-target charges. Depends on C5 for the distance maths, so it goes in the same pass
rather than being done twice.

**Phase B — DONE (C7, then C1, C2, H5).**
The area/feature model landed first, then cover, terrain objectives and Hidden on top of it.
All eight terrain layouts were re-authored as areas containing categorised features, each
with six typed objectives (home / centre / no man's land) and 180-degree rotational symmetry.
Objective control is now by presence in the area, evaluated at the end of every phase.
Verified by a dedicated Phase B suite plus the seven existing suites.

*Consequence worth knowing:* Solid (13.11) means a dense wall blocks sight even for a model
standing inside the same area, unless it is inside the wall itself. Combined with Hidden that
makes ground-floor ruins genuinely concealing — and genuinely blind. Upper floors, which would
let a model see over its own walls, need a third dimension the board does not have.

**Phase C — DONE (H2).** Level of control is evaluated at the end of every phase, and an
objective can be *secured* by a unit whose datasheet says so, persisting until the opponent's
level of control exceeds yours.

**Phase D — H1 DONE, H3 outstanding.** Allocation groups landed first, which turned out to be
the right order: they are independent of attached units and immediately correct for imported
rosters. Units now carry `groups` (one per CHARACTER model, one per distinct **W/Sv/InSv** as
05.03 requires); `models` and `wounds` are derived from them. Saves are rolled, sorted
**lowest-first**, and each is resolved against *the group it is allocated to*, so the save
characteristic can change mid-sequence. A group must be wiped out before the next is touched.

> **Correction to an earlier claim in this document and in conversation.** An earlier note said
> a T'au list's Shield Drones would defend like battlesuits. That was based on a *synthetic*
> fixture that invented drone models. In 11th edition T'au drones are **wargear/abilities on the
> model, not separate models** — a real roster contains none. Checked against an actual 2000pt
> T'au list: zero drone model profiles, and every multi-profile unit (Shas'ui vs Shas'vre) has
> **identical** W/Sv/InSv, so 05.03 correctly collapses them into a single group. Allocation
> groups still matter — genuinely mixed units exist, and attached CHARACTERS (H3) will create
> them — but they change nothing for that list.

**H3 attached units — DONE.** Leaders are paired with bodyguards during Muster, read straight from
the datasheet's own Leader ability ("can be attached to the following units: …"). The leader's models
become a CHARACTER allocation group, which 05.03 places last — so bodyguards absorb attacks until they
are gone, and only `[PRECISION]` can reach the character early. Keywords, weapons and abilities combine
(19.03–19.04), and the leader stops existing as a separate unit.

*Bug worth recording:* because attaching copies the leader's abilities onto the host, a naive second
pass saw the host as a leader itself and chain-attached whole units together. The leader/bodyguard
split is now decided from the original datasheets **before** any merging, and 19.01's one-leader-per-
bodyguard limit is enforced.

**Phase E — DONE, and with M6 resolved the conformance ledger has no open items.** M1, M3, M5,
M6 and M7 are all implemented, and 12.04's alternating activation with it.

What is left is not rules conformance any more:

- ~~**Data.**~~ **Closed 2026-08-05.** The catalogues *do* carry core abilities, as rule
  infoLinks; see the correction above. 1,113 of 1,524 datasheets now have at least one.
- **Height.** Terrain features have a footprint but no height, which is what the second half of
  plunging fire (22.05) and the vertical component of engagement (03.04) both want. **This is
  now the largest open item.**
- ~~**The blob.**~~ **Closed 2026-08-06.** The footprint is an oriented rectangle with five
  formations. The approximations left in the list above are no longer circle artefacts — they
  are consequences of models being *derived* from the footprint rather than placed by the
  player, which is a separate and much larger change.

## The compendium (data, not rules)

The audit above is about rules conformance; this is about *coverage*. Until now the engine ran
on a dozen hand-written datasheets plus whatever a New Recruit import happened to carry.
`tools/build_compendium.py` now extracts **every** datasheet the 11th-edition catalogues publish
straight from [BSData/wh40k-11e](https://github.com/BSData/wh40k-11e):

```
44 catalogues · 1524 datasheets · full weapon profiles and wargear option trees
30 armies · 1435 datasheets · 346 detachments · all priced against the Munitorum Field Manual
```

[Legends] / [Crusade] / [Crucible] datasheets are excluded — 776 of them — so what remains is
what a matched-play army can actually field.

What made this non-trivial:

- **`entryLinks` cross catalogue boundaries.** A unit in one file routinely points at a shared
  entry in another, so the extractor loads every catalogue into one library and resolves
  `targetId` globally rather than per file.
- **Crusade bookkeeping pollutes the option tree.** Battle Honours, Battle Scars, Battle Traits
  and campaign tallies are modelled as selectable options. They are filtered out by name.
- **Duplicate profiles.** The same unit profile is often reachable by several paths; profiles are
  de-duplicated before the datasheet is written.
- **Containers vs choices.** BattleScribe interleaves structural groups ("Wargear", the model
  group itself) with real choices ("Fusion blaster"). Conflating the two makes a mandatory model
  group switch on every optional weapon beneath it — which is exactly what the first version did.

**The drone question, settled by the data.** The extraction independently confirms the earlier
correction: a Crisis Sunforge Battlesuits datasheet lists `Drones (0-2)` as a *wargear group*
nested under the model's Wargear, not as models in the unit. The user was right.

### C2 partially addressed: Force Dispositions reach the app

The audit's C2 said the engine's single shared mission is a *structural* error, because 11e
crosses the ordered pair of Force Dispositions and each player scores a different primary.

The spine for that now exists. `data/mfm.json` turned out to carry, per army, each detachment's
Detachment Points, **Force Disposition** and enhancements — 346 detachments across the 30 armies.
`tools/build_compendium.py` joins that to the catalogue datasheets and writes
`data/compendium/armies.json`; the Army Builder exposes Faction / Detachment / Force Disposition
as dropdowns, and Battle Setup crosses the two players' dispositions through `PRIMARY_MATRIX`
(js/data.js) to name the primary each would score.

**Closed 2026-08-04 — the paragraph that stood here is out of date and is kept only for the
record.** It said the primaries were "reported, not scored", and that closing this needed the 25
mission cards machine-readable. Both were done: all 25 primaries and 18 secondaries are
transcribed to `missions/primary|secondary/*.mission` (edit **those**, never the generated
`data/missions/primaries.json`), and `js/primaries.js` scores clause text against explicit
patterns — **100/100 primary clauses and 32/32 secondary**. Unmatched clauses report as unscored
rather than silently zero. Each player scores their own primary, crossed from the two Force
Dispositions.

A cross-check that holds: `primaryFor('Purge the Foe', 'Reconnaissance')` returns *Consecrate*,
matching the Consecrate mission card's own "OPPONENT · RECONNAISSANCE" header.

### Detachments and enhancements

An army takes one or more detachments, paying each one's Detachment Points, and the first taken
is the primary — it supplies the Force Disposition. An enhancement is then given to a specific
model, which 19.x is explicit about: *"abilities that affect a single specified model (e.g. from
an enhancement) only ever apply to that model, even while part of an attached unit"*, and the
Attached Units table lists the source of such an ability as *"a specific model (e.g. the bearer
of an enhancement)"*. So the builder assigns enhancements per CHARACTER, not army-wide:
EPIC HEROes are excluded, no model takes two, and no enhancement is taken twice.

**Not sourced:** how many Detachment Points an army gets. Army construction is not in the core
rules PDF (chapter 16 covers actions, not list building), and the Munitorum publishes the cost
of each detachment but not the budget. The app therefore treats the budget as a setting with a
battle-size default, flags overspend rather than blocking it, and says so in the README. The DP
costs themselves are real data.

### Two extraction bugs worth recording

**Category links were overriding, not adding.** `Library.resolve` copied a link's
`categoryLinks` over the target's. Chaos Daemons links to Chaos Space Marines datasheets and
tags them "Shadow Legion"; that tag replaced the target's battlefield role and `Faction:` entry.
369 datasheets had no role and 272 no faction. Categories are now unioned, and role coverage in
the builder data is 1430/1435.

**Crusade Battle Traits were being attached to every datasheet as abilities.** `SKIP_OPTION`
filtered the campaign subtrees out of the wargear option tree, but `extract_unit`'s `gather()`
walked the same subtrees unfiltered when collecting ABILITIES. Battle Traits are offered to any
unit in any faction, so a **Leman Russ Battle Tank** carried 24 abilities including "Born
Hunter" (Scouts 9"), "Bio-acid Burns" (Feel No Pain 5+), "Shadow Stalker" (Stealth) and
"Predatory Urge". **814 of 1,524 datasheets** had a Scouts grant they were not entitled to.

This mattered more than it looks, because the engine reads ability *text*: `hasCover` looks for
Stealth, `fnp` is parsed out of "Feel No Pain X+", `hasFightsFirst` looks for Fights First, and
M7 looks for Scouts. Every one of those was being handed out wholesale. Found while building M7,
which was the first thing to make the pollution visible. `gather()` now applies `SKIP_OPTION`
too; the Leman Russ is down to its own two abilities.

**"Armor" vs "Armour".** BSData and the Munitorum disagree on spelling in ways that are never
meaningful. The army join normalises those before matching; without it, "Ancient in Terminator
Armor" and "ancient in terminator armour" were different datasheets.

### A fourth, and the worst: shared datasheets carried the wrong army's price

The MFM index was keyed by datasheet *name* alone, so a name priced by several armies took
whichever army's entry loaded last. A `Chaos Rhino` costs 65 points for Chaos Space Marines,
75 for World Eaters and 80 for Thousand Sons; the builder quoted one of those to all three.
**65 of 1,435 offered datasheets were mispriced.**

The fix is structural rather than a patch: the index is keyed by `(faction, name)`, each
catalogue resolves only names that are unambiguous for it, and `armies.json` carries the tier
list *per army row*. Everything downstream — the list column, the datasheet panel, the price
paid on add — takes tiers from the army context rather than the catalogue.

`tools/audit_points.py` now guards it, and reports clean: all 1,435 rows priced, every one
matching the Munitorum entry for its own army, tier shapes identical. It also cross-checks the
Munitorum against the catalogue's own cost — 1,298 agree, 16 differ (the catalogue is behind;
the Munitorum wins).

### A third: the YAML reader split quoted scalars on their commas

`tools/update_mfm.py` ships a hand-written YAML subset reader (no pyyaml). Its flow-collection
splitter tracked `{`/`[` nesting but not quotes, so
`{name: "Through Unity, Devastation", points: 30}` split at the comma inside the string and the
enhancement came through as `"Through Unity` with the rest discarded. Three enhancements were
affected across 1,199.

The naive fix — treat any quote as opening a scalar — broke four more: `Assassins' Eye
(Upgrade)`, `Weavers' Wail`, `On the Archtraitor's Bridge`. Those apostrophes sit mid-token and
are not quotes at all. A quote only opens a scalar where a scalar can start, so the splitter now
tracks that position explicitly. Covered by `detrun.js`, which asserts no enhancement name
contains a stray quote or is suspiciously short.

### C8 closed: per-player primaries score

The audit called the single shared mission a *structural* error. It is now fixed end to end.

All 25 primary cards are transcribed (`missions/primary/*.mission` → `data/missions/primaries.json`:
100 scoring clauses, 11 Objective Actions). `js/primaries.js` compiles each clause's **text**
against a table of explicit patterns — the transcription says what the card says, and every
interpretation lives in one reviewable place. The engine picks each player's mission from the
ordered disposition pair and scores it at the card's own trigger:

| trigger | when it fires |
|---|---|
| `end-of-command` | end of that player's Command phase — and at end of turn in round 5, which every card calls out |
| `end-of-turn` | end of that player's turn |
| `end-of-battle` | once for **both** players when the battle ends |

Supporting state the cards need and the engine now keeps: home-objective ownership (settled at
setup from the deployment zones, because the cards distinguish *your* home objective from your
opponent's constantly), objective control at the start of the turn, kills in the previous turn,
and a per-unit stamp of where each unit was standing when the turn began — *"enemy units that
started the turn within range of an objective are destroyed"* cannot be reconstructed after the
unit is dead. The 20 VP ceiling is enforced per turn; an End of Battle award sits outside it.

**74 of 100 clauses compile, and 12 of the 25 missions are fully scoreable.** Every remaining
clause depends on a mission's Objective Action or on operation markers — *trapped*, *decoyed*,
*triangulated*, *consecrated*, *surveilled*, *secured the asset*, *committed sabotage*. Those are
raised as **M8**. They are not guessed at: an unmatched clause is reported as unscored rather than
silently counting zero, and the setup screen tells you which card is only partly implemented
before you start the battle.

### Secondaries are real now

The nine secondaries the engine shipped with were invented by me. All 18 real cards are
transcribed (`missions/secondary/*.mission`) and scored by `js/secondaries.js` — **32 of 32
clauses across 18 of 18 cards**.

A card scores differently depending on how it was taken, which is why every block carries
`mode: fixed | tactical`. Tactical cards cycle: score, discard, redraw, reshuffling the discard
pile when the deck empties. Fixed cards are named at list building and kept all battle, and only
four of the 18 are Fixed-eligible — a fact the card art encodes and the site's index confirms
independently.

Two secondaries carry their own Objective Action (Cleanse and Plunder, which explicitly exclude
each other via their WHEN DRAWN clauses). `MISSION_ACTIONS.available` therefore returns options
from a player's primary *and* their active secondaries, with the once-per-turn and
distinct-target limits tracked per action rather than globally.

A finding worth recording: **the attacker and defender printings of every secondary are identical
apart from livery** — verified by pixel comparison, only rows 0–370 differ. So the deck is 18
cards, not 36.

### Verification

- `cx_test.js` — 54 assertions: index and armies.json load, search ranks, MFM tiers resolve
  (Sunforge 125/125/135 by Nth unit), option-filtered loadouts drop unpicked weapons, all 1,524
  datasheets convert with finite characteristics and unique ids, all 30 armies have datasheets,
  every detachment names one of the five dispositions, and no [Legends]/[Crusade] entry survives.
- `cx_soak.js` — 30 full games, one per Munitorum army, lists drafted the way the builder does
  (army → detachment → datasheets by role), ~3,400 actions, save/load round-trip after each.
  No errors.
- `primrun.js` — 18 assertions: both players get their own, *different* mission from the
  ordered pair; home objectives are owned; all three triggers evaluate; the 20 VP per-turn cap
  holds; nothing scores before round 1; End of Battle awards; all **25 disposition pairings**
  play a full game with no errors; and the missions survive a save/load round-trip.
- `secrun.js` — 19 assertions: 18 cards load, four are Fixed-eligible, Tactical draws/scores/
  discards/redraws, Fixed keeps its two all battle, ineligible Fixed picks are rejected, the
  Cleanse and Plunder actions run, 30 games across both modes with **no unscored clauses**, and
  the state survives save/load.
- `detrun.js` — 24 assertions over all 346 detachments and 1,199 enhancements: every detachment
  names a disposition and costs 1–3 DP, every enhancement is priced and its name intact, DP sums
  correctly, the first detachment supplies the disposition, and the CHARACTER / not-EPIC-HERO
  eligibility rule holds for all 364 eligible bearers.

That soak surfaced a real engine bug that had nothing to do with the compendium, recorded below.

### Bug found by the soak: attachment cycles broke save and undo

`attachLeader` stores `host.leaders = [leader]` **and** `leader.attachedTo = host`. That is a
reference cycle, and both `serialise()` and `snapshot()` run the unit list through
`JSON.stringify`, which throws on it. Autosave swallows the exception in a `try/catch`, so the
symptom was silent: **any battle containing a Leader stopped autosaving and could not be
undone.** H3 shipped this; the soak caught it because it round-trips every game.

Both paths now pack the link as uids (`Game.packUnit`) and restore the references on load
(`Game.relink`). Deserialisation also rebuilds the host's combined datasheet through the
extracted `Game.mergeDef`, since `findDef` only knows the unmerged one. Covered by `saverun.js`
(19 assertions, including that a second round-trip does not duplicate the leader's weapons).

## Where next

See `docs/GLIDEPATH.md` for the full analysis.

**This section is superseded — kept for the record, because two of its three predictions were
wrong.** It named an AI opponent and formation footprints as the changes that would alter what
the project is. Both were built (2026-08-05 and 2026-08-06 respectively). But:

- *"Formations first, because an AI needs a board where position means something"* — the AI was
  built first, at the user's direction, and worked fine on circles.
- *"M3 and M5 are much easier once a unit has a frontage"* — both were completed without
  formations; `moveToward` on the centre plus derived model points was enough.
- Formations were ultimately justified by a melee-vs-shooting skew that **turned out to be an
  artifact of list selection** (GLIDEPATH §3F). They are still a better abstraction, but not
  for the reason given here.

The largest genuinely open item is now **terrain height**.

## Open questions

1. ~~**Battle-shock** (01.07, 08.03) — not yet read closely.~~ **Checked 2026-08-05, and it was
   wrong.** 08.03 requires a roll for each unit that is *either* at/below half-strength **or**
   already battle-shocked, and a shocked unit recovers only if that roll succeeds. The engine
   cleared battle-shock outright from anything not below half strength, with no roll — so a
   shocked unit that clawed back above half recovered for free. 01.07 spells out the exact
   counter-example. Fixed; covered by `tests/shockrun.js`.

   **Still unsourced in the same function:** the Synapse auto-pass uses a hardcoded 9" and
   applies to *any* nearby unit with no TYRANIDS keyword check. That is engine logic standing in
   for a datasheet ability and I cannot find it sourced. Same category as the invented
   secondaries were — flagged, not fixed.

   **The wider lesson.** This item was marked "worth checking" and never was, and it took one
   diff against `data/rules_core.json` to find. That prompted the systematic pass over every DONE
   item — see *The verification pass* above. It found three more wrong (24.16, 24.23, 12.04),
   which is a 4-in-15 error rate among things the ledger called finished.
2. **Vertical engagement** (03.04) — engagement range is 2" horizontally *and 5" vertically*.
   The board is modelled in two dimensions, so the vertical component is out of scope; worth
   noting as a deliberate simplification rather than an oversight.
3. **Blob model.** Several rules (allocation groups, coherency 03.03, pile-in, cover
   requiring *every* model to qualify) assume individually-placed models. Full conformance
   eventually argues for per-model positions, which is a much larger change than anything
   listed above. Phases A–C are achievable without it; D is where it starts to bind.
4. **Secondary objectives.** The engine's nine secondaries are invented. Whether 11th edition
   still uses a drawn secondary deck at all is unknown until we have the missions pack.
5. **Mission definitions.** The six built-in missions are original inventions scored on
   3" markers. C2 will require rewriting them against terrain objectives.


---

## The movement audit (2026-09-01)

Four items, all found by reading 13.06, 09.07, 21.03 and 23 against the code rather than
against the previous audit's notes. Every one of them was a rule the engine had *simplified in
the permissive direction* — the opposite of the terrain approximations, which are all strict.

### M9 — FLY passed through everything, for free `21.03` `13.06`

13.06 names exactly four keywords for horizontal movement through dense terrain:
**INFANTRY/BEASTS/SWARM/MOBILE**. FLY is not among them. What FLY buys is the *option*, before
a normal, advance, fall-back or charge move, to **take to the skies** (21.03): subtract 2" from
the maximum distance, and for that move ignore vertical distance, move through all models
including MONSTER/VEHICLE ones, and move through every category of terrain feature.

The engine had FLY in `movesThroughTerrain` beside INFANTRY, so **271 of 1,532 datasheets** —
every Battlesuit, jetbike, skimmer and flyer — ignored terrain permanently and paid nothing.
`Game.takeToTheSkies(u)` is the declaration; `u.skies` is read by `movesThroughTerrain` and
`moveAllowance`, and is cleared when the move ends, so it cannot leak into the next one.

Two things fell out of this that are worth recording:

- **MOUNTED is not on the list.** 94 datasheets carry it, 16 carry MOBILE. A bike squad goes
  around a ruin. Checked against the catalogue rather than assumed, because the keyword reads
  like it ought to be there.
- **Moving through models needed no code at all.** The engine validates a move's endpoint for
  overlap and engagement and never tests the path against other units, so passing over a model
  is already free for everyone. The half of 21.03 that looked expensive was already there, and
  the half that looked free was the bug.

### M10 — a fall back cost nothing `09.07` `06.03`

09.07 makes the caller choose a mode before moving. **Ordered Retreat** is available only to a
unit that is not battle-shocked; otherwise the unit *must* make a **Desperate Escape**, which
takes a hazard roll (06.03) per model — each 1-2 inflicting a mortal wound, or 3 if every model
in the unit is a MONSTER/VEHICLE — and lets it move through enemy models. A steady unit may
choose a Desperate Escape anyway, and then makes a battle-shock roll after moving.

The engine had one fall back, free of charge, which quietly made battle-shock much cheaper than
the rules intend. `tryMove` takes the mode as `opts.fallback`; the hazard rolls are made *before*
the unit moves, as the rule says, so a unit can be destroyed by its own retreat and never move.
`battleShockRoll(u)` was extracted from `battleShockTests` for the after-move test rather than
copied, and 24.35 uses it too.

### M11 — AIRCRAFT played as ground units `23.01`–`23.04`

All 32 AIRCRAFT datasheets deployed on the table and drove around on it. Section 23 is short and
every line of it was missing:

| | |
|---|---|
| 23.01 | placed in strategic reserves in Declare Battle Formations — never set up on the battlefield |
| 23.02 | eligible for no move type but an ingress move; returns to reserves at the end of every opposing turn; being engaged *solely* with AIRCRAFT does not stop a normal or advance move |
| 23.03 | Plunging Fire has no effect on attacks by or against them |
| 23.04 | cannot declare a charge; only FLYING units may charge one; only FLYING models may fight one |

The reach question — charge targets, melee targets, pile-in, consolidation — is asked once, in
`Game.canReach(u, t)`, rather than four times.

One consequence had to be fixed alongside: **20.04's round-3 cull destroyed every unit still in
reserve**, with no memory of whether it had ever arrived. An aircraft that ingressed in round 2
and went home at the end of round 3 would have been destroyed for obeying 23.02. The rule's
exception is "units that have not made one or more ingress moves", so `u.everIngressed` now
records it.

### M12 — SUPER-HEAVY WALKER `24.35`

A titanic engine may, before a normal, advance or fall-back move, take the MOBILE keyword for
the duration of that move — and rolls a D6 when the move ends, becoming battle-shocked on a 1.
That is the only way anything without INFANTRY/BEASTS/SWARM/MOBILE crosses dense terrain in this
engine, since the 2"-height clause needs height data the features do not carry. `declareMobile`
sets it, `endMobileMove` charges for it.

**What is still missing from 13.06** is vertical movement and feature height: the climb rules,
the 2" clause that lets any model step over a low wall, and ending a move on an upper surface.
Both remaining gaps are strict rather than permissive — the engine refuses moves the tabletop
would allow.

All of it is asserted in `tests/wallrun.js`, and `tools/geom_golden.js` diffs **IDENTICAL**
across the change: nothing here altered the geometry, only who is allowed to use it.


---

## M13 — Transports (2026-09-01) `18.01`–`18.05`

**Never on the ledger, and never implemented.** `embark` appeared zero times in the engine, so a
Rhino drove around empty while the squad that paid for it walked. 110 datasheets carry the
TRANSPORT keyword and **32 of 80 cached tournament lists field at least one** — 70 transports
between them — so this was not an edge case, it was the movement plan of a third of the corpus.

| | |
|---|---|
| 18.01 | capacity in MODELS, keyword-gated, and units may **start the battle embarked** |
| 18.02 | embark after a normal, advance or fall-back move, from within 3" |
| 18.03/18.04 | the disembark move, in three **forced** modes |
| 18.05 | emergency disembark from a destroyed transport |

**An embarked unit is simply not on the battlefield** — `deployed` false, exactly as a unit in
strategic reserves is — so every question the engine asks through `live()` excludes it with no
extra check: targeting, objectives, visibility, fight eligibility.

**The three disembark modes are not a choice.** What the TRANSPORT did this phase decides:

| mode | when | reach | cost |
|---|---|---|---|
| Rapid | the transport made a normal or ingress move | 3" | cannot charge this turn |
| Tactical | it is stationary or has not moved yet | 3" | none — the unit may still make its own move |
| Combat | anything else | 6" | a hazard roll per model, battle-shocked, cannot charge |

After an **advance or fall-back** nobody may disembark at all, and a unit that embarked this
phase cannot get straight back out.

### Where the data was, and what it could not say

BSData publishes capacity as prose on an ability named "Transport": *"This model has a transport
capacity of 12 ADEPTUS ASTARTES INFANTRY models. It cannot transport JUMP PACK, WULFEN, …"*.
**108 of the 110 TRANSPORT datasheets parse** (the two that do not are a Stompa and a Manta,
whose abilities never state one). Capacity, the keywords a passenger must have, and the keywords
that bar it all come from that sentence.

**One requirement the data cannot express.** A datasheet's keyword list carries the unit type and
its sub-types — INFANTRY, BATTLELINE, TERMINATOR, JUMP PACK — but **not the faction keywords**,
which live on the catalogue: an Emperor's Children squad reads
`INFANTRY/BATTLELINE/GRENADES/CHAOS` and never `HERETIC ASTARTES`, though a Chaos Rhino asks for
exactly that. Enforcing it anyway refused every passenger in the corpus — 70 transports carrying
nobody. So a required keyword is enforced **only when something in that army publishes it**,
which keeps every restriction the data can express (a Terminator squad is still refused a Rhino)
and drops the ones it cannot. Permissive on faction, strict on everything else.

### The bug this uncovered

`nextDeployer()` asked whether a player had a unit that was `!deployed && !merged`, which is true
of a unit **in strategic reserves** and of one **embarked** — both already placed. The finder that
picks the next unit to set up skips them, so the moment a list started a squad aboard a Rhino,
deployment asked for a player with nothing left to do, got nothing back, and stopped: one squad
short, `allDeployed` false, the battle never began, and every driver sat in the deploy phase
until its step limit. The reserves half of that had been latent since 20.01 landed.

**Reachability was measured, not assumed** — the project has shipped "implemented and tested"
dead code twice (`setReserve`, `canInfiltrate`). Over real lists: 12 units start embarked across
six games and all 12 get out again.

Not modelled: firing decks (not a core rule), and the parenthetical exceptions-to-exceptions some
datasheets carry ("excluding TACTICUS CHARACTER models that began the battle attached to a
non-TACTICUS unit"), which are read as plain exclusions — the strict direction.


---

## The multi-agent conformance sweep (2026-09-02)

Twelve agents, one per rules area, each reading `data/rules_core.json` section by section against
the code, every claimed gap then handed to an independent agent told to **refute** it. The sweep
ran out of session budget partway through the refutation stage, so of ~110 claimed gaps only nine
were independently checked and the rest are **single-source and unverified**. What follows is what
survived a check — either a refuter's or mine.

**One finding I killed myself before acting on it**, which is the argument for the refute stage:
*"weapon-keyword matching is case-sensitive, so 122 [TWIN-LINKED] profiles are inert."* The
engine's lookup strings (`hasKw(w, 'Twin-linked')`) match the compendium's spellings exactly, and
`data.js` agrees. Implementing that "fix" would have been a day spent breaking working code.

### S2 — Stratagems resolved nothing `15.01`–`15.12`

`useStratagem` found the entry, checked the cost, subtracted the CP, printed a line and **returned**.
Every stratagem in the game was cosmetic. The list itself was eight invented 10th-edition entries:
*Go to Ground* and *Armour of Contempt* appear in no section of the rules file, and four core
stratagems were missing outright.

Replaced with the ten core stratagems the rules name, each with its **WHEN** window (own phase,
opponent's phase, or any), its **TARGET** clause, and an effect that happens:

| | |
|---|---|
| 15.02 Command Re-roll | re-rolls the charge or advance roll actually on the table |
| 15.03 Epic Challenge | the CHARACTER's melee weapons gain [PRECISION] for the phase |
| 15.04 Insane Bravery | the next battle-shock roll passes automatically; **once per battle** |
| 15.05 Explosives | 6D6 at a unit within 8", each 4+ a mortal wound |
| 15.06 Crushing Impact | T D6 after a charge: each 1 wounds you, each 5+ wounds them, capped at 6 |
| 15.07 Rapid Ingress | a reserves unit may ingress in the opponent's Movement phase, never in round 1 |
| 15.08 + 15.09 Fire Overwatch | the unit shoots with **snap shooting** — hits only on an unmodified 6 |
| 15.10 Smokescreen | a SMOKE unit has the benefit of cover for the phase |
| 15.11 Heroic Intervention | an unengaged unit within 12" may resolve a charge |
| 15.12 Counteroffensive | Fights First, and next to fight |

15.01's two restrictions are enforced once, for all of them, rather than per stratagem: **the same
stratagem not twice in a phase**, and **not two stratagems on the same unit in a phase**. Both are
cleared by `nextPhase`.

Two things worth recording about the implementation:

- **15.09 lands AFTER the modifiers, not before.** "Only hits on an unmodified 6, irrespective of
  BS or any modifiers" means the target number is overwritten once everything else has been
  computed. Setting it early let a [HEAVY] +1 drag it back to a 5.
- **`tgt.smokescreen === this.phase` was wrong** in a way only the statistical suite could catch:
  on a bare test harness both sides are `undefined`, so every attack in `tests/mathrun.js` took a
  cover penalty and every expectation came in 25% low — a 3+ quietly became a 4+. Compare the
  value for truth first.

### S3 — Only the active player gained CP `08.02`

"Both players gain 1 Command Point." Both. The engine granted one to the active player only, so the
whole CP economy ran at half rate: ten turns produced 5 CP a side instead of 10. Confirmed by a
refuter with a live run before the fix, and again after.

### S4 — A base cannot be moved through enemy models `03.01`

`canStandAt` refused a *destination* inside an enemy's engagement range, but nothing looked at the
**path**, so a unit walked straight through the squad screening a lane and ended up behind it.
**Screening did not work** — including for the formations work of 2026-08-06, which claimed it did
and tested only that a screened *destination* was refused.

`pathCrossesEnemy` samples the swept segment against each enemy footprint through `fpSepBetween`,
the engine's one authority on whether two footprints touch. The exceptions are the ones the rules
name: taking to the skies (21.03), SUPER-HEAVY WALKER (24.35), and a Desperate Escape (09.07). An
enemy the unit is *already* overlapping is skipped — that is a state the board should not be in, and
refusing every move out of it would trap the unit there.

`js/env.js` and `js/ai.js` mirror the rule; the RL action mask leaked 12 illegal moves per episode
until they did.

### S5 — A dead leader kept fighting `19.04`

"Abilities that affect a unit apply to every model in an attached unit **until the last model in
that leader unit is destroyed**." The merge was permanent, so a dead Khârn went on granting his
abilities *and his weapons* to the squad for the rest of the battle — the attached unit kept
swinging Gorechild with nobody holding it. The leader's models were correctly gone; it was the
merged datasheet that outlived them.

Rebuilt rather than un-merged, because `mergeDef` is not invertible: the host keeps its own
datasheet as `baseDef` and re-merges only the leaders that still have a model standing.

### S6–S9 — four smaller ones

- **[HAZARDOUS] (24.15)** was wrong in both directions: it failed only on a 1 where a hazard roll
  fails on **1-2**, and destroyed a whole model where the rule inflicts **1 mortal wound** (3 if
  every model is a MONSTER/VEHICLE). The correct `hazardRolls()` had existed since transports
  landed, two thousand lines away, never called from there.
- **Fights First (24.13)** was granted by any ability whose *prose* mentioned it. **166 of 1,532**
  datasheets say "fights first" somewhere — "each time this unit fights, if it fought first…" —
  against the ~30 that have the ability. All 166 were activating early. Now through `abilityGrant`,
  the same fix the Scouts and Infiltrators leaks got.
- **The Advance roll (09.06)** is *one* D6. `rollAdvance` re-rolled on every call and the hotseat UI
  calls it on every click of the button, so a player could click until it came up 6 and then decline
  to move.
- **17.03** — an engaged MONSTER/VEHICLE is a legal target at **-1 to hit**, except for a
  [CLOSE-QUARTERS] weapon fired by a model engaged with it. Being shootable was already right; the
  penalty was missing, so a Knight in combat was as easy to shoot as one in the open.

### Also corrected, outside the ledger

**Mob Rule** was applied to the wrong side of the comparison. Ld is a target number (01.06 asks for
2D6 equal to or greater), so adding to it made a bigger mob **more** likely to break. No datasheet
in the compendium carries an ability named Mob Rule, so this only ever affected the built-in demo
Orks — but it was backwards for them.

**A ten-ability cap in the importer** silently dropped rules the engine reads by name: the
Hyperadapted Raveners' SYNAPSE sits at ability 25 of its datasheet, so a Tyranid army lost the
auto-pass it projects.


## S10-S13 — the mission triggers, and the fourth dead rule (2026-09-02)

### S10 — "end of your opponent's turn" was never reached

Four secondary cards — Beacon, Burden of Trust, Defend Stronghold and Display of Might — score at
`end-of-opponent-turn`. `endTurn` fired `end-of-turn` and `end-of-any-turn` and nothing else, so
**all four were unscoreable for an entire battle**: a player who drew one had a dead card in hand.

The turn that just ended is the opponent's turn as seen from the other seat, so it fires there,
for `1 - p`.

Three of the four add **"or the end of the fifth battle round (whichever comes first)"**, and that
clause is not decoration: the player who takes the *last* turn of the battle never gets an
opponent's turn after it, so without it their copy of the card scores one fewer time than their
opponent's identical copy. `finish()` fires the trigger once more for both seats.

Measured over 12 games: the trigger fires 144 times, 24 of them in the fifth battle round.

### S11 — a `continuous` block scored twice a turn

"While this card is active" has no moment of its own, so `scoreCard` matched it against whatever
trigger was being resolved — and `endTurn` resolves two in a row for the same player,
`end-of-turn` then `end-of-any-turn`. Every continuous block paid out **twice per turn**. Pinned
to one of them.

### S12 — Objective Actions were AI-only

`startAction` had exactly one caller in the repo: `js/ai.js`. The scripted opponent triangulated,
consecrated and decoyed objectives while a human player could do none of it — on cards whose whole
scoring block depends on those actions. The RL seat could not either.

The Shooting-phase panel now offers whatever `availableActions` returns for the selected unit, and
`js/env.js` carries an `action` verb. This is the fifth rule found this way; the reachability
question ("grep for a caller in ai.js, ui.js and env.js") is now part of closing any item.

### S13 — surgeMove, the fourth dead rule `21.02`

Implemented, tested by `tests/reserverun.js`, and called by nothing else. The comment above it said
"nothing in the current datasheet data triggers one", and that was wrong: **15 datasheets grant a
surge move**, all worded the same way —

> In your opponent's Shooting phase, when an enemy unit has shot, if a model in this unit was
> destroyed as a result of those attacks, this unit can make a surge move of up to D6".

Khorne Berzerkers call theirs Blood Surge, Eightbound Brazen Fury, Crusader Squads Righteous Zeal;
some read D6+2, and a few trigger on a wound lost rather than a model destroyed. `surgeGrant` reads
all of that off the ability text and the volley's end fires it.

`abilityGrant` is deliberately **not** used here, for once. It skips a sentence carrying a
conditional, and every one of these sentences is conditional — the "if a model was destroyed" IS
the trigger, not a condition on having the ability at all.

"Can make a surge move" is resolved as "does". 21.02 makes the closest enemy the surge target and
requires each model to end as close to it as possible, so the only choice left is whether to take a
free move toward the unit that just shot you — and no driver has a way to be asked.


## S14-S16 — the terrain trio (2026-09-03)

Three findings from the sweep, verified against the rule text before touching anything.

**S14 — 17.01, and a bug in yesterday's fix.** "Each time you make a normal or advance move with a
unit, MONSTER/VEHICLE models in that unit can be moved through friendly and enemy models (excluding
other MONSTER/VEHICLE models)." Adding the 03.01 path check yesterday made every screen work against
everything, which is the opposite error to the one it fixed and worth more to a horde army than the
original bug was. A Knight is not stopped by a screen of infantry; it walks over them. The exception
is limited to a normal or advance move, and only past models that are not themselves MONSTER/VEHICLE
— so the move type has to travel with the question, which is what `js/env.js` was not doing and what
made the RL mask offer a MONSTER a fall back straight through the unit it was falling back from.

**S15 — 13.09's window is two TURNS, not two of the unit's own turns.** "That model's unit did not
make one or more ranged attacks during this turn or during the previous turn." The engine read
`u.shot || u.shotLastTurn`, both cleared at the start of the unit's OWN turn, so a unit that fired in
its turn 1 was still denied Hidden through the whole of its turn 2 — when the previous turn was its
opponent's and it had not fired in it. A full battle round too long. There is now a turn counter, and
the question is asked in turns.

**S16 — TOWERING is not a visibility rule.** `hasLos` short-circuited to `true` if either model was
TOWERING, in either direction: a Titan saw, and was seen, through every ruin on the board — past
Obscuring (13.10), Solid (13.11) and Hidden (13.09) at once, for 65 datasheets. **No section of
`data/rules_core.json` grants TOWERING any visibility exception.** Its only appearance is 22.05, as
one of the two ways to qualify for Plunging Fire, which is implemented separately and is untouched.
No test asserted the bypass and no document justified it, so it is gone. If the printed rulebook does
grant large models a sight exception, it is not among the 129 extracted sections and wants
transcribing before it goes back in.


## The +/-1 modifier cap: verified 2026-09-03, split 2026-09-04

A sweep finding claimed the engine wrongly folds BS-characteristic modifiers and hit-roll modifiers
into one bucket and clamps the total at +/-1. Before touching any maths, the claim was checked:

**The cap is nowhere in the sourced material.** Nine phrasings (`modified by more than`, `cannot be
modified`, `no more than 1`, `maximum of 1`, `regardless of the number`, ...) across all 144
extracted sections: zero matches. The full 88-page PDF: zero.

**Its absence does not prove the rule does not exist.** The book cross-references a glossary entry
called **>Modifying Dice Rolls** from 01.07, 05.02, 05.03 and 09.07, so such an entry exists. Page 86
says where: *"CONTINUED IN THE APP -- The Warhammer 40,000 app contains an expanded range of
definitions... The following pages present a selection of these supporting materials."*

So the clamp is **unsourced but plausible** -- it is the well-known 10th-edition rule, and the
cross-references imply an 11th-edition equivalent. Removing it would swap one unsourced choice for
another and would move every hit roll in the game. **Left alone, on purpose.**

The other half of the claim IS verifiable and the engine is wrong about it: 24.29 [PSYCHIC] lets you
*"ignore any or all modifiers to that attack's BS or WS characteristic AND any or all modifiers to
the hit roll"* -- two distinct categories. 13.08 cover worsens the **BS characteristic**; [HEAVY] and
17.03 modify the **hit roll**. The engine adds them into one `mod` and clamps once. Even with a
per-category cap that is wrong. It also moves the maths, so it is recorded here and left for a
decision rather than changed quietly.

## The extractor was swallowing the Rules Appendix

`tools/extract_rules.py` keys on numbered sections (`01.04`, `24.32`, ...) and the appendix on pages
86-88 carries no numbers, so every line of it was appended to whichever numbered section came last --
**24.32 SCOUT MOVE**, whose body was 10,165 characters, of which 7,500 were somebody else's rules.
Three separate sweeps searched that text by heading and found nothing.

Now extracted as `A.01`-`A.15`: Starting Strength and Half-strength, Adding a New Unit, **Destroyed**
(and its timing), **Different Move Characteristics**, **Eligible to Fight but Unable to Fight**,
Mixed Keywords in Units, Objectives Not Within a Terrain Area, **Revived**, and **FAQS**. 129
sections became 144.

### S17 — and the first thing the appendix paid for

17.03 says enemy MONSTER/VEHICLE units **that are engaged can be selected as targets** of ranged
attacks, at -1 to hit. The target filter refused *every* engaged unit, so the exception was missing
entirely -- and the -1 added for it on 2026-09-02 was **unreachable code**, because the target could
never be chosen in the first place. Fixed, with the appendix's own exception on top: *"Q: When my
unit shoots at an engaged MONSTER/VEHICLE unit, can models in my unit target that unit with [BLAST]
weapons? A: No."* (A.15).


### The split, done (2026-09-04)

The categorisation is not a judgement call — it is written into each rule, and the sourced text sorts
every effect the engine implements:

| modifies the **BS characteristic** | modifies the **hit roll** |
|---|---|
| 13.08 benefit of cover (*worsen the BS characteristic of that attack by 1*) | 24.16 [HEAVY] (*add 1 to the hit roll*) |
| 15.10 Smokescreen (grants the benefit of cover) | 10.06 close-quarters (*subtract 1 from the hit roll*) |
| 22.05 plunging fire (*improve the BS characteristic of that attack by 1*) | 17.03 engaged MONSTER/VEHICLE (*subtract 1 from the hit roll*) |
| | datasheet abilities worded "subtract 1 from the Hit roll" |

24.29 [PSYCHIC] is the proof they are separate: it lets you *"ignore any or all modifiers to that
attack's BS or WS characteristic **AND** any or all modifiers to the hit roll"* — a sentence that
means nothing unless those are two categories.

So the buckets are now kept apart, each clamped at ±1, and the BS characteristic is modified first
with the roll taken against the result. What changes at the table, for a BS3+ weapon:

| | before | after |
|---|---|---|
| cover only | 4+ | 4+ |
| [HEAVY] only | 2+ | 2+ |
| cover **and** [HEAVY] | 3+ | 3+ |
| cover **and** an engaged MONSTER/VEHICLE target | **4+** | **5+** |

The last row is the bug: two penalties in different categories used to cancel down to one. A
Knight fighting in a ruin was as easy to hit as one merely standing in it.

**The cap value is still unsourced** and is unchanged at ±1 per bucket — see above for why. What
changed is only the thing the text does support: which bucket each modifier lands in.

Also fixed in the same pass: 24.16's third condition, *"that unit was not set up on the battlefield
this turn"*, which the comment called vacuous. It stopped being vacuous the day reserves, ingress and
Deep Strike landed — a unit that deep-struck in and fired a [HEAVY] weapon was bracing.

### The cap is sourced after all (2026-09-04)

The entry above left the ±1 clamp as *unsourced but plausible*, on the grounds that nine phrasings
across all 144 extracted sections and the whole 88-page PDF found nothing. That search was correct
and its conclusion was wrong, for a reason worth writing down: **the rule is not in the corpus
because the corpus cannot contain it.** Page 86 says the glossary is "CONTINUED IN THE APP", and
>Modifying Dice Rolls is one of the entries that stayed there.

Rechecked 2026-09-04 with ten phrasings against **all 30 PDFs in `data/pdf/`**, not just the core
rules — the faction packs and `warhammer_40,000_universal_rules_updates.pdf` had never been
searched. Zero hits, confirming the absence is structural. The entry itself reads:

> **Hit rolls and wound rolls can never be modified by more than -1 or +1.**

So the assumed value was right, and `Game.MOD_CAP` now holds it in one place with the citation
attached. **This is the only rule in the engine whose source is outside `data/rules_core.json`**,
which is exactly why it needs to be named rather than left as three `Math.max(-1, Math.min(1, ...))`
literals.

Two consequences, one live and one latent:

**1. The sentence names WOUND rolls, and the engine clamped none.** `wmod` accumulated without a
guard. Only `[LANCE]` feeds it today, so nothing was actually wrong at the table — but this is the
absent-guard shape, and the fix belongs with the rule rather than with the second contributor.

**2. It caps ROLLS, not the BS/WS characteristic — so clamping `bsMod` is NOT sourced.** 24.29
[PSYCHIC] already told us those are separate categories, which is why the buckets were split at all;
the glossary confirms the cap lives on only one side of that split. The community reading agrees and
is explicit that the two stack past the cap: cover (a BS modifier) plus a -1 to hit is a net -2.
That is precisely the behaviour the split produced, and `tests/shootrun.js` has asserted it since
2026-09-03.

**The `bsMod` clamp is nevertheless left in, because today it cannot bind.** Only three rules touch
that bucket — 13.08 cover (-1), 15.10 Smokescreen (-1) and 22.05 plunging fire (+1) — and cover and
Smokescreen are mutually exclusive in the code (`else if`), because 15.10 *grants the benefit of
cover* rather than adding a second one. The bucket cannot reach ±2 by any path, so removing the
clamp would be a provable no-op and keeping it is a guard. `tests/shootrun.js` now pins that:
cover **and** Smokescreen together is still 4+, not 5+. If that assertion ever reads 5+, a fourth BS
modifier has been added and the question of whether a characteristic may be capped at all becomes
real for the first time.

Verified: 39 suites pass, `tools/geom_golden.js` IDENTICAL.
