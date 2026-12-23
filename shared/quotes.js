/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Quotes: things said on stream, kept with a number. What the streamer sets,
 * and which one a quotes layer shows. server/engine/quotes.js keeps them;
 * web/components/QuoteLayer.tsx draws them.
 */

export const MAX_QUOTES = 1000;
export const MAX_QUOTE_LENGTH = 300;
/** Who may save one from chat. The streamer always may. */
export const QUOTE_SAVERS = ['mods', 'vips', 'subs', 'everyone'];

export const DEFAULT_QUOTE_SETTINGS = {
  /** Whether chat is answered at all. The list, the dock and the steps work either way. */
  enabled: true,
  word: '!cita',
  addWord: '!nuevacita',
  who: 'mods',
  /** One asked for in chat goes on the overlays too, for this many seconds. */
  onStream: true,
  seconds: 12,
};

const between = (v, low, high, was) => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : was; };
const WORD = /^[!?.]?[\p{L}\p{N}_-]{1,24}$/u;

/** A word it cannot use, or the same one twice, leaves the ones before. */
export function cleanQuoteSettings(incoming, before = DEFAULT_QUOTE_SETTINGS) {
  const flag = (key) => (typeof incoming?.[key] === 'boolean' ? incoming[key] : before[key]);
  const word = (key) => {
    const said = String(incoming?.[key] ?? '').trim().split(/\s+/)[0].toLowerCase();
    return WORD.test(said) ? said : before[key];
  };
  const words = { word: word('word'), addWord: word('addWord') };
  return {
    enabled: flag('enabled'),
    ...(words.word === words.addWord ? { word: before.word, addWord: before.addWord } : words),
    who: QUOTE_SAVERS.includes(incoming?.who) ? incoming.who : before.who,
    onStream: flag('onStream'),
    seconds: between(incoming?.seconds, 3, 120, before.seconds),
  };
}

/** Without accents or capitals, for finding one by a word or two of it. */
export const plainWords = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The quotes that have every one of these words, in what was said, who said it, or the game. */
export function findQuotes(quotes, asked) {
  const words = plainWords(asked).split(/\s+/).filter(Boolean);
  if (!words.length) return quotes;
  return quotes.filter((q) => { const all = plainWords(`${q.text} ${q.by} ${q.game}`); return words.every((w) => all.includes(w)); });
}

// ------------------------------------------------------------ the layer

export function cleanQuoteLayer(c) {
  return {
    /** Only one asked for, or always one, changing by itself. */
    mode: c?.mode === 'always' ? 'always' : 'asked',
    every: between(c?.every, 5, 600, 20),
    showBy: c?.showBy !== false,
    showGame: c?.showGame !== false,
  };
}

/** The same shuffle on every page that draws it: which quote this turn is. */
function turnOf(count, turn) {
  if (count < 2) return 0;
  // Goes through all of them before one comes back, in an order that does not look like one.
  const round = Math.floor(turn / count);
  let step = 1 + ((round * 7 + 3) % (count - 1));
  const shares = (a, b) => (b ? shares(b, a % b) : a);
  while (shares(step, count) !== 1) step = (step % (count - 1)) + 1;
  return ((turn % count) * step + round) % count;
}

/** What a quotes layer shows now: { quote, asked } or null for nothing. */
export function quoteLayerNow({ quotes = [], shown = null } = {}, config, now = Date.now()) {
  const c = cleanQuoteLayer(config);
  // The server takes it off when its time is up: this page's clock may not agree with the server's.
  if (shown) return { quote: shown, asked: true };
  if (c.mode !== 'always' || !quotes.length) return null;
  return { quote: quotes[turnOf(quotes.length, Math.floor(now / (c.every * 1000)))], asked: false };
}
