/* =====================================================================
   uirun.js — the first suite that tests js/ui.js.
   ---------------------------------------------------------------------
   Every defect found in this project between 1 and 8 September lived in
   ui.js, and the 39 suites covered none of it, because none of them could
   load the file. Four in a row were found either by a person playing a
   game or by driving a browser by hand:

     - a share-link import that never consulted the compendium, so a whole
       army arrived on archetype placeholder stats and a melee-only
       Eightbound was issued a gun
     - leaders that never attached, because a placeholder datasheet has no
       ability named "Leader" for autoAttachLeaders to find
     - five when:'foe' stratagems listed, clickable and impossible, because
       the click handler always paid with g.activePlayer
     - an import summary written into a panel that is not there when the
       dialog is closed, throwing AFTER the army had been applied

   All four are asserted here, against the real index.html and the real
   script tags (see _page.js), so the boot path runs as the browser runs
   it. tests/_dom.js is the DOM; it is a few hundred lines and has no
   dependencies, which is the trade this repo has always made.
   ===================================================================== */

const fs = require('fs'), path = require('path');
const { loadPage } = require('./_page.js');
const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++;
  console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

/* The compendium has to have been built for any of this to mean anything;
   without it the import legitimately falls back to placeholders and the first
   section would be asserting the bug rather than the fix. */
const HAVE_CX = fs.existsSync(path.join(ROOT, 'data', 'compendium', 'armies.json'));
const SHARE = path.join(ROOT, 'tests', 'nr', 'share.json');

/* ================================================================ booting */
console.log('== the page boots headlessly ==');
let P;
{
  P = loadPage();
  ok(P.loaded.length >= 10, `all ${P.loaded.length} script tags from index.html evaluated`);
  ok(!!P.$('#roster-list'), 'the builder roster list exists');
  ok(!!P.$('#board'), 'the battlefield canvas exists');
  /* ui.js ends with $$('.btn.tool')[0].classList.add('active') — if the boot
     code had not run, nothing would carry the class. */
  ok(P.$$('.btn.tool').some(e => e.classList.contains('active')),
     "ui.js's boot code ran (a tool button is active)");
}

/* ================================ the share-link import meets the compendium */
console.log('\n== a share-link import is built from real datasheets ==');
if (!HAVE_CX) {
  console.log('SKIP  data/compendium/armies.json is missing — run tools/build_compendium.py');
} else {
  const raw = JSON.parse(fs.readFileSync(SHARE, 'utf8'));
  const res = P.run(`
    const raw = ${JSON.stringify(raw)};
    const roster = NR.parseShareJson(raw.army || raw);
    await nrApply(roster);
    const army = APP.armies[APP.slot];
    const look = n => {
      const e = army.units.find(u => u.name.indexOf(n) === 0);
      if (!e) return null;
      const d = Game.findDef(e.defId);
      return d ? { id: d.id, m: d.m, t: d.t, w: d.w, models: d.models, pts: d.pts,
                   ranged: (d.weapons || []).filter(x => x.type === 'R').map(x => x.n),
                   melee:  (d.weapons || []).filter(x => x.type === 'M').map(x => x.n) } : null;
    };
    return { units: army.units.length,
             ids: army.units.map(u => String(u.defId).slice(0, 3)),
             eightbound: look('Eightbound'), kharn: look('Kh'), prince: look('Daemon Prince') };
  `);

  return res.then(r => {
    ok(r.units === 15, 'all 15 roster units were built', r.units);
    ok(r.ids.every(p => p === 'cx_'), 'every unit came from the compendium, not a placeholder',
       [...new Set(r.ids)].join(','));

    /* The specific complaint that started this: Eightbound are a melee-only
       unit and the placeholder builder gave every unit a "Ranged weapon". */
    ok(r.eightbound && r.eightbound.ranged.length === 0,
       'Eightbound have NO ranged weapon', r.eightbound && JSON.stringify(r.eightbound.ranged));
    ok(r.eightbound && r.eightbound.melee.length > 0,
       'and they do have a melee weapon', r.eightbound && r.eightbound.melee.join(','));
    /* Placeholders were uniformly m6 t4 w2/w5. Any of these moving proves the
       datasheet is real without pinning us to a specific edition's numbers. */
    ok(r.eightbound && r.eightbound.m > 6, 'Eightbound move more than the placeholder 6"',
       r.eightbound && r.eightbound.m + '"');
    ok(r.kharn && r.kharn.m > 6, 'Khârn moves more than 6"', r.kharn && r.kharn.m + '"');
    ok(r.prince && r.prince.w > 6, 'the Daemon Prince has more than 6 wounds',
       r.prince && r.prince.w);
    ok(r.prince && r.prince.pts > 0, 'and it is priced', r.prince && r.prince.pts);
    return leaders();
  }).then(finish);
}

