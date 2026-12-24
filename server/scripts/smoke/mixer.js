/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the dock's sound faders (server/engine/mixer.js,
 * shared/mixer.js, web/components/DockMixer.tsx), with a pretend OBS.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, bus, EVENTS, fs, test } from './harness.js';

const mixer = await import('../../engine/mixer.js');
const { cleanDb, dbText, faderAt, faderDb, inOrder, meterAt, soundKind, SILENT_DB } = await import('../../../shared/mixer.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');
const { MANIFEST } = await import('../../engine/backup.js');
const { collection } = await import('../../core/store.js');
const obsPlatform = await import('../../platforms/obs.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

const all = [
  { name: 'Music', inputKind: 'browser_source', db: -10, muted: false },
  { name: 'Desktop', inputKind: 'wasapi_output_capture', db: -3, muted: false },
  { name: 'Mic', inputKind: 'wasapi_input_capture', db: 0, muted: true },
];
const wanted = [];
const set = [];
let reads = 0;
let slow = null;
let fails = false;
const pretend = {
  isConnected: () => true,
  setMetersWanted: (on, who) => wanted.push([on, who]),
  audioInputs: async () => { reads += 1; return all.map((s) => ({ ...s })); },
  setVolumeDb: async (name, db) => { if (fails) throw new Error('no such source'); if (slow) await slow; set.push([name, db]); },
  setMuted: async (name, muted) => { set.push([name, muted]); },
};
const kept = collection('mixer', { hidden: [] }).get();
const said = [];
const hear = (m) => said.push(structuredClone(m));
const took = () => said.splice(0);
const row = (s) => s.sources.map((x) => `${x.name}${x.active ? '' : ' away'}${x.hidden ? ' hidden' : ''}`).join(', ');
const level = (name, out, raw) => ({ inputName: name, inputLevelsMul: [[out, out, raw], [out / 2, out / 2, raw / 2]] });
const status = (s) => bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'connected', ...s });

const M = {};
bus.on('mixer', hear);
mixer._test.reset(); mixer._test.use(pretend);
try {
  // Nobody looking: nothing asked, nothing kept.
  mixer._test.onMeters([level('Mic', 0.5, 0.5)], 1000);
  status({ sources: all.map((s) => ({ inputName: s.name })) });
  M.idle = [reads, wanted.length, said.length];

  const [a, b] = [{}, {}];
  M.first = mixer.watch(a, true).ready;
  mixer.watch(b, true);
  await wait();
  M.open = [reads, [...wanted], took().map((m) => row(m.state))];
  M.state = mixer.getState().sources;

  // Levels: what goes out and what is said into it, the loudest of a moment, ten times a second at most.
  mixer._test.onMeters([level('Mic', 0, 0.5), level('Desktop', 0.1, 0.2)], 10_000);
  M.scene = took();
  mixer._test.onMeters([level('Mic', 0, 1), level('Desktop', 0.5, 0.2)], 10_050);
  M.between = took().length;
  mixer._test.onMeters([level('Mic', 0, 0.1), level('Desktop', 0.1, 0.2)], 10_100);
  M.loudest = took();
  for (let i = 1; i < 20; i += 1) mixer._test.onMeters([level('Mic', 0, 0), level('Desktop', 0, 0)], 10_100 + i * 100);
  M.silence = took().length;
  mixer._test.onMeters([level('Music', 0.1, 0.1)], 13_000);
  M.nextScene = took().filter((m) => m.state).map((m) => row(m.state));

  // Changed anywhere, only that one is told.
  bus.emit('obs:sound', { name: 'Music', db: -20 }); bus.emit('obs:sound', { name: 'Mic', muted: false }); bus.emit('obs:sound', { name: 'Nobody', db: 0 });
  M.changed = took();

  // A finger on a fader: one at a time to OBS, and always the last.
  let free; slow = new Promise((r) => { free = r; });
  const sent = [-1, -2, -3, -4.04].map((db) => mixer.control({ op: 'volume', name: 'Music', db }));
  await wait(); slow = null; free();
  await Promise.all(sent);
  M.finger = set.splice(0);
  await mixer.control({ op: 'mute', name: 'Mic', muted: true }); await mixer.control({ op: 'mute', name: 'Mic' });
  M.mutes = set.splice(0);
  fails = true;
  M.failed = await mixer.control({ op: 'volume', name: 'Music', db: 0 }).then(() => 'ok', (e) => e.message);
  fails = false;
  M.after = await mixer.control({ op: 'volume', name: 'Music', db: 0 }); set.length = 0;
  // OBS closed with a volume on its way: never answered, and the next one goes all the same.
  slow = new Promise(() => {});
  mixer.control({ op: 'volume', name: 'Desktop', db: -50 }); await wait(); slow = null;
  bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'disconnected' });
  status({ sources: all.map((s) => ({ inputName: s.name })) }); await wait();
  M.unstuck = await Promise.race([mixer.control({ op: 'volume', name: 'Desktop', db: -6 }), wait(300)]); M.unstuckSet = set.splice(0);
  mixer._test.onMeters([level('Music', 0.1, 0.1)], 14_000);
  all[2].muted = false; const readBefore = reads; bus.emit('obs:collection'); await wait();
  M.collection = [reads - readBefore, mixer.getState().sources[0].muted];
  M.bad = [];
  for (const p of [{ op: 'volume', name: 'Music' }, { op: 'volume', name: 'Music', db: '3' }, { op: 'volume', name: 'Music', db: NaN }, { op: 'mute' }, { op: 'other', name: 'Mic' }]) M.bad.push(await mixer.control(p).then(() => 'ok', (e) => e.code));
  M.badSent = set.length; took();

  await mixer.control({ op: 'hide', name: 'Music', hidden: true });
  M.hidden = took().map((m) => row(m.state));
  all[0].name = 'Songs';
  bus.emit('obs:renamed', { from: 'Music', to: 'Songs' });
  status({ sources: all.map((s) => ({ inputName: s.name })) });
  await wait();
  M.renamed = row(took().at(-1).state);
  const before = reads;
  status({ sources: all.map((s) => ({ inputName: s.name })) }); await wait();
  M.sameAgain = reads - before;

  bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'disconnected' });
  M.gone = took().at(-1).state;
  bus.emit(EVENTS.STATUS, { platform: 'obs', status: 'connected' }); await wait();
  M.waiting = took().at(-1).state;
  status({ sources: all.map((s) => ({ inputName: s.name })) }); await wait();
  M.back = took().at(-1).state.ready;

  wanted.length = 0;
  mixer.watch(a, false); M.oneLeft = wanted.length; mixer.watch(a, false);
  mixer.watch(b, false); M.closed = [...wanted];
} finally {
  bus.off('mixer', hear);
  mixer._test.reset(); mixer._test.use(obsPlatform.service);
  collection('mixer').set(kept);
}

