# User guide and engineering notes

Everything that used to sit in `README.md` below the summary: how the game is played, how the
app is driven, how each data pipeline is built, and the notes on what the engine does and does
not model. The README is the 30-second version; this is the manual.

Two other documents sit beside it:

- `docs/GLIDEPATH.md` — where the project stands, what was measured, and what to build next.
  Read it first in a new session; it is the lab notebook and it carries the corrections.
- `docs/ENGINE_DELTA_11E.md` — the rules-conformance ledger, item by item.

Counts and dates in this file are as of the section that states them. Where a number here
disagrees with `docs/GLIDEPATH.md`, GLIDEPATH is later and wins.

---

## The turn

`Command → Movement → Shooting → Charge → Fight`, then scoring. Default 5 battle rounds.

- **Command** — +1 CP; units below half strength take Battle-shock tests (2D6 vs Ld).
  Battle-shocked units have OC 0.
- **Movement** — Normal / Advance (M+D6, rolled *before* you commit) / Fall Back /
  Remain Stationary. Vehicles and Monsters are blocked by solid terrain; Infantry are not.
- **Shooting** — pick a shooting type, give **each weapon its own target** (04.02), then resolve.
  A Knight can put its gatling cannon into one unit and its bombard into another; nothing is
  rolled until the whole declaration is made, which is the order the rules use.
- **Charge** — 2D6 against the full distance to the target. Engagement Range is **2″**;
  a successful charge grants Fights First.
- **Fight** — units that charged strike first, then **both players** alternate activating
  engaged units.

### Combat sequence

Attacks → Hit (unmodified 6 = Critical Hit) → Wound (S vs T table, unmodified 6 = Critical
Wound) → Save (Sv worsened by AP, or invulnerable, whichever is better) → Damage.
Excess damage on a slain model is lost.

Implemented weapon keywords: `Assault`, `Heavy`, `Rapid Fire X`, `Torrent`, `Pistol`,
`Blast`, `Melta X`, `Lance`, `Sustained Hits X`, `Lethal Hits`, `Devastating Wounds`,
`Twin-linked`, `Anti-X Y`, `Ignores Cover`, `Indirect Fire`, `Hazardous`, `Precision`,
`Extra Attacks`, `Cleave X`, `Close Quarters`, `One Shot`.

Core abilities: `Fights First`, `Feel No Pain X+`, `Stealth`, `Scouts X"`, `Infiltrators`,
`Deep Strike`, `Leader`. These are read from the datasheet's **ability text**, so datasheet
pollution silently changes the game — a Crusade Battle Trait leak once gave 814 of 1,524
datasheets a free Scouts 9″. `Lone Operative` is **not** implemented; `Deadly Demise` is played with army rules at the second level (below).

All three pre-battle abilities are now *played*, not merely stored. `Scouts X"` runs
automatically in the Resolve Pre-battle Abilities step; **INFILTRATORS** (24.20) may set up
anywhere more than 8″ from the enemy deployment zone and every enemy unit; and the AI holds
DEEP STRIKE units in **Strategic Reserves** (20.01, capped at a third of the army) and brings
them in from battle round 2. Until 2026-08-05 the reserves rules were fully implemented and
completely unreachable — nothing outside the test suite ever called them.

These come from the catalogues themselves. BSData carries a datasheet's core abilities as
`infoLinks` with `type: "rule"`, and the parameter on `Scouts X"` / `Feel No Pain X+` as an
unconditional append-to-name modifier on the link. **1,113 of 1,524 datasheets** carry at least
one the engine can act on, up from 398 — `Deep Strike` alone went from 30 datasheets to 332.
(1,114 carry one by name; `Broadside Battlesuits` has a `Feel No Pain` with no value stated
upstream, so the engine reads nothing from it. 8 datasheets are in that shape.)

Wargear grants are deliberately *not* hoisted onto the unit: a Reiver Squad's Deep Strike comes
from grav-chutes it may not have taken. Under-counting a conditional grant is the safe direction
to be wrong in, which is the same call `Game.abilityGrant` makes for ability text.

`tools/extract_core_abilities.py`, which lifts the same abilities out of the faction pack PDFs,
survives as a supplement for anything the catalogues miss. It matches 75 datasheets.

Cover is a **−1 to the hit roll**, not a save bonus, and comes from the terrain *area* the
target sits in. Attacks are allocated in groups (see below) rather than model by model.

### Allocation groups

Models in a unit are pooled into groups by identical **W / Sv / invulnerable save**, plus one
group per attached CHARACTER. Wounds resolve group by group, lowest save first, and the
CHARACTER groups go last — so bodyguards soak everything until they are gone, unless the
attacking weapon has `Precision`.

### Attached units

A Leader datasheet is attached to a legal bodyguard unit during muster: they deploy and fight
as one unit with the combined keywords, weapons and abilities of both. Each bodyguard takes at
most one leader.

### Formations

A unit's footprint is an **oriented rectangle**, not a circle, and its shape is chosen in the
Movement phase before it moves:

| Formation | Shape | What it is for |
|---|---|---|
| **Huddle** | square | the default; fits a tight zone, hides inside terrain |
| **Line** | wide, shallow | guns to bear, straddles two objectives |
| **Column** | narrow, deep | threads gaps in terrain, minimal frontage |
| **Screen** | very wide, very shallow | board denial: blocks charge lanes |
| **Wedge** | modest frontage | charge posture |

**Every formation holds the same area.** A wider frontage is paid for with a shallower depth,
so this grants nothing — it only makes the footprint less of a lie. Every consequence falls out
of geometry the engine already measures: a line really does reach further sideways, a screen
really does deny more of a corridor (because `canStandAt` already refuses a position inside
Engagement Range), and a column really does thread a gap a line cannot.

Changing formation is free but must happen **before** the unit moves, not after seeing where
the move ends; an engaged unit cannot re-form; and the new shape has to fit where the unit
already stands. Turn the facing with `[` and `]`.

### Terrain

Terrain is two-level. A layout is built from ten **areas** (footprints, which are also where
the objectives sit); each area holds **features** classified as *dense*, *light* or *exposed*.
Dense blocks line of sight, light obscures it, exposed does neither. INFANTRY and BEASTS inside
an area with a feature are **Hidden** — unshootable from beyond 15″.

### Scoring

At the end of each turn, OC within 3″ of each marker decides control. Primary scores from
battle round 2; your two secondary cards score and are replaced when completed.

## Controls

| Key | Action |
|---|---|
| `Space` | Next phase |
| `S` / `M` | Select tool / Measure tool |
| `U` | Undo |
| `[` / `]` | Turn the selected unit's formation (15° a step) |
| `Esc` | Clear selection |

Click a unit to select it, then click the board (to move) or a highlighted enemy (to
shoot / charge / fight). Toggles for line-of-sight rays, range rings and a 6″ grid sit
at the bottom-left of the board.

### The 3D table

**3D** in the same toolbar swaps the canvas for the same battle in three dimensions, and **2D**
swaps it back. It is a second view, not a second game: selection, valid targets, the move
preview, range rings, sight lines and the ruler are the canvas's own state drawn again, and a
click is handed to the same code as a click on the canvas. Anything you can do flat you can do in
3D, and a move made in one is the same engine call as a move made in the other.

| Mouse | Does |
|---|---|
| click | what a click on the flat board does: select, place, move, target |
| drag | turn the table |
| right-drag | slide it |
| wheel | zoom |

**Table**, **Top**, **P1 side** and **P2 side** put the camera on a bearing with the whole table
in view. **Eye level** stands it where the selected unit stands, 1.7″ above whatever the unit is
on, looking at the nearest enemy; turn from there to look at whatever you are asking about. The
unit itself is not drawn while the camera is behind its eyes, and comes back when you wheel out
or press a preset. Name tags show through walls, so you can tell where an enemy is; its figure
does not, which is the point. It is a way to look, not a ruling — the LOS toggle asks the engine.

What it draws, and what that is worth:

- **Heights are the engine's.** A dense feature stands at `Game.featureHeight` (5″), an upper
  floor is drawn where `Game.decksOf` puts one, at 3″, and a barricade at 2″. Nothing in the view
  decides a height, so a wall that looks tall enough to hide a unit is one `hasLos` treats that
  way. Those numbers are still a convention — no card prints a height — and are recorded as one
  in the constants block at the top of `js/engine.js` and in `docs/GLIDEPATH.md`'s ledger.
