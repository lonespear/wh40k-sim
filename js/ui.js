/* =====================================================================
   ui.js — screens, army builder, battle setup, battle interaction
   ===================================================================== */

const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

const APP = {
  armies: LS.get('wh40k.armies', [
    { name: 'Player 1', faction: 'Adeptus Astartes', units: [] },
    { name: 'Player 2', faction: 'Necrons', units: [] }
  ]),
  library: LS.get('wh40k.library', []),
  slot: 0,
  faction: 'Adeptus Astartes',
  role: '',                // battlefield-role filter in the builder
  inspect: null,
  setup: LS.get('wh40k.setup', { missionId: 'takeandhold', deployId: 'dawn', layoutId: 'l1', size: 2000, rounds: 5 }),
  game: null, rend: null,
  tool: 'select',
  pending: null            // {kind:'move'|'shoot'|'charge'|'fight'|'deploy', ...}
};

/* ============================ navigation ============================ */
function goto(id) {
  $$('.screen').forEach(s => s.classList.remove('active'));
  const el = $('#screen-' + id);
  if (el) el.classList.add('active');
  if (id === 'builder') bootBuilder();
  if (id === 'setup') { Promise.all([loadPremade(), loadPack()]).then(() => renderSetup()); renderSetup(); renderRecordArm(); }
  if (id === 'rules') $('#rules-body').innerHTML = RULES_TEXT;
  if (id === 'compendium') openCompendium();
  if (id === 'battle' && APP.rend) { APP.rend.resize(); drawAll(); }
  // the 3D table only draws while its screen is the one showing
  if (APP.v3) APP.v3.setActive(APP.is3d && id === 'battle');
}
$$('[data-goto]').forEach(b => b.addEventListener('click', () => goto(b.dataset.goto)));

/* ============================== MODAL ============================== */
function modal(title, bodyHtml, buttons) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml;
  const foot = $('#modal-foot'); foot.innerHTML = '';
  (buttons || [{ label: 'Close' }]).forEach(b => {
    const el = document.createElement('button');
    el.className = 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '');
    el.textContent = b.label;
    el.onclick = () => { if (!b.fn || b.fn() !== false) closeModal(); };
    foot.appendChild(el);
  });
  $('#modal').classList.remove('hidden');
}
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal-close').onclick = closeModal;

/* ========================== ARMY BUILDER ========================== */
function armyPoints(a) {
  const sum = a.units.reduce((s, e) => { const d = Game.findDef(e.defId); return s + (d ? d.pts : 0); }, 0);
  // A New Recruit JSON import knows the list total but not per-unit points,
  // so fall back to the imported total rather than reporting a bogus 0.
  if (!sum && a.importedPoints) return a.importedPoints;
  return sum + enhancementPoints(a);
}
function pointsAreImported(a) {
  const sum = a.units.reduce((s, e) => { const d = Game.findDef(e.defId); return s + (d ? d.pts : 0); }, 0);
  return !sum && !!a.importedPoints;
}

/* ---------------------------------------------------------------------
   The builder is driven by data/compendium/armies.json: the 30 Munitorum
   armies, each with its detachments (Detachment Points, Force Disposition,
   enhancements) and the datasheets it can field, Legends and Crusade entries
   already excluded. Built-in demo factions and New Recruit imports remain
   selectable under "Built-in & imported" and use the older, simpler path.
   --------------------------------------------------------------------- */
const FALLBACK_ROLES = ['Epic Hero', 'Character', 'Battleline', 'Infantry', 'Mounted',
                        'Beast', 'Swarm', 'Monster', 'Vehicle', 'Dedicated Transport',
                        'Fortification'];
const roleOrder = () => (COMP.roleOrder.length ? COMP.roleOrder : FALLBACK_ROLES);

/** The compendium army this slot is building, or null for the legacy path. */
/** Older saves stored a single `detachment` string and army-wide enhancements. */
function migrateArmy(a) {
  if (typeof a.detachment === 'string') {
    a.detachments = a.detachment ? [a.detachment] : [];
    delete a.detachment;
  }
  a.detachments = a.detachments || [];
  // army-wide enhancement names become unassigned entries the user can place
  a.enhancements = (a.enhancements || []).map(e =>
    typeof e === 'string' ? { name: e, points: 0, detachment: a.detachments[0] || '', unit: null } : e);
}

function currentArmyDef() {
  const a = APP.armies[APP.slot];
  return a.armySlug ? COMP.army(a.armySlug) : null;
}

async function bootBuilder() {
  if (!COMP.armyList.length) await COMP.loadArmies();
  // Start on a real Munitorum army. The built-in demo factions are only a
  // fallback for when the compendium has not been built.
  const army = APP.armies[APP.slot];
  if (COMP.armyList.length && !army.armySlug && !army.units.length) {
    const first = COMP.armyList[0];
    army.armySlug = first.slug;
    army.faction = first.name;
  }
  renderBuilder();
}

function renderBuilder() {
  $('#builder-slot').value = APP.slot;
  const army = APP.armies[APP.slot];
  $('#army-name').value = army.name;

  migrateArmy(APP.armies[APP.slot]);
  renderFactionSelect();
  renderDetachment();
  renderSecondaries();
  renderRoles();
  renderCatalog();
  renderRoster();
  // a compendium datasheet lives in PICK, not APP.inspect
  if (PICK.unit && !APP.inspect) renderCompDatasheet(); else renderDatasheet(APP.inspect);
}

function renderFactionSelect() {
  const sel = $('#army-faction');
  const army = APP.armies[APP.slot];
  sel.innerHTML = '';
  const list = COMP.armyList;
  if (list.length) {
    const g = document.createElement('optgroup');
    g.label = `Armies (${list.length})`;
    list.forEach(a => {
      const o = document.createElement('option');
      o.value = 'cx:' + a.slug;
      o.textContent = `${a.name} (${a.units.length})`;
      g.appendChild(o);
    });
    sel.appendChild(g);
  } else {
    const o = document.createElement('option');
    o.value = ''; o.disabled = true;
    o.textContent = 'Compendium not built — run tools/build_compendium.py';
    sel.appendChild(o);
  }
  const legacy = Object.keys(FACTIONS);
  if (legacy.length) {
    const g = document.createElement('optgroup');
    g.label = 'Built-in & imported';
    legacy.forEach(f => {
      const o = document.createElement('option');
      o.value = 'fx:' + f;
      o.textContent = `${f} (${FACTIONS[f].length})`;
      g.appendChild(o);
    });
    sel.appendChild(g);
  }
  sel.value = army.armySlug ? 'cx:' + army.armySlug : 'fx:' + APP.faction;
  if (!sel.value) sel.selectedIndex = 0;
}

$('#army-faction').onchange = e => {
  const army = APP.armies[APP.slot];
  const kind = e.target.value.slice(0, 2), val = e.target.value.slice(3);
  if (kind === 'cx') {
    army.armySlug = val;
    const a = COMP.army(val);
    army.faction = a ? a.name : val;
  } else {
    army.armySlug = ''; APP.faction = val; army.faction = val;
  }
  // detachments belong to one army; carrying them across would be nonsense
  army.detachments = []; army.disposition = ''; army.enhancements = [];
  APP.role = ''; APP.inspect = null; PICK.unit = null;
  saveArmies(); renderBuilder();
};

/* ---------- detachments ----------
   An army may take more than one detachment, paying each one's Detachment
   Points out of a DP budget. The budget itself is not in the extracted core
   rules (army construction lives in the mission pack), so it is a setting —
   see DP_BUDGET for the defaults and README for the caveat.

   The FIRST detachment taken is the primary: it supplies the army's Force
   Disposition unless the disposition dropdown is used to override it. */
const DP_BUDGET = { 500: 1, 1000: 2, 2000: 3, 3000: 4 };

function dpBudget(army) {
  if (army.dpBudget != null) return army.dpBudget;
  return DP_BUDGET[+$('#builder-limit').value] || 3;
}
function dpSpent(army) {
  const def = currentArmyDef();
  if (!def) return 0;
  return (army.detachments || []).reduce((s, n) => {
    const d = def.detachments.find(x => x.name === n);
    return s + ((d && d.dp) || 0);
  }, 0);
}
/** Every detachment this army has taken, as objects. */
function takenDetachments(army) {
  const def = currentArmyDef();
  if (!def) return [];
  return (army.detachments || [])
    .map(n => def.detachments.find(x => x.name === n))
    .filter(Boolean);
}

/* BSData wraps emphasis in its own markup (^^**World Eaters**^^) and leans on
   markdown bold. Neither means anything in a chip, and both read as line noise. */
function stripMarkup(t) {
  return String(t || '').replace(/\^\^|\*\*/g, '').replace(/\s+/g, ' ').trim();
}

function renderDetachment() {
  const army = APP.armies[APP.slot];
  const def = currentArmyDef();
  const dets = def ? def.detachments : [];
  const box = $('#detachment-list');
  const budget = dpBudget(army), spent = dpSpent(army);

  $('#dp-budget').value = budget;
  $('#dp-used').textContent = spent;
  $('#dp-cap').textContent = budget;
  $('#dp-used').classList.toggle('over', spent > budget);

  box.innerHTML = '';
  if (!dets.length) {
    box.innerHTML = '<div class="hint">No detachment data for this faction.</div>';
  }
  const taken0 = army.detachments || [];
  const ordered = dets.slice().sort((a, b) => {
    const ai = taken0.indexOf(a.name), bi = taken0.indexOf(b.name);
    if (ai >= 0 || bi >= 0) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    return a.name.localeCompare(b.name);
  });
  ordered.forEach(d => {
    const on = taken0.includes(d.name);
    const primary = on && army.detachments[0] === d.name;
    const wouldFit = on || spent + (d.dp || 0) <= budget;
    const el = document.createElement('div');
    el.className = 'det-chip' + (on ? ' on' : '') + (primary ? ' primary' : '') +
                   (!on && !wouldFit ? ' tight' : '');
    /* What the detachment DOES, not just what it costs. armies.json takes its
       detachment list from the MFM, which is a points document and carries no
       rules text, so a Berzerker Warband used to say "3 DP, Purge the Foe" and
       nothing about Relentless Rage. The catalogues have it; 322 of 346
       detachments now carry theirs. Shown only on a taken detachment, where it
       is a reminder rather than noise across forty chips. */
    const rules = d.rules || [];
    el.title = [d.disposition ? `Force Disposition: ${d.disposition}` : 'No listed disposition']
      .concat(rules.map(r => `${r.name}: ${stripMarkup(r.text)}`)).join('\n\n');
    el.innerHTML = `<span class="n">${esc(d.name)}</span><span class="dp">${d.dp || 0} DP</span>
      ${on ? `<span class="ds">${esc(d.disposition || '—')}</span>` : ''}
      ${on && rules.length ? rules.map(r =>
         `<span class="rule"><b>${esc(r.name)}</b> ${esc(stripMarkup(r.text))}</span>`).join('') : ''}`;
    el.onclick = () => toggleDetachment(d);
    box.appendChild(el);
  });

  /* A Force Disposition is GRANTED BY A DETACHMENT — it is not a free choice.
     The first detachment taken is the primary and supplies it, so the dropdown
     offers only what the army's own detachments grant: World Eaters running a
     Berzerker Warband can play Purge the Foe and nothing else. Built-in and
     imported factions carry no detachment data, so they keep the full list. */
  const taken = takenDetachments(army);
  const granted = [];
  taken.forEach(d => { if (d.disposition && !granted.includes(d.disposition)) granted.push(d.disposition); });

  const psel = $('#army-disposition');
  const offer = granted.length ? granted : COMP.dispositions;
  psel.innerHTML = (granted.length === 1 ? '' : '<option value="">— none —</option>') +
    offer.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
  /* The primary detachment's disposition is the rules answer; select it unless
     the army already holds one of the offered values.

     ONLY correct it when we actually know what is legal. `offer` falls back to
     COMP.dispositions, which is empty until the compendium loads — and clearing
     a perfectly valid disposition because it cannot yet be verified is how a
     pre-made list lost its Force Disposition on import, and with it the derived
     mission on the setup screen. Absence of data is not evidence the value is
     wrong. */
  if (offer.length && !offer.includes(army.disposition)) {
    army.disposition = granted.length ? (taken[0].disposition || granted[0]) : '';
    saveArmies();
  }
  psel.value = army.disposition || '';
  psel.disabled = granted.length === 1;
  psel.title = granted.length
    ? `Granted by ${esc(taken[0].name)}` + (granted.length > 1 ? ' and your other detachments' : '')
    : 'No detachment taken — pick one to determine your Force Disposition';

  const note = $('#detach-note');
  if (!def) {
    note.innerHTML = 'Built-in and imported factions carry no detachment data. ' +
      'Pick a Munitorum army above for detachments, dispositions and enhancements.';
  } else if (!taken.length) {
    note.innerHTML = `${dets.length} detachment${dets.length === 1 ? '' : 's'} available. ` +
      'The first one you take sets your Force Disposition, which decides the primary mission ' +
      'and terrain layout.';
  } else {
    const enh = taken.reduce((s, d) => s + d.enhancements.length, 0);
    note.innerHTML = `<b>${esc(taken[0].name)}</b> is primary and plays ` +
      `<b>${esc(taken[0].disposition || 'no listed disposition')}</b>.` +
      (taken.length > 1 ? ` Also taking ${taken.slice(1).map(d => esc(d.name)).join(', ')}.` : '') +
      ` ${enh} enhancement${enh === 1 ? '' : 's'} to assign — use the dropdown on a CHARACTER in the roster.`;
  }
}

function toggleDetachment(d) {
  const army = APP.armies[APP.slot];
  army.detachments = army.detachments || [];
  const i = army.detachments.indexOf(d.name);
  if (i >= 0) {
    army.detachments.splice(i, 1);
    // enhancements from a detachment you no longer have go with it
    army.enhancements = (army.enhancements || []).filter(e => e.detachment !== d.name);
  } else {
    army.detachments.push(d.name);
  }
  // the primary detachment supplies the disposition
  const taken = takenDetachments(army);
  army.disposition = taken.length ? (taken[0].disposition || '') : '';
  saveArmies();          // also re-renders the roster
  renderDetachment();
}

$('#army-disposition').onchange = e => {
  APP.armies[APP.slot].disposition = e.target.value;
  saveArmies(); renderDetachment();
};
$('#dp-budget').onchange = e => {
  APP.armies[APP.slot].dpBudget = +e.target.value;
  saveArmies(); renderDetachment();
};

/* ---------- enhancements ----------
   An enhancement is given to one CHARACTER model, not to the army (19.x: it
   "affects a single specified model ... the bearer of an enhancement"). EPIC
   HERO characters cannot take one, and no model takes more than one.
   army.enhancements is [{name, points, detachment, unit}] where `unit` is the
   uid of the roster entry carrying it. */

/** Enhancements from every detachment this army has taken. */
function availableEnhancements(army) {
  const out = [];
  takenDetachments(army).forEach(d =>
    d.enhancements.forEach(e => out.push({ ...e, detachment: d.name })));
  return out;
}

function canTakeEnhancement(def) {
  if (!def) return false;
  const kw = (def.kw || []).map(k => k.toUpperCase());
  return kw.includes('CHARACTER') && !kw.includes('EPIC HERO');
}

/** Stable id for a roster entry, so an assignment survives reordering. */
function rosterUid(entry, i) {
  if (!entry.uid) entry.uid = 'r' + Date.now().toString(36) + i.toString(36) +
                              Math.random().toString(36).slice(2, 6);
  return entry.uid;
}

function enhancementOn(army, uid) {
  return (army.enhancements || []).find(e => e.unit === uid) || null;
}

/* ================= 19.01 — pairing leaders to bodyguards by hand =============
   The engine honours a STATED pairing before it guesses (autoAttachLeaders runs
   its `stated` pass first, off entry.leads), and a text roster states it. But
   New Recruit share links carry no association data at all -- no ids, no
   `Leading` edges -- and other builders vary. With nothing stated, the fallback
   takes the first legal host in LIST ORDER, so a Slaughterbound whose prose
   names both "Eightbound" and "Exalted Eightbound" joins whichever appears
   first, which is not usually the brick the player built it for.

   So the pairing is editable in the builder. Stored by UID rather than by index,
   because entry.leads is a list of ROSTER INDICES and every add, delete or
   reorder would silently repoint them at the wrong unit; the indices are derived
   from the uids at the moment they are needed. */
function leaderHostsFor(army, leaderDef) {
  const norm = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const targets = Game.leaderTargets(leaderDef).map(norm);
  if (!targets.length) return [];
  return army.units.map((e, i) => ({ e, i, d: Game.findDef(e.defId) }))
    .filter(({ d }) => d && !Game.isLeader(d))
    .filter(({ d }) => targets.some(t => {
      const n = norm(d.name);
      return n === t || n.includes(t) || t.includes(n);
    }));
}

/** uid-keyed pairings -> the roster indices Game.addUnit reads as leadsIdx. */
function syncLeadIndices(army) {
  const idxOfUid = new Map(army.units.map((e, i) => [rosterUid(e, i), i]));

  /* ADOPT a pairing the IMPORT stated, before deciding anything is stale.
     A text roster says who leads whom ("Attached as: Leader") and
     COMP.armyFromRoster passes it through as `leads`, a list of roster INDICES,
     with no `leadsUid` because the builder had not been near it yet. Treating a
     missing uid as "the picker cleared this" deleted exactly those pairings on
     the first render after an import -- so a list that stated its attachments
     lost them and fell back to prose matching, silently. Converting the index
     to a uid here keeps it, makes it survive reordering like any other, and
     shows it as the selected option in the picker. */
  army.units.forEach(e => {
    if (e.leadsUid || !Array.isArray(e.leads) || !e.leads.length) return;
    const host = army.units[e.leads[0]];
    if (host) e.leadsUid = rosterUid(host, e.leads[0]);
  });

  const claimed = new Set();
  army.units.forEach(e => {
    if (!e.leadsUid) { delete e.leads; return; }
    const i = idxOfUid.get(e.leadsUid);
    // a host that was deleted, or already taken by an earlier leader, is dropped
    if (i == null || claimed.has(i)) { delete e.leadsUid; delete e.leads; return; }
    claimed.add(i);
    e.leads = [i];
  });
}

function assignEnhancement(army, uid, name) {
  army.enhancements = (army.enhancements || []).filter(e => e.unit !== uid);
  if (name) {
    const e = availableEnhancements(army).find(x => x.name === name);
    if (e) army.enhancements.push({ name: e.name, points: e.points, detachment: e.detachment, unit: uid });
  }
  saveArmies();          // also re-renders the roster
}

/** Points the army pays for the enhancements its characters carry. */
function enhancementPoints(a) {
  return (a.enhancements || []).reduce((s, e) => s + (e.points || 0), 0);
}

/**
 * Secondary missions. A player either draws Tactical cards and cycles them as
 * they score, or names two Fixed missions up front -- and only four of the 18
 * cards are Fixed-eligible.
 */
function renderSecondaries() {
  const army = APP.armies[APP.slot];
  const sel = $('#army-secmode'), box = $('#secfixed-box');
  if (!sel) return;
  army.secondaryMode = army.secondaryMode || 'tactical';
  sel.value = army.secondaryMode;
  box.innerHTML = '';
  if (army.secondaryMode !== 'fixed') return;
  if (!SECONDARY.data) { SECONDARY.load().then(d => { if (d) renderSecondaries(); }); return; }

  army.secondaryFixed = army.secondaryFixed || [];
  SECONDARY.fixedEligible().forEach(m => {
    const on = army.secondaryFixed.includes(m.slug);
    const el = document.createElement('span');
    el.className = 'sec-chip' + (on ? ' on' : '');
    el.textContent = m.name;
    el.title = m.blocks.filter(b => b.mode === 'fixed')
      .flatMap(b => b.clauses.map(c => `${c.vp} VP — ${c.text}`)).join('\n');
    el.onclick = () => {
      const i = army.secondaryFixed.indexOf(m.slug);
      if (i >= 0) army.secondaryFixed.splice(i, 1);
      else if (army.secondaryFixed.length < 2) army.secondaryFixed.push(m.slug);
      saveArmies(); renderSecondaries();
    };
    box.appendChild(el);
  });
  const n = army.secondaryFixed.length;
  const note = document.createElement('div');
  note.className = 'hint';
  note.style.width = '100%';
  note.textContent = n === 2 ? 'Two Fixed missions chosen.'
                             : `Choose ${2 - n} more (only these four may be taken as Fixed).`;
  box.appendChild(note);
}

$('#army-secmode').onchange = e => {
  APP.armies[APP.slot].secondaryMode = e.target.value;
  saveArmies(); renderSecondaries();
};

function renderRoles() {
  const box = $('#role-list'); box.innerHTML = '';
  const def = currentArmyDef();
  let counts = {};
  if (def) counts = def.roles;
  else (FACTIONS[APP.faction] || []).forEach(d => { counts[d.role] = (counts[d.role] || 0) + 1; });

  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  const known = roleOrder();
  const order = known.filter(r => counts[r])
    .concat(Object.keys(counts).filter(r => !known.includes(r)).sort());

  const chip = (label, value, n) => {
    const el = document.createElement('div');
    el.className = 'faction-chip' + (APP.role === value ? ' active' : '');
    el.innerHTML = `<span class="n">${esc(label)}</span><span class="c">${n}</span>`;
    el.onclick = () => { APP.role = value; renderRoles(); renderCatalog(); };
    box.appendChild(el);
  };
  chip('All', '', total);
  order.forEach(r => chip(r, r, counts[r]));
}

function renderCatalog() {
  const q = ($('#unit-search').value || '').trim();
  const box = $('#unit-catalog'); box.innerHTML = '';
  const def = currentArmyDef();
  let rows;

  if (def) {
    // rows are [name, catalogueSlug, role, tiers] — the tiers are this army's
    // price, which is not always the catalogue's
    rows = COMP.armyUnits(def, APP.role, q).map(u =>
      ({ name: u[0], slug: u[1], role: u[2], tiers: u[3],
         pts: COMP.cheapest(u[3]), comp: true }));
  } else {
    const needle = q.toLowerCase();
    rows = (FACTIONS[APP.faction] || [])
      .filter(d => (!APP.role || d.role === APP.role) &&
                   (!needle || d.name.toLowerCase().includes(needle) ||
                               d.role.toLowerCase().includes(needle)))
      .map(d => ({ name: d.name, role: d.role, pts: d.pts, def: d,
                   models: d.models, placeholder: d.placeholder }));
  }

  $('#unit-count').textContent = rows.length ? `(${rows.length})` : '';
  if (!rows.length) {
    box.innerHTML = '<div class="roster-empty">No datasheets match.</div>';
    return;
  }

  rows.forEach(r => {
    const el = document.createElement('div');
    el.className = 'cat-item' + (r.placeholder ? ' ph' : '') + (r.pts ? '' : ' unpriced');
    el.innerHTML = `<div><div class="nm">${esc(r.name)}</div>
      <div class="rl">${esc(r.role || '')}${r.models ? ' · ' + r.models + ' model' + (r.models === 1 ? '' : 's') : ''}</div></div>
      <div class="pt">${r.pts || '—'}</div>`;
    el.onclick = () => r.comp ? inspectCompUnit(r)
                              : (APP.inspect = r.def, PICK.unit = null, renderDatasheet(r.def));
    const add = document.createElement('button');
    add.className = 'btn xs'; add.textContent = '+';
    add.title = 'Add with its default wargear';
    add.onclick = e => { e.stopPropagation(); r.comp ? addCompUnit(r) : addToRoster(r.def); };
    el.appendChild(add);
    box.appendChild(el);
  });
}
$('#unit-search').addEventListener('input', renderCatalog);

/* ---------- compendium datasheets inside the builder ---------- */
const PICK = { ref: null, unit: null, picks: new Set(), models: 0, tiers: null };

