/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: moments of the app's own that set actions off
 * (server/engine/moments.js, goals.js) — a giveaway opened, a question asked,
 * a game requested, a step of the plan started, a goal reached — once each,
 * never as an alert, and never by the action they had just set off.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After game-requests.js.
 */

import { SCRIPT_URL, assert, bus, collection, engine, EVENTS, fs, normaliseChat, said, test } from './harness.js';

const giveaway = await import('../../engine/giveaway.js');
const questions = await import('../../engine/questions.js');
const requests = await import('../../engine/game-requests.js');
const plan = await import('../../engine/plan.js');
const goals = await import('../../engine/goals.js');
const live = collection('stream_live');
const { MOMENTS } = await import('../../engine/moments.js');
const { ALERT_TYPES } = await import('../../engine/alerts.js').then((m) => ({ ALERT_TYPES: JSON.stringify(m.ALERT_TYPES || m.EVENT_TYPES || []) }));
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));

const kept = ['actions', 'omnibar', 'omnibars', 'layouts', 'plan', 'questions', 'question_settings', 'giveaway', 'game_requests', 'stream_live']
  .map((n) => [n, collection(n)]).filter(([, c]) => c.get()).map(([n, c]) => [n, c, structuredClone(c.get())]);
const told = [];
const onTrigger = (e) => { if (MOMENTS.includes(e.type)) told.push(e); };
bus.on(EVENTS.TRIGGER, onTrigger);
const asEvents = [];
const onEvent = (e) => { if (MOMENTS.includes(e.type)) asEvents.push(e); };
bus.on(EVENTS.EVENT, onEvent);
const since = async (run) => { const n = told.length; await run(); await wait(); return told.slice(n); };

const action = (id, type, config, steps) => engine.store.saveAction({
  id, name: id, enabled: true, trigger: { id: `tr-${id}`, category: 'system', type, config },
  actions: steps.map((s, n) => ({ id: `${id}-${n}`, ...s })),
});
const say = (message) => ({ type: 'twitch_chat', config: { message } });

