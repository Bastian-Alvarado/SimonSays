/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: channel point rewards (server/engine/twitch-rewards.js,
 * shared/twitch-rewards.js) — making and changing them, only the ones this
 * app made, and what viewers redeemed, settled once. Twitch is a stand-in,
 * so nothing leaves this machine.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, bus, EVENTS, fs, test } from './harness.js';

const rewards = await import('../../engine/twitch-rewards.js');
const { runSteps } = await import('../../engine/steps.js');
const { cleanReward, fromTwitch, NEW_REWARD, toTwitch } = await import('../../../shared/twitch-rewards.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const raw = (id, title, over = {}) => ({ id, title, cost: 100, prompt: '', background_color: '#00ff00', is_enabled: true, is_paused: false, is_user_input_required: false, should_redemptions_skip_request_queue: false, ...over });
let onTwitch = [];
let ours = [];
let waiting = {};
let refuse = '';
let duringLook = null;
const calls = [];
const no = () => { if (refuse) throw Object.assign(new Error(`Twitch: ${refuse}`), { why: refuse }); };
const fake = {
  fetchRewards: async () => onTwitch,
  ownRewards: async () => { no(); return onTwitch.filter((r) => ours.includes(r.id)); },
  waitingRedemptions: async (id) => { const was = waiting[id] || []; await duringLook?.(); return was; },
  saveReward: async (id, body) => { no(); calls.push(['save', id, body]); const next = { ...(onTwitch.find((r) => r.id === id) || {}), ...body, id: id || 'new', max_per_stream_setting: { is_enabled: body.is_max_per_stream_enabled, max_per_stream: body.max_per_stream } }; onTwitch = [...onTwitch.filter((r) => r.id !== next.id), next]; if (!id) ours.push('new'); return next; },
  deleteReward: async (id) => { no(); calls.push(['delete', id]); onTwitch = onTwitch.filter((r) => r.id !== id); },
  settleRedemptions: async (rewardId, ids, done) => { no(); calls.push(['settle', rewardId, ids, done]); return ids.map((id) => ({ id })); },
};
const redeemed = (id, rewardId, over = {}) => bus.emit(EVENTS.EVENT, { type: 'twitch_redemption', platform: 'twitch', user: 'Beto', data: { redemptionId: id, rewardId, reward: 'Suya', cost: 100, waiting: true, userId: '9', input: 'hola', ...over } });
const codeOf = (p) => p.then(() => '', (e) => e.code || e.message);

const G = {};
try {
  rewards.initTwitchRewards();
  rewards._test.use(fake);
  rewards._test.reset();
  onTwitch = [raw('a', 'De Twitch', { cost: 50 }), raw('b', 'Suya'), raw('c', 'Sola', { cost: 300, should_redemptions_skip_request_queue: true })];
  ours = ['b', 'c'];
  waiting = { b: [{ id: 'r1', user_name: 'Ana', user_id: '1', user_input: 'Celeste', redeemed_at: '2026-01-01T00:00:00Z', reward: { id: 'b', title: 'Suya', cost: 100 } }] };
  // Redeemed before the rewards were ever read: they are read then.
  redeemed('r0', 'b');
  await new Promise((r) => { setTimeout(r, 2_100); });
  G.unknown = rewards._test.state().queue.map((x) => x.id);
  // One redeemed while the list was on its way stays; one settled meanwhile does not come back.
  duringLook = async () => { duringLook = null; redeemed('r2', 'b'); };
  await rewards.refresh();
  G.first = rewards._test.state().queue.map((x) => x.id);
  await rewards.refresh();
  G.list = structuredClone(rewards._test.state());
  // One of a reward SimonSays did not make, and one Twitch marks done itself, are nothing to settle.
  redeemed('x1', 'a'); redeemed('x2', 'c', { waiting: false }); redeemed('r2', 'b');
  G.queue = rewards._test.state().queue.map((x) => x.id);

  duringLook = async () => { duringLook = null; await rewards.settle(['r1'], true); };
  await rewards.refresh();
  G.settled = { queue: rewards._test.state().queue.map((x) => x.id), calls: calls.splice(0) };
  G.again = await codeOf(rewards.settle(['r1'], true));
  bus.emit('twitch:redemption', { id: 'r2', status: 'canceled' });
  G.elsewhere = rewards._test.state().queue.length;
  redeemed('r3', 'b');
  refuse = 'gone';
  G.gone = [await codeOf(rewards.settle(['r3'], false)), rewards._test.state().queue.length];
  refuse = '';

  G.made = await rewards.save({ title: '  Nueva   cosa ', cost: 700, perStream: 3 });
  await rewards.save({ id: 'b', paused: true });
  G.saves = calls.splice(0);
  G.paused = rewards._test.state().list.find((r) => r.id === 'b').paused;
  G.notOurs = [await codeOf(rewards.save({ id: 'a', cost: 5 })), await codeOf(rewards.remove('a')), await codeOf(rewards.save({ title: '   ' })), await codeOf(rewards.save({ id: 'zz', cost: 1 }))];
  refuse = 'duplicate';
  G.duplicate = await codeOf(rewards.save({ title: 'Suya' }));
  refuse = '';
  G.refusedCalls = calls.splice(0).length;
  redeemed('r4', 'b');
  await rewards.remove('b');
  G.removed = [rewards._test.state().list.some((r) => r.id === 'b'), rewards._test.state().queue.length, calls.splice(0)];

  // More wait than Twitch gives at once: settling those brings the rest.
  ours.push('m'); onTwitch.push(raw('m', 'Mucha', { cost: 900 }));
  const many = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, user_name: 'Z', user_id: '3', user_input: '', redeemed_at: new Date(1_700_000_000_000 + i * 1000).toISOString(), reward: { id: 'm', title: 'Mucha', cost: 900 } }));
  waiting = { m: many.slice(0, 50) };
  await rewards.refresh();
  // Twitch stumbles: nothing known is lost, and its answer says so.
  const waits = fake.waitingRedemptions;
  fake.waitingRedemptions = async () => { throw new Error('Twitch Helix 500'); };
  refuse = 'failed';
  await rewards.refresh();
  G.stumble = [rewards._test.state().queue.length, rewards._test.state().list.filter((r) => r.ours).map((r) => r.id).sort(), rewards._test.state().error];
  fake.waitingRedemptions = waits; refuse = '';
  waiting = { m: many.slice(50) };
  await rewards.settle(many.slice(0, 50).map((x) => x.id), true);
  await new Promise((r) => { setTimeout(r, 2_100); });
  G.rest = rewards._test.state().queue.map((x) => x.id);
  // Asked again while a look is on its way: what changed meanwhile is read.
  duringLook = async () => { duringLook = null; onTwitch = onTwitch.map((r) => (r.id === 'm' ? { ...r, cost: 950 } : r)); rewards.refresh(); };
  await rewards.refresh();
  G.reread = rewards._test.state().list.find((r) => r.id === 'm').cost;
  onTwitch = onTwitch.filter((r) => r.id !== 'm'); waiting = {};
  await rewards.refresh();
  calls.length = 0;

  // From an action.
  const services = { twitchRewards: { settle: rewards.settleOne, change: rewards.change } };
  const run = (config, event) => runSteps([{ type: 'twitch_reward', config }], { user: { name: 'Ana' }, event, input: '1.500', platform: 'twitch' }, services);
  await run({ rewardOp: 'refund' }, { type: 'twitch_redemption', redemptionId: 'r9', rewardId: 'c', waiting: true });
  await run({ rewardOp: 'done' }, { type: 'twitch_follow' });
  await run({ rewardOp: 'refund' }, { type: 'twitch_redemption', redemptionId: 'r10', rewardId: 'c', waiting: false });
  await run({ rewardOp: 'cost', rewardId: 'c', rewardCost: '{input}' }, {});
  await run({ rewardOp: 'cost', rewardId: 'c', rewardCost: 'mucho' }, {});
  await run({ rewardOp: 'off', rewardId: 'c' }, {});
  G.steps = calls.splice(0);
  G.noneCode = await codeOf(rewards.settleOne({ type: 'twitch_follow' }, true));

  refuse = 'scope';
  await rewards.refresh();
  G.scope = { error: rewards._test.state().error, seen: rewards._test.state().list.length };
} catch (err) {
  G.error = err;
} finally {
  rewards._test.reset();
  rewards._test.use(null);
}

