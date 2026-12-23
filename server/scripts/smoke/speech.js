/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: text-to-speech controls — the line of messages, stopping one
 * or all, the limits and the blocked words (server/engine/speech.js,
 * speech-text.js), and the page that reads them (web/speechPlayer.ts),
 * against a stand-in browser voice.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { mock } from 'node:test';
import { EVENTS, SCRIPT_URL, assert, bus, chat, doubles, engine, fs, settle, spoken, test } from './harness.js';

const speech = await import('../../engine/speech.js');
const { cleanWords, cutTo, findBlocked, withoutBlocked, withoutEcho, withoutLinks } = await import('../../engine/speech-text.js');
const { playable } = await import('../../platforms/tts.js');
const { collection } = await import('../../core/store.js');
const { MANIFEST } = await import('../../engine/backup.js');
const { mayAsk } = await import('../../api/ws.js');
const { isLooking } = await import('../../engine/mod-activity.js');
const { DOCK_BUILTINS } = await import('../../../shared/dock-builtins.js');
const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8');

// ------------------------------------------------------------ the words

test('a blocked word is found however it is dressed up, and not inside another word', () => {
  const words = cleanWords('tonto, malo\nhijo de perra; ano, burr*, 88');
  const hit = (text) => findBlocked(text, words).map((f) => f.word);
  for (const text of ['eres tonto', 'TONTO!!', 'tóntó', 't0nt0', 'toooonto', 't o n t o', 't.o.n.t.o', 'ton-to', 'hola,tonto', '𝓽𝓸𝓷𝓽𝓸', 'ton\u200bto', 'el T O N T O ese']) assert.deepEqual(hit(text), ['tonto'], text);
  assert.deepEqual(hit('hijo de PERRA'), ['hijo de perra']);
  assert.deepEqual(hit('burrito'), ['burr*']);
  assert.deepEqual(hit('son 88'), ['88']);
  for (const text of ['feliz año', 'atontado', 'hijo de la perra', 'en 1988', 'a b c d', 'malote', '']) assert.deepEqual(hit(text), [], text);
  assert.equal(withoutBlocked('hola tonto que tal hijo de perra', findBlocked('hola tonto que tal hijo de perra', words)), 'hola que tal');
  assert.deepEqual(cleanWords(' uno \n\n***\nuno, dos '), ['uno', 'dos']);
});

test('links, echoes and length', () => {
  assert.equal(withoutLinks('mira https://x.com/a?b=1 ya').replace(/ +/g, ' '), 'mira ya');
  assert.equal(withoutLinks('en twitch.tv/simon y youtu.be/abc').replace(/ +/g, ' ').trim(), 'en y');
  for (const text of ['hola.me voy', 'bien.es verdad', 'a@b.com', 'gana 3.5']) assert.equal(withoutLinks(text), text);
  assert.equal(withoutEcho('jajajajajajajaja'), 'jajaja');
  assert.equal(withoutEcho('LUL LUL LUL LUL LUL hola'), 'LUL LUL LUL hola');
  assert.equal(withoutEcho('cuesta 1000000 pesos'), 'cuesta 1000000 pesos');
  assert.equal(cutTo('hola que tal estas hoy', 15), 'hola que tal');
  assert.equal(cutTo('hola', 0), 'hola');
});

// ------------------------------------------------------------ the line of messages

const settings = (over = {}) => collection('speech_settings').set(speech.cleanSpeechSettings({ ...speech.DEFAULT_SPEECH, ...over }));
const state = () => speech.snapshot().speech;
const reset = (over) => { speech.resetSpeechForTests(); settings(over); spoken.length = 0; told.length = 0; };
const told = [];
speech.connectSpeech((p) => told.push(p));
doubles.speechPage = false;
const ana = { name: 'Ana', id: '9901', platform: 'twitch' };
const beto = { name: 'Beto', id: '9902', platform: 'twitch' };
const line = (text, user = ana, over = {}) => speech.say({ render: (c) => `${c.user.name} dice ${c.input}` }, { user, input: text, chatId: `m-${text}`, ...over });
const done = async (error) => { speech.report({ id: state().now.id, state: 'end', error }); await settle(); };
const ends = () => state().recent.map((r) => r.end);