async function loadCompUnit(row) {
  const u = await COMP.unit(row.slug, row.name);
  if (!u) return null;
  PICK.ref = row; PICK.unit = u; PICK.picks = new Set();
  PICK.tiers = row.tiers || null;      // this army's price, not the catalogue's
  // default loadout — the rule for it lives in compendium.js, not here
  PICK.picks = COMP.defaultPicks(u);
  PICK.models = COMP.modelSizes(u, PICK.tiers)[0] || u.profiles.length || 1;
  return u;
}

async function inspectCompUnit(row) {
  const panel = $('#datasheet');
  panel.className = 'datasheet muted'; panel.textContent = 'loading…';
  const u = await loadCompUnit(row);
  if (!u) { panel.textContent = 'Datasheet not found.'; return; }
  APP.inspect = null;
  renderCompDatasheet();
}

/** How many copies of this datasheet the army already has — drives the MFM tier. */
function nthCopy(army, name) {
  return army.units.filter(e => {
    const d = Game.findDef(e.defId); return d && d.name === name;
  }).length + 1;
}

function renderCompDatasheet() {
  const u = PICK.unit, box = $('#datasheet');
  if (!u) return;
  cxOptionHtml.seq = 0;
  box.className = 'datasheet';
  const army = APP.armies[APP.slot];
  const nth = nthCopy(army, u.name);
  const stat = (k, v) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  const profRows = u.profiles.map(p => `
    <div class="ds-name" style="font-size:12px;margin-top:6px">${esc(p.name)}</div>
    <div class="statline">${stat('M', p.m)}${stat('T', p.t)}${stat('SV', p.sv + '+')}
      ${stat('W', p.w)}${stat('LD', (p.ld || 7) + '+')}${stat('OC', p.oc == null ? 1 : p.oc)}
      ${p.inv ? stat('INV', p.inv + '+') : ''}</div>`).join('');
  const wRows = u.weapons.map(w => `
    <tr><td class="nm">${esc(w.name)}</td><td>${w.type === 'melee' ? 'Melee' : esc(w.range || '')}</td>
    <td>${esc(w.a)}</td><td>${esc(w.skill || '')}</td><td>${esc(w.s)}</td><td>${esc(w.ap)}</td><td>${esc(w.d)}</td></tr>
    ${(w.keywords || []).length ? `<tr class="kwrow"><td colspan="7">[${w.keywords.map(esc).join('] [')}]</td></tr>` : ''}`).join('');

  const sizes = COMP.modelSizes(u, PICK.tiers);
  const sizeOpts = (sizes.length ? sizes : [PICK.models]).map(n =>
    `<option value="${n}"${n === PICK.models ? ' selected' : ''}>${n} model${n === 1 ? '' : 's'}</option>`).join('');
  const pts = COMP.pointsFor(u, PICK.models, nth, PICK.tiers);
  const tiers = ((PICK.tiers && PICK.tiers.length) ? PICK.tiers : (u.mfm || [])).map(t => {
    const r = t.range || [1, null];
    const label = r[1] == null ? (r[0] === 1 ? '' : `${r[0]}th onward — `)
                               : (r[0] === r[1] ? `#${r[0]} — ` : `#${r[0]}–${r[1]} — `);
    return label + (t.costs || []).map(c =>
      `${c.models ? c.models + ' model' + (c.models === 1 ? '' : 's') + ': ' : ''}${c.points} pts`
    ).join(' / ');
  }).join('<br>');

  box.innerHTML = `
    <div class="ds-name">${esc(u.name)}</div>
    <div class="ds-kw">${esc(u.faction || '')}${u.role ? ' · ' + esc(u.role) : ''}</div>
    ${profRows}
    <div class="ds-kw" style="margin-top:8px">${(u.keywords || []).map(esc).join(' · ')}</div>
    ${wRows ? `<table class="wep"><tr><th>Weapon</th><th>Rng</th><th>A</th><th>Sk/Ws</th><th>S</th><th>AP</th><th>D</th></tr>${wRows}</table>` : ''}
    ${(u.abilities || []).map(a => `<div class="ability"><b>${esc(a.name)}</b>${a.text ? ' — ' + esc(a.text) : ''}</div>`).join('')}
    ${(u.options || []).length ? `<h3 style="margin-top:12px">Wargear options</h3>
      <div class="cx-opts">${u.options.map(o => cxOptionHtml(o, 0, PICK.picks)).join('')}</div>` : ''}
    ${tiers ? `<div class="ability" style="margin-top:10px"><b>Points (MFM)</b> — ${tiers}</div>`
            : `<div class="nr-warn">No Munitorum points for this datasheet — it adds at 0 pts and you can set the value after adding.</div>`}
    <div class="cx-add">
      <select id="pick-size">${sizeOpts}</select>
      <span class="hint">${pts == null ? '—' : pts} pts${nth > 1 ? ` · copy #${nth}` : ''}</span>
      <div class="spacer"></div>
      <button class="btn sm primary" id="pick-add">Add to roster</button>
    </div>`;

  $$('[data-cxopt]', box).forEach(cb => cb.onchange = () => {
    if (cb.checked) PICK.picks.add(cb.dataset.cxopt); else PICK.picks.delete(cb.dataset.cxopt);
  });
  $('#pick-size').onchange = e => { PICK.models = +e.target.value; renderCompDatasheet(); };
  $('#pick-add').onclick = () => addCompUnit(PICK.ref, true);
}

/**
 * Add a compendium datasheet to the current roster. With `usePicks` the wargear
 * ticked in the datasheet panel decides the loadout; otherwise the datasheet's
 * default (mandatory) wargear is used.
 */
async function addCompUnit(row, usePicks) {
  if (!usePicks || !PICK.unit || PICK.ref !== row) await loadCompUnit(row);
  const u = PICK.unit;
  if (!u) return;
  const army = APP.armies[APP.slot];
  const nth = nthCopy(army, u.name);
  // this army's own price, which is not always the catalogue's
  const def = COMP.toDatasheet(u, { models: PICK.models, nth, picks: PICK.picks,
                                    tiers: PICK.tiers });

  const label = u.faction || (currentArmyDef() || {}).name || 'Compendium';
  FACTIONS[label] = FACTIONS[label] || [];
  const bucket = FACTIONS[label];
  const i = bucket.findIndex(d => d.id === def.id);
  if (i >= 0) bucket[i] = def; else bucket.push(def);

  army.units.push({ defId: def.id, name: nth > 1 ? `${u.name} ${nth}` : u.name });
  delete army.importedPoints;      // per-unit points are real now
  saveArmies(); saveImportedDatasheets();
  if (PICK.ref === row) renderCompDatasheet();
}

/**
 * Rosters saved before `def.src` existed carry no provenance, so nothing in
 * them could be resized. Rebuild it from the army's own catalogue rows — and
 * PROVE the rebuild by re-deriving the datasheet at its CURRENT size: if the
 * weapons come back identical, the reconstruction is faithful and resizing is
 * safe. If they do not, the entry keeps a fixed size rather than silently
 * changing its loadout, because the wargear a unit carries is reconstructed
 * from weapon names and that mapping is not guaranteed to invert.
 *
 * `src` is set to null on failure so a second pass does not retry it — that is
 * also what stops the repaint below from looping.
 */
async function backfillRosterSrc(army) {
  const adef = currentArmyDef();
  if (!adef) return false;
  const sorted = ws => (ws || []).map(w => w.n).sort();
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  let changed = false;
  for (const entry of army.units) {
    const d = Game.findDef(entry.defId);
    if (!d || !d.fromCompendium || d.src !== undefined) continue;
    d.src = null;
    const row = (adef.units || []).find(r => r[0] === d.name);
    if (!row) continue;
    let u = null;
    try { u = await COMP.unit(row[1], row[0]); } catch (e) { continue; }
    if (!u) continue;
    const picks = COMP.pickSetFor({ wargear: (d.weapons || []).map(w => ({ n: w.n })) }, u);
    const check = COMP.toDatasheet(u, { models: d.models, nth: 1, tiers: row[3], picks });
    if (!same(sorted(check.weapons), sorted(d.weapons))) continue;
    d.src = check.src;
    changed = true;
  }
  if (changed) saveImportedDatasheets();
  return changed;
}

/**
 * Change a roster unit's squad size in place.
 *
 * Model count is part of a compendium datasheet's IDENTITY: it decides the id,
 * the MFM price and — through spreadModels — `profileMix`, which is what the
 * engine builds its 05.03 allocation groups from. So this rebuilds the
 * datasheet from the catalogue rather than editing the one already there:
 * two roster entries of the same unit at the same size share one def object,
 * and editing it would silently resize both. `def.src` carries the slug, the
 * army's own price tiers and the ticked wargear so the original toDatasheet
 * call can be reproduced with a different `models`.
 */
async function resizeRosterUnit(army, entry, models) {
  const d = Game.findDef(entry.defId);
  if (!d || !d.src || !d.src.slug) return;
  const u = await COMP.unit(d.src.slug, d.src.name);
  if (!u) { alert(`Could not reload ${d.src.name} from the compendium.`); return; }
  /* This entry's own place in the copy order — the MFM tier keys on it, and it
     is NOT nthCopy(), which counts what is already there and adds one. */
  let nth = 0;
  for (const e of army.units) {
    const ed = Game.findDef(e.defId);
    if (ed && ed.name === d.name) nth++;
    if (e === entry) break;
  }
  const def = COMP.toDatasheet(u, {
    models, nth: nth || 1, tiers: d.src.tiers,
    picks: d.src.picks ? new Set(d.src.picks) : null,
  });
  const label = u.faction || (currentArmyDef() || {}).name || 'Compendium';
  FACTIONS[label] = FACTIONS[label] || [];
  const bucket = FACTIONS[label];
  const i = bucket.findIndex(x => x.id === def.id);
  if (i >= 0) bucket[i] = def; else bucket.push(def);
  entry.defId = def.id;
  delete army.importedPoints;      // per-unit points are real now
  saveArmies(); saveImportedDatasheets();
  renderBuilder();
}

function renderRoster() {
  const army = APP.armies[APP.slot];
  migrateArmy(army);
  syncLeadIndices(army);          // uid pairings -> the indices the engine reads
  const limit = +$('#builder-limit').value;
  const box = $('#roster-list'); box.innerHTML = '';
  if (!army.units.length) {
    box.innerHTML = '<div class="roster-empty">No units yet — choose a faction and detachment, ' +
      'then pick datasheets by category on the left.</div>';
  }
  army.units.forEach((entry, i) => {
    const d = Game.findDef(entry.defId); if (!d) return;
    const el = document.createElement('div');
    el.className = 'ros-item' + (d.placeholder ? ' ph' : '');
    const uid = rosterUid(entry, i);
    const worn = enhancementOn(army, uid);
    /* A datasheet sold at more than one squad size gets a picker here, not just
       in the panel you add it from. The "+" quick-add always takes the smallest
       size, so without this an Exalted Eightbound could only ever be 3 — the
       only way to 6 was to delete it and re-add through the datasheet panel. */
    const sizes = (d.src && d.src.slug && d.src.sizes) || [];
    const resizable = sizes.length > 1;
    el.innerHTML = `<span class="nm">${esc(entry.name)}</span>
      <span class="sz">${resizable ? '' : d.models + '× '}${d.role}</span>` +
      `<span class="pt">${d.pts}</span>`;
    if (resizable) {
      const ssel = document.createElement('select');
      ssel.className = 'sz-sel';
      ssel.title = 'Squad size';
      ssel.innerHTML = sizes.map(n =>
        `<option value="${n}"${n === d.models ? ' selected' : ''}>${n}×</option>`).join('');
      ssel.onclick = ev => ev.stopPropagation();
      ssel.onchange = ev => resizeRosterUnit(army, entry, +ev.target.value);
      el.querySelector('.sz').before(ssel);
    }

    /* 19.01 — which bodyguard this leader joins. Only offered when the datasheet
       names at least one target that is actually in the list; a leader with no
       eligible host in the army gets no picker rather than an empty one. */
    const hosts = leaderHostsFor(army, d);
    if (hosts.length) {
      const takenByOthers = new Set(army.units
        .filter(x => x !== entry && x.leadsUid).map(x => x.leadsUid));
      const lsel = document.createElement('select');
      lsel.className = 'lead-sel' + (entry.leadsUid ? ' on' : '');
      lsel.title = 'Bodyguard unit this leader is attached to (19.01)';
      const opts = [`<option value="">— attach to…</option>`];
      for (const h of hosts) {
        const huid = rosterUid(h.e, h.i);
        if (takenByOthers.has(huid)) continue;      // 19.01: one leader per bodyguard
        const hd = h.d;
        opts.push(`<option value="${esc(huid)}"${huid === entry.leadsUid ? ' selected' : ''}
          >${esc(h.e.name)} (${hd.models}×)</option>`);
      }
      lsel.innerHTML = opts.join('');
      lsel.onclick = ev => ev.stopPropagation();
      lsel.onchange = ev => {
        if (ev.target.value) entry.leadsUid = ev.target.value;
        else delete entry.leadsUid;
        syncLeadIndices(army);
        saveArmies();
        renderBuilder();
      };
      el.querySelector('.pt').before(lsel);
    }

    // 19.x — an enhancement is carried by one CHARACTER model, not by the army
    if (canTakeEnhancement(d)) {
      const avail = availableEnhancements(army);
      const used = new Set((army.enhancements || []).filter(e => e.unit !== uid).map(e => e.name));
      const sel = document.createElement('select');
      sel.className = 'enh-sel' + (worn ? ' on' : '');
      sel.title = 'Enhancement carried by this character';
      sel.innerHTML = '<option value="">— no enhancement —</option>' +
        avail.filter(e => !used.has(e.name) || (worn && worn.name === e.name))
             .map(e => `<option value="${esc(e.name)}"${worn && worn.name === e.name ? ' selected' : ''}>` +
                       `${esc(e.name)} (+${e.points})</option>`).join('');
      sel.disabled = !avail.length;
      if (!avail.length) sel.title = 'Take a detachment to unlock its enhancements';
      sel.onclick = ev => ev.stopPropagation();
      sel.onchange = ev => assignEnhancement(army, uid, ev.target.value);
      el.querySelector('.pt').before(sel);
      if (worn) {
        const p = document.createElement('span');
        p.className = 'enh-pt'; p.textContent = '+' + worn.points;
        el.querySelector('.pt').before(p);
      }
    }
    const ren = document.createElement('button');
    ren.className = 'btn xs'; ren.textContent = '✎'; ren.title = 'Rename';
    ren.onclick = () => {
      const n = prompt('Unit name', entry.name);
      if (n) { entry.name = n; saveArmies(); renderRoster(); }
    };
    const del = document.createElement('button');
    del.className = 'btn xs'; del.textContent = '×'; del.title = 'Remove';
    del.onclick = () => { army.units.splice(i, 1); saveArmies(); renderRoster(); };
    el.append(ren, del);
    el.onclick = e => {
      if (e.target.tagName === 'BUTTON') return;
      APP.inspect = d; PICK.unit = null; renderDatasheet(d);
    };
    box.appendChild(el);
  });

  /* Units added before `src` existed have no size picker yet. Fill the gap in
     the background and repaint once — backfillRosterSrc marks every candidate
     either way, so the guard is false on the second pass and this cannot loop. */
  if (army.units.some(e => {
        const d = Game.findDef(e.defId); return d && d.fromCompendium && d.src === undefined;
      }))
    backfillRosterSrc(army).then(ok => { if (ok) renderRoster(); });

  // enhancements assigned to a character that is no longer in the roster
  const uids = new Set(army.units.map((e, i) => e.uid));
  const orphans = (army.enhancements || []).filter(e => !e.unit || !uids.has(e.unit));
  if (orphans.length) {
    const el = document.createElement('div');
    el.className = 'ros-item enh-row';
    el.innerHTML = `<span class="nm">${orphans.length} enhancement(s) with no bearer — ` +
      `${esc(orphans.map(e => e.name).join(', '))}</span>` +
      `<span class="sz">assign to a CHARACTER</span>` +
      `<span class="pt">${orphans.reduce((s, e) => s + (e.points || 0), 0)}</span>`;
    box.appendChild(el);
  }

  const used = armyPoints(army);
  $('#pts-used').textContent = used;
  $('#pts-used').title = pointsAreImported(army)
    ? 'List total reported by New Recruit — per-unit points are not published in share links.'
    : 'Sum of the points on each datasheet.';
  $('#pts-used').classList.toggle('imported', pointsAreImported(army));
  $('#pts-limit').textContent = limit;
  const fill = $('#pts-fill');
  fill.style.width = Math.min(100, used / limit * 100) + '%';
  fill.classList.toggle('over', used > limit);
}

function renderDatasheet(d) {
  const box = $('#datasheet');
  if (!d) { box.className = 'datasheet muted'; box.textContent = 'Select a unit to view or edit its profile.'; return; }
  box.className = 'datasheet';
  const stat = (k, v) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  const wRows = d.weapons.map(w => `
    <tr><td class="nm">${esc(w.n)}</td><td>${w.type === 'M' ? 'Melee' : w.rng + '"'}</td>
    <td>${w.a}</td><td>${w.sk}+</td><td>${w.s}</td><td>${w.ap ? '-' + w.ap : '0'}</td><td>${w.d}</td></tr>
    ${(w.kw && w.kw.length) ? `<tr class="kwrow"><td colspan="7">[${w.kw.join('] [')}]</td></tr>` : ''}`).join('');

  box.innerHTML = `
    <div class="ds-name">${esc(d.name)}</div>
    <div class="ds-kw">${d.kw.join(' · ')}</div>
    <div class="statline">
      ${stat('M', d.m + '"')}${stat('T', d.t)}${stat('SV', d.sv + '+')}
      ${stat('W', d.w)}${stat('LD', d.ld + '+')}${stat('OC', d.oc)}
    </div>
    ${d.placeholder ? `<div class="nr-warn"><b>Placeholder profile.</b> This unit was imported from
       New Recruit, which does not publish datasheet characteristics. The stats below are archetype
       values for its battlefield role — edit the JSON at the bottom to enter the real ones.</div>` : ''}
    ${d.inv ? `<div class="ability"><b>Invulnerable Save</b> ${d.inv}+</div>` : ''}
    <table class="wep"><tr><th>Weapon</th><th>Rng</th><th>A</th><th>Sk</th><th>S</th><th>AP</th><th>D</th></tr>${wRows}</table>
    ${d.abilities.map(a => `<div class="ability"><b>${esc(a.n)}</b> — ${esc(a.d)}</div>`).join('')}
    <div class="ds-edit">
      <h3>Edit profile (JSON)</h3>
      <textarea id="ds-json">${esc(JSON.stringify(d, null, 1))}</textarea>
      <div class="row"><button class="btn sm" id="ds-apply">Apply Changes</button>
      <span class="hint">Points, stats and weapons are all editable.</span></div>
    </div>`;

  $('#ds-apply').onclick = () => {
    try {
      const next = JSON.parse($('#ds-json').value);
      if (next.id !== d.id) throw new Error('The "id" field must not change.');
      Object.assign(d, next);
      saveOverrides();
      if (/^(nr|cx)_/.test(String(d.id))) saveImportedDatasheets();
      renderBuilder();
    } catch (e) { alert('Could not apply: ' + e.message); }
  };
}

function saveArmies() { LS.set('wh40k.armies', APP.armies); renderRoster(); }
function saveOverrides() {
  const o = {};
  for (const f in FACTIONS) FACTIONS[f].forEach(d => o[d.id] = d);
  LS.set('wh40k.datasheets', o);
}
function loadOverrides() {
  const o = LS.get('wh40k.datasheets', null);
  if (!o) return;
  for (const f in FACTIONS) FACTIONS[f].forEach((d, i) => { if (o[d.id]) FACTIONS[f][i] = o[d.id]; });
}
loadImportedDatasheets();
APP.recordOff = LS.get('wh40k.recordOff', false);   // imported factions must exist before overrides apply
loadOverrides();

$('#builder-slot').onchange = e => { APP.slot = +e.target.value; renderBuilder(); };
$('#builder-limit').addEventListener('change', () => { if ($('#screen-builder').classList.contains('active')) renderBuilder(); });
$('#builder-limit').onchange = renderRoster;
$('#army-name').oninput = e => { APP.armies[APP.slot].name = e.target.value; LS.set('wh40k.armies', APP.armies); };
$('#btn-clear-army').onclick = () => {
  if (confirm('Remove every unit from this army?')) { APP.armies[APP.slot].units = []; saveArmies(); }
};
$('#btn-save-army').onclick = () => {
  const a = APP.armies[APP.slot];
  if (!a.units.length) return alert('Nothing to save.');
  APP.library = APP.library.filter(x => x.name !== a.name);
  APP.library.push(JSON.parse(JSON.stringify(a)));
  LS.set('wh40k.library', APP.library);
  alert(`Saved "${a.name}" (${armyPoints(a)} pts) to your army library.`);
};
$('#btn-army-to-battle').onclick = () => goto('setup');
/* ---- pre-made tournament lists ----
   Real undefeated lists from the cached corpus, built by tools/build_premade.js
   so you can get to a battle without building an army first.

   Each entry carries its own datasheets, because a unit is a defId pointing at a
   compendium-derived datasheet that only exists once something registers it.
   Registering them and calling saveImportedDatasheets() is exactly what a New
   Recruit import does -- deliberately the same path, so this cannot drift into a
   second way of getting an army into the builder that behaves subtly differently.

   data/premade.json is gitignored and needs serve.py, like the compendium. */
let PREMADE = null;   // also feeds the Battle Setup “Top lists” source

async function loadPremade() {
  if (PREMADE) return PREMADE;
  try {
    const r = await fetch('data/premade.json');
    if (!r.ok) return null;
    PREMADE = await r.json();
  } catch { return null; }
  return PREMADE;
}

/* ---- a local army pack ----
   data/chop/armies.json, the file tools/matchup.js and tools/fx_report.js read:
   engine-format datasheets ("defs") and the armies that name them, built
   outside the compendium. Until now those lists could only be played headless,
   which meant the one set of armies with its abilities read off the datasheets
   was the one set nobody could put on a table and look at.

   Each army is offered beside the tournament corpus under Battle Setup's "Top
   lists", in the same shape as a premade entry so registerPicked() treats it
   identically. Its datasheets are registered under the ARMY'S OWN faction
   label, not a shared bucket: the recorder stores FACTIONS[army.faction] with
   the transcript, and a tape that pointed at datasheets it did not carry would
   not replay.

   Gitignored with the rest of data/, and absent on a fresh clone -- then this
   resolves to nothing and the picker is as it was. */
let PACK = null;
async function loadPack() {
  if (PACK) return PACK;
  try {
    const r = await fetch('data/chop/armies.json');
    if (!r.ok) return null;
    const doc = await r.json();
    const byId = new Map((doc.defs || []).map(d => [d.id, d]));
    const lists = Object.values(doc.armies || {}).map(a => {
      const datasheets = [...new Set((a.units || []).map(e => e.defId))].map(id => byId.get(id)).filter(Boolean);
      return {
        label: a.name, record: 'pack', event: 'data/chop/armies.json',
        points: a.points || datasheets.reduce((n, d) => n + (d.pts || 0), 0),
        units: (a.units || []).length,
        models: (a.units || []).reduce((n, e) => n + ((byId.get(e.defId) || {}).models || 0), 0),
        detachments: a.detachments || [], disposition: a.disposition || '',
        factionLabel: a.faction, datasheets, army: a,
      };
    });
    PACK = { lists };
  } catch { return null; }
  return PACK;
}

function applyPremade(entry) {
  // register the datasheets under the list's own faction label
  FACTIONS[entry.factionLabel] = (FACTIONS[entry.factionLabel] || []);
  const bucket = FACTIONS[entry.factionLabel];
  for (const d of entry.datasheets) {
    const i = bucket.findIndex(x => x.id === d.id);
    if (i >= 0) bucket[i] = d; else bucket.push(d);
  }
  APP.armies[APP.slot] = JSON.parse(JSON.stringify(entry.army));
  APP.faction = entry.factionLabel;
  saveArmies();
  saveImportedDatasheets();
  renderBuilder();
  notice(`Loaded ${entry.label} — ${entry.points} pts, ${entry.units} units. `
       + `Went ${entry.record} at ${entry.event || 'a tournament'}.`);
}

$('#btn-premade').onclick = async () => {
  const pm = await loadPremade();
  if (!pm || !pm.lists || !pm.lists.length) {
    return modal('Pre-made top lists',
      `<p class="muted">No <code>data/premade.json</code> found.</p>
       <p>Generate it with:</p>
       <pre>python tools/fetch_meta_lists.py
node tools/build_premade.js</pre>
       <p class="muted">It also needs <code>serve.py</code> — a page opened straight off the
       filesystem is not allowed to <code>fetch</code> data files.</p>`,
      [{ label: 'Close' }]);
  }
  const rows = pm.lists.map((l, i) => `
    <label class="premade-row">
      <input type="radio" name="premade" value="${i}"${i === 0 ? ' checked' : ''}>
      <span>
        <b>${esc(l.label)}</b>
        <span class="muted"> — ${l.points} pts · ${l.units} units · ${l.models} models</span><br>
        <span class="muted">${esc(l.record)} at ${esc(l.event || 'a tournament')} ·
          ${esc((l.detachments || []).join(' + ') || 'no detachment')}
          ${l.disposition ? ' · ' + esc(l.disposition) : ''}</span>
      </span>
    </label>`).join('');
  modal('Pre-made top lists',
    `<p class="muted">Undefeated tournament lists, built from the cached corpus.
      Loads into army slot <b>${APP.slot === 0 ? 'A' : 'B'}</b>, replacing what is there.</p>
     <div class="premade-list">${rows}</div>`,
    [{ label: 'Load', primary: true, fn: () => {
        const sel = document.querySelector('input[name=premade]:checked');
        if (!sel) return false;
        applyPremade(pm.lists[+sel.value]);
      } }, { label: 'Cancel' }]);
};

$('#btn-export-army').onclick = () => {
  const json = JSON.stringify(APP.armies[APP.slot], null, 2);
  modal('Export Army', `<p class="muted">Copy this JSON to share or back up.</p><textarea id="exp">${esc(json)}</textarea>`,
    [{ label: 'Copy', primary: true, fn: () => { $('#exp').select(); document.execCommand('copy'); } }, { label: 'Close' }]);
};
$('#btn-import-army').onclick = () => {
  modal('Import Army', '<p class="muted">Paste army JSON below.</p><textarea id="imp"></textarea>',
    [{ label: 'Import', primary: true, fn: () => {
      try {
        const a = JSON.parse($('#imp').value);
        if (!a.units) throw new Error('missing "units"');
        APP.armies[APP.slot] = a; saveArmies(); renderBuilder();
      } catch (e) { alert('Bad JSON: ' + e.message); return false; }
    }}, { label: 'Cancel' }]);
};

/* ====================== MUNITORUM FIELD MANUAL ====================== */
async function initMFM() {
  // Base sizes load alongside the manual: both are reference tables the
  // builder needs before it prices or draws anything, and neither blocks the
  // other. A missing base table is not fatal -- BASES falls back to the
  // heuristic and flags what it estimated.
  await Promise.all([MFM.load(), BASES.load()]);
  renderMfmBadge();
}

function renderMfmBadge() {
  const el = $('#mfm-badge');
  if (!el) return;
  if (MFM.state === 'ok') {
    el.className = 'mfm-badge ok';
    el.innerHTML = `MFM v${esc(MFM.version)} · ${esc(MFM.lastUpdated)} ` +
      `<button class="btn xs" id="mfm-refresh" title="Check for a newer Munitorum Field Manual">⟳</button>`;
    el.title = `${MFM.unitCount} units across ${MFM.factions.length} factions`;
    $('#mfm-refresh').onclick = mfmUpdate;
  } else if (MFM.state === 'blocked') {
    el.className = 'mfm-badge off';
    el.textContent = 'MFM points: run serve.py';
    el.title = 'Opened from the filesystem, so data/mfm.json cannot be read. Run python serve.py.';
  } else {
    el.className = 'mfm-badge off';
    el.innerHTML = `MFM points: none <button class="btn xs" id="mfm-refresh">fetch</button>`;
    el.title = 'Run: python tools/update_mfm.py';
    $('#mfm-refresh').onclick = mfmUpdate;
  }
}

async function mfmUpdate() {
  const el = $('#mfm-badge');
  const before = MFM.version;
  el.className = 'mfm-badge busy';
  el.textContent = 'Updating points…';
  try {
    const res = await MFM.update();
    renderMfmBadge();
    modal('Munitorum Field Manual', `
      <p>${MFM.state === 'ok'
        ? `Now on <b>v${esc(MFM.version)}</b> (${esc(MFM.lastUpdated)}) — ${MFM.unitCount} units across
           ${MFM.factions.length} factions.${before && before !== MFM.version
             ? ` <b>Updated from v${esc(before)}.</b>` : ' No version change.'}`
        : 'The update ran but the data still could not be read.'}</p>
      <pre class="mfm-log">${esc((res.output || '').slice(-2500))}</pre>`);
  } catch (e) {
    renderMfmBadge();
    modal('Munitorum Field Manual', `
      <p class="muted">Could not run the updater: ${esc(e.message)}</p>
      <p>The in-app updater needs the bundled server. Either run</p>
      <pre class="mfm-log">python serve.py</pre>
      <p>and reload from <code>http://127.0.0.1:8731/</code>, or fetch the data directly with</p>
      <pre class="mfm-log">python tools/update_mfm.py</pre>`);
  }
}

/* Compare an army's points against the manual and report drift. */
function mfmReport(army, factionName) {
  if (MFM.state !== 'ok') return '';
  const r = MFM.reconcile(army, factionName, { apply: false });
  if (r.error) return `<div class="muted" style="margin-top:8px">Points check: ${esc(r.error)}.</div>`;
  const bits = [];
  if (r.updated.length) bits.push(`<div class="mfm-ok"><b>${r.updated.length}</b> unit(s) had no points and were
    filled in from MFM v${esc(MFM.version)}.</div>`);
  if (r.changed.length) bits.push(`<div class="nr-warn"><b>${r.changed.length} unit(s) cost a different amount in
    MFM v${esc(MFM.version)} (${esc(MFM.lastUpdated)})</b> than in this list — the list may predate the latest
    points update.<table class="nr-table"><tr><th>Unit</th><th>List</th><th>MFM</th></tr>${
    r.changed.map(c => `<tr><td>${esc(c.name)}</td><td>${c.from}</td><td>${c.to}</td></tr>`).join('')}</table>
    <button class="btn sm" id="mfm-apply">Apply MFM points</button></div>`);
  if (!r.updated.length && !r.changed.length && r.checked)
    bits.push(`<div class="mfm-ok">All ${r.checked - r.unmatched.length} matched unit(s) agree with
      MFM v${esc(MFM.version)}.</div>`);
  if (r.unmatched.length) bits.push(`<div class="muted" style="margin-top:6px">Not found in the manual:
    ${r.unmatched.map(esc).join(', ')}.</div>`);
  return bits.join('');
}

function wireMfmApply(army, factionName) {
  const b = $('#mfm-apply');
  if (!b) return;
  b.onclick = () => {
    const r = MFM.reconcile(army, factionName, { apply: true });
    saveOverrides(); saveImportedDatasheets(); renderBuilder();
    b.outerHTML = `<span class="mfm-ok">Applied MFM points to ${r.changed.length} unit(s).</span>`;
  };
}

/* ====================== NEW RECRUIT LIST IMPORT ====================== */
$('#btn-import-nr').onclick = () => {
  modal('Import from New Recruit', `
    <p class="muted" style="margin-top:0">Paste a share link such as
      <code>newrecruit.eu/app/list/56SA7</code>, or paste the list's JSON or text export.</p>

    <div class="nr-row">
      <input id="nr-url" type="text" placeholder="https://www.newrecruit.eu/app/list/…  or just the code">
      <button class="btn" id="nr-fetch">Fetch</button>
    </div>
    <div id="nr-status" class="nr-status"></div>

    <div class="nr-sep"><span>or paste the list</span></div>
    <textarea id="nr-paste" placeholder="Paste a New Recruit JSON export, a plain-text export, or a full tournament roster copied from Listhammer or the GW app…"></textarea>

    <div id="nr-result" class="nr-result"></div>`,
    [{ label: 'Import', primary: true, fn: nrImportClick },
     { label: 'Close' }]);

  NR_IMPORTED = false;
  $('#nr-fetch').onclick = nrFetch;
  $('#nr-url').addEventListener('keydown', e => { if (e.key === 'Enter') nrFetch(); });
};

/* Whether this modal has already landed an army in the builder, so the primary
   button can stop demanding a paste for a list that is already imported. */
let NR_IMPORTED = false;

/* The primary button serves whichever field the user actually filled in: the
   paste box if there is text in it, the URL field if that is what they used,
   and otherwise it simply closes a finished import. */
function nrImportClick() {
  const paste = ($('#nr-paste') || {}).value || '';
  const url = ($('#nr-url') || {}).value || '';
  if (paste.trim()) { nrImportPasted(); return false; }
  if (NR_IMPORTED) return true;                 // already imported -- close
  if (url.trim()) { nrFetch(); return false; }
  nrStatus('Paste a share link above and press Fetch, or paste a list export into the box below.', 'warn');
  return false;
}

/* Record a successful import and stop the primary button reading like an
   instruction the user has already followed. */
function nrMarkImported() {
  NR_IMPORTED = true;
  const b = $('#modal-foot .btn.primary');
  if (b) b.textContent = 'Done';
}

function nrStatus(html, cls) { const el = $('#nr-status'); if (el) { el.className = 'nr-status ' + (cls || ''); el.innerHTML = html; } }

async function nrFetch() {
  const raw = $('#nr-url').value.trim();
  if (!raw) return nrStatus('Enter a share link or code first.', 'warn');
  const code = NR.extractCode(raw);
  if (!code) return nrStatus('That does not look like a New Recruit share link or code.', 'warn');

  nrStatus('Fetching list <b>' + esc(code) + '</b>…');
  try {
    const roster = await NR.fetchList(code);
    await nrApply(roster);
  } catch (e) {
    // Expected when the app is opened as a plain file: newrecruit.eu sends no
    // CORS headers, so the browser will not hand us the response.
    nrStatus(
      `<b>The browser could not read newrecruit.eu directly.</b>
       <div class="muted" style="margin:6px 0">New Recruit's API sends no CORS header, so a page
       opened from your filesystem is not allowed to read it. Two ways round it:</div>
       <ol class="nr-help">
         <li><b>Paste the JSON.</b> <a href="${esc(e.rpcUrl || NR.RPC(code))}" target="_blank" rel="noopener">Open the list data</a>,
             select all (Ctrl+A), copy, and paste it into the box below.</li>
         <li><b>Run the bundled server</b> — <code>python serve.py</code> in the app folder, then open
             <code>http://127.0.0.1:8731/</code>. Fetching by URL works there.</li>
       </ol>`, 'warn');
  }
}

async function nrImportPasted() {
  const txt = $('#nr-paste').value.trim();
  if (!txt) return nrStatus('Paste the list JSON or text export into the box first.', 'warn');
  // A full tournament roster carries far more than the short text export -- per
  // unit points, model counts, attachments and enhancements -- and every unit can
  // be matched to a real compendium datasheet. Prefer that path when we see one.
  if (typeof ROSTER !== 'undefined' && ROSTER.looksLikeRoster(txt)) return rosterImport(txt);
  try { await nrApply(NR.parse(txt)); }
  catch (e) { nrStatus('Could not read that: ' + esc(e.message), 'warn'); }
}

/**
 * Import a full roster -- Listhammer, New Recruit's long export, or the GW app --
 * by matching every unit to a compendium datasheet, so the army arrives with real
 * characteristics and this army's Munitorum points rather than archetype guesses.
 */
async function rosterImport(txt) {
  nrStatus('Reading roster\u2026', '');
  let r;
  try { r = ROSTER.parse(txt); }
  catch (e) { return nrStatus('Could not read that roster: ' + esc(e.message), 'warn'); }
  if (!r.units.length) return nrStatus('That looks like a roster, but no units could be read.', 'warn');

  if (!COMP.armyList.length) await COMP.loadArmies();
  if (!COMP.armyList.length) {
    return nrStatus('The compendium is not built, so units cannot be matched to datasheets. '
                  + 'Run <code>python tools/build_compendium.py</code>.', 'warn');
  }

  const cxArmy = COMP.armyForFaction(r.faction, r.detachmentText);
  const label = cxArmy ? cxArmy.name : (r.faction || 'Imported');
  FACTIONS[label] = FACTIONS[label] || [];
  const bucket = FACTIONS[label];

  const built = await COMP.armyFromRoster(r, {
    army: cxArmy,
    register: d => { const i = bucket.findIndex(x => x.id === d.id);
                     if (i >= 0) bucket[i] = d; else bucket.push(d); },
    findDef: id => bucket.find(d => d.id === id)
  });
  const army = built.army, report = built.report;
  army.faction = label;
  if (r.detachmentPoints) army.dpBudget = r.detachmentPoints;

  // the roster names each enhancement's bearer; bind it to that roster entry
  army.enhancements = [];
  (r.units || []).forEach((u, i) => {
    if (!u.enhancement) return;
    const entry = army.units.find(e => e.name === u.name);
    if (!entry) return;
    const uid = rosterUid(entry, i);
    const det = (cxArmy && cxArmy.detachments.find(d =>
      d.enhancements.some(e => e.name.toLowerCase() === u.enhancement.toLowerCase()))) || null;
    const e = det && det.enhancements.find(x => x.name.toLowerCase() === u.enhancement.toLowerCase());
    army.enhancements.push({ name: u.enhancement, points: e ? e.points : 0,
                             detachment: det ? det.name : (army.detachments[0] || ''), unit: uid });
  });

  APP.armies[APP.slot] = army;
  if (cxArmy) APP.faction = label;
  saveArmies(); saveImportedDatasheets();
  renderBuilder();

  const models = r.units.reduce((s, u) => s + (u.models || 1), 0);
  const gap = report.rosterPoints ? Math.abs(report.builtPoints - report.rosterPoints) : 0;
  nrMarkImported();
  nrStatus(`Imported <b>${esc(army.name)}</b> into builder slot ${APP.slot + 1}.`, 'ok');
  /* THE THIRD COPY OF THIS GUARD, and the reason it earns a comment: all three
     import doors apply and save the army first, then write a summary into the
     import dialog's panel. That panel exists only while the dialog is open, so
     an import driven from anywhere else -- a test, a script, a future
     "import from URL on load" -- threw AFTER the work was committed and the
     caller saw an exception for an import that had actually succeeded. Fixed in
     nrApplyCompendium, then nrApply, and found here only once a headless
     harness drove this door. Any new import path wants the same shape. */
  const panel = $('#nr-result');
  if (!panel) return;
  panel.innerHTML = `
    <div class="nr-summary">
      <div><b>${esc(army.name)}</b> \u2014 ${esc(army.faction)}</div>
      <div class="muted">${army.units.length} units \u00b7 ${models} models \u00b7 ${report.builtPoints} pts${
        army.detachments.length ? ' \u00b7 ' + esc(army.detachments.join(' + ')) : ''}${
        army.disposition ? ' \u00b7 ' + esc(army.disposition) : ''}${
        r.detachmentPoints ? ' \u00b7 ' + r.detachmentPoints + ' DP' : ''}</div>
    </div>
    <div class="mfm-ok"><b>${report.matched} of ${r.units.length} units matched to a real datasheet.</b>
      Characteristics, weapons and keywords come from the compendium; points are this army's
      Munitorum values.${report.allied.length
        ? ` ${report.allied.length} borrowed from an allied army: ${report.allied.map(esc).join(', ')}.`
        : ''}</div>
    ${report.missing.length ? `<div class="nr-warn"><b>${report.missing.length} unit(s) could not be
      matched</b> and were left out: ${report.missing.map(esc).join(', ')}. Add them from the Compendium,
      or check whether they are Legends entries, which it excludes.</div>` : ''}
    ${gap > 60 ? `<div class="nr-warn">The roster totals ${report.rosterPoints} pts but the built army
      comes to ${report.builtPoints}. That usually means a unit was dropped or a model count was read
      wrong \u2014 worth checking before you play it.</div>` : ''}
    <table class="nr-table">
      <tr><th>Unit</th><th>Matched datasheet</th><th>Models</th><th>Pts</th></tr>
      ${report.units.map(u => `<tr><td>${esc(u.name)}</td>
        <td>${esc(u.matched)}${u.allied ? ' <i>(allied)</i>' : ''}</td>
        <td>${u.models}</td><td>${u.pts}</td></tr>`).join('')}
    </table>`;
}

/* ---------------------------------------------------------------------
   PRICING A SHARE-LINK IMPORT
   A New Recruit share link carries the roster structure and the NAME of every
   wargear option and enhancement, but prices nothing except the army total --
   the costs live in the GW catalogue New Recruit renders client-side. Unit
   base costs come back from the datasheet match, so what stays missing is
   exactly the paid extras, and the import quietly came up short by their sum.
   The compendium knows both, so look them up here.
   --------------------------------------------------------------------- */
const nrKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every points-costing option on a datasheet, keyed by normalised name. */
async function nrPricedOptions(cx, name) {
  const out = new Map();
  const row = (cx.units || []).find(r => nrKey(r[0]) === nrKey(name));
  if (!row) return out;
  let doc = null;
  try { doc = await COMP.unit(row[1], row[0]); } catch { return out; }
  if (!doc) return out;
  (function walk(o) {
    if (o.name && o.costs && o.costs.pts) out.set(nrKey(o.name), { name: o.name, pts: o.costs.pts });
    (o.options || []).forEach(walk);
  })({ options: doc.options || [] });
  return out;
}

async function nrPriceExtras(roster, army) {
  const out = { enhancements: [], wargear: [], ambiguous: [] };
  if (!COMP.armyList.length) await COMP.loadArmies();
  const cx = COMP.armyForFaction(roster.faction, roster.detachment);
  if (!cx) { out.noArmy = roster.faction || 'this list'; return out; }

  /* The roster's enhancement dropdown is driven by the detachments the army has
     taken, so an import must record them or the bearer cannot even be offered
     one -- which is why an imported enhancement previously vanished outright. */
  army.armySlug = cx.slug;
  const det = roster.detachment && cx.detachments.find(d =>
    d.name.toLowerCase() === String(roster.detachment).toLowerCase());
  if (det) army.detachments = [det.name];

  const enh = new Map();
  (det ? [det] : cx.detachments).forEach(d => (d.enhancements || []).forEach(e => {
    if (!enh.has(nrKey(e.name))) enh.set(nrKey(e.name), { ...e, detachment: d.name });
  }));

  army.enhancements = army.enhancements || [];
  const extra = [];                     // paid wargear points, per roster entry

  for (let i = 0; i < roster.units.length; i++) {
    const u = roster.units[i], entry = army.units[i];
    if (!entry) { extra.push(0); continue; }
    const gear = u.wargear || [];

    // an enhancement is carried by one model and priced apart from the
    // datasheet, so it belongs on the army, not in the unit's cost
    const worn = gear.map(w => enh.get(nrKey(w))).find(Boolean);
    if (worn) {
      const uid = rosterUid(entry, i);
      if (!army.enhancements.some(e => e.unit === uid)) {
        army.enhancements.push({ name: worn.name, points: worn.points,
                                 detachment: worn.detachment, unit: uid });
        out.enhancements.push(`${worn.name} +${worn.points} on ${entry.name}`);
      }
    }

    const priced = await nrPricedOptions(cx, u.name);
    let pts = 0;
    for (const w of gear) {
      if (worn && nrKey(w) === nrKey(worn.name)) continue;
      const hit = priced.get(nrKey(w));
      if (hit) { pts += hit.pts; out.wargear.push(`${hit.name} +${hit.pts} on ${entry.name}`); }
    }
    extra.push(pts);
  }

  /* One datasheet can back several roster entries and points live on the
     datasheet, so a paid option can only be applied when every entry sharing
     it took the same loadout. Report the rest rather than price the wrong unit. */
  const byDef = new Map();
  army.units.forEach((e, i) => {
    if (!byDef.has(e.defId)) byDef.set(e.defId, []);
    byDef.get(e.defId).push(i);
  });
  for (const [defId, idxs] of byDef) {
    const def = Game.findDef(defId);
    if (!def) continue;
    const vals = [...new Set(idxs.map(i => extra[i] || 0))];
    if (vals.length === 1) { if (vals[0]) def.pts += vals[0]; continue; }
    const base = Math.min(...vals);
    if (base) def.pts += base;
    out.ambiguous.push(`${def.name} — ${idxs.length} entries with different paid wargear`);
  }
  return out;
}

/** What the compendium managed to price, and whatever is still unaccounted for. */
function nrExtrasReport(x, army, roster) {
  if (x.noArmy) return `<div class="nr-warn">No compendium army matches
    <b>${esc(x.noArmy)}</b>, so enhancements and paid wargear could not be priced.</div>`;
  const bits = [];
  if (x.enhancements.length) bits.push(`<div class="mfm-ok"><b>Enhancements:</b>
    ${x.enhancements.map(esc).join(', ')}.</div>`);
  if (x.wargear.length) bits.push(`<div class="mfm-ok"><b>Paid wargear:</b>
    ${x.wargear.map(esc).join(', ')}.</div>`);
  if (x.ambiguous.length) bits.push(`<div class="nr-warn">Priced at the cheapest
    loadout: ${x.ambiguous.map(esc).join('; ')}. A share link gives one wargear
    list per datasheet, not per entry.</div>`);
  const built = armyPoints(army), want = roster.points || 0;
  if (want && built !== want) bits.push(`<div class="nr-warn">This list totals
    <b>${want}</b> in New Recruit but <b>${built}</b> here (${Math.abs(want - built)}
    ${built < want ? 'short' : 'over'}). A share link carries no per-unit costs, so
    anything the compendium cannot price is missing — New Recruit's
    <b>Export &rarr; JSON</b> carries them and imports exactly.</div>`);
  return bits.join('');
}

/* THE COMPENDIUM FIRST, and this is the whole point of the function.
   ---------------------------------------------------------------------
   NR.toArmy() resolves a unit name through NR.matchDef(), which walks FACTIONS
   -- the BUILT-IN sample datasheets in data.js, the ones whose own header says
   "NOTHING here is official". It never consults the compendium. So an army the
   sample data does not happen to contain (i.e. almost any real army) missed on
   every unit and fell through to makeDef(), the archetype placeholder builder:
   eight World Eaters units all arriving as m6 t4 sv3 ld6 with a "Ranged weapon
   (placeholder)" bolted onto melee-only Eightbound.

   rosterImport() -- the OTHER import door, for pasted text rosters -- has always
   done this correctly via COMP.armyFromRoster. The share-link door simply never
   got the same treatment, so the entire data spine (1,524 datasheets, per-army
   points, core abilities) was bypassed by whichever door the user happened to
   pick. There is no reason for the two doors to disagree.

   Falls back to the placeholder path only when the compendium genuinely cannot
   help: not built yet, or no confident match for the faction. */
async function nrCompendiumArmy(roster) {
  try {
    if (!COMP.armyList.length) await COMP.loadArmies();
    if (!COMP.armyList.length) return null;
  } catch (e) { return null; }

  const cxArmy = COMP.armyForFaction(roster.faction, roster.detachment);
  if (!cxArmy) return null;

  const label = cxArmy.name;
  FACTIONS[label] = FACTIONS[label] || [];
  const bucket = FACTIONS[label];

  /* 19.01 WHO LEADS WHOM, translated between the two dialects.
     armyFromRoster already passes the list's own pairing through to the engine --
     but it reads it as `u.group` {leader, members}, which is what ROSTER.parse
     builds from "Attached as: Leader". A share link states the same fact a
     different way: NR.parseShareJson turns the payload's `associations` into
     `u.leads`, a list of roster IDs. Same information, different shape, and
     nothing translated between them -- so a share-link import reached the engine
     with zero pairings and Game.attachLeaders() fell back to guessing from the
     Leader ability's PROSE. That guess cannot tell Khârn's Berzerkers from Lord
     Invocatus's when a list fields two identical squads, and those two leaders
     grant different things.

     Building the `group` here rather than teaching armyFromRoster a second
     dialect keeps one implementation of the rule. */
  const byRosterId = new Map(roster.units.filter(u => u.rosterId).map(u => [u.rosterId, u]));
  for (const u of roster.units) {
    const members = (u.leads || []).map(id => byRosterId.get(id)).filter(Boolean);
    if (!members.length) continue;
    const group = { leader: u, members };
    u.group = group;
    members.forEach(m => { m.group = group; });
  }

  /* armyFromRoster reads a text-roster shape; a share link parses to a slightly
     different one. Only the field names differ, so adapt rather than duplicate. */
  const shim = {
    title: roster.name,
    faction: roster.faction,
    detachments: roster.detachment ? [roster.detachment] : [],
    disposition: '',
    units: roster.units
  };

  let built;
  try {
    built = await COMP.armyFromRoster(shim, {
      army: cxArmy,
      register: d => { const i = bucket.findIndex(x => x.id === d.id);
                       if (i >= 0) bucket[i] = d; else bucket.push(d); },
      findDef: id => bucket.find(d => d.id === id)
    });
  } catch (e) { return null; }

  /* A partial match is worse than an honest fallback: a list half in real stats
     and half in placeholders reads as if it were all real. Demand a clear
     majority before taking it. */
  if (!built.report.matched || built.report.matched * 2 < roster.units.length) return null;

  built.army.faction = label;
  return { built, label };
}

/* The share-link import, once the compendium has answered. Points come from the
   datasheets rather than from mfmReport/nrPriceExtras, which exist to patch up
   what the placeholder path could not price. */
function nrApplyCompendium(roster, viaComp) {
  const { built, label } = viaComp;
  const army = built.army, report = built.report;
  if (roster.points) army.importedPoints = roster.points;

  APP.armies[APP.slot] = army;
  APP.faction = label;
  saveArmies(); saveImportedDatasheets(); renderBuilder();

  const models = roster.units.reduce((s, u) => s + (u.models || 1), 0);
  nrMarkImported();
  nrStatus(`Imported <b>${esc(army.name)}</b> into builder slot ${APP.slot + 1}.`, 'ok');
  const miss = report.missing || [];
  /* The army is already applied and saved by this point; the summary panel only
     exists while the import dialog is open, so a missing one must not throw and
     roll the caller back. */
  const panel = $('#nr-result');
  if (!panel) return;
  panel.innerHTML = `
    <div class="nr-summary">
      <div><b>${esc(army.name)}</b> — ${esc(army.faction)}</div>
      <div class="muted">${army.units.length} units · ${models} models${
        army.detachments.length ? ' · ' + esc(army.detachments.join(' + ')) : ''}</div>
    </div>
    <div class="mfm-ok"><b>Matched to the compendium.</b> ${report.matched} of
      ${roster.units.length} units built from real datasheets — characteristics,
      weapon profiles, core abilities and this army's Munitorum points, not archetype
      guesses.${report.allied && report.allied.length
        ? ` Allied in: ${report.allied.map(esc).join(', ')}.` : ''}
      ${report.pairings ? `<br><b>${report.pairings}</b> leader attachment${
        report.pairings === 1 ? '' : 's'} taken from the list itself (19.01), not guessed
        from ability text.` : ''}</div>
    ${miss.length ? `<div class="nr-warn"><b>${miss.length} not matched:</b>
      ${miss.map(esc).join(', ')}. These are missing from the army rather than
      guessed at.</div>` : ''}
    <table class="nr-table">
      <tr><th>Unit</th><th>Datasheet</th><th>Models</th><th>Pts</th></tr>
      ${report.units.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.matched)}</td>
        <td>${u.models}</td><td>${u.pts == null ? '—' : u.pts}</td></tr>`).join('')}
    </table>`;
}

