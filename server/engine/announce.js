/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Going live, announced in Discord: when OBS starts streaming, the bot posts
 * in the channel of your choice — your words, a role to ping if you want one,
 * a card with the title, the game and the live thumbnail, and buttons to
 * watch — and when the stream stops it marks the post as over, takes it
 * down, or leaves it.
 *
 * OBS starting is the moment; Twitch saying so is the proof. The post waits
 * a little after OBS starts, then asks Twitch whether the channel is live,
 * and keeps asking for a few minutes, so the thumbnail is the stream rather
 * than an offline screen. If Twitch never says so — not connected, or a
 * stream that is only going to YouTube — it posts anyway with what it has.
 *
 * With the recap on, the stream ending turns the post into a summary of the
 * stream instead (recap.js), or posts one of its own — a minute after OBS
 * stops, so Twitch has listed the last clips and a stream that drops and
 * comes straight back is not called over.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as discord from '../platforms/discord.js';
import * as twitch from '../platforms/twitch.js';
import * as obs from '../platforms/obs.js';
import { nextStream } from './twitch-extras.js';
import { getPlan, recapOf } from './plan.js';
import * as sessions from './stream-sessions.js';
import { initRecap, getTally, recapCard, cleanRecap, DEFAULT_RECAP } from './recap.js';
import { pickLine } from '../../shared/pick-line.js';
import { getGreetings } from './welcome.js';

const log = createLogger('announce');

export const DEFAULT_ANNOUNCE = {
  enabled: false,
  channelId: '',
  roleId: '',
  message: '{role} {streamer} is live! {title}',
  card: true,
  cardColor: '#9146ff',
  delaySeconds: 45,
  /** edit | delete | keep — what becomes of the post when the stream stops. */
  whenOver: 'edit',
  overMessage: 'The stream is over — thanks for watching!',
  youtubeUrl: '',
  tiktokUrl: '',
  /** The summary of the stream when it ends (recap.js). */
  recap: DEFAULT_RECAP,
  /** The post that is up now, so it can be marked over or taken down. */
  last: null,
};

/**
 * How long after OBS stops the post is marked over or the recap goes: for
 * Twitch to list the last clips, and for a stream that comes straight back —
 * a dropped line, a restart of OBS — which is the same one, still announced.
 */
export const RECAP_DELAY_MS = 60_000;
let overDelay = RECAP_DELAY_MS;
/** With Discord out of reach, the announcement is tried again this often, this many times: half an hour. */
const AGAIN_MS = 30_000;
const AGAIN_TIMES = 60;
let againMs = AGAIN_MS;

const LIVE_CHECKS = 8;
const LIVE_EVERY_MS = 20000;

let store = null;
let pending = null;
let recapTimer = null;
/** This go-live, so stopping the stream can call off an announcement still waiting for Twitch. */
let run = null;
/** The one before it, for a stream that comes straight back: whether it was announced. */
let lastRun = null;

const link = (v) => {
  const s = String(v ?? '').trim();
  return /^https?:\/\/\S+$/.test(s) ? s.slice(0, 300) : '';
};

export function cleanAnnounce(incoming, before = DEFAULT_ANNOUNCE) {
  const c = { ...before, ...(incoming && typeof incoming === 'object' ? incoming : {}) };
  const snowflake = (v) => (/^\d{5,25}$/.test(String(v ?? '')) ? String(v) : '');
  return {
    enabled: c.enabled === true,
    channelId: snowflake(c.channelId),
    roleId: c.roleId === 'everyone' ? 'everyone' : snowflake(c.roleId),
    message: String(c.message ?? '').slice(0, 1500),
    card: c.card !== false,
    cardColor: /^#[0-9a-fA-F]{6}$/.test(c.cardColor || '') ? c.cardColor : DEFAULT_ANNOUNCE.cardColor,
    delaySeconds: Math.min(600, Math.max(0, Math.round(Number(c.delaySeconds) || 0))),
    whenOver: ['edit', 'delete', 'keep'].includes(c.whenOver) ? c.whenOver : 'edit',
    // Room for a few alternatives, one per line.
    overMessage: String(c.overMessage ?? '').slice(0, 1500),
    youtubeUrl: link(c.youtubeUrl),
    tiktokUrl: link(c.tiktokUrl),
    recap: cleanRecap(c.recap, before.recap ?? DEFAULT_RECAP),
    last: before.last ?? null,
    // The stream stopped then, and its post has not been seen to yet: done after a restart too.
    overAt: before.overAt ?? null,
  };
}

