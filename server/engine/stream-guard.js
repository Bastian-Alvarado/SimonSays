/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The stream guard: while OBS streams or records, it looks for what a
 * streamer cannot see from inside a game, and says so only when something is
 * wrong. A microphone nobody hears, a connection that drops frames, a
 * computer that cannot keep up, a disk about to fill, OBS gone.
 *
 * Everything comes from OBS: its sound levels as they arrive, and its own
 * numbers every few seconds. Both are asked for only while it is watching.
 *
 * What it finds goes out as `streamGuard`, for the docks and the home screen.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { cleanGuard, DEFAULT_GUARD, GUARD_WARNINGS, isQuiet, soundsQuiet } from '../../shared/stream-guard.js';

const log = createLogger('guard');

const ASK_EVERY_MS = 5_000;
/** Of the last six answers, how many must be bad to say it: one hitch as a game loads is not. All good, and it is over. */
const LAST = 6;
const BAD = 3;
/** Frames lost on the way out, and frames the computer never made, in percent. */
const DROPPED_PCT = 3;
const LAGGING_PCT = 2;
/** A voice, before OBS's own fader: what a muted microphone still hears. */
const TALK_DB = -45;
/** Any sound at all: a room, a breath. Below it the microphone is off or unplugged. */
const ALIVE_DB = -65;
/** Muted, or a fader all the way down. */
const NOTHING = 0.00001;
/** Seconds of talking into a muted microphone, of the last ten, before it is said; and how long it stays said after the last. */
const TALK_SECONDS = 4;
const MUTED_STAYS_MS = 20_000;
/** OBS not answering while live: a moment first, as it may be back at once. */
let goneAfterMs = 6_000;
/** What is said of a stream already over goes by itself. */
const OVER_MS = 30 * 60_000;
const TEST_MS = 15_000;

const MIC_KIND = /(wasapi|coreaudio|pulse|alsa|jack|sndio)_input_capture/;

let store = null;
let obs = null;
let avatarMic = () => '';
let place = () => ({ layout: null, layouts: [], types: [], scene: '' });
let askTimer = null;
let testTimer = null;
const timers = {};

let on = { stream: false, record: false };
/** Every warning now true, by id; and the ones put away until they stop being so. */
let active = {};
let hushed = new Set();
let testing = false;
let sent = '';
let samples = [];
let lastFrames = null;
let lastBytes = null;
let reconnecting = false;
/** The microphone, as heard: when anything was, when a voice was, and the seconds talked into a muted one. */
let ear = null;

export const getGuard = () => cleanGuard(store?.get());

const view = () => ({
  watching: on.stream || on.record,
  test: testing,
  list: GUARD_WARNINGS.filter((w) => active[w.id] && !hushed.has(w.id)).map((w) => ({ id: w.id, bad: w.bad, ...active[w.id] })),
});
function publish() {
  const value = view();
  const now = JSON.stringify(value);
  if (now === sent) return;
  sent = now;
  bus.emit(EVENTS.CONFIG, { key: 'streamGuard', value });
}

function warn(id, data = {}, now = Date.now()) {
  if (testing || !getGuard()[GUARD_WARNINGS.find((w) => w.id === id).group]) return;
  if (!active[id]) log.warn(`${id}${Object.keys(data).length ? ` ${JSON.stringify(data)}` : ''}`);
  active[id] = { since: active[id]?.since ?? now, ...data };
}
function clear(id) {
  if (testing) return;
  delete active[id];
  hushed.delete(id);
}
/** Not so just now, but nothing was put right: put away, it stays so. */
function pause(id) {
  if (!testing) delete active[id];
}

const watching = () => on.stream || on.record;

// ------------------------------------------------------------ the microphone

