/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The rules of the points games (server/engine/points-games.js plays them,
 * the Points screen sets them): betting, duels and the heist. Every game is
 * off until the streamer turns it on.
 */

export const MOST_POINTS = 10_000_000;

export const DEFAULT_GAMES = {
  /** Only while the stream is on. */
  liveOnly: true,
  /** Whether YouTube chat plays: each answer there uses some of YouTube's daily allowance. */
  youtube: false,
  /** Points against the app: a chance to win, and what a win pays for each point put in. */
  bet: { enabled: false, word: '!apostar', min: 10, max: 1000, waitSec: 30, chance: 45, pays: 2 },
  /** Points against another viewer, half and half; the winner takes both. */
  duel: { enabled: false, word: '!duelo', accept: '!aceptar', decline: '!rechazar', min: 10, max: 1000, waitSec: 30, answerSec: 60 },
  /** Everybody together: the more who join, the better each one's chance, up to `most`. */
  heist: { enabled: false, word: '!atraco', min: 10, max: 1000, waitSec: 300, joinSec: 60, people: 2, chance: 40, perPerson: 5, most: 60, pays: 1.6 },
};
export const GAMES = ['bet', 'duel', 'heist'];

const LIMITS = {
  min: [1, MOST_POINTS], max: [1, MOST_POINTS], waitSec: [0, 86_400], chance: [1, 99], pays: [1.1, 100],
  answerSec: [15, 600], joinSec: [15, 600], people: [1, 50], perPerson: [0, 50], most: [1, 99],
};

const number = (v, [low, high], was, places = 0) => {
  const n = v === '' || v === null || v === undefined ? NaN : Number(v);
  if (!Number.isFinite(n)) return was;
  const by = 10 ** places;
  return Math.min(high, Math.max(low, Math.round(n * by) / by));
};
const wordOf = (v, was) => {
  const w = String(v ?? '').trim().split(/\s+/)[0].toLowerCase();
  return /^[!?.]?[\p{L}\p{N}_-]{1,24}$/u.test(w) ? w : was;
};

/**
 * The rules as kept: numbers in range, the least never above the most, and
 * words that are words. One that cannot be used, or that another game or the
 * points themselves (`taken`) already answer to, leaves the one before it.
 */
export function cleanGames(said, was = DEFAULT_GAMES, taken = []) {
  const used = new Set(taken.map((w) => String(w).toLowerCase()));
  const out = { liveOnly: (said?.liveOnly ?? was.liveOnly) !== false, youtube: (said?.youtube ?? was.youtube) === true };
  for (const game of GAMES) {
    const before = { ...DEFAULT_GAMES[game], ...(was[game] || {}) };
    const now = said?.[game] || {};
    const rules = {};
    for (const [key, def] of Object.entries(DEFAULT_GAMES[game])) {
      if (key === 'enabled') rules[key] = (now[key] ?? before[key]) === true;
      else if (typeof def === 'string') {
        const word = wordOf(now[key], before[key]);
        rules[key] = [word, before[key], def].find((w) => !used.has(w)) || word;
        used.add(rules[key]);
      } else rules[key] = number(now[key], LIMITS[key], before[key], key === 'pays' ? 2 : 0);
    }
    rules.max = Math.max(rules.min, rules.max);
    if (game === 'heist') rules.most = Math.max(rules.chance, rules.most);
    out[game] = rules;
  }
  return out;
}

/** Each one's chance in a heist of so many people, out of 100. */
export const heistChance = (heist, people) => Math.min(heist.most, heist.chance + heist.perPerson * Math.max(0, people - 1));

/** What comes back of every 100 points put in, over many games: above 100, chat makes points out of nothing. */
export const comesBack = (chance, pays) => Math.round(chance * pays);

/** What a win gives in all, stake included: always at least one point more than was put in. */
export const winOf = (stake, pays) => Math.max(stake + 1, Math.floor(stake * pays + 1e-6));

/**
 * How many points somebody typed: 100, 1,000 or 1.000, "todo" or "all",
 * "mitad" or "half" — those two no more than the most the game takes. 0 when
 * it is none of these.
 */
export function pointsSaid(text, balance, max = MOST_POINTS) {
  const w = String(text ?? '').trim().toLowerCase();
  if (['todo', 'all'].includes(w)) return Math.min(balance, max);
  if (['mitad', 'half'].includes(w)) return Math.min(Math.floor(balance / 2), max);
  if (!/^(\d{1,12}|\d{1,3}([.,]\d{3}){1,3})$/.test(w)) return 0;
  return Number(w.replace(/[.,]/g, ''));
}