async function nrApply(roster) {
  const viaComp = await nrCompendiumArmy(roster);
  if (viaComp) return nrApplyCompendium(roster, viaComp);
  const res = NR.toArmy(roster);
  res.army.importedPoints = roster.points || 0;
  APP.armies[APP.slot] = res.army;
  APP.faction = res.factionLabel || APP.faction;
  /* mfmReport prices any datasheet the import left at 0, so it has to run
     BEFORE the extras are added: otherwise a paid wargear option ends up as the
     unit's only cost and the manual, seeing a non-zero price, leaves it alone. */
  const mfm = mfmReport(res.army, roster.faction);
  const extras = await nrPriceExtras(roster, res.army);
  saveArmies();
  saveImportedDatasheets();
  renderBuilder();

  const models = roster.units.reduce((s, u) => s + u.models, 0);
  const ph = res.created.length;
  nrMarkImported();
  nrStatus(`Imported <b>${esc(roster.name)}</b> into builder slot ${APP.slot + 1}.`, 'ok');
  /* Same guard as the compendium path. The army is applied and saved above, so
     a summary panel that is not on screen must not throw and undo the caller --
     tests/uirun.js reintroduced the placeholder path and hit exactly that. */
  const phPanel = $('#nr-result');
  if (!phPanel) return;
  phPanel.innerHTML = `
    <div class="nr-summary">
      <div><b>${esc(roster.name)}</b> — ${esc(roster.faction || 'unknown faction')}</div>
      <div class="muted">${roster.units.length} units · ${models} models${
        roster.points ? ' · ' + roster.points + ' pts' : ''}${
        roster.detachment ? ' · ' + esc(roster.detachment) : ''}${
        roster.battleSize ? ' · ' + esc(roster.battleSize) : ''}</div>
    </div>
    ${roster.hasFullStats
      ? `<div class="mfm-ok"><b>Full datasheets imported.</b> This export carries real characteristics,
         weapon profiles and per-unit points — ${ph} unit${ph === 1 ? '' : 's'} built with no guesswork.</div>`
      : ph ? `<div class="nr-warn"><b>${ph} datasheet${ph === 1 ? '' : 's'} created as placeholders.</b>
      New Recruit share links carry the roster structure — unit names, roles, model counts and
      wargear — but <b>not</b> datasheet characteristics${roster.hasPerUnitPoints ? '' : ' or per-unit points'},
      which live in the Games Workshop catalogue. Those units got archetype stats by role.
      Open each one in the builder and edit the JSON to enter real values.
      <div style="margin-top:6px">Tip: New Recruit's <b>Export &rarr; JSON</b> includes full stats — paste that instead.</div>
      </div>` : ''}
    ${mfm}
    ${nrExtrasReport(extras, res.army, roster)}
    ${res.matched.length ? `<div class="muted" style="margin-top:8px">Matched to existing datasheets: ${
      res.matched.map(m => esc(m.from)).join(', ')}.</div>` : ''}
    <table class="nr-table">
      <tr><th>Unit</th><th>Role</th><th>Models</th><th>Pts</th></tr>
      ${roster.units.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.nrRole || u.role)}</td>
        <td>${u.models}</td><td>${u.points == null ? '—' : u.points}</td></tr>`).join('')}
    </table>`;
  wireMfmApply(res.army, roster.faction);
}

/* ============================ BATTLE SETUP ============================ */
function renderSetup() {
  const s = APP.setup;
  $('#setup-size').value = s.size;
  $('#setup-rounds').value = s.rounds;

  [0, 1].forEach(p => {
    const sel = $('#army-select-' + p);
    sel.innerHTML = '';
    /* Two sources, chosen per player. "Mine" is the builder slot plus the saved
       library; "Top lists" is the cached tournament corpus built by
       tools/build_premade.js. They are kept apart because they answer different
       questions -- "how does the list I am working on play" versus "how does it
       play against what actually wins" -- and mixing them into one long
       dropdown made the second impossible to find. */
    const src = s['src' + p] || 'mine';
    let opts;
    if (src === 'top') {
      const lists = ((PREMADE && PREMADE.lists) || []).concat((PACK && PACK.lists) || []);
      opts = lists.map((l, i) => ({
        key: 'top' + i,
        label: `${l.record}  ${l.label} — ${l.points} pts`,
        army: l.army, premade: l,
      }));
      if (!opts.length) {
        opts = [{ key: 'none', label: 'no top lists built — see below', army: APP.armies[p] }];
      }
    } else {
      opts = [{ key: 'cur' + p, label: `${APP.armies[p].name} (builder slot ${p + 1})`, army: APP.armies[p] }]
        .concat(APP.library.map((a, i) => ({ key: 'lib' + i, label: `${a.name} — ${armyPoints(a)} pts`, army: a })));
    }
    opts.forEach(o => {
      const op = document.createElement('option');
      op.value = o.key; op.textContent = o.label; sel.appendChild(op);
    });
    sel._opts = opts;
    const want = s['army' + p];
    sel.value = (want && opts.some(o => o.key === want)) ? want : opts[0].key;
    s['army' + p] = sel.value;
    sel.onchange = () => {
      s['army' + p] = sel.value; LS.set('wh40k.setup', s);
      registerPicked(p);
      updateMeta(p); renderDispositions(); renderSetup();
    };
    // the toggle
    const box = $('#army-src-' + p);
    if (box) box.querySelectorAll('[data-src]').forEach(b => {
      b.classList.toggle('primary', b.dataset.src === src);
      b.onclick = () => {
        s['src' + p] = b.dataset.src;
        delete s['army' + p];
        LS.set('wh40k.setup', s);
        renderSetup();
      };
    });
    registerPicked(p);
    updateMeta(p);
  });

  const fill = (elId, list, key, extra) => {
    const box = $(elId); box.innerHTML = '';
    list.forEach(item => {
      const el = document.createElement('div');
      el.className = 'pick' + (s[key] === item.id ? ' active' : '');
      el.innerHTML = `<div class="nm">${esc(item.name)}</div><div class="de">${esc(item.desc)}</div>`;
      el.onclick = () => { s[key] = item.id; LS.set('wh40k.setup', s); renderSetup(); };
      box.appendChild(el);
    });
  };
  renderDispositions();
  // The published layout cards arrive asynchronously and append themselves to
  // TERRAIN_LAYOUTS; re-render once they land. Over file:// the fetch fails and
  // the list stays as the eight built-in layouts.
  if (!LAYOUTS.data) { LAYOUTS.load().then(d => { if (d) renderSetup(); }); }
  renderDerivedMission();

  /* THE BATTLEFIELD IS ONE CHOICE, NOT TWO.
     In 11th edition the terrain layout and the deployment map ship together on
     the same card, so offering them as independent pickers let you build
     combinations that do not exist -- and a published layout's own zones
     override whatever deployment map was picked anyway, so half the choice was
     being silently discarded. They are fused here into three battlefields.
     The mission is not offered at all: the two armies' Force Dispositions
     already determine what each player scores. */
  const d0 = (pickedArmy(0) || {}).disposition || '';
  const d1 = (pickedArmy(1) || {}).disposition || '';
  const fields = battlefieldsFor(d0, d1);
  if (!fields.some(f => f.id === s.battlefieldId)) {
    s.battlefieldId = fields[0] && fields[0].id;
    LS.set('wh40k.setup', s);
  }
  const chosen = fields.find(f => f.id === s.battlefieldId) || fields[0];
  if (chosen) { s.layoutId = chosen.layoutId; s.deployId = chosen.deployId; }

  const fbox = $('#layout-list'); fbox.innerHTML = '';
  fields.forEach(f => {
    const el = document.createElement('div');
    el.className = 'pick' + (s.battlefieldId === f.id ? ' active' : '');
    el.innerHTML = '<div class="nm">' + esc(f.name) +
      (f.published ? ' <b class="src">card</b>' : '') + '</div>' +
      '<div class="de">' + esc(f.desc) + '</div>';
    el.onclick = () => { s.battlefieldId = f.id; LS.set('wh40k.setup', s); renderSetup(); };
    fbox.appendChild(el);
  });

  const note = $('#layout-note');
  if (note) {
    const nCards = fields.filter(f => f.published).length;
    note.innerHTML = nCards
      ? '<b>' + esc(d0) + '</b> vs <b>' + esc(d1) + '</b> — ' + nCards +
        ' of these come from the published cards, which bring their own deployment zones and six typed objectives.'
      : (d0 && d1)
        ? 'No published card is transcribed for <b>' + esc(d0) + '</b> vs <b>' + esc(d1) +
          '</b> yet, so these three pair a built-in terrain layout with a deployment map. Both are inventions, not sourced.'
        : 'Both armies need a Force Disposition — take a detachment in the builder — before the battlefields for your pairing can be offered.';
  }
  drawPreview($('#setup-preview'), s.layoutId, s.deployId, s.size);
}

/**
 * Three battlefields for a disposition pairing, each fusing terrain with
 * deployment.
 *
 * Published cards are used where the pairing has them, because they carry their
 * own zones and objectives. Where it does not -- 19 of the 20 downloaded cards
 * are still untranscribed and 25 of the 45 were never published at all -- three
 * deterministic pairings of a built-in layout and a deployment map stand in.
 * Deterministic so the same matchup always offers the same three and a battle
 * can be described by which it used; labelled as invented so nobody mistakes
 * them for the real thing.
 */
function battlefieldsFor(d0, d1) {
  const out = [];
  const cards = (d0 && d1 && typeof LAYOUTS !== 'undefined') ? LAYOUTS.forPair(d0, d1) : [];
  for (const c of cards) {
    const dep = DEPLOYMENTS.find(x => x.name === c.deployment) || DEPLOYMENTS[0];
    out.push({ id: 'card:' + c.id, name: c.name, desc: c.desc,
               layoutId: c.id, deployId: dep.id, published: true });
  }
  if (out.length >= 3) return out.slice(0, 3);

  // a stable hash of the pairing, so the stand-ins do not shuffle between renders
  let h = 0; const key = [d0, d1].sort().join('|');
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  const invented = TERRAIN_LAYOUTS.filter(l => !l.published);
  for (let k = out.length; k < 3 && invented.length; k++) {
    const L = invented[(h + k * 3) % invented.length];
    const D = DEPLOYMENTS[(h + k * 2) % DEPLOYMENTS.length];
    out.push({ id: 'mix:' + L.id + ':' + D.id,
               name: L.name + ' \u00b7 ' + D.name,
               desc: L.desc + ' Deployment: ' + D.desc,
               layoutId: L.id, deployId: D.id, published: false });
  }
  return out;
}

/**
 * The mission is derived from the two dispositions, so it is shown, not picked
 * — and shown as the actual card, because the card is where the scoring
 * conditions are written. A name alone ("Secure Asset") tells you nothing about
 * how you score it, which is the question the setup screen exists to answer.
 *
 * The reverse of eleven of the 25 cards carries an Objective Action; where one
 * exists it is offered behind a toggle rather than shown at once, since it only
 * matters once you are playing that mission.
 */
function renderDerivedMission() {
  const box = $('#mission-derived'); if (!box) return;
  const a = [pickedArmy(0), pickedArmy(1)];
  const d = a.map(x => (x && x.disposition) || '');
  const sec = $('#mission-sec');

  if (!d[0] || !d[1]) {
    /* Say WHICH side is missing one, and distinguish "no detachment" from "a
       detachment that carries no disposition in the data". Telling someone to
       pick a detachment they already have is worse than saying nothing. */
    const why = [0, 1].filter(k => !d[k]).map(k => {
      const dets = (a[k] && a[k].detachments) || [];
      return dets.length
        ? 'P' + (k + 1) + '\u2019s <i>' + esc(dets[0]) + '</i> carries no Force Disposition in the data'
        : 'P' + (k + 1) + ' has no detachment';
    }).join('; ');
    box.innerHTML = '<div class="ap-sub">The mission is decided by both armies\u2019 <b>Force ' +
      'Dispositions</b>, and ' + why + '. Pick a detachment that grants one in the builder.</div>';
    if (sec) sec.textContent = '';
    return;
  }

  box.innerHTML = [0, 1].map(p => {
    const m = (typeof PRIMARY !== 'undefined' && PRIMARY.data)
      ? PRIMARY.forDispositions(d[p], d[1 - p]) : null;
    const name = (m && m.name) || primaryFor(d[p], d[1 - p]) || '\u2014';
    /* How much of the card the engine can actually score, per card. Printed
       beside the name because "you are playing Secure Asset" and "the engine
       scores 4 of its 5 conditions" are different facts and the second is the
       one that decides whether to trust the result. */
    let cov = '';
    if (m) {
      let tot = 0, ok = 0;
      m.blocks.forEach(b => b.clauses.forEach(c => { tot++; if (PRIMARY.compile(c.text)) ok++; }));
      cov = tot ? (ok === tot
        ? '<span class="cov ok">all ' + tot + ' conditions scored</span>'
        : '<span class="cov part">' + ok + ' of ' + tot + ' conditions scored</span>') : '';
    }
    const img = m && m.image
      ? '<img class="card" src="' + esc(m.image) + '" alt="' + esc(name) + ' mission card">'
      : '<div class="ap-sub">No card image for this mission.</div>';
    const back = m && m.imageBack
      ? '<details class="card-back"><summary>Objective Action (card reverse)</summary>' +
        '<img class="card" src="' + esc(m.imageBack) + '" alt="' + esc(name) +
        ' objective action"></details>'
      : '';
    return '<div class="mcard">' +
      '<div class="derived-row"><span class="who">P' + (p + 1) + '</span>' +
      '<span class="d">' + esc(d[p]) + '</span>' +
      '<span class="arrow">\u2192</span>' +
      '<span class="m">' + esc(name) + '</span>' + cov + '</div>' +
      img + back + '</div>';
  }).join('');

  const modes = a.map(x => (x && x.secondaryMode) || 'tactical');
  if (sec) sec.innerHTML = [0, 1].map(p =>
    'P' + (p + 1) + ': <b>' + (modes[p] === 'fixed' ? 'Fixed' : 'Tactical') + '</b>' +
    (modes[p] === 'fixed' && a[p] && (a[p].secondaryFixed || []).length
      ? ' \u2014 ' + a[p].secondaryFixed.map(esc).join(', ') : '')).join(' &nbsp;\u00b7&nbsp; ');
}
/**
 * The two armies' Force Dispositions and the primaries they produce.
 *
 * 11e crosses the ORDERED pair of dispositions, so each player scores a
 * different primary. The engine still runs one shared mission from the list
 * below, so this is reported rather than enforced — see docs/ENGINE_DELTA_11E.md
 * (C2) for why that is a structural gap and not a content one.
 */
function renderDispositions() {
  const box = $('#disposition-box'); if (!box) return;
  if (!PRIMARY.data) { PRIMARY.load().then(d => { if (d) renderDispositions(); }); }
  const armies = [pickedArmy(0), pickedArmy(1)];
  const d = armies.map(a => (a && a.disposition) || '');
  const rows = [0, 1].map(p => {
    const mine = d[p], theirs = d[1 - p];
    const dl = (armies[p] && armies[p].detachments) || [];
    const det = dl.join(' + ');
    if (!mine) {
      return `<div class="disp-row"><span class="who">P${p + 1}</span>
        <span class="d">no disposition — pick a detachment in the builder</span></div>`;
    }
    /* The mission column shows disposition -> primary with the card, so
       repeating it here was the same fact twice in two panels. What is left is
       the part it does not show: which detachment granted the disposition. */
    return `<div class="disp-row"><span class="who">P${p + 1}</span>
      <span class="d">${esc(mine)}${det ? ' <i>(' + esc(det) + ')</i>' : ''}</span></div>`;
  }).join('');
  const live = d[0] && d[1] && PRIMARY.data;
  const cov = live ? [0, 1].map(k => {
    const m = PRIMARY.forDispositions(d[k], d[1 - k]);
    if (!m) return null;
    let tot = 0, ok = 0;
    m.blocks.forEach(b => b.clauses.forEach(c => { tot++; if (PRIMARY.compile(c.text)) ok++; }));
    return { name: m.name, tot, ok };
  }) : [null, null];

  box.innerHTML = rows +
    (live
      ? `<div class="disp-note">Both primaries are <b>live</b> — each player scores their own,
         and the shared mission below is ignored.${
           cov.some(c => c && c.ok < c.tot)
             ? ' ' + cov.filter(c => c && c.ok < c.tot)
                 .map(c => `<i>${esc(c.name)}</i> scores ${c.ok} of its ${c.tot} conditions; the rest
                     need the mission\u2019s Objective Action, which the engine does not run yet.`).join(' ')
             : ' Every scoring condition on both cards is implemented.'}</div>`
      : `<div class="disp-note">Both armies need a Force Disposition before the per-player
         primaries can be used \u2014 pick a detachment for each in the builder. Until then the
         single shared mission below is scored instead.</div>`);
}

/**
 * A top list points at compendium-derived datasheets that only exist once
 * something registers them. Selecting one in the dropdown therefore has to do
 * what the Pre-made panel does, or its units resolve to nothing and the army
 * silently arrives empty -- the same shape of failure that cost a whole
 * ranking run in tools/rank_lists.js.
 */
function registerPicked(p) {
  const sel = $('#army-select-' + p);
  const opt = (sel._opts || []).find(o => o.key === sel.value);
  const pm = opt && opt.premade;
  if (!pm) return;
  FACTIONS[pm.factionLabel] = FACTIONS[pm.factionLabel] || [];
  const bucket = FACTIONS[pm.factionLabel];
  for (const d of pm.datasheets) {
    const i = bucket.findIndex(x => x.id === d.id);
    if (i >= 0) bucket[i] = d; else bucket.push(d);
  }
  saveImportedDatasheets();
}

function updateMeta(p) {
  const sel = $('#army-select-' + p);
  const opt = (sel._opts || []).find(o => o.key === sel.value);
  const a = opt ? opt.army : null;
  $('#army-meta-' + p).textContent = a
    ? `${a.units.length} unit${a.units.length === 1 ? '' : 's'} · ${armyPoints(a)} pts` +
      ((a.detachments && a.detachments.length) ? ` · ${a.detachments.join(' + ')}` : '')
    : '—';
}
function pickedArmy(p) {
  const sel = $('#army-select-' + p);
  const opt = (sel._opts || []).find(o => o.key === sel.value);
  return opt ? opt.army : APP.armies[p];
}
$('#setup-size').onchange = e => { APP.setup.size = +e.target.value; LS.set('wh40k.setup', APP.setup); renderSetup(); };
$('#setup-rounds').onchange = e => { APP.setup.rounds = +e.target.value; LS.set('wh40k.setup', APP.setup); };
$('#btn-random-layout').onclick = () => {
  // among the three legal for this pairing, not the whole cross product
  const d0 = (pickedArmy(0) || {}).disposition || '', d1 = (pickedArmy(1) || {}).disposition || '';
  const fields = battlefieldsFor(d0, d1);
  if (!fields.length) return;
  APP.setup.battlefieldId = fields[Math.floor(Math.random() * fields.length)].id;
  LS.set('wh40k.setup', APP.setup); renderSetup();
};

$('#btn-start-battle').onclick = async () => {
  const a0 = pickedArmy(0), a1 = pickedArmy(1);
  if (!a0.units.length || !a1.units.length) return alert('Both players need at least one unit.');

  // 11e: each player scores their OWN primary, taken from the ordered pair of
  // Force Dispositions. Both armies need one; otherwise fall back to the single
  // shared mission picked on this screen.
  await PRIMARY.load();
  await SECONDARY.load();
  const primary = [
    PRIMARY.forDispositions(a0.disposition, a1.disposition),
    PRIMARY.forDispositions(a1.disposition, a0.disposition)
  ];

  /* EVERY battle is seeded and recorded. There is no longer anything to arm.
     Asking the player to remember a toggle before starting cost two real games:
     the first was lost to a stale server, the second to the toggle itself. A
     seed costs nothing (it replaces the same draws Math.random would have made)
     and makes every battle replayable, which is worth having for bug reports as
     well as for training data. The button now only turns recording OFF. */
  const recSeed = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
  /* Resolve hand-made leader pairings one last time: the builder writes them by
     uid, the engine reads entry.leads as roster indices, and an army can be
     edited between the last render and pressing Start. */
  [a0, a1].forEach(a => { if (a && a.units) syncLeadIndices(a); });
  APP.game = new Game({
    size: APP.setup.size, rounds: APP.setup.rounds, seed: recSeed,
    missionId: APP.setup.missionId, deployId: APP.setup.deployId, layoutId: APP.setup.layoutId,
    sight: ($('#tog-sight') && $('#tog-sight').checked) ? 'models' : 'centre',     // 06.01, chosen on this screen
    slate: ($('#tog-slate') && $('#tog-slate').checked) ? 'dec2026' : null,           // the rules update the core rules are read at
    armyRules: ($('#tog-rules') && $('#tog-rules').checked) ? 'full' : false,                     // each army's own rule (js/armyrules.js)
    armies: [a0, a1],
    primary: (primary[0] && primary[1]) ? primary : [null, null],
    secondaryMode: [a0.secondaryMode || 'tactical', a1.secondaryMode || 'tactical'],
    secondaryFixed: [a0.secondaryFixed || [], a1.secondaryFixed || []]
  });
  const recBox = $('#tog-record');
  if (recBox) { APP.recordOff = !recBox.checked; LS.set('wh40k.recordOff', APP.recordOff); }
  if (APP.recordOff !== true && typeof REC !== 'undefined') {
    try {
      REC.start(APP.game, {
        // the app is hotseat — there is no AI seat here, so both are human
        drivers: ['human', 'human'],
        armies: [JSON.parse(JSON.stringify(a0)), JSON.parse(JSON.stringify(a1))],
        // the datasheets the armies point at, so a transcript replays without
        // the localStorage that happened to be present when it was made
        datasheets: [a0, a1].map(a => (FACTIONS[a.faction] || []).slice()),
      });
      APP.recSaved = false;
      notice('● Recording this battle. Every decision is written down, and it saves '
             + 'itself to data/recordings/ when the battle ends.');
    } catch (e) { notice('Could not start recording: ' + e.message); }
  }
  startBattleUI();
};

/* ============================== BATTLE ============================== */
function startBattleUI() {
  goto('battle');
  const cv = $('#board');
  APP.rend = new Renderer(cv, APP.game);
  APP.rend.onDraw = () => { if (APP.is3d && APP.v3) APP.v3.refresh(); };
  APP.rend.opts.los = $('#tog-los').checked;
  APP.rend.opts.ranges = $('#tog-ranges').checked;
  APP.rend.opts.grid = $('#tog-grid').checked;
  APP.pending = null;
  // pre-select the first unit awaiting deployment so a click just places it
  if (APP.game.phase === 'deploy') {
    const who = APP.game.nextDeployer();
    APP.rend.selected = APP.game.units.find(u => u.owner === who && !u.deployed && !u.inReserve) || null;
  }
  APP.rend.resize();
  drawAll();
  autosave();
}

function drawAll() {
  if (!APP.game) return;
  renderHUD();
  renderUnitList();
  renderActionPanel();   // sets rend.highlight — must run before draw()
  renderLog();
  APP.rend.draw();
}

/* ------------------------------- HUD ------------------------------- */
function renderHUD() {
  const g = APP.game;
  [0, 1].forEach(p => {
    $('#hud-name-' + p).textContent = g.armyNames[p];
    $('#hud-vp-' + p).textContent = g.vp[p];
    $('#hud-cp-' + p).textContent = g.cp[p] + ' CP';
    $('.score.p' + p).classList.toggle('active', g.activePlayer === p && g.phase !== 'deploy');
  });
  if (g.phase === 'deploy') {
    $('#hud-round').textContent = 'Deployment';
    const who = g.nextDeployer();
    $('#hud-phase').textContent = `${g.armyNames[who]} places a unit`;
  } else if (g.phase === 'over') {
    $('#hud-round').textContent = 'Battle Over';
    $('#hud-phase').textContent = g.vp[0] === g.vp[1] ? 'Draw'
      : `${g.armyNames[g.vp[0] > g.vp[1] ? 0 : 1]} wins`;
  } else {
    $('#hud-round').textContent = `Battle Round ${g.round} / ${g.maxRounds}`;
    /* The Fight phase is the one phase whose state is not "whose turn is it" --
       it alternates between players and runs Fights First units before the rest
       (12.04). Put that where the phase name already is, rather than in a new
       panel: the phase name is redundant here, the sequence state is not. */
    const fb = fightBanner();
    if (fb) {
      $('#hud-phase').innerHTML = `<span class="fight-step">${fb}</span>`;
    } else {
      $('#hud-phase').textContent =
        `${g.armyNames[g.activePlayer]} — ${g.phase[0].toUpperCase() + g.phase.slice(1)} phase`;
    }
  }
  $('#btn-next-phase').disabled = g.phase === 'deploy' || g.phase === 'over';

  renderRecordButton();
  const strip = $('#phase-strip'); strip.innerHTML = '';
  const list = g.phase === 'deploy' ? ['Deploy'] : Game.PHASES;
  list.forEach(ph => {
    const el = document.createElement('div');
    const key = ph.toLowerCase();
    el.className = 'ph' + (key === g.phase ? ' active' :
      (Game.PHASES.indexOf(key) < Game.PHASES.indexOf(g.phase) ? ' done' : ''));
    el.textContent = ph === 'Deploy' ? 'Deployment' : ph;
    strip.appendChild(el);
  });
}

/* ---------------------------- unit list ---------------------------- */
/* One line describing where the Fight phase actually is. The phase has three
   pieces of state -- which step, whose turn to select, how many are left -- and
   all three were previously only discoverable by clicking a unit and reading
   the refusal. It goes in the board hint, which already exists, because panel
   space is the scarce thing here. */
function fightBanner() {
  const g = APP.game;
  if (g.phase !== 'fight') return '';
  if (g.fightStepOver()) return 'Fight — all activations resolved.';
  const left = g.pendingFighters().length;
  const step = g.fightStep === 'ff' ? 'Fights First' : 'Remaining Combats';
  const who = g.armyNames[g.fightTurn];
  /* WHY IT IS NOT PING-PONGING. 12.04 alternates only while BOTH players have
     an eligible unit in the current step: "If there are no Fights First units
     that are eligible to fight... Otherwise, the other player selects their next
     unit." So a player with four Fights First units and an opponent with none
     activates all four in a row, which looks broken and is not. Saying so is
     the whole fix — the sequencing was already right. */
  const foe = 1 - g.fightTurn;
  const theirs = g.eligibleFighters(foe, g.fightStep).length;
  const why = theirs
    ? ' · alternating'
    : ` · ${esc(g.armyNames[foe])} has nothing eligible${g.fightStep === 'ff'
        ? ' with Fights First' : ''}, so ${esc(who)} keeps going (12.04)`;
  return `${step} — ${esc(who)} selects · ${left} able to fight${why}`;
}

function renderUnitList() {
  const g = APP.game, box = $('#unit-list'); box.innerHTML = '';
  const owner = g.phase === 'deploy' ? g.nextDeployer() : g.activePlayer;
  $('#side-owner').textContent = g.armyNames[owner];

  const order = [...g.units].sort((a, b) => (a.owner - b.owner) || a.name.localeCompare(b.name));
  order.forEach(u => {
    const el = document.createElement('div');
    const own = u.owner === g.activePlayer;
    const spent = g.phase === 'movement' ? own && !!u.moveMode
                : g.phase === 'shooting' ? own && u.shot
                : g.phase === 'charge'   ? own && (u.charged || u.chargeAttempted)
                : g.phase === 'fight'    ? (u.fought || !g.canFight(u)) : false;
    el.className = `u-item p${u.owner}` + (u.dead ? ' dead' : '')
      + (APP.rend.selected === u ? ' sel' : '')
      + (spent ? ' spent' : '');
    const maxW = u.def.models * u.def.w;
    const curW = u.merged ? maxW : u.dead ? 0 : (u.models - 1) * u.def.w + u.wounds;
    const pct = Math.max(0, curW / maxW * 100);
    const cls = pct > 60 ? '' : pct > 30 ? 'low' : 'crit';
    const flags = [];
    if (u.battleShocked) flags.push('<span class="flag bs">SHAKEN</span>');
    if (!u.dead && u.deployed && g.isEngaged(u)) flags.push('<span class="flag eng">ENGAGED</span>');
    // 19.01 — a leader that joined a bodyguard is not in reserve, it is part of
    // that unit. Say so, and send a click on it to the unit it is fighting in.
    if (u.merged && u.attachedTo) flags.push(`<span class="flag att">with ${esc(u.attachedTo.name)}</span>`);
    // 18 — aboard is not the same as in reserve, and the row used to say reserve
    else if (u.embarkedIn) flags.push(`<span class="flag att">aboard ${esc(u.embarkedIn.name)}</span>`);
    else if (u.inReserve) flags.push(`<span class="flag">reserve${g.canDeepStrike(u) ? ' · deep strike' : ''}</span>`);
    else if (!u.deployed) flags.push('<span class="flag">not placed</span>');
    if (u.moveMode === 'advance') flags.push('<span class="flag">advanced</span>');
    if (u.moveMode === 'fallback') flags.push('<span class="flag">fell back</span>');
    if (u.charged) flags.push('<span class="flag">charged</span>');
    /* 12.04 — the Fight phase alternates between players and runs Fights First
       units before the rest, so "can this unit swing yet?" has three answers and
       used to have none until you clicked it. Say which, on the row. */
    if (g.phase === 'fight' && !u.dead && !u.merged && u.deployed) {
      if (u.fought) flags.push('<span class="flag done">fought</span>');
      else if (g.canFightNow(u)) flags.push('<span class="flag now">CAN FIGHT</span>');
      else if (g.canFight(u)) flags.push(`<span class="flag wait">waiting${
        g.hasFightsFirst(u) ? ' · fights first' : ''}</span>`);
    }

    el.innerHTML = `<div class="u-row"><span class="nm">${esc(u.name)}</span>
      <span class="hp">${u.dead ? '—' : u.models + '×'}</span></div>
      <div class="hpbar"><i class="${cls}" style="width:${pct}%"></i></div>
      ${flags.length ? `<div class="u-flags">${flags.join('')}</div>` : ''}`;
    el.onclick = () => selectUnit(u.merged && u.attachedTo ? u.attachedTo : u);
    box.appendChild(el);
  });
}

// Non-blocking notice. Never use alert() during a battle — a modal dialog
// freezes the whole page until it is dismissed.
let noticeTimer = null;
function notice(msg) {
  const el = $('#board-hint');
  el.textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 4000);
}

function selectUnit(u) {
  if (u.dead) return;
  APP.rend.selected = u;
  APP.pending = null;
  APP.rend.highlight = [];
  APP.rend.ghost = null;
  $('#board-hint').textContent = '';
  drawAll();
}

/* --------------------------- action panel --------------------------- */
function renderActionPanel() {
  const g = APP.game, box = $('#action-panel'), u = APP.rend.selected;
  box.innerHTML = '';

  if (g.phase === 'over') {
    box.innerHTML = `<div class="ap-name">Battle Over</div>
      <div class="ap-sub">${esc(g.armyNames[0])} ${g.vp[0]} — ${g.vp[1]} ${esc(g.armyNames[1])}</div>`;
    return;
  }

  /* -- deployment -- */
  if (g.phase === 'deploy') {
    const who = g.nextDeployer();
    const pend = g.units.filter(x => x.owner === who && !x.deployed && !x.inReserve && !x.embarkedIn);
    box.innerHTML = `<div class="ap-name">Deployment</div>
      <div class="ap-sub">${esc(g.armyNames[who])} — ${pend.length} unit(s) left to place.
      Select a unit on the left, then click inside your deployment zone.</div>`;
    if (u && !u.deployed && u.owner === who)
      box.innerHTML += `<div class="ability">Placing <b>${esc(u.name)}</b>. Click your zone (${who === 0 ? 'blue' : 'red'}).`
        + (g.canInfiltrate(u)
            ? ` This unit has <b>Infiltrators</b> — it may set up anywhere more than
                ${Game.INFILTRATE_SAFE}" from the enemy zone and every enemy unit.`
            : '')
        + `</div>` + reservePanel(u) + transportPanel(u);
    const auto = document.createElement('button');
    auto.className = 'btn sm'; auto.textContent = 'Auto-deploy remaining';
    auto.onclick = autoDeploy;
    box.appendChild(auto);
    /* The deploy branch returns before the phase panels, and it used to return
       before wirePanel() too -- so every button this panel draws was inert. It
       had none until 20.01 reserves and 18.01 transports put three here, and
       both looked broken in exactly the same way: the click did nothing, no
       error, no log line, because no handler was ever attached. */
    if (u) wirePanel(u);
    return;
  }

  // secondaries + stratagems always available
  const secHtml = `<h3>Secondary Objectives — ${esc(g.armyNames[g.activePlayer])}</h3>` +
    g.secondaries[g.activePlayer].map(s =>
      `<div class="ability"><b>${esc(s.name)}</b> — ${esc(s.desc)}</div>`).join('');

  if (!u) {
    box.innerHTML = `<div class="ap-name">${g.phase[0].toUpperCase() + g.phase.slice(1)} Phase</div>
      <div class="ap-sub">Select one of your units.</div>${secHtml}${stratHtml()}`;
    wireStrats();
    return;
  }

  const head = `<div class="ap-name">${esc(u.name)}</div>
    <div class="ap-sub">${u.def.role} · ${u.models}/${u.def.models} models · W ${u.wounds}/${u.def.w}
    · M${u.def.m}" T${u.def.t} Sv${u.def.sv}+${u.def.inv ? ` / ${u.def.inv}++` : ''} OC${u.def.oc}</div>`;

  // In the Fight phase both players' engaged units may be activated.
  const fightsNow = g.phase === 'fight' && g.canFightNow(u);
  if (u.owner !== g.activePlayer && !fightsNow) {
    box.innerHTML = head +
      `<div class="ability">${g.phase === 'fight' && g.canFight(u)
        ? 'Units that charged must fight first.'
        : 'Not this unit\'s turn — inspection only.'}</div>` + weaponTable(u);
    APP.rend.highlight = [];
    return;
  }

  let body = '';
  if (g.phase === 'command')  body = commandPanel(u);
  if (g.phase === 'movement') body = movementPanel(u);
  if (g.phase === 'shooting') body = shootingPanel(u);
  if (g.phase === 'charge')   body = chargePanel(u);
  if (g.phase === 'fight')    body = fightPanel(u);

  box.innerHTML = head + body + secHtml + stratHtml();
  wirePanel(u);
  wireStrats();
}

