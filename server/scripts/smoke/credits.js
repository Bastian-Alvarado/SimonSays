/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the end credits (server/engine/credits.js, shared/credits.js)
 * — who is in them and for what, one name for one person, nobody banned, and
 * only the stream they belong to.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After bans-and-words.js.
 */

import { SCRIPT_URL, assert, bus, collection, EVENTS, fs, normaliseChat, test } from './harness.js';

const credits = await import('../../engine/credits.js');
const leveling = await import('../../leveling/index.js');
const { normaliseLayout, LAYER_TYPES } = await import('../../engine/layouts.js');
const { EXCLUDED } = await import('../../engine/backup.js');
const { cleanCredits, creditsToRoll, CREDIT_PARTS } = await import('../../../shared/credits.js');
const { creditOf, MOST_NAMES, _test } = credits;
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const live = collection('stream_live');
const kept = ['stream_live', 'stream_sessions', 'users', 'accounts'].map((n) => [n, collection(n)]).filter(([, c]) => c.get()).map(([n, c]) => [n, c, structuredClone(c.get())]);
const session = (id, over = {}) => ({ id, n: 7, startedAt: 1, endedAt: 0, title: 'Hoy terror', minutes: [], attendees: {}, songs: [], moments: [], channel: [], ...over });
const ev = (type, user, data = {}, platform = type.split('_')[0]) => _test.onEvent({ type, platform, user, data });
const names = () => Object.fromEntries((credits.rolled()?.parts || []).map((p) => [p.part, p.names.map((x) => (x.n ? `${x.name} ${x.n}` : x.name))]));
const sent = [];
const onConfig = (c) => { if (c.key === 'streamCredits') sent.push(c.value); };

const G = {};
try {
  collection('stream_sessions').set({ list: [] });
  live.set({ session: null });
  credits.initCredits();
  bus.on(EVENTS.CONFIG, onConfig);
  ev('twitch_follow', 'Antes', { userId: 'c-0' });
  G.before = credits.rolled();

  const ana = leveling.personFor('twitch', 'c-ana', 'AnaC', '');
  const beto = leveling.personFor('twitch', 'c-beto', 'BetoC', '');
  const malo = leveling.personFor('twitch', 'c-malo', 'MaloC', '');
  leveling.personFor('twitch', 'c-yo', 'YoC', '');
  collection('accounts').update((a) => ({ ...a, 'youtube:yt-ana': ana, 'discord:d-malo': malo }));
  collection('users').update((u) => { const uid = collection('accounts').get()['twitch:c-yo']; return { ...u, [uid]: { ...u[uid], own: true } }; });
  live.set({ session: session('s-credits', { attendees: { [ana]: { m: 3, p: ['twitch'] }, [beto]: { m: 9, p: ['twitch'] }, [malo]: { m: 50, p: ['twitch'] } } }) });
  bus.emit('stream:started', live.get().session);

  ev('twitch_follow', 'BetoC', { userId: 'c-beto' });
  ev('twitch_follow', 'BetoC', { userId: 'c-beto' });
  ev('twitch_sub', 'Nuevo', { userId: 'c-new' });
  ev('twitch_sub', 'Regalado', { userId: 'c-g1', giftedBy: 'AnaC', giftedById: 'c-ana' });
  ev('twitch_sub_gift_bulk', 'AnaC', { userId: 'c-ana', count: 5 });
  ev('twitch_sub', 'Regalado 2', { userId: 'c-g2', giftedBy: 'AnaC', giftedById: 'c-ana', fromBulk: true });
  ev('youtube_sub_gift_bulk', 'Ana en YouTube', { userId: 'yt-ana', count: 2 });
  ev('twitch_cheer', 'BetoC', { userId: 'c-beto', bits: 100 });
  ev('twitch_cheer', 'BetoC', { userId: 'c-beto', bits: 50 });
  ev('twitch_cheer', 'AnaC', { userId: 'c-ana', bits: 500 });
  ev('youtube_cheer', 'Rico', { userId: 'yt-rico', amount: 'MX$100.00' });
  ev('tiktok_gift', 'Tik', { userId: 'tt-1', count: 3 });
  ev('twitch_raid', 'Raider', { userId: 'c-raid', viewers: 42 });
  ev('twitch_raid', 'Raider', { userId: 'c-raid', viewers: 10 });
  ev('twitch_follow', 'YoC', { userId: 'c-yo' });
  ev('twitch_follow', 'MaloC', { userId: 'c-malo' });
  ev('spotify_track_change', 'Una banda', { title: 'x' });
  _test.onChat(normaliseChat({ platform: 'twitch', user: 'BetoC', userId: 'c-beto', msg: 'hola', isMod: true }));
  _test.onChat(normaliseChat({ platform: 'twitch', user: 'Botcito', userId: 'c-bot', msg: 'hola', isMod: true, isBot: true }));
  G.all = names();
  // Banned on Discord: gone from Twitch's part too; and back once the ban is lifted.
  bus.emit('viewer:ban', { platform: 'discord', id: 'd-malo' });
  G.banned = names();
  bus.emit('viewer:unban', { platform: 'discord', id: 'd-malo' });
  G.unbanned = names();
  G.json = JSON.stringify(credits.rolled());
  // Told of by name only: still out once banned by account, and one person with what comes with it.
  ev('twitch_raid', 'Odio', { viewers: 9 });
  ev('twitch_raid', 'MaloC', { viewers: 5 });
  ev('twitch_sub', 'BetoC');
  ev('twitch_sub', 'BetoC', { userId: 'c-beto' });
  ev('twitch_sub_gift_bulk', 'AnAnonymousGifter', { count: 3 });
  G.byName = names();
  bus.emit('viewer:ban', { platform: 'twitch', id: 'c-odio', name: 'odio' });
  bus.emit('viewer:ban', { platform: 'twitch', id: 'c-malo', name: 'maloc' });
  G.byNameBanned = names().raids;
  bus.emit('viewer:unban', { platform: 'twitch', id: 'c-odio' });
  bus.emit('viewer:unban', { platform: 'twitch', id: 'c-malo' });
  G.last = names();

  // Told once for a flood, and not again when nothing changed.
  sent.length = 0;
  _test.tellNow();
  _test.tellNow();
  G.sent = sent.length;

  // Over, and still there to roll; a restart keeps it; the next stream begins empty.
  live.set({ session: { ...live.get().session, endedAt: 5 } });
  ev('twitch_follow', 'Tarde', { userId: 'c-late' });
  G.over = names();
  credits.initCredits();
  G.restarted = names();
  live.set({ session: session('s-next', { n: 8 }) });
  G.nextBeforeTold = names();
  bus.emit('stream:started', live.get().session);
  G.next = credits.rolled();
  for (let i = 0; i < MOST_NAMES + 12; i += 1) ev('twitch_follow', `F${i}`, { userId: `c-f${i}` });
  const follows = credits.rolled().parts.find((p) => p.part === 'follows');
  G.many = [follows.names.length, follows.more];
} finally {
  bus.off?.(EVENTS.CONFIG, onConfig);
  for (const [, c, v] of kept) c.set(v);
  collection('stream_credits').set({ id: '', parts: {}, out: {} });
}

