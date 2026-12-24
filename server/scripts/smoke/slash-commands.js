/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: slash commands in Discord (server/engine/slash-commands.js) —
 * off until switched on, put in the server chosen and kept as they should be,
 * taken away when switched off, and what is said when Discord does not allow
 * them; /perfil, /puntos and /tienda answered privately, each in the
 * language of whoever asked; and the other private answers (the shop's
 * buttons, a giveaway, go-live messages, the mod log) in both.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After moderation.js.
 */

import fs from 'node:fs';
import { assert, bus, collection, test } from './harness.js';

const slash = await import('../../engine/slash-commands.js');
const points = await import('../../engine/points.js');
const profile = await import('../../engine/profile-card.js');
const moderation = await import('../../engine/moderation.js');
const giveaway = await import('../../engine/giveaway.js');
const liveDms = await import('../../engine/live-dms.js');
const discord = await import('../../platforms/discord.js');
const leveling = await import('../../leveling/index.js');
const { config } = await import('../../config.js');
slash.initSlashCommands();

const GUILD = '900000000000000071';
const APP = '900000000000000070';
const settings = collection('discord_settings', {});
const settingsBefore = settings.get();
settings.set({ ...settingsBefore, guildId: GUILD, clientId: APP });
const app = discord.applicationId();
const pointsBefore = points.getPoints();

