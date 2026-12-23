/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: duplicating an action (shared/duplicate-action.js) — the copy
 * has everything and shares nothing, and saving it leaves the original alone.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, fs, engine, test } from './harness.js';
import { copyName, duplicateAction } from '../../../shared/duplicate-action.js';

const original = {
  id: 'dup-1', name: 'Despedida', enabled: true,
  trigger: { id: 'dup-t', category: 'command', type: 'command_trigger', config: { commandId: 'c9' } },
  actions: [
    { id: 's1', type: 'condition', config: { logic: { matchType: 'AND', conditions: [{ id: 'c1', variable: 'user.isMod', operator: 'isTrue', value: '' }] } },
      thenActions: [{ id: 's2', type: 'repeat', config: { times: 2 }, thenActions: [{ id: 's3', type: 'wait', config: { seconds: 1 } }] }],
      elseActions: [{ id: 's4', type: 'stop', config: {} }] },
    { id: 's5', type: 'twitch_chat', config: { message: 'Chao' } },
  ],
};
const before = JSON.stringify(original);
const copy = duplicateAction(original, 'Despedida (copia)');
const idsOf = (steps) => steps.flatMap((s) => [s.id, ...idsOf(s.thenActions || []), ...idsOf(s.elseActions || [])]);
const bare = (steps) => steps.map(({ id, thenActions, elseActions, ...s }) => ({ ...s, then: bare(thenActions || []), else: bare(elseActions || []) }));

test('a copy of an action has every step of it, under ids of its own', () => {
  assert.equal(copy.name, 'Despedida (copia)');
  assert.deepEqual(bare(copy.actions), bare(original.actions));
  assert.deepEqual(copy.trigger.config, original.trigger.config);
  const ids = [copy.id, copy.trigger.id, ...idsOf(copy.actions)];
  assert.equal(new Set(ids).size, 7, 'two of them share an id');
  for (const id of ['dup-1', 'dup-t', ...idsOf(original.actions)]) assert.ok(!ids.includes(id), `${id} is the original's`);
});

test('changing the copy leaves the original as it was, and both are kept', () => {
  copy.actions[0].thenActions[0].thenActions[0].config.seconds = 99;
  copy.actions[0].config.logic.conditions[0].variable = 'user.isVip';
  copy.trigger.config.commandId = 'c10';
  assert.equal(JSON.stringify(original), before);
  engine.store.saveAction(original);
  const kept = engine.store.saveAction(copy);
  assert.deepEqual(kept.filter((a) => /^Despedida/.test(a.name)).map((a) => a.trigger.config.commandId), ['c9', 'c10']);
  engine.store.deleteAction(copy.id);
  assert.ok(engine.store.deleteAction('nobody').some((a) => a.id === 'dup-1'), 'deleting the copy took the original');
  engine.store.deleteAction('dup-1');
});

test('each copy has a name no other action has, whatever is in it', () => {
  assert.equal(copyName('Hola', ['Hola']), 'Hola (copy)');
  assert.equal(copyName('Hola', ['Hola', 'Hola (copia)', 'Hola (copia) 2'], '{name} (copia)'), 'Hola (copia) 3');
  assert.equal(copyName('$& $1', [], '{name} (copy)'), '$& $1 (copy)');
  assert.deepEqual(duplicateAction({ id: 'x', name: 'Sin nada' }, 'y').actions, []);
});

test('the list offers it on every action, and the editor says the copy is not saved', () => {
  const view = fs.readFileSync(new URL('../../web/components/views/ActionsView.tsx', SCRIPT_URL), 'utf8');
  assert.equal(view.split('{rowButtons(action, ').length - 1, 2, 'the cards or the rows are without it');
  assert.ok(view.includes('() => duplicate(action)') && view.includes('data-action-copy'));
  // Opened again after saving, it is an action like any other.
  assert.ok(view.includes('!streamActions.some((a) => a.id === currentAction.id) && ('));
  // A touch screen has no hover to bring them out with.
  assert.ok(view.includes('[@media(hover:none)]:opacity-100'));
});
