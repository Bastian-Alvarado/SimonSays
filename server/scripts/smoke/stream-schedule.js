/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: writing the stream schedule (engine/stream-schedule.js) to a
 * pretend Twitch that holds to Twitch's rules — new streams, weekly and on a
 * date, changing, moving, skipping and deleting them, days off, and what
 * happens to the old one when the new one is refused.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */
import { SCRIPT_URL, assert, fs, test } from './harness.js';
import { pretendSchedule } from './pretend-schedule.js';

const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const w = await import('../../engine/stream-schedule.js');
const x = await import('../../engine/twitch-extras.js');
const twitch = await import('../../platforms/twitch.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');

const before = twitch.getCredentials();
const realFetch = globalThis.fetch;
let T = pretendSchedule();
globalThis.fetch = async (url, init) => {
  const at = String(url);
  if (at.startsWith('https://api.twitch.tv/helix/schedule')) return T.handle(at, init);
  if (at.startsWith('https://id.twitch.tv/oauth2/validate')) return new Response(JSON.stringify({ scopes: ['channel:manage:schedule'] }));
  return realFetch(url, init);
};
twitch.setCredentials({ clientId: 'cid', accessToken: 'pretend', userId: '77' });
x.useTwitchForTests(null);
x.resetForTests();

const tz = 'America/Mexico_City';
const code = async (fn) => { try { await fn(); return 'ok'; } catch (err) { return err.code || err.message; } };
const save = (stream) => x.control({ op: 'schedule_save', stream: { tz, minutes: 180, time: '18:00', ...stream } });
const plan = () => x.snapshot().twitchSchedule;
const day = (ahead) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);
const R = {};

await x.refreshSchedule();
R.none = [plan().streams, plan().error, plan().segments.length];
R.vacationFirst = await code(() => x.control({ op: 'schedule_vacation', from: day(1), to: day(3), tz }));

// Three days at once, and what everything else reads of it.
await save({ days: [1, 3, 5], title: ' Noche  de  juegos ', category: { id: '123', name: 'X' } });
R.made = [T.series.map((s) => [s.title, s.minutes, s.category, s.tz]), plan().streams.weekly.length, plan().segments.length, plan().segments.every((s) => s.title === 'Noche de juegos')];
R.clock = plan().streams.weekly.map((s) => new Date(s.start).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }));

// All the days or none: the second is over one that is there.
R.half = [await code(() => save({ days: [2, 3], time: '19:00' })), T.series.length];

// Words and length change in place; the time makes it anew, away from its old hours and over them.
const pick = (n) => plan().streams.weekly.find((s) => new Date(s.start).toLocaleDateString('en-US', { timeZone: tz, weekday: 'short' }) === n);
T.calls.length = 0;
await save({ id: pick('Mon').id, days: [1], title: 'Lunes', minutes: 120 });
R.patched = [T.calls.filter(([m]) => m !== 'GET'), pick('Mon').title, pick('Mon').category];
T.calls.length = 0;
await save({ id: pick('Mon').id, days: [1], title: 'Lunes', minutes: 120, category: null });
R.same = T.calls.filter(([m]) => m !== 'GET').length;
await save({ id: pick('Mon').id, days: [2], title: 'Martes', minutes: 120 });
R.moved = [T.series.length, Boolean(pick('Mon')), pick('Tue').title];
await save({ id: pick('Tue').id, days: [2], time: '18:30', title: 'Martes', minutes: 120 });
R.nudged = [T.series.length, new Date(pick('Tue').start).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' })];

// Over its own hours and refused: the old one is back, skipped as it was.
await x.control({ op: 'schedule_skip', id: pick('Tue').id });
R.skipped = [pick('Tue').canceled, plan().segments.some((s) => s.title === 'Martes' && s.start === pick('Tue').start), plan().segments.some((s) => s.title === 'Martes')];
R.refused = await code(() => save({ id: pick('Tue').id, days: [2], time: '19:00', title: 'badword', minutes: 120 }));
R.back = [T.series.length, pick('Tue').title, new Date(pick('Tue').start).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }), pick('Tue').canceled];
await x.control({ op: 'schedule_skip', id: pick('Tue').id, skip: false });
R.unskipped = pick('Tue').canceled;
// What a form has open: the id it had goes on naming the stream another week, and a refused move says the one it has now.
const uid = JSON.parse(Buffer.from(pick('Tue').id, 'base64')).segmentID;
await save({ id: Buffer.from(JSON.stringify({ segmentID: uid, isoYear: 2026, isoWeek: 1 })).toString('base64'), days: [2], time: '18:30', title: 'Tarde', minutes: 120 });
R.otherWeek = pick('Tue').title;
R.nowId = await x.control({ op: 'schedule_save', stream: { tz, id: pick('Tue').id, days: [2], time: '19:00', title: 'badword', minutes: 120 } }).catch((err) => err.vars?.id);
R.nowId = R.nowId === pick('Tue').id;
// Skipped, and moved an hour: that week is still off.
await x.control({ op: 'schedule_skip', id: pick('Tue').id });
await save({ id: pick('Tue').id, days: [2], time: '19:30', title: 'Martes', minutes: 120 });
R.stillOff = pick('Tue').canceled;
// Not even that: said, by name.
T.fail = (m) => (m === 'POST' ? [500, 'down'] : null);
R.lost = await code(() => save({ id: pick('Tue').id, days: [2], time: '19:00', title: 'Martes', minutes: 120 }));
R.lostGone = Boolean(pick('Tue'));
// Refused away from its own hours: the old one was never touched. And the old one that will not go takes the new one back.
R.kept = [await code(() => save({ id: pick('Wed').id, days: [0], title: 'Domingo' })), Boolean(pick('Wed'))];
T.fail = (m, u) => (m === 'DELETE' && T.calls.filter(([c]) => c === 'DELETE').length === R.deletes + 1 ? [500, 'down'] : null);
R.deletes = T.calls.filter(([c]) => c === 'DELETE').length;
R.both = [await code(() => save({ id: pick('Wed').id, days: [0], title: 'Domingo' })), Boolean(pick('Wed')), Boolean(pick('Sun'))];
T.fail = null;

