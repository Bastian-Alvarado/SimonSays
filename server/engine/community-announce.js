/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * New achievements, told while the stream is on: a line in the chat of
 * whoever earned one, and a stream event (badge_earned) an alert or an action
 * can answer.
 *
 * Looked for when somebody writes in chat, so it is told while they are there
 * to see it: one earned with the stream off waits for their next line on
 * stream. What somebody had before this was switched on is never news.
 *
 * Kept from being too much: at most PER_FLUSH people a minute, together in
 * one line, and only every YOUTUBE_EVERY_MS on YouTube, where each line
 * comes out of the day's allowance.
 *
 * Not everybody and not everything. Whoever asked to be left out of the
 * leaderboard is not named, nor is anybody turned away from the page, nor the
 * channel's own accounts. Giveaway wins and shop purchases are told by their
 * own events already, and which accounts somebody linked is nobody else's.
 */
import { collection } from '../core/store.js';
import { bus, EVENTS, normaliseEvent } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import * as leveling from '../leveling/index.js';
import * as discord from '../platforms/discord.js';
import * as twitch from '../platforms/twitch.js';
import * as youtube from '../platforms/youtube.js';
import * as sessions from './stream-sessions.js';
import * as board from './community-board.js';
import * as signin from './community-signin.js';
import { badgesFor } from './community-badges.js';

const log = createLogger('badges');

export const FLUSH_EVERY_MS = 60_000;
export const PER_FLUSH = 3;
export const YOUTUBE_EVERY_MS = 5 * 60_000;
/** One person's badges are not worked out again for every line they write. */
const LOOK_EVERY_MS = 20_000;
const TICK_MS = 5000;
/** People waiting for YouTube's turn. */
const MAX_WAITING = 30;
const STREAM_CHATS = new Set(['twitch', 'youtube', 'tiktok', 'kick', 'discord']);

const fmt = (n) => Number(n || 0).toLocaleString('es-MX');
/** What is told, the ones that say most first, in the words chat gets. */
const TOLD = {
  requests: (n) => (n === 1 ? 'su primera petición jugada' : `${fmt(n)} peticiones jugadas`),
  years: (n) => (n === 1 ? '1 año en la comunidad' : `${fmt(n)} años en la comunidad`),
  streak: (n) => `${fmt(n)} directos seguidos`,
  streams: (n) => `${fmt(n)} directos`,
  level: (n) => `nivel ${fmt(n)}`,
  messages: (n) => `${fmt(n)} mensajes`,
};

/** { seeded, known: uid → { what: the step told or had already }, or null for "whatever they have now" } */
let store = null;
let on = () => ({ badges: false, chat: false });
let say = null;
let clock = Date.now;
let timer = null;
let lastFlush = 0;
let lastYoutube = 0;
let listening = false;
/** Who has something new to tell: uid → where they were seen. */
const waiting = new Map();
/** Lines YouTube has not had its turn for yet. */
let forYoutube = [];
const looked = new Map();

/** `all` counts what is switched off too, for remembering: levels back on are not everybody's news. */
const stepsOf = (uid, accounts, all = false) => Object.fromEntries(badgesFor(uid, accounts, clock(), all).filter((b) => b.got && TOLD[b.what]).map((b) => [b.what, b.got]));
/** The highest step of each: one that went down, or was off for a while, is not told twice. */
const remember = (uid, steps) => store.update((v) => {
  const had = v.known[uid] || {};
  return { ...v, known: { ...v.known, [uid]: Object.fromEntries([...new Set([...Object.keys(had), ...Object.keys(steps)])].map((k) => [k, Math.max(had[k] || 0, steps[k] || 0)])) } };
});

/** What somebody has that has not been told: [what, step], what says most first. */
function news(uid) {
  const had = store.get().known[uid];
  const accounts = leveling.accountsOf(uid);
  const has = stepsOf(uid, accounts);
  const all = stepsOf(uid, accounts, true);
  // Two people just became one: what adds up to is not something they did now.
  if (had === null) { remember(uid, all); return { all, fresh: [] }; }
  return { all, fresh: Object.keys(TOLD).filter((what) => (has[what] || 0) > (had?.[what] || 0)).map((what) => [what, has[what]]) };
}

/** Switched on: what everybody has today is not news. Switched off: forgotten, so that months later is not a flood. */
export function follow() {
  if (!store) return;
  const { seeded } = store.get();
  if (!on().badges) {
    waiting.clear();
    forYoutube = [];
    if (seeded) store.set({ seeded: false, known: {} });
    return;
  }
  if (seeded) return;
  const accounts = new Map();
  for (const [key, uid] of Object.entries(leveling.getAccounts())) accounts.set(uid, [...(accounts.get(uid) || []), key]);
  const known = {};
  for (const [uid, keys] of accounts) { const steps = stepsOf(uid, keys, true); if (Object.keys(steps).length) known[uid] = steps; }
  store.set({ seeded: true, known });
  log.info(`${Object.keys(known).length} people have achievements already; new ones are told from now on`);
}

