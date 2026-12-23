/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Games with points, in chat (4.0.0): a bet against the app, a duel against
 * another viewer, and a heist everybody joins together. The rules, and which
 * of them are on, are part of the points' settings (shared/points-games.js);
 * the balances are the points' own (points.js).
 *
 * Whoever wins or loses is always told: what is waiting to be said to a chat
 * goes out together, a line or two at a time, and a chat with too much
 * waiting is not played in until it has caught up. Played where the app can
 * answer: Twitch, Discord, and YouTube if the streamer lets it.
 *
 * A duel takes nothing until it is accepted. A heist takes each stake as
 * somebody joins and keeps who is in it on disk, so one cut short by a
 * restart gives every point back.
 */

import { randomInt } from 'node:crypto';
import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import * as leveling from '../leveling/index.js';
import * as discord from '../platforms/discord.js';
import * as twitch from '../platforms/twitch.js';
import * as youtube from '../platforms/youtube.js';
import * as commands from './commands.js';
import * as points from './points.js';
import * as sessions from './stream-sessions.js';
import { tell } from './moments.js';
import { heistChance, pointsSaid, winOf } from '../../shared/points-games.js';

const log = createLogger('games');

/** How often a chat hears from the games, how much fits in one message, and how many lines may wait before nobody plays there. */
const EVERY_MS = { twitch: 3_000, discord: 1_500, youtube: 10_000 };
const FITS = { twitch: 450, discord: 1_500, youtube: 200 };
const BACKLOG = 30;
/** The same person is told what they did wrong this often. */
const WRONG_EVERY_MS = 10_000;
/** Somebody in another chat hears of a duel there if they talked this recently. */
const AROUND_MS = 30 * 60_000;
const NAMED = 40;

let heist = null;
let heistTimer = null;
let heistEndedAt = 0;
/** person → when they last played, by game; what they were last told they did wrong; where they last talked. */
const played = new Map();
const wrong = new Map();
const lastIn = new Map();
/** Who was challenged → { from, to, amount, rooms, until }. */
const duels = new Map();
const rooms = new Map();

/** Below `chance` out of 100. */
let roll = (chance) => randomInt(0, 10_000) < chance * 100;
let clock = () => Date.now();

const fmt = (n) => Number(n || 0).toLocaleString('es-MX');
const unit = () => { const p = points.getPoints(); return `${p.emoji ? `${p.emoji} ` : ''}${p.name}`; };
const nameOf = (uid) => leveling.getUsers()[uid]?.username || '?';
const isOwn = (uid) => Boolean(leveling.getUsers()[uid]?.own);

// ------------------------------------------------------------ saying it

const send = {
  twitch: (text) => twitch.say(text, { useBot: true }),
  youtube: (text) => youtube.say(text, { cut: true }),
  discord: (text, channelId) => discord.sendMessage(channelId, text, null, null, null, { allowed_mentions: { parse: [] } }),
};

const roomOf = (chat) => {
  if (!send[chat?.platform]) return null;
  const channelId = chat.platform === 'discord' ? String(chat.raw?.channelId || '') : '';
  if (chat.platform === 'discord' && !channelId) return null;
  return { key: `${chat.platform}:${channelId}`, platform: chat.platform, channelId };
};

function flush(room) {
  room.timer = null;
  const between = room.platform === 'discord' ? '\n' : ' · ';
  let text = '';
  while (room.lines.length && (!text || text.length + between.length + room.lines[0].length <= FITS[room.platform])) {
    text = text ? `${text}${between}${room.lines.shift()}` : room.lines.shift();
  }
  if (!text) return;
  room.at = clock();
  (async () => send[room.platform](text.slice(0, FITS[room.platform]), room.channelId))()
    .catch((err) => log.debug(`could not say it on ${room.platform}: ${err.message}`));
  if (room.lines.length) later(room);
}
function later(room) {
  if (room.timer) return;
  room.timer = setTimeout(() => flush(room), Math.max(50, EVERY_MS[room.platform] - (clock() - room.at)));
  room.timer.unref?.();
}

