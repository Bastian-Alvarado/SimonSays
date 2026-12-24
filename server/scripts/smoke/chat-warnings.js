/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: chat warnings (server/engine/chat-warnings.js) — given as
 * whoever pressed, counted wherever they were given, a timeout after too many,
 * the step, the mod log, and what Twitch refuses. Twitch is a stand-in that
 * keeps every request it was sent.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After moderating.js.
 */

import { SCRIPT_URL, assert, bus, collection, fs, test } from './harness.js';

const twitch = await import('../../platforms/twitch.js');
const twitchMod = await import('../../engine/twitch-mod.js');
const warnings = await import('../../engine/chat-warnings.js');
const moderation = await import('../../engine/moderation.js');
const activity = await import('../../engine/mod-activity.js');
const { cleanWarnings, DEFAULT_WARNINGS } = await import('../../../shared/chat-warnings.js');
const { MANIFEST } = await import('../../engine/backup.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');
const auth = await import('../../api/auth.js');
warnings.initChatWarnings();
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const kept = ['twitch_credentials', 'chat_warnings'].map((n) => [collection(n), structuredClone(collection(n).get())]);
const MOD = { role: 'mod', userId: '200', login: 'modone' };
const sent = [];
let status = 200;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const req = { path: u.pathname.replace('/helix', ''), query: Object.fromEntries(u.searchParams), auth: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : null };
  sent.push(req);
  const body = req.path === '/users' ? { data: [{ id: '999', login: req.query.login }] } : status === 200 ? { data: [{}] } : { message: 'no' };
  return { ok: status < 300, status, text: async () => JSON.stringify(body) };
};
const last = () => sent[sent.length - 1];
const settle = async (p) => { try { return await p; } catch (err) { return { refused: err.code || err.message, vars: err.vars }; } };
const logged = [];
const onLog = (a) => { if (a.kind === 'warn') logged.push([a.userId, a.reason, a.by]); };
bus.on('mod:action', onLog);

const R = {};
try {
  twitch.setCredentials({ clientId: 'app-1', userId: '100', login: 'streamer', channel: 'streamer', accessToken: 'chan-token' });
  twitchMod.initTwitchMod({ tokenFor: (who) => (who.userId === '200' ? { token: 'mod-token', userId: '200' } : null) });
  collection('chat_warnings').set({ settings: DEFAULT_WARNINGS, people: {} });
  warnings._test.forget();
  const warn = (who, over = {}) => settle(twitchMod.control(who, { op: 'warn', userId: '555', login: 'Pesado', reason: ' Sin   spoilers ', ...over }));

  R.first = [await warn(MOD), last()];
  // Twitch tells of that one a moment later; and of another given on its own screens.
  bus.emit('twitch:warning', { kind: 'send', e: { user_id: '555', user_name: 'Pesado', moderator_user_name: 'modone', reason: 'Sin spoilers', chat_rules_cited: null } });
  R.afterEcho = warnings.warningsOf('555').length;
  bus.emit('twitch:warning', { kind: 'send', e: { user_id: '555', user_name: 'Pesado', moderator_user_name: 'Otra', reason: null, chat_rules_cited: ['No spam'] } });
  R.elsewhere = warnings.warningsOf('555').map((w) => [w.reason, w.by, Boolean(w.seen)]);
  bus.emit('twitch:warning', { kind: 'read', e: { user_id: '555' } });
  R.seen = warnings.warningsOf('555').every((w) => w.seen);
  R.asked = await settle(twitchMod.control(MOD, { op: 'warnings', userId: '555' }));
  R.owner = [await warn({ role: 'owner' }, { userId: '556', reason: '' }), last()];
  R.streamer = await warn(MOD, { userId: '100' });
  R.nobody = await warn(MOD, { userId: '' });

  // Two are allowed: the third is a timeout, as the same moderator.
  await twitchMod.control({ role: 'owner' }, { op: 'warn-settings', settings: { then: { enabled: true, after: 2, minutes: 15 } } });
  R.third = [await warn(MOD), last()];
  R.stillTwo = warnings.warningsOf('555').length;

  // What Twitch says no to is not counted.
  status = 409;
  R.busy = await warn(MOD, { userId: '557' });
  status = 400;
  R.cannot = await warn(MOD, { userId: '557' });
  status = 403;
  R.scope = await warn(MOD, { userId: '557' });
  status = 200;
  R.notCounted = warnings.warningsOf('557').length;
  // Refused here, and then given on Twitch: that one counts.
  bus.emit('twitch:warning', { kind: 'send', e: { user_id: '557', user_name: 'X', reason: 'r' } });
  R.countedAfter = warnings.warningsOf('557').length;

  // The step: the reason is its own, or what came after the name.
  sent.length = 0;
  const ctx = { user: { name: 'modone', id: '200', platform: 'twitch' } };
  await twitchMod.step({ what: 'warn', targetName: '@alguien deja el spam' }, ctx);
  await twitchMod.step({ what: 'warn', targetName: 'alguien', reason: 'Del paso' }, ctx);
  R.step = sent.filter((r) => r.path === '/moderation/warnings').map((r) => [r.body.data.user_id, r.body.data.reason, r.auth]);

  await twitchMod.step({ what: 'warn', targetName: 'Ana', reason: 'auto' }, { user: { name: 'ana', id: '610', platform: 'twitch' } });
  R.stepBy = [warnings.warningsOf('999')[0].by, warnings.warningsOf('610')[0].by];

  // One counts for so many days, and is let go after.
  const all = collection('chat_warnings').get();
  collection('chat_warnings').set({ ...all, people: { 600: { name: 'Viejo', list: [{ at: Date.now() - 40 * 86_400_000, reason: 'x', by: '' }] }, 601: { name: 'Nuevo', list: [{ at: Date.now() - 86_400_000, reason: 'x', by: '' }] } } });
  R.old = [warnings.warningsOf('600').length, warnings.warningsOf('601').length];
  warnings.setSettings({ days: 45 });
  R.kept = Object.keys(collection('chat_warnings').get().people).sort();
  warnings.setSettings({ days: 30 });
  R.gone = Object.keys(collection('chat_warnings').get().people);
  await twitchMod.control(MOD, { op: 'warn-forget', userId: '601' });
  R.forgotten = warnings.snapshot().chatWarnings;
} finally {
  globalThis.fetch = realFetch;
  bus.off?.('mod:action', onLog);
  for (const [c, was] of kept) c.set(was);
}

