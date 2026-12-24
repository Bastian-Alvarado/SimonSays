/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: deck buttons pressed twice (2026-12-23), any of them by choice
 * and the ones that end or clear something without being asked.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, engine, fs, test } from './harness.js';
import { asksByItself, asksTwice } from '../../../shared/dock-confirm.js';
import { DOCK_BUILTINS, counterBuiltinId } from '../../../shared/dock-builtins.js';

const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8').split('\r\n').join('\n');

test('only what cannot be taken back asks by itself', () => {
  assert.deepEqual(DOCK_BUILTINS.filter((b) => asksByItself({ builtin: b.id })).map((b) => b.id), ['timer_reset', 'countdown_reset', 'deaths_reset']);
  assert.equal(asksByItself({ builtin: counterBuiltinId('sustos', 'reset') }), true);
  assert.equal(asksByItself({ builtin: counterBuiltinId('sustos', 'add') }), false);
  const step = (type, config = {}) => ({ type, config });
  const asks = (steps, others = []) => asksByItself({ actionId: 'a' }, [{ id: 'a', actions: steps }, ...others]);
  assert.equal(asks([step('obs_scene')]), false);
  assert.equal(asks([{ type: 'condition', thenActions: [], elseActions: [step('obs_stop_stream')] }]), true, 'a stream ended inside a Condition');
  assert.equal(asks([step('twitch_start_raid', { target: 'ana' })]), true);
  assert.equal(asks([step('twitch_start_raid', { raidOp: 'cancel' })]), false, 'calling a raid off is the way back');
  // Ended by an action this one runs; and two that run each other do not go round for ever.
  const run = (actionId) => step('trigger_action', { actionId });
  assert.equal(asks([run('b')], [{ id: 'b', actions: [step('obs_stop_stream')] }]), true, 'an action that runs the one that ends the stream');
  assert.equal(asks([run('b')], [{ id: 'b', actions: [run('a'), run('gone')] }]), false);
  // An action since deleted, or one still arriving.
  assert.equal(asksByItself({ actionId: 'a' }, undefined), false);
});

test('any button can be set to ask, or to stop asking', () => {
  assert.equal(asksTwice({ builtin: 'deaths_reset' }), true);
  assert.equal(asksTwice({ builtin: 'deaths_reset', confirm: false }), false);
  assert.equal(asksTwice({ builtin: 'spotify_next', confirm: true }), true);
});

const before = engine.store.getDockButtons();
const saved = engine.store.setDockButtons([
  { id: 'c1', builtin: 'spotify_next', confirm: true },
  { id: 'c2', builtin: 'deaths_reset', confirm: false },
  { id: 'c3', builtin: 'deaths_add', confirm: 'yes' },
]);
engine.store.setDockButtons(before);

test('the choice is kept, and one never made is not made up', () => {
  assert.deepEqual(saved.map((b) => b.confirm), [true, false, undefined]);
  assert.ok(!('confirm' in saved[2]));
});

test('the first tap asks on the button itself, and forgets when no second comes', () => {
  const grid = read('../../web/components/DockActionsGrid.tsx');
  const press = grid.slice(grid.indexOf('const press = async'), grid.indexOf('await runDockAction('));
  assert.ok(press.includes('if (!armed && asksTwice(runs, streamActions)) {'), 'the deck does not ask');
  assert.ok(press.indexOf('asksTwice(runs') < press.indexOf("'running' }"), 'it runs before it asks');
  assert.ok(press.includes('TAP_AGAIN_MS)') && press.includes("new CustomEvent('ss-deck-press', { detail: button.id })"), 'a first tap is never forgotten');
  assert.ok(grid.includes("(state === 'armed' && t.dockTapAgain)"));
  // Two quick taps are two taps on a phone, not a zoom.
  assert.ok(grid.includes("'touch-manipulation select-none hover:bg-zinc-900"));
});

test('Dock Actions has the switch on every button, in both languages', () => {
  const view = read('../../web/components/DeckEditing.tsx');
  assert.ok(view.includes('<Switch label={t.dockConfirm} on={twice} onChange={(confirm) => onPatch({ confirm })} />'));
  const words = read('../../web/constants.ts');
  for (const key of ['dockTapAgain', 'dockConfirm', 'dockConfirmHint', 'dockConfirmBadge']) assert.equal((words.match(new RegExp(`^    ${key}: `, 'gm')) || []).length, 2, key);
});