reset();
const became = [await line('uno'), await line('dos', beto), await line('tres')];
const first = { spoken: [...spoken], now: state().now.text, waiting: state().waiting.map((l) => l.text) };
await done();
const second = [...spoken];
await speech.control({ op: 'skip' });
await settle();
const third = { spoken: [...spoken], told: told.map((x) => x.op), ends: ends() };
await line('cuatro');
await line('cinco');
await speech.control({ op: 'clear' });
await settle();
const cleared = { spoken: spoken.length, now: state().now, waiting: state().waiting.length, told: told.at(-1) };
test('one message is read at a time; stop goes to the next, and stop all to none', () => {
  assert.deepEqual(became, ['reading', 'waiting', 'waiting']);
  assert.deepEqual(first, { spoken: ['Ana dice uno'], now: 'Ana dice uno', waiting: ['Beto dice dos', 'Ana dice tres'] });
  assert.deepEqual(second, ['Ana dice uno', 'Beto dice dos']);
  assert.deepEqual(third, { spoken: ['Ana dice uno', 'Beto dice dos', 'Ana dice tres'], told: ['skip'], ends: ['stopped', 'read'] });
  assert.deepEqual(cleared, { spoken: 3, now: null, waiting: 0, told: { op: 'clear' } });
});

reset({ maxChars: 12, perPerson: 1, words: ['tonto'] });
const long = 'esto es demasiado largo para leerse';
await line(long);
await line(long, { ...beto, isMod: true });
await line('b1', beto);
const limited = [await line('a2'), await line('a3'), await line('eres tonto'), await line('hola', { name: 'Tonto', id: '3', platform: 'twitch' })];
const kept = { now: state().now.text, waiting: state().waiting.map((l) => l.text), recent: state().recent.map((r) => `${r.end}:${r.word || ''}`) };
settings({ words: ['tonto'], wordDoes: 'remove' });
speech.resetSpeechForTests();
await line('eres tonto si');
const removed = state().now.text;
test('a viewer’s words are cut, one viewer cannot fill the line, and blocked words are not read', () => {
  assert.equal(kept.now, 'Ana dice esto es dema', 'the streamer’s own words were cut, or the viewer’s were not');
  assert.deepEqual(kept.waiting, [`Beto dice ${long}`, 'Ana dice a2'], 'a moderator was cut, or a place too many was given');
  assert.deepEqual(limited, ['waiting', 'limit', 'blocked', 'blocked']);
  assert.deepEqual(kept.recent, ['blocked:tonto', 'blocked:tonto', 'limit:', 'limit:']);
  assert.equal(removed, 'Ana dice eres si');
});

reset();
await line('uno');
await line('dos', beto);
await line('tres');
bus.emit(EVENTS.CHAT_DELETE, { platform: 'twitch', msgIds: ['m-dos'], userIds: [] });
const afterDelete = state().waiting.map((l) => l.text);
bus.emit(EVENTS.CHAT_DELETE, { platform: 'youtube', msgIds: [], userIds: ['9901'] });
const otherPlatform = state().now.text;
bus.emit(EVENTS.CHAT_DELETE, { platform: 'twitch', msgIds: [], userIds: ['9901'] });
await settle();
const afterBan = { now: state().now, waiting: state().waiting, told: told.at(-1)?.op, ends: ends() };
test('a deleted message is not read, and a banned viewer is cut off', () => {
  assert.deepEqual(afterDelete, ['Ana dice tres']);
  assert.equal(otherPlatform, 'Ana dice uno');
  assert.deepEqual(afterBan, { now: null, waiting: [], told: 'skip', ends: ['deleted', 'deleted', 'deleted'] });
});

reset();
await line('uno');
await line('dos');
await speech.control({ op: 'off' });
const off = { on: state().settings.on, now: state().now, waiting: state().waiting.length, said: await line('tres'), alert: speech.prepare(() => 'Ana te sigue').why };
await speech.control({ op: 'toggle' });
off.back = await line('cuatro');
test('off stops what is being read, reads nothing more, alerts included, and on reads again', () => {
  assert.deepEqual(off, { on: false, now: null, waiting: 0, said: 'off', alert: 'off', back: 'reading' });
});

