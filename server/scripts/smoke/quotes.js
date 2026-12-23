/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: quotes (server/engine/quotes.js) — kept from chat, from a
 * reply, from the dock and by a step; asked for by number, by words or any;
 * who may keep one; what goes on the overlays and what the layer shows.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, collection, fs, normaliseChat, test } from './harness.js';

const quotes = await import('../../engine/quotes.js');
const board = await import('../../engine/community-board.js');
const { runSteps } = await import('../../engine/steps.js');
const { normaliseLayouts, LAYER_TYPES } = await import('../../engine/layouts.js');
const { messageFromGateway } = await import('../../platforms/discord.js');
const { MANIFEST } = await import('../../engine/backup.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');
const { DOCK_BUILTINS } = await import('../../../shared/dock-builtins.js');
const shared = await import('../../../shared/quotes.js');
quotes.initQuotes();
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const names = ['twitch_credentials', 'commands', 'actions', 'quotes', 'stream_live'];
const kept = names.map((n) => [collection(n), structuredClone(collection(n).get())]);
const Q = {};
const realSay = { ...quotes._test.say };
let heard = [];
for (const p of ['twitch', 'youtube', 'discord']) quotes._test.say[p] = async (chat, line) => { heard.push(`${p}: ${line}`); };

/** What the chat answers to one message. Each comes long after the last, unless `soon`. */
const says = async (msg, over = {}, soon = false) => {
  if (!soon) quotes._test.forget();
  heard = [];
  await quotes._test.onChat(normaliseChat({ platform: 'twitch', user: 'Eva', userId: '905', msg, ...over }));
  return heard[0] || '';
};
const MOD = { user: 'Mode', userId: '800', isMod: true };
const refused = (fn) => { try { return fn(); } catch (err) { return err.code; } };
const reply = (text, name) => ({ raw: { 'reply-parent-msg-id': 'x', 'reply-parent-msg-body': text, 'reply-parent-display-name': name } });

