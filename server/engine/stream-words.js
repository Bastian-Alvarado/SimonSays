/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * "!uptime" and "!followage" (4.0.0): how long the stream has been on, and
 * how long somebody has followed the channel on Twitch. Answered in the chat
 * they are asked in — Twitch, YouTube, Discord — unless a command of the
 * streamer's own already answers to that word. Each can be turned off, or
 * given another word, on the Commands screen.
 *
 * The follow date is asked of Twitch each time and not kept. From another
 * platform it is that of the Twitch account linked to whoever asks; YouTube
 * and Discord have no follow date to give.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import * as leveling from '../leveling/index.js';
import * as discord from '../platforms/discord.js';
import * as twitch from '../platforms/twitch.js';
import * as youtube from '../platforms/youtube.js';
import * as commands from './commands.js';
import * as streams from './stream-sessions.js';
import { formatLength } from '../../shared/plan-format.js';

const log = createLogger('words');

export const DEFAULT_WORDS = {
  uptime: { enabled: true, word: '!uptime' },
  followage: { enabled: true, word: '!followage' },
};
/** One answer for the whole chat covers everybody who asked how long the stream has been on; a follow date is each person's own. */
const WAITS = { uptime: { person: 0, chat: 15_000 }, followage: { person: 30_000, chat: 3_000 } };
const LIVE_KEPT_MS = 60_000;
/** The app's own idea of a stream older than this is one whose end it missed, not a stream. */
const LONGEST_MS = 48 * 60 * 60_000;

let store = null;
const asked = new Map();
let liveKept = { at: 0, since: 0 };

/** A word it cannot use leaves the one before it (`was`). */
export function cleanWords(said = {}, was = DEFAULT_WORDS) {
  return Object.fromEntries(Object.entries(DEFAULT_WORDS).map(([id, def]) => {
    const word = String(said?.[id]?.word ?? '').trim().split(/\s+/)[0].toLowerCase();
    return [id, { enabled: said?.[id]?.enabled !== false, word: /^[!?.]?[\p{L}\p{N}_-]{1,24}$/u.test(word) ? word : was[id]?.word || def.word }];
  }));
}
export const getWords = () => cleanWords(store?.get() || {});

export function setWords(patch = {}) {
  const now = getWords();
  const next = cleanWords(Object.fromEntries(Object.keys(DEFAULT_WORDS).map((id) => [id, { ...now[id], ...(patch?.[id] || {}) }])), now);
  store.set(next);
  bus.emit(EVENTS.CONFIG, { key: 'streamWords', value: next });
  return next;
}

// ------------------------------------------------------------ the answers

