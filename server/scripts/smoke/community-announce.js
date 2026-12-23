/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: new achievements told in chat while live
 * (server/engine/community-announce.js) — what is news and what is not, how
 * often, to which chat, and about whom.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After community.js.
 */
import { SCRIPT_URL, assert, bus, EVENTS, fs, normaliseChat, test } from './harness.js';

const announce = await import('../../engine/community-announce.js');
const board = await import('../../engine/community-board.js');
const community = await import('../../engine/community.js');
const leveling = await import('../../leveling/index.js');
const { collection } = await import('../../core/store.js');
const { ALERT_TYPES } = await import('../../engine/alerts.js');
const { EXCLUDED, applyBundle, buildBundle } = await import('../../engine/backup.js');
const { sampleEvent } = await import('../../../shared/alert-samples.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const people = collection('viewer_history');
const live = collection('stream_live');
const known = collection('community_badges', { seeded: false, known: {} });
const kept = [structuredClone(people.get()), structuredClone(live.get()), leveling.getConfig()];
// Levels out of the way: a line of chat here is a message, not a level.
leveling.setConfig({ enabled: false });

const N = 9000;
const goLive = (on) => live.set({ ...live.get(), session: on ? { id: 's-ann', n: N, startedAt: Date.now(), endedAt: 0, title: '', game: '', channel: [], minutes: [], attendees: {}, songs: [], moments: [] } : null });
const uids = {};
const put = (name, platform, rec) => {
  uids[name] ||= leveling.personFor(platform, `ann-${name}`, name, '');
  people.set({ ...people.get(), people: { ...people.get().people, [uids[name]]: { first: Date.now(), last: Date.now(), msgs: {}, attended: [N], best: 1, support: {}, wins: 0, ...rec } } });
};
const said = [];
const events = [];
const onEvent = (e) => { if (e.type === 'badge_earned') events.push(e); };
bus.on(EVENTS.EVENT, onEvent);
let clock = Date.now();
let on = { badges: false, chat: true };
const say = Object.fromEntries(['twitch', 'youtube', 'discord'].map((p) => [p, async (text, who) => { said.push([p, text, who?.channelId]); }]));
const chat = async (name, platform = 'twitch', more = {}) => {
  bus.emit(EVENTS.CHAT, normaliseChat({ platform, user: name, userId: `ann-${name}`, msg: 'hola', ...more }));
  await new Promise((r) => { setTimeout(r, 2); });
};
const later = async (ms) => { clock += ms; announce._test.tick(); await new Promise((r) => { setTimeout(r, 2); }); };
/** What was told since last asked. */
const told = () => said.splice(0);
const minute = announce.FLUSH_EVERY_MS;
const R = {};
try {
  goLive(true);
  put('Old', 'twitch', { msgs: { twitch: 700 }, best: 12 });
  put('Ana', 'twitch', { msgs: { twitch: 99 } });
  announce.initCommunityAnnounce({ on: () => on, say, now: () => clock });
  R.offSeed = known.get().seeded;
  on = { badges: true, chat: true };
  announce.follow();
  R.seed = known.get().known[uids.Old];

  await chat('Old');
  R.old = told();
  await chat('Ana');
  R.ana = told();
  R.anaEvent = events.at(-1);
  await later(minute);
  await chat('Ana');
  R.again = told();

  // Six at once: three now, the rest a minute later, each in one line.
  for (const n of ['B1', 'B2', 'B3', 'B4', 'B5', 'B6']) put(n, 'twitch', { msgs: { twitch: 99 } });
  await later(minute);
  await chat('B1');
  for (const n of ['B2', 'B3', 'B4', 'B5', 'B6']) await chat(n);
  R.first = told();
  await later(minute - 1);
  R.early = told();
  await later(1);
  R.second = told();
  await later(minute);
  R.third = told();

  // YouTube has its turn every five minutes, everybody waiting in one line; the event does not wait.
  put('Y1', 'youtube', { msgs: { youtube: 99 } });
  put('Y2', 'youtube', { msgs: { youtube: 499 } });
  await later(minute);
  await chat('Y1', 'youtube');
  R.y1 = told();
  await later(minute);
  await chat('Y2', 'youtube');
  R.y2 = [told(), events.at(-1).user];
  await later(announce.YOUTUBE_EVERY_MS);
  R.y3 = told();
  // More than a line holds: whole names only, and the rest next time.
  const many = Array.from({ length: 6 }, (_, i) => `Un nombre bastante largo ${i}`);
  await later(minute);
  await chat('Y1', 'youtube');
  for (const n of many) { put(n, 'youtube', { msgs: { youtube: 99 }, best: 9 }); await chat(n, 'youtube'); }
  for (let i = 0; i < 20; i += 1) await later(minute);
  R.many = told().map((l) => l[1]);
  R.manyNames = many;

  // Discord is answered where they wrote; TikTok has no chat to write in, but the event is there.
  put('Dis', 'discord', { msgs: { discord: 99 } });
  await later(minute);
  await chat('Dis', 'discord', { raw: { channelId: 'c1' } });
  R.discord = told();
  put('Tik', 'tiktok', { msgs: { tiktok: 99 } });
  await later(minute);
  await chat('Tik', 'tiktok');
  R.tiktok = [told(), events.at(-1).user];

  // Hidden by their own choice, or the channel's own: nobody is told, and showing up again later is not news.
  put('Shy', 'twitch', { msgs: { twitch: 99 } });
  board.setHidden({ platform: 'twitch', id: 'ann-Shy' }, true);
  await later(minute);
  const before = events.length;
  await chat('Shy');
  board.setHidden({ platform: 'twitch', id: 'ann-Shy' }, false);
  await later(minute);
  await chat('Shy');
  put('Boss', 'twitch', { msgs: { twitch: 99 } });
  await later(minute);
  await chat('Boss', 'twitch', { isBroadcaster: true });
  // Known as the channel's own, and writing as anybody would.
  put('Own', 'twitch', { msgs: { twitch: 99 } });
  leveling.getUsers()[uids.Own].own = true;
  await later(minute);
  await chat('Own');
  // Turned away on Twitch, and writing from the YouTube account linked to it.
  put('Ban', 'twitch', { msgs: { twitch: 99 } });
  leveling.link({ platform: 'twitch', id: 'ann-Ban', username: 'Ban' }, { platform: 'youtube', id: 'ann-BanYT', username: 'BanYT' });
  const banned = leveling.getAccounts()['youtube:ann-BanYT'];
  known.set({ ...known.get(), known: { ...known.get().known, [banned]: {} } });
  people.set({ ...people.get(), people: { ...people.get().people, [banned]: { ...people.get().people[uids.Ban], msgs: { twitch: 99 } } } });
  await community.control({ op: 'block', platform: 'twitch', id: 'ann-Ban' });
  await later(minute);
  await chat('BanYT', 'youtube');
  R.quiet = [told(), events.length - before];
  R.banCounted = known.get().known[banned];
  await community.control({ op: 'unblock', platform: 'twitch', id: 'ann-Ban' });
  // A backup put back starts it over: what the history in it has is not news.
  put('Rest', 'twitch', { msgs: { twitch: 700 } });
  applyBundle({ ...buildBundle(), collections: { viewer_history: structuredClone(people.get()) } });
  R.restored = known.get().seeded;
  await later(minute);
  await chat('Rest');
  R.afterRestore = [told(), known.get().seeded, known.get().known[uids.Rest]];
  // Levels were off when this began: turned on, a level from before is not news.
  put('Lvl', 'twitch', { msgs: { twitch: 5 } });
  leveling.getUsers()[uids.Lvl].level = 12;
  on = { badges: false, chat: true };
  announce.follow();
  on = { badges: true, chat: true };
  announce.follow();
  leveling.setConfig({ enabled: true });
  await later(minute);
  await chat('Lvl');
  R.levels = [told(), known.get().known[uids.Lvl]];
  leveling.setConfig({ enabled: false });

  // Earned with the stream off: told on their next line on stream.
  put('Off', 'twitch', { msgs: { twitch: 99 } });
  goLive(false);
  await later(minute);
  await chat('Off');
  R.offline = told();
  goLive(true);
  await later(minute);
  await chat('Off');
  R.backLive = told();

  // Two people joined: the sum is not something they did now, and the next step still is.
  put('M1', 'twitch', { msgs: { twitch: 300 } });
  put('M2', 'youtube', { msgs: { youtube: 300 } });
  known.set({ ...known.get(), known: { ...known.get().known, [uids.M1]: { messages: 100 }, [uids.M2]: { messages: 100 } } });
  leveling.link({ platform: 'twitch', id: 'ann-M1', username: 'M1' }, { platform: 'youtube', id: 'ann-M2', username: 'M2' });
  const joined = leveling.getAccounts()['twitch:ann-M1'];
  await later(minute);
  await chat('M1');
  R.joined = [told(), known.get().known[joined]?.messages];
  people.set({ ...people.get(), people: { ...people.get().people, [joined]: { ...people.get().people[joined], msgs: { twitch: 999 } } } });
  await later(minute);
  await chat('M1');
  R.joinedNext = told();

  // Chat switched off: only the event. All of it off: nothing, and forgotten.
  on = { badges: true, chat: false };
  put('Q', 'twitch', { msgs: { twitch: 99 } });
  await later(minute);
  await chat('Q');
  R.noChat = [told(), events.at(-1).user];
  on = { badges: false, chat: true };
  announce.follow();
  R.forgotten = known.get();
  put('Z', 'twitch', { msgs: { twitch: 99 } });
  await later(minute);
  await chat('Z');
  R.allOff = told();
} finally {
  bus.off(EVENTS.EVENT, onEvent);
  leveling.setConfig({ enabled: kept[2].enabled });
  people.set(kept[0]);
  live.set(kept[1]);
}
// The switch on the screen, through the same way in as the others.
R.set = [(await community.control({ op: 'set', settings: { announce: { badges: false } } })).settings.announce, (await community.control({ op: 'set', settings: { announce: { badges: 'yes' } } })).settings.announce];
await community.control({ op: 'set', settings: { announce: { badges: true } } });

test('a new achievement is told once, in chat and as an event; what somebody had before is not news', () => {
  assert.deepEqual([R.offSeed, R.seed], [false, { streak: 10, messages: 500 }]);
  assert.deepEqual(R.old, []);
  assert.deepEqual(R.ana, [['twitch', '🏅 ¡Ana consiguió un logro: 100 mensajes!', undefined]]);
  assert.deepEqual([R.anaEvent.user, R.anaEvent.platform, R.anaEvent.data], ['Ana', 'twitch', { badge: '100 mensajes', kind: 'messages', step: 100, userId: 'ann-Ana' }]);
  assert.deepEqual(R.again, []);
});

test('at most one line a minute with three people in it, and one every five minutes on YouTube', () => {
  assert.deepEqual(R.first.map((l) => l[1]), ['🏅 ¡B1 consiguió un logro: 100 mensajes!']);
  assert.deepEqual(R.early, []);
  assert.deepEqual(R.second.map((l) => l[1]), ['🏅 Logros nuevos: B2 (100 mensajes), B3 (100 mensajes), B4 (100 mensajes)']);
  assert.deepEqual(R.third.map((l) => l[1]), ['🏅 Logros nuevos: B5 (100 mensajes), B6 (100 mensajes)']);
  assert.deepEqual(R.y1.map((l) => l[0]), ['youtube']);
  assert.deepEqual(R.y2, [[], 'Y2'], 'the alert waited for YouTube, or YouTube did not wait');
  assert.deepEqual(R.y3.map((l) => [l[0], l[1]]), [['youtube', '🏅 ¡Y2 consiguió un logro: 500 mensajes!']]);
  assert.ok(R.many.length >= 2 && R.many.every((l) => Array.from(l).length <= 200), JSON.stringify(R.many));
  for (const n of R.manyNames) assert.equal(R.many.filter((l) => l.includes(`${n} (`) || l.includes(`¡${n} consiguió`)).length, 1, n);
});

test('it is told where they wrote, and never names anybody hidden or the channel itself', () => {
  assert.deepEqual(R.discord.map((l) => [l[0], l[2]]), [['discord', 'c1']]);
  assert.deepEqual(R.tiktok, [[], 'Tik']);
  assert.deepEqual(R.quiet, [[], 0]);
  assert.deepEqual(R.banCounted, { messages: 100 }, 'they were not looked at, so this proves nothing');
});

test('one earned with the stream off waits for their next line on stream; joining accounts is not an achievement', () => {
  assert.deepEqual(R.offline, []);
  assert.equal(R.backLive.length, 1);
  assert.deepEqual(R.joined, [[], 500]);
  assert.deepEqual(R.joinedNext.map((l) => l[1]), ['🏅 ¡M1 consiguió un logro: 1,000 mensajes!']);
});

test('a backup put back, or levels switched on later, do not make old things news', () => {
  assert.deepEqual([R.restored, R.afterRestore], [false, [[], true, { messages: 500 }]]);
  assert.deepEqual(R.levels, [[], { level: 10 }]);
});

test('chat can be off with the alert still on; with achievements off nothing is told or remembered', () => {
  assert.deepEqual(R.noChat, [[], 'Q']);
  assert.deepEqual([R.forgotten, R.allOff], [{ seeded: false, known: {} }, []]);
  assert.deepEqual(R.set, [{ badges: false }, { badges: false }]);
  assert.ok(EXCLUDED.includes('community_badges'));
});

test('an alert and an action can answer an achievement, with its words', () => {
  assert.ok(ALERT_TYPES.includes('badge_earned'));
  assert.equal(sampleEvent('badge_earned').data.badge, '10 directos seguidos');
  assert.ok(read('../../web/components/views/ActionsView.tsx').includes("{ value: 'badge_earned', label: t.triggerBadgeEarned"));
  assert.ok(read('../../web/components/views/AlertsView.tsx').includes("{ type: 'badge_earned', label: 'Earned an achievement'"));
  assert.ok(read('../../web/components/VariablePicker.tsx').includes("{ token: 'event.badge',"));
  assert.ok(read('../../web/components/views/CommunityView.tsx').includes('announce: { badges: on }'));
});
