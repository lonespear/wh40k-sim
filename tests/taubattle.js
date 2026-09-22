const fs=require('fs');
const tau=NR.toArmy(NR.parse(fs.readFileSync('tests/nr/tau_roster.json','utf8')));
const we =NR.toArmy(NR.parse(fs.readFileSync('tests/nr/roster_export.json','utf8')));
let fails=0; const ok=(c,l,x)=>{if(!c)fails++;console.log(`${c?'PASS':'FAIL'}  ${l}${x!==undefined?'  '+x:''}`)};

const g=new Game({size:2000,rounds:5,missionId:'takeandhold',deployId:'dawn',layoutId:'l1',
                  armies:[tau.army,we.army]});
ok(g.units.every(u=>!!u.def),'T\'au vs World Eaters game builds');
const tauUnits=g.units.filter(u=>u.owner===0);
ok(tauUnits.every(u=>g.meleeLoadout(u,null).length===0),'no T\'au unit has an invented melee weapon');

// a T'au unit locked in combat must not stall the fight phase
g.units.forEach((u,i)=>{u.deployed=true;u.x=8+(i%7)*6;u.y=u.owner===0?9:g.h-9;});
g.beginBattle();
const st=g.units.find(u=>/Strike Team/.test(u.name));
const bz=g.units.find(u=>/Berzerkers/.test(u.name));
st.x=30;st.y=22; bz.x=30+st.radius+bz.radius+1; bz.y=22;
ok(g.isEngaged(st)&&g.isEngaged(bz),'Strike Team is locked in combat');
ok(!g.canFight(st),'Strike Team cannot fight (no melee weapons)');
ok(g.canFight(bz),'Berzerkers can fight');
/* pendingFighters reads the 12.04 alternation state, which beginBattle does not
   set — the phase does, when it is entered. Enter it the way the engine does. */
g.phase='fight'; g.fightOrder();
ok(g.pendingFighters().length>0 && !g.pendingFighters().includes(st),
   'fight queue excludes the unarmed unit — no stall', g.pendingFighters().map(u=>u.name).join(','));

// full game, no hangs
let steps=0;
while(!g.gameOver && steps++<400){
  const p=g.activePlayer;
  if(g.phase==='shooting') g.live(p).forEach(u=>{ if(!g.canShoot(u))return;
    const weps=u.def.weapons.filter(w=>w.type==='R'&&g.weaponUsable(u,w));
    const tg=new Set(); weps.forEach(w=>g.validTargets(u,w).forEach(x=>tg.add(x)));
    const arr=[...tg]; if(!arr.length)return;
    const use=weps.filter(w=>g.validTargets(u,w).includes(arr[0]));
    if(use.length){g.resolveAttacks(u,arr[0],use,false);u.shot=true;}});
  if(g.phase==='fight'){ let guard=0;
    while(g.pendingFighters().length&&guard++<50){
      const u=g.pendingFighters()[0]; const f=g.engagedWith(u);
      if(f.length) g.resolveAttacks(u,f[0],g.meleeLoadout(u,null),true);
      u.fought=true; }
    ok(guard<50,'fight phase terminated (round '+g.round+')');
  }
  g.nextPhase();
}
ok(g.gameOver,'full T\'au battle completes',`vp ${g.vp[0]}-${g.vp[1]} in ${steps} steps`);
console.log(fails?`\n${fails} FAILURE(S)`:'\nT\'au integration OK');
