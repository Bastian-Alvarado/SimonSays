/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: moderation across somebody's accounts (server/engine/
 * moderation.js) — a ban on Twitch written in the mod log with every other
 * account of theirs and buttons for those; only a moderator's press doing
 * anything; banning and timing out on Discord from a press or from the
 * screen; a Discord timeout seen and logged, and the bot's own not twice; and
 * who did it and why, from Discord's audit log and Twitch's EventSub.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After game-requests.js.
 */

import fs from 'node:fs';
import { assert, bus, collection, test } from './harness.js';

const moderation = await import('../../engine/moderation.js');
const roleSync = await import('../../engine/role-sync.js');
const leveling = await import('../../leveling/index.js');
const { config } = await import('../../config.js');
moderation.initModeration();
// Who did it is waited for a moment; here, a short one.
moderation._test.waitForWho(100);

const GUILD = '900000000000000055';
const LOG = '700000000000009001';
const settings = collection('discord_settings', {});
const settingsBefore = settings.get();
settings.set({ ...settingsBefore, guildId: GUILD });
const cache = collection('discord_cache', {});
const cacheBefore = cache.get();
cache.set({ ...cacheBefore, roles: [...(cacheBefore.roles || []), { id: '900000000000000056', name: 'Mods', permissions: String(1n << 13n) }] });

const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).includes('discord.com')) return realFetch(url, init);
  const route = String(url).replace(/^.*\/api\/v10/, '');
  calls.push({ method: init.method || 'GET', route, why: init.headers?.['X-Audit-Log-Reason'], body: typeof init.body === 'string' ? JSON.parse(init.body) : null });
  if (route.endsWith('/members/880000000000000077') && (init.method || 'GET') === 'GET') return new Response(JSON.stringify({ nick: 'Moddy *', user: { id: '880000000000000077', username: 'moddy77' } }), { status: 200 });
  if (/\/members\/\d+$/.test(route) && (init.method || 'GET') === 'GET') return new Response(JSON.stringify({ message: 'Unknown Member' }), { status: 404 });
  return new Response(JSON.stringify({ id: '1' }), { status: 200 });
};
const tokenBefore = config.discord.botToken;
config.discord.botToken = 'test-token';

await roleSync.link({ platform: 'twitch', platformId: '5501', platformName: 'Trol', discordId: '880000000000005501', discordName: 'TrolD' });
await roleSync.addAccount({ to: 'twitch:5501', platform: 'youtube', platformId: 'UCtrol000000000000000000', platformName: 'Trol YT' });
const uid = leveling.getAccounts()['twitch:5501'];
moderation.control({ settings: { logChannelId: LOG } });

// Banned on Twitch: into the log, with buttons for Discord and YouTube.
const before = calls.length;
bus.emit('mod:action', { platform: 'twitch', kind: 'ban', userId: '5501', user: 'Trol', reason: 'spam' });
await new Promise((r) => setTimeout(r, 300));
const logged = calls.slice(before).find((c) => c.method === 'POST' && c.route === `/channels/${LOG}/messages`);

