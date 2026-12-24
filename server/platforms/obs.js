/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * OBS Studio via obs-websocket v5.
 *
 * Moving this out of the browser fixes a real V2 bug as a side effect: a page
 * served over HTTPS cannot open a `ws://localhost` socket, which is why V2 had
 * a whole "insecure context" modal explaining the failure. The server has no
 * such restriction.
 *
 * Scene-item lookups are cached per (scene, source) because obs-websocket
 * requires resolving a numeric `sceneItemId` before most item operations, and
 * doing that on every step would double the round-trips.
 */

import OBSWebSocket, { EventSubscription } from 'obs-websocket-js';
import { collection } from '../core/store.js';
import { bus, EVENTS, normaliseEvent } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import { config } from '../config.js';

const log = createLogger('obs');

let obs = null;
let creds = null;
let status = 'disconnected';
let lastError = null;
let reconnectTimer = null;
let connectFailures = 0;

/*
  Whether anyone still wants a connection.

  disconnect() clears the retry timer, but it cannot cancel a connect that is
  already in flight, and a connect that is timing out rather than being refused
  can hang for a long time. When it finally failed, its own failure path
  scheduled a fresh retry — so pressing stop on a connection to an address that
  swallows packets put the status back to "connecting" a moment later, and
  there was no way out of it at all.

  Every retry now asks this first, so stopping means stopped.
*/
let wanted = false;

/*
  Every input's level, twenty times a second, for the PNGtuber microphone
  (engine/pngtuber.js), the stream guard (engine/stream-guard.js) and the
  dock's faders (engine/mixer.js). A high-volume event OBS only sends when
  asked, so it is asked for only while one of them wants it: a microphone is
  chosen, OBS is live, or the faders are open.
*/
const metersFor = new Set();
const subscriptions = () => EventSubscription.All | (metersFor.size ? EventSubscription.InputVolumeMeters : 0);

export function setMetersWanted(on, who = 'avatar') {
  const before = metersFor.size > 0;
  if (on) metersFor.add(who); else metersFor.delete(who);
  if (before === metersFor.size > 0) return;
  if (obs && status === 'connected') {
    obs.reidentify({ eventSubscriptions: subscriptions() }).catch((err) => log.debug(`could not change subscriptions: ${err.message}`));
  }
}

/**
 * Mirrors the shape the UI reads: `obsData.scenes[].sceneName`,
 * `obsData.sources[].inputName/.inputKind`, `obsData.currentScene`,
 * `obsData.obsVersion`, `obsData.streamStatus.active`,
 * `obsData.recordingStatus.active`, and `obsData.transitions[].transitionName`
 * for a scene step that names one.
 *
 * These are raw obs-websocket shapes on purpose — flattening scenes to plain
 * strings previously produced empty dropdowns, and omitting streamStatus /
 * recordingStatus crashed the Connections screen outright.
 */
const emptyState = () => ({
  scenes: [],
  sources: [],
  currentScene: '',
  obsVersion: '',
  streamStatus: { active: false },
  recordingStatus: { active: false },
  transitions: [],
});

let obsState = emptyState();

const itemIdCache = new Map(); // `${canvas}\u0000${scene}\u0000${source}` -> number (canvas '' is the main one)

export function initObs() {
  creds = collection('obs_credentials', {
    host: config.obs.host,
    port: config.obs.port,
    password: config.obs.password,
  });
  if (config.autoStart && config.obs.autoConnect) {
    connect().catch(() => { /* reported via status */ });
  }
}

function setStatus(next, error = null) {
  status = next;
  lastError = error;
  bus.emit(EVENTS.STATUS, { platform: 'obs', status, error: error?.message ?? null });
}

export const getStatus = () => ({ status, error: lastError?.message ?? null, ...obsState });
export const getCredentials = () => {
  const c = creds.get();
  // When it was last reached: OBS closed is still OBS set up, for the Guides.
  return { host: c.host, port: c.port, hasPassword: Boolean(c.password), lastConnectedAt: Number(c.lastConnectedAt) || 0 };
};
export const setCredentials = (patch) => creds.set({ ...creds.get(), ...patch });

