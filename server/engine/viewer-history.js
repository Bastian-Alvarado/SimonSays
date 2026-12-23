/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What each person has done, across every platform they are on: when they
 * were first and last seen, how many messages on each platform, which
 * streams they took part in (and so their streak), what they gave — bits,
 * subs, gifts, Super Chats — the giveaways they won, how many of their game
 * requests were played and how much they bought in the shop. Kept per person (a
 * person is every account linked together, server/leveling), so a viewer
 * who talks on Twitch and TikTok has one history.
 *
 * Counts, not messages: a person is a few hundred bytes however long they
 * have been around. Kept in memory and saved once a minute and when a stream
 * ends, not with every message.
 *
 * A person takes part in a stream by talking in its chat while it is on —
 * Twitch, YouTube, TikTok, Kick, or the Discord channel the stream reads.
 * Watching without a word is not seen.
 *
 * People can be forgotten after a while away, if the Levels & XP screen says
 * so: only those with a single account (nobody linked them to anything) and
 * no points to spend. Off unless chosen — "forever" is the default.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS, normaliseEvent } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as leveling from '../leveling/index.js';
import * as sessions from './stream-sessions.js';
import { emptyTotals, addToTotals, isViewerEvent } from '../../shared/viewer-events.js';

const log = createLogger('history');

/** How long somebody may be away before they are forgotten: 0 is never. */
export const FORGET_CHOICES = [0, 3, 6, 12];
export const DEFAULT_HISTORY_SETTINGS = { forgetAfterMonths: 0 };
const SAVE_EVERY_MS = 60_000;
const DAY_MS = 24 * 3_600_000;
const MONTH_MS = 30 * DAY_MS;
/** Chats that are the stream's: talking in one while it is on is taking part. */
const STREAM_CHATS = new Set(['twitch', 'youtube', 'tiktok', 'kick', 'discord']);

let store = null;
let saveTimer = null;
let pruneTimer = null;
/** Something else that keeps people from being forgotten (points to spend): uid → true. */
const keepers = [];

// Nobody yet, before the module has started (a role sync or a profile may ask that early).
const people = () => store?.get().people || {};
const blank = () => ({ first: 0, last: 0, msgs: {}, attended: [], best: 0, support: emptyTotals(null), wins: 0, requested: 0, bought: 0 });

function touch(uid, fn) {
  store.updateQuietly((v) => {
    const rec = v.people[uid] || blank();
    v.people[uid] = fn({ ...rec, msgs: { ...rec.msgs }, attended: rec.attended.slice() }) || rec;
    return v;
  });
}

/** The longest run of streams in a row, and the run that ends at the latest one. */
export function streaks(attended, latest) {
  const list = [...new Set(attended || [])].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let prev = null;
  for (const n of list) {
    run = prev !== null && n === prev + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = n;
  }
  // A streak is current only if they were at the latest stream (or the one before, while one is on).
  const current = prev !== null && latest && prev >= latest - (sessions.current() ? 1 : 0) ? run : 0;
  return { best, current };
}

/** Somebody's record with its counts added up, without looking for their accounts: cheap enough for everybody at once. Null for nobody known. */
export function countsOf(uid) {
  const rec = people()[uid];
  if (!rec) return null;
  const latest = sessions.current()?.n || sessions.finished().at(-1)?.n || 0;
  const { best, current } = streaks(rec.attended, latest);
  return {
    ...rec,
    streams: new Set(rec.attended).size,
    streak: current,
    bestStreak: Math.max(best, rec.best || 0),
    messages: Object.values(rec.msgs).reduce((a, b) => a + b, 0),
  };
}

/** Somebody's history, as anything that wants it reads it. Null for nobody known. */
export function historyOf(uid) {
  const counts = countsOf(uid);
  return counts && { ...counts, platforms: leveling.accountsOf(uid).map((k) => k.split(':')[0]) };
}

