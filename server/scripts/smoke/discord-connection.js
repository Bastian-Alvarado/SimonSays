/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the bot's line to Discord (server/platforms/discord.js) —
 * picking a dropped session up where it was, starting over when it cannot,
 * waiting longer between tries, saying why it is refused; a request that
 * survives a dropped connection without posting twice; messages kept within
 * Discord's lengths; one deleted in Discord going from here too; and the
 * reaction menus, put there by the server.
 *
 * The gateway is a small one of its own on this computer. Runs in order with
 * the other feature files, on the one engine the harness boots — through
 * scripts/smoke.js, never on its own.
 */

import fs from 'node:fs';
import { assert, bus, collection, EVENTS, SCRIPT_URL, test } from './harness.js';

const { WebSocketServer } = await import('ws');
const discord = await import('../../platforms/discord.js');
const roles = await import('../../engine/discord-roles.js');
const leveling = await import('../../leveling/index.js');
const roleSync = await import('../../engine/role-sync.js');
const moderation = await import('../../engine/moderation.js');
const announcer = await import('../../engine/announce.js');
const { config } = await import('../../config.js');

const GUILD = '900000000000000071';
const CHANNEL = '700000000000000071';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 3000) => { for (let t = 0; t < ms && !ok(); t += 20) await wait(20); return ok(); };

const settings = collection('discord_settings', {});
const settingsBefore = settings.get();
settings.set({ ...settingsBefore, guildId: GUILD, channelId: CHANNEL });
const tokenBefore = config.discord.botToken;
config.discord.botToken = 'test-token';

const calls = [];
let answer = null;
let nextId = 970000000000000000n;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).includes('discord.com')) return realFetch(url, init);
  const call = { method: init.method || 'GET', route: String(url).replace(/^.*\/api\/v10/, ''), body: typeof init.body === 'string' ? JSON.parse(init.body) : null };
  calls.push(call);
  const own = answer?.(call);
  if (own instanceof Error) throw own;
  if (own) return own;
  if (call.method === 'POST' && call.route.endsWith('/messages')) { nextId += 1n; return new Response(JSON.stringify({ id: String(nextId) }), { status: 200 }); }
  if (call.method === 'GET' && /\/(channels|roles|emojis|guilds)$/.test(call.route)) return new Response('[]', { status: 200 });
  if (call.method === 'GET') return new Response('{}', { status: 200 });
  return new Response(null, { status: 204 });
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const lost = (code) => Object.assign(new TypeError('fetch failed'), { cause: { code } });

// ---------------------------------------------------------------- the gateway

const heard = [];
const closes = [];
let sockets = [];
const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
await new Promise((r) => server.once('listening', r));
const at = `ws://127.0.0.1:${server.address().port}`;
let resumeAt = `${at}/resume`;
let refuse = 0;
server.on('connection', (socket, req) => {
  sockets.push(socket);
  const from = req.url.startsWith('/resume') ? 'resume' : 'front';
  if (refuse) { socket.close(refuse); return; }
  socket.on('close', (code) => closes.push(code));
  socket.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 60_000 } }));
  socket.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.op !== 2 && m.op !== 6) return;
    heard.push({ from, op: m.op, session: m.d.session_id, seq: m.d.seq, intents: m.d.intents });
    if (m.op === 2) socket.send(JSON.stringify({ op: 0, s: 1, t: 'READY', d: { session_id: 's1', resume_gateway_url: resumeAt, user: { id: '42' }, guilds: [] } }));
    else socket.send(JSON.stringify({ op: 0, s: 5, t: 'RESUMED', d: {} }));
  });
});
const last = () => sockets.at(-1);
const say = (frame) => last().send(JSON.stringify(frame));

discord.gatewayForTests(at, 0.01);
await discord.connect();
await until(() => heard.length > 0);
await wait(60);
const identified = heard.at(-1);

// Discord asks for a new connection: the session is kept, and picked up.
say({ op: 7 });
await until(() => heard.length === 2);
await wait(60);
const resumed = heard.at(-1);
const closedWith = closes[0];
// The session cannot be resumed: a new one.
say({ op: 9, d: false });
await until(() => heard.length === 3);
await wait(60);
const startedOver = heard.at(-1);
// Interrupted, but still good.
say({ op: 9, d: true });
await until(() => heard.length === 4);
await wait(60);
const pickedUp = heard.at(-1);
// Discord says the session timed out: a new one.
last().close(4009);
await until(() => heard.length === 5);
await wait(60);
const timedOut = heard.at(-1);

