/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The versus: a match between two sides, and its score. One at a time, kept
 * here so that every overlay, the dock, the Versus screen, chat and the
 * actions change and show the same one, and so a restart does not lose it.
 *
 * Reaching the points that win ends the match: a point after that is refused
 * rather than counted, and taking one back opens it again. The last changes
 * to the score can be undone, one by one; what is typed (names, the round) is
 * put right by typing it again.
 *
 * A side with no picture of its own gets the profile picture of somebody by
 * that name who has been in chat, or of the @login written — never of a
 * stranger who happens to have the name.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as leveling from '../leveling/index.js';
import * as twitch from '../platforms/twitch.js';
import * as commands from './commands.js';
import { tell } from './moments.js';
import { say } from './quotes.js';
import {
  BEST_OF, DEFAULT_VERSUS_SETTINGS, EMPTY_MATCH, MAX_SCORE, cleanMatch, cleanSide, cleanVersusSettings, pointsToWin, saysVersus, scoreLine, sideOf, twoNames, wonBy,
} from '../../shared/versus.js';

const log = createLogger('versus');

/** As far back as an undo goes. */
const MAX_PAST = 30;
/** One answer to "!vs" is enough for a chat asking all at once. */
const ANSWER_EVERY_MS = 5000;

let store = null;
let past = [];
/** The match as this file last left it. A backup put back changes it from outside, and what came before is not for undoing then. */
let left = '';
/** The last point scored, for the overlays to celebrate: a swap or an undo moves the numbers too. */
let scored = { side: -1, times: 0 };
const answeredAt = new Map();
/** The winner screen while it is up, and what takes it down or is about to put it up. Not kept: after a restart nobody has just won. */
let winnerUp = null;
let winnerTimer = null;
/** The tournament (bracket.js), which plays its matches here and is told how they go. */
let bracket = null;
export const joinBracket = (it) => { bracket = it; };
/** The last point is seen on the scoreboard before the screen covers it. */
const WINNER_AFTER_MS = 900;

const kept = () => store?.get() || {};
export const getMatch = () => cleanMatch(kept().match);
export const getSettings = () => cleanVersusSettings(kept().settings);

/** The match as the pages have it: with whether there is something to undo. */
const forPages = (m = getMatch()) => { sincePutBack(m); return { ...m, canUndo: past.length > 0, scored, winnerUp: m.winner >= 0 ? winnerUp : null, settling: m.winner >= 0 && Boolean(winnerUp || winnerTimer) }; };
function sincePutBack(m) { if (JSON.stringify(m) !== left) past = []; }
export const snapshot = () => ({ versus: forPages(), versusSettings: getSettings() });

function save(next) {
  const match = cleanMatch(next);
  // Undone, begun again: there is no winner to show any more.
  if (match.winner < 0) lower();
  store.update((v) => ({ ...v, match }));
  left = JSON.stringify(match);
  // Written at once: a handful of changes in a match, and losing the last is a wrong score.
  store.flush();
  bus.emit(EVENTS.CONFIG, { key: 'versus', value: forPages(match) });
  if (match.from) bracket?.follow(match);
  return match;
}

// ------------------------------------------------------------ the winner screen

const announce = () => bus.emit(EVENTS.CONFIG, { key: 'versus', value: forPages() });
function lower() { clearTimeout(winnerTimer); winnerTimer = null; winnerUp = null; }
const wait = (ms, then) => { winnerTimer = setTimeout(then, ms); winnerTimer.unref?.(); };

function raise() {
  lower();
  if (getMatch().winner < 0) return;
  winnerUp = { at: Date.now() };
  const { winnerSeconds } = getSettings();
  if (winnerSeconds) wait(winnerSeconds * 1000, () => { lower(); announce(); });
  announce();
}

/** Somebody has just won. Only over a match that is on the overlays: one run in private stays private. */
function raiseSoon() {
  if (!getSettings().winnerOn || !getMatch().shown) return;
  lower();
  wait(WINNER_AFTER_MS, raise);
}

function winnerScreen(on) {
  if (on) {
    if (getMatch().winner < 0) throw refusal('versus_nobody_won', 'nobody has won the match yet');
    raise();
  } else { lower(); announce(); }
  return getMatch();
}

/** What an undo puts back: the score, and the sides as well when they changed with it. */
function remember(match, whole = false, bestOf = undefined) {
  sincePutBack(match);
  past.push(whole ? { ...match } : { score: match.score, winner: match.winner, ...(bestOf === undefined ? {} : { bestOf }) });
  if (past.length > MAX_PAST) past.shift();
}

// ------------------------------------------------------------ the score

