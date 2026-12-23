/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Twitch's ad breaks, followed: when the next ones are, a warning before
 * them, and the countdown while they run.
 *
 * Twitch says when ads begin and never when they end, nor when their time is
 * changed: so while the stream is live it is asked for the schedule every
 * minute, and once more right before the warning, which is given only if the
 * ads are still coming. The end is counted from how long they said they were.
 *
 * What it knows goes out as `adBreaks`, for the ads layer, the dock's bar and
 * the Twitch screen; actions hear ad_soon, ad_started and ad_ended.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { onTwitchLive, twitchLive } from '../core/twitch-live.js';
import { refusal } from '../core/refusal.js';
import * as twitch from '../platforms/twitch.js';
import { AD_LENGTHS, cleanAds, DEFAULT_ADS, saidSeconds } from '../../shared/ad-breaks.js';
import { pickLine } from '../../shared/pick-line.js';
import { tell } from './moments.js';

const log = createLogger('ads');

const ASK_EVERY_MS = 60_000;
/** Asked again this long before the warning, so ads put off on Twitch are not announced. */
const CHECK_MS = 3_000;
/** The same ads, though Twitch's time for them moved a little between two answers. */
const SAME_MS = 60_000;
/** Longer than any ads Twitch runs. */
const LONGEST_S = 600;

let api = twitch;
let store = null;
const NONE = { nextAt: 0, seconds: 0, snoozes: 0, snoozeAt: 0, prerollFree: 0, running: null, error: '', test: false };
let state = { ...NONE };
let warnedFor = 0;
let askTimer = null;
let warnTimer = null;
let endTimer = null;
let testTimer = null;
let asked = 0;

export const getAds = () => cleanAds(store?.get());
export function setAds(patch) {
  const next = cleanAds(patch, getAds());
  store.set(next);
  bus.emit(EVENTS.CONFIG, { key: 'adSettings', value: next });
  plan();
  return next;
}

const publish = () => bus.emit(EVENTS.CONFIG, { key: 'adBreaks', value: state });
const set = (patch) => {
  const next = { ...state, ...patch };
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  publish();
};
const timer = (fn, ms) => { const t = setTimeout(fn, Math.min(ms, 2 ** 31 - 1)); t.unref?.(); return t; };

/** Say one of the lines in Twitch's chat, if it is turned on. */
function say(which, vars) {
  const line = getAds()[which];
  if (!line.chat || !line.message.trim()) return;
  const text = pickLine(line.message).replace(/\{(\w+)\}/g, (whole, k) => vars[k] ?? whole);
  Promise.resolve(api.say(text, { useBot: true })).catch((err) => log.warn(`could not say it in chat: ${err.message}`));
}

/** Set the clock for the next warning. */
function plan(now = Date.now()) {
  clearTimeout(warnTimer);
  if (state.test || state.running || !state.nextAt || state.nextAt <= now || Math.abs(state.nextAt - warnedFor) < SAME_MS) return;
  const at = state.nextAt - getAds().warnSeconds * 1000;
  warnTimer = timer(() => { warn().catch((err) => log.warn(`the ad warning failed: ${err.message}`)); }, Math.max(0, at - CHECK_MS - now));
}

async function warn() {
  // Asked again first: somebody may have put them off on Twitch. No answer leaves it at what was known.
  await ask({ planAfter: false });
  const now = Date.now();
  const left = state.nextAt - now;
  if (state.running || left <= 0 || Math.abs(state.nextAt - warnedFor) < SAME_MS) return;
  const early = left - getAds().warnSeconds * 1000;
  if (early > CHECK_MS + 1000) { plan(now); return; }
  clearTimeout(warnTimer);
  warnTimer = timer(announce, Math.max(0, early));
}

function announce() {
  const left = state.nextAt - Date.now();
  if (state.test || state.running || left <= 0) return;
  warnedFor = state.nextAt;
  // To the nearest five, so a clock a second off does not say "59 segundos".
  const seconds = Math.max(5, Math.round(left / 5000) * 5);
  say('soon', { time: saidSeconds(seconds), seconds: String(seconds), duration: saidSeconds(state.seconds) });
  tell('ad_soon', { platform: 'twitch', data: { seconds, time: saidSeconds(seconds), duration: saidSeconds(state.seconds), snoozes: state.snoozes } });
}

/** Ask Twitch for the schedule. Only while live: there is none otherwise. */
export async function ask({ planAfter = true } = {}) {
  if (state.test) return state;
  asked += 1;
  const mine = asked;
  try {
    const got = await api.adSchedule();
    // Went off, or a newer answer came, while this one was on its way.
    if (mine !== asked || state.test || !twitchLive().live) return state;
    set({ nextAt: got.nextAt, seconds: got.seconds, snoozes: got.snoozes, snoozeAt: got.snoozeAt, prerollFree: got.prerollFree, error: '' });
  } catch (err) {
    if (mine !== asked) return state;
    log.debug(`could not read the ad schedule: ${err.message}`);
    // Without permission there is nothing to know; a hiccup leaves what was known.
    if (err.why === 'scope' || err.why === 'affiliate') set({ ...NONE, running: state.running, error: err.why });
  }
  if (planAfter) plan();
  return state;
}

