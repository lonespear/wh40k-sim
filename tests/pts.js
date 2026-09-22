const fs=require('fs');
const raw=fs.readFileSync('tests/nr/share_raw.json','utf8');
let fails=0; const ok=(c,l,x)=>{if(!c)fails++;console.log(`${c?'PASS':'FAIL'}  ${l}${x?'  '+x:''}`)};
// JSON first (no per-unit points), then text (has points) -> points must be filled in
const a = NR.toArmy(NR.parseShareJson(raw));
const angronJson = a.created.find(d=>d.name==='Angron');
ok(angronJson.pts===0,'JSON import leaves per-unit pts at 0', String(angronJson.pts));
const txt=`Berzessed (1995 points)

Chaos - World Eaters

CHARACTERS

Angron (435 points)
  • Warlord
  • 1x Samniarius

BATTLELINE

Khorne Berzerkers (180 points)
  • 1x Khorne Berzerker Champion
      ◦ 1x Bolt pistol
  • 9x Khorne Berzerker
      ◦ 9x Chainblade
`;
const b = NR.toArmy(NR.parseText(txt));
const angron = Game.findDef('nr_chaos_world_eaters_angron_1');
const berz   = Game.findDef('nr_chaos_world_eaters_khorne_berzerkers_10');
ok(angron && angron.pts===435,'text import fills in Angron points', angron&&String(angron.pts));
ok(berz && berz.pts===180,'text import fills in Berzerkers points', berz&&String(berz.pts));
ok(berz.models===10,'reused def keeps model count', String(berz.models));
// built-in datasheets must never be mutated by an import
const cap=Game.findDef('sm_captain'); const before=cap.pts;
NR.toArmy(NR.parseText(txt));
ok(cap.pts===before,'built-in datasheets untouched');
// re-running text import twice must not double anything
const c=NR.toArmy(NR.parseText(txt));
ok(Game.findDef('nr_chaos_world_eaters_angron_1').pts===435,'idempotent on repeat');
const tot=Object.keys(FACTIONS).reduce((s,f)=>s+FACTIONS[f].length,0);
NR.toArmy(NR.parseText(txt));
ok(Object.keys(FACTIONS).reduce((s,f)=>s+FACTIONS[f].length,0)===tot,'no datasheet growth on repeat');
console.log(fails?`\n${fails} FAILURE(S)`:'\nall points-merge checks passed');
