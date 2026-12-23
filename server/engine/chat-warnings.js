/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Chat warnings (4.0.0): telling somebody on Twitch to stop before timing
 * them out. It is Twitch's own warning: they cannot write until they have
 * read it. Given from a message in the dock, or by an action.
 *
 * How many somebody has had is kept here for as many days as the streamer
 * set, given here or on Twitch itself (EventSub says so), so whoever
 * moderates sees it is not the first. If the streamer wants, another after so
 * many is a timeout instead. Each goes in the mod log like a ban does.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as twitch from '../platforms/twitch.js';
import { DEFAULT_WARNINGS, MAX_WARN_REASON, cleanWarnings } from '../../shared/chat-warnings.js';

const log = createLogger('warnings');

const DAY = 86_400_000;
const MAX_PEOPLE = 500;
const MAX_EACH = 20;
/** Twitch tells of one given here a moment later: that is the same one. */
const SAME_ONE_MS = 20_000;

let store = null;
/** Who was warned from here a moment ago: id → when. */
const given = new Map();

export const getSettings = () => cleanWarnings(store?.get().settings, DEFAULT_WARNINGS);

/** Those that still count, newest first: { userId: { name, list: [{ at, reason, by, seen }] } }. */
function people(now = Date.now()) {
  const since = now - getSettings().days * DAY;
  return Object.fromEntries(Object.entries(store?.get().people || {})
    .map(([id, p]) => [id, { ...p, list: (p.list || []).filter((w) => w.at > since) }])
    .filter(([, p]) => p.list.length)
    .sort(([, a], [, b]) => b.list[0].at - a.list[0].at)
    .slice(0, MAX_PEOPLE));
}
export const warningsOf = (userId) => people()[String(userId)]?.list || [];
const board = () => Object.entries(people()).map(([userId, p]) => ({ userId, name: p.name, list: p.list }));

function save(next) {
  store.update((v) => ({ ...v, people: next }));
  bus.emit(EVENTS.CONFIG, { key: 'chatWarnings', value: board() });
}

function remember({ userId, name, reason, by }) {
  const all = people();
  const was = all[userId];
  save({ ...all, [userId]: { name: name || was?.name || '', list: [{ at: Date.now(), reason, by }, ...(was?.list || [])].slice(0, MAX_EACH) } });
}

const tidy = (v, max) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('');

/**
 * Warn somebody, or time them out when they have had as many as the streamer
 * allows. `as` is a moderator's own Twitch sign-in, as in twitch-mod.js.
 */
export async function warn({ userId, name = '', reason = '', by = '', as = null, asTimeout = null }) {
  const id = String(userId || '');
  if (!id) throw refusal('unknown_request', 'nobody named');
  const s = getSettings();
  const why = tidy(reason, MAX_WARN_REASON) || s.reasons[0] || 'Aviso de la moderación.';
  const had = warningsOf(id).length;
  if (s.then.enabled && had >= s.then.after) {
    await twitch.banUser(id, { seconds: s.then.minutes * 60, reason: why, as: asTimeout });
    log.info(`${name || id} had ${had} warnings: timed out`);
    return { ok: true, timedOut: true, minutes: s.then.minutes, count: had };
  }
  // Set before asking: Twitch can tell of it before it answers.
  const before = given.get(id);
  given.set(id, Date.now());
  try {
    await twitch.warnUser(id, why, { as });
  } catch (err) {
    if (before) given.set(id, before); else given.delete(id);
    throw err;
  }
  remember({ userId: id, name, reason: why, by });
  bus.emit('mod:action', { platform: 'twitch', kind: 'warn', userId: id, user: name, reason: by ? `${why} (por ${by})` : why });
  return { ok: true, timedOut: false, count: had + 1 };
}

/** One given on Twitch's own screens, or by another bot. */
function onSent(e) {
  const id = String(e?.user_id || '');
  if (!id) return;
  if (Date.now() - (given.get(id) || 0) < SAME_ONE_MS) { given.delete(id); return; }
  const rules = Array.isArray(e.chat_rules_cited) ? e.chat_rules_cited.join(' · ') : '';
  const name = String(e.user_name || e.user_login || '');
  const by = String(e.moderator_user_name || e.moderator_user_login || '');
  const reason = tidy([e.reason, rules].filter(Boolean).join(' · '), MAX_WARN_REASON);
  remember({ userId: id, name, reason, by });
  bus.emit('mod:action', { platform: 'twitch', kind: 'warn', userId: id, user: name, reason: by ? `${reason} (por ${by})`.trim() : reason });
}

/** They read it, and can write again. */
function onRead(e) {
  const id = String(e?.user_id || '');
  const all = people();
  if (!all[id]) return;
  save({ ...all, [id]: { ...all[id], list: all[id].list.map((w) => (w.seen ? w : { ...w, seen: Date.now() })) } });
}

export function forget(userId) {
  const { [String(userId)]: gone, ...rest } = people();
  if (gone) save(rest);
  return { ok: true };
}

export function setSettings(patch) {
  const next = cleanWarnings(patch, getSettings());
  store.update((v) => ({ ...v, settings: next }));
  bus.emit(EVENTS.CONFIG, { key: 'warnSettings', value: next });
  // Fewer days, fewer that count.
  save(people());
  return next;
}

export const snapshot = () => ({ warnSettings: getSettings(), chatWarnings: board() });

export function initChatWarnings() {
  store = collection('chat_warnings', { settings: DEFAULT_WARNINGS, people: {} });
  // What no longer counts is not kept, however long the app stays on.
  save(people());
  setInterval(() => save(people()), DAY / 2).unref();
  bus.on('twitch:warning', ({ kind, e }) => (kind === 'send' ? onSent(e) : onRead(e)));
}

export const _test = { onSent, onRead, forget: () => { given.clear(); save({}); } };
