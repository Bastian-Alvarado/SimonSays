/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The panic button: when chat is attacked, everything the streamer set, at
 * once — Twitch's chat closed to strangers, no chat on stream, nothing read
 * aloud, alerts held, the chat filter on, and the stream on a safe scene.
 *
 * What is here (the chat on stream, reading, alerts, the filter) happens the
 * moment it is pressed; Twitch and OBS are asked together after that, and one
 * failing keeps none of the others back: it is said on the bar in the docks.
 *
 * Pressed again, it puts back what it changed and only that: what was already
 * on before, or has been changed by hand since, is left as it is. It outlives
 * a restart, since an attack does.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as twitch from '../platforms/twitch.js';
import * as obs from '../platforms/obs.js';
import * as omnilayer from './omnilayer.js';
import * as home from './home.js';
import * as speech from './speech.js';
import { alertGateState, controlAlerts, dropHeld, emptyPages } from './alert-gate.js';
import { connectPanic, getProtection } from './chat-protection.js';

const log = createLogger('panic');

/** A second press this soon is the same one, from a hand in a hurry: it must not undo it, though the button says "End it" by then. */
const SAME_PRESS_MS = 1_500;
/** After a restart, Twitch and OBS are given this long to connect before being asked anything. */
const CONNECT_MS = 20_000;
const OFF = { on: false, at: 0, by: '', chatFrom: 0, hideChat: false, filter: false, problems: [], was: {}, undo: {} };

const REAL = { twitch, obs, omnilayer, show: home.show, speech };
let api = REAL;
let store = null;
let layoutsNow = () => [];
/**
 * One thing at a time: put back only once all of it was done. `undo` is what
 * Twitch and OBS were asked, only ever read and changed in this line, so
 * pressing on, off and on again mixes nothing up.
 */
let line = Promise.resolve();

const state = () => ({ ...OFF, ...(store?.get() || {}) });
export const isOn = () => state().on;
/** As the pages get it. `chatFrom`: chat layers show nothing from before, so what was hidden does not come back. */
export const getPanic = () => { const { was, undo, ...shown } = state(); return shown; };
export const snapshot = () => ({ panic: getPanic() });

function set(patch) {
  store.set({ ...state(), ...patch });
  bus.emit(EVENTS.CONFIG, { key: 'panic', value: getPanic() });
}
function trouble(part, err) {
  log.warn(`${part}: ${err.message}`);
  set({ problems: [...state().problems.filter((p) => p.part !== part), { part, code: err.code || '', message: err.message, ...(err.vars ? { vars: err.vars } : {}) }] });
}
const queue = (fn) => { line = line.then(fn).catch((err) => log.error('the panic button failed:', err)); return line; };

const MODES = ['followersOnly', 'subscribersOnly', 'emoteOnly', 'slow'];

/** Twitch's chat modes: only those that are off, so none already stricter is loosened. */
async function tighten(modes) {
  const wanted = MODES.filter((m) => modes[m]);
  if (!wanted.length || !api.twitch.getCredentials().userId) return;
  // Not knowing how the chat is, nothing is touched: a week of following asked for would become ten minutes, and then none.
  const now = await api.twitch.getChatSettings().catch(() => api.twitch.getChatSettings());
  const turned = wanted.filter((m) => !now[m]);
  if (!turned.length) return;
  // Kept before asking, so stopping knows what to put back even if the answer is lost.
  set({ undo: { ...state().undo, modes: turned } });
  await api.twitch.updateChatSettings({
    ...Object.fromEntries(turned.map((m) => [m, true])),
    ...(turned.includes('followersOnly') ? { followersMinutes: modes.followersMinutes } : {}),
    ...(turned.includes('slow') ? { slowSeconds: modes.slowSeconds } : {}),
  });
}

async function loosen(turned) {
  if (!turned?.length) return;
  const now = await api.twitch.getChatSettings();
  const still = turned.filter((m) => now[m]);
  if (still.length) await api.twitch.updateChatSettings(Object.fromEntries(still.map((m) => [m, false])));
}

async function goSafe(goTo) {
  const [kind, id] = [goTo.slice(0, goTo.indexOf(':')), goTo.slice(goTo.indexOf(':') + 1)];
  const omni = api.omnilayer.getOmnilayer().enabled;
  const before = { layout: omni ? api.omnilayer.onAir()?.id || '' : '', scene: api.obs.currentScene() };
  const target = kind === 'type' ? layoutsNow().find((l) => l.sceneType === id)?.id : id;
  if (!target) throw refusal('panic_no_place', 'this profile has no layout of that kind');
  const moving = omni && (api.omnilayer.getOmnilayer().moving || api.omnilayer.getOmnilayer().stingerPlaying);
  // On it already, unless a switch away from it is under way.
  if (before.layout === target && !moving) return;
  set({ undo: { ...state().undo, place: { ...before, to: target } } });
  const shown = await api.show(target, layoutsNow());
  // OBS tells of its new scene a moment after it was asked.
  set({ undo: { ...state().undo, place: { ...before, to: target, toScene: shown?.scene || api.obs.currentScene() } } });
}

