/* =====================================================================
   armyrules.js — the army rules, played as the game plays them
   ---------------------------------------------------------------------
   Every army has one rule that shapes how it is played, and until now none
   of them was in the game. One was approximated as "always on" in the army
   data, the rest were reported as "left out -- needs a decision each turn".
   A rule that needs a decision each turn is most of what playing an army IS:
   when to shout, which stance, which two gifts to spend the dice on. This
   file is where those live.

   It is deliberately the same shape as js/actions.js: explicit, small, one
   function per rule, rather than an interpreter. What it plays:

     WORLD EATERS     the dice rolled at the start of every battle round and
                      spent, in pairs and triples, on up to two of six gifts;
                      the extra dice earned by icons; the re-rolls a model on
                      the table allows; and a detachment's choice, each time a
                      champion fights, between reach and penetration.
     ORKS             re-rolled advances; the "riled up" state (a 5+
                      invulnerable save, every gun an Assault gun, a charge
                      after an advance); the once-a-battle war cry that riles
                      the whole army, and the leaders who rile a few units.
     ADEPTUS CUSTODES each unit readied at the start of its own Command
                      phase, and the one stance it may then spend that on;
                      the ward against mortal wounds.
     IMPERIAL KNIGHTS the oath sworn before the battle: a deed to complete
                      and a quality the army fights with; honour and the
                      command points it brings.
     SPACE MARINES    the three doctrines, each usable in one turn of the
                      battle.

   and the detachment rules of the six lists that hang off those.

   HOW IT IS WIRED. A game plays army rules only when it is created with
   `armyRules: true`; then `g.rules` holds the state and the engine calls in
   here at the moments the rules name. Without it `g.rules` is null, every
   hook in js/engine.js is behind `if (this.rules)`, no extra die is rolled,
   and every seeded game is the game it was.

   WHO HAS A RULE is read off the datasheets: a unit has the army rule if it
   lists that faction ability, which is how the rules themselves say it.

   WHO DECIDES. Each choice is put to a chooser as a question:
        ask(g, player, { rule, kind, ... })  ->  an answer, or undefined
   `g.ruleChooser` if the game has one, else ARMY_RULES.chooser (js/ai.js
   installs itself there), else the plain defaults at the bottom of this
   file. An answer that is not legal is treated as no answer.

   WHAT IS NOT HERE is listed in NOT_PLAYED, by name, so that the checklist
   tools can print it. Nothing is applied silently and nothing is dropped
   silently.

   SOURCES. The mechanics were read from the published rules for the
   edition; none of their text is reproduced here. Where a source was
   ambiguous the reading taken is stated beside the code.
   ===================================================================== */