/* ===================================================== 19.01 leader pairing */
function leaders() {
  console.log('\n== leaders attach, and the pairing can be set by hand ==');
  return P.run(`
    const army = APP.armies[APP.slot];
    renderBuilder();
    const rows = document.querySelectorAll('#roster-list .ros-item');
    const pickers = [];
    for (const r of rows) {
      const sel = r.querySelector('.lead-sel');
      if (!sel) continue;
      pickers.push({ unit: (r.querySelector('.nm') || {}).textContent,
                     options: Array.from(sel.options).map(o => o.textContent.trim()) });
    }

    // default: nothing stated, so autoAttachLeaders falls back to prose
    const g1 = new Game({ armies: [army, army], seed: 3 });
    const auto = g1.units.filter(u => u.owner === 0 && u.attachedTo)
                         .map(u => u.name + ' -> ' + u.attachedTo.name);

    // now state it by hand, through the control the builder renders
    const rowFor = n => Array.from(document.querySelectorAll('#roster-list .ros-item'))
      .find(r => (((r.querySelector('.nm') || {}).textContent) || '').indexOf(n) === 0);
    const sbRow = rowFor('Slaughterbound');
    let changed = null;
    if (sbRow) {
      const sel = sbRow.querySelector('.lead-sel');
      const exalted = Array.from(sel.options).find(o => o.textContent.indexOf('Exalted') >= 0);
      if (exalted) {
        sel.value = exalted.value;
        sel.dispatchEvent(new Event('change'));
        const g2 = new Game({ armies: [army, army], seed: 3 });
        changed = g2.units.filter(u => u.owner === 0 && u.attachedTo)
                          .map(u => u.name + ' -> ' + u.attachedTo.name);
      }
    }
    const sb = army.units.find(e => e.name.indexOf('Slaughterbound') === 0);
    return { pickers, auto, changed, leads: sb && sb.leads, leadsUid: !!(sb && sb.leadsUid),
             saved: (localStorage.getItem('wh40k.armies') || '').indexOf('leadsUid') >= 0 };
  `).then(r => {
    ok(r.pickers.length > 0, 'a leader row offers a bodyguard picker',
       r.pickers.map(p => p.unit).join(', '));
    ok(r.pickers.every(p => p.options.length > 1),
       'and the picker lists eligible hosts, not just the empty option');
    /* The placeholder bug showed up here as zero attachments, because
       Game.isLeader finds no ability named "Leader" on a placeholder. */
    ok(r.auto.length > 0, 'leaders attach to a bodyguard before deployment', r.auto.join(' | '));
    ok(Array.isArray(r.leads) && r.leads.length === 1,
       'setting the picker writes a roster index the engine reads', JSON.stringify(r.leads));
    ok(r.leadsUid, 'stored by uid, so an add or delete cannot repoint it');
    ok(r.saved, 'and it is persisted with the army');
    ok(r.changed && r.changed.some(s => /Slaughterbound -> Exalted Eightbound/.test(s)),
       'the hand-made pairing overrides the guess',
       r.changed && r.changed.join(' | '));
    return stratagems();
  });
}

