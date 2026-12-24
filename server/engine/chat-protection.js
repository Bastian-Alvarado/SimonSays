/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The chat filter: links, walls of capitals, the same thing over and over,
 * too many emotes, and banned words. Off until the streamer turns it on.
 *
 * It stands before everything that hears chat (core/bus.js gate), so a
 * message it catches is on no dock or overlay, runs no command, is not read
 * aloud, passed on or counted. It is then taken off the platform too, where
 * that can be done from outside: on Twitch, YouTube and Discord. TikTok lets
 * nobody, so there it is only hidden here.
 *
 * YouTube has a daily allowance that reading the chat lives off, so with
 * little of it left its messages are only hidden here too.
 *
 * What was caught is listed for the streamer and the moderators, to see that
 * the rules catch the right things. The list is in memory only.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as twitch from '../platforms/twitch.js';
import * as youtube from '../platforms/youtube.js';
import * as discord from '../platforms/discord.js';
import * as warnings from './chat-warnings.js';
import { cleanWords, findBlocked, withoutBlocked } from './speech-text.js';
import { cleanProtection, DEFAULT_PROTECTION, isShouting, linksIn, sameAs, siteAllowed, withoutEmotes } from '../../shared/chat-protection.js';

const log = createLogger('protection');

const MAX_CAUGHT = 60;
/** YouTube units left alone, for reading the chat: about an hour and a half of it when it has to ask. */
const YOUTUBE_KEEP = 2_000;
/** One person's flood is one timeout: what else of theirs was on its way is only hidden. */
const ACTED_MS = 10_000;
/** Told in chat this often at most, so the filter does not fill it itself. */
const SAY_MS = 5_000;
const MAX_TRACKED = 2_000;

let api = { twitch, youtube, discord, warnings };
let store = null;
/** Set by the panic button (panic.js): on for as long as it is. */
let forced = () => false;
let caught = [];
let count = 0;
let saidAt = 0;
/** platform:who → what they last said: [{ text, at }]. */
const said = new Map();
/** platform:name → until when they may post links. */
const permits = new Map();
/** platform:who → when they were last timed out or warned. */
const acted = new Map();

export const getProtection = () => cleanProtection(store?.get(), DEFAULT_PROTECTION, cleanWords);
export const connectPanic = (fn) => { forced = fn; };
const isOn = (s) => s.on || (s.panic.filter && forced());

export function setProtection(patch) {
  const next = cleanProtection(patch, getProtection(), cleanWords);
  store.set(next);
  bus.emit(EVENTS.CONFIG, { key: 'protection', value: next });
  return next;
}

export const snapshot = () => ({ protection: getProtection(), protectionCaught: caught });
const publish = () => bus.emit(EVENTS.CONFIG, { key: 'protectionCaught', value: caught });

const whoIs = (chat) => `${chat.platform}:${chat.userId || String(chat.user || '').toLowerCase()}`;
/** YouTube shows some people as "@name", and moderators write it both ways. */
const nameKey = (platform, name) => `${platform}:${String(name || '').trim().replace(/^@/, '').toLowerCase()}`;
/** Asking for a song with its Spotify link (song-requests.js) is a command doing its job. */
const SONG_SITES = ['open.spotify.com', 'spotify.link'];
const trim = (map) => { if (map.size > MAX_TRACKED) for (const k of [...map.keys()].slice(0, MAX_TRACKED / 2)) map.delete(k); };

function mayLink(chat, now) {
  return [chat.login, chat.user].some((n) => n && [chat.platform, 'any'].some((p) => (permits.get(nameKey(p, n)) || 0) > now));
}

/** The same thing said as many times as is too many, this time included. */
function isRepeat(chat, words, rule, now) {
  const text = sameAs(words);
  // A command, a vote, a "F" or a line of emotes is said again for a reason.
  if (text.length < 4 || /^[!/]/.test(String(chat.msg).trim())) return false;
  const who = whoIs(chat);
  const recent = [...(said.get(who) || []).filter((x) => now - x.at < rule.seconds * 1000), { text, at: now }].slice(-30);
  said.delete(who);
  said.set(who, recent);
  trim(said);
  return recent.filter((x) => x.text === text).length >= rule.times;
}