function weaponTable(u) {
  return `<table class="wep"><tr><th>Weapon</th><th>Rng</th><th>A</th><th>Sk</th><th>S</th><th>AP</th><th>D</th></tr>` +
    u.def.weapons.map(w => `<tr><td class="nm">${esc(w.n)}</td><td>${w.type === 'M' ? 'Melee' : w.rng + '"'}</td>
      <td>${w.a}</td><td>${w.sk}+</td><td>${w.s}</td><td>${w.ap ? '-' + w.ap : '0'}</td><td>${w.d}</td></tr>` +
      ((w.kw && w.kw.length) ? `<tr class="kwrow"><td colspan="7">[${w.kw.join('] [')}]</td></tr>` : '')).join('') +
    `</table>`;
}

function stratHtml() {
  const g = APP.game;
  const cp = g.cp[g.activePlayer];
  /* Show the whole phase-legal set, but mark what is actually usable. Before
     this, every stratagem looked clickable and told you "not enough CP" only
     after you spent the click -- the affordance and the rule disagreed. */
  const avail = STRATAGEMS.filter(s => s.phase === 'any' || s.phase === g.phase);
  const other = STRATAGEMS.filter(s => !(s.phase === 'any' || s.phase === g.phase));
  const row = (s, why, tag) => `
    <div class="wep-pick strat${why ? ' off' : ''}"${why ? '' : ` data-strat="${s.id}"`}>
      <span>${esc(s.name)}</span>
      <span class="st">${s.cp} CP${why ? ' · ' + esc(why) : ''}${esc(tag || '')}</span></div>
    <div class="ap-sub" style="margin:-2px 0 6px 4px">${esc(s.desc)}</div>`;
  /* A when:'foe' stratagem is paid for by the REACTING player, so its cost has to
     be checked against that player's CP -- pricing it against the active player's
     pool is the same "affordance and rule disagree" bug this function was written
     to fix, one layer down. */
  const cpFor = s => g.cp[s.when === 'foe' ? 1 - g.activePlayer : g.activePlayer];
  let html = `<h3>Stratagems — ${cp} CP</h3>`;
  if (!avail.length) html += `<div class="ap-sub">None available this phase.</div>`;
  html += avail.map(s => {
    const have = cpFor(s);
    const tag = s.when === 'foe' ? ' · opponent\'s turn — you react' : '';
    return row(s, s.cp > have ? `need ${s.cp - have} more` : null, tag);
  }).join('');
  if (other.length)
    html += `<details class="strat-other"><summary>${other.length} for other phases</summary>`
          + other.map(s => `<div class="wep-pick strat off"><span>${esc(s.name)}</span>
              <span class="st">${s.cp} CP · ${esc(s.phase)} phase</span></div>`).join('')
          + `</details>`;
  return html;
}
function wireStrats() {
  $$('[data-strat]').forEach(el => el.onclick = () => {
    const g = APP.game;
    /* 15.01 step 1 is "select targets", and every core stratagem but one names
       a TARGET. The selected unit is that target; the engine refuses with the
       reason when it does not qualify, which is what the notice shows. */
    const sel = APP.rend && APP.rend.selected;
    const ctx = sel ? { unit: sel, target: APP.stratTarget || null } : {};
    /* WHO is spending the CP. This passed g.activePlayer unconditionally, which
       made every when:'foe' stratagem impossible to use from the seat a person
       plays -- the engine correctly refuses "only in your opponent's turn"
       (canUseStratagem, 15.01), and the UI could never present anyone else.
       Rapid Ingress, Fire Overwatch, Smokescreen, Heroic Intervention and
       Counteroffensive were all listed, clickable and unusable. In hotseat both
       seats are at the keyboard, so the reacting player is simply the other one. */
    const s = STRATAGEMS.find(x => x.id === el.dataset.strat);
    const player = s && s.when === 'foe' ? 1 - g.activePlayer : g.activePlayer;
    const err = g.useStratagem(el.dataset.strat, player, ctx);
    if (err) return notice(err);
    drawAll();
  });
}