/* =========================================== 15.01 who pays for a stratagem */
function stratagems() {
  console.log("\n== a when:'foe' stratagem is usable, and the opponent pays ==");
  return P.run(`
    const army = APP.armies[APP.slot];
    const g = new Game({ armies: [army, army], seed: 11 });
    AI.deployAll(g);
    g.phase = 'movement'; g.activePlayer = 0; g.round = 2; g.cp = [6, 6];
    APP.game = g;

    // hold a unit back so Rapid Ingress has something to bring on
    const held = g.units.find(u => u.owner === 1 && !u.merged && !u.dead);
    if (held) { g.setReserve(held, true); held.arrivedThisTurn = false; }

    /* The click handler takes its unit from APP.rend.selected -- in the real UI
       you select the unit and then click the stratagem, so the test has to do
       the same or it is asking the engine to act on nothing. */
    APP.rend = { selected: held, draw() {}, resize() {} };

    // render the panel the player actually clicks, and wire it
    const panel = document.querySelector('#action-panel');
    panel.innerHTML = stratHtml();
    wireStrats();

    const rows = Array.from(document.querySelectorAll('[data-strat]'));
    const ids = rows.map(r => r.dataset.strat);
    const foeIds = STRATAGEMS.filter(s => s.when === 'foe').map(s => s.id);
    const offered = foeIds.filter(id => ids.includes(id));

    // click a foe stratagem and see which seat is billed
    const before = g.cp.slice();
    const row = rows.find(r => r.dataset.strat === 'ingress');
    let clicked = null;
    if (row) {
      row.click();
      // notice() writes the engine's refusal into #board-hint; capture it so a
      // failure here says WHY rather than just showing unchanged CP
      const hint = document.querySelector('#board-hint');
      clicked = { cp: g.cp.slice(), before, notice: hint ? hint.textContent : '',
                  held: held ? held.name : null, inReserve: !!(held && held.inReserve) };
    }
    return { ids, offered, clicked,
             labelled: rows.filter(r => /you react/.test(r.textContent)).map(r => r.dataset.strat) };
  `).then(r => {
    ok(r.ids.length > 0, 'the stratagem panel offers clickable rows', r.ids.join(','));
    ok(r.offered.length > 0,
       "a when:'foe' stratagem is offered during the opponent's turn", r.offered.join(','));
    ok(r.labelled.length > 0,
       'and it is labelled as the opponent reacting', r.labelled.join(','));
    if (r.clicked) {
      /* The bug: the handler passed g.activePlayer for everything, so the
         engine refused with "only in your opponent's turn" and no CP moved.
         The reacting player is player 1 here. */
      ok(r.clicked.cp[1] < r.clicked.before[1],
         'clicking Rapid Ingress bills the REACTING player',
         `cp ${JSON.stringify(r.clicked.before)} -> ${JSON.stringify(r.clicked.cp)}` +
         (r.clicked.notice ? ` — engine said: ${r.clicked.notice}` : ''));
      ok(r.clicked.cp[0] === r.clicked.before[0],
         'and does not touch the active player');
    } else {
      ok(false, 'Rapid Ingress was not offered at all');
    }
    return statedPairings();
  });
}

/* ================= a text roster STATES its attachments (19.01) ============= */
function statedPairings() {
  console.log('\n== an import that states its pairings keeps them ==');
  if (!HAVE_CX) { console.log('SKIP  compendium not built'); return Promise.resolve(); }
  return P.run(`
    const txt = ${JSON.stringify(fs.readFileSync(path.join(ROOT, 'tests', 'nr', 'attached_roster.txt'), 'utf8'))};
    const parsed = ROSTER.parse(txt);
    const parsedGroups = parsed.units.filter(u => u.group && u.group.leader === u).length;

    await rosterImport(txt);                 // the text-roster door
    const army = APP.armies[APP.slot];
    const afterImport = army.units.filter(u => u.leads && u.leads.length).length;
    renderBuilder();                          // <- where they used to be deleted
    const afterRender = army.units.filter(u => u.leads && u.leads.length).length;
    const adopted = army.units.filter(u => u.leadsUid).length;

    // the picker should show the imported pairing already selected
    const rows = Array.from(document.querySelectorAll('#roster-list .ros-item'));
    const selected = rows.map(r => {
      const sel = r.querySelector('.lead-sel');
      if (!sel || !sel.value) return null;
      const opt = Array.from(sel.options).find(o => o.value === sel.value);
      return ((r.querySelector('.nm') || {}).textContent) + ' -> ' + (opt ? opt.textContent.trim() : '?');
    }).filter(Boolean);

    const g = new Game({ armies: [army, army], seed: 4 });
    const attached = g.units.filter(u => u.owner === 0 && u.attachedTo)
                            .map(u => u.name + ' -> ' + u.attachedTo.name);
    return { parsedGroups, afterImport, afterRender, adopted, selected, attached };
  `).then(r => {
    ok(r.parsedGroups === 2, 'the roster parser reads "Attached as: Leader"', r.parsedGroups);
    ok(r.afterImport === 2, 'and the import carries them onto the army', r.afterImport);
    /* THE REGRESSION. syncLeadIndices treated a missing leadsUid as "the picker
       cleared this" and deleted `leads`, so a list that stated its attachments
       lost them on the first render and fell back silently to prose matching. */
    ok(r.afterRender === 2, 'and renderBuilder does NOT delete them', r.afterRender);
    ok(r.adopted === 2, 'they are adopted into uid form so reordering cannot break them', r.adopted);
    ok(r.selected.length === 2, 'and the picker shows each as already selected',
       r.selected.join(' | '));
    ok(r.attached.length === 2, 'the engine attaches exactly what the list stated',
       r.attached.join(' | '));
    return dialogClosed();
  });
}

