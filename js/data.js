/* =====================================================================
   data.js — factions, datasheets, missions, deployments, terrain layouts
   ---------------------------------------------------------------------
   NOTHING here is official. Every profile is an original approximation
   built to exercise the engine. Edit freely in the Army Builder, or
   Export / Import JSON to swap in your own numbers.
   ===================================================================== */

/* ---------- weapon + ability shorthand ---------- */
// R = ranged, M = melee.  sk = BS (ranged) or WS (melee), stored as the
// number you need to roll or better.  ap is stored positive (1 == AP -1).
function W(n, type, o) {
  return Object.assign({ n, type, rng: type === 'M' ? 0 : 24, a: 1, sk: 3, s: 4, ap: 0, d: 1, kw: [] }, o);
}
function A(n, d) { return { n, d }; }

/* ---------- weapon keyword glossary (drives the engine) ---------- */
const WEAPON_KEYWORDS = {
  'Assault':         'The bearer can shoot this weapon in the same turn it Advanced.',
  'Heavy':           '+1 to Hit if the bearer did not move this turn.',
  'Rapid Fire X':    'Add X to the Attacks characteristic at half range or less.',
  'Torrent':         'Attacks automatically hit — no Hit roll is made.',
  'Pistol':          'Can be fired while within Engagement Range, at an engaging unit.',
  'Blast':           '+1 Attack for every 5 models in the target unit.',
  'Melta X':         '+X to the Damage characteristic at half range or less.',
  'Lance':           '+1 to Wound if the bearer Charged this turn.',
  'Sustained Hits X':'Each Critical Hit scores X additional hits.',
  'Lethal Hits':     'Each Critical Hit automatically wounds.',
  'Devastating Wounds':'Each Critical Wound inflicts mortal wounds instead — no saves.',
  'Twin-linked':     'Re-roll the Wound roll.',
  'Anti-X Y':        'A Wound roll of Y+ is a Critical Wound against targets with keyword X.',
  'Cleave X':        'The melee analogue of Blast: +X attack dice for every 5 models in the target unit.',
  'Close-Quarters':  'Identical to Pistol for all rules purposes; enables close-quarters shooting.',
  'One Shot':        'This weapon may only be used once per battle.',
  'Fights First':    'A unit whose every model has this fights before units that do not.',
  'Ignores Cover':   'The target cannot benefit from Cover.',
  'Indirect Fire':   'Can target units without visibility, at -1 to Hit and the target has Cover.',
  'Precision':       'Attacks may be allocated to an attached Character.',
  'Hazardous':       'After firing, roll one D6 per Hazardous weapon; on a 1 the bearer loses a model.',
  'Extra Attacks':   'Resolved in addition to the bearer\'s other melee weapon.',
  'Psychic':         'A psychic attack.'
};

/* ---------- unit datasheets ---------- */

/* =====================================================================
   FORCE DISPOSITIONS AND THE PRIMARY-MISSION MATRIX
   ---------------------------------------------------------------------
   In 11th edition the primary mission is not shared. Each player's Force
   Disposition (set by their detachment) is crossed with their opponent's,
   and the ORDERED pair names the primary that player scores — so the two
   players are usually playing different primaries at the same time. The
   terrain layout is chosen from the UNORDERED pair.

   Rows are your disposition, columns your opponent's.
   Recovered from gdmissions.app and game-datamissions.com; see
   docs/MISSION_SOURCES.md for the sourcing and the cross-checks.
   ===================================================================== */
const DISPOSITIONS = ['Take and Hold', 'Purge the Foe', 'Disruption',
                      'Reconnaissance', 'Priority Assets'];

const PRIMARY_MATRIX = {
  'Take and Hold': {
    'Take and Hold': 'Battlefield Dominance', 'Purge the Foe': 'Immovable Object',
    'Disruption': 'Determined Acquisition', 'Reconnaissance': 'Purge and Secure',
    'Priority Assets': 'Inescapable Dominion' },
  'Purge the Foe': {
    'Take and Hold': 'Unstoppable Force', 'Purge the Foe': 'Meatgrinder',
    'Disruption': 'Punishment', 'Reconnaissance': 'Consecrate',
    'Priority Assets': "Destroyer's Wrath" },
  'Disruption': {
    'Take and Hold': 'Death Trap', 'Purge the Foe': 'Delaying Action',
    'Disruption': 'Outmanoeuvre', 'Reconnaissance': 'Smoke and Mirrors',
    'Priority Assets': 'Locate and Deny' },
  'Reconnaissance': {
    'Take and Hold': 'Reconnaissance Sweep', 'Purge the Foe': 'Triangulation',
    'Disruption': 'Surveil the Foe', 'Reconnaissance': 'Gather Intel',
    'Priority Assets': 'Search and Scour' },
  'Priority Assets': {
    'Take and Hold': 'Secure Asset', 'Purge the Foe': 'Vital Link',
    'Disruption': 'Extract Relic', 'Reconnaissance': 'Vanguard Operation',
    'Priority Assets': 'Sabotage' }
};

/** The primary `mine` scores against `theirs`, or null if either is unset. */
function primaryFor(mine, theirs) {
  const row = PRIMARY_MATRIX[mine];
  return (row && row[theirs]) || null;
}

