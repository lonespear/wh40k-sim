# Test suites

Headless, no framework — each suite prints `PASS`/`FAIL` lines and exits non-zero on failure.
Run from the **repo root** (paths inside the harnesses are root-relative).

**42 suites. All pass as of 2026-09-10.** Every suite that plays games is seeded, so the two
long-standing flakes (`airun`, `actrun`) are gone — they failed about one sweep in four and
both were simply unseeded dice.

> Seeding the `Game` was not enough on its own. Each suite's own driver samples too — which
> army to build, where to deploy, which target to shoot — and it does that *before* a Game
> exists, so it cannot borrow `g.rand`. `tests/_seed.js` gives the driver its own seeded
> stream alongside the game's.

## `ctxrun` — the headless engine plays the same game the browser does

`index.html` loads thirteen files. Every node-side tool built its own vm context out of three or
four of them, and `js/engine.js` reads what is missing through `typeof X !== 'undefined'` guards
and a `|| list[0]` fallback — so a headless game did not fail, it **played a reduced game and
said nothing**: no published terrain cards, no `MISSION_ACTIONS` (M8), no `PRIMARY` (C8), no
`SECONDARY`.

That is what desynced the first human recording. It was played in the browser on
`card-take-and-hold-vs-purge-the-foe-3` and replayed by `tools/build_demos.js` on `l1`, because
`layouts.js` — the file that turns the twenty transcribed cards into `TERRAIN_LAYOUTS` entries —
ran nowhere outside the browser and `tests/layoutrun.js`. A Chaos Rhino that had driven down an
open lane replayed into a wall, and every later move of that unit was measured from a position
the game never held.

The suite guards the three things that were wrong: the cards reach a node context, the three
globals reach it too, and **naming an id that is not there throws** rather than quietly becoming
`l1`. Anything outside the browser that constructs a `Game` should build its context with
`tools/engine_ctx.js`.

## `uirun` — the first suite that can load js/ui.js

Every defect found between 1 and 8 September lived in `js/ui.js`, and no suite covered any of
them, because none could load the file: it is a browser script that ends by calling `goto('menu')`
against elements from `index.html`. All four were found by a person playing a game or by driving
a browser by hand.

`tests/_dom.js` is a DOM — parser, elements, the selector syntaxes `ui.js` actually uses, plus
localStorage and a no-op canvas — in a few hundred lines and with **no dependency**. jsdom would
have been this repo's first, to exercise a surface that is genuinely small. `tests/_page.js`
boots the real `index.html` and reads the `<script src>` list **out of the page** rather than
duplicating it, so adding a script cannot leave the harness testing a page that no longer exists;
every script runs in one shared context, as consecutive `<script>` tags do, and `ui.js`'s boot
code really executes.

Two deliberate choices worth keeping:

- **The selector matcher throws on syntax it does not implement.** An engine that returns `[]`
  for what it cannot parse manufactures passing tests.
- **The shim fails loudly on a missing method.** `el.append` was missing on the first run and the
  suite stopped with a TypeError rather than quietly doing nothing.

