/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: points (server/engine/points.js) — a currency apart from XP,
 * earned for talking, coming to streams and giving, and spent in the shop on
 * rewards that run one of the streamer's actions: from any chat by number or
 * name, with words when a reward wants them, or from the shop's buttons in
 * Discord (a box asks for the words). Each reason a reward cannot be had,
 * points coming back when its action fails, a moderator giving points, and
 * two people's points adding up when they are linked.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After history-and-streams.js.
 */

import { EventEmitter } from 'node:events';
import { SCRIPT_URL, assert, bus, engine, EVENTS, fs, normaliseChat, normaliseEvent, said, test } from './harness.js';

const points = await import('../../engine/points.js');
const sessions = await import('../../engine/stream-sessions.js');
const leveling = await import('../../leveling/index.js');
const history = await import('../../engine/viewer-history.js');
const { wireChatEvents, oneLine } = await import('../../platforms/twitch.js');
const { config } = await import('../../config.js');
points.initPoints({ engine });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const chat = (over) => bus.emit(EVENTS.CHAT, normaliseChat({ platform: 'twitch', user: 'AnaP', userId: 'p-ana', msg: 'hola', ...over }));
const uidOf = (key) => leveling.getAccounts()[key];
const redeemed = [];
bus.on(EVENTS.EVENT, (e) => { if (e?.type === 'points_redeem') redeemed.push(e); });

engine.store.saveAction({
  id: 'act-points', name: 'Recompensa', enabled: true,
  trigger: { id: 'tr-p', category: 'system', type: 'points_redeem', config: {} },
  actions: [{ id: 's1', type: 'twitch_chat', config: { message: '{user} canjeó: {message}', sendTo: 'twitch' } }],
});
engine.store.saveAction({ id: 'act-off', name: 'Apagada', enabled: false, trigger: { id: 'tr-o', category: 'system', type: 'points_redeem', config: {} }, actions: [] });
points.setPoints({
  shop: [
    { id: 'tts', name: 'TTS', cost: 100, actionId: 'act-points', input: 'required' },
    { id: 'sound', name: 'Sonido fuerte', cost: 50, actionId: 'act-points', cooldownSec: 60 },
    { id: 'broken', name: 'Roto', cost: 10, actionId: 'act-off' },
    { id: 'once', name: 'Una vez', cost: 1, actionId: 'act-points', perStream: 1 },
  ],
});

// ---------------------------------------------------------------- earning

bus.emit(EVENTS.EVENT, normaliseEvent({ type: 'obs_stream_started' }));
chat({});
chat({ msg: 'otra vez' });
const afterTalking = points.balanceOf(uidOf('twitch:p-ana'));
bus.emit(EVENTS.EVENT, normaliseEvent({ type: 'twitch_cheer', platform: 'twitch', user: 'AnaP', data: { bits: 250, userId: 'p-ana' } }));
const afterBits = points.balanceOf(uidOf('twitch:p-ana'));
const gifted = points.pointsFor({ type: 'twitch_sub', data: { giftedBy: 'x' } });
const bulk = points.pointsFor({ type: 'twitch_sub_gift_bulk', data: { count: 3 } });
const diamonds = points.pointsFor({ type: 'tiktok_gift', data: { diamonds: 10, count: 2 } });

// Subs given on Twitch, as its chat says them: the giver earns, whoever gets one does not.
const irc = new EventEmitter();
wireChatEvents(irc);
const plan = { plan: '1000' };
const giver = (id, login) => ({ 'user-id': id, login });
irc.emit('submysterygift', '#c', 'Generosa', 2, plan, giver('p-gen', 'generosa'));
for (const lucky of ['Uno', 'Dos']) irc.emit('subgift', '#c', 'Generosa', 0, lucky, plan, giver('p-gen', 'generosa'));
const afterBundle = points.balanceOf(uidOf('twitch:p-gen'));
irc.emit('subgift', '#c', 'Generosa', 0, 'Tres', plan, giver('p-gen', 'generosa'));
const afterOne = points.balanceOf(uidOf('twitch:p-gen'));
irc.emit('submysterygift', '#c', 'AnAnonymousGifter', 5, plan, giver('274598607', 'ananonymousgifter'));
const givenBy = history.historyOf(uidOf('twitch:p-gen'))?.support?.gifted;