test('a fader stands where OBS puts its own, and comes back to the same volume', () => {
  assert.deepEqual([faderAt(0), faderAt(12), faderAt(-96), faderAt(-100), faderAt(NaN)], [1, 1, 0, 0, 0]);
  for (const db of [-95, -60, -33.3, -12, -4.2, -0.1]) assert.equal(faderDb(faderAt(db)), db);
  assert.ok(Math.abs(faderAt(-20) - 0.482) < 0.001);
  assert.deepEqual([faderDb(0), faderDb(-1), faderDb(1), faderDb(2)], [SILENT_DB, SILENT_DB, 0, 0]);
  assert.deepEqual([cleanDb(-500), cleanDb(90), cleanDb(-4.04), cleanDb('0'), cleanDb(undefined), cleanDb(Infinity)], [-100, 26, -4, null, null, null]);
  assert.deepEqual([dbText(-100), dbText(0), dbText(-4.2), dbText(3)], ['−∞ dB', '0.0 dB', '−4.2 dB', '+3.0 dB']);
  assert.deepEqual([meterAt(-60), meterAt(-30), meterAt(0), meterAt(5), meterAt(-100)], [0, 0.5, 1, 1, 0]);
  assert.deepEqual(['wasapi_input_capture', 'wasapi_output_capture', 'wasapi_process_output_capture', 'coreaudio_input_capture', 'pulse_output_capture', 'browser_source', ''].map(soundKind), ['mic', 'desktop', 'desktop', 'mic', 'desktop', 'other', 'other']);
  assert.equal(inOrder([{ kind: 'other', name: 'b' }, { kind: 'other', name: 'a' }, { kind: 'mic', name: 'z' }]).map((s) => s.name).join(''), 'zab');
});

test('OBS is asked for nothing until the faders are open, and for nothing once they are closed', () => {
  assert.deepEqual(M.idle, [0, 0, 0]);
  assert.equal(M.first, false, 'what is not known yet passes for known');
  assert.deepEqual(M.open, [1, [[true, 'mixer']], ['Mic, Desktop, Music']], 'two docks open ask twice');
  assert.deepEqual(M.state[0], { name: 'Mic', kind: 'mic', db: 0, muted: true, active: true, hidden: false });
  assert.equal(M.oneLeft, 0, 'one dock closing stops the levels of the other');
  assert.deepEqual(M.closed, [[false, 'mixer']]);
  assert.ok(read('../api/ws.js').includes('mixer.watch(ws, false);'), 'a dock that goes is still watching');
});

