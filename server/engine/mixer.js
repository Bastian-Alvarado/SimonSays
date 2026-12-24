/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The dock's sound faders: every OBS source that makes sound, its volume,
 * its mute and how loud it is right now.
 *
 * Nothing is asked of OBS, and nothing sent, unless somebody has the faders
 * open: the levels are twenty messages a second from OBS, for a server that
 * may be a phone. Those looking are told apart by their connection (api/ws.js
 * passes it and sends them what `bus` says here):
 *
 *   mixer { state }    all of it, on opening and when a source comes or goes
 *   mixer { one }      one source's volume or mute, wherever it was changed
 *   mixer { levels }   [name, as it goes out, before the fader and the mute]
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import { cleanDb, inOrder, METER_FLOOR, soundKind } from '../../shared/mixer.js';
import { micLevels } from './stream-guard.js';

const log = createLogger('mixer');

/** OBS sends twenty a second; half of them move a bar just as well. */
const LEVELS_EVERY_MS = 95;
const MAX_HIDDEN = 200;
const RETRY_MS = 2_000;
/** The same levels again, for a dock just opened, or one whose connection was too slow for the last. */
const SAY_AGAIN_MS = 1_000;

let store = null;
let obs = null;
const watchers = new Set();

let connected = false;
/** OBS's sound sources, by name: { name, kind, db, muted }. Null until asked for. */
let sources = null;
/** The ones OBS is sending levels for: those in the scene on stream, and the ones in every scene. Null until it has said. */
let active = null;
let namesKey = '';
let asking = 0;
let retry = null;
let peaks = new Map();
let levelsAt = 0;
let levelsSent = '';
let saidAt = 0;

const say = (payload) => { if (watchers.size) bus.emit('mixer', payload); };
const hidden = () => { const list = store?.get()?.hidden; return Array.isArray(list) ? list : []; };

export function getState() {
  return {
    connected,
    ready: sources !== null,
    sources: inOrder([...(sources?.values() || [])]).map((s) => ({ ...s, active: !active || active.has(s.name), hidden: hidden().includes(s.name) })),
  };
}
const tellAll = () => say({ state: getState() });

/** Everything about them, from OBS. The last asked wins: a scene collection changing asks several times. */
async function load() {
  const mine = ++asking;
  try {
    const list = await obs.audioInputs();
    if (mine !== asking || !watchers.size) return;
    sources = new Map(list.map((s) => [s.name, { name: s.name, kind: soundKind(s.inputKind), db: s.db, muted: s.muted }]));
    tellAll();
  } catch (err) {
    if (mine !== asking || !watchers.size) return;
    log.debug(`could not read OBS's sound sources: ${err.message}`);
    // Busy changing scene collections, say: once more in a moment.
    clearTimeout(retry);
    retry = setTimeout(() => { if (watchers.size && connected && !sources) load(); }, RETRY_MS);
    retry.unref?.();
  }
}

function forget() {
  asking += 1;
  sources = null; active = null; namesKey = '';
  peaks = new Map(); levelsSent = '';
}

/** A connection opens the faders, or closes them (or goes). */
export function watch(who, on) {
  const had = watchers.size > 0;
  if (on) watchers.add(who); else watchers.delete(who);
  const has = watchers.size > 0;
  if (had !== has) {
    forget();
    connected = Boolean(obs?.isConnected?.());
    obs?.setMetersWanted?.(has, 'mixer');
    if (has && connected) load();
  }
  return getState();
}
export const watching = () => watchers;

