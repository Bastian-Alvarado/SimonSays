/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: points in actions (server/engine/points-use.js, run-values.js)
 * — a command that costs points, the step that gives or takes them, and what
 * texts and conditions can know of whoever set an action off.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After points.js.
 */

import { SCRIPT_URL, assert, bus, doubles, engine, EVENTS, fs, normaliseChat, said, settle, test } from './harness.js';

const points = await import('../../engine/points.js');
const leveling = await import('../../leveling/index.js');
const sessions = await import('../../engine/stream-sessions.js');
const board = await import('../../engine/community-board.js');
const speech = await import('../../engine/speech.js');
const cooldowns = await import('../../engine/cooldowns.js');
const { collection } = await import('../../core/store.js');
const { runSteps } = await import('../../engine/steps.js');
const { buildContext } = await import('../../engine/variables.js');
const { giveValues } = await import('../../engine/run-values.js');
const { changeStep, cleanCost } = await import('../../engine/points-use.js');
const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8');

const before = points.getPoints();
points.setPoints({ enabled: true, name: 'puntos', emoji: '🪙', earn: { message: 0, stream: 0, streakStep: 0 } });
const uid = (id, name) => leveling.personFor('twitch', id, name, '');
const lia = uid('pa-lia', 'LiaPA');
const teo = uid('pa-teo', 'TeoPA');
const has = (who, n) => { points.add(who, -points.balanceOf(who), 'test', { now: true }); if (n) points.add(who, n, 'test', { now: true }); };
const type = async (msg, over = {}) => { bus.emit(EVENTS.CHAT, normaliseChat({ platform: 'twitch', user: 'LiaPA', userId: 'pa-lia', msg, id: `m-${Math.random()}`, ...over })); await settle(); await settle(); };
const make = (id, word, steps, over = {}) => {
  engine.store.saveCommand({ id: `cmd-${id}`, name: id, triggers: [word], enabled: true, permissions: { anyone: true }, ...over });
  engine.store.saveAction({ id: `act-${id}`, name: id, enabled: true, trigger: { id: `t-${id}`, category: 'command', type: 'command_trigger', config: { commandId: `cmd-${id}` } }, actions: steps });
};
const chatStep = (message) => ({ id: `s-${Math.random()}`, type: 'twitch_chat', config: { message } });
const log = () => collection('points').get().log[0];

// ---------------------------------------------------------------- what a command costs

make('caro', '!caro', [chatStep('{user} lo hizo y le quedan {user.points}')], { cost: 100, userCooldown: 0, globalCooldown: 0 });
has(lia, 250);
said.length = 0;
await type('!caro');
const paid = { said: [...said], left: points.balanceOf(lia), log: [log().delta, log().why] };
await type('!caro');
said.length = 0;
await type('!caro');
const broke = { said: [...said], left: points.balanceOf(lia) };
said.length = 0;
await type('!caro', { isBroadcaster: true });
await type('!caro', { isMod: true });
const freeTo = { said: said.length, left: points.balanceOf(lia) };
engine.store.saveCommand({ id: 'cmd-caro', name: 'caro', triggers: ['!caro'], enabled: true, permissions: { anyone: true }, cost: 100, costFreeMods: true });
await type('!caro', { isMod: true });
freeTo.mod = said.length;
points.setPoints({ enabled: false });
await type('!caro');
freeTo.off = said.length;
points.setPoints({ enabled: true });
test('a command takes its cost, and does not run for whoever cannot pay', () => {
  assert.deepEqual(paid, { said: ['LiaPA lo hizo y le quedan 150'], left: 150, log: [-100, '!caro'] });
  assert.equal(broke.left, 50);
  assert.equal(broke.said.filter((x) => x.includes('lo hizo')).length, 0, 'it ran unpaid');
  assert.deepEqual(freeTo, { said: 1, left: 50, mod: 2, off: 3 }, 'the streamer paid, a moderator did not have to, or points off stopped it');
  assert.deepEqual([cleanCost('12.4'), cleanCost(-5), cleanCost('x'), cleanCost(undefined)], [12, 0, 0, 0]);
});

