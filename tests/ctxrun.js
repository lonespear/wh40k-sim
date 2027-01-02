/* The headless engine plays the SAME game the browser does.
 *
 * index.html loads thirteen files. Every node-side tool built its own vm
 * context out of three or four of them, and js/engine.js reads what is missing
 * through `typeof X !== 'undefined'` guards and a `|| list[0]` fallback -- so a
 * headless game did not fail, it played a reduced game on invented terrain and
 * said nothing. It cost the first human recording six replay desyncs: played in
 * the browser on `card-take-and-hold-vs-purge-the-foe-3`, replayed on `l1`.
 *
 * This suite guards the three things that were wrong:
 *   1. the twenty published layout cards reach a node context;
 *   2. MISSION_ACTIONS, PRIMARY and SECONDARY reach it too;
 *   3. naming an id that is not there THROWS rather than quietly becoming l1.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const { engine, engineContext } = require(path.join(ROOT, 'tools', 'engine_ctx.js'));

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'PASS  ' : 'FAIL  ') + m + (x !== undefined ? '  ' + x : '')); };

const E = engine(['Game', 'FACTIONS', 'MISSIONS', 'DEPLOYMENTS', 'TERRAIN_LAYOUTS',
                  'MISSION_ACTIONS', 'PRIMARY', 'SECONDARY', 'AI', 'ENV']);

console.log('== the published cards reach a node context ==');
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'missions', 'layouts.json'), 'utf8'));
const published = E.TERRAIN_LAYOUTS.filter(l => l.published);
ok(published.length === doc.count, 'every transcribed card is in TERRAIN_LAYOUTS',
   `${published.length} of ${doc.count}`);
ok(E.TERRAIN_LAYOUTS.length > published.length, 'the invented layouts are still there too',
   E.TERRAIN_LAYOUTS.length);

console.log('\n== the globals js/engine.js reads by name ==');
for (const n of ['MISSION_ACTIONS', 'PRIMARY', 'SECONDARY'])
  ok(E[n] && typeof E[n] === 'object', `${n} is in the context`, typeof E[n]);
ok(typeof E.PRIMARY.forDispositions === 'function' &&
   E.PRIMARY.forDispositions('Take and Hold', 'Purge the Foe') !== undefined,
   'PRIMARY was given its JSON, not just required');

console.log('\n== an id that is not there is an error, not a default ==');
const facs = Object.keys(E.FACTIONS);
const army = f => ({ name: f, faction: f, units: (E.FACTIONS[f].slice(0, 3))
  .map(d => ({ defId: d.id, name: d.name })) });
const mk = cfg => new E.Game(Object.assign({
  size: 2000, rounds: 5, seed: 7, armies: [army(facs[0]), army(facs[1])] }, cfg));

let threw = null;
try { mk({ layoutId: 'no-such-layout' }); } catch (e) { threw = e.message; }
ok(threw && /unknown layoutId/.test(threw), 'an unknown layoutId throws', threw);
ok(threw && /engine_ctx/.test(threw), 'and the message says where the cards come from');
threw = null;
try { mk({ missionId: 'no-such-mission' }); } catch (e) { threw = e.message; }
ok(threw && /unknown missionId/.test(threw), 'an unknown missionId throws', threw);
threw = null;
try { mk({ deployId: 'no-such-deploy' }); } catch (e) { threw = e.message; }
ok(threw && /unknown deployId/.test(threw), 'an unknown deployId throws', threw);
ok(mk({}).layout === E.TERRAIN_LAYOUTS[0], 'naming nothing still defaults, as before');

console.log('\n== and a card actually plays ==');
const card = published.find(l => l.id === 'card-take-and-hold-vs-purge-the-foe-3') || published[0];
const g = mk({ layoutId: card.id, missionId: 'takeandhold', deployId: 'hammer' });
ok(g.layout.id === card.id, 'the game picked up the card', g.layout.id);
ok(g.objectives.length === 5 || g.objectives.length === 6, 'five or six typed objectives, as the card draws them', g.objectives.length);
ok(g.features.some(f => f.cat === 'dense'), 'its terrain came with it', g.features.length + ' features');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