/** Who is on a streak of at least this many, longest first: [uid, streams in a row]. Only those at the latest stream are looked at closely. */
export function currentStreaks(least = 2) {
  const latest = sessions.current()?.n || sessions.finished().at(-1)?.n || 0;
  if (!latest) return [];
  const from = latest - (sessions.current() ? 1 : 0);
  return Object.entries(people())
    .filter(([, r]) => r.attended?.some((n) => n >= from))
    .map(([uid, r]) => [uid, streaks(r.attended, latest).current, new Set(r.attended).size])
    .filter(([, n]) => n >= least)
    .sort((a, b) => b[1] - a[1] || b[2] - a[2])
    .map(([uid, n]) => [uid, n]);
}

/** When somebody was last seen talking, on any platform: 0 for never. On its own, for sorting thousands of people. */
export const lastSeen = (uid) => people()[uid]?.last || 0;

// ------------------------------------------------------------ what feeds it

/** The stream's own chats, where a first message sets an action off. A Discord channel is taking part, not saying hello on stream. */
const GREETING_CHATS = new Set(['twitch', 'youtube', 'tiktok', 'kick']);

function onChat(chat, { stream = true } = {}, now = Date.now()) {
  if (!chat?.userId || chat.isBot || !chat.platform) return;
  const uid = leveling.personFor(chat.platform, chat.userId, chat.user, chat.avatar);
  const live = stream && STREAM_CHATS.has(chat.platform) ? sessions.current() : null;
  let firstEver = false;
  let firstThisStream = false;
  let streak = 0;
  let streams = 0;
  touch(uid, (r) => {
    firstEver = Object.values(r.msgs).reduce((a, b) => a + b, 0) === 0;
    r.first = r.first || now;
    r.last = now;
    r.msgs[chat.platform] = (r.msgs[chat.platform] || 0) + 1;
    if (live && !r.attended.includes(live.n)) {
      firstThisStream = true;
      r.attended.push(live.n);
      r.best = Math.max(r.best || 0, streaks(r.attended, live.n).best);
    }
    streak = live ? streaks(r.attended, live.n).current : 0;
    streams = new Set(r.attended).size;
    return r;
  });
  /*
    Somebody's first words: the first time they talk during this stream, and
    the first time they ever talk at all — what greetings and welcome sounds
    hang off. Read from the record kept here rather than a list of its own,
    so the two never disagree on who has been seen. A brand-new chatter during
    a stream sets off both. The streamer saying hello to their own chat is not
    somebody arriving.
  */
  if (!stream || !GREETING_CHATS.has(chat.platform) || chat.isBroadcaster) return;
  const data = { message: chat.msg || '', userId: chat.userId, isSub: Boolean(chat.isSub), isMod: Boolean(chat.isMod), isVip: Boolean(chat.isVip), streak, streams };
  if (firstThisStream) bus.emit(EVENTS.TRIGGER, normaliseEvent({ type: 'chat_first_of_stream', platform: chat.platform, user: chat.user, avatar: chat.avatar, data }));
  if (firstEver) bus.emit(EVENTS.TRIGGER, normaliseEvent({ type: 'chat_first_ever', platform: chat.platform, user: chat.user, avatar: chat.avatar, data }));
}

/** Away this long, somebody's next line says they are back. */
export const BACK_AFTER_DAYS = 30;

/** Twitch's own word on a line being somebody's first in the channel: null when it said nothing. */
function twitchFirst(raw) {
  if (!raw || !Object.prototype.hasOwnProperty.call(raw, 'first-msg')) return null;
  const v = raw['first-msg'];
  return v === true || v === '1' || v === 1;
}