// Not paid for and not run: no cooldown either.
make('espera', '!espera', [chatStep('ya')], { cost: 10, userCooldown: 60 });
has(lia, 0);
await type('!espera');
const stillOk = cooldowns.check({ id: 'cmd-espera', userCooldown: 60 }, { name: 'LiaPA' }).ok;
test('a command refused for its cost does not start its cooldown', () => assert.equal(stillOk, true));

// ---------------------------------------------------------------- points back

const speechBefore = collection('speech_settings').get();
speech.resetSpeechForTests();
collection('speech_settings').set(speech.cleanSpeechSettings({ ...speech.DEFAULT_SPEECH, words: ['feo'] }));
doubles.speechPage = false;
make('voz', '!voz', [{ id: 's-voz', type: 'browser_tts', config: { ttsText: '{user} dice {message}' } }], { cost: 40 });
has(lia, 100);
await type('!voz hola');
const spokenLeft = points.balanceOf(lia);
await type('!voz que feo');
const refusedLeft = points.balanceOf(lia);
make('adorno', '!adorno', [{ id: 's-ad', type: 'browser_tts', config: { ttsText: 'algo feo' } }], { cost: 10 });
await type('!adorno');
const garnish = points.balanceOf(lia);
speech.resetSpeechForTests();
collection('speech_settings').set(speechBefore);
delete doubles.speechPage;
make('pide', '!pide', [{ id: 's-pide', type: 'spotify_control', config: { spotifyOperation: 'queue', spotifyUri: '{input}' } }], { cost: 40 });
await type('!pide');
const songLeft = points.balanceOf(lia);
// Something else came of it, and a step that failed with nothing else.
speech.resetSpeechForTests();
collection('speech_settings').set(speech.cleanSpeechSettings({ ...speech.DEFAULT_SPEECH, words: ['feo'] }));
make('susto', '!susto', [{ id: 's-su', type: 'play_sound', config: { soundUrl: '/media/a.mp3' } }, { id: 's-st', type: 'browser_tts', config: { ttsText: '{message}' } }], { cost: 10 });
await type('!susto feo');
const hadSound = points.balanceOf(lia);
speech.resetSpeechForTests();
collection('speech_settings').set(speechBefore);
make('falla', '!falla', [{ id: 's-fa', type: 'obs_visibility', config: { sceneName: 'x', sourceName: 'NoEstaPA' } }], { cost: 10 });
doubles.obsNoItem = ['NoEstaPA'];
await type('!falla');
const failedLeft = points.balanceOf(lia);
delete doubles.obsNoItem;
test('points come back when their message was not read or their song not found', () => {
  assert.equal(hadSound, 40, 'a sound was had for nothing');
  assert.equal(failedLeft, 40, 'a step that failed kept their points');
  assert.equal(spokenLeft, 60);
  assert.equal(refusedLeft, 60);
  assert.equal(garnish, 50, 'the streamer’s own words not being read gave points back');
  assert.equal(songLeft, 50);
});

// The action's own Points step says no: what the command cost comes back, said once.
make('corto', '!corto', [{ id: 's-co', type: 'points_change', config: { pointsOp: 'take', pointsAmount: '500' } }, chatStep('no debería')], { cost: 30 });
has(lia, 200);
said.length = 0;
await type('!corto');
const stepRefused = { left: points.balanceOf(lia), ran: said.some((x) => x.includes('no debería')), back: said.some((x) => x.includes('te devolví')) };
make('aquien', '!aquien', [{ id: 's-aq', type: 'points_change', config: { pointsOp: 'give', pointsWho: '{input}', pointsAmount: '5' } }], { cost: 30 });
await type('!aquien NadieConocidoPA');
const nobodyLeft = points.balanceOf(lia);
test('a command whose Points step refuses gives back what it cost', () => {
  assert.deepEqual(stepRefused, { left: 200, ran: false, back: false });
  assert.equal(nobodyLeft, 200);
});

