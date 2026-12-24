/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the Discord check (server/engine/discord-check.js) — what the
 * bot may do, worked out from its roles and each channel's own permissions;
 * each thing that can be wrong said of the right feature; nothing said of
 * what is off; and only looking: every request it makes is a GET.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After slash-commands.js.
 */

import fs from 'node:fs';
import { assert, collection, test } from './harness.js';

const check = await import('../../engine/discord-check.js');
const discord = await import('../../platforms/discord.js');
const { config } = await import('../../config.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');

const G = '900000000000000080';
const BOT = '900000000000000081';
const bits = (...names) => String(names.reduce((s, n) => s | (1n << check.BITS[n]), 0n));
const BASIC = ['view', 'send', 'embed', 'files', 'history', 'react'];
const roles = [
  { id: G, name: '@everyone', position: 0, permissions: bits('view', 'send') },
  { id: '910000000000000001', name: 'StreamBot', position: 5, managed: true, permissions: bits(...BASIC, 'manageRoles') },
  { id: '910000000000000002', name: 'Subs', position: 3, permissions: '0' },
  { id: '910000000000000003', name: 'Jefes', position: 9, permissions: '0' },
  { id: '910000000000000004', name: 'Boosters', position: 2, managed: true, permissions: '0' },
];
const text = (id, name, permission_overwrites = [], type = 0) => ({ id, name, type, permission_overwrites });
const channels = [
  text('920000000000000001', 'general'),
  text('920000000000000002', 'secreto', [{ id: G, type: 0, allow: '0', deny: bits('view') }]),
  text('920000000000000003', 'solo-leer', [{ id: G, type: 0, allow: '0', deny: bits('send', 'react') }, { id: '910000000000000001', type: 0, allow: '0', deny: bits('send', 'embed') }]),
  text('920000000000000004', 'mods', [{ id: G, type: 0, allow: '0', deny: bits('view') }, { id: '910000000000000001', type: 0, allow: bits('view'), deny: '0' }]),
  text('920000000000000005', 'ideas', [], 15),
  text('920000000000000006', 'para-el-bot', [{ id: '910000000000000001', type: 0, allow: '0', deny: bits('send') }, { id: BOT, type: 1, allow: bits('send'), deny: '0' }]),
];
const world = { guildId: G, me: { user: { id: BOT }, roles: ['910000000000000001'] }, roles, channels, gone: new Set(['930000000000000001']), deadHooks: new Set(['https://discord.com/api/webhooks/1/x']) };
const may = (name, w = world) => Object.keys(check.BITS).filter((k) => check.channelPermissions(channels.find((c) => c.name === name), w) & (1n << check.BITS[k])).sort();
const asAdmin = { ...world, roles: roles.map((r) => (r.name === 'StreamBot' ? { ...r, permissions: bits('admin') } : r)) };
const said = (f, w = world) => check.judge({ id: 'x', view: 'points', on: true, channels: [], roles: [], server: [], nice: [], ...f }, w).map(({ feature: _f, name: _n, view: _v, ...rest }) => rest);
const role = (id) => ({ id, name: `was-${id.slice(-1)}` });

test('what the bot may do in a channel: its roles, then the channel\'s own for everyone, for its role, and for it alone', () => {
  assert.deepEqual(may('general'), [...BASIC, 'manageRoles'].sort());
  assert.ok(!may('secreto').includes('view') && may('mods').includes('view'));
  assert.deepEqual(['send', 'embed', 'react', 'view'].map((p) => may('solo-leer').includes(p)), [false, false, false, true]);
  assert.ok(may('para-el-bot').includes('send'), 'what is given to the bot itself comes last');
  assert.equal(may('secreto', asAdmin).length, Object.keys(check.BITS).length, 'an administrator may do everything');
});

