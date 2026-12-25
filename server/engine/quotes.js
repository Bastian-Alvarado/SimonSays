/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Quotes (4.0.0): things said on stream worth keeping, each with a number,
 * who said it, the game and the day. Saved from chat ("!nuevacita …", or as a
 * reply to the message itself), from a message in the dock, from the Quotes
 * screen or by an action; asked for with "!cita", "!cita 12" or "!cita lava".
 *
 * Answered on Twitch, YouTube and Discord, and shown on the quotes layers for
 * as long as the streamer set. A command of the streamer's own on the same
 * word answers instead. A number is never given twice: one deleted leaves its
 * gap, so "!cita 12" goes on being the same one.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as discord from '../platforms/discord.js';
import * as twitch from '../platforms/twitch.js';
import * as youtube from '../platforms/youtube.js';
import * as commands from './commands.js';
import * as streams from './stream-sessions.js';
import { DEFAULT_QUOTE_SETTINGS, MAX_QUOTES, MAX_QUOTE_LENGTH, cleanQuoteSettings, findQuotes } from '../../shared/quotes.js';

const log = createLogger('quotes');

/** One answer is enough for a chat asking all at once, and nobody fills the list by themselves. */
const WAITS = { ask: { person: 10_000, chat: 4_000 }, add: { person: 20_000, chat: 0 } };
/** This many of the last ones shown are not picked at random again. */
const NOT_AGAIN = 5;

let store = null;
let shown = null;
let shownTimer = null;
let lately = [];
const asked = new Map();

const kept = () => store?.get() || {};
export const getSettings = () => cleanQuoteSettings(kept().settings, DEFAULT_QUOTE_SETTINGS);
export const getQuotes = () => (Array.isArray(kept().items) ? kept().items : []);

const tidy = (v, max) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();
/** Somebody's words without the quote marks they were typed in, which are put round them anyway. */
const MARKS = '"“”«»\'';
function unquoted(v) {
  // By hand: a pattern for both ends at once takes ages on a line that is all quote marks.
  if (!MARKS.includes(v[0]) || !MARKS.includes(v.at(-1))) return v;
  let from = 0;
  let to = v.length;
  while (from < to && MARKS.includes(v[from])) from += 1;
  while (to > from && MARKS.includes(v[to - 1])) to -= 1;
  return v.slice(from, to).trim() || v;
}

function save(items) {
  store.update((v) => ({ ...v, items }));
  bus.emit(EVENTS.CONFIG, { key: 'quotes', value: items });
}

// ------------------------------------------------------------ the list

/** Keep one. Without a name it is the streamer's own. */
export function addQuote({ text, by, game, addedBy } = {}) {
  const said = tidy(unquoted(tidy(text, MAX_QUOTE_LENGTH * 2)), MAX_QUOTE_LENGTH);
  if (!said) throw refusal('quote_empty', 'a quote needs words');
  const items = getQuotes();
  if (items.length >= MAX_QUOTES) throw refusal('quote_limit', `there can be no more than ${MAX_QUOTES} quotes`, { max: MAX_QUOTES });
  const who = tidy(by, 60).replace(/^@/, '') || twitch.channelName();
  const same = items.find((q) => q.text === said && q.by === who);
  if (same) return { ...same, already: true };
  const id = Math.max(Number(kept().next) || 1, ...items.map((q) => q.id + 1));
  const quote = { id, text: said, by: who, game: tidy(game ?? streams.current()?.game, 80), at: Date.now(), addedBy: tidy(addedBy, 60) };
  store.update((v) => ({ ...v, next: id + 1 }));
  save([...items, quote]);
  log.info(`kept quote ${id}`);
  return quote;
}

function need(id) {
  const quote = getQuotes().find((q) => q.id === Number(id));
  if (!quote) throw refusal('no_quote', `there is no quote ${id}`);
  return quote;
}

function editQuote({ id, text, by, game }) {
  const was = need(id);
  const said = text === undefined ? was.text : tidy(text, MAX_QUOTE_LENGTH);
  if (!said) throw refusal('quote_empty', 'a quote needs words');
  const next = { ...was, text: said, by: by === undefined ? was.by : tidy(by, 60).replace(/^@/, '') || twitch.channelName(), game: game === undefined ? was.game : tidy(game, 80) };
  save(getQuotes().map((q) => (q.id === was.id ? next : q)));
  // The one on stream is put right too.
  if (shown?.id === was.id) publishShown({ ...next, until: shown.until });
  return next;
}

function removeQuote(id) {
  const was = need(id);
  if (shown?.id === was.id) hide();
  save(getQuotes().filter((q) => q.id !== was.id));
  return was;
}