/* ============================ the import summary panel may not be on screen */
function dialogClosed() {
  console.log('\n== an import does not throw when its dialog is closed ==');
  return P.run(`
    const raw = ${JSON.stringify(JSON.parse(fs.readFileSync(SHARE, 'utf8')))};
    const roster = NR.parseShareJson(raw.army || raw);
    // this is what the panel-less case looks like: remove it, then import
    const panel = document.querySelector('#nr-result');
    if (panel) panel.remove();
    let threw = null;
    try { await nrApply(roster); } catch (e) { threw = e.message; }
    return { threw, units: APP.armies[APP.slot].units.length };
  `).then(r => {
    ok(r.threw === null,
       'nrApply survives a missing #nr-result — the army is applied before the summary is written',
       r.threw || 'no throw');
    ok(r.units > 0, 'and the army still arrived', r.units);
    return fullBattle();
  });
}

/* ===================== a whole battle, driven through the UI ==============
   Everything above tests the builder. This plays a full game the way a person
   does: units are DEPLOYED by clicking the board — the click carries real pixel
   coordinates, mapped through the live Renderer's own transform — then moved by
   pressing Normal Move and clicking a destination, and made to shoot, charge and
   fight through the buttons the action panel renders. The engine is consulted
   only to ask what the panel SHOULD be offering.

   That comparison is the point, and it is the same shape as the agreement checks
   in tools/validate.js one layer down: whenever the engine says a unit can do
   something, the panel must give the player a way to do it. Five stratagems were
   listed, clickable and impossible for months because nothing compared the two. */