/*
  Whether a chat line is somebody arriving, for the dock to point out so the
  streamer says hello: { arrival: 'first' } for their first words ever,
  { arrival: 'back', awayDays } for their first after BACK_AFTER_DAYS away.
  Read before the line is counted, so it is about everything before it.

  Twitch says itself whether a line is somebody's first in the channel, which
  covers the years before SimonSays was keeping a history: a Twitch line it
  does not call a first is somebody from before, whatever is kept here. The
  other platforms have only the history.

  Only the stream's own chats, and never the channel's own accounts.
*/
export function arrivalOf(chat, now = Date.now()) {
  if (!chat?.userId || chat.isBot || chat.isBroadcaster || !GREETING_CHATS.has(chat.platform)) return null;
  const uid = leveling.getAccounts()[`${chat.platform}:${chat.userId}`];
  const rec = uid ? people()[uid] : null;
  const said = rec ? Object.values(rec.msgs || {}).reduce((a, b) => a + b, 0) : 0;
  if (!said) return chat.platform === 'twitch' && twitchFirst(chat.raw) === false ? null : { arrival: 'first' };
  const away = rec.last ? now - rec.last : 0;
  return away >= BACK_AFTER_DAYS * DAY_MS ? { arrival: 'back', awayDays: Math.floor(away / DAY_MS) } : null;
}

/** Put arrivalOf on the line itself, before anything sends it on. */
function stampArrival(chat) {
  const a = arrivalOf(chat);
  if (a) Object.assign(chat, a);
}

/** One more of something for somebody, who may have only been on the community page until now; `least` when more than that are known of by now. */
function countOne(platform, id, name, what, least = 0) {
  touch(leveling.personFor(platform, id, name), (r) => ({ ...r, [what]: Math.max((r[what] || 0) + 1, least) }));
}

function onEvent(e) {
  // One sub given on its own is the giver's to have given; one of a bundle is counted with it.
  if (e?.type === 'twitch_sub' && e.data?.giftedById && !e.data.fromBulk) {
    touch(leveling.personFor('twitch', e.data.giftedById, e.data.giftedBy, ''), (r) => ({ ...r, first: r.first || Date.now(), support: addToTotals(r.support, e) }));
    return;
  }
  if (!isViewerEvent(e) || !e.data?.userId) {
    const counts = { giveaway_winner: 'wins', points_redeem: 'bought' }[e?.type];
    if (counts && e.data?.userId && e.platform) countOne(e.platform, e.data.userId, e.user, counts);
    return;
  }
  // A sub somebody else gave is not one this person bought or gave.
  if (e.type === 'twitch_sub' && e.data.giftedBy) return;
  const uid = leveling.personFor(e.platform, e.data.userId, e.user, e.avatar);
  touch(uid, (r) => ({ ...r, first: r.first || Date.now(), support: addToTotals(r.support, e) }));
}

/** Two people became one: their histories add up. */
function onMerged({ into, from }) {
  const a = people()[into];
  const b = people()[from];
  if (!b) return;
  store.updateQuietly((v) => {
    const sum = (x = {}, y = {}) => {
      const out = { ...x };
      for (const [k, n] of Object.entries(y)) {
        if (typeof n === 'number') out[k] = (out[k] || 0) + n;
        else if (n && typeof n === 'object') out[k] = sum(out[k], n);
      }
      return out;
    };
    const x = a || blank();
    v.people[into] = {
      first: Math.min(x.first || Infinity, b.first || Infinity) === Infinity ? 0 : Math.min(x.first || Infinity, b.first || Infinity),
      last: Math.max(x.last || 0, b.last || 0),
      msgs: sum(x.msgs, b.msgs),
      attended: [...new Set([...x.attended, ...b.attended])].sort((p, q) => p - q),
      best: Math.max(x.best || 0, b.best || 0, streaks([...x.attended, ...b.attended]).best),
      support: { ...sum(x.support, b.support), startedAt: null },
      wins: (x.wins || 0) + (b.wins || 0),
      requested: (x.requested || 0) + (b.requested || 0),
      bought: (x.bought || 0) + (b.bought || 0),
    };
    delete v.people[from];
    return v;
  });
}

function onForgotten({ uids }) {
  store.updateQuietly((v) => {
    for (const uid of uids || []) delete v.people[uid];
    return v;
  });
}

// ------------------------------------------------------------ forgetting

/** Another module's say in who must be kept: a function from uid to true when they must stay. */
export function keepWhen(fn) {
  keepers.push(fn);
}

/**
 * Forget the people away longer than the setting allows. Only a person with
 * one account and nothing to keep them; never the channel's own. Returns how
 * many went.
 */
