/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A small tournament: 3 to 8 people, the loser of each match is out, and the
 * matches are played on the versus. Who meets whom, who goes through, and
 * which match is next, all worked out from the names and the results.
 * server/engine/bracket.js keeps it; web/components/BracketLayer.tsx draws it.
 */
import { BEST_OF, NAME_LENGTH, cleanSide } from './versus.js';

export const MIN_PEOPLE = 3;
export const MAX_PEOPLE = 8;
/** What the rounds are called until the screen says it in its language, the last one last. */
export const ROUND_NAMES = ['Cuartos de final', 'Semifinal', 'Final'];

const words = (v, max) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();
const bestOf = (v, usual) => (BEST_OF.includes(v) ? v : usual);
/** The same person, however it was typed. */
export const nameKey = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^@/, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Names written one per line, or parted by commas. */
export const readNames = (text) => String(text ?? '').split(/[\n,;]+/).map((s) => words(s, NAME_LENGTH + 1)).filter((s) => s.replace(/^@/, '').trim());

/** The key of a match among the results. */
export const matchKey = (round, index) => `${round}-${index}`;

/**
 * The first round: two by two, in the order they are written. With fewer
 * than 4 or 8, the last ones wait in the second round, spread out so that
 * nobody waits twice.
 */
export function firstRound(count) {
  const matches = count > 4 ? 4 : 2;
  const full = count - matches;
  const both = new Set([0, 3, 1, 2].filter((m) => m < matches).slice(0, full));
  let next = 0;
  return Array.from({ length: matches }, (_, m) => (both.has(m) ? [next++, next++] : [next++, null]));
}

/** A tournament as it was stored, whole however old the file; null when there is none. */
export function cleanBracket(b) {
  const people = (Array.isArray(b?.people) ? b.people : []).slice(0, MAX_PEOPLE).map((p) => cleanSide({ name: p?.name, picture: p?.picture, face: p?.face })).map(({ name, picture, face }) => ({ name, picture, face }));
  if (people.length < MIN_PEOPLE || people.some((p) => !p.name) || !b?.id) return null;
  const results = {};
  for (const [key, r] of Object.entries(b.results && typeof b.results === 'object' ? b.results : {})) {
    if (!/^[0-2]-[0-3]$/.test(key) || !Array.isArray(r?.who)) continue;
    results[key] = {
      /** Which two it was between: a result of two others, once an earlier one changed, counts for nothing. */
      who: [0, 1].map((i) => Number(r.who[i])),
      score: [0, 1].map((i) => Math.min(999, Math.max(0, Math.round(Number(r.score?.[i])) || 0))),
      winner: [0, 1].includes(r.winner) ? r.winner : -1,
    };
  }
  return {
    id: String(b.id).slice(0, 20),
    name: words(b.name, 60),
    shown: b.shown === true,
    /** Off the overlays by itself while a match is being played. */
    aside: b.aside !== false,
    people,
    bestOf: bestOf(b.bestOf, 3),
    finalBestOf: bestOf(b.finalBestOf, bestOf(b.bestOf, 3)),
    roundNames: [0, 1, 2].map((i) => words(b.roundNames?.[i], 40) || ROUND_NAMES[i]),
    results,
  };
}

/** Every match, round by round: who is in it, its points, who won, and whether nobody has to play it. */
export function roundsOf(b) {
  const first = firstRound(b.people.length);
  const count = first.length === 4 ? 3 : 2;
  const rounds = [];
  for (let round = 0; round < count; round += 1) {
    const last = round === count - 1;
    const pairs = round === 0 ? first : Array.from({ length: rounds[round - 1].length / 2 }, (_, i) => [0, 1].map((side) => {
      const from = rounds[round - 1][i * 2 + side];
      return from.bye ? from.who[0] : from.winner < 0 ? null : from.who[from.winner];
    }));
    rounds.push(pairs.map((who, index) => {
      const r = b.results[matchKey(round, index)];
      const counts = r && r.who[0] === who[0] && r.who[1] === who[1];
      return {
        key: matchKey(round, index), round, index, who,
        bye: round === 0 && who[1] === null,
        score: counts ? r.score : [0, 0],
        winner: counts ? r.winner : -1,
        bestOf: last ? b.finalBestOf : b.bestOf,
        name: b.roundNames[3 - count + round],
        final: last,
      };
    }));
  }
  return rounds;
}

export const allMatches = (b) => (b ? roundsOf(b).flat() : []);
/** Both are known and nobody has won. */
export const canPlay = (m) => Boolean(m) && !m.bye && m.who[0] !== null && m.who[1] !== null && m.winner < 0;
/** The match to play now, in order. */
export const nextMatch = (b) => allMatches(b).find(canPlay) || null;

/** Who won it all, as a place among the people; -1 while it is open. */
export function championOf(b) {
  const last = allMatches(b).at(-1);
  return last && last.winner >= 0 ? last.who[last.winner] : -1;
}

/** "Ana vs Beto"; empty while either is not known. */
export const matchLine = (b, m) => (m && m.who.every((p) => p !== null) ? m.who.map((p) => b.people[p].name).join(' vs ') : '');

/** Whether the match on the versus is one of this tournament's. */
export const ofBracket = (b, match) => Boolean(b && match?.from && match.from.id === b.id);

/**
 * Whether the overlays draw it: while it is on, and, unless told to stay,
 * not over a match being played nor before its winner screen has gone.
 */
export function bracketVisible(b, match) {
  if (!b?.shown) return false;
  return !(b.aside && match?.shown && ofBracket(b, match) && (match.winner < 0 || match.settling));
}

export function cleanBracketLayer(c) {
  return {
    showTitle: c?.showTitle !== false,
    showRounds: c?.showRounds !== false,
    showPictures: c?.showPictures !== false,
    showScores: c?.showScores !== false,
    /** The game darkened behind it, or left as it is. */
    ground: c?.ground === 'clear' ? 'clear' : 'dark',
  };
}
