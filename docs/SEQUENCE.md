# The sequence of a battle, as the engine plays it

This is the order things happen in, step by step, with the core-rules section each step comes
from, where it lives in the code, and the test that holds it. It is written to be checked against
the rulebook by someone who plays the game. Rule numbers are the 11th edition core rules'; the
mission sequence (who is Attacker, who deploys first) is not in the core rules the project holds
and is marked where it is assumed.

`tests/sequencerun.js` watches whole battles and fails if any of the ordering below is broken.
`tests/taperun.js` and `tests/recrun.js` hold that a recorded battle replays to the same battle,
and `node tools/matchup.js ... --replay` checks it on real lists (see *Replaying a battle* below). `docs/ENGINE_DELTA_11E.md` is the rule-by-rule audit; this file is only about order.

Three settings decide how much of the game is played, and a battle should say which it used:
`sight: 'models'` (lines of sight between models, 06.01), `armyRules: 'full'` (army and detachment
rules, every list's own stratagems that are built, datasheet choices, and the core rules marked
*full* below), and `slate: 'dec2026'` (the December 2026 update). With all three on the engine
plays everything it knows.

## Before the battle

| Step | Rule | What the engine does | Code | Held by |
|---|---|---|---|---|
| Muster | 16, 19 | Armies are built from a list; a Leader is attached to the unit the list names | `Game` constructor, `attachLeader` | `attachrun`, `h3run` |
| Transports | 18.01 | Units that start embarked are put in their transport | `embarkAtStart`, AI `loadTransports` | `reserverun` |
| Reserves | 20 | Units held back are declared | `setReserve`, AI `chooseReserves` | `reserverun`, `ingressrun` |
| Deploy | mission | Players alternate, one unit at a time, each in their own zone. **Assumed:** seat 0 and seat 1 take the two zones of the card; there is no roll-off for Attacker and Defender | `nextDeployer`, `deployUnit` | `layoutrun` |
| Infiltrators | 24.20 | May be set up outside its own zone, more than the required distance from the enemy's zone and models | `deployUnit`, `infiltrateLegal` | `ingressrun` |
| Pre-battle army rules | army | An oath is sworn, a quality chosen | `ARMY_RULES.beginBattle` | `rulesrun` |
| First turn | mission | One roll-off; the winner takes the first turn. **Assumed** to come after deployment and before scout moves | `beginBattle` | `seedrun` |
| Scout moves | 24.32 | Each unit with Scouts may move, ending more than 8" from every enemy unit; the player with the first turn moves theirs first | `resolveScoutMoves` | `ingressrun` |

## Each battle round

| Step | Rule | What the engine does | Code | Held by |
|---|---|---|---|---|
| Start of battle round | 07.01 | Army rules for this moment: the Blessings roll, a Warlord's Command point | `ARMY_RULES.startRound` | `rulesrun`, `slaterun` |
| Player turns | 07.02 | The player with the first turn, then the other; the same order every round | `endTurn` | `sequencerun` |
| End of battle round | 07.03 | Army rules for this moment; in round 3, reserves that never arrived are destroyed | `ARMY_RULES.endRound`, `cullReserves` | `reserverun` |

## Each turn

### Command phase

| Step | Rule | What the engine does | Code | Held by |
|---|---|---|---|---|
| Start of turn | 07.02 | The turn is counted; every unit's per-turn state is cleared; missions note who stood where | `startTurn` | `sequencerun` |
| 1. Start of phase | 08.01 | Army rules "at the start of your Command phase": a war cry, a doctrine, a once-a-battle ability | `ARMY_RULES.startTurn` | `rulesrun`, `detstratrun` |
| 2. Core CP | 08.02 | Both players gain 1 CP | `startTurn` | `sequencerun` |
| 3. Battle-shock | 08.03 | The active player tests every unit that is battle-shocked or at half strength or below | `battleShockTests` | `shockrun`, `sequencerun` |
| 4. Command abilities | 08.04 | Abilities used "in your Command phase" (*full*): a model returned, a duty lent | `ARMY_RULES.commandAbilities` | `detstratrun`, `oppstratrun` |
| 5. End of phase | 08.05, 14.02, 14.03 | Level of control and securing are worked out; primaries that score here are scored (rounds 1 to 4) | `nextPhase`, `scoreObjectives`, `scorePrimary` | `primrun`, `sequencerun` |

