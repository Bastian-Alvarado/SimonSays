/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Tips from Ko-fi, StreamElements and Streamlabs, read with the streamer's
 * own keys and told as one more thing a viewer did (`tip_cheer`): alerts,
 * actions, the Events dock, goals, the credits and the recap take it from
 * there. Nothing here can take or move money.
 *
 *   Ko-fi           sends each one to an address, so it comes in by the
 *                   community page (server/community/door.mjs), with the
 *                   token that shows it is Ko-fi.
 *   StreamElements  a connection of ours, "Astro", their documented one.
 *   Streamlabs      a connection of ours, their Socket API, which speaks an
 *                   old Socket.IO: the few words of it needed are said here
 *                   rather than adding a library for them.
 *
 * Of what each sends, kept is the name, the amount and the message. The
 * e-mail, the address a shop order goes to and the payment's number are
 * never read past this file, nor written anywhere.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import WebSocket from 'ws';
import { cleanCurrency, cleanTips, DEFAULT_TIPS, moneyText, serviceName, TIP_SERVICES } from '../../shared/tips.js';
import { collection } from '../core/store.js';
import { bus, EVENTS, normaliseEvent } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import { cutTo, findBlocked, withoutLinks } from './speech-text.js';
import { getSpeechSettings } from './speech.js';
import { learnFrom } from './goals.js';

const log = createLogger('tips');

/** Who tipped, when they gave no name or want none shown. */
export const NOBODY = 'Alguien';
const MAX_SEEN = 300;
const RETRY_MS = [2000, 5000, 15_000, 60_000, 300_000];
/** Connected this long, it counts as having worked: the next drop is tried again soon. */
const STEADY_MS = 60_000;
/** Nothing heard for this long, not even a "still here": the connection is dead and nobody said so. */
let QUIET_MS = 90_000;
/** A connection asked to move sooner than this is one that is not working. */
let MOVE_AFTER_MS = 5000;

let store = null;
let keys = null;
let totals = null;
let page = () => ({ enabled: false, open: false, address: '' });
/** service -> { status: off | no_key | connecting | on | refused | waiting, last: when a tip last came */
let states = {};
/** service -> { ws, timer, retry, tries, closed } */
let lines = {};
let sent = '';

export const getTips = () => cleanTips(store?.get(), DEFAULT_TIPS);
const keyOf = (id) => String(keys?.get()?.[id] || '');

// ------------------------------------------------------------ what a screen sees

function statusOf(id) {
  if (!getTips().on[id]) return 'off';
  if (!keyOf(id)) return 'no_key';
  if (id !== 'kofi') return states[id]?.status || 'connecting';
  const { enabled, open, address } = page();
  return !enabled || !address ? 'no_page' : open ? 'on' : 'waiting';
}

/** For the streamer's own screens: never the keys, only that there is one. */
export const view = () => ({
  settings: getTips(),
  services: Object.fromEntries(TIP_SERVICES.map(({ id }) => [id, { status: statusOf(id), hasKey: Boolean(keyOf(id)), last: totals?.get().last?.[id] || 0 }])),
  total: mainTotal(),
  since: totals?.get().since || 0,
  address: page().address || '',
});
export const snapshot = () => ({ tips: view() });

export function publish() {
  const value = view();
  const now = JSON.stringify(value);
  if (now === sent) return;
  sent = now;
  bus.emit(EVENTS.CONFIG, { key: 'tips', value });
}

function setStatus(id, status) {
  states[id] = { ...states[id], status };
  publish();
}

// ------------------------------------------------------------ the goal's number

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** What the goal shows: the total in the chosen currency, or in the first there was. */
function mainTotal() {
  const v = totals?.get() || {};
  const currency = getTips().currency || Object.keys(v.byCurrency || {})[0] || '';
  return { currency, value: cents(v.byCurrency?.[currency]) };
}
const tellTotal = () => bus.emit(EVENTS.STAT, { key: 'tipsTotal', value: mainTotal().value });

/** Starting over, or from what was already there. */
function setTotal(value) {
  const n = Number(value);
  if (value === '' || value === null || !Number.isFinite(n) || n < 0 || n > 100_000_000) throw refusal('tips_bad_total', 'that is not an amount');
  const { currency } = mainTotal();
  if (!currency && n > 0) throw refusal('tips_no_currency', 'choose the currency first');
  totals.update((v) => ({ ...v, byCurrency: currency ? { [currency]: cents(n) } : {}, since: Date.now() }));
  tellTotal();
  publish();
  return view();
}