export const getAnnounce = () => store?.get() ?? DEFAULT_ANNOUNCE;

function announceState() {
  bus.emit(EVENTS.CONFIG, { key: 'announce', value: getAnnounce() });
}

export function setAnnounce(patch) {
  const next = cleanAnnounce(patch, getAnnounce());
  store.set(next);
  announceState();
  return next;
}

/**
 * {next}, {nextTitle} and {nextGame}: the next stream on the Twitch schedule.
 * {next} is a Discord timestamp, so everybody reads the day and time in
 * their own time zone, with "in 3 days" beside it. With nothing on the
 * schedule, any line that names the next stream is left out whole, rather
 * than reading "Next stream: " and nothing.
 */
export function fillNext(text, next = nextStream()) {
  const lines = String(text ?? '').split('\n');
  const named = /\{next(Title|Game)?\}/;
  if (!next) {
    // The sentence naming it goes — "¡Gracias! Próximo: {next}" keeps "¡Gracias!" — and a line left empty goes too.
    return lines
      .map((l) => (named.test(l) ? l.replace(/[^.!?—|]*\{next(Title|Game)?\}[^.!?—|]*[.!?]?/g, '').replace(/\s*[—|]\s*$/, '').trimEnd() : l))
      .filter((l, i) => !(named.test(lines[i]) && !l.trim()))
      .join('\n');
  }
  const unix = Math.floor(Date.parse(next.start) / 1000);
  return lines.join('\n')
    .replace(/\{next\}/g, `<t:${unix}:F> (<t:${unix}:R>)`)
    .replace(/\{nextTitle\}/g, discord.sanitise(next.title || ''))
    .replace(/\{nextGame\}/g, discord.sanitise(next.category || ''));
}

/**
 * {plan}: what is left of tonight's Stream plan, in order — "Among Us →
 * Preguntas". With nothing planned, a line that names it is left out whole,
 * the way {next} is with nothing scheduled.
 */
export function fillPlan(text, plan = getPlan()) {
  const left = (plan?.items || []).filter((i) => !i.done).map((i) => discord.sanitise(i.text));
  if (!left.length) return String(text ?? '').split('\n').filter((line) => !line.includes('{plan}')).join('\n');
  return String(text ?? '').replace(/\{plan\}/g, left.join(' → '));
}

/**
 * The post, from the settings and what Twitch says about the stream. Only the
 * role chosen here can be pinged: a stream title is the streamer's words, but
 * it still goes through a variable, and a title with "@everyone" in it must
 * not ping everybody.
 */