// The address to resume at is gone: after a few tries, the front door.
const dead = new WebSocketServer({ port: 0, host: '127.0.0.1' });
await new Promise((r) => dead.once('listening', r));
resumeAt = `ws://127.0.0.1:${dead.address().port}/resume`;
await new Promise((r) => dead.close(r));
say({ op: 9, d: false });
await until(() => heard.length === 6);
await wait(60);
last().terminate();
await until(() => heard.length === 7, 6000);
await wait(60);
const frontDoor = heard.at(-1);
resumeAt = `${at}/resume`;

// ---------------------------------------------------------------- deleted in Discord

const deletions = [];
const onDelete = (e) => deletions.push(e);
bus.on(EVENTS.CHAT_DELETE, onDelete);
const lines = [];
const onChat = (c) => { if (c.platform === 'discord') lines.push(c); };
bus.on(EVENTS.CHAT, onChat);
const message = (over) => say({ op: 0, s: 9, t: 'MESSAGE_CREATE', d: { id: '1', guild_id: GUILD, channel_id: CHANNEL, content: 'hola', author: { id: '7', username: 'ana' }, ...over } });
message({ id: '5001' });
message({ id: '5002', guild_id: '900000000000000099', channel_id: '1' });
say({ op: 0, s: 10, t: 'MESSAGE_DELETE', d: { id: '5001', channel_id: CHANNEL, guild_id: GUILD } });
say({ op: 0, s: 11, t: 'MESSAGE_DELETE_BULK', d: { ids: ['5003', '5004'], channel_id: CHANNEL, guild_id: GUILD } });
say({ op: 0, s: 12, t: 'MESSAGE_DELETE', d: { id: '5005', channel_id: '1', guild_id: '900000000000000099' } });
await until(() => deletions.length >= 2);
await wait(60);
bus.off(EVENTS.CHAT_DELETE, onDelete);
bus.off(EVENTS.CHAT, onChat);

// A channel made while the bot runs is on the lists without a restart.
say({ op: 0, s: 13, t: 'CHANNEL_CREATE', d: { id: '8001', guild_id: GUILD, name: 'nuevo', type: 0 } });
await wait(60);
const channelsAfter = (discord.getCache().channels || []).some((c) => c.id === '8001');
say({ op: 0, s: 14, t: 'CHANNEL_DELETE', d: { id: '8001', guild_id: GUILD } });
await wait(60);
const channelsLast = (discord.getCache().channels || []).some((c) => c.id === '8001');

// Stopped by hand: closed for good, and offline at once.
const closesBefore = closes.length;
discord.disconnect();
await until(() => closes.length > closesBefore);
const stoppedWith = closes.at(-1);
// Refused for its token: no more tries, and the screen can say why.
refuse = 4004;
const opened = sockets.length;
await discord.connect();
await wait(300);
const triesWhenRefused = sockets.length - opened;
const why = discord.getStatus().problem;
refuse = 0;
discord.disconnect();
discord.gatewayForTests();
server.close();
for (const s of sockets) s.terminate();
sockets = [];

test('a dropped session is picked up where it was, and started over only when Discord says it is gone', () => {
  assert.deepEqual([identified.from, identified.op, identified.intents], ['front', 2, 34447]);
  assert.equal(closedWith, 4900, 'closed as if for good: Discord throws the session away');
  assert.deepEqual([resumed.from, resumed.op, resumed.session], ['resume', 6, 's1']);
  assert.deepEqual([startedOver.from, startedOver.op], ['front', 2]);
  assert.deepEqual([pickedUp.from, pickedUp.op], ['resume', 6], 'a session still good was thrown away');
  assert.deepEqual([timedOut.from, timedOut.op], ['front', 2]);
});

test('an address to resume at that is gone is given up for the front door, and the tries wait longer each time', () => {
  assert.deepEqual([frontDoor.from, frontDoor.op], ['front', 2]);
  assert.deepEqual([0, 1, 2, 3, 9].map(discord.reconnectWait), [5000, 10_000, 20_000, 30_000, 30_000]);
});

test('stopping the bot closes for good; a refused token is not tried again, and says so', () => {
  assert.equal(stoppedWith, 1000);
  assert.equal(triesWhenRefused, 1);
  assert.equal(why, 'token');
});