// Somebody who is not a moderator presses Ban on Discord: nothing.
await moderation._test.onInteraction({ id: 'i1', token: 't', guild_id: GUILD, member: { user: { id: '880000000000000099' }, roles: [] }, data: { custom_id: `mod:ban:discord:${uid}` } });
const refused = calls.at(-1);
const bannedBefore = calls.some((c) => c.method === 'PUT' && c.route === `/guilds/${GUILD}/bans/880000000000005501`);
// A moderator does.
await moderation._test.onInteraction({ id: 'i2', token: 't', guild_id: GUILD, member: { user: { id: '880000000000000098', username: 'moddy' }, roles: ['900000000000000056'] }, data: { custom_id: `mod:ban:discord:${uid}` }, message: { id: '4242', channel_id: LOG, embeds: [{ title: 'Ban en Twitch', description: 'Trol', color: 1, footer: { text: 'pie' }, fields: [{ name: 'Hecho', value: '✅ Antes — por Otra' }] }] } });
// Another moderator had pressed on the same entry, as it was before that.
await moderation._test.onInteraction({ id: 'i3', token: 't', guild_id: GUILD, member: { user: { id: '880000000000000098', username: 'otra' }, roles: ['900000000000000056'] }, data: { custom_id: `mod:timeout:discord:${uid}` }, message: { id: '4242', channel_id: LOG, embeds: [{ title: 'Ban en Twitch' }] } });
const notedBoth = calls.filter((c) => c.method === 'PATCH' && c.route === `/channels/${LOG}/messages/4242`).at(-1);
const noted = calls.find((c) => c.method === 'PATCH' && c.route === `/channels/${LOG}/messages/4242`);
const banned = calls.find((c) => c.method === 'PUT' && c.route === `/guilds/${GUILD}/bans/880000000000005501`);
const answered = calls.find((c) => c.method === 'PATCH' && c.route.endsWith('/messages/@original'));
// From the screen: a timeout on Discord; Discord then tells of it, and the log does not say it twice.
const logBefore = calls.filter((c) => c.route === `/channels/${LOG}/messages`).length;
const timedOut = await moderation.control({ op: 'act', uid, platform: 'discord', action: 'timeout' });
const patch = calls.filter((c) => c.method === 'PATCH' && c.route === `/guilds/${GUILD}/members/880000000000005501`).at(-1);
moderation._test.onDiscordMember({ user: { id: '880000000000005501', username: 'trold' }, communication_disabled_until: new Date(Date.now() + 3_600_000).toISOString() });
await new Promise((r) => setTimeout(r, 200));
const logAfter = calls.filter((c) => c.route === `/channels/${LOG}/messages`).length;
// Somebody else timed out in Discord by a moderator by hand: logged.
moderation._test.onDiscordMember({ user: { id: '880000000000005599', username: 'otro' }, communication_disabled_until: new Date(Date.now() + 600_000).toISOString() });
await new Promise((r) => setTimeout(r, 200));
const otherLogged = calls.filter((c) => c.route === `/channels/${LOG}/messages`).length;

// Who and why. What the mod log was sent, in order: it goes out through a queue, so it is read once, at the end.
const whoFrom = calls.length;
const inLog = async (...tell) => {
  for (const [name, d] of tell) { bus.emit(name, d); await new Promise((r) => setTimeout(r, 20)); }
  await new Promise((r) => setTimeout(r, 130));
};
const MOD = '880000000000000077';
const audit = (action_type, target_id, extra = {}) => ['discord:audit', { guild_id: GUILD, action_type, target_id, user_id: MOD, ...extra }];
const ban = (id) => ['discord:member_ban', { guild_id: GUILD, user: { id, username: `u${id.slice(-2)}` } }];
await inLog(ban('880000000000005601'), audit(22, '880000000000005601', { reason: 'spam de links' }));
await inLog(audit(22, '880000000000005602'), ban('880000000000005602'));
await inLog(ban('880000000000005603'));
await inLog(audit(20, '880000000000005604', { reason: 'pesado' }));
await inLog(['discord:member_unban', { guild_id: GUILD, user: { id: '880000000000005601', username: 'u01' } }], audit(23, '880000000000005601'));
await inLog(
    ['discord:member_update', { guild_id: GUILD, user: { id: '880000000000005605', username: 'u05' }, communication_disabled_until: new Date(Date.now() + 600_000).toISOString() }],
    audit(24, '880000000000005605', { reason: 'calma', changes: [{ key: 'communication_disabled_until', new_value: new Date(Date.now() + 600_000).toISOString() }] }),
  );
await inLog(audit(24, '880000000000005605', { changes: [{ key: 'communication_disabled_until', old_value: 'x' }] }));
// A nickname changed, another server's ban, and something else altogether.
await inLog(audit(24, '880000000000005605', { changes: [{ key: 'nick', new_value: 'x' }] }), audit(20, '880000000000005606', { guild_id: '1' }), audit(72, '880000000000005606'));
// The bot's own ban of a moment ago, told of by the audit log as the bot's.
await inLog(audit(22, '880000000000005501'));
await inLog(['mod:action', { platform: 'twitch', kind: 'timeout', userId: '5601', user: 'Uno', seconds: 600 }], ['twitch:ban', { kind: 'ban', e: { user_id: '5601', moderator_user_name: 'ModTw', reason: 'mayúsculas', is_permanent: false } }]);
await inLog(['twitch:ban', { kind: 'unban', e: { user_id: '5601', user_name: 'Uno', moderator_user_name: 'ModTw' } }]);
const sentSoFar = () => calls.slice(whoFrom).filter((c) => c.method === 'POST' && c.route === `/channels/${LOG}/messages`);
for (let last = -1; last !== sentSoFar().length;) { last = sentSoFar().length; await new Promise((r) => setTimeout(r, 600)); }
const who = sentSoFar().map((c) => [c.body.embeds[0].title, ...c.body.embeds[0].description.split('\n').slice(1)]);
const written = await moderation.control({ op: 'log' });
await roleSync.addAccount({ to: 'twitch:5501', platform: 'tiktok', platformId: 'trol.tt', platformName: 'Trol TT' });
let noTikTok = null;
try { await moderation.act(uid, 'tiktok', 'ban'); } catch (err) { noTikTok = err.code; }