test('the rewards are read with which ones this app made, and what waits of those', () => {
  if (G.error) throw G.error;
  assert.deepEqual(G.unknown, ['r1']);
  assert.deepEqual(G.first, ['r1', 'r2'], 'one redeemed while Twitch was asked was lost');
  assert.deepEqual(G.list.list.map((r) => [r.title, r.ours]), [['De Twitch', false], ['Suya', true], ['Sola', true]], 'cheapest first');
  assert.equal(G.list.queue[0].input, 'Celeste');
  assert.deepEqual(G.queue, ['r1', 'r2']);
  assert.deepEqual(G.scope, { error: 'scope', seen: 3 }, 'without the permission the rewards are still shown');
});

test('a stumble of Twitch loses nothing, more than fifty waiting all come, and a change during a look is read', () => {
  assert.deepEqual(G.stumble, [50, ['c', 'm', 'new'], 'failed']);
  assert.deepEqual(G.rest, Array.from({ length: 10 }, (_, i) => `m${50 + i}`));
  assert.equal(G.reread, 950);
});

test('what was redeemed is settled once, here or on Twitch', () => {
  assert.deepEqual(G.settled.queue, ['r2'], 'one settled came back from an older answer');
  assert.deepEqual(G.settled.calls, [['settle', 'b', ['r1'], true]]);
  assert.equal(G.again, 'redemption_gone');
  assert.equal(G.elsewhere, 0);
  assert.deepEqual(G.gone, ['redemption_gone', 0]);
});