test('a message deleted in Discord goes from the chat here, by its own id; other servers are none of this', () => {
  assert.deepEqual(lines.map((l) => l.id), ['5001'], 'a message from another server counted as this chat');
  assert.deepEqual(deletions.map((d) => [d.platform, d.msgIds]), [['discord', ['5001']], ['discord', ['5003', '5004']]]);
});

test('a channel made or deleted while the bot runs is on the lists without a restart', () => {
  assert.equal(channelsAfter, true);
  assert.equal(channelsLast, false);
});

// ---------------------------------------------------------------- requests

let failures = 1;
answer = () => (failures-- > 0 ? lost('ENOTFOUND') : null);
calls.length = 0;
const afterOutage = await discord.sendMessage(CHANNEL, 'hola');
const triedTwice = calls.length;
// It may have arrived: posting it again could post it twice.
answer = () => lost('ECONNRESET');
calls.length = 0;
let dropped = null;
try { await discord.request('POST', `/channels/${CHANNEL}/messages`, { body: { content: 'x' } }); } catch (err) { dropped = err; }
const postedOnce = calls.length;
failures = 1;
answer = () => (failures-- > 0 ? new Response('<html>bad gateway</html>', { status: 502 }) : json({ id: '3' }));
const afterPage = await discord.request('GET', '/x');
answer = null;

calls.length = 0;
await discord.sendMessage(CHANNEL, `${'a'.repeat(1998)}😀😀`, {
  title: 't'.repeat(300), description: 'd'.repeat(5000), image: '/media/uploads/x.png', thumbnail: 'https://cdn.example/x.png',
  fields: [{ name: '', value: 'v'.repeat(2000), inline: true }],
});
const sent = calls.at(-1).body;
answer = () => new Response(null, { status: 204 });
globalThis.fetch = ((inner) => async (url, init) => { if (String(url).includes('/webhooks/hook')) calls.push({ route: 'hook', body: JSON.parse(init.body) }); return inner(url, init); })(globalThis.fetch);
await discord.postWebhook('https://discord.com/api/webhooks/hook/x', '@everyone hola').catch(() => {});
const hook = calls.find((c) => c.route === 'hook');
answer = null;

test('a request survives a dropped connection, and a message that may have arrived is never sent twice', () => {
  assert.ok(afterOutage?.id, 'the message was lost to a moment without a connection');
  assert.equal(triedTwice, 2);
  assert.equal(postedOnce, 1);
  assert.equal(dropped.offline, true);
  assert.equal(afterPage.id, '3', 'an answer that is a web page was not tried again');
});

test('a message is cut to the lengths Discord takes, never through an emoji, and a picture it cannot fetch is left out', () => {
  assert.ok(sent.content.length <= 2000 && sent.content.endsWith('…'));
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(sent.content), 'half an emoji');
  const [e] = sent.embeds;
  assert.deepEqual([e.title.length, e.description.length, e.fields[0].value.length], [256, 4096, 1024]);
  assert.equal(e.fields[0].name, '\u200b');
  assert.equal(e.image, undefined);
  assert.equal(e.thumbnail.url, 'https://cdn.example/x.png');
});

test('a webhook pings only who the step says', () => {
  assert.deepEqual(hook.body.allowed_mentions, { parse: ['users'] });
  assert.ok(fs.readFileSync(new URL('../engine/steps.js', SCRIPT_URL), 'utf8').includes('postWebhook(cfg.webhookUrl, content, discord.mentionsFrom?.(template))'));
});

// ---------------------------------------------------------------- reaction menus