// The shop goes by the same rule: nothing came of it, nothing is charged, and it does not count as used.
const shopWas = points.getPoints().shop;
const act = (id, steps) => engine.store.saveAction({ id, name: id, enabled: true, trigger: { id: `t-${id}`, category: 'command', type: 'manual', config: {} }, actions: steps });
act('act-shop-lee', [{ id: 's-sl', type: 'browser_tts', config: { ttsText: '{message}' } }]);
act('act-shop-falla', [{ id: 's-sf', type: 'obs_visibility', config: { sceneName: 'x', sourceName: 'NoEstaPA' } }]);
act('act-shop-ambos', [{ id: 's-sa', type: 'play_sound', config: { soundUrl: '/media/a.mp3' } }, { id: 's-sa2', type: 'browser_tts', config: { ttsText: '{message}' } }]);
points.setPoints({ shop: [
  { id: 'lee', name: 'Lee', cost: 40, liveOnly: false, actionId: 'act-shop-lee', input: 'required', cooldownSec: 300 },
  { id: 'falla', name: 'Falla', cost: 40, liveOnly: false, actionId: 'act-shop-falla' },
  { id: 'ambos', name: 'Ambos', cost: 40, liveOnly: false, actionId: 'act-shop-ambos', input: 'required' },
] });
speech.resetSpeechForTests();
collection('speech_settings').set(speech.cleanSpeechSettings({ ...speech.DEFAULT_SPEECH, words: ['feo'] }));
has(lia, 100);
doubles.obsNoItem = ['NoEstaPA'];
const buy = (item, input = '') => points.redeem(lia, item, { name: 'LiaPA', platform: 'twitch', userId: 'pa-lia', input }).then((r) => [r.ok, r.why || '', points.balanceOf(lia)]);
const shopTried = [await buy('lee', 'feo'), await buy('falla'), await buy('lee', 'bonito'), await buy('ambos', 'feo')];
delete doubles.obsNoItem;
speech.resetSpeechForTests();
collection('speech_settings').set(speechBefore);
points.setPoints({ shop: shopWas });
for (const id of ['act-shop-lee', 'act-shop-falla', 'act-shop-ambos']) engine.store.deleteAction(id);
test('a shop reward nothing came of gives its points back and can be bought again at once', () => {
  assert.deepEqual(shopTried, [[false, 'failed', 100], [false, 'failed', 100], [true, '', 60], [true, '', 20]]);
});
has(lia, 50);

// A song not found lets them try again at once; not when the action had already done something else.
make('ambos', '!ambos', [{ id: 's-am', type: 'play_sound', config: { soundUrl: '/media/a.mp3' } }, { id: 's-am2', type: 'spotify_control', config: { spotifyOperation: 'queue', spotifyUri: '{input}' } }], { globalCooldown: 300, userCooldown: 0 });
await type('!ambos');
const bothWait = cooldowns.check({ id: 'cmd-ambos', globalCooldown: 300, userCooldown: 0 }, { name: 'TeoPA', id: 'pa-teo', platform: 'twitch' });
// Points handed out, then a message not read: what it cost is not given back on top.
speech.resetSpeechForTests();
collection('speech_settings').set(speech.cleanSpeechSettings({ ...speech.DEFAULT_SPEECH, words: ['feo'] }));
has(lia, 50);
make('regala', '!regala', [{ id: 's-re', type: 'points_change', config: { pointsOp: 'give', pointsAmount: '20' } }, { id: 's-re2', type: 'browser_tts', config: { ttsText: '{message}' } }], { cost: 10 });
await type('!regala feo');
const gaveAndCost = points.balanceOf(lia);
speech.resetSpeechForTests();
collection('speech_settings').set(speechBefore);
test('a sound played is not free to repeat for a song not found, and points given are not paid twice', () => {
  assert.ok(bothWait.remainingMs > 200_000, 'the wait was let off although the sound played');
  assert.equal(gaveAndCost, 60);
});

