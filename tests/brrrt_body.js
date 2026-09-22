const fs=require('fs');
let fails=0; const ok=(c,l,x)=>{if(!c)fails++;console.log(`${c?'PASS':'FAIL'}  ${l}${x!==undefined?'  '+x:''}`)};
const r=NR.parse(fs.readFileSync('tests/nr/brrrt.json','utf8'));
const pad=(s,n)=>String(s).padEnd(n);
console.log(`\n"${r.name}" | ${r.faction} | declared ${r.points} pts | ${r.detachment} | ${r.battleSize}\n`);
console.log(pad('UNIT',32)+pad('ROLE',10)+pad('MDL',4)+pad('PTS',5)+'M   T  Sv W  OC Inv| weapons');
let mdl=0,pts=0;
r.units.forEach(u=>{const s=u.stats||{}; mdl+=u.models; pts+=u.points||0;
 console.log(pad(u.name,32)+pad(u.role,10)+pad(u.models,4)+pad(u.points,5)+pad(s.m,4)+pad(s.t,3)+pad(s.sv,3)+pad(s.w,3)+pad(u.ocWeighted!=null?u.ocWeighted.toFixed(1):s.oc,3)+pad(s.inv||'-',4)+'| '+
   u.weapons.map(w=>`${w.n}x${w.bearers}`).join(', ').slice(0,60));});
console.log(`\n  ${r.units.length} units, ${mdl} models, per-unit points sum = ${pts}`);
ok(r.units.length===19,'19 units parsed',r.units.length);
ok(pts===2000,'per-unit points sum to the declared 2000 (wargear included)',pts);
const U=n=>r.units.filter(u=>u.name===n);
ok(U('Breacher Team')[0].models===10,'Breacher Team 10 models',U('Breacher Team')[0].models);
ok(U('Pathfinder Team')[0].models===10,'Pathfinder Team 10 models',U('Pathfinder Team')[0].models);
ok(U('Stealth Battlesuits')[0].models===5,'Stealth Battlesuits 5 models',U('Stealth Battlesuits')[0].models);
ok(U('Crisis Fireknife Battlesuits')[0].models===3,'Crisis Fireknife 3 models');
ok(U('Crisis Sunforge Battlesuits')[0].models===3,'Crisis Sunforge 3 models');
ok(U('Commander Shadowsun')[0].models===1,'Shadowsun 1 model');
ok(U('Crisis Fireknife Battlesuits')[0].points===115,'Fireknife 100 + 3x5 missile pods = 115',U('Crisis Fireknife Battlesuits')[0].points);
ok(U('Crisis Starscythe Battlesuits')[0].points===105,'Starscythe 90 + 3x5 flamers = 105',U('Crisis Starscythe Battlesuits')[0].points);
const sun=U('Crisis Sunforge Battlesuits')[0];
ok(sun.weapons.find(w=>/Fusion blaster/.test(w.n)).bearers===6,'Sunforge fields 6 fusion blasters (3 suits x2)',
   sun.weapons.find(w=>/Fusion blaster/.test(w.n)).bearers);
ok(sun.stats.inv===4,'Sunforge 4+ invuln');
const gk=U('Ghostkeel Battlesuit')[0];
ok(gk.stats.t===8&&gk.stats.w===12&&gk.stats.sv===2,'Ghostkeel T8 W12 Sv2+');
ok(gk.weapons.find(w=>/Twin T'au flamer/.test(w.n)).kw.includes('Torrent'),'Ghostkeel flamer keeps [Torrent]');
const rip=U('Riptide Battlesuit')[0];
ok(rip.stats.w===14&&rip.stats.oc===4,'Riptide W14 OC4');
ok(U('Commander Shadowsun')[0].weapons.find(w=>/High-energy/.test(w.n)).bearers===2,'Shadowsun 2 fusion blasters');
ok(r.units.every(u=>u.weapons.every(w=>w.bearers>0)),'no zero-bearer weapons');
ok(r.units.every(u=>u.stats),'every unit resolved a Unit profile');
console.log('\n--- datasheets + engine ---');
const out=NR.toArmy(r);
ok(out.created.every(d=>!d.placeholder),'no placeholders');
const mixed=r.units.filter(u=>u.profileMix);
console.log('  mixed-profile units:',mixed.map(u=>u.name+' ('+u.profileMix.map(p=>p.models+'x'+p.name.split(' ').pop()).join('+')+')').join(', ')||'none');
const g=new Game({size:2000,rounds:5,missionId:'takeandhold',deployId:'dawn',layoutId:'l1',armies:[out.army,out.army]});
ok(g.units.every(u=>!!u.def&&isFinite(u.radius)),'game builds from the imported army');
const noMelee=g.units.filter(u=>u.owner===0&&g.meleeLoadout(u,null).length===0).map(u=>u.name);
console.log('  units with no melee weapon:',noMelee.length?noMelee.join(', '):'none');
g.units.forEach((u,i)=>{u.deployed=true;u.x=6+(i%9)*6;u.y=u.owner===0?8:g.h-8;});
g.beginBattle();
let steps=0;
while(!g.gameOver&&steps++<400){const p=g.activePlayer;
 if(g.phase==='shooting') g.live(p).forEach(u=>{if(!g.canShoot(u))return;
   const weps=u.def.weapons.filter(w=>w.type==='R'&&g.weaponUsable(u,w));
   const tg=new Set();weps.forEach(w=>g.validTargets(u,w).forEach(x=>tg.add(x)));
   const arr=[...tg];if(!arr.length)return;
   const use=weps.filter(w=>g.validTargets(u,w).includes(arr[0]));
   if(use.length){g.resolveAttacks(u,arr[0],use,false);u.shot=true;}});
 if(g.phase==='fight'){let gu=0;while(g.pendingFighters().length&&gu++<60){
   const u=g.pendingFighters()[0];const f=g.engagedWith(u);
   if(f.length)g.resolveAttacks(u,f[0],g.meleeLoadout(u,null),true);u.fought=true;}}
 g.nextPhase();}
ok(g.gameOver,'full 5-round battle completes',`vp ${g.vp[0]}-${g.vp[1]}`);
console.log(fails?`\n${fails} FAILURE(S)`:'\nBrrrt imports cleanly');