test('a warning is Twitch\'s own, given as whoever pressed, with a reason, and never to the streamer', () => {
  const [done, req] = R.first;
  assert.deepEqual(done, { ok: true, timedOut: false, count: 1 });
  assert.deepEqual([req.path, req.query, req.auth], ['/moderation/warnings', { broadcaster_id: '100', moderator_id: '200' }, 'Bearer mod-token']);
  assert.deepEqual(req.body, { data: { user_id: '555', reason: 'Sin spoilers' } });
  // Twitch takes none without a reason: with none, the first one ready.
  assert.deepEqual([R.owner[1].auth, R.owner[1].body.data.reason], ['Bearer chan-token', DEFAULT_WARNINGS.reasons[0]]);
  assert.equal(R.streamer.refused, 'mod_not_streamer');
  assert.equal(R.nobody.refused, 'unknown_request');
});

test('they are counted wherever they were given, once each, and it is known when they were read', () => {
  assert.equal(R.afterEcho, 1);
  assert.deepEqual(R.elsewhere, [['No spam', 'Otra', false], ['Sin spoilers', 'modone', false]]);
  assert.ok(R.seen);
  assert.equal(R.asked.list.length, 2);
  assert.deepEqual(logged.slice(0, 2), [['555', 'Sin spoilers', 'modone'], ['555', 'No spam', 'Otra']]);
});

test('with the rule on, one after too many is a timeout instead', () => {
  const [done, req] = R.third;
  assert.deepEqual(done, { ok: true, timedOut: true, minutes: 15, count: 2 });
  assert.deepEqual([req.path, req.body.data.duration, req.body.data.reason, req.auth], ['/moderation/bans', 900, 'Sin spoilers', 'Bearer mod-token']);
  assert.equal(R.stillTwo, 2);
});

test('what Twitch refuses is said, and not counted', () => {
  assert.deepEqual([R.busy.refused, R.cannot.refused, R.scope.refused, R.scope.vars], ['warn_busy', 'warn_refused', 'twitch_mod_scope', { scope: 'moderator:manage:warnings' }]);
  assert.deepEqual([R.notCounted, R.countedAfter], [0, 1]);
});

test('the step warns by name, with its own reason or what was written after the name', () => {
  assert.deepEqual(R.step, [['999', 'deja el spam', 'Bearer chan-token'], ['999', 'Del paso', 'Bearer chan-token']]);
  assert.deepEqual(R.stepBy, ['modone', ''], 'one that warns whoever set it off was given by nobody');
});

test('one counts for the days the streamer set, and is not kept after them', () => {
  assert.deepEqual(R.old, [0, 1]);
  assert.deepEqual(R.kept, ['600', '601'], 'counted for longer, it still counts');
  assert.deepEqual(R.gone, ['601']);
  assert.deepEqual(R.forgotten, []);
  assert.deepEqual(cleanWarnings({ reasons: [' a ', 'a', '', 'b'], then: { after: 0, minutes: 1e9 }, days: 'x' }), { reasons: ['a', 'b'], then: { enabled: false, after: 1, minutes: 20160 }, days: 30 });
});

test('the mod log says it was a warning and offers no bans for it; asking how many somebody has had is not on the record', () => {
  const person = { uid: 'u1', accounts: [{ key: 'twitch:5', platform: 'twitch', id: '5', name: 'P' }, { key: 'discord:6', platform: 'discord', id: '6', name: 'P' }] };
  const entry = moderation.logEntry({ platform: 'twitch', kind: 'warn', user: 'P', reason: 'spam' }, person);
  assert.match(entry.embed.title, /Aviso en Twitch/);
  assert.equal(entry.components, undefined);
  assert.ok(activity.isLooking('twitch_mod', { op: 'warnings' }));
  assert.ok(!activity.isLooking('twitch_mod', { op: 'warn' }));
});

test('a moderator warns, and only the streamer changes the rule; both sign-ins ask for it, and Twitch is asked to tell', () => {
  assert.ok(mayAsk({ role: 'mod' }, C2S.TWITCH_MOD, { op: 'warn' }));
  assert.equal(mayAsk({ role: 'mod' }, C2S.TWITCH_MOD, { op: 'warn-settings' }), false);
  assert.ok(auth.SIGN_IN_SCOPES.includes('moderator:manage:warnings'));
  assert.ok(read('../../web/hooks/useStreamSystem.ts').includes("'moderator:manage:warnings'"));
  assert.ok(MANIFEST.some((m) => m.name === 'chat_warnings'));
  const tw = read('../platforms/twitch.js');
  for (const topic of ['channel.warning.send', 'channel.warning.acknowledge']) assert.ok(tw.includes(`['${topic}', '1', null,`), topic);
  const ws = read('../api/ws.js');
  assert.ok(/PAGE_HIDDEN = \[[^\]]*'warnSettings', 'chatWarnings'/.test(ws), 'who was warned is not for a page OBS shows');
});