// ---------------------------------------------------------------- the step

const run = async (config, over = {}, after = [chatStep('{points.ok} {points.amount} {points.who} {points.balance}')]) => {
  said.length = 0;
  const ctx = buildContext({ user: { name: 'LiaPA', id: 'pa-lia', platform: 'twitch' }, message: '!dar @TeoPA 30', args: '@TeoPA 30', platform: 'twitch', extra: { command: { trigger: '!dar' }, chatId: 'x' }, ...over });
  await runSteps([{ id: 'p', type: 'points_change', config }, ...after], ctx, engineServices);
  return said.join('|');
};
const engineServices = { twitch: { say: async (text) => { said.push(text); } } };
has(lia, 100); has(teo, 0);
const steps = {
  give: await run({ pointsOp: 'give', pointsAmount: '50' }),
  named: await run({ pointsOp: 'give', pointsAmount: '{message.words.2}', pointsWho: '{message.words.1}' }),
  take: await run({ pointsOp: 'take', pointsAmount: '25' }),
  short: await run({ pointsOp: 'take', pointsAmount: '1000' }),
  shortAll: await run({ pointsOp: 'take', pointsAmount: '1000', pointsShort: 'all' }),
  shortGo: await run({ pointsOp: 'take', pointsAmount: '1000', pointsShort: 'go' }),
  minus: await run({ pointsOp: 'give', pointsAmount: '-500', pointsWho: 'TeoPA' }),
  nobody: await run({ pointsOp: 'give', pointsAmount: '5', pointsWho: 'NadieConEsteNombre' }),
  streamer: await run({ pointsOp: 'take', pointsAmount: '5' }, { user: { name: 'LiaPA', id: 'pa-lia', platform: 'twitch', isBroadcaster: true } }),
  button: await run({ pointsOp: 'take', pointsAmount: '5' }, { user: { name: 'Dock Actions', isBroadcaster: true }, platform: 'system', extra: {} }),
};
const teoAfter = points.balanceOf(teo);
uid('pa-rosa', '@RosaPA');
Object.assign(steps, {
  blank: await run({ pointsOp: 'give', pointsAmount: '7', pointsWho: '{message}' }, { message: '!dar', args: '' }),
  literal: await run({ pointsOp: 'give', pointsAmount: '7', pointsWho: '{message.words.1}' }, { message: '!dar', args: '' }),
  at: await run({ pointsOp: 'give', pointsAmount: '1', pointsWho: '@RosaPA' }),
});
const afterBlank = points.balanceOf(lia);
const roll = await run({ pointsOp: 'give', pointsAmount: '{random.5-5}' });
test('the step gives and takes, from whoever set it off or a name, and says what came of it', () => {
  assert.equal(steps.give, 'true 50 LiaPA 150');
  assert.equal(steps.named, 'true 30 TeoPA 30');
  assert.equal(steps.take, 'true 25 LiaPA 125');
  assert.equal(steps.short, '', 'the action went on without them paying');
  assert.equal(steps.shortAll, 'true 125 LiaPA 0');
  assert.equal(steps.shortGo, 'false 0 LiaPA 0');
  assert.equal(steps.minus, '');
  assert.equal(teoAfter, 30, 'a minus typed by a viewer took points');
  assert.equal(steps.nobody, '', 'nobody by that name, and the action announced it');
  assert.equal(steps.blank, '', 'no name after the command gave the points to whoever typed it');
  assert.equal(steps.literal, '', 'a word that was not there was taken for a name');
  assert.equal(steps.at, 'true 1 @RosaPA 1');
  assert.equal(afterBlank, 0);
  assert.equal(steps.streamer, 'true 0 LiaPA 0');
  assert.equal(steps.button, 'true 0 Dock Actions 0');
  assert.equal(roll, 'true 5 LiaPA 5');
  assert.equal(leveling.findByName('Dock Actions'), null, 'a button became a person');
});
points.setPoints({ enabled: false });
const offCtx = { user: { name: 'LiaPA', id: 'pa-lia', platform: 'twitch' } };
const offStops = changeStep({ pointsOp: 'take', pointsAmount: '99999' }, offCtx);
points.setPoints({ enabled: true });
test('with points off the step changes nothing and lets the action go on', () => {
  assert.equal(offStops, false);
  assert.equal(offCtx.points.ok, true);
  assert.equal(points.balanceOf(lia), 5);
});