/* ---- command ---- */
function commandPanel(u) {
  const g = APP.game;
  const shaken = g.live(g.activePlayer).filter(x => x.battleShocked);
  return `<div class="ability">Battle-shock tests were resolved automatically at the start of the turn.
    ${shaken.length ? `<b>${shaken.length}</b> unit(s) are Battle-shocked: ${shaken.map(x => esc(x.name)).join(', ')}.`
                    : 'No units are Battle-shocked.'}</div>` + weaponTable(u);
}

/* ---- movement ---- */
/* ---- 20.01 strategic reserves, and 24.09 Deep Strike ----
   The engine has had all of this since M7 and the AI has used it since the day
   it landed. The hotseat player could not: setReserve had no caller in this
   file at all, so a human army walked its Terminators up the board while the
   AI dropped its own behind the lines. That is the same "implemented but not
   reachable" trap this project has hit twice before, this time on the seat a
   person actually plays. */
function reservePanel(u) {
  const g = APP.game;
  if (g.phase !== 'deploy' || u.deployed || u.embarkedIn) return '';
  const spent = g.reservePoints(u.owner), cap = g.reserveCap();
  const deep = g.canDeepStrike(u);
  const held = g.units.filter(x => x.owner === u.owner && x.inReserve && !x.merged);
  return `<div class="ability">
    <b>Strategic Reserves (20.01)</b> — ${spent} of ${cap} pts held back${
      held.length ? `: ${held.map(x => esc(x.name)).join(', ')}` : '.'}
    <div class="ap-actions">
      <button class="btn sm${u.inReserve ? ' primary' : ''}" data-reserve="${u.inReserve ? 'off' : 'on'}">
        ${u.inReserve ? '\u2713 Held in reserve' : 'Hold in strategic reserves'}</button>
    </div>
    ${deep ? `This unit has <b>Deep Strike</b> (24.09): from reserve it may arrive anywhere more
              than ${Game.RESERVE_SAFE}" from every enemy unit, not just near a battlefield edge.`
           : `Without Deep Strike it must arrive wholly within ${Game.INGRESS_EDGE}" of a
              battlefield edge (20.04).`}
    Reserves arrive from the second battle round, and anything still held at the end of the third
    is destroyed.</div>`;
}

/* ---- 20.04 arriving ----
   The other half nobody could reach: a human had no way to bring a reserved
   unit ON either, so anything held back simply died at the end of round 3. */
function ingressPanel(u) {
  const g = APP.game;
  if (!u.inReserve) return '';
  if (!g.canIngress(u)) {
    return `<div class="ability">In <b>strategic reserves</b>. Reserves arrive from the second
      battle round onwards (20.03).</div>`;
  }
  const doom = g.round === 3 ? ' <b>This is the last chance — reserves still held at the end of '
                             + 'this round are destroyed (20.04).</b>' : '';
  return `<div class="ability">In <b>strategic reserves</b>.
    ${g.canDeepStrike(u)
      ? `<b>Deep Strike (24.09)</b> — it may arrive anywhere more than ${Game.RESERVE_SAFE}" from
         every enemy unit.`
      : `It must arrive wholly within ${Game.INGRESS_EDGE}" of a battlefield edge and more than
         ${Game.RESERVE_SAFE}" from every enemy unit (20.04).`}
    ${g.round < 3 ? ` Not inside your opponent's deployment zone before the third battle round.` : ''}
    ${doom}
    <div class="ap-actions"><button class="btn sm primary" data-ingress="1">Arrive from reserves</button></div>
    </div>`;
}

/* ---- 18.01 start the battle aboard ----
   Offered during deployment on a unit that has somewhere to ride, and on a
   transport that has someone aboard. A list that paid for a Rhino paid for it
   to carry something, and until now there was no way to say so. */
function transportPanel(u) {
  const g = APP.game;
  if (g.phase !== 'deploy') return '';
  const out = [];
  if (!u.deployed && !u.inReserve && !u.embarkedIn) {
    const rides = g.units.filter(t => t.owner === u.owner && !t.dead && !t.merged &&
                                      g.isTransport(t) && !g.canCarry(t, u));
    if (rides.length) {
      out.push(`<div class="ability"><b>Start embarked (18.01)</b> — this unit can ride in:
        <div class="ap-actions">${rides.map(t =>
          `<button class="btn sm" data-embark="${t.uid}">${esc(t.name)}
             <span class="dp">${g.capacityLeft(t)} free</span></button>`).join('')}</div></div>`);
    }
  }
  if (u.cargo && u.cargo.length) {
    out.push(`<div class="ability"><b>Carrying</b> ${u.cargo.map(c => esc(c.name)).join(', ')}
      — ${g.cargoModels(u)} of ${g.transportProfile(u).cap} models.</div>`);
  }
  return out.join('');
}

function movementPanel(u) {
  const g = APP.game;
  // 23.02 — an AIRCRAFT is only ever eligible to make an ingress move
  if (g.isAircraft(u)) return `<div class="ability">This is an <b>AIRCRAFT</b>. It is only ever
    eligible to make an ingress move (23.02), and it returns to strategic reserves at the end of
    every opposing turn.</div>`;
  /* 18.03/18.04 — an embarked unit's only move is getting out, and which of
     the three disembark modes it gets is decided by what its TRANSPORT did this
     phase, not by choice. Say which one applies and what it costs, because a
     Combat disembark takes hazard rolls and leaves the unit battle-shocked. */
  if (u.inReserve) return ingressPanel(u);
  if (u.embarkedIn) {
    const t = u.embarkedIn, mode = g.disembarkMode(u);
    const why = {
      rapid: `<b>Rapid Disembark</b> — ${t.name} made a normal move, so this unit may set up
              within ${Game.DISEMBARK_NEAR}" but cannot charge this turn.`,
      tactical: `<b>Tactical Disembark</b> — ${t.name} has not moved, so this unit may set up
                 within ${Game.DISEMBARK_NEAR}" and still make its own move afterwards.`,
      combat: `<b>Combat Disembark</b> — this unit may set up within ${Game.DISEMBARK_FAR}", but
               takes a hazard roll per model (06.03), ends battle-shocked and cannot charge.`,
    }[mode];
    return `<div class="ability">Aboard <b>${esc(t.name)}</b>.
      ${mode ? why + ' <br>Click a spot on the board to disembark.'
             : t.moveMode === 'advance' || t.moveMode === 'fallback'
               ? `<b>${esc(t.name)}</b> Advanced or Fell Back this phase, so nobody may disembark (18.04).`
               : 'It cannot disembark right now.'}</div>` +
      (mode ? `<div class="ap-actions"><button class="btn sm primary" data-disembark="1">Disembark</button></div>` : '');
  }
  if (u.moveMode) return `<div class="ability">This unit has already ${u.moveMode === 'stationary' ? 'held position' : 'moved'} this turn.</div>`;
  const eng = g.isEngaged(u);
  const pend = APP.pending && APP.pending.kind === 'move' ? APP.pending : null;
  const btn = (k, label, on) => `<button class="btn sm${pend && pend.mode === k ? ' primary' : ''}" data-move="${k}" ${on ? '' : 'disabled'}>${label}</button>`;
  return `<div class="ap-actions">
      ${btn('normal', `Normal Move (${u.def.m}")`, !eng)}
      ${btn('advance', `Advance (${u.def.m}"+D6)`, !eng)}
      ${btn('fallback', 'Fall Back', eng)}
      ${btn('stationary', 'Remain Stationary', true)}
    </div>
    ${beforeMovePanel(u, eng)}
    ${embarkPanel(u)}
    <div class="ap-sub">${pend
      ? `<b>${pend.allowance}"</b> available${pend.mode === 'advance' ? ` (Advance rolled ${u.advanceRoll})` : ''} — click a destination on the board.`
      : eng ? 'This unit is within Engagement Range — it may only Fall Back or stay put.'
            : 'Choose a move type, then click a destination on the board.'}</div>
    ${formationPanel(u)}`;
}

/* ---- 18.02 climbing aboard ----
   Offered on a unit standing within 3" of a transport that can take it. The
   engine allows this after a move as well as before one, which is what the
   rule says: "after making a normal, advance or fall-back move". */
function embarkPanel(u) {
  const g = APP.game;
  if (!u.deployed || u.embarkedIn) return '';
  const rides = g.units.filter(t => t.owner === u.owner && t.deployed && !t.dead && !t.merged &&
                                    g.isTransport(t) && !g.canCarry(t, u) &&
                                    g.fpSepBetween(u, t) <= Game.EMBARK_RANGE);
  if (!rides.length) return '';
  return `<div class="ap-actions">${rides.map(t =>
    `<button class="btn sm" data-embark-now="${t.uid}">Embark in ${esc(t.name)}</button>`).join('')}</div>`;
}

/* ---- the choices 11th edition makes BEFORE a move (21.03, 24.35, 09.07) ----
   All three change what the move costs or what it may cross, so none of them
   can be offered after the destination is clicked. Each is shown only to a unit
   the rule actually applies to: the panel would otherwise carry three dead
   toggles for every INFANTRY squad in the army. */
function beforeMovePanel(u, eng) {
  const g = APP.game;
  const out = [];
  if (g.canFly(u)) {
    out.push(`<button class="btn sm${u.skies ? ' primary' : ''}" data-skies="1">
      ${u.skies ? '\u2713 ' : ''}Take to the Skies (−${Game.SKIES_COST}")</button>`);
  }
  if (g.superHeavyWalker(u)) {
    out.push(`<button class="btn sm${u.mobileMove ? ' primary' : ''}" data-mobile="1">
      ${u.mobileMove ? '\u2713 ' : ''}Take MOBILE (D6: 1 = shaken)</button>`);
  }
  if (eng) {
    const forced = u.battleShocked;
    const on = forced || APP.escape === u.uid;
    out.push(`<button class="btn sm${on ? ' primary' : ''}" data-escape="1" ${forced ? 'disabled' : ''}>
      ${on ? '\u2713 ' : ''}Desperate Escape</button>`);
  }
  /* 13.06 MOVING VERTICALLY — ascend or descend a ruin, in place. A climb is a
     move like any other and 13.06 charges its height against the allowance, so a
     3" deck costs 3" of the move. Offered only where there is something to climb
     and to a unit the rule lets climb it: a VEHICLE may pass a wall but may not
     end its move on top of one. */
  const deck = g.deckAt(u.x, u.y);
  if (!u.moveMode && deck > 0 && g.canClimb(u)) {
    out.push((u.z || 0) >= deck
      ? `<button class="btn sm" data-climb="down">Climb down (−${deck}")</button>`
      : `<button class="btn sm" data-climb="up">Climb to the upper floor (−${deck}")</button>`);
  }
  if (!out.length) return '';
  const note = [];
  if (u.skies) note.push('In the skies: through all terrain and models, 2" off the move.');
  if (u.mobileMove) note.push('MOBILE: horizontally through dense terrain; D6 at the end of the move.');
  if (eng && (u.battleShocked || APP.escape === u.uid)) {
    note.push(u.battleShocked
      ? 'Battle-shocked: Ordered Retreat is not available, so this fall back is a Desperate Escape — a hazard roll per model (09.07).'
      : 'Desperate Escape: a hazard roll per model, then a battle-shock test after moving (09.07).');
  }
  return `<div class="ap-actions">${out.join('')}</div>` +
         (note.length ? `<div class="ap-sub">${note.join(' ')}</div>` : '');
}