- **Upper floors are see-through**, because a solid one hid every unit on the ground beneath it.
- **Window openings and broken wall tops are paint.** They are a fixed pattern on the texture,
  not data. A gap in a wall here says nothing about sight: ask the LOS toggle, which asks the
  engine.
- **Models are the engine's derived positions** (`Game.modelPoints`) on bases of the datasheet's
  diameter, so a unit in Line is drawn as a line. The figures are generic shapes chosen by
  keyword — a trooper, a rider, a walker, a tank. They are not the miniatures.

It needs `serve.py` (a browser will not load a module from a page opened as a file; the button
says so and the flat board carries on) and WebGL. It is the one part of the repo with a
third-party dependency: three.js, vendored in `vendor/` under its MIT licence and fetched only
when the button is first pressed. The engine, the AI, the tools and the tests do not touch it.

### Watching the AI play

The app is hotseat, and until now `js/ai.js` only ever played headless. **AI phase** plays the
current phase for *both* players through `AI.playPhase` and moves the game on; **AI auto** keeps
doing that every 0.9 s until you pause it, the battle ends, or you leave the screen. During
deployment, AI phase sets up everything not yet on the table. Undo takes back a whole AI phase.

It is the same policy making the same calls as `tools/matchup.js` — `tests/steprun.js` holds a
game stepped this way to the same score, board and dice as one run in a single call — so what
you watch is a game the batch tools would have counted. To play *against* it, play your own
phases by hand and press AI phase on the opponent's.

Pressing either button on a recorded battle relabels both seats of the transcript `mixed`. The
recorder hooks the engine, so the AI's decisions land on the tape, and a tape labelled `human`
would have `tools/build_demos.js` cloning the AI.

Two switches change what you watch. Both are off until you tick them, and both are remembered.

- **AI stages**, beside the AI buttons. Off, the AI takes the best-scoring option in front of
  it each phase. On, it also does three things a player does: a squad in a transport gets out
  when a charge is in reach and rides until then; a melee unit stands just outside the enemy's
  reach until it can strike first; and a melee unit in reserve arrives at the end of the
  opponent's Movement phase by Rapid Ingress. It plays to the two secondary cards in its hand: a
  square, an objective, a kill or an action is worth more when a card pays for it. It spends a
  command point to re-roll a charge that was worth making and fell short. And it sets its units
  up wholly inside the deployment zone, which is the rule (without the switch the AI sets its
  forward units up on the front edge, half outside). It is `AI.CFG.pvp`, and it can be changed
  in the middle of a battle; the set-up part only counts if it is ticked before the armies are
  set up. `docs/GLIDEPATH.md` has what it does to results.

  One more behaviour is built and is **not** part of this switch, because it loses games in
  the simulator: `AI.CFG.deploy = true` in the browser console, before set-up, makes the AI put
  its cheap units down first and its most valuable last and out of sight of the enemy's zone,
  and choose its scout moves once it knows who has the first turn. It looks more like a
  player's set-up. The ledger entry for 2027-01-01 (night) has why it is left off.
- **Sight between models**, on Battle Setup. Off, the engine draws one sight line between unit
  centres, as every earlier battle was played. On, sight is between models, one clear line is
  enough, and only the models that can see the target fire (core rules 06.01, 13.10, 04.02).
  The rule is fixed when the battle starts and is saved and recorded with it.
- **Army rules**, on Battle Setup. Off, no army plays its own army rule, as in every earlier
  battle. On, each army that has one plays it: World Eaters roll eight dice at the start of
  every battle round and spend them on up to two Blessings; Orks re-roll advances, shout their
  war cry once and are riled up; Custodes ready their units each Command phase and spend that
  on a ka'tah; Knights swear an oath before the battle; Space Marines choose a doctrine. The
  detachment rules of the six lists in `data/chop/armies.json` are played with them. **The AI
  makes every one of these choices, for both sides, including yours**, and the log says what
  it chose; a picker for a human player is not built. `node tools/fx_report.js` lists what is
  played and what is not.
  The tick box also turns on the second level of this setting (`armyRules: 'full'`, `--rules full`
  on the tools; `--rules written` is the first level alone): each list's detachment stratagems
  that the module plays, the choices printed on datasheets and enhancements, and Deadly Demise
  (24.08). They are paid for in Command points and chosen by the AI like the rest, one stratagem
  on a unit in a phase (15.01). World Eaters have all nine of theirs and most of their datasheet
  rules; the Knights, Space Marines, Custodes and Orks lists have between four and
  six each. `node tools/fx_report.js` says which, and the ledger what the rest would change.
  All three tick boxes (sight between models, army rules, December 2026 rules) start ticked:
  that is the game as the engine best knows how to play it. Untick one to play without it.
  **Ask me for** (next to the tick box) puts you in front of one side's choices, or both: a
  stratagem or an ability becomes an OK / Cancel box, a list (which Blessings, which enemy unit)
  becomes a numbered prompt, and each says what the AI would have done. Leave it on "neither side"
  and the AI answers for both. Which dice of a Blessings roll to roll again stays with the AI.
  With army rules on, a list that names its Warlord also earns that Warlord's Command point:
  one at the start of each battle round while the Warlord is not destroyed, if its datasheet
  carries the ability (Strategic Commander, or a codex's own name for it).
- **The 3D figures.** On the 3D table every unit is drawn as a figure built from its datasheet:
  its keywords say what kind of thing it is, its base how big, its Toughness and Save how
  heavily built, and the names of its weapons what it holds. A squad is drawn with the weapon
  most of it carries, and the model or two with a special weapon is drawn with that. Colours
  follow the faction; the ring on every base is the owner's colour. The figures are original
  and generic: none is a copy of a miniature. `models.html` shows every one of them, under each
  datasheet's name when `data/chop/armies.json` is present (`?army=chop` for one list).
- **Layout cards.** The engine plays on whatever `data/missions/layouts.json` holds. Two tools
  build it: `tools/build_layouts.py` from this project's own hand-measured cards
  (`layouts/*.layout`), and `tools/ec_layouts.py --from FILE` from a polygon transcription of a
  later set of cards. Neither the cards nor the built file is in the repository. On the tools,
  `--boards pairing` plays a matchup on the three cards its two Force Dispositions are dealt.
- **December 2026 rules**, on Battle Setup. Off, the core rules are the rulebook as it launched,
  as in every earlier battle. On, they are read at the 9 December 2026 update: Infantry, Beasts
  and Swarms can be hidden in a terrain area that has light terrain, not only dense; and a
  weapon that ignores cover does nothing to a unit with Stealth. The setting is remembered and
  is saved with the battle. On the tools it is `--slate dec2026`. What else that update changed,
  and what the engine already did or does not play, is in the ledger (`docs/GLIDEPATH.md`).

## The Army Builder

Faction, Detachment and Force Disposition are dropdowns; datasheets are filtered by
battlefield role.

- **Faction** — the 30 armies the Munitorum Field Manual prices. Built-in demo factions and
  New Recruit imports remain available under *Built-in & imported*.
- **Detachments** — take **as many as your Detachment Points allow** (346 detachments across
  the 30 armies, each costing 1–3 DP). Selected ones sort to the top; the first one you take is
  the **primary ★** and supplies the Force Disposition. Every taken detachment contributes its
  enhancements.
- **Force Disposition** — one of *Take and Hold, Purge the Foe, Disruption, Reconnaissance,
  Priority Assets*. It follows the primary detachment but can be overridden.
- **Categories** — Epic Hero, Character, Battleline, Infantry, Mounted, Beast, Swarm, Monster,
  Vehicle, Dedicated Transport, Fortification, with a count each. Click one to filter.
- **Enhancements** — assigned to a **named CHARACTER in your roster**, not to the army. Every
  eligible unit gets a dropdown on its roster line; the points land on that unit and in the army
  total. EPIC HERO characters are excluded, no model takes two, and an enhancement already given
  to one character stops being offered to the rest.

> **The DP budget.** Army construction is not in the core rules PDF, so this was originally a
> guess. It is now evidence-based: across 412 Strike Force tournament lists, the maximum spent is
> **3 DP** and 407 of them spend exactly 3. The app defaults to 1 / 2 / 3 / 4 DP for Combat Patrol
> / Incursion / Strike Force / Onslaught, lets you change it next to the DP counter, and flags
> overspend in red rather than blocking it. The per-detachment DP *costs* come from the Munitorum.

Clicking a datasheet opens the full profile, weapon table, abilities and **wargear option tree**
on the right, with a unit-size selector. *Add to roster* takes exactly the wargear you ticked;
the `+` on a list row takes the default (mandatory) wargear. A second or third copy of the same
datasheet is priced in the right Nth-unit tier automatically.

Battle Setup crosses the two dispositions and **each player scores their own primary**, taken
from the 5 × 5 matrix — usually a different mission each. All 25 cards are transcribed, and the
setup screen tells you up front how much of each card the engine can score.

The screen is two halves: armies over the two primary cards on the left, the battlefield on the
right. It reflows at three measured breakpoints — the cards stop sitting side by side below
1400px (they would be under 320px wide, and the fine print on a 1653×2833 card does not survive
that), the army selects stack below 1100px where their labels start truncating, and the whole
thing goes to one column below 980px.

**Nothing on that screen is a free choice any more.** The mission is *derived* from the two
armies' Force Dispositions rather than picked, and the terrain layout and deployment map are
fused into **three battlefields** — in 11th edition they ship together on one card, so offering
them separately let you build combinations that do not exist, and a published layout's own zones
override a separately chosen map anyway, so half the choice was being silently discarded.

Each player's army comes from one of two sources, toggled above the dropdown: **My armies** (the
builder slot and your saved library) or **Top lists** (the cached tournament corpus, built by
`node tools/build_premade.js --n 24`). Top lists must carry a Force Disposition or they cannot
derive a mission — 163 of 449 otherwise-usable lists in the corpus carry none, which is a gap in
the source data rather than in the lists, and the builder reports how many it skipped.

