# Mission data — source evaluation

The missions pack is not in any PDF we hold (see `ENGINE_DELTA_11E.md`, item C8). This is an
assessment of four candidate sources, plus one they led to.

**Headline: we can now reconstruct the mission *structure* and the *terrain layouts* completely.
What is still missing is the scoring text of the 25 primaries and 18 secondaries.**

---

## What the structure actually is

Two separate lookups, which is the part my engine gets wrong at the root:

| | Keyed on | Result |
|---|---|---|
| **Primary mission** | **(your disposition × opponent's disposition)** — ordered | **each player plays their own, different primary** |
| **Terrain layout** | the **unordered pair** of dispositions | 3 layouts to choose from, shared by both players |

So a Purge-the-Foe army facing Reconnaissance plays *Consecrate*, while its Reconnaissance
opponent simultaneously plays *Surveil the Foe*. My engine has a single shared mission — that
is a structural error, not a content gap.

### The full 5 × 5 primary matrix

Rows = your Force Disposition, columns = your opponent's.

| YOU ↓ / OPP → | Take and Hold | Purge the Foe | Disruption | Reconnaissance | Priority Assets |
|---|---|---|---|---|---|
| **Take and Hold** | Battlefield Dominance | Immovable Object | Determined Acquisition | Purge and Secure | Inescapable Dominion |
| **Purge the Foe** | Unstoppable Force | Meatgrinder | Punishment | Consecrate | Destroyer's Wrath |
| **Disruption** | Death Trap | Delaying Action | Outmanoeuvre | Smoke and Mirrors | Locate and Deny |
| **Reconnaissance** | Reconnaissance Sweep | Triangulation | Surveil the Foe | Gather Intel | Search and Scour |
| **Priority Assets** | Secure Asset | Vital Link | Extract Relic | Vanguard Operation | Sabotage |

Cross-checks that hold: the Consecrate page reports "OPPONENT · RECONNAISSANCE", matching the
matrix cell; and *Berzessed* runs Berzerker Warband → PURGE THE FOE in both the MFM detachment
data and its own New Recruit export.

---

## Sources

### 1. gdmissions.app — **best structural source**
Next.js app. Routes: `/11th/matrix`, `/11th/layouts`, `/11th/primary-missions/<disposition>`,
`/11th/secondary-missions`, `/11th/rules`, `/11th/tracker`.

- **Mission matrix** — complete, as text. This is where the table above comes from.
- **Terrain layouts** — real, fully dimensioned PNGs at a predictable path:
  `/assets/11th/layouts/{with-measurements|no-measurements}/{a}-vs-{b}-{1..3}.png`
  Three per matchup. The site credits **battlemaster.online** as their origin.
- **Mission card text** — **placeholder**. The Consecrate page literally renders
  `Card text for Consecrate`. No scoring rules here yet.

Content is client-rendered, so the RSC flight payload is not enough — pages must be driven in
a browser, or the assets fetched directly.

> **Be polite.** 25 rapid HEAD requests got everything 404-ing, including URLs that had
> returned 200 seconds earlier. It is rate limiting, not absence. Any bulk fetch of the
> ~45–75 layout images needs a delay between requests.

### 2. Google Sheet — "VEIZLA.GG · 11th Edition Battle Scorer" v0.4
Public, no auth. Export the whole workbook with
`https://docs.google.com/spreadsheets/d/<ID>/export?format=xlsx` (88 MB — 84 MB of it images)
and parse it as a zip; no third-party libraries needed. 19 tabs.

- **Force Dispositions** tab — the 15 unordered matchups as text; per-matchup detail is images.
- **Primary** tab — 25 mission names with a colour per disposition. Matches gdmissions exactly.
- **Secondary** tab — "18 SECONDARIES CONFIRMED", names listed: Display of Might, Outflank,
  Forward Position, Burden of Thrust, Secure No Man's Land, No Prisoners, Engage on all Fronts,
  Centre Ground, Beacon, Plunder, Assassination, Bring it Down, Defend Stronghold, Overwhelming
  Force, Behind Enemy Lines, Cleanse, A Grievous Blow, A Tempting Target. One full card is
  transcribed (*A Tempting Target* — WHEN / REQUIREMENT / REWARD 5VP), so the card grammar is known.
- **Layouts** tab — mostly "NOT AVAILABLE".
- **Terrain** tab — notes objective markers "are removed from the game", independently
  confirming that objectives are terrain areas (delta item C2).

### 3. GitHub — `ArtificialAnaleptic/WH40K11thEd.FieldManual`
A single 75 KB `index.html`: turn sequence, keywords, universal stratagems. No mission content.
Useful as an independent cross-check for Phase A rules, nothing more.

### 4. odyssey40k.com
Returns **403** to automated requests, and is editorial prose about the mission deck rather than
structured data. Lowest value of the four.

### 5. battlemaster.online — *not yet investigated*
Credited by gdmissions as the origin of the terrain layouts. Worth a look before scraping
gdmissions' copies, since it is the upstream source.

---

## What a layout image gives us

Each is ~1650 × 2830 px and carries everything needed to author a board:

- Board size and deployment map in the footer — e.g. **60" × 44" · Hammer and Anvil · 6 objectives**
- Attacker (top edge, red zone) and Defender (bottom edge, blue zone)
- Every terrain piece **dimensioned in inches** from the board edges (7, 8, 13, 6.7, 9.7, 20.6, 21, 14.5 …)
- A legend that maps **directly onto the two-level terrain model** of delta item C7:
  - **Baseplate** → the terrain **area**
  - **Ruin walls** → **dense** features
  - **Obstacles** → **light** features
- Objective icons typed as **Home / Centre / No man's land**, sited on the baseplates —
  confirming C2 from a second direction.

Two corrections to earlier assumptions this forces:

1. **Six objectives, not five.** The engine ships five.
2. **Deployment is part of the layout**, not an independent choice. The engine offers five
   deployment maps picked separately from terrain.

---

## Remaining gap

Only one thing is genuinely missing: **the scoring rules for the 25 primaries and 18
secondaries.** Names, pairings, layouts, deployment, objective placement and objective types are
all now obtainable.

Options, in order of preference:

1. The official Chapter Approved mission deck / pack as a PDF — same extraction path as the
   core rules, and authoritative.
2. Wait for gdmissions to fill in its card text; the scaffold is already built.
3. OCR the mission-card images embedded in the Google Sheet (84 MB of them are already
   downloaded) — feasible, but it is a community transcription of a community transcription.