Below the second level of army rules steps 1 and 2 run the other way round, as they did before
2027-01-02, so that older runs replay.

### Movement phase

| Step | Rule | What the engine does | Code | Held by |
|---|---|---|---|---|
| Select a unit | 09.02 | One unit at a time, each once | `tryMove`, `remainStationary` | `sequencerun` |
| Remain stationary | 09.04 | Nothing moves | `remainStationary` | `moverun` |
| Normal move | 09.05, 03 | Up to its Move, plus any army-rule bonus; the path may bend and every inch is counted; it cannot cross dense terrain or enemy models, or end engaged | `tryMove` | `moverun`, `corerun` |
| Advance | 09.06 | The D6 is rolled first, as a call of its own, and the unit is then committed to an advance; no charge or action after, Assault weapons only | `rollAdvance`, `tryMove` | `moverun`, `taperun` |
| Fall back | 09.07, 06.03 | Ordered Retreat, or Desperate Escape with hazard rolls and a battle-shock test | `tryMove` | `corerun`, `oppstratrun` |
| Taking to the skies | 21.03, 24.17 | Declared for the move; costs 2" unless the unit hovers (*full*) | `takeToTheSkies` | `heightrun`, `oppstratrun` |
| Transports | 18.02 to 18.05 | Embark; the three ways to disembark; an emergency disembark when the transport is destroyed | `embark`, `disembark`, `emergencyDisembark` | `reserverun` |
| Reserves arrive | 20.04, 24.09 | From the second round a unit in reserve is selected to move by making an ingress move; it cannot move again before the Charge phase | `ingress` | `ingressrun` |
| Aircraft | 23.01 to 23.04 | Reserves only, ingress only, and gone again at the end of the opponent's turn | `ingress`, `endTurn` | `reserverun` |
| End of phase | 09.03 | Army rules for this moment (*full*); level of control | `ARMY_RULES.endPhase` | `oppstratrun`, `detstratrun` |

### Shooting phase

| Step | Rule | What the engine does | Code | Held by |
|---|---|---|---|---|
| Select a unit | 10.02 | One unit at a time | `resolveAttacks` | `sequencerun` |
| Shooting type | 10.04 to 10.07 | Normal, Assault, Close-quarters or Indirect, by what the unit did this turn | `shootType` | `shootrun` |
| Targets | 04.02, 13.09, 17.03, 24.24 | Unengaged units in range and visible; not Hidden ones beyond 15"; an engaged Monster or Vehicle at -1; not a Lone Operative beyond 12" (*full*) | `validTargets` | `shootrun`, `sightrun`, `oppstratrun` |
| Attack sequence | 05 | Hit, wound, allocate by group, save, damage, Feel No Pain | `resolveAttacks`, `applyDamage` | `allocrun`, `saverun`, `mathrun` |
| Destroyed models | A.08, 24.08 | Rules triggered by a model's destruction wait until the attacking unit's attacks are resolved (*full*) | `ARMY_RULES.flushDestroyed` | `oppstratrun` |
| After a unit has shot | 21.02 | A unit that lost a model may surge; stratagems that answer shooting | `surgeMove`, `ARMY_RULES.afterShot` | `corerun`, `oppstratrun` |
| End of phase | 10.03, 16 | Actions started this turn resolve | `MISSION_ACTIONS.endPhase` | `actrun` |

### Charge phase

| Step | Rule | What the engine does | Code | Held by |
|---|---|---|---|---|
| Declare and roll | 11.02 | A unit that can charge rolls 2D6, once | `rollCharge` | `chargerun`, `sequencerun` |
| Targets and move | 11.04 | Targets are chosen after the roll, from enemy units within 12" that the roll can reach; the unit then makes its charge move | `commitCharge` | `chargerun` |
| Answers | 15 | Fire Overwatch, Heroic Intervention | `useStratagem` | `stratrun` |

### Fight phase