/** Whether somebody may be named: not the channel's own, not turned away, not hidden by their own choice. */
function mayName(chat, uid) {
  // Turned away on one of their accounts is turned away on all of them.
  const accounts = leveling.accountsOf(uid).map((k) => { const [platform, ...id] = k.split(':'); return { platform, id: id.join(':') }; });
  return !leveling.ownUids().has(uid) && !board.isHidden({ platform: chat.platform, id: String(chat.userId) }) && !accounts.some(signin.isBlocked);
}

function onChat(chat) {
  if (!chat?.userId || chat.isBot || chat.isBroadcaster || !STREAM_CHATS.has(chat.platform) || !on().badges || !sessions.current()) return;
  // Started over (a backup was put back): from what everybody has now.
  if (!store.get().seeded) follow();
  const uid = leveling.getAccounts()[`${chat.platform}:${chat.userId}`];
  const now = clock();
  if (!uid || now - (looked.get(uid) || 0) < LOOK_EVERY_MS) return;
  looked.set(uid, now);
  if (looked.size > 5000) looked.clear();
  if (!news(uid).fresh.length) return;
  waiting.set(uid, { platform: chat.platform, userId: String(chat.userId), name: String(chat.user || '').trim().slice(0, 40), avatar: chat.avatar, channelId: chat.raw?.channelId });
  tick();
}

/** "¡Ana consiguió un logro: 10 directos seguidos!", or several people in one line. */
export function lineFor(list) {
  const what = (p) => p.fresh.slice(0, 2).map(([k, n]) => TOLD[k](n)).join(' y ');
  if (list.length === 1) return `🏅 ¡${list[0].name} consiguió un logro: ${what(list[0])}!`;
  return `🏅 Logros nuevos: ${list.map((p) => `${p.name} (${what(p)})`).join(', ')}`;
}

function post(platform, list) {
  if (!list.length || !say[platform]) return;
  Promise.resolve().then(() => say[platform](lineFor(list), list[0])).catch((err) => log.warn(`could not tell ${platform}: ${err.message}`));
}

/** Whoever is waiting, a few at a time. */
function tick() {
  const now = clock();
  if (!on().badges || !sessions.current()) { waiting.clear(); forYoutube = []; return; }
  if (waiting.size && now - lastFlush >= FLUSH_EVERY_MS) {
    lastFlush = now;
    const told = [];
    for (const [uid, p] of waiting) {
      if (told.length >= PER_FLUSH) break;
      waiting.delete(uid);
      // Looked at again: joined, hidden or turned away while waiting.
      const { all, fresh } = leveling.getUsers()[uid] ? news(uid) : { fresh: [] };
      if (!fresh.length) continue;
      remember(uid, all);
      if (mayName(p, uid)) told.push({ ...p, fresh });
    }
    for (const p of told) {
      const [what, step] = p.fresh[0];
      bus.emit(EVENTS.EVENT, normaliseEvent({
        type: 'badge_earned', platform: p.platform, user: p.name, avatar: p.avatar,
        data: { badge: TOLD[what](step), kind: what, step, userId: p.userId },
      }));
    }
    if (on().chat) {
      post('twitch', told.filter((p) => p.platform === 'twitch'));
      // One line for each Discord channel the stream reads.
      const inDiscord = told.filter((p) => p.platform === 'discord' && p.channelId);
      for (const id of new Set(inDiscord.map((p) => p.channelId))) post('discord', inDiscord.filter((p) => p.channelId === id));
      forYoutube = [...forYoutube, ...told.filter((p) => p.platform === 'youtube')].slice(-MAX_WAITING);
    }
  }
  if (forYoutube.length && now - lastYoutube >= YOUTUBE_EVERY_MS) {
    lastYoutube = now;
    // As many as a line there holds; the rest wait for the next.
    let fit = 1;
    while (fit < forYoutube.length && Array.from(lineFor(forYoutube.slice(0, fit + 1))).length <= youtube.YOUTUBE_CHAT_MAX) fit += 1;
    const list = forYoutube.splice(0, fit);
    if (on().chat) post('youtube', list);
  }
}

/** deps: `on()` → { badges, chat }; the rest for tests. */
export function initCommunityAnnounce(deps = {}) {
  store = collection('community_badges', { seeded: false, known: {} });
  if (deps.on) on = deps.on;
  say = deps.say || {
    twitch: (text) => twitch.say(text, { useBot: true }),
    youtube: (text) => youtube.say(text, { cut: true }),
    discord: (text, p) => discord.sendMessage(p.channelId, discord.sanitise(text, 1000), null, null, null, { allowed_mentions: { parse: [] } }),
  };
  clock = deps.now || Date.now;
  lastFlush = 0;
  lastYoutube = 0;
  waiting.clear();
  looked.clear();
  forYoutube = [];
  if (!listening) {
    listening = true;
    bus.on(EVENTS.CHAT, onChat);
    bus.on('people:merged', ({ into, from }) => store.update((v) => {
      const known = { ...v.known, ...(v.seeded ? { [into]: null } : {}) };
      delete known[from];
      return { ...v, known };
    }));
    bus.on('people:forgotten', ({ uids }) => store.update((v) => {
      const known = { ...v.known };
      for (const uid of uids || []) delete known[uid];
      return { ...v, known };
    }));
  }
  clearInterval(timer);
  timer = setInterval(tick, TICK_MS);
  timer.unref?.();
  follow();
}

export const _test = { tick };