`uirun` also plays a **whole battle through the UI**: every unit deployed by clicking the board
(real pixel coordinates, through the live Renderer's own transform), then moved with Normal Move
plus a destination click, and made to shoot, charge and fight through the panel's own buttons,
with `#btn-next-phase` between. The engine is consulted only to ask what the panel *should* be
offering — which is the load-bearing check, and the same shape as the agreement checks in
`tools/validate.js` one layer down: **whenever the engine says a unit can act, the panel must
offer a control.** Nothing compared those two when five stratagems sat listed-and-impossible for
months.

The battle is **seeded** — `startBattle` takes its seed from `Date.now ^ Math.random`, which is
right for a real game and wrong for a suite, so both are pinned for the duration of the click and
restored after. Two runs produce identical move and melee counts.

That section is most of `uirun`'s 20s; the rest of the suite file runs in under two seconds.

**A warning about how it was written.** The agreement assertion fired three times while being
built and all three were the TEST being wrong, not the UI — `canFightNow` asks about the
activation rather than about owning a weapon ("Eligible to Fight but Unable to Fight" is in the
Rules Appendix); `canFight` accepts *engaged at fight start or charged* while the panel needs
current engagement, so a unit whose engager died stays eligible with nothing to hit; and a
backtick inside a comment terminated the template literal. Relaxing an assertion three times
until it passes is how a test quietly becomes worthless, so each relaxation was checked against
the engine's source and the reasoning written into the test. It still fails loudly for an
**armed, engaged, eligible** unit offered nothing.

Each assertion was checked to FAIL against the code before its fix. Reverting the compendium
routing reproduces the original complaint verbatim — `nr_` ids, `"Ranged weapon (placeholder)"`
on melee-only Eightbound, everything at `m6`, a 5-wound Daemon Prince, all unpriced. Reverting
the stratagem fix reports `only in your opponent's turn`.

## The suites are not the whole check — see `tools/validate.js`

Two bugs fixed on 2026-09-08 were found by neither these suites nor by playing: a stratagem
that was refused by its own resolver still charged the CP, and `reachableChargeTargets` offered
targets `commitCharge` then refused for want of a landing spot. Both are **agreement** failures
— the engine was asked whether something was legal, said yes, and then declined to do it — and
neither is reachable from a hand-written fixture, because both need real armies on real terrain.

    node tools/validate.js            12 games, three doctrines, every invariant checked
    node tools/validate.js -n 40      wider
    node tools/validate.js --list     the premade lists and how they classify

It plays `data/premade.json` lists to a stated doctrine (melee closes, ranged stands off and
never charges, balanced mixes) and after every action asserts that the engine agrees with
itself. It is seeded end to end, so a failure reproduces from the seed it prints.

**A fixture that passes both before and after a fix pins nothing.** The charge bug above
resisted three attempts at a suite fixture — crowding the board, then straddling a dense ruin —
and passed on the broken engine every time, because `chargeEnd`'s ring search simply routed
around anything simple enough to build by hand. That test was deleted rather than kept as false
confidence; `validate.js --seed 625341585` is the regression guard for it. The CP-leak fix is
pinned properly, in `strat_body.js`, and was checked to fail against the pre-fix engine.

> `actrun.js` was the second one, observed twice on 2026-08-06: it failed roughly one sweep in
> four with `objective actions were started 0`, then passed three runs in a row. Like `airun`
> it deployed and picked targets with `Math.random`, so a run where nothing landed on an
> objective started no actions. Both are seeded now and the flake is gone — kept here because
> the shape recurs: if a *count* assertion fails intermittently in a new suite, suspect an
> unseeded draw in the suite's own driver before suspecting the engine.

> A suite that plays games is worth running **more than once**. `tests/ingressrun.js`
> passed on the first run and failed on the next two, because the case it was wrong about
> came up in roughly one deployment in eight. If you add a suite that deploys or plays,
> loop it a few times before believing it.

## Rules and engine

    node tests/phaseA.js        # C3, C4, C5, H4, M4 + charge distance
    node tests/phaseB.js        # C7 terrain model, C1 cover, C2 objectives, H5 hidden
    node tests/conformrun.js    # findings from the verification pass (24.16, 24.23, 12.04, 14.02)
    node tests/chargerun.js     # C6 — the charge roll precedes target choice (11.02)
    node tests/shootrun.js      # M1 — shooting types (10.02, 10.04-10.07)
    node tests/fightrun.js      # M3/M5 — pile in, overrun, consolidate (12.02-12.08)
    node tests/meleerun.js      # M6 — melee multi-targeting (04.02)
    node tests/reserverun.js    # M7 — reserves, ingress, scout, surge, plunging fire
    node tests/wallrun.js       # 13.06 who crosses dense terrain, 21.03 the skies, 09.07
                                #   fall-back modes, 23 AIRCRAFT, 24.35 SUPER-HEAVY WALKER
    node tests/transportrun.js  # 18 — capacity, embarking, the three disembark modes, the wreck
    node tests/heightrun.js     # 13.06 vertical movement: walls vs firing decks, who may
                                #   climb and what it costs both ways, 03.04's vertical
                                #   engagement, 22.05 plunging fire
    node tests/stratrun.js      # 15 — the core stratagems, their windows and 15.01's restrictions
    node tests/ingressrun.js    # the CALLERS of those rules: 24.20 infiltrate, AI reserves
    node tests/formrun.js       # F1/F2/F3 — the oriented footprint and the formations on it
    node tests/shockrun.js      # 08.03 battle-shock recovery
    node tests/allocrun.js      # H1 allocation groups: lowest save first, group wiped before the next
    node tests/h3run.js         # H3 attached units — leaders joining, and the merged datasheet
    node tests/mathrun.js       # the attack sequence vs analytic expectation, within ~1%

## Missions and scoring

    node tests/primrun.js       # per-player primary scoring
    node tests/secrun.js        # real secondary missions, Fixed and Tactical
    node tests/actrun.js        # Objective Actions (M8)
    node tests/layoutrun.js     # published terrain layout cards, card space -> engine space
    node tests/ctxrun.js        # the headless context loads what the browser does; no silent fallback

## Army data, the builder and the importer

    node tests/cx_test.js       # compendium: 63 assertions
    node tests/corerun.js       # CORE abilities: coverage, and the engine can parse them
    node tests/detrun.js        # detachments, enhancements, Detachment Points vs armies.json
    node tests/ptsrun.js        # per-army, tier-aware points
    node tests/builderrun.js    # default wargear, dispositions, layout pairing
    node tests/nrtest.js        # New Recruit importer
    node tests/bsrun.js         # BattleScribe / New Recruit roster-export dialect
    node tests/brrrtrun.js      # a real roster fixture (tests/nr/brrrt.json)
    node tests/grprun.js        # roster -> army grouping
    node tests/taubattlerun.js  # a T'au list and a World Eaters list, played against each other

## Whole-game

    node tests/simtest.js       # full games, random legal actions
    node tests/cx_soak.js       # armies built from the compendium, soaked
    node tests/saverun.js       # save/load, attachment cycles
    node tests/seedrun.js       # seeded determinism, and replay across save/resume
    node tests/envrun.js        # js/env.js — observation, action mask, reproducible episodes
    node tests/airun.js         # the AI opponent: legal play, and it beats random
    node tests/h67run.js        # AI switches H6 (standoff from where a charger can reach) and
                                #   H7 (damage beyond one model's wounds is lost): the arithmetic
    node tests/sightrun.js      # Game.SIGHT = 'models' (06.01, 04.02, 13.10): sight between
                                #   models on a hand-built table where every answer is worked
                                #   out on paper, only the models that can see fire, and the
                                #   default centre ray is untouched by switching it on and off
    node tests/pvprun.js        # AI switches H8 ride, H9 stage, H10 ingress (and pvp, all
                                #   three): a squad gets out of its transport when a charge
                                #   is on, a melee unit stands off, a reserve arrives in the
                                #   opponent's turn; and a battle with a loaded transport
                                #   saves and undoes
    node tests/decrun.js        # AI switches H11 deploy, H12 cards, H13 reroll: cheap units
                                #   are set up first and the dearest last, wholly inside the
                                #   zone; hiding is worth what the enemy's guns are worth;
                                #   scout moves come after the roll for first turn and a
                                #   driver may choose them; a card in hand raises the square,
                                #   objective, kill or action it pays for, by the engine's own
                                #   scorer, and no card outside the AI's list of position
                                #   cards moves when a unit does; a charge that fell short is
                                #   re-rolled for 1 CP and one that was made never is. The
                                #   card tests skip, and say so, without the transcribed cards
    node tests/rulesrun.js      # the army rules (js/armyrules.js): which dice buy which of the
                                #   six World Eaters gifts, the roll each battle round and what
                                #   each gift does; Ork advance re-rolls, riled up, the war cry,
                                #   leaders who rile; Custodes readied units and five stances;
                                #   the Knights' oath, deeds, qualities and honour; the three
                                #   Space Marine doctrines and a detachment's single re-roll;
                                #   the AI's choices are legal; a game that was not asked for
                                #   army rules plays none; one that was saves, loads and replays
    node tests/sequencerun.js   # the ORDER of a battle, watched through its engine calls: rounds, turns,
                                #   phases, Command points before battle-shock, one move a unit, pile-ins
                                #   before fights, fights-first before the rest, consolidation last
    node tests/moverun.js       # a move made the way a person makes it: round dense terrain with every inch
                                #   counted, a rolled advance is an advance, and an AI that takes its next
                                #   best spot or goes round a wall instead of standing still
    node tests/taperun.js       # a recorded battle with army rules replays exactly, whoever answered the
                                #   army's choices: the answers ride on the tape, and riling and ka'tahs
                                #   are recorded actions; and it replays from the seed and the decisions
                                #   alone, the dice stream never put back (scout moves, fights with two
                                #   weapons, a move refused after its advance roll, an AI that weighs
                                #   attacks without rolling for them)
    node tests/oppstratrun.js   # Deadly Demise (24.08), one stratagem on a unit in a phase (15.01), and the
                                #   detachment stratagems of the Knights, Space Marines, Custodes and Orks
                                #   lists: what each costs, when it is offered, and what it does to the dice
    node tests/detstratrun.js   # a detachment's own stratagems and the choices on datasheets and
                                #   enhancements (js/armyrules.js): +1 AP after a charge, -1
                                #   Damage when targeted, a Blessings roll for a Character kill,
                                #   an objective kept by the dead, a champion's extra Attack,
                                #   every Blessing for one unit, a charge rolled again, a lord's
                                #   frenzy; each costs what it costs, once a phase, only for its
                                #   detachment, only when asked; a saved battle remembers them
                                #   and the rest of World Eaters' rules: mortal wounds shrugged off, a
                                #   fall back made desperate, an advance that still charges, a longer
                                #   surge, the Betrayer, Rage Eternal, Unleash Wrath, the primarch's aura
    node tests/modelsrun.js     # the figures on the 3D table (js/models3d.js), without a browser:
                                #   keywords, size and weapons decide the figure; a squad is
                                #   drawn with the weapon most of it carries and its special
                                #   weapon on the right number of models; every kind builds in
                                #   every pose with finite numbers; a figure reports its height
    node tests/slaterun.js      # the 9 December 2026 update: a game names the rules update it
                                #   is played at and one that names none is at launch rules;
                                #   hiding in light terrain; a gun that ignores cover against
                                #   Stealth; the Warlord's Command point under its four names,
                                #   paid in reserves and not when destroyed
    node tests/steprun.js       # a battle stepped one AI phase at a time (the game screen's
                                #   "AI phase" button) ends on the same score, board and
                                #   dice as one run in a single call; an AI phase undoes
    node tests/recrun.js        # the recorder: a transcript REPRODUCES the game — zero
                                #   refusals on replay, identical final state, and the
                                #   engine (not the drivers) owns u.shot

## Eleven suites used to test a frozen engine — fixed 2026-08-06

Worth knowing, because the shape recurs. Eleven of these were **generated concatenations** of
`data.js + engine.js + <body>`, and the inlined engine stopped being regenerated: no
`fpSepBetween`, no `setFormation`, no `fightStep`. They had been passing against an engine that
no longer existed, and `phaseA`/`phaseB` are credited above with conformance items C1–C5, C7,
H4, H5 and M4.

They were inert a second way too: the bodies print `N FAILURE(S)` and never call `process.exit`,
so **every one of them exited 0 whatever happened**. A suite that cannot fail is not a test.

`tests/_load.js` fixes both — it `vm`-runs the real `js/*.js` and then the body, and turns the
body's own `fails` counter into the exit code. Each suite is now two lines.

Running them against the current engine surfaced 4 failing assertions, all **fixture drift, not
engine regressions**:

- `validTargets` alone no longer answers "can an engaged shooter use a normal gun". M1 made
  shooting a *type* selection (10.02): an engaged shooter's only type is close-quarters, and
  10.06 lets that shoot what you are engaged with. The refusal moved to the weapon level, and
  callers combine both — `js/ai.js` filters on `weaponUsable` before asking for targets.
- three fight-phase assertions positioned units and asked `canFightNow` without entering the
  phase, so the 12.04 sequence was still `done` from construction and every unit was correctly
  refused. They now call `fightOrder()` to enter it and `markFought()` to advance it, instead of
  setting `u.fought` by hand.

`tests/soak.js` was the same shape with no body worth keeping — it duplicated `simtest.js`
against a frozen engine — and was deleted.


## Seeding

Every suite that plays games is seeded, so a failure reproduces. `tests/_seed.js` holds the
policy: a fixed base by default, overridable with `WH40K_SEED=12345`.

Pinning one seed forever would stop these suites doing what they are actually good at — the
random walk that made `airun` and `actrun` flake is the same walk that found real bugs. So
**`node tools/nightly.js` sweeps random seed bases and prints the one it used**, which an
unseeded run cannot do: a nightly failure arrives with the seed that reproduces it.

## Everything at once

    npm test                                    # every suite
    npm run test:fast                           # skips simtest, cx_soak, airun
    node tools/run_tests.js --only fightrun,formrun

`tools/run_tests.js` knows which files are suites, which removes a trap that used to be
documented instead of fixed: a bare `tests/*.js` glob pulls in the `_body.js` fixtures, which
are not standalone programs and "fail" misleadingly.

Takes several minutes — the AI and soak suites play hundreds of games.


## Flakiness

`airun.js` fails intermittently — observed once in a full sweep on 2026-08-05 and passing on
every immediate re-run. It plays real games with real dice, and its weakest
assertions are the ones about *how much* the AI wins by rather than *that* it wins. A single
failure is not a regression — re-run it, and only investigate if it fails repeatedly or if the
failing assertion is a legality check rather than a margin check. The seat-fairness assertion was
already rewritten once to compare mean VP instead of per-seat win counts for exactly this reason.

## Gotchas

* **`const` at the top of a `vm` script is not a property of its global.** `const {Game} = ctx`
  silently yields undefined. Every harness pulls its bindings via
  `vm.runInContext('({Game, FACTIONS, ...})', ctx)`.
* **Suites that touch the compendium need the data built first:**
  `python tools/build_compendium.py`; the mission suites need `python tools/build_missions.py`;
  `layoutrun.js` needs `python tools/build_layouts.py`. A fresh checkout has none of it — the
  data directories are gitignored.
* **`layoutrun.js` runs `js/layouts.js` inside the vm context** rather than `require()`ing it,
  because it appends to `TERRAIN_LAYOUTS` — a `const` in data.js, which lives in the context's
  lexical scope and is not reachable from a separately-required module.
* **Parking spare units at one spot puts them in engagement range** of whatever else is there and
  quietly changes the test. Mark them `dead = true` instead.

## Fixtures, not tests

`allocA.js`, `brrrt_body.js`, `bs_body.js`, `grp.js`, `h3.js`, `mathtest_body.js`, `pts.js`,
`taubattle.js`, `phaseA_body.js`, `phaseB_body.js`, `nr_body.js` are loaded by their matching
`*run.js` driver, which concatenates `data.js` + `engine.js` + the body into one vm context.
Running them directly throws.