async function goBack(place) {
  if (!place) return;
  const omni = api.omnilayer.getOmnilayer().enabled;
  if (omni) {
    // Somebody has moved the stream since: that is where it stays.
    if (api.omnilayer.onAir()?.id !== place.to) return;
    if (place.layout) { await api.show(place.layout, layoutsNow()); return; }
  } else if (place.toScene && api.obs.currentScene() !== place.toScene) return;
  if (place.scene && place.scene !== api.obs.currentScene()) await api.obs.setScene(place.scene);
}

function hush(s) {
  if (s.speech) for (const op of ['clear', 'pause']) Promise.resolve(api.speech.control({ op })).catch((err) => log.warn(`reading did not stop: ${err.message}`));
  if (s.alerts) {
    // Those already waiting were there before the attack, and are kept.
    emptyPages();
    // The one on screen too; there is usually none.
    try { controlAlerts('skip'); } catch { /* nothing showing */ }
    controlAlerts('pause');
  }
}

export function start(by = '') {
  if (state().on) return { ok: true, on: true, already: true };
  const s = getProtection().panic;
  const was = { speechPaused: api.speech.snapshot().speech.paused, alertsPaused: alertGateState().paused, speech: s.speech, alerts: s.alerts };
  log.info(`panic button pressed${by ? ` by ${by}` : ''}`);
  set({ on: true, at: Date.now(), by, hideChat: s.hideChat, filter: s.filter, problems: [], was });
  hush(s);
  queue(() => Promise.all([
    tighten(s.modes).catch((err) => trouble('chat', err)),
    s.goTo ? goSafe(s.goTo).catch((err) => trouble('place', err)) : null,
  ]));
  return { ok: true, on: true };
}

export function stop(by = '') {
  if (!state().on) return { ok: true, on: false, already: true };
  log.info(`panic over${by ? `, says ${by}` : ''}`);
  const { was } = state();
  set({ on: false, by: '', chatFrom: Date.now(), hideChat: false, filter: false, problems: [] });
  if (was.speech) {
    // What was held is from the attack: it is not read now.
    api.speech.control({ op: 'clear' });
    if (!was.speechPaused) Promise.resolve(api.speech.control({ op: 'resume' })).catch((err) => log.warn(`reading did not go on: ${err.message}`));
  }
  if (was.alerts) {
    dropHeld((a) => /follow/.test(a?.config?.type || ''));
    if (!was.alertsPaused) controlAlerts('resume');
  }
  // What there is to put back is known once the start is through.
  queue(putBack);
  return { ok: true, on: false };
}

async function putBack() {
  const { undo } = state();
  await Promise.all([
    loosen(undo.modes).catch((err) => trouble('chat_back', err)),
    goBack(undo.place).catch((err) => trouble('place_back', err)),
  ]);
  set({ undo: {} });
}

export function control({ op } = {}, who = {}) {
  if (op === 'start') return start(who.name || '');
  if (op === 'toggle' && !state().on) return start(who.name || '');
  if (op === 'stop' || op === 'toggle') return state().on && Date.now() - state().at < SAME_PRESS_MS ? { ok: true, on: true, already: true } : stop(who.name || '');
  // What went wrong putting things back, read and done with.
  if (op === 'seen') { set({ problems: [] }); return { ok: true }; }
  throw refusal('unknown_request', `no panic op "${op}"`);
}

export function initPanic({ layouts, wait = CONNECT_MS } = {}) {
  store = collection('panic', OFF);
  if (layouts) layoutsNow = layouts;
  connectPanic(() => { const s = state(); return s.on && s.filter; });
  // Still under attack after a restart: reading and alerts start unpaused.
  if (state().on) hush(state().was);
  // Let go of, and the app closed before Twitch and OBS were put back.
  else if (Object.keys(state().undo).length) setTimeout(() => { if (!state().on) queue(putBack); }, wait).unref();
}

export const _test = {
  use: (next) => { api = { ...REAL, ...next }; },
  real: () => { api = REAL; },
  done: () => line,
  reset: () => { store.set(OFF); },
};