const nameOf = (match, i) => match.sides[i].name || String(i + 1);
const tellOf = (match, i) => ({
  user: nameOf(match, i),
  avatar: match.sides[i].picture || match.sides[i].face || undefined,
  data: {
    side: i + 1, winner: nameOf(match, i), loser: nameOf(match, 1 - i), other: nameOf(match, 1 - i),
    points: match.score[i], against: match.score[1 - i], score: `${match.score[i]}-${match.score[1 - i]}`,
    round: match.round, line: scoreLine(match),
  },
});

const need = (i) => { if (i !== 0 && i !== 1) throw refusal('versus_no_side', 'neither side of the versus is that one'); return i; };

/** Put one side's points at a number, and see whether that decides it. */
function setScore(i, value) {
  const was = getMatch();
  const top = pointsToWin(was.bestOf);
  // Both cannot have won: past the other's win there is nothing to reach.
  const limit = !top ? MAX_SCORE : was.score[1 - i] >= top ? top - 1 : top;
  const n = Math.min(limit, Math.max(0, Math.round(Number(value)) || 0));
  if (n === was.score[i]) return was;
  const score = was.score.map((s, side) => (side === i ? n : s));
  remember(was);
  if (n > was.score[i]) scored = { side: i, times: scored.times + 1 };
  const winner = wonBy(score, was.bestOf);
  // Before it is saved, so the pages hear of the point and what follows it together.
  if (n > was.score[i] && winner >= 0 && was.winner < 0) raiseSoon();
  const now = save({ ...was, score, winner });
  log.info(scoreLine(now));
  // Taking one back is putting a mistake right, not something to celebrate.
  if (n > was.score[i]) {
    tell('versus_point', tellOf(now, i));
    if (now.winner >= 0 && was.winner < 0) tell('versus_won', tellOf(now, now.winner));
  }
  return now;
}

function add(i, by = 1) {
  const was = getMatch();
  need(i);
  if (was.winner >= 0) throw refusal('versus_over', 'the match is already won');
  return setScore(i, was.score[i] + by);
}
function subtract(i, by = 1) {
  const was = getMatch();
  if (!was.score[need(i)]) throw refusal('versus_none', 'that side has no points to take away');
  return setScore(i, was.score[i] - by);
}

/** Say who won, whatever the points: a match with no end, or somebody who gave up. */
function win(i) {
  const was = getMatch();
  need(i);
  if (was.winner >= 0) throw refusal('versus_over', 'the match is already won');
  remember(was);
  raiseSoon();
  const now = save({ ...was, winner: i });
  tell('versus_won', tellOf(now, i));
  return now;
}

function undo() {
  const was = getMatch();
  sincePutBack(was);
  const last = past.pop();
  if (!last) throw refusal('versus_no_undo', 'there is nothing to undo');
  // A best of that changed since may have it won already, or no longer.
  const back = last.sides ? { ...last, shown: was.shown } : { ...was, ...last };
  return save(back);
}

// ------------------------------------------------------------ who plays

/** Somebody who has been here by that name: their own account on Twitch if they have one, or the picture kept. */
export async function pictureFor(typed) {
  const name = String(typed || '').trim();
  const asked = /^@([a-z0-9_]{2,25})$/i.exec(name)?.[1];
  if (asked) return (await twitch.getUser(asked.toLowerCase()).catch(() => null))?.profile_image_url || '';
  const low = name.replace(/^@/, '').toLowerCase();
  if (!low) return '';
  const known = Object.values(leveling.getUsers() || {}).filter((u) => String(u?.username || '').toLowerCase() === low);
  // Two people by the same name: neither, rather than the wrong one.
  if (known.length !== 1) return '';
  const account = Object.entries(leveling.getAccounts() || {}).find(([key, uid]) => uid === known[0].id && key.startsWith('twitch:'))?.[0];
  // The big picture for a card; what chat brought is for a small round one.
  if (account && /^[a-z0-9_]{2,25}$/.test(low)) {
    const user = await twitch.getUser(low).catch(() => null);
    if (user && `twitch:${user.id}` === account) return user.profile_image_url || known[0].avatar || '';
  }
  return known[0].avatar || '';
}

/** Fill in a side's face once found, if it is still that person's side. */
function findFace(i, typed, name) {
  pictureFor(typed).then((face) => {
    const now = getMatch();
    if (!face || now.sides[i].name !== name || now.sides[i].face) return;
    save({ ...now, sides: now.sides.map((s, side) => (side === i ? cleanSide({ face }, s) : s)) });
  }).catch((err) => log.debug(`no picture: ${err.message}`));
}