const FACTIONS = {

  /* =================== ADEPTUS ASTARTES =================== */
  'Adeptus Astartes': [
    { id:'sm_captain', name:'Chapter Captain', role:'Character', pts:80, models:1, base:40,
      kw:['CHARACTER','INFANTRY','IMPERIUM','ADEPTUS ASTARTES'],
      m:6,t:4,sv:3,inv:4,w:5,ld:6,oc:1,
      weapons:[ W('Master-crafted bolt pistol','R',{rng:12,a:1,sk:2,s:4,ap:1,d:2,kw:['Pistol']}),
                W('Relic blade','M',{a:5,sk:2,s:7,ap:2,d:2}) ],
      abilities:[ A('Rites of Battle','Once per battle round, at the start of any phase, gain 1 CP.'),
                  A('Leader','Can be attached to an INFANTRY unit of 5+ models; while attached, that unit re-rolls Hit rolls of 1.') ] },

    { id:'sm_intercessors', name:'Battleline Intercessors', role:'Battleline', pts:80, models:5, base:32,
      kw:['INFANTRY','BATTLELINE','IMPERIUM','ADEPTUS ASTARTES'],
      m:6,t:4,sv:3,w:2,ld:6,oc:2,
      weapons:[ W('Bolt rifle','R',{rng:24,a:2,sk:3,s:4,ap:1,d:1,kw:['Assault']}),
                W('Close combat weapon','M',{a:3,sk:3,s:4,ap:0,d:1}) ],
      abilities:[ A('Objective Secured','This unit counts its OC as 1 higher while wholly within your deployment zone.') ] },

    { id:'sm_assault', name:'Assault Squad','role':'Infantry', pts:90, models:5, base:32,
      kw:['INFANTRY','JUMP PACK','IMPERIUM','ADEPTUS ASTARTES'],
      m:12,t:4,sv:3,w:2,ld:6,oc:1,
      weapons:[ W('Bolt pistol','R',{rng:12,a:1,sk:3,s:4,ap:0,d:1,kw:['Pistol']}),
                W('Chainsword','M',{a:4,sk:3,s:4,ap:1,d:1}) ],
      abilities:[ A('Descent of Angels','Each time this unit ends a Charge move, add 1 to its Strength until the end of the turn.') ] },

    { id:'sm_devastators', name:'Fire Support Squad', role:'Infantry', pts:110, models:5, base:32,
      kw:['INFANTRY','IMPERIUM','ADEPTUS ASTARTES'],
      m:6,t:4,sv:3,w:2,ld:6,oc:1,
      weapons:[ W('Heavy bolter','R',{rng:36,a:3,sk:4,s:5,ap:1,d:2,kw:['Heavy','Sustained Hits 1']}),
                W('Missile launcher','R',{rng:48,a:'D6',sk:4,s:8,ap:2,d:3,kw:['Heavy','Blast']}),
                W('Close combat weapon','M',{a:2,sk:3,s:4,ap:0,d:1}) ],
      abilities:[ A('Fire Discipline','Each time this unit Remains Stationary, its ranged weapons gain [Ignores Cover].') ] },

    { id:'sm_terminators', name:'Veteran Terminators', role:'Elite', pts:180, models:5, base:40,
      kw:['INFANTRY','TERMINATOR','IMPERIUM','ADEPTUS ASTARTES'],
      m:5,t:5,sv:2,inv:4,w:3,ld:6,oc:1,
      weapons:[ W('Storm bolter','R',{rng:24,a:2,sk:3,s:4,ap:0,d:1,kw:['Rapid Fire 2']}),
                W('Power fist','M',{a:3,sk:4,s:8,ap:2,d:2}) ],
      abilities:[ A('Teleport Strike','This unit may be placed in Strategic Reserves and arrive from Battle Round 2 anywhere more than 9" from enemy units.'),
                  A('Indomitable','Each time an attack targets this unit, subtract 1 from the Damage characteristic (min 1) if it is 4 or more.') ] },

    { id:'sm_dreadnought', name:'Battle Walker', role:'Vehicle', pts:150, models:1, base:60,
      kw:['VEHICLE','WALKER','IMPERIUM','ADEPTUS ASTARTES'],
      m:8,t:9,sv:2,inv:5,w:10,ld:6,oc:3,
      weapons:[ W('Twin autocannon','R',{rng:48,a:4,sk:3,s:9,ap:1,d:3,kw:['Twin-linked']}),
                W('Siege claw','M',{a:4,sk:3,s:12,ap:3,d:3}) ],
      abilities:[ A('Duty Eternal','Each time an attack is allocated to this model, subtract 1 from the Damage characteristic (min 1).') ] },

    { id:'sm_rhino', name:'Armoured Transport', role:'Transport', pts:75, models:1, base:70,
      kw:['VEHICLE','TRANSPORT','IMPERIUM','ADEPTUS ASTARTES'],
      m:12,t:9,sv:3,w:10,ld:6,oc:2,
      weapons:[ W('Pintle storm bolter','R',{rng:24,a:2,sk:4,s:4,ap:0,d:1,kw:['Rapid Fire 2']}),
                W('Ram','M',{a:3,sk:4,s:6,ap:0,d:1}) ],
      abilities:[ A('Transport','Can carry 10 INFANTRY models. (Simulator: embarked units are not modelled — treat as a fast objective-taker.)'),
                  A('Smoke Launchers','Once per battle, this model has a 5+ invulnerable save until your next turn.') ] }
  ],

  /* =================== ASTRA MILITARUM =================== */
  'Astra Militarum': [
    { id:'am_commander', name:'Company Commander', role:'Character', pts:60, models:1, base:32,
      kw:['CHARACTER','INFANTRY','IMPERIUM','ASTRA MILITARUM'],
      m:6,t:3,sv:5,inv:6,w:4,ld:7,oc:1,
      weapons:[ W('Bolt pistol','R',{rng:12,a:1,sk:4,s:4,ap:0,d:1,kw:['Pistol']}),
                W('Power sword','M',{a:3,sk:4,s:5,ap:2,d:1}) ],
      abilities:[ A('Fields of Fire','Once per turn, one friendly ASTRA MILITARUM unit within 12" may re-roll all Hit rolls this phase.'),
                  A('Leader','Can be attached to an Infantry Squad.') ] },

    { id:'am_infantry', name:'Line Infantry Squad', role:'Battleline', pts:65, models:10, base:25,
      kw:['INFANTRY','BATTLELINE','IMPERIUM','ASTRA MILITARUM'],
      m:6,t:3,sv:5,w:1,ld:7,oc:2,
      weapons:[ W('Lasgun','R',{rng:24,a:1,sk:4,s:3,ap:0,d:1,kw:['Rapid Fire 1']}),
                W('Plasma gun','R',{rng:18,a:1,sk:4,s:8,ap:3,d:2,kw:['Hazardous']}),
                W('Close combat weapon','M',{a:1,sk:4,s:3,ap:0,d:1}) ],
      abilities:[ A('Massed Volley','If this unit has 8 or more models, its Lasguns gain [Sustained Hits 1].'),
                  A('Expendable','Battle-shock tests for this unit are taken on 2D6, discarding the lowest, if a CHARACTER is within 6".') ] },

    { id:'am_heavyteam', name:'Heavy Weapons Team', role:'Infantry', pts:70, models:3, base:60,
      kw:['INFANTRY','IMPERIUM','ASTRA MILITARUM'],
      m:5,t:4,sv:5,w:2,ld:7,oc:1,
      weapons:[ W('Autocannon','R',{rng:48,a:2,sk:4,s:9,ap:1,d:3,kw:['Heavy']}),
                W('Mortar','R',{rng:48,a:'D6',sk:4,s:4,ap:0,d:1,kw:['Heavy','Blast','Indirect Fire']}),
                W('Close combat weapon','M',{a:1,sk:5,s:3,ap:0,d:1}) ],
      abilities:[ A('Emplaced','This unit always counts as being in Cover while it Remains Stationary.') ] },

    { id:'am_scions', name:'Drop Troopers', role:'Elite', pts:95, models:5, base:25,
      kw:['INFANTRY','GRENADIER','IMPERIUM','ASTRA MILITARUM'],
      m:6,t:3,sv:4,w:1,ld:6,oc:1,
      weapons:[ W('Hot-shot lasgun','R',{rng:18,a:1,sk:3,s:4,ap:2,d:1,kw:['Rapid Fire 1']}),
                W('Meltagun','R',{rng:12,a:1,sk:3,s:9,ap:4,d:'D6',kw:['Melta 2']}),
                W('Close combat weapon','M',{a:1,sk:4,s:3,ap:0,d:1}) ],
      abilities:[ A('Aerial Insertion','Can be placed in Strategic Reserves and arrive from Battle Round 2 more than 9" from enemy units.') ] },

    { id:'am_sentinel', name:'Scout Walker', role:'Vehicle', pts:65, models:1, base:60,
      kw:['VEHICLE','WALKER','IMPERIUM','ASTRA MILITARUM'],
      m:9,t:7,sv:4,w:7,ld:7,oc:2,
      weapons:[ W('Multi-laser','R',{rng:36,a:3,sk:4,s:6,ap:0,d:1}),
                W('Chainsaw','M',{a:2,sk:4,s:6,ap:1,d:1}) ],
      abilities:[ A('Scout 9"','Before the first turn begins, this unit may make a Normal move of up to 9".') ] },

    { id:'am_tank', name:'Siege Battle Tank', role:'Vehicle', pts:175, models:1, base:80,
      kw:['VEHICLE','IMPERIUM','ASTRA MILITARUM'],
      m:10,t:11,sv:2,w:13,ld:7,oc:4,
      weapons:[ W('Battle cannon','R',{rng:48,a:'D6+1',sk:4,s:10,ap:2,d:3,kw:['Blast']}),
                W('Hull heavy bolter','R',{rng:36,a:3,sk:4,s:5,ap:1,d:2,kw:['Sustained Hits 1']}),
                W('Tracks','M',{a:3,sk:5,s:8,ap:0,d:1}) ],
      abilities:[ A('Grinding Advance','If this model Remains Stationary, its Battle cannon gains [Heavy] and +1 Damage.') ] }
  ],

  /* =================== NECRONS =================== */
  'Necrons': [
    { id:'nec_lord', name:'Overlord', role:'Character', pts:95, models:1, base:40,
      kw:['CHARACTER','INFANTRY','NECRONS'],
      m:5,t:5,sv:3,inv:4,w:5,ld:6,oc:1,
      weapons:[ W('Gauss reaper','R',{rng:12,a:2,sk:3,s:5,ap:2,d:1,kw:['Pistol','Lethal Hits']}),
                W('Void scythe','M',{a:4,sk:2,s:9,ap:3,d:3}) ],
      abilities:[ A('My Will Be Done','Friendly NECRONS units within 9" add 1 to Hit rolls in the Fight phase.'),
                  A('Living Metal','At the start of your Command phase, this model regains 1 lost wound.') ] },

    { id:'nec_warriors', name:'Undying Warriors', role:'Battleline', pts:100, models:10, base:32,
      kw:['INFANTRY','BATTLELINE','NECRONS'],
      m:5,t:4,sv:4,w:1,ld:7,oc:2,
      weapons:[ W('Gauss flayer','R',{rng:24,a:1,sk:3,s:4,ap:1,d:1,kw:['Rapid Fire 1','Lethal Hits']}),
                W('Close combat weapon','M',{a:1,sk:4,s:4,ap:0,d:1}) ],
      abilities:[ A('Reanimation Protocols','At the start of your Command phase, this unit reanimates D3 wounds worth of models.') ] },

    { id:'nec_immortals', name:'Immortal Guard', role:'Infantry', pts:80, models:5, base:32,
      kw:['INFANTRY','NECRONS'],
      m:5,t:5,sv:3,w:1,ld:7,oc:1,
      weapons:[ W('Tesla carbine','R',{rng:24,a:2,sk:3,s:5,ap:0,d:1,kw:['Sustained Hits 2']}),
                W('Close combat weapon','M',{a:1,sk:4,s:4,ap:0,d:1}) ],
      abilities:[ A('Reanimation Protocols','At the start of your Command phase, this unit reanimates D3 wounds worth of models.') ] },

    { id:'nec_scarabs', name:'Scarab Swarms', role:'Fast', pts:50, models:3, base:50,
      kw:['SWARM','BEAST','NECRONS'],
      m:10,t:4,sv:5,w:4,ld:8,oc:0,
      weapons:[ W('Feeder mandibles','M',{a:4,sk:4,s:3,ap:1,d:1,kw:['Sustained Hits 1']}) ],
      abilities:[ A('Chittering Tide','Each time this unit is selected to fight, if it made a Charge move, it has [Devastating Wounds].') ] },

    { id:'nec_wraiths', name:'Phase Wraiths', role:'Elite', pts:160, models:3, base:50,
      kw:['INFANTRY','FLY','NECRONS'],
      m:10,t:6,sv:4,inv:4,w:3,ld:7,oc:1,
      weapons:[ W('Particle caster','R',{rng:12,a:2,sk:3,s:6,ap:0,d:1,kw:['Pistol']}),
                W('Vicious claws','M',{a:4,sk:3,s:6,ap:2,d:2}) ],
      abilities:[ A('Phase Shift','This unit can move through terrain and models as if they were not there.') ] },

    { id:'nec_monolith', name:'Dolmen Engine', role:'Vehicle', pts:350, models:1, base:100,
      kw:['VEHICLE','TOWERING','NECRONS'],
      m:8,t:12,sv:2,inv:5,w:22,ld:6,oc:5,
      weapons:[ W('Particle whip','R',{rng:24,a:'D6+1',sk:3,s:14,ap:3,d:'D6',kw:['Blast']}),
                W('Gauss flux arcs','R',{rng:24,a:6,sk:3,s:6,ap:1,d:1,kw:['Lethal Hits']}),
                W('Crushing tread','M',{a:6,sk:4,s:10,ap:2,d:3}) ],
      abilities:[ A('Eternal Gateway','This model is eligible to shoot even if it Advanced.'),
                  A('Living Metal','At the start of your Command phase, this model regains D3 lost wounds.') ] }
  ],

  /* =================== ORKS =================== */
  'Orks': [
    { id:'ork_warboss', name:'Warboss', role:'Character', pts:85, models:1, base:50,
      kw:['CHARACTER','INFANTRY','ORKS'],
      m:6,t:6,sv:4,inv:5,w:7,ld:6,oc:1,
      weapons:[ W('Kombi-shoota','R',{rng:18,a:3,sk:4,s:5,ap:1,d:1}),
                W('Big choppa','M',{a:6,sk:2,s:9,ap:2,d:2}) ],
      abilities:[ A('Waaagh!','Once per battle, all friendly ORKS units gain +1 to Advance and Charge rolls and a 5+ invulnerable save until your next turn.'),
                  A('Leader','Can be attached to a Boyz Mob.') ] },

    { id:'ork_boyz', name:'Boyz Mob', role:'Battleline', pts:85, models:10, base:32,
      kw:['INFANTRY','BATTLELINE','ORKS'],
      m:6,t:5,sv:6,w:1,ld:7,oc:2,
      weapons:[ W('Shoota','R',{rng:18,a:2,sk:5,s:4,ap:0,d:1}),
                W('Choppa','M',{a:3,sk:3,s:4,ap:1,d:1}) ],
      /* Ld is a TARGET NUMBER -- 01.06 asks for 2D6 equal to or greater than it --
         so "add 1 to Leadership" makes a unit MORE likely to break, which is the
         opposite of what a mob rule is for. Worded as the improvement it is
         meant to be; the engine's battleShockRoll reads this ability by name.
         (No datasheet in the compendium carries an ability named Mob Rule, so
         this only ever affected the built-in demo Orks.) */
      abilities:[ A('Mob Rule','Subtract 1 from this unit\'s Leadership for every 5 models it contains (max -2), because a big mob holds.'),
                  A('Green Tide','Each time this unit makes a Charge move, add 1 to its Attacks characteristic.') ] },

    { id:'ork_nobz', name:'Nobz', role:'Elite', pts:120, models:5, base:40,
      kw:['INFANTRY','ORKS'],
      m:6,t:5,sv:4,inv:6,w:3,ld:6,oc:1,
      weapons:[ W('Slugga','R',{rng:12,a:1,sk:5,s:4,ap:0,d:1,kw:['Pistol']}),
                W('Power klaw','M',{a:3,sk:3,s:9,ap:2,d:2}) ],
      abilities:[ A('Da Biggest and da Best','Each time this unit is selected to fight, one model may make 2 extra attacks.') ] },

    { id:'ork_lootas', name:'Lootas', role:'Infantry', pts:100, models:5, base:32,
      kw:['INFANTRY','ORKS'],
      m:6,t:5,sv:5,w:1,ld:7,oc:1,
      weapons:[ W('Deffgun','R',{rng:48,a:'D3+1',sk:5,s:7,ap:1,d:2,kw:['Heavy']}),
                W('Close combat weapon','M',{a:2,sk:4,s:4,ap:0,d:1}) ],
      abilities:[ A('More Dakka!','Each time this unit Remains Stationary, its Deffguns gain [Sustained Hits 1].') ] },

    { id:'ork_buggy', name:'Warbuggy', role:'Fast', pts:70, models:1, base:70,
      kw:['VEHICLE','ORKS'],
      m:14,t:7,sv:4,w:8,ld:7,oc:2,
      weapons:[ W('Twin big shoota','R',{rng:36,a:4,sk:5,s:5,ap:0,d:1,kw:['Twin-linked']}),
                W('Ram','M',{a:3,sk:4,s:6,ap:1,d:1}) ],
      abilities:[ A('Speed Freek','This model is eligible to shoot and declare a charge in a turn in which it Advanced.') ] },

    { id:'ork_dread', name:'Killa Kan Mob', role:'Vehicle', pts:140, models:3, base:60,
      kw:['VEHICLE','WALKER','ORKS'],
      m:8,t:8,sv:3,w:6,ld:7,oc:2,
      weapons:[ W('Big shoota','R',{rng:36,a:3,sk:5,s:5,ap:0,d:1}),
                W('Klaw arms','M',{a:3,sk:4,s:10,ap:2,d:2}) ],
      abilities:[ A('Grot Gunner','If a friendly ORKS CHARACTER is within 6", improve this unit\'s Ballistic Skill by 1.') ] }
  ],

  /* =================== TYRANIDS =================== */
  'Tyranids': [
    { id:'tyr_prime', name:'Hive Prime', role:'Character', pts:80, models:1, base:40,
      kw:['CHARACTER','INFANTRY','SYNAPSE','TYRANIDS'],
      m:7,t:5,sv:4,inv:6,w:5,ld:7,oc:1,
      weapons:[ W('Bio-cannon','R',{rng:18,a:3,sk:3,s:6,ap:1,d:1,kw:['Assault']}),
                W('Bone sabres','M',{a:5,sk:2,s:6,ap:2,d:2,kw:['Devastating Wounds']}) ],
      abilities:[ A('Synapse','Friendly TYRANIDS units within 9" automatically pass Battle-shock tests.'),
                  A('Leader','Can be attached to a Warrior Brood or Gaunt Swarm.') ] },

    { id:'tyr_gaunts', name:'Gaunt Swarm', role:'Battleline', pts:65, models:10, base:25,
      kw:['INFANTRY','BATTLELINE','TYRANIDS'],
      m:7,t:3,sv:5,w:1,ld:8,oc:2,
      weapons:[ W('Fleshborer','R',{rng:18,a:1,sk:4,s:5,ap:0,d:1,kw:['Assault']}),
                W('Claws and teeth','M',{a:2,sk:4,s:3,ap:0,d:1}) ],
      abilities:[ A('Endless Multitude','At the end of your Command phase, if this unit is below Starting Strength, return D3 destroyed models.') ] },

    { id:'tyr_warriors', name:'Warrior Brood', role:'Infantry', pts:100, models:3, base:40,
      kw:['INFANTRY','SYNAPSE','TYRANIDS'],
      m:6,t:5,sv:4,w:3,ld:7,oc:2,
      weapons:[ W('Devourer','R',{rng:18,a:3,sk:3,s:5,ap:0,d:1}),
                W('Scything talons','M',{a:4,sk:3,s:5,ap:1,d:1,kw:['Twin-linked']}) ],
      abilities:[ A('Synapse','Friendly TYRANIDS units within 6" automatically pass Battle-shock tests.') ] },

    { id:'tyr_genestealers', name:'Stealer Brood', role:'Elite', pts:120, models:5, base:32,
      kw:['INFANTRY','TYRANIDS'],
      m:8,t:4,sv:5,inv:5,w:2,ld:7,oc:1,
      weapons:[ W('Rending claws','M',{a:4,sk:2,s:4,ap:1,d:1,kw:['Sustained Hits 1','Anti-INFANTRY 5']}) ],
      abilities:[ A('Infiltrators','Set up anywhere on the battlefield more than 9" from the enemy deployment zone and enemy models.'),
                  A('Lightning Reflexes','Each time a ranged attack targets this unit, subtract 1 from the Hit roll.') ] },

    { id:'tyr_carnifex', name:'Bio-Titan Beast', role:'Monster', pts:135, models:1, base:90,
      kw:['MONSTER','TYRANIDS'],
      m:8,t:9,sv:2,w:11,ld:7,oc:3,
      weapons:[ W('Bio-plasma','R',{rng:18,a:'D6',sk:4,s:8,ap:2,d:2,kw:['Blast']}),
                W('Crushing claws','M',{a:5,sk:3,s:12,ap:3,d:3}) ],
      abilities:[ A('Living Battering Ram','Each time this model makes a Charge move, until the end of the turn add 1 to its Strength and Attacks.') ] },

    { id:'tyr_lictor', name:'Lurker Beast', role:'Fast', pts:75, models:1, base:50,
      kw:['INFANTRY','TYRANIDS'],
      m:9,t:5,sv:5,inv:5,w:5,ld:7,oc:1,
      weapons:[ W('Flesh hooks','R',{rng:9,a:2,sk:3,s:4,ap:0,d:1,kw:['Assault']}),
                W('Rending talons','M',{a:5,sk:2,s:7,ap:2,d:2,kw:['Precision']}) ],
      abilities:[ A('Chameleonic','Each time a ranged attack targets this model, subtract 1 from the Hit roll and it has Cover.'),
                  A('Infiltrators','Set up anywhere more than 9" from the enemy deployment zone and enemy models.') ] }
  ],

  /* =================== AELDARI =================== */
  'Aeldari': [
    { id:'ael_farseer', name:'Farseer', role:'Character', pts:85, models:1, base:32,
      kw:['CHARACTER','INFANTRY','PSYKER','AELDARI'],
      m:7,t:3,sv:6,inv:4,w:4,ld:6,oc:1,
      weapons:[ W('Singing spear','R',{rng:12,a:2,sk:2,s:9,ap:3,d:'D3',kw:['Psychic','Assault']}),
                W('Witchblade','M',{a:3,sk:2,s:6,ap:2,d:'D3',kw:['Psychic']}) ],
      abilities:[ A('Runes of Fate','Once per battle round, re-roll one Hit, Wound, Damage, Advance or Charge roll for a friendly AELDARI unit within 18".'),
                  A('Fortune','Friendly AELDARI units within 6" have a 5+ invulnerable save.') ] },

    { id:'ael_guardians', name:'Guardian Host', role:'Battleline', pts:100, models:10, base:25,
      kw:['INFANTRY','BATTLELINE','AELDARI'],
      m:7,t:3,sv:5,w:1,ld:7,oc:2,
      weapons:[ W('Shuriken catapult','R',{rng:18,a:2,sk:3,s:4,ap:0,d:1,kw:['Assault','Anti-INFANTRY 6']}),
                W('Close combat weapon','M',{a:1,sk:4,s:3,ap:0,d:1}) ],
      abilities:[ A('Shuriken Storm','Critical Wounds with Shuriken weapons improve AP by 2.') ] },

    { id:'ael_rangers', name:'Pathfinders', role:'Infantry', pts:55, models:5, base:25,
      kw:['INFANTRY','AELDARI'],
      m:7,t:3,sv:5,inv:6,w:1,ld:7,oc:1,
      weapons:[ W('Long rifle','R',{rng:36,a:1,sk:3,s:5,ap:2,d:2,kw:['Heavy','Precision','Ignores Cover']}),
                W('Close combat weapon','M',{a:1,sk:4,s:3,ap:0,d:1}) ],
      abilities:[ A('Infiltrators','Set up anywhere more than 9" from the enemy deployment zone and enemy models.'),
                  A('Stalk the Shadows','This unit always counts as being in Cover.') ] },

    { id:'ael_banshees', name:'Howling Banshees', role:'Elite', pts:105, models:5, base:32,
      kw:['INFANTRY','AELDARI'],
      m:9,t:3,sv:4,inv:5,w:1,ld:6,oc:1,
      weapons:[ W('Shuriken pistol','R',{rng:12,a:1,sk:3,s:4,ap:0,d:1,kw:['Pistol']}),
                W('Power sword','M',{a:4,sk:2,s:5,ap:2,d:1}) ],
      abilities:[ A('Banshee Mask','Enemy units within Engagement Range of this unit cannot fire Overwatch, and this unit always fights first after charging.') ] },

    { id:'ael_wraithlord', name:'Wraith Construct', role:'Vehicle', pts:140, models:1, base:60,
      kw:['VEHICLE','WALKER','AELDARI'],
      m:8,t:10,sv:2,w:10,ld:6,oc:3,
      weapons:[ W('Bright lance','R',{rng:36,a:2,sk:3,s:12,ap:3,d:'D6+1',kw:['Lance']}),
                W('Wraithbone fists','M',{a:4,sk:3,s:12,ap:2,d:3}) ],
      abilities:[ A('Ancient Doom','Re-roll Charge rolls for this model.') ] },

    { id:'ael_falcon', name:'Grav-Tank', role:'Fast', pts:160, models:1, base:80,
      kw:['VEHICLE','FLY','AELDARI'],
      m:16,t:9,sv:3,inv:5,w:10,ld:6,oc:2,
      weapons:[ W('Pulse laser','R',{rng:48,a:3,sk:3,s:10,ap:3,d:3}),
                W('Shuriken cannon','R',{rng:24,a:3,sk:3,s:6,ap:1,d:2,kw:['Anti-INFANTRY 5']}),
                W('Ram','M',{a:3,sk:4,s:6,ap:0,d:1}) ],
      abilities:[ A('Wraithbone Hull','Each time an attack is allocated to this model, subtract 1 from the Damage characteristic (min 1).'),
                  A('Vectored Engines','This model can move over models and terrain as if they were not there, and can Fall Back and shoot in the same turn.') ] }
  ]
};

