/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Who a viewer is, on the community page (4.0.0).
 *
 * Three ways of saying it, and none with a password of ours:
 *
 *   - Twitch, and Discord: the viewer signs in there, and what comes back is
 *     checked with Twitch or Discord here. Nothing is asked for but who they
 *     are, and what they gave is forgotten once it has answered that.
 *   - A code typed in the live chat, for YouTube and TikTok: the page shows
 *     one, and whoever types it is who the page is for. Their platform
 *     already says who wrote each line. With no stream on, YouTube's works as
 *     a comment on the latest video too (community-comments.js).
 *
 * The page's program (server/community/door.mjs) only carries these: it is
 * told yes or no. A sign-in is kept as a fingerprint of its key, so the file
 * they are in opens nothing for whoever reads it.
 *
 * Signed in, they can show that another account is theirs too, the same ways,
 * and the two become one person (linking). That cannot be undone from the
 * page, so it is always asked about first, and it has a command of its own: a
 * code for signing in never links, nor the other way round. Somebody who came
 * in by a code types one more from that account before it is joined to
 * another: a sign-in code got out of somebody else opens their page for a
 * week, and can never make their account part of another for good.
 *
 * A code can be misused one way: somebody talks a viewer into typing theirs.
 * So it is answered in chat where it can be, saying what it did, and
 * "!signout" in chat ends every sign-in of whoever writes it.
 */
import crypto from 'node:crypto';
import { collection } from '../core/store.js';
import { createLogger } from '../core/logger.js';
import { bus, EVENTS } from '../core/bus.js';
import * as twitch from '../platforms/twitch.js';
import * as discord from '../platforms/discord.js';
import * as leveling from '../leveling/index.js';
import * as comments from './community-comments.js';

const log = createLogger('community');
const DAY = 86_400_000;
/** A code says less than a sign-in at Twitch or Discord does, so it lasts less. */
const DAYS = { twitch: 30, discord: 30, code: 7 };
const MAX_SESSIONS = 5000;
const MAX_PER_PERSON = 10;

export const CODE_MINUTES = 10;
const MAX_CODES = 20_000;
/** No 0/O, 1/I/L: it is read off one screen and typed on another. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const TYPED = /^!(?:signin|entrar)\s+([a-z0-9]{3})[\s-]?([a-z0-9]{3})$/i;
const TYPED_LINK = /^!(?:link|vincular)\s+([a-z0-9]{3})[\s-]?([a-z0-9]{3})$/i;
const OUT = /^!(?:signout|cerrarsesion|cerrarsesión)$/i;
const PLATFORMS = new Set(['twitch', 'youtube', 'tiktok', 'discord']);

let sessions = null;
/** "platform:id" → { platform, id, name, at, from }: viewers the streamer or a moderator turned away from the page; from is 'ban' for one a ban in chat did (community-bans.js). */
let blocked = null;
/** Whether a way to sign in is on: turned off, nobody who came in by it is in any more. */
let wayOn = () => true;
let fetchImpl = (...a) => fetch(...a);
/** fingerprint of the ticket → { code, until, who, link, video }: link is who is adding an account, or null for a sign-in; code is null when Twitch or Discord already said who; `again` when it is `link`'s own account that has to type it, and `agreed` once it has; video is the one whose comments are looked through for it, when asked to */
const codes = new Map();