**Legends, Crusade and Crucible datasheets are excluded.** The Munitorum prices them without
tagging them, so an army's MFM entry count is always larger than what the builder lists; that
gap is expected. Pass `--include-legends` to `build_compendium.py` if you want them.

## Primary missions

All 25 primary mission cards are transcribed from the images into
`missions/primary/*.mission` and built into `data/missions/primaries.json`:

```
python tools/build_missions.py
25/25 missions transcribed
-> data/missions/primaries.json  (25 missions, 100 scoring clauses, 11 objective actions)
```

Each player's Force Disposition is crossed with their opponent's, and the **ordered** pair names
the primary that player scores — so both players are usually chasing different objectives.
Scoring runs at each card's own trigger (end of Command phase, end of turn, end of battle),
capped at 20 VP a turn.

**All 100 scoring clauses are implemented, across all 25 missions.** The 11 Objective Actions
on the reverse of the two-sided cards run too (`js/actions.js`): units spend their Shooting phase
making objectives *trapped*, *decoyed*, *triangulated* or *consecrated*, place and remove
operation markers, and the core rules' action restrictions apply — starting one costs the unit
its shooting and its charge, and moving before it completes fails it.

An unmatched clause would still be reported as unscored rather than silently counting zero, and
the setup screen names any card that is only partly implemented before you commit to the battle.

### Secondary missions

All 18 secondary cards are transcribed too, into `missions/secondary/*.mission`. Each is scored
either as a **Fixed** or a **Tactical** mission — the same card with different conditions and VP
depending on how it was taken; only four are Fixed-eligible. Two carry their own Objective Action
(Cleanse and Plunder, which explicitly exclude each other).

The attacker and defender printings of every card are identical apart from livery, verified by
pixel comparison, so there are 18 cards rather than 36.

Scoring is wired in (`js/secondaries.js`): **all 32 clauses across all 18 cards**.

- **Tactical** — draw two, score, discard the ones that scored, redraw. The deck reshuffles from
  the discard pile when it runs out.
- **Fixed** — name two up front and keep them all battle. Only the four Fixed-eligible cards can
  be chosen, and the builder will not let you pick any others.

Choose the mode per army in the Army Builder; Fixed shows the four eligible cards as toggles,
with each one's scoring conditions on hover. Cleanse and Plunder bring their own Objective
Actions, which run alongside the primary's — a unit can be offered one from each.

The engine's nine invented secondaries survive only as a fallback for when
`data/missions/secondaries.json` has not been built.

To add a mission or fix a transcription, edit the `.mission` file and rebuild — the format is
documented in `missions/README.md`. Never edit `primaries.json`; it is generated.

## The Compendium

**Menu → Compendium** browses every matched-play datasheet the 11th-edition catalogues publish:
44 catalogues and 1,524 datasheets with their weapon profiles and wargear option groups. Search
runs across every faction at once; picking a unit shows its full profile, weapon table with
keywords, abilities, the complete wargear option tree, and its Munitorum pricing tiers.

Where the Army Builder shows one army at a time as it is actually fielded, the Compendium is the
raw catalogue view — including shared *Library* files and datasheets an army borrows.

**Add to Army** converts the datasheet into a playable one in either builder slot. The wargear
checkboxes matter: only weapons carried by a ticked option come across, and the default ticks
are the mandatory ones, so a Crisis team you build with fusion blasters arrives carrying fusion
blasters and no drones. Adding a second or third copy of a datasheet automatically prices it in
the right Nth-unit tier.

Build the data once:

```
python tools/build_compendium.py                     # -> data/compendium/  (~14 MB, gitignored)
python tools/build_compendium.py --faction "T'au"    # rebuild one catalogue
python tools/build_compendium.py --include-legends   # keep Legends/Crusade entries
```

It writes `armies.json` (the 30 armies, their detachments and datasheet lists, ~180 KB),
`index.json` (a cross-faction search index, ~110 KB) and one file per catalogue.