/* ---- formations (F2) ----
   Offered before the unit moves, because that is when setFormation allows it:
   reshaping after seeing where a move ends would be a different rule. Only the
   formations that actually fit where the unit stands are enabled, so the panel
   never offers something the engine will refuse. */
function formationPanel(u) {
  const g = APP.game;
  if (u.moveMode || g.isEngaged(u)) return '';
  const legal = g.legalFormations(u, u.facing || 0);
  const cur = u.formation || 'huddle';
  const btns = Object.keys(Game.FORMATIONS).map(k => {
    const f = Game.FORMATIONS[k];
    const on = legal.includes(k);
    return `<button class="btn sm${k === cur ? ' primary' : ''}" data-form="${k}"`
         + `${on ? '' : ' disabled'} title="${f.label} — same models, same area, different shape">`
         + `${f.label}</button>`;
  }).join('');
  return `<div class="ap-sub" style="margin-top:6px">Formation — same models, same area,
            different shape. Turn with <b>[</b> / <b>]</b>.</div>
          <div class="ap-actions">${btns}</div>`;
}

/* ---- shooting ---- */
/* ---- 16.01 Objective Actions, in the Shooting phase ----
   The mission cards' actions (M8) were reachable only by js/ai.js: `startAction`
   had exactly one caller in the repo and it was the scripted opponent. So the AI
   triangulated, consecrated and decoyed objectives while a human player could
   not do any of it — on cards whose whole scoring block depends on those actions.
   That is the same "implemented but not reachable" trap reserves and transports
   were in, on the seat a person plays.

   Actions start in the Shooting phase and cost the unit its shooting, which is
   why this sits above the weapon table rather than beside it. */
function actionPanel(u) {
  const g = APP.game;
  const acts = g.availableActions(u);
  if (!acts.length) return '';
  const seen = new Set();
  const rows = acts.filter(a => {
    const k = a.slug + ':' + (a.target && (a.target.id || a.target.kind));
    if (seen.has(k)) return false;
    seen.add(k); return true;
  }).map((a, i) => `<button class="btn sm" data-act="${i}">${esc(a.action)}
      <span class="dp">${esc(String((a.target && (a.target.label || a.target.id)) || ''))}</span></button>`);
  APP.actionOpts = acts;
  return `<div class="ability"><b>Objective Action (16.01)</b> — starting one uses this unit's
    Shooting phase. It completes at the end of your turn.
    <div class="ap-actions">${rows.join('')}</div></div>`;
}

function shootingPanel(u) {
  const g = APP.game;
  const actions = actionPanel(u);
  if (u.shot) return actions + `<div class="ability">This unit has already shot this turn.</div>`;
  const ranged = u.def.weapons.filter(w => w.type === 'R');
  if (!ranged.length) return actions + `<div class="ability">This unit has no ranged weapons.</div>`;
  if (u.moveMode === 'fallback') return actions + `<div class="ability">Fell Back — cannot shoot.</div>`;

  /* 10.02 — a unit selects ONE shooting type, and the type decides which
     weapons may be selected and what they may target. */
  const types = g.shootingTypes(u);
  if (!types.length) return `<div class="ability">This unit cannot shoot — it Fell Back, or Advanced with no [Assault] weapon.</div>`;
  if (!u.shootType || !types.includes(u.shootType)) u.shootType = g.defaultShootingType(u);
  const TYPE_HELP = {
    'normal': 'Unengaged and did not Advance (10.04).',
    'assault': 'Advanced — only [Assault] weapons may fire (10.05).',
    'close-quarters': 'Engaged — only [Close-Quarters] weapons, at units you are engaged with. A MONSTER/VEHICLE may fire anything at −1 to hit (10.06).',
    'indirect': '[Indirect Fire] weapons may target units they cannot see, but hit only on 6 — or 4+ if you Remained Stationary and a friendly unit can see the target. The target always has cover (10.07).'
  };
  const typeBtns = types.map(t =>
    `<button class="btn sm ${t === u.shootType ? 'primary' : ''}" data-shoottype="${t}">${t}</button>`).join('');

  /* 04.01/04.02 — EVERY weapon picks its OWN target, and the whole declaration
     is made before a single die is rolled. The old panel fired all selected
     weapons at one target and then set u.shot, so a Knight that put one gun into
     a tank could never use the rest: it had spent its shooting on a decision the
     rules treat as per-weapon. `assign` maps a weapon index to a target uid. */
  if (!APP.pending || APP.pending.kind !== 'shoot' ||
      APP.pending.unit !== u.uid || APP.pending.type !== u.shootType) {
    APP.pending = { kind: 'shoot', unit: u.uid, type: u.shootType, assign: {} };
  }
  const assign = APP.pending.assign;

  const all = new Set();
  const rows = ranged.map(w => {
    const idx = u.def.weapons.indexOf(w);
    const ok = g.weaponUsable(u, w);
    const tgts = ok ? g.validTargets(u, w) : [];
    tgts.forEach(t => all.add(t));
    if (assign[idx] && !tgts.some(t => t.uid === assign[idx])) delete assign[idx];
    const opts = ['<option value="">— hold fire —</option>'].concat(tgts.map(t =>
      `<option value="${t.uid}"${assign[idx] === t.uid ? ' selected' : ''}>` +
      `${esc(t.name)} (${g.gap(u, t).toFixed(1)}")</option>`)).join('');
    return `<div class="wep-assign${assign[idx] ? ' on' : ''}">
      <div class="wa-top"><span class="nm">${esc(w.n)}</span>
        <span class="st">${w.rng}" A${w.a} ${w.sk}+ S${w.s} AP${w.ap ? '-' + w.ap : '0'} D${w.d}</span></div>
      ${ok ? `<select data-assign="${idx}">${opts}</select>`
           : `<div class="ap-sub">not usable with ${esc(u.shootType)} shooting</div>`}
    </div>`;
  }).join('');

  APP.rend.highlight = [...all];

  const declared = Object.keys(assign).filter(k => assign[k]);
  const byTarget = {};
  declared.forEach(k => { (byTarget[assign[k]] = byTarget[assign[k]] || []).push(+k); });
  const summary = Object.keys(byTarget).map(uid => {
    const t = g.units.find(x => x.uid === uid);
    return actions + `<div class="fire-line"><b>${esc(t ? t.name : '?')}</b> &larr; ` +
      byTarget[uid].map(i => esc(u.def.weapons[i].n)).join(', ') + '</div>';
  }).join('');

  const quick = [...all].map(t =>
    `<button class="btn sm" data-fire="${t.uid}">All able &rarr; ${esc(t.name)}</button>`).join('');

  const typeBar = types.length > 1
    ? `<h3>Shooting type</h3><div class="ap-actions">${typeBtns}</div>
       <div class="ap-sub">${esc(TYPE_HELP[u.shootType] || '')}</div>`
    : `<div class="ap-sub"><b>${esc(u.shootType)}</b> — ${esc(TYPE_HELP[u.shootType] || '')}</div>`;

  if (!all.size) {
    return typeBar + rows +
      `<div class="ap-sub">No valid targets — nothing in range and line of sight.</div>`;
  }
  return typeBar +
    `<h3>Weapons &amp; targets</h3>
     <div class="ap-sub">Each weapon picks its own target (04.02). Nothing is rolled until you
       resolve, so assign everything first.</div>` +
    rows +
    (quick ? `<div class="ap-actions">${quick}</div>` : '') +
    (declared.length
      ? `<div class="fire-summary">${summary}</div>
         <div class="ap-actions"><button class="btn primary" data-resolve="1">
           Resolve ${declared.length} weapon${declared.length === 1 ? '' : 's'}</button>
           <button class="btn sm" data-clearassign="1">Clear</button></div>`
      : `<div class="ap-sub">Assign at least one weapon, or click a highlighted enemy to point
           everything that can reach it.</div>`);
}

/* ---- charge ---- */
/* C6 / 11.02 — the roll comes BEFORE the target choice, so this panel has two
   states: one offering the roll, and one offering whatever the roll can reach. */
