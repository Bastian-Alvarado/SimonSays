/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Text-to-speech: what is being read aloud, what waits, and stopping it.
 *
 * Lines used to go straight to the page that speaks, which queued them in the
 * browser: nobody could see them, and nothing could take one back. Now the
 * line waits here and the page is given one at a time, says when it begins
 * and ends it (C2S.SPEECH 'report'), and stops when told (S2C.SPEECH_CONTROL).
 * A page that never answers (an old one still open) is given the time the
 * line should take, and then the next one goes. One that begins a line not
 * counted here is told to stop it, so what is heard can always be stopped.
 *
 * Alerts are read by the page in step with the alert (alerts.js), so they do
 * not wait here; they go through the same cleaning, the page asks before it
 * reads one, and they stop the same way. Paused, one that shows joins the line.
 *
 * What was read or refused lately is kept in memory only.
 */
import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import { cleanWords, cutTo, findBlocked, withoutBlocked, withoutEcho, withoutLinks } from './speech-text.js';

const log = createLogger('speech');

export const DEFAULT_SPEECH = {
  /** Off reads nothing aloud, alerts included. */
  on: true,
  /** The longest a viewer's words may be, in characters; 0 for any. The streamer and moderators are not held to it. */
  maxChars: 200,
  /** How many one viewer may have waiting; 0 for any number. */
  perPerson: 3,
  links: false,
  words: [],
  /** A line with a blocked word: not read at all, or read without it. */
  wordDoes: 'skip',
};
const MAX_WAITING = 30;
const MAX_RECENT = 20;
/** Nothing is read longer than this, whoever wrote it. */
const MAX_LINE = 1500;

let store = null;
let now = null;
let alertNow = null;
let waiting = [];
/** Held: the page keeps its place in the line being read, and nothing else is begun. Not kept over a restart, as the line is not. */
let paused = false;
let recent = [];
let count = 0;
let listening = false;
/** Tells the pages to stop: set by ws.js. */
let tell = () => {};
export const connectSpeech = (fn) => { tell = fn; };
/** The alerts sent out to be read and not read yet: one taken out of here is not read. */
const alertLines = new Map();

const num = (v, max, fallback) => { const n = Math.round(Number(v)); return v !== '' && v !== null && Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : fallback; };
export function cleanSpeechSettings(incoming, before = DEFAULT_SPEECH) {
  const c = { ...before, ...(incoming && typeof incoming === 'object' ? incoming : {}) };
  return {
    on: c.on !== false,
    maxChars: num(c.maxChars, 1000, before.maxChars),
    perPerson: num(c.perPerson, 20, before.perPerson),
    links: c.links === true,
    words: cleanWords(c.words),
    wordDoes: c.wordDoes === 'remove' ? 'remove' : 'skip',
  };
}
const settingsStore = () => (store ??= collection('speech_settings', DEFAULT_SPEECH));
export const getSpeechSettings = () => cleanSpeechSettings(settingsStore().get());

const shown = (l) => l && { id: l.id, text: l.text, who: l.who, platform: l.platform, at: l.at, alert: Boolean(l.alert) };
export const snapshot = () => ({ speech: { settings: getSpeechSettings(), paused, now: shown(alertNow || now), waiting: waiting.map(shown), recent } });
const publish = () => bus.emit(EVENTS.CONFIG, { key: 'speech', value: snapshot().speech });

function remember(line, end, word = '') {
  recent = [{ ...shown(line), at: Date.now(), end, ...(word ? { word } : {}) }, ...recent].slice(0, MAX_RECENT);
}

/** Not held to the length or the number waiting: the streamer, moderators, and what no viewer set off. */
const isFree = (ctx) => { const u = ctx.user || {}; return Boolean(u.isMod || u.isBroadcaster || u.platform === 'system'); };

/** Every place a viewer's own words are kept in a run, so they can be cut and the streamer's around them left whole. */
function shortened(ctx, max) {
  const cut = (v) => (typeof v === 'string' ? cutTo(v, max) : v);
  const m = ctx.message || {};
  const content = cut(m.content);
  return {
    ...ctx,
    input: cut(ctx.input),
    message: { ...m, content, raw: cut(m.raw), args: cut(m.args), words: String(content ?? '').split(/\s+/).filter(Boolean) },
    event: Object.fromEntries(Object.entries(ctx.event || {}).map(([k, v]) => [k, cut(v)])),
    ...(ctx.command ? { command: { ...ctx.command, args: cut(ctx.command.args) } } : {}),
    // What a chat message trigger caught: {match}, {match.1}.
    ...(ctx.match && typeof ctx.match === 'object' ? { match: Object.fromEntries(Object.entries(ctx.match).map(([k, v]) => [k, cut(v)])) } : ctx.match ? { match: cut(ctx.match) } : {}),
  };
}

