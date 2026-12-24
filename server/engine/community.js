/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The community page (4.0.0), from the server's side: starting and stopping
 * the program viewers reach (server/community/door.mjs), and answering what
 * it asks.
 *
 * Viewers are strangers, and this is the first part of the app made for
 * them, so it is not a corner of the dashboard's server. It is another
 * program, on another port, meant for another address, and off until the
 * streamer turns it on. Started here, it gets:
 *
 *   - none of this process's environment, where .env's secrets are;
 *   - Node's permission model: it may read its own folder and nothing else,
 *     write nothing, and start nothing;
 *   - one pipe to this process, so there is no port or password between the
 *     two for anybody to find.
 *
 * If somebody took it over all the same, what they would have is the
 * questions in ANSWERS, and the network as this computer has it: Node cannot
 * say which addresses it may reach, so a dashboard without its sign-in turned
 * on would answer it, as it does any program here. So that list is short,
 * each answer is made of things anybody may see, and what it sends is held to
 * a shape, a size and a pace as if it came from outside.
 *
 * It ships with the app and costs nothing while off: no process, no port.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { collection } from '../core/store.js';
import { bus } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as twitch from '../platforms/twitch.js';
import * as discord from '../platforms/discord.js';
import * as streams from './stream-sessions.js';
import * as signin from './community-signin.js';
import * as comments from './community-comments.js';
import * as board from './community-board.js';
import { badgesOf } from './community-badges.js';
import { follow, initCommunityAnnounce } from './community-announce.js';
import { initCommunityBans } from './community-bans.js';
import { followRecap, initCommunityRecap, partOf, recap } from './community-recap.js';
import * as leveling from '../leveling/index.js';
import * as points from './points.js';
import { profileOf } from './profile-card.js';
import * as twitchExtras from './twitch-extras.js';
import * as polls from './polls.js';
import * as giveaway from './giveaway.js';
import * as questions from './questions.js';
import * as gameRequests from './game-requests.js';
import * as roleSync from './role-sync.js';
import { fromKofi } from './tips.js';

const log = createLogger('community');
const FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'community');

/** The ways to sign in. Twitch and Discord send nobody back to an address they were not told of, so each waits for the streamer to have added it there. `comment` is the code left as a YouTube comment. */
const DEFAULT_SIGN_IN = { twitch: false, discord: false, code: true, comment: true };
/** What the page shows besides what is going on: the badges to each viewer on their own card, the rest to everybody. */
const DEFAULT_SHOWS = { recap: true, board: true, commands: true, requests: true, badges: true };
/** New achievements, told in chat while live (community-announce.js). */
const DEFAULT_ANNOUNCE = { badges: true };
/** What else turns a viewer away from the page: a ban in chat (community-bans.js). */
const DEFAULT_TURN_AWAY = { bans: true };
export const DEFAULT_COMMUNITY = { enabled: false, port: 8082, address: '', home: '', signIn: DEFAULT_SIGN_IN, shows: DEFAULT_SHOWS, announce: DEFAULT_ANNOUNCE, turnAway: DEFAULT_TURN_AWAY };
const switches = (defaults, said) => Object.fromEntries(Object.keys(defaults).map((k) => [k, typeof said?.[k] === 'boolean' ? said[k] : defaults[k]]));
/** What the program may ask in a second, all viewers together. */
const ASKS_PER_SECOND = 200;
/** Sign-ins to check with Twitch and Discord in a minute, all viewers together: each is a request of ours to them. */
const CHECKS_PER_MINUTE = 60;
/** Started again when it stops on its own: sooner at first, then less and less often. */
const RETRY_MS = [1000, 5000, 15_000, 60_000];
/** Up this long, it counts as having worked. */
const STEADY_MS = 60_000;

let store = null;
let streamer = () => '';
let child = null;
let retries = 0;
let retryTimer = null;
/** off | starting | open | failed, why it failed, and the port it has */
let state = { status: 'off', error: '', port: 0 };

/** A host name as typed — "https://comunidad.example.com/" — down to the name; '' for none, null for something that is not one. */
export function cleanAddress(value) {
  const name = String(value ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!name) return '';
  return name.length <= 253 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])$/.test(name) ? name : null;
}