/** "@ana" is somebody's login: shown without the @, and looked up as theirs. */
const shownName = (typed) => String(typed ?? '').trim().replace(/^@/, '');

function changeSide(before, patch) {
  if (patch?.name === undefined) return cleanSide(patch, before);
  const next = cleanSide({ ...patch, name: shownName(patch.name) }, before);
  // Another person: the face that was found was not theirs.
  return next.name === before.name && !String(patch.name).startsWith('@') ? next : { ...next, face: '' };
}

/** Names, notes, pictures and colours of either side, the round, and best of how many. */
function change(payload) {
  const was = getMatch();
  const asked = [0, 1].map((i) => payload.sides?.[i] || {});
  const sides = was.sides.map((s, i) => changeSide(s, asked[i]));
  const renamed = [0, 1].filter((i) => asked[i].name !== undefined && (sides[i].name !== was.sides[i].name || String(asked[i].name).trim().startsWith('@')));
  const bestOf = payload.bestOf === undefined ? was.bestOf : Number(payload.bestOf);
  if (!BEST_OF.includes(bestOf)) throw refusal('versus_best_of', 'a match is best of an odd number');
  const next = { ...was, sides, bestOf, round: payload.round === undefined ? was.round : payload.round };
  // Other names once it is won are other people's match, not the tournament's.
  if (renamed.length && was.winner >= 0) next.from = null;
  if (renamed.length && next.from) bracket?.mayBe(next);
  const top = pointsToWin(bestOf);
  if (bestOf !== was.bestOf && top && next.score.every((n) => n >= top)) throw refusal('versus_too_short', 'both sides already have more points than that');
  // Nothing refuses it from here on. Undoing a new match or a swap would take away the names just written, and the points before it were other people's.
  if (renamed.length) past = past.slice(past.findLastIndex((p) => p.sides) + 1);
  if (bestOf !== was.bestOf) {
    // Shorter than what is already played: nobody is left with more points than win it.
    next.score = next.score.map((n) => (top ? Math.min(top, n) : n));
    // The wrong one picked by mistake: the points it cuts off come back with an undo.
    if (next.score.some((n, i) => n !== was.score[i])) remember(was, false, was.bestOf);
    next.winner = wonBy(next.score, bestOf);
  }
  const now = save(next);
  for (const i of renamed) if (!now.sides[i].picture) findFace(i, asked[i].name, now.sides[i].name);
  return now;
}

/** Two people, nought to nought, and on the overlays: how "Ana vs Beto" begins. */
function begin(names) {
  const was = getMatch();
  remember(was, true);
  const kept = was.sides.map((s, i) => cleanSide({ name: shownName(names[i]) }, { ...cleanSide({}), colour: s.colour }));
  const now = save({ ...was, sides: kept, score: [0, 0], winner: -1, shown: true, from: null });
  names.forEach((typed, i) => findFace(i, typed, now.sides[i].name));
  log.info(`${nameOf(now, 0)} vs ${nameOf(now, 1)}`);
  return now;
}

/** A match of the tournament, on the overlays, with its round and the points it had. */
export function put({ sides, score, round, bestOf, from }) {
  const was = getMatch();
  remember(was, true);
  const now = save({ ...was, sides: was.sides.map((s, i) => ({ ...cleanSide(sides[i]), colour: s.colour })), score, round, bestOf, from, winner: -1, shown: true });
  log.info(`${now.round}: ${nameOf(now, 0)} vs ${nameOf(now, 1)}`);
  return now;
}

/** A name or a picture put right by the tournament, in every match of it here: this one and those an undo brings back. */
export function fixPerson(id, person, patch) {
  const fixed = (m) => {
    const at = m.from?.id === id ? m.from.who.indexOf(person) : -1;
    if (at < 0) return m;
    const side = m.from.flipped ? 1 - at : at;
    return { ...m, sides: m.sides.map((s, i) => (i === side ? cleanSide(patch, s) : s)) };
  };
  past = past.map(fixed);
  const was = getMatch();
  const now = fixed(was);
  return now === was ? was : save(now);
}

/** Matches the tournament no longer counts go on as matches of their own: this one, and those an undo brings back. */
export function letGo(counts = () => false) {
  const loose = (m) => (m.from && !counts(m.from) ? { ...m, from: null } : m);
  past = past.map(loose);
  const was = getMatch();
  const now = loose(was);
  return now === was ? was : save(now);
}

/** Nought to nought again: the same two, or (`all`) nobody yet. */
function restart(all) {
  const was = getMatch();
  remember(was, all);
  // The colours are the places' own, and stay with them.
  return save({ ...was, score: [0, 0], winner: -1, ...(all ? { round: '', from: null, sides: was.sides.map((s) => cleanSide({ colour: s.colour })) } : {}) });
}