const newKey = () => crypto.randomBytes(32).toString('base64url');
const isKey = (v) => typeof v === 'string' && /^[\w-]{43}$/.test(v);
const printOf = (key) => crypto.createHash('sha256').update(key).digest('base64url');
/** Without what turns the writing around it back to front. */
const nameOf = (v) => String(v || '').replace(/[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, '').trim().slice(0, 60);
const sameOne = (a, b) => a.platform === b.platform && a.id === b.id;

// ------------------------------------------------------------ sign-ins

/** What the page is told of somebody: what they know already. */
const shown = (s) => ({ platform: s.platform, name: s.name });

/** Every account of whoever this is, as "platform:id": one, for somebody with nothing linked. */
function accountsOf(who) {
  const key = `${who.platform}:${who.id}`;
  const uid = leveling.getAccounts()?.[key];
  return uid ? [...new Set([key, ...leveling.accountsOf(uid)])] : [key];
}

/** Turned away on one account is turned away on every one linked to it. */
export const isBlocked = (who) => Boolean(who && blocked && accountsOf(who).some((k) => blocked.get()[k]));

function startSession(who, way, now = Date.now()) {
  if (isBlocked(who)) return { error: 'not_accepted' };
  const session = newKey();
  sessions.update((all) => {
    const live = Object.entries(all).filter(([, s]) => s?.until > now).sort((a, b) => b[1].at - a[1].at);
    let theirs = 0;
    // The newest of theirs, and the newest of everybody's: an old one makes room.
    const kept = live.filter(([, s]) => !sameOne(s, who) || (theirs += 1) < MAX_PER_PERSON).slice(0, MAX_SESSIONS - 1);
    return { ...Object.fromEntries(kept), [printOf(session)]: { ...who, way, at: now, until: now + DAYS[way] * DAY } };
  });
  return { session, seconds: DAYS[way] * 86_400, me: shown(who) };
}

/** Who a key belongs to, or null: { platform, id, name, way }. */
export function whoIs(session, now = Date.now()) {
  if (!isKey(session)) return null;
  const s = sessions?.get()[printOf(session)];
  return s && s.until > now && wayOn(s.way) && !isBlocked(s) ? s : null;
}

export function me(session) {
  const s = whoIs(session);
  return { me: s ? shown(s) : null };
}

/** What the page keeps of one viewer: their sign-ins — how, and since when. Nothing else is kept by the page. */
export function keptOf(who, now = Date.now()) {
  const theirs = new Set(accountsOf(who));
  return Object.values(sessions?.get() || {}).filter((s) => s?.until > now && theirs.has(`${s.platform}:${s.id}`))
    .sort((a, b) => a.at - b.at).map((s) => ({ way: s.way, at: s.at, until: s.until }));
}

export function signOut(session) {
  if (whoIs(session)) sessions.update((all) => { const { [printOf(session)]: _gone, ...rest } = all; return rest; });
  return { me: null };
}

/** Every sign-in of one person, by any account linked to this one, and any code they are halfway through. Answers how many sign-ins. */
export function signOutEverywhere(platform, id) {
  const theirs = new Set(accountsOf({ platform, id: String(id) }));
  const isTheirs = (a) => Boolean(a) && theirs.has(`${a.platform}:${a.id}`);
  for (const [k, c] of codes) if (isTheirs(c.who) || isTheirs(c.link)) codes.delete(k);
  const all = sessions.get();
  const kept = Object.entries(all).filter(([, s]) => !isTheirs(s));
  const ended = Object.keys(all).length - kept.length;
  if (ended) sessions.set(Object.fromEntries(kept));
  return ended;
}

// ------------------------------------------------------------ the dashboard's side

/** Everybody signed in now, one line each, newest first: for the streamer and moderators, who see these accounts in chat anyway. */
export function signedIn(now = Date.now()) {
  const people = new Map();
  for (const s of Object.values(sessions?.get() || {})) {
    // Whoever came in by a way since turned off is signed out, as whoIs has it.
    if (!s || s.until <= now || !wayOn(s.way)) continue;
    const key = `${s.platform}:${s.id}`;
    const p = people.get(key) || { platform: s.platform, id: s.id, name: s.name, ways: [], devices: 0, since: s.at, last: s.at };
    if (!p.ways.includes(s.way)) p.ways.push(s.way);
    p.devices += 1;
    p.since = Math.min(p.since, s.at);
    if (s.at >= p.last) { p.last = s.at; p.name = s.name; }
    people.set(key, p);
  }
  return [...people.values()].sort((a, b) => b.last - a.last).slice(0, 500);
}

export const blockedList = () => Object.values(blocked?.get() || {}).sort((a, b) => b.at - a.at);

/** Turned away: signed out everywhere, and no way back in until let back. For a ban, somebody already turned away by hand stays so. Answers whether anything changed. */
export function block(platform, id, name = '', now = Date.now(), from = '') {
  const key = `${platform}:${id}`;
  if (!PLATFORMS.has(platform) || !id || (from && blocked.get()[key])) return false;
  blocked.update((all) => ({ ...all, [key]: { platform, id: String(id), name: nameOf(name) || all[key]?.name || '', at: now, ...(from ? { from } : {}) } }));
  signOutEverywhere(platform, id);
  return true;
}

/** A ban that is over: only what the ban did is undone, and only on that account. */
export function liftBan(platform, id) {
  const key = `${platform}:${id}`;
  if (blocked?.get()[key]?.from !== 'ban') return false;
  blocked.update((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)));
  return true;
}

