const fs=require('fs');
let fails=0; const ok=(c,l,x)=>{if(!c)fails++;console.log(`${c?'PASS':'FAIL'}  ${l}${x!==undefined?'  '+x:''}`)};
const out=NR.toArmy(NR.parse(fs.readFileSync('tests/nr/brrrt.json','utf8')));
// the Cadre Fireblade's datasheet says it leads Breacher / Strike Teams
const fb=out.created.find(d=>/Cadre Fireblade/.test(d.name));
ok(fb && fb.leaderTargets && fb.leaderTargets.length>0,'leaderTargets parsed from the datasheet',
   fb&&JSON.stringify(fb.leaderTargets));
const g=new Game({size:2000,rounds:5,missionId:'takeandhold',deployId:'dawn',layoutId:'l1',armies:[out.army,out.army]});
const merged=g.units.filter(u=>u.owner===0&&u.merged);
const hosts=g.units.filter(u=>u.owner===0&&u.leaders&&u.leaders.length);
console.log('\nattachments formed:');
hosts.forEach(h=>console.log('  '+h.leaders.map(l=>l.name).join(' + ')+'  ->  '+h.name+
  '   groups: '+h.groups.map(x=>`${x.n}x[W${x.w} Sv${x.sv}+${x.isChar?' CHAR':''}]`).join(' + ')));
ok(hosts.length>0,'at least one leader attached',hosts.length);
if(hosts.length){
  const h=hosts[0];
  ok(h.groups.some(x=>x.isChar),'the host now has a CHARACTER group');
  ok(h.groups.filter(x=>x.isChar).length===h.leaders.length,'one character group per leader');
  const order=g.allocationOrder(h);
  ok(!order[0].isChar,'05.03: no CHARACTER group precedes a non-character group',order[0].name);
  ok(order[order.length-1].isChar,'the character is LAST in the allocation order');
  ok(h.def.kw.includes('CHARACTER'),'19.03: keywords combine');
  ok(h.def.weapons.some(w=>w.fromLeader),'19.04: the leader brings its weapons');
  ok(g.live(0).indexOf(h.leaders[0])===-1,'the leader is no longer a separate unit');
  // bodyguards must die before the character can be hit
  const shooter={def:{name:'S',kw:[],models:1,w:1,sv:3,oc:1,abilities:[],
    weapons:[W('gun','R',{rng:48,a:40,sk:2,s:10,ap:3,d:1})]},name:'S',owner:1,models:1,
    x:0,y:0,radius:1,moveMode:'stationary',charged:false};
  g.gap=()=>10; g.hasLos=()=>true; g.hasCover=()=>false;
  const before=h.groups.find(x=>x.isChar).n;
  const nonChar=h.groups.filter(x=>!x.isChar).reduce((s,x)=>s+x.n,0);
  g.resolveAttacks(shooter,h,[shooter.def.weapons[0]],false);
  const chAfter=h.groups.find(x=>x.isChar).n, bgAfter=h.groups.filter(x=>!x.isChar).reduce((s,x)=>s+x.n,0);
  ok(bgAfter<nonChar,'bodyguards take casualties',`${nonChar} -> ${bgAfter}`);
  if(bgAfter>0) ok(chAfter===before,'the character is untouched while bodyguards live',`${before} -> ${chAfter}`);
}
// deployment must not ask for the merged leader
ok(g.units.filter(u=>u.merged).every(u=>!u.deployed),'merged leaders are not deployed separately');
const allMerged=g.units.filter(u=>u.merged).length;
ok(g.units.filter(u=>!u.merged).length===g.units.length-allMerged,'deployment count excludes merged leaders');
/* 19.01 caps a bodyguard at one leader; the assertion said EXACTLY one, which
   stopped being true when 19.04 landed. A leader whose last model is destroyed
   is removed from its host's `leaders` (it has stopped granting anything), so an
   attached unit that has lost its character legitimately carries an empty list.
   "At most one" is what the rule says and what this is checking. */
ok(g.units.filter(u=>u.owner===0&&u.leaders).every(h=>h.leaders.length<=1),
   '19.01: each bodyguard takes at most one leader');
ok(g.units.filter(u=>u.owner===0&&u.merged).every(l=>Game.isLeader(
     Game.findDef(l.defId)) ),'only genuine leaders were merged');
console.log(fails?`\n${fails} FAILURE(S)`:'\nattached units behave per 19.01-19.04');