/** They change places on screen; each place keeps its colour. */
function swap() {
  const was = getMatch();
  remember(was, true);
  const [one, two] = was.sides;
  return save({
    ...was,
    sides: [{ ...two, colour: one.colour }, { ...one, colour: two.colour }],
    score: [...was.score].reverse(),
    winner: was.winner < 0 ? -1 : 1 - was.winner,
    from: was.from && { ...was.from, flipped: !was.from.flipped },
  });
}

/** Off the overlays, the winner screen goes with it. */
const show = (on) => { if (!on) lower(); return save({ ...getMatch(), shown: on }); };

/** Every way the match can change: the screen, the dock and chat all come here. */
export function control(op, payload = {}) {
  const side = Number(payload.side) - 1;
  switch (op) {
    case 'one_add': return add(0);
    case 'two_add': return add(1);
    case 'one_subtract': return subtract(0);
    case 'two_subtract': return subtract(1);
    case 'add': return add(side, Math.max(1, Math.round(Number(payload.value)) || 1));
    case 'subtract': return subtract(side, Math.max(1, Math.round(Number(payload.value)) || 1));
    case 'set': return setScore(need(side), payload.value);
    case 'win': return win(side);
    case 'undo': return undo();
    case 'swap': return swap();
    case 'rematch': return restart(false);
    case 'new': return restart(true);
    case 'show': return show(true);
    case 'hide': return show(false);
    case 'toggle': return show(!getMatch().shown);
    case 'change': return change(payload);
    case 'winner_show': return winnerScreen(true);
    case 'winner_hide': return winnerScreen(false);
    case 'winner_toggle': return winnerScreen(!winnerUp);
    case 'settings': {
      const settings = cleanVersusSettings(payload.settings, getSettings());
      store.update((v) => ({ ...v, settings }));
      bus.emit(EVENTS.CONFIG, { key: 'versusSettings', value: settings });
      return settings;
    }
    default: throw refusal('unknown_request', `no versus op "${op}"`);
  }
}

// ------------------------------------------------------------ from an action

/** What a message can say of the match, as {versus.…} (run-values.js). */
export function values() {
  const m = getMatch();
  const ahead = m.score[0] === m.score[1] ? '' : nameOf(m, m.score[0] > m.score[1] ? 0 : 1);
  return {
    one: m.sides[0].name, two: m.sides[1].name, scoreOne: m.score[0], scoreTwo: m.score[1],
    round: m.round, winner: m.winner < 0 ? '' : nameOf(m, m.winner), leader: ahead, line: scoreLine(m),
  };
}

/** The versus step (engine/steps.js). `who` is a side as somebody typed it; `text` the names, the round or the number. */
export function step({ op = 'add', who = '', text = '' } = {}) {
  const side = () => ({ side: need(sideOf(who, getMatch().sides)) + 1 });
  switch (op) {
    case 'add': case 'subtract': case 'win': return control(op, { ...side(), value: 1 });
    case 'set': {
      if (!/^\s*\d+\s*$/.test(text)) throw refusal('versus_number', 'the points have to be a number');
      return control('set', { ...side(), value: text });
    }
    case 'players': {
      const names = twoNames(text);
      if (!names) throw refusal('versus_two_names', 'a versus needs two names');
      return begin(names);
    }
    case 'round': return change({ round: text });
    case 'best_of': return change({ bestOf: /\d+/.exec(text)?.[0] ?? 'none' });
    default: return control(op);
  }
}

/** The match after this one, when a tournament is being played. */
function nextOfBracket() {
  if (!bracket) throw refusal('bracket_none', 'there is no tournament');
  return bracket.next();
}

// ------------------------------------------------------------ chat

/** What a moderator writes after the word, in either language; anything else is a side, or two names. */
const SAID = {
  undo: 'undo', deshacer: 'undo', swap: 'swap', cambiar: 'swap', rematch: 'rematch', revancha: 'rematch',
  next: 'next', siguiente: 'next',
  hide: 'hide', ocultar: 'hide', fin: 'hide', show: 'show', mostrar: 'show', winner: 'winner_show', ganador: 'winner_show',
};
/** Why not, in chat. */
export const WHY_NOT = {
  versus_no_side: 'no sé de qué lado hablas: escribe 1, 2 o el nombre. Para empezar otro: Ana vs Beto.',
  versus_over: 'ese versus ya terminó.',
  versus_nobody_won: 'todavía no ha ganado nadie.',
  versus_none: 'ese lado no tiene puntos.',
  versus_no_undo: 'no hay nada que deshacer.',
  versus_two_names: 'faltan los dos nombres: Ana vs Beto.',
  versus_best_of: 'tiene que ser al mejor de un número impar, hasta 15.',
  versus_too_short: 'ya llevan más puntos que eso.',
  versus_number: 'los puntos tienen que ser un número.',
};