export function prune(now = Date.now()) {
  const months = getHistorySettings().forgetAfterMonths;
  if (!months) return { people: 0, accounts: 0 };
  const cutoff = now - months * MONTH_MS;
  const users = leveling.getUsers();
  const counts = {};
  for (const uid of Object.values(leveling.getAccounts())) counts[uid] = (counts[uid] || 0) + 1;
  const gone = Object.keys(users).filter((uid) => {
    if ((counts[uid] || 0) > 1 || users[uid]?.own) return false;
    const seen = people()[uid]?.last || users[uid]?.lastXpTime || users[uid]?.createdAt || 0;
    if (!seen || seen >= cutoff) return false;
    return !keepers.some((keep) => keep(uid));
  });
  const done = leveling.forget(gone);
  if (done.people) {
    store.update((v) => ({ ...v, lastPrune: { at: now, ...done } }));
    bus.emit(EVENTS.CONFIG, { key: 'historySettings', value: getHistorySettings() });
  }
  return done;
}

// ------------------------------------------------------------ the screen

export const getHistorySettings = () => ({ ...DEFAULT_HISTORY_SETTINGS, ...(store?.get().settings || {}), lastPrune: store?.get().lastPrune || null });

export function setHistorySettings(patch = {}) {
  const months = Number(patch.forgetAfterMonths);
  if (!FORGET_CHOICES.includes(months)) throw refusal('history_bad_months', 'choose never, 3, 6 or 12 months', { choices: FORGET_CHOICES.join(', ') });
  store.update((v) => ({ ...v, settings: { ...(v.settings || {}), forgetAfterMonths: months } }));
  bus.emit(EVENTS.CONFIG, { key: 'historySettings', value: getHistorySettings() });
  return getHistorySettings();
}

/** How many people there are, how many are kept history for, and how many the setting would forget now. */
export function historyStats(now = Date.now()) {
  const months = getHistorySettings().forgetAfterMonths;
  const users = leveling.getUsers();
  const counts = {};
  for (const uid of Object.values(leveling.getAccounts())) counts[uid] = (counts[uid] || 0) + 1;
  const away = (m) => Object.keys(users).filter((uid) => (counts[uid] || 0) <= 1 && !users[uid]?.own
    && (people()[uid]?.last || users[uid]?.lastXpTime || users[uid]?.createdAt || 0) < now - m * MONTH_MS && !keepers.some((k) => k(uid))).length;
  return { people: Object.keys(users).length, withHistory: Object.keys(people()).length, wouldForget: Object.fromEntries(FORGET_CHOICES.filter(Boolean).map((m) => [m, away(m)])), months };
}

export const snapshot = () => ({ historySettings: getHistorySettings() });

export function initViewerHistory() {
  store = collection('viewer_history', { people: {}, settings: DEFAULT_HISTORY_SETTINGS, lastPrune: null });
  // Before anything sends the line on, so the dock gets "first time here" with it.
  bus.first(EVENTS.CHAT, stampArrival);
  bus.on(EVENTS.CHAT, (c) => onChat(c));
  // Talking elsewhere in the Discord server is being seen, but not taking part in the stream.
  bus.on('discord:message_elsewhere', (c) => onChat(c, { stream: false }));
  bus.on(EVENTS.EVENT, onEvent);
  bus.on('request:played', ({ platform, id, name, least }) => countOne(platform, id, name, 'requested', least));
  bus.on('people:merged', onMerged);
  bus.on('people:forgotten', onForgotten);
  // A stream over: its attendance is worth having on disk now.
  bus.on('stream:ended', () => store.flush());
  clearInterval(saveTimer);
  saveTimer = setInterval(() => store.flush(), SAVE_EVERY_MS);
  saveTimer.unref?.();
  clearInterval(pruneTimer);
  pruneTimer = setInterval(() => { try { prune(); } catch (err) { log.warn(`forgetting failed: ${err.message}`); } }, DAY_MS);
  pruneTimer.unref?.();
}

/** For tests. */
export const _test = { onChat, onEvent, stampArrival, flush: () => store.flush() };