/** Let back in: whoever it is, by any of their accounts. */
export function unblock(platform, id) {
  if (!blocked.get()[`${platform}:${id}`]) return false;
  const theirs = new Set(accountsOf({ platform, id }));
  blocked.update((all) => Object.fromEntries(Object.entries(all).filter(([k]) => !theirs.has(k))));
  return true;
}

// ------------------------------------------------------------ Twitch and Discord

const within = () => ({ signal: AbortSignal.timeout(8000) });

async function fromTwitch(token) {
  const { clientId } = twitch.getCredentials();
  const res = await fetchImpl('https://id.twitch.tv/oauth2/validate', { headers: { Authorization: `OAuth ${token}` }, ...within() });
  if (!res.ok) return null;
  const v = await res.json();
  // Made for another app: somebody else's page could have kept it, and it would let them in here as whoever it was.
  if (!clientId || String(v.client_id) !== String(clientId) || !v.user_id) return null;
  // The name as they write it; their login will do when Twitch does not say.
  const user = await fetchImpl('https://api.twitch.tv/helix/users', { headers: { Authorization: `Bearer ${token}`, 'Client-Id': clientId }, ...within() })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return { platform: 'twitch', id: String(v.user_id), name: nameOf(user?.data?.[0]?.display_name) || nameOf(v.login) };
}

async function fromDiscord(code, address) {
  const user = await discord.identify(code, address, (url, init) => fetchImpl(url, { ...init, ...within() }));
  return user?.id ? { platform: 'discord', id: String(user.id), name: nameOf(user.global_name) || nameOf(user.username) } : null;
}

/** Who what Twitch or Discord sent back belongs to, or { error }. `address` is the page's own, for Discord to compare. */
async function proven(way, proof, address) {
  if (typeof proof !== 'string' || !/^[\w.-]{8,512}$/.test(proof)) return { error: 'not_accepted' };
  try {
    const who = way === 'twitch' ? await fromTwitch(proof) : way === 'discord' ? await fromDiscord(proof, address) : null;
    return who?.name ? { who } : { error: 'not_accepted' };
  } catch (err) {
    log.warn(`a viewer's ${way} sign-in could not be checked: ${err.message}`);
    return { error: 'try_again' };
  }
}

/** Signed in with what Twitch or Discord sent back, or { error }. */
export async function signIn(way, proof, address) {
  const { who, error } = await proven(way, proof, address);
  return who ? startSession(who, way) : { error };
}

// ------------------------------------------------------------ the code in chat

function prune(now = Date.now()) { for (const [k, c] of codes) if (c.until <= now) codes.delete(k); }

const spaced = (code) => (code ? `${code.slice(0, 3)}-${code.slice(3)}` : null);