/** Ads began, for so many seconds. */
export function began({ seconds, startedAt = 0, automatic = false } = {}, { test = false } = {}) {
  const long = Math.min(LONGEST_S, Math.max(0, Math.round(Number(seconds) || 0)));
  if (!long) return;
  const now = Date.now();
  // Twitch's own clock, unless it and this one disagree by more than a delivery takes.
  const from = startedAt && startedAt <= now && now - startedAt < 30_000 ? startedAt : now;
  if (state.test && !test) stopTest();
  clearTimeout(warnTimer);
  clearTimeout(endTimer);
  set({ running: { startedAt: from, endsAt: from + long * 1000, seconds: long, automatic: Boolean(automatic) }, nextAt: 0 });
  endTimer = timer(() => ended({ test }), from + long * 1000 - now);
  if (test) return;
  log.info(`ads began: ${long} s${automatic ? '' : ', run by hand'}`);
  say('started', { duration: saidSeconds(long), seconds: String(long), time: saidSeconds(long) });
  tell('ad_started', { platform: 'twitch', data: { seconds: long, duration: saidSeconds(long), automatic: Boolean(automatic) } });
}

function ended({ test = false } = {}) {
  const was = state.running;
  if (!was) return;
  set({ running: null });
  if (test) { stopTest(); return; }
  say('ended', { duration: saidSeconds(was.seconds), seconds: String(was.seconds), time: saidSeconds(was.seconds) });
  tell('ad_ended', { platform: 'twitch', data: { seconds: was.seconds, duration: saidSeconds(was.seconds) } });
  if (twitchLive().live) ask();
}

/** The stream went off: no ads are coming, and whatever ran is not announced as over. */
function off() {
  asked += 1;
  [askTimer, warnTimer, endTimer, testTimer].forEach(clearTimeout);
  clearInterval(askTimer);
  askTimer = null;
  warnedFor = 0;
  // A try-out too: its own end was just called off.
  set({ ...NONE, error: state.error });
}

function follow() {
  clearInterval(askTimer);
  askTimer = setInterval(() => ask(), ASK_EVERY_MS);
  askTimer.unref?.();
  ask();
}

// ------------------------------------------------------------- done by hand

/** Why it did not work, for whoever asked in chat. */
export function whyNotAds(why) {
  switch (why) {
    case 'scope': return 'falta el permiso para los anuncios: hay que volver a conectar Twitch en SimonSays.';
    case 'affiliate': return 'los anuncios son solo para canales afiliados o socios.';
    case 'no_ads': return 'no hay anuncios programados que posponer.';
    case 'no_snoozes': return 'ya no quedan pospuestas por ahora.';
    case 'not_live': return 'solo se puede en directo.';
    case 'too_soon': return 'todavía no se pueden poner más anuncios.';
    default: return 'Twitch no respondió.';
  }
}

/** Put the next ads off by five minutes. { ok, nextAt, snoozes }, or { ok: false, why, error }. */
export async function snooze() {
  try {
    const got = await api.snoozeAds();
    asked += 1;
    set({ nextAt: got.nextAt || state.nextAt, snoozes: got.snoozes, snoozeAt: got.snoozeAt });
    plan();
    log.info('the next ads were put off by five minutes');
    return { ok: true, nextAt: state.nextAt, snoozes: got.snoozes };
  } catch (err) {
    return { ok: false, why: err.why || 'failed', error: err.message };
  }
}

/** Run ads now. Twitch says when they begin, as with any others. */
export async function runNow(seconds) {
  const long = AD_LENGTHS.includes(Number(seconds)) ? Number(seconds) : AD_LENGTHS[0];
  try {
    const got = await api.runAds(long);
    log.info(`asked Twitch for ${got.seconds} s of ads`);
    return { ok: true, ...got };
  } catch (err) {
    return { ok: false, why: err.why || 'failed', error: err.message };
  }
}

/** Ads that are not: fifteen seconds of warning and twenty of ads, on the layers only. */
export function test() {
  stopTest();
  if (state.running) return { ok: false, why: 'running' };
  clearTimeout(warnTimer);
  set({ test: true, nextAt: Date.now() + 15_000, seconds: 20 });
  testTimer = timer(() => began({ seconds: 20 }, { test: true }), 15_000);
  return { ok: true };
}
function stopTest() {
  clearTimeout(testTimer);
  if (!state.test) return;
  clearTimeout(endTimer);
  set({ ...NONE, error: state.error });
  if (twitchLive().live) ask();
}

const REFUSED = { scope: 'twitch_ads_scope', affiliate: 'twitch_affiliate', no_ads: 'no_ads_coming', no_snoozes: 'no_snoozes', not_live: 'not_live', too_soon: 'ads_too_soon' };

/** The dashboard's and the dock's requests, by their op. Running ads is the streamer's alone (api/ws.js). */
export async function control({ op, settings, seconds } = {}) {
  if (op === 'ads_settings') return setAds(settings);
  if (op === 'ads_test') return test();
  const done = op === 'ads_snooze' ? await snooze() : op === 'ads_run' ? await runNow(seconds) : null;
  if (!done) throw new Error(`unknown ads request ${op}`);
  if (!done.ok) throw refusal(REFUSED[done.why] || 'twitch_failed', done.error);
  return done;
}

export const snapshot = () => ({ adBreaks: state, adSettings: getAds() });

const onAds = (e) => began(e);
let stopFollowing = null;
export function initAdBreaks() {
  store = collection('ad_breaks', DEFAULT_ADS);
  bus.off('twitch:ads', onAds);
  bus.on('twitch:ads', onAds);
  stopFollowing?.();
  stopFollowing = onTwitchLive((s) => (s.live ? follow() : off()));
  if (twitchLive().live) follow();
}

export const _test = {
  use: (fake) => { api = fake || twitch; },
  warn, announce, ended, off, state: () => state,
  reset: () => { off(); state = { ...NONE }; },
};