// What Twitch chat is sent is one line, and what the app says is told apart from what is typed there.
const heardSelf = [];
const hearSelf = (c) => { if (c.platform === 'twitch' && /^propia/.test(c.msg)) heardSelf.push([Boolean(c.raw?.byApp), c.isBroadcaster]); };
bus.on(EVENTS.CHAT, hearSelf);
irc.emit('message', '#c', { username: 'dueno', 'display-name': 'Dueno' }, 'propia de la app', true);
irc.emit('message', '#c', { username: 'dueno', 'display-name': 'Dueno', 'user-id': '1', id: 'self-typed', 'tmi-sent-ts': '1' }, 'propia escrita', true);
bus.off(EVENTS.CHAT, hearSelf);
test('a line break never reaches Twitch as a second command, and a line the app says is marked as its own', () => {
  assert.equal(oneLine('hola\r\nPRIVMSG #otro :spam\u2028x\0'), 'hola PRIVMSG #otro :spam x ');
  const src = fs.readFileSync(new URL('../platforms/twitch.js', SCRIPT_URL), 'utf8');
  assert.deepEqual(src.match(/client\.say\(.*\);/g), ['client.say(c.channel, oneLine(text));', 'client.say(creds.get().channel, line);'], 'something else is sent to Twitch chat: it needs oneLine too');
  assert.match(src, /const line = oneLine\(text\)\.trim\(\);/);
  assert.deepEqual(heardSelf, [[true, true], [false, true]]);
});

test('whoever gives subs on Twitch earns for each, in a bundle or one by one, and it is in their history', () => {
  assert.equal(afterBundle, 600);
  assert.equal(afterOne, 900);
  assert.equal(givenBy, 3);
  assert.equal(uidOf('twitch:274598607'), undefined, 'an anonymous gift made a viewer of nobody');
});

test('points are earned apart from XP: talking (not every message), coming to the stream, and giving', () => {
  assert.equal(afterTalking, 55, 'talking twice in a minute paid twice, or coming to the stream paid nothing');
  assert.equal(afterBits, 180);
  assert.equal(gifted, 0, 'the one given a sub earned for it');
  assert.equal(bulk, 900);
  assert.equal(diamonds, 20);
});

// ---------------------------------------------------------------- spending from chat

const said0 = said.length;
chat({ msg: '!canjear TTS hola chat' });
await wait(80);
const afterTts = points.balanceOf(uidOf('twitch:p-ana'));
chat({ msg: '!canjear 2' });
await wait(80);
const afterSound = points.balanceOf(uidOf('twitch:p-ana'));
const cooldown = await points.redeem(uidOf('twitch:p-ana'), 'sound', { name: 'AnaP' });
const noWords = await points.redeem(uidOf('twitch:p-ana'), 'tts', { name: 'AnaP' });
const broke = await points.redeem(uidOf('twitch:p-ana'), 'tts', { name: 'AnaP', input: 'hola' });
const failed = await points.redeem(uidOf('twitch:p-ana'), 'broken', { name: 'AnaP' });
const afterFailed = points.balanceOf(uidOf('twitch:p-ana'));
const once = await points.redeem(uidOf('twitch:p-ana'), 'once', { name: 'AnaP' });
const twice = await points.redeem(uidOf('twitch:p-ana'), 'once', { name: 'AnaP' });
const saidNow = said.slice(said0);
const which = points.itemSaid(points.getPoints(), ['Sonido', 'fuerte', 'ya']);

// A moderator gives; somebody else cannot.
chat({ user: 'Modi', userId: 'p-mod', isMod: true, msg: '!darpuntos AnaP 500' });
chat({ user: 'Nadie', userId: 'p-nobody', msg: '!darpuntos AnaP 500' });
await wait(20);
const afterGift = points.balanceOf(uidOf('twitch:p-ana'));