reset();
await line('uno');
await line('dos', beto);
await speech.control({ op: 'pause' });
const heldState = { paused: state().paused, now: state().now.text, while: await line('tres'), spoken: [...spoken] };
await done();
heldState.ended = [state().now, spoken.length];
await speech.control({ op: 'skip' });
heldState.skipped = state().waiting.map((l) => l.text);
await speech.control({ op: 'pause_toggle' });
const goneOn = { paused: state().paused, now: state().now.text, told: told.map((x) => x.op) };
await speech.control({ op: 'pause' });
await speech.control({ op: 'clear' });
goneOn.clearedPaused = [state().paused, state().waiting.length, await line('cuatro')];
await speech.control({ op: 'off' });
await speech.control({ op: 'pause' });
await speech.control({ op: 'on' });
goneOn.backOn = [state().paused, await line('cinco')];
test('paused, nothing is lost and nothing more is read until it resumes; off lifts it', () => {
  assert.deepEqual(heldState, { paused: true, now: 'Ana dice uno', while: 'waiting', spoken: ['Ana dice uno'], ended: [null, 1], skipped: ['Ana dice tres'] });
  assert.deepEqual(goneOn, { paused: false, now: 'Ana dice tres', told: ['pause', 'skip', 'resume'], clearedPaused: [true, 0, 'waiting'], backOn: [false, 'reading'] });
});

// The page closes while paused: what it held is first in line again. And a pause outlasts the clock.
reset();
mock.timers.enable({ apis: ['setTimeout'] });
const holder = {};
await line('uno');
await line('dos');
speech.sentTo(state().now.id, holder);
await speech.control({ op: 'pause' });
speech.report({ id: state().now.id, state: 'start' });
mock.timers.tick(60 * 60_000);
const hourLater = state().now?.text;
speech.pageGone({});
speech.pageGone(holder);
const backInLine = { now: state().now, waiting: state().waiting.map((l) => l.text) };
await speech.control({ op: 'resume' });
const again = state().now.text;
mock.timers.tick(60_000);
const timedAgain = state().now?.text;
mock.timers.reset();
let voiceMade;
reset();
const making = speech.say({ render: () => 'hola', provider: 'gemini', voice: 'Puck', synthesise: () => new Promise((r) => { voiceMade = r; }) }, { user: ana });
await settle();
await speech.control({ op: 'pause' });
voiceMade('AUDIO');
await making;
await settle();
const madeHeld = { now: state().now, waiting: state().waiting.length };
const soundsOut = [];
const keepSounds = (d) => soundsOut.push(d.audioBase64);
bus.on(EVENTS.DEVICE, keepSounds);
await speech.control({ op: 'resume' });
await settle();
bus.off(EVENTS.DEVICE, keepSounds);
test('a pause has no time limit, and survives its page closing and a voice still being made', () => {
  assert.equal(hourLater, 'Ana dice uno');
  assert.deepEqual(backInLine, { now: null, waiting: ['Ana dice uno', 'Ana dice dos'] });
  assert.deepEqual([again, timedAgain], ['Ana dice uno', 'Ana dice dos'], 'the clock did not start again');
  assert.deepEqual(madeHeld, { now: null, waiting: 1 });
  assert.deepEqual(soundsOut, ['AUDIO']);
});

// Nobody to read it, a page that closes, and one that cannot speak: never stuck.
reset();
await line('uno');
await line('dos');
await line('tres');
speech.unheard(state().now.id);
await settle();
const heard2 = state().now.text;
const [pageA, pageB] = [{}, {}];
speech.sentTo(state().now.id, pageA);
speech.pageGone(pageB, 0);
const otherClosed = state().now.text;
speech.pageGone(pageA, 0);
await settle();
const heard3 = state().now.text;
await done('not-allowed');
test('a line no page could read gives way to the next', () => {
  assert.equal(heard2, 'Ana dice dos');
  assert.equal(otherClosed, 'Ana dice dos', 'another page closing ended it');
  assert.equal(heard3, 'Ana dice tres');
  assert.deepEqual([state().now, ...ends()], [null, 'unheard', 'unheard', 'unheard']);
});

