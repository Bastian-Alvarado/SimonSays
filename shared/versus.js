/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The versus: two sides, their score, the round, and best of how many. What a
 * match may hold, when it is won, and how what is typed names a side.
 * server/engine/versus.js keeps the match; web/components/VersusLayer.tsx
 * draws it.
 */

/** Best of how many. 0 is no end: points until somebody says it is over. */
export const BEST_OF = [0, 1, 3, 5, 7, 9, 11, 13, 15];
export const MAX_SCORE = 999;
/** A side's colour until another is chosen: red on the left, blue on the right. */
export const SIDE_COLOURS = ['#e5383b', '#2f7ff0'];
export const NAME_LENGTH = 40;

const EMPTY_SIDE = { name: '', note: '', picture: '', face: '', colour: '' };
export const EMPTY_MATCH = {
  /** Whether the versus layers show it. */
  shown: false,
  sides: [EMPTY_SIDE, EMPTY_SIDE],
  score: [0, 0],
  round: '',
  bestOf: 3,
  /** 0 or 1 once somebody has won; -1 while nobody has. */
  winner: -1,
  /** Which match of the tournament this is, or null (shared/bracket.js). */
  from: null,
};

/** How long the winner screen stays up, in seconds. 0 is until somebody takes it down. */
export const WINNER_SECONDS = [5, 8, 10, 15, 20, 30, 60, 0];
export const DEFAULT_VERSUS_SETTINGS = { enabled: true, word: '!vs', winnerOn: true, winnerSeconds: 10 };