/**
 * The line as it will be read. `render` fills in the streamer's text from a
 * run's values. { text }, or { text: '', why, said } when it is not to be read.
 */
export function prepare(render, ctx = {}) {
  const cfg = getSpeechSettings();
  let text = String(render(cfg.maxChars && !isFree(ctx) ? shortened(ctx, cfg.maxChars) : ctx) ?? '');
  if (!cfg.links) text = withoutLinks(text);
  text = cutTo(withoutEcho(text).replace(/\s+/g, ' ').trim(), MAX_LINE);
  if (!text) return { text: '', why: 'empty', said: '' };
  if (!cfg.on) return { text: '', why: 'off', said: text };
  const found = findBlocked(text, cfg.words);
  if (!found.length) return { text };
  if (cfg.wordDoes === 'skip') return { text: '', why: 'blocked', said: text, word: found[0].word };
  const left = withoutBlocked(text, found);
  return left ? { text: left } : { text: '', why: 'blocked', said: text, word: found[0].word };
}

const personOf = (l) => (l.userId || l.who ? `${l.platform}:${l.userId || l.who}` : '');
const timeFor = (l, slow = 1) => (l.text.length / 13 / (l.rate || 1)) * 1500 * slow + 8000 * slow;
/** For a page that said it has the line, but is reading something before it. */
const QUEUED_MS = 10 * 60_000;
/** A page that closed is often only reloading: the next line waits this long for it. */
const RELOAD_MS = 3000;

/**
 * Read a line aloud, when its turn comes. `synthesise` is for a voice made on
 * the server; without one, or when it fails, the page's own voice reads it.
 * Answers what became of it: 'reading', 'waiting', or why it is not read.
 */
export async function say({ render, voice, provider, rate = 1, pitch = 1, volume = 1, synthesise = null }, ctx = {}) {
  const u = ctx.user || {};
  const line = {
    id: `say-${Date.now().toString(36)}-${(count += 1)}`, text: '', who: u.name || '', platform: u.platform || '', userId: u.id ? String(u.id) : '', chatId: ctx.chatId ? String(ctx.chatId) : '',
    at: Date.now(), voice, rate, pitch, volume,
  };
  const { text, why, said, word } = prepare(render, ctx);
  const refuse = (reason) => {
    log.info(`not read aloud (${reason}${word ? `: ${word}` : ''}), from ${line.who || 'the app'}`);
    remember({ ...line, text: text || said }, reason, word);
    publish();
    return reason;
  };
  if (why === 'empty') return why;
  if (why) return refuse(why);
  line.text = text;
  const { perPerson } = getSpeechSettings();
  if (!isFree(ctx) && perPerson && waiting.filter((l) => personOf(l) === personOf(line)).length >= perPerson) return refuse('limit');
  if (waiting.length >= MAX_WAITING) return refuse('full');
  // Begun now, so it is ready by its turn.
  if (provider === 'gemini' && synthesise) line.audio = Promise.resolve(synthesise(text, voice)).catch(() => null);
  waiting.push(line);
  if (now || paused || waiting.length > 1) { publish(); return 'waiting'; }
  await next();
  // No page open to read it, known at once: the same as not read.
  return line.ended === 'unheard' ? 'unheard' : 'reading';
}

function arm(line, ms = timeFor(line)) {
  clearTimeout(line.timer);
  // Held, it takes as long as it takes: resume() sets the clock again.
  if (paused) return;
  line.timer = setTimeout(() => (line.alert ? endAlert(line.id, 'read') : finish(line, 'read')), ms);
  line.timer.unref?.();
}

async function next() {
  if (now || paused || !waiting.length) return;
  const line = waiting.shift();
  // A word blocked while it waited.
  const found = findBlocked(line.text, getSpeechSettings().words);
  if (found.length) { remember(line, 'blocked', found[0].word); publish(); return next(); }
  now = line;
  publish();
  let audio = null;
  if (line.audio) {
    audio = await line.audio;
    // Stopped while its voice was being made.
    if (now !== line) return;
    // Paused while it was: first in line again, its voice ready.
    if (paused) { now = null; waiting.unshift(line); publish(); return; }
    if (!audio) log.warn('Gemini speech failed — falling back to the browser voice for this message');
  }
  arm(line);
  bus.emit(EVENTS.DEVICE, audio
    ? { kind: 'play_audio', id: line.id, text: line.text, audioBase64: audio, rate: line.rate, volume: line.volume }
    // A voice of Gemini's ("Puck") is nobody's in a browser, so its stand-in speaks with the page's own.
    : { kind: 'play_tts', id: line.id, text: line.text, rate: line.rate, pitch: line.pitch, volume: line.volume, voiceURI: line.audio ? undefined : line.voice });
}