export async function connect() {
  await disconnect();
  // disconnect() clears this; asking to connect is what sets it again.
  wanted = true;
  const c = creds.get();

  obs = new OBSWebSocket();
  setStatus('connecting');

  try {
    await obs.connect(`ws://${c.host}:${c.port}`, c.password || undefined, { eventSubscriptions: subscriptions() });
    // Stopped while this was in flight: nobody wants what just arrived.
    if (!wanted) { await disconnect(); return; }
    setStatus('connected');
    connectFailures = 0;
    creds.set({ ...creds.get(), lastConnectedAt: Date.now() });
    log.info(`connected to ${c.host}:${c.port}`);

    wireEvents();
    await refreshState();
  } catch (err) {
    /*
      Stopped while this was in flight.

      A connect that is timing out fails long after the person gave up on it,
      and letting that failure set the status would report an error for
      something they cancelled on purpose — over the top of the disconnected
      status they asked for.
    */
    if (!wanted) throw err;
    setStatus('error', err);

    // obs-websocket often throws with an empty `message`, which produced the
    // useless "connect failed: " line in V3's first cut. Fall back to the
    // error code so the log actually says something.
    const why = err.message || err.code || 'OBS is not reachable (is it running with the WebSocket server enabled?)';

    // OBS simply not being open is the normal case, not an emergency. Say it
    // once, then drop to debug so the log isn't a wall of red every 15s.
    if (connectFailures === 0) log.warn(`not connected — ${why}. Will keep retrying quietly.`);
    else log.debug(`reconnect attempt ${connectFailures} failed: ${why}`);
    connectFailures += 1;

    scheduleReconnect();
    throw err;
  }
}

export async function disconnect() {
  wanted = false;
  clearTimeout(reconnectTimer);
  itemIdCache.clear();
  videoCache = null;
  if (obs) outputsUnheard();
  obsState = emptyState();
  if (obs) {
    obs.removeAllListeners();
    try { await obs.disconnect(); } catch { /* already down */ }
    obs = null;
  }
  setStatus('disconnected');
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  // Asked to stop, by someone who could not cancel the attempt in flight.
  if (!wanted) return;
  // Back off from 15s toward 2min so a machine without OBS installed isn't
  // reconnecting forever at full rate.
  const delay = Math.min(15_000 * Math.max(1, connectFailures), 120_000);
  reconnectTimer = setTimeout(() => connect().catch(() => {}), delay);
}

/** Whether the stream and the recording are on, as last heard: what a "stopped" is told apart by. */
const on = { stream: false, record: false };
/** Said to be stopping, and not yet to have stopped. */
const stopping = { stream: false, record: false };

/**
 * What an OBS output event means. OBS sends one for every step of the way —
 * starting, stopping, reconnecting, paused — with outputActive false on all of
 * those, so it is its state that says: a stream about to start has not
 * stopped, nor has one reconnecting, and a paused recording is still one.
 * `event` is 'started' or 'stopped' the one time it is so. A start that failed
 * ends in "stopped" with nothing ever on: that is no stream ended.
 */
export function outputChange({ outputActive, outputState }, was) {
  const state = String(outputState || '').replace('OBS_WEBSOCKET_OUTPUT_', '') || (outputActive ? 'STARTED' : 'STOPPED');
  const active = state === 'STOPPED' ? false : ['STARTED', 'RECONNECTING', 'RECONNECTED', 'PAUSED', 'RESUMED'].includes(state) || was;
  return { state, active, event: state === 'STARTED' ? 'started' : state === 'STOPPED' && was ? 'stopped' : '' };
}

function outputChanged(kind, payload) {
  const { state, active, event } = outputChange(payload, on[kind]);
  on[kind] = active;
  stopping[kind] = state === 'STOPPING';
  // A recording held is still one, and says so: a deck button is lit by it.
  if (kind === 'stream') obsState.streamStatus = { active };
  else obsState.recordingStatus = { active, paused: active && state === 'PAUSED' };
  bus.emit('obs:output', { kind, state });
  bus.emit(EVENTS.STATUS, { platform: 'obs', status, error: null, ...obsState });
  if (event) {
    bus.emit(EVENTS.EVENT, normaliseEvent({
      type: `obs_${kind === 'stream' ? 'stream' : 'recording'}_${event}`, platform: 'obs', user: 'OBS', data: {},
    }));
  }
}

/**
 * OBS cannot be heard any more. One it had said was stopping has stopped:
 * closing OBS while live cuts it off before it says so. Any other is not
 * known, and is asked for again on connecting.
 */
function outputsUnheard() {
  for (const kind of ['stream', 'record']) {
    if (stopping[kind]) outputChanged(kind, { outputActive: false });
    on[kind] = false;
  }
}

/** For the tests: the events as OBS sends them, and the connection going. */
export const _test = { outputChanged, outputsUnheard };