export function postFor(cfg, info) {
  const role = cfg.roleId === 'everyone' ? '@everyone' : cfg.roleId ? `<@&${cfg.roleId}>` : '';
  const streamer = info?.name || '';
  const fill = (text) => fillPlan(fillNext(text))
    .replace(/\{role\}/g, role)
    .replace(/\{streamer\}/g, discord.sanitise(streamer))
    .replace(/\{title\}/g, discord.sanitise(info?.title || ''))
    .replace(/\{game\}/g, discord.sanitise(info?.game || ''))
    .replace(/\{link\}/g, info?.url || '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  const embed = cfg.card ? {
    author: streamer ? `${streamer} · LIVE` : 'LIVE',
    title: info?.title || undefined,
    url: info?.url || undefined,
    description: info?.game ? `**${discord.sanitise(info.game)}**` : undefined,
    color: cfg.cardColor,
    image: info?.thumbnail || undefined,
  } : undefined;

  // A button to watch wherever the stream is.
  const watch = [
    info?.url ? { label: 'Twitch', url: info.url } : null,
    cfg.youtubeUrl ? { label: 'YouTube', url: cfg.youtubeUrl } : null,
    cfg.tiktokUrl ? { label: 'TikTok', url: cfg.tiktokUrl } : null,
  ].filter(Boolean);
  const components = watch.length
    ? [{ type: 1, components: watch.map((w) => ({ type: 2, style: 5, label: w.label, url: w.url })) }]
    : undefined;

  const allowed = cfg.roleId === 'everyone'
    ? { parse: ['everyone'] }
    : { parse: [], roles: cfg.roleId ? [cfg.roleId] : [] };
  return { content: fill(cfg.message), embed, components, allowed_mentions: allowed };
}

/** Wait for Twitch to say it is live, for a few minutes at most; then whatever it says. */
async function liveInfo(current) {
  let info = null;
  for (let i = 0; i < LIVE_CHECKS; i += 1) {
    try { info = await twitch.getLiveInfo(); } catch (err) { log.debug(`Twitch could not say: ${err.message}`); }
    if (!info || info.live) return info;
    await new Promise((r) => setTimeout(r, LIVE_EVERY_MS));
    if (current?.cancelled) return info;
  }
  return info;
}

/**
 * Post the announcement now. `test` posts it without waiting for Twitch to be
 * live: in the test channel when there is one, pinging nobody, and without
 * taking the place of the real one if a stream is on.
 */
export async function announce({ test = false, current = null } = {}) {
  const cfg = getAnnounce();
  const channelId = (test && getGreetings().testChannelId) || cfg.channelId;
  if (!channelId) throw refusal('announce_no_channel', 'choose a channel to announce in');
  const info = test ? await twitch.getLiveInfo().catch(() => null) : await liveInfo(current);
  // The stream stopped while this waited for Twitch: there is nothing to announce.
  if (current?.cancelled) return { cancelled: true };
  const post = postFor(cfg, info);
  if (!post.content && !post.embed) throw refusal('announce_empty', 'the announcement has nothing to say');
  const sent = await discord.sendMessage(channelId, post.content, post.embed, post.components, undefined, {
    allowed_mentions: test ? { parse: [] } : post.allowed_mentions,
    // One go-live, one post: tried again after an answer that got lost, Discord hands back the one it has.
    ...(current?.id ? { nonce: current.id, enforce_nonce: true } : {}),
  });
  if (!test) {
    if (current) current.posted = Boolean(sent?.id);
    store.set({ ...getAnnounce(), last: sent?.id ? { channelId, messageId: sent.id, at: Date.now(), test: false } : null });
    announceState();
  }
  log.info(`${test ? 'test ' : ''}announcement posted${info?.live ? '' : ' (Twitch did not say it was live)'}`);
  return { messageId: sent?.id, live: Boolean(info?.live) };
}

/**
 * The stream stopped: a minute later the recap goes up, or without one the
 * post is marked over, taken down or left.
 */
export function streamOver() {
  store.set({ ...getAnnounce(), overAt: Date.now() });
  finishSoon(overDelay);
}

function finishSoon(ms, left = AGAIN_TIMES, afterRestart = false) {
  clearTimeout(recapTimer);
  recapTimer = setTimeout(async () => {
    recapTimer = null;
    const cfg = getAnnounce();
    // Back on air while the app was closed, so nothing said it had started.
    if (afterRestart && obs.service.isStreaming()) { store.set({ ...cfg, overAt: null }); return; }
    try {
      await (cfg.recap?.enabled ? postRecap() : markOver(cfg));
    } catch (err) {
      log.warn(`could not ${cfg.recap?.enabled ? 'post the recap' : 'update the announcement'}: ${err.message}`);
      // Discord out of reach: later, unless a new stream has begun meanwhile.
      if (outOfReach(err) && left > 0 && getAnnounce().overAt && !recapTimer) { finishSoon(againMs, left - 1, afterRestart); return; }
    }
    if (!recapTimer) store.set({ ...getAnnounce(), overAt: null });
  }, ms);
  recapTimer.unref?.();
}

