/* A battle is played in the printed sequence.
 *
 * Every other suite checks a rule. This one checks the ORDER things happen in, by watching whole
 * battles (the AI against itself, army rules in full) through the engine calls they are made of:
 *
 *   07.02   five battle rounds; in each the same player goes first and the other second
 *   07.02   a turn is the Command, Movement, Shooting, Charge and Fight phases, in that order
 *   08.02   both players gain one Core Command point in every Command phase
 *   08.03   battle-shock is tested in the Command phase, after the Command points are gained
 *   09.02   a unit is selected to move once in a Movement phase, and only then
 *   10.02   units shoot one at a time: a unit's shots are not interleaved with another's
 *   11.02   a charge is rolled before it is moved, once a unit a turn, in the Charge phase
 *   12.02   every pile-in of the Fight phase comes before the first fight
 *   12.04   units that fight first fight before the rest
 *   12.07   every consolidation comes after the last fight
 *   14      primary scoring comes at the end of a Command phase or a turn, never in between
 *
 * It does not check that each choice was a good one. The armies are invented and carry ability
 * names only.
 */
const fs = require('fs'), vm = require('vm');
const ROOT = require('path').resolve(__dirname, '..');
const ARMY_RULES = require(ROOT + '/js/armyrules.js');
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN, Set, Map, WeakMap, ARMY_RULES });
for (const f of ['data.js', 'engine.js', 'ai.js'])
  vm.runInContext(fs.readFileSync(ROOT + '/js/' + f, 'utf8'), ctx, { filename: f });
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI } =
  vm.runInContext('({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS, AI })', ctx);

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const AXE = { n: 'Axe', type: 'M', a: '3', sk: 3, s: 5, ap: 1, d: '1', kw: [] };
const GUN = { n: 'Gun', type: 'R', rng: 24, a: '2', sk: 4, s: 4, ap: 0, d: '1', kw: [] };
const BIG = { n: 'Cannon', type: 'R', rng: 36, a: '3', sk: 3, s: 9, ap: 2, d: '3', kw: [] };
const F = n => ({ n, d: '', src: 'Faction' }), A = n => ({ n, d: '', src: 'Datasheet' });
const D = o => Object.assign({ role: 'Infantry', pts: 100, models: 10, base: 32, kw: ['INFANTRY'], m: 6, t: 4, sv: 3, w: 1,
                               ld: 7, oc: 2, weapons: [AXE, GUN], abilities: [] }, o);
const BK = F('Blessings of Khorne'), WG = F('Waaagh!'), WE = ['INFANTRY', 'WORLD EATERS'];
FACTIONS.__sqA = [
  D({ id: 'qa1', name: 'Zerks', kw: WE.concat('KHORNE BERZERKERS'), abilities: [BK] }),
  D({ id: 'qa2', name: 'More Zerks', kw: WE.concat('KHORNE BERZERKERS'), abilities: [BK] }),
  D({ id: 'qa3', name: 'Champion', models: 1, w: 6, kw: WE.concat('CHARACTER'), abilities: [BK, A('Fights First')] }),
  D({ id: 'qa4', name: 'Pack', models: 3, w: 3, m: 9, kw: WE, abilities: [BK] }),
  D({ id: 'qa5', name: 'Engine', models: 1, w: 14, t: 10, base: 120, m: 8, role: 'Vehicle', kw: ['VEHICLE', 'WORLD EATERS'], weapons: [BIG, AXE], abilities: [BK, A('Deadly Demise D3')] }),
];
FACTIONS.__sqB = [
  D({ id: 'qb1', name: 'Boyz', models: 20, t: 5, sv: 5, kw: ['INFANTRY', 'ORKS', 'BEAST SNAGGA'], abilities: [WG] }),
  D({ id: 'qb2', name: 'More Boyz', models: 20, t: 5, sv: 5, kw: ['INFANTRY', 'ORKS', 'BEAST SNAGGA'], abilities: [WG] }),
  D({ id: 'qb3', name: 'Boss', models: 1, w: 7, t: 6, kw: ['INFANTRY', 'ORKS', 'BEAST SNAGGA', 'CHARACTER'], abilities: [WG] }),
  D({ id: 'qb4', name: 'Wagon', models: 1, w: 16, t: 10, base: 130, m: 10, role: 'Vehicle', kw: ['VEHICLE', 'ORKS', 'WAGON'], weapons: [BIG, AXE], abilities: [WG, A('Deadly Demise D6')] }),
  D({ id: 'qb5', name: 'Shootas', models: 10, t: 5, sv: 5, kw: ['INFANTRY', 'ORKS'], weapons: [GUN, AXE], abilities: [WG] }),
];
const army = (f, det) => ({ name: f, faction: f, detachments: det, units: FACTIONS[f].map(d => ({ defId: d.id, name: d.name })) });