test('each thing wrong is said once, with what to fix: channels, permissions, roles, posts and webhooks', () => {
  const at = (n, needs = ['view', 'send', 'embed'], more = {}) => ({ id: `92000000000000000${n}`, needs, ...more });
  assert.deepEqual(said({ channels: [at(1)] }), []);
  assert.deepEqual(said({ wantsChannel: true }), [{ level: 'fix', code: 'no_channel' }]);
  assert.deepEqual(said({ unposted: true }), [{ level: 'look', code: 'not_posted' }]);
  assert.deepEqual(said({ channels: [at(9)] }), [{ level: 'fix', code: 'channel_gone' }]);
  assert.deepEqual(said({ channels: [at(5)] }), [{ level: 'fix', code: 'channel_kind', channel: 'ideas' }]);
  assert.deepEqual(said({ channels: [at(2)] }), [{ level: 'fix', code: 'channel_perms', channel: 'secreto', perms: ['view'] }]);
  assert.deepEqual(said({ channels: [at(3), at(3, ['react'])] }), [{ level: 'fix', code: 'channel_perms', channel: 'solo-leer', perms: ['send', 'embed', 'react'] }]);
  assert.deepEqual(said({ channels: [at(1, ['view'], { kept: ['930000000000000002', '930000000000000001'] })] }), [{ level: 'fix', code: 'post_gone', channel: 'general' }]);
  assert.deepEqual(said({ channels: [at(1, ['view'], { mentions: 'everyone' })] }), [{ level: 'look', code: 'channel_perms', channel: 'general', perms: ['mention'] }]);
  assert.deepEqual(said({ server: ['ban', 'timeout'], nice: ['audit'] }), [{ level: 'fix', code: 'server_perms', perms: ['ban', 'timeout'] }, { level: 'look', code: 'server_perms', perms: ['audit'] }]);
  assert.deepEqual(said({ webhooks: ['https://discord.com/api/webhooks/1/x', 'https://discord.com/api/webhooks/2/y'] }), [{ level: 'fix', code: 'webhook_gone' }]);
  assert.deepEqual(said({ roles: ['2', '2', '3', '4', '7'].map((n) => role(`91000000000000000${n}`)) }), [
    { level: 'fix', code: 'role_gone', roles: ['was-7'], n: 1 },
    { level: 'fix', code: 'role_managed', roles: ['Boosters'] },
    { level: 'fix', code: 'role_above', roles: ['Jefes'], mine: 'StreamBot' },
  ]);
  // An administrator still cannot give a role over its own.
  assert.deepEqual(said({ channels: [at(2)], server: ['ban'], nice: ['audit'], roles: [role('910000000000000003')] }, asAdmin), [{ level: 'fix', code: 'role_above', roles: ['Jefes'], mine: 'StreamBot' }]);
});

// ---------------------------------------------------------------- the whole of it, on a small server

const kept = ['discord_settings', 'discord_buttons', 'reaction_roles', 'actions', 'discord_cache', 'discord_voice', 'discord_questions'].map((name) => { const c = collection(name, {}); return [c, structuredClone(c.get())]; });
const set = (name, v) => collection(name, {}).set(v);
const settings = collection('discord_settings', {}).get();
const calls = [];
let answers = {};
const realFetch = globalThis.fetch;
const tokenBefore = config.discord.botToken;
const R = {};
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).includes('discord.com')) return realFetch(url, init);
  const route = String(url).replace(/^https:\/\/discord\.com/, '').replace('/api/v10', '');
  calls.push(`${init.method || 'GET'} ${route}`);
  const a = answers[route] ?? (route.endsWith('/emojis') || route === '/users/@me/guilds' ? [] : 404);
  return typeof a === 'number' ? new Response(JSON.stringify({ message: 'no' }), { status: a }) : new Response(JSON.stringify(a), { status: 200 });
};
try {
  config.discord.botToken = '';
  set('discord_settings', { ...settings, botToken: '', guildId: '' });
  R.noToken = await check.check();
  config.discord.botToken = 'test-token';
  answers = { '/users/@me': 401 };
  R.badToken = await check.check();
  answers = { '/users/@me': { id: BOT } };
  R.noServer = await check.check();
  set('discord_settings', { ...settings, botToken: '', guildId: G, channelId: '920000000000000001' });
  answers[`/guilds/${G}`] = 403;
  R.notIn = await check.check();
  answers = {
    '/users/@me': { id: BOT }, [`/guilds/${G}`]: { id: G, name: 'La cueva' }, [`/guilds/${G}/members/${BOT}`]: world.me, [`/guilds/${G}/roles`]: roles, [`/guilds/${G}/channels`]: channels,
    '/channels/920000000000000001/messages/930000000000000002': { id: '930000000000000002' },
    '/api/webhooks/2/y': { id: '2' },
  };
  set('discord_buttons', [
    { id: 'a', name: 'Pronombres', channelId: '920000000000000001', messageId: '930000000000000002', buttons: [{ roleId: '910000000000000002', roleName: 'Subs' }] },
    { id: 'b', name: 'Juegos', channelId: '920000000000000001', messageId: '930000000000000001', buttons: [{ roleId: '910000000000000003', roleName: 'Jefes' }] },
    { id: 'c', name: 'Sin publicar', channelId: '', buttons: [] },
  ]);
  set('reaction_roles', []);
  set('actions', [
    { id: 'x', name: 'Aviso', enabled: true, actions: [{ type: 'discord_webhook', config: { webhookUrl: 'https://discord.com/api/webhooks/1/x' } }, { type: 'discord_webhook', config: { webhookUrl: 'https://discord.com/api/webhooks/2/y' } }] },
    { id: 'w', name: 'Mal pegado', enabled: true, actions: [{ type: 'discord_webhook', config: { webhookUrl: 'abc' } }] },
    { id: 'y', name: 'Dentro', enabled: true, actions: [{ type: 'if', config: { then: [{ type: 'discord_send', config: { channelId: '920000000000000002', message: 'hola' } }] } }] },
    { id: 'z', name: 'Apagada', enabled: false, actions: [{ type: 'discord_send', config: { channelId: '920000000000000009' } }] },
  ]);
  // What a setup does not use it is not asked for: following somebody, a suggestions channel only read.
  set('discord_voice', { listen: true, channelId: '920000000000000009', follow: { id: '1', name: 'Ana' } });
  set('discord_questions', { settings: { channelIds: ['920000000000000003'], answer: false, mark: false } });
  R.follow = check.features().find((f) => f.id === 'voice');
  R.questions = check.features().find((f) => f.id === 'questions');
  calls.length = 0;
  const [one, two] = await Promise.all([check.check(), check.check()]);
  R.same = one === two;
  R.all = one;
  R.asked = [...calls];
} finally {
  await new Promise((r) => setTimeout(r, 50));
  globalThis.fetch = realFetch;
  config.discord.botToken = tokenBefore;
  for (const [c, was] of kept) c.set(was);
}

