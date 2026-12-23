/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the last stream on the community page
 * (server/engine/community-recap.js) — which stream, what of it anybody sees,
 * a viewer's own part, and what is asked of Twitch.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After community.js.
 */
import { SCRIPT_URL, assert, fs, test } from './harness.js';

const engine = await import('../../engine/community-recap.js');
const community = await import('../../engine/community.js');
const sessions = await import('../../engine/stream-sessions.js');
const leveling = await import('../../leveling/index.js');
const { collection } = await import('../../core/store.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const past = collection('stream_sessions');
const live = collection('stream_live');
const settings = collection('community_settings');
const kept = [past, live, settings].map((c) => structuredClone(c.get()));
const HOUR = 3_600_000;
const start = Date.now() - 5 * HOUR;
const uid = leveling.personFor('twitch', 'rec-1', 'Rita', '');
const stream = (n, at, ms, more = {}) => ({ id: `s${at}`, n, startedAt: at, endedAt: at + ms, title: `Stream ${n}`, game: 'Tetris', channel: [], minutes: [], attendees: {}, songs: [], moments: [], ...more });
const good = stream(2, start, 2 * HOUR + 5 * 60_000, {
  title: '  Noche   <b>retro</b> ', game: 'Celeste',
  channel: [{ at: start, game: 'Tetris' }, { at: start + 9, game: 'Celeste' }, { at: start + 99, game: 'Tetris' }, { at: start + 100, game: '' }],
  attendees: { [uid]: { m: 12, p: ['twitch'] } },
  songs: [{ at: 1, title: 'ASGORE', artist: 'Toby Fox' }, { at: 2, title: 'ASGORE', artist: 'Toby Fox' }, { at: 3, title: 'Otra', artist: '' }],
  plan: [{ text: 'My secret step', startedAt: start }],
  vod: { url: 'https://www.twitch.tv/videos/777', title: 'x', createdAt: new Date(start).toISOString() },
});
let answers = {};
const asked = [];
const twitch = {
  clipsBetween: async (from, to) => { asked.push([from, to]); if (answers.clips instanceof Error) throw answers.clips; return answers.clips; },
  videoIsUp: async (id) => { asked.push(id); if (answers.up instanceof Error) throw answers.up; return answers.up; },
};
const clip = (n, views, more = {}) => ({ title: `Clip ${n}`, url: `https://clips.twitch.tv/C-${n}`, views, videoId: '777', at: good.endedAt + HOUR, ...more });
const R = {};
let on = true;
try {
  engine.initCommunityRecap({ on: () => on, twitch });
  past.set({ list: [] });
  R.none = engine.recap();
  // A test of two minutes afterwards is not the last stream.
  past.set({ list: [stream(1, start - 48 * HOUR, HOUR), good, stream(3, start + 4 * HOUR, 2 * 60_000, { title: 'test' })] });
  R.before = engine.recap();
  R.part = [engine.partOf({ platform: 'twitch', id: 'rec-1' }), engine.partOf({ platform: 'twitch', id: 'nobody-here' })];
  answers = { up: true, clips: [clip(1, 3), clip(2, 90), clip(3, 1, { videoId: '555' }), clip(4, 5, { url: 'javascript:alert(1)' }), clip(5, 4), clip(6, 2), clip(7, 1), clip(8, 0), clip(9, 7, { videoId: '776', at: start + HOUR })] };
  await engine.refreshRecap();
  // Two accounts made one after the stream: their part in it is still theirs, added together.
  const other = leveling.personFor('youtube', 'rec-2', 'Rita YT', '');
  past.update((v) => ({ list: v.list.map((s) => (s.n === 2 ? { ...s, attendees: { ...s.attendees, [other]: { m: 3, p: ['youtube'] } } } : s)) }));
  leveling.link({ platform: 'twitch', id: 'rec-1', username: 'Rita' }, { platform: 'youtube', id: 'rec-2', username: 'Rita YT' });
  R.joined = [engine.partOf({ platform: 'twitch', id: 'rec-1' }), engine.partOf({ platform: 'youtube', id: 'rec-2' }), Object.keys(past.get().list[1].attendees).length];
  R.window = asked[0];
  R.after = engine.recap();
  answers = { up: false, clips: new Error('down') };
  await engine.refreshRecap();
  R.gone = engine.recap();
  answers = { up: new Error('down'), clips: [] };
  await engine.refreshRecap();
  R.unsure = engine.recap();
  on = false;
  asked.length = 0;
  await engine.refreshRecap();
  R.askedOff = asked.length;
  // Another one over: nothing of the one before is left on it.
  on = true;
  past.set({ list: [...past.get().list, stream(4, start + 4.5 * HOUR, 20 * 60_000, { vod: { url: 'https://evil.example/videos/1' } })] });
  R.next = engine.recap();
  // The page's program is given it, or not when it is switched off.
  settings.set({ ...settings.get(), shows: { recap: true } });
  R.given = (await community.answerTo('more')).value.recap?.title;
  settings.set({ ...settings.get(), shows: { recap: false } });
  R.off = (await community.answerTo('more')).value.recap;
  // What a stream began as is kept when it changes.
  live.set({ session: { ...stream(9, Date.now(), 0, { title: 'A', game: 'First' }), endedAt: 0 } });
  sessions._test.onChannel({ title: 'A', categoryName: 'Second' });
  sessions._test.onChannel({ title: 'A', categoryName: 'Third' });
  R.channel = sessions.current().channel.map((c) => c.game);
} finally {
  engine.initCommunityRecap({ on: () => false });
  [past, live, settings].forEach((c, i) => c.set(kept[i]));
}

test('the last stream is the last real one, with its games in order, each song once and a length', () => {
  assert.equal(R.none, null);
  assert.deepEqual(R.before, {
    startedAt: start, minutes: 125, title: 'Noche <b>retro</b>', games: ['Tetris', 'Celeste'], vod: 'https://www.twitch.tv/videos/777',
    clips: [], songs: [{ title: 'ASGORE', artist: 'Toby Fox' }, { title: 'Otra', artist: '' }],
  });
  assert.deepEqual(R.channel, ['First', 'Second', 'Third']);
});

test('nobody is in it but the viewer asking, for themselves; nor are the plan\'s steps', () => {
  assert.deepEqual(R.part, [{ messages: 12 }, null]);
  assert.deepEqual(R.joined, [{ messages: 15 }, { messages: 15 }, 1]);
  const text = JSON.stringify(R.after);
  for (const no of ['Rita', uid, 'attendees', 'secret', 'views']) assert.ok(!text.includes(no), no);
});

test('its clips are the most watched of that stream, only Twitch links, and a VOD that is gone is not linked', () => {
  assert.deepEqual(R.after.clips.map((c) => c.title), ['Clip 2', 'Clip 9', 'Clip 5', 'Clip 1']);
  assert.ok(R.window[0] === start && R.window[1] <= Date.now());
  assert.deepEqual([R.gone.vod, R.gone.clips.length], ['', 4], 'the clips were lost when Twitch did not answer');
  assert.deepEqual([R.unsure.vod, R.unsure.clips.length], ['', 0]);
  assert.equal(R.askedOff, 0, 'Twitch was asked with it off');
  assert.deepEqual([R.next.title, R.next.vod, R.next.clips], ['Stream 4', '', []]);
});

test('it has a switch, and the page shows it as text', () => {
  assert.deepEqual([R.given, R.off], ['Stream 4', null]);
  assert.ok(read('../../web/components/views/CommunityView.tsx').includes('shows: { recap: on }'));
  const page = read('../community/page/recap.js');
  assert.ok(!/innerHTML/.test(page) && page.includes("rel: 'noopener'"));
  for (const word of ['title', 'vod', 'clips', 'songs', 'there']) assert.equal((page.match(new RegExp(`\\b${word}: '`, 'g')) || []).length, 2, word);
  assert.ok(read('../community/door.mjs').includes("['/recap.js', page('recap.js'"));
});