try {
  const creds = collection('twitch_credentials');
  creds.set({ ...creds.get(), userId: '900', login: 'elcanal' });
  collection('commands').set([]);
  collection('actions').set([]);
  collection('stream_live').set({});
  collection('quotes').set({ next: 1, items: [], settings: shared.DEFAULT_QUOTE_SETTINGS });

  Q.none = await says('!cita');
  Q.listedNone = board.commandList().some((c) => c.says === 'quote');
  Q.viewer = await says('!nuevacita Hola');
  Q.first = await says('!nuevacita "No me perdí,  estoy explorando"', MOD);
  Q.named = await says('!nuevacita @Ana: La lava está fría', MOD);
  Q.reply = await says('@Beto !nuevacita', { ...MOD, ...reply('Yo no fui', 'Beto') });
  Q.again = await says('@Beto !nuevacita', { ...MOD, ...reply('Yo no fui', 'Beto') });
  Q.empty = await says('!nuevacita', MOD);
  Q.saved = quotes.getQuotes().map((q) => [q.id, q.text, q.by.toLowerCase(), q.addedBy]);
  Q.listed = board.commandList().find((c) => c.says === 'quote')?.words;

  Q.number = await says('!cita 2');
  Q.shown = quotes.snapshot().quoteShown;
  Q.words = await says('!CITA LÁVA fria');
  Q.any = await says('!cita');
  Q.missing = await says('!cita 77');
  Q.youtube = await says('!cita 2', { platform: 'youtube' });
  Q.tiktok = await says('!cita 2', { platform: 'tiktok' });
  Q.bot = await says('!cita 2', { isBot: true });
  Q.within = await says('esa !cita 2');
  Q.once = [await says('!cita 1'), await says('!cita 2', { userId: '906' }, true)].map(Boolean);

  // Who may keep one.
  quotes.control({ op: 'settings', settings: { who: 'subs' } });
  Q.sub = await says('!nuevacita Soy sub', { isSub: true });
  Q.link = await says('!nuevacita entren a malo.com/x', { isSub: true });
  Q.links = [await says('!nuevacita @malo.es hola a todos', { isSub: true }), await says('!nuevacita vean malo.rocks/x', { isSub: true }), await says('!nuevacita Me caí.Otra vez...', { isSub: true })];
  Q.both = await says('!cita 1', { platform: 'youtube', raw: { sentToBoth: true } });
  const began = Date.now();
  Q.marks = [quotes.addQuote({ text: `${'"'.repeat(599)}x`, by: 'a' }).text.length, Date.now() - began < 100];
  Q.notSub = await says('!nuevacita No soy sub');
  Q.vip = [quotes.maySave({ isVip: true }, 'vips'), quotes.maySave({ isSub: true }, 'vips'), quotes.maySave({ isVip: true }, 'subs'), quotes.maySave({}, 'everyone')];

  // Its words and the overlays.
  Q.sameWord = quotes.control({ op: 'settings', settings: { word: '!frase', addWord: '!frase' } });
  Q.set = quotes.control({ op: 'settings', settings: { word: '!Frase', onStream: false, seconds: 900, addWord: '¡¡' } });
  quotes.hide();
  Q.newWord = [await says('!cita 2'), await says('!frase 2'), quotes.snapshot().quoteShown];
  collection('commands').set([{ id: 'c-q', name: 'Mis frases', triggers: ['!frase'], enabled: true, permissions: { anyone: true } }]);
  collection('actions').set([{ id: 'a-q', enabled: true, trigger: { type: 'command_trigger', config: { commandId: 'c-q' } }, actions: [] }]);
  Q.own = await says('!frase 2');
  collection('commands').set([]);
  collection('actions').set([]);
  quotes.control({ op: 'settings', settings: { enabled: false } });
  Q.off = await says('!frase 2');
  quotes.control({ op: 'settings', settings: { enabled: true, onStream: true, seconds: 12 } });

  // The screen: putting one right, on stream too; a deleted one's number is not used again.
  Q.byName = quotes.control({ op: 'add', text: 'Desde la pantalla', by: '@Caro', game: 'Celeste' }, { name: 'Mode' });
  quotes.control({ op: 'show', id: Q.byName.id });
  quotes.control({ op: 'edit', id: Q.byName.id, text: 'Corregida' });
  Q.edited = [quotes.getQuotes().at(-1), quotes.snapshot().quoteShown.text];
  quotes.control({ op: 'remove', id: Q.byName.id });
  Q.removed = [quotes.snapshot().quoteShown, quotes.addQuote({ text: 'Otra', by: 'Caro' }).id - Q.byName.id];
  Q.refused = [refused(() => quotes.control({ op: 'add', text: '  ' })), refused(() => quotes.control({ op: 'show', id: 999 })), refused(() => quotes.control({ op: 'edit', id: 999, text: 'x' })), refused(() => quotes.control({ op: 'nope' }))];

  // From an action.
  const lines = [];
  const services = { quotes: { step: quotes.step, values: quotes.values }, twitch: { say: async (m) => { lines.push(m); } } };
  const run = async (config, ctx = {}) => { const c = { user: { name: 'Eva' }, platform: 'system', ...ctx }; await runSteps([{ type: 'quote', config }], c, services).catch(() => {}); return c; };
  quotes.hide();
  Q.step = [(await run({ quoteOp: 'show', quoteWhich: '{input}' }, { input: '2' })).quote, quotes.snapshot().quoteShown?.id];
  quotes.hide();
  Q.stepQuiet = [(await run({ quoteOp: 'show', quoteWhich: '2', quoteOnStream: false })).quote.number, quotes.snapshot().quoteShown];
  Q.stepAdd = (await run({ quoteOp: 'add', quoteText: '{input}', quoteBy: '' }, { input: '@Dani esto va en serio' })).quote;
  Q.stepNone = (await run({ quoteOp: 'show', quoteWhich: 'zzz' })).quote;

  // As many as fit, and no more.
  collection('quotes').set({ ...collection('quotes').get(), items: Array.from({ length: shared.MAX_QUOTES }, (_, i) => ({ id: i + 1, text: `n${i}`, by: 'a', game: '', at: 1 })) });
  Q.full = [refused(() => quotes.addQuote({ text: 'una más' })), await says('!nuevacita una más', MOD)];
} finally {
  Object.assign(quotes._test.say, realSay);
  quotes._test.forget();
  for (const [c, was] of kept) c.set(was);
}

test('a moderator keeps a quote from chat: their own words, somebody they name, or the message they answer', () => {
  assert.match(Q.first, /^twitch: Guardada\. Cita 1: «No me perdí, estoy explorando» — /);
  assert.match(Q.named, /Cita 2: «La lava está fría» — Ana/);
  assert.match(Q.reply, /Cita 3: «Yo no fui» — Beto/);
  assert.match(Q.again, /@Mode, esa ya es la cita 3\./);
  assert.match(Q.empty, /respondiendo a su mensaje/);
  assert.deepEqual(Q.saved.map((q) => [q[0], q[1], q[3]]), [[1, 'No me perdí, estoy explorando', 'Mode'], [2, 'La lava está fría', 'Mode'], [3, 'Yo no fui', 'Mode']]);
  assert.ok(Q.saved[0][2], 'one with no name is the streamer\'s own');
});

test('who may keep one is the streamer\'s choice, and a viewer cannot make the bot post a link', () => {
  assert.match(Q.viewer, /@Eva, las citas las guardan los moderadores\./);
  assert.match(Q.sub, /Guardada/);
  assert.match(Q.notSub, /los suscriptores, los VIP y los moderadores/);
  assert.match(Q.link, /no llevan enlaces/);
  assert.match(Q.links[0], /no llevan enlaces/, 'nor as the name of who said it');
  assert.match(Q.links[1], /no llevan enlaces/);
  assert.match(Q.links[2], /Guardada/, 'no space after a full stop is not a link');
  assert.equal(Q.both, '', 'one line sent to two chats is answered once');
  assert.deepEqual(Q.marks, [300, true], 'a line of quote marks holds nothing up');
  assert.deepEqual(Q.vip, [true, false, true, true]);
});