/** What a moderator's line does, and what is said back. */
export function read(typed) {
  const line = String(typed || '').trim();
  const [first, ...rest] = line.split(/\s+/);
  const after = rest.join(' ');
  const low = first.toLowerCase();
  // Written out, it is two names whatever they are: "Ronda vs Amanda". Two numbers are a score, not people.
  const names = twoNames(line);
  const people = names && !names.every((x) => /^\d+$/.test(x));
  if (people && saysVersus(line)) return begin(names);
  if (SAID[low] === 'next') return nextOfBracket();
  if (SAID[low]) return step({ op: SAID[low] });
  if (['ronda', 'round'].includes(low)) return step({ op: 'round', text: after });
  if (['mejor', 'best', 'bo'].includes(low) && /\d/.test(after)) return step({ op: 'best_of', text: after });
  const { sides, score, winner } = getMatch();
  // A name with a number at its end is that name: "Team 2" is not Team at two points.
  if (sideOf(line, sides) >= 0) return step({ op: 'add', who: line });
  // "ana 2" puts Ana at two; "ana +1" and "ana -1" give her one or take it back.
  const [, named, sign, n] = /^(.+?)\s+([+-]?)(\d{1,3})$/.exec(line) || [];
  if (named && sideOf(named, sides) >= 0) {
    return control({ '+': 'add', '-': 'subtract' }[sign] || 'set', { side: sideOf(named, sides) + 1, value: n });
  }
  // "-1", "-ana": a point back. "+1", "1", "ana": a point.
  const who = line.replace(/^[+-]\s*/, '');
  if (sideOf(who, sides) >= 0) return step({ op: line.startsWith('-') ? 'subtract' : 'add', who });
  // Without the "vs", two names begin a match only when none is being played and neither is in it: else it is a point badly written.
  const playing = winner < 0 && score.some((n) => n > 0);
  if (people && !playing && names.every((x) => sideOf(x, sides) < 0)) return begin(names);
  return step({ op: 'add', who });
}

async function onChat(chat) {
  // Sent from the dock to Twitch and YouTube at once: done from Twitch's copy, not twice.
  if (!chat?.userId || chat.isBot || chat.raw?.sentToBoth || !say[chat.platform]) return;
  const s = getSettings();
  if (!s.enabled) return;
  const line = String((chat.platform === 'discord' && chat.raw?.plain) || chat.msg || '').trim();
  if (line.split(/\s+/)[0].toLowerCase() !== s.word) return;
  // A command of the streamer's own on the same word answers instead.
  if (commands.ownCommandAnswers(collection('commands', []).get(), collection('actions', []).get(), line, chat.platform)) return;
  const typed = line.slice(s.word.length).trim();
  if (typed && (chat.isBroadcaster || chat.isMod)) {
    let back;
    try { read(typed); back = chatLine(); } catch (err) {
      const why = WHY_NOT[err.code] || bracket?.whyNot[err.code];
      if (!why) throw err;
      back = `@${String(chat.user || '').replace(/^@/, '')}, ${why}`;
    }
    await say[chat.platform](chat, back);
    return;
  }
  // Everybody else is told how it goes, while there is one going.
  if (!getMatch().shown || Date.now() - (answeredAt.get(chat.platform) || 0) < ANSWER_EVERY_MS) return;
  answeredAt.set(chat.platform, Date.now());
  await say[chat.platform](chat, chatLine());
}

/** "Final: Ana 2 – 1 Beto (al mejor de 5)". */
export function chatLine(m = getMatch()) {
  const line = `${m.round ? `${m.round}: ` : ''}${scoreLine(m)}`;
  if (m.winner >= 0) return `${line}. Gana ${nameOf(m, m.winner)} 🏆`;
  return m.bestOf > 1 ? `${line} (al mejor de ${m.bestOf})` : line;
}

export function initVersus() {
  store = collection('versus', { match: EMPTY_MATCH, settings: DEFAULT_VERSUS_SETTINGS });
  const answer = (c) => { onChat(c).catch((err) => log.debug(`answer failed: ${err.message}`)); };
  bus.on(EVENTS.CHAT, answer);
  bus.on('discord:message_elsewhere', answer);
}

export const _test = { onChat, pictureFor, forget: () => { past = []; answeredAt.clear(); lower(); } };