/* ---------- board sizes (inches) ---------- */
const BOARD_SIZES = {
  500:  { w:44, h:30 },
  1000: { w:44, h:30 },
  2000: { w:60, h:44 },
  3000: { w:60, h:44 }
};

/* =====================================================================
   DEPLOYMENT MAPS
   zones(w,h) returns two polygons (arrays of {x,y}) — index 0 = player 1.
   ===================================================================== */
const DEPLOYMENTS = [
  { id:'dawn', name:'Dawn of War',
    desc:'Two long strips facing each other across the width of the battlefield.',
    zones:(w,h)=>[
      [{x:0,y:h},{x:w,y:h},{x:w,y:h-h*0.273},{x:0,y:h-h*0.273}],
      [{x:0,y:0},{x:w,y:0},{x:w,y:h*0.273},{x:0,y:h*0.273}]
    ]},

  { id:'hammer', name:'Hammer and Anvil',
    desc:'Narrow zones at either end — long approach lanes, brutal for slow armies.',
    zones:(w,h)=>[
      [{x:0,y:0},{x:w*0.30,y:0},{x:w*0.30,y:h},{x:0,y:h}],
      [{x:w,y:0},{x:w*0.70,y:0},{x:w*0.70,y:h},{x:w,y:h}]
    ]},

  { id:'search', name:'Search and Destroy',
    desc:'Diagonally opposed quarters. The centre is contested from turn one.',
    zones:(w,h)=>[
      [{x:0,y:0},{x:w/2,y:0},{x:w/2,y:h/2},{x:0,y:h/2}],
      [{x:w,y:h},{x:w/2,y:h},{x:w/2,y:h/2},{x:w,y:h/2}]
    ]},

  { id:'crucible', name:'Crucible of Battle',
    desc:'Opposed corner triangles. Short charge lanes down the diagonal.',
    zones:(w,h)=>[
      [{x:0,y:0},{x:w*0.82,y:0},{x:0,y:h*0.82}],
      [{x:w,y:h},{x:w*0.18,y:h},{x:w,y:h*0.18}]
    ]},

  { id:'tipping', name:'Tipping Point',
    desc:'Interlocking wedges — each army has a forward salient into enemy ground.',
    zones:(w,h)=>[
      [{x:0,y:0},{x:w,y:0},{x:w,y:h*0.18},{x:w*0.5,y:h*0.42},{x:0,y:h*0.42}],
      [{x:w,y:h},{x:0,y:h},{x:0,y:h-h*0.18},{x:w*0.5,y:h-h*0.42},{x:w,y:h-h*0.42}]
    ]}
];