// On a date.
await save({ kind: 'once', date: day(10), title: 'Especial' });
const special = () => plan().streams.once.find((s) => s.title === 'Especial');
R.once = [T.once.length, Date.parse(special().start) === w.momentOf(day(10), '18:00', tz)];
await save({ kind: 'once', id: special().id, date: day(12), title: 'Especial' });
R.onceMoved = [T.once.length, Date.parse(special().start) === w.momentOf(day(12), '18:00', tz)];
R.past = await code(() => save({ kind: 'once', date: day(-2) }));
T.affiliate = false;
T.affiliate = true;
// Months away it is still seen; past what is read, it is not taken.
await save({ kind: 'once', date: day(170), title: 'Lejos' });
R.far = [plan().streams.once.some((s) => s.title === 'Lejos'), await code(() => save({ kind: 'once', date: day(178) }))];
await x.control({ op: 'schedule_remove', id: plan().streams.once.find((s) => s.title === 'Lejos').id });
T.affiliate = false;
R.affiliate = await code(() => save({ kind: 'once', date: day(11) }));

// Days off: nothing in them is coming.
await x.control({ op: 'schedule_vacation', from: day(0), to: day(20), tz });
R.off = [Boolean(plan().vacation), plan().segments.every((s) => Date.parse(s.start) > Date.parse(plan().vacation.end)), Date.parse(x.nextStream()?.start) > Date.parse(plan().vacation.end), plan().streams.weekly.length > 0];
R.offWrong = await code(() => x.control({ op: 'schedule_vacation', from: day(5), to: day(2), tz }));
await x.control({ op: 'schedule_vacation' });
R.on = plan().vacation;

// Taken off on Twitch meanwhile: said, and the list is right again.
const wed = pick('Wed').id;
T.series = T.series.filter((s) => s.title !== 'Noche de juegos');
R.gone = [await code(() => save({ id: wed, days: [3], title: 'Otra' })), Boolean(pick('Wed')), await code(() => x.control({ op: 'schedule_remove', id: wed }))];
await x.control({ op: 'schedule_remove', id: special().id });
R.removed = [T.once.length, plan().streams.once.length];
T.fail = () => [401, 'Missing scope: channel:manage:schedule'];
R.scope = await code(() => save({ days: [6] }));
T.fail = null;
R.typed = [await code(() => save({ days: [] })), await code(() => save({ days: [1], time: '25:00' })), await code(() => save({ days: [1], minutes: 10 })), await code(() => save({ days: [1], tz: 'Mars/Base' })), await code(() => save({ kind: 'once', date: 'soon' }))];

globalThis.fetch = realFetch;
x.resetForTests();
twitch.setCredentials({ clientId: before?.clientId || '', accessToken: before?.accessToken || '', userId: before?.userId || '' });

