/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: a ban in chat closing the community page
 * (server/engine/community-bans.js), and "!uptime" and "!followage"
 * (server/engine/stream-words.js).
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After community.js.
 */

import { SCRIPT_URL, assert, bus, collection, fs, normaliseChat, test } from './harness.js';

const bans = await import('../../engine/community-bans.js');
const community = await import('../../engine/community.js');
const signin = await import('../../engine/community-signin.js');
const board = await import('../../engine/community-board.js');
const words = await import('../../engine/stream-words.js');
const leveling = await import('../../leveling/index.js');
const twitch = await import('../../platforms/twitch.js');
const discord = await import('../../platforms/discord.js');
const youtube = await import('../../platforms/youtube.js');
const { MANIFEST, EXCLUDED } = await import('../../engine/backup.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');
words.initStreamWords();
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const creds = collection('twitch_credentials');
const kept = ['twitch_credentials', 'community_blocked', 'community_sessions', 'accounts', 'users', 'commands', 'actions', 'stream_words', 'stream_live']
  .map((n) => [n, collection(n)]).filter(([, c]) => c.get()).map(([n, c]) => [n, c, structuredClone(c.get())]);
const DAY = 86_400_000;
const asked = [];
/** What Twitch says: who is banned, who follows, since when it is live, and what the login may do. */
const T = { banned: [], down: false, follows: {}, live: '', scopes: ['moderator:read:followers'] };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  if (u.hostname === 'id.twitch.tv') return json({ scopes: T.scopes });
  if (u.hostname !== 'api.twitch.tv') return realFetch(url, init);
  asked.push(`${init?.method || 'GET'} ${u.pathname.replace('/helix', '')}${u.search}`);
  if (T.down) return json({ message: 'no' }, 500);
  // Twenty at most, whoever is asked about, as a page of Twitch's.
  if (u.pathname.endsWith('/moderation/banned')) { const about = u.searchParams.getAll('user_id'); return json({ data: T.banned.filter((b) => about.includes(b.user_id)).slice(0, 20) }); }
  if (u.pathname.endsWith('/moderation/bans')) return new Response(null, { status: 204 });
  if (u.pathname.endsWith('/channels/followers')) { const at = T.follows[u.searchParams.get('user_id')]; return json({ total: 9, data: at ? [{ followed_at: at }] : [] }); }
  if (u.pathname.endsWith('/streams')) return json({ data: T.live ? [{ started_at: T.live, title: 'x' }] : [] });
  if (u.pathname.endsWith('/users')) return json({ data: u.searchParams.get('login') === 'eva' ? [{ id: '905', login: 'eva', display_name: 'Eva' }] : [] });
  return json({ data: [] });
};