const calls = [];
let refuse = 0;
/** How many more commands Discord takes before it stops answering. */
let takes = Infinity;
let made = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).includes('discord.com')) return realFetch(url, init);
  const route = String(url).replace(/^.*\/api\/v10/, '');
  const method = init.method || 'GET';
  calls.push({ method, route, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
  if (refuse && /\/commands$/.test(route)) return new Response(JSON.stringify({ message: 'Missing Access', code: 50001 }), { status: refuse });
  if (/\/commands$/.test(route) && (takes -= 1) < 0) return new Response(JSON.stringify({ message: 'no' }), { status: 400 });
  if (method === 'DELETE') return new Response(null, { status: 204 });
  made += 1;
  return new Response(JSON.stringify({ id: `c${made}` }), { status: 200 });
};
const tokenBefore = config.discord.botToken;
config.discord.botToken = 'test-token';
const did = async (fn) => {
  const from = calls.length;
  const result = await fn();
  return { result, said: calls.slice(from).filter((c) => c.route.startsWith('/applications/')) };
};
const R = {};
try {
  R.ready = await did(() => slash.sync());
  refuse = 403;
  R.refused = await did(() => slash.control({ op: 'settings', settings: { enabled: true } }));
  refuse = 0;
  R.on = await did(() => slash.control({ op: 'retry' }));
  R.same = await did(() => slash.sync());
  points.setPoints({ name: 'monedas' });
  R.renamed = await did(() => slash.sync());
  settings.set({ ...settings.get(), guildId: '900000000000000072' });
  R.moved = await did(() => slash.sync());
  // Changed again, and stopped half-way: the three from before are still known, and taken away when switched off.
  points.setPoints({ name: 'fichas' });
  takes = 1;
  R.half = await did(() => slash.sync());
  takes = Infinity;
  R.back = await did(async () => { bus.emit('discord:resumed'); await new Promise((r) => setTimeout(r, 60)); });
  points.setPoints({ name: 'gemas' });
  takes = 1;
  await slash.sync();
  takes = Infinity;
  R.off = await did(() => slash.control({ op: 'settings', settings: { enabled: false } }));
  points.setPoints({ name: pointsBefore.name, shop: [{ id: 'sl-tts', name: 'Voz', emoji: '🔊', cost: 50, actionId: 'none', liveOnly: false }] });

  // Used by somebody: the same thing in both languages, and in Portuguese, which gets English.
  const member = (id) => ({ user: { id, username: 'ana', global_name: 'Ana' }, roles: [] });
  points.add(leveling.personFor('discord', '780000000000000001', 'Ana'), 40, 'test', { now: true });
  const ask = async (name, locale) => {
    const from = calls.length;
    await slash._test.onInteraction({ id: 'i', token: 'tk', application_id: APP, type: 2, locale, member: member('780000000000000001'), data: { name } });
    return calls.slice(from);
  };
  R.es = { points: await ask('puntos', 'es-419'), shop: await ask('tienda', 'es-ES') };
  R.en = { points: await ask('puntos', 'en-US'), shop: await ask('tienda', 'pt-BR') };
  R.profile = await ask('perfil', 'en-GB');
  R.other = await ask('musica', 'es-ES');

  // The answers to buttons, in English.
  const press = async (fn, extra) => {
    const from = calls.length;
    await fn({ id: 'i', token: 'tk', application_id: APP, type: 3, locale: 'en-US', guild_id: GUILD, member: member('780000000000000001'), ...extra });
    const last = calls.slice(from).at(-1).body;
    return last.data?.content ?? last.content;
  };
  R.buttons = [
    await press(points._test.onInteraction, { data: { custom_id: 'shop:balance' } }),
    await press(points._test.onInteraction, { data: { custom_id: 'shop:buy:sl-tts' } }),
    await press(points._test.onInteraction, { data: { custom_id: 'shop:buy:gone' } }),
    await press(giveaway.onInteraction, { data: { custom_id: 'giveaway:enter:1' } }),
    await press(liveDms._test.onInteraction, { data: { custom_id: 'livedm:stop' } }),
    await press(moderation._test.onInteraction, { data: { custom_id: 'mod:ban:discord:nobody' } }),
  ];
  R.spanish = await press(giveaway.onInteraction, { locale: 'es-419', data: { custom_id: 'giveaway:enter:1' } });
} finally {
  points.setPoints({ name: pointsBefore.name, shop: pointsBefore.shop });
  settings.set(settingsBefore);
  globalThis.fetch = realFetch;
  config.discord.botToken = tokenBefore;
}

test('slash commands: none until switched on; then three, by name and in two languages, and not sent again unchanged', () => {
  assert.deepEqual(R.ready.said, []);
  const base = `/applications/${app}/guilds/${GUILD}/commands`;
  assert.deepEqual(R.on.said.map((c) => `${c.method} ${c.route}`), [`POST ${base}`, `POST ${base}`, `POST ${base}`]);
  assert.deepEqual(R.on.said.map((c) => [c.body.name, c.body.name_localizations['en-US']]), [['perfil', 'profile'], ['puntos', 'points'], ['tienda', 'shop']]);
  for (const c of R.on.said) {
    for (const name of [c.body.name, ...Object.values(c.body.name_localizations)]) assert.match(name, /^[a-z]{1,32}$/);
    for (const line of [c.body.description, ...Object.values(c.body.description_localizations)]) assert.ok(line.length >= 1 && line.length <= 100, line);
  }
  assert.deepEqual(R.on.result, { enabled: true, problem: '' });
  assert.deepEqual(R.same.said, []);
  // The points' name is in one of them; a name as long as they come still fits.
  assert.match(R.renamed.said[1].body.description, /monedas/);
  for (const c of slash.commandList({ name: 'x'.repeat(200) })) assert.ok(c.description.length <= 100 && c.description_localizations['en-US'].length <= 100);
});

test('slash commands follow the server chosen, go when switched off, and say when Discord does not allow them', () => {
  assert.deepEqual(R.refused.result, { enabled: true, problem: 'not_allowed' });
  assert.equal(R.refused.said.length, 1, 'asked again after a no');
  assert.deepEqual(R.moved.said.map((c) => `${c.method} ${c.route.split('/')[4]}`), ['DELETE', 'DELETE', 'DELETE'].map((m) => `${m} ${GUILD}`).concat(['POST', 'POST', 'POST'].map((m) => `${m} 900000000000000072`)));
  assert.equal(R.half.said.length, 2, 'went on after Discord stopped answering');
  assert.equal(R.back.said.length, 3, 'not caught up with when the connection came back');
  const ofRound = R.back.said.length && R.off.said.map((c) => c.route.split('/').at(-1));
  assert.ok(R.off.said.length >= 3 && R.off.said.every((c) => c.method === 'DELETE'), 'commands were left behind in Discord');
  assert.equal(new Set(ofRound).size, ofRound.length);
  assert.deepEqual(R.off.result, { enabled: false, problem: '' });
});

test('/puntos, /tienda and /perfil answer only whoever asked, in their language', () => {
  const said = (list) => list[0].body.data;
  for (const list of [R.es.points, R.es.shop, R.en.points, R.en.shop]) {
    assert.equal(list.length, 1);
    assert.equal(list[0].body.type, 4);
    assert.equal(said(list).flags, 64);
  }
  assert.match(said(R.es.points).content, /^Tienes 40 /);
  assert.match(said(R.en.points).content, /^You have 40 /);
  assert.match(said(R.es.shop).embeds[0].title, /^Tienda de /);
  assert.match(said(R.en.shop).embeds[0].title, /^Shop: /);
  assert.deepEqual(said(R.en.shop).components[0].components.map((b) => [b.custom_id, b.label]), [['shop:buy:sl-tts', 'Voz'], ['shop:balance', `My ${pointsBefore.name}`], ['profile:me', 'My profile']]);
  // A picture takes a moment: said first, then put in its place.
  assert.deepEqual(R.profile[0].body, { type: 5, data: { flags: 64 } });
  assert.equal(R.profile.at(-1).route, `/webhooks/${APP}/tk/messages/@original`);
  assert.ok(R.profile.at(-1).body.get('files[0]').size > 5_000);
  assert.deepEqual(R.other, [], 'a command that is not one of these was answered');
});

test('every private answer is in the language of whoever pressed, and Spanish when Discord does not say', () => {
  assert.match(R.buttons[0], /^You have 40 /);
  assert.match(R.buttons[1], /^It costs 50 .* and you have 40\.$/);
  assert.equal(R.buttons[2], 'That reward does not exist.');
  assert.equal(R.buttons[3], 'This giveaway is closed.');
  assert.match(R.buttons[4], /I will not message you any more/);
  assert.equal(R.buttons[5], '🚫 Only a moderator can do that.');
  assert.equal(R.spanish, 'Este sorteo ya está cerrado.');
  assert.deepEqual(['es-ES', 'es-419', undefined, 'en-US', 'pt-BR', 'et'].map((locale) => discord.langOf({ locale })), ['es', 'es', 'es', 'en', 'en', 'en']);
  assert.equal(profile.supportLine({ gifted: 2, tiktokGifts: 1 }, 'en'), '2 gifted subs · 1 TikTok gift');
});

test('the switch for slash commands is on the Points screen, with the bot\'s link when Discord says no', () => {
  const read = (f) => fs.readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');
  assert.ok(read('web/components/views/PointsView.tsx').includes('<SlashCommands state={slash} control={slashControl}'));
  const panel = read('web/components/SlashCommands.tsx');
  assert.ok(panel.includes("problem === 'not_allowed' && invite") && panel.includes("run('retry')"));
  assert.ok(read('server/index.js').includes('initSlashCommands();'));
  assert.ok(read('server/api/ws.js').includes('...slashCommands.snapshot(),'));
});