test('rewards are bought from chat by name or number, with their words, and run their action', () => {
  assert.equal(afterTts, 80);
  assert.ok(saidNow.includes('AnaP canjeó: hola chat'), JSON.stringify(saidNow));
  assert.equal(afterSound, 30);
  assert.deepEqual(redeemed.map((e) => [e.data.item, e.data.cost, e.data.input]).slice(0, 2), [['TTS', 100, 'hola chat'], ['Sonido fuerte', 50, '']]);
  assert.deepEqual([which.item?.id, which.used], ['sound', 2], 'a name of two words was not read whole');
});

test('each reason a reward cannot be had is said, and a reward that cannot run gives the points back', () => {
  assert.equal(cooldown.why, 'cooldown');
  assert.ok(cooldown.seconds > 50);
  assert.equal(noWords.why, 'input');
  assert.equal(broke.why, 'broke');
  assert.equal(failed.why, 'failed');
  assert.equal(afterFailed, 30, 'the points for a reward that did not run were kept');
  assert.equal(once.ok, true);
  assert.equal(twice.why, 'limit');
  assert.equal(afterGift, 529, 'a moderator could not give, or somebody else could');
});

// ---------------------------------------------------------------- Discord: the shop's buttons

const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).includes('discord.com')) return realFetch(url, init);
  calls.push({ route: String(url).replace(/^.*\/api\/v10/, ''), body: typeof init.body === 'string' ? JSON.parse(init.body) : null });
  return new Response(null, { status: 204 });
};
const tokenBefore = config.discord.botToken;
config.discord.botToken = 'test-token';
const member = { user: { id: '770000000000000001', username: 'cami', global_name: 'Cami' } };
points.add(leveling.personFor('discord', '770000000000000001', 'Cami'), 300, 'test', { now: true });
await points._test.onInteraction({ id: 'i1', token: 'tk', type: 3, member, data: { custom_id: 'shop:balance' } });
await points._test.onInteraction({ id: 'i2', token: 'tk', type: 3, member, data: { custom_id: 'shop:buy:tts' } });
await points._test.onInteraction({ id: 'i3', application_id: 'app1', token: 'tk', type: 5, member, data: { custom_id: 'shop:input:tts', components: [{ type: 1, components: [{ type: 4, custom_id: 'words', value: 'desde discord' }] }] } });
const cami = points.balanceOf(uidOf('discord:770000000000000001'));
const shop = points.shopMessage();
const pressed = [...calls];

// Posted, then changed: the post follows, once for several changes, and never as a new one.
points._test.refreshIn(60);
const settle = (ms = 420) => new Promise((r) => setTimeout(r, ms));
const inChannel = () => calls.filter((c) => /^\/channels\/7000000000000660\d\d/.test(c.route)).splice(0);
let answerWith = () => new Response(JSON.stringify({ id: '7100001' }), { status: 200 });
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).includes('discord.com')) return realFetch(url, init);
  calls.push({ method: init.method, route: String(url).replace(/^.*\/api\/v10/, ''), body: typeof init.body === 'string' ? JSON.parse(init.body) : null });
  return answerWith(init);
};
const items = points.getPoints().shop;
calls.length = 0;
const kept = {};
await points.postShop('700000000000066001');
points.setPoints({ shop: items.map((it) => (it.id === 'tts' ? { ...it, cost: 150 } : it)) });
points.setPoints({ shop: items.map((it) => (it.id === 'tts' ? { ...it, cost: 175 } : it)) });
await settle();
kept.followed = inChannel();
calls.length = 0;
// Nothing it shows: how long a reward waits, what is earned for a message.
points.setPoints({ shop: points.getPoints().shop.map((it) => (it.id === 'sound' ? { ...it, cooldownSec: it.cooldownSec + 5 } : it)), youtube: points.getPoints().youtube });
await settle();
kept.unseen = inChannel();
// Another channel picked and saved, not posted: the post is still where it was; posted there, the old one goes.
points.setPoints({ discord: { channelId: '700000000000066002', messageId: '7100001' } });
kept.stillAt = points.getPoints().discord;
answerWith = (init) => (init.method === 'POST' ? new Response(JSON.stringify({ id: '7100002' }), { status: 200 }) : new Response(null, { status: 204 }));
await points.postShop('700000000000066002');
await settle(700);
kept.moved = inChannel().map((c) => `${c.method} ${c.route}`);
calls.length = 0;
// Changed while Discord did not answer: caught up with when it is back.
answerWith = () => new Response(JSON.stringify({ message: 'no' }), { status: 403 });
points.setPoints({ name: 'monedas' });
await settle();
answerWith = () => new Response(JSON.stringify({ id: '7100002' }), { status: 200 });
calls.length = 0;
bus.emit('discord:ready');
await settle();
kept.caughtUp = inChannel();
calls.length = 0;
// Deleted in Discord: not posted again by itself.
bus.emit('discord:message_delete', { channelId: '700000000000066002', ids: ['7100002'] });
points.setPoints({ name: 'puntos', shop: items });
await settle();
kept.deleted = inChannel();
kept.after = points.getPoints().discord;
points.setPoints({ discord: { channelId: '', messageId: '' } });
points._test.refreshIn();
globalThis.fetch = realFetch;
config.discord.botToken = tokenBefore;

