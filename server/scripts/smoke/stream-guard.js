/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the stream guard (server/engine/stream-guard.js,
 * shared/stream-guard.js) — a muted or silent microphone, frames lost, a full
 * disk, OBS gone — with a pretend OBS and a clock of its own.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, bus, EVENTS, fs, test } from './harness.js';

const guard = await import('../../engine/stream-guard.js');
const { cleanGuard, DEFAULT_GUARD, GUARD_GROUPS, GUARD_WARNINGS, guardPlaces, isQuiet, soundsQuiet } = await import('../../../shared/stream-guard.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');
const { MANIFEST } = await import('../../engine/backup.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const kept = guard.getGuard();
const types = [{ id: 'st-brb', name: 'BRB' }, { id: 'st-game', name: 'Gameplay' }, { id: 'st-none', name: 'Co-Op' }];
const layouts = [{ id: 'l1', name: 'SS-03 Vuelvo enseguida', sceneType: 'st-brb' }, { id: 'l2', name: 'SS-05 En juego', sceneType: 'st-game' }, { id: 'l3', name: 'Pausa larga' }];
let layout = layouts[1];
let scene = 'Omnilayer';
let meant = true;
let mics = ['Mic'];
const asked = [];
const wanted = [];
let hold = null;
const pretend = {
  health: async () => { asked.push(1); return hold; },
  setMetersWanted: (on, who) => wanted.push([on, who]),
  wanted: () => meant,
  sources: () => [...mics.map((inputName) => ({ inputName, inputKind: 'wasapi_input_capture' })), { inputName: 'Game', inputKind: 'wasapi_process_output_capture' }],
};
const ids = () => guard._test.state().list.map((w) => w.id);
let clock = 1_000_000;
/** Seconds of sound: how loud the mic is as it goes out, and before the mute. */
const hear = (seconds, out, raw, name = 'Mic') => { for (let i = 0; i < seconds * 10; i += 1) { clock += 100; guard.onMeters([{ inputName: name, inputLevelsMul: [[out, out, raw]] }, { inputName: 'Game', inputLevelsMul: [[0.5, 0.5, 0.5]] }], clock); } };
const watch = (on = { stream: true, record: false }) => { guard._test.reset(); guard.setGuard(DEFAULT_GUARD); guard._test.follow(on, clock); };
const status = (s) => bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'connected', ...s });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