/** A page of the streamer's own to lead back to, as typed: "example.com" or "https://example.com/links"; '' for none, null for something that is not one. */
export function cleanHome(value) {
  const typed = String(value ?? '').trim();
  if (!typed) return '';
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !cleanAddress(url.hostname) || url.href.length > 300) return null;
  return url.href;
}

export function getSettings() {
  const s = { ...DEFAULT_COMMUNITY, ...(store?.get() || {}) };
  const port = Number(s.port);
  return {
    enabled: s.enabled === true,
    port: Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== config.port ? port : DEFAULT_COMMUNITY.port,
    address: cleanAddress(s.address) || '',
    home: cleanHome(s.home) || '',
    signIn: switches(DEFAULT_SIGN_IN, s.signIn),
    shows: switches(DEFAULT_SHOWS, s.shows),
    announce: switches(DEFAULT_ANNOUNCE, s.announce),
    turnAway: switches(DEFAULT_TURN_AWAY, s.turnAway),
  };
}

/**
 * For the dashboard: the settings, how the program is doing, and what each way
 * in still needs — Twitch's app id, Discord's id and secret — to be offered.
 */
export const getState = () => ({
  settings: getSettings(),
  ...state,
  dashboardPort: config.port,
  ready: { twitch: Boolean(twitch.getCredentials()?.clientId), discord: Boolean(discord.signInAppId()), code: true, comment: comments.ready() },
  signedIn: signin.signedIn().length,
});

/** How the page is, for the tips that come in by it (tips.js): only what is known without asking any platform. */
export function doorway() { const { enabled, address } = getSettings(); return { enabled, address, open: state.status === 'open' }; }

// ------------------------------------------------------------ what it may ask

/** What each way needs to be offered: the app id the page sends them to Twitch or Discord with, which is no secret. */
function waysIn() {
  const { signIn } = getSettings();
  return {
    twitch: (signIn.twitch && String(twitch.getCredentials()?.clientId || '')) || '',
    discord: (signIn.discord && discord.signInAppId()) || '',
    code: signIn.code,
    comment: signIn.code && signIn.comment && comments.ready(),
  };
}

/** The page's own address as it came in a request, if it is one of ours: the streamer's, or this computer's. */
function ourOrigin(origin) {
  const { address, port } = getSettings();
  return [address && `https://${address}`, `http://localhost:${port}`, `http://127.0.0.1:${port}`].find((o) => o && o === origin) || null;
}

/** The streams coming up on Twitch's schedule, which Twitch shows anybody: what was last fetched, never fetched for a viewer. */
function schedule(now = Date.now()) {
  const segments = twitchExtras.snapshot().twitchSchedule?.segments || [];
  return segments.filter((s) => Date.parse(s.end || s.start) > now).slice(0, 5)
    .map((s) => ({ start: String(s.start || ''), end: String(s.end || ''), title: String(s.title || '').slice(0, 140), category: String(s.category || '').slice(0, 80) }));
}

/**
 * A viewer's own numbers, for them alone: level, points, place, streams.
 * Not what the dashboard has besides (what they gave, notes, their account
 * ids), and nothing about anybody else.
 */
export function cardOf(who) {
  const uid = who && leveling.getAccounts()[`${who.platform}:${who.id}`];
  const p = uid ? profileOf(uid) : null;
  const xpOn = leveling.getConfig().enabled !== false;
  const cfg = points.getPoints();
  return {
    level: xpOn ? { level: p?.level || 0, xp: p?.xp || 0, next: p?.nextXp || leveling.xpForLevel(1), progress: p?.progress || 0, rank: p?.rank || null } : null,
    points: cfg.enabled ? { balance: p?.points || 0, name: String(cfg.name || '').slice(0, 40), emoji: pointsEmoji(cfg) } : null,
    streams: p?.streams || 0,
    streak: p?.streak || 0,
    bestStreak: p?.bestStreak || 0,
    since: p?.since || 0,
    // A linked account with no name known is named by its id: that is no name to show.
    accounts: (p ? p.accounts.map((a, i) => ({ ...a, id: leveling.accountsOf(uid)[i]?.split(':').slice(1).join(':') })) : [{ platform: who.platform, name: who.name }])
      .map((a) => ({ platform: String(a.platform), name: a.name && a.name !== a.id ? String(a.name).slice(0, 60) : '' })),
  };
}