/** `line` is said in each of these chats; it is given how names go there and how much fits, and may answer several lines. */
function say(to, line) {
  const once = new Map([to].flat().filter(Boolean).map((r) => [r.key, r]));
  for (const r of once.values()) {
    const room = rooms.get(r.key) || { ...r, lines: [], at: 0, timer: null };
    rooms.set(r.key, room);
    const clean = (name) => (r.platform === 'discord' ? discord.sanitise(name) : String(name ?? ''));
    room.lines.push(...[line(clean, FITS[r.platform])].flat());
    later(room);
  }
}
const full = (room) => (rooms.get(room.key)?.lines.length || 0) >= BACKLOG;

/** What somebody did wrong, not again each time they do it. */
function no(p, text) {
  const now = clock();
  if (now - (wrong.get(p.uid) || 0) < WRONG_EVERY_MS) return;
  if (wrong.size > 1000) wrong.clear();
  wrong.set(p.uid, now);
  say(p.room, (n) => `${n(p.name)}: ${typeof text === 'function' ? text(n) : text}`);
}

// ------------------------------------------------------------ what every game asks first

/** Seconds until they may play this again, 0 for now. */
function waitLeft(game, uid, seconds) {
  return Math.max(0, Math.ceil((seconds * 1000 - (clock() - (played.get(`${game}:${uid}`) || 0))) / 1000));
}
const justPlayed = (game, uid) => {
  if (played.size > 5000) played.clear();
  played.set(`${game}:${uid}`, clock());
};

/** The stake they typed, or 0 once they have been told what is wrong with it. */
function stakeOf(p, rules, text, how) {
  const has = points.balanceOf(p.uid);
  const amount = pointsSaid(text, has, rules.max);
  if (!amount && !has) no(p, `todavía no tienes ${points.getPoints().name}.`);
  else if (!amount) no(p, `se juega así: ${how}`);
  else if (amount < rules.min) no(p, `el mínimo es ${fmt(rules.min)} ${unit()}.`);
  else if (amount > rules.max) no(p, `el máximo es ${fmt(rules.max)} ${unit()}.`);
  else if (amount > has) no(p, `no te alcanza: tienes ${fmt(has)} ${unit()}.`);
  else return amount;
  return 0;
}

// ------------------------------------------------------------ the bet

function bet(p, rules, rest) {
  const amount = stakeOf(p, rules, rest[0], `${rules.word} ${rules.min}`);
  if (!amount) return;
  const left = waitLeft('bet', p.uid, rules.waitSec);
  if (left) { no(p, `puedes volver a apostar en ${left} s.`); return; }
  justPlayed('bet', p.uid);
  const won = roll(rules.chance) ? winOf(amount, rules.pays) - amount : 0;
  const after = points.add(p.uid, won || -amount, `🎲 ${rules.word}`, { name: p.name });
  say(p.room, (n) => `${n(p.name)} ${won ? `ganó ${fmt(won)} 🎉` : `perdió ${fmt(amount)} 💸`} y tiene ${fmt(after)} ${unit()}`);
  if (won) tell('points_game_won', { platform: p.platform, user: p.name, avatar: p.avatar, data: { game: 'bet', amount: won, bet: amount, balance: after, count: 1, userId: p.userId } });
}

// ------------------------------------------------------------ the duel

/**
 * Who is meant by a name, when more than one person goes by it: whoever talked
 * last in this chat, then in any, then has an account on this platform.
 */
function whoIs(name, platform) {
  const plain = (x) => String(x || '').replace(/^@/, '').trim().toLowerCase();
  const same = Object.values(leveling.getUsers()).filter((u) => plain(u.username) === plain(name));
  if (same.length < 2) return same[0] || null;
  const rank = (u) => {
    const seen = lastIn.get(u.id);
    const here = seen?.room.platform === platform;
    return [here ? seen.at : 0, seen?.at || 0, leveling.accountsOf(u.id).some((k) => k.startsWith(`${platform}:`)) ? 1 : 0, u.xp || 0];
  };
  return same.map((u) => [u, rank(u)]).sort(([, a], [, b]) => { const i = a.findIndex((x, n) => x !== b[n]); return i < 0 ? 0 : b[i] - a[i]; })[0][0];
}

const amounts = (word) => /^(\d[\d.,]*|todo|all|mitad|half)$/i.test(word || '');