const ARMY_RULES = (() => {

  const norm = s => String(s || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  const NAMES = {
    blessings: 'blessings of khorne', waaagh: 'waaagh!', katah: "martial ka'tah",
    aegis: 'aegis of the emperor', chivalric: 'code chivalric', doctrines: 'combat doctrines'
  };
  const DEFS = new WeakMap();
  /** Which army rules a datasheet carries, by the faction abilities it lists. */
  function rulesOf(def) {
    let s = DEFS.get(def);
    if (s) return s;
    s = {};
    const names = new Set(((def && def.abilities) || []).map(a => norm(a.n)));
    for (const k in NAMES) if (names.has(NAMES[k])) s[k] = true;
    DEFS.set(def, s);
    return s;
  }
  const has = (u, k) => !!(u && u.def && rulesOf(u.def)[k]);
  const d6 = g => 1 + Math.floor(g.rand() * 6);
  const kw = (u, k) => ((u.def && u.def.kw) || []).includes(k);
  const big = u => kw(u, 'MONSTER') || kw(u, 'VEHICLE');
  const st = (g, p) => (g.rules && g.rules.p[p]) || null;
  const det = (g, p, name) => { const s = st(g, p); return !!(s && s.det.includes(name)); };
  const onTable = u => !u.dead && u.deployed && !u.embarkedIn;
  const say = (g, p, html) => g.say('p' + p, html);
  const named = (u, n) => ((u.def && u.def.abilities) || []).some(a => norm(a.n).replace(/ \((?:aura|once per battle[^)]*)\)$/, '') === n);
  const text = u => ((u.def && u.def.abilities) || []).map(a => (a.n || '') + ' ' + (a.d || '')).join(' \n ');

  /* ------------------------------------------------------------------ state */
  function init(g, cfg, full) {
    const armies = (cfg && cfg.armies) || [];
    g.rules = { p: [0, 1].map(p => fresh(g, p, armies[p] || {})) };
    // `full`: a detachment's own stratagems and the choices on datasheets and enhancements are played too
    if (full) g.rules.full = true;
    return g.rules;
  }
  function fresh(g, p, army) {
    const mine = g.units.filter(u => u.owner === p);
    const any = k => mine.some(u => has(u, k));
    return {
      det: (army.detachments || (army.detachment ? [army.detachment] : [])).map(norm),
      blessings: any('blessings') ? { active: [], dice: [], bloodshed: 0, round: 0 } : null,
      waaagh: any('waaagh') ? { cried: false, until: -1, makari: false, huntRound: 0 } : null,
      katah: any('katah') ? {} : null,
      aegis: any('aegis') ? {} : null,
      chivalric: any('chivalric') ? { deed: null, quality: null, random: false, tyrant: null, honoured: false, lost: 0 } : null,
      doctrines: any('doctrines') ? { used: [], active: null, turn: -1 } : null
    };
  }

  /* --------------------------------------------------------------- choosing */
  /* Every answer can be written down and read back, so that a recorded battle replays whoever
     answered, a person included. g.answerLog, when there is one, collects each answer in a form
     that survives JSON; g.answerFeed, while it holds any, is read in place of asking. */
  const sameOpt = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));
  function encodeAnswer(q, a) {
    if (Array.isArray(q.options)) return { i: q.options.findIndex(o => sameOpt(o, a) || (!!o && !!a && o.unit === a)) };
    if (a && typeof a === 'object' && a.uid != null) return { u: a.uid };
    return { v: a === undefined ? null : a };
  }
  function decodeAnswer(g, q, r) {
    if (!r) return undefined;
    if ('i' in r) return r.i < 0 ? (Array.isArray(q.options && q.options[0]) ? [] : null) : (q.options || [])[r.i];
    if ('u' in r) return g.units.find(x => x.uid === r.u) || null;
    return r.v;
  }
  function ask(g, p, q) {
    let a;
    if (g.answerFeed && g.answerFeed.length) a = decodeAnswer(g, q, g.answerFeed.shift());
    else {
      const f = g.ruleChooser || api.chooser;
      if (typeof f === 'function') { try { a = f(g, p, q); } catch (e) { a = undefined; } }
      if (a === undefined) a = fallback(g, p, q);
    }
    if (g.answerLog) g.answerLog.push(encodeAnswer(q, a));
    return a;
  }

  /* =====================================================================
     WORLD EATERS
     ===================================================================== */
  /* Each gift names the dice it costs: a double, or a triple, of a value or
     higher. [count, lowest value]. The order is the order they are printed in. */
  const BLESSINGS = [
    { id: 'bloodlust',    name: 'Unbridled Bloodlust',       need: [[2, 1]] },           // +1 to charge rolls
    { id: 'invigoration', name: 'Rage-Fuelled Invigoration', need: [[2, 2]] },           // pile in and consolidate 6"
    { id: 'carnage',      name: 'Total Carnage',             need: [[2, 3]] },           // the slain may fight on a 4+
    { id: 'excellence',   name: 'Martial Excellence',        need: [[2, 4], [3, 1]] },   // melee: Sustained Hits 1
    { id: 'warpblades',   name: 'Warp Blades',               need: [[2, 5], [3, 2]] },   // melee: Lethal Hits
    { id: 'decapitating', name: 'Decapitating Strikes',      need: [[2, 6], [3, 3]] }    // melee v INFANTRY: Devastating Wounds
  ];
  const blessing = id => BLESSINGS.find(b => b.id === id);
  const faces = dice => { const c = [0, 0, 0, 0, 0, 0, 0]; for (const d of dice) c[d]++; return c; };
  /** Every {v, k} (k dice showing v) that pays for one gift with these dice. */
  function ways(cnt, b) {
    const out = [];
    for (const [k, min] of b.need) for (let v = min; v <= 6; v++) if (cnt[v] >= k) out.push({ v, k });
    return out;
  }
  /** Can these gifts all be paid for at once, no die spent twice? (At most two are ever asked.) */
  function payable(dice, ids) {
    const cnt = faces(dice), bs = ids.map(blessing);
    if (bs.some(b => !b) || new Set(ids).size !== ids.length || ids.length > 2) return false;
    if (!ids.length) return true;
    const a = ways(cnt, bs[0]);
    if (ids.length === 1) return a.length > 0;
    const b = ways(cnt, bs[1]);
    return a.some(x => b.some(y => x.v !== y.v || cnt[x.v] >= x.k + y.k));
  }
  /** Every set of gifts (none, one, or two) these dice can pay for. */
  function blessingOptions(dice) {
    const out = [[]];
    for (let i = 0; i < BLESSINGS.length; i++) {
      if (payable(dice, [BLESSINGS[i].id])) out.push([BLESSINGS[i].id]);
      for (let j = i + 1; j < BLESSINGS.length; j++)
        if (payable(dice, [BLESSINGS[i].id, BLESSINGS[j].id])) out.push([BLESSINGS[i].id, BLESSINGS[j].id]);
    }
    return out;
  }
  const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  /** Models on the table whose datasheet or enhancement lets some of the dice be rolled again. */
  function rerollers(g, p) {
    const out = [];
    for (const u of g.units) {
      if (u.owner !== p || !onTable(u)) continue;
      for (const a of (u.def.abilities || [])) {
        const m = /blessings of khorne roll[^.]*re-roll up to (\w+) of the d6/i.exec(a.d || '');
        if (m) out.push({ by: a.n, max: WORDS[m[1].toLowerCase()] || +m[1] || 0 });
      }
    }
    return out.filter(r => r.max > 0);
  }
  /** A Blessings of Khorne roll: eight dice, one more for each Bloodshed point, and the re-rolls models on the table allow. */
  function blessDice(g, p, B) {
    const extra = B.bloodshed || 0, n = 8 + extra;
    B.bloodshed = 0;
    const dice = [];
    for (let i = 0; i < n; i++) dice.push(d6(g));
    const first = dice.slice();
    for (const r of rerollers(g, p)) {
      const pick = ask(g, p, { rule: 'blessings', kind: 'reroll', dice: dice.slice(), max: r.max, by: r.by });
      const idx = [...new Set((Array.isArray(pick) ? pick : []).filter(i => Number.isInteger(i) && i >= 0 && i < dice.length))].slice(0, r.max);
      for (const i of idx) dice[i] = d6(g);
      if (idx.length) say(g, p, `${r.by}: ${idx.length} of the dice rolled again.`);
    }
    return { dice, first, extra };
  }
  function blessingsRoll(g, p) {
    const s = st(g, p), B = s && s.blessings;
    if (!B) return;
    B.active = []; B.round = g.round;
    const { dice, first, extra } = blessDice(g, p, B);
    const options = blessingOptions(dice);
    let pick = ask(g, p, { rule: 'blessings', kind: 'pick', dice: dice.slice(), options });
    if (!Array.isArray(pick) || !payable(dice, pick)) pick = [];
    B.active = pick.slice(); B.dice = dice.slice();
    say(g, p, `<b>Blessings of Khorne</b> <span class="dice">${first.slice().sort().join(' ')}${extra ? ` (${extra} from Bloodshed)` : ''}` +
      `${dice.join() !== first.join() ? ' → ' + dice.slice().sort().join(' ') : ''}</span> — ` +
      (pick.length ? pick.map(id => `<b>${blessing(id).name}</b>`).join(' and ') + ' until the end of the battle round' : 'nothing activated'));
  }
  const blessed = (g, u, id) => { const s = st(g, u.owner); return !!(s && s.blessings && has(u, 'blessings') &&
    (s.blessings.active.includes(id) || (u.allBless && (g.turnNo || 0) < u.allBless))); };

  /* ---- detachment stratagems and datasheet choices --------------------------------------------
     The engine plays the core stratagems. These are a detachment's own, and the once-a-battle
     and every-turn choices printed on datasheets and enhancements. Each is asked of the chooser
     at the moment the rule names, paid for in Command points where it costs any, and used at most
     once a phase. What a stratagem does to the dice is an effect like any other (see fx below),
     held while the unit carries the mark for this turn and phase. */
  const STRATS = {
    hack:     { n: 'Hack and Slash', cp: 1, det: 'berzerker warband' },
    resil:    { n: 'Frenzied Resilience', cp: 2, det: 'berzerker warband' },
    skulls:   { n: 'Skulls for the Skull Throne!', cp: 1, det: 'berzerker warband' },
    offering: { n: 'Blood Offering', cp: 1, det: 'berzerker warband' },
    aspire:   { n: 'Aspire to Infamy', cp: 1, det: 'vessels of wrath' },
    frenzy:   { n: 'Apoplectic Frenzy', cp: 1, det: 'berzerker warband' },
    bwrath:   { n: "Berzerker's Wrath", cp: 1, det: 'berzerker warband' },
    scorn:    { n: 'Scorn the Witch', cp: 1, det: 'vessels of wrath' },
    craven:   { n: 'Punish the Craven', cp: 1, det: 'vessels of wrath' },
    // Imperial Knights
    exile:    { n: 'Strength from Exile', cp: 1, det: 'freeblade company' },
    survivor: { n: 'Survivor of Strife', cp: 1, det: 'freeblade company' },
    tilt:     { n: 'Full Tilt', cp: 1, det: 'freeblade company' },
    noble:    { n: 'Noble Sacrifice', cp: 1, det: 'freeblade company' },
    // Space Marines
    brutal:   { n: 'Methodical Brutality', cp: 1, det: "medusa's wrath" },
    spirits:  { n: 'Spirits of Iron', cp: 1, det: "medusa's wrath" },
    animus:   { n: 'Vengeful Animus', cp: 1, det: "medusa's wrath" },
    machine:  { n: 'Power of the Machine Spirit', cp: 1, det: "medusa's wrath" },
    shadows:  { n: 'Strike from the Shadows', cp: 1, det: 'phobos shadow force' },
    snares:   { n: 'Mortis Snares', cp: 1, det: 'phobos shadow force' },
    // Adeptus Custodes
    vigil:    { n: 'Vigil Unending', cp: 2, det: 'lions of the emperor' },
    fury:     { n: 'Fury of the Emperor', cp: 1, det: 'lions of the emperor' },
    interred: { n: 'Honoured Interred', cp: 1, det: 'might of the moritoi' },
    spear:    { n: "At Spear's Length", cp: 1, det: 'solar watch' },
    grav:     { n: 'Gravimetric Grenade', cp: 1, det: 'solar watch' },
    // Orks
    bursts:   { n: 'Long, Uncontrolled Bursts', cp: 1, det: 'flyboyz' },
    headbutt: { n: "Flyin' Headbutt", cp: 1, det: 'flyboyz' },
    krunch:   { n: 'Impending Krunch', cp: 1, det: 'blitz brigade' },
    fink:     { n: "Where D'ya Fink You're Going?", cp: 1, det: 'da big hunt' },
  };
  const now = g => (g.turnNo || 0) + ':' + g.phase;
  /** 15.01: a stratagem once a phase, and one stratagem on a unit a phase, the core ones included. */
  function canStrat(g, p, id, unit) {
    const S = STRATS[id], s = st(g, p);
    return !!(g.rules && g.rules.full && s && s.det.includes(S.det) && (g.cp[p] || 0) >= S.cp && !(s.strat && s.strat[id] === now(g)) &&
              !(unit && g.stratTargets && g.stratTargets[unit.uid]));
  }
  function useStrat(g, p, id, unit, why) {
    const S = STRATS[id], s = st(g, p);
    g.cp[p] -= S.cp;
    s.strat = s.strat || {}; s.strat[id] = now(g);
    if (unit) (g.stratTargets = g.stratTargets || {})[unit.uid] = true;
    s.stratsUsed = (s.stratsUsed || 0) + 1;
    s.used = s.used || {}; s.used[id] = (s.used[id] || 0) + 1;
    say(g, p, `<b>${S.n}</b> (${S.cp} CP) — ${unit.name}${why ? ': ' + why : ''}.`);
  }
  const marked = (g, u, id) => !!(u && u.mark && u.mark[id] === now(g));
  const mark = (g, u, id) => { u.mark = u.mark || {}; u.mark[id] = now(g); };
  const yes = (g, p, q) => ask(g, p, q) === true;
  /** The objectives a unit stands on that its owner holds. */
  const heldUnder = (g, u) => (g.objectives || []).filter(o => o.held === u.owner && o.area && g.overlapsArea(u, o.area));

  /** The slain fight: a model destroyed in melee, whose unit has not fought, swings before it goes on a 4+. */
  function carnage(g, att, tgt, slain, opts) {
    if (!g.rules || !slain || (opts && opts.carnage) || att.dead || tgt.fought) return;
    if (!blessed(g, tgt, 'carnage')) return;
    let n = 0;
    const rolls = [];
    for (let i = 0; i < slain; i++) { const r = d6(g); rolls.push(r); if (r >= 4) n++; }
    say(g, tgt.owner, `<b>Total Carnage</b> — ${slain} slain in <b>${tgt.name}</b>: <span class="dice">${rolls.join(' ')}</span> — ${n} fight${n === 1 ? 's' : ''} before falling.`);
    if (!n) return;
    /* Which model died is not tracked, so each swings the unit's own best melee
       weapon (never a leader's): the per-model attacks, rolled for each. */
    const own = (tgt.def.weapons || []).filter(w => w.type === 'M' && !w.fromLeader && !/extra attacks/i.test((w.kw || []).join(' ')));
    if (!own.length) return;
    const w = own.slice().sort((a, b) => g.meleeWorth(b, att) - g.meleeWorth(a, att))[0];
    let total = 0;
    const bonus = g.fxFor(tgt, att, w, true).att || 0;
    for (let i = 0; i < n; i++) total += g.rollWeaponAttacks(w) + bonus;
    if (total > 0) g.resolveAttacks(tgt, att, [w], true, { attacks: total, carnage: true });
  }

  /* =====================================================================
     ORKS
     ===================================================================== */
  function riled(g, u) {
    if (!g.rules || !has(u, 'waaagh')) return false;
    const s = st(g, u.owner), t = g.turnNo || 0;
    return (s && s.waaagh && s.waaagh.until >= t) || (u.riledUntil != null && u.riledUntil >= t);
  }
  /* The war cry. The rule says "the Command phase", not "your": it may be
     shouted at the start of either player's, and it lasts to the end of the
     turn after. So both players are asked at the start of every turn. */
  function warCry(g, turnOf) {
    for (const p of [turnOf, 1 - turnOf]) {
      const s = st(g, p), W = s && s.waaagh;
      if (!W || W.cried) continue;
      if (!g.units.some(u => u.owner === p && !u.dead && has(u, 'waaagh'))) continue;
      if (ask(g, p, { rule: 'waaagh', kind: 'warcry', own: p === turnOf }) !== true) continue;
      W.cried = true; W.until = (g.turnNo || 0) + 1;
      say(g, p, `<b>WAAAGH!</b> — every Ork unit is riled up until the end of the next turn: a 5+ invulnerable save, every gun an Assault weapon, and a charge after an advance.`);
    }
  }
  /** Leaders who can rile a few units in their own Movement phase, read off their datasheets. */
  function rilers(g, p) {
    const s = st(g, p), W = s && s.waaagh;
    if (!W || g.phase !== 'movement' || g.activePlayer !== p) return [];
    const out = [];
    for (const u of g.units) {
      if (u.owner !== p || !onTable(u)) continue;
      for (const a of (u.def.abilities || [])) {
        const d = a.d || '';
        if (!/riled up until the start of your next turn/i.test(d)) continue;
        if (/current battle round number/i.test(d)) {
          if (!W.makari) out.push({ unit: u, kind: 'many', max: g.round, by: a.n });
        } else {
          const m = /select one friendly ([\w ]+?) unit within (\d+)"/i.exec(d);
          if (m && W.huntRound !== g.round) out.push({ unit: u, kind: 'one', max: 1, range: +m[2], kw: m[1].toUpperCase(), by: a.n });
        }
      }
    }
    return out;
  }
  function rile(g, r, targets) {
    const p = r.unit.owner, W = st(g, p).waaagh;
    if (!rilers(g, p).some(x => x.unit === r.unit && x.kind === r.kind)) return 'that ability cannot be used now';
    const ok = (targets || []).filter(t => t && t.owner === p && onTable(t) && has(t, 'waaagh') &&
      (r.kind === 'many' || (kw(t, r.kw) && (t === r.unit || g.gap(r.unit, t) <= r.range)))).slice(0, r.max);
    if (!ok.length) return 'no unit to rile';
    if (r.kind === 'many') W.makari = true; else W.huntRound = g.round;
    for (const t of ok) {
      t.riledUntil = (g.turnNo || 0) + 1;
      if (r.kind === 'one') t.battleShocked = false;
    }
    say(g, p, `<b>${r.unit.name}</b> — ${r.by.replace(/\s*\(.*$/, '')}: ${ok.map(t => `<b>${t.name}</b>`).join(', ')} riled up until the start of their next turn.`);
    return null;
  }

  /* =====================================================================
     ADEPTUS CUSTODES
     ===================================================================== */
  const KATAHS = {
    conservai: { name: 'Conservai', when: 'command' },      // not played: see NOT_PLAYED
    calistus:  { name: 'Calistus',  when: 'move' },
    salvus:    { name: 'Salvus',    when: 'shoot' },
    dacatarai: { name: 'Dacatarai', when: 'fight-start' },
    kaptaris:  { name: 'Kaptaris',  when: 'fight-start' },
    rendax:    { name: 'Rendax',    when: 'fight-select' }
  };
  const inKatah = (g, u, id) => !!(g.rules && u.katah && u.katah.id === id && u.katah.turn === (g.turnNo || 0));
  /** Spend a unit's readiness on one stance. Returns an error string, or null. */
  function useKatah(g, u, id) {
    const K = KATAHS[id];
    if (!g.rules || !K) return 'no such ka\'tah';
    if (!has(u, 'katah')) return 'this unit has no ka\'tah';
    if (!u.readied) return 'this unit is not readied';
    if (u.dead || !u.deployed) return 'this unit is not on the battlefield';
    const mine = g.activePlayer === u.owner;
    if (K.when === 'command') return 'not played';
    if (K.when === 'move' && !(mine && g.phase === 'movement' && !u.moveMode)) return 'Calistus is used when the unit is selected to move';
    if (K.when === 'shoot' && !(mine && g.phase === 'shooting')) return 'Salvus is used when the unit is selected to shoot';
    if ((K.when === 'fight-start' || K.when === 'fight-select') && g.phase !== 'fight') return 'that ka\'tah is used in the Fight phase';
    u.readied = false;
    u.katah = { id, turn: g.turnNo || 0 };
    say(g, u.owner, `<b>${u.name}</b> takes the <b>${K.name}</b> ka'tah.`);
    return null;
  }
  /** Start of the Fight phase: each readied unit that will fight may take a stance now. */
  function startFight(g) {
    if (g.rules && g.rules.full) for (const u of g.units) {
      if (!onTable(u) || u.merged || u.usedPossessed || !/possessed lord/i.test(text(u)) || !g.isEngaged(u)) continue;
      if (!yes(g, u.owner, { rule: 'ability', id: 'possessed', unit: u })) continue;
      u.usedPossessed = true; mark(g, u, 'possessed');
      say(g, u.owner, `<b>Possessed Lord</b> — ${u.name}: +3 Attacks and Devastating Wounds on its lord's weapons this phase (once per battle).`);
    }
    if (!g.rules) return;
    for (const p of [g.activePlayer, 1 - g.activePlayer]) {
      if (!st(g, p) || !st(g, p).katah) continue;
      for (const u of g.units) {
        if (u.owner !== p || !onTable(u) || !u.readied || !has(u, 'katah')) continue;
        if (!(u.engagedAtFightStart || u.charged)) continue;
        const id = ask(g, p, { rule: 'katah', kind: 'fight-start', unit: u, options: ['dacatarai', 'kaptaris'] });
        if (id === 'dacatarai' || id === 'kaptaris') useKatah(g, u, id);
      }
    }
  }

  /* =====================================================================
     IMPERIAL KNIGHTS
     ===================================================================== */
  const DEEDS = ['tyrant', 'realm', 'tally'], QUALITIES = ['valour', 'eager', 'unsullied'];
  const DEED_NAME = { tyrant: 'lay low the tyrant', realm: 'reclaim the realm', tally: 'reap a great tally' };
  const QUALITY_NAME = { valour: 'martial valour', eager: 'eager for the challenge', unsullied: 'a legacy unsullied' };
  function swearOath(g) {
    for (const p of [0, 1]) {
      const s = st(g, p), C = s && s.chivalric;
      if (!C) continue;
      let deed = ask(g, p, { rule: 'oath', kind: 'deed', options: DEEDS.concat('random') });
      let quality = ask(g, p, { rule: 'oath', kind: 'quality', options: QUALITIES.concat('random') });
      if (deed === 'random') { C.random = true; deed = DEEDS[Math.ceil(d6(g) / 2) - 1]; }
      if (quality === 'random') { C.random = true; quality = QUALITIES[Math.ceil(d6(g) / 2) - 1]; }
      C.deed = DEEDS.includes(deed) ? deed : 'realm';
      C.quality = QUALITIES.includes(quality) ? quality : 'valour';
      if (C.deed === 'tyrant') {
        const chars = g.units.filter(u => u.owner !== p && !u.dead && kw(u, 'CHARACTER'));
        const pick = ask(g, p, { rule: 'oath', kind: 'tyrant', options: chars });
        const t = chars.includes(pick) ? pick : chars[0];
        if (t) C.tyrant = t.uid; else C.deed = 'realm';
      }
      say(g, p, `<b>Code Chivalric</b> — the oath: to <b>${DEED_NAME[C.deed]}</b>` +
        (C.tyrant != null ? ` (${(g.units.find(u => u.uid === C.tyrant) || {}).name})` : '') +
        `, with <b>${QUALITY_NAME[C.quality]}</b>${C.random ? ' (left to the dice)' : ''}.`);
    }
  }
  const quality = (g, u, id) => { const s = st(g, u.owner); return !!(s && s.chivalric && s.chivalric.quality === id && has(u, 'chivalric')); };
  function honour(g, p) {
    const C = st(g, p).chivalric;
    if (C.honoured) return;
    C.honoured = true;
    const cp = C.random ? 2 : 1;
    g.cp[p] += cp;
    say(g, p, `<b>Code Chivalric</b> — the deed is done (${DEED_NAME[C.deed]}). The army is <b>Honoured</b>: +${cp} CP.`);
  }

  /* =====================================================================
     SPACE MARINES
     ===================================================================== */
  const DUTIES = ['lancer', 'errant', 'paladin'];
  const DUTY_SAYS = { lancer: 'it may charge after advancing', errant: 'it may re-roll its advance and every gun is an Assault weapon',
                      paladin: 'Lethal Hits on every weapon and Lance on its melee weapons' };
  const onDuty = (g, u, id) => !!(g.rules && g.rules.full && u.duty && u.duty.id === id && (g.turnNo || 0) - u.duty.turn < 2);
  const DOCTRINES = ['assault', 'devastator', 'tactical'];
  const DOCTRINE_SAYS = {
    assault: 'an advance does not stop a charge',
    devastator: 'every gun is an Assault weapon',
    tactical: 'a fall back does not stop shooting or a charge'
  };
  const doctrine = (g, u, id) => { const s = st(g, u.owner); return !!(s && s.doctrines && s.doctrines.active === id && has(u, 'doctrines')); };
  function selectDoctrine(g, p) {
    const s = st(g, p), D = s && s.doctrines;
    if (!D) return;
    D.active = null;
    const options = DOCTRINES.filter(d => !D.used.includes(d));
    if (!options.length) return;
    const id = ask(g, p, { rule: 'doctrine', kind: 'select', options });
    if (!options.includes(id)) return;
    D.used.push(id); D.active = id; D.turn = g.turnNo || 0;
    say(g, p, `<b>Combat Doctrines</b> — the <b>${id[0].toUpperCase() + id.slice(1)} Doctrine</b> until the next Command phase: ${DOCTRINE_SAYS[id]}.`);
  }

  /* =====================================================================
     THE MOMENTS THE ENGINE CALLS
     ===================================================================== */
  function beginBattle(g) { if (g.rules) swearOath(g); }

  /* ---- the Warlord's Command point ------------------------------------------
     One mechanic under four names. Three codexes print it as their own faction
     ability and the December 2026 update gave the rest "Strategic Commander":
     a Warlord that carries it earns its player one Command point as each
     battle round begins -- and, by the same update, nothing once that Warlord
     has been destroyed. It is read off the datasheet, so a list whose data predates
     the update pays nothing, which is what it was owed then. A Warlord that is
     in reserves or aboard a transport is not destroyed, and is paid. */
  const WARLORD_CP = ['strategic commander', 'da boss', 'aquila commander', 'transhuman strategist'];
  const warlordOf = (g, p) => g.units.find(u => u.owner === p && u.warlord) || null;
  const commands = u => !!u && (u.def.abilities || []).some(a => WARLORD_CP.includes(norm(a.n)));
  function warlordCP(g, p) {
    const w = warlordOf(g, p);
    if (!commands(w) || w.dead) return false;
    g.cp[p] += 1;
    const name = (w.def.abilities.find(a => WARLORD_CP.includes(norm(a.n))) || {}).n;
    say(g, p, `<b>${name}</b> — ${w.name} is the Warlord and is not destroyed: +1 CP.`);
    return true;
  }

  /** Start of a battle round, before the first turn of it. */
  function startRound(g) {
    if (!g.rules) return;
    for (const p of [g.firstPlayer || 0, 1 - (g.firstPlayer || 0)]) {
      warlordCP(g, p);
      const s = st(g, p);
      if (s.chivalric) s.chivalric.lost = 0;
      blessingsRoll(g, p);
    }
  }
  /** Start of a turn, which is the start of its Command phase. */
  function startTurn(g, p) {
    if (!g.rules) return;
    warCry(g, p);
    const s = st(g, p);
    if (s.blessings && g.rules.full) for (const u of g.units) {
      if (u.owner !== p || !onTable(u) || u.merged) continue;
      const t = text(u);
      if (!s.archUsed && /archslaughterer/i.test(t) && yes(g, p, { rule: 'ability', id: 'arch', unit: u })) {
        s.archUsed = true; u.allBless = (g.turnNo || 0) + 2;
        say(g, p, `<b>Archslaughterer</b> — every Blessing of Khorne is active for ${u.name} until the start of its next turn (once per battle).`);
      }
      if (/objective ravaged/i.test(t)) for (const o of heldUnder(g, u)) {
        if (o.secured === p) continue;
        o.secured = p;
        say(g, p, `<b>Objective Ravaged</b> — ${u.name} secures the objective it stands on.`);
      }
    }
    if (s.katah) for (const u of g.units) if (u.owner === p && !u.dead && has(u, 'katah')) u.readied = true;
    selectDoctrine(g, p);
    if (s.det.includes('freeblade company')) {
      for (const u of g.units) {
        if (u.owner !== p || !onTable(u) || !kw(u, 'IMPERIAL KNIGHTS')) continue;
        let healed = 0;
        for (const grp of g.constructor.ensureGroups(u)) if (grp.n > 0 && grp.cur < grp.w) { grp.cur++; healed++; }
        if (healed) { g.constructor.syncUnit(u); say(g, p, `<b>${u.name}</b> regains ${healed} wound${healed === 1 ? '' : 's'} (Knights of Legend).`); }
      }
    }
  }
  /** 08.04 — abilities used "in your Command phase": after Core CP and after battle-shock. */
  function commandAbilities(g, p) {
    const s = st(g, p);
    if (!g.rules || !g.rules.full || !s) return;
    for (const u of g.units) {
      if (u.owner !== p || !onTable(u) || !(u.leaders && u.leaders.length) || !named(u, 'rage eternal')) continue;
      const grp = g.constructor.ensureGroups(u).find(x => !x.fromLeader && x.n > 0 && x.n < x.start);
      if (!grp) continue;
      grp.n++; g.constructor.syncUnit(u);
      say(g, p, `<b>Rage Eternal</b> — one destroyed model returns to ${u.name} (${u.models} models).`);
    }
    /* A big Knight's duty, lent to one Armiger within 12" until the next Command phase. The pack
       carries what each duty does; that it is given in the Command phase, to one Armiger within
       12", one duty to an Armiger at a time, is the codex's Bondsman rule as remembered. */
    if (s.chivalric) for (const k of g.units) {
      if (k.owner !== p || !onTable(k)) continue;
      const m = (k.def.abilities || []).map(a => /^([a-z]+)'s duty \(bondsman\)$/.exec(norm(a.n))).find(Boolean);
      if (!m || !DUTIES.includes(m[1])) continue;
      const turn = g.turnNo || 0;
      const options = g.units.filter(a => a.owner === p && a !== k && onTable(a) && kw(a, 'ARMIGER') && !(a.duty && a.duty.turn === turn) && g.gap(k, a) <= 12);
      const pick = options.length ? ask(g, p, { rule: 'ability', id: 'duty', duty: m[1], unit: k, options }) : null;
      if (!pick || !options.includes(pick)) continue;
      pick.duty = { id: m[1], turn };
      say(g, p, `<b>${k.name}</b> lends ${pick.name} its duty until the next Command phase: ${DUTY_SAYS[m[1]]}.`);
    }
  }
  /** End of player p's turn. */
  function endTurn(g, p) {
    if (!g.rules) return;
    for (const q of [0, 1]) {
      const s = st(g, q), C = s && s.chivalric;
      if (!C || C.honoured) continue;
      if (C.deed === 'tyrant') {
        const t = g.units.find(u => u.uid === C.tyrant);
        if (t && t.dead) honour(g, q);
      } else if (C.deed === 'realm' && q !== p) {             // the end of the OPPONENT'S turn
        const mine = g.objectives.filter(o => !o.razed && o.held === q).length;
        const theirs = g.objectives.filter(o => !o.razed && o.held === 1 - q).length;
        if (mine > theirs) honour(g, q);
      }
    }
  }
  /** End of a battle round. */
  function endRound(g) {
    if (!g.rules) return;
    for (const q of [0, 1]) {
      const s = st(g, q), C = s && s.chivalric;
      if (C && !C.honoured && C.deed === 'tally' && C.lost > g.round) honour(g, q);
      if (s.blessings) s.blessings.active = [];
    }
  }
  function onKill(g, att, tgt) {
    if (!g.rules) return;
    const a = st(g, att.owner), d = st(g, 1 - tgt.owner);
    if (d && d.chivalric) d.chivalric.lost++;
    // an icon in the unit that made the kill earns a die for the next roll
    if (a && a.blessings && att.owner !== tgt.owner && /icon of khorne/i.test(text(att))) a.blessings.bloodshed++;
    const p = att.owner, dp = tgt.owner;
    if (a && a.blessings && p !== dp && g.phase === 'fight' && kw(att, 'WORLD EATERS') && (kw(tgt, 'CHARACTER') || kw(tgt, 'MONSTER')) &&
        canStrat(g, p, 'skulls') && BLESSINGS.some(b => !a.blessings.active.includes(b.id)) && yes(g, p, { rule: 'strat', id: 'skulls', unit: att, target: tgt })) {
      useStrat(g, p, 'skulls', att, `it destroyed ${tgt.name}`);
      const { dice } = blessDice(g, p, a.blessings);
      const options = BLESSINGS.map(b => b.id).filter(id => !a.blessings.active.includes(id) && payable(dice, [id]));
      let id = options.length ? ask(g, p, { rule: 'blessings', kind: 'one', dice: dice.slice(), options }) : null;
      if (!options.includes(id)) id = options[0] || null;
      if (id) a.blessings.active.push(id);
      say(g, p, `<b>Blessings of Khorne</b> <span class="dice">${dice.slice().sort().join(' ')}</span> — ` +
        (id ? `<b>${blessing(id).name}</b> as well, until the end of the battle round` : 'nothing more could be activated'));
    }
    const own = st(g, dp);
    if (own && p !== dp && kw(tgt, 'WORLD EATERS') && canStrat(g, dp, 'offering')) {
      const o = heldUnder(g, tgt).find(x => x.secured !== dp && !g.units.some(u => u !== tgt && u.owner === dp && onTable(u) && !u.merged && g.overlapsArea(u, x.area)));
      if (o && yes(g, dp, { rule: 'strat', id: 'offering', unit: tgt, objective: o })) {
        useStrat(g, dp, 'offering', tgt, 'the objective it died on stays held');
        o.secured = dp;
      }
    }
  }

  /* ------------------------------------------------------------ rolls, moves */
  /** The advance roll as the unit's rules leave it. */
  function advanceRoll(g, u, roll) {
    if (!g.rules) return roll;
    if (has(u, 'waaagh')) {
      if (det(g, u.owner, 'blitz brigade') && kw(u, 'WAGON')) {
        if (roll < 6) { say(g, u.owner, `<b>${u.name}</b> — Unstoppable Momentum: the advance roll is a 6.`); roll = 6; }
      } else if (roll <= 3) {
        const again = d6(g);
        say(g, u.owner, `<b>${u.name}</b> re-rolls the advance (Waaagh!): <span class="dice">${roll} → ${again}</span>`);
        roll = again; u.advanceRerolled = true;
      }
    }
    if (onDuty(g, u, 'errant') && roll <= 3 && !u.advanceRerolled) {
      const again = d6(g);
      say(g, u.owner, `<b>${u.name}</b> re-rolls the advance (Errant's Duty): <span class="dice">${roll} → ${again}</span>`);
      roll = again; u.advanceRerolled = true;
    }
    if (g.rules.full && kw(u, 'KHORNE BERZERKERS') && canStrat(g, u.owner, 'frenzy', u)) {
      const need = Math.min(...g.units.filter(o => o.owner !== u.owner && onTable(o) && !o.merged).map(o => g.gap(u, o)), 99);
      if (yes(g, u.owner, { rule: 'strat', id: 'frenzy', unit: u, need })) {
        useStrat(g, u.owner, 'frenzy', u, 'it may charge this turn though it advanced'); u.frenzyTurn = g.turnNo || 0;
      }
    }
    // no roll at all: a flat 6", or 9" for the light Knights
    if (g.rules.full && kw(u, 'IMPERIAL KNIGHTS') && canStrat(g, u.owner, 'tilt', u) && yes(g, u.owner, { rule: 'strat', id: 'tilt', unit: u })) {
      const flat = (kw(u, 'ARMIGER') || /destrier/i.test(u.def.name || '')) ? 9 : 6;
      useStrat(g, u.owner, 'tilt', u, `it advances ${flat}" without rolling`);
      return flat;
    }
    if (quality(g, u, 'eager')) roll += 1;
    return roll;
  }
  function chargeBonus(g, u) {
    if (!g.rules) return 0;
    const lust = blessed(g, u, 'bloodlust'), p = u.owner, q = 1 - p;
    let n = (lust ? 1 : 0) + (lust && g.rules.full && /battle-lust/i.test(text(u)) ? 1 : 0) + (quality(g, u, 'eager') ? 1 : 0);
    if (!g.rules.full) return n;
    // a Terminator unit that came down this turn
    if (kw(u, 'ADEPTUS CUSTODES') && kw(u, 'TERMINATOR') && u.arrivedTurnNo === (g.turnNo || 0) && canStrat(g, p, 'fury', u)) {
      const need = Math.min(...g.units.filter(o => o.owner === q && onTable(o) && !o.merged).map(o => g.gap(u, o)), 99);
      if (yes(g, p, { rule: 'strat', id: 'fury', unit: u, need })) { useStrat(g, p, 'fury', u, '+2 to its charge roll'); n += 2; }
    }
    /* The grenade is thrown at the start of the other player's Charge phase. Here that is the moment
       the first charge of the phase is rolled: the thrower chooses among every enemy unit in reach
       before any dice are seen, knowing only that one of them is about to charge. */
    const sq = st(g, q);
    if (sq && sq.gravAsked !== now(g)) {
      sq.gravAsked = now(g);
      const throwers = g.units.filter(o => o.owner === q && onTable(o) && !o.merged && kw(o, 'ADEPTUS CUSTODES') && !g.isEngaged(o) && canStrat(g, q, 'grav', o));
      const options = [];
      for (const e of g.units) {
        if (e.owner !== p || !onTable(e) || e.merged || e.chargeRoll) continue;
        const by = throwers.find(o => g.gap(o, e) <= 12 && g.hasLos(o, e));
        if (by) options.push({ unit: e, by, need: Math.min(...g.units.filter(o => o.owner === q && onTable(o) && !o.merged).map(o => g.gap(e, o)), 99) });
      }
      const pick = options.length ? ask(g, q, { rule: 'strat', id: 'grav', options }) : null;
      const hit = pick && options.find(o => o === pick || o.unit === pick);
      if (hit) { useStrat(g, q, 'grav', hit.by, `${hit.unit.name} has -1 to its charge rolls this phase`); hit.unit.gravKey = now(g); }
    }
    if (u.gravKey === now(g)) n -= 1;
    return n;
  }
  /** A charge move has ended. */
  function onCharge(g, u, targets) {
    if (!g.rules || !g.rules.full) return;
    const p = u.owner;
    if (kw(u, 'WAGON') && kw(u, 'ORKS') && canStrat(g, p, 'krunch', u)) {
      const foes = g.engagedWith(u).filter(o => o.owner !== p && !o.battleShocked);
      if (foes.length && yes(g, p, { rule: 'strat', id: 'krunch', unit: u, foes })) {
        useStrat(g, p, 'krunch', u, 'every enemy unit it is engaged with tests for battle-shock at -1');
        for (const o of foes) g.battleShockRoll(o, -1);
      }
    }
    onMoveEnd(g, u);
  }
  /** A unit has ended a move: a snared objective it has come within range of goes off. */
  function onMoveEnd(g, u) {
    if (!g.rules || !g.rules.full || u.dead) return;
    snared(g, u);
    if (!u.dead && g.phase === 'movement' && u.owner === g.activePlayer) reactions(g, u);
  }
  /* An enemy unit has ended a move in its own Movement phase: units that may answer it with a move.
     Loping Speed, as the army data words it: unengaged and within 8" of where the enemy ended, a
     Normal move of up to D6". The owner says where to; the engine rolls and moves. */
  function reactions(g, u) {
    const q = 1 - u.owner;
    for (const r of g.units) {
      if (r.owner !== q || !onTable(r) || r.merged || !named(r, 'loping speed') || g.isEngaged(r) || g.gap(r, u) > 8) continue;
      const options = [];
      const dx = r.x - u.x, dy = r.y - u.y, n = Math.hypot(dx, dy) || 1;
      options.push({ name: 'away from ' + u.name, kind: 'away', x: r.x + dx / n * 6, y: r.y + dy / n * 6 });
      let near = null;
      for (const o of g.objectives || []) {
        if (o.razed || !o.area || g.overlapsArea(r, o.area)) continue;
        const d = Math.hypot(o.x - r.x, o.y - r.y);
        if (d <= 9 && (!near || d < near.d)) near = { d, o };
      }
      if (near) options.push({ name: 'toward the nearest objective', kind: 'objective', x: near.o.x, y: near.o.y });
      options.push({ name: 'toward ' + u.name, kind: 'toward', x: u.x, y: u.y });
      const pick = ask(g, q, { rule: 'ability', id: 'loping', unit: r, mover: u, options, onObjective: (g.objectives || []).some(o => !o.razed && o.area && g.overlapsArea(r, o.area)) });
      if (!pick || !options.includes(pick)) continue;
      say(g, q, `<b>Loping Speed</b> — ${r.name} answers ${u.name}'s move.`);
      if (!g.reactionMove(r, pick.x, pick.y, 'D6')) snared(g, r);
    }
  }
  /** A unit has ended a move: a snared objective it has come within range of goes off. */
  function snared(g, u) {
    for (const o of g.objectives || []) {
      if (o.snared == null || o.snared === u.owner || !o.area || !g.overlapsArea(u, o.area)) continue;
      const r = d6(g); o.snared = null;
      if (r < 2) { say(g, 1 - u.owner, `<b>Mortis Snares</b> — ${u.name} walks onto the snared objective: <span class="dice">D6 = ${r}</span>, nothing.`); continue; }
      const n = d6(g);
      say(g, 1 - u.owner, `<b>Mortis Snares</b> — ${u.name} walks onto the snared objective: <span class="dice">D6 = ${r}</span>, ${n} mortal wound${n === 1 ? '' : 's'}.`);
      g.applyDamage(u, [], n);
      if (u.dead) { g.say('kill', `<b>${u.name}</b> is destroyed!`); return; }
    }
  }
  /** The end of a phase, before the engine moves on. */
  function endPhase(g) {
    if (!g.rules || !g.rules.full) return;
    const p = g.activePlayer;
    if (g.phase === 'charge') betrayer(g, p);
    if (g.phase === 'movement') unleash(g, 1 - p);
    returned(g);
    if (g.phase === 'movement') {
      for (const u of g.units) {
        if (u.owner !== p || !onTable(u) || u.merged || !(kw(u, 'PHOBOS') || kw(u, 'SCOUT SQUAD')) || big(u) || g.isEngaged(u)) continue;
        const o = heldUnder(g, u).find(x => x.snared == null);
        if (!o || !canStrat(g, p, 'snares', u)) continue;
        if (yes(g, p, { rule: 'strat', id: 'snares', unit: u, objective: o })) { useStrat(g, p, 'snares', u, 'the objective it holds is snared'); o.snared = p; }
        break;
      }
    }
  }
  /** The end of its own Charge phase: a unit led by the Betrayer that is not in a fight may lose one of its own to him. */
  function betrayer(g, p) {
    for (const u of g.units) {
      if (u.owner !== p || !onTable(u) || !named(u, 'the betrayer') || g.isEngaged(u)) continue;
      const grp = g.constructor.ensureGroups(u).filter(x => !x.fromLeader && x.n > 0).sort((a, b) => (a.cur < a.w ? 0 : 1) - (b.cur < b.w ? 0 : 1))[0];
      if (!grp || !(u.leaders && u.leaders.length)) continue;
      const a = d6(g), b = d6(g), ld = u.def.ld || 7;
      if (a + b >= ld) { say(g, p, `<b>The Betrayer</b> — ${u.name}, with nobody to fight: <span class="dice">${a}+${b} vs Ld ${ld}+</span>, he holds himself back.`); continue; }
      grp.n--; grp.cur = grp.w; g.constructor.syncUnit(u);
      say(g, p, `<b>The Betrayer</b> — ${u.name}, with nobody to fight: <span class="dice">${a}+${b} vs Ld ${ld}+</span>, he kills one of his own (${u.models} models left).`);
    }
  }
  /** The end of the other player's Movement phase: a war engine answers a unit set up within 12" of it. */
  function unleash(g, p) {
    const turn = g.turnNo || 0;
    for (const u of g.units) {
      if (u.owner !== p || !onTable(u) || !named(u, 'unleash wrath') || g.isEngaged(u)) continue;
      const options = g.units.filter(e => e.owner !== p && onTable(e) && !e.merged && e.arrivedTurnNo === turn && g.gap(u, e) <= 12 && g.hasLos(u, e));
      if (!options.length) continue;
      const t = ask(g, p, { rule: 'ability', id: 'unleash', unit: u, options });
      if (!t || !options.includes(t)) continue;
      const d = g.gap(u, t), weps = (u.def.weapons || []).filter(w => w.type === 'R' && (w.rng || 0) >= d);
      if (!weps.length) continue;
      say(g, p, `<b>Unleash Wrath</b> — ${u.name} shoots ${t.name} as it arrives.`);
      g.resolveAttacks(u, t, weps, false);
    }
  }
  /* A champion who does not stay down: the first time he is destroyed he is set back up at the end of
     the phase on a 2+, with 3 wounds. If the unit he led still stands he rejoins it. If it fell with
     him he stands alone where it fell, pushed clear of Engagement Range. */
  function fallen(g, u, fell) {
    for (const f of fell) {
      if (!f.def || !(f.def.abilities || []).some(a => norm(a.n) === 'berzerker frenzy')) continue;
      const s = st(g, u.owner);
      if (s.frenzied) continue;
      s.frenzied = true;
      g.rules.rising = g.rules.rising || [];
      g.rules.rising.push({ host: u.uid, leader: f.leader || null, key: now(g) });
    }
  }
  function returned(g) {
    const list = g.rules.rising;
    if (!list || !list.length) return;
    g.rules.rising = [];
    const G = g.constructor;
    for (const r of list) {
      const host = g.units.find(x => x.uid === r.host);
      if (!host) continue;
      const p = host.owner, roll = d6(g);
      if (roll < 2) { say(g, p, `<b>Berzerker Frenzy</b> — <span class="dice">D6 = ${roll}</span>: he stays down.`); continue; }
      const l = r.leader != null ? g.units.find(x => x.uid === r.leader) : null;
      const grp = G.ensureGroups(host).find(x => l ? x.fromLeader === l.uid : true);
      if (!grp) continue;
      grp.n = 1; grp.cur = Math.min(3, grp.w);
      if (l) {
        l.dead = false;
        if (!(host.leaders || []).includes(l)) { host.leaders = (host.leaders || []).concat(l); host.def = G.mergeDef(host.dead ? host.baseDef : host.def, l); }
      }
      if (host.dead) {
        host.dead = false; host.deployed = true; host.battleShocked = false;
        // clear of Engagement Range: straight away from whoever is nearest, as far as it takes
        for (let i = 0; i < 12 && g.isEngaged(host); i++) {
          const e = g.engagedWith(host)[0], dx = host.x - e.x, dy = host.y - e.y, n = Math.hypot(dx, dy) || 1;
          host.x = Math.max(1, Math.min(g.w - 1, host.x + dx / n)); host.y = Math.max(1, Math.min(g.h - 1, host.y + dy / n));
          host._pts = null; host._ptKey = null; host._spC = null; host._spF = null;
        }
      }
      G.syncUnit(host);
      say(g, p, `<b>Berzerker Frenzy</b> — <span class="dice">D6 = ${roll}</span>: he gets back up with ${grp.cur} wounds${host.models > 1 ? ', among ' + host.name : ''}.`);
    }
  }
  /** A unit is about to fall back in good order: may the other player make it a desperate escape? */
  function forceDesperate(g, u, escape) {
    if (!g.rules || !g.rules.full) return false;
    const q = 1 - u.owner, shocked = !!u.battleShocked;
    if (escape === 'desperate' && !shocked) return false;          // it chose to; nothing to force
    const b = g.engagedWith(u).find(o => o.owner === q && kw(o, 'BEAST SNAGGA') && canStrat(g, q, 'fink', o));
    if (b && (escape !== 'desperate' || big(u)) && yes(g, q, { rule: 'strat', id: 'fink', unit: b, target: u, shocked })) {
      useStrat(g, q, 'fink', b, `${u.name} must make a desperate escape`);
      u.finkKey = now(g);
      return true;
    }
    const c = g.engagedWith(u).find(o => o.owner === q && kw(o, 'WORLD EATERS') && kw(o, 'CHARACTER') && canStrat(g, q, 'craven', o));
    if (c && yes(g, q, { rule: 'strat', id: 'craven', unit: c, target: u, shocked })) {
      useStrat(g, q, 'craven', c, `${u.name} must make a desperate escape${shocked ? ', at -1 to its hazard rolls' : ''}`);
      u.cravenKey = now(g);
      return true;
    }
    return false;
  }
  /** A modifier to the hazard rolls of a desperate escape. */
  const hazardMod = (g, u) => (g.rules && u.cravenKey === now(g) && u.battleShocked) ? -1 : 0;
  /** A surge move of a fixed distance in place of the roll, or 0. */
  function surgeFlat(g, u, att) {
    if (!g.rules || !g.rules.full || u.dead || u.battleShocked || g.isEngaged(u) || !kw(u, 'KHORNE BERZERKERS')) return 0;
    const p = u.owner;
    if (g.phase !== 'shooting' || g.activePlayer === p || !canStrat(g, p, 'bwrath', u)) return 0;
    const need = Math.min(...g.units.filter(o => o.owner !== p && onTable(o) && !o.merged).map(o => g.gap(u, o)), 99);
    if (!yes(g, p, { rule: 'strat', id: 'bwrath', unit: u, attacker: att, need })) return 0;
    useStrat(g, p, 'bwrath', u, 'its surge move is 8", not rolled');
    return 8;
  }
  /** Hazard rolls beyond the usual, for a big thing dragged down as it runs. */
  function extraHazards(g, u) {
    if (!g.rules || u.finkKey !== now(g) || !big(u)) return null;
    const n = g.engagedWith(u).filter(o => o.owner !== u.owner && kw(o, 'BEAST SNAGGA')).length;
    return n ? { count: 3 * n, mod: u.battleShocked ? -1 : 0 } : null;
  }
  /** A unit falls back. */
  function onFallBack(g, u) {
    if (!g.rules || !g.rules.full) return;
    const p = u.owner;
    if (kw(u, 'ADEPTUS CUSTODES') && canStrat(g, p, 'spear', u) && yes(g, p, { rule: 'strat', id: 'spear', unit: u })) {
      useStrat(g, p, 'spear', u, 'it may still shoot this turn'); u.spearTurn = g.turnNo || 0;
    }
  }
  /** A unit has shot. A vehicle it shot at may answer. */
  function afterShot(g, att, tgt) {
    if (!g.rules || !g.rules.full || g.phase !== 'shooting' || g.activePlayer !== att.owner || !tgt || tgt.owner === att.owner) return;
    if (att.dead || !onTable(tgt) || !kw(tgt, 'ADEPTUS ASTARTES') || !kw(tgt, 'VEHICLE') || g.isEngaged(tgt)) return;
    const q = tgt.owner;
    if (!canStrat(g, q, 'machine', tgt)) return;
    const d = g.gap(tgt, att);
    const weps = (tgt.def.weapons || []).filter(w => w.type === 'R' && (w.rng || 0) >= d && !(/one shot/i.test((w.kw || []).join(' ')) && tgt.oneShotUsed && tgt.oneShotUsed[w.n]));
    if (!weps.length || !g.hasLos(tgt, att)) return;
    const half = g.constructor.fxDamaged(tgt) <= 0.5;
    if (!yes(g, q, { rule: 'strat', id: 'machine', unit: tgt, target: att, half, weapons: weps })) return;
    useStrat(g, q, 'machine', tgt, `it shoots back at ${att.name}${half ? '' : ', snap shooting'}`);
    const was = tgt.snapShooting;
    tgt.snapShooting = !half;
    g.resolveAttacks(tgt, att, weps, false);
    tgt.snapShooting = was;
  }

  /* ---- 24.08 Deadly Demise -------------------------------------------------------------------
     A destroyed model with the ability rolls a D6 once its passengers are out: on a 6 every unit
     within 6" suffers the mortal wounds the ability names, rolled for each unit. Three stratagems
     wait for this moment. The engine resolves it where the model falls, which is before any attacks
     its killer has left; with one target those attacks have nothing to hit, so nothing is lost. */
  const demiseOf = def => { for (const a of (def.abilities || [])) { const m = /deadly demise\s*((?:\d*d\d+|\d+)(?:\s*\+\s*\d+)?)/i.exec(a.n || ''); if (m) return m[1].toLowerCase().replace(/\s+/g, ''); } return null; };
  function rollX(g, X) {                 // D3, D6, D6+2, 2D6, 3D6, 2D6+6, or a number
    const m = /^(?:(\d*)d(\d+)|(\d+))(?:\+(\d+))?$/.exec(X);
    if (!m) return 1;
    let r = 0;
    if (m[3]) r = +m[3];
    else for (let i = 0, n = +(m[1] || 1); i < n; i++) r += (+m[2] === 3 ? Math.ceil(d6(g) / 2) : d6(g));
    return r + (m[4] ? +m[4] : 0);
  }
  function onDestroyed(g, u, fell) {
    if (!g.rules || !g.rules.full) return;
    if (g._attacking) { (g.rules.destroyed = g.rules.destroyed || []).push([u, fell]); return; }   // A.08
    destroyedNow(g, u, fell);
  }
  function destroyedNow(g, u, fell) {
    for (const f of fell || []) if (f.def) { const X = demiseOf(f.def); if (X) demise(g, u, f.def, X, f.n); }
    fallen(g, u, fell || []);
  }
  /** The attacking unit's attacks are resolved: now the rules of the models they destroyed (A.08). */
  function flushDestroyed(g) {
    while (g.rules && g.rules.destroyed && g.rules.destroyed.length) {
      const [u, fell] = g.rules.destroyed.shift();
      destroyedNow(g, u, fell);
    }
  }
  /** `slain` models of unit u, with datasheet def and Deadly Demise X, have just been destroyed. */
  function demise(g, u, def, X, slain) {
    const kw = (x, k) => (def.kw || []).includes(k);
    const p = u.owner, around = r => g.units.filter(o => o !== u && !o.dead && o.deployed && !o.embarkedIn && !o.merged && g.gap(u, o) <= r);
    for (let i = 0; i < slain; i++) {
      if (u.dead && kw(u, 'ORKS') && kw(u, 'AIRCRAFT') && canStrat(g, p, 'headbutt', u)) {
        const options = around(12).filter(o => o.owner !== p);
        const pick = options.length ? ask(g, p, { rule: 'strat', id: 'headbutt', unit: u, options }) : null;
        if (pick && options.includes(pick)) {
          const dice = [0, 0, 0, 0, 0, 0, 0, 0].map(() => d6(g)), n = dice.filter(v => v >= 4).length;
          useStrat(g, p, 'headbutt', u, `it comes down on ${pick.name}: <span class="dice">${dice.join(', ')}</span>, ${n} mortal wound${n === 1 ? '' : 's'}`);
          if (n) { g.applyDamage(pick, [], n); if (pick.dead) g.say('kill', `<b>${pick.name}</b> is destroyed!`); }
          continue;
        }
      }
      const near = around(6);
      let need = 6, bonus = 0, sure = false;
      if (near.length && u.dead) {
        if (kw(u, 'ADEPTUS ASTARTES') && kw(u, 'VEHICLE') && canStrat(g, p, 'animus', u) && yes(g, p, { rule: 'strat', id: 'animus', unit: u, near, X })) {
          useStrat(g, p, 'animus', u, 'its Deadly Demise roll is a 6'); sure = true;
        } else if (kw(u, 'IMPERIAL KNIGHTS') && canStrat(g, p, 'noble', u) && yes(g, p, { rule: 'strat', id: 'noble', unit: u, near, X })) {
          useStrat(g, p, 'noble', u, 'its Deadly Demise goes off on a 4+'); need = 4; bonus = kw(u, 'ARMIGER') ? 1 : 0;
        }
      }
      const r = sure ? 6 : d6(g);
      g.rules.demise = g.rules.demise || { rolls: 0, blasts: 0 };
      g.rules.demise.rolls++; if (r + bonus >= need) g.rules.demise.blasts++;
      if (r + bonus < need) { g.say('p' + p, `<b>${u.name}</b> — Deadly Demise (24.08): <span class="dice">D6 = ${r}</span>, nothing.`); continue; }
      g.say('p' + p, `<b>${u.name}</b> — Deadly Demise (24.08): <span class="dice">D6 = ${r}</span> — every unit within 6" suffers ${X.toUpperCase()} mortal wounds.`);
      for (const o of near) {
        if (o.dead) continue;
        const n = rollX(g, X);
        g.say('p' + p, `&nbsp;&nbsp;${o.name}: ${n} mortal wound${n === 1 ? '' : 's'}.`);
        g.applyDamage(o, [], n);
        if (o.dead) g.say('kill', `<b>${o.name}</b> is destroyed!`);
      }
    }
  }
  /** May the whole charge roll be made again if it reached nothing? */
  const chargeReroll = (g, u) => !!(g.rules && g.rules.full && has(u, 'blessings') && /battle-lust/i.test(text(u))) || !!(g.rules && has(u, 'waaagh') && det(g, u.owner, 'blitz brigade') && kw(u, 'WAGON'));
  /** Is the unit still eligible to charge after this kind of move? */
  function chargeAfter(g, u, mode) {
    if (!g.rules) return false;
    if (mode === 'advance') return riled(g, u) || doctrine(g, u, 'assault') || onDuty(g, u, 'lancer') || (u.frenzyTurn != null && u.frenzyTurn === (g.turnNo || 0));
    if (mode === 'fallback') return doctrine(g, u, 'tactical') || (det(g, u.owner, 'solar watch') && kw(u, 'ADEPTUS CUSTODES'));
    return false;
  }
  /** Would an advance leave this unit able to charge, through a stratagem its side can still pay for? */
  const freeAdvance = (g, u) => !!(g.rules && g.rules.full && kw(u, 'KHORNE BERZERKERS') && canStrat(g, u.owner, 'frenzy', u));
  const shootAfterFallBack = (g, u) => !!(g.rules && (doctrine(g, u, 'tactical') || (u.spearTurn != null && u.spearTurn === (g.turnNo || 0))));
  /** Does every ranged weapon the unit has count as an Assault weapon? */
  const assaultAll = (g, u) => !!(g.rules && (riled(g, u) || doctrine(g, u, 'devastator') || onDuty(g, u, 'errant')));
  function moveBonus(g, u) {
    if (!g.rules) return 0;
    let m = 0;
    if (quality(g, u, 'eager')) m += 2;
    if (inKatah(g, u, 'calistus') && det(g, u.owner, 'solar watch')) m += 2;
    // a unit led by a lord whose mount sets the pace moves at 10"
    if (g.rules.full && u.leaders && u.leaders.length && named(u, 'aggressive advance') && (u.def.m || 0) < 10) m += 10 - u.def.m;
    return m;
  }
  const pileMax = (g, u, base) => (g.rules && blessed(g, u, 'invigoration')) ? Math.max(base, 6) : base;
  const ocBonus = (g, u) => (g.rules && quality(g, u, 'unsullied')) ? 2 : 0;
  const ldBonus = (g, u) => (g.rules && quality(g, u, 'unsullied')) ? 1 : 0;
  /** The invulnerable save a unit has now. */
  function inv(g, u, base) {
    if (!g.rules || !riled(g, u)) return base || 0;
    return base ? Math.min(base, 5) : 5;
  }
  /** Feel No Pain against mortal wounds (0 = none). */
  function fnpMortal(g, u, n) {
    if (!g.rules) return 0;
    if (has(u, 'aegis')) return 5;
    if (g.rules.full && kw(u, 'WORLD EATERS') && kw(u, 'CHARACTER') && !kw(u, 'EPIC HERO')) {
      if (marked(g, u, 'scorn')) return 4;
      if (canStrat(g, u.owner, 'scorn', u) && yes(g, u.owner, { rule: 'strat', id: 'scorn', unit: u, mortals: n || 1 })) {
        useStrat(g, u.owner, 'scorn', u, 'Feel No Pain 4+ against mortal wounds this phase'); mark(g, u, 'scorn');
        return 4;
      }
    }
    if (!g.rules.full || !kw(u, 'ADEPTUS ASTARTES')) return 0;
    if (marked(g, u, 'spirits')) return 5;
    if (canStrat(g, u.owner, 'spirits', u) && yes(g, u.owner, { rule: 'strat', id: 'spirits', unit: u, mortals: n || 1 })) {
      useStrat(g, u.owner, 'spirits', u, 'Feel No Pain 5+ against mortal wounds this phase'); mark(g, u, 'spirits');
      return 5;
    }
    return 0;
  }
  /** A detachment that lets its infiltrators shoot and stay hidden: that option is always the one taken. */
  const keepsHidden = (g, u) => !!(g.rules && det(g, u.owner, 'phobos shadow force') && (kw(u, 'PHOBOS') || kw(u, 'SCOUT SQUAD')));

  /* ------------------------------------------------------------ the effects */
  const BIG = ['MONSTER', 'VEHICLE'];
  /** The dice effects an army rule gives a datasheet, in the shape js/engine.js FX reads.
      Each holds only while its `state` does, which holds() answers. */
  function fx(def) {
    const r = rulesOf(def), out = [];
    const e = (src, who, phase, cond, eff, kwReq) => out.push({ src, who, phase, aura: null, weapon: null, cond, eff, kwReq: kwReq || null, rule: true });
    if (r.blessings) {
      e('Martial Excellence', 'att', 'M', { state: 'b:excellence' }, { grant: ['Sustained Hits 1'] });
      e('Warp Blades', 'att', 'M', { state: 'b:warpblades' }, { grant: ['Lethal Hits'] });
      e('Decapitating Strikes', 'att', 'M', { state: 'b:decapitating', tgtKw: ['INFANTRY'] }, { grant: ['Devastating Wounds'] });
      e('Wrath of Khorne', 'att', 'M', { state: 'w:ap', charWeapon: true, notEpic: true }, { ap: 1 }, ['WORLD EATERS']);
      e('Wrath of Khorne', 'att', 'M', { state: 'w:cleave', charWeapon: true, notEpic: true }, { grant: ['Cleave 1'] }, ['WORLD EATERS']);
      e('Hack and Slash', 'att', 'M', { state: 's:hack' }, { ap: 1 }, ['WORLD EATERS']);
      e('Aspire to Infamy', 'att', 'M', { state: 's:aspire', charWeapon: true, notEpic: true }, { att: 1, str: 2 }, ['WORLD EATERS']);
      e('Frenzied Resilience', 'def', 'M', { state: 's:resil' }, { dmg: -1 });
      e('Possessed Lord', 'att', 'M', { state: 's:possessed', charWeapon: true }, { att: 3, grant: ['Devastating Wounds'] });
      e('Driven by Ultimate Rage', 'att', 'M', { state: 'p:rage' }, { rrHit: 1, rrWound: 1 }, ['WORLD EATERS']);
    }
    if (r.chivalric) {
      e('Strength from Exile', 'att', null, { state: 's:exile' }, { rrHit: 1, rrWound: 1 });
      e('Survivor of Strife', 'def', 'R', { state: 's:survivor', sGtT: true }, { wound: -1 });
      e("Paladin's Duty", 'att', null, { state: 'd:paladin' }, { grant: ['Lethal Hits'] }, ['ARMIGER']);
      e("Paladin's Duty", 'att', 'M', { state: 'd:paladin' }, { grant: ['Lance'] }, ['ARMIGER']);
    }
    if (r.doctrines) {
      e('Methodical Brutality', 'att', null, { state: 's:brutal' }, { grant: ['Sustained Hits 1'] });
      e('Methodical Brutality', 'att', null, { state: 's:brutal' }, { wound: 1 }, ['VEHICLE']);
      e('Strike from the Shadows', 'att', null, { state: 's:shadows' }, { str: 1, grant: ['Lethal Hits'] }, ['PHOBOS']);
    }
    if ((def.kw || []).includes('ADEPTUS CUSTODES')) {
      e('Vigil Unending', 'def', null, { state: 's:vigil' }, { dmg: -1 }, ['TERMINATOR']);
      e('Honoured Interred', 'att', null, { state: 's:interred' }, { rrHit: 1 });
    }
    if (r.waaagh) {
      e('Long, Uncontrolled Bursts', 'att', 'R', { state: 's:bursts', tgtKw: ['FLY'] }, { rrHit: 'all' });
      e('Skyborne Loons', 'att', 'R', { state: 'riled', det: 'flyboyz' }, { hit: 1 }, ['AIRCRAFT']);
      e('Skyborne Loons', 'att', 'R', { state: 'riled', det: 'flyboyz' }, { hit: 1 }, ['DEFFKOPTAS']);
    }
    if (r.katah) {
      e('Dacatarai', 'att', 'M', { state: 'k:dacatarai', tgtNotKw: BIG }, { rrHit: 1 });
      e('Kaptaris', 'def', 'M', { state: 'k:kaptaris' }, { hit: -1 });
      e('Rendax', 'att', 'M', { state: 'k:rendax', tgtKw: BIG }, { grant: ['Lethal Hits'] });
      e('Salvus', 'att', 'R', { state: 'k:salvus' }, { ignoreMods: true });
    }
    return out;
  }
  /** Does the state an effect waits on hold for this unit now? */
  function holds(g, self, c) {
    if (!g.rules) return false;
    if (c.det && !det(g, self.owner, c.det)) return false;
    const s = c.state;
    if (!s) return true;
    if (s === 'riled') return riled(g, self);
    const id = s.slice(2);
    if (s[0] === 'b') return blessed(g, self, id);
    if (s[0] === 'k') return inKatah(g, self, id);
    if (s[0] === 'd') return onDuty(g, self, id);
    if (s[0] === 'p') return !!g.rules.full && g.units.some(o => o.owner === self.owner && onTable(o) && named(o, 'driven by ultimate rage') && (o === self || g.gap(self, o) <= 6));
    if (s[0] === 'w') return !!(self.wrath && self.wrath.id === id && self.wrath.turn === (g.turnNo || 0) && self.wrath.phase === g.phase);
    if (s[0] === 's') {
      if (id === 'exile') return marked(g, self, id) && alone(g, self);
      if (id === 'vigil') return marked(g, self, id) && g.rules.attacker === self.vigilBy;
      if (id === 'interred') return g.units.some(o => o.owner === self.owner && onTable(o) && marked(g, o, id) && (o === self || g.gap(self, o) <= 6));
      return marked(g, self, id);
    }
    return false;
  }
  /** Rules this file plays in full: an "approximated" stand-in for one of them in the army data is switched off. */
  function plays(g, owner, src) {
    if (!g.rules) return false;
    const n = norm(src), s = st(g, owner);
    return (n === NAMES.blessings && !!s.blessings) || (n === 'vessels of wrath' && s.det.includes('vessels of wrath'));
  }

  /* ---------------------------------------------- selected to shoot or fight */
  /** Called once when a unit is selected to shoot or to fight, before its dice. */
  function onAttack(g, att, tgt, isMelee, opts) {
    if (!g.rules || (opts && opts.carnage)) return;
    const key = (g.turnNo || 0) + ':' + g.phase + ':' + (isMelee ? 'M' : 'R');
    g.rules.attacker = att.uid;
    if (att.selKey !== key) { att.selKey = key; selected(g, att, tgt, isMelee, key); }
    // what the player being attacked may do is asked once for each unit this one attacks
    if (tgt && tgt.owner !== att.owner && tgt.tgtKey !== key + ':' + att.uid) { tgt.tgtKey = key + ':' + att.uid; targeted(g, att, tgt, isMelee); }
  }
  /** The unit being attacked: its owner's stratagems that wait for "when an enemy unit targets". */
  function targeted(g, att, tgt, isMelee) {
    const q = tgt.owner, fight = isMelee && g.phase === 'fight', shot = !isMelee && g.phase === 'shooting' && g.activePlayer === att.owner;
    if (fight && kw(tgt, 'WORLD EATERS') && canStrat(g, q, 'resil', tgt) && yes(g, q, { rule: 'strat', id: 'resil', unit: tgt, attacker: att })) {
      useStrat(g, q, 'resil', tgt, `-1 Damage from ${att.name} and the rest this phase`); mark(g, tgt, 'resil');
    }
    if (shot && kw(tgt, 'IMPERIAL KNIGHTS') && canStrat(g, q, 'survivor', tgt) && yes(g, q, { rule: 'strat', id: 'survivor', unit: tgt, attacker: att })) {
      useStrat(g, q, 'survivor', tgt, '-1 to wound for attacks stronger than it is tough, this phase'); mark(g, tgt, 'survivor');
    }
    if ((shot || fight) && kw(tgt, 'ADEPTUS CUSTODES') && kw(tgt, 'TERMINATOR') && canStrat(g, q, 'vigil', tgt) &&
        yes(g, q, { rule: 'strat', id: 'vigil', unit: tgt, attacker: att, melee: isMelee })) {
      useStrat(g, q, 'vigil', tgt, `-1 Damage until ${att.name} has attacked`); mark(g, tgt, 'vigil'); tgt.vigilBy = att.uid;
    }
  }
  const alone = (g, u) => !g.units.some(o => o !== u && o.owner === u.owner && onTable(o) && !o.merged && g.gap(u, o) <= 9);
  /** The unit selected to shoot or fight: stances, and its owner's stratagems for this moment. */
  function selected(g, att, tgt, isMelee, key) {
    const p = att.owner, s = st(g, p);
    const fight = isMelee && g.phase === 'fight', myShot = !isMelee && g.phase === 'shooting' && g.activePlayer === p;
    // a stance that waits for this moment
    if (att.readied && has(att, 'katah')) {
      if (isMelee && g.phase === 'fight') {
        if (ask(g, p, { rule: 'katah', kind: 'fight-select', unit: att, target: tgt, options: ['rendax'] }) === 'rendax') useKatah(g, att, 'rendax');
      } else if (!isMelee && g.phase === 'shooting' && g.activePlayer === p) {
        if (ask(g, p, { rule: 'katah', kind: 'shoot', unit: att, target: tgt, options: ['salvus'], cover: !!g.hasCover(att, tgt) }) === 'salvus') useKatah(g, att, 'salvus');
      }
    }
    // a champion's choice between reach and penetration
    att.wrath = null;
    if (isMelee && s.det.includes('vessels of wrath') && kw(att, 'WORLD EATERS') && kw(att, 'CHARACTER') && !kw(att, 'EPIC HERO')) {
      const id = ask(g, p, { rule: 'wrath', kind: 'select', unit: att, target: tgt, options: ['ap', 'cleave'] });
      att.wrath = { id: id === 'cleave' ? 'cleave' : 'ap', turn: g.turnNo || 0, phase: g.phase };
    }
    const want = (id, unit, extra) => canStrat(g, p, id, unit) && yes(g, p, Object.assign({ rule: 'strat', id, unit, target: tgt }, extra));
    if (fight && kw(att, 'WORLD EATERS')) {
      if (att.charged && want('hack', att)) { useStrat(g, p, 'hack', att, '+1 AP in melee this phase'); mark(g, att, 'hack'); }
      if (kw(att, 'CHARACTER') && !kw(att, 'EPIC HERO') && want('aspire', att)) {
        useStrat(g, p, 'aspire', att, "+1 Attack and +2 Strength on its character's weapons"); mark(g, att, 'aspire');
      }
    }
    if ((fight || myShot) && tgt) {
      if (kw(att, 'IMPERIAL KNIGHTS') && alone(g, att) && want('exile', att)) {
        useStrat(g, p, 'exile', att, 're-roll hit rolls of 1 and wound rolls of 1 while no friend is within 9"'); mark(g, att, 'exile');
      }
      if (kw(att, 'ADEPTUS ASTARTES') && want('brutal', att)) {
        useStrat(g, p, 'brutal', att, 'Sustained Hits 1' + (kw(att, 'VEHICLE') ? ' and +1 to wound' : '')); mark(g, att, 'brutal');
      }
      if (kw(att, 'PHOBOS') && g.isHidden(att) && want('shadows', att)) {
        useStrat(g, p, 'shadows', att, '+1 Strength and Lethal Hits, from hiding'); mark(g, att, 'shadows');
      }
      if (kw(att, 'ADEPTUS CUSTODES') && !g.units.some(o => o.owner === p && marked(g, o, 'interred'))) {
        const dread = g.units.filter(o => o.owner === p && onTable(o) && kw(o, 'DREADNOUGHT') && (o === att || g.gap(att, o) <= 6))[0];
        if (dread && want('interred', dread, { attacker: att })) {
          useStrat(g, p, 'interred', dread, 'Custodes within 6" re-roll hit rolls of 1 this phase'); mark(g, dread, 'interred');
        }
      }
    }
    if (myShot && tgt && kw(att, 'ORKS') && (kw(att, 'AIRCRAFT') || kw(att, 'DEFFKOPTAS')) && kw(tgt, 'FLY') && want('bursts', att)) {
      useStrat(g, p, 'bursts', att, `re-roll hit rolls against ${tgt.name}, which can Fly`); mark(g, att, 'bursts');
    }
    // single re-rolls this activation carries
    const rr = { hit: 0, wound: 0, dmg: 0, any: 0, key };
    if (quality(g, att, 'valour')) { rr.hit += 1; rr.wound += 1; }
    if (s.det.includes("medusa's wrath") && kw(att, 'ADEPTUS ASTARTES')) {
      const near = g.units.some(o => o.owner === p && onTable(o) && (kw(o, 'CAANOK VAR') || kw(o, 'IRON FATHER FEIRROS')) && (o === att || g.gap(att, o) <= 6));
      if (near) { rr.hit += 1; rr.wound += 1; rr.dmg += 1; } else rr.any += 1;
    }
    att.rr = (rr.hit || rr.wound || rr.dmg || rr.any) ? rr : null;
  }
  /** The single re-rolls still unspent for this unit's current activation, or null. */
  function rerolls(g, att, isMelee) {
    if (!g.rules || !att.rr) return null;
    const key = (g.turnNo || 0) + ':' + g.phase + ':' + (isMelee ? 'M' : 'R');
    return att.rr.key === key ? att.rr : null;
  }

  /* ------------------------------------------------------------- reporting */
  /** What of each army and detachment rule is played, for the checklist (tools/fx_report.js). */
  const PLAYED = {
    'blessings of khorne': 'the roll each battle round, the six gifts and what they cost, Bloodshed dice, re-rolls by models on the table',
    'vessels of wrath': 'the choice of Cleave 1 or +1 AP each time a champion is selected to fight',
    'waaagh!': 'advance re-rolls, riled up, the once-a-battle war cry, leaders who rile units',
    'blitz brigade': 'wagons re-roll a charge that reached nothing, and their advance roll is a 6',
    'flyboyz': '+1 to hit for riled-up aircraft and Deffkoptas (the reserves allowance is not played)',
    'hack and slash': '1 CP when a unit that charged is selected to fight: +1 AP in melee',
    'aspire to infamy': "1 CP when a champion's unit is selected to fight: +1 Attack and +2 Strength on the champion",
    'frenzied resilience': '2 CP when the unit is picked as a target in the Fight phase: -1 Damage',
    'skulls for the skull throne!': '1 CP after destroying a Character or Monster in the Fight phase: a Blessings roll for one more Blessing',
    'blood offering': '1 CP when a unit dies on an objective its side holds: the objective stays held',
    'archslaughterer': 'once per battle in the Command phase: every Blessing for that unit until its next turn',
    'battle-lust': 'a charge that reached nothing is rolled again; +1 more to charge while Unbridled Bloodlust is active',
    'favoured of khorne': 'up to two dice of each Blessings roll rolled again while the bearer is on the table',
    "the blood god's favour": 'up to six dice of each Blessings roll rolled again while the model is on the table',
    'possessed lord': "once per battle at the start of a Fight phase: +3 Attacks and Devastating Wounds on the lord's weapons",
    'objective ravaged': 'an objective the unit stands on and its side holds is secured each Command phase',
    'icon of khorne': 'a Bloodshed point for each enemy unit destroyed, spent as an extra die on the next Blessings roll',
    'apoplectic frenzy': '1 CP when Khorne Berzerkers advance: they may still charge this turn',
    "berzerker's wrath": "1 CP when Khorne Berzerkers surge after being shot: 8\" in place of D6+2\"",
    'scorn the witch': '1 CP when a champion\'s unit suffers mortal wounds: Feel No Pain 4+ against them this phase',
    'punish the craven': "1 CP when an enemy unit falls back from a champion's unit: it must make a desperate escape, at -1 to its hazard rolls if battle-shocked",
    'aggressive advance': 'the unit the lord leads has a Move of 10" (moving through terrain is not played)',
    'loping speed': 'answers an enemy move that ends within 8" with a D6" move of its own, in the enemy\'s Movement phase, if it is not in combat',
    'the betrayer': 'at the end of its own Charge phase, unengaged and with a bodyguard left: a Leadership roll, and a bodyguard model destroyed if it fails',
    'berzerker frenzy': 'the first time the model is destroyed it is set back up at the end of the phase on a 2+, with 3 wounds',
    'rage eternal': 'one destroyed bodyguard model returns to the unit each Command phase while the lord leads it',
    'unleash wrath': "at the end of the other player's Movement phase it shoots one enemy unit set up within 12\" (the charge is not played)",
    'wrathful presence': 'Driven by Ultimate Rage is always the aura chosen (Overwhelming Wrath is not played)',
    'driven by ultimate rage': 'World Eaters within 6" re-roll melee hit rolls of 1 and wound rolls of 1',
    'blood surge': 'a surge move of D6+2" toward the closest enemy after losing a model to shooting (js/engine.js, 21.02)',
    "lancer's duty (bondsman)": 'lent each Command phase to one Armiger within 12": it may charge after advancing',
    "errant's duty (bondsman)": 'lent each Command phase to one Armiger within 12": advance re-rolled, every gun an Assault weapon',
    "paladin's duty (bondsman)": 'lent each Command phase to one Armiger within 12": Lethal Hits, and Lance in melee',
    "keep huntin'!": 'once a battle round in the Movement phase: one Beast Snagga unit within 6" is riled up and no longer battle-shocked',
    'makari, hoist dat banner!': 'once a battle in the Movement phase: as many Ork units as the battle round number are riled up',
    'strength from exile': '1 CP when a Knight with no friend within 9" is selected to shoot or fight: re-roll hit rolls of 1 and wound rolls of 1',
    'survivor of strife': '1 CP when a Knight is shot at: -1 to wound for attacks whose Strength beats its Toughness',
    'full tilt': '1 CP when a Knight advances: 6" with no roll, or 9" for an Armiger or a Destrier',
    'noble sacrifice': '1 CP when a Knight is destroyed: its Deadly Demise goes off on a 4+, an Armiger on a 3+',
    'methodical brutality': '1 CP when a unit is selected to shoot or fight: Sustained Hits 1, and +1 to wound for a Vehicle',
    'spirits of iron': '1 CP when a unit suffers mortal wounds: Feel No Pain 5+ against them this phase',
    'vengeful animus': '1 CP when a Vehicle is destroyed: its Deadly Demise roll is a 6',
    'power of the machine spirit': '1 CP after an enemy unit has shot an unengaged Vehicle: it shoots back, snap shooting unless at half strength',
    'strike from the shadows': '1 CP when a hidden Phobos unit is selected to shoot or fight: +1 Strength and Lethal Hits',
    'mortis snares': '1 CP at the end of the Movement phase: a held objective is snared, and the next enemy unit to end a move on it takes D6 mortal wounds on a 2+',
    'vigil unending': '2 CP when a Terminator unit is targeted: -1 Damage until that attacker has finished',
    'fury of the emperor': '1 CP when a Terminator unit that arrived this turn rolls to charge: +2',
    'honoured interred': '1 CP in the Shooting or Fight phase: Custodes within 6" of one Dreadnought re-roll hit rolls of 1',
    "at spear's length": '1 CP when a unit falls back: it may still shoot',
    'gravimetric grenade': "1 CP in the other player's Charge phase: one enemy unit within 12\" has -1 to charge (chosen as the first charge is rolled)",
    'long, uncontrolled bursts': '1 CP when a plane is selected to shoot something that can Fly: re-roll hit rolls',
    "flyin' headbutt": '1 CP when a plane is destroyed: eight dice at one enemy unit within 12", a mortal wound for each 4+, in place of Deadly Demise',
    'impending krunch': '1 CP when a Wagon ends a charge: every enemy unit it is engaged with tests for battle-shock at -1',
    "where d'ya fink you're going?": '1 CP when an enemy unit falls back from a Beast Snagga unit: it must make a desperate escape, with extra hazard rolls for a Monster or Vehicle',
    'deadly demise 1': "on a 6 when the model is destroyed, every unit within 6\" suffers that many mortal wounds (24.08)",
    'deadly demise d3': "on a 6 when the model is destroyed, every unit within 6\" suffers that many mortal wounds (24.08)",
    'deadly demise d6': "on a 6 when the model is destroyed, every unit within 6\" suffers that many mortal wounds (24.08)",
    'deadly demise d6+2': "on a 6 when the model is destroyed, every unit within 6\" suffers that many mortal wounds (24.08)",
    'strategic commander': '+1 CP at the start of each battle round while the Warlord with it is not destroyed',
    'da boss': '+1 CP at the start of each battle round while the Warlord with it is not destroyed',
    'aquila commander': '+1 CP at the start of each battle round while the Warlord with it is not destroyed',
    'transhuman strategist': '+1 CP at the start of each battle round while the Warlord with it is not destroyed',
    "martial ka'tah": 'units readied each Command phase; Calistus, Salvus, Dacatarai, Kaptaris and Rendax (Conservai is not played)',
    'solar watch': 'a charge after a fall back, and 2" of Move with Calistus',
    'code chivalric': 'the oath: three deeds, three qualities, and the command points for honour',
    'freeblade company': 'Feel No Pain 6+ and a wound regained each Command phase',
    'combat doctrines': 'the three doctrines, each in one turn of the battle',
    "medusa's wrath": 'the single re-roll each time a unit shoots or fights, and all three near the two named characters',
    'phobos shadow force': 'shooting without losing Hidden (the D6" move is not played)'
  };
  /** The checklist line for a rule by its printed name ("Detachment: Rule name" or the army rule's name), or null. */
  const played = name => {
    const k = norm(String(name).split(':')[0]);
    return PLAYED[k] || (/^deadly demise\b/.test(k) ? PLAYED['deadly demise d6']
      : /^lone operative\b/.test(k) ? 'not visible to enemy models further off than 12" (or the distance it names) unless it is part of an attached unit (24.24)'
      : /^hover\b/.test(k) ? 'taking to the skies costs it no Move (24.17)' : null);
  };
  const NOT_PLAYED = [
    { army: 'World Eaters', what: 'Angron returning on a triple 6 (Reborn in Blood)' },
    { army: 'Orks', what: 'riling aircraft by a leader arriving from reserves (Flyboss)' },
    { army: 'Orks', what: 'Flyboyz aircraft not counting toward the reserves limit' },
    { army: 'Adeptus Custodes', what: 'the Conservai ka\'tah (actions while engaged or shaken)' },
    { army: 'Adeptus Custodes', what: 'moving through models with the Calistus ka\'tah (its +2" Move in Solar Watch is played)' },
    { army: 'Adeptus Custodes', what: 'Lions of the Emperor: Terminators returning to reserves' },
    { army: 'Imperial Knights', what: 'Super-heavy Walker: moving through models and low terrain' },
    { army: 'Imperial Knights', what: 'Bondsman abilities' },
    { army: 'Space Marines', what: 'a doctrine given to one vehicle by an enhancement; Cold and Calculating' },
    { army: 'Space Marines', what: 'Phobos Shadow Force: the D6" move after shooting (staying hidden is played)' }
  ];
  /** What is in force for one player, in words, for the log and the checklist. */
  function summary(g, p) {
    const s = st(g, p);
    if (!s) return [];
    const out = [];
    if (s.blessings) out.push('Blessings of Khorne: ' + (s.blessings.active.map(id => blessing(id).name).join(', ') || 'none this round'));
    if (s.waaagh) out.push('Waaagh!: ' + (s.waaagh.until >= (g.turnNo || 0) ? 'riled up' : s.waaagh.cried ? 'war cry spent' : 'war cry in hand'));
    if (s.katah) out.push('Martial Ka\'tah: ' + g.units.filter(u => u.owner === p && !u.dead && u.readied).length + ' units readied');
    if (s.chivalric) out.push('Code Chivalric: ' + (s.chivalric.deed ? DEED_NAME[s.chivalric.deed] + ', ' + QUALITY_NAME[s.chivalric.quality] + (s.chivalric.honoured ? ' — Honoured' : '') : 'no oath yet'));
    if (s.doctrines) out.push('Combat Doctrines: ' + (s.doctrines.active || 'none') + ' (used: ' + (s.doctrines.used.join(', ') || 'none') + ')');
    return out;
  }

  /* -------------------------------------------------------------- defaults */
  /** What is chosen when nobody answers: legal, simple, and not clever. js/ai.js does better. */
  function fallback(g, p, q) {
    if (q.rule === 'blessings' && q.kind === 'reroll') return [];
    if (q.rule === 'blessings' && q.kind === 'pick') {
      const rank = ['warpblades', 'excellence', 'decapitating', 'bloodlust', 'carnage', 'invigoration'];
      const score = o => o.reduce((t, id) => t + (10 - rank.indexOf(id)), 0);
      return q.options.slice().sort((a, b) => score(b) - score(a))[0] || [];
    }
    if (q.rule === 'waaagh') return q.own && g.round >= 2;
    if (q.rule === 'katah' && q.kind === 'fight-start') return 'dacatarai';
    if (q.rule === 'katah' && q.kind === 'fight-select') return q.target && big(q.target) ? 'rendax' : null;
    if (q.rule === 'katah') return null;
    if (q.rule === 'oath' && q.kind === 'deed') return 'realm';
    if (q.rule === 'oath' && q.kind === 'quality') return 'valour';
    if (q.rule === 'oath' && q.kind === 'tyrant') return q.options[0];
    if (q.rule === 'doctrine') return null;
    if (q.rule === 'wrath') return 'ap';
    if (q.rule === 'blessings' && q.kind === 'one') return ['warpblades', 'excellence', 'decapitating', 'carnage', 'bloodlust', 'invigoration'].find(id => q.options.includes(id)) || null;
    if (q.rule === 'ability') return q.options ? q.options[0] : true;   // free, so used at the first chance
    if (q.rule === 'strat') {                                    // and keep a point back for a re-roll
      const can = (g.cp[p] || 0) >= 1 + STRATS[q.id].cp;
      return q.options ? (can ? q.options[0] : null) : can;
    }
    return null;
  }

  const api = {
    STRATS, WARLORD_CP, warlordOf, init, beginBattle, startRound, startTurn, endTurn, endRound, onKill, startFight, onAttack, rerolls, carnage,
    onDuty, onDestroyed, flushDestroyed, commandAbilities, encodeAnswer, decodeAnswer, onCharge, onMoveEnd, endPhase, forceDesperate, extraHazards, onFallBack, afterShot, hazardMod, surgeFlat, freeAdvance,
    advanceRoll, chargeBonus, chargeReroll, chargeAfter, shootAfterFallBack, assaultAll, moveBonus, pileMax, ocBonus, ldBonus,
    inv, fnpMortal, keepsHidden, fx, holds, plays, has, riled, rilers, rile, useKatah, inKatah, blessed, quality, doctrine,
    blessingOptions, payable, summary, ask, fallback,
    BLESSINGS, KATAHS, DEEDS, QUALITIES, DOCTRINES, NAMES, NOT_PLAYED, PLAYED, played,
    chooser: null
  };
  return api;
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ARMY_RULES;