| Step | Rule | What the engine does | Code | Held by |
|---|---|---|---|---|
| 1. Start of phase | 12.01 | Who is engaged and who charged is stamped; army rules for this moment | `fightOrder`, `ARMY_RULES.startFight` | `fightrun` |
| 2. Pile in | 12.02, 12.03 | Both players, the active player first, every eligible unit, 3" | `pileInStep` | `fightrun`, `sequencerun` |
| 3. Fight | 12.04 | Fights-first units, then the rest; players alternate one unit at a time, the active player first; a player with nothing in reach may pass (A.10) | `canFightNow`, `markFought`, `passFight` | `fightrun`, `sequencerun` |
| Overrun | 12.06 | An unengaged eligible unit makes one more pile-in as part of its own fight | `overrunPileIn` | `fightrun`, `sequencerun` |
| 4. Consolidate | 12.07, 12.08 | Both players, the active player first, 3" | `consolidateStep` | `fightrun`, `sequencerun` |
| 5. End of phase | 12.09 | Army rules for this moment (*full*); level of control | `ARMY_RULES.endPhase` | `detstratrun` |

### End of turn

| Step | Rule | What the engine does | Code | Held by |
|---|---|---|---|---|
| Actions | 16 | Actions that complete at the end of the turn do | `MISSION_ACTIONS.resolve` | `actrun` |
| Primary | mission | Primaries that score at the end of the turn; in round 5 the Command-phase ones score here too | `scorePrimary` | `primrun` |
| Secondaries | mission | This player's, then the ones that score at the end of the opponent's turn; cards are drawn and discarded | `scoreSecondary`, `cycleSecondaries` | `secrun` |
| Aircraft leave | 23.02 | The other player's aircraft go back to reserves | `endTurn` | `reserverun` |
| End-of-turn rules | army | An oath checked | `ARMY_RULES.endTurn` | `rulesrun` |

After the second player's fifth turn the battle ends and end-of-battle scoring is done.

## Replaying a battle

A battle is its seed and its decisions. The recorder (`js/record.js`) writes down every engine
call that was a decision, and with each one: the answers given to questions asked while it ran
(an army's own choices, and where a unit scouted to), and where the dice stream stood before and
after. `tools/replay.js` puts a tape to a fresh engine.

- The dice are drawn by the engine and by nothing else. Whatever is deciding (js/ai.js, a person,
  later a trained policy) has a stream of its own for its own sampling (`thinkRand`) and weighs
  attacks by their average (`attackCount(..., mean)`), so thinking more or less does not change
  the next roll.
- A call the engine refused is not on the tape, unless it rolled dice before it was refused (an
  advance roll, then "too far"): the roll stands, so the call is recorded, marked `refused`.
- The tape names the sight rule, the army-rules level, the rules update, each player's primary
  and how each set up their secondaries. A replay is built from those.
- `node tools/matchup.js --a chop --b orks_rigs --games 12 --preset tabletop --replay` records
  every game, writes its tape out as text, reads it back, replays it, and compares everything:
  score, Command points, every unit and objective, the cards, the dice stream and the whole log.
  It reports how many came back the same battle, and how many did so without the dice stream
  ever being put back to where the tape says it was.

## Where this is still not the table

These are the known differences between a battle here and one played by two people. None is
hidden by a setting.

- **A unit is one footprint, not its models.** It has a shape, a facing and a count, and model
  positions are derived from those. So coherency is never at stake, "which models are in reach"
  is worked out from the shape, and nobody places a model. This is the largest one by far.
- **Attacker and Defender are not rolled for**, and neither player chooses a zone.
- **The defender does not choose the order of allocation groups (05.03).** The engine does:
  wounded first, characters last.
- **The AI splits a unit's fire only when it must.** A weapon that cannot reach the unit's
  chosen target takes another (10.02); weapons that can reach it all fire at it. A melee unit's
  attacks all go into one target (04.02).
- **Moves in the other player's turn** are played for one rule (a unit that lopes off up to D6"
  when an enemy ends a move within 8"; `reactionMove`). Not played: passengers getting out of a
  transport in the enemy's Movement phase, and nine stratagems of the other lists.
- **A bent move has one corner** when the AI makes it. The engine takes up to four.
- **The AI does not know what it has not been told**: it walks into a snared objective and
  stands next to a vehicle it is about to destroy.