test('the shop in Discord: a button for each reward, a box for words, answers only the presser sees', () => {
  assert.equal(pressed[0].body.data.content, 'Tienes 300 🪙 puntos.');
  assert.equal(pressed[0].body.data.flags, 64);
  assert.equal(pressed[1].body.type, 9, 'a reward wanting words did not ask for them');
  assert.equal(pressed[1].body.data.custom_id, 'shop:input:tts');
  // What it buys may take a while: a moment first, then the answer in its place.
  assert.deepEqual(pressed[2].body, { type: 5, data: { flags: 64 } });
  const bought = pressed.find((c) => c.route === '/webhooks/app1/tk/messages/@original');
  assert.match(bought.body.content, /^✅ TTS/);
  assert.equal(cami, 200);
  assert.deepEqual(shop.components.flatMap((r) => r.components).map((b) => b.custom_id), ['shop:buy:tts', 'shop:buy:sound', 'shop:buy:broken', 'shop:buy:once', 'shop:balance', 'profile:me']);
});

test('the shop\'s post in Discord follows the shop: edited once, never posted anew, left alone when deleted there', () => {
  assert.deepEqual(kept.followed.map((c) => `${c.method} ${c.route}`), ['POST /channels/700000000000066001/messages', 'PATCH /channels/700000000000066001/messages/7100001']);
  assert.match(kept.followed[1].body.embeds[0].description, /\*\*TTS\*\* — 175 /);
  assert.deepEqual(kept.unseen, []);
  assert.deepEqual(kept.stillAt, { channelId: '700000000000066001', messageId: '7100001' });
  assert.deepEqual(kept.moved, ['POST /channels/700000000000066002/messages', 'DELETE /channels/700000000000066001/messages/7100001']);
  assert.equal(kept.caughtUp.length, 1);
  assert.equal(kept.caughtUp[0].body.embeds[0].title, 'Tienda de monedas');
  assert.deepEqual(kept.deleted, []);
  assert.deepEqual(kept.after, { channelId: '700000000000066002', messageId: '' });
});

// ---------------------------------------------------------------- linked people, offline

chat({ platform: 'youtube', user: 'AnaYT', userId: 'UCp-ana', msg: 'hola' });
const youtubeAlone = points.balanceOf(uidOf('youtube:UCp-ana'));
leveling.link({ platform: 'twitch', id: 'p-ana', username: 'AnaP' }, { platform: 'youtube', id: 'UCp-ana' });
const together = points.balanceOf(uidOf('twitch:p-ana'));
bus.emit(EVENTS.EVENT, normaliseEvent({ type: 'obs_stream_stopped' }));
await sessions._test.finish();
const offline = await points.redeem(uidOf('twitch:p-ana'), 'sound', { name: 'AnaP' }, Date.now() + 120_000);
engine.store.deleteAction('act-points');
engine.store.deleteAction('act-off');
points.setPoints({ shop: [] });

test('linking two people adds their points; a reward for the stream waits for one', () => {
  assert.ok(youtubeAlone > 0);
  assert.equal(together, 529 + youtubeAlone);
  assert.equal(offline.why, 'offline');
});