/** Six letters nobody else is waiting on. */
function freshCode() {
  const taken = new Set([...codes.values()].map((c) => c.code));
  let code;
  do { code = Array.from({ length: 6 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(''); } while (taken.has(code));
  return code;
}

/** A new code, and the ticket only the browser that asked has: without it the code is worth nothing to anybody. */
export function newCode(old, link = null, now = Date.now()) {
  if (isKey(old)) codes.delete(printOf(old));
  prune(now);
  if (codes.size >= MAX_CODES) return { error: 'busy' };
  const code = freshCode();
  const ticket = newKey();
  codes.set(printOf(ticket), { code, until: now + CODE_MINUTES * 60_000, who: null, link });
  return { ticket, seconds: CODE_MINUTES * 60, code: spaced(code) };
}

function codeOf(ticket, now = Date.now()) {
  const c = isKey(ticket) ? codes.get(printOf(ticket)) : null;
  return c && c.until > now ? c : null;
}

/** How a code is doing: not there, waiting to be typed, or typed by somebody — who the page then asks about. */
export function codeState(ticket) {
  const c = codeOf(ticket);
  return c ? { code: spaced(c.code), who: c.who ? shown(c.who) : null, link: Boolean(c.link), ...(c.again ? { again: true, agreed: Boolean(c.agreed) } : {}), ...(c.video ? { video: c.video } : {}) } : { code: null, who: null, link: false };
}

/** This code may come as a comment too: the video to leave it on, or { error }. */
export async function byComment(ticket) {
  if (!codeOf(ticket)?.code) return { error: 'code_gone' };
  const video = await comments.videoToUse();
  if (video.error) return video;
  const c = codeOf(ticket);
  if (!c) return { error: 'code_gone' };
  // The one it was told first stays: their comment may be there already.
  c.video ||= video;
  return { video: c.video };
}

/** Asked about a code that may come as a comment: a look for it, if it is time for one. */
export function lookForComment(ticket) {
  const c = codeOf(ticket);
  if (!c?.video || (c.again ? c.agreed : c.who)) return;
  comments.look(c.video.id, (said) => typed(said.text.trim(), { platform: 'youtube', id: said.channelId, name: nameOf(said.name) }));
}

/** "Yes, that is me": the sign-in, once. */
export function confirmCode(ticket) {
  const c = codeOf(ticket);
  if (!c?.who || c.link) return { error: 'code_gone' };
  codes.delete(printOf(ticket));
  if (isBlocked(c.who)) return { error: 'not_accepted' };
  if (c.tell) c.tell();
  return startSession(c.who, 'code');
}

// ------------------------------------------------------------ another account of theirs

/** Twitch or Discord said who the other account is: held until they say yes. */
export async function proveOther(me, old, way, proof, address, now = Date.now()) {
  const { who, error } = await proven(way, proof, address);
  if (!who) return { error };
  if (isKey(old)) codes.delete(printOf(old));
  prune(now);
  if (codes.size >= MAX_CODES) return { error: 'busy' };
  const ticket = newKey();
  codes.set(printOf(ticket), { code: null, until: now + CODE_MINUTES * 60_000, who, link: me });
  return { ticket, seconds: CODE_MINUTES * 60, who: shown(who) };
}

/** Whether this ticket is `me` adding an account. */
export function isLinking(ticket, me) {
  const c = codeOf(ticket);
  return Boolean(c?.link && sameOne(c.link, me));
}

/** The other account waiting for a yes from `me`, or null: only for whoever asked, still signed in as the same account. */
export function otherOf(ticket, me) {
  const c = codeOf(ticket);
  return c?.who && c.link && sameOne(c.link, me) ? c.who : null;
}

/**
 * One more code, for `me` to type from the account they are signed in as: null
 * when it is not needed (Twitch or Discord said who they are) or is typed.
 */
export function askAgain(ticket, me, now = Date.now()) {
  const c = codeOf(ticket, now);
  if (!c?.who || me.way !== 'code' || c.agreed) return null;
  if (!c.again) Object.assign(c, { code: freshCode(), again: true, video: undefined, until: now + CODE_MINUTES * 60_000 });
  return { again: spaced(c.code), ticket, seconds: Math.ceil((c.until - now) / 1000) };
}

/** Done with, whichever way it went; `linked` tells the chat it was typed in. */
export function dropCode(ticket, linked = false) {
  const c = codeOf(ticket);
  if (!c) return;
  codes.delete(printOf(ticket));
  if (linked && c.tell) c.tell();
}

/** Told in chat what just happened, where the app can write for nothing: Twitch, and the Discord channel it was typed in. */
function telling(chat, link) {
  const with_ = link && `${{ twitch: 'Twitch', discord: 'Discord', youtube: 'YouTube', tiktok: 'TikTok' }[link.platform]} ${chat.platform === 'discord' ? discord.sanitise(link.name, 60) : link.name}`;
  const text = (name) => (link
    ? `${name} ✅ ↔ ${with_}. Not you? Tell the streamer. / ¿No has sido tú? Avisa en el directo.`
    : `${name} ✅ Community page / Página de la comunidad. Not you? / ¿No has sido tú? → !signout`);
  if (chat.platform === 'twitch') return () => { Promise.resolve(twitch.say(text(`@${chat.user}`), { useBot: true })).catch((err) => log.debug(`could not say so on Twitch: ${err.message}`)); };
  if (chat.platform === 'discord' && chat.raw?.channelId) return () => { discord.sendMessage(chat.raw.channelId, text(`<@${chat.userId}>`), null, null, undefined, { allowed_mentions: { users: [String(chat.userId)] } }).catch((err) => log.debug(`could not say so in Discord: ${err.message}`)); };
  return null;
}

function onChat(chat) {
  // Nor a line the app says as the streamer: one with a viewer's words in it could say their code, and sign them in as the streamer.
  if (!chat?.userId || chat.isBot || chat.raw?.sentToBoth || chat.raw?.byApp || !PLATFORMS.has(chat.platform)) return;
  const line = String(chat.msg || '').trim();
  if (line[0] !== '!') return;
  const who = { platform: chat.platform, id: String(chat.userId), name: nameOf(chat.user) };
  if (OUT.test(line)) {
    const ended = signOutEverywhere(who.platform, who.id);
    if (ended) log.info(`${who.name} (${who.platform}) signed out of the community page from chat`);
    return;
  }
  typed(line, who, (link) => telling(chat, link));
}

/** A line with a code in it, from whoever wrote it: `tell` makes what is said back once it is used. */
function typed(line, who, tell = () => null) {
  const linking = TYPED_LINK.exec(line);
  const parts = wayOn('code') && (linking || TYPED.exec(line));
  if (!parts || !who.name) return;
  const code = `${parts[1]}${parts[2]}`.toUpperCase();
  const now = Date.now();
  for (const c of codes.values()) {
    if (c.again) {
      // Only theirs counts, and it is told where they typed it: that is the account being joined to another.
      if (c.code === code && c.until > now && linking && sameOne(c.link, who)) { c.agreed = true; c.tell = tell(c.who) || c.tell; return; }
      continue;
    }
    // The first to type it: it is there for everybody to copy from then on.
    if (c.code === code && c.until > now && !c.who && Boolean(c.link) === Boolean(linking)) { c.who = who; c.tell = tell(c.link); return; }
  }
}

// ------------------------------------------------------------ starting

export function initCommunitySignIn(deps = {}) {
  sessions = collection('community_sessions', {});
  blocked = collection('community_blocked', {});
  if (deps.wayOn) wayOn = deps.wayOn;
  bus.on(EVENTS.CHAT, onChat);
  // A code typed in any channel of the Discord server counts, as commands do.
  bus.on('discord:message_elsewhere', onChat);
  // Nobody whose sign-in is long over stays in the file, even if no one signs in again.
  const tidy = () => { const all = sessions.get(); const kept = Object.entries(all).filter(([, s]) => s?.until > Date.now()); if (kept.length < Object.keys(all).length) sessions.set(Object.fromEntries(kept)); };
  tidy();
  setInterval(tidy, DAY).unref();
}

export const _test = { setFetch: (fn) => { fetchImpl = fn; }, sessions: () => sessions.get(), codes, blocked: () => blocked.get() };