const reactionBefore = roles.snapshot().reactionRoleConfigs;
let onMessage = [];
answer = (c) => {
  if (c.method === 'PUT' && c.route.includes('/reactions/')) onMessage.push(decodeURIComponent(c.route.split('/')[6]));
  if (c.method === 'GET' && /\/messages\/\d+$/.test(c.route)) return json({ reactions: onMessage.map((name) => ({ me: true, emoji: { name } })) });
  return null;
};
const menu = { id: 'rr1', name: 'Colores', channelId: CHANNEL, messageId: '', content: 'Elige', mode: 'standard', mappings: [{ emoji: '🔴', roleId: '1' }, { emoji: '🔵', roleId: '2' }, { emoji: '', roleId: '3' }] };
roles.store.setReactionRoles([menu]);
calls.length = 0;
const [one, two] = await Promise.all([roles.publishReactionRole('rr1'), roles.publishReactionRole('rr1')]);
await until(() => calls.filter((c) => c.method === 'PUT').length >= 2, 5000);
const posts = calls.filter((c) => c.method === 'POST').length;
const reacted = calls.filter((c) => c.method === 'PUT').map((c) => decodeURIComponent(c.route.split('/reactions/')[1]));
await wait(700);
// A screen that had not heard it was posted saves the menu: its message is not forgotten.
roles.store.setReactionRoles([{ ...menu, mappings: [{ emoji: '🔵', roleId: '2' }] }]);
const kept = roles.snapshot().reactionRoleConfigs[0].messageId;
onMessage = ['🔴', '🔵'];
calls.length = 0;
await roles.publishReactionRole('rr1');
await until(() => calls.some((c) => c.method === 'DELETE'), 3000);
await wait(300);
const changed = calls.map((c) => `${c.method} ${decodeURIComponent(c.route).replace(/^.*\/messages\/\d+/, '')}`);
await roles.unpublishReactionRole('rr1');
const takenDown = calls.at(-1);
bus.emit('discord:message_delete', { channelId: CHANNEL, ids: [kept] });
const afterGone = roles.snapshot().reactionRoleConfigs[0].messageId;
roles.store.setReactionRoles(reactionBefore);

test('a reaction menu is put in Discord by the server, once, with its reactions, and changed in place', () => {
  assert.equal(posts, 1, 'two presses posted two menus');
  assert.equal(one.messageId, two.messageId);
  assert.deepEqual(reacted, ['🔴/@me', '🔵/@me']);
  assert.equal(kept, one.messageId, 'a save from a screen that had not heard forgot where the menu is');
  assert.deepEqual(changed, ['PATCH ', 'GET ', 'DELETE /reactions/🔴/@me']);
});

test('deleting a reaction menu everywhere takes its message down, and one deleted in Discord says so here', () => {
  assert.deepEqual([takenDown.method, takenDown.route], ['DELETE', `/channels/${CHANNEL}/messages/${kept}`]);
  assert.equal(afterGone, '');
  const hookSrc = fs.readFileSync(new URL('../../web/hooks/useStreamSystem.ts', SCRIPT_URL), 'utf8');
  assert.ok(hookSrc.includes("deleteReactionRole: async (id: string, everywhere = false)") && hookSrc.includes("op: 'unpublish_reaction_role', id"));
  const view = fs.readFileSync(new URL('../../web/components/views/ReactionRolesView.tsx', SCRIPT_URL), 'utf8');
  assert.ok(view.includes('handleSyncReactionRole(config);'), 'a new menu is saved and never posted');
  for (const name of ['ReactionRolesView', 'DiscordButtonsView', 'LevelsView', 'RoleManagementView']) {
    assert.ok(!fs.readFileSync(new URL(`../../web/components/views/${name}.tsx`, SCRIPT_URL), 'utf8').includes('opacity-0 group-hover:opacity-100'), `${name} hides a button a phone cannot find`);
  }
});

// ---------------------------------------------------------------- roles for a role button, levels, coming back

answer = null;
calls.length = 0;
bus.emit('discord:interaction', { id: 'b1', application_id: 'app', token: 'tk', type: 3, guild_id: GUILD, locale: 'es-419', member: { roles: [], user: { id: '7001', username: 'ana' } }, data: { custom_id: 'role:555' } });
await until(() => calls.some((c) => c.route.startsWith('/webhooks/app')), 4000);
const inSpanish = calls.find((c) => c.route.startsWith('/webhooks/app'))?.body?.content;
bus.emit('discord:interaction', { id: 'b2', application_id: 'app2', token: 'tk', type: 3, guild_id: GUILD, locale: 'en-US', member: { roles: ['555'], user: { id: '7001', username: 'ana' } }, data: { custom_id: 'role:555' } });
await until(() => calls.some((c) => c.route.startsWith('/webhooks/app2')), 4000);
const inEnglish = calls.find((c) => c.route.startsWith('/webhooks/app2'))?.body?.content;

test('a role button answers in the language of whoever pressed it', () => {
  assert.match(inSpanish, /^Te di el rol/);
  assert.match(inEnglish, /^Removed/);
});