function finish(line, end, pause = 0) {
  if (now !== line) return;
  clearTimeout(line.timer);
  now = null;
  line.ended = end;
  remember(line, end);
  publish();
  const go = () => next().catch((err) => log.warn(`could not read the next line: ${err.message}`));
  if (pause) setTimeout(go, pause).unref?.(); else go();
}

function endAlert(id, end) {
  if (alertNow?.id !== id) return;
  clearTimeout(alertNow.timer);
  remember(alertNow, end);
  alertLines.delete(id);
  alertNow = null;
  publish();
}

/** An alert's words as a line of their own, for when they cannot be read with it. */
const asLine = ({ alert, page, timer, ...line }) => line;

/** What an alert says aloud, or '' when it is only to be shown. Its page asks again when the moment comes ('ask'). `how` is its voice, rate, pitch and volume. */
export function forAlert(id, render, ctx = {}, how = {}) {
  const { text, why, said, word } = prepare(render, ctx);
  const line = { id, text: text || said, who: ctx.user?.name || '', platform: ctx.user?.platform || '', userId: String(ctx.user?.id || ctx.event?.userId || ''), at: Date.now(), alert: true, ...how };
  if (!text) {
    if (why !== 'empty') { remember(line, why, word); publish(); }
    return '';
  }
  alertLines.set(id, line);
  if (alertLines.size > 300) alertLines.delete(alertLines.keys().next().value);
  return text;
}

/** An alert may wait minutes before it shows: stopped, banned or blocked since then, it is not read. */
function mayRead(id) {
  const line = alertLines.get(id);
  if (!line || !getSpeechSettings().on) return false;
  const found = findBlocked(line.text, getSpeechSettings().words);
  if (!found.length && !paused) return true;
  alertLines.delete(id);
  if (found.length) remember(line, 'blocked', found[0].word);
  // Paused: it shows now, and its words wait with the messages.
  else if (waiting.length >= MAX_WAITING) remember(line, 'full');
  else waiting.push(asLine(line));
  publish();
  return false;
}

/** From the page that speaks: may it read this alert, it has this line, has begun it, or is done with it. */
export function report({ id, state, error } = {}, page = null) {
  if (state === 'ask') return { ok: true, read: mayRead(id) };
  if (state === 'queued') {
    if (now?.id === id) arm(now, QUEUED_MS);
  } else if (state === 'start') {
    // The page gives up on a line of its own accord well before this (speechPlayer.ts).
    if (now?.id === id) arm(now, timeFor(now, 4));
    else if (alertLines.has(id)) {
      if (alertNow && alertNow.id !== id) endAlert(alertNow.id, 'read');
      alertNow = alertLines.get(id);
      alertNow.page = page;
      arm(alertNow, timeFor(alertNow, 4));
      publish();
    } else tell({ op: 'skip', id });
  } else if (state === 'end') {
    if (error) log.warn(`the page could not read a line aloud: ${String(error).slice(0, 80)}`);
    if (now?.id === id) finish(now, error ? 'unheard' : 'read');
    else endAlert(id, error ? 'unheard' : 'read');
  }
  return { ok: true };
}

/** Which page was given it. */
export const sentTo = (id, page) => { if (now?.id === id) now.page = page; };

/** No page is open to read it. */
export const unheard = (id) => { if (now?.id === id) finish(now, 'unheard'); };
/** A page has closed: on from what it was reading, with whichever page speaks then. */
export function pageGone(page, pause = RELOAD_MS) {
  if (paused) {
    // What it held goes back to the front, for whichever page is open on resuming.
    const held = [alertNow, now].filter((l) => l && l.page === page);
    if (!held.length) return;
    if (held.includes(alertNow)) { alertLines.delete(alertNow.id); alertNow = null; }
    if (held.includes(now)) now = null;
    waiting.unshift(...held.map(asLine));
    publish();
    return;
  }
  if (alertNow && alertNow.page === page) endAlert(alertNow.id, 'unheard');
  if (now && now.page === page) finish(now, 'unheard', pause);
}