test('a stream written here is on Twitch, every day picked or none, and what shows the schedule reads it', () => {
  assert.deepEqual(R.none, [{ weekly: [], once: [] }, null, 0]);
  assert.deepEqual(R.made, [Array(3).fill(['Noche de juegos', 180, '123', tz]), 3, 5, true]);
  assert.deepEqual(R.clock, ['18:00', '18:00', '18:00']);
  assert.deepEqual(R.half, ['schedule_overlap', 3], 'half a week was left on Twitch');
});

test('a weekly stream changes in place, and moves by being made again', () => {
  assert.deepEqual(R.patched, [[['PATCH', '/schedule/segment', { title: 'Lunes', category_id: '', duration: '120' }]], 'Lunes', '']);
  assert.equal(R.same, 0, 'saved with nothing changed, Twitch was asked for something');
  assert.deepEqual(R.moved, [3, false, 'Martes']);
  assert.deepEqual(R.nudged, [3, '18:30']);
  assert.deepEqual([R.skipped, R.unskipped], [[true, false, true], false]);
});

test('a move that Twitch refuses leaves the old stream where it was', () => {
  assert.equal(R.refused, 'schedule_title');
  assert.deepEqual(R.back, [3, 'Martes', '18:30', true]);
  assert.deepEqual([R.lost, R.lostGone], ['schedule_lost', false], 'a stream was lost and nobody was told');
  assert.deepEqual([R.otherWeek, R.nowId, R.stillOff], ['Tarde', true, true]);
  assert.deepEqual(R.kept, ['twitch_failed', true]);
  assert.deepEqual(R.both, ['twitch_failed', true, false], 'both the old and the new one are on the schedule');
});

test('streams on a date, days off, and what Twitch says no to, each in its own words', () => {
  assert.deepEqual([R.once, R.onceMoved], [[1, true], [1, true]]);
  assert.deepEqual(R.far, [true, 'schedule_far']);
  assert.deepEqual([R.past, R.affiliate, R.scope], ['schedule_past', 'schedule_affiliate', 'schedule_scope']);
  assert.deepEqual([R.vacationFirst, R.off, R.offWrong, R.on], ['schedule_empty', [true, true, true, true], 'schedule_vacation_order', null]);
  assert.deepEqual([R.gone, R.removed], [['schedule_gone', false, 'ok'], [0, 0]]);
  assert.deepEqual(R.typed, ['schedule_no_day', 'schedule_no_time', 'schedule_length', 'schedule_no_time', 'schedule_no_day']);
});

test('a time is that of the streamer’s clock, across a change of the clocks too', () => {
  const at = (d) => new Date(w.momentOf(d, '20:00', 'Europe/Madrid')).toISOString();
  assert.deepEqual([at('2027-03-27'), at('2027-03-28'), at('2027-10-31')], ['2027-03-27T19:00:00.000Z', '2027-03-28T18:00:00.000Z', '2027-10-31T19:00:00.000Z']);
  // Thursday, asked for on a Thursday: today when it has not been, next week when it has.
  const thursday = Date.parse('2027-01-07T18:00:00Z');
  assert.equal(new Date(w.nextWeekly(4, '20:00', 'Europe/Madrid', thursday)).toISOString(), '2027-01-07T19:00:00.000Z');
  assert.equal(new Date(w.nextWeekly(4, '18:00', 'Europe/Madrid', thursday)).toISOString(), '2027-01-14T17:00:00.000Z');
  // Ids that say nothing: told apart by their time of the week.
  const s = (id, start) => ({ id, start, title: 'A', weekly: true });
  assert.equal(w.streamsOf([s('1', '2027-01-07T19:00:00Z'), s('2', '2027-01-14T19:00:00Z'), s('3', '2027-01-08T19:00:00Z')], 0).weekly.length, 2);
});

test('the schedule is the streamer’s to write, and the login asks Twitch for it', () => {
  for (const op of ['schedule_save', 'schedule_remove', 'schedule_skip', 'schedule_vacation']) assert.equal(mayAsk({ role: 'mod' }, C2S.TWITCH_EXTRAS, { op }), false, op);
  assert.equal(mayAsk({ role: 'mod' }, C2S.TWITCH_EXTRAS, { op: 'schedule' }), true);
  assert.ok(read('../../web/hooks/useStreamSystem.ts').includes("'channel:manage:schedule'"));
  assert.equal(x.EXTRA_SCOPES.schedule, 'channel:manage:schedule');
});