const levelsBefore = leveling.getConfig();
leveling.setConfig({ enabled: true, roleRewards: [{ level: 1, roleId: 'lv1' }, { level: 5, roleId: 'lv5' }, { level: 99, roleId: 'lv99' }] });
const uid = leveling.personFor('twitch', 'lv-1', 'Nivel', '');
answer = (c) => (c.method === 'GET' && c.route === `/guilds/${GUILD}/members/7100` ? json({ roles: ['lv1'] }) : null);
collection('users', {}).update((v) => ({ ...v, [uid]: { ...v[uid], xp: 5000, level: 7 } }));
calls.length = 0;
leveling.link({ platform: 'twitch', id: 'lv-1', username: 'Nivel' }, { platform: 'discord', id: '7100' });
await until(() => calls.some((c) => c.method === 'PUT'), 3000);
await wait(400);
const given = calls.filter((c) => c.method === 'PUT').map((c) => c.route);
calls.length = 0;
bus.emit('discord:member_join', { guild_id: '900000000000000099', user: { id: '7100', username: 'nivel' } });
await wait(300);
const otherServer = calls.filter((c) => c.route.includes('/members/7100')).length;
bus.emit('discord:member_join', { guild_id: GUILD, user: { id: '7100', username: 'nivel' } });
await until(() => calls.some((c) => c.method === 'PUT' && c.route.endsWith('/roles/lv5')), 4000);
const onReturn = calls.some((c) => c.method === 'PUT' && c.route.endsWith('/roles/lv5'));
leveling.setConfig({ enabled: levelsBefore.enabled, roleRewards: levelsBefore.roleRewards || [] });

test('levels earned elsewhere give their roles on linking Discord, and again on coming back to the server', () => {
  assert.deepEqual(given, [`/guilds/${GUILD}/members/7100/roles/lv5`], 'only the ones earned and not held');
  assert.equal(otherServer, 0, 'joining another server the bot is in counted');
  assert.equal(onReturn, true);
});

// Discord out of reach is not an answer: looked at again the next time.
const mappingsBefore = roles.getRoleMappings();
roles.store.setRoleMappings({ ...mappingsBefore, subscriberTier1: 'subrole' });
bus.emit(EVENTS.SUBSCRIBER_LIST, Object.assign([{ user_id: 'lv-1', tier: '1000' }], { complete: true }));
await wait(700);
answer = (c) => (c.route.includes('/members/7100') ? lost('ECONNRESET') : null);
roles.store.setRoleMappings({ ...mappingsBefore, subscriberTier1: 'subrole2' });
await roleSync.link({ platform: 'twitch', platformId: 'lv-1', platformName: 'Nivel', discordId: '7100', discordName: 'nivel' }).catch(() => {});
answer = (c) => (c.method === 'GET' && c.route.includes('/members/7100') ? json({ roles: [] }) : null);
calls.length = 0;
bus.emit(EVENTS.SUBSCRIBER_LIST, Object.assign([{ user_id: 'lv-1', tier: '2000' }], { complete: true }));
bus.emit(EVENTS.SUBSCRIBER_LIST, Object.assign([{ user_id: 'lv-1', tier: '1000' }], { complete: true }));
await until(() => calls.some((c) => c.route.endsWith('/roles/subrole2')), 4000);
const tryAgain = calls.some((c) => c.method === 'PUT' && c.route.endsWith('/roles/subrole2'));
roles.store.setRoleMappings(mappingsBefore);
for (const k of ['discord:7100']) roleSync.unlink(k);

test('a person Discord could not be asked about is not taken as done', () => {
  assert.equal(tryAgain, true);
});

// ---------------------------------------------------------------- the mod log

answer = null;
moderation.control({ settings: { logChannelId: '700000000000000079' } });
const logged = () => calls.filter((c) => c.method === 'POST' && c.route === '/channels/700000000000000079/messages').length;
calls.length = 0;
const end = new Date(Date.now() + 86_400_000).toISOString();
moderation._test.onDiscordMember({ guild_id: '900000000000000099', user: { id: '7200', username: 'x' }, communication_disabled_until: end });
moderation._test.onDiscordMember({ guild_id: GUILD, user: { id: '7201', username: 'y' }, communication_disabled_until: end });
moderation._test.onDiscordMember({ guild_id: GUILD, user: { id: '7201', username: 'y' }, communication_disabled_until: end });
await until(() => logged() > 0);
await wait(400);
const timeoutsLogged = logged();
const onDisk = collection('moderation', {}).get().timeouts;
moderation.control({ settings: { logChannelId: '' } });

test('the mod log hears only this server, and a timeout once — also after a restart', () => {
  assert.equal(timeoutsLogged, 1);
  assert.deepEqual(Object.keys(onDisk).filter((k) => k.startsWith('72')), ['7201']);
});

