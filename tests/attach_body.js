/* Roster attachments: who leads whom, and what that hands the led unit.
 *
 * A list can field two identical squads led by different characters. The
 * datasheet prose cannot tell them apart -- both are "Khorne Berzerkers", and
 * both leaders' Leader ability names Khorne Berzerkers as a legal target -- so
 * the engine used to guess, and a guess is a coin flip on which squad gets the
 * leader's granted abilities.
 *
 * The roster export writes the real pairing down as BattleScribe associations.
 * These check that it survives the import and that attaching resolves the
 * leader's conditional grant, which abilityGrant() deliberately refuses to read
 * on its own.
 */
let fails = 0;
const ok = (c, m, got) => {
  if (c) console.log('PASS  ' + m);
  else { fails++; console.log('FAIL  ' + m + (got === undefined ? '' : '  got ' + JSON.stringify(got))); }
};

/* ---------------------------------------------------------------------
   A minimal roster export in New Recruit's shape: one Invocatus leading the
   FIRST Berzerker squad, one Khârn leading the SECOND. Only the fields the
   importer reads are present.
   --------------------------------------------------------------------- */
const unitProf = (name, w) => ({
  id: 'p_' + name, name, typeName: 'Unit', hidden: false,
  characteristics: [
    { name: 'M', $text: '6"' }, { name: 'T', $text: '4' },
    { name: 'Sv', $text: '3+' }, { name: 'W', $text: String(w) },
    { name: 'LD', $text: '6+' }, { name: 'OC', $text: '2' },
  ],
});
const melee = name => ({
  id: 'w_' + name, name, typeName: 'Melee Weapons', hidden: false,
  characteristics: [
    { name: 'Range', $text: 'Melee' }, { name: 'A', $text: '4' },
    { name: 'WS', $text: '3+' }, { name: 'S', $text: '5' },
    { name: 'AP', $text: '-1' }, { name: 'D', $text: '1' },
    { name: 'Keywords', $text: '' },
  ],
});
const squad = (id, leaderId) => ({
  id, name: 'Khorne Berzerkers', type: 'unit', number: 1,
  categories: [{ name: 'Battleline', primary: true }, { name: 'Infantry' }],
  profiles: [unitProf('Khorne Berzerker', 2)],
  incomingAssociations: [{ type: 'incoming', from: leaderId, name: 'Leading' }],
  costs: [{ name: 'pts', value: 170 }],
  selections: [{ id: id + '_m', name: 'Khorne Berzerker', type: 'model', number: 10,
                 selections: [{ id: id + '_w', name: 'Chainblade', type: 'upgrade',
                                number: 10, profiles: [melee('Chainblade')] }] }],
});
const leader = (id, name, abilityName, abilityText) => ({
  id, name, type: 'model', number: 1,
  categories: [{ name: 'Epic Hero', primary: true }, { name: 'Character' }],
  profiles: [
    unitProf(name, 5),
    { id: 'a1_' + id, name: abilityName, typeName: 'Abilities', hidden: false,
      characteristics: [{ name: 'Description', $text: abilityText }] },
    { id: 'a2_' + id, name: 'Leader', typeName: 'Abilities', hidden: false,
      characteristics: [{ name: 'Description',
        $text: 'This model can be attached to the following units: Khorne Berzerkers' }] },
  ],
  associations: [{ type: 'outgoing', to: id === 'inv' ? 'sq1' : 'sq2', name: 'Leading' }],
  costs: [{ name: 'pts', value: 100 }],
  selections: [{ id: id + '_w', name: 'Axe', type: 'upgrade', number: 1,
                 profiles: [melee('Axe')] }],
});

const roster = { roster: { name: 'Attachment fixture', costs: [{ name: 'pts', value: 540 }],
  forces: [{ catalogueName: 'Chaos - World Eaters', selections: [
    leader('inv', 'Lord Invocatus', 'Fire Riders',
           'While this model is leading a unit, models in that unit have the Deep Strike ability.'),
    leader('kharn', 'Khârn the Betrayer', 'Legendary Killer',
           'While this model is leading a unit, each time a model in that unit makes a melee attack, re-roll a Hit roll of 1.'),
    squad('sq1', 'inv'),
    squad('sq2', 'kharn'),
  ] }] } };

/* ---- parse ---- */
const parsed = NR.parse(roster);
ok(parsed.units.length === 4, 'four units parsed', parsed.units.length);
const pInv = parsed.units.find(u => u.name === 'Lord Invocatus');
const pSq1 = parsed.units.find(u => u.rosterId === 'sq1');
ok(pInv && pInv.leads.includes('sq1'), 'Invocatus records leading sq1', pInv && pInv.leads);
ok(pSq1 && pSq1.ledBy.includes('inv'), 'sq1 records being led by Invocatus', pSq1 && pSq1.ledBy);

/* ---- import ---- */
const res = NR.toArmy(parsed);
const idxOf = n => res.army.units.findIndex(e => e.name === n);
const eInv = res.army.units[idxOf('Lord Invocatus')];
const eKharn = res.army.units[idxOf('Khârn the Betrayer')];
ok(Array.isArray(eInv.leads) && eInv.leads.includes(idxOf('Khorne Berzerkers')),
   'Invocatus entry points at the FIRST squad', eInv.leads);