moderation.control({ settings: { logChannelId: '' } });
for (const k of ['youtube:UCtrol000000000000000000', 'tiktok:trol.tt', 'discord:880000000000005501']) roleSync.unlink(k);
settings.set(settingsBefore);
cache.set(cacheBefore);
globalThis.fetch = realFetch;
config.discord.botToken = tokenBefore;

test('a ban on one platform is written in the mod log with their other accounts, and buttons for those', () => {
  assert.ok(logged, 'nothing in the mod log');
  assert.equal(logged.body.embeds[0].title, '🔨 Ban en Twitch');
  assert.match(logged.body.embeds[0].description, /spam/);
  assert.match(logged.body.embeds[0].description, /YouTube\*\* Trol YT/);
  assert.deepEqual(logged.body.components.flatMap((r) => r.components.map((b) => b.custom_id)), [
    `mod:ban:discord:${uid}`, `mod:timeout:discord:${uid}`, `mod:ban:youtube:${uid}`, `mod:timeout:youtube:${uid}`,
  ]);
  assert.deepEqual(logged.body.allowed_mentions, { parse: [] });
});

test('only a moderator\'s press does anything; theirs bans on Discord', () => {
  assert.match(refused.body.data.content, /Solo un moderador/);
  assert.equal(bannedBefore, false, 'somebody who is not a moderator banned');
  assert.ok(banned, 'the moderator\'s press did nothing');
  assert.match(answered.body.content, /^✅ Ban en Discord/);
});

test('what a moderator did by pressing is noted under the entry, and Discord\'s own audit log gets their name', () => {
  assert.equal(noted.body.embeds[0].fields[0].value, '✅ Antes — por Otra\n✅ Ban en Discord — por moddy');
  assert.equal(noted.body.embeds[0].footer.text, 'pie');
  assert.equal(notedBoth.body.embeds[0].fields[0].value.split('\n').length, 3, 'two presses, and only one noted');
  assert.equal(banned.why, 'SimonSays%3A%20moddy');
  assert.equal(decodeURIComponent(patch.why), 'SimonSays: el panel');
});

test('the mod log says who did it and why, whichever is told first, once each; without it, the entry all the same', () => {
  const by = 'Por **Moddy \\*** (<@880000000000000077>)';
  assert.deepEqual(who, [
    ['🔨 Ban en Discord', by, '> spam de links'],
    ['🔨 Ban en Discord', by],
    ['🔨 Ban en Discord'],
    ['👢 Expulsión en Discord', by, '> pesado'],
    ['🕊️ Ban quitado en Discord', by],
    ['⏳ Timeout (10 min) en Discord', by, '> calma'],
    ['🕊️ Timeout quitado en Discord', by],
    // Not a nickname changed, another server's kick, or the bot's own ban.
    ['⏳ Timeout (10 min) en Twitch', 'Por **ModTw**', '> mayúsculas'],
    ['🕊️ Ban o timeout quitado en Twitch', 'Por **ModTw**'],
  ]);
  // On the app's own list too.
  assert.deepEqual(written.slice(0, 2).map((l) => [l.kind, l.by, l.reason]), [['unban', 'ModTw', ''], ['timeout', 'ModTw', 'mayúsculas']]);
  const [twitchTopics, scopes] = ['../../platforms/twitch.js', '../../../web/hooks/useStreamSystem.ts'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
  for (const topic of ['channel.ban', 'channel.unban']) assert.ok(twitchTopics.includes(`['${topic}', '1', null,`), topic);
  assert.ok(scopes.includes("'channel:moderate'"));
});

test('a timeout from the screen; Discord telling of it is not logged twice; a moderator\'s own timeout is', () => {
  assert.deepEqual([timedOut.platform, timedOut.action, timedOut.seconds, timedOut.accounts], ['discord', 'timeout', 3600, 1]);
  assert.ok(patch?.body?.communication_disabled_until);
  assert.equal(logAfter, logBefore, 'the bot\'s own timeout was logged again');
  assert.equal(otherLogged, logAfter + 1);
  assert.equal(noTikTok, 'moderation_cannot');
});
