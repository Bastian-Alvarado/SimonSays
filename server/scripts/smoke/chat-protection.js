/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the chat filter (server/engine/chat-protection.js) and the
 * panic button (server/engine/panic.js). The platforms, OBS and Omnilayer are
 * stand-ins that keep what they were asked.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After mixer.js.
 */

import { SCRIPT_URL, assert, bus, collection, engine, EVENTS, fs, test } from './harness.js';

const protection = await import('../../engine/chat-protection.js');
const panic = await import('../../engine/panic.js');
const gateOf = await import('../../engine/alert-gate.js');
const { normaliseChat, normaliseEvent } = await import('../../core/bus.js');
const shared = await import('../../../shared/chat-protection.js');
const { MANIFEST } = await import('../../engine/backup.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');
const { dockBuiltin } = await import('../../../shared/dock-builtins.js');
const { asksByItself } = await import('../../../shared/dock-confirm.js');
const { refusal } = await import('../../core/refusal.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 5));

const kept = ['chat_protection', 'panic'].map((n) => [collection(n), structuredClone(collection(n).get())]);
const asked = [];
let left = 9000;
let failWith = null;
const note = (name, result) => async (...args) => { asked.push([name, ...args]); if (failWith) throw failWith; return typeof result === 'function' ? result(...args) : result; };
let modes = {};
const twitch = {
  banUser: note('timeout'), deleteChatMessage: note('delete'), say: note('say'), getCredentials: () => ({ userId: '100' }),
  getChatSettings: async () => ({ ...modes }), updateChatSettings: note('modes', (p) => { modes = { ...modes, ...p }; return modes; }),
};
protection._test.use({
  twitch,
  youtube: { moderating: () => ({ left, ban: 200, delete: 20 }), ban: note('yt-timeout'), deleteMessage: note('yt-delete') },
  discord: { deleteMessage: note('dc-delete') },
  warnings: { warn: note('warn', { timedOut: false }) },
});

const heard = [];
const off = [
  bus.on(EVENTS.CHAT, (c) => heard.push(c.msg)),
  bus.first(EVENTS.CHAT, (c) => heard.push(`first ${c.msg}`)),
];
let n = 0;
const chat = (msg, over = {}) => { n += 1; bus.emit(EVENTS.CHAT, normaliseChat({ platform: 'twitch', id: `m${n}`, user: 'Ana', userId: 'u-ana', msg, ...over })); };
const got = (msg, over) => { heard.length = 0; chat(msg, over); return heard.includes(msg) && heard.includes(`first ${msg}`); };
const caught = () => protection.snapshot().protectionCaught;
const R = {};
try {
  protection.setProtection(shared.DEFAULT_PROTECTION);
  protection._test.forget();
  R.off = got('entra en bad-viewers.com YA');
  protection.setProtection({ on: true, rules: { words: { list: 'malapalabra\nfeo*' }, links: { allow: 'https://www.twitch.tv/simon, youtube.com' } } });
  asked.length = 0;
  R.link = got('entra en bad-viewers.com ya');
  await tick();
  R.linkAsked = structuredClone(asked);
  R.entry = { ...caught()[0] };
  R.said = asked.filter(([w]) => w === 'say').length;
  R.fine = [got('hola a todos'), got('mira https://twitch.tv/simon/clip/x'), got('www.youtube.com/watch?v=1'), got('vale.me voy a cenar')];
  R.spared = [got('bad.com', { isMod: true }), got('bad.com', { isBroadcaster: true }), got('bad.com', { isBot: true }), got('bad.com', { isVip: true }), got('bad.com', { isSub: true })];
  R.elsewhere = got('bad.com', { platform: 'tiktok' });
  await tick();
  R.tiktokDid = caught()[0].did;
  // Allowed for a while, by a moderator's word in chat; nobody else's.
  chat('!permit Ana', { user: 'Zoe', userId: 'u-zoe' });
  R.notPermitted = got('bad.com');
  chat('!permit @ANA', { user: 'Mod', userId: 'u-mod', isMod: true });
  R.permitted = got('bad.com');
  R.song = [got('!sr https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', { user: 'Noa', userId: 'u-noa' }), got('!sr bad.com', { user: 'Noa', userId: 'u-noa' })];
  // From the screen it is good on any platform, however the name is written there.
  protection.control({ op: 'permit', name: 'Tubo' });
  R.anywhere = got('bad.com', { platform: 'youtube', user: '@Tubo', userId: 'UC9' });
  R.repeat = ['compren ya', 'Compren ya!!', 'COMPREN   ya'].map((m) => got(m, { user: 'Leo', userId: 'u-leo' }));
  R.commands = ['!slots 50', '!slots 50', '!slots 50', '!slots 50'].map((m) => got(m, { user: 'Leo', userId: 'u-leo' })).every(Boolean);
  R.caps = [got('ESTO ES UN MENSAJE GRITADO'), got('VAMOOOOS'), got('@SIMONDICE @OTRAPERSONA hola qué tal')];
  // An emote's name is not somebody shouting.
  R.capsEmote = got('KEKWKEKWKEKWKEKWKEKWKEKW hola', { emotes: { 1: ['0-23'] } });
  R.word = got('eres un m4lapalabra', { user: 'Teo', userId: 'u-teo' });
  // Paid for: only the banned words.
  R.paid = [got('MIRA MI CANAL EN BAD.COM AMIGO', { rewardId: 'r1' }), got('feooo', { highlighted: true })];

  // Harder: a timeout, once for a flood; a warning; YouTube with little left; Discord.
  protection.setProtection({ rules: { words: { does: 'timeout', minutes: 5 }, links: { does: 'warn' } } });
  asked.length = 0;
  got('feo', { user: 'Max', userId: 'u-max' }); got('feos', { user: 'Max', userId: 'u-max' });
  await tick();
  R.timeout = structuredClone(asked.filter(([w]) => w !== 'say'));
  asked.length = 0;
  got('spam.com', { user: 'Lia', userId: 'u-lia' });
  await tick();
  R.warn = [asked.map(([w]) => w), caught()[0].did];
  asked.length = 0;
  got('feo', { platform: 'youtube', userId: 'UC1' });
  left = 2100;
  got('feo', { platform: 'youtube', userId: 'UC2' });
  left = 2010;
  R.ytHidden = got('feo', { platform: 'youtube', userId: 'UC3' });
  got('feo', { platform: 'discord', userId: 'd1', raw: { channelId: 'c', messageId: 'x' } });
  await tick();
  R.elsewhereAsked = structuredClone(asked).map(([w, ...a]) => [w, a[0]]);
  // Refused by Twitch: still kept from everybody, and said.
  failWith = refusal('twitch_mod_scope', 'no', { scope: 's' });
  R.failed = got('feo', { user: 'Eva', userId: 'u-eva' });
  await tick();
  failWith = null;
  R.failedEntry = { ...caught()[0] };

  // What comes with money or a sub: without the word, and the rest of it left.
  let event = null;
  const offEvent = bus.on(EVENTS.EVENT, (e) => { if (e.user === 'Cheer') event = e; });
  bus.emit(EVENTS.EVENT, normaliseEvent({ type: 'smoke_none', platform: 'twitch', user: 'Cheer', data: { message: 'hola feo amigo', amount: 3 } }));
  R.event = event.data;
  offEvent();
  R.check = [protection.control({ op: 'check', text: 'feo' }).broken, protection.control({ op: 'check', text: 'hola' }).broken];

  // ---- the panic button
  protection.setProtection({ ...shared.DEFAULT_PROTECTION, on: false, panic: { modes: { followersOnly: true, followersMinutes: 7, slow: true }, goTo: 'type:brb' } });
  const omni = { live: 'game', enabled: true };
  const speech = { paused: false, ops: [] };
  const shows = [];
  panic._test.use({
    twitch,
    obs: { currentScene: () => 'Main', setScene: note('scene') },
    omnilayer: { getOmnilayer: () => omni, onAir: () => ({ id: omni.live }) },
    show: async (id) => { shows.push(id); if (failWith) throw failWith; omni.live = id; },
    speech: { snapshot: () => ({ speech: { paused: speech.paused } }), control: async ({ op }) => { speech.ops.push(op); if (op === 'pause') speech.paused = true; if (op === 'resume') speech.paused = false; } },
  });
  panic._test.reset();
  panic.initPanic({ layouts: () => [{ id: 'game', sceneType: 'game' }, { id: 'pausa', sceneType: 'brb' }] });
  modes = { slow: true };
  asked.length = 0;
  // Waiting since before: kept.
  gateOf.controlAlerts('pause'); gateOf.offerAlert({ id: 'earlier', config: { type: 'twitch_sub' } }); const hubWas = gateOf.alertGateHubForTests();
  gateOf.connectAlertGate({ ...hubWas, anyoneShows: () => false, streamOpen: () => true }); gateOf.controlAlerts('resume');
  R.before = got('bad.com');
  panic.control({ op: 'toggle' }, { name: 'mod1' });
  R.atOnce = [panic.getPanic(), [...speech.ops], gateOf.alertGateState().paused, got('bad.com', { user: 'Raid', userId: 'u-raid' })];
  // A second press at once is the same one, on the deck and on the button that says "End it" by then.
  R.again = panic.control({ op: 'toggle' }).on && panic.control({ op: 'stop' }).on;
  await panic._test.done();
  R.done = [structuredClone(asked.filter(([w]) => w === 'modes')), [...shows], { ...modes }];
  const hub = hubWas;
  const delivered = [];
  gateOf.connectAlertGate({ ...hub, deliver: (a) => delivered.push(a.id), anyoneShows: () => true, streamOpen: () => false, tellPages: () => {} });
  gateOf.offerAlert({ id: 'bot', config: { type: 'twitch_follow' } });
  gateOf.offerAlert({ id: 'sub', config: { type: 'twitch_sub' } });
  panic.stop();
  await panic._test.done();
  R.after = { state: panic.getPanic(), ops: [...speech.ops], shows: [...shows], modes: { ...modes }, delivered, paused: gateOf.alertGateState().paused, filter: got('bad.com') };
  gateOf.connectAlertGate(hub);

  // On, off and on again before Twitch and OBS have answered: it ends as pressed last, and still knows the way back.
  shows.length = 0; modes = {};
  panic.start(); panic.stop(); panic.start();
  await panic._test.done();
  R.quick = [omni.live, modes.followersOnly];
  // Moved by hand meanwhile, that is where the stream stays; a mode turned off by hand is not asked for again.
  omni.live = 'charla'; modes.followersOnly = false; asked.length = 0;
  panic.stop();
  await panic._test.done();
  R.byHand = [omni.live, asked.filter(([w]) => w === 'modes').map(([, p]) => p)];
  // Paused before: still paused after.
  speech.paused = true; speech.ops.length = 0; gateOf.controlAlerts('pause');
  panic.start(); panic.stop();
  await panic._test.done();
  R.wasPaused = [speech.paused, gateOf.alertGateState().paused, speech.ops.includes('resume')];
  gateOf.controlAlerts('resume');
  // Twitch and OBS both refuse: the rest is done, and each is said.
  omni.live = 'game'; modes = {}; failWith = refusal('twitch_mod_scope', 'no', { scope: 's' });
  panic.start();
  await panic._test.done();
  R.refused = panic.getPanic();
  failWith = null;
  panic.stop();
  await panic._test.done();
  // The modes could not be read: not touched, and so not taken off afterwards either.
  const known = twitch.getChatSettings;
  twitch.getChatSettings = async () => { throw refusal('twitch_offline', 'no'); };
  modes = { followersOnly: true, followersMinutes: 10080 }; asked.length = 0;
  panic.start();
  await panic._test.done();
  twitch.getChatSettings = known;
  panic.stop();
  await panic._test.done();
  R.unread = [{ ...modes }, asked.filter(([w]) => w === 'modes').length];
  // Closed before it was all put back: done at the next start.
  collection('panic').set({ ...collection('panic').get(), on: false, undo: { modes: ['followersOnly'] } });
  panic.initPanic({ layouts: () => [], wait: 1 });
  await new Promise((r) => setTimeout(r, 30));
  await panic._test.done();
  R.later = [modes.followersOnly, collection('panic').get().undo];
  // From an action and from the deck.
  engine.store.saveAction({ id: 'act-panic', name: 'Panico', enabled: true, trigger: { id: 't-panic', category: 'command', type: 'command_trigger', config: { commandId: 'none' } }, actions: [{ id: 's1', type: 'chat_panic', config: { panicOp: 'start' } }] });
  await engine.testAction('act-panic');
  R.byAction = panic.isOn();
  panic.stop();
  await engine.runDockBuiltin('panic_toggle');
  R.byDeck = panic.isOn();
  panic.stop();
  await panic._test.done();
  engine.store.deleteAction?.('act-panic');
} finally {
  off.forEach((f) => f());
  protection._test.real(); protection._test.forget();
  panic._test.real();
  for (const [c, v] of kept) c.set(v);
  panic.initPanic({ layouts: () => collection('layouts', []).get() });
  gateOf.resetAlertGateForTests();
}

test('the chat filter is off until it is turned on', () => {
  assert.equal(R.off, true);
  assert.equal(shared.DEFAULT_PROTECTION.on, false);
});

test('a message with a link reaches nobody, and is deleted on Twitch with a word to its writer', () => {
  assert.equal(R.link, false);
  assert.deepEqual(R.linkAsked.map(([w]) => w).sort(), ['delete', 'say']);
  assert.ok(R.linkAsked.find(([w]) => w === 'say')[1].startsWith('@Ana, '));
  assert.deepEqual([R.entry.rule, R.entry.what, R.entry.did, R.entry.user], ['links', 'bad-viewers.com', 'deleted', 'Ana']);
  assert.deepEqual(R.fine, [true, true, true, true]);
  assert.equal(R.elsewhere, false);
  assert.equal(R.tiktokDid, 'hidden');
});

test('the streamer, moderators, the bot and VIPs are not filtered, and a moderator can let somebody post links', () => {
  assert.deepEqual(R.spared, [true, true, true, true, false]);
  assert.equal(R.notPermitted, false);
  assert.equal(R.permitted, true);
  assert.equal(R.anywhere, true);
  assert.deepEqual(R.song, [true, false], 'a song asked for with its link');
});

test('repeats, capitals and banned words are caught, and what is not one of them is left', () => {
  assert.deepEqual(R.repeat, [true, true, false]);
  assert.equal(R.commands, true);
  assert.deepEqual(R.caps, [false, true, true]);
  assert.equal(R.capsEmote, true);
  assert.equal(R.word, false);
  assert.deepEqual(R.paid, [true, false]);
  assert.deepEqual(R.check, [{ rule: 'words', what: 'feo*' }, null]);
  assert.deepEqual(R.event, { message: 'hola amigo', amount: 3 });
});

test('a timeout is given once for a flood, a warning goes with the message, and YouTube keeps units for reading', () => {
  assert.deepEqual(R.timeout[0], ['timeout', 'u-max', { seconds: 300, reason: 'cuida lo que escribes, por favor.' }]);
  assert.equal(R.timeout.length, 2);
  assert.equal(R.timeout[1][0], 'delete');
  assert.deepEqual(R.warn, [['delete', 'warn'], 'warned']);
  assert.equal(R.ytHidden, false);
  assert.deepEqual(R.elsewhereAsked, [['yt-timeout', 'UC1'], ['yt-delete', R.elsewhereAsked[1][1]], ['dc-delete', 'c']]);
  assert.equal(R.failed, false);
  assert.deepEqual([R.failedEntry.did, R.failedEntry.error.code], ['failed', 'twitch_mod_scope']);
});

test('links are found however they are written, and a sentence is not one', () => {
  const { linksIn, siteAllowed } = shared;
  for (const s of ['https://a.example/x', 'www.a.example', 'bigfollows.com', 'BIGFOLLOWS.COM', 'viewers .com', 'viewers . com', 'viewers(dot)com', 'viewers punto com', 'viewers dot com', 'discord.gg/abc', 'bit.ly/x', 'cheap.viewers.live', 'streamboo .live (remove the space)', 'you\u200btube.com', 'ｂａｄ.com']) assert.ok(linksIn(s).length, s);
  for (const s of ['hola.me voy', 'gracias.es que no', 'vale. Live ya', 'son 3.5 euros', 'jaja...no', 'a las 10.30', 'eso.no', 'v1.2.3', 'simon@', 'ok.de nada', 'ponlo.pro favor', 'punto de vista', 'buen punto gg', 'en este punto top', 'ese punto live', 'la com', 'qué risa.link']) assert.deepEqual(linksIn(s), [], s);
  assert.equal(siteAllowed('clips.twitch.tv/x', ['twitch.tv']), true);
  assert.equal(siteAllowed('nottwitch.tv', ['twitch.tv']), false);
  assert.equal(siteAllowed('twitch.tv.bad.com', ['twitch.tv']), false);
  assert.equal(siteAllowed('twitch.tv/otra', ['twitch.tv/simon']), false);
  assert.equal(siteAllowed(linksIn('https://twitch.tv@bad.example/x')[0], ['twitch.tv']), false);
});

test('the panic button does everything set at once, and the filter comes on with it', () => {
  assert.equal(R.before, true);
  const [state, ops, alerts, filtered] = R.atOnce;
  assert.deepEqual([state.on, state.by, state.hideChat, 'was' in state, 'undo' in state], [true, 'mod1', true, false, false]);
  assert.deepEqual(ops, ['clear', 'pause']);
  assert.equal(alerts, true);
  assert.equal(filtered, false);
  assert.equal(R.again, true);
  // Slow mode was on already: not asked for, and not taken off afterwards.
  assert.deepEqual(R.done, [[['modes', { followersOnly: true, followersMinutes: 7 }]], ['pausa'], { slow: true, followersOnly: true, followersMinutes: 7 }]);
});

test('letting go of it puts back what it changed and nothing else', () => {
  const a = R.after;
  assert.equal(a.state.on, false);
  assert.ok(a.state.chatFrom > 0);
  assert.deepEqual(a.ops, ['clear', 'pause', 'clear', 'resume']);
  assert.deepEqual(a.shows, ['pausa', 'game']);
  assert.deepEqual([a.modes.slow, a.modes.followersOnly], [true, false]);
  // The bots' follows are not thanked one by one; a sub is.
  assert.deepEqual(a.delivered, ['earlier', 'sub']);
  assert.equal(a.paused, false);
  assert.equal(a.filter, true);
  assert.deepEqual(R.quick, ['pausa', true]);
  assert.deepEqual(R.byHand, ['charla', [{ slow: false }]]);
  assert.deepEqual(R.wasPaused, [true, true, false]);
});

test('what Twitch or OBS refuses is said, and keeps nothing else back', () => {
  assert.equal(R.refused.on, true);
  assert.deepEqual(R.refused.problems.map((p) => [p.part, p.code]).sort(), [['chat', 'twitch_mod_scope'], ['place', 'twitch_mod_scope']]);
  assert.deepEqual(R.unread, [{ followersOnly: true, followersMinutes: 10080 }, 0]);
  assert.deepEqual(R.later, [false, {}]);
  assert.deepEqual([R.byAction, R.byDeck], [true, true]);
  assert.equal(asksByItself({ builtin: 'panic_toggle' }), false);
  assert.ok(dockBuiltin('panic_toggle'));
});

test('moderators may press it and let somebody post links; the rules are the streamer\'s, and no page in OBS gets them', () => {
  const mod = { role: 'mod' };
  assert.deepEqual(['start', 'stop', 'toggle'].map((op) => mayAsk(mod, C2S.PANIC, { op })), [true, true, true]);
  assert.deepEqual(['permit', 'check', 'settings', 'clear'].map((op) => mayAsk(mod, C2S.CHAT_PROTECTION, { op })), [true, true, false, false]);
  assert.equal(mayAsk({ role: 'page' }, C2S.PANIC, { op: 'stop' }), false);
  assert.ok(/PAGE_HIDDEN = \[[^\]]*'protection', 'protectionCaught'/.test(read('../api/ws.js')));
  assert.ok(MANIFEST.some((m) => m.name === 'chat_protection') && !MANIFEST.some((m) => m.name === 'panic'));
});

test('its settings are kept in range, and a patch changes only what it names', () => {
  const { cleanProtection, DEFAULT_PROTECTION } = shared;
  const c = cleanProtection({ on: 'yes', rules: { caps: { percent: 5 }, repeat: { times: '', seconds: 9999 }, links: { does: 'explode', allow: 'HTTPS://WWW.Kick.com/, nope, a.b/c' } }, permit: { word: '!Dejar algo' }, panic: { goTo: 'x', modes: { slowSeconds: 1 } } });
  assert.equal(c.on, false);
  assert.deepEqual([c.rules.caps.percent, c.rules.repeat.times, c.rules.repeat.seconds, c.rules.links.does], [50, 3, 600, 'delete']);
  assert.deepEqual(c.rules.links.allow, ['kick.com', 'a.b/c']);
  assert.deepEqual([c.permit.word, c.panic.goTo, c.panic.modes.slowSeconds, c.panic.hideChat], ['!dejar', '', 3, true]);
  assert.deepEqual(cleanProtection({}, c), c);
  assert.deepEqual(cleanProtection(undefined), DEFAULT_PROTECTION);
});

test('chat on stream is hidden while it is on, and what was said meanwhile does not come back', () => {
  const stage = read('../../web/components/CanvasStage.tsx');
  assert.ok(stage.includes('if (panic?.on && panic.hideChat) return null;') && stage.includes('!(m.at < panic.chatFrom)'));
  const app = read('../../web/App.tsx');
  assert.equal((app.match(/<PanicBar /g) || []).length, 3, 'the bar is not on the dock, the deck and the dashboard');
  assert.ok(app.includes("view === 'protection'") && read('../../web/components/views/ActionsView.tsx').includes("addStep('chat_panic')"));
});
