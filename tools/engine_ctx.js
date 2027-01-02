/* =====================================================================
   engine_ctx.js — one vm context, with the published terrain cards in it
   ---------------------------------------------------------------------
   Every node-side tool built its own vm context out of the same three or
   four files from js/, and every one of them left out `layouts.js`. That
   file is what turns data/missions/layouts.json — the 20 transcribed
   layout cards — into TERRAIN_LAYOUTS entries, and it is only ever run by
   the browser and by tests/layoutrun.js. So the whole node side of the
   project has been playing on the EIGHT INVENTED layouts in data.js,
   quietly, because `new Game({layoutId})` fell back to TERRAIN_LAYOUTS[0]
   when it did not recognise the id rather than saying so.

   That is what desynced the first human recording: it was played in the
   browser on `card-take-and-hold-vs-purge-the-foe-3` and replayed by
   tools/build_demos.js on `l1`, so a Chaos Rhino that had driven down an
   open lane replayed into a wall, and every later move of that unit was
   measured from the wrong place.

   The layouts were not the only orphan. index.html loads thirteen files;
   the node tools load three or four, and js/engine.js reads three globals
   they never provide -- MISSION_ACTIONS (M8 objective actions), PRIMARY
   (per-player primaries, C8) and SECONDARY. Each is guarded by
   `typeof X !== 'undefined'`, so a headless game does not fail, it plays a
   REDUCED GAME and says nothing. Those three come in here as context
   globals, loaded with their JSON, exactly as tests/actrun.js has always
   done for two of them.

   Anything that constructs a Game outside the browser should build its
   context here. `layouts.js` must run INSIDE the context rather than
   through require(): it appends to TERRAIN_LAYOUTS, which is a `const` in
   data.js and so lives in the context's lexical scope, not on its global.
   MISSION_ACTIONS and the two scoring modules are the opposite shape --
   they export through module.exports -- so they are required and injected.
   ===================================================================== */

const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

const BASE = { console, Math, JSON, Object, Array, String, Number, Error,
               isNaN, Set, Map, Float32Array };

const json = f => {
  const p = path.join(ROOT, f);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
};

/** The scoring and action modules js/engine.js looks for by name. */
function missionGlobals() {
  const out = {};
  try {
    out.MISSION_ACTIONS = require(path.join(ROOT, 'js', 'actions.js'));
  } catch (e) { /* engine.js guards for its absence */ }
  try {
    out.ARMY_RULES = require(path.join(ROOT, 'js', 'armyrules.js'));
  } catch (e) { /* ditto: a game then plays no army rules */ }
  try {
    const PRIMARY = require(path.join(ROOT, 'js', 'primaries.js'));
    const doc = json('data/missions/primaries.json');
    if (doc) PRIMARY.loadSync(doc);
    out.PRIMARY = PRIMARY;
  } catch (e) { /* ditto */ }
  try {
    const SECONDARY = require(path.join(ROOT, 'js', 'secondaries.js'));
    const doc = json('data/missions/secondaries.json');
    if (doc) SECONDARY.loadSync(doc);
    out.SECONDARY = SECONDARY;
  } catch (e) { /* ditto */ }
  return out;
}

/**
 * @param files   js/ files to run, in order. 'layouts.js' is inserted right
 *                after 'data.js' if the caller did not ask for it.
 * @param globals extra globals for the context.
 * @returns the context, with the published layouts installed.
 */
function engineContext(files = ['data.js', 'engine.js', 'ai.js', 'env.js'], globals = {}) {
  const ctx = vm.createContext(Object.assign({}, BASE, missionGlobals(), globals));
  const list = files.slice();
  if (!list.includes('layouts.js')) list.splice(list.indexOf('data.js') + 1, 0, 'layouts.js');
  for (const f of list)
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), ctx, { filename: f });

  const doc = json('data/missions/layouts.json');
  if (doc) {
    ctx.__LAYOUT_DOC = doc;
    vm.runInContext('LAYOUTS.install(__LAYOUT_DOC)', ctx);
    delete ctx.__LAYOUT_DOC;
  }
  return ctx;
}

/** The context plus the symbols a tool asked for, which is the usual shape. */
function engine(names = ['Game', 'FACTIONS', 'MISSIONS', 'DEPLOYMENTS', 'TERRAIN_LAYOUTS'],
                files, globals) {
  const ctx = engineContext(files, globals);
  const E = vm.runInContext('({ ' + names.join(', ') + ' })', ctx);
  E.__ctx = ctx;
  return E;
}