const B = {};
const W = {};
const realSay = { ...words._test.say };
try {
  creds.set({ ...creds.get(), userId: '900', login: 'elcanal', accessToken: 'x', clientId: 'x' });
  // ------------------------------------------------------------ bans
  collection('community_blocked').set({});
  let on = true;
  bans.initCommunityBans({ on: () => on });
  const list = () => signin.blockedList().map((b) => `${b.platform}:${b.id}:${b.from || 'hand'}`).sort();
  const ban = (platform, id, name = '') => bus.emit('viewer:ban', { platform, id, name });
  const unban = (platform, id) => bus.emit('viewer:unban', { platform, id });
  const isOut = (platform, id) => signin.isBlocked({ platform, id });

  // One person on Twitch and Discord: banned on one, out on both.
  const uid = leveling.personFor('twitch', '901', 'Malo');
  collection('accounts').update((a) => ({ ...a, 'discord:77000901': uid }));
  ban('twitch', '901', 'malo');
  B.banned = [list(), isOut('twitch', '901'), isOut('discord', '77000901'), isOut('twitch', '902')];
  unban('discord', '77000901');
  B.otherLifted = list();
  unban('twitch', '901');
  B.lifted = [list(), isOut('discord', '77000901')];

  // Turned away by hand: a ban changes nothing, and neither does its end.
  signin.block('twitch', '903', 'Aparte');
  ban('twitch', '903');
  unban('twitch', '903');
  B.byHand = list();
  signin.unblock('twitch', '903');
  // Let back in by hand while still banned: in until banned again.
  ban('twitch', '901');
  signin.unblock('twitch', '901');
  T.banned = [{ user_id: '901', expires_at: '' }];
  await bans.lookAgain(Date.now() + DAY);
  B.letBack = list();

  // The channel itself, nobody in particular, and with the page or its switch off.
  ban('twitch', '900');
  ban('twitch', '');
  on = false;
  ban('twitch', '904');
  on = true;
  B.never = list();

  // Discord's own server, and not another one.
  const guild = discord.getSettings().guildId;
  bus.emit('discord:member_ban', { guild_id: guild || '1', user: { id: '77000905', username: 'spam' } });
  B.discord = list();
  if (guild) bus.emit('discord:member_ban', { guild_id: '1', user: { id: '77000906', username: 'otro' } });
  B.otherServer = list().filter((k) => k.includes('906'));
  bus.emit('discord:member_unban', { guild_id: guild || '1', user: { id: '77000905' } });
  B.discordLifted = list();

  // Twitch asked again: who is still banned stays, a timeout is not a ban, and no answer changes nothing.
  for (const id of ['911', '912', '913']) ban('twitch', id);
  T.banned = [{ user_id: '911', expires_at: '' }, { user_id: '912', expires_at: new Date(Date.now() + DAY).toISOString() }];
  B.among = [...await twitch.bannedAmong(['911', '912', '913'])];
  T.banned = Array.from({ length: 45 }, (_, n) => ({ user_id: String(5000 + n), expires_at: '' }));
  B.many = (await twitch.bannedAmong(T.banned.map((b) => b.user_id))).size;
  T.down = true;
  B.downThrows = await twitch.bannedAmong(['911']).then(() => false, () => true);
  T.down = false;
  // Ended from the app: heard at once.
  await twitch.unbanUser('912');
  B.fromApp = list();
  collection('community_blocked').set({});

  // ------------------------------------------------------------ the words
  const lines = [];
  for (const p of Object.keys(words._test.say)) words._test.say[p] = async (chat, line) => { lines.push(`${p}: ${line}`); };
  words.setWords({ uptime: { enabled: true, word: '!uptime' }, followage: { enabled: true, word: '!followage' } });
  const say = async (msg, over = {}, fresh = true) => {
    if (fresh) words._test.forget();
    lines.length = 0;
    await words._test.onChat(normaliseChat({ platform: 'twitch', user: 'Ana', userId: '901', msg, ...over }));
    return lines.join(' / ');
  };
  collection('stream_live').update((v) => ({ ...v, session: null }));
  W.off = await say('!uptime');
  T.live = new Date(Date.now() - 135 * 60_000).toISOString();
  W.live = await say('!UPTIME');
  W.again = await say('!uptime', { userId: '902' }, false);
  W.elsewhere = await say('!uptime', { platform: 'youtube' }, false);
  T.live = '';
  collection('stream_live').update((v) => ({ ...v, session: { id: 's1', startedAt: Date.now() - 20 * 60_000, endedAt: 0 } }));
  W.onlyYoutube = await say('!uptime', { platform: 'youtube' });
  collection('stream_live').update((v) => ({ ...v, session: { ...v.session, startedAt: Date.now() - 69 * DAY } }));
  W.missedEnd = await say('!uptime');

  T.follows = { 901: '2024-03-05T10:00:00Z', 905: new Date(Date.now() - 3_600_000).toISOString() };
  W.mine = await say('!followage');
  W.soon = await say('!followage', {}, false);
  W.named = await say('!followage @Eva', { userId: '902' });
  W.nobody = await say('!followage nadie_asi');
  W.odd = await say('!followage <b>');
  W.not = await say('!followage', { user: 'Leo', userId: '902' });
  W.owner = await say('!followage', { user: 'ElCanal', userId: '900' });
  W.linked = await say('!followage', { platform: 'discord', userId: '77000901' });
  W.unlinked = await say('!followage', { platform: 'youtube', user: 'Beto', userId: 'UCnadie' });
  T.scopes = [];
  W.noScope = await say('!followage', { user: 'Leo', userId: '902' });
  T.scopes = ['moderator:read:followers'];
  W.bot = await say('!uptime', { isBot: true });
  W.tiktok = await say('!uptime', { platform: 'tiktok' });
  W.within = await say('cuánto !uptime');

  // On the community page's list while they are on, and the streamer's own command comes first in both.
  const onPage = () => board.commandList().filter((c) => c.says === 'uptime' || c.says === 'followage').map((c) => c.words[0]);
  W.page = onPage();
  collection('commands').set([{ id: 'c-up', name: 'Mi uptime', triggers: ['!uptime'], enabled: true, permissions: { anyone: true } }]);
  collection('actions').set([{ id: 'a-up', name: 'x', enabled: true, trigger: { type: 'command_trigger', config: { commandId: 'c-up' } }, actions: [{ id: '1', type: 'twitch_chat', config: { message: 'hola' } }] }]);
  W.own = [await say('!uptime'), onPage()];
  collection('commands').set([]);
  W.set = words.control({ op: 'settings', settings: { uptime: { word: '!Tiempo' }, followage: { enabled: false, word: 'a b c' } } });
  W.changed = [await say('!uptime') !== '', await say('!tiempo') !== '', await say('!followage'), onPage()];
  W.bad = words.setWords({ uptime: { word: '¡¡' } }).uptime;
} finally {
  globalThis.fetch = realFetch;
  Object.assign(words._test.say, realSay);
  bans.initCommunityBans({ on: () => false });
  for (const [, c, was] of kept) c.set(was);
}