/** Play one battle with every traced engine call written down in order. */
function watch(seed) {
  const g = new Game({ size: 2000, rounds: 5, seed, missionId: MISSIONS[0].id, deployId: DEPLOYMENTS[0].id, layoutId: TERRAIN_LAYOUTS[0].id,
                       armyRules: 'full', slate: 'dec2026',
                       armies: [army('__sqA', ['Berzerker Warband', 'Vessels of Wrath']), army('__sqB', ['Blitz Brigade', 'Da Big Hunt'])] });
  const ev = [];
  const note = (kind, x) => ev.push(Object.assign({ kind, round: g.round, active: g.activePlayer, phase: g.phase, turn: g.turnNo || 0, cp: g.cp.slice() }, x));
  const wrap = (name, f) => { const inner = g[name]; g[name] = function (...a) { return f(inner.bind(g), a); }; };
  const refusedBy = r => (typeof r === 'string' && r) || (r && r.err);
  wrap('nextPhase', (inner, a) => { const from = g.phase, turn = g.turnNo || 0, who = g.activePlayer; const r = inner(...a); note('phase', { from, to: g.gameOver ? 'over' : g.phase, fromTurn: turn, fromActive: who }); return r; });
  wrap('startTurn', (inner, a) => { const before = g.cp.slice(); note('turnStart', { before }); const r = inner(...a); note('turnStarted', { before }); return r; });
  wrap('battleShockRoll', (inner, a) => { note('shock', { uid: a[0].uid, owner: a[0].owner }); return inner(...a); });
  wrap('tryMove', (inner, a) => { const r = inner(...a); if (!refusedBy(r)) note('move', { uid: a[0].uid, owner: a[0].owner, mode: a[3] }); return r; });
  wrap('remainStationary', (inner, a) => { const r = inner(...a); note('move', { uid: a[0].uid, owner: a[0].owner, mode: 'stay' }); return r; });
  wrap('rollCharge', (inner, a) => { const r = inner(...a); if (!refusedBy(r)) note('chargeRoll', { uid: a[0].uid, owner: a[0].owner }); return r; });
  wrap('commitCharge', (inner, a) => { const r = inner(...a); if (!refusedBy(r)) note('chargeMove', { uid: a[0].uid, owner: a[0].owner, made: !!(r && r.ok) }); return r; });
  wrap('pileIn', (inner, a) => { const was = a[0].piledIn, r = inner(...a); if (!refusedBy(r) && !was && a[0].piledIn) note('pileIn', { uid: a[0].uid }); return r; });
  wrap('consolidate', (inner, a) => { const was = a[0].consolidated, r = inner(...a); if (!refusedBy(r) && !was && a[0].consolidated) note('consolidate', { uid: a[0].uid }); return r; });
  wrap('scorePrimary', (inner, a) => { note('primary', { trigger: a[0] }); return inner(...a); });
  // shooting goes through resolveAttacks, as do the attacks of a fight; only the first kind is wanted
  wrap('resolveAttacks', (inner, a) => {
    if (!a[3] && g.phase === 'shooting' && a[0].owner === g.activePlayer && !a[0].snapShooting) note('shoot', { uid: a[0].uid, owner: a[0].owner });
    if (a[3] && g.phase === 'fight') note('fight', { uid: a[0].uid, owner: a[0].owner, step: g.fightStep });
    return inner(...a);
  });
  wrap('overrunPileIn', (inner, a) => { const r = inner(...a); if (!refusedBy(r)) note('overrun', { uid: a[0].uid }); return r; });
  wrap('markFought', (inner, a) => { note('fought', { uid: a[0].uid }); return inner(...a); });
  AI.deployAll(g);
  AI.playGame(g, { sides: [0, 1] });
  return { g, ev };
}

