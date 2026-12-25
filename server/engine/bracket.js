/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A small tournament, played on the versus. One at a time, kept here.
 *
 * A match of it is put on the versus with a note of where it comes from
 * (`from`), and from then on what happens there is copied here: the points as
 * they go, who won, an undo, sides swapped, a name put right. So a match is
 * run the way any other is, from the screen, the dock or chat, and the
 * tournament follows. Who meets whom next is never stored, only worked out
 * from the results (shared/bracket.js): taking one back empties what came of
 * it by itself.
 */
import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as versus from './versus.js';
import { tell } from './moments.js';
import { BEST_OF, cleanSide } from '../../shared/versus.js';
import { MAX_PEOPLE, MIN_PEOPLE, allMatches, canPlay, championOf, cleanBracket, matchLine, nameKey, nextMatch, ofBracket, readNames } from '../../shared/bracket.js';

const log = createLogger('bracket');
let store = null;

export const getBracket = () => cleanBracket(store?.get()?.bracket);
export const snapshot = () => ({ bracket: getBracket() });

function save(next) {
  const bracket = cleanBracket(next);
  store.update((v) => ({ ...v, bracket }));
  // Written at once, like the versus: a result lost is a match played again.
  store.flush();
  bus.emit(EVENTS.CONFIG, { key: 'bracket', value: bracket });
  return bracket;
}

const there = () => { const b = getBracket(); if (!b) throw refusal('bracket_none', 'there is no tournament'); return b; };
const matchOf = (b, key) => { const m = allMatches(b).find((x) => x.key === key); if (!m) throw refusal('bracket_no_match', 'no such match'); return m; };
/** The tournament's match on the versus now, if one is. Not one between two others by now, an earlier result having changed under it. */
const onVersus = (b, v = versus.getMatch()) => (ofBracket(b, v)
  ? allMatches(b).find((m) => m.key === v.from.key && m.who.every((p, i) => p !== null && p === v.from.who[i])) || null : null);

/** Names written on the versus are the tournament's as well: not somebody else's in it. */
function mayBe(v) {
  const b = getBracket();
  const m = onVersus(b, v);
  if (!m) return;
  const names = b.people.map((p) => nameKey(p.name));
  m.who.forEach((p, i) => { const { name } = v.sides[v.from.flipped ? 1 - i : i]; if (name) names[p] = nameKey(name); });
  if (new Set(names).size < names.length) throw refusal('bracket_same_name', 'two of them have the same name');
}

/** Tell the actions once somebody wins it all. */
function crown(before, now) {
  const [was, is] = [championOf(before), championOf(now)];
  if (is < 0 || is === was) return;
  const last = allMatches(now).at(-1);
  const [winner, second] = [now.people[is], now.people[last.who[1 - last.winner]]];
  log.info(`${winner.name} won the tournament`);
  tell('bracket_won', { user: winner.name, avatar: winner.picture || winner.face || undefined, data: { winner: winner.name, second: second.name, name: now.name, people: now.people.length } });
}

// ------------------------------------------------------------ what the versus says

/** The match on the versus changed: if it is one of these, so did it. */
function follow(v) {
  const b = getBracket();
  const m = onVersus(b, v);
  if (!m) return;
  const at = (side) => (v.from.flipped ? 1 - side : side);
  const score = [0, 1].map((i) => v.score[at(i)]);
  const winner = v.winner < 0 ? -1 : at(v.winner);
  const people = b.people.map((p) => ({ ...p }));
  m.who.forEach((p, i) => { const { name, picture, face } = v.sides[at(i)]; if (name) people[p] = { name, picture, face }; });
  const results = { ...b.results };
  if (winner < 0 && !score[0] && !score[1]) delete results[m.key]; else results[m.key] = { who: m.who, score, winner };
  const next = cleanBracket({ ...b, people, results });
  if (JSON.stringify(next) === JSON.stringify(b)) return;
  crown(b, save(next));
}

// ------------------------------------------------------------ running it

function start(payload) {
  const typed = Array.isArray(payload.people) ? payload.people.flatMap(readNames) : readNames(payload.people);
  if (typed.length < MIN_PEOPLE) throw refusal('bracket_few', 'a tournament needs at least three');
  if (typed.length > MAX_PEOPLE) throw refusal('bracket_many', 'a tournament holds eight at most');
  if (new Set(typed.map(nameKey)).size < typed.length) throw refusal('bracket_same_name', 'two of them have the same name');
  for (const n of [payload.bestOf, payload.finalBestOf]) if (n !== undefined && !BEST_OF.includes(n)) throw refusal('versus_best_of', 'a match is best of an odd number');
  // Pictures chosen for somebody who is playing again are still theirs.
  const before = new Map((getBracket()?.people || []).map((p) => [nameKey(p.name), p]));
  const b = save({
    id: Math.random().toString(36).slice(2, 10), name: payload.name, shown: true, aside: getBracket()?.aside,
    bestOf: payload.bestOf, finalBestOf: payload.finalBestOf, roundNames: payload.roundNames, results: {},
    people: typed.map((n) => ({ ...before.get(nameKey(n)), name: n.replace(/^@/, '') })),
  });
  if (!b) throw refusal('bracket_few', 'a tournament needs at least three');
  typed.forEach((n, i) => { if (!b.people[i].picture) findFace(b.id, i, n); });
  log.info(`a tournament of ${b.people.length}`);
  return b;
}