test('a ban in chat closes the community page on every account of theirs, and its end opens it again', () => {
  assert.deepEqual(B.banned, [['twitch:901:ban'], true, true, false]);
  assert.deepEqual(B.otherLifted, ['twitch:901:ban'], 'the end of another account\'s ban lifted it');
  assert.deepEqual(B.lifted, [[], false]);
  assert.deepEqual(B.discord, ['discord:77000905:ban']);
  assert.deepEqual(B.otherServer, []);
  assert.deepEqual(B.discordLifted, []);
});

test('what the streamer decided by hand is left alone, and so are the channel and a page that is off', () => {
  assert.deepEqual(B.byHand, ['twitch:903:hand']);
  assert.deepEqual(B.letBack, []);
  assert.deepEqual(B.never, []);
  assert.deepEqual(community.DEFAULT_COMMUNITY.turnAway, { bans: true });
  assert.equal(community.getSettings().turnAway.bans, true, 'settings from before the switch have it on');
});

test('Twitch says who is still banned: a timeout is not a ban, and no answer is not "nobody"', () => {
  assert.deepEqual(B.among, ['911']);
  assert.equal(B.many, 45, 'somebody still banned was left off Twitch\'s answer');
  assert.equal(B.downThrows, true);
  assert.deepEqual(B.fromApp, ['twitch:911:ban', 'twitch:913:ban']);
  assert.ok(asked.some((a) => a.startsWith('GET /moderation/banned') && a.includes('user_id=911&user_id=912')), 'asked in one go');
  const tw = read('../platforms/twitch.js');
  const timeout = tw.slice(tw.indexOf("client.on('timeout'"), tw.indexOf("client.on('ban'"));
  assert.ok(!timeout.includes('viewer:ban'), 'a timeout closes the page');
  assert.ok(read('../platforms/discord.js').includes("case 'GUILD_BAN_REMOVE':"));
});

test('YouTube: a ban its chat tells of counts, and a timeout does not', () => {
  const heard = [];
  const on = (b) => heard.push(b.id);
  bus.on('viewer:ban', on);
  const item = (type, id) => ({ id: `b-${id}`, snippet: { type: 'userBannedEvent', userBannedDetails: { banType: type, bannedUserDetails: { channelId: id, displayName: 'X' } } }, authorDetails: { displayName: 'Mod', channelId: 'UCmod' } });
  const handle = youtube.handleMessage;
  handle(item('permanent', 'UCout'));
  handle(item('temporary', 'UCrest'));
  handle(item('PERMANENT', 'UCstream'));
  bus.off('viewer:ban', on);
  assert.deepEqual(heard, ['UCout', 'UCstream'], 'the streamed chat writes it in capitals');
});

