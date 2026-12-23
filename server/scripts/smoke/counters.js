/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the counters the streamer makes, besides deaths (deaths.js):
 * making, naming and deleting them, their values in chat, conditions and text
 * layers, their dock buttons, and their layer.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, chat, engine, fs, said, settle, test } from './harness.js';
import { mod, runCommand } from './chat-steps.js';

const counters = await import('../../engine/counters.js');
const { bus } = await import('../../core/bus.js');
const { fillTemplate } = await import('../../../shared/overlay-vars.js');
const { fillWords } = await import('../../../shared/discord-pages.js');
const { counterBuiltinId, dockBuiltin } = await import('../../../shared/dock-builtins.js');
const { normaliseLayout, LAYER_TYPES } = await import('../../engine/layouts.js');
const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8');

const edit = (op, more) => engine.store.counter({ op, ...more });
const code = (fn) => { try { fn(); return ''; } catch (err) { return err.code; } };
const at = (id) => counters.getCounters()[id];
const valuesBefore = JSON.stringify(counters.getList());

const scares = edit('create', { name: '  Sustos   de la Noche ', emoji: '👻' });
const again = edit('create', { name: 'sustos de la noche' });
const kana = edit('create', { name: 'カウンター' });
const odd = edit('create', { name: 'Constructor', perStream: true });
test('a counter is made from its name: an id that can go in braces, none taken twice, and any alphabet', () => {
  assert.deepEqual(scares, { id: 'sustos-de-la-noche', name: 'Sustos de la Noche', emoji: '👻', perStream: false });
  assert.equal(again.id, 'sustos-de-la-noche-2');
  assert.equal(kana.id, 'counter-2');
  assert.equal(at('constructor'), 0, 'a name JavaScript has a use for must still be a number');
  assert.equal(counters.changeCounter('toString', 'add'), null, 'what nobody made is not a counter');
  assert.equal(engine.snapshot().counterList.length, 5);
  assert.equal(engine.snapshot().counters['counter-2'], 0);
});

test('a counter without a name, one too many, and one that is not there are refused; deaths cannot be deleted', () => {
  assert.equal(code(() => edit('create', { name: '   ' })), 'counter_no_name');
  assert.equal(code(() => edit('edit', { id: kana.id, name: '' })), 'counter_no_name');
  assert.equal(code(() => edit('edit', { id: 'nope', name: 'x' })), 'no_counter');
  assert.equal(code(() => edit('remove', { id: 'deaths' })), 'counter_keep');
  const made = [];
  while (counters.getList().length < counters.MAX_COUNTERS) made.push(edit('create', { name: 'uno más' }).id);
  assert.equal(new Set(made).size, made.length);
  assert.equal(code(() => edit('create', { name: 'uno más' })), 'counter_limit');
  for (const id of made) edit('remove', { id });
});

counters.changeCounter(scares.id, 'set', '4');
edit('edit', { id: scares.id, name: 'Gritos' });
const renamed = counters.getList().find((c) => c.id === scares.id);
edit('edit', { id: 'deaths', name: 'Caídas' });
const deathsNamed = counters.getList().find((c) => c.id === 'deaths').name;
edit('edit', { id: 'deaths', name: '' });
test('a rename keeps the id, the number and the emoji; deaths can be renamed and put back', () => {
  assert.deepEqual(renamed, { ...scares, name: 'Gritos' });
  assert.equal(at(scares.id), 4);
  assert.equal(deathsNamed, 'Caídas');
  assert.equal(counters.getList().find((c) => c.id === 'deaths').name, '');
});

const deathsAt = at('deaths');
runCommand('susto', [
  { type: 'deaths_change', config: { counter: scares.id, value: '{input}', deathsOp: 'auto' } },
  { type: 'twitch_chat', config: { message: `Sustos: {counter.${scares.id}} / {deaths}` } },
  { type: 'condition', config: { logic: { matchType: 'AND', conditions: [{ id: 'c', variable: `counter.${scares.id}`, operator: 'greaterThan', value: '5' }] } },
    thenActions: [{ id: 'cm', type: 'twitch_chat', config: { message: 'ya son muchos' } }], elseActions: [] },
]);
said.length = 0;
chat('!susto', mod);
await settle();
chat('!susto', mod);
await settle();
const heard = said.join('\n');
test('the step changes the counter it names, and its number is in the messages and conditions after it', () => {
  assert.equal(at(scares.id), 6);
  assert.equal(at('deaths'), deathsAt, 'deaths moved too');
  assert.ok(heard.includes(`Sustos: 5 / ${deathsAt}`) && heard.includes(`Sustos: 6 / ${deathsAt}`), heard);
  assert.equal(heard.split('ya son muchos').length - 1, 1, 'the condition should hold only at 6');
});

