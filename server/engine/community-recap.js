/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The last stream, on the community page, for whoever missed it: when it
 * was, how long, what it was called, the games, the VOD, the clips and the
 * songs.
 *
 * Nothing about people: not who was there, nor how many. A signed-in viewer
 * is told of their own part only (`partOf`). Nor the plan's steps, which are
 * the streamer's notes and may be about another day.
 *
 * The clips, and whether the VOD is still up, are asked of Twitch by the
 * clock, never for a visitor: what was last heard is what everybody sees.
 */
import { bus } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import * as leveling from '../leveling/index.js';
import * as twitch from '../platforms/twitch.js';
import * as sessions from './stream-sessions.js';

const log = createLogger('community');

/** Shorter than this was a test, or OBS started by mistake. */
export const LEAST_MS = 10 * 60_000;
const ASK_EVERY_MS = 30 * 60_000;
/** Twitch lists the last clips a little after they are made. */
const AFTER_END_MS = 2 * 60_000;
/** Clips are made from the VOD too, for a while after. */
const CLIPS_FOR_MS = 48 * 3_600_000;
const MAX_CLIPS = 5;
const MAX_SONGS = 200;

let on = () => false;
let ask = twitch;
let timer = null;
let soon = null;
let listening = false;
/** What Twitch last said about one stream: { id, clips, vodGone }. */
let heard = { id: '', clips: [], vodGone: false };

const last = () => sessions.finished().findLast((s) => s.endedAt - s.startedAt >= LEAST_MS) || null;
const words = (text, max) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, max);
/** Only Twitch's own addresses go on the page as links. */
const onTwitch = (url) => (/^https:\/\/(www\.|clips\.|m\.)?twitch\.tv\/[\w/?=&-]+$/.test(String(url || '')) ? url : '');
const videoId = (s) => /\/videos\/(\d+)/.exec(s?.vod?.url || '')?.[1] || '';

/** Ask Twitch for the clips of the last stream and whether its VOD is still there. What it cannot say stays as it was. */
export async function refreshRecap(now = Date.now()) {
  const s = on() && last();
  if (!s) return;
  const video = videoId(s);
  const until = Math.min(now, s.endedAt + CLIPS_FOR_MS, sessions.current()?.startedAt || Infinity);
  const [clips, up] = await Promise.all([
    ask.clipsBetween(s.startedAt, until).catch((err) => { log.debug(`no clips for the recap: ${err.message}`); return null; }),
    video ? ask.videoIsUp(video).catch(() => null) : null,
  ]);
  const before = heard.id === s.id ? heard : { clips: [], vodGone: false };
  heard = {
    id: s.id,
    // Made while it was on (a stream that dropped has two VODs, and only the last is kept), or from its VOD after: not from an older one.
    clips: clips ? clips.filter((c) => c.at <= s.endedAt || (video && c.videoId === video)).sort((a, b) => b.views - a.views).slice(0, MAX_CLIPS) : before.clips,
    vodGone: up === null ? before.vodGone : !up,
  };
}

/** The last stream, as anybody sees it; null before there is one. */
export function recap() {
  const s = last();
  if (!s) return null;
  const more = heard.id === s.id ? heard : { clips: [], vodGone: false };
  const songs = new Map();
  for (const x of s.songs || []) {
    const song = { title: words(x.title, 120), artist: words(x.artist, 120) };
    if (song.title) songs.set(`${song.title}\n${song.artist}`, song);
  }
  return {
    startedAt: s.startedAt,
    minutes: Math.round((s.endedAt - s.startedAt) / 60_000),
    title: words(s.title, 140),
    games: [...new Set([...(s.channel || []).map((c) => c.game), s.game].map((g) => words(g, 80)).filter(Boolean))].slice(0, 12),
    vod: more.vodGone ? '' : onTwitch(s.vod?.url),
    clips: more.clips.map((c) => ({ title: words(c.title, 100), url: onTwitch(c.url) })).filter((c) => c.url),
    songs: [...songs.values()].slice(0, MAX_SONGS),
  };
}

/** One viewer's own part in it, for them alone: how much they wrote, or null when they did not. */
export function partOf(who) {
  const uid = leveling.getAccounts()[`${who.platform}:${who.id}`];
  const mine = uid && last()?.attendees?.[uid];
  return mine ? { messages: mine.m } : null;
}

const refresh = () => { refreshRecap().catch((err) => log.debug(`recap: ${err.message}`)); };

/** Switched on, or a stream just over: asked shortly, then by the clock. */
export function followRecap(wait = 1000) {
  clearTimeout(soon);
  if (!on()) return;
  soon = setTimeout(refresh, wait);
  soon.unref?.();
}

/** deps: `on()`, whether the page shows it; `twitch` for tests. */
export function initCommunityRecap(deps = {}) {
  if (deps.on) on = deps.on;
  ask = deps.twitch || twitch;
  heard = { id: '', clips: [], vodGone: false };
  if (!listening) { listening = true; bus.on('stream:ended', () => followRecap(AFTER_END_MS)); }
  clearInterval(timer);
  timer = setInterval(refresh, ASK_EVERY_MS);
  timer.unref?.();
  // The Twitch connection needs a moment after starting.
  followRecap(30_000);
}
