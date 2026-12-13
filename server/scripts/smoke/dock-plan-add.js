/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: adding a step to the stream plan from the dock's Plan panel.
 *
 * The dock showed the plan and moved through it, but anything that came up
 * mid-stream meant leaving for the Stream plan screen. A step can now be added
 * from the dock, at the end or as the next one, with its own message so it
 * cannot undo an edit made on the Stream plan screen at the same moment.
 *
 * Runs through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, engine, fs, test } from './harness.js';
import * as plan from '../../engine/plan.js';

const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const { C2S } = await import('../../../shared/protocol.js');
const { mayAsk } = await import('../../api/ws.js');
const before = plan.getPlan();
const texts = () => plan.getPlan().items.map((i) => i.text);

test('a step added from the dock goes at the end, or straight after the current one', () => {
  engine.store.setPlan({ items: [{ id: 'd1', text: 'Intro' }, { id: 'd2', text: 'Among Us' }, { id: 'd3', text: 'Charla' }], currentId: 'd1' });
  assert.deepEqual(engine.store.planAdd({ text: '  Sorteo  ', where: 'end' }), { ok: true });
  assert.deepEqual(texts(), ['Intro', 'Among Us', 'Charla', 'Sorteo'], 'not at the end, or not trimmed');
  engine.store.planAdd({ text: 'Raid de vuelta', where: 'next' });
  assert.deepEqual(texts(), ['Intro', 'Raid de vuelta', 'Among Us', 'Charla', 'Sorteo'], 'not straight after the current step');
  assert.equal(plan.getPlan().currentId, 'd1', 'adding moved the mark');
  // Anything but "next" is the end.
  engine.store.planAdd({ text: 'Despedida', where: 'somewhere' });
  assert.equal(texts().at(-1), 'Despedida');
});

test('the dock is told why a step was not added: nothing written, or a full plan', () => {
  assert.throws(() => engine.store.planAdd({ text: '   ' }), (err) => err.code === 'plan_step_empty');
  engine.store.setPlan({ items: Array.from({ length: plan.MAX_PLAN_ITEMS }, (_, n) => ({ id: `f${n}`, text: `Step ${n}` })), currentId: '' });
  assert.throws(() => engine.store.planAdd({ text: 'One more' }), (err) => err.code === 'plan_full' && err.vars?.n === plan.MAX_PLAN_ITEMS);
  assert.equal(plan.getPlan().items.length, plan.MAX_PLAN_ITEMS, 'a full plan dropped a step');
  // A game request put into a full plan says the same, with the number its words need.
  assert.ok(read('../engine/game-requests.js').includes("throw refusal('plan_full', 'the plan is full', { n: plan.MAX_PLAN_ITEMS })"));
  engine.store.setPlan(before);
});

test('a moderator may add a step, as they may edit the plan; the stream page may not', () => {
  assert.equal(C2S.PLAN_ADD, 'plan_add');
  assert.ok(mayAsk({ role: 'mod' }, C2S.PLAN_ADD));
  assert.ok(!mayAsk({ role: 'page' }, C2S.PLAN_ADD));
  assert.ok(read('../api/ws.js').includes('case C2S.PLAN_ADD:\n        return reply(engine.store.planAdd(payload));'));
});

test('the dock’s Plan panel has the add box, with "Up next" only when there is a step to put it after, and the words in both languages', () => {
  const dock = read('../../web/components/DockPlan.tsx');
  assert.ok(dock.includes('data-plan-dock="add"') && dock.includes('data-plan-dock="add-next"'));
  assert.ok(dock.includes('canBeNext={!finished && at < items.length - 1}'));
  assert.ok(dock.includes('{planAdd && <AddStep planAdd={planAdd} canBeNext={false} t={t} />}'), 'an empty plan has no way to start one from the dock');
  assert.ok(read('../../web/App.tsx').includes('planAdd={system.actions.planAdd}'));
  assert.ok(read('../../web/hooks/useStreamSystem.ts').includes("planAdd: (text: string, where: 'end' | 'next') => request(C2S.PLAN_ADD, { text, where }),"));
  const words = read('../../web/constants.ts');
  for (const key of ['planDockAddPlaceholder', 'planDockAdd', 'planDockAddNext', 'planDockAddNextHint', 'planDockEmptyAdd', 'refusePlanFull', 'refusePlanStepEmpty']) {
    assert.equal(words.split(`\n    ${key}:`).length - 1, 2, `${key} is not in both languages once`);
  }
});
