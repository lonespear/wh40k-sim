#!/usr/bin/env node
/*
 * The rules checklist: for every army in an armies file, what the engine does with each
 * army rule, detachment rule, enhancement, unit ability and stratagem.
 *
 *   node tools/fx_report.js --file data/chop/armies.json            one block per army
 *   node tools/fx_report.js --file data/chop/armies.json --md out.md
 *
 *   modelled      read off its wording (or encoded by hand) and applied in the attack sequence
 *   approximated  applied, but simplified; the note says how
 *   decision      needs a choice or is once per battle; reported, NOT applied
 *   unread        the text talks about dice and nothing matched; this is the work queue
 *   other         no dice in it (movement, set-up, scoring); whatever the core engine does, it does
 *   played        an army or detachment rule js/armyrules.js plays, in a game created with army rules
 *                 (--rules written on the tools, the "Army rules" box on Battle Setup)
 */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const CTX = require('./engine_ctx.js');
const E = CTX.engine(['Game', 'FACTIONS'], ['data.js', 'engine.js', 'ai.js']);
let RULES = null;
try { RULES = require(path.join(ROOT, 'js', 'armyrules.js')); } catch (e) { /* the checklist then says what the army file says */ }
const A = { file: 'data/chop/armies.json' };
for (let i = 2; i < process.argv.length; i++) A[process.argv[i].replace(/^--/, '')] = process.argv[++i];
const pack = JSON.parse(fs.readFileSync(path.join(ROOT, A.file), 'utf8'));
const defs = new Map(pack.defs.map(d => [d.id, d]));
const show = f => {
  const c = Object.assign({}, f.cond || {}), bits = [];
  const e = f.eff || {};
  for (const [k, v] of Object.entries(e)) {
    if (k === 'grant') bits.push(v.map(x => '[' + x + ']').join(' '));
    else if (k === 'attPerEmbarked') bits.push(`+${v} A per embarked model (max ${e.attMax})`);
    else if (k === 'attMax') continue;
    else if (k.startsWith('rr')) bits.push(`re-roll ${k.slice(2).toLowerCase()} ${v === 1 ? 'rolls of 1' : 'rolls'}`);
    else bits.push(`${v > 0 ? '+' : ''}${v} ${{ hit: 'to hit', wound: 'to wound', ap: 'AP', dmg: 'Damage', str: 'S', att: 'A' }[k] || k}`);
  }
  const when = [];
  if (f.who === 'def') when.push('attacks against it');
  if (f.phase) when.push(f.phase === 'M' ? 'melee' : 'ranged');
  if (f.aura) when.push(`aura ${f.aura.r}" to ${f.aura.kw}`);
  if (f.weapon) when.push(`weapon: ${f.weapon}`);
  if (c.charged) when.push('after charging'); if (c.leading) when.push('while leading'); if (c.ledBy) when.push('while led by ' + c.ledBy);
  if (c.tgtKw) when.push('target is ' + c.tgtKw.join('/')); if (c.tgtNotKw) when.push('target is not ' + c.tgtNotKw.join('/'));
  if (c.tGtT) when.push('target T above own T'); if (c.sGtT) when.push('attack S above own T');
  if (c.closest) when.push('closest target' + (c.closest < 999 ? ` within ${c.closest}"` : ''));
  if (c.damaged) when.push('below starting strength'); if (c.half) when.push('below half strength'); if (c.tgtHalf) when.push('target below half strength');
  if (c.equip) when.push('if equipped with ' + c.equip.join(' and ')); if (c.charWeapon) when.push('Character models');
  return bits.join(', ') + (when.length ? ' (' + when.join('; ') + ')' : '');
};
const lines = [], totals = {};
const count = (army, s) => { totals[army] = totals[army] || {}; totals[army][s] = (totals[army][s] || 0) + 1; };
for (const [key, army] of Object.entries(pack.armies)) {
  lines.push(`\n## ${army.name}\n`);
  lines.push('| Rule | Kind | Status | What the engine does |', '| --- | --- | --- | --- |');
  for (const r of (army.rules || [])) {
    // a rule js/armyrules.js plays is reported as that, whatever the army file said of it before
    const how = RULES ? RULES.played(r.n) : null;
    const status = how ? 'played' : r.status;
    count(army.name, status);
    lines.push(`| ${r.n} | ${r.kind} rule | ${status} | ${how ? 'with army rules on: ' + how : (r.note || (r.text || '').slice(0, 140))} |`);
  }
  /* The Warlord's Command point is a faction ability on a datasheet, which the table below leaves out
     with the rest of them; it is the one such ability that is played, so it gets a row here. */
  if (RULES && RULES.WARLORD_CP) {
    const defOf = id => pack.defs.find(d => d.id === id);
    const w = (army.units || []).filter(u => u.warlord).map(u => defOf(u.defId))[0];
    const ab = w && (w.abilities || []).find(a => RULES.WARLORD_CP.includes(String(a.n).toLowerCase()));
    if (ab) {
      count(army.name, 'played');
      lines.push(`| ${ab.n} (Warlord: ${w.name}) | faction ability | played | with army rules on: ${RULES.played(ab.n)} |`);
    }
  }
  const seen = new Set();
  for (const e of army.units) {
    const d = defs.get(e.defId);
    for (const r of E.Game.fxReport(d)) {
      if (!r.src || r.src === 'Core' || r.src === 'Faction') continue;
      const k = d.sheet + '|' + r.n; if (seen.has(k)) continue; seen.add(k);
      let status = r.status, what = r.fx.map(show).join('; ');
      if (r.n === 'Sanctuary') { status = 'modelled'; what = '5+ invulnerable save against all attacks'; }
      if (status === 'decision' && what) what = 'would be: ' + what;
      if (r.note) what = (what ? what + '. ' : '') + r.note;
      // a datasheet ability or enhancement js/armyrules.js plays is reported as that
      const how = RULES ? RULES.played(String(r.n).replace(/ \((?:Aura|Once per battle[^)]*)\)$/i, '')) : null;
      if (how) { status = 'played'; what = 'with army rules on: ' + how; }
      count(army.name, status);
      lines.push(`| ${d.sheet}: ${r.n} | ${r.src === 'Enhancement' ? 'enhancement' : 'unit ability'} | ${status} | ${what} |`);
    }
  }
  for (const s of (army.stratagems || [])) {
    const how = RULES ? RULES.played(s.n) : null;
    count(army.name, how ? 'played' : 'decision');
    lines.push(`| ${s.n} (${s.cp} CP, ${s.detachment}) | stratagem | ${how ? 'played' : 'decision'} | ${how ? 'with army rules on: ' + how : 'not played'} |`);
  }
}
const cols = ['modelled', 'played', 'approximated', 'decision', 'unread', 'left out', 'other'];
const head = ['| Army | ' + cols.join(' | ') + ' |', '| --- |' + cols.map(() => ' --- |').join('')];
for (const [a, t] of Object.entries(totals)) head.push(`| ${a} | ` + cols.map(c => t[c] || 0).join(' | ') + ' |');
if (RULES) {
  lines.push('\n## Army rules: what is not played\n', '| Army | Not played |', '| --- | --- |');
  for (const x of RULES.NOT_PLAYED) lines.push(`| ${x.army} | ${x.what} |`);
}
const out = ['# Rules checklist', '', ...head, ...lines].join('\n');
if (A.md) fs.writeFileSync(A.md, out); else console.log(out);
console.log(head.join('\n'));