const SEEDS = [11, 12, 13, 14];
const games = SEEDS.map(watch);
console.log(`== ${games.length} battles, ${games.reduce((n, x) => n + x.ev.length, 0)} traced engine calls ==`);
const every = (name, test) => { const bad = []; games.forEach((x, i) => { const r = test(x); if (r) bad.push(`seed ${SEEDS[i]}: ${r}`); }); ok(!bad.length, name, bad[0]); };
const ORDER = ['command', 'movement', 'shooting', 'charge', 'fight'];

every('07.02 — five battle rounds, ten turns, the same player first in each', ({ g, ev }) => {
  const starts = ev.filter(e => e.kind === 'turnStart');
  if (starts.length !== 10) return starts.length + ' turns';
  for (let i = 0; i < 10; i++) {
    if (starts[i].round !== Math.floor(i / 2) + 1) return `turn ${i + 1} is in round ${starts[i].round}`;
    if (starts[i].active !== (i % 2 === 0 ? g.firstPlayer : 1 - g.firstPlayer)) return `turn ${i + 1} belongs to the wrong player`;
  }
  return g.gameOver ? null : 'the battle did not end';
});
every('07.02 — each turn runs Command, Movement, Shooting, Charge, Fight, in that order', ({ ev }) => {
  const ph = ev.filter(e => e.kind === 'phase');
  for (let i = 0; i < ph.length; i++) {
    const want = ORDER[i % 5];
    if (ph[i].from !== want) return `phase change ${i + 1} leaves ${ph[i].from}, expected ${want}`;
    const next = i % 5 === 4 ? (i === ph.length - 1 ? 'over' : 'command') : ORDER[i % 5 + 1];
    if (ph[i].to !== next) return `after ${ph[i].from} comes ${ph[i].to}, expected ${next}`;
  }
  return ph.length === 50 ? null : ph.length + ' phase changes';
});
every('08.02 — both players gain one Core Command point in every Command phase', ({ ev }) => {
  for (const e of ev.filter(x => x.kind === 'turnStarted')) {
    // a Warlord's own point is gained at the start of the battle round, before this, so it does not show here
    if (e.cp[0] < e.before[0] + 1 || e.cp[1] < e.before[1] + 1) return `turn ${e.turn}: ${e.before} to ${e.cp}`;
  }
  return null;
});
every('08.03 — battle-shock is tested in the Command phase after the points are gained, and for the player whose turn it is', ({ ev }) => {
  let inStart = null, tested = 0;
  for (const e of ev) {
    if (e.kind === 'turnStart') inStart = e;
    else if (e.kind === 'turnStarted') inStart = null;
    else if (e.kind === 'shock' && inStart) {
      tested++;
      if (e.owner !== e.active) return 'a unit of the other player was tested';
      if (e.cp[0] < inStart.before[0] + 1 || e.cp[1] < inStart.before[1] + 1) return 'a test was made before the Command points were gained';
    }
  }
  return null;
});
every('09.02 — a unit is selected to move once a Movement phase, its own', ({ ev }) => {
  const seen = new Set();
  for (const e of ev.filter(x => x.kind === 'move')) {
    if (e.phase !== 'movement') return `a move in the ${e.phase} phase`;
    if (e.owner !== e.active) return 'a unit moved in the other player\'s Movement phase';
    const k = e.turn + ':' + e.uid;
    if (seen.has(k)) return `unit ${e.uid} was selected to move twice in turn ${e.turn}`;
    seen.add(k);
  }
  return seen.size ? null : 'nothing moved';
});
every('10.02 — units shoot one at a time: once a unit has shot and another has started, it does not shoot again', ({ ev }) => {
  let turn = -1, done = new Set(), cur = null, n = 0;
  for (const e of ev.filter(x => x.kind === 'shoot')) {
    n++;
    if (e.turn !== turn) { turn = e.turn; done = new Set(); cur = null; }
    if (e.uid !== cur) { if (cur != null) done.add(cur); if (done.has(e.uid)) return `unit ${e.uid} shot, stopped, and shot again in turn ${e.turn}`; cur = e.uid; }
  }
  return n ? null : 'nothing shot';
});
every('11.02 — a charge is rolled, then moved; once a unit a turn; in the Charge phase', ({ ev }) => {
  const rolled = new Set(), moved = new Set();
  let n = 0;
  for (const e of ev) {
    if (e.kind === 'chargeRoll') {
      n++;
      if (e.phase !== 'charge' || e.owner !== e.active) return 'a charge rolled outside the player\'s own Charge phase';
      const k = e.turn + ':' + e.uid;
      if (rolled.has(k)) return `unit ${e.uid} rolled to charge twice in turn ${e.turn}`;
      rolled.add(k);
    } else if (e.kind === 'chargeMove') {
      const k = e.turn + ':' + e.uid;
      if (!rolled.has(k)) return `unit ${e.uid} made a charge move it had not rolled for`;
      if (moved.has(k)) return `unit ${e.uid} made two charge moves in turn ${e.turn}`;
      moved.add(k);
    }
  }
  return n ? null : 'nobody charged';
});
every('12.02, 12.07 — every pile-in comes before the first fight of the phase, every consolidation after the last', ({ ev }) => {
  const byTurn = {};
  ev.forEach((e, i) => { if (['pileIn', 'fight', 'consolidate'].includes(e.kind) && e.phase === 'fight') (byTurn[e.turn] = byTurn[e.turn] || []).push(e.kind); });
  let fights = 0;
  for (const t in byTurn) {
    const s = byTurn[t], first = s.indexOf('fight'), last = s.lastIndexOf('fight');
    if (first < 0) continue;
    fights++;
    // an overrun fight brings its own pile-in (12.06), which the engine makes inside the fight itself
    if (s.lastIndexOf('pileIn') > first) return `turn ${t}: a pile-in after a fight`;
    if (s.indexOf('consolidate') >= 0 && s.indexOf('consolidate') < last) return `turn ${t}: a consolidation before the last fight`;
  }
  return fights ? null : 'nobody fought';
});
every('12.04 — the fights-first step is finished before the step for the rest begins', ({ ev }) => {
  const byTurn = {};
  ev.forEach(e => { if (e.kind === 'fight') (byTurn[e.turn] = byTurn[e.turn] || []).push(e.step); });
  for (const t in byTurn) {
    const s = byTurn[t];
    if (s.lastIndexOf('ff') > (s.indexOf('remaining') < 0 ? Infinity : s.indexOf('remaining'))) return `turn ${t}: ${s.join(' ')}`;
    if (s.some(x => x !== 'ff' && x !== 'remaining')) return `turn ${t}: a fight in step ${s.find(x => x !== 'ff' && x !== 'remaining')}`;
  }
  return null;
});
every('14 — a primary is scored as a Command phase ends or a turn ends, and at no other moment', ({ ev }) => {
  let n = 0;
  for (const e of ev.filter(x => x.kind === 'primary')) {
    n++;
    if (!(e.phase === 'command' || e.phase === 'fight')) return `a primary scored in the ${e.phase} phase`;
  }
  return n >= 8 ? null : n + ' scoring moments';
});

every('12.06 — an overrun pile-in is followed at once by that unit\'s own fight', ({ ev }) => {
  const f = ev.filter(e => ['overrun', 'fight', 'fought'].includes(e.kind));
  for (let i = 0; i < f.length; i++) {
    if (f[i].kind !== 'overrun') continue;
    const next = f[i + 1];
    // the unit that piled in is the next to fight, or to be marked as having had its turn
    if (!next || next.turn !== f[i].turn || next.uid !== f[i].uid || next.kind === 'overrun')
      return `turn ${f[i].turn}: unit ${f[i].uid} piled in and the next thing was ${next ? next.kind + ' by ' + next.uid : 'nothing'}`;
  }
  return null;
});

console.log('== and the same seed is the same battle, call for call ==');
{
  const a = watch(SEEDS[0]), strip = e => JSON.stringify(e.ev);
  ok(strip(a) === strip(games[0]), 'played twice from one seed, the two lists of engine calls are identical', a.ev.length + ' calls');
  ok(JSON.stringify(a.g.vp) === JSON.stringify(games[0].g.vp), 'and so is the score', a.g.vp.join('-'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