const G = {};
guard._test.use({ goneMs: 80, obsService: pretend, mic: () => '', where: () => ({ layout, layouts, types, scene }) });
try {
  // The microphone.
  guard._test.reset();
  hear(300, 0, 0);
  G.offline = ids();
  watch();
  hear(30, 0.3, 0.3);
  G.talking = ids();
  hear(3, 0, 0.3);
  G.mutedBriefly = ids();
  hear(4, 0, 0.3);
  G.muted = ids();
  hear(15, 0, 0.0001);
  G.stillSaid = ids();
  hear(10, 0, 0.0001);
  G.mutedAndQuiet = ids();
  hear(8, 0, 0.3); G.mutedAgain = ids();
  hear(1.2, 0.3, 0.3); G.unmuted = ids();
  // Muted on purpose and put away: not said again at the next thing said, only after it was unmuted.
  hear(8, 0, 0.3); guard.hush('muted'); hear(30, 0, 0.0001); hear(8, 0, 0.3); G.onPurpose = ids();
  hear(2, 0.3, 0.3); hear(8, 0, 0.3); G.nextTime = ids(); hear(1.2, 0.3, 0.3);
  hear(110, 0, 0); G.beforeTwoMinutes = ids();
  hear(15, 0, 0); G.silent = ids();
  hear(1.2, 0.002, 0.002); G.breath = ids();
  watch(); hear(125, 0, 0); layout = layouts[0]; hear(1, 0, 0); G.onBreak = ids();
  hear(300, 0, 0.3); G.talkingOnBreak = ids();
  layout = layouts[1]; hear(60, 0, 0); G.backFromBreak = ids();
  watch(); hear(100, 0, 0); clock += 60_000; hear(10, 0, 0); G.levelsStopped = ids();
  watch(); guard.setGuard({ micName: 'Other' }); hear(125, 0.3, 0.3); G.otherMic = ids();
  guard.setGuard({ mic: false }); G.micOff = ids();
  // A webcam's microphone left open, hearing the room, while the voice goes into a muted one.
  mics = ['Mic', 'Webcam']; watch();
  for (let i = 0; i < 80; i += 1) { clock += 100; guard.onMeters([{ inputName: 'Mic', inputLevelsMul: [[0, 0, 0.3], [0, 0, 0.2]] }, { inputName: 'Webcam', inputLevelsMul: [[0.001, 0.002, 0.002]] }], clock); }
  G.twoMics = ids(); mics = ['Mic'];
  // The layout on stream not known: OBS's scene by its name.
  layout = null; scene = 'BRB'; watch(); hear(125, 0, 0); G.unknownQuiet = ids();
  scene = 'Main'; watch(); hear(125, 0, 0); G.unknown = ids(); layout = layouts[1];

  // OBS's own numbers.
  const frames = (n, over = {}) => ({ stream: { outputTotalFrames: n * 300, outputSkippedFrames: 0, ...over.stream }, stats: { renderTotalFrames: n * 300, renderSkippedFrames: 0, outputTotalFrames: n * 300, outputSkippedFrames: 0, availableDiskSpace: 500_000, ...over.stats }, record: { outputBytes: 0, ...over.record } });
  watch(); hold = null;
  let n = 1;
  const tell = (times, over) => { for (let i = 0; i < times; i += 1) { clock += 5000; guard.onHealth(frames(n, over?.(n)), clock); n += 1; } };
  tell(3); G.healthy = ids();
  let lost = 0;
  const losing = () => ({ stream: { outputSkippedFrames: (lost += 30) } });
  const steady = () => ({ stream: { outputSkippedFrames: lost } });
  tell(1, losing); tell(5, steady); G.oneHitch = ids();
  tell(3, losing); G.dropping = guard._test.state().list;
  tell(3, steady); G.dropOver3 = ids();
  tell(3, steady); G.dropOver = ids();
  let slow = 0;
  watch({ stream: false, record: true }); n = 1;
  tell(5, () => ({ stats: { outputSkippedFrames: (slow += 9) } })); G.lagging = guard._test.state().list;
  tell(1, () => ({ stats: { outputSkippedFrames: 0 } })); G.obsRestarted = ids();
  let bytes = 0;
  // A gigabyte a minute, with five left.
  watch({ stream: false, record: true }); n = 1;
  tell(4, () => ({ stats: { availableDiskSpace: 5 * 1024 }, record: { outputBytes: (bytes += (1024 ** 3) / 12) } })); G.disk = guard._test.state().list;
  // Held for fifty minutes in between: the time it wrote nothing is not part of the pace.
  bytes = 0; watch({ stream: false, record: true }); n = 1;
  const writing = () => ({ stats: { availableDiskSpace: 5 * 1024 }, record: { outputBytes: (bytes += (1024 ** 3) / 12) } });
  tell(3, writing); tell(1, () => ({ stats: { availableDiskSpace: 5 * 1024 }, record: { outputBytes: bytes, outputPaused: true } })); clock += 3_000_000; tell(3, writing); G.diskHeld = guard._test.state().list;
  watch(); n = 1; tell(3, () => ({ stats: { availableDiskSpace: 1024 } })); G.diskNotRecording = ids();

  // Reconnecting, cut off, put away.
  watch();
  bus.emit('obs:output', { kind: 'stream', state: 'RECONNECTING' }); G.reconnecting = ids();
  guard.hush('reconnecting'); G.hushed = ids();
  bus.emit('obs:output', { kind: 'stream', state: 'RECONNECTED' });
  bus.emit('obs:output', { kind: 'stream', state: 'RECONNECTING' }); G.saidAgain = ids();
  bus.emit('obs:output', { kind: 'stream', state: 'STOPPED' });
  status({ streamStatus: { active: false }, recordingStatus: { active: false } });
  G.cut = guard._test.state();
  status({ streamStatus: { active: true }, recordingStatus: { active: false } });
  G.liveAgain = guard._test.state();
  bus.emit('obs:output', { kind: 'stream', state: 'RECONNECTING' });
  bus.emit('obs:output', { kind: 'stream', state: 'STOPPING' });
  bus.emit('obs:output', { kind: 'stream', state: 'STOPPED' });
  status({ streamStatus: { active: false }, recordingStatus: { active: false } });
  G.stoppedByHand = ids();

  // OBS gone while live, and back; and closed with nothing on.
  bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'disconnected' });
  watch();
  bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'disconnected' });
  bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'connecting' });
  G.goneAtOnce = ids();
  await wait(250);
  G.gone = guard._test.state();
  status({ streamStatus: { active: true }, recordingStatus: { active: false } });
  G.back = guard._test.state();

  // Disconnected by hand while live; and a real one during a try-out.
  watch(); meant = false; bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'disconnected' }); await wait(250); G.byHand = guard._test.state(); meant = true;
  watch(); guard.test(); bus.emit('obs:output', { kind: 'stream', state: 'RECONNECTING' }); bus.emit('obs:output', { kind: 'stream', state: 'STOPPED' }); G.realInTest = guard._test.state();

  // Asked, and heard, only while it is on.
  watch(); G.wantedOn = wanted.at(-1);
  guard._test.follow({ stream: false, record: false }, clock); G.wantedOff = wanted.at(-1);

  // The try-out.
  G.test = [guard.test(), guard._test.state(), guard.hush('muted'), guard._test.state()];
  watch(); bus.emit('obs:output', { kind: 'stream', state: 'RECONNECTING' }); G.testBusy = guard.test();
} finally {
  guard._test.reset();
  guard.setGuard({ ...DEFAULT_GUARD, ...kept });
}