// ------------------------------------------------------------ one tip

const oneLine = (v, max) => cutTo(String(v ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim(), max);

/** What they wrote, as it may be shown: no links, and nothing at all when it has a word the streamer blocked for reading aloud. */
function wordsOf(text) {
  if (!getTips().messages) return '';
  const said = oneLine(withoutLinks(oneLine(text, 1000)), 500);
  return said && !findBlocked(said, getSpeechSettings().words).length ? said : '';
}
function nameOf(name) {
  const said = oneLine(withoutLinks(oneLine(name, 200)), 60);
  return said && !findBlocked(said, getSpeechSettings().words).length ? said : NOBODY;
}

/**
 * A tip, once: a service that got no answer sends the same one again, and so
 * may one whose connection dropped. `test` is one sent to try it, which is
 * shown and counted nowhere; `ours` one of our own, which says nothing of
 * whether the service is connected.
 */
export function receive(service, { id, name, amount, currency, message, hidden = false, test = false, ours = false, monthly = false }) {
  const value = cents(amount);
  const money = cleanCurrency(currency);
  // A million is little in some currencies; past this it is not an amount.
  if (!(value > 0) || value > 1_000_000_000 || !money || !id) {
    log.warn(`${serviceName(service)} sent something this cannot read as a tip: no amount, currency or number in it`);
    return 'not_a_tip';
  }
  // A sum of it: the payment's own number is not kept.
  const key = createHash('sha256').update(`${service}:${id}`).digest('base64url').slice(0, 16);
  if (totals.get().seen.includes(key)) return 'again';
  totals.update((v) => ({
    ...v,
    seen: [...v.seen, key].slice(-MAX_SEEN),
    last: ours ? v.last : { ...v.last, [service]: Date.now() },
    ...(test ? {} : { byCurrency: { ...v.byCurrency, [money]: cents((v.byCurrency[money] || 0) + value) } }),
  }));
  log.info(`${test ? 'a test tip' : 'a tip'} from ${serviceName(service)}: ${moneyText(value, money)}`);
  bus.emit(EVENTS.EVENT, normaliseEvent({
    type: 'tip_cheer',
    platform: service,
    user: hidden ? NOBODY : nameOf(name),
    data: { amount: moneyText(value, money), value, currency: money, message: hidden ? '' : wordsOf(message), service: serviceName(service), ...(monthly ? { monthly: true } : {}), ...(test ? { test: true } : {}) },
  }));
  if (!test) tellTotal();
  publish();
  return 'ok';
}

// ------------------------------------------------------------ Ko-fi, through the community page

/** Compared as sums of the same length, so how long the answer takes says nothing of the token. */
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

/** Ko-fi's own "Send test" uses this number for the payment. */
const KOFI_TEST = '00000000-1111-2222-3333-444444444444';

/** What came to the community page's /kofi: { status } to answer with. A refusal says nothing of why. */
export function fromKofi(sentText) {
  if (!getTips().on.kofi || !keyOf('kofi')) return { status: 404 };
  let d = null;
  try { d = JSON.parse(String(sentText ?? '')); } catch { /* not theirs */ }
  if (!d || typeof d !== 'object' || typeof d.verification_token !== 'string' || !same(d.verification_token.trim(), keyOf('kofi'))) return { status: 403 };
  const kind = String(d.type || '').toLowerCase();
  // Said to have arrived all the same: refused, Ko-fi would go on sending it.
  if (!getTips().shop && kind !== 'donation' && kind !== 'subscription') return { status: 200 };
  receive('kofi', {
    id: d.message_id || d.kofi_transaction_id,
    name: d.from_name, amount: d.amount, currency: d.currency, message: d.message,
    // Marked private by whoever sent it: neither their words nor their name go on stream.
    hidden: d.is_public === false,
    monthly: d.is_subscription_payment === true,
    test: d.kofi_transaction_id === KOFI_TEST,
  });
  return { status: 200 };
}

// ------------------------------------------------------------ StreamElements and Streamlabs, listened to

const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

/** StreamElements: a tip from "channel.tips". */
export function fromStreamElements(m) {
  const d = m?.data;
  const gift = d?.donation;
  if (!gift || (d.status && d.status !== 'success')) return 'not_a_tip';
  const approved = String(d.approved || 'allowed').toLowerCase();
  if (/den|reject|block/.test(approved)) return 'not_a_tip';
  return receive('streamelements', {
    id: d._id || m.id, name: gift.user?.username, amount: gift.amount, currency: gift.currency,
    // Waiting for the streamer to approve what it says: the tip is told, the words are not.
    message: approved === 'allowed' || approved === 'approved' ? gift.message : '',
  });
}

/** Streamlabs: its donations. The rest it sends (subs, bits, raids) comes from the platforms themselves. */
export function fromStreamlabs(e) {
  if (e?.type !== 'donation' || (e.for && e.for !== 'streamlabs')) return;
  for (const d of [e.message].flat().filter(Boolean).slice(0, 20)) {
    receive('streamlabs', { id: d.id || d._id || e.event_id, name: d.name || d.from, amount: d.amount, currency: d.currency, message: d.message, test: Boolean(d.isTest || e.isTest) });
  }
}

/** Each one's address and how it talks. `say(text)` answers it; `go(status)` says how it is doing. */
const TALKS = {
  streamelements: {
    url: (key, token) => `wss://astro.streamelements.com/${token ? `?reconnect_token=${encodeURIComponent(token)}` : ''}`,
    opened(key, say) {
      // The account's token is a JWT (three parts); the overlay token is the other kind, and is enough.
      say(JSON.stringify({ type: 'subscribe', nonce: 'tips', data: { topic: 'channel.tips', token: key, token_type: key.split('.').length === 3 ? 'jwt' : 'apikey' } }));
    },
    heard(text, say, go, line) {
      const m = parse(text);
      if (m?.type === 'response') {
        // Taken up where it was: asked again to be sure, and "you already did" is no refusal.
        if (!m.error || (line.resumed && !/unauth|forbidden/i.test(String(m.error)))) go('on');
        else go(/unauth|forbidden|token/i.test(`${m.error} ${m.data?.message || ''}`) ? 'refused' : 'again');
      } else if (m?.type === 'reconnect') go('move', String(m.data?.reconnect_token || ''));
      else if (m?.type === 'message' && m.topic === 'channel.tips') fromStreamElements(m);
    },
  },
  streamlabs: {
    url: (key) => `wss://sockets.streamlabs.com/socket.io/?token=${encodeURIComponent(key)}&EIO=3&transport=websocket`,
    opened() {},
    heard(text, say, go, line) {
      const kind = text[0];
      // Its first words say how often it wants to hear from us.
      if (kind === '0') { const every = Math.min(60_000, Math.max(5000, Number(parse(text.slice(1))?.pingInterval) || 25_000)); clearInterval(line.beat); line.beat = setInterval(() => say('2'), every); line.beat.unref?.(); }
      else if (kind === '2') say(`3${text.slice(1)}`);
      else if (text.startsWith('40')) go('on');
      else if (text.startsWith('44')) go('refused');
      else if (text.startsWith('41')) go('again');
      else if (text.startsWith('42')) { const [name, what] = [parse(text.replace(/^42\d*/, ''))].flat(); if (name === 'event') fromStreamlabs(what); }
    },
  },
};

let connect = (url) => new WebSocket(url, { handshakeTimeout: 15_000, maxPayload: 1024 * 1024 });

function hangUp(id) {
  const line = lines[id];
  if (!line) return;
  delete lines[id];
  line.closed = true;
  clearTimeout(line.timer); clearTimeout(line.steady); clearInterval(line.beat); clearInterval(line.watch);
  try { line.ws?.terminate(); } catch { /* not open yet */ }
}

function listen(id, tries = 0, token = '') {
  hangUp(id);
  if (!getTips().on[id] || !keyOf(id)) { delete states[id]; return; }
  const talk = TALKS[id];
  const line = { closed: false, heardAt: Date.now(), tries, resumed: Boolean(token) };
  lines[id] = line;
  setStatus(id, tries ? 'waiting' : 'connecting');

  const again = () => {
    if (line.closed) return;
    const next = line.tries + 1;
    hangUp(id);
    const held = { closed: false, tries: next };
    lines[id] = held;
    setStatus(id, 'waiting');
    held.timer = setTimeout(() => listen(id, next), RETRY_MS[Math.min(next - 1, RETRY_MS.length - 1)]);
    held.timer.unref?.();
  };
  const go = (status, moveWith) => {
    if (line.closed) return;
    // Asked to change to another of their servers: at once, so no tip falls in between. Asked again and again, it waits like any other.
    if (status === 'move' && moveWith && Date.now() - line.heardSince > MOVE_AFTER_MS) return listen(id, 0, moveWith);
    if (status === 'again' || status === 'move') return again();
    if (status === 'refused') {
      // The key is wrong: asking again with the same one changes nothing.
      hangUp(id);
      log.warn(`${serviceName(id)} did not accept the token`);
      setStatus(id, 'refused');
      return;
    }
    if (states[id]?.status !== 'on') log.info(`listening for tips on ${serviceName(id)}`);
    setStatus(id, status);
    clearTimeout(line.steady);
    line.steady = setTimeout(() => { line.tries = 0; }, STEADY_MS);
    line.steady.unref?.();
  };

  let ws;
  line.heardSince = Date.now();
  try { ws = connect(talk.url(keyOf(id), token)); } catch { again(); return; }
  line.ws = ws;
  const say = (text) => { if (ws.readyState === 1) ws.send(text); };
  const alive = () => { line.heardAt = Date.now(); };
  ws.on('open', () => { alive(); if (!line.closed) talk.opened(keyOf(id), say); });
  ws.on('ping', alive);
  ws.on('message', (data) => {
    if (line.closed) return;
    alive();
    try { talk.heard(String(data), say, go, line); } catch (err) { log.warn(`${serviceName(id)}: could not read what it sent (${err.message})`); }
  });
  // Never the address in the log: Streamlabs' has the token in it.
  ws.on('unexpected-response', (req, res) => { req.destroy?.(); go(res.statusCode === 401 || res.statusCode === 403 ? 'refused' : 'again'); });
  ws.on('error', () => again());
  ws.on('close', () => again());
  line.watch = setInterval(() => { if (Date.now() - line.heardAt > QUIET_MS) again(); }, Math.min(15_000, QUIET_MS));
  line.watch.unref?.();
}

// ------------------------------------------------------------ requests

function setSettings(patch) {
  const before = getTips();
  const next = cleanTips(patch, before);
  store.set(next);
  for (const id of Object.keys(TALKS)) if (before.on[id] !== next.on[id]) listen(id);
  // Another currency's total is where things stand, not a goal reached.
  if (before.currency !== next.currency) learnFrom(tellTotal);
  publish();
  return view();
}

/** A key, or '' to forget it. Never sent back to a screen. */
function setKey(service, key) {
  if (!TIP_SERVICES.some((s) => s.id === service)) throw refusal('tips_unknown', 'no such service');
  const text = String(key ?? '').trim();
  if (text && (text.length < 8 || text.length > 4000 || /\s/.test(text))) throw refusal('tips_bad_key', 'that does not look like a token');
  keys.update((v) => ({ ...v, [service]: text }));
  // Pasted to be used: on with it. Forgotten: off.
  store.set(cleanTips({ on: { [service]: Boolean(text) } }, getTips()));
  if (TALKS[service]) listen(service);
  publish();
  return view();
}

/** A pretend tip, all the way to the alert, counted nowhere. */
function test() {
  receive('kofi', { id: `test-${Date.now()}-${Math.random()}`, name: 'Prueba', amount: 5, currency: mainTotal().currency || 'USD', message: 'Esto es una prueba de propina', test: true, ours: true });
  return { ok: true };
}

export function control({ op, settings, service, key, value } = {}) {
  if (op === 'settings') return setSettings(settings);
  if (op === 'key') return setKey(service, key);
  if (op === 'total') return setTotal(value);
  if (op === 'test') return test();
  throw new Error(`unknown tips request ${op}`);
}

/** `community` answers how the community page is: { enabled, open, address }. */
export function initTips({ community } = {}) {
  store = collection('tips_settings', DEFAULT_TIPS);
  keys = collection('tips_keys', {});
  totals = collection('tips_total', { byCurrency: {}, seen: [], last: {}, since: 0 });
  if (community) page = community;
  // Whether Ko-fi's address answers is the community page's to say.
  bus.off('community:state', publish); bus.on('community:state', publish);
  tellTotal();
  for (const id of Object.keys(TALKS)) listen(id);
}

export function stopTips() { for (const id of Object.keys(TALKS)) hangUp(id); }

export const _test = {
  use: (x) => { if (x.connect) connect = x.connect; if (x.quietMs) QUIET_MS = x.quietMs; if (x.moveAfterMs !== undefined) MOVE_AFTER_MS = x.moveAfterMs; if (x.retryMs) RETRY_MS.splice(0, RETRY_MS.length, ...x.retryMs); },
};