const dbOf = (mul) => (mul > 0 ? 20 * Math.log10(mul) : -100);
/** Loudest channel of an input: as it goes out, and before the fader and the mute. */
export function micLevels(input) {
  let out = 0;
  let raw = 0;
  for (const ch of Array.isArray(input?.inputLevelsMul) ? input.inputLevelsMul : []) {
    out = Math.max(out, Number(ch?.[1]) || 0);
    raw = Math.max(raw, Number(ch?.[2]) || 0);
  }
  return { out, raw };
}

/** The microphones listened to: the one chosen, the avatar's, or every one OBS has. */
function micNames(cfg) {
  const chosen = cfg.micName || avatarMic();
  if (chosen) return [chosen];
  return (obs?.sources?.() || []).filter((s) => MIC_KIND.test(s?.inputKind || '')).map((s) => s.inputName);
}

/** Whether nobody talks where the stream is now: by the layout on it, or by the OBS scene's name when it has none. */
function quietNow(cfg) {
  const { layout, layouts, types, scene } = place();
  return layout ? isQuiet(layout, layouts, types, cfg.quiet) : soundsQuiet(scene);
}

const freshEar = (now) => ({ heardAt: now, batchAt: now, second: 0, names: [], raw: 0, passed: false, blocked: '', talks: [], mutedMic: '', mutedTalkAt: 0 });

/*
  Twenty times a second, on what may be a phone: each batch only keeps the
  loudest, and everything else is worked out once a second.
*/
export function onMeters(inputs, now = Date.now()) {
  if (!watching()) return;
  // OBS stopped sending levels for a while: that time says nothing about the microphone.
  if (!ear || now - ear.batchAt > 3_000) ear = freshEar(now);
  ear.batchAt = now;

  for (const input of inputs || []) {
    if (!ear.names.includes(input?.inputName)) continue;
    const { out, raw } = micLevels(input);
    ear.raw = Math.max(ear.raw, raw);
    if (out > NOTHING && ear.mutedMic === input.inputName) ear.unmuted = true;
    // Each microphone on its own: a second one left open in the room is not the voice getting through.
    if (dbOf(raw) >= TALK_DB) { if (out > NOTHING) ear.passed = true; else ear.blocked = input.inputName; }
  }
  const second = Math.floor(now / 1000);
  if (second !== ear.second) eachSecond(second, now);
}

function eachSecond(second, now) {
  const cfg = getGuard();
  const names = cfg.mic ? micNames(cfg) : [];
  // No microphone known, or nobody talks here: nothing to judge, and the time does not count.
  if (!names.length || quietNow(cfg)) {
    ear = { ...freshEar(now), second, names };
    clear('muted'); clear('silent');
    publish();
    return;
  }
  if (dbOf(ear.raw) >= ALIVE_DB) ear.heardAt = now;
  if (ear.passed || ear.unmuted) {
    Object.assign(ear, { talks: [], mutedMic: '', mutedTalkAt: 0 });
    clear('muted');
  } else if (ear.blocked) {
    // A second of talking into a microphone that let nothing through.
    ear.talks.push(second);
    Object.assign(ear, { mutedMic: ear.blocked, mutedTalkAt: now });
  }
  ear.talks = ear.talks.filter((s) => second - s < 10);
  if (ear.talks.length >= TALK_SECONDS) warn('muted', {}, now);
  else if (now - ear.mutedTalkAt > MUTED_STAYS_MS) pause('muted');
  if (now - ear.heardAt >= cfg.silentMinutes * 60_000) warn('silent', {}, now);
  else clear('silent');
  Object.assign(ear, { second, names, raw: 0, passed: false, blocked: '', unmuted: false });
  publish();
}

// ------------------------------------------------------------- OBS's numbers

const pct = (skipped, total) => (total > 0 ? (skipped / total) * 100 : 0);