test('"!uptime" says how long the stream has been on, once for everybody who asks', () => {
  assert.equal(W.off, 'twitch: Ahora mismo no hay directo.');
  assert.equal(W.live, 'twitch: Llevamos 2 h 15 min en directo.');
  assert.equal(W.again, '');
  assert.equal(W.elsewhere, 'youtube: Llevamos 2 h 15 min en directo.');
  assert.equal(W.onlyYoutube, 'youtube: Llevamos 20 min en directo.');
  assert.equal(W.missedEnd, W.off, 'a stream whose end was missed is not still on');
  assert.deepEqual([W.bot, W.tiktok, W.within], ['', '', '']);
});

test('"!followage" says since when somebody follows, and says so plainly when it cannot', () => {
  assert.match(W.mine, /^twitch: Ana sigue el canal desde hace .+ \(5 de marzo de 2024\)\.$/);
  assert.equal(W.soon, '');
  assert.match(W.named, /^twitch: Eva sigue el canal desde hace menos de un día \(.+\)\.$/);
  assert.equal(W.nobody, 'twitch: No encuentro esa cuenta en Twitch.');
  assert.equal(W.odd, W.nobody);
  assert.equal(W.not, 'twitch: Leo no sigue el canal en Twitch.');
  assert.equal(W.owner, 'twitch: ElCanal es quien lleva el canal.');
  assert.match(W.linked, /^discord: Ana sigue el canal desde hace /);
  assert.match(W.unlinked, /^youtube: Beto, solo puedo verlo en Twitch/);
  assert.equal(W.noScope, 'twitch: Ahora mismo no puedo mirarlo.', 'without the permission, "does not follow" is not something it knows');
});

test('how long somebody has followed is counted as a calendar has it', () => {
  const at = (s) => Date.parse(`${s}T12:00:00Z`);
  const span = (a, b) => words.longFor(at(a), at(b));
  assert.equal(span('2024-03-05', '2025-06-17'), '1 año, 3 meses y 12 días');
  assert.equal(span('2024-01-31', '2024-02-29'), '1 mes');
  assert.equal(span('2024-01-31', '2024-03-01'), '1 mes y 1 día');
  assert.equal(span('2023-12-31', '2024-12-31'), '1 año');
  assert.equal(span('2024-05-10', '2024-05-12'), '2 días');
  assert.equal(span('2024-05-10', '2024-05-10'), 'menos de un día');
  assert.equal(span('2024-05-20', '2024-07-19'), '1 mes y 29 días');
});

test('the two words are the streamer\'s to change, their own command comes first, and the screens have them', () => {
  assert.deepEqual(W.page.sort(), ['!followage', '!uptime']);
  assert.deepEqual(W.own, ['', ['!followage']]);
  assert.deepEqual(W.set, { uptime: { enabled: true, word: '!tiempo' }, followage: { enabled: false, word: 'a' } });
  assert.deepEqual(W.changed, [false, true, '', ['!tiempo']]);
  assert.deepEqual(W.bad, { enabled: true, word: '!tiempo' }, 'a word it cannot use keeps the one before');
  assert.ok(MANIFEST.some((e) => e.name === 'stream_words') && !EXCLUDED.includes('stream_words'), 'kept in backups');
  assert.equal(mayAsk({ role: 'mod' }, C2S.STREAM_WORDS, { op: 'settings' }), true, 'like the commands beside them');
  assert.equal(mayAsk({ role: 'page' }, C2S.STREAM_WORDS, { op: 'settings' }), false);
  assert.ok(read('../../web/components/views/StudioView.tsx').includes('<BuiltInWords'));
  assert.ok(read('../../web/components/views/CommunityView.tsx').includes('data-community-bans'));
  const page = read('../community/page/board.js');
  assert.equal(page.match(/followage: '/g)?.length, 2, 'the page says what it does in both languages');
});