/** The points' emoji, for a page that cannot show one of Discord's own: those are codes, and are left out. */
const pointsEmoji = (cfg) => (/^<a?:/.test(cfg.emoji || '') ? '' : String(cfg.emoji || '').slice(0, 16));

/** What is going on that anybody may see: the shop, the poll, the giveaway, whether questions are open, the game requests. */
function happening(now = Date.now()) {
  const cfg = points.getPoints();
  const shop = cfg.enabled ? cfg.shop.filter((it) => it.enabled).map((it) => ({
    id: String(it.id), name: String(it.name), emoji: String(it.emoji || ''), cost: Number(it.cost) || 0,
    description: String(it.description || ''), input: it.input, liveOnly: Boolean(it.liveOnly),
  })) : [];
  const p = polls.getState();
  const poll = p.mode === 'open' || p.mode === 'closed'
    ? { mode: p.mode, question: String(p.question || ''), options: (p.options || []).map(String), counts: p.counts || [], total: p.total || 0, left: p.mode === 'open' && p.endsAt ? Math.max(0, p.endsAt - now) : 0 }
    : null;
  const g = giveaway.getState();
  const prize = g.mode === 'open' && (!g.endsAt || g.endsAt > now)
    ? { prize: String(g.prize || ''), count: g.count || 0, left: g.endsAt ? Math.max(0, g.endsAt - now) : 0, subsOnly: Boolean(g.rules?.subsOnly), minLevel: Number(g.rules?.minLevel) || 0, platforms: g.rules?.platforms || [] }
    : null;
  // Discord mentions in a request are codes: left out rather than shown as numbers.
  const asking = gameRequests.getRequestSettings();
  const showRequests = Boolean(asking.channelId && getSettings().shows.requests);
  const requests = showRequests
    ? gameRequests.board().filter((r) => r.status === 'open' || r.status === 'planned').slice(0, 10)
      .map((r) => ({ id: String(r.id), text: String(r.text || '').replace(/<[@#][!&]?\d+>|<a?:\w+:\d+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 200), votes: r.votes || 0, planned: r.status === 'planned' }))
      .filter((r) => r.text)
    : null;
  return { shop, points: cfg.enabled ? { name: String(cfg.name || ''), emoji: pointsEmoji(cfg) } : null, poll, giveaway: prize, questions: questions.getSettings().ask.enabled, requests, requestsOpen: Boolean(showRequests && asking.fromPage) };
}

/** What one viewer has done in what is going on: their vote, their tickets. */
function mineIn(who) {
  const person = { platform: who.platform, userId: who.id };
  return { vote: polls.voteOf(person), tickets: giveaway.ticketsOf(person), requests: gameRequests.votedBy(person) };
}

/** A moment between two things one viewer does on the page: a held-down button, or a script. */
let ACT_EVERY_MS = 1000;
/** Less than the page's program waits for any answer. */
const REDEEM_WAIT_MS = 12_000;
const lastActed = new Map();

/** What a viewer writes on the page, as one line, as chat's always is: a line break sent on to Twitch would be a command of its own. */
const oneLine = (v) => (typeof v === 'string' ? v.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim() : '');

/** Something a signed-in viewer does: buy, vote, ask, enter. Answers { ok, … } or { ok: false, why }. */
async function act(who, w, now = Date.now()) {
  const key = `${who.platform}:${who.id}`;
  if (now - (lastActed.get(key) || 0) < ACT_EVERY_MS) return { ok: false, why: 'slow_down' };
  lastActed.set(key, now);
  if (lastActed.size > 5000) lastActed.clear();
  const person = { platform: who.platform, userId: who.id, name: who.name };
  switch (w.what) {
    case 'redeem': {
      if (typeof w.item !== 'string') return { ok: false, why: 'gone' };
      // Somebody never met in chat has nothing to spend, and is not made a record of here.
      const uid = leveling.getAccounts()[key];
      if (!uid) return { ok: false, why: 'broke', balance: 0 };
      const buying = points.redeem(uid, w.item, { input: oneLine(w.input), platform: who.platform, name: who.name, userId: who.id });
      // A long action (a long message read out) still running: the points are spent and it is on its way, which is what to say before the page gives up waiting.
      const r = await Promise.race([buying, new Promise((done) => { setTimeout(() => done({ ok: true, balance: points.balanceOf(uid) }), REDEEM_WAIT_MS).unref(); })]);
      return r.ok ? { ok: true, balance: r.balance } : { ok: false, why: r.why, ...(r.seconds ? { seconds: r.seconds } : {}), ...(r.why === 'broke' ? { balance: r.balance } : {}) };
    }
    case 'vote': return polls.castVote(person, w.option);
    case 'ask': return questions.askFromPage(person, oneLine(w.text).slice(0, 280));
    case 'hide': {
      // Said either way on purpose: anything else is not a choice.
      if (typeof w.option !== 'boolean') return { ok: false, why: 'bad' };
      board.setHidden(who, w.option);
      return { ok: true };
    }
    case 'request':
      if (!getSettings().shows.requests) return { ok: false, why: 'requests_off' };
      return gameRequests.requestFromPage(person, oneLine(w.text).slice(0, 280));
    case 'second':
      if (!getSettings().shows.requests) return { ok: false, why: 'requests_off' };
      return gameRequests.voteFromPage(person, typeof w.item === 'string' ? w.item.slice(0, 40) : '');
    case 'enter': {
      // Whether they subscribe, or have a Discord role, is something only chat shows: a giveaway that asks is entered from there.
      const r = giveaway.enter({ ...person, isSub: false, roles: [] });
      return r.ok ? { ok: true, tickets: r.tickets } : { ok: false, why: r.why, ...(r.level ? { level: r.level } : {}) };
    }
    default: return { ok: false, why: 'gone' };
  }
}

let minute = 0;
let checks = 0;
function mayCheck(now = Math.floor(Date.now() / 60_000)) {
  if (now !== minute) { minute = now; checks = 0; }
  checks += 1;
  return checks <= CHECKS_PER_MINUTE;
}

const platformsOf = (uid) => leveling.accountsOf(uid).map((k) => k.split(':')[0]);

/**
 * Why two accounts cannot be made one person from the page, or ''. One
 * account per platform: two of the same would be two people as far as anybody
 * can tell, and that is for the streamer to say (Role Management).
 */
function linkProblem(me, other) {
  if (signin.isBlocked(other)) return 'not_accepted';
  const accounts = leveling.getAccounts();
  const [mine, theirs] = [me, other].map((a) => accounts[`${a.platform}:${a.id}`]);
  if ((mine && mine === theirs) || (me.platform === other.platform && me.id === other.id)) return 'already_linked';
  const here = new Set([me.platform, ...(mine ? platformsOf(mine) : [])]);
  return [other.platform, ...(theirs ? platformsOf(theirs) : [])].some((p) => here.has(p)) ? 'two_of_one' : '';
}

/** Another account, shown to be theirs by Twitch or Discord, or by a code to type from it. */
async function startLink(w) {
  const me = signin.whoIs(w.session);
  if (!me) return { error: 'signed_out' };
  if (w.way === undefined) return waysIn().code ? signin.newCode(w.ticket, me) : { error: 'not_accepted' };
  const origin = ourOrigin(w.origin);
  if (!origin || (w.way !== 'twitch' && w.way !== 'discord') || !waysIn()[w.way]) return { error: 'not_accepted' };
  if (!mayCheck()) return { error: 'busy' };
  const said = await signin.proveOther(me, w.ticket, w.way, w.proof, `${origin}/`);
  const problem = said.ticket && linkProblem(me, signin.otherOf(said.ticket, me));
  if (!problem) return said;
  signin.dropCode(said.ticket);
  return { error: problem };
}

/** "Yes, both are me": one person from now on. Looked at again here: a lot can happen while somebody thinks. */
function confirmLink(w) {
  const me = signin.whoIs(w.session);
  if (!me) return { error: 'signed_out' };
  const other = signin.otherOf(w.ticket, me);
  if (!other) return { error: 'code_gone' };
  const problem = linkProblem(me, other);
  // Signed in with a code: that account says yes too, with one of its own.
  const again = !problem && signin.askAgain(w.ticket, me);
  if (again) return again;
  const done = !problem && roleSync.joinProven({ platform: me.platform, id: me.id, name: me.name }, { platform: other.platform, id: other.id, name: other.name });
  signin.dropCode(w.ticket, done);
  if (!done) return { error: problem || 'try_again' };
  log.info(`${me.name} (${me.platform}) linked ${other.name} (${other.platform}) on the community page`);
  return { linked: { platform: other.platform, name: other.name } };
}

/**
 * Everything the program can have, by name: anything anybody may see, and a
 * viewer's own, for whoever holds the key to their sign-in. `w` is whatever
 * it sent with the question, of any shape.
 */
const ANSWERS = {
  /** Whose page it is, whether they are live, and how to sign in. */
  channel: () => ({ name: String(streamer() || '').slice(0, 60), home: getSettings().home, live: Boolean(streams.current()), signIn: waysIn(), schedule: schedule(), now: happening() }),
  /** The last stream, the leaderboard and the commands: slower to change than what is going on, and asked for less often. */
  more: () => { const { shows } = getSettings(); return { recap: shows.recap ? recap() : null, boards: shows.board ? board.boards() : null, unit: pointsEmoji(points.getPoints()), commands: shows.commands ? board.commandList() : null }; },
  me: (w) => { const who = signin.whoIs(w.session); return who ? { me: { platform: who.platform, name: who.name }, card: cardOf(who), mine: mineIn(who), board: getSettings().shows.board ? board.placesOf(who) : { hidden: board.isHidden(who), name: '', places: {} }, badges: getSettings().shows.badges ? badgesOf(who) : null, last: getSettings().shows.recap ? partOf(who) : null, kept: signin.keptOf(who) } : { me: null }; },
  /** Every sign-in of theirs, on every device: what the page keeps of them, gone. */
  signout_all: (w) => { const who = signin.whoIs(w.session); if (who) signin.signOutEverywhere(who.platform, who.id); return { me: null }; },
  do: async (w) => { const who = signin.whoIs(w.session); return who ? act(who, w) : { ok: false, why: 'signed_out' }; },
  signin: async (w) => {
    const origin = ourOrigin(w.origin);
    if (!origin || (w.way !== 'twitch' && w.way !== 'discord') || !waysIn()[w.way]) return { error: 'not_accepted' };
    return mayCheck() ? signin.signIn(w.way, w.proof, `${origin}/`) : { error: 'busy' };
  },
  signout: (w) => signin.signOut(w.session),
  code_new: (w) => (waysIn().code ? signin.newCode(w.ticket) : { error: 'not_accepted' }),
  code_comment: (w) => (waysIn().comment ? signin.byComment(w.ticket) : { error: 'comments_off' }),
  code: (w) => {
    if (waysIn().comment) signin.lookForComment(w.ticket);
    const said = signin.codeState(w.ticket);
    // Told to leave a comment, and no longer looked for: said, rather than left waiting.
    if (said.video && !(waysIn().comment && comments.open())) said.commentsOff = true;
    if (!said.link) return said;
    // Somebody else's, or whoever asked has signed out since: nothing of it is said.
    const me = signin.whoIs(w.session);
    if (!me || !signin.isLinking(w.ticket, me)) return { code: null, who: null, link: false };
    const other = signin.otherOf(w.ticket, me);
    return { ...said, problem: other ? linkProblem(me, other) : '' };
  },
  link: startLink,
  link_confirm: confirmLink,
  link_cancel: (w) => { signin.dropCode(w.ticket); return { ok: true }; },
  /** A tip Ko-fi sent to the page's address: whether it is Ko-fi's is checked with the token in it (tips.js). */
  kofi: (w) => fromKofi(w.data),
  code_confirm: (w) => (waysIn().code ? signin.confirmCode(w.ticket) : { error: 'not_accepted' }),
};

/** One question from the program, answered or refused: { ok, value }. Nothing about why, which is only for the log. */
export async function answerTo(what, sent) {
  if (typeof what !== 'string' || !Object.hasOwn(ANSWERS, what)) return { ok: false };
  try {
    return { ok: true, value: await ANSWERS[what](sent && typeof sent === 'object' ? sent : {}) };
  } catch (err) { log.warn(`"${what}" could not be answered: ${err.message}`); return { ok: false }; }
}

// ------------------------------------------------------------ the program

const can = (flag) => process.allowedNodeEnvironmentFlags.has(flag);

/** Node's own words for "this folder and nothing else". Newer versions also ask to be allowed the network. */
export function lockedDown(folder = FOLDER) {
  if (!can('--permission')) return null;
  return ['--permission', `--allow-fs-read=${path.join(folder, '*')}`, ...(can('--allow-net') ? ['--allow-net'] : [])];
}

/** What it needs from the environment to run at all: where Windows is, and the Android app's own libraries. */
export function bareEnv(env = process.env) {
  return Object.fromEntries(['SystemRoot', 'LD_LIBRARY_PATH'].filter((k) => env[k]).map((k) => [k, env[k]]));
}

function start() {
  clearTimeout(retryTimer);
  if (child) return;
  const flags = lockedDown();
  if (!flags) {
    state = { status: 'failed', error: 'node_too_old', port: 0 };
    log.warn('the community page needs a newer Node (22.13 or later), which can keep it out of your files');
    return;
  }
  const { port, address } = getSettings();
  state = { status: 'starting', error: '', port: 0 };
  const mine = spawn(process.execPath, [...flags, path.join(FOLDER, 'door.mjs')], {
    cwd: FOLDER, env: bareEnv(), stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true,
  });
  child = mine;
  let complaint = '';
  let steady = null;
  let second = 0;
  let asks = 0;
  mine.stderr.on('data', (d) => { if (complaint.length < 2000) complaint += String(d).slice(0, 2000); });
  mine.on('error', (err) => { complaint ||= err.message; if (!mine.pid) gone(); });

  const send = (m) => { if (mine.connected) mine.send(m, () => { /* gone meanwhile: its exit says so */ }); };
  mine.on('message', (m) => {
    if (child !== mine || !m || typeof m !== 'object') return;
    if (m.type === 'started') send({ type: 'open', port, host: config.host, hosts: address ? [address] : [] });
    else if (m.type === 'open') {
      state = { status: 'open', error: '', port };
      bus.emit('community:state');
      log.info(`the community page is open on port ${port}${address ? `, for ${address}` : ', for this computer only'}`);
      steady = setTimeout(() => { retries = 0; }, STEADY_MS);
      steady.unref();
    } else if (m.type === 'failed') {
      state = { ...state, error: m.code === 'EADDRINUSE' ? 'port_taken' : 'stopped' };
    } else if (m.type === 'ask' && Number.isSafeInteger(m.id)) {
      const now = Math.floor(Date.now() / 1000);
      if (now !== second) { second = now; asks = 0; }
      asks += 1;
      if (asks > ASKS_PER_SECOND) send({ type: 'answer', id: m.id, ok: false });
      else answerTo(m.what, m.sent).then((a) => send({ type: 'answer', id: m.id, ...a }));
    }
  });

  function gone(code) {
    clearTimeout(steady);
    // Stopped on purpose: whoever did it has already said so.
    if (child !== mine) return;
    child = null;
    const wait = RETRY_MS[Math.min(retries, RETRY_MS.length - 1)];
    retries += 1;
    state = { status: 'failed', error: state.error || 'stopped', port: 0 };
    bus.emit('community:state');
    const why = state.error === 'port_taken' ? `port ${port} is in use` : complaint.trim().split('\n').find((l) => /error/i.test(l)) || `it stopped (${code ?? 'no code'})`;
    log.warn(`the community page is not open: ${why.slice(0, 300)}; trying again in ${wait / 1000} s`);
    retryTimer = setTimeout(start, wait);
    retryTimer.unref();
  }
  mine.on('exit', gone);
}

/** Closed, and done with once it has let go of its port. */
export function stopCommunity() {
  clearTimeout(retryTimer);
  retries = 0;
  state = { status: 'off', error: '', port: 0 };
  const was = child;
  child = null;
  bus.emit('community:state');
  if (!was || was.exitCode !== null || was.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => { was.once('exit', resolve); was.once('error', resolve); was.kill('SIGKILL'); });
}

export async function setSettings(patch = {}) {
  const next = getSettings();
  if (patch.address !== undefined) {
    const address = cleanAddress(patch.address);
    if (address === null) throw refusal('community_bad_address', 'that is not an address like comunidad.example.com');
    next.address = address;
  }
  if (patch.home !== undefined) {
    const home = cleanHome(patch.home);
    if (home === null) throw refusal('community_bad_home', 'that is not a page like https://example.com');
    next.home = home;
  }
  if (patch.port !== undefined) {
    const port = Number(patch.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === config.port) throw refusal('community_bad_port', `the port is a number from 1024 to 65535, and not the dashboard's (${config.port})`);
    next.port = port;
  }
  if (patch.enabled !== undefined) next.enabled = patch.enabled === true;
  for (const way of Object.keys(DEFAULT_SIGN_IN)) if (typeof patch.signIn?.[way] === 'boolean') next.signIn[way] = patch.signIn[way];
  next.shows = switches(next.shows, patch.shows);
  next.announce = switches(next.announce, patch.announce);
  next.turnAway = switches(next.turnAway, patch.turnAway);
  store.set(next);
  follow();
  followRecap();
  // Only what is shown or told: asked for each time, so nobody is cut off for it.
  if (Object.keys(patch).every((k) => k === 'shows' || k === 'announce' || k === 'turnAway')) return getState();
  await stopCommunity();
  // Asked again while this one was closing: the last to ask decides, and nothing is started twice.
  if (getSettings().enabled) start();
  return getState();
}

/** Who is signed in, and who is turned away. */
const viewers = () => ({ signedIn: signin.signedIn(), blocked: signin.blockedList() });
const PLATFORMS = new Set(['twitch', 'youtube', 'tiktok', 'discord']);
function personIn(payload) {
  const platform = String(payload.platform || '');
  const id = String(payload.id || '').slice(0, 100);
  if (!PLATFORMS.has(platform) || !id) throw refusal('community_unknown_viewer', 'no such viewer');
  return { platform, id };
}

/**
 * The dashboard's: 'state' and 'set' (the streamer's, from this computer or
 * signed in), and 'viewers', 'signout', 'block' and 'unblock', which
 * moderators may use too (server/api/ws.js MOD_OPS).
 */
export async function control(payload = {}) {
  if (payload.op === 'state') return getState();
  if (payload.op === 'set') return setSettings(payload.settings || {});
  if (payload.op === 'viewers') return viewers();
  if (payload.op === 'signout') { const p = personIn(payload); signin.signOutEverywhere(p.platform, p.id); return viewers(); }
  if (payload.op === 'block') {
    const p = personIn(payload);
    signin.block(p.platform, p.id, typeof payload.name === 'string' ? payload.name : '');
    board.refreshBoards();
    log.info(`a viewer (${p.platform}) was turned away from the community page`);
    return viewers();
  }
  if (payload.op === 'unblock') { const p = personIn(payload); signin.unblock(p.platform, p.id); board.refreshBoards(); return viewers(); }
  throw refusal('community_unknown_op', 'unknown request');
}

export function initCommunity(deps = {}) {
  store = collection('community_settings', DEFAULT_COMMUNITY);
  if (deps.streamer) streamer = deps.streamer;
  board.initCommunityBoard();
  signin.initCommunitySignIn({ wayOn: (way) => getSettings().signIn[way] === true });
  // Achievements are the page's: with it off, or without them on it, there are none to tell.
  initCommunityAnnounce({ on: () => { const s = getSettings(); return { badges: s.enabled && s.shows.badges, chat: s.announce.badges }; } });
  initCommunityBans({ on: () => { const s = getSettings(); return s.enabled && s.turnAway.bans; } });
  initCommunityRecap({ on: () => { const s = getSettings(); return s.enabled && s.shows.recap; } });
  if (getSettings().enabled) start();
}

export const _test = { child: () => child, actEvery: (ms) => { ACT_EVERY_MS = ms; lastActed.clear(); } };
