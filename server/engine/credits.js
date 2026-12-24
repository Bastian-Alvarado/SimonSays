/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The end credits (4.0.0): everybody who was part of the stream, by name —
 * who followed, subscribed, gave subs, cheered, sent Super Chats or TikTok
 * gifts, raided, moderated and talked. The credits layer rolls them
 * (web/components/CreditsLayer.tsx).
 *
 * Kept while a stream is on, from its start to its end (stream-sessions.js),
 * on disk so a restart does not lose it, and until the next one begins, so
 * the layer has something to show once the stream is over. Who talked is
 * already in the stream's own record; this adds what each person did.
 *
 * Names and counts, never an amount of money. Whoever is banned meanwhile is
 * left out, and back in if the ban is lifted; the channel's own accounts and
 * bots are not in it.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { CREDIT_PARTS } from '../../shared/credits.js';
import * as discord from '../platforms/discord.js';
import * as leveling from '../leveling/index.js';
import * as sessions from './stream-sessions.js';

/** As many names in one part as the layer could ever roll; the rest are counted. */
export const MOST_NAMES = 300;
const TELL_EVERY_MS = 15_000;
const SAVE_EVERY_MS = 60_000;
const PARTS = CREDIT_PARTS.map((p) => p.id);

let store = null;
let tellTimer = null;
let saveTimer = null;
let toldAt = 0;
let toldJson = '';

const empty = (id = '') => ({ id, parts: {}, out: {} });
const kept = () => store?.get() || empty();
const low = (name) => String(name || '').trim().toLowerCase();
const count = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

/**
 * Who an event names, and for what: [part, account, name, how many].
 * Nothing for one that is not somebody's part in the stream.
 */
export function creditOf(e) {
  const d = e?.data || {};
  const by = (part, n = 0, id = d.userId, said = e.user) => {
    // Twitch's stand-in for a gift nobody signed.
    const name = low(said) === 'ananonymousgifter' ? 'Anónimo' : said;
    return [part, `${e.platform}:${id || low(name)}`, name, count(n)];
  };
  switch (e?.type) {
    case 'twitch_follow': case 'tiktok_follow': return [by('follows')];
    case 'twitch_sub':
      // One given on its own: whoever gave it too. One of a bundle: the bundle's own event says who.
      return [by('subs'), ...(d.giftedBy && !d.fromBulk ? [by('gifts', 1, d.giftedById, d.giftedBy)] : [])];
    case 'tiktok_sub': return [by('subs')];
    case 'youtube_sub': return [by('subs')];
    case 'twitch_sub_gift_bulk': case 'youtube_sub_gift_bulk': return [by('gifts', count(d.count) || 1)];
    case 'twitch_cheer': return [by('cheers', d.bits ?? d.amount)];
    case 'youtube_cheer': return [by('superchats')];
    // No name given, or a test: nobody to thank by it.
    case 'tip_cheer': return d.test || e.user === 'Alguien' ? [] : [by('tips')];
    case 'tiktok_gift': return [by('tiktok', count(d.count) || 1)];
    case 'twitch_raid': return [by('raids', d.viewers ?? d.amount)];
    default: return [];
  }
}

function note(part, key, name, n) {
  const who = String(name || '').trim().slice(0, 60);
  if (!who) return;
  store.updateQuietly((v) => {
    const was = v.parts[part]?.[key];
    // A raid's viewers are how many came, not something to add up; the most, if they raided twice.
    const total = part === 'raids' ? Math.max(was?.n || 0, n) : (was?.n || 0) + n;
    return { ...v, parts: { ...v.parts, [part]: { ...(v.parts[part] || {}), [key]: { name: who, n: total } } } };
  });
  tell();
}

function onEvent(e) {
  if (!sessions.current()) return;
  for (const [part, key, name, n] of creditOf(e)) note(part, key, name, n);
}

function onChat(chat) {
  if (!sessions.current() || !chat?.userId || chat.isBot || chat.isBroadcaster) return;
  const key = `${chat.platform}:${chat.userId}`;
  if (chat.isMod && !kept().parts.mods?.[key]) note('mods', key, chat.user, 0);
  tell();
}

/** An account banned while the stream is on is out of its credits, and what it is linked to with it. */
const setOut = (key, out, name = '') => {
  store.updateQuietly((v) => {
    const next = { ...v.out };
    // By name as well: what chat says of a raid may come with no account.
    if (out) next[key] = low(name) || low(v.parts.follows?.[key]?.name); else delete next[key];
    return { ...v, out: next };
  });
  tell();
};

