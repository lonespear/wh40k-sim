/* Headless soak test of the engine: full games, random legal actions. */
const fs = require('fs'), vm = require('vm');
const SEED = require('./_seed.js');
/* The driver's OWN sampling -- which army to build, where to deploy, which
   target to shoot -- is part of what makes a run turn out the way it does.
   Seeding the Game alone left this suite non-reproducible, so the driver draws
   from the same stream: RND is pointed at the current game's generator. */
let RND = Math.random;
const useRng = (i) => { RND = SEED.rng(i); };
const base = require('path').join(require('path').resolve(__dirname, '..'), 'js') + '/';
const ctx = vm.createContext({ console, Math, JSON, Object, Array, String, Number, Error, isNaN });
for (const f of ['data.js', 'engine.js']) vm.runInContext(fs.readFileSync(base + f, 'utf8'), ctx, { filename: f });

// `const` at the top level of a vm script is not a property of its global
const { Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS } = vm.runInContext(
  '({ Game, FACTIONS, MISSIONS, DEPLOYMENTS, TERRAIN_LAYOUTS })', ctx);

function makeArmy(faction, pts) {
  const pool = FACTIONS[faction];
  const units = []; let total = 0;
  while (total < pts) {
    const d = pool[Math.floor(RND() * pool.length)];
    if (total + d.pts > pts) break;
    units.push({ defId: d.id, name: d.name + ' ' + (units.length + 1) });
    total += d.pts;
  }
  if (!units.length) units.push({ defId: pool[0].id, name: pool[0].name });
  return { name: faction, faction, units };
}

const facs = Object.keys(FACTIONS);
let games = 0, actions = 0, errors = [];

for (let n = 0; n < 40; n++) {
  useRng(n);
  const cfg = {
    size: 2000, rounds: 5, seed: SEED.seedFor(n),
    missionId: MISSIONS[n % MISSIONS.length].id,
    deployId: DEPLOYMENTS[n % DEPLOYMENTS.length].id,
    layoutId: TERRAIN_LAYOUTS[n % TERRAIN_LAYOUTS.length].id,
    armies: [makeArmy(facs[n % facs.length], 1200), makeArmy(facs[(n + 3) % facs.length], 1200)]
  };
  let g;
  try { g = new Game(cfg); } catch (e) { errors.push('ctor: ' + e.stack); continue; }

  try {
    // auto-deploy
    let guard = 0;
    while (!g.allDeployed() && guard++ < 3000) {
      const p = g.nextDeployer();
      const u = g.units.find(x => x.owner === p && !x.deployed);
      if (!u) break;
      let ok = false;
      for (let i = 0; i < 300 && !ok; i++) {
        const z = g.zones[p];
        const xs = z.map(q => q.x), ys = z.map(q => q.y);
        const x = Math.min(...xs) + RND() * (Math.max(...xs) - Math.min(...xs));
        const y = Math.min(...ys) + RND() * (Math.max(...ys) - Math.min(...ys));
        if (!g.inZone(x, y, p)) continue;
        if (!g.deployUnit(u, x, y)) ok = true;
      }
      if (!ok) { u.deployed = true; u.x = g.w / 2; u.y = p === 0 ? 3 : g.h - 3; g.deployTurn = 1 - g.deployTurn; }
    }
    if (g.phase === 'deploy') { errors.push('deployment never completed'); continue; }

    let steps = 0;
    while (!g.gameOver && steps++ < 400) {
      const p = g.activePlayer;
      const mine = g.live(p);
      if (g.phase === 'movement') {
        mine.forEach(u => {
          if (u.moveMode) return;
          const eng = g.isEngaged(u);
          const mode = eng ? (RND() < .5 ? 'fallback' : 'stationary')
                           : ['normal', 'advance', 'stationary'][Math.floor(RND() * 3)];
          if (mode === 'stationary') { g.remainStationary(u); return; }
          for (let t = 0; t < 25; t++) {
            const a = RND() * Math.PI * 2, r = RND() * u.def.m;
            if (!g.tryMove(u, u.x + Math.cos(a) * r, u.y + Math.sin(a) * r, mode)) { actions++; return; }
          }
          g.remainStationary(u);
        });
      } else if (g.phase === 'shooting') {
        mine.forEach(u => {
          if (!g.canShoot(u)) return;
          const weps = u.def.weapons.filter(w => w.type === 'R' && g.weaponUsable(u, w));
          const tgts = new Set(); weps.forEach(w => g.validTargets(u, w).forEach(t => tgts.add(t)));
          const arr = [...tgts]; if (!arr.length) return;
          const t = arr[Math.floor(RND() * arr.length)];
          const use = weps.filter(w => g.validTargets(u, w).includes(t));
          if (!use.length) return;
          g.resolveAttacks(u, t, use, false); u.shot = true; actions++;
        });
      } else if (g.phase === 'charge') {
        mine.forEach(u => {
          if (!g.canCharge(u)) return;
          const tg = g.chargeTargets(u); if (!tg.length) return;
          g.declareCharge(u, [tg[Math.floor(RND() * tg.length)]]); actions++;
        });
      } else if (g.phase === 'fight') {
        g.units.filter(u => !u.dead && g.canFight(u)).forEach(u => {
          const foes = g.engagedWith(u); if (!foes.length) return;
          const melee = u.def.weapons.filter(w => w.type === 'M'); if (!melee.length) { u.fought = true; return; }
          g.resolveAttacks(u, foes[Math.floor(RND() * foes.length)], melee, true);
          u.fought = true; actions++;
        });
      }
      g.nextPhase();
    }
    if (!g.gameOver) errors.push('game ' + n + ' did not finish in 400 steps (phase=' + g.phase + ' round=' + g.round + ')');
    else {
      games++;
      if (n < 5) console.log(`game ${n}: ${g.armyNames[0]} ${g.vp[0]} — ${g.vp[1]} ${g.armyNames[1]}  ` +
        `[${g.mission.name} / ${g.deployMap.name}] survivors ${g.live(0).length}v${g.live(1).length}`);
    }

    // serialise round-trip
    const s = g.serialise();
    const g2 = Game.deserialise(s);
    if (g2.units.length !== g.units.length) errors.push('serialise round-trip lost units');
    if (g2.vp[0] !== g.vp[0]) errors.push('serialise round-trip lost VP');
  } catch (e) {
    errors.push(`game ${n} (${g.phase}, r${g.round}): ${e.stack.split('\n').slice(0, 3).join(' | ')}`);
  }
}

console.log(`\ncompleted ${games}/40 games, ${actions} actions`);
if (errors.length) { console.log('\nERRORS (' + errors.length + '):'); [...new Set(errors)].slice(0, 12).forEach(e => console.log(' - ' + e)); }
else console.log('no errors');