/**
 * Which rule a message breaks, or null: { rule, what }, with the word or the
 * site that did it. What somebody paid for (a Super Chat, a reward, bits, a
 * highlighted message) answers to the banned words only.
 */
export function breaks(chat, s = getProtection(), now = Date.now()) {
  const r = s.rules;
  const { text, emotes } = withoutEmotes(chat);
  if (r.words.on && r.words.list.length) {
    const found = findBlocked(text, r.words.list)[0];
    if (found) return { rule: 'words', what: found.word };
  }
  if (chat.highlighted || chat.rewardId || chat.raw?.bits) return null;
  if (r.links.on && !mayLink(chat, now)) {
    const allow = /^![^\s!]/.test(text.trim()) ? [...r.links.allow, ...SONG_SITES] : r.links.allow;
    const link = linksIn(text).find((l) => !siteAllowed(l, allow));
    if (link) return { rule: 'links', what: link.split('/')[0] };
  }
  if (r.repeat.on && isRepeat(chat, text, r.repeat, now)) return { rule: 'repeat', what: '' };
  if (r.caps.on && isShouting(text, r.caps)) return { rule: 'caps', what: '' };
  if (r.emotes.on && emotes > r.emotes.max) return { rule: 'emotes', what: String(emotes) };
  return null;
}

const isSpared = (chat, s) => Boolean(chat.isBroadcaster || chat.isMod || chat.isBot || chat.raw?.byApp || (s.spare.vip && chat.isVip) || (s.spare.sub && chat.isSub));

/** On the platform itself. Resolves to what was done: 'deleted', 'warned', 'timed_out' or 'hidden' (here only). */
async function act(chat, rule) {
  const who = whoIs(chat);
  const reason = rule.say.replace(/@?\{user\}[,:]?\s*/g, '').trim();
  const again = Date.now() - (acted.get(who) || 0) < ACTED_MS;
  const harder = rule.does !== 'delete' && chat.userId && !again;
  if (harder) { acted.delete(who); acted.set(who, Date.now()); trim(acted); }
  if (chat.platform === 'twitch') {
    if (harder && rule.does === 'timeout') { await api.twitch.banUser(chat.userId, { seconds: rule.minutes * 60, reason }); return 'timed_out'; }
    if (chat.id) await api.twitch.deleteChatMessage(chat.id);
    if (harder && rule.does === 'warn') {
      const r = await api.warnings.warn({ userId: chat.userId, name: chat.user, reason });
      return r?.timedOut ? 'timed_out' : 'warned';
    }
    return chat.id ? 'deleted' : 'hidden';
  }
  if (chat.platform === 'youtube') {
    const { left, ban, delete: del } = api.youtube.moderating();
    // YouTube has no warnings: there it is taken away.
    if (harder && rule.does === 'timeout' && left - ban >= YOUTUBE_KEEP) { await api.youtube.ban(chat.userId, { seconds: rule.minutes * 60 }); return 'timed_out'; }
    if (!chat.id || left - del < YOUTUBE_KEEP) return 'hidden';
    await api.youtube.deleteMessage(chat.id);
    return 'deleted';
  }
  if (chat.platform === 'discord' && chat.raw?.channelId && chat.raw?.messageId) {
    await api.discord.deleteMessage(chat.raw.channelId, chat.raw.messageId);
    return 'deleted';
  }
  return 'hidden';
}

/** In Twitch's chat only: a line on YouTube costs as much as reading it for a minute. */
function tellThem(chat, rule) {
  if (chat.platform !== 'twitch' || !rule.say || rule.does === 'warn' || Date.now() - saidAt < SAY_MS) return;
  saidAt = Date.now();
  Promise.resolve(api.twitch.say(rule.say.replace(/\{user\}/g, chat.user || ''), { useBot: true })).catch((err) => log.debug(`could not say why: ${err.message}`));
}

function put(entry) {
  caught = [entry, ...caught.filter((c) => c.id !== entry.id)].slice(0, MAX_CAUGHT);
  publish();
}