/** By number, by some of its words, or any at all — not one of the last few, while there are others. */
export function pick(which = '') {
  const said = String(which ?? '').trim();
  const number = /^#?(\d{1,6})$/.exec(said)?.[1];
  const items = getQuotes();
  let quote;
  if (number) quote = items.find((q) => q.id === Number(number));
  // A number nobody has can still be a word in one: "!cita 2025".
  if (!quote) {
    const found = findQuotes(items, said);
    const fresh = found.filter((q) => !lately.includes(q.id));
    const from = fresh.length ? fresh : found;
    quote = from[Math.floor(Math.random() * from.length)];
  }
  if (quote) lately = [quote.id, ...lately.filter((id) => id !== quote.id)].slice(0, NOT_AGAIN);
  return quote || null;
}

// ------------------------------------------------------------ on stream

function publishShown(value) {
  shown = value;
  bus.emit(EVENTS.CONFIG, { key: 'quoteShown', value: shown });
}

/** On every quotes layer, for so many seconds. */
export function show(quote, seconds = getSettings().seconds) {
  const ms = Math.min(120, Math.max(3, Number(seconds) || DEFAULT_QUOTE_SETTINGS.seconds)) * 1000;
  clearTimeout(shownTimer);
  publishShown({ ...quote, until: Date.now() + ms });
  shownTimer = setTimeout(hide, ms);
  shownTimer.unref?.();
}
export function hide() {
  clearTimeout(shownTimer);
  if (shown) publishShown(null);
}

// ------------------------------------------------------------ chat

const dayOf = (at) => new Date(at).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });

/** "Cita 12: «…» — Ana (Celeste, 3 mar 2026)". */
export function said(q) {
  const about = [q.game, q.at ? dayOf(q.at) : ''].filter(Boolean).join(', ');
  return `Cita ${q.id}: «${q.text}»${q.by ? ` — ${q.by}` : ''}${about ? ` (${about})` : ''}`;
}

/** One line back where somebody asked, for the parts of the app that answer by themselves. */
export const say = {
  twitch: (chat, line) => twitch.say(line, { useBot: true }),
  youtube: (chat, line) => youtube.say(line, { cut: true }),
  discord: (chat, line) => discord.sendMessage(chat.raw?.channelId, discord.sanitise(line, 600), null, null, null, {
    allowed_mentions: { parse: [] },
    ...(chat.raw?.messageId ? { message_reference: { message_id: chat.raw.messageId, fail_if_not_exists: false } } : {}),
  }),
};

function tooSoon(what, chat, now) {
  const person = `${what}:${chat.platform}:${chat.userId}`;
  const room = `${what}:${chat.platform}`;
  const { person: each, chat: all } = WAITS[what];
  if (now - (asked.get(person) || 0) < each || now - (asked.get(room) || 0) < all) return true;
  if (asked.size > 1000) asked.clear();
  asked.set(person, now);
  asked.set(room, now);
  return false;
}

const runsTheChannel = (chat) => Boolean(chat.isBroadcaster || chat.isMod);
export function maySave(chat, who = getSettings().who) {
  if (runsTheChannel(chat) || who === 'everyone') return true;
  if (who === 'vips') return Boolean(chat.isVip);
  return who === 'subs' && Boolean(chat.isSub || chat.isVip);
}

/** The message this one answers, on Twitch (its tags) or Discord (discord.js). */
function answered(chat) {
  const raw = chat.raw || {};
  if (raw.reply?.text) return raw.reply;
  const text = raw['reply-parent-msg-body'];
  return text ? { text: String(text), user: String(raw['reply-parent-display-name'] || raw['reply-parent-user-login'] || '') } : null;
}

/** What to keep, out of what was typed: "@Ana lo que dijo", "lo que dije yo", or nothing in answer to a message. */
function readNew(chat, typed) {
  const reply = answered(chat);
  if (!typed) return reply ? { text: reply.text, by: reply.user } : null;
  const named = /^@([^\s:,]{1,60})[:,]?\s+([\s\S]+)$/.exec(typed);
  return named ? { by: named[1], text: named[2] } : { by: '', text: typed };
}

async function onChat(chat) {
  // Sent from the dock to Twitch and YouTube at once: answered from Twitch's copy, not twice.
  if (!chat?.userId || chat.isBot || chat.raw?.sentToBoth || !say[chat.platform]) return;
  const s = getSettings();
  if (!s.enabled) return;
  let line = String((chat.platform === 'discord' && chat.raw?.plain) || chat.msg || '').trim();
  // Twitch puts "@Ana " before what is said in answer to Ana.
  if (answered(chat)) line = line.replace(/^@\S+\s+/, '');
  const first = line.split(/\s+/)[0].toLowerCase();
  const what = first === s.word ? 'ask' : first === s.addWord ? 'add' : '';
  if (!what) return;
  // A command of the streamer's own on the same word answers instead.
  if (commands.ownCommandAnswers(collection('commands', []).get(), collection('actions', []).get(), line, chat.platform)) return;
  if (tooSoon(what, chat, Date.now()) && !(what === 'add' && runsTheChannel(chat))) return;
  await say[chat.platform](chat, what === 'ask' ? answerAsk(line, s) : answerAdd(chat, line, s));
}