// ---------------------------------------------------------------- what texts and conditions know

const check = async (variable, operator, value, over = {}) => {
  said.length = 0;
  const ctx = buildContext({ user: { name: 'LiaPA', id: 'pa-lia', platform: 'twitch' }, platform: 'twitch', nowPlaying: { name: 'Blue Monday' }, ...over });
  await runSteps([{ id: 'c', type: 'condition', config: { logic: { matchType: 'AND', conditions: [{ id: 'a', variable, operator, value }] } }, thenActions: [chatStep('si')], elseActions: [chatStep('no')] }], ctx, { ...engineServices, obs: { currentScene: () => 'Gameplay' } });
  return said[0];
};
has(lia, 500);
const checks = [
  await check('user.points', 'greaterThan', '499'), await check('user.points', 'greaterThan', '500'),
  await check('user.rank', 'lessThan', '11', { user: { name: 'Nueva', id: 'nadie-pa', platform: 'twitch' } }),
  await check('user.level', 'lessThan', '1', { user: { name: 'Nueva', id: 'nadie-pa', platform: 'twitch' } }),
  await check('obs.currentScene', 'equals', 'Gameplay'), await check('time.hour', 'equals', String(new Date().getHours())),
  await check('spotify.trackName', 'contains', 'monday'), await check('stream.isLive', sessions.current() ? 'isTrue' : 'isFalse', ''),
];
// An event names its viewer in its own data; a Later step's context comes back as plain data.
const fromEvent = giveValues(buildContext({ user: { name: 'LiaPA', platform: 'twitch' }, event: { type: 'twitch_cheer', data: { userId: 'pa-lia' } }, platform: 'twitch' }));
const kept = JSON.parse(JSON.stringify(fromEvent));
has(lia, 700);
const later = giveValues(kept).user.points;
const stranger = giveValues(buildContext({ user: { name: 'Nueva', id: 'nadie-pa', platform: 'twitch' }, platform: 'twitch' })).user;
test('points, level, the scene, the hour, the song and being live can be asked of', () => {
  assert.deepEqual(checks, ['si', 'no', 'no', 'si', 'si', 'si', 'si', 'si']);
  assert.equal(fromEvent.user.points, 700);
  assert.equal(later, 700, 'a Later step said an old balance');
  assert.deepEqual([stranger.points, stranger.level, stranger.xp, stranger.rank], [0, 0, 0, '']);
  assert.equal(leveling.findUser('twitch', 'nadie-pa'), null, 'asking made somebody');
});

// ---------------------------------------------------------------- the page and the editors

const listed = board.commandList().find((c) => c.words.includes('!caro'));
points.setPoints({ enabled: false });
const listedOff = board.commandList().find((c) => c.words.includes('!caro'));
test('the community page says what a command costs, while points are on; the editors offer it all', () => {
  assert.equal(listed.cost, 100);
  assert.equal(listedOff.cost, undefined);
  const view = read('../../web/components/views/ActionsView.tsx');
  assert.ok(view.includes("addStep('points_change')") && view.includes("step.type === 'points_change'"));
  for (const v of ['user.points', 'user.level', 'user.rank', 'points.ok']) assert.ok(view.includes(`<option value="${v}">`), v);
  assert.ok(read('../../web/components/CommandEditorModal.tsx').includes('data-command-cost'));
});

for (const id of ['caro', 'espera', 'voz', 'adorno', 'pide', 'susto', 'falla', 'ambos', 'regala']) { engine.store.deleteAction(`act-${id}`); engine.store.deleteCommand(`cmd-${id}`); }
has(lia, 0); has(teo, 0);
points.setPoints(before);