test('"!cita" gives one by its number, by its words without minding accents, or any of them; on Twitch, YouTube and Discord', () => {
  assert.match(Q.none, /Todavía no hay citas\. Se guardan con !nuevacita\./);
  assert.match(Q.number, /^twitch: Cita 2: /);
  assert.match(Q.words, /Cita 2: /);
  assert.match(Q.any, /Cita [123]: /);
  assert.match(Q.missing, /No encuentro esa cita\./);
  assert.match(Q.youtube, /^youtube: Cita 2/);
  assert.deepEqual([Q.tiktok, Q.bot, Q.within], ['', '', '']);
  assert.deepEqual(Q.once, [true, false], 'a chat asking all at once gets one answer');
});

test('one asked for goes on the overlays for as long as was set, unless that is off; the words can be changed, and give way to the streamer\'s own command', () => {
  assert.equal(Q.shown.id, 2);
  assert.ok(Q.shown.until > Date.now() - 60_000);
  assert.deepEqual([Q.sameWord.word, Q.sameWord.addWord], ['!cita', '!nuevacita'], 'one word cannot do both');
  assert.deepEqual([Q.set.word, Q.set.addWord, Q.set.onStream, Q.set.seconds], ['!frase', '!nuevacita', false, 120]);
  assert.deepEqual([Q.newWord[0], Boolean(Q.newWord[1]), Q.newWord[2]], ['', true, null]);
  assert.equal(Q.own, '');
  assert.equal(Q.off, '');
});

test('on the screen a quote is put right, on stream too, and a deleted one leaves its number unused', () => {
  assert.deepEqual([Q.byName.by, Q.byName.game, Q.byName.addedBy], ['Caro', 'Celeste', 'Mode']);
  assert.deepEqual([Q.edited[0].text, Q.edited[0].by, Q.edited[1]], ['Corregida', 'Caro', 'Corregida']);
  assert.deepEqual(Q.removed, [null, 1]);
  assert.deepEqual(Q.refused, ['quote_empty', 'no_quote', 'no_quote', 'unknown_request']);
  assert.equal(Q.full[0], 'quote_limit');
  assert.match(Q.full[1], /ya no caben más citas/);
});

test('an action shows one or keeps one, and says it in the steps after', () => {
  assert.deepEqual([Q.step[0].number, Q.step[0].text, Q.step[0].by, Q.step[1]], [2, 'La lava está fría', 'Ana', 2]);
  assert.match(Q.step[0].line, /^Cita 2: «La lava está fría» — Ana/);
  assert.deepEqual(Q.stepQuiet, [2, null]);
  assert.deepEqual([Q.stepAdd.text, Q.stepAdd.by], ['esto va en serio', 'Dani']);
  assert.equal(Q.stepNone.text, '');
});

test('a Discord message that answers another carries it, so it can be kept', () => {
  const d = { id: '5', channel_id: '7', guild_id: '9', author: { id: '1', username: 'eva' }, content: '!nuevacita', mentions: [], referenced_message: { content: 'hola <:gg:123>', author: { username: 'ana', global_name: 'Ana' } } };
  assert.deepEqual(messageFromGateway(d, {}).chat.raw.reply, { text: 'hola :gg:', user: 'Ana' });
  assert.equal(messageFromGateway({ ...d, referenced_message: null }, {}).chat.raw.reply, undefined);
});

test('the quotes layer shows the one asked for, or goes through them all before one comes back', () => {
  const list = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, text: `q${i}` }));
  const at = (turn, config) => shared.quoteLayerNow({ quotes: list }, config, turn * 20_000);
  assert.equal(at(3, {}), null, 'nothing until one is asked for');
  const always = { mode: 'always', every: 20 };
  for (const round of [0, 1, 5, 12]) assert.equal(new Set(list.map((_, i) => at(round * 7 + i, always).quote.id)).size, 7, `round ${round}`);
  assert.deepEqual(shared.quoteLayerNow({ quotes: list, shown: { id: 4 } }, always), { quote: { id: 4 }, asked: true });
  assert.equal(shared.quoteLayerNow({ quotes: [] }, always), null);
  assert.equal(shared.quoteLayerNow({ quotes: list.slice(0, 1) }, always).quote.id, 1);
  assert.ok(LAYER_TYPES.includes('quote'));
  const [layout] = normaliseLayouts([{ id: 'l', name: 'L', layers: [{ type: 'quote', config: { mode: 'always', every: 1, junk: 1 } }] }]);
  assert.deepEqual(layout.layers[0].config, { mode: 'always', every: 5, showBy: true, showGame: true });
});

test('quotes are backed up, on the dock and on the community page\'s list, and a moderator may keep them', () => {
  assert.ok(MANIFEST.some((m) => m.name === 'quotes'));
  assert.ok(DOCK_BUILTINS.some((b) => b.id === 'quote_show' && b.category === 'quotes'));
  assert.equal(Q.listedNone, false);
  assert.deepEqual(Q.listed, ['!cita']);
  assert.ok(mayAsk({ role: 'mod' }, C2S.QUOTES, { op: 'add' }));
  assert.equal(mayAsk({ role: 'page' }, C2S.QUOTES, { op: 'add' }), false);
  assert.ok(read('../../web/components/CanvasStage.tsx').includes("case 'quote':"));
});