/** How long between two moments, as a person would say it: "1 año, 3 meses y 12 días". */
export function longFor(from, to = Date.now()) {
  const a = new Date(from);
  const b = new Date(to);
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  /* The same day so many months on — or the last of that month, when it has no such day. */
  const after = (n) => {
    const last = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n + 1, 0)).getUTCDate();
    return Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n, Math.min(a.getUTCDate(), last), a.getUTCHours(), a.getUTCMinutes(), a.getUTCSeconds(), a.getUTCMilliseconds());
  };
  if (months > 0 && after(months) > to) months -= 1;
  const days = Math.max(0, Math.floor((to - after(Math.max(0, months))) / 86_400_000));
  const years = Math.floor(months / 12);
  const say = (n, one, many) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
  const parts = [...say(years, 'año', 'años'), ...say(months % 12, 'mes', 'meses'), ...say(days, 'día', 'días')];
  if (!parts.length) return 'menos de un día';
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}`;
}

/** When the stream on now started: as Twitch has it, or as the app does for one that is only elsewhere. 0 for not live. */
async function liveSince() {
  if (Date.now() - liveKept.at > LIVE_KEPT_MS) {
    const info = await twitch.getLiveInfo().catch(() => null);
    liveKept = { at: Date.now(), since: (info?.live && Date.parse(info.startedAt)) || 0 };
  }
  const ours = streams.current()?.startedAt || 0;
  return liveKept.since || (Date.now() - ours < LONGEST_MS ? ours : 0);
}

async function uptime() {
  const since = await liveSince();
  return since ? `Llevamos ${formatLength(Date.now() - since)} en directo.` : 'Ahora mismo no hay directo.';
}

const LOGIN = /^@?([a-z0-9_]{1,25})$/i;

async function followage(chat, named) {
  const owner = String(twitch.getCredentials()?.userId || '');
  let who = null;
  if (named) {
    const login = LOGIN.exec(named)?.[1];
    const user = login && await twitch.getUser(login.toLowerCase());
    if (!user) return 'No encuentro esa cuenta en Twitch.';
    who = { id: user.id, name: user.display_name || login };
  } else if (chat.platform === 'twitch') {
    who = { id: String(chat.userId), name: chat.user };
  } else {
    const uid = leveling.getAccounts()[`${chat.platform}:${chat.userId}`];
    const key = uid && leveling.accountsOf(uid).find((k) => k.startsWith('twitch:'));
    if (!key) return `${chat.user}, solo puedo verlo en Twitch, y no tienes tu cuenta de Twitch vinculada.`;
    who = { id: key.slice('twitch:'.length), name: chat.user };
  }
  if (who.id === owner) return `${who.name} es quien lleva el canal.`;
  const since = await twitch.followedAt(who.id);
  if (!since) return `${who.name} no sigue el canal en Twitch.`;
  const day = new Date(since).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  return `${who.name} sigue el canal desde hace ${longFor(since)} (${day}).`;
}

// ------------------------------------------------------------ chat

const say = {
  twitch: (chat, line) => twitch.say(line, { useBot: true }),
  youtube: (chat, line) => youtube.say(line, { cut: true }),
  discord: (chat, line) => discord.sendMessage(chat.raw?.channelId, discord.sanitise(line), null, null, null, {
    allowed_mentions: { parse: [] },
    ...(chat.raw?.messageId ? { message_reference: { message_id: chat.raw.messageId, fail_if_not_exists: false } } : {}),
  }),
};

/** Whether it is too soon to answer this again, to this person or in this chat. */
function tooSoon(id, chat, now) {
  const person = `${id}:${chat.platform}:${chat.userId}`;
  const room = `${id}:${chat.platform}`;
  const { person: each, chat: all } = WAITS[id];
  if (now - (asked.get(person) || 0) < each || now - (asked.get(room) || 0) < all) return true;
  if (asked.size > 1000) asked.clear();
  if (each) asked.set(person, now);
  asked.set(room, now);
  return false;
}

async function onChat(chat) {
  if (!chat?.userId || chat.isBot || !say[chat.platform]) return;
  const said = String(chat.msg ?? '').trim();
  const [first, ...rest] = said.split(/\s+/);
  const words = getWords();
  const id = Object.keys(words).find((k) => words[k].enabled && words[k].word === (first || '').toLowerCase());
  if (!id) return;
  // A command of the streamer's own on the same word answers instead.
  if (commands.ownCommandAnswers(collection('commands', []).get(), collection('actions', []).get(), said, chat.platform)) return;
  if (tooSoon(id, chat, Date.now())) return;
  let line;
  try {
    line = id === 'uptime' ? await uptime() : await followage(chat, rest[0]);
  } catch (err) {
    log.warn(`${words[id].word} could not be answered: ${err.message}`);
    line = 'Ahora mismo no puedo mirarlo.';
  }
  await say[chat.platform](chat, line);
}

export const control = (payload = {}) => (payload.op === 'settings' ? setWords(payload.settings) : getWords());
export const snapshot = () => ({ streamWords: getWords() });

export function initStreamWords() {
  store = collection('stream_words', DEFAULT_WORDS);
  const answer = (c) => { onChat(c).catch((err) => log.debug(`answer failed: ${err.message}`)); };
  bus.on(EVENTS.CHAT, answer);
  bus.on('discord:message_elsewhere', answer);
}

export const _test = { onChat, say, forget: () => { asked.clear(); liveKept = { at: 0, since: 0 }; } };