/* =====================================================================
   MISSIONS — primary scoring rules. Each `score(game, player)` returns
   { vp, note } and is called at the end of that player's turn.
   ===================================================================== */
const MISSIONS = [
  { id:'takeandhold', name:'Hold the Line',
    desc:'Score 5VP for each objective marker you control at the end of your turn, to a maximum of 15VP.',
    score(g, p) {
      const held = g.objectives.filter(o => o.held === p).length;
      return { vp: Math.min(held, 3) * 5, note: `${held} objective${held===1?'':'s'} held` };
    }},

  { id:'scorched', name:'Scorched Earth',
    desc:'5VP per objective held (max 10). From Battle Round 3 you may also Raze an objective you control that is not in your own deployment zone: it is removed and you score 5VP.',
    raze:true,
    score(g, p) {
      const held = g.objectives.filter(o => o.held === p && !o.razed).length;
      return { vp: Math.min(held, 2) * 5, note: `${held} held` };
    }},

  { id:'purge', name:'Purge the Foe',
    desc:'4VP per objective held (max 8), plus 3VP for each enemy unit destroyed during your turn.',
    score(g, p) {
      const held = g.objectives.filter(o => o.held === p).length;
      const kills = g.killsThisTurn[p] || 0;
      return { vp: Math.min(held,2)*4 + kills*3, note: `${held} held, ${kills} kill${kills===1?'':'s'}` };
    }},

  { id:'linchpin', name:'The Linchpin',
    desc:'The central objective is worth 10VP; every other objective you hold is worth 3VP (max 6 from non-central).',
    score(g, p) {
      const centre = g.objectives.find(o => o.central);
      const c = centre && centre.held === p ? 10 : 0;
      const others = g.objectives.filter(o => !o.central && o.held === p).length;
      return { vp: c + Math.min(others,2)*3, note: (c?'centre held, ':'') + `${others} outer` };
    }},

  { id:'supply', name:'Supply Lines',
    desc:'5VP per objective held that lies outside your own deployment zone (max 10), plus 3VP if you hold any objective inside your deployment zone.',
    score(g, p) {
      const out = g.objectives.filter(o => o.held === p && !g.inZone(o.x, o.y, p)).length;
      const home = g.objectives.some(o => o.held === p && g.inZone(o.x, o.y, p));
      return { vp: Math.min(out,2)*5 + (home?3:0), note: `${out} forward${home?' + home':''}` };
    }},

  { id:'attrition', name:'War of Attrition',
    desc:'3VP per objective held, plus 2VP for every enemy unit below half strength at the end of your turn.',
    score(g, p) {
      const held = g.objectives.filter(o => o.held === p).length;
      const foe = 1 - p;
      const hurt = g.units.filter(u => u.owner === foe && !u.dead && u.models <= u.def.models/2).length;
      return { vp: Math.min(held,3)*3 + hurt*2, note: `${held} held, ${hurt} broken` };
    }}
];