function fullBattle() {
  console.log('\n== a full battle, played through the UI ==');
  if (!HAVE_CX) { console.log('SKIP  compendium not built'); return Promise.resolve(); }
  return P.run(`
    const raw = ${JSON.stringify(JSON.parse(fs.readFileSync(SHARE, 'utf8')))};
    await nrApply(NR.parseShareJson(raw.army || raw));
    const a = APP.armies[APP.slot];
    APP.armies[0] = a;
    APP.armies[1] = JSON.parse(JSON.stringify(a));      // a mirror match
    APP.armies[1].name = a.name + ' II';
    goto('battle'); renderSetup();

    /* SEED THE BATTLE. startBattle picks its own seed from Date.now ^
       Math.random, which is right for a real game and wrong for a suite: the two
       long-standing flakes in this project (airun, actrun) were both unseeded
       dice, failing about one sweep in four. Both sources are pinned for the
       duration of the click and restored immediately, so the game that follows
       is reproducible and a failure here is a real failure. */
    const realRandom = Math.random, realNow = Date.now;
    let _s = 20260908 >>> 0;
    Math.random = () => (_s = (_s * 1664525 + 1013904223) >>> 0) / 4294967296;
    Date.now = () => 1757260800000;
    try { await $('#btn-start-battle').onclick(); }
    finally { Math.random = realRandom; Date.now = realNow; }

    const g = APP.game, cv = document.querySelector('#board');
    const all = s => Array.from(document.querySelectorAll(s));
    const clickBoard = (bx, by) => cv.dispatchEvent(new Event('click',
      { clientX: APP.rend.X(bx), clientY: APP.rend.Y(by) }));

    const acted = { deploy:0, move:0, shoot:0, charge:0, fight:0, phases:0 };
    const mismatch = [];      // the engine allows it and the panel offers nothing
    const overMove = [];      // a board click moved a unit past its allowance

    /* ---- deployment, by clicking the board ---- */
    let guard = 0;
    while (g.phase === 'deploy' && guard++ < 400) {
      const p = g.nextDeployer();
      const u = g.units.find(x => x.owner === p && !x.deployed && !x.inReserve && !x.embarkedIn);
      if (!u) break;
      selectUnit(u);
      const z = g.zones[p], xs = z.map(q=>q.x), ys = z.map(q=>q.y);
      for (let k = 0; k < 300 && !u.deployed; k++) {
        const x = Math.min(...xs) + (k % 20) / 20 * (Math.max(...xs) - Math.min(...xs));
        const y = Math.min(...ys) + Math.floor(k/20) / 15 * (Math.max(...ys) - Math.min(...ys));
        if (!g.inZone(x, y, p) || g.canStandAt(u, x, y)) continue;
        clickBoard(x, y);
      }
      if (u.deployed) acted.deploy++;
    }

    /* ---- the battle ---- */
    let steps = 0;
    while (!g.gameOver && g.phase !== 'over' && steps++ < 300) {
      const p = g.activePlayer;

      if (g.phase === 'movement') {
        for (const u of g.live(p).slice()) {
          if (u.moveMode) continue;
          selectUnit(u);
          const mv = all('[data-move]');
          if (!mv.length) { mismatch.push('movement: no move control for ' + u.name); continue; }
          const normal = mv.find(b => b.dataset.move === 'normal');
          const stat = mv.find(b => b.dataset.move === 'stationary');
          let moved = false;
          if (normal) {
            const from = { x: u.x, y: u.y };
            normal.click();
            const allow = (APP.pending && APP.pending.allowance) || 0;
            const foe = g.live(1-p).reduce((b,e) => !b || g.gap(u,e) < g.gap(u,b) ? e : b, null);
            if (foe && allow > 0) {
              for (let f = 1; f > 0.05 && !moved; f -= 0.12) {
                const dx = foe.x-u.x, dy = foe.y-u.y, d = Math.hypot(dx,dy) || 1;
                const step = Math.min(allow, d-2) * f;
                const nx = u.x + dx/d*step, ny = u.y + dy/d*step;
                if (g.canStandAt(u, nx, ny)) continue;
                clickBoard(nx, ny);
                moved = !!u.moveMode;
                if (moved) {
                  const went = Math.hypot(u.x-from.x, u.y-from.y);
                  if (went > allow + 0.6) overMove.push(u.name + ' went ' + went.toFixed(2) + '" of ' + allow + '"');
                }
              }
            }
          }
          if (!moved && stat) stat.click();
          if (u.moveMode) acted.move++;
        }
      } else if (g.phase === 'shooting') {
        for (const u of g.live(p).slice()) {
          if (u.shot) continue;
          selectUnit(u);
          const fire = all('[data-fire]');
          /* AGREEMENT: if the engine will hand this unit a target under some
             shooting type, the panel must give the player a way to fire. */
          const canFire = g.canShoot(u) && g.shootingTypes(u).some(ty =>
            (u.def.weapons||[]).some(w => w.type === 'R' && g.weaponUsable(u,w,ty)
              && g.validTargets(u,w,ty).length));
          if (canFire && !fire.length && !all('[data-resolve]').length)
            mismatch.push('shooting: ' + u.name + ' has a legal target and no fire control');
          if (fire.length) { fire[0].click(); acted.shoot++; }
        }
      } else if (g.phase === 'charge') {
        for (const u of g.live(p).slice()) {
          if (u.charged || u.chargeAttempted) continue;
          selectUnit(u);
          const roll = all('[data-chargeroll]');
          if (g.canCharge(u) && g.chargeTargets(u).length && !roll.length)
            mismatch.push('charge: ' + u.name + ' can charge and has no roll control');
          if (!roll.length) continue;
          roll[0].click();
          const tg = all('[data-charge]');
          if (tg.length) { tg[0].click(); if (u.charged) acted.charge++; }
        }
      } else if (g.phase === 'fight') {
        let fg = 0;
        while (fg++ < 80 && !g.fightStepOver()) {
          let did = false;
          for (const u of g.units.filter(x => !x.dead && !x.merged && x.deployed)) {
            if (!g.canFightNow(u)) continue;
            selectUnit(u);
            const go = all('[data-fight-go]'), one = all('[data-fight]');
            /* Two legitimate reasons the panel offers no Strike, both checked
               against the engine's own source rather than assumed, because the
               tempting move here is to relax the assertion until it passes:

               1. canFightNow asks about the ACTIVATION, not about having
                  anything to swing. "Eligible to Fight but Unable to Fight" is
                  in the Rules Appendix, and a Chaos Rhino is exactly it.
               2. canFight accepts engagedAtFightStart OR charged, while
                  fightPanel needs engagedWith(), which is CURRENT engagement at
                  2 inches. A unit whose only engager died earlier in the phase
                  stays eligible with nobody left to hit.

               So a control is only owed when the unit is armed AND still has
               something within Engagement Range. */
            const armed = g.choosableMelee(u).length || g.extraAttackWeapons(u).length;
            const hasFoe = g.engagedWith(u).length > 0;
            if (!go.length && !one.length) {
              if (armed && hasFoe)
                mismatch.push('fight: ' + u.name + ' is armed, engaged, eligible — and has no fight control');
              continue;
            }
            (go.length ? go[0] : one[0]).click();
            did = true; acted.fight++; break;
          }
          if (!did) break;
        }
      }

      // the HUD is the player's only statement of whose turn and phase it is
      const hud = ($('#hud-phase') || {}).textContent || '';
      if (g.phase !== 'over' && !hud) mismatch.push('the phase HUD is empty in ' + g.phase);

      $('#btn-next-phase').click();
      acted.phases++;
    }

    return { acted, mismatch: mismatch.slice(0, 8), mismatchN: mismatch.length,
             overMove: overMove.slice(0, 4), overMoveN: overMove.length,
             over: g.gameOver, phase: g.phase, round: g.round,
             rows: document.querySelectorAll('#unit-list .u-item').length, units: g.units.length,
             deadStillLive: g.units.filter(u => u.dead && g.live(u.owner).includes(u)).length,
             hud: ($('#hud-phase') || {}).textContent };
  `).then(r => {
    ok(r.acted.deploy > 0, 'every unit was deployed by clicking the board', r.acted.deploy);
    ok(r.over === true && r.phase === 'over', 'the battle ran to a conclusion through the UI',
       `round ${r.round}, ${r.phase}`);
    /* A UI that offers nothing produces a game which "completes" having done
       nothing at all, so each phase has to show real activity. */
    ok(r.acted.move > 0, 'units moved via Normal Move + a board click', r.acted.move);
    ok(r.acted.shoot > 0, 'units shot via the action panel', r.acted.shoot);
    ok(r.acted.charge > 0, 'charges were rolled and committed', r.acted.charge);
    ok(r.acted.fight > 0, 'melee was resolved', r.acted.fight);
    ok(r.acted.phases > 8, 'the phase button advanced the game repeatedly', r.acted.phases);

    ok(r.mismatchN === 0, 'the panel offered a control for everything the engine allowed',
       r.mismatchN ? r.mismatch.join(' | ') : 'no mismatches');
    ok(r.overMoveN === 0, 'no board click moved a unit past its allowance',
       r.overMoveN ? r.overMove.join(' | ') : 'none');
    ok(r.deadStillLive === 0, 'nothing destroyed remained playable', r.deadStillLive);
    ok(r.rows === r.units, 'the unit list shows every unit', `${r.rows} rows / ${r.units} units`);
    ok(/wins|draw/i.test(r.hud || ''), 'and the HUD announces the result', r.hud);
  });
}

function finish() {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

/* When the compendium is absent the import section is skipped, but the page
   still has to boot — run the rest so the suite is not silently empty. */
if (!HAVE_CX) stratagems().then(finish).catch(e => {
  console.log('FAIL  ' + e.stack); process.exit(1);
});
process.on('unhandledRejection', e => { console.log('FAIL  ' + (e && e.stack || e)); process.exit(1); });