/* WHICH BOARDS A BATCH RUN PLAYS ON.
   The tools that sweep games cycle `TERRAIN_LAYOUTS[i % length]`, and with the
   cards installed that list goes from 8 to 28 — so the same command now plays
   different boards than it did last week. That is the correct direction (the
   cards are the real game and the eight in data.js are inventions written to
   exercise the engine), but it must not happen silently: every balance number
   in docs/GLIDEPATH.md, the 546-game Bradley-Terry ranking included, was
   measured on the invented eight. Callers state which set they want and print
   it with their results.

     published  the 20 transcribed cards        — the real game, the default
     builtin    the 8 inventions from data.js   — reproduces the older numbers
     all        both                            — 28 boards */
function boardSet(layouts, mode = 'published') {
  const pub = layouts.filter(l => l.published);
  const built = layouts.filter(l => !l.published);
  if (mode === 'builtin') return built;
  if (mode === 'all') return layouts.slice();
  return pub.length ? pub : built;
}

/**
 * The cards an event deals two Force Dispositions: the unordered pair's own three, in card
 * order. A run on `boardSet` plays every list on every card, which spreads a matchup over
 * tables its two armies would never meet on and over deployment maps their pairing never
 * uses. This is the table the two would actually be sent to.
 */
function pairBoards(layouts, a, b) {
  const k = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const want = [k(a), k(b)].sort().join('|');
  return layouts.filter(l => l.published && (l.dispositions || []).length === 2 &&
                             l.dispositions.map(k).sort().join('|') === want)
                .sort((x, y) => (x.variant || 0) - (y.variant || 0));
}

/* ------------------------------------------------------------ primaries

   THE OTHER HALF OF THE SAME DEFECT. js/ui.js deals each player their own
   primary from the two Force Dispositions (C8), and passes it as `cfg.primary`.
   No node tool ever did, so every batch game ran `primary: [null, null]` and
   fell back to the single shared mission -- which means the balance runs were
   not scoring the cards the armies were actually dealt, on top of not playing
   on the boards they were dealt.

   Where the disposition comes from, in order:
     1. the roster text states it (63% of the cached corpus);
     2. the FIRST detachment -- "the primary detachment supplies the
        disposition" -- looked up in data/mfm.json, where each detachment
        carries its `objective` (89.5%);
     3. the same lookup with the army's own faction name stripped off the
        front, because exports write "Blood Angels Liberator Assault Group"
        for the MFM's "Liberator Assault Group" (94.4%).

   Step 3 strips only the army's OWN faction, and every step is an EXACT match
   after normalisation. No prefix or substring matching: js/bases.js records
   what that costs -- "Jakhals" matching "Jakhals: Dishonoured" and taking a
   base size that belongs to one model in a ten-model unit. The remaining 5.6%
   are non-English exports and chapter-specific names; they get no card and
   fall back to the shared mission, exactly as the app does. */
let DISP = null;
function dispositionTable() {
  if (DISP) return DISP;
  DISP = new Map();
  const m = json('data/mfm.json');
  for (const k of Object.keys((m && m.factions) || {}))
    for (const d of (m.factions[k].detachments || []))
      if (d.objective) DISP.set(norm(d.name), titleCase(d.objective));
  return DISP;
}
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const titleCase = s => String(s).replace(/\S+/g, w =>
  w.length > 3 || /^(and|the|of)$/i.test(w) === false
    ? w[0].toUpperCase() + w.slice(1).toLowerCase()
    : w.toLowerCase());

/** The Force Disposition for a parsed roster (or anything carrying the fields). */
function dispositionOf(roster, faction) {
  if (!roster) return null;
  if (roster.disposition) return roster.disposition;
  const table = dispositionTable();
  const first = (roster.detachments || [])[0];
  if (!first) return null;
  const k = norm(first);
  if (table.has(k)) return table.get(k);
  const f = norm(faction || roster.faction);
  if (f && k.startsWith(f) && table.has(k.slice(f.length))) return table.get(k.slice(f.length));
  return null;
}

/**
 * The `primary` pair for `new Game`, from two dispositions. Both or neither:
 * a game where one player has a card and the other does not is not a game
 * 11th edition describes, and js/ui.js makes the same call.
 */
function primaryPair(ctx, dispA, dispB) {
  if (!dispA || !dispB) return [null, null];
  const P = ctx.PRIMARY || (ctx.__primary);
  if (!P || !P.data) return [null, null];
  const a = P.forDispositions(dispA, dispB), b = P.forDispositions(dispB, dispA);
  return (a && b) ? [a, b] : [null, null];
}

/** One line naming the boards a run played on, for the run to print. */
function boardLine(boards) {
  const pub = boards.filter(b => b.published).length;
  return `boards: ${boards.length} (${pub} published card${pub === 1 ? '' : 's'}, ` +
         `${boards.length - pub} invented) — see tools/engine_ctx.js`;
}

module.exports = { engineContext, engine, boardSet, pairBoards, boardLine,
                   dispositionOf, primaryPair, dispositionTable, ROOT };