/* =====================================================================
   SECONDARY OBJECTIVES — drawn 2 at a time, scored at end of turn.
   ===================================================================== */
const SECONDARIES = [
  { id:'assassinate', name:'Assassination', max:8,
    desc:'Score 4VP for each enemy CHARACTER destroyed this turn (max 8).',
    score:(g,p)=>Math.min(8, 4 * (g.killLog[p]||[]).filter(u=>u.def.kw.includes('CHARACTER')).length) },
  { id:'bringitdown', name:'Bring It Down', max:8,
    desc:'Score 3VP for each enemy VEHICLE or MONSTER destroyed this turn (max 8).',
    score:(g,p)=>Math.min(8, 3 * (g.killLog[p]||[]).filter(u=>u.def.kw.includes('VEHICLE')||u.def.kw.includes('MONSTER')).length) },
  { id:'noprisoners', name:'No Prisoners', max:6,
    desc:'Score 2VP for each enemy unit destroyed this turn (max 6).',
    score:(g,p)=>Math.min(6, 2 * (g.killLog[p]||[]).length) },
  { id:'behind', name:'Behind Enemy Lines', max:8,
    desc:'Score 4VP if you have a unit wholly within the enemy deployment zone; 8VP if you have two or more.',
    score:(g,p)=>{ const n=g.units.filter(u=>u.owner===p&&!u.dead&&g.inZone(u.x,u.y,1-p)).length; return n>=2?8:n?4:0; } },
  { id:'engage', name:'Engage on All Fronts', max:6,
    desc:'Score 2VP for each table quarter containing a friendly unit, if three or more quarters are occupied.',
    score:(g,p)=>{ const q=new Set(); g.units.filter(u=>u.owner===p&&!u.dead).forEach(u=>q.add((u.x>g.w/2?1:0)+(u.y>g.h/2?2:0)));
      return q.size>=3 ? q.size*2 : 0; } },
  { id:'defend', name:'Defend Stronghold', max:5,
    desc:'Score 5VP if you control an objective in your own deployment zone and no enemy unit is within it.',
    score:(g,p)=>{ const own=g.objectives.some(o=>o.held===p&&g.inZone(o.x,o.y,p));
      const intruder=g.units.some(u=>u.owner!==p&&!u.dead&&g.inZone(u.x,u.y,p)); return own&&!intruder?5:0; } },
  { id:'storm', name:'Storm Hostile Ground', max:8,
    desc:'Score 4VP for each objective you control that the enemy controlled at the start of this turn (max 8).',
    score:(g,p)=>Math.min(8, 4 * g.objectives.filter(o=>o.held===p&&o.prevHeld===(1-p)).length) },
  { id:'cleanse', name:'Cleanse the Field', max:6,
    desc:'Score 3VP for each objective you control that is not in either deployment zone (max 6).',
    score:(g,p)=>Math.min(6, 3 * g.objectives.filter(o=>o.held===p&&!g.inZone(o.x,o.y,0)&&!g.inZone(o.x,o.y,1)).length) },
  { id:'overwhelm', name:'Overwhelming Force', max:6,
    desc:'Score 3VP for each enemy unit destroyed while it was within range of an objective marker (max 6).',
    score:(g,p)=>Math.min(6, 3 * (g.killLog[p]||[]).filter(u=>u.diedOnObjective).length) }
];