ok(Array.isArray(eKharn.leads) && eKharn.leads.includes(idxOf('Khorne Berzerkers 2')),
   'Khârn entry points at the SECOND squad', eKharn.leads);

/* ---- the grant itself ---- */
const invDef = res.created.find(d => d.name === 'Lord Invocatus');
const kharnDef = res.created.find(d => d.name === 'Khârn the Betrayer');
const g1 = Game.leaderGrants(invDef).map(a => a.n);
const g2 = Game.leaderGrants(kharnDef).map(a => a.n);
ok(g1.includes('Deep Strike'), 'Invocatus grants Deep Strike while leading', g1);
ok(g2.length === 0, 'Khârn grants nothing — a re-roll is not an ability', g2);

/* ---- and in a real game ---- */
const g = new Game({ armies: [res.army, res.army], seed: 7 });
const inv = g.units.find(u => u.owner === 0 && u.name === 'Lord Invocatus');
const sq1 = g.units.find(u => u.owner === 0 && u.name === 'Khorne Berzerkers');
const sq2 = g.units.find(u => u.owner === 0 && u.name === 'Khorne Berzerkers 2');
ok(inv.attachedTo === sq1, 'Invocatus attached to the squad the LIST named', inv.attachedTo && inv.attachedTo.name);
ok(g.canDeepStrike(sq1) === true, 'the squad Invocatus leads can Deep Strike');
ok(g.canDeepStrike(sq2) === false, "Khârn's squad cannot — same datasheet, different leader");


/* ============ the shapes real Leader prose actually comes in ============
   The fixture above writes the target list the way a hand-written test writes
   it -- "the following units: Khorne Berzerkers", comma-separated on one line.
   The catalogues do not. Counting the 1,532 real datasheets by which separator
   appears in a Leader ability's target list:

       newline   274      "\u25a0" bullet   143      "-"   125      ","    46

   So the commonest form on the board is a newline-and-black-square list, and it
   was the ONE form no test covered. Logan Grimnar and Ragnar Blackmane are both
   written that way, and a bad reading of it does not fail loudly -- the leader
   just quietly stands on its own all game, which is exactly the complaint that
   sent us looking. leaderTargets() splits on newlines and norm() dissolves the
   "\u25a0", so this passes; it is pinned here because nothing else pins it. */
console.log('\n== Leader target lists, in the forms the catalogues really use ==');
{
  const targets = txt => Game.leaderTargets({ abilities: [{ n: 'Leader', d: txt }] })
    .map(t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
    .filter(Boolean);

  const square = 'This model can be attached to the following units:\n\n\u25a0 Blood Claws\n\u25a0 Wolf Guard Headtakers';
  ok(JSON.stringify(targets(square)) === JSON.stringify(['blood claws', 'wolf guard headtakers']),
     '\u25a0-bulleted list (143 datasheets, incl. Ragnar)', JSON.stringify(targets(square)));

  const one = 'This model can be attached to the following unit:\n\n\u25a0 Wolf Guard Terminators';
  ok(JSON.stringify(targets(one)) === JSON.stringify(['wolf guard terminators']),
     'singular "unit:" with one \u25a0 entry (Logan Grimnar)', JSON.stringify(targets(one)));

  const dash = 'This model can be attached to the following units:\n- Intercessor Squad\n- Assault Squad';
  ok(JSON.stringify(targets(dash)) === JSON.stringify(['intercessor squad', 'assault squad']),
     'dash-bulleted list (125 datasheets)', JSON.stringify(targets(dash)));

  const comma = 'This model can be attached to the following units: Khorne Berzerkers, Jakhals';
  ok(JSON.stringify(targets(comma)) === JSON.stringify(['khorne berzerkers', 'jakhals']),
     'comma list (46 datasheets)', JSON.stringify(targets(comma)));

  /* And the reason a whole army lost its leaders: a placeholder datasheet has one
     ability, named "Imported - stats are placeholders". isLeader() looks for an
     ability named exactly "Leader", finds none, and autoAttachLeaders never even
     considers the model. Khârn and a Slaughterbound stood alone for a whole game
     on this. */
  ok(Game.isLeader({ abilities: [{ n: 'Imported \u2014 stats are placeholders', d: 'Imported from New Recruit as Epic Hero.' }] }) === false,
     'a placeholder datasheet is not a leader, and cannot be attached');
  ok(Game.isLeader({ abilities: [{ n: 'Leader', d: square }] }) === true,
     'a real one is');
}

/* ---- the Warlord mark: the list says who it is, and the engine pays on nothing else ---- */
{
  ok(parsed.units.every(u => !u.warlord) && res.army.units.every(e => !e.warlord), 'a roster that names no Warlord imports none');
  const doc = JSON.parse(require('fs').readFileSync('tests/nr/roster_export.json', 'utf8'));
  const p2 = NR.parse(doc);
  const marked = p2.units.filter(u => u.warlord);
  ok(marked.length === 1, 'a roster export names exactly one Warlord', marked.map(u => u.name));
  const kept = NR.toArmy(p2).army.units.filter(e => e.warlord);
  ok(kept.length === 1, '  and the army built from it still names one', kept.map(e => e.name));
}

console.log(fails ? `\n${fails} FAILURE(S)` : '\nall attachment checks passed');
if (fails) process.exitCode = 1;