function skip() {
  const target = alertNow || now;
  // Whatever the page is on, should the two not agree which that is.
  tell({ op: 'skip', id: target?.id || '', heard: true });
  if (alertNow) endAlert(alertNow.id, 'stopped');
  else if (now) finish(now, 'stopped');
  // Paused with nothing begun: the one that would go next.
  else if (paused && waiting.length) { remember(waiting.shift(), 'stopped'); publish(); }
}

/** Hold what is being read and what waits; more may still join the line. */
function pause() {
  if (paused || !getSpeechSettings().on) return;
  paused = true;
  clearTimeout(now?.timer);
  clearTimeout(alertNow?.timer);
  tell({ op: 'pause' });
  publish();
}

async function resume() {
  if (!paused) return;
  paused = false;
  tell({ op: 'resume' });
  if (alertNow) arm(alertNow, timeFor(alertNow, 4));
  // It may be behind the alert in the page's own line.
  if (now) arm(now, alertNow ? QUEUED_MS : timeFor(now, 4));
  publish();
  await next();
}

function clear() {
  for (const l of waiting) remember(l, 'stopped');
  waiting = [];
  tell({ op: 'clear' });
  if (alertNow) endAlert(alertNow.id, 'stopped');
  // Those on their way are shown and not read.
  alertLines.clear();
  if (now) finish(now, 'stopped');
  else publish();
}

/** Turned off: nothing is left to hold, so it is not paused when it comes back on. */
function silence() {
  const held = paused;
  paused = false;
  clear();
  if (held) tell({ op: 'resume' });
}

function turn(on) {
  settingsStore().set({ ...getSpeechSettings(), on });
  if (on) publish(); else silence();
  return { ok: true, on };
}

/** The screen's, the dock's, a deck button's and a step's. */
export async function control({ op, ...p } = {}, who = {}) {
  switch (op) {
    case 'skip': skip(); return { ok: true };
    case 'clear': clear(); return { ok: true };
    case 'pause': pause(); return { ok: true, paused };
    case 'resume': await resume(); return { ok: true, paused };
    case 'pause_toggle': if (paused) await resume(); else pause(); return { ok: true, paused };
    case 'on': return turn(true);
    case 'off': return turn(false);
    case 'toggle': return turn(!getSpeechSettings().on);
    case 'remove': {
      const line = waiting.find((l) => l.id === p.id);
      if (line) { waiting = waiting.filter((l) => l !== line); remember(line, 'stopped'); publish(); } else if (now?.id === p.id) skip();
      return { ok: true };
    }
    case 'settings':
      settingsStore().set(cleanSpeechSettings(p.settings, getSpeechSettings()));
      if (!getSpeechSettings().on) silence(); else publish();
      return { ok: true };
    // Tried from the screen as if a viewer had written it, so the limits and the words can be tried too.
    case 'say': {
      const text = String(p.text ?? '').slice(0, 2000);
      const became = await say({ render: (c) => c.input, voice: p.voice || undefined }, { input: text, user: { name: who.name || '', platform: 'dashboard' } });
      return { ok: true, became };
    }
    default: throw refusal('unknown_request', `no text-to-speech op "${op}"`);
  }
}

/** A message deleted, or its writer timed out or banned: what they wrote is not read, or not read further. */
function onDelete({ platform, msgIds = [], userIds = [] } = {}) {
  const gone = (l) => l && l.platform === platform && ((l.chatId && msgIds.map(String).includes(l.chatId)) || (l.userId && userIds.map(String).includes(l.userId)));
  const out = waiting.filter(gone);
  if (out.length) { waiting = waiting.filter((l) => !gone(l)); for (const l of out) remember(l, 'deleted'); publish(); }
  for (const [id, l] of alertLines) if (gone(l) && l !== alertNow) { alertLines.delete(id); remember(l, 'deleted'); publish(); }
  if (gone(alertNow)) { tell({ op: 'skip', id: alertNow.id }); endAlert(alertNow.id, 'deleted'); }
  if (gone(now)) { const line = now; tell({ op: 'skip', id: line.id }); finish(line, 'deleted'); }
}

export function initSpeech() {
  settingsStore();
  if (listening) return;
  listening = true;
  bus.on(EVENTS.CHAT_DELETE, onDelete);
}

/** Back to nothing being read: for the tests. */
export function resetSpeechForTests() {
  clearTimeout(now?.timer); clearTimeout(alertNow?.timer);
  now = null; alertNow = null; paused = false; waiting = []; recent = []; alertLines.clear();
}
