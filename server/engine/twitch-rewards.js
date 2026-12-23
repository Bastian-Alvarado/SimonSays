/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The channel's rewards: made, changed, paused and deleted from SimonSays,
 * and what viewers redeemed, waiting to be marked done or given back.
 *
 * Twitch keeps all of it; nothing is stored here. An app may change, and see
 * the waiting redemptions of, only the rewards it made itself. So one made on
 * Twitch is shown but not touched, and can be made again from here.
 *
 * Goes out as `channelRewards`: { list, queue, error, at }.
 */

import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as twitch from '../platforms/twitch.js';
import { cleanReward, fromTwitch, NEW_REWARD, toTwitch } from '../../shared/twitch-rewards.js';

const log = createLogger('rewards');

/** Twitch tells of each change to a reward: several at once are one look. */
const SETTLE_MS = 2_000;
const QUEUE_MOST = 200;

let api = twitch;
let state = { list: [], queue: [], error: '', at: 0 };
let soon = null;
let asking = null;
let again = false;
/** Rewards with more waiting than the fifty Twitch gives at once: the rest is asked for once those are settled. */
let full = new Set();
/** Settled while a look at Twitch was on its way, which may still say they wait. */
const settled = new Map();

const publish = () => bus.emit(EVENTS.CONFIG, { key: 'channelRewards', value: state });
const set = (patch) => { state = { ...state, ...patch }; publish(); };
const find = (id) => state.list.find((r) => r.id === id);

const REFUSED = {
  scope: 'twitch_rewards_scope', affiliate: 'twitch_affiliate', not_ours: 'reward_not_ours', gone: 'reward_gone',
  duplicate: 'reward_same_title', too_many: 'rewards_full', automod: 'reward_automod',
};
const asRefusal = (err) => (err.why ? refusal(REFUSED[err.why] || 'twitch_failed', err.message) : err);

const waitingOf = (r) => ({
  id: String(r.id), rewardId: String(r.reward?.id || r.reward_id || ''), reward: String(r.reward?.title || ''), cost: Number(r.reward?.cost) || 0,
  user: String(r.user_name || r.user_login || ''), userId: String(r.user_id || ''), input: String(r.user_input || '').slice(0, 500), at: Date.parse(r.redeemed_at) || Date.now(),
});
const oldestFirst = (list) => [...new Map(list.map((x) => [x.id, x])).values()].filter((x) => !settled.has(x.id)).sort((a, b) => a.at - b.at).slice(0, QUEUE_MOST);

/** Read the rewards, and what waits, from Twitch. */
export function refresh() {
  // Asked for while a look is on its way, which may have read what has changed since: one more after it.
  if (asking) { again = true; return asking; }
  asking = (async () => {
    do { again = false; await look(); } while (again);
    return state;
  })().finally(() => { asking = null; });
  return asking;
}
async function look() {
  const began = Date.now();
  for (const [id, at] of settled) if (began - at > 60_000) settled.delete(id);
  try {
    const all = await api.fetchRewards();
    let error = '';
    let own;
    // No answer leaves what was known: a hiccup of Twitch's does not make them somebody else's.
    try { own = new Set((await api.ownRewards()).map((r) => String(r.id))); } catch (err) { error = err.why || 'failed'; own = new Set(state.list.filter((r) => r.ours).map((r) => r.id)); }
    const list = all.map((r) => fromTwitch(r, own.has(String(r.id)))).sort((a, b) => a.cost - b.cost || a.title.localeCompare(b.title));
    const waiting = [];
    const unread = new Set();
    full = new Set();
    for (const r of list) {
      if (!r.ours || r.skipQueue) continue;
      try {
        const some = (await api.waitingRedemptions(r.id)).map(waitingOf);
        waiting.push(...some);
        if (some.length >= 50) full.add(r.id);
      } catch (err) {
        log.debug(`could not read what waits of "${r.title}": ${err.message}`);
        unread.add(r.id);
        error ||= err.why === 'scope' ? 'scope' : 'failed';
      }
    }
    // One redeemed while this was being read is not in Twitch's answer yet, and what could not be read is still as it was.
    set({ list, queue: oldestFirst([...waiting, ...state.queue.filter((x) => x.at >= began - 5_000 || unread.has(x.rewardId))]), error, at: Date.now() });
  } catch (err) {
    log.debug(`could not read the rewards: ${err.message}`);
    set({ error: err.code === 'twitch_offline' ? 'offline' : /partner|affiliate/i.test(err.message) ? 'affiliate' : err.status === 401 ? 'scope' : 'failed' });
  }
  return state;
}
const refreshSoon = () => { clearTimeout(soon); soon = setTimeout(() => refresh(), SETTLE_MS); soon.unref?.(); };

/** Make a reward, or change one. */
export async function save({ id = '', ...fields }) {
  const before = id ? find(id) : null;
  if (id && !before) throw refusal('reward_gone', 'that reward is not on Twitch any more');
  if (before && !before.ours) throw refusal('reward_not_ours', 'only the app that made a reward can change it');
  const next = cleanReward(fields, before || NEW_REWARD);
  if (!next.title) throw refusal('reward_no_title', 'a reward needs a title');
  // Twitch reads an empty description as "leave it as it was".
  const body = { ...toTwitch(next), ...(typeof fields.paused === 'boolean' && id ? { is_paused: fields.paused } : {}) };
  let made;
  try { made = await api.saveReward(id, body); } catch (err) { throw asRefusal(err); }
  const reward = fromTwitch(made || { ...body, id }, true);
  set({ list: [...state.list.filter((r) => r.id !== reward.id), reward].sort((a, b) => a.cost - b.cost || a.title.localeCompare(b.title)) });
  log.info(`reward "${reward.title}" ${id ? 'changed' : 'made'}`);
  // The names the editors offer, too.
  refreshSoon();
  return reward;
}