function duel(p, rules, rest) {
  const how = `${rules.word} @nombre ${rules.min}`;
  // "@name 50", or "50 @name".
  const [who, said] = amounts(rest.at(-1)) ? [rest.slice(0, -1), rest.at(-1)] : amounts(rest[0]) ? [rest.slice(1), rest[0]] : [rest, ''];
  const named = who.join(' ').replace(/^@/, '').trim();
  if (!named || !said) { no(p, `se juega así: ${how}`); return; }
  const other = whoIs(named, p.platform);
  if (!other) { no(p, 'no encuentro a esa persona en el chat.'); return; }
  if (other.id === p.uid) { no(p, 'contra ti no se puede.'); return; }
  if (other.own) { no(p, (n) => `${n(other.username)} no juega.`); return; }
  const amount = stakeOf(p, rules, said, how);
  if (!amount) return;
  const left = waitLeft('duel', p.uid, rules.waitSec);
  if (left) { no(p, `puedes volver a retar en ${left} s.`); return; }
  for (const [uid, d] of duels) if (d.until <= clock()) duels.delete(uid);
  if (duels.has(other.id)) { no(p, (n) => `${n(other.username)} ya tiene un reto pendiente.`); return; }
  if ([...duels.values()].some((d) => d.from === p.uid)) { no(p, 'ya tienes un reto esperando respuesta.'); return; }
  if (points.balanceOf(other.id) < amount) { no(p, (n) => `a ${n(other.username)} no le alcanza para ese duelo.`); return; }
  justPlayed('duel', p.uid);
  const seen = lastIn.get(other.id);
  const where = [p.room, seen && clock() - seen.at < AROUND_MS && playsIn(seen.room) ? seen.room : null];
  duels.set(other.id, { by: { platform: p.platform, userId: p.userId }, from: p.uid, to: other.id, amount, rooms: where, until: clock() + rules.answerSec * 1000 });
  say(where, (n) => `⚔️ @${n(other.username)}, ${n(p.name)} te reta por ${fmt(amount)} ${unit()}: ${rules.accept} o ${rules.decline} (${rules.answerSec} s)`);
}

/** Whether there was a duel waiting for this person's answer. */
function answerDuel(p, accepted) {
  const d = duels.get(p.uid);
  duels.delete(p.uid);
  if (!d || d.until <= clock()) return;
  const where = [...d.rooms, p.room];
  const them = nameOf(d.from);
  if (!accepted) { say(where, (n) => `${n(p.name)} no aceptó el duelo de ${n(them)}.`); return; }
  const short = [d.from, d.to].find((uid) => points.balanceOf(uid) < d.amount);
  if (short) { say(where, (n) => `Sin duelo: a ${n(nameOf(short))} ya no le alcanza.`); return; }
  const [winner, loser] = roll(50) ? [d.from, d.to] : [d.to, d.from];
  const [won, lost] = [nameOf(winner), nameOf(loser)];
  points.add(loser, -d.amount, `⚔️ ${won}`, { name: lost });
  const after = points.add(winner, d.amount, `⚔️ ${lost}`, { name: won });
  say(where, (n) => `⚔️ ${n(won)} le ganó ${fmt(d.amount)} ${unit()} a ${n(lost)} y tiene ${fmt(after)}`);
  const account = winner === d.from ? d.by : p;
  tell('points_game_won', { platform: account.platform, user: won, avatar: leveling.getUsers()[winner]?.avatar, data: { game: 'duel', amount: d.amount, bet: d.amount, balance: after, loser: lost, count: 1, userId: account.userId } });
}

// ------------------------------------------------------------ the heist

const openHeist = () => heist?.get().open || null;