const outOfReach = (err) => Boolean(err.offline || err.status >= 500);

/** Closed or restarted within that minute: what was left to do is done now — unless the stream is on after all. */
function finishLeftOver() {
  const { overAt } = getAnnounce();
  if (!overAt) return;
  // Time for Discord, Twitch and OBS to connect first.
  finishSoon(Math.max(20_000, overAt + overDelay - Date.now()), AGAIN_TIMES, true);
}

/**
 * The recap: the go-live post turned into it, or a post of its own in the
 * announcement channel. A test goes to the test channel set on Welcome &
 * Goodbye, built from the stream so far, and never touches the go-live post.
 */
export async function postRecap({ test = false, now = Date.now() } = {}) {
  const cfg = getAnnounce();
  const t = getTally();
  const last = test ? null : cfg.last;
  const channelId = test ? (getGreetings().testChannelId || cfg.channelId) : cfg.channelId;
  if (!channelId && !last?.messageId) throw refusal('announce_no_channel', 'choose a channel to announce in');

  const [info, clips, vod] = await Promise.all([
    twitch.getLiveInfo().catch(() => null),
    cfg.recap.parts.clips ? twitch.clipsSince(t.startedAt).catch(() => []) : [],
    twitch.latestVod().catch(() => null),
  ]);
  const posted = last?.messageId ? await discord.getMessage(last.channelId, last.messageId).catch(() => null) : null;
  const card = recapCard(cfg.recap, t, {
    now,
    streamer: info?.name || '',
    title: info?.title || '',
    game: info?.game || '',
    clips,
    plan: recapOf(tonightsPlan(getPlan(), t.startedAt), t.endedAt || now),
    // Chapters: the stream as kept, with its plan and, once Twitch has it, its VOD — times are the VOD's.
    chapters: (() => {
      const s = sessions.withPlan(sessions.latest(), now);
      if (!s) return '';
      const ownVod = vod?.createdAt && Date.parse(vod.createdAt) >= s.startedAt - 10 * 60_000 ? vod : s.vod;
      return sessions.chaptersText({ ...s, ...(ownVod ? { vod: ownVod } : {}) });
    })(),
    next: nextStream(),
    image: posted?.embeds?.[0]?.image?.url,
    color: cfg.cardColor,
  }, discord.sanitise);
  const components = vod?.url ? [{ type: 1, components: [{ type: 2, style: 5, label: 'Ver el VOD', url: vod.url }] }] : [];
  // One of the messages written, when there are several (shared/pick-line.js).
  const content = fillNext(pickLine(cfg.overMessage || '')).trim();
  const quiet = { allowed_mentions: { parse: [] } };

  if (!test && cfg.recap.where === 'edit' && last?.messageId) {
    await discord.editMessage(last.channelId, last.messageId, content, card, components, quiet);
    store.set({ ...getAnnounce(), last: null });
    announceState();
    log.info('the go-live post is now the recap');
    return { ok: true, channelId: last.channelId, messageId: last.messageId, edited: true };
  }
  // A post of its own: the go-live one goes the way it is set to first.
  if (!test) await markOver(cfg);
  const sent = await discord.sendMessage(channelId, content, card, components.length ? components : undefined, undefined, test ? quiet : { ...quiet, nonce: `recap-${t.startedAt || now}`.slice(0, 25), enforce_nonce: true });
  log.info(`${test ? 'test ' : ''}recap posted`);
  return { ok: true, channelId, messageId: sent?.id, edited: false };
}