const G = {};
try {
  // ------------------------------------------------------------ giveaway
  action('m-giveaway', 'giveaway_opened', {}, [say('Sorteo de {event.prize} con {event.keyword}')]);
  await giveaway.control('reset');
  G.opened = await since(() => giveaway.control('open', { prize: 'Un juego', keyword: '!sorteo', durationMs: 300_000 }));
  G.again = await since(() => giveaway.control('open', { prize: 'Otro' }).catch(() => {}));
  await giveaway.control('reset');

  // ------------------------------------------------------------ questions
  questions.clear();
  action('m-question', 'question_asked', {}, [say('Pregunta de {user}: {message}'), { type: 'question_add', config: { text: 'eco {random.1-999999}', asker: 'Eco' } }]);
  G.asked = await since(() => questions.addQuestion({ user: 'Ana', userId: '7', platform: 'twitch', text: '¿Hoy hay terror?' }));
  G.repeated = await since(() => questions.addQuestion({ user: 'Ana', userId: '7', platform: 'twitch', text: '¿hoy hay terror?' }));
  G.queue = questions.getQuestions().items.map((q) => q.user);

  // ------------------------------------------------------------ game requests
  const CH = '700000000000009001';
  requests.control({ op: 'settings', settings: { channelId: CH } });
  const post = (id, msg, over = {}) => bus.emit('discord:message_elsewhere', normaliseChat({ platform: 'discord', user: 'Beto', userId: '770000000000000901', msg, raw: { channelId: CH, messageId: id }, ...over }));
  G.requested = await since(() => post('810000000000000901', 'Celeste'));
  G.notRequests = await since(() => { post('810000000000000901', 'Celeste'); post('810000000000000902', '!top'); post('810000000000000903', 'hola', { raw: { channelId: '1', messageId: '9' } }); });

  // ------------------------------------------------------------ the plan
  action('m-step', 'plan_step_started', { stepText: 'mario' }, [say('Toca {event.step} ({event.number}/{event.count}), luego {event.next}')]);
  const steps = [{ id: 'p-a', text: 'Charla' }, { id: 'p-b', text: 'Súper Márió', note: 'con el chat' }, { id: 'p-c', text: 'Preguntas' }];
  plan.setPlan({ ...plan.getPlan(), items: steps, currentId: '' });
  G.first = await since(() => plan.goto('p-a'));
  G.second = await since(() => plan.goto('p-b'));
  G.reworded = await since(() => { const p = plan.getPlan(); plan.setPlan({ ...p, items: p.items.map((i) => (i.id === 'p-b' ? { ...i, note: 'otra' } : i)) }); });
  // An action that moves the plan on as a step starts: on by one, not to the end of the night.
  action('m-skip', 'plan_step_started', {}, [{ type: 'plan_next', config: {} }]);
  plan.setPlan({ ...plan.getPlan(), currentId: '' });
  await since(() => plan.goto('p-a'));
  G.skippedTo = plan.getPlan().currentId;
  // It moved on to a step another action waits for, and that one ran.
  G.nextRan = said.filter((s) => s.startsWith('Toca Súper Márió')).length;
  engine.store.saveAction({ ...collection('actions').get().find((a) => a.id === 'm-skip'), enabled: false });

  // ------------------------------------------------------------ goals
  const stat = (key, value) => bus.emit(EVENTS.STAT, { key, value });
  const slot = (id, over) => ({ id, type: 'goal', text: id, goalSource: 'followers', goalTarget: 1000, goalValue: 0, ...over });
  const bar = (...items) => engine.store.setOmnibar({ ...collection('omnibar').get(), items });
  stat('twitchFollowers', 990);
  const layout = (id, source, target, manualValue = 0) => ({ id, name: id, layers: [{ uid: `${id}-g`, type: 'goal', config: { source, target, manualValue, label: 'Seguidores' } }] });
  bar(slot('g-follow'), slot('g-hand', { goalSource: 'manual', goalTarget: 100 }), slot('g-views', { goalSource: 'viewers', goalTarget: 20 }));
  engine.store.setLayouts([layout('l-1', 'followers', 1000), layout('l-2', 'followers', 1000)]);
  await wait();
  action('m-goal', 'goal_reached', { goalId: 'g-follow' }, [say('Meta {event.name}: {event.value} de {event.target}')]);
  action('m-hand', 'goal_reached', { goalId: 'g-hand' }, [say('A mano: {event.value}'), { type: 'goal_change', config: { slotId: 'g-hand', goalMode: 'set', value: '0' } }, { type: 'goal_change', config: { slotId: 'g-hand', goalMode: 'set', value: '100' } }]);
  G.under = await since(() => stat('twitchFollowers', 999));
  G.reached = await since(() => stat('twitchFollowers', 1001));
  G.wobble = await since(() => { stat('twitchFollowers', 999); stat('twitchFollowers', 1002); });
  G.fellFar = await since(() => { stat('twitchFollowers', 850); stat('twitchFollowers', 1000); });
  G.newTarget = await since(() => bar(slot('g-follow', { goalTarget: 500 }), slot('g-hand', { goalSource: 'manual', goalTarget: 100 }), slot('g-views', { goalSource: 'viewers', goalTarget: 20 })));
  // Two streams: one that was on already, and one that starts later.
  const stream = (id, startedAt) => live.set({ session: { ...(live.get()?.session || {}), id, n: 1, startedAt, endedAt: null } });
  stream('m-1', Date.now() - 3_600_000);
  G.already = await since(() => { stat('twitchViewers', 0); stat('twitchViewers', 25); });
  stream('m-2', Date.now() + 600_000);
  stat('twitchViewers', 5);
  G.viewers = await since(() => { stat('twitchViewers', 25); stat('twitchViewers', 3); stat('twitchViewers', 25); });
  G.reconnected = await since(() => { stat('twitchViewers', 0); stat('twitchViewers', 30); });
  const bars = structuredClone(collection('omnibar').get());
  G.away = await since(() => { bar(); stat('twitchViewers', 15); engine.store.setOmnibar(bars); stat('twitchViewers', 25); });
  stream('m-3', Date.now() + 1_200_000);
  G.nextStream = await since(() => stat('twitchViewers', 30));
  G.byHand = await since(() => bar(slot('g-hand', { goalSource: 'manual', goalTarget: 100, goalValue: 100 })));
  G.profile = await since(() => { bar(slot('g-hand', { goalSource: 'manual', goalTarget: 100, goalValue: 5 })); goals.learnFrom(() => bar(slot('g-hand', { goalSource: 'manual', goalTarget: 100, goalValue: 150 }))); });
  // One goal filled by the action of another.
  action('m-chain', 'goal_reached', { goalId: 'g-one' }, [{ type: 'goal_change', config: { slotId: 'g-two', goalMode: 'add', value: '1' } }]);
  action('m-chained', 'goal_reached', { goalId: 'g-two' }, [say('Segunda meta')]);
  const two = (n) => [slot('g-one', { goalSource: 'manual', goalTarget: 10, goalValue: n }), slot('g-two', { goalSource: 'manual', goalTarget: 1 })];
  bar(...two(0));
  G.chain = await since(() => bar(...two(10)));
  // A backup put back, with a goal already full.
  const full = structuredClone(collection('omnibar').get());
  full.items = [slot('g-back', { goalSource: 'manual', goalTarget: 10, goalValue: 10 })];
  bar(slot('g-back', { goalSource: 'manual', goalTarget: 10, goalValue: 1 }));
  G.restored = await since(() => { engine.importConfig({ ...engine.exportConfig(), collections: { omnibar: full } }); stat('twitchFollowers', 1000); });
  G.known = await since(() => goals.check());
} finally {
  bus.off(EVENTS.TRIGGER, onTrigger);
  bus.off(EVENTS.EVENT, onEvent);
  for (const id of ['m-giveaway', 'm-question', 'm-step', 'm-skip', 'm-goal', 'm-hand', 'm-chain', 'm-chained']) collection('actions').update((all) => all.filter((a) => a.id !== id));
  for (const [, c, v] of kept) c.set(v);
  goals.learnFrom(() => goals.check());
}