test('several menus with the same thing wrong in the same channel are one thing to fix', () => {
  const p = (name, perms, more = {}) => ({ feature: 'reactionMenus', name, view: 'reaction-roles', level: 'fix', code: 'channel_perms', channel: 'roles', perms, ...more });
  const got = check.together([p('Colores', ['send']), p('País', ['send', 'react']), p('Otro', ['send'], { channel: 'general' }), p('Colores', undefined, { code: 'role_gone', channel: undefined }), p('País', undefined, { code: 'role_gone', channel: undefined })]);
  assert.deepEqual(got.map((x) => [x.name, x.code, x.perms]), [['Colores, País', 'channel_perms', ['send', 'react']], ['Otro', 'channel_perms', ['send']], ['Colores', 'role_gone', undefined], ['País', 'role_gone', undefined]]);
});

test('without a token, a server or the bot in it, the check says that and nothing else', () => {
  assert.deepEqual([R.noToken, R.badToken, R.noServer, R.notIn].map((r) => r.stopped?.code), ['no_token', 'token', 'no_server', 'not_in_server']);
});

test('the check goes through what is set up, names what is wrong, and only looks', () => {
  assert.equal(R.all.server, 'La cueva');
  const of = (feature) => R.all.problems.filter((p) => p.feature === feature).map((p) => [p.name, p.code, p.view]);
  assert.deepEqual(of('buttonMenus'), [['Juegos', 'post_gone', 'discord-buttons'], ['Juegos', 'role_above', 'discord-buttons'], ['Sin publicar', 'not_posted', 'discord-buttons']]);
  assert.deepEqual(of('actions'), [['Aviso', 'webhook_gone', 'actions'], ['Mal pegado', 'webhook_gone', 'actions'], ['Dentro', 'channel_perms', 'actions']]);
  assert.ok(R.all.working.some((f) => f.feature === 'buttonMenus'), 'the menu that works was not said to');
  assert.ok(R.all.working.some((f) => f.feature === 'chat'));
  assert.deepEqual([R.follow.on, R.follow.channels, R.questions.channels[0]?.needs], [true, [], ['view', 'history']]);
  assert.ok(R.all.unused.some((f) => f.feature === 'reactionMenus') === false && !R.all.problems.some((p) => p.name === 'Apagada'));
  // The bot is not connected here, and that is said first.
  assert.deepEqual([R.all.problems[0].feature, R.all.problems[0].code], ['bot', 'not_listening']);
  assert.deepEqual(R.asked.filter((c) => !c.startsWith('GET ')), [], 'the check changed something');
  assert.equal(R.same, true, 'two presses at once looked twice');
  assert.equal(discord.getStatus().status === 'connected', false);
});

test('the check is the streamer\'s, on Connections, and every word it can say is there in both languages', () => {
  assert.equal(mayAsk({ role: 'mod' }, C2S.DISCORD_CHECK, {}), false);
  assert.equal(mayAsk({ role: 'owner' }, C2S.DISCORD_CHECK, {}), true);
  const read = (f) => fs.readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');
  assert.ok(read('web/components/views/ConnectionsView.tsx').includes('<DiscordCheck check={discordCheck}'));
  const engine = read('server/engine/discord-check.js');
  const panel = read('web/components/DiscordCheck.tsx');
  const words = read('web/constants.ts');
  const pascal = (s) => s.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  const twice = (key) => assert.equal(words.split(new RegExp(`\\n\\s*${key}:`)).length - 1, 2, key);
  const codes = new Set([...engine.matchAll(/say\('(?:fix|look)', '(\w+)'/g), ...engine.matchAll(/code: (?:status\.problem === 'intents' \? )?'(\w+)'(?: : '(\w+)')?/g)].flatMap((m) => m.slice(1).filter(Boolean)));
  assert.ok(codes.size >= 13, String([...codes]));
  for (const c of codes) { assert.ok(panel.includes(`\n  ${c}: '`), `the panel has no words for ${c}`); twice(`dcProblem${pascal(c)}`); }
  for (const [, a, b] of engine.matchAll(/stopped\((?:err[^?]*\? )?'(\w+)'(?: : '(\w+)')?\)/g)) for (const c of [a, b].filter(Boolean)) twice(`dcStopped${pascal(c)}`);
  for (const f of check.features()) twice(`dcFeature_${f.id}`);
  for (const p of Object.keys(check.BITS)) if (p !== 'admin') twice(`dcPerm_${p}`);
});
