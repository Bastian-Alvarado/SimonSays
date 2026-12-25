/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The ticker off the screen and back: by itself, on the times its layer sets
 * (shared/ticker.js), or by hand, from an action or the dock.
 *
 * Timed here and not in the overlay, so that every page showing a layout has
 * its ticker away at the same moment and a button knows which it is. By hand
 * comes first: hidden stays hidden and shown stays shown, whatever the times
 * say, until it is given back to them or the stream ends. None of it is
 * written down: a server just started has every ticker on screen.
 */
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import { cleanBreaks, newsSlot, tickerLayouts, tickerOf, tickerShown } from '../../shared/ticker.js';

const log = createLogger('ticker');

export const TICKER_OPS = ['hide', 'show', 'toggle', 'auto'];
/** A break is cut short for news once in so long, or a busy evening would leave no breaks. */
const NEWS_EVERY_MS = 60_000;
const MOST_SECONDS = 3600;

let look = { layouts: () => [], bars: () => [], onAir: () => null };
/** Layout id → { breaks, resting, restEnds, timer, hand, before, handTimer, news, newsTimer, newsAt } */
const tickers = new Map();
let told = '';
let live = '';
let newsCount = 0;

const isAway = (k) => (k.hand ? k.hand === 'hidden' : k.resting && !k.news);
const state = () => {
  const list = [...tickers];
  return {
    away: list.filter(([, k]) => isAway(k)).map(([id]) => id),
    hand: Object.fromEntries(list.filter(([, k]) => k.hand).map(([id, k]) => [id, k.hand])),
    news: Object.fromEntries(list.filter(([, k]) => k.news && !k.hand).map(([id, k]) => [id, k.news])),
  };
};
export const snapshot = () => ({ ticker: state() });

function tell() {
  const value = state();
  const now = JSON.stringify(value);
  if (now === told) return;
  told = now;
  bus.emit(EVENTS.CONFIG, { key: 'ticker', value });
}

const later = (ms, then) => { const timer = setTimeout(() => { then(); tell(); }, ms); timer.unref?.(); return timer; };

// ------------------------------------------------------------ by itself

function onScreen(k) {
  clearTimeout(k.timer);
  k.resting = false;
  dropNews(k);
  if (k.breaks.on) k.timer = later(k.breaks.show * 1000, () => rest(k));
}

function rest(k) {
  clearTimeout(k.timer);
  k.resting = true;
  k.timer = later(k.breaks.hide * 1000, () => onScreen(k));
}

function dropNews(k) { clearTimeout(k.newsTimer); k.news = null; }

/** The tickers there are, and their times. One whose times did not change goes on from where it is. */
export function sync() {
  const there = new Set();
  for (const layout of look.layouts() || []) {
    const layer = tickerOf(layout);
    if (!layer) continue;
    there.add(layout.id);
    const breaks = cleanBreaks(layer.config?.breaks);
    const k = tickers.get(layout.id) || { hand: null, news: null, newsAt: 0 };
    const same = k.breaks && ['on', 'show', 'hide'].every((key) => k.breaks[key] === breaks[key]);
    k.breaks = breaks;
    tickers.set(layout.id, k);
    if (!same) onScreen(k);
  }
  for (const [id, k] of tickers) if (!there.has(id)) { forget(k); tickers.delete(id); }
  tell();
}

function forget(k) { clearTimeout(k.timer); clearTimeout(k.handTimer); clearTimeout(k.newsTimer); }

/** A layout that comes on stream comes with its ticker, not in the middle of a break. */
function onLive() {
  const id = look.onAir()?.id || '';
  if (id === live) return;
  live = id;
  const k = tickers.get(id);
  if (k?.breaks.on && !k.hand) { onScreen(k); tell(); }
}

function onEvent(event) {
  let some = false;
  for (const layout of look.layouts() || []) {
    const k = tickers.get(layout.id);
    if (!k?.resting || k.hand || !k.breaks.news || Date.now() - k.newsAt < NEWS_EVERY_MS) continue;
    const bars = look.bars();
    const bar = bars.find((b) => b?.id && b.id === tickerOf(layout)?.config?.bar) || bars[0];
    const slot = newsSlot(bar, event);
    if (!slot) continue;
    k.newsAt = Date.now();
    newsCount += 1;
    k.news = { slot: slot.id, n: newsCount };
    clearTimeout(k.newsTimer);
    k.newsTimer = later((slot.seconds || bar.defaultSeconds || 12) * 1000, () => { k.news = null; });
    some = true;
  }
  if (some) tell();
}

// ------------------------------------------------------------ by hand

function hold(k, hand, seconds) {
  clearTimeout(k.handTimer);
  // For a while only: then back to how it was, its times having gone on meanwhile. Another "for a while" in between does not change what that is.
  const was = k.handTimer ? k.before : k.hand;
  k.handTimer = null;
  k.hand = hand;
  dropNews(k);
  if (!seconds) return;
  k.before = was;
  k.handTimer = later(seconds * 1000, () => { k.handTimer = null; k.hand = was; });
}

function release(k) {
  clearTimeout(k.handTimer);
  k.handTimer = null;
  k.hand = null;
  onScreen(k);
}

/** Hide it, show it, whichever it is not, or leave it to its times again. */
export function control({ op = 'toggle', layoutId = '', sceneType = '', seconds = 0 } = {}) {
  if (!TICKER_OPS.includes(op)) throw refusal('ticker_op', `the ticker has no "${op}"`);
  const layouts = tickerLayouts(look.layouts(), { layoutId, sceneType }, look.onAir());
  if (!layouts.length) throw refusal('ticker_none', 'there is no omnibar on that layout');
  const does = op === 'toggle' ? (tickerShown(layouts, state()) ? 'hide' : 'show') : op;
  const forSeconds = Math.min(MOST_SECONDS, Math.max(0, Math.round(Number(seconds)) || 0));
  for (const { id } of layouts) {
    const k = tickers.get(id);
    if (!k) continue;
    if (does === 'auto') release(k); else hold(k, does === 'hide' ? 'hidden' : 'shown', forSeconds);
  }
  tell();
  log.info(`${does} on ${layouts.map((l) => l.name || l.id).join(', ')}${forSeconds && does !== 'auto' ? ` for ${forSeconds}s` : ''}`);
  return { did: does };
}

/** The stream is over: what was done by hand for it is not for the next one. */
function onEnded() {
  for (const k of tickers.values()) if (k.hand) release(k);
  tell();
}

export function initTicker(from) {
  look = { ...look, ...from };
  sync();
  live = look.onAir()?.id || '';
  bus.on(EVENTS.EVENT, onEvent);
  bus.on('stream:ended', onEnded);
  bus.on(EVENTS.CONFIG, ({ key }) => { if (key === 'omnilayer') onLive(); });
}

export const _test = { onEvent, onEnded, onLive, tickers, use: (from) => { look = { ...look, ...from }; }, newsAgain: () => { for (const k of tickers.values()) k.newsAt = 0; } };