/** Before anybody hears a message: true keeps it from them all. */
function gate(chat) {
  const s = getProtection();
  if (!chat || !isOn(s) || !s.platforms[chat.platform] || isSpared(chat, s)) return false;
  const broken = breaks(chat, s);
  if (!broken) return false;
  const rule = s.rules[broken.rule];
  count += 1;
  const entry = { id: `c${count}`, at: Date.now(), platform: chat.platform, user: String(chat.user || ''), text: String(chat.msg || '').slice(0, 300), ...broken, did: '' };
  log.info(`caught a ${chat.platform} message (${broken.rule}${broken.what ? `: ${broken.what}` : ''}) from ${entry.user}`);
  put(entry);
  act(chat, rule).then(
    (did) => { if (caught.some((c) => c.id === entry.id)) { caught = caught.map((c) => (c.id === entry.id ? { ...c, did } : c)); publish(); } },
    (err) => {
      // Hidden here all the same; why it is still on the platform is said on its line.
      log.warn(`could not moderate on ${chat.platform}: ${err.message}`);
      caught = caught.map((c) => (c.id === entry.id ? { ...c, did: 'failed', error: { code: err.code || '', message: err.message, vars: err.vars } } : c));
      publish();
    },
  );
  tellThem(chat, rule);
  return true;
}

/** What viewers write with a tip, a cheer, a sub or a reward goes to the alerts and the actions: without the banned words, and with the rest of it left. */
function cleanEvent(event) {
  const s = getProtection();
  if (!event?.data || typeof event.data !== 'object' || !isOn(s) || !s.rules.words.on || !s.rules.words.list.length) return false;
  for (const key of ['message', 'input', 'comment']) {
    const text = event.data[key];
    if (typeof text !== 'string' || !text) continue;
    const found = findBlocked(text, s.rules.words.list);
    if (found.length) event.data = { ...event.data, [key]: withoutBlocked(text, found) };
  }
  return false;
}

/** Somebody may post links for a while, by the name shown or their login: where a moderator said so in chat, or anywhere from the screen. */
export function permit(name, platform = 'any', by = '') {
  const who = String(name ?? '').trim().replace(/^@/, '');
  if (!who) throw refusal('protection_nobody', 'nobody named');
  const { seconds } = getProtection().permit;
  permits.set(nameKey(platform, who), Date.now() + seconds * 1000);
  trim(permits);
  log.info(`${who} may post links for ${seconds} s${by ? `, says ${by}` : ''}`);
  return { ok: true, name: who, seconds };
}

function onChat(chat) {
  const s = getProtection();
  if (!s.permit.word || !isOn(s) || !s.rules.links.on || !(chat?.isMod || chat?.isBroadcaster) || chat.isBot) return;
  const [first, ...rest] = String(chat.msg ?? '').trim().split(/\s+/);
  if ((first || '').toLowerCase() !== s.permit.word || !rest.length) return;
  const { name, seconds } = permit(rest.join(' '), chat.platform, chat.user);
  if (chat.platform === 'twitch') Promise.resolve(api.twitch.say(`@${name} puede poner enlaces durante ${seconds} segundos.`, { useBot: true })).catch(() => {});
}

/** From the screens. */
export function control(payload = {}, who = {}) {
  switch (payload.op) {
    case 'settings': return setProtection(payload.settings);
    case 'permit': return permit(payload.name, 'any', who.name);
    case 'clear': caught = []; publish(); return { ok: true };
    // A message tried on the rules, as a viewer's: nothing is done to anybody.
    case 'check': {
      const s = getProtection();
      const loose = { ...s, rules: { ...s.rules, repeat: { ...s.rules.repeat, on: false } } };
      return { broken: breaks({ platform: 'twitch', user: '', userId: '', msg: String(payload.text ?? '').slice(0, 500) }, loose) };
    }
    default: throw refusal('unknown_request', `no chat protection op "${payload.op}"`);
  }
}

let listening = false;
export function initChatProtection() {
  store = collection('chat_protection', DEFAULT_PROTECTION);
  if (listening) return;
  listening = true;
  bus.gate(EVENTS.CHAT, gate);
  bus.gate(EVENTS.EVENT, cleanEvent);
  bus.on(EVENTS.CHAT, onChat);
}

export const _test = {
  use: (next) => { api = { ...api, ...next }; },
  real: () => { api = { twitch, youtube, discord, warnings }; },
  forget: () => { caught = []; saidAt = 0; said.clear(); permits.clear(); acted.clear(); },
};