function answerAsk(line, s) {
  if (!getQuotes().length) return `Todavía no hay citas. Se guardan con ${s.addWord}.`;
  const quote = pick(line.slice(s.word.length));
  if (!quote) return 'No encuentro esa cita.';
  if (s.onStream) show(quote, s.seconds);
  return said(quote);
}

/** An address on any ending when something follows it, and on the usual ones when it stands alone. */
const LINK = /https?:\/\/|www\.|[\p{L}\p{N}-]\.\p{L}{2,12}\/\S|[\p{L}\p{N}-]\.(?:com|net|org|gg|tv|io|me|ly|co|xyz|link|shop|store|site|online|live|stream|club|top|icu|app|dev|info|biz|cc|to|gl|ru|es|mx|ar|cl|pe|br|de|fr|it|uk|us|eu|cn)(?![\p{L}\p{N}])/iu;

function answerAdd(chat, line, s) {
  const name = `@${String(chat.user || '').replace(/^@/, '')}`;
  if (!maySave(chat, s.who)) return `${name}, ${{ mods: 'las citas las guardan los moderadores', vips: 'las citas las guardan los moderadores y los VIP', subs: 'las citas las guardan los suscriptores, los VIP y los moderadores' }[s.who]}.`;
  const fresh = readNew(chat, line.slice(s.addWord.length).trim());
  if (!fresh) return `${name}, escribe ${s.addWord} @quien lo que dijo, o ${s.addWord} respondiendo a su mensaje.`;
  // The bot would post it again each time it is asked for, past the chat's own filters.
  if (!runsTheChannel(chat) && (LINK.test(fresh.text) || LINK.test(fresh.by))) return `${name}, las citas no llevan enlaces.`;
  try {
    const quote = addQuote({ ...fresh, addedBy: chat.user });
    return quote.already ? `${name}, esa ya es la cita ${quote.id}.` : `Guardada. ${said(quote)}`;
  } catch (err) {
    return err.code === 'quote_limit' ? `${name}, ya no caben más citas.` : `${name}, a esa cita le faltan las palabras.`;
  }
}

// ------------------------------------------------------------ from an action

/** What the steps after a quote step have as {quote.…}. */
export const values = (q) => (q
  ? { number: q.id, text: q.text, by: q.by, game: q.game || '', date: q.at ? dayOf(q.at) : '', line: said(q) }
  : { number: '', text: '', by: '', game: '', date: '', line: '' });

/** The quote step (engine/steps.js): show one, or keep what was said. */
export function step({ op, which, text, by, onStream, seconds, addedBy }) {
  if (op === 'add') {
    const typed = tidy(text, MAX_QUOTE_LENGTH * 2);
    const named = by ? null : /^@([^\s:,]{1,60})[:,]?\s+([\s\S]+)$/.exec(typed);
    const quote = addQuote({ text: named ? named[2] : typed, by: named ? named[1] : by, addedBy });
    if (onStream) show(quote, seconds);
    return quote;
  }
  const quote = pick(which);
  if (!quote) throw refusal('no_quote', 'there is no quote like that');
  if (onStream !== false) show(quote, seconds);
  return quote;
}

// ------------------------------------------------------------ the screen and the dock

export function control(payload = {}, { name = '' } = {}) {
  switch (payload.op) {
    case 'add': return addQuote({ text: payload.text, by: payload.by, game: payload.game, addedBy: name });
    case 'edit': return editQuote(payload);
    case 'remove': return removeQuote(payload.id);
    case 'show': {
      const quote = payload.id === undefined ? pick() : need(payload.id);
      if (!quote) throw refusal('no_quotes_yet', 'there are no quotes yet');
      show(quote);
      return quote;
    }
    case 'hide': hide(); return { ok: true };
    case 'settings': {
      const next = cleanQuoteSettings(payload.settings, getSettings());
      store.update((v) => ({ ...v, settings: next }));
      bus.emit(EVENTS.CONFIG, { key: 'quoteSettings', value: next });
      return next;
    }
    default: throw refusal('unknown_request', `no quotes op "${payload.op}"`);
  }
}

export const snapshot = () => ({ quotes: getQuotes(), quoteSettings: getSettings(), quoteShown: shown });

export function initQuotes() {
  store = collection('quotes', { next: 1, items: [], settings: DEFAULT_QUOTE_SETTINGS });
  const answer = (c) => { onChat(c).catch((err) => log.debug(`answer failed: ${err.message}`)); };
  bus.on(EVENTS.CHAT, answer);
  bus.on('discord:message_elsewhere', answer);
}

export const _test = { onChat, say, forget: () => { asked.clear(); lately = []; hide(); } };