function wireEvents() {
  obs.on('InputVolumeMeters', ({ inputs }) => bus.emit('obs:meters', inputs));

  obs.on('ConnectionClosed', () => {
    log.warn('connection closed');
    outputsUnheard();
    setStatus('disconnected');
    itemIdCache.clear();
    videoCache = null;
    scheduleReconnect();
  });

  obs.on('CurrentProgramSceneChanged', ({ sceneName }) => {
    obsState.currentScene = sceneName;
    bus.emit(EVENTS.STATUS, { platform: 'obs', status, error: null, ...obsState });
    // V2 convention: the scene name travels in the `user` field.
    bus.emit(EVENTS.EVENT, normaliseEvent({
      type: 'obs_scene_changed', platform: 'obs', user: sceneName, data: { sceneName },
    }));
  });

  obs.on('StreamStateChanged', (payload) => outputChanged('stream', payload));
  obs.on('RecordStateChanged', (payload) => outputChanged('record', payload));

  // A transition finishing, and a media source reaching its end: what a switch with a stinger waits for.
  obs.on('SceneTransitionEnded', ({ transitionName }) => bus.emit('obs:transition-ended', transitionName));
  obs.on('MediaInputPlaybackEnded', ({ inputName }) => bus.emit('obs:media-ended', inputName));
  /*
    A transition picked in OBS — the moment one just made there shows up, as
    OBS sends nothing when one is added: the list a scene step chooses from,
    fresh. Not for the swaps a switch naming one makes itself.
  */
  obs.on('CurrentSceneTransitionChanged', () => { if (!swapping) refreshState().catch(() => {}); });

  obs.on('SceneItemCreated', () => itemIdCache.clear());
  obs.on('SceneItemRemoved', () => itemIdCache.clear());
  obs.on('SceneListChanged', () => { itemIdCache.clear(); refreshState().catch(() => {}); });
  obs.on('InputCreated', () => refreshState().catch(() => {}));
  obs.on('InputRemoved', () => refreshState().catch(() => {}));
  // Renamed in OBS: every list that names it would go on offering one that is gone.
  obs.on('InputNameChanged', ({ oldInputName, inputName }) => { bus.emit('obs:renamed', { from: oldInputName, to: inputName }); itemIdCache.clear(); refreshState().catch(() => {}); });
  // Another scene collection: other scenes and sources, and other volumes for the ones with the same name.
  obs.on('CurrentSceneCollectionChanged', () => { itemIdCache.clear(); refreshState().then(() => bus.emit('obs:collection')).catch(() => {}); });
  // Its sound, wherever it was changed: here, in OBS, by an action.
  obs.on('InputVolumeChanged', ({ inputName, inputVolumeDb }) => bus.emit('obs:sound', { name: inputName, db: volumeOf(inputVolumeDb) }));
  obs.on('InputMuteStateChanged', ({ inputName, inputMuted: muted }) => bus.emit('obs:sound', { name: inputName, muted: Boolean(muted) }));
}

/** Pull everything the UI renders. Each call is independent so one failure
 *  (e.g. no replay buffer configured) does not blank the rest. */
async function refreshState() {
  const next = emptyState();

  const results = await Promise.allSettled([
    obs.call('GetSceneList'),
    obs.call('GetInputList'),
    obs.call('GetVersion'),
    obs.call('GetStreamStatus'),
    obs.call('GetRecordStatus'),
    obs.call('GetSceneTransitionList'),
  ]);

  const [scenes, inputs, version, stream, record, transitions] = results;

  if (scenes.status === 'fulfilled') {
    next.scenes = scenes.value.scenes ?? [];
    next.currentScene = scenes.value.currentProgramSceneName ?? '';
  }
  if (inputs.status === 'fulfilled') next.sources = inputs.value.inputs ?? [];
  if (version.status === 'fulfilled') next.obsVersion = version.value.obsVersion ?? '';
  if (stream.status === 'fulfilled') next.streamStatus = { active: Boolean(stream.value.outputActive) };
  if (record.status === 'fulfilled') next.recordingStatus = { active: Boolean(record.value.outputActive), paused: Boolean(record.value.outputPaused) };
  if (transitions.status === 'fulfilled') {
    next.transitions = (transitions.value.transitions ?? []).map((tr) => ({ transitionName: tr.transitionName, transitionKind: tr.transitionKind }));
  }

  for (const r of results) {
    if (r.status === 'rejected') log.debug('OBS state query failed:', r.reason?.message);
  }

  // On, if OBS says so; off is for its "stopped" to say, or that would have nothing to have stopped.
  on.stream ||= next.streamStatus.active;
  on.record ||= next.recordingStatus.active;

  obsState = next;
  bus.emit(EVENTS.STATUS, { platform: 'obs', status, error: null, ...obsState });
}

function ensure() {
  if (!obs || status !== 'connected') throw refusal('obs_offline', 'OBS is not connected');
  return obs;
}