function chargePanel(u) {
  const g = APP.game;
  if (u.charged) return `<div class="ability">This unit charged successfully this turn.</div>`;
  if (!g.canCharge(u)) return `<div class="ability">Cannot charge — it Advanced, Fell Back, or is already engaged.</div>`;
  const near = g.chargeTargets(u);
  APP.rend.highlight = near;
  if (!near.length) return `<div class="ap-sub">No enemy within 12".</div>`;

  if (!u.chargeRoll) {
    return `<div class="ap-actions"><button class="btn" data-chargeroll="1">Roll 2D6 charge</button></div>
      <div class="ap-sub">Within 12": ${near.map(t =>
        `${esc(t.name)} at ${g.chargeNeed(u, [t]).toFixed(1)}"`).join(', ')}.
      <br>In 11th edition the charge roll is made <b>before</b> targets are chosen (11.02),
      so you commit to what the dice actually reach.</div>`;
  }

  const dice = (u.chargeDice || []).join(' + ');
  const reach = g.reachableChargeTargets(u);
  if (!reach.length) {
    const closest = Math.min(...near.map(t => g.chargeNeed(u, [t])));
    return `<div class="ability">Charge roll <b>${dice} = ${u.chargeRoll}"</b> — nothing is within
      that distance (nearest is ${closest.toFixed(1)}"). The charge has failed.</div>`;
  }
  const out = near.filter(t => !reach.includes(t));
  return `<div class="ability">Charge roll <b>${dice} = ${u.chargeRoll}"</b></div>
    <div class="ap-actions">` + reach.map(t =>
      `<button class="btn sm" data-charge="${t.uid}">${esc(t.name)} — ${g.chargeNeed(u, [t]).toFixed(1)}"</button>`).join('') +
    `</div>` + (out.length ? `<div class="ap-sub">Out of reach: ${out.map(t =>
      `${esc(t.name)} (${g.chargeNeed(u, [t]).toFixed(1)}")`).join(', ')}.</div>` : '') +
    `<div class="ap-sub">You must end within 2" Engagement Range of every target you
     declare (11.04).</div>`;
}

/* ---- fight ---- */
function fightPanel(u) {
  const g = APP.game;
  if (u.fought) return `<div class="ability">This unit has already fought.</div>`;
  const foes = g.engagedWith(u);
  APP.rend.highlight = foes;
  if (!foes.length) return `<div class="ap-sub">Not within Engagement Range of any enemy.</div>`;
  if (!g.canFightNow(u)) {
    // 12.04 — either it is not this player's selection, or Fights First is pending
    if (g.fightStepOver()) return `<div class="ability">The Fight step is over.</div>`;
    if (u.owner !== g.fightTurn) {
      return `<div class="ability"><b>${esc(g.armyNames[g.fightTurn])}</b> selects the next unit to fight —
        players alternate (12.04).</div>`
        + (g.canPassFight(g.fightTurn) ? `<div class="ap-actions"><button class="btn sm" data-fightpass="1">Pass</button></div>` : '');
    }
    return `<div class="ability">Fights First units must be selected first (12.04).</div>`;
  }
  const choosable = g.choosableMelee(u);
  if (!choosable.length && !g.extraAttackWeapons(u).length)
    return `<div class="ability">No melee weapons.</div>`;

  // 04.01 — exactly one melee weapon is selected per model.
  if (!APP.pending || APP.pending.kind !== 'melee' || APP.pending.unit !== u.uid)
    APP.pending = { kind: 'melee', unit: u.uid, weapon: g.bestMelee(u) };
  const picked = APP.pending.weapon;

  const rows = choosable.map(w => `
    <div class="wep-pick ${w === picked ? 'on' : ''}" data-melee="${u.def.weapons.indexOf(w)}">
      <input type="radio" ${w === picked ? 'checked' : ''}>
      <span>${esc(w.n)}</span>
      <span class="st">A${w.a} ${w.sk}+ S${w.s} AP${w.ap ? '-' + w.ap : '0'} D${w.d}</span></div>`).join('');
  const extra = g.extraAttackWeapons(u);
  const left = g.pendingFighters().length;

  /* 04.02 — a melee weapon may be pointed at more than one engaged unit, up to
     its A characteristic. The rules leave the split to the attacker; this
     divides evenly. Ticking one target is the ordinary case. */
  const cap = picked ? g.meleeTargetCap(u, picked) : 1;
  APP.pending.targets = (APP.pending.targets || []).filter(uid => foes.some(t => t.uid === uid));
  const chosenT = APP.pending.targets;
  const tgtRows = foes.map(t => {
    const on = chosenT.includes(t.uid);
    return `<div class="wep-pick ${on ? 'on' : ''}" data-melee-tgt="${t.uid}">
      <input type="checkbox" ${on ? 'checked' : ''}>
      <span>${esc(t.name)}</span>
      <span class="st">${g.gap(u, t).toFixed(1)}"</span></div>`;
  }).join('');
  const strikeAt = chosenT.length ? chosenT : (foes.length ? [foes[0].uid] : []);

  return (choosable.length > 1
      ? `<h3>Melee weapon <span class="hint">one per model (04.01)</span></h3>${rows}`
      : rows) +
    (extra.length ? `<div class="ap-sub">Plus [Extra Attacks]: ${extra.map(w => esc(w.n)).join(', ')}.</div>` : '') +
    `<h3>Targets <span class="hint">up to ${cap} (04.02)</span></h3>${tgtRows}` +
    `<div class="ap-actions"><button class="btn primary" data-fight-go="${strikeAt.join(',')}">Strike</button></div>` +
    (chosenT.length > 1
      ? `<div class="ap-sub">Attacks divide evenly between ${chosenT.length} units.
         A [Cleave] weapon loses its bonus dice when it splits (24.06).</div>` : '') +
    `<div class="ap-sub">${g.hasFightsFirst(u) ? (u.charged ? 'Charged — Fights First. ' : 'Fights First. ') : ''}` +
    `${left} unit(s) still to fight this phase (both armies).</div>`;
}

/* --------------------------- panel wiring --------------------------- */
function wirePanel(u) {
  const g = APP.game;

  $$('[data-form]').forEach(b => b.onclick = () => {
    g.snapshot();
    const err = g.setFormation(u, b.dataset.form, u.facing || 0);
    if (err) notice(err);
    drawAll();
  });

  $$('[data-act]').forEach(b => b.onclick = () => {            // 16.01
    const pick = (APP.actionOpts || [])[+b.dataset.act];
    if (!pick) return;
    g.snapshot();
    const err = g.startAction(u, pick.target);
    if (err) { g.undoStack.pop(); return notice('Cannot start that action: ' + err); }
    notice(`${u.name} starts ${pick.action}. It completes at the end of your turn.`);
    drawAll(); autosave();
  });

  $$('[data-reserve]').forEach(b => b.onclick = () => {        // 20.01
    g.snapshot();
    const err = g.setReserve(u, b.dataset.reserve === 'on');
    if (err) { g.undoStack.pop(); return notice('Cannot hold that in reserve: ' + err); }
    notice(u.inReserve
      ? `${u.name} will arrive from strategic reserves.`
      : `${u.name} will deploy on the battlefield.`);
    // move on to whoever is next to place something
    APP.rend.selected = g.units.find(x => x.owner === g.nextDeployer() && !x.deployed &&
                                          !x.inReserve && !x.embarkedIn) || u;
    drawAll(); autosave();
  });

  $$('[data-ingress]').forEach(b => b.onclick = () => {        // 20.04
    APP.pending = { kind: 'ingress' };
    drawAll();
    $('#board-hint').textContent = g.canDeepStrike(u)
      ? `Deep Strike — click a spot more than ${Game.RESERVE_SAFE}" from every enemy unit.`
      : `Arrive within ${Game.INGRESS_EDGE}" of a battlefield edge, more than `
        + `${Game.RESERVE_SAFE}" from every enemy unit.`;
  });

  $$('[data-embark]').forEach(b => b.onclick = () => {         // 18.01
    const t = g.units.find(x => x.uid === b.dataset.embark);
    g.snapshot();
    const err = g.embarkAtStart(u, t);
    if (err) { g.undoStack.pop(); notice('Cannot embark: ' + err); return; }
    // the next unit awaiting deployment, as a click on the board would do
    APP.rend.selected = g.units.find(x => x.owner === g.nextDeployer() && !x.deployed &&
                                          !x.inReserve && !x.embarkedIn) || null;
    drawAll(); autosave();
  });

  $$('[data-embark-now]').forEach(b => b.onclick = () => {     // 18.02
    const t = g.units.find(x => x.uid === b.dataset.embarkNow);
    g.snapshot();
    const err = g.embark(u, t);
    if (err) { g.undoStack.pop(); notice('Cannot embark: ' + err); return; }
    APP.pending = null;
    drawAll(); autosave();
  });

  $$('[data-disembark]').forEach(b => b.onclick = () => {      // 18.04
    const mode = g.disembarkMode(u);
    if (!mode) return notice('This unit cannot disembark now.');
    APP.pending = { kind: 'disembark', mode,
                    allowance: mode === 'combat' ? Game.DISEMBARK_FAR : Game.DISEMBARK_NEAR };
    drawAll();
    $('#board-hint').textContent = `${mode[0].toUpperCase() + mode.slice(1)} Disembark — click a spot `
      + `within ${APP.pending.allowance}" of ${u.embarkedIn.name}.`;
  });

  $$('[data-climb]').forEach(b => b.onclick = () => {          // 13.06
    /* A climb IS the move: same tryMove, same allowance, same distance
       accounting — it simply ends where it started, higher or lower. Routing it
       through the ordinary path is what keeps 24.16 [HEAVY], the recorder and
       undo working without any of them knowing that height exists. */
    g.snapshot();
    const err = g.tryMove(u, u.x, u.y, 'normal', { climb: b.dataset.climb === 'up' });
    if (err) { g.undoStack.pop(); return notice('Cannot climb: ' + err); }
    APP.pending = null;
    drawAll(); autosave();
  });

  $$('[data-skies]').forEach(b => b.onclick = () => {          // 21.03
    g.snapshot();
    const err = g.takeToTheSkies(u, !u.skies);
    if (err) { g.undoStack.pop(); notice(err); return; }
    if (APP.pending && APP.pending.kind === 'move') APP.pending.allowance = g.moveAllowance(u);
    drawAll();
  });

  $$('[data-mobile]').forEach(b => b.onclick = () => {         // 24.35
    g.snapshot();
    const err = g.declareMobile(u, !u.mobileMove);
    if (err) { g.undoStack.pop(); notice(err); return; }
    drawAll();
  });

  /* 09.07 — the fall-back mode is a decision, not a consequence, so it is held
     on APP until the destination is clicked and then passed into tryMove. */
  $$('[data-escape]').forEach(b => b.onclick = () => {
    APP.escape = APP.escape === u.uid ? null : u.uid;
    drawAll();
  });

  $$('[data-move]').forEach(b => b.onclick = () => {
    const mode = b.dataset.move;
    if (mode === 'stationary') { g.snapshot(); g.remainStationary(u); APP.pending = null; drawAll(); return; }
    let allowance = u.def.m;
    if (mode === 'advance') { g.snapshot(); allowance += g.rollAdvance(u); }
    // 21.03 — the skies are declared before the move type, and cost 2" of it
    if (u.skies) allowance = Math.max(0, allowance - Game.SKIES_COST);
    APP.pending = { kind: 'move', mode, allowance };
    drawAll();
    $('#board-hint').textContent = `${mode === 'advance' ? 'Advance' : mode === 'fallback' ? 'Fall Back' : 'Normal Move'} — up to ${allowance}". Click a destination.`;
  });

  /* the old data-wep checkbox handler is gone with the checkboxes: weapons are
     no longer selected as a set and then pointed at one target, they each carry
     their own target (04.02) */

  $$('[data-melee]').forEach(el => el.onclick = () => {
    APP.pending = { kind: 'melee', unit: u.uid, weapon: u.def.weapons[+el.dataset.melee] };
    drawAll();
  });

  $$('[data-fire]').forEach(b => b.onclick = () => doShoot(u, g.units.find(x => x.uid === b.dataset.fire)));
  $$('[data-assign]').forEach(sel => sel.onchange = () => {
    const p = APP.pending;
    if (!p || p.kind !== 'shoot') return;
    if (sel.value) p.assign[sel.dataset.assign] = sel.value;
    else delete p.assign[sel.dataset.assign];
    drawAll();
  });
  $$('[data-resolve]').forEach(b => b.onclick = () => resolveShooting(u));
  $$('[data-clearassign]').forEach(b => b.onclick = () => {
    if (APP.pending && APP.pending.kind === 'shoot') APP.pending.assign = {};
    drawAll();
  });
  $$('[data-fightpass]').forEach(b => b.onclick = () => { g.passFight(g.fightTurn); drawAll(); autosave(); });
  $$('[data-shoottype]').forEach(b => b.onclick = () => {
    u.shootType = b.dataset.shoottype;
    APP.pending = null;                    // the weapon selection is type-specific
    drawAll();
  });
  $$('[data-chargeroll]').forEach(b => b.onclick = () => doChargeRoll(u));
  $$('[data-charge]').forEach(b => b.onclick = () => doCharge(u, g.units.find(x => x.uid === b.dataset.charge)));
  $$('[data-melee-tgt]').forEach(el => el.onclick = () => {
    const p = APP.pending;
    if (!p || p.kind !== 'melee') return;
    const uid = el.dataset.meleeTgt;
    p.targets = p.targets || [];
    const i = p.targets.indexOf(uid);
    if (i >= 0) p.targets.splice(i, 1);
    else if (p.targets.length < g.meleeTargetCap(u, p.weapon)) p.targets.push(uid);
    else notice(`That weapon may target at most ${g.meleeTargetCap(u, p.weapon)} units (04.02).`);
    drawAll();
  });
  $$('[data-fight-go]').forEach(b => b.onclick = () =>
    doFight(u, String(b.dataset.fightGo).split(',').filter(Boolean)
              .map(uid => g.units.find(x => x.uid === uid)).filter(Boolean)));
  $$('[data-fight]').forEach(b => b.onclick = () => doFight(u, [g.units.find(x => x.uid === b.dataset.fight)]));
}

/* ---------------------------- actions ---------------------------- */
/**
 * 04.03 — resolve the declaration.
 *
 * Weapons are grouped by the target they were assigned, and each group is one
 * attack sequence. The whole declaration was fixed before this ran, which is
 * the part of 04.01/04.02 that matters: a target destroyed by an earlier group
 * was still legally shot at by the later ones, so those weapons are spent
 * rather than redirected.
 */
function resolveShooting(u) {
  const g = APP.game;
  const p = APP.pending;
  if (!p || p.kind !== 'shoot' || p.unit !== u.uid) return;
  const groups = {};
  Object.keys(p.assign).forEach(k => {
    const uid = p.assign[k];
    if (uid) (groups[uid] = groups[uid] || []).push(u.def.weapons[+k]);
  });
  const uids = Object.keys(groups);
  if (!uids.length) return notice('Assign at least one weapon to a target first.');

  g.snapshot();
  const reps = [];
  for (const uid of uids) {
    const t = g.units.find(x => x.uid === uid);
    if (!t || t.dead) {
      g.say('p' + u.owner, `<b>${esc(u.name)}</b>'s ${groups[uid].map(w => esc(w.n)).join(', ')} ` +
        `had already destroyed their target — those attacks are lost (04.02).`);
      continue;
    }
    const rep = g.resolveAttacks(u, t, groups[uid], false);
    logReport(rep, u.owner);
    reps.push({ t, rep });
  }
  u.shot = true;
  if (reps.length) showDice(`${u.name} → ${reps.map(r => r.t.name).join(', ')}`, reps[0].rep);
  APP.pending = null;
  drawAll();
  autosave();
}

/** Board click / quick button: point every weapon that can reach this target at
 *  it, without disturbing weapons already assigned elsewhere. */
function doShoot(u, target) {
  const g = APP.game;
  const p = APP.pending;
  if (!p || p.kind !== 'shoot' || p.unit !== u.uid) return;
  let n = 0;
  u.def.weapons.forEach((w, i) => {
    if (w.type !== 'R' || p.assign[i]) return;
    if (!g.weaponUsable(u, w)) return;
    if (!g.validTargets(u, w).includes(target)) return;
    p.assign[i] = target.uid; n++;
  });
  if (!n) return notice('No unassigned weapon can reach that target.');
  drawAll();
}

/* 11.02 — roll first. The dice are shown before any target is picked, which is
   the whole point of the ordering: the number is known, the commitment is not. */
function doChargeRoll(u) {
  const g = APP.game;
  g.snapshot();
  const r = g.rollCharge(u);
  if (r.err) { notice(r.err); return; }
  const hit = r.reachable.length > 0;
  showDice(`${u.name} — charge roll`, {
    blocks: [{ weapon: 'Charge roll',
      note: [hit ? `can reach ${r.reachable.map(t => t.name).join(', ')}`
                 : 'nothing within that distance'],
      steps: [{ label: '2D6', dice: [{ v: r.a, res: hit ? 'pass' : 'fail' },
                                     { v: r.b, res: hit ? 'pass' : 'fail' }],
        summary: `${r.roll}" — ${hit ? 'choose a target' : 'charge failed'}` }] }]
  });
  drawAll(); autosave();
}

function doCharge(u, target) {
  const g = APP.game;
  g.snapshot();
  const r = g.commitCharge(u, [target]);
  if (r.err) notice(r.err);
  drawAll(); autosave();
}

function doFight(u, targets) {
  const g = APP.game;
  if (!g.canFightNow(u)) return notice('It is not this unit\'s turn to be selected (12.04).');
  const list = (Array.isArray(targets) ? targets : [targets]).filter(Boolean);
  if (!list.length) return notice('Pick at least one target.');
  const chosen = APP.pending && APP.pending.kind === 'melee' && APP.pending.unit === u.uid
    ? APP.pending.weapon : null;
  g.snapshot();
  // 04.02 — one or more targets, attacks divided between them
  const reps = g.resolveMelee(u, list, chosen);
  g.markFought(u);            // 12.04 — hands the sequence to the opponent
  reps.forEach(r => logReport(r, u.owner));
  if (reps.length) showDice(`${u.name} fights ${list.map(t => t.name).join(' & ')}`, reps[0]);
  APP.pending = null;
  drawAll(); autosave();
}

function logReport(rep, owner) {
  const g = APP.game;
  if (!rep.blocks.length) return;
  g.say('p' + owner, `<b>${esc(rep.attacker)}</b> attacks <b>${esc(rep.target)}</b> — ` +
    `${rep.totalDamage} damage, ${rep.slain} model${rep.slain === 1 ? '' : 's'} slain.`);
}

/* ------------------------- demonstration recording ------------------------ */
/* Arms before a battle rather than toggling during one: the transcript is a
   seed plus an action stream, so a game already under way with no seed cannot
   be recorded retrospectively. */
/* Three states, and the chip has to make them tellable apart at a glance,
   because they are what a person needs to know while playing a game they mean
   to keep: is this being written down, how much of it so far, and what will
   happen when I stop.

     RECORDING n   filled red dot, pulsing   this battle is on tape
     Will record   hollow dot               armed, but no battle running yet
     Not recording hollow dot, dimmed       turned off; nothing is being kept

   The old version was one button reading "● Rec 0" whose click meant SAVE
   during a battle and TOGGLE outside one — two destructive-ish actions behind
   the same 12px target, with the mode invisible. Saving now has its own button
   that only exists while there is a battle to save. */
/* Setup owns the decision; this keeps the box showing what was chosen last
   time, since the preference outlives the page. */
function renderRecordArm() {
  const c = $('#tog-record');
  if (c) c.checked = APP.recordOff !== true;
}

function renderRecordButton() {
  const b = $('#btn-record');
  if (!b) return;
  const save = $('#btn-record-save');
  const live = typeof REC !== 'undefined' && REC.active();
  const label = b.querySelector('.rec-label');
  const n = live ? REC.count() : 0;

  // a finished battle keeps its "Saved n" until a new one starts
  if (APP.recSaved && !live) return;
  b.classList.remove('live', 'armed', 'off', 'saved');
  if (live) {
    b.classList.add('live');
    label.textContent = `Recording ${n}`;
    b.title = `This battle is being recorded — ${n} decision${n === 1 ? '' : 's'} so far. `
      + 'It saves itself to data/recordings/ when the battle ends; "Save now" keeps what there '
      + 'is and stops. Click here to turn recording off for future battles.';
  } else {
    b.classList.add('off');
    label.textContent = 'Not recording';
    b.title = 'This battle is NOT being recorded. Tick "Record this battle" in Battle Setup '
      + 'before starting one — a battle already under way cannot be recorded, because a '
      + 'transcript is a seed plus every decision from the first.';
  }
  if (save) {
    save.hidden = !live;
    save.title = 'Save this battle now, without playing it out. The transcript keeps every '
      + 'decision made so far.';
  }
}

/* The chip is a STATUS LIGHT, not a switch.
   Whether a battle gets recorded is decided in Setup, before it starts, because
   that is when the recorder can arm — a transcript is a seed plus every decision
   from the first. A toggle in the battle bar could therefore only ever change
   the NEXT battle, while sitting next to a live count of THIS one, and it did:
   clicking it flipped a setting the chip could not show, so the button looked
   broken. Now clicking it says what it is instead. */
$('#btn-record').onclick = () => {
  if (typeof REC === 'undefined') return notice('js/record.js is not loaded.');
  if (REC.active()) {
    return notice(`This battle is being recorded — ${REC.count()} decisions so far. It saves `
      + 'itself to data/recordings/ when the battle ends, or press "Save now" to keep it and '
      + 'stop. Whether the NEXT battle is recorded is set in Battle Setup.');
  }
  notice('This battle is not being recorded. The "Record this battle" box in Battle Setup '
    + 'decides that, and it has to be ticked before the battle starts.');
};

/* Called by js/record.js when a transcript is written, however it was written
   — the button below, or the automatic save when the battle ends. The chip
   holds the result until the next battle starts, because "did that actually
   save?" is the question the old button left you asking, and the notice that
   answered it disappeared after four seconds. */
function onRecordingSaved(r, n) {
  const b = $('#btn-record');
  if (!b) return;
  const save = $('#btn-record-save');
  if (save) save.hidden = true;
  if (!(r && r.saved)) { notice('Could not save the recording.'); renderRecordButton(); return; }
  b.classList.remove('live', 'armed', 'off');
  b.classList.add('saved');
  b.querySelector('.rec-label').textContent = `Saved ${n}`;
  b.title = r.saved === 'download'
    ? `${n} decisions downloaded — serve.py was not running to store them.`
    : `${n} decisions saved to data/recordings/${r.saved}. `
      + 'Run `node tools/build_demos.js --report` to see what the replay makes of it.';
  APP.recSaved = true;
}

$('#btn-record-save').onclick = async () => {
  if (typeof REC === 'undefined' || !REC.active()) return;
  const n = REC.count();
  const r = await REC.save();
  onRecordingSaved(r, n);
  notice(r && r.saved
    ? (r.saved === 'download'
        ? `Saved ${n} decisions — downloaded, because serve.py is not running to store it.`
        : `Saved ${n} decisions to data/recordings/${r.saved}`)
    : 'Could not save the recording.');
};

/* ---------------------------- dice tray ---------------------------- */
function showDice(title, rep) {
  $('#dice-title').textContent = title;
  const body = $('#dice-body');
  body.innerHTML = (rep.blocks || []).map(b => `
    <div class="dice-step">
      <div class="lbl" style="color:#c9a227">${esc(b.weapon)}</div>
      ${(b.note || []).map(n => `<div class="lbl">${esc(n)}</div>`).join('')}
      ${b.steps.map(s => `
        <div class="lbl" style="margin-top:5px">${esc(s.label)}</div>
        <div class="dice-row">${s.dice.map(d => `<div class="die ${d.res}">${d.v}</div>`).join('')}</div>
        <div class="dice-total">${esc(s.summary)}</div>`).join('')}
    </div>`).join('') || '<div class="lbl">No attacks were made.</div>';
  if (rep.destroyed) body.innerHTML += `<div class="dice-total" style="color:#e59a9a"><b>Target destroyed.</b></div>`;
  $('#dice-tray').classList.remove('hidden');
}
$('#dice-close').onclick = () => $('#dice-tray').classList.add('hidden');

/* ------------------------------- log ------------------------------- */
function renderLog() {
  const box = $('#log');
  box.innerHTML = APP.game.log.slice(0, 120).map(e =>
    `<div class="log-e ${e.cls}">${e.html}</div>`).join('');
}

/* ------------------------- board interaction ------------------------- */
const cv = $('#board');

function localPt(e) {
  const r = cv.getBoundingClientRect();
  return { px: e.clientX - r.left, py: e.clientY - r.top };
}

/* Hover and click are written against a BOARD POSITION, in inches, not a canvas
   pixel. The canvas turns a pixel into one with toBoard(); the 3D table
   (js/view3d.js) turns a ray into one. Both then call the same two functions,
   so there is one set of rules for what a click means and a move made in 3D is
   the same engine call as a move made flat. */
function boardHover(b) {
  if (!APP.game) return;
  APP.rend.hover = b;

  if (APP.pending && APP.pending.kind === 'move' && APP.rend.selected) {
    const u = APP.rend.selected;
    const d = dist(u, b);
    const max = APP.pending.allowance;
    const err = APP.game.canStandAt(u, b.x, b.y) ||
      (APP.game.pathCrossesDense(u, u.x, u.y, b.x, b.y) ? 'dense terrain is in the way' : null);
    APP.rend.ghost = { x: b.x, y: b.y, valid: d <= max && !err, label: err || (d > max ? `beyond ${max}"` : '') };
  } else if (APP.pending && APP.pending.kind === 'ingress' && APP.rend.selected) {
    const u = APP.rend.selected;
    const err = APP.game.ingressLegal(u, b.x, b.y);
    APP.rend.ghost = { x: b.x, y: b.y, valid: !err,
                       label: err || (APP.game.canDeepStrike(u) ? 'Deep Strike' : 'arrive') };
  } else if (APP.pending && APP.pending.kind === 'disembark' && APP.rend.selected) {
    const u = APP.rend.selected, t = u.embarkedIn;
    const err = t ? APP.game.disembarkLegal(u, b.x, b.y, APP.pending.mode) : 'not embarked';
    APP.rend.ghost = { x: b.x, y: b.y, valid: !err, label: err || 'disembark' };
  } else if (APP.game.phase === 'deploy' && APP.rend.selected && !APP.rend.selected.deployed) {
    const u = APP.rend.selected, g = APP.game;
    /* 24.20 — an INFILTRATORS unit deploys outside its zone, so the preview has
       to ask the same question deployUnit will. Without this the ghost read
       "invalid position" over every legal infiltrate spot while the click
       underneath it worked, which is worse than not drawing a ghost at all. */
    const outside = !g.inZone(b.x, b.y, u.owner);
    const rule = outside
      ? (g.canInfiltrate(u) ? g.infiltrateLegal(u, b.x, b.y) : 'outside your deployment zone')
      : null;
    const err = rule || g.canStandAt(u, b.x, b.y);
    APP.rend.ghost = { x: b.x, y: b.y, valid: !err,
                       label: err || (outside ? 'Infiltrators' : '') };
  } else APP.rend.ghost = null;

  APP.rend.draw();
}
function boardLeave() { if (APP.rend) { APP.rend.hover = null; APP.rend.ghost = null; APP.rend.draw(); } }

/** `hit` is the unit under the pointer, as whichever view is showing found it. */
function boardClick(b, hit) {
  const g = APP.game; if (!g) return;

  if (APP.tool === 'measure') {
    if (!APP.rend.measureFrom) APP.rend.measureFrom = b;
    else APP.rend.measureFrom = null;
    APP.rend.draw(); return;
  }

  /* deployment placement */
  if (g.phase === 'deploy') {
    const u = APP.rend.selected;
    if (u && !u.deployed && u.owner === g.nextDeployer()) {
      const err = g.deployUnit(u, b.x, b.y);
      if (err) { notice('Cannot deploy there: ' + err); return; }
      const nxt = g.units.find(x => x.owner === g.nextDeployer() && !x.deployed && !x.inReserve);
      APP.rend.selected = nxt || null;
      APP.rend.ghost = null;
      $('#board-hint').textContent = '';
      drawAll(); autosave(); return;
    }
    if (hit) selectUnit(hit);
    return;
  }

  /* 20.04 — ingress commit */
  if (APP.pending && APP.pending.kind === 'ingress' && APP.rend.selected) {
    const u = APP.rend.selected;
    g.snapshot();
    const err = g.ingress(u, b.x, b.y);
    if (err) { g.undoStack.pop(); notice('Cannot arrive there: ' + err); APP.rend.draw(); return; }
    APP.pending = null; APP.rend.ghost = null; $('#board-hint').textContent = '';
    drawAll(); autosave(); return;
  }

  /* 18.04 — disembark commit */
  if (APP.pending && APP.pending.kind === 'disembark' && APP.rend.selected) {
    const u = APP.rend.selected;
    g.snapshot();
    const err = g.disembark(u, b.x, b.y);
    if (err) { g.undoStack.pop(); notice('Cannot disembark there: ' + err); APP.rend.draw(); return; }
    APP.pending = null; APP.rend.ghost = null; $('#board-hint').textContent = '';
    drawAll(); autosave(); return;
  }

  /* move commit */
  if (APP.pending && APP.pending.kind === 'move' && APP.rend.selected) {
    const u = APP.rend.selected;
    g.snapshot();
    const err = g.tryMove(u, b.x, b.y, APP.pending.mode,
                          { fallback: APP.escape === u.uid ? 'desperate' : 'ordered' });
    if (err) { g.undoStack.pop(); notice('Cannot move there: ' + err); APP.rend.draw(); return; }
    APP.pending = null; APP.escape = null; APP.rend.ghost = null; $('#board-hint').textContent = '';
    drawAll(); autosave(); return;
  }

  /* raze action */
  const obj = APP.rend.objectiveAtBoard(b);
  if (obj && g.mission.raze && APP.rend.selected && APP.rend.selected.owner === g.activePlayer) {
    const u = APP.rend.selected;
    if (g.gapToPoint(u, obj) <= 3) {
      const err = g.raze(u, obj);
      if (err) notice('Cannot raze: ' + err);
      drawAll(); return;
    }
  }

  if (!hit) { APP.rend.selected = null; APP.pending = null; APP.rend.highlight = []; drawAll(); return; }

  const sel = APP.rend.selected;
  if (sel && hit.owner !== sel.owner && APP.rend.highlight.includes(hit)) {
    if (g.phase === 'fight' && g.canFightNow(sel)) return doFight(sel, hit);
    if (sel.owner === g.activePlayer) {
      if (g.phase === 'shooting') return doShoot(sel, hit);
      if (g.phase === 'charge')   return doCharge(sel, hit);
    }
  }
  selectUnit(hit);
}

cv.addEventListener('mousemove', e => {
  if (!APP.game) return;
  const { px, py } = localPt(e);
  boardHover(APP.rend.toBoard(px, py));
});
cv.addEventListener('mouseleave', boardLeave);
cv.addEventListener('click', e => {
  if (!APP.game) return;
  const { px, py } = localPt(e);
  const b = APP.rend.toBoard(px, py);
  boardClick(b, APP.rend.unitAtBoard(b));
});

/* ------------------------------ 3D table ------------------------------
   A second view of the same battle, not a second battle screen. The canvas
   Renderer stays the owner of what is selected, which units are valid targets,
   the move ghost and the ruler; js/view3d.js reads those and draws them with
   the height the engine already models. It is told to catch up by the
   Renderer's onDraw hook, so nothing that redraws the board needs to know 3D
   exists.

   The module and three.js (vendor/) are fetched the first time the button is
   pressed. Over file:// a browser will not load a module at all, so the button
   says so and the flat board carries on -- the same posture as the compendium
   and the layout cards, which also need serve.py. */
APP.v3 = null; APP.is3d = false;
async function show3d(on) {
  const box = $('#board3d'), btn = $('#btn-3d');
  if (on && !APP.v3) {
    btn.textContent = '3D…';
    try {
      const mod = await import('./view3d.js');
      APP.v3 = mod.create(box, {
        game: () => APP.game, rend: () => APP.rend, Game, rectPoly,
        unitAt: b => APP.rend.unitAtBoard(b),
        hover: boardHover, click: boardClick, leave: boardLeave,
      });
    } catch (e) {
      btn.textContent = '3D';
      console.warn('3D table:', e);
      notice('The 3D table could not load. It needs the app opened through serve.py, not as a file, and a browser with WebGL.');
      return;
    }
  }
  APP.is3d = !!on;
  box.hidden = !on;
  $('#board-views').hidden = !on;
  $('.board-wrap').classList.toggle('is3d', !!on);
  btn.textContent = on ? '2D' : '3D';
  btn.classList.toggle('active', !!on);
  if (APP.v3) APP.v3.setActive(!!on);
  if (APP.rend) APP.rend.draw();
}
$('#btn-3d').onclick = () => show3d(!APP.is3d);
$$('#board-views [data-view]').forEach(b => b.onclick = () => {
  if (!APP.v3) return;
  if (b.dataset.view === 'eye') { if (!APP.v3.eye()) notice('Select a unit first, then Eye level looks out from where it stands.'); }
  else APP.v3.look(b.dataset.view);
});

/* --------------------------- the AI at the table ---------------------------
   The app is hotseat: both seats are people. These two buttons lend a phase to
   js/ai.js instead, so a battle can be WATCHED -- the same policy, through the
   same AI.playPhase, that tools/matchup.js and tools/rank_lists.js run by the
   hundred without anyone seeing a single move.

   It plays BOTH seats of the phase, because that is what those tools measure.
   Playing your own phase by hand and pressing the button on the opponent's is
   how to play against it.

   A RECORDED battle stops being a human demonstration the moment this is
   pressed. js/record.js hooks the engine, so the AI's decisions land on the
   tape like anyone's, and the tape says who drove each seat precisely so a
   cloned policy is not part-cloning the AI it is meant to beat. Both seats are
   therefore relabelled 'mixed' -- neither 'human' (build_demos.js would train
   on it) nor 'ai' (record_selfplay.js would try to regenerate it). */
function aiPhase() {
  const g = APP.game;
  if (!g || g.gameOver || typeof AI === 'undefined') return false;
  g.snapshot();
  if (typeof REC !== 'undefined' && REC.active()) {
    const t = REC.tape();
    if (t && t.drivers) t.drivers = t.drivers.map(() => 'mixed');
  }
  APP.pending = null; APP.rend.selected = null; APP.rend.highlight = []; APP.rend.ghost = null;
  $('#board-hint').textContent = '';
  $('#dice-tray').classList.add('hidden');
  try {
    if (g.phase === 'deploy') AI.deployAll(g);
    else AI.playPhase(g, [0, 1]);
  } catch (e) {
    aiAuto(false);
    notice('The AI stopped: ' + ((e && e.message) || e));
  }
  drawAll(); autosave();
  return !g.gameOver;
}
function aiAuto(on) {
  clearInterval(APP.aiTimer); APP.aiTimer = null;
  const btn = $('#btn-ai-auto');
  if (on && APP.game && !APP.game.gameOver) {
    APP.aiTimer = setInterval(() => {
      // leaving the battle screen pauses it: a game nobody is watching should not play itself out
      if (!$('#screen-battle').classList.contains('active') || !aiPhase()) aiAuto(false);
    }, 900);
  }
  btn.innerHTML = APP.aiTimer ? 'Pause &#10074;&#10074;' : 'AI auto &#9654;';
  btn.classList.toggle('active', !!APP.aiTimer);
}
/* How the AI plays when it is asked to. A policy switch, not a rule: the recording holds the
   actions taken, so it replays the same whichever way this was set. */
{
  const box = $('#tog-ai-pvp');
  if (box && typeof AI !== 'undefined') {
    box.checked = !!LS.get('wh40k.aiPvp', false);
    AI.CFG.pvp = box.checked;
    box.onchange = e => { AI.CFG.pvp = !!e.target.checked; LS.set('wh40k.aiPvp', AI.CFG.pvp); };
  }
  const sight = $('#tog-sight');
  if (sight) {
    sight.checked = !!LS.get('wh40k.sightModels', false);
    sight.onchange = e => LS.set('wh40k.sightModels', !!e.target.checked);
  }
  const rules = $('#tog-rules');
  if (rules) {
    rules.checked = !!LS.get('wh40k.armyRules', false);
    rules.onchange = e => LS.set('wh40k.armyRules', !!e.target.checked);
  }
  const askMe = $('#sel-askme');
  if (askMe) {
    askMe.value = LS.get('wh40k.askMe', 'none');
    askMe.onchange = e => LS.set('wh40k.askMe', e.target.value);
  }
  const slate = $('#tog-slate');
  if (slate) {
    slate.checked = !!LS.get('wh40k.slateDec2026', false);
    slate.onchange = e => LS.set('wh40k.slateDec2026', !!e.target.checked);
  }
}
$('#btn-ai-phase').onclick = () => { aiAuto(false); aiPhase(); };
$('#btn-ai-auto').onclick = () => aiAuto(!APP.aiTimer);

/* auto-deploy helper */
function autoDeploy() {
  const g = APP.game;
  let guard = 0;
  while (!g.allDeployed() && guard++ < 4000) {
    const p = g.nextDeployer();
    const u = g.units.find(x => x.owner === p && !x.deployed && !x.inReserve);
    if (!u) break;
    let placed = false;
    for (let i = 0; i < 400 && !placed; i++) {
      const zone = g.zones[p];
      const xs = zone.map(q => q.x), ys = zone.map(q => q.y);
      const x = Math.min(...xs) + Math.random() * (Math.max(...xs) - Math.min(...xs));
      const y = Math.min(...ys) + Math.random() * (Math.max(...ys) - Math.min(...ys));
      if (!g.inZone(x, y, p)) continue;
      if (!g.deployUnit(u, x, y)) placed = true;
    }
    if (!placed) { u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 2 : g.h - 2; g.deployTurn = 1 - g.deployTurn; }
  }
  if (g.allDeployed() && g.phase === 'deploy') g.beginBattle();
  APP.rend.selected = null;
  drawAll(); autosave();
}

/* ------------------------------ controls ------------------------------ */
$('#btn-next-phase').onclick = () => {
  const g = APP.game;
  g.snapshot();
  APP.pending = null; APP.rend.selected = null; APP.rend.highlight = []; APP.rend.ghost = null;
  $('#board-hint').textContent = '';
  $('#dice-tray').classList.add('hidden');
  g.nextPhase();
  drawAll(); autosave();
};
$('#btn-undo').onclick = () => {
  if (!APP.game.undo()) return;
  APP.pending = null; APP.rend.selected = null; APP.rend.highlight = [];
  drawAll();
};
$$('.btn.tool').forEach(b => b.onclick = () => {
  APP.tool = b.dataset.tool;
  $$('.btn.tool').forEach(x => x.classList.toggle('active', x === b));
  APP.rend.measureFrom = null;
  $('#board-hint').textContent = APP.tool === 'measure' ? 'Click two points to measure.' : '';
  APP.rend.draw();
});
$('#tog-los').onchange = e => { APP.rend.opts.los = e.target.checked; APP.rend.draw(); };
$('#tog-ranges').onchange = e => { APP.rend.opts.ranges = e.target.checked; APP.rend.draw(); };
$('#tog-grid').onchange = e => { APP.rend.opts.grid = e.target.checked; APP.rend.draw(); };

window.addEventListener('resize', () => { if (APP.rend) { APP.rend.resize(); APP.rend.draw(); } });
window.addEventListener('keydown', e => {
  if (!APP.game || !$('#screen-battle').classList.contains('active')) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.key === 'Escape') { APP.pending = null; APP.rend.selected = null; APP.rend.highlight = []; APP.rend.ghost = null; drawAll(); }
  if (e.key === ' ') { e.preventDefault(); $('#btn-next-phase').click(); }
  if (e.key.toLowerCase() === 'm') $$('.btn.tool')[1].click();
  if (e.key.toLowerCase() === 's') $$('.btn.tool')[0].click();
  if (e.key.toLowerCase() === 'u') $('#btn-undo').click();
  /* [ and ] turn the selected unit's formation. Only meaningful in the Movement
     phase before it moves, which is exactly when setFormation allows it, so the
     engine is left to say no rather than the key being conditionally bound. */
  if (e.key === '[' || e.key === ']') {
    const u = APP.rend && APP.rend.selected;
    if (!u) return;
    const step = (e.key === ']' ? 1 : -1) * Math.PI / 12;      // 15 degrees
    APP.game.snapshot();
    const err = APP.game.setFormation(u, u.formation || 'huddle', (u.facing || 0) + step);
    if (err) notice(err);
    drawAll();
  }
});

/* ------------------------------ autosave ------------------------------ */
function autosave() { try { LS.set('wh40k.save', APP.game.serialise()); } catch {} }
$('#btn-resume').onclick = () => {
  const s = LS.get('wh40k.save', null);
  if (!s) return alert('No saved battle found.');
  try {
    APP.game = Game.deserialise(s);
    startBattleUI();
  } catch (e) { alert('Could not load the saved battle: ' + e.message); }
};

/* =====================================================================
   COMPENDIUM SCREEN
   Browses data/compendium/ — every datasheet in every faction, with the
   full wargear option tree. Selecting options filters the weapons that
   come across when you add the unit to an army, so a Crisis team you
   build with fusion blasters arrives carrying fusion blasters.
   ===================================================================== */
const CX = { slug: null, units: [], sel: null, unit: null, picks: new Set(), models: null, q: '' };

async function openCompendium() {
  const badge = $('#cx-status');
  badge.textContent = 'loading…';
  const st = await COMP.loadIndex();
  if (st !== 'ok') {
    badge.textContent = 'unavailable';
    badge.className = 'mfm-badge warn';
    $('#cx-list').innerHTML = `<div class="cx-empty">
      <b>Compendium data not found.</b><br><br>
      ${st === 'blocked'
        ? 'The page is open from the filesystem, so the browser will not let it read the data files.<br>Run <code>python serve.py</code> and open <code>http://localhost:8000</code>.'
        : 'Build it once with:<br><code>python tools/build_compendium.py</code><br><br>It pulls the 11th-edition catalogues from BSData and writes <code>data/compendium/</code> (~20 MB, gitignored).'}
      </div>`;
    return;
  }
  badge.className = 'mfm-badge ok';
  badge.textContent = `${COMP.factions.length} factions · ${COMP.unitCount} datasheets`;
  $('#cx-slot').value = APP.slot;
  renderCxFactions();
  if (!CX.slug && !CX.q) {
    // "... Library" files hold shared content the army catalogues import; open
    // on a real army instead so the first thing you see is a playable faction.
    const first = COMP.factions.slice().sort((a, b) => a.name.localeCompare(b.name))
      .find(f => !/library/i.test(f.slug)) || COMP.factions[0];
    selectCxFaction(first.slug);
  }
}

function renderCxFactions() {
  const box = $('#cx-factions'); box.innerHTML = '';
  $('#cx-faction-count').textContent = `(${COMP.factions.length})`;
  // "... Library" catalogues hold shared content the army books import; they are
  // browsable but belong at the bottom, under the armies you actually play.
  const ordered = COMP.factions.slice().sort((a, b) =>
    (/library/i.test(a.slug) ? 1 : 0) - (/library/i.test(b.slug) ? 1 : 0) || a.name.localeCompare(b.name));
  ordered.forEach(f => {
    const el = document.createElement('div');
    el.className = 'cx-fac' + (f.slug === CX.slug ? ' active' : '');
    el.innerHTML = `<span class="n">${esc(f.name)}</span><span class="c">${f.units}</span>`;
    el.onclick = () => { $('#cx-search').value = ''; CX.q = ''; selectCxFaction(f.slug); };
    box.appendChild(el);
  });
}

async function selectCxFaction(slug) {
  CX.slug = slug; CX.q = '';
  $('#cx-list').innerHTML = '<div class="cx-empty">loading faction…</div>';
  renderCxFactions();
  let doc;
  try { doc = await COMP.faction(slug); }
  catch (e) { $('#cx-list').innerHTML = `<div class="cx-empty">Could not load ${esc(slug)}.json</div>`; return; }
  CX.units = doc.units.map(u => ({ name: u.name, slug, role: u.role, priced: !!(u.mfm && u.mfm.length) }));
  $('#cx-list-head').textContent = `${doc.faction} — ${doc.units.length} datasheets`;
  renderCxList();
}

function renderCxList() {
  const box = $('#cx-list'); box.innerHTML = '';
  if (!CX.units.length) { box.innerHTML = '<div class="cx-empty">Nothing found.</div>'; return; }
  const showFaction = CX.units.some(u => u.slug !== CX.units[0].slug) || !!CX.q;
  const facName = s => (COMP.factions.find(f => f.slug === s) || {}).name || s;
  for (const u of CX.units) {
    const el = document.createElement('div');
    el.className = 'cx-item' + (CX.sel && CX.sel.name === u.name && CX.sel.slug === u.slug ? ' sel' : '');
    el.innerHTML = `<span class="n">${esc(u.name)}</span>
      <span class="r">${esc(u.role || '')}</span>
      ${showFaction ? `<span class="f">${esc(facName(u.slug))}</span>` : ''}
      <span class="p">${u.priced ? '' : '—'}</span>`;
    el.onclick = () => openCxUnit(u);
    box.appendChild(el);
  }
}

$('#cx-search').addEventListener('input', e => {
  const q = e.target.value.trim();
  CX.q = q;
  if (!q) { if (CX.slug) selectCxFaction(CX.slug); return; }
  CX.units = COMP.search(q, 80);
  $('#cx-list-head').textContent = `Search — ${CX.units.length} result${CX.units.length === 1 ? '' : 's'}`;
  CX.slug = null; renderCxFactions(); renderCxList();
});

async function openCxUnit(ref) {
  CX.sel = ref;
  renderCxList();
  $('#cx-sheet').className = 'datasheet muted';
  $('#cx-sheet').textContent = 'loading…';
  const u = await COMP.unit(ref.slug, ref.name);
  if (!u) { $('#cx-sheet').textContent = 'Datasheet not found.'; return; }
  CX.unit = u;
  CX.picks = new Set();
  // Pre-select the default loadout: an option with a min of 1+ is always
  // carried — but only if everything above it is carried too. Without that
  // guard the "Twin pulse carbine (min 1)" inside an optional "Drones (0-2)"
  // group would tick itself even though no drone was taken.
  const preselect = (o, parentOn) => {
    const mandatory = (o.limits || []).some(l => l.type === 'min' && l.value > 0);
    const on = parentOn && mandatory;
    if (on) CX.picks.add(o.name);
    (o.options || []).forEach(c => preselect(c, on || (parentOn && !(o.limits || []).length)));
  };
  (u.options || []).forEach(o => preselect(o, true));
  CX.models = COMP.modelSizes(u)[0] || u.profiles.length || 1;
  renderCxSheet();
}

function cxOptionHtml(o, depth, picks) {
  // "min 2 max 2" reads better as "2"; "max 2" alone as "0-2"
  const mn = (o.limits || []).find(l => l.type === 'min'), mx = (o.limits || []).find(l => l.type === 'max');
  const lim = mn && mx ? (mn.value === mx.value ? `${mn.value}` : `${mn.value}-${mx.value}`)
            : mx ? `0-${mx.value}` : mn ? `${mn.value}+` : '';
  const cost = COMP.optPts(o) ? `<span class="cst">+${COMP.optPts(o)}</span>` : '';
  const id = 'cxo' + (cxOptionHtml.seq = (cxOptionHtml.seq || 0) + 1);
  const kids = (o.options || []).map(c => cxOptionHtml(c, depth + 1, picks)).join('');
  // a pure container (BattleScribe selectionEntryGroup) is a heading, not a choice
  const isGroup = (o.kind === 'group' || o.kind === 'selectionEntryGroup') &&
                  !(o.weapons || []).length && !COMP.optPts(o) && (o.options || []).length;
  if (isGroup) return `<div class="cx-grp"><div class="cx-grp-name">${esc(o.name)}${lim ? ` <span class="lim">${lim}</span>` : ''}</div>${kids}</div>`;
  return `<div class="cx-opt">
    <label class="lbl"><input type="checkbox" data-cxopt="${esc(o.name)}" id="${id}"
      ${picks.has(o.name) ? 'checked' : ''}> ${esc(o.name)}</label>
    ${cost}${lim ? `<span class="lim">${lim}</span>` : ''}
    ${kids ? `<div class="cx-grp">${kids}</div>` : ''}</div>`;
}

function renderCxSheet() {
  cxOptionHtml.seq = 0;
  const u = CX.unit, box = $('#cx-sheet');
  box.className = 'datasheet';
  const stat = (k, v) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  const profRows = u.profiles.map(p => `
    <div class="ds-name" style="font-size:12px;margin-top:6px">${esc(p.name)}</div>
    <div class="statline">${stat('M', p.m)}${stat('T', p.t)}${stat('SV', p.sv + '+')}
      ${stat('W', p.w)}${stat('LD', (p.ld || 7) + '+')}${stat('OC', p.oc == null ? 1 : p.oc)}
      ${p.inv ? stat('INV', p.inv + '+') : ''}</div>`).join('');

  const wRows = u.weapons.map(w => `
    <tr><td class="nm">${esc(w.name)}</td><td>${w.type === 'melee' ? 'Melee' : esc(w.range || '')}</td>
    <td>${esc(w.a)}</td><td>${esc(w.skill || '')}</td><td>${esc(w.s)}</td><td>${esc(w.ap)}</td><td>${esc(w.d)}</td></tr>
    ${(w.keywords || []).length ? `<tr class="kwrow"><td colspan="7">[${w.keywords.map(esc).join('] [')}]</td></tr>` : ''}`).join('');

  const sizes = COMP.modelSizes(u);
  const sizeOpts = (sizes.length ? sizes : [CX.models]).map(n =>
    `<option value="${n}"${n === CX.models ? ' selected' : ''}>${n} model${n === 1 ? '' : 's'}</option>`).join('');
  const pts = COMP.pointsFor(u, CX.models, 1);

  const tiers = (u.mfm || []).map(t => {
    const r = t.range || [1, null];
    const label = r[1] == null ? (r[0] === 1 ? '' : `${r[0]}+ of this datasheet: `) : `${r[0]}–${r[1]} of this datasheet: `;
    return label + (t.costs || []).map(c => `${c.models ? c.models + ' models ' : ''}${c.points} pts`).join(' / ');
  }).join('<br>');

  box.innerHTML = `
    <div class="ds-name">${esc(u.name)}</div>
    <div class="ds-kw">${esc(u.faction || '')}${u.role ? ' · ' + esc(u.role) : ''}</div>
    ${profRows}
    <div class="ds-kw" style="margin-top:8px">${(u.keywords || []).map(esc).join(' · ')}</div>
    ${wRows ? `<table class="wep"><tr><th>Weapon</th><th>Rng</th><th>A</th><th>Sk/Ws</th><th>S</th><th>AP</th><th>D</th></tr>${wRows}</table>` : ''}
    ${(u.abilities || []).map(a => `<div class="ability"><b>${esc(a.name)}</b>${a.text ? ' — ' + esc(a.text) : ''}</div>`).join('')}
    ${(u.options || []).length ? `<h3 style="margin-top:12px">Wargear options</h3>
      <div class="cx-opts">${u.options.map(o => cxOptionHtml(o, 0, CX.picks)).join('')}</div>` : ''}
    ${tiers ? `<div class="ability" style="margin-top:10px"><b>Points (MFM)</b> — ${tiers}</div>`
            : `<div class="nr-warn">No Munitorum points found for this datasheet — it will be added at 0 pts and you can set the value in the builder.</div>`}
    <div class="cx-add">
      <select id="cx-size">${sizeOpts}</select>
      <span class="hint" id="cx-pts">${pts == null ? '— pts' : pts + ' pts'}</span>
      <span class="hint" id="cx-msg"></span>
      <div class="spacer"></div>
      <button class="btn sm primary" id="cx-add">Add to ${esc(APP.armies[+$('#cx-slot').value].name)}</button>
    </div>`;

  $$('[data-cxopt]', box).forEach(cb => cb.onchange = () => {
    if (cb.checked) CX.picks.add(cb.dataset.cxopt); else CX.picks.delete(cb.dataset.cxopt);
  });
  $('#cx-size').onchange = e => { CX.models = +e.target.value; renderCxSheet(); };
  $('#cx-add').onclick = addCxUnit;
}

$('#cx-slot').onchange = e => { APP.slot = +e.target.value; if (CX.unit) renderCxSheet(); };

function addCxUnit() {
  const u = CX.unit; if (!u) return;
  const slot = +$('#cx-slot').value;
  const army = APP.armies[slot];
  const facLabel = u.faction || 'Compendium';
  FACTIONS[facLabel] = FACTIONS[facLabel] || [];

  // Nth-of-this-datasheet drives the MFM tier, so count what is already here.
  const nth = army.units.filter(e => {
    const d = Game.findDef(e.defId); return d && d.name === u.name;
  }).length + 1;

  const def = COMP.toDatasheet(u, { models: CX.models, nth, picks: CX.picks });
  // adding a copy can move it into a dearer MFM tier — show the price actually paid
  const bucket = FACTIONS[facLabel];
  const i = bucket.findIndex(d => d.id === def.id);
  if (i >= 0) bucket[i] = def; else bucket.push(def);

  const wasEmpty = !army.units.length;
  army.units.push({ defId: def.id, name: nth > 1 ? `${u.name} ${nth}` : u.name });
  if (wasEmpty || !army.faction) army.faction = facLabel;
  delete army.importedPoints;    // per-unit points are real now, so stop using the import total

  saveArmies(); saveImportedDatasheets();
  const total = armyPoints(army);
  const msg = $('#cx-msg');
  msg.textContent = `Added — ${army.units.length} unit${army.units.length === 1 ? '' : 's'}, ${total} pts`;
  msg.style.color = 'var(--gold)';
}

/* ------------------------------- boot ------------------------------- */
$$('.btn.tool')[0].classList.add('active');
goto('menu');
initMFM();


/* ---- who answers an army's own choices ----------------------------------------------------------
   js/armyrules.js asks a chooser each time an army has a decision of its own to make: a detachment
   stratagem, a once-a-battle ability, which Blessings to take. js/ai.js answers for both sides.
   "Ask me for" on Battle Setup puts a person in front of one side or both: a yes-or-no question
   becomes a confirm box and a list becomes a numbered prompt, each saying what the AI would have
   done. The answer has to come back before the dice are rolled, which is why these are the
   browser's own blocking boxes and not a panel. Choices with no list to pick from (which dice of
   a Blessings roll to roll again) stay with the AI. */
(function () {
  if (typeof ARMY_RULES === 'undefined' || typeof AI === 'undefined' || typeof window === 'undefined') return;
  const NAMES = {};
  (ARMY_RULES.BLESSINGS || []).forEach(b => { NAMES[b.id] = b.name; });
  const pretty = o => typeof o === 'string' ? (NAMES[o] || o.charAt(0).toUpperCase() + o.slice(1)) : String(o);
  const label = o => o == null ? 'none' : Array.isArray(o) ? (o.length ? o.map(label).join(' + ') : 'nothing') : (o.unit ? o.unit.name : (o.name || pretty(o)));
  const same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.join('|') === b.join('|'));
  const RULE = { ability: 'An ability', blessings: 'Blessings of Khorne', waaagh: 'Call the Waaagh!', katah: "Martial Ka'tah",
                 oath: 'Code Chivalric', doctrine: 'Combat Doctrines', wrath: 'Wrath of Khorne' };
  APP.asked = 0;
  ARMY_RULES.chooser = function (g, p, q) {
    const ai = AI.ruleChoice(g, p, q);
    const who = LS.get('wh40k.askMe', 'none');
    if (who === 'none' || (who !== 'both' && String(p) !== who)) return ai;
    const S = q.rule === 'strat' && ARMY_RULES.STRATS[q.id];
    const what = S ? `${S.n} — ${S.cp} CP, and you have ${g.cp[p]}`
                   : (RULE[q.rule] || q.rule) + (q.id ? ': ' + pretty(q.id) : '') + (q.kind ? ' (' + q.kind + ')' : '');
    const on = (q.unit ? '\nUnit: ' + q.unit.name : '') + (q.target ? '\nAgainst: ' + q.target.name : '') + (q.attacker ? '\nAttacked by: ' + q.attacker.name : '');
    const head = `Player ${p + 1} — round ${g.round}, ${g.phase} phase\n${what}${on}`;
    APP.asked++;
    if (Array.isArray(q.options) && q.options.length) {
      const i = q.options.findIndex(o => same(o, ai)), none = Array.isArray(q.options[0]) ? [] : null;
      const ans = window.prompt(`${head}\n\n${q.options.map((o, k) => `${k + 1}. ${label(o)}`).join('\n')}\n0. none of these\n\nThe AI would pick ${i + 1}. Type a number.`, String(i + 1));
      if (ans == null || ans === '') return ai;
      const n = parseInt(ans, 10);
      return n === 0 ? none : (q.options[n - 1] !== undefined ? q.options[n - 1] : ai);
    }
    if (typeof ai === 'boolean' || q.rule === 'strat' || q.rule === 'ability')
      return window.confirm(`${head}\n\nOK to use it, Cancel to pass. The AI would ${ai ? 'use it' : 'pass'}.`);
    return ai;
  };
})();