/** What OBS said of itself, against what it said the time before: its counts are since it was opened. */
export function onHealth(h, now = Date.now()) {
  if (!watching() || !h) return;
  const { stream, stats, record } = h;
  const frames = {
    sent: stream?.outputTotalFrames || 0, dropped: stream?.outputSkippedFrames || 0,
    drawn: stats?.renderTotalFrames || 0, undrawn: stats?.renderSkippedFrames || 0,
    made: stats?.outputTotalFrames || 0, unmade: stats?.outputSkippedFrames || 0,
  };
  const was = lastFrames;
  lastFrames = frames;
  if (was && Object.keys(frames).every((k) => frames[k] >= was[k])) {
    const d = (k) => frames[k] - was[k];
    samples.push({
      dropped: pct(d('dropped'), d('sent')),
      lagging: Math.max(pct(d('undrawn'), d('drawn')), pct(d('unmade'), d('made'))),
    });
    samples = samples.slice(-LAST);
  } else samples = [];

  for (const [id, limit, live] of [['dropped', DROPPED_PCT, on.stream], ['lagging', LAGGING_PCT, true]]) {
    const bad = samples.filter((s) => s[id] >= limit);
    if (!live || !bad.length) clear(id);
    else if (bad.length >= BAD || active[id]) warn(id, { percent: Math.max(1, Math.round(samples.reduce((n, s) => n + s[id], 0) / samples.length)) }, now);
  }

  // A stream that was already on when OBS was reached says so here.
  if (on.stream && stream) setReconnecting(Boolean(stream.outputReconnecting), now);

  const freeMb = Number(stats?.availableDiskSpace);
  const bytes = Number(record?.outputBytes) || 0;
  if (on.record && Number.isFinite(freeMb) && freeMb < getGuard().diskGb * 1024) {
    const perMs = lastBytes && bytes > lastBytes.bytes ? (bytes - lastBytes.bytes) / (now - lastBytes.at) : 0;
    const minutes = perMs > 0 ? Math.floor((freeMb * 1024 * 1024) / perMs / 60_000) : 0;
    warn('disk', { gb: Math.round(freeMb / 102.4) / 10, minutes }, now);
  } else clear('disk');
  // The rate since the recording was first seen, as a few seconds of it jump about.
  // Nor while it is held, which writes nothing.
  if (!on.record || record?.outputPaused) lastBytes = null;
  else if (!lastBytes || bytes < lastBytes.bytes) lastBytes = { bytes, at: now };
  publish();
}

function setReconnecting(is, now = Date.now()) {
  reconnecting = is;
  if (is) warn('reconnecting', {}, now); else clear('reconnecting');
}

async function ask() {
  try { onHealth(await obs.health()); } catch (err) { log.debug(`could not ask OBS how it is doing: ${err.message}`); }
}

// ------------------------------------------------------- watching, or not

/** Follow what is on: begin asking, or stop and forget. */
function follow(next, now = Date.now()) {
  const was = watching();
  const began = next.stream && !on.stream;
  on = next;
  if (began) { clear('cut'); clear('obs_gone'); }
  if (watching() !== was) {
    clearInterval(askTimer);
    askTimer = null;
    samples = []; lastFrames = null; lastBytes = null; ear = null;
    if (watching()) {
      ear = freshEar(now);
      askTimer = setInterval(ask, ASK_EVERY_MS);
      askTimer.unref?.();
      ask();
    } else for (const w of GUARD_WARNINGS) if (!['cut', 'obs_gone'].includes(w.id)) clear(w.id);
  }
  if (!on.stream) { setReconnecting(false); clear('dropped'); }
  wantMeters();
  publish();
}

/** Said of a stream that is over: it goes by itself, some time later. */
function over(id) {
  // A try-out does not hide a real one, which is said only once.
  if (testing) stopTest();
  warn(id);
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => { clear(id); publish(); }, OVER_MS);
  timers[id].unref?.();
}

function onOutput({ kind, state }) {
  if (kind === 'stream') {
    // OBS gave up on reconnecting: the stream ended and nobody ended it. Stopped by hand, it says STOPPING first.
    if (state === 'STOPPED' && reconnecting) over('cut');
    if (state === 'RECONNECTING') setReconnecting(true);
    else setReconnecting(false);
  }
  publish();
}