/** A scene item's id, in the main canvas or — with `canvasUuid` — in another one, such as the vertical canvas. */
async function itemId(sceneName, sourceName, canvasUuid = '') {
  const key = `${canvasUuid}\u0000${sceneName}\u0000${sourceName}`;
  if (itemIdCache.has(key)) return itemIdCache.get(key);

  const { sceneItemId } = await ensure().call('GetSceneItemId', { sceneName, sourceName, ...(canvasUuid ? { canvasUuid } : {}) });
  itemIdCache.set(key, sceneItemId);
  return sceneItemId;
}

// ------------------------------------------------------------------ actions

/*
  The longest a switch keeps OBS on a transition it was asked for, waiting
  for OBS to say it finished, before putting the usual one back anyway. A
  stinger runs a few seconds; this only matters when the end never comes.
*/
export const TRANSITION_WAIT = { maxMs: 10_000 };

/** Resolves on the first `event` whose payload `match` accepts, or after `ms`; true if it came. */
function heard(event, match, ms) {
  return new Promise((resolve) => {
    let off = () => {};
    const timer = setTimeout(() => { off(); resolve(false); }, ms);
    off = bus.on(event, (payload) => {
      if (!match(payload)) return;
      clearTimeout(timer);
      off();
      resolve(true);
    });
  });
}

/*
  Switch scene, with whatever transition OBS has selected — or, with
  `transition`, with that one for this switch only: a stinger for one
  command, while every other switch keeps the streamer's usual. OBS has no
  way to name a transition for a single switch, so it is selected, the scene
  switched, and the usual one put back once OBS says the transition ended.
  Switching to the scene already on air changes nothing, so there is no
  transition to wait for and none is selected.
*/
export async function setScene(sceneName, { transition = '' } = {}) {
  const o = ensure();
  if (!transition) {
    await o.call('SetCurrentProgramScene', { sceneName });
    return;
  }
  // One at a time: a second switch reading "the usual" mid-swap would read the first one's stinger, and put that back.
  const turn = swaps.then(() => switchWith(o, sceneName, transition));
  swaps = turn.catch(() => {});
  return turn;
}

/** Switches naming a transition, run one after the other; and whether one is swapping OBS's transition now. */
let swaps = Promise.resolve();
let swapping = false;

async function switchWith(o, sceneName, transition) {
  const { currentSceneTransitionName: usual } = await o.call('GetSceneTransitionList');
  const onAir = obsState.currentScene || (await o.call('GetCurrentProgramScene')).currentProgramSceneName;
  if (usual === transition || onAir === sceneName) {
    await o.call('SetCurrentProgramScene', { sceneName });
    return;
  }
  swapping = true;
  try {
    await o.call('SetCurrentSceneTransition', { transitionName: transition });
    const ended = heard('obs:transition-ended', () => true, TRANSITION_WAIT.maxMs);
    await o.call('SetCurrentProgramScene', { sceneName });
    await ended;
  } finally {
    if (usual && obs === o && status === 'connected') {
      await o.call('SetCurrentSceneTransition', { transitionName: usual }).catch((err) => log.warn(`could not put the transition back to ${usual}: ${err.message}`));
    }
    swapping = false;
  }
}