test('the levels are the loudest of each moment, said once when nothing sounds', () => {
  assert.equal(row(M.scene[0].state), 'Mic, Desktop, Music away', 'a source in no scene now is not told apart');
  assert.deepEqual(M.scene[1].levels, [['Desktop', -20, -14], ['Mic', -60, -6]]);
  assert.equal(M.between, 0);
  assert.deepEqual(M.loudest, [{ levels: [['Desktop', -6, -14], ['Mic', -60, 0]] }]);
  assert.equal(M.silence, 2, 'silence is said again once a second, for who missed it');
  assert.deepEqual(M.nextScene, ['Mic away, Desktop away, Music']);
});

test('a volume or a mute goes to OBS as asked, the last one of a drag always', () => {
  assert.deepEqual(M.changed, [{ one: { name: 'Music', db: -20, muted: false } }, { one: { name: 'Mic', db: 0, muted: false } }]);
  assert.deepEqual(M.finger, [['Music', -1], ['Music', -4]]);
  assert.deepEqual(M.mutes, [['Mic', true], ['Mic', false]]);
  assert.equal(M.failed, 'no such source');
  assert.deepEqual(M.after, { ok: true }, 'one refusal left the fader stuck');
  assert.deepEqual([M.unstuck, M.unstuckSet], [{ ok: true }, [['Desktop', -6]]], 'OBS closing in the middle of a drag left the fader stuck');
  assert.deepEqual(M.collection, [1, false], 'another scene collection shows the volumes of the one before');
  assert.deepEqual([M.bad, M.badSent], [Array(5).fill('unknown_request'), 0]);
});

test('hidden sources stay hidden, renamed or not, and OBS closing is told', () => {
  assert.deepEqual(M.hidden, ['Mic away, Desktop away, Music hidden']);
  assert.equal(M.renamed, 'Mic away, Desktop away, Songs away hidden');
  assert.equal(M.sameAgain, 0, 'every change in OBS reads all the volumes again');
  assert.deepEqual(M.gone, { connected: false, ready: false, sources: [] });
  assert.deepEqual([M.waiting.connected, M.waiting.ready, M.back], [true, false, true]);
});

test('the faders are the streamer\'s, and what they hide goes with a backup', () => {
  assert.equal(mayAsk({ role: 'owner' }, C2S.MIXER, { op: 'mute' }), true);
  for (const role of ['mod', 'page']) for (const op of ['watch', 'volume', 'mute', 'hide']) assert.equal(mayAsk({ role }, C2S.MIXER, { op }), false);
  assert.ok(MANIFEST.some((m) => m.name === 'mixer'));
  const app = read('../../web/App.tsx');
  assert.ok(app.includes("...(!system.auth.isMod && (system.status.obs === 'connected'") && app.includes("panel === 'sound'") && app.includes("case 'sound': return <DockMixer"));
  const obs = read('../platforms/obs.js');
  for (const event of ['InputVolumeChanged', 'InputMuteStateChanged', 'InputNameChanged', 'CurrentSceneCollectionChanged']) assert.ok(obs.includes(`obs.on('${event}'`), event);
  assert.ok(obs.includes('=== NOT_READY)) throw'), 'a busy OBS passes for one without sound');
});

test('a finger passing over a fader does not move it, and the levels draw no page', () => {
  const tab = read('../../web/components/DockMixer.tsx');
  assert.ok(tab.includes("e.pointerType === 'mouse' && Math.abs(place - at)") && tab.includes("touchAction: 'pan-y'") && tab.includes('< SLACK_PX) return;'));
  assert.ok(tab.includes("send({ op: 'mute', muted: !sound.muted })"));
  assert.ok(tab.includes('if (!(place >= 1 && db > 0)) set(faderDb(place));'), 'a source raised past 0 dB is cut by touching its fader');
  assert.ok(tab.includes('s.late?.();'), 'the last of a drag is lost with the tab');
  assert.ok(tab.includes('el.style.transform') && tab.includes('visibilitychange'));
  assert.ok(read('../../web/hooks/useStreamSystem.ts').includes('on(S2C.MIXER, mixerHeard)'));
  const words = read('../../web/constants.ts');
  for (const key of new Set([...tab.matchAll(/\bt\.(mixer\w+)/g)].map((m) => m[1]).concat('dockTabSound'))) assert.equal(words.split(`    ${key}: '`).length - 1, 2, `${key} is not in both languages`);
});