It pulls the catalogues from [BSData/wh40k-11e](https://github.com/BSData/wh40k-11e) — the same
data New Recruit is built on — resolves `entryLinks` across catalogue boundaries, strips Crusade
campaign bookkeeping, and cross-references points against `data/mfm.json`. `index.json` (~170 KB)
carries a search index so the app never loads more than one faction file at a time.

Some caveats worth knowing:

- Values are **base** values. BattleScribe `modifiers` (conditional cost and stat changes) are
  not applied, so a unit's points are its own and exclude paid wargear.
- Every one of the 1,435 datasheets the Army Builder offers is priced. A few dozen catalogue-only
  entries elsewhere in the compendium are not; they add at 0 pts and you can set the value after.
- Armies are joined to catalogues by datasheet name. Space Marine successors need several
  catalogue files (Blood Angels ships 16 of its own sheets and shares ~90 with the generic Space
  Marines file), so catalogues are chained until they stop contributing.
- **Points are per army, not per datasheet.** A Chaos Rhino is 65 pts for Chaos Space Marines,
  75 for World Eaters and 80 for Thousand Sons — and 65/75/80 only for your first three, one
  tier dearer from the fourth. The builder always uses the price of the army you are building.
  Verify the whole set with `python tools/audit_points.py`.
- The same datasheet appears in more than one catalogue — BSData keeps shared content in
  `… Library` files, and some armies genuinely borrow another's sheets. Browsing a faction shows
  everything that army can field; search lists each datasheet once, preferring the army catalogue.
- Base diameters do not come from the catalogues, which do not publish them. See
  **Base sizes** below for where they do come from.
- **Detachments come from the MFM, their rules from the catalogues.** `armies.json` builds its
  detachment list out of `data/mfm.json`, which carries the name, the DP cost, the Force
  Disposition and the enhancements — but no rules text, because it is a points document. The
  catalogues carry it, hanging off the detachment's own entry, and nothing was reading it: a
  Berzerker Warband knew it cost 3 DP without knowing it grants **Relentless Rage**. Merged in
  at build time, the army's own catalogues first and then any other — 42 detachments, most of
  the Aeldari ones, keep their rule in a shared `… Library` file. **322 of 346 (93%)** now
  carry it; the remaining 24 are absent from BSData entirely and keep name and points only.
  The Army Builder shows the rule on a *taken* detachment, clamped to four lines with the whole
  text on the chip's tooltip: the median rule is 289 characters, but the longest is 1,375.
- **Conditionally granted rules are skipped.** A rule a datasheet only has in certain
  circumstances is still an `infoLink` with `hidden: false`; what makes it conditional is a
  modifier that flips `hidden` when the circumstance does not hold. Khorne Berzerkers carry
  Deep Strike *"hidden unless Lord Invocatus is attached"*, Ork Boyz the same for Ufthak
  Blackhawk. Reading the flat field handed 161 datasheets 198 abilities they do not have —
  48 Deep Strikes, 32 Fights First, 26 Stealth — so `rule_links()` now skips any link a
  modifier can hide. Exalted Eightbound, whose Deep Strike carries no modifier at all, is the
  control case: it keeps it.
- The **faction-pack PDF overlay is off by default** (`--core-overlay` to merge it).
  `extract_core_abilities.py` keys a datasheet by the last entry on its KEYWORDS line, which
  for variant sheets is a shared keyword rather than the sheet's own name — four different
  Chaos Lords all end `…, Chaos Lord,`, so they collapse onto one key and their CORE lines
  merge, handing a plain Chaos Lord, Sorcerer and Inquisitor a Deep Strike they do not have.
  The catalogues carry core abilities directly and are the source; the overlay was worth 14
  extra datasheets against roughly half that many wrong ones.

The compendium needs `serve.py` (or any static server): a page opened straight off the filesystem
is not allowed to `fetch` the data files.

## Pre-made top lists

Battle Setup's **Top lists** also offers every army in `data/chop/armies.json` when that file is
present, marked `pack`. That is the file `tools/matchup.js` and `tools/fx_report.js` read —
engine-format datasheets and the armies that name them, built outside the compendium — so the
lists that could only be played headless can be put on the table. It is gitignored like the rest
of `data/`; without it the picker is unchanged.

**Army Builder → Pre-made top lists** loads a real undefeated tournament list straight into a
slot, so you can get to a battle without building an army first. Two by default — one shooting,
one melee, because the first thing worth troubleshooting is whether both behave.

```
python tools/fetch_meta_lists.py     # once, to cache the corpus
node tools/build_premade.js          # -> data/premade.json (gitignored)
node tools/build_premade.js --survey # what else is available
node tools/build_premade.js --n 4    # keep more than two
```

Selection is by rule so re-running reproduces it: every unit must resolve to a real datasheet,
the list must land inside Strike Force points, and the best tournament record wins. Each entry
carries **its own datasheets** as well as the army, because a unit is a `defId` pointing at a
compendium-derived datasheet that only exists once something registers it — so loading one
takes the same path a New Recruit import takes, and survives a reload the same way.

Needs `serve.py`, like the compendium.

## Importing tournament lists

Army Builder → **Import from New Recruit** also reads a **full roster** pasted from
[Listhammer](https://listhammer.info), New Recruit's long text export, or the GW app.
That format is much richer than the short export: per-unit points, model counts, which
units are attached to which, and which character bears which enhancement.

Every unit is matched to a compendium datasheet, so the army arrives with **real
characteristics** and this army's Munitorum points — not archetype guesses. Detachments,
Force Disposition, Detachment Points and enhancement bearers all come across.

Measured against 503 cached undefeated/X-1 tournament lists:

| | |
|---|---|
| rosters parsed | 474 / 503 (94%) |
| units matched to a datasheet | 7,032 / 7,046 (**99.8%**) — 528 of them borrowed from an allied army |
| built armies landing in 1700–2100 pts | 451 / 474 (95%) |

Two roster dialects are handled: the bulleted New Recruit format and the `+ FACTION KEYWORD:`
WTC/GW-app format. Exports in Spanish, French and German parse too. The import panel reports
what matched, what was allied, what could not be found, and flags any points mismatch rather
than silently importing a broken list.

### Fetching the corpus and simulating with it

```
python tools/fetch_meta_lists.py          # -> data/meta/lists.json (gitignored)
node tools/simulate.js --list             # what is in the corpus
node tools/simulate.js --a "<player>" --b "<player>" -n 200
```

`fetch_meta_lists.py` reads one `_payload.json` per faction page rather than scraping each
list, so a full refresh is ~29 polite requests. It also reports what the corpus says about
the game — including the answer to a question the core rules would not give up:

```
Detachment Points actually spent, by battle size:
  Strike Force   n=412  max=3   2 DP x5, 3 DP x407
detachments per list: {1: 147, 2: 349, 3: 7}
```

**Strike Force is 3 Detachment Points**, from 412 tournament-legal lists, and two detachments
is the norm rather than the exception.

`simulate.js` plays cached lists against each other headless — 40 games in about two seconds.
It uses the **AI opponent** (`js/ai.js`) by default; `--policy random` restores the old
random-legal-action driver, which is still the better end-to-end test of the *engine* precisely
because it wanders into positions a purposeful player would not.

Read a win rate with care: **going first is worth about 65%** in this engine, far above the ~55%
real tournament data shows, so a short matchup measures the roll-off rather than the lists.
`simulate.js` prints the first-turn split alongside the win rate. See `docs/GLIDEPATH.md` §3D.

## Importing New Recruit lists

Army Builder → **Import from New Recruit**. Three inputs, in order of how much they give you:

| Input | Server needed? | Stats | Per-unit points | Model counts |
|---|---|---|---|---|
| **Export → JSON** (BattleScribe roster), pasted | no | **full** | **yes** | exact |
| Share URL / code (`newrecruit.eu/app/list/56SA7`) | yes — see below | no | no | exact |
| Export → Text, pasted | no | no | yes | inferred |

**Paste the JSON export.** It is by far the best input: New Recruit embeds the entire
datasheet in it — characteristics, every weapon profile with its keywords, per-unit points
and the battlefield-role categories. Units imported this way need no placeholder stats at
all, and the importer reads:

- unit M/T/Sv/W/Ld/OC and invulnerable save, including profiles nested on a champion model
- every weapon with Range/A/BS-WS/S/AP/D, **and the exact number of models carrying it**
  (so a Forgefiend fires both autocannons, and a 10-model squad swings 10 chainblades,
  scaling down as casualties mount)
- weapon keywords mapped onto the engine — `Anti-Infantry 4+`, `Rapid Fire 4`,
  `Devastating Wounds`, `Sustained Hits`, `Lance`, `Blast`, `Torrent`, `Hazardous`, …
- `Feel No Pain X+` off the rules block
- model counts through every nesting shape (champion + squad, "8 chainblades" groups,
  single-model units)
- alternate weapon profiles (a "strike"/"sweep" pair collapses to **one** weapon so damage
  is not double-counted; the other profile is recorded on the datasheet)

### Why URL import needs the bundled server

New Recruit serves share links from

```
GET https://www.newrecruit.eu/api/rpc?m=open_share_link&key=<code>
```

which sends **no `Access-Control-Allow-Origin` header**, so the browser will not let a page
read it cross-origin. That is New Recruit's choice, not something JavaScript can work
around. Run the bundled proxy instead:

```
python serve.py          # then open http://127.0.0.1:8731/
```

`serve.py` proxies `/nr/<share-code>` to New Recruit from the same origin — that one path,
that one host, bytes passed through untouched.

Note the share-link payload carries roster *structure only* — no characteristics and no
per-unit points. Units it cannot match to a built-in datasheet become editable placeholders
with archetype stats, clearly flagged. Use the JSON export to avoid that entirely.

### Attachments

A roster export records who leads whom — BattleScribe writes the pair on both ends, an
outgoing `Leading` association on the leader and an incoming one on the bodyguard — and the
importer now carries that through onto the army entries.

It matters because the datasheet prose cannot tell two identical squads apart. A list with
**Lord Invocatus** on one Khorne Berzerker squad and **Khârn** on another gives both leaders
a Leader ability naming *Khorne Berzerkers* as a legal target, so `autoAttachLeaders()` had to
guess which squad each joined — a coin flip on which one gets the leader's granted abilities.
Recorded pairings are honoured first; anything the list does not pin down still falls back to
matching the prose.

That in turn is what makes conditional grants resolvable. `abilityGrant()` deliberately
refuses to read a conditional sentence — *"While this model is leading a unit, models in that
unit have the Deep Strike ability"* — because a loose read once handed **816 of 1,524**
datasheets a free pre-battle move. But **attachment is the exact moment that condition becomes
true**, so `Game.leaderGrants()` resolves the leading clause there and nowhere else: Invocatus's
Berzerkers can Deep Strike, and Khârn's identical squad beside them cannot. Only the leading
clause is read; anything conditional on something else (*"while within 6\""*, *"once per
battle"*) is still skipped, which under-counts — the safe direction.

`tests/attachrun.js` covers the discriminating case end to end.

### Pricing a share link

The share payload names every wargear option and enhancement but prices **nothing** except
the army total — the costs live in the GW catalogue New Recruit renders client-side. Unit
base costs come back from the datasheet match, so what used to go missing was exactly the
paid extras, silently: a 2000-point list imported as 1975.

After a share-link import the app now asks the compendium for what the payload could not
price, and reports what it found:

- **enhancements** — bound to the character actually carrying them, and the army's
  detachment is recorded so the roster's enhancement dropdown is populated at all
  (without it, an imported enhancement had nowhere to live and vanished outright)
- **paid wargear** — options that cost points, added to the datasheet. Where one datasheet
  backs several roster entries with different loadouts it prices the cheapest and says so,
  rather than charging the wrong unit
- any **remaining gap** against the list total New Recruit reported

Two things worth knowing about the share tree. Model counts are inferred from its shape, and
a wargear *bundle* under a `Wargear` group looks exactly like a model node — a name, an
amount, weapon children — so a single-model unit with two weapon slots (a Forgefiend, with
an arm slot and a head slot) used to count as two models; anything under `Wargear` or
`Enhancements` is now excluded from the count. And the payload folds `Epic Hero` into
`Character`, so imported Epic Heroes are re-tagged `EPIC HERO` to stop the builder offering
them an enhancement they cannot legally take.

## Munitorum Field Manual points

Points come from [BSData/wh40k-11e-mfm](https://github.com/BSData/wh40k-11e-mfm), which
scrapes <https://mfm.warhammer-community.com> into versioned per-faction YAML on a schedule.
Fetch it with:

```
python tools/update_mfm.py          # -> data/mfm.json  (30 factions, ~1780 units)
python tools/update_mfm.py --check  # is a newer version out?
```

The mirror runs on a schedule, so a GW release lands here a day or two late — `--check` is
non-destructive, so it is cheap to poll.

Running under `serve.py`, the Army Builder shows an **MFM v… ⟳** badge; the ⟳ re-runs the
fetch in place. The updater needs no third-party packages — it ships a small YAML reader
validated against all 30 faction files.

On every import the app reconciles your list against the manual and reports:

- units whose points **changed** since the list was built (with an *Apply MFM points* button)
- units that had no points, filled in from the manual
- units it could not find by name

Pricing respects both **model-count brackets** (Intercessors 5 → 80, 10 → 150) and
**Nth-unit thresholds** (a 3rd unit of Bloodcrushers costs 115, not 95).

`data/mfm.json` is gitignored — it is a local working cache of GW points, kept out of the
app source so the source itself stays free of bulk official data.

## Games Workshop rules PDFs

`tools/extract_core_abilities.py` and `tools/extract_rules.py` read GW's free PDFs out of
`data/pdf/`. Those used to be downloaded by hand; fetch them with:

```
python tools/fetch_gw_pdfs.py --check       # what changed, writes nothing
python tools/fetch_gw_pdfs.py               # faction packs + core downloads
python tools/fetch_gw_pdfs.py --all         # every 40k English download
```

The downloads page renders client-side, so its HTML contains no PDF links at all. It calls
one endpoint:

```
POST https://www.warhammer-community.com/api/search/downloads/
{"index":"downloads_v2","searchTerm":"","gameSystem":"warhammer-40000","language":"english"}
```

**`downloads_v2` matters.** The older `downloads` index still answers with HTTP 200, but
returns a stale 1000-row slab that ignores every filter and pagination argument and is
missing most current faction packs.

Local filenames derive from the **asset filename**, not the entry slug, because the slugs are
not unique — Leagues of Votann is published under a duplicate `faction-pack-drukhari` slug,
which would silently overwrite Drukhari. The `faction_pack_<name>.pdf` convention is what
`extract_core_abilities.py` globs for, so it is preserved.

Worth knowing before relying on these: for most armies the free faction pack is **detachment
rules, not datasheets** — the World Eaters pack is 8 pages of detachments, enhancements and
stratagems with exactly one datasheet in it. Datasheets live in the paid Codexes. The BSData
catalogues are the better source for anything datasheet-shaped, which is why the PDF overlay
is off by default.

## Base sizes

`base` is a diameter in millimetres, and it is load-bearing geometry rather than flavour:

- `Game.fpDerive(rBase, models)` → the unit's blob radius, which drives engagement range,
  movement and terrain
- `Engine.baseRadius(u)` → the 2" model-to-model coherency edge

**No source this project already pulls carries base sizes.** That was measured, not assumed:

| source | millimetre values |
| --- | --- |
| `data/mfm.json` | 0 — it is a points document |
| BSData catalogues (46 files) | 2, and both are markers (a 32mm Cult Ambush marker, a 40mm objective marker) |
| the 31 GW rules PDFs in `data/pdf/` | 4, all markers too |

Games Workshop does not print base sizes in the free rules; they are on the box and in the
paid Codexes. So the table is fetched from a community reference guide:

```
python tools/fetch_base_sizes.py            # -> data/base_sizes.json  (764 datasheets)
python tools/fetch_base_sizes.py --check    # parse and report, write nothing
```

`js/bases.js` is the single place that answers "how wide is this base", in two steps:

1. **the table**, matched on datasheet name — **exactly**. It covers **62%** of compendium
   datasheets.
2. **`derive()`**, the old keyword-and-wounds heuristic, for everything the table misses.

Anything answered by step 2 is flagged `estimated: true` rather than passed off as real.

Prefix matching was tried and removed. It bought about seven percentage points of coverage
and paid for them in silent errors, because a prefix relation between two datasheet names
says nothing about their bases: `Jakhals` matched `Jakhals: Dishonoured` and took its 40mm,
when the Dishonoured is *one* model in a ten-model unit of 32mm Jakhals. `Chaos Lord` and
`Chaos Lord in Terminator Armour` are 32mm and 40mm. An honest estimate beats a confident
wrong number — the same call `rule_links()` makes for conditional grants.

### Why this replaced three separate guessers

There used to be three, and they disagreed. The same **Daemon Prince of Khorne** came out
**40mm** imported from a share link, **90mm** from a JSON export, and **80mm** added from the
Compendium panel. Its real base is **60mm** — so all three were wrong, differently, and which
one you got depended only on how the unit happened to enter the app.

Measured against the real table across the 688 datasheets that match by name, the old
heuristic was exactly right **39%** of the time, with a **mean absolute error of 9.8mm**, and
**21% were off by 20mm or more**. The worst were badly wrong in both directions — an Artillery
Team guessed at 32mm against a real 130mm, a Commissar guessed at 100mm against a real 32mm.

### Ovals

126 entries are oval and carry both dimensions. The engine models a unit as one circle, so the
stored `mm` is the **area-equivalent diameter**, `sqrt(w * h)` — exact for area, forgiving on
footprint. A Forgefiend's 120×92mm oval becomes 105mm. The real `w`/`h` ride along in
`data/base_sizes.json` and on `baseInfo`, so true elliptical footprints stay possible later
without re-fetching anything.

`data/base_sizes.json` is gitignored like the rest of `data/` — community-maintained
third-party reference material, regenerated rather than committed. It is **not** Games
Workshop data, and it is the one table here with no official upstream.

## Editing datasheets

Army Builder → click any unit → the **Edit profile (JSON)** box at the bottom of the
datasheet panel. Change stats, points, weapons or abilities and hit *Apply Changes*;
edits persist in `localStorage` and apply to every army using that unit.

Armies themselves can be exported and imported as JSON from the Army Builder header.
Battles autosave — *Resume Battle* on the menu picks up where you left off.

## Reproducible games

Pass a `seed` and a battle replays exactly:

```js
new Game({ size: 2000, rounds: 5, seed: 42, ... })   // same seed, same game
new Game({ size: 2000, rounds: 5, ... })             // no seed, draws from Math.random as before
```

The stream is **per `Game`**, not a global seed, because a training harness runs many games in
one process — a shared stream would interleave their draws and make each individual game
irreproducible even though the process as a whole was deterministic. `js/ai.js` draws from
`g.rand` too, since the opponent's sampling is part of how a game turns out.

A seeded game also survives `serialise()`/`deserialise()` and continues the same stream, so a
replay can be checkpointed. `tests/seedrun.js` asserts all of it.

## Training environment

`js/env.js` is a Gym-style wrapper for reinforcement learning: `reset(seed)`, `step(i)`,
`legalActions()`, and a 1,204-float observation.

```js
const env = new ENV.Env({ armies: [a, b], seat: 0 });   // opponent defaults to js/ai.js
let obs = env.reset(42);
while (!env.done) {
  const acts = env.legalActions();          // already masked — nothing illegal is offered
  const { reward, done } = env.step(pick(acts));
}
```

Three things it decides for you, and why:

- **The action space is not flat.** Movement's parameter is a position on a 60×44 board.
  Rather than discretise the board into thousands of mostly-illegal actions, an action is a
  (unit, option) pair drawn from `AI.candidates()` — the same generator the scripted opponent
  scores, so agent and baseline see one choice set and "did it beat the greedy AI" is a fair
  question. ~9 actions a step on average, up to ~310.
- **The mask comes from the engine**, not from learning. `tests/envrun.js` asserts that nothing
  proposed is ever refused. Every leak found while building it was a rules detail the
  enumerator had wrong: an Advance rolls its D6 *before* the move is committed, and an engaged
  unit may only Fall Back.
- **Reward is the VP differential**, dense because the real missions score every turn, and it
  sums over an episode to the final margin — so it cannot be farmed.

Measured throughput: **~281 steps/sec** single-threaded with a random policy, mean 208 steps an
episode. 10M steps is ~10 hours on one core, or under an hour across 12 workers.

### Driving it from Python

`tools/env_server.js` hosts environments in a node process; `tools/wh40k_env.py` talks to it.

```python
from wh40k_env import Wh40kFleet
fleet = Wh40kFleet(num_workers=6, envs_per_worker=8)      # 48 envs
obs, mask = fleet.reset(seed=0)
obs, reward, done, mask, info = fleet.step(actions)
```

`python tools/wh40k_env.py` self-tests shape, masking, cross-process determinism and throughput.

The engine stays JavaScript. Porting it would mean maintaining two implementations of a rules
engine with a conformance ledger and 42 suites behind it, and the port would be the slower of
the two.

**Use `Wh40kFleet`, not a single big `Wh40kVecEnv`.** One node process is single-threaded, so
more environments inside it amortise pipe latency but buy no parallelism — and the client has to
dispatch to every worker *before* waiting on any, or the workers step one at a time. Measured,
8 envs per worker:

| workers | envs | steps/sec |
|---|---|---|
| 1 | 8 | 111 |
| 4 | 32 | 231 |
| 6 | 48 | 343 |

Per-process throughput is below the ~281 steps/sec the engine reaches in-process, and removing
a double encode barely moved it — the remaining cost is the greedy opponent and enumerating the
action list twice per step, not the bridge. Worth profiling before scaling a training run.

### Recording your own games

**Every battle is recorded by default, and saves itself when the battle ends.** Transcripts land
in `data/recordings/` (needs `serve.py`; otherwise they download).

Two controls, and each does exactly one thing:

- **Battle Setup → "Record this battle"** decides whether the next battle is recorded. It is
  ticked by default and remembers what you chose last. It has to be decided here because a
  transcript is a seed plus every decision from the first, so a battle already under way cannot
  be recorded retrospectively.
- **The chip in the battle bar** is a status light, not a switch: a pulsing red dot and
  `Recording 42` while this battle is on tape, a hollow dot and `Not recording` when it is not,
  and a green `Saved 42` afterwards, with the filename on its tooltip. **Save now** appears
  beside it only while there is a battle to save, and keeps what there is without playing on.

Both of those replaced one 12px button reading `● Rec 0` whose click meant SAVE during a battle
and TOGGLE outside one, with nothing on screen saying which — and which, during a battle, flipped
a setting it then could not display, so it looked broken.

Arming was not the original design either: it asked you to arm recording before starting a
battle, and that cost two real games, one to a stale server process without the endpoint and one
to the toggle itself. A seed costs nothing and makes every battle replayable, which is worth
having for bug reports as well as for training data, so every battle gets one and the box stays
ticked unless you untick it.

```
node tools/build_demos.js            # -> data/demos.jsonl, plus diagnostics
node tools/build_demos.js --report   # diagnostics only
```

**It records actions, not observations.** Logging the 1,204-float observation at each decision
would be ~3 MB a game and frozen against whatever `env.js` encoded that day. Storing the seed
and the action stream keeps files at a few KB, and the dataset is *re-derived* when the encoding
changes rather than thrown away. That is also why a recorded battle is seeded — replay needs it.

**Read the diagnostics before trusting the data.** `build_demos.js` reports:

- **move projection error** — a human moves anywhere; the agent picks among ~50 candidates from
  `AI.candidates()`, so demonstrations must be *projected*. If that error is large the agent
  cannot represent your play however well it learns, and the action space needs widening before
  any GPU time is spent.
- **unmatched actions**, split into what the env deliberately does not model (deployment,
  stratagems, objective actions) and what it simply cannot express — only the second is a bug.
  It reached **zero** on the AI-only corpus. On the six recordings as of 2026-09-18, with two
  human games in them, it is **20 of 1,535 actions (1.3%)** — 15 shoots and 5 moves. Which
  recordings those come from is not broken out by the report, so do not assume.
- **desync**, which should be 0 and now is. It reached 0 on 2026-08-09; when it is not, every
  refusal is printed with its file, action index, round, phase and unit, because a bare count
  says "10 desyncs" and nothing you can act on.
- **decisions by driver** — who actually played. See below.

**A transcript records who drove each seat**, as `drivers: ['human','human']` from the app
(which is hotseat, so both are) or `['ai','ai']` from `tools/record_selfplay.js`. Every sample
in `demos.jsonl` carries the `driver` of its seat, and the report prints the mix.

This exists because the first four recordings were AI self-play and **nothing in the file said
so** — establishing it needed an experiment that regenerated all four from `AI.playGame` and
compared bytes. Human games land in the same directory as synthetic ones, so without the field
the two blend into one dataset and cannot be separated afterwards, and an agent cloning "how I
play" would be part-cloning the AI it is meant to beat. Unlabelled tapes read `unknown`, which
the report complains about; `tests/recrun.js` fails if anything in `data/recordings/` is
unlabelled.

## Moving through terrain

13.06 — **INFANTRY, BEASTS, SWARM and MOBILE** units move horizontally through dense terrain;
anything else goes around. Exposed and light features never impede movement. Two more keywords
buy their way through, and neither does it for free:

| | how it gets through dense terrain | what it costs |
|---|---|---|
| INFANTRY / BEASTS / SWARM / MOBILE | always | — |
| FLY | **only by taking to the skies** (21.03), declared before the move | 2" off the maximum distance |
| SUPER-HEAVY WALKER | by taking MOBILE for that one move (24.35) | D6 when the move ends; on a 1 the unit is battle-shocked |
| anything else | never, here — see the height note below | — |

**FLY used to be an unconditional pass, and that was the biggest movement error in the engine.**
It sat in `movesThroughTerrain` next to INFANTRY, so all **271** FLY datasheets — every
Battlesuit, jetbike and skimmer — walked through walls all game for nothing. 11th edition makes
it a decision taken *before* a normal, advance, fall-back or charge move, and taking to the
skies is the only thing that ever grants it. Nothing else in the game can be made in the skies,
so pile-in, consolidation, surge, scout and ingress moves never consult it.

**MOUNTED is not on the list.** 94 datasheets have it and only 16 have MOBILE, so a bike squad
goes around a ruin like a tank does. That is the rule as written, and it is the sort of thing
worth checking against the data rather than assuming: a keyword that reads like it should be
there often is not.

**Height is modelled** (2026-09-09). A terrain feature has a **wall** — 5" for dense, 2" for a
light barricade — and a group of dense walls carries a **firing deck** at 3", which is 13.11's
first floor and 22.05's plunging-fire threshold in one number. 13.06's vertical movement follows
from that: INFANTRY, BEASTS and SWARM may climb, a VEHICLE may ascend but never end its move on
top, and the height is **charged against the move in both directions** — a unit standing on a
3" deck reaches 3" less far across the board, going up or coming down. A model in the skies pays
nothing, because 21.03 ignores vertical distance entirely.

The heights themselves are a convention, not a measurement — no layout card prints one — and the
reasoning is in `docs/GLIDEPATH.md`'s invented-vs-sourced ledger.

Two more things were wrong with how the rest was enforced.

**It only checked where a move ENDED.** `canStandAt` asked whether the destination sat inside
a dense feature, so a unit that could not enter one could still finish its move on the far
side of it — straight through the wall, because the far side was clear. `stepToward` made it
worse by trying candidates farthest-first, actively preferring the far side. Every move here
is a straight line, so `pathCrossesDense()` now tests the segment with `segCrossesPoly` —
exact, with no sampling to tunnel through — and it is checked in all four places a
destination is validated: `tryMove`, `scoutMove`, the charge candidate filter and
`stepToward`.

**It read ability text with a bare regex.** `/as if they were not there/` over the whole
ability blob is the same loose read that once handed 816 of 1,524 datasheets a free Scouts
move, and it missed the commoner phrasing ("can move horizontally through models and terrain
features") anyway. `movesThroughTerrain()` now goes through `abilityGrant()` — per sentence,
skipping conditionals — with the wider phrase set.

A leader granting this to the unit it leads is **not** modelled: the clause stays conditional
after `mergeDef` copies it onto the host, so `abilityGrant` skips it. That under-counts, which
is the safe direction and the same call `leaderGrants()` makes for everything but named
abilities. `tests/wallrun.js` asserts it explicitly rather than leaving it to chance.

## Reserves and Deep Strike, from the hotseat

The engine has had 20.01–20.04 and 24.09 since M7, and `js/ai.js` has used them since the day
they landed. **The person playing could not**: `setReserve` had no caller in `js/ui.js` and
neither did `ingress`, so a human army walked its Terminators up the board while the AI dropped
its own behind the lines. Both halves are reachable now.

- **Deployment.** Selecting an unplaced unit shows *Strategic Reserves (20.01)* — points held
  against the 50% cap, who is already held, and a toggle. It states which arrival rule that unit
  will get: **Deep Strike (24.09)**, anywhere more than 8" from every enemy, or the ordinary
  wholly-within-6"-of-an-edge, and warns that anything still held at the end of round three is
  destroyed.
- **Movement.** A reserved unit offers **Arrive from reserves** from the second battle round. The
  board goes into placement mode with a ghost validated by `ingressLegal`, so an illegal spot says
  why — too close to an enemy, not near an edge, inside the opponent's zone before round three.

A related trap, worth recording because it is the same shape as the "implemented but not
reachable" ones: the deployment branch of `renderActionPanel` **returned before `wirePanel()`**,
so every button that panel drew was inert. It had none until reserves and transports put three
there, and both looked broken in precisely the same way — the click did nothing, with no error
and no log line, because no handler was ever attached.

## Transports

**18.01–18.05, and none of it existed until 2026-09-01.** A Rhino drove around empty while the
squad that paid for it walked, and 32 of 80 cached tournament lists field at least one transport.

An embarked unit is *not on the battlefield* — the same state a unit in strategic reserves is in
— so it cannot be shot, cannot hold an objective, and cannot be seen.

- **Starting aboard (18.01).** In deployment, select a unit and pick its ride. Capacity is counted
  in **models**, not units, and the keywords come off the datasheet: a Rhino carries 12 and
  refuses TERMINATOR or JUMP PACK models.
- **Embarking (18.02).** In the Movement phase, a unit within 3" of a friendly transport can climb
  aboard — before or after its own move.
- **Disembarking (18.04).** The mode is **forced by what the transport did this phase**, and the
  panel says which one you are getting: *Tactical* (transport has not moved — get out within 3"
  and still move), *Rapid* (it made a normal move — 3", no charge this turn), *Combat* (anything
  else — 6", a hazard roll per model, battle-shocked, no charge). After the transport **advances
  or falls back**, nobody may get out at all.
- **The wreck (18.05).** When a transport is destroyed its passengers bail out within 6" with a
  hazard roll each; anyone who cannot be placed is destroyed, and the survivors are battle-shocked.

The capacity comes from the datasheet's own prose — *"a transport capacity of 12 ADEPTUS ASTARTES
INFANTRY models"* — which **108 of the 110** TRANSPORT datasheets state. One restriction cannot be
enforced: BSData does not publish faction keywords on a datasheet, so a Chaos Rhino's demand for
`HERETIC ASTARTES` matches nothing at all. A required keyword is therefore only enforced when
something in that army publishes it. See `docs/ENGINE_DELTA_11E.md` for what that costs.

## Falling back, and AIRCRAFT

Two more move rules that were missing entirely, both found while auditing 13.06.

**09.07 — a fall back has two modes, and a shaken unit does not get to pick.** *Ordered
Retreat* is open only to a steady unit. Everyone else makes a **Desperate Escape**: a hazard
roll (06.03) for each model, each 1-2 costing the unit a mortal wound — three instead if every
model is a MONSTER/VEHICLE — and a steady unit may still choose one, to move through enemy
models, at the price of a battle-shock test after the move. The engine previously let anything
disengage for free, which made battle-shock much cheaper than it is: a broken squad simply
walked away. The mode is passed into `tryMove` as `opts.fallback`, because it is chosen before
the move and cannot be read back off the board afterwards.

**23 — AIRCRAFT are not merely FLYING VEHICLES.** All 32 of them used to deploy and drive around
like tanks. Now: they are placed in strategic reserves before the battle and can never be set up
on the table (23.01); they are eligible for no move type but an ingress move, and at the end of
every opposing turn they leave the battlefield and go back into reserves (23.02); Plunging Fire
does not apply to or against them (23.03); they cannot declare a charge, only a FLYING unit can
select one as a charge target, and only FLYING models can fight one (23.04). Being engaged
*solely* with aircraft does not pin a unit in place. The round-3 reserves cull (20.04) now spares
a unit that has already made an ingress move, which is what stops an aircraft that arrived in
round 2 and went home again from being destroyed for it.

Two limits worth knowing. The path test follows the unit's **centre**, matching the endpoint
test — being stricter on the path than at the destination would be incoherent, but it means a
wide unit can still clip a corner it should not. And the RL action mask in `js/env.js` has to
mirror this, or the agent is offered moves the engine then refuses; it does.

## Stratagems, and the rules sweep of 1–2 September 2026

Twelve agents read `data/rules_core.json` section by section against the code, and every claimed
gap went to an independent agent told to **refute** it. What that found, and what was done:

- **Stratagems resolved nothing.** `useStratagem` checked the cost, debited the CP, printed a line
  and returned — every stratagem in the game was cosmetic — and the list was eight invented
  10th-edition entries, two of which appear in no section of the rules. Replaced with the ten core
  stratagems of 15.02–15.12, each with its **WHEN** window, its **TARGET** clause and a real
  effect, plus 15.01's two restrictions enforced once for all of them: not the same stratagem
  twice in a phase, and not two stratagems on the same unit in a phase.
- **08.02 — both players gain 1 CP.** Only the active player did, so the whole CP economy ran at
  half rate: 5 CP a side over ten turns instead of 10.
- **03.01 — a base cannot be moved through enemy models.** Nothing checked a move's *path*, so a
  unit walked through a screening squad and out the far side. **Screening did not work**, including
  for the formations work that claimed it did and only ever tested the destination.
- **19.04 — a dead leader kept granting.** The merged datasheet outlived the leader's last model,
  so a squad went on swinging its character's weapon with nobody holding it.
- **24.15 [HAZARDOUS]** failed only on a 1 (a hazard roll fails on 1–2) and destroyed a whole model
  (the rule is 1 mortal wound, 3 for MONSTER/VEHICLE). The correct roll already existed, two
  thousand lines away, uncalled.
- **24.13 Fights First** was granted by any prose mentioning it — 166 of 1,532 datasheets, against
  the ~30 that have the ability.
- **09.06** the Advance roll is one D6; it re-rolled on every call, and the UI calls it per click.
- **17.03** an engaged MONSTER/VEHICLE is shootable at −1 to hit; the penalty was missing.
- **Four secondaries could never score.** Beacon, Burden of Trust, Defend Stronghold and Display of
  Might key on "the end of your opponent's turn", a trigger nothing fired — and three of them add
  "or the end of the fifth battle round, whichever comes first", which is what covers the player
  who takes the last turn. Both fire now.
- **Objective Actions were AI-only** and **`surgeMove` was the fourth dead rule** — see below.

Two notes on method, because both cost time and both are repeatable:

**A finding was killed before it was implemented.** "Weapon-keyword matching is case-sensitive, so
122 [TWIN-LINKED] profiles are inert" — the engine's lookup strings match the data's spellings
exactly. That is what the refutation stage is for, and it is the stage that ran out of session
budget: roughly a hundred findings from that sweep remain **single-source and unverified**, and
none of them has been acted on.

**One bug only the statistical suite could catch.** `tgt.smokescreen === this.phase` is true when
both are `undefined`, so every attack in `tests/mathrun.js` took a cover penalty and every
expectation came in 25% low — a 3+ quietly became a 4+.

### Detachment stratagems — extracted, not playable

The engine ships the **ten core stratagems** and nothing else, so a detachment's own — the ones a
list is actually built around — were invisible. `tools/extract_stratagems.py` pulls them out of
the faction pack PDFs, which publish them fully structured:

    228 detachment stratagems, 77 detachments, 26 factions
    77 of 77 detachments join to the compendium's own detachment names

Every row carries name, CP, detachment, flavour and the three clauses (WHEN / TARGET / EFFECT),
and none of the 228 is missing one.

**They are reference text, not playable rules.** `Game.useStratagem` resolves effects through a
hand-written switch, so 228 rows do not add 228 abilities — wiring an effect is a separate job per
stratagem. The honest reason to pull the text first is that you cannot implement what you cannot
read.

**Coverage is partial and that is the source's doing.** Each faction pack is an eight-page sampler
carrying about three detachments, not a codex. World Eaters, for instance, yields Brazen Engines,
Butchers of Khorne and Vessels of Wrath — so a Berzerker Warband list gets nothing, because that
detachment is not in the pack. `--join` reports the coverage rather than leaving it to be guessed.

## Rules that existed but nothing could reach

Five now, and the pattern is always the same: implemented, tested, and called by no driver.
Closing a conformance item means grepping `js/ai.js`, `js/ui.js` and `js/env.js` for a caller.

| | |
|---|---|
| `setReserve` / `canInfiltrate` | 20.01 / 24.20 — no caller outside their own tests |
| Strategic reserves and ingress **in the UI** | the AI dropped Terminators behind your lines; you could not hold a unit back, and could not have brought it on if you had |
| Transports | `embark` appeared zero times in the engine, while a third of cached tournament lists field one |
| **Objective Actions** | `startAction` had one caller: `js/ai.js`. The AI triangulated and consecrated objectives on cards whose scoring depends on it; a human could not |
| **`surgeMove` (21.02)** | tested and dead. The comment above it said no datasheet triggers one — **15 do**, all worded the same way, and Khorne Berzerkers, Eightbound and Crusader Squads all surge when a volley kills one of them |

## Looking at the board, and checking the engine against itself

Two tools that are not part of the game and are worth knowing about.

(The battle screen now has a 3D view of its own — see *The 3D table* under Controls. That one
shows a game in progress; this one is still the quickest way to look at a layout with nothing on
it.)

**`preview3d.html`** — open `http://127.0.0.1:8731/preview3d.html` with the server running. A
pivotable table: drag to pivot, right-drag or shift-drag to pan, wheel to zoom, and a dropdown
for all 20 layouts. It draws the terrain at its modelled heights — 5" walls, 3" firing decks on
each group of walls — and two premade armies as silhouettes on their **real base diameters**, so
a model standing on an upper storey is visible as such.

It is a preview rather than a feature, and it earned that place: it caught three modelling errors
in the height work before they became rules — that a wall and a floor are different numbers, that
a deck belongs to a wall group rather than a plate, and what shape that deck is. The engine and
the preview compute deck geometry identically on purpose, because `deckAt()` decides where a unit
may stand and therefore who gets plunging fire.

**`tools/validate.js`** — plays games to a stated doctrine and checks the engine against itself.

    node tools/validate.js -n 40
    node tools/validate.js --meta "<player>,<player>"    # real listhammer lists

Four kinds of check: **agreement** (the engine said an action was legal, then refused it — a bug
by construction), **invariants** after every action, **refusal probes** for guards that might have
stopped guarding, and **coverage** of what never happened. The doctrines are deliberately not
`js/ai.js`: a validator that shares its opponent's judgement only ever visits the states that
judgement likes.

It found the stratagem CP leak and the charge-target disagreement, and neither the 42 suites nor
hand-play had found either.

## Known simplifications

- A unit is modelled as one **oriented rectangle**, not individual models — sized from model
  count and base size, shaped by its formation, and rotatable. Range is measured from the
  footprint edge. Where the footprint mattered most, **model positions are derived** rather
  than guessed: a rank-and-file lattice inside it gives per-model sampling for objective
  control (14.02), cover (13.08) and coherency (03.03), so those three are not approximations.
  What is still missing is *player-placed* models — you choose a shape and a facing, not where
  each model stands.
- ~~**Terrain has a footprint but no height.**~~ Closed 2026-09-09: walls, firing decks,
  climbing, 03.04's vertical engagement and 22.05's main plunging-fire clause are all in.
  What remains is that `z` is carried on the **unit**, so every model in a unit stands at the
  same height — which is why 03.03 coherency's 5" vertical term is documented rather than
  implemented, and why 06.01 true line of sight is still out of reach.
- **`[FIGHTS FIRST]` inherits through an attached leader.** 24.13 needs every model in the
  unit to have it, but 19.03 merges a leader's abilities into the host — so a Fights First
  leader confers it on the whole squad. Known, unfixed; the fix needs the pre-merge datasheet
  kept alongside the merged one.
- The Synapse auto-pass in `battleShockTests` is **unsourced** — a hardcoded 9″ with no
  TYRANIDS check.
- ~~Transports do not carry units.~~ Closed 2026-09-01: 18.01–18.05 embark, disembark in all
  three modes, and 18.05's emergency bail-out are implemented, and units can start the battle
  embarked. Capacity is read from the datasheet's own prose, which 108 of the 110 TRANSPORT
  datasheets publish.
- **The AI's reserve share (a third of the army) is a guess, and a sweep failed to improve on
  it.** 20.01 allows half. `AI.CFG.reserveShare` in `js/ai.js`; `tools/archetype.js --reserve X`
  sweeps it, and `--reserve 0` is the reserves-off control. Four values over ~107 games each
  produced nothing significant — see `docs/GLIDEPATH.md` §3E. Resolving a 6-point difference
  needs ~450 games per arm.
- Heroic Intervention and Counteroffensive set the flag their rule describes but the follow-up
  move or activation is not yet driven from it; Fire Overwatch, Explosives, Crushing Impact,
  Command Re-roll, Insane Bravery, Smokescreen, Epic Challenge and Rapid Ingress all resolve in
  full. The Stratagem panel greys out anything you cannot
  afford and says how much CP is missing, rather than accepting the click and refusing.
- **Pile In (12.02) and Consolidate (12.07) run automatically**, as the phase steps they are —
  both players, active player first, before and after the Fight step respectively. The engine
  chooses the direction (toward the closest engaged enemy, or onto an objective); the rules let
  the player choose it, which is a real simplification.
- Wound allocation removes whole models group by group (see *Allocation groups*).
- **A charge searches for an end position, but the unit is still one footprint.** 11.04 only
  asks that the move ends within Engagement Range of every target, within the roll, somewhere
  legal — so the engine tries the direct line first and then a ring of approach bearings. That
  took charges failing for "no room" from 31% to 6% of those whose roll was long enough — a
  figure carried forward from the change itself, with **no recorded run behind it**; treat it as
  an impression until someone re-measures it. The
  remaining 6% is the blob: on a table the models filter into a gap narrower than the whole
  unit, and a single footprint cannot.
- Unit abilities are mostly descriptive text; a subset is wired into the engine
  (Synapse, damage reduction, hit-roll penalties, charge bonuses, Mob Rule).