const words = (v, max) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();
/** An upload of this install, or a picture on the web over https; anything else is no picture. */
const picture = (v) => { const s = String(v ?? '').trim(); return s.length <= 500 && /^(\/media\/|https:\/\/)[^\s"'<>\\]+$/.test(s) ? s : ''; };
const colour = (v) => (/^#[0-9a-f]{6}$/i.test(String(v ?? '')) ? String(v).toLowerCase() : '');
const whole = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(MAX_SCORE, Math.max(0, n)) : 0; };

/** A side with these changes, everything else as it was. */
export function cleanSide(incoming, before = EMPTY_SIDE) {
  const has = (key) => incoming && incoming[key] !== undefined;
  return {
    name: has('name') ? words(incoming.name, NAME_LENGTH) : before.name,
    note: has('note') ? words(incoming.note, 60) : before.note,
    picture: has('picture') ? picture(incoming.picture) : before.picture,
    face: has('face') ? picture(incoming.face) : before.face,
    colour: has('colour') ? colour(incoming.colour) : before.colour,
  };
}

/** The points that win: 2 in a best of 3. 0 when nothing but saying so ends it. */
export const pointsToWin = (bestOf) => (bestOf > 0 ? Math.ceil(bestOf / 2) : 0);

/** Who has won by points: 0, 1, or -1. */
export function wonBy(score, bestOf) {
  const need = pointsToWin(bestOf);
  return need ? score.findIndex((n) => n >= need) : -1;
}

/** Where a match comes from: the tournament, which of its matches, who is in it, and whether they have changed places since. */
const cleanFrom = (f) => (f && f.id && /^[0-2]-[0-3]$/.test(f.key) && Array.isArray(f.who)
  ? { id: String(f.id).slice(0, 20), key: f.key, who: [0, 1].map((i) => Number(f.who[i])), flipped: f.flipped === true, final: f.final === true } : null);

/** A match as it was stored, whole however old the file. */
export function cleanMatch(m) {
  const bestOf = BEST_OF.includes(m?.bestOf) ? m.bestOf : EMPTY_MATCH.bestOf;
  const score = [0, 1].map((i) => whole(m?.score?.[i]));
  const won = wonBy(score, bestOf);
  return {
    shown: m?.shown === true,
    sides: [0, 1].map((i) => cleanSide(m?.sides?.[i])),
    score,
    round: words(m?.round, 40),
    bestOf,
    winner: won >= 0 ? won : [0, 1].includes(m?.winner) ? m.winner : -1,
    from: cleanFrom(m?.from),
  };
}

const WORD = /^[!?.]?[\p{L}\p{N}_-]{1,24}$/u;
export function cleanVersusSettings(incoming, before = DEFAULT_VERSUS_SETTINGS) {
  const word = String(incoming?.word ?? '').trim().split(/\s+/)[0].toLowerCase();
  return {
    enabled: typeof incoming?.enabled === 'boolean' ? incoming.enabled : before.enabled,
    word: WORD.test(word) ? word : before.word,
    /** The winner screen by itself, once somebody wins a match that is on the overlays. */
    winnerOn: typeof incoming?.winnerOn === 'boolean' ? incoming.winnerOn : before.winnerOn,
    winnerSeconds: WINNER_SECONDS.includes(incoming?.winnerSeconds) ? incoming.winnerSeconds : before.winnerSeconds,
  };
}

// ------------------------------------------------------------ what is typed

const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^@/, '').trim();
const PLACES = [['1', 'left', 'izquierda', 'izq'], ['2', 'right', 'derecha', 'der']];

/**
 * Which side was meant: 1 or 2, left or right (in Spanish too), a name, or
 * how a name begins when only one of them does. -1 for neither.
 */
export function sideOf(typed, sides) {
  const said = plain(typed);
  if (!said) return -1;
  // A name comes before a place: somebody may well be called "Der".
  const names = (sides || []).map((s) => plain(s?.name));
  const exact = names.indexOf(said);
  if (exact >= 0) return names[0] === names[1] ? -1 : exact;
  const place = PLACES.findIndex((list) => list.includes(said));
  if (place >= 0) return place;
  const begin = [0, 1].filter((i) => names[i]?.startsWith(said));
  return begin.length === 1 ? begin[0] : -1;
}

/** Whether a line has the "vs" written out, between two things. */
export const saysVersus = (typed) => / (?:vs\.?|versus|contra|v) /i.test(String(typed ?? '').replace(/\s+/g, ' ').trim());

/** Two names out of one line: "Ana vs Beto", "Ana contra Beto", "Ana, Beto", or just two words. Null without two. */
export function twoNames(typed) {
  const line = String(typed ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const parts = line.split(/ (?:vs\.?|versus|contra|v) |\s*[,/|]\s*/i).map((s) => s.trim()).filter(Boolean);
  const pair = parts.length === 2 ? parts : parts.length === 1 ? line.split(' ') : [];
  // "Ana vs" is half a sentence, not Ana against somebody called vs.
  if (pair.some((s) => /^(vs\.?|versus|contra|v)$/i.test(s))) return null;
  // With the @ of a login, which says whose picture to look for (engine/versus.js).
  const names = pair.map((s) => words(s, NAME_LENGTH + 1));
  return names.length === 2 && names.every((s) => s.replace(/^@/, '')) ? names : null;
}

/** "Ana 2 – 1 Beto", for chat and for {versus.line}. */
export function scoreLine(match, blank = ['1', '2']) {
  const name = (i) => match.sides[i].name || blank[i];
  return `${name(0)} ${match.score[0]} – ${match.score[1]} ${name(1)}`;
}

// ------------------------------------------------------------ the layer

export const VERSUS_SHAPES = ['bar', 'cards', 'stack'];
export function cleanVersusLayer(c) {
  return {
    /** One line along the top, two big pictures face to face, or two rows in a corner. */
    shape: VERSUS_SHAPES.includes(c?.shape) ? c.shape : 'bar',
    showPictures: c?.showPictures !== false,
    showNote: c?.showNote !== false,
    showRound: c?.showRound !== false,
    /** A number, or a dot for each point it takes to win. */
    points: c?.points === 'dots' ? 'dots' : 'number',
    /** The picture on the right turned to face the other. */
    mirror: c?.mirror === true,
  };
}

export const WINNER_SHAPES = ['full', 'banner'];
export function cleanWinnerLayer(c) {
  return {
    /** The whole screen, or a band across it. */
    shape: WINNER_SHAPES.includes(c?.shape) ? c.shape : 'full',
    /** What it says over the name; empty is the word for it in the overlay's language. */
    title: [...String(c?.title ?? '')].slice(0, 80).join(''),
    showPicture: c?.showPicture !== false,
    showNote: c?.showNote !== false,
    showScore: c?.showScore !== false,
    showRound: c?.showRound !== false,
    confetti: c?.confetti !== false,
    /** The game darkened behind it, or left as it is. */
    ground: c?.ground === 'clear' ? 'clear' : 'dark',
  };
}

/** What the winner screen says of a match that is won: whose it is, and the points with theirs first. Null while nobody has. */
export function winnerOf(match) {
  const i = match?.winner;
  if (i !== 0 && i !== 1) return null;
  const [mine, theirs] = [match.score[i], match.score[1 - i]];
  return {
    side: i, ...match.sides[i], loser: match.sides[1 - i].name, round: match.round,
    // Nobody counted: said to have won, at nought to nought.
    score: mine || theirs ? `${mine} – ${theirs}` : '',
    /** The last match of a tournament: they won all of it. */
    champion: match.from?.final === true,
  };
}