/** Fill in somebody's face once found, if they are still in that place. */
function findFace(id, i, typed) {
  const name = getBracket()?.people[i]?.name;
  versus.pictureFor(typed).then((face) => {
    const b = getBracket();
    if (!face || b?.id !== id || b.people[i]?.name !== name || b.people[i].face === face) return;
    setPerson(b, i, { face });
  }).catch((err) => log.debug(`no picture: ${err.message}`));
}

function setPerson(b, i, patch) {
  // Being played, or played before and an undo away: the scoreboard has them too.
  versus.fixPerson(b.id, i, patch);
  const now = getBracket();
  return save({ ...now, people: now.people.map((p, at) => (at === i ? cleanSide(patch, { ...p, note: '', colour: '' }) : p)) });
}

/** A name put right, or a picture chosen. */
function person(payload) {
  const b = there();
  const i = Number(payload.person);
  if (!b.people[i]) throw refusal('bracket_no_match', 'nobody in that place');
  const patch = {};
  if (payload.picture !== undefined) patch.picture = payload.picture;
  if (payload.name !== undefined) {
    const [typed] = readNames(payload.name);
    if (!typed) throw refusal('bracket_empty', 'a name cannot be empty');
    if (b.people.some((p, at) => at !== i && nameKey(p.name) === nameKey(typed))) throw refusal('bracket_same_name', 'two of them have the same name');
    patch.name = typed.replace(/^@/, '');
    // The picture found was of the name before.
    if (nameKey(typed) !== nameKey(b.people[i].name) || typed.startsWith('@')) patch.face = '';
    const saved = setPerson(b, i, patch);
    if (patch.face === '' && !saved.people[i].picture) findFace(b.id, i, typed);
    return saved;
  }
  return setPerson(b, i, patch);
}

/** Put a match on the versus, with the points it already had. */
function play(key) {
  const b = there();
  const m = matchOf(b, key);
  if (!canPlay(m)) throw refusal('bracket_not_ready', 'that match cannot be played now');
  if (onVersus(b)?.key === key) return versus.control('show');
  versus.put({
    sides: m.who.map((p) => b.people[p]), score: m.score, round: m.name, bestOf: m.bestOf,
    from: { id: b.id, key, who: m.who, flipped: false, final: m.final },
  });
  return getBracket();
}

/** The next one in order. Not over one still being played: that would be a slip. */
export function next() {
  const b = there();
  const now = onVersus(b);
  if (now && now.winner < 0 && canPlay(now)) throw refusal('bracket_playing', 'the match on the scoreboard is not over');
  const m = nextMatch(b);
  if (!m) throw refusal('bracket_over', 'the tournament is over');
  return play(m.key);
}

/** Who won, said by hand: somebody did not come, or it was played elsewhere. 0 opens it again. */
function result(payload) {
  const b = there();
  const m = matchOf(b, payload.match);
  const winner = Number(payload.winner) - 1;
  if (m.who.some((p) => p === null) || ![-1, 0, 1].includes(winner)) throw refusal('bracket_not_ready', 'that match cannot be played now');
  const results = { ...b.results };
  if (winner < 0) delete results[m.key]; else results[m.key] = { who: m.who, score: m.winner === winner ? m.score : [0, 0], winner };
  // The scoreboard may have this match as it was, or a later one between two others: those are no longer of it.
  const all = allMatches({ ...b, results });
  versus.letGo((from) => from.id !== b.id || (from.key !== m.key && all.some((x) => x.key === from.key && x.who.every((p, i) => p === from.who[i]))));
  const now = save({ ...b, results });
  crown(b, now);
  return now;
}

export function control(op, payload = {}) {
  switch (op) {
    case 'start': return start(payload);
    case 'person': return person(payload);
    case 'play': return play(payload.match);
    case 'next': return next();
    case 'result': return result(payload);
    case 'show': return save({ ...there(), shown: true });
    case 'hide': return save({ ...there(), shown: false });
    case 'toggle': { const b = there(); return save({ ...b, shown: !b.shown }); }
    case 'aside': return save({ ...there(), aside: payload.on !== false });
    case 'clear': {
      there();
      versus.letGo();
      return save(null);
    }
    default: throw refusal('unknown_request', `no tournament op "${op}"`);
  }
}

/** What a message can say of it, as {bracket.…} (run-values.js). */
export function values() {
  const b = getBracket();
  if (!b) return { name: '', next: '', round: '', champion: '' };
  const m = nextMatch(b);
  const champion = championOf(b);
  return { name: b.name, next: matchLine(b, m), round: m?.name || '', champion: champion < 0 ? '' : b.people[champion].name };
}

/** Why not, in chat. */
export const WHY_NOT = {
  bracket_none: 'no hay ningún torneo.',
  bracket_over: 'el torneo ya terminó.',
  bracket_playing: 'el versus de ahora no ha terminado.',
  bracket_not_ready: 'ese versus todavía no se puede jugar.',
};

export function initBracket() {
  store = collection('bracket', { bracket: null });
  versus.joinBracket({ follow, mayBe, next, whyNot: WHY_NOT });
}