// No page open at all: said to whoever asked for it, as a command that cost points gives them back.
reset();
const noPage = (d) => { if (d.kind === 'play_tts') speech.unheard(d.id); };
bus.on(EVENTS.DEVICE, noPage);
const toNobody = await speech.say({ render: () => 'hola', provider: 'browser' }, {});
bus.off(EVENTS.DEVICE, noPage);
test('a line with no page open to read it is answered as not heard', () => assert.equal(toNobody, 'unheard'));

// The clock: an old page says nothing and is timed; a page that has the line behind an alert is waited for.
reset();
mock.timers.enable({ apis: ['setTimeout'] });
const clock = [];
await line('uno');
mock.timers.tick(60_000);
clock.push(state().now?.text ?? null);
await line('dos');
speech.report({ id: state().now.id, state: 'queued' });
mock.timers.tick(120_000);
clock.push(state().now?.text ?? null);
speech.report({ id: state().now.id, state: 'start' });
mock.timers.tick(20_000);
clock.push(state().now?.text ?? null);
mock.timers.tick(60_000);
clock.push(state().now?.text ?? null);
mock.timers.reset();
told.length = 0;
speech.report({ id: 'say-forgotten', state: 'start' });
test('a page that says it has the line is waited for, one that says nothing is timed, and one reading what is not counted is stopped', () => {
  assert.deepEqual(clock, [null, 'Ana dice dos', 'Ana dice dos', null]);
  assert.deepEqual(told, [{ op: 'skip', id: 'say-forgotten' }]);
});

reset({ maxChars: 10 });
await speech.say({ render: (c) => `${c.match[1]}|${c.match.all}` }, { user: ana, match: { 1: 'abcdefghijklmnop', all: 'abcdefghijklmnop' } });
const caught = state().now.text;
reset();
await line('una');
await line('mala palabra');
settings({ words: ['mala'] });
await done();
test('what a trigger caught is cut too, and a word blocked while a message waits stops it', () => {
  assert.equal(caught, 'abcdefghij|abcdefghij');
  assert.deepEqual([state().now, ...ends()], [null, 'blocked', 'read']);
});

// A voice made on the server: stopped while it is being made, it is not played.
reset();
let hand;
const played = [];
const keep = (d) => { if (d.kind === 'play_audio') played.push(d.audioBase64); };
bus.on(EVENTS.DEVICE, keep);
const made = speech.say({ render: () => 'hola', provider: 'gemini', voice: 'Puck', synthesise: () => new Promise((r) => { hand = r; }) }, { user: ana });
await settle();
await speech.control({ op: 'skip' });
hand('AUDIO');
await made;
await settle();
bus.off(EVENTS.DEVICE, keep);
const wav = Buffer.from(playable(Buffer.from([1, 0, 2, 0]).toString('base64'), 'audio/L16;codec=pcm;rate=24000'), 'base64');
test('a Gemini voice stopped while being made is not played, and one that is has a header a browser can read', () => {
  assert.deepEqual(played, []);
  assert.equal(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 12), 'RIFFWAVE');
  assert.equal(wav.readUInt32LE(24), 24_000);
  assert.deepEqual([wav.length, wav.readUInt32LE(40)], [48, 4]);
  assert.equal(playable('SGk=', 'audio/mpeg'), 'SGk=');
});

// ------------------------------------------------------------ alerts, a command, and who may ask