/* =====================================================================
   TERRAIN LAYOUTS
   Pieces are axis-aligned or rotated rectangles in inches, defined on a
   normalised 60×44 board and scaled to whatever board is in play.
   type: ruin (obscuring, walkable by INFANTRY), crater (cover only),
         woods (cover + obscuring), container (blocks everything)
   ===================================================================== */
/* =====================================================================
   TERRAIN — 13.01-13.11
   ---------------------------------------------------------------------
   Terrain is modelled at TWO levels, as the rules require:

     * a terrain AREA (13.01) is a bounded region — a mat, a base, or an
       agreed boundary — containing one or more terrain features. Per 14.01
       an objective *is* a terrain area, so areas carry an objective type.

     * a terrain FEATURE inside an area belongs to one of three categories
       (13.02-13.05), and features in one area may differ:
         exposed - craters, debris. No hindrance, no protection.
         light   - barricades, low walls. Cover; does not block movement.
         dense   - buildings, ruins, containers, woods. Blocks sight, and
                   blocks anything that is not INFANTRY/BEASTS/SWARM/MOBILE.

   Everything else derives from those two levels: Obscuring (13.10) is an
   AREA-level test, Solid (13.11) belongs to dense FEATURES, and cover
   (13.08) and Hidden (13.09) test a model's position against the area.
   ===================================================================== */

function dense(x, y, w, h, rot)   { return { x, y, w, h, rot: rot || 0, cat: 'dense' }; }
function light(x, y, w, h, rot)   { return { x, y, w, h, rot: rot || 0, cat: 'light' }; }
function exposed(x, y, w, h, rot) { return { x, y, w, h, rot: rot || 0, cat: 'exposed' }; }

/* area(): a bounded region. `obj` is the objective it hosts, if any:
   'home' | 'centre' | 'noman' | null   (matching the published layout cards) */
function area(x, y, w, h, obj, features) {
  return { x, y, w, h, rot: 0, objective: obj || null, features: features || [] };
}

/* Published boards are 180-degree rotationally symmetric.
   sym() emits an area and its mirror about the board centre (30,22). */
function sym(a) {
  const mir = f => Object.assign({}, f, { x: 60 - f.x, y: 44 - f.y, rot: -(f.rot || 0) });
  return [a, Object.assign({}, mir(a), { features: (a.features || []).map(mir) })];
}
const flat = arr => arr.reduce((s, x) => s.concat(x), []);