function onStatus(s) {
  if (s?.platform !== 'obs') return;
  if (s.status === 'connected') {
    clearTimeout(timers.gone);
    timers.gone = null;
    if (s.streamStatus || s.recordingStatus) {
      const next = { stream: Boolean(s.streamStatus?.active), record: Boolean(s.recordingStatus?.active) };
      clear('obs_gone');
      if (next.stream !== on.stream || next.record !== on.record) follow(next); else { wantMeters(); publish(); }
    }
    return;
  }
  // Gone while live. One that stopped first had said so, and `on` is off by now.
  if (watching() && !timers.gone && !active.obs_gone) {
    timers.gone = setTimeout(() => {
      timers.gone = null;
      if (!watching()) return;
      // Disconnected by hand in SimonSays: nothing went wrong.
      if (obs?.wanted?.() !== false) over('obs_gone');
      follow({ stream: false, record: false });
    }, goneAfterMs);
    timers.gone.unref?.();
  }
}

/** OBS sends sound levels only while somebody wants them. */
function wantMeters() {
  obs?.setMetersWanted?.(watching() && getGuard().mic, 'guard');
}

// ------------------------------------------------------------- from outside

export function setGuard(patch) {
  const next = cleanGuard(patch, getGuard());
  store.set(next);
  for (const w of GUARD_WARNINGS) if (!next[w.group]) clear(w.id);
  // Another microphone, or another place it may be quiet in: heard from here on.
  ear = null;
  bus.emit(EVENTS.CONFIG, { key: 'guardSettings', value: next });
  wantMeters();
  publish();
  return next;
}

/** Put one away: it comes back if it stops and happens again. */
export function hush(id) {
  if (testing) { stopTest(); return { ok: true }; }
  if (active[id]) hushed.add(id);
  publish();
  return { ok: true };
}

/** Two warnings that are not, to see where they show. */
export function test() {
  if (testing) return { ok: true };
  if (Object.keys(active).length) return { ok: false, why: 'busy' };
  testing = true;
  const since = Date.now();
  active = { muted: { since }, dropped: { since, percent: 8 } };
  testTimer = setTimeout(stopTest, TEST_MS);
  testTimer.unref?.();
  publish();
  return { ok: true };
}
function stopTest() {
  clearTimeout(testTimer);
  testing = false;
  active = {};
  hushed = new Set();
  publish();
}

export function control({ op, settings, id } = {}) {
  if (op === 'settings') return setGuard(settings);
  if (op === 'hush') return hush(id);
  if (op === 'test') return test();
  throw new Error(`unknown stream guard request ${op}`);
}

export const snapshot = () => ({ streamGuard: view(), guardSettings: getGuard() });

/** `mic` answers the avatar's microphone; `where` the layout on stream (null when not known), OBS's scene, and every layout and scene type. */
export function initStreamGuard({ obsService, mic, where }) {
  store = collection('stream_guard', DEFAULT_GUARD);
  obs = obsService;
  if (mic) avatarMic = mic;
  if (where) place = where;
  for (const [event, fn] of [['obs:meters', onMeters], ['obs:output', onOutput], [EVENTS.STATUS, onStatus]]) { bus.off(event, heard[event]); heard[event] = (e) => fn(e); bus.on(event, heard[event]); }
}
const heard = {};

export const _test = {
  state: view, follow, onOutput, onStatus,
  use: ({ obsService, mic, where, goneMs }) => { if (obsService) obs = obsService; if (mic) avatarMic = mic; if (where) place = where; if (goneMs) goneAfterMs = goneMs; },
  reset: () => {
    clearInterval(askTimer); Object.values(timers).forEach(clearTimeout); clearTimeout(testTimer);
    askTimer = null; timers.gone = null; testing = false; reconnecting = false;
    on = { stream: false, record: false }; active = {}; hushed = new Set(); samples = []; lastFrames = null; lastBytes = null; ear = null;
    wantMeters(); publish();
  },
};