const kinds = (list) => list.map((e) => `${e.type}:${e.user}`);

test('a giveaway opening sets actions off, once, with its prize and its word', () => {
  assert.deepEqual(kinds(G.opened), ['giveaway_opened:Un juego']);
  assert.deepEqual(G.opened[0].data, { prize: 'Un juego', keyword: '!sorteo', seconds: 300 });
  assert.deepEqual(G.again, [], 'one refused told as opened');
  assert.ok(said.includes('Sorteo de Un juego con !sorteo'));
});

test('a question sets actions off as it arrives, with who and what; the same one again does not, nor one the action itself adds', () => {
  assert.deepEqual(kinds(G.asked), ['question_asked:Ana', 'question_asked:Eco']);
  assert.ok(!said.some((s) => s.startsWith('Pregunta de Eco')), 'the action ran for the question it had added');
  assert.equal(G.asked[0].platform, 'twitch');
  assert.ok(said.includes('Pregunta de Ana: ¿Hoy hay terror?'));
  assert.deepEqual(G.repeated, []);
  assert.deepEqual(G.queue, ['Ana', 'Eco'], 'the action went on answering itself, or its own step did nothing');
});

test('a game requested sets actions off; a command, the same message or another channel does not', () => {
  assert.deepEqual(kinds(G.requested), ['game_requested:Beto']);
  assert.equal(G.requested[0].data.game, 'Celeste');
  assert.deepEqual(G.notRequests, []);
});

test('a step of the plan starting sets actions off, any or one by its words, accents aside; editing it does not', () => {
  assert.deepEqual([kinds(G.first), kinds(G.second), G.reworded], [['plan_step_started:Charla'], ['plan_step_started:Súper Márió'], []]);
  assert.ok(said.includes('Toca Súper Márió (2/3), luego Preguntas'));
  assert.ok(!said.some((s) => s.startsWith('Toca Charla')), 'a step without those words ran it');
  assert.equal(G.skippedTo, 'p-b', 'an action that moves the plan on ran away with it');
  assert.equal(G.nextRan, 2, 'the action waiting for the step it moved to did not run');
});

test('a goal reached is told once however many places show it, and only on getting there', () => {
  assert.deepEqual(G.under, []);
  assert.equal(G.reached.length, 1, 'the same goal on a bar and two layouts was told more than once');
  assert.deepEqual([G.reached[0].data.value, G.reached[0].data.target, G.reached[0].data.goalIds], [1001, 1000, ['g-follow', 'l-1/l-1-g', 'l-2/l-2-g']]);
  assert.equal(said.filter((s) => s.startsWith('Meta g-follow')).length, 2);
  assert.deepEqual(G.wobble, [], 'one follower leaving and another coming told it again');
  assert.equal(G.fellFar.length, 1);
  assert.deepEqual(G.newTarget, [], 'a target already passed was told as reached');
});

test('viewers count once a stream; a goal kept by hand, each time; another profile is where things stand', () => {
  assert.deepEqual([G.already, G.viewers.length, G.reconnected, G.away, G.nextStream.length], [[], 1, [], [], 1]);
  assert.deepEqual(kinds(G.chain), ['goal_reached:g-one', 'goal_reached:g-two']);
  assert.ok(said.includes('Segunda meta'), 'a goal filled by the action of another was let go');
  assert.deepEqual(G.restored, [], 'a goal in a backup was told as reached');
  assert.equal(G.byHand[0].user, 'g-hand');
  assert.equal(said.filter((s) => s.startsWith('A mano')).length, 1, 'an action that fills the goal again set itself off');
  assert.deepEqual([G.profile, G.known], [[], []]);
});

test('these moments are only for actions, and the editor offers each with its words in both languages', () => {
  assert.deepEqual(asEvents, []);
  const [view, picker, types] = ['../../web/components/views/ActionsView.tsx', '../../web/components/VariablePicker.tsx', '../../web/types.ts'].map(read);
  for (const type of MOMENTS) {
    assert.ok(view.includes(`{ value: '${type}', label: t.`), type);
    assert.ok(picker.includes(`  ${type}: [`), `${type} has no values listed`);
    assert.ok(types.includes(`'${type}'`), type);
    assert.ok(!ALERT_TYPES.includes(type) && !read('../../web/components/views/AlertsView.tsx').includes(`'${type}'`), `${type} is offered as an alert`);
  }
});