/**
 * The plan's steps started during this stream. A plan carried over from
 * another night keeps when its steps started then, and those are not tonight's
 * — "Among Us — 8 h" from yesterday. A minute's grace for a step started just
 * before going live. With no stream kept yet (a test), all of it.
 */
export function tonightsPlan(plan, startedAt) {
  if (!startedAt || !plan?.items) return plan;
  // Or counted live during it: a step carried on from an earlier stream is tonight's too, for what tonight added.
  return { ...plan, items: plan.items.filter((i) => typeof i.liveBase === 'number' || (typeof i.startedAt === 'number' && i.startedAt >= startedAt - 60_000)) };
}

/** Mark the post as over, take it down, or leave it. */
async function markOver(cfg) {
  const last = cfg.last;
  if (!last?.messageId) return;
  try {
    if (cfg.whenOver === 'keep') {
      // Left as it is, and no longer the one on the air.
    } else if (cfg.whenOver === 'delete') {
      await discord.deleteMessage(last.channelId, last.messageId);
    } else {
      // The card stays, greyed and captioned as over; the ping and the buttons go.
      const current = await discord.getMessage(last.channelId, last.messageId);
      const card = current?.embeds?.[0];
      await discord.editMessage(
        last.channelId, last.messageId, fillNext(pickLine(cfg.overMessage || '')).trim(),
        card ? { title: card.title, url: card.url, description: card.description, author: card.author?.name?.replace(' · LIVE', ' · OFFLINE'), color: '#4f545c', image: card.image?.url } : undefined,
        [], { allowed_mentions: { parse: [] } },
      );
    }
  } catch (err) {
    if (outOfReach(err)) throw err;
    log.warn(`could not update the announcement: ${err.message}`);
  }
  store.set({ ...getAnnounce(), last: null });
  announceState();
}

/** The announcement after its wait — and again every half minute while Discord cannot be reached, as long as the stream is on. */
function announceSoon(current, ms, left = AGAIN_TIMES) {
  pending = setTimeout(() => {
    pending = null;
    announce({ current }).catch((err) => {
      if (current.cancelled) return;
      if (outOfReach(err) && left > 0) {
        log.warn(`could not announce going live yet, trying again: ${err.message}`);
        announceSoon(current, againMs, left - 1);
        return;
      }
      log.warn(`could not announce going live: ${err.message}`);
    });
  }, ms);
}

function onEvent(event) {
  const cfg = getAnnounce();
  if (event?.type === 'obs_stream_started') {
    // Back on air within the minute: it is the same stream, still going — and already announced, if its post is up.
    const back = Boolean(recapTimer);
    clearTimeout(recapTimer);
    recapTimer = null;
    if (cfg.overAt) store.set({ ...getAnnounce(), overAt: null });
    const announced = cfg.last?.messageId && !cfg.last.test && (lastRun ? lastRun.posted : true);
    if (!cfg.enabled || !cfg.channelId || (back && announced)) return;
    clearTimeout(pending);
    if (run) run.cancelled = true;
    const current = { cancelled: false, id: `live-${Date.now()}` };
    run = current;
    announceSoon(current, cfg.delaySeconds * 1000);
    return;
  }
  if (event?.type === 'obs_stream_stopped') {
    // Stopped before it was announced: nothing to announce, and nothing to take down.
    if (pending) { clearTimeout(pending); pending = null; }
    if (run) { run.cancelled = true; lastRun = run; run = null; }
    streamOver();
  }
}

export function initAnnounce() {
  store = collection('discord_announce', DEFAULT_ANNOUNCE);
  initRecap();
  bus.on(EVENTS.EVENT, onEvent);
  finishLeftOver();
}

export function stopAnnounce() {
  clearTimeout(pending);
  pending = null;
  clearTimeout(recapTimer);
  recapTimer = null;
}

/** Tests only: shorter waits, in ms, after the stream stops and between tries. No arguments puts them back. */
export function waitsForTests({ over = RECAP_DELAY_MS, again = AGAIN_MS } = {}) {
  overDelay = over;
  againMs = again;
}
