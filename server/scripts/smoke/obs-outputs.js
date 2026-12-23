/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: OBS's stream and recording (platforms/obs.js) — what its
 * events mean, starting the stream, the recording, and the steps, dock
 * buttons and condition that use them.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { EVENTS, SCRIPT_URL, assert, bus, doubles, engine, fs, obsCalls, said, test } from './harness.js';

const obs = await import('../../platforms/obs.js');
const { runSteps } = await import('../../engine/steps.js');
const { buildContext } = await import('../../engine/variables.js');
const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8');
const ev = (state) => ({ outputActive: ['STARTED', 'RESUMED', 'RECONNECTED'].includes(state), outputState: `OBS_WEBSOCKET_OUTPUT_${state}` });
const through = (...states) => { let was = false; return states.map((s) => { const c = obs.outputChange(ev(s), was); was = c.active; return `${c.event || '-'}:${was}`; }); };

test('OBS starting, reconnecting, pausing and stopping are not a stream or recording that stopped', () => {
  assert.deepEqual(through('STARTING', 'STARTED', 'RECONNECTING', 'RECONNECTED', 'STOPPING', 'STOPPED'),
    ['-:false', 'started:true', '-:true', '-:true', '-:true', 'stopped:false']);
  assert.deepEqual(through('STARTING', 'STARTED', 'PAUSED', 'RESUMED', 'PAUSED', 'STOPPING', 'STOPPED'),
    ['-:false', 'started:true', '-:true', '-:true', '-:true', '-:true', 'stopped:false']);
  assert.deepEqual(through('STARTING', 'STOPPED'), ['-:false', '-:false'], 'a start that failed was a stream that ended');
  // Without a state, the flag is all there is.
  assert.equal(obs.outputChange({ outputActive: true }, false).event, 'started');
  assert.equal(obs.outputChange({ outputActive: false }, true).event, 'stopped');
});

// OBS closed or let go of while live: heard as stopped only if it had said it was stopping.
const heardNow = [];
const listen = bus.on(EVENTS.EVENT, (e) => { if (e.platform === 'obs') heardNow.push(e.type); });
const { outputChanged, outputsUnheard } = obs._test;
for (const s of ['STARTING', 'STARTED', 'STOPPING']) outputChanged('record', ev(s));
outputsUnheard();
outputsUnheard();
heardNow.push('--');
for (const s of ['STARTING', 'STARTED', 'PAUSED']) outputChanged('record', ev(s));
outputsUnheard();
for (const s of ['STARTING', 'STOPPED']) outputChanged('record', ev(s));
listen();
test('OBS closing as it stops still counts as stopped, once; the connection going does not', () => {
  assert.deepEqual(heardNow, ['obs_recording_started', 'obs_recording_stopped', '--', 'obs_recording_started']);
});

// ---------------------------------------------------------------- asking OBS

/** An OBS that answers `status`, and to each request says what `replies` has for it, as the event would. */
const fake = (status, replies = {}) => {
  const calls = [];
  return {
    calls,
    call: async (name) => {
      calls.push(name);
      if (name.startsWith('Get')) return status;
      for (const [kind, state] of replies[name] || []) setImmediate(() => bus.emit('obs:output', { kind, state }));
      return {};
    },
  };
};
const wait = { ...obs.OUTPUT_WAIT };
Object.assign(obs.OUTPUT_WAIT, { streamMs: 40, recordMs: 40, pauseMs: 40 });
const did = async (fn) => { try { return await fn(); } catch (err) { return err.code || err.message; } };
const idle = { outputActive: false, outputPaused: false };
const rolling = { outputActive: true, outputPaused: false };
const held = { outputActive: true, outputPaused: true };
const already = fake(rolling);
const streams = [
  await did(() => obs.startStream(fake(idle, { StartStream: [['stream', 'STARTING'], ['stream', 'STARTED']] }))),
  await did(() => obs.startStream(already)),
  await did(() => obs.startStream(fake(idle, { StartStream: [['stream', 'STARTING'], ['stream', 'STOPPED']] }))),
  await did(() => obs.startStream(fake(idle))),
  // The recording starting beside it is not the stream.
  await did(() => obs.startStream(fake(idle, { StartStream: [['record', 'STARTED']] }))),
];
const recordings = [];
const says = { StartRecord: [['record', 'STARTED']], StopRecord: [['record', 'STOPPING'], ['record', 'STOPPED']], PauseRecord: [['record', 'PAUSED']], ResumeRecord: [['record', 'RESUMED']] };
for (const [name, status] of Object.entries({ idle, rolling, held })) {
  for (const op of ['start', 'stop', 'toggle', 'pause', 'resume', 'pause_toggle']) {
    const o = fake(status, says);
    recordings.push(`${name} ${op}: ${await did(() => obs.record(op, o)) || '-'} ${o.calls.slice(1).join()}`.trim());
  }
}
const silent = [];
for (const [op, status] of [['start', idle], ['stop', rolling], ['pause', rolling], ['resume', held]]) silent.push(await did(() => obs.record(op, fake(status))));
Object.assign(obs.OUTPUT_WAIT, wait);