// ---------------------------------------------------------------- going live, with things going wrong

const announceBefore = announcer.getAnnounce();
const greetingsBefore = roles.snapshot().welcomeGoodbyeConfig;
announcer.waitsForTests({ over: 200, again: 60 });
announcer.setAnnounce({ enabled: true, channelId: '700000000000000072', roleId: '800000000000000009', delaySeconds: 0, whenOver: 'delete', recap: { enabled: false }, message: 'en vivo' });
const live = (type) => bus.emit(EVENTS.EVENT, { type, platform: 'obs', user: 'OBS', data: {} });
const announced = () => calls.filter((c) => c.method === 'POST' && c.route === '/channels/700000000000000072/messages');
calls.length = 0;
let down = 2;
answer = (c) => (c.method === 'POST' && c.route === '/channels/700000000000000072/messages' && down-- > 0 ? new Response('no', { status: 503 }) : null);
// Every try of the request itself fails first, then the announcement is tried again whole.
down = 5;
live('obs_stream_started');
await until(() => Boolean(announcer.getAnnounce().last), 25_000);
const afterDown = announcer.getAnnounce().last;
const sameNonce = new Set(announced().map((c) => c.body.nonce)).size;
answer = null;
// OBS stops and starts again at once: the same stream.
calls.length = 0;
live('obs_stream_stopped');
await wait(60);
live('obs_stream_started');
await wait(500);
const twice = announced().length;
const stillUp = announcer.getAnnounce().last?.messageId === afterDown?.messageId;
// A test while live: in the test channel, pinging nobody, and the real post stays the one to follow.
roles.store.setWelcomeGoodbye({ ...greetingsBefore, testChannelId: '700000000000000073' });
await announcer.announce({ test: true });
const tested = calls.filter((c) => c.method === 'POST').at(-1);
const followed = announcer.getAnnounce().last?.messageId === afterDown?.messageId;
live('obs_stream_stopped');
await until(() => !announcer.getAnnounce().last, 2000);
const takenAway = calls.some((c) => c.method === 'DELETE' && c.route.endsWith(`/messages/${afterDown?.messageId}`));
// Kept as it is when over; the next one stops before its post goes, and comes back at once: still announced.
await wait(300);
announcer.setAnnounce({ whenOver: 'keep' });
live('obs_stream_started');
await until(() => Boolean(announcer.getAnnounce().last), 3000);
live('obs_stream_stopped');
const owed = Boolean(announcer.getAnnounce().overAt);
await until(() => !announcer.getAnnounce().overAt, 2000);
const settled = announcer.getAnnounce().last;
announcer.setAnnounce({ delaySeconds: 1 });
calls.length = 0;
live('obs_stream_started');
await wait(50);
live('obs_stream_stopped');
await wait(50);
live('obs_stream_started');
await until(() => announced().length > 0, 3000);
const falseStart = announced().length;
live('obs_stream_stopped');
await until(() => !announcer.getAnnounce().overAt, 2000);
announcer.waitsForTests();
roles.store.setWelcomeGoodbye(greetingsBefore);
announcer.setAnnounce(announceBefore);

test('a go-live post waits for Discord to be back rather than being lost, and is only ever one', () => {
  assert.ok(afterDown?.messageId, 'the announcement was lost');
  assert.equal(sameNonce, 1);
});

test('a stream that drops and comes straight back is not announced twice', () => {
  assert.equal(twice, 0);
  assert.equal(stillUp, true);
  assert.equal(takenAway, true, 'the post was not taken down once the stream was really over');
});

test('a false start is still announced when it comes back, and what is owed when a stream stops outlives a restart', () => {
  assert.equal(owed, true, 'nothing on disk says the post is still to be marked over');
  assert.equal(settled, null);
  assert.equal(falseStart, 1);
  assert.match(fs.readFileSync(new URL('../engine/announce.js', SCRIPT_URL), 'utf8'), /onEvent\);\s+finishLeftOver\(\);/);
});

test('a test announcement goes to the test channel, pings nobody, and leaves the real one alone', () => {
  assert.equal(tested.route, '/channels/700000000000000073/messages');
  assert.deepEqual(tested.body.allowed_mentions, { parse: [] });
  assert.equal(followed, true);
});

globalThis.fetch = realFetch;
config.discord.botToken = tokenBefore;
settings.set(settingsBefore);