reset({ words: ['tonto'], maxChars: 10 });
const alerts = [];
const keepAlert = (a) => alerts.push(a);
bus.on(EVENTS.ALERT, keepAlert);
const alertConfig = { id: 'al-speech', name: 'Bits', type: 'twitch_cheer', platform: 'twitch', enabled: true, messageTemplate: '{user}: {message}', tts: { enabled: true, text: '{alert}' } };
const alertsBefore = collection('alerts').get();
engine.store.saveAlert(alertConfig);
const cheer = (message) => bus.emit(EVENTS.EVENT, { type: 'twitch_cheer', platform: 'twitch', user: 'Ana', data: { amount: 100, message, userId: '9901' }, timestamp: Date.now() });
cheer('eres tonto');
await settle();
cheer('un mensaje muy largo de verdad');
await settle();
const mine = alerts.filter((a) => a.config.id === 'al-speech');
const why = state().recent[0];
const ask = (a) => speech.report({ id: a.id, state: 'ask' }).read;
const asked = [ask(mine[1])];
speech.report({ id: mine[1].id, state: 'start' });
const alertShown = { ...state().now };
await speech.control({ op: 'skip' });
const toldSkip = told.at(-1);
// Out already, and waiting on the page to be shown.
const out = async (message) => { cheer(message); await settle(); return alerts.at(-1); };
const cleared2 = await out('hola a');
await speech.control({ op: 'clear' });
asked.push(ask(cleared2));
const banned = await out('hola b');
const reading = await out('hola c');
speech.report({ id: reading.id, state: 'start' });
bus.emit(EVENTS.CHAT_DELETE, { platform: 'twitch', msgIds: [], userIds: ['9901'] });
asked.push(ask(banned));
const cutOff = { now: state().now, told: told.at(-1) };
const later = await out('hola d');
settings({ words: ['hola'] });
asked.push(ask(later));
settings();
await speech.control({ op: 'pause' });
const duringPause = await out('hola e');
const heldAlert = { read: ask(duringPause), waiting: state().waiting.map((l) => l.text) };
spoken.length = 0;
await speech.control({ op: 'resume' });
heldAlert.spoken = [...spoken];
await done();
heldAlert.now = state().now;
bus.off(EVENTS.ALERT, keepAlert);
collection('alerts').set(alertsBefore);
test('an alert that shows during a pause is read on resuming', () => {
  assert.deepEqual(heldAlert, { read: false, waiting: ['Ana: hola e'], spoken: ['Ana: hola e'], now: null });
});
test('an alert with a blocked word shows and is not read; one read is cut, and stops like the rest', () => {
  assert.equal(mine.length, 2, 'the alerts did not show');
  assert.equal(mine[0].speak, undefined);
  assert.equal(mine[1].text, 'Ana: un mensaje muy largo de verdad');
  assert.equal(mine[1].speak.text, 'Ana: un mensaje'.slice(0, 5) + cutTo('un mensaje muy largo de verdad', 10));
  assert.equal(alertShown.alert, true);
  assert.deepEqual(toldSkip, { op: 'skip', id: mine[1].id, heard: true });
  assert.deepEqual([why.end, why.word, why.alert], ['blocked', 'tonto', true]);
  assert.deepEqual(asked, [true, false, false, false], 'an alert stopped, or whose sender is banned, is read when its turn comes');
  assert.deepEqual(cutOff, { now: null, told: { op: 'skip', id: reading.id } });
});

reset();
engine.store.saveCommand({ id: 'cmd-callar', name: 'Callar', triggers: ['!callar'], enabled: true, permissions: { anyone: true } });
engine.store.saveAction({ id: 'act-callar', name: 'Callar', enabled: true, trigger: { id: 't-callar', category: 'command', type: 'command_trigger', config: { commandId: 'cmd-callar' } }, actions: [{ id: 's-callar', type: 'speech_control', config: { speechOp: 'clear' } }] });
await line('uno');
await line('dos');
chat('!callar', { userId: '1' });
await settle();
const hushed = { now: state().now, waiting: state().waiting.length };
engine.store.deleteAction('act-callar');
engine.store.deleteCommand('cmd-callar');
await line('tres');
await engine.runDockBuiltin('speech_skip');
hushed.dock = state().now;
test('a step and a deck button stop it too', () => assert.deepEqual(hushed, { now: null, waiting: 0, dock: null }));

test('a page OBS shows may only say when it has read; the settings are backed up', () => {
  assert.equal(mayAsk({ role: 'page' }, 'speech', { op: 'report' }), true);
  assert.equal(mayAsk({ role: 'page' }, 'speech', { op: 'clear' }), false);
  assert.equal(mayAsk({ role: 'mod' }, 'speech', { op: 'skip' }), true);
  assert.equal(isLooking('speech', { op: 'report' }), true, 'every line read is on the moderators’ record');
  assert.ok(MANIFEST.some((x) => x.name === 'speech_settings'));
  assert.deepEqual(DOCK_BUILTINS.filter((b) => b.category === 'speech').map((b) => b.op), ['skip', 'clear', 'pause_toggle', 'toggle']);
  const app = read('../../web/App.tsx');
  assert.ok(app.includes("{mode === 'dock' && <SpeechBar ") && app.includes("{view === 'speech' && ("), 'nowhere to stop it from');
});

// ------------------------------------------------------------ the page that reads