function joinHeist(p, rules, rest) {
  let h = openHeist();
  if (h?.in[p.uid]) { no(p, 'ya estás en el atraco.'); return; }
  const left = h ? 0 : Math.max(waitLeft('heist', p.uid, rules.waitSec), Math.ceil((rules.waitSec * 1000 - (clock() - heistEndedAt)) / 1000));
  if (left > 0) { no(p, `el próximo atraco puede ser en ${left} s.`); return; }
  const amount = stakeOf(p, rules, rest[0], `${rules.word} ${rules.min}`);
  if (!amount) return;
  const first = !h;
  if (first) justPlayed('heist', p.uid);
  // The rules it opened with are the ones it ends with.
  h = h || { until: clock() + rules.joinSec * 1000, rules, rooms: [], in: {} };
  points.add(p.uid, -amount, `🚨 ${rules.word}`, { now: true, name: p.name });
  heist.set({ open: { ...h, rooms: h.rooms.some((r) => r.key === p.room.key) ? h.rooms : [...h.rooms, p.room], in: { ...h.in, [p.uid]: { name: p.name, amount } } } });
  if (!first) {
    const all = Object.keys(openHeist().in).length;
    say(p.room, (n) => `${n(p.name)} entra al atraco con ${fmt(amount)} (${all} en total)`);
    return;
  }
  heistTimer = setTimeout(endHeist, rules.joinSec * 1000);
  heistTimer.unref?.();
  // Told in every chat it can be joined from, not only where it began.
  const everywhere = [p.room, { platform: 'twitch' }, { platform: 'youtube' }].map((r) => (r.key ? r : roomOf(r))).filter(playsIn);
  say(everywhere, (n) => `🚨 ¡${n(p.name)} prepara un atraco con ${fmt(amount)} ${unit()}! Entra con ${rules.word} <cantidad>: empieza en ${rules.joinSec} s`);
  tell('heist_started', { platform: p.platform, user: p.name, avatar: p.avatar, data: { amount, word: rules.word, seconds: rules.joinSec, userId: p.userId } });
}

/** "Escaparon: Ana +70, Beto +35", in as many lines as it takes to fit. */
function listed(title, names, fits) {
  const shown = names.length > NAMED ? [...names.slice(0, NAMED), `y ${names.length - NAMED} más`] : names;
  const lines = [];
  for (const name of shown) {
    const last = lines.at(-1);
    if (last && last.length + 2 + name.length <= fits) lines[lines.length - 1] = `${last}, ${name}`;
    else lines.push(last ? name : `${title}: ${name}`);
  }
  return lines;
}

function endHeist() {
  clearTimeout(heistTimer);
  heistTimer = null;
  const h = openHeist();
  if (!h) return;
  heist.set({ open: null });
  heistEndedAt = clock();
  const crew = Object.entries(h.in).map(([uid, x]) => ({ uid, ...x }));
  if (!crew.length) return;
  if (crew.length < h.rules.people) {
    giveBack(crew);
    // Nobody else waits for a heist that never was; whoever began it does, so one person cannot keep calling it off.
    heistEndedAt = 0;
    say(h.rooms, () => `El atraco se canceló: hacían falta ${h.rules.people} personas. Cada quien recuperó lo suyo.`);
    return;
  }
  const chance = heistChance(h.rules, crew.length);
  const won = [];
  const lost = [];
  for (const x of crew) {
    if (!roll(chance)) { lost.push(x); continue; }
    const all = winOf(x.amount, h.rules.pays);
    points.add(x.uid, all, `🚨 ${h.rules.word}`, { now: true, name: x.name });
    won.push({ ...x, win: all - x.amount });
  }
  won.sort((a, b) => b.win - a.win);
  say(h.rooms, (n, fits) => [
    won.length ? (lost.length ? '🚨 El atraco salió a medias' : '🚨 ¡El atraco salió perfecto!') : '🚔 El atraco salió mal: nadie escapó',
    ...listed('Escaparon', won.map((x) => `${n(x.name)} +${fmt(x.win)}`), fits),
    ...listed('Cayeron', lost.map((x) => n(x.name)), fits),
  ]);
  if (won.length) {
    tell('points_game_won', {
      platform: h.rooms[0].platform,
      user: won.slice(0, 8).map((x) => x.name).join(', ') + (won.length > 8 ? ` y ${won.length - 8} más` : ''),
      data: { game: 'heist', amount: won.reduce((sum, x) => sum + x.win, 0), bet: crew.reduce((sum, x) => sum + x.amount, 0), count: won.length, loser: lost.map((x) => x.name).slice(0, 8).join(', ') },
    });
  }
}

const giveBack = (crew) => { for (const x of crew) points.add(x.uid, x.amount, '↩ 🚨', { now: true, name: x.name }); };

// ------------------------------------------------------------ chat