test('the credits hold who was part of the stream and for what, one name for one person', () => {
  assert.deepEqual(G.before, null, 'a follow with no stream on was kept');
  assert.deepEqual(G.all, {
    subs: ['Nuevo', 'Regalado', 'Regalado 2'],
    gifts: ['AnaC 8'],
    cheers: ['AnaC 500', 'BetoC 150'],
    superchats: ['Rico'],
    tiktok: ['Tik 3'],
    raids: ['Raider 42'],
    follows: ['BetoC', 'MaloC'],
    mods: ['BetoC'],
    chat: ['MaloC', 'BetoC', 'AnaC'],
  });
  assert.ok(!G.json.includes('MX$') && !G.json.includes('c-ana'), 'an amount of money or an account went out with the names');
  assert.deepEqual(creditOf({ type: 'twitch_redemption', platform: 'twitch', user: 'X', data: {} }), []);
});

test('whoever is banned meanwhile is left out, on every account, until the ban is lifted', () => {
  assert.deepEqual([G.banned.follows, G.banned.chat], [['BetoC'], ['BetoC', 'AnaC']]);
  assert.deepEqual(G.unbanned, G.all);
  assert.deepEqual(G.byName.raids, ['Raider 42', 'Odio 9', 'MaloC 5']);
  assert.deepEqual(G.byNameBanned, ['Raider 42'], 'a raider told of only by name was left in');
  assert.equal(G.byName.subs.filter((x) => x === 'BetoC').length, 1, 'one person was named twice');
  assert.ok(G.byName.gifts.includes('Anónimo 3'));
  const twitch = read('../platforms/twitch.js');
  assert.ok(twitch.includes("tags?.['msg-param-recipient-id']") && twitch.includes('(channel, username, viewers, tags)'));
});

test('they stay once the stream is over, and the next one begins with none', () => {
  assert.deepEqual(G.over, G.last);
  assert.deepEqual(G.restarted, G.last);
  assert.deepEqual(G.nextBeforeTold, {}, 'the names of one stream rolled in another');
  assert.deepEqual([G.next.n, G.next.parts], [8, []]);
  assert.deepEqual(G.many, [MOST_NAMES, 12]);
  assert.equal(G.sent, 1);
  assert.ok(EXCLUDED.includes('stream_credits'));
});

test('a credits layer is cleaned, drawn, and rolls only what it was set to', () => {
  assert.ok(LAYER_TYPES.includes('credits'));
  const [one, ...more] = normaliseLayout({ id: 'c', name: 'c', layers: [{ type: 'credits', config: { title: ' Fin ', speed: 9999, size: 2, columns: 'x', parts: { chat: false }, headings: { raids: 'Visitas', nope: 'x' }, loop: false } }, { type: 'credits' }] }).layers;
  assert.equal(more.length, 0);
  assert.deepEqual([one.config.title, one.config.speed, one.config.size, one.config.columns, one.config.parts.chat, one.config.parts.subs, one.config.headings, one.config.loop, one.config.numbers], ['Fin', 600, 14, 1, false, true, { raids: 'Visitas' }, false, true]);
  assert.deepEqual(cleanCredits(one.config), one.config);
  const said = { parts: [{ part: 'raids', names: [{ name: 'Raider', n: 4 }, { name: '@NightBot' }], more: 0 }, { part: 'chat', names: [{ name: 'Ana' }], more: 0 }, { part: 'mods', names: [{ name: 'nightbot' }], more: 0 }] };
  assert.deepEqual(creditsToRoll(said, { ...one.config, without: 'nightbot, otro' }), [{ part: 'raids', heading: 'Visitas', names: [{ name: 'Raider', n: 4 }], more: 0 }]);
  assert.deepEqual(creditsToRoll(null, {}), []);
  const layer = read('../../web/components/CreditsLayer.tsx');
  assert.ok(read('../../web/components/CanvasStage.tsx').includes("case 'credits':") && layer.includes('obsSourceActiveChanged'));
  assert.equal(new Set(CREDIT_PARTS.map((p) => p.heading)).size, CREDIT_PARTS.length);
});