test('a reward is made and changed whole, so no limit of it is lost, and only if this app made it', () => {
  const [, make, change] = [null, ...G.saves];
  assert.equal(G.made.title, 'Nueva cosa');
  assert.equal(make[1], '');
  assert.equal(make[2].max_per_stream, 3);
  assert.equal(make[2].is_global_cooldown_enabled, false);
  assert.equal('is_paused' in make[2], false, 'a new reward cannot be made paused');
  assert.equal(change[2].is_paused, true);
  assert.equal(change[2].title, 'Suya');
  assert.equal(G.paused, true);
  assert.deepEqual(G.notOurs, ['reward_not_ours', 'reward_not_ours', 'reward_no_title', 'reward_gone']);
  assert.equal(G.duplicate, 'reward_same_title');
  assert.equal(G.refusedCalls, 0);
  assert.deepEqual(G.removed, [false, 0, [['delete', 'b']]]);
  const back = fromTwitch({ id: 'q', ...toTwitch(cleanReward({ title: 'Q', cooldown: 120, perUser: 2 })), global_cooldown_setting: { is_enabled: true, global_cooldown_seconds: 120 }, max_per_user_per_stream_setting: { is_enabled: true, max_per_user_per_stream: 2 }, max_per_stream_setting: { is_enabled: false, max_per_stream: 9 } }, true);
  assert.deepEqual([back.cooldown, back.perUser, back.perStream, back.color], [120, 2, 0, NEW_REWARD.color]);
  const typed = cleanReward({ title: 'x'.repeat(99), cost: 0, perStream: -4, color: 'rojo', cooldown: '' });
  assert.deepEqual([typed.title.length, typed.cost, typed.perStream, typed.color, typed.cooldown], [45, 1, 0, NEW_REWARD.color, 0]);
});

test('an action settles the redemption that set it off, or changes a reward', () => {
  assert.deepEqual(G.steps.map((c) => (c[0] === 'save' ? [c[1], c[2].cost, c[2].is_enabled] : c)), [
    ['settle', 'c', ['r9'], false], ['c', 1500, true], ['c', 1500, false],
  ]);
  assert.equal(G.noneCode, 'redemption_none');
});

test('rewards are the streamer’s: a moderator looks and settles, and no page OBS shows is told', () => {
  const ws = read('../api/ws.js');
  assert.ok(/\[C2S\.TWITCH_REWARDS\]: \['list', 'settle'\]/.test(ws));
  assert.ok(/PAGE_HIDDEN = \[[^\]]*'channelRewards'/.test(ws));
  const tw = read('../platforms/twitch.js');
  for (const topic of ['redemption.update', '.add', '.update', '.remove']) assert.ok(tw.includes(`channel.channel_points_custom_reward${topic === 'redemption.update' ? '_redemption.update' : topic}'`), topic);
});