/** Whether a chat plays: YouTube only when the streamer lets it. */
const playsIn = (room) => Boolean(room) && (room.platform !== 'youtube' || points.getPoints().games.youtube);

/** Which game, and which of its words, somebody typed. */
export function gameSaid(cfg, word) {
  const w = String(word || '').toLowerCase();
  if (!w || Object.values(cfg.words).some((x) => x.toLowerCase() === w)) return null;
  const { bet: b, duel: d, heist: h } = cfg.games;
  if (b.enabled && w === b.word) return 'bet';
  if (d.enabled && w === d.word) return 'duel';
  if (d.enabled && w === d.accept) return 'accept';
  if (d.enabled && w === d.decline) return 'decline';
  return h.enabled && w === h.word ? 'heist' : null;
}

function onChat(chat) {
  if (!chat?.userId || chat.isBot) return;
  const cfg = points.getPoints();
  if (!cfg.enabled) return;
  const room = roomOf(chat);
  if (!playsIn(room)) return;
  const uid = leveling.personFor(chat.platform, chat.userId, chat.user, chat.avatar);
  if (lastIn.size > 5000) lastIn.clear();
  lastIn.set(uid, { room, at: clock() });
  const said = String(chat.msg ?? '').trim();
  const [first, ...rest] = said.split(/\s+/);
  const what = gameSaid(cfg, first);
  if (!what || full(room)) return;
  // Only somebody who was challenged has anything to accept: the word is the chat's otherwise.
  if ((what === 'accept' || what === 'decline') && !duels.has(uid)) return;
  // A command of the streamer's own on the same word answers instead.
  if (commands.ownCommandAnswers(collection('commands', []).get(), collection('actions', []).get(), said, chat.platform)) return;
  const p = { uid, name: String(chat.user || ''), avatar: chat.avatar, platform: chat.platform, userId: String(chat.userId), room };
  if (chat.isBroadcaster || isOwn(uid)) { no(p, 'los juegos son para el chat: quien lleva el canal no juega.'); return; }
  // One already going on is seen through, whatever the stream does.
  const going = what === 'accept' || what === 'decline' || (what === 'heist' && openHeist());
  if (cfg.games.liveOnly && !going && !sessions.current()) { no(p, 'los juegos solo van en directo.'); return; }
  if (what === 'accept' || what === 'decline') answerDuel(p, what === 'accept');
  else ({ bet, duel, heist: joinHeist })[what](p, cfg.games[what], rest);
}

export function initPointsGames() {
  heist = collection('points_heist', { open: null });
  const cut = openHeist();
  if (cut) {
    // Cut short by a restart: everybody has theirs again.
    heist.set({ open: null });
    giveBack(Object.entries(cut.in || {}).map(([uid, x]) => ({ uid, ...x })));
    log.info('a heist was cut short by a restart: every point was given back');
  }
  bus.on(EVENTS.CHAT, onChat);
  bus.on('discord:message_elsewhere', onChat);
  bus.on('people:merged', ({ into, from }) => {
    const h = openHeist();
    if (h?.in[from]) {
      const { [from]: moved, ...rest } = h.in;
      heist.set({ open: { ...h, in: { ...rest, [into]: { name: rest[into]?.name || moved.name, amount: moved.amount + (rest[into]?.amount || 0) } } } });
    }
    for (const [uid, d] of [...duels]) {
      if (d.from !== from && d.to !== from) continue;
      duels.delete(uid);
      const next = { ...d, from: d.from === from ? into : d.from, to: d.to === from ? into : d.to };
      // One person now: nobody left to duel.
      if (next.from !== next.to) duels.set(next.to, next);
    }
  });
}

export const _test = {
  listed,
  send, onChat, endHeist, openHeist, duels, rooms,
  use: (d = {}) => { if (d.roll) roll = d.roll; if (d.clock) clock = d.clock; },
  flush: () => { for (const r of rooms.values()) { clearTimeout(r.timer); while (r.lines.length) flush(r); clearTimeout(r.timer); r.timer = null; } },
  forget: () => { played.clear(); wrong.clear(); lastIn.clear(); duels.clear(); for (const r of rooms.values()) clearTimeout(r.timer); rooms.clear(); clearTimeout(heistTimer); heistTimer = null; heistEndedAt = 0; },
};