test('a muted microphone is said once somebody talks into it, and a silent one after two minutes', () => {
  assert.deepEqual([G.offline, G.talking, G.mutedBriefly, G.muted, G.stillSaid, G.mutedAndQuiet, G.mutedAgain, G.unmuted], [[], [], [], ['muted'], ['muted'], [], ['muted'], []]);
  assert.deepEqual([G.onPurpose, G.nextTime], [[], ['muted']]);
  assert.deepEqual([G.beforeTwoMinutes, G.silent, G.breath], [[], ['silent'], []]);
  assert.deepEqual([G.twoMics, G.unknownQuiet, G.unknown], [['muted'], [], ['silent']]);
  assert.deepEqual([G.levelsStopped, G.otherMic, G.micOff], [[], ['silent'], []], 'a gap in what OBS sends is not silence; another microphone is the one listened to');
});

test('nothing is said of the microphone where nobody talks, and the time there does not count after', () => {
  assert.deepEqual([G.onBreak, G.talkingOnBreak, G.backFromBreak], [[], [], []]);
  assert.deepEqual(guardPlaces(layouts, types).map((p) => [p.id, p.quiet]), [['st-brb', true], ['st-game', false], ['l3', true]]);
  assert.equal(isQuiet(layouts[1], layouts, types, { 'st-game': true }), true);
  assert.equal(isQuiet(layouts[0], layouts, types, { 'st-brb': false }), false);
  assert.equal(isQuiet(null, layouts, types, {}), false);
  for (const name of ['Starting', 'SS-01 Empezamos', 'SS-04 Gracias por ver', 'Ending', 'Créditos', 'Be right back / BRB']) assert.ok(soundsQuiet(name), name);
  for (const name of ['Final Fantasy', 'Just Chatting', '4:3', 'SS-06 Juego 4:3', 'Restart', '']) assert.ok(!soundsQuiet(name), name);
});