runCommand('perdido', [
  { type: 'deaths_change', config: { counter: 'borrado', value: '', deathsOp: 'add' } },
  { type: 'twitch_chat', config: { message: 'sigue' } },
]);
said.length = 0;
chat('!perdido', mod);
await settle();
test('a step for a deleted counter changes nothing, not even deaths, and the action goes on', () => {
  assert.equal(at('deaths'), deathsAt);
  assert.ok(said.join('\n').includes('sigue'));
});

const button = counterBuiltinId(scares.id, 'add');
await engine.runDockBuiltin(button);
await engine.runDockBuiltin(counterBuiltinId(scares.id, 'subtract'));
await engine.runDockBuiltin(button);
const pressed = at(scares.id);
await engine.runDockBuiltin(counterBuiltinId(scares.id, 'reset'));
const cleared = at(scares.id);
let atNone = ''; let gone = '';
try { await engine.runDockBuiltin(counterBuiltinId(scares.id, 'subtract')); } catch (err) { atNone = err.code; }
try { await engine.runDockBuiltin('counter:borrado:add'); } catch (err) { gone = err.code; }
const kept = engine.store.setDockButtons([{ id: 'b', builtin: button, label: 'Susto', slot: 0 }]);
test('each counter has dock buttons, kept on the dock, that say so when there is nothing to do', () => {
  assert.equal(pressed, 7);
  assert.equal(cleared, 0);
  assert.equal(atNone, 'deaths_unchanged');
  assert.equal(gone, 'no_counter');
  assert.equal(kept[0]?.builtin, button);
  assert.ok(dockBuiltin(button).repeatable && !dockBuiltin(counterBuiltinId(scares.id, 'reset')).repeatable);
  assert.equal(counterBuiltinId('deaths', 'add'), 'deaths_add');
  for (const bad of ['counter:', 'counter:x', 'counter:x:burn', 'counter:../x:add']) assert.equal(dockBuiltin(bad), null, bad);
});

counters.changeCounter(scares.id, 'set', '1234');
counters.changeCounter(odd.id, 'set', '9');
bus.emit('stream:started', { id: 's', n: 1 });
test('a new stream puts back to zero only the counters that ask for it', () => {
  assert.equal(at(odd.id), 0);
  assert.equal(at(scares.id), 1234);
});

test('a text layer and a Discord page show a counter; one that is not there stays as typed', () => {
  const state = { counters: engine.snapshot().counters };
  assert.equal(fillTemplate(`{counter.${scares.id}} {counter.nope} {counter.toString}`, state), `${(1234).toLocaleString()} {counter.nope} {counter.toString}`);
  assert.equal(fillWords(`Sustos: {counter.${scares.id}} {counter.nope}`, state), `Sustos: ${(1234).toLocaleString()} {counter.nope}`);
});

const layout = normaliseLayout({ id: 'c', name: 'c', layers: [
  { type: 'counter', config: { counter: scares.id, title: ' Sustos ', showEmoji: false, shape: 'stack' } },
  { type: 'counter', config: { counter: '<b>', shape: 'round' } },
] });
test('a layout holds as many counter layers as wanted, each cleaned, and the canvas draws them', () => {
  assert.ok(LAYER_TYPES.includes('counter'));
  assert.deepEqual(layout.layers.map((l) => l.config), [
    { counter: scares.id, title: 'Sustos', showName: true, showEmoji: false, shape: 'stack' },
    { counter: 'deaths', title: '', showName: true, showEmoji: true, shape: 'row' },
  ]);
  assert.ok(layout.layers[0].width > layout.layers[0].height);
  assert.ok(read('../../web/components/CanvasStage.tsx').includes("case 'counter':"));
  const panel = read('../../web/components/views/LayoutsView.tsx');
  assert.ok(read('../../web/components/views/CountersView.tsx').includes('>= MAX_LAYERS') && panel.split('w.layers.length >= MAX_LAYERS').length === 3, 'a full overlay takes a layer the server then drops');
  assert.ok(panel.includes('counters: (system?.data as any)?.counters'), "the text layer's preview has no counters to show");
});

edit('remove', { id: scares.id });
const afterRemove = { list: counters.getList().map((c) => c.id), value: at(scares.id) };
const back = edit('create', { name: 'Sustos de la noche' });
test('a deleted counter takes its number with it, and a backup keeps the names as well as the numbers', () => {
  assert.ok(!afterRemove.list.includes(scares.id) && afterRemove.value === undefined);
  assert.equal(back.id, scares.id);
  assert.equal(at(back.id), 0, 'it began with the number of the one deleted');
  assert.ok(read('../engine/backup.js').includes("{ name: 'counter_list' }"));
});
for (const { id } of counters.getList()) if (id !== 'deaths') edit('remove', { id });
engine.store.setDockButtons([]);
test('and what this file made is gone again', () => assert.equal(JSON.stringify(counters.getList()), valuesBefore));