export async function remove(id) {
  const reward = find(id);
  if (reward && !reward.ours) throw refusal('reward_not_ours', 'only the app that made a reward can change it');
  try { await api.deleteReward(id); } catch (err) { if (err.why !== 'gone') throw asRefusal(err); }
  set({ list: state.list.filter((r) => r.id !== id), queue: state.queue.filter((x) => x.rewardId !== id) });
  log.info(`reward "${reward?.title || id}" deleted`);
  refreshSoon();
  return { ok: true };
}

/** Mark what was redeemed done, or give the points back. Answers how many Twitch settled. */
export async function settle(ids, done) {
  const wanted = new Set([ids].flat().map(String).filter(Boolean));
  const waiting = state.queue.filter((x) => wanted.has(x.id));
  if (!waiting.length) throw refusal('redemption_gone', 'that is not waiting any more');
  let count = 0;
  for (const rewardId of new Set(waiting.map((x) => x.rewardId))) {
    const of = waiting.filter((x) => x.rewardId === rewardId).map((x) => x.id);
    for (let i = 0; i < of.length; i += 50) count += await settleSome(rewardId, of.slice(i, i + 50), done);
  }
  return { ok: true, count };
}
async function settleSome(rewardId, ids, done) {
  let answer;
  try {
    answer = await api.settleRedemptions(rewardId, ids, done);
  } catch (err) {
    // Settled on Twitch meanwhile.
    if (err.why === 'gone') { forget(ids); throw refusal('redemption_gone', err.message); }
    throw asRefusal(err);
  }
  forget(ids);
  return answer.length;
}
function forget(ids) {
  for (const id of ids) settled.set(id, Date.now());
  const gone = state.queue.filter((x) => ids.includes(x.id));
  if (!gone.length) return;
  // More wait on Twitch than were read: the next of them take their place.
  if (state.queue.length >= QUEUE_MOST || gone.some((x) => full.has(x.rewardId))) refreshSoon();
  set({ queue: state.queue.filter((x) => !ids.includes(x.id)) });
}

/** The same for the redemption that set an action off, which may not have reached the list yet. */
export async function settleOne({ redemptionId, rewardId, waiting } = {}, done) {
  if (!redemptionId || !rewardId) throw refusal('redemption_none', 'this action was not set off by a channel point reward');
  if (waiting === false) throw refusal('redemption_done_already', 'Twitch marks this reward done by itself, so there is nothing to give back');
  await settleSome(String(rewardId), [String(redemptionId)], done);
  return { ok: true };
}

/** One thing about a reward, from an action: paused or not, on or off, its cost. */
export async function change(id, what, cost) {
  const patch = { pause: { paused: true }, resume: { paused: false }, on: { enabled: true }, off: { enabled: false }, cost: { cost } }[what];
  if (!patch) throw new Error(`unknown reward change ${what}`);
  if (what === 'cost' && !(Number(cost) >= 1)) throw new Error('a reward costs at least 1');
  if (!find(id)) await refresh();
  return save({ id, ...patch });
}

function onEvent(e) {
  if (e?.type !== 'twitch_redemption' || !e.data?.redemptionId || !e.data.waiting) return;
  const reward = find(e.data.rewardId);
  // Not seen yet, as right after connecting: Twitch is asked, and says what waits too.
  if (!reward) { refreshSoon(); return; }
  if (!reward.ours) return;
  set({ queue: oldestFirst([...state.queue, { id: e.data.redemptionId, rewardId: e.data.rewardId, reward: e.data.reward || '', cost: Number(e.data.cost) || 0, user: e.user || '', userId: e.data.userId || '', input: String(e.data.input || '').slice(0, 500), at: Date.now() }]) });
}
const onSettled = ({ id, status } = {}) => { if (id && status !== 'unfulfilled') forget([String(id)]); };
const onStatus = (s) => { if (s?.platform === 'twitch' && s.status === 'connected') refreshSoon(); };

/** The dashboard's requests, by their op. Moderators may look at what waits and settle it (api/ws.js). */
export async function control({ op, reward, id, ids, done } = {}) {
  switch (op) {
    case 'list': return refresh();
    case 'save': return save(reward || {});
    case 'delete': return remove(String(id || ''));
    case 'settle': return settle(ids, done === true);
    default: throw new Error(`unknown rewards request ${op}`);
  }
}

export const snapshot = () => ({ channelRewards: state });

export function initTwitchRewards() {
  for (const [event, fn] of [[EVENTS.EVENT, onEvent], ['twitch:redemption', onSettled], ['twitch:rewards', refreshSoon], [EVENTS.STATUS, onStatus]]) { bus.off(event, fn); bus.on(event, fn); }
}

export const _test = {
  use: (fake) => { api = fake || twitch; },
  state: () => state,
  reset: () => { clearTimeout(soon); settled.clear(); full.clear(); again = false; state = { list: [], queue: [], error: '', at: 0 }; },
};
