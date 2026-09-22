/* allocation-group behaviour: lowest save first, current group wiped before the next */
let fails=0; const ok=(c,l,x)=>{if(!c)fails++;console.log(`${c?'PASS':'FAIL'}  ${l}${x!==undefined?'  '+x:''}`)};
FACTIONS.__a=[{id:'sh',name:'Shooter',role:'Infantry',pts:0,models:1,base:32,kw:['INFANTRY'],
  m:6,t:4,sv:3,w:2,ld:7,oc:1,abilities:[],
  weapons:[W('gun','R',{rng:48,a:20,sk:2,s:8,ap:1,d:1})]},
 {id:'mx',name:'Mixed',role:'Infantry',pts:0,models:6,base:32,kw:['INFANTRY'],
  m:6,t:4,sv:3,w:1,ld:7,oc:1,weapons:[],abilities:[],
  profileMix:[{name:'Chaff',models:5,w:1,sv:6,inv:0,oc:1},{name:'Tough',models:1,w:3,sv:2,inv:0,oc:1}]}];
const army={name:'A',faction:'__a',units:[{defId:'sh',name:'Shooter'},{defId:'mx',name:'Mixed'}]};
const g=new Game({size:2000,rounds:5,missionId:'takeandhold',deployId:'dawn',layoutId:'l1',armies:[army,army]});
g.areas=[];g._features=null; g.gap=()=>20; g.hasLos=()=>true; g.hasCover=()=>false;
const sh=g.units.find(u=>u.name==='Shooter'&&u.owner===0);
const mkT=()=>{const t=g.units.find(u=>u.name==='Mixed'&&u.owner===1);Game.initGroups(t);t.dead=false;return t;};

let chaffFirst=0, toughTouched=0, N=3000;
for(let i=0;i<N;i++){
  const t=mkT();
  g.resolveAttacks(sh,t,[sh.def.weapons[0]],false);
  const chaff=t.groups.find(x=>x.name==='Chaff'), tough=t.groups.find(x=>x.name==='Tough');
  if(chaff.n<chaff.start) chaffFirst++;
  if(tough.n<tough.start && chaff.n>0) toughTouched++;
}
ok(chaffFirst>N*0.9,'the chaff group takes casualties first',`${chaffFirst}/${N}`);
ok(toughTouched===0,'the tough group is never touched while chaff survive (05.04 current group)',toughTouched);

// saves are read from the group being allocated to, not the datasheet
const t=mkT();
ok(t.groups[0].sv===6&&t.groups[1].sv===2,'group save characteristics differ',
   t.groups.map(x=>x.sv+'+').join('/'));
// wounded-model preference: damage concentrates rather than spreading
FACTIONS.__a[1].profileMix=null;
FACTIONS.__a[1].models=3; FACTIONS.__a[1].w=3;
const g2=new Game({size:2000,rounds:5,missionId:'takeandhold',deployId:'dawn',layoutId:'l1',armies:[army,army]});
g2.areas=[];g2._features=null;g2.gap=()=>20;g2.hasLos=()=>true;g2.hasCover=()=>false;
const u2=g2.units.find(u=>u.name==='Mixed'&&u.owner===1);
g2.applyDamage(u2,[1,1],0);
ok(u2.models===3&&u2.groups[0].cur===1,'two 1-damage hits concentrate on one 3-wound model',
   `models=${u2.models} cur=${u2.groups[0].cur}`);
g2.applyDamage(u2,[1],0);
ok(u2.models===2&&u2.groups[0].cur===3,'the third kills it and the next model starts fresh',
   `models=${u2.models} cur=${u2.groups[0].cur}`);
g2.applyDamage(u2,[99],0);
ok(u2.models===1,'excess damage on a slain model is lost (only one dies)',u2.models);
console.log(fails?`\n${fails} FAILURE(S)`:'\nallocation groups behave per 05.03-05.04');