const windowBefore = globalThis.window;
const utterBefore = globalThis.SpeechSynthesisUtterance;
const voices = { now: null, spoke: [], silent: false };
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
globalThis.window = {
  speechSynthesis: {
    getVoices: () => [{ name: 'Raul', voiceURI: 'raul', lang: 'es-MX' }], addEventListener() {}, removeEventListener() {},
    speak(u) { voices.now = u; voices.spoke.push(u.text); this.speaking = true; if (!voices.silent) queueMicrotask(() => u.onstart?.()); },
    cancel() { const u = voices.now; voices.now = null; this.speaking = false; queueMicrotask(() => u?.onerror?.({ error: 'canceled' })); },
    speaking: false, pending: false,
  },
};
const player = await import('../../../web/speechPlayer.ts');
const reports = [];
player.onSpeechReport((id, what, error) => reports.push(`${id}:${what}${error ? `:${error}` : ''}`));
const pause = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const endNow = async () => { const u = voices.now; voices.now = null; window.speechSynthesis.speaking = false; u.onend(); await pause(); };
player.speakAloud({ id: 'a', text: 'uno', voiceURI: 'raul' });
player.speakAloud({ id: 'alert', text: 'dos' });
player.speakAloud({ id: 'b', text: 'tres' });
await pause();
const spanish = voices.now.lang;
await endNow();
player.stopReading('b');
player.stopReading('otra');
const still = voices.now?.text;
player.stopReading('alert');
await pause(120);
player.speakAloud({ id: 'c', text: 'cuatro' });
player.speakAloud({ id: 'd', text: 'cinco' });
await pause();
player.stopAllReading();
await pause(120);
const heardAll = [...voices.spoke];
// Paused part way: what is left is spoken on resuming, from the word it was on, and nothing else meanwhile.
player.speakAloud({ id: 'p', text: 'hola que tal' });
player.speakAloud({ id: 'q', text: 'despues' });
await pause();
voices.now.onboundary({ charIndex: 5 });
voices.spoke.length = 0;
player.pauseReading();
await pause(900);
const whilePaused = [...voices.spoke];
player.resumeReading();
await pause(120);
voices.now.onboundary({ charIndex: 4 });
player.pauseReading();
player.resumeReading();
await pause(120);
await endNow();
player.pauseReading();
player.stopReading();
await pause(120);
player.speakAloud({ id: 'r', text: 'luego' });
await pause();
player.stopReading();
await pause(120);
const pausedSpoke = [...voices.spoke];
player.speakAloud({ id: 's', text: 'perdido' });
await pause();
player.forgetHeldReading();
await pause(120);
const pausedReports = reports.splice(reports.findIndex((r) => r.startsWith('p:'))).filter((r) => !r.endsWith(':queued'));
// A browser that never says it finished.
voices.silent = true;
player.speakAloud({ id: 'e', text: 'seis' });
await pause();
window.speechSynthesis.speaking = false;
await pause(1600);
globalThis.window = windowBefore;
globalThis.SpeechSynthesisUtterance = utterBefore;
if (windowBefore === undefined) delete globalThis.window;
if (utterBefore === undefined) delete globalThis.SpeechSynthesisUtterance;
test('the page reads one at a time, stops the one named or all, and tells the server', () => {
  assert.equal(spanish, 'es-MX');
  assert.equal(still, 'dos', 'stopping one that waited stopped the one being read');
  assert.deepEqual(heardAll, ['uno', 'dos', 'cuatro']);
  assert.deepEqual(reports.filter((r) => !r.endsWith(':queued')), ['a:start', 'a:end', 'alert:start', 'alert:end', 'c:start', 'c:end', 'e:end']);
  assert.equal(reports.filter((r) => r.endsWith(':queued')).length, 6);
});

test('the page holds its place while paused and goes on from the word it was on', () => {
  assert.deepEqual(whilePaused, [], 'it spoke while paused');
  assert.deepEqual(pausedSpoke, ['que tal', 'tal', 'despues']);
  assert.deepEqual(pausedReports, ['p:start', 'p:start', 'p:start', 'p:end', 'q:start', 'q:end', 'r:end']);
});

speech.resetSpeechForTests();
speech.connectSpeech(() => {});
settings();
delete doubles.speechPage;