function onMeters(inputs, now = Date.now()) {
  if (!watchers.size || !Array.isArray(inputs)) return;
  for (const input of inputs) {
    if (!input?.inputName) continue;
    const { out, raw } = micLevels(input);
    const was = peaks.get(input.inputName);
    peaks.set(input.inputName, was ? [Math.max(was[0], out), Math.max(was[1], raw)] : [out, raw]);
  }
  if (now - levelsAt < LEVELS_EVERY_MS) return;
  levelsAt = now;
  const names = [...peaks.keys()].sort();
  const key = JSON.stringify(names);
  if (!active || key !== JSON.stringify([...active])) {
    active = new Set(names);
    // Another scene, with other sources in it. One never heard of is asked for.
    if (sources) tellAll();
  }
  const db = (mul) => Math.round(Math.max(METER_FLOOR, mul > 0 ? 20 * Math.log10(mul) : METER_FLOOR));
  const levels = names.map((name) => [name, ...peaks.get(name).map(db)]);
  peaks = new Map();
  // Silence is said once a second, no more.
  const text = JSON.stringify(levels);
  if (text === levelsSent && now - saidAt < SAY_AGAIN_MS) return;
  levelsSent = text;
  saidAt = now;
  say({ levels });
}

function onChange({ name, ...what }) {
  const s = sources?.get(name);
  if (!s) return;
  Object.assign(s, what);
  say({ one: { name, db: s.db, muted: s.muted } });
}

/** One renamed in OBS keeps being hidden. */
function onRenamed({ from, to }) {
  if (hidden().includes(from)) store.set({ hidden: hidden().map((n) => (n === from ? to : n)) });
}

/** Another scene collection: the same names can have other volumes in it. */
function onCollection() {
  if (watchers.size && connected) load();
}

function onStatus(s) {
  if (s?.platform !== 'obs') return;
  const now = s.status === 'connected';
  // What was on its way to OBS is never answered: waited for, that fader would be stuck for good.
  if (!now) moving.clear();
  if (!watchers.size) return;
  if (now !== connected) {
    connected = now;
    forget();
    tellAll();
  }
  // What OBS has, as it was just read: asked about again when it is not what it was.
  if (!now || !s.sources?.length) return;
  const key = JSON.stringify(s.sources.map((x) => x.inputName));
  if (key === namesKey && sources) return;
  namesKey = key;
  load();
}

// ------------------------------------------------------------- from the dock

/*
  A finger on a fader sends many volumes a second. OBS is given one at a time
  for each source and, once it has taken it, the last that was asked for.
*/
const moving = new Map();
async function setVolume(name, db) {
  const now = moving.get(name);
  if (now) { now.next = db; return now.done; }
  const mine = { next: db };
  moving.set(name, mine);
  mine.done = (async () => {
    try {
      while (mine.next !== undefined) {
        const want = mine.next;
        mine.next = undefined;
        await obs.setVolumeDb(name, want);
      }
    } finally { if (moving.get(name) === mine) moving.delete(name); }
    return { ok: true };
  })();
  return mine.done;
}

export async function control({ op, name, db, muted, hidden: hide } = {}) {
  if (typeof name !== 'string' || !name) throw refusal('unknown_request', 'no sound source named');
  if (op === 'volume') {
    const want = cleanDb(db);
    if (want === null) throw refusal('unknown_request', 'that is not a volume');
    return setVolume(name, want);
  }
  if (op === 'mute') {
    // What it is to be, never "the other one": a screen a moment behind would open a microphone.
    await obs.setMuted(name, muted === true);
    return { ok: true };
  }
  if (op === 'hide') {
    const rest = hidden().filter((n) => n !== name);
    store.set({ hidden: hide === true ? [...rest, name].slice(-MAX_HIDDEN) : rest });
    tellAll();
    return { ok: true };
  }
  throw refusal('unknown_request', `no mixer op "${op}"`);
}

const heard = {};
export function initMixer({ obsService }) {
  store = collection('mixer', { hidden: [] });
  obs = obsService;
  for (const [event, fn] of [['obs:meters', (i) => onMeters(i)], ['obs:sound', onChange], ['obs:renamed', onRenamed], ['obs:collection', onCollection], [EVENTS.STATUS, onStatus]]) {
    if (heard[event]) bus.off(event, heard[event]);
    heard[event] = fn;
    bus.on(event, fn);
  }
}

export const _test = {
  onMeters, onStatus,
  use: (service) => { obs = service; },
  reset: () => { watchers.clear(); forget(); connected = false; levelsAt = 0; saidAt = 0; moving.clear(); },
};