const TERRAIN_LAYOUTS = [
  { id: 'l1', name: 'Layout 1 — Sectored Ruins',
    desc: 'The tournament staple: ruin baseplates on every sector line, with light barricades screening the centre.',
    areas: flat([
      sym(area(11, 8, 12, 7, 'home',   [dense(8, 8, 0.8, 6), dense(11, 5.5, 8, 0.8)])),
      sym(area(45, 14, 11, 7, 'noman', [dense(45, 11.5, 7, 0.8), dense(48.5, 14, 0.8, 5)])),
      sym(area(24, 22, 10, 7, 'centre',[dense(24, 19.5, 7, 0.8), light(20.5, 22, 0.8, 5)])),
      sym(area(9, 30, 9, 6, null,      [dense(9, 27.8, 6, 0.8)])),
      sym(area(52, 32, 8, 6, null,     [light(52, 30, 5, 0.8), exposed(54.5, 34.5, 3, 2.5)]))
    ]) },

  { id: 'l2', name: 'Layout 2 — Hab Block',
    desc: 'A dense urban core. Sightlines through the middle are almost non-existent; the flanks are wide open.',
    areas: flat([
      sym(area(30, 22, 13, 8, 'centre',[dense(26, 22, 0.8, 7), dense(34, 22, 0.8, 7), dense(30, 18.5, 10, 0.8)])),
      sym(area(14, 12, 10, 7, 'home',  [dense(14, 9.5, 7, 0.8), dense(10.5, 12, 0.8, 5)])),
      sym(area(46, 11, 9, 6, 'noman',  [dense(46, 8.8, 6, 0.8)])),
      sym(area(9, 30, 8, 6, null,      [light(9, 28, 5, 0.8)])),
      sym(area(30, 7, 9, 5, null,      [dense(30, 5, 7, 0.8), exposed(30, 8.5, 5, 3)]))
    ]) },

  { id: 'l3', name: 'Layout 3 — Open Approach',
    desc: 'Sparse cover across a killing field. Brutal for horde armies, ideal for gunlines.',
    areas: flat([
      sym(area(15, 22, 8, 6, 'centre', [dense(15, 20, 5, 0.8)])),
      sym(area(12, 10, 8, 6, 'home',   [light(12, 8, 5, 0.8), exposed(12, 12, 5, 3)])),
      sym(area(44, 9, 9, 6, 'noman',   [dense(44, 7, 6, 0.8)])),
      sym(area(50, 22, 7, 6, null,     [light(50, 20, 4, 0.8)])),
      sym(area(30, 34, 8, 5, null,     [exposed(30, 34, 6, 4)]))
    ]) },

  { id: 'l4', name: 'Layout 4 — The Gauntlet',
    desc: 'Two heavy walls funnel the fight into three narrow lanes.',
    areas: flat([
      sym(area(22, 12, 5, 14, 'noman', [dense(20, 12, 0.8, 12), dense(24, 12, 0.8, 12)])),
      sym(area(30, 22, 9, 6, 'centre', [dense(30, 19.5, 7, 0.8), light(26.5, 22, 0.8, 4)])),
      sym(area(9, 22, 6, 10, 'home',   [dense(7, 22, 0.8, 8)])),
      sym(area(30, 8, 8, 5, null,      [dense(30, 6, 6, 0.8)])),
      sym(area(46, 32, 8, 6, null,     [light(46, 30, 5, 0.8)]))
    ]) },

  { id: 'l5', name: 'Layout 5 — Ruined Cathedral',
    desc: 'A huge dense centrepiece with satellite ruins. Board control is everything.',
    areas: flat([
      sym(area(30, 22, 15, 10, 'centre',
        [dense(24, 22, 0.8, 9), dense(36, 22, 0.8, 9), dense(30, 17.5, 12, 0.8), light(30, 26, 6, 0.8)])),
      sym(area(13, 12, 10, 6, 'home',  [dense(13, 9.8, 7, 0.8), dense(9.5, 12, 0.8, 4)])),
      sym(area(48, 12, 9, 6, 'noman',  [dense(48, 9.8, 6, 0.8)])),
      sym(area(7, 26, 6, 8, null,      [light(7, 24, 4, 0.8)]))
    ]) },

  { id: 'l6', name: 'Layout 6 — Forest Frontier',
    desc: 'Woods everywhere. Woods are dense terrain, so this is a nightmare for tanks and a paradise for infantry.',
    areas: flat([
      sym(area(16, 13, 10, 8, 'home',  [dense(16, 13, 7, 5)])),
      sym(area(44, 13, 10, 8, 'noman', [dense(44, 13, 7, 5)])),
      sym(area(24, 22, 9, 7, 'centre', [dense(24, 22, 6, 4.5)])),
      sym(area(8, 22, 7, 7, null,      [dense(8, 22, 4.5, 5)])),
      sym(area(38, 34, 8, 6, null,     [exposed(38, 34, 6, 4)]))
    ]) },

  { id: 'l7', name: 'Layout 7 — Staggered Line',
    desc: 'Asymmetric baseplates with deliberate diagonal firing lanes. Deployment choice matters a lot.',
    areas: flat([
      sym(area(13, 9, 10, 6, 'home',   [dense(13, 7, 7, 0.8, 15)])),
      sym(area(30, 15, 11, 6, 'noman', [dense(30, 13, 8, 0.8, -20), light(34, 16, 0.8, 4)])),
      sym(area(48, 9, 10, 6, null,     [dense(48, 7, 7, 0.8, -15)])),
      sym(area(21, 24, 9, 7, 'centre', [dense(21, 21.8, 6, 0.8), dense(18, 24, 0.8, 5)])),
      sym(area(7, 22, 6, 10, null,     [light(7, 22, 0.8, 8)]))
    ]) },

  { id: 'l8', name: 'Layout 8 — Bunker Complex',
    desc: 'Solid containers wall the flanks; everything is decided in the centre.',
    areas: flat([
      sym(area(15, 15, 9, 7, 'home',   [dense(15, 15, 7, 5)])),
      sym(area(47, 15, 9, 7, 'noman',  [dense(47, 15, 7, 5)])),
      sym(area(30, 22, 12, 7, 'centre',[dense(27, 22, 0.8, 6), dense(33, 22, 0.8, 6), light(30, 19, 6, 0.8)])),
      sym(area(6, 22, 5, 12, null,     [dense(6, 22, 3, 9)])),
      sym(area(30, 8, 8, 5, null,      [light(30, 6.5, 6, 0.8), exposed(30, 9.5, 5, 2.5)]))
    ]) }
];

/* ---------- stratagems (simple, engine-backed) ---------- */
const STRATAGEMS = [
  /* The eleven CORE stratagems of 15.02-15.12, replacing eight invented ones.
     Two of the old set ("Go to Ground", "Armour of Contempt") are 10th-edition
     entries that no section of data/rules_core.json contains, and four core ones
     were missing outright. `when` is the phase-and-owner window the rule states:
     'own' means your own phase, 'foe' the opponent's, 'any' either. */
  { id:'reroll', name:'Command Re-roll', cp:1, phase:'any', when:'any',
    desc:'Just after an Advance, Charge or Hazard roll for one of your units: re-roll it.' },
  { id:'epic', name:'Epic Challenge', cp:1, phase:'fight', when:'own',
    desc:'A friendly CHARACTER just selected to fight: its melee weapons gain [PRECISION] this phase.' },
  { id:'insane', name:'Insane Bravery', cp:1, phase:'command', when:'own',
    desc:'Before a battle-shock roll: it succeeds automatically. Once per battle.' },
  { id:'explosives', name:'Explosives', cp:1, phase:'shooting', when:'own',
    desc:'An unengaged GRENADES unit that did not Advance: roll 6D6 at an enemy within 8" — each 4+ is 1 mortal wound.' },
  { id:'crushing', name:'Crushing Impact', cp:1, phase:'charge', when:'own',
    desc:'A MONSTER/VEHICLE that just ended a charge: roll T D6 — each 1 wounds you, each 5+ wounds them (max 6).' },
  { id:'ingress', name:'Rapid Ingress', cp:1, phase:'movement', when:'foe',
    desc:'End of your opponent\'s Movement phase: a unit in reserves makes an ingress move. Not in the first battle round.' },
  { id:'overwatch', name:'Fire Overwatch', cp:1, phase:'movement', when:'foe',
    desc:'End of your opponent\'s Movement phase: an unengaged unit shoots with snap shooting — hits only on unmodified 6s.' },
  { id:'smoke', name:'Smokescreen', cp:1, phase:'shooting', when:'foe',
    desc:'Start of your opponent\'s Shooting phase: a friendly SMOKE unit has the benefit of cover this phase.' },
  { id:'heroic', name:'Heroic Intervention', cp:1, phase:'charge', when:'foe',
    desc:'End of your opponent\'s Charge phase: an unengaged unit within 12" of an enemy resolves a charge.' },
  { id:'counter', name:'Counteroffensive', cp:2, phase:'fight', when:'foe',
    desc:'Just after an enemy unit fought: your unit has Fights First and is the next to fight.' }
];

