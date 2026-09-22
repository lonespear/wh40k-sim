const fs=require('fs');
let fails=0; const ok=(c,l,x)=>{if(!c)fails++;console.log(`${c?'PASS':'FAIL'}  ${l}${x!==undefined?'  '+x:''}`)};
const out=NR.toArmy(NR.parse(fs.readFileSync('tests/nr/brrrt.json','utf8')));
const g=new Game({size:2000,rounds:5,missionId:'takeandhold',deployId:'dawn',layoutId:'l1',armies:[out.army,out.army]});
console.log('Allocation groups for YOUR list (05.03 groups on W/Sv/InSv):\n');
g.units.filter(u=>u.owner===0).forEach(u=>
  console.log('  '+u.name.padEnd(32)+u.groups.map(x=>`${x.n}x [W${x.w} Sv${x.sv}+${x.inv?'/'+x.inv+'++':''} OC${x.oc}]`).join(' + ')));
// groups from the DATASHEET alone (before Leaders attach at muster, 19.01)
const rawMulti = out.created.filter(d=>{
  const probe={def:d,groups:null}; Game.initGroups(probe); return probe.groups.length>1; });
ok(rawMulti.length===0,'no datasheet in your list splits into multiple groups (profiles identical)',
   rawMulti.map(d=>d.name).join(',')||'none');
// after attachment, hosts legitimately gain a CHARACTER group
const withChar=g.units.filter(u=>u.owner===0&&u.groups.some(x=>x.isChar)&&u.leaders);
ok(withChar.length>0,'attached leaders DO create mixed groups (19.01 + 05.03)',
   withChar.map(u=>u.name).join(', '));
ok(g.units.every(u=>u.models===u.groups.reduce((s,x)=>s+x.n,0)),'model counts match group totals');
const bt=g.units.find(u=>/Breacher/.test(u.name));
// the Cadre Fireblade joins it, so 10 troopers + 1 character
ok(bt.groups.length===2,'Breacher Team + Fireblade = two groups',JSON.stringify(bt.groups.map(x=>x.n)));
ok(bt.models===11,'11 models after attachment',bt.models);
ok(g.unitOC(bt)===10*2+1*1,'OC 10x2 troopers + 1x1 character = 21',g.unitOC(bt));
// a genuinely mixed unit must still split
FACTIONS.__m=[{id:'mx',name:'Mixed',role:'Infantry',pts:0,models:5,base:32,kw:['INFANTRY'],
  m:6,t:4,sv:3,w:2,ld:7,oc:1,weapons:[],abilities:[],
  profileMix:[{name:'Grunt',models:4,w:1,sv:5,inv:0,oc:1},{name:'Elite',models:1,w:3,sv:2,inv:4,oc:2}]}];
const a2={name:'M',faction:'__m',units:[{defId:'mx',name:'Mixed'}]};
const g2=new Game({size:2000,rounds:5,missionId:'takeandhold',deployId:'dawn',layoutId:'l1',armies:[a2,a2]});
const mu=g2.units[0];
ok(mu.groups.length===2,'a genuinely mixed unit DOES split into two groups',mu.groups.length);
ok(mu.models===5,'5 models total');
ok(g2.unitOC(mu)===4*1+1*2,'weighted OC 4x1 + 1x2 = 6',g2.unitOC(mu));
const order=g2.allocationOrder(mu);
ok(order[0].name==='Grunt','the tougher-to-lose group is not first; grunts absorb first',order[0].name);
console.log(fails?`\n${fails} FAILURE(S)`:'\ngrouping matches 05.03');