/*
  A media source played from the top, shown in its scene first: a stinger
  that lives in OBS, played by Omnilayer (engine/omnilayer.js). Answers how
  long it runs, in ms, when OBS knows yet — 0 when it does not.
*/
export async function playMedia(sceneName, inputName) {
  const scene = await sceneOrOnAir(sceneName);
  const id = await itemId(scene, inputName);
  const o = ensure();
  await o.call('SetSceneItemEnabled', { sceneName: scene, sceneItemId: id, sceneItemEnabled: true });
  try {
    await o.call('TriggerMediaInputAction', { inputName, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART' });
  } catch (err) {
    // Not something that plays (a capture chosen by mistake): hidden again, not left over the stream.
    await o.call('SetSceneItemEnabled', { sceneName: scene, sceneItemId: id, sceneItemEnabled: false }).catch(() => {});
    throw err;
  }
  try {
    const { mediaDuration } = await o.call('GetMediaInputStatus', { inputName });
    return Number(mediaDuration) > 0 ? Number(mediaDuration) : 0;
  } catch {
    return 0;
  }
}

/** Resolves when a media source reaches its end, or after `ms`; true if it did. */
export const mediaEnded = (inputName, ms) => heard('obs:media-ended', (name) => name === inputName, ms);

/*
  The scene a step names, or the one on air when it names none. A Show/Hide
  step's editor never had a scene to pick, so every one was saved without
  one and OBS refused to find the source; and with Omnilayer the scene on air
  is the one there is.
*/
async function sceneOrOnAir(sceneName) {
  if (sceneName) return sceneName;
  if (obsState.currentScene) return obsState.currentScene;
  const { currentProgramSceneName } = await ensure().call('GetCurrentProgramScene');
  return currentProgramSceneName;
}

export async function setSourceVisible(sceneName, sourceName, visible) {
  const scene = await sceneOrOnAir(sceneName);
  const id = await itemId(scene, sourceName);
  await ensure().call('SetSceneItemEnabled', { sceneName: scene, sceneItemId: id, sceneItemEnabled: visible });
}

/*
  The toggles: one press turns it on, the next turns it off — a !blur that
  blurs and unblurs, instead of a command for each. Each asks OBS where it is
  now rather than remembering, because a scene change, another action or a
  click in OBS may have moved it since. Each answers what it is now.
*/
export async function toggleSourceVisible(sceneName, sourceName) {
  const scene = await sceneOrOnAir(sceneName);
  const id = await itemId(scene, sourceName);
  const o = ensure();
  const { sceneItemEnabled } = await o.call('GetSceneItemEnabled', { sceneName: scene, sceneItemId: id });
  await o.call('SetSceneItemEnabled', { sceneName: scene, sceneItemId: id, sceneItemEnabled: !sceneItemEnabled });
  return !sceneItemEnabled;
}

export async function toggleFilter(sourceName, filterName) {
  const o = ensure();
  const { filterEnabled } = await o.call('GetSourceFilter', { sourceName, filterName });
  await o.call('SetSourceFilterEnabled', { sourceName, filterName, filterEnabled: !filterEnabled });
  return !filterEnabled;
}

/** OBS has a toggle of its own for this one, which answers what it is now. */
export async function toggleMuted(inputName) {
  const { inputMuted } = await ensure().call('ToggleInputMute', { inputName });
  return inputMuted;
}

export async function setText(inputName, text) {
  await ensure().call('SetInputSettings', { inputName, inputSettings: { text: String(text ?? '') } });
}

export async function setFilterEnabled(sourceName, filterName, filterEnabled) {
  await ensure().call('SetSourceFilterEnabled', { sourceName, filterName, filterEnabled });
}

export async function setVolumeDb(inputName, inputVolumeDb) {
  await ensure().call('SetInputVolume', { inputName, inputVolumeDb });
}

export async function setMuted(inputName, inputMuted) {
  await ensure().call('SetInputMute', { inputName, inputMuted });
}

export async function saveReplayBuffer() {
  await ensure().call('SaveReplayBuffer');
}

/**
 * End the stream, if one is going. Answers whether it stopped one.
 *
 * Asked of OBS rather than read from the state kept here, which is only as
 * fresh as the last event OBS sent. And nothing to stop is not a failure: a
 * "goodnight" command said twice, or after the stream already ended, should
 * simply do nothing — OBS itself would refuse it with an error.
 */
export async function stopStream() {
  const o = ensure();
  const { outputActive } = await o.call('GetStreamStatus');
  if (!outputActive) return false;
  await o.call('StopStream');
  return true;
}

/** How long OBS has to say it has done it. */
export const OUTPUT_WAIT = { streamMs: 20_000, recordMs: 8_000, pauseMs: 3_000 };

/** Ask OBS for something, and whether it then said one of `good` happened: false if it said one of `bad`, or nothing. */
async function askOutput(kind, ask, good, bad, ms) {
  let state = '';
  const told = heard('obs:output', (e) => {
    if (e.kind !== kind || !(good.includes(e.state) || bad.includes(e.state))) return false;
    state = e.state;
    return true;
  }, ms);
  await ask();
  await told;
  return good.includes(state);
}

/**
 * Start the stream, unless one is going. Answers whether it started one, once
 * OBS is sending it: OBS says yes to the request before it has tried, and what
 * comes after in the action is for a stream that is on.
 */
export async function startStream(o = ensure()) {
  const { outputActive } = await o.call('GetStreamStatus');
  if (outputActive) return false;
  if (!(await askOutput('stream', () => o.call('StartStream'), ['STARTED'], ['STOPPED'], OUTPUT_WAIT.streamMs))) {
    throw refusal('obs_stream_no_start', 'OBS did not start the stream: it may be asking something, or have no stream key');
  }
  return true;
}

/**
 * The recording: 'start', 'stop', 'toggle' (one or the other), 'pause',
 * 'resume' or 'pause_toggle'. Asked of OBS as it stands now. Answers what it
 * did — 'started', 'stopped', 'paused', 'resumed' — or '' when there was
 * nothing to do. Starting one that is paused goes on with it.
 */
export async function record(op, o = ensure()) {
  const { outputActive, outputPaused } = await o.call('GetRecordStatus');
  const does = op === 'toggle' ? (outputActive ? 'stop' : 'start') : op === 'pause_toggle' ? (outputPaused ? 'resume' : 'pause') : op;
  if (does === 'stop') {
    if (!outputActive) return '';
    if (!(await askOutput('record', () => o.call('StopRecord'), ['STOPPED'], [], OUTPUT_WAIT.recordMs))) throw refusal('obs_record_no_stop', 'OBS did not say the recording stopped');
    return 'stopped';
  }
  if (does === 'pause') {
    if (!outputActive || outputPaused) return '';
    // OBS says yes, and does nothing, when the recording shares the stream's encoder.
    if (!(await askOutput('record', () => o.call('PauseRecord'), ['PAUSED'], ['STOPPED'], OUTPUT_WAIT.pauseMs))) throw refusal('obs_record_no_pause', 'OBS did not pause: it cannot when the recording uses the same encoder as the stream');
    return 'paused';
  }
  if (outputActive && outputPaused) {
    if (!(await askOutput('record', () => o.call('ResumeRecord'), ['RESUMED'], ['STOPPED'], OUTPUT_WAIT.pauseMs))) throw refusal('obs_record_no_resume', 'OBS did not resume the recording');
    return 'resumed';
  }
  if (does !== 'start' || outputActive) return '';
  if (!(await askOutput('record', () => o.call('StartRecord'), ['STARTED'], ['STOPPED'], OUTPUT_WAIT.recordMs))) throw refusal('obs_record_no_start', 'OBS did not start recording: check the recording folder and the free space');
  return 'started';
}

/**
 * Whether OBS is sending the stream, asked of OBS now (engine/stream-sessions.js
 * checks a stream it thinks is on): true or false, or null when OBS cannot be
 * reached to say.
 */
export async function streamingNow() {
  if (!isConnected()) return null;
  const { outputActive } = await ensure().call('GetStreamStatus');
  return Boolean(outputActive);
}

export async function setBrowserUrl(inputName, url) {
  await ensure().call('SetInputSettings', { inputName, inputSettings: { url } });
}

export async function setTransform(sceneName, sourceName, { positionX, positionY, scale, rotation }) {
  const id = await itemId(sceneName, sourceName);
  const sceneItemTransform = {};
  if (positionX !== undefined) sceneItemTransform.positionX = Number(positionX);
  if (positionY !== undefined) sceneItemTransform.positionY = Number(positionY);
  if (rotation !== undefined) sceneItemTransform.rotation = Number(rotation);
  if (scale !== undefined) {
    sceneItemTransform.scaleX = Number(scale);
    sceneItemTransform.scaleY = Number(scale);
  }
  if (Object.keys(sceneItemTransform).length === 0) return;
  await ensure().call('SetSceneItemTransform', { sceneName, sceneItemId: id, sceneItemTransform });
}

// ------------------------------------------------------------------ omnilayer

/*
  OBS's own canvas, which a layout's pixels are scaled to: a layout is drawn
  at 1920x1080 and OBS may be running at 1280x720. Asked once a connection.
*/
let videoCache = null;

export async function videoSize() {
  if (videoCache) return videoCache;
  const v = await ensure().call('GetVideoSettings');
  videoCache = { width: v.baseWidth, height: v.baseHeight };
  return videoCache;
}

/*
  OBS's alignment flags: left 1, right 2, top 4, bottom 8, none for centre.
  A slot is a box from its top left; the picture sits in its middle.
*/
const TOP_LEFT = 5;
const CENTRE = 0;

/** How a source fills its box: whole inside it, stretched to it, or filling it with the overflow cropped. */
const BOUNDS = { fit: 'OBS_BOUNDS_SCALE_INNER', stretch: 'OBS_BOUNDS_STRETCH', fill: 'OBS_BOUNDS_SCALE_OUTER' };

/**
 * Put a source in a box and show it: at the box's top left, scaled to fit
 * inside it (or stretched to it, or filling it with what overflows cut off —
 * a wide game in a tall vertical box), with its edges cropped first. Bounds
 * rather than a scale, so the size is the box's whatever the source's own
 * resolution is — a game capture that changes resolution mid-stream still
 * fills the same box. `canvasUuid` places it in a scene of another canvas,
 * the vertical one.
 */
export async function placeSource(sceneName, sourceName, { x, y, width, height, fit = 'fit', crop = {} }, canvasUuid = '') {
  const id = await itemId(sceneName, sourceName, canvasUuid);
  const where = { sceneName, sceneItemId: id, ...(canvasUuid ? { canvasUuid } : {}) };
  await ensure().call('SetSceneItemTransform', {
    ...where,
    sceneItemTransform: {
      positionX: Number(x) || 0,
      positionY: Number(y) || 0,
      rotation: 0,
      alignment: TOP_LEFT,
      boundsType: BOUNDS[fit] || BOUNDS.fit,
      boundsAlignment: CENTRE,
      boundsWidth: Math.max(1, Number(width) || 1),
      boundsHeight: Math.max(1, Number(height) || 1),
      // Cut to the box when it fills it, and never otherwise, so a slot set back to fit shows all of it again.
      cropToBounds: fit === 'fill',
      cropTop: Number(crop.top) || 0,
      cropRight: Number(crop.right) || 0,
      cropBottom: Number(crop.bottom) || 0,
      cropLeft: Number(crop.left) || 0,
    },
  });
  await ensure().call('SetSceneItemEnabled', { ...where, sceneItemEnabled: true });
}

// ------------------------------------------------------------------ canvases

/*
  OBS's other canvases (OBS 31.1 and later, obs-websocket 5.7): the vertical
  one SE.Live or Aitum Vertical adds, with scenes of its own. None from an OBS
  too old to say — `supported` false, not an error, since a stream without a
  vertical canvas is the usual thing.
*/
export async function canvases() {
  let list;
  try {
    ({ canvases: list } = await ensure().call('GetCanvasList'));
  } catch (err) {
    // 204: a request this obs-websocket does not know.
    if (err?.code === 204 || /unknown request/i.test(err?.message || '')) return { supported: false, canvases: [] };
    throw err;
  }
  return {
    supported: true,
    canvases: (list || [])
      .filter((c) => !c?.canvasFlags?.MAIN)
      .map((c) => ({
        uuid: String(c.canvasUuid || ''),
        name: String(c.canvasName || ''),
        width: Number(c.canvasVideoSettings?.baseWidth) || 0,
        height: Number(c.canvasVideoSettings?.baseHeight) || 0,
      }))
      .filter((c) => c.uuid),
  };
}

/** A canvas's scenes, as OBS lists them, top first. A canvas has no scene "on": it shows what its plugin shows. */
export async function canvasScenes(canvasUuid) {
  const { scenes } = await ensure().call('GetSceneList', { canvasUuid });
  return (scenes || []).slice().sort((a, b) => b.sceneIndex - a.sceneIndex).map((s) => s.sceneName);
}

/** Show or hide a source in a scene of another canvas. */
export async function setSourceVisibleIn(canvasUuid, sceneName, sourceName, visible) {
  const id = await itemId(sceneName, sourceName, canvasUuid);
  await ensure().call('SetSceneItemEnabled', { canvasUuid, sceneName, sceneItemId: id, sceneItemEnabled: visible });
}

// ------------------------------------------------------------------ remote players

const BROWSER = 'browser_source';
const NOT_FOUND = 600;

/*
  A browser source's page and size. Its sound goes through OBS, so it can be
  muted there, and it keeps running while hidden, so a remote player stays
  connected while their layout is not the one on stream.
*/
const browserSettings = ({ url, width, height }) => ({
  url: String(url),
  width: Math.max(1, Math.round(Number(width) || 1280)),
  height: Math.max(1, Math.round(Number(height) || 720)),
  reroute_audio: true,
  shutdown: false,
  restart_when_active: false,
});

/** A browser source pointed at a page, at a size. */
export async function setBrowserSettings(inputName, settings) {
  await ensure().call('SetInputSettings', { inputName, inputSettings: browserSettings(settings) });
}

/**
 * A browser source in a scene, made if it is not there; one already there is
 * pointed at the page. A new one goes to the bottom of the scene, under the
 * overlay, hidden until a layout places it.
 *
 * A source by that name that is something else is left alone: 'other_kind'.
 */
export async function ensureBrowserSource(sceneName, inputName, settings) {
  const o = ensure();
  const inputSettings = browserSettings(settings);
  let kind = null;
  try {
    ({ inputKind: kind } = await o.call('GetInputSettings', { inputName }));
  } catch (err) {
    if (err?.code !== NOT_FOUND) throw err;
  }
  if (kind && kind !== BROWSER) return { done: 'other_kind', kind };

  if (!kind) {
    const { sceneItemId } = await o.call('CreateInput', { sceneName, inputName, inputKind: BROWSER, inputSettings, sceneItemEnabled: false });
    await o.call('SetSceneItemIndex', { sceneName, sceneItemId, sceneItemIndex: 0 });
    return { done: 'created' };
  }
  await o.call('SetInputSettings', { inputName, inputSettings });
  try {
    await itemId(sceneName, inputName);
    return { done: 'updated' };
  } catch (err) {
    if (err?.code !== NOT_FOUND) throw err;
  }
  // In OBS, but not in this scene.
  const { sceneItemId } = await o.call('CreateSceneItem', { sceneName, sourceName: inputName, sceneItemEnabled: false });
  await o.call('SetSceneItemIndex', { sceneName, sceneItemId, sceneItemIndex: 0 });
  return { done: 'added' };
}

/** Whether an input is muted in OBS. */
export async function inputMuted(inputName) {
  const { inputMuted: on } = await ensure().call('GetInputMute', { inputName });
  return Boolean(on);
}

/** What obs-websocket answers while OBS cannot be asked. */
const NOT_READY = 207;
const volumeOf = (db) => (Number.isFinite(db) ? Math.max(-100, Math.round(db * 10) / 10) : -100);

/** Every source that makes sound, with its volume and whether it is muted: the ones OBS answers both for, asked all at once. */
export async function audioInputs() {
  const o = ensure();
  const inputs = obsState.sources || [];
  if (!inputs.length) return [];
  const answers = await o.callBatch(inputs.flatMap(({ inputName }) => [
    { requestType: 'GetInputVolume', requestData: { inputName } },
    { requestType: 'GetInputMute', requestData: { inputName } },
  ]));
  // Changing scene collections it answers nothing: not the same as sources without sound.
  if (answers.some((a) => a?.requestStatus?.code === NOT_READY)) throw new Error('OBS is busy');
  return inputs.flatMap(({ inputName, inputKind }, i) => {
    const [volume, mute] = [answers[i * 2], answers[i * 2 + 1]];
    if (!volume?.requestStatus?.result || !mute?.requestStatus?.result) return [];
    return [{ name: inputName, inputKind: inputKind || '', db: volumeOf(volume.responseData?.inputVolumeDb), muted: Boolean(mute.responseData?.inputMuted) }];
  });
}

/** A browser source's page loaded again, as its "Refresh cache of current page" button does. */
export async function reloadBrowser(inputName) {
  await ensure().call('PressInputPropertiesButton', { inputName, propertyName: 'refreshnocache' });
}

/** What a scene holds, top of the stack first, for the setup check — in the main canvas, or in another. */
export async function sceneSources(sceneName, canvasUuid = '') {
  const { sceneItems } = await ensure().call('GetSceneItemList', { sceneName, ...(canvasUuid ? { canvasUuid } : {}) });
  return (sceneItems || [])
    .slice()
    .sort((a, b) => b.sceneItemIndex - a.sceneItemIndex)
    .map((i) => ({ name: i.sourceName, kind: i.inputKind || '', enabled: Boolean(i.sceneItemEnabled) }));
}

export const currentScene = () => obsState.currentScene || '';
export const isConnected = () => status === 'connected';

/** How OBS is doing, in its own numbers: the stream's frames, the computer's, the disk, the recording. What it does not answer is null. */
export async function health() {
  const o = ensure();
  const [stream, stats, rec] = await Promise.allSettled([o.call('GetStreamStatus'), o.call('GetStats'), o.call('GetRecordStatus')]);
  const of = (r) => (r.status === 'fulfilled' ? r.value : null);
  return { stream: of(stream), stats: of(stats), record: of(rec) };
}

export const service = {
  setScene, setSourceVisible, setText, setFilterEnabled,
  // A stinger that lives in OBS, for Omnilayer: played from the top, and its end.
  playMedia, mediaEnded,
  toggleSourceVisible, toggleFilter, toggleMuted,
  setVolumeDb, setMuted, saveReplayBuffer, stopStream, startStream, record, setBrowserUrl, setTransform, setMetersWanted,
  placeSource, videoSize, sceneSources, currentScene, isConnected,
  // The vertical canvas, for Omnilayer: which canvases there are, their scenes, and hiding inside one.
  canvases, canvasScenes, setSourceVisibleIn,
  setBrowserSettings, ensureBrowserSource, inputMuted, reloadBrowser, audioInputs,
  // Whether OBS is sending the stream: what a repeating action waits for when Twitch cannot say.
  isStreaming: () => Boolean(obsState.streamStatus?.active),
  isRecording: () => Boolean(obsState.recordingStatus?.active),
  // For the stream guard: its numbers, and the sources a microphone is found among.
  health, sources: () => obsState.sources || [],
  // Whether it is meant to be connected: false once disconnected by hand.
  wanted: () => wanted,
};