test('starting the stream answers once OBS is sending it, and says when it would not', () => {
  assert.deepEqual(streams, [true, false, 'obs_stream_no_start', 'obs_stream_no_start', 'obs_stream_no_start']);
  assert.deepEqual(already.calls, ['GetStreamStatus'], 'a stream already on was started again');
});

test('the recording: each thing asked of it, from idle, recording and paused', () => {
  assert.deepEqual(recordings, [
    'idle start: started StartRecord', 'idle stop: -', 'idle toggle: started StartRecord', 'idle pause: -', 'idle resume: -', 'idle pause_toggle: -',
    'rolling start: -', 'rolling stop: stopped StopRecord', 'rolling toggle: stopped StopRecord', 'rolling pause: paused PauseRecord', 'rolling resume: -', 'rolling pause_toggle: paused PauseRecord',
    'held start: resumed ResumeRecord', 'held stop: stopped StopRecord', 'held toggle: stopped StopRecord', 'held pause: -', 'held resume: resumed ResumeRecord', 'held pause_toggle: resumed ResumeRecord',
  ]);
  assert.deepEqual(silent, ['obs_record_no_start', 'obs_record_no_stop', 'obs_record_no_pause', 'obs_record_no_resume']);
});

// ---------------------------------------------------------------- steps, dock, condition

const run = async (steps) => {
  said.length = 0;
  obsCalls.length = 0;
  await runSteps(steps, buildContext({ user: { name: 'Eva', platform: 'twitch' }, platform: 'twitch' }), { obs: doublesObs, twitch: { say: async (text) => { said.push(text); } } });
  return { calls: obsCalls.map((c) => c.join(':')), said: [...said] };
};
const doublesObs = {
  startStream: async () => { obsCalls.push(['startStream']); if (doubles.obsNoStart) throw new Error('no'); return true; },
  record: async (op) => { obsCalls.push(['record', op]); return 'started'; },
  isRecording: () => doubles.obsRecording === true,
};
const say = (message) => ({ id: `x${message}`, type: 'twitch_chat', config: { message } });
const whole = await run([{ id: 'a', type: 'obs_start_stream', config: {} }, { id: 'b', type: 'obs_record', config: { recordOp: 'start' } }, { id: 'c', type: 'obs_record', config: {} }, { id: 'd', type: 'obs_record', config: { recordOp: 'delete' } }, say('en vivo')]);
doubles.obsNoStart = true;
const failed = await run([{ id: 'a', type: 'obs_start_stream', config: {} }, say('ya estamos en vivo')]);
delete doubles.obsNoStart;
const ask = [{ id: 'q', type: 'condition', config: { logic: { matchType: 'AND', conditions: [{ id: 'a', variable: 'obs.isRecording', operator: 'isTrue', value: '' }] } }, thenActions: [say('graba')], elseActions: [say('no graba')] }];
const notRecording = (await run(ask)).said[0];
doubles.obsRecording = true;
const isRecording = (await run(ask)).said[0];
delete doubles.obsRecording;

test('the steps start the stream and drive the recording, and a condition can ask about it', () => {
  assert.deepEqual(whole, { calls: ['startStream', 'record:start', 'record:toggle', 'record:toggle'], said: ['en vivo'] });
  assert.deepEqual(failed.said, [], 'the action said it was live with no stream');
  assert.deepEqual([notRecording, isRecording], ['no graba', 'graba']);
});

obsCalls.length = 0;
const pressed = await did(() => engine.runDockBuiltin('obs_record_toggle'));
await did(() => engine.runDockBuiltin('obs_record_pause'));
const presses = obsCalls.map((c) => c.join(':'));
doubles.obsRecord = '';
const nothing = await did(() => engine.runDockBuiltin('obs_record_pause'));
delete doubles.obsRecord;

test('the dock has recording ready made, says when there is none to pause, and no button for the stream', () => {
  assert.deepEqual(pressed, { did: 'started' });
  assert.deepEqual(presses, ['record:toggle', 'record:pause_toggle']);
  assert.equal(nothing, 'obs_not_recording');
  assert.ok(!read('../../shared/dock-builtins.js').includes("id: 'obs_stream"));
});

test('the editors offer them', () => {
  const view = read('../../web/components/views/ActionsView.tsx');
  for (const step of ['obs_start_stream', 'obs_record']) assert.ok(view.includes(`addStep('${step}')`) && view.includes(`step.type === '${step}' && (`), step);
  assert.ok(view.includes('<option value="obs.isRecording">'));
  assert.ok(read('../platforms/obs.js').includes('stopStream, startStream, record,'), 'actions cannot reach them');
});
