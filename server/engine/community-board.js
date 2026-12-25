/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Two things the community page shows everybody, signed in or not: the
 * leaderboard and the list of commands.
 *
 * The leaderboard is the only place on that page with other people's names,
 * so it carries nothing else of them: a name, a number and a place. The
 * channel's own accounts are not on it, nor is anybody who was turned away
 * from the page, nor whoever asked to be left out — which any signed-in
 * viewer can do for themselves.
 *
 * Places are counted among everybody, so they agree with the viewer's own
 * card and "!rank" in chat; somebody left out leaves a gap.
 */
import { collection } from '../core/store.js';
import * as leveling from '../leveling/index.js';
import * as commands from './commands.js';
import * as history from './viewer-history.js';
import * as plan from './plan.js';
import * as points from './points.js';
import * as profile from './profile-card.js';
import * as streamWords from './stream-words.js';
import * as questions from './questions.js';
import * as quotes from './quotes.js';
import * as versus from './versus.js';
import * as signin from './community-signin.js';
import { GAMES } from '../../shared/points-games.js';

export const TOP = 10;
/** Sorting thousands of people is not done for every visitor. */
const KEEP_MS = 30_000;
const MAX_COMMANDS = 60;

/** "platform:id" → when: viewers who asked to be left out. By account, so it follows them when accounts are joined. */
let hidden = null;
/** { at, boards: [{ what, places: uid → place, rows }] } */
let kept = null;

const keyOf = (who) => `${who.platform}:${who.id}`;
/** The accounts of the person behind this one: at least itself, also for somebody never met in chat. */
function accountsOf(who) {
  const uid = leveling.getAccounts()[keyOf(who)];
  return [...new Set([keyOf(who), ...(uid ? leveling.accountsOf(uid) : [])])];
}

const nameOf = (user) => String(user?.username || '').trim().slice(0, 60);

export const isHidden = (who) => accountsOf(who).some((k) => Object.hasOwn(hidden?.get() || {}, k));

export function setHidden(who, on, now = Date.now()) {
  const next = { ...hidden.get() };
  if (on) next[keyOf(who)] = now;
  // Back on it: whichever of their accounts it was asked from.
  else for (const k of accountsOf(who)) delete next[k];
  hidden.set(next);
  kept = null;
}

/** Everybody on each board, best first: [uid, number]. The channel's own accounts are not in `all`. */
function ranked() {
  const all = leveling.leaderboard(Infinity);
  const known = new Set(all.map((u) => u.id));
  const boards = [];
  if (leveling.getConfig().enabled !== false) boards.push(['level', all.filter((u) => u.xp > 0).map((u) => [u.id, u.level || 0])]);
  if (points.getPoints().enabled) boards.push(['points', points.richest(Infinity).filter((r) => known.has(r.uid)).map((r) => [r.uid, r.points])]);
  boards.push(['streak', history.currentStreaks(2).filter(([uid]) => known.has(uid))]);
  return boards;
}

function current(now = Date.now()) {
  if (kept && now - kept.at < KEEP_MS && now >= kept.at) return kept.boards;
  const accounts = leveling.getAccounts();
  const users = leveling.getUsers();
  const out = new Set([...Object.keys(hidden?.get() || {}), ...signin.blockedList().map(keyOf)].map((k) => accounts[k]).filter(Boolean));
  const boards = ranked().map(([what, list]) => {
    const rows = [];
    for (let i = 0; i < list.length && rows.length < TOP; i += 1) {
      const [uid, n] = list[i];
      const name = nameOf(users[uid]);
      if (name && !out.has(uid)) rows.push({ place: i + 1, name, n });
    }
    return { what, rows, places: new Map(list.map(([uid, n], i) => [uid, { place: i + 1, n }])) };
  });
  kept = { at: now, boards };
  return boards;
}

/** Counted again the next time somebody looks: a viewer was turned away, or let back in. */
export const refreshBoards = () => { kept = null; };

/** What anybody sees. */
export const boards = (now) => current(now).map(({ what, rows }) => ({ what, rows }));

/** Where one viewer is on each, for them alone, whether they are left out, and the name they go by there: not always the account they signed in with. */
export function placesOf(who, now) {
  const uid = leveling.getAccounts()[keyOf(who)];
  const places = {};
  for (const b of current(now)) { const p = uid && b.places.get(uid); if (p) places[b.what] = p; }
  return { hidden: isHidden(who), name: nameOf(uid && leveling.getUsers()[uid]), places };
}

// ------------------------------------------------------------ the commands

/** The words the app answers by itself, while the part they belong to is on: [word, what the page says it does]. */
function builtIn() {
  const level = leveling.getConfig();
  const p = points.getPoints();
  const card = profile.getProfile();
  const asking = questions.getSettings().ask;
  const today = plan.getPlan();
  const facts = streamWords.getWords();
  const quoted = quotes.getSettings();
  const match = versus.getSettings();
  return [
    ...(level.enabled !== false && level.chat?.enabled ? [[level.chat.rankWord, 'rank'], [level.chat.topWord, 'top']] : []),
    ...(p.enabled ? [[p.words.balance, 'balance']] : []),
    ...(p.enabled && p.shop.some((it) => it.enabled) ? [[p.words.shop, 'shopWord'], [p.words.redeem, 'redeem']] : []),
    ...(p.enabled ? GAMES.filter((g) => p.games[g].enabled).map((g) => [p.games[g].word, g]) : []),
    ...(card.enabled ? [[card.word, 'profile']] : []),
    ...(asking.enabled ? [[asking.trigger, 'question']] : []),
    ...['uptime', 'followage'].filter((id) => facts[id].enabled).map((id) => [facts[id].word, id]),
    ...(quoted.enabled && quotes.getQuotes().length ? [[quoted.word, 'quote']] : []),
    // Only while there is a match on stream: it answers nobody else.
    ...(match.enabled && versus.getMatch().shown ? [[match.word, 'versus']] : []),
    ...(today.answer.enabled && today.items.length ? [[today.answer.trigger, 'plan']] : []),
  ];
}

/**
 * What viewers can type in chat: the streamer's own commands that would do
 * something for a viewer, then the app's. One only for moderators is left
 * out rather than listed as off limits, and so is one the streamer took off
 * the page.
 */
export function commandList() {
  const own = collection('commands', []).get();
  const actions = collection('actions', []).get();
  const works = new Set(actions.filter((a) => a.enabled && a.trigger?.type === 'command_trigger').map((a) => a.trigger.config?.commandId));
  const list = [];
  // Said only while there are points to pay with.
  const pays = points.getPoints().enabled;
  for (const c of own) {
    const p = c.permissions || {};
    const who = p.anyone ? [] : ['subscribers', 'vips'].filter((r) => p[r]);
    if (!c.enabled || c.page === false || !works.has(c.id) || (!p.anyone && !who.length)) continue;
    // A word two commands share is answered by one of them, as in chat.
    const words = (c.triggers || []).map((t) => String(t).trim()).filter((t) => t && commands.match(own, t)?.command.id === c.id).slice(0, 8);
    if (words.length) list.push({ words: words.map((t) => t.slice(0, 40)), about: String(c.about || c.name || '').trim().slice(0, 200), who, ...(pays && c.cost > 0 ? { cost: c.cost } : {}) });
  }
  for (const [word, says] of builtIn()) {
    if (word && !commands.ownCommandAnswers(own, actions, word)) list.push({ words: [String(word)], says, who: [] });
  }
  return list.slice(0, MAX_COMMANDS);
}

export function initCommunityBoard() { hidden = collection('community_hidden', {}); }