/** The credits as the layer takes them: { n, title, parts: [{ part, names: [{ name, n? }], more }] }. */
export function rolled() {
  const s = sessions.latest();
  const state = kept();
  if (!s) return null;
  const accounts = leveling.getAccounts();
  const users = leveling.getUsers();
  const own = leveling.ownUids();
  const outPeople = new Set(Object.keys(state.out || {}).map((k) => accounts[k]).filter(Boolean));
  const outNames = new Set(Object.entries(state.out || {}).filter(([, name]) => name).map(([k, name]) => `${k.split(':')[0]}:${name}`));
  // Somebody told of only by name, found again as the person who goes by it on that platform.
  const byName = new Map(Object.entries(accounts).map(([k, uid]) => [`${k.split(':')[0]}:${low(users[uid]?.username)}`, uid]));
  const personOf = (key, name) => accounts[key] || byName.get(`${key.split(':')[0]}:${low(name)}`) || `${key.split(':')[0]}:${low(name)}`;
  const gone = (key, name) => Object.hasOwn(state.out || {}, key) || outNames.has(`${key.split(':')[0]}:${low(name)}`) || outPeople.has(personOf(key, name)) || own.has(personOf(key, name));
  // The parts are of the stream they were kept in: never those of one before it.
  const parts = state.id === s.id ? state.parts : {};
  const lists = Object.fromEntries(PARTS.filter((p) => p !== 'chat').map((part) => {
    // One person on two platforms, or with two accounts, is one name.
    const people = new Map();
    for (const [key, x] of Object.entries(parts[part] || {})) {
      if (gone(key, x.name)) continue;
      const who = personOf(key, x.name);
      const was = people.get(who);
      people.set(who, { name: was?.name || x.name, n: (was?.n || 0) + x.n });
    }
    return [part, [...people.values()].sort((a, b) => b.n - a.n)];
  }));
  lists.chat = Object.entries(s.attendees || {})
    .filter(([uid]) => users[uid]?.username && !outPeople.has(uid) && !own.has(uid))
    .sort((a, b) => b[1].m - a[1].m)
    .map(([uid]) => ({ name: users[uid].username, n: 0 }));
  return {
    n: s.n,
    title: s.title || '',
    parts: PARTS.filter((p) => lists[p].length).map((part) => ({
      part,
      names: lists[part].slice(0, MOST_NAMES).map((x) => (x.n ? { name: x.name, n: x.n } : { name: x.name })),
      more: Math.max(0, lists[part].length - MOST_NAMES),
    })),
  };
}

function tellNow() {
  clearTimeout(tellTimer);
  tellTimer = null;
  toldAt = Date.now();
  const value = rolled();
  const json = JSON.stringify(value);
  if (json === toldJson) return;
  toldJson = json;
  bus.emit(EVENTS.CONFIG, { key: 'streamCredits', value });
}
/** The pages hear of it a few times a minute at most, however busy the chat. */
function tell() {
  if (tellTimer) return;
  tellTimer = setTimeout(tellNow, Math.max(500, TELL_EVERY_MS - (Date.now() - toldAt)));
  tellTimer.unref?.();
}

export const snapshot = () => ({ streamCredits: rolled() });

export function initCredits() {
  store = collection('stream_credits', empty());
  bus.on('stream:started', (s) => { store.set(empty(s.id)); tellNow(); });
  // The end of the stream is when they are wanted: nothing waits.
  bus.on('stream:ended', tellNow);
  bus.on(EVENTS.EVENT, onEvent);
  bus.on(EVENTS.CHAT, onChat);
  bus.on('viewer:ban', ({ platform, id, name }) => setOut(`${platform}:${id}`, true, name));
  bus.on('viewer:unban', ({ platform, id }) => setOut(`${platform}:${id}`, false));
  const ours = (d) => { const guild = discord.getSettings?.().guildId; return Boolean(d?.user?.id) && (!guild || !d.guild_id || d.guild_id === guild); };
  bus.on('discord:member_ban', (d) => { if (ours(d)) setOut(`discord:${d.user.id}`, true); });
  bus.on('discord:member_unban', (d) => { if (ours(d)) setOut(`discord:${d.user.id}`, false); });
  // A stream already on when this first ran, or carried on after a restart.
  const now = sessions.current();
  if (now && kept().id !== now.id) store.set(empty(now.id));
  clearInterval(saveTimer);
  saveTimer = setInterval(() => store.flush(), SAVE_EVERY_MS);
  saveTimer.unref?.();
}

export const _test = { tellNow, onChat, onEvent };