test('frames lost for a while are said, one hitch is not, and it goes once they stop', () => {
  assert.deepEqual([G.healthy, G.oneHitch, G.dropOver3, G.dropOver], [[], [], ['dropped'], []]);
  assert.equal(G.dropping[0].id, 'dropped');
  assert.ok(G.dropping[0].percent >= 4 && G.dropping[0].percent <= 6, `${G.dropping[0].percent}% over the last half minute`);
  assert.deepEqual(G.lagging.map((w) => [w.id, w.percent]), [['lagging', 3]]);
  assert.deepEqual(G.obsRestarted, [], 'counts that began again were read as frames lost');
});

test('a disk filling up is said while recording, with the minutes left', () => {
  assert.deepEqual(G.disk.map((w) => [w.id, w.gb, w.minutes]), [['disk', 5, 5]]);
  assert.deepEqual(G.diskHeld.map((w) => w.minutes), [5]);
  assert.deepEqual(G.diskNotRecording, []);
});

test('a stream cut off is told from one stopped by hand, and OBS gone from OBS closed', () => {
  assert.deepEqual([G.reconnecting, G.hushed, G.saidAgain], [['reconnecting'], [], ['reconnecting']]);
  assert.deepEqual([G.cut.watching, G.cut.list.map((w) => w.id), G.liveAgain.watching, G.liveAgain.list], [false, ['cut'], true, []]);
  assert.deepEqual(G.stoppedByHand, []);
  assert.deepEqual([G.goneAtOnce, G.gone.list.map((w) => w.id), G.gone.watching], [[], ['obs_gone'], false]);
  assert.deepEqual([G.byHand.list, G.byHand.watching], [[], false]);
  assert.deepEqual([G.realInTest.test, G.realInTest.list.map((w) => w.id)], [false, ['cut']]);
  assert.deepEqual([G.back.list, G.back.watching], [[], true]);
});

test('OBS is asked, and its sound levels wanted, only while it streams or records', () => {
  assert.deepEqual([G.wantedOn, G.wantedOff], [[true, 'guard'], [false, 'guard']]);
  assert.ok(asked.length > 0);
  const obs = read('../platforms/obs.js');
  assert.ok(obs.includes("setMetersWanted(on, who = 'avatar')") && read('../engine/index.js').includes('layout: known ? layout : null') && obs.includes('metersFor.delete(who)'), 'the guard stopping would leave the avatar deaf');
});

test('the try-out shows two, and is refused while there is a real one', () => {
  assert.deepEqual([G.test[0], G.test[1].test, G.test[1].list.map((w) => w.id), G.test[3].list], [{ ok: true }, true, ['muted', 'dropped'], []]);
  assert.equal(G.testBusy.ok, false);
});

test('the guard is the streamer’s to set, is backed up, stays out of the pages OBS shows, and has its words', () => {
  assert.deepEqual([mayAsk({ role: 'owner' }, C2S.STREAM_GUARD, { op: 'hush' }), mayAsk({ role: 'mod' }, C2S.STREAM_GUARD, { op: 'hush' })], [true, false]);
  assert.ok(MANIFEST.some((m) => m.name === 'stream_guard'));
  assert.ok(/PAGE_HIDDEN = \[[^\]]*'streamGuard', 'guardSettings'/.test(read('../api/ws.js')));
  const words = read('../../web/constants.ts');
  const keys = [...GUARD_WARNINGS.map((w) => `guard_${w.id}`), ...GUARD_GROUPS.map((g) => `guard${g[0].toUpperCase()}${g.slice(1)}`), 'guard_diskTime', 'guardTitle', 'guardHint', 'guardTest', 'guardQuiet'];
  for (const k of keys) assert.equal((words.match(new RegExp(`^ +${k}: `, 'gm')) || []).length, 2, k);
  const app = read('../../web/App.tsx');
  assert.equal((app.match(/<GuardBar guard=/g) || []).length, 2, 'the chat dock and the deck both show it');
  assert.deepEqual(cleanGuard({ mic: 'yes', silentMinutes: -4, diskGb: 'x', quiet: { ok: true, 'a b': true, no: 1 }, micName: 5 }), { ...DEFAULT_GUARD, silentMinutes: 0.5, quiet: { ok: true } });
});