/* ---------- rules reference text ---------- */
const RULES_TEXT = `
<p class="muted">This simulator implements an original interpretation of a modern-edition 40K-style
core rules framework. It is not official rules text. Where the engine simplifies something, it says so.</p>

<h3>The Battle Round</h3>
<p>Each battle round both players take a turn. A turn runs through five phases:
<b>Command → Movement → Shooting → Charge → Fight</b>, then victory points are scored.
The default game is 5 battle rounds.</p>

<h3>Command Phase</h3>
<ul>
<li>Both players gain <b>1 CP</b>.</li>
<li><b>Battle-shock:</b> every unit of yours that is <i>Below Half Strength</i> tests — roll 2D6, and if the
result is less than the unit's Leadership it is <b>Battle-shocked</b> until your next Command phase.
Battle-shocked units have OC 0 and cannot use Stratagems.</li>
</ul>

<h3>Movement Phase</h3>
<ul>
<li><b>Normal move:</b> up to M inches. You cannot move within <b>2"</b> (Engagement Range, 03.04) of an enemy.</li>
<li><b>Advance:</b> M + D6 inches, but the unit cannot Shoot (unless a weapon has [Assault]) or Charge.</li>
<li><b>Fall Back:</b> if you start within Engagement Range you may move away, but cannot Shoot or Charge.</li>
<li><b>Remain Stationary:</b> enables [Heavy] and several abilities.</li>
<li>INFANTRY may move through ruins. VEHICLE and MONSTER units must go around solid terrain
(unless they have FLY or a rule that says otherwise).</li>
</ul>

<h3>Shooting Phase</h3>
<p>Select a unit, select weapons, then a target that is in range, visible and <b>unengaged</b> (04.02).
A unit that is itself engaged may only make <b>close-quarters shooting</b> attacks (10.06) — with
[PISTOL]/[CLOSE-QUARTERS] weapons, at a unit it is engaged with. MONSTER/VEHICLE units may use other
weapons that way at -1 to hit, but never [BLAST]. Then, per weapon:</p>
<table>
<tr><th>Step</th><th>Rule</th></tr>
<tr><td>Attacks</td><td>Weapon A × models with that weapon, modified by [Rapid Fire], [Blast], etc.</td></tr>
<tr><td>Hit roll</td><td>D6, needs the weapon's BS or better. An unmodified 6 is a <b>Critical Hit</b>.</td></tr>
<tr><td>Wound roll</td><td>D6 vs the table below. An unmodified 6 is a <b>Critical Wound</b>.</td></tr>
<tr><td>Save</td><td>Target rolls Sv worsened by AP, or its invulnerable save — whichever is better.</td></tr>
<tr><td>Damage</td><td>Each failed save deals D damage to one model. Excess damage is lost.</td></tr>
</table>
<table>
<tr><th>Strength vs Toughness</th><th>Wound roll needed</th></tr>
<tr><td>S ≥ 2 × T</td><td>2+</td></tr><tr><td>S &gt; T</td><td>3+</td></tr>
<tr><td>S = T</td><td>4+</td></tr><tr><td>S &lt; T</td><td>5+</td></tr>
<tr><td>2 × S ≤ T</td><td>6+</td></tr>
</table>
<p><b>Terrain (13.01–13.11):</b> terrain is a set of <b>areas</b>, each containing <b>features</b> of one of
three categories — <b>exposed</b> (craters: no effect), <b>light</b> (barricades: cover, no blocking) and
<b>dense</b> (ruins, woods, containers: blocks sight, and blocks anything that is not
INFANTRY/BEASTS/SWARM/MOBILE).</p>
<p><b>Benefit of cover (13.08):</b> worsens the attack's <b>Ballistic Skill by 1</b> — it does <i>not</i>
improve the save. Every model must be either an INFANTRY/BEASTS/SWARM model inside a terrain area, or not
fully visible through intervening terrain.</p>
<p><b>Visibility:</b> an area containing light or dense terrain is <b>obscuring</b> (13.10) and blocks sight
across it — except for models standing inside it. Dense features are <b>Solid</b> (13.11) and block sight at
ground level. <b>Hidden</b> (13.09): INFANTRY/BEASTS/SWARM inside an area with a dense feature, whose unit did
not shoot this turn or last, are visible only within 15".</p>

<h3>Charge Phase</h3>
<p>Declare a charge, then roll 2D6 — that is the maximum charge distance (11.02). A target must be within
12" <b>and within the rolled distance</b>, so you need to roll the full distance to it. The unit must end
its move within 2" Engagement Range of every charge target, and not engaged with anything else (11.04).
A unit that Advanced or Fell Back cannot charge. After charging, every model in the unit has
<b>Fights First</b> until the end of the turn.</p>

<h3>Fight Phase</h3>
<p><b>Fights First</b> units fight first, players alternating; then all remaining engaged units, alternating
(12.04). Fights First is an ability (24.13), and charging grants it for the turn. Each model selects
<b>exactly one</b> melee weapon (04.01); [EXTRA ATTACKS] weapons are resolved in addition. Melee uses WS
instead of BS; range and visibility are not checked.</p>

<h3>Scoring</h3>
<ul>
<li><b>Objective control (14.01–14.02):</b> an objective <b>is a terrain area</b>. A model is within range
of it while it is inside that area. Total the OC of every model in range; the higher total controls it,
and ties leave it uncontrolled. Evaluated at the end of <b>every phase</b>. Battle-shocked models count 0.</li>
<li><b>Primary:</b> set by the mission, scored at the end of each of your turns from Battle Round 2.</li>
<li><b>Secondary:</b> you hold two cards; each scores at the end of your turn and is then replaced.</li>
</ul>

<h3>Simplifications</h3>
<ul>
<li>Units are modelled as a coherent blob rather than individual models. Range is measured from the
edge of the blob, which is sized from the model count and base size.</li>
<li>Transports are not modelled — transport units simply act as fast, durable objective-holders.</li>
<li>Overwatch, Heroic Intervention and Counter-Offensive are available as Stratagems only.</li>
<li>Wound allocation always removes whole models front-to-back; excess damage is lost.</li>
</ul>
`;
