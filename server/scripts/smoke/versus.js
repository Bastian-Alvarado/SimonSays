/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the versus (engine/versus.js) — the points and who wins, undo,
 * new matches and swaps, how a side is named, chat, the action step, its
 * moments, dock buttons, pictures, and the layer.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, engine, fs, settle, test } from './harness.js';

const versus = await import('../../engine/versus.js');
const bracket = await import('../../engine/bracket.js');
const quotes = await import('../../engine/quotes.js');
const leveling = await import('../../leveling/index.js');
const board = await import('../../engine/community-board.js');
const { bus, EVENTS } = await import('../../core/bus.js');
const { runSteps } = await import('../../engine/steps.js');
const { giveValues } = await import('../../engine/run-values.js');
const { mayAsk } = await import('../../api/ws.js');
const { MANIFEST } = await import('../../engine/backup.js');
const { MOMENTS } = await import('../../engine/moments.js');
const { LAYER_TYPES, normaliseLayout } = await import('../../engine/layouts.js');
const { C2S } = await import('../../../shared/protocol.js');
const { fillTemplate } = await import('../../../shared/overlay-vars.js');
const { buttonLit, buttonNumber } = await import('../../../shared/dock-live.js');
const { asksTwice } = await import('../../../shared/dock-confirm.js');
const { DOCK_BUILTINS } = await import('../../../shared/dock-builtins.js');
const shared = await import('../../../shared/versus.js');
const { collection } = await import('../../core/store.js');
const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8');

versus.initVersus();
versus._test.forget();
const go = (op, payload) => versus.control(op, payload);
const code = (fn) => { try { fn(); return ''; } catch (err) { return err.code; } };
const at = () => { const m = versus.getMatch(); return `${m.sides.map((s) => s.name).join('/')} ${m.score.join('-')} ${m.winner}`; };

const heard = [];
const onTrigger = (e) => { if (e.type.startsWith('versus_')) heard.push(e); };
bus.on(EVENTS.TRIGGER, onTrigger);

test('two names out of one line, however they are parted, and nothing out of one or three', () => {
  for (const line of ['Ana vs Beto', 'Ana VS. Beto', ' Ana  contra Beto ', 'Ana, Beto', 'Ana/Beto', 'Ana Beto']) assert.deepEqual(shared.twoNames(line), ['Ana', 'Beto'], line);
  assert.deepEqual(shared.twoNames('Los Pinos vs @beto'), ['Los Pinos', '@beto']);
  for (const line of ['', 'Ana', 'Ana vs', 'vs Beto', 'Ana Beto Carla', '@ vs Beto']) assert.equal(shared.twoNames(line), null, line);
});

test('a side is its number, its place, its name, or how the name begins when only one does', () => {
  const sides = [{ name: 'Ana María' }, { name: 'Ánibal' }];
  const said = (typed, who = sides) => shared.sideOf(typed, who);
  assert.deepEqual(['1', '2', 'izquierda', 'RIGHT', 'ana maria', '@Anibal', 'ana', 'ani'].map((x) => said(x)), [0, 1, 0, 1, 0, 1, 0, 1]);
  assert.deepEqual(['', 'an', 'zoe', '3'].map((x) => said(x)), [-1, -1, -1, -1]);
  assert.equal(said('ana', [{ name: 'Ana' }, { name: 'ana' }]), -1, 'two of the same name are neither');
  assert.equal(said('1', [{ name: '' }, { name: '' }]), 0);
  assert.equal(said('2', [{ name: '2' }, { name: 'Beto' }]), 0, 'somebody called 2 is meant before the place');
});

// ------------------------------------------------------------ a match

const first = versus.step({ op: 'players', text: 'Ana vs Beto' });
go('one_add'); go('two_add'); go('one_add');
const wonAt = at();
const after = code(() => go('two_add'));
await settle();
const told = heard.splice(0);
go('undo');
const undone = at();
go('add', { side: 2 });
const other = at();
test('points decide a best of three; one after that is refused, and undo opens it again', () => {
  assert.equal(first.shown, true, 'a match begun goes on the overlays');
  assert.equal(wonAt, 'Ana/Beto 2-1 0');
  assert.equal(after, 'versus_over');
  assert.equal(undone, 'Ana/Beto 1-1 -1');
  assert.equal(other, 'Ana/Beto 1-2 1');
});
test('each point and the win are moments an action can answer, with who and how much', () => {
  assert.deepEqual(told.map((e) => e.type), ['versus_point', 'versus_point', 'versus_point', 'versus_won']);
  const win = told.at(-1);
  assert.deepEqual([win.user, win.data.loser, win.data.score, win.data.line], ['Ana', 'Beto', '2-1', 'Ana 2 – 1 Beto']);
  assert.equal(told[1].user, 'Beto');
  for (const type of ['versus_point', 'versus_won']) {
    assert.ok(MOMENTS.includes(type));
    for (const f of ['../../web/types.ts', '../../web/components/VariablePicker.tsx', '../../web/components/views/ActionsView.tsx']) assert.ok(read(f).includes(type), `${type} is not in ${f}`);
  }
});

await settle(); heard.length = 0;
go('subtract', { side: 2 });
const back = at();
await settle();
const quiet = heard.length;
go('swap');
const swapped = versus.getMatch();
go('change', { sides: [{ colour: '#00ff00' }, {}] });
go('swap');
const colours = versus.getMatch().sides.map((s) => s.colour);
go('rematch');
const again = at();
go('undo');
const rematchUndone = at();
go('new');
const cleared = versus.getMatch();
go('undo');
const newUndone = at();
test('a point taken back says nothing to the actions; sides swap with their points and leave the colours', () => {
  assert.equal(back, 'Ana/Beto 1-1 -1');
  assert.equal(quiet, 0);
  assert.deepEqual(swapped.sides.map((s) => s.name), ['Beto', 'Ana']);
  assert.deepEqual(colours, ['#00ff00', '']);
  assert.equal(again, 'Ana/Beto 0-0 -1');
  assert.equal(rematchUndone, 'Ana/Beto 1-1 -1');
});
test('a new match has nobody in it and keeps the colours, and can be taken back until somebody is named', () => {
  assert.deepEqual(cleared.sides.map((s) => s.name), ['', '']);
  assert.equal(cleared.sides[0].colour, '#00ff00');
  assert.equal(newUndone, 'Ana/Beto 1-1 -1');
  go('new'); go('change', { sides: [{ name: 'Carla' }, {}] });
  while (versus.snapshot().versus.canUndo) go('undo');
  assert.equal(versus.getMatch().sides[0].name, 'Carla', 'an undo took the name just written');
  assert.equal(code(() => go('undo')), 'versus_no_undo');
});

test('the points are cut to what wins, both sides cannot have won, and best of can change midway', () => {
  versus.step({ op: 'players', text: 'Ana vs Beto' });
  go('set', { side: 1, value: 9 });
  assert.equal(at(), 'Ana/Beto 2-0 0');
  go('set', { side: 2, value: 9 });
  assert.equal(at(), 'Ana/Beto 2-1 0');
  go('change', { bestOf: 5 });
  assert.equal(at(), 'Ana/Beto 2-1 -1', 'longer, it is not over');
  go('add', { side: 2 });
  assert.equal(code(() => go('change', { bestOf: 3 })), 'versus_too_short');
  assert.equal(code(() => go('change', { bestOf: 4 })), 'versus_best_of');
  go('change', { bestOf: 0 });
  go('set', { side: 2, value: 40 });
  assert.equal(at(), 'Ana/Beto 2-40 -1', 'no end means no end');
  go('win', { side: 1 });
  assert.equal(at(), 'Ana/Beto 2-40 0', 'whoever is said to have won, won');
  assert.equal(code(() => go('win', { side: 2 })), 'versus_over');
  assert.equal(code(() => go('add', { side: 3 })), 'versus_no_side');
  go('undo');
  go('set', { side: 1, value: 0 });
  assert.equal(code(() => go('one_subtract')), 'versus_none');
  assert.equal(code(() => go('explode')), 'unknown_request');
});

versus._test.forget();
versus.step({ op: 'players', text: 'Ana vs Beto' }); go('change', { bestOf: 5 }); go('one_add'); go('one_add');
go('change', { bestOf: 1 }); const cut = at(); go('undo'); const uncut = `${at()} ${versus.getMatch().bestOf}`;
go('new'); go('change', { sides: [{ name: 'Carla' }, {}] });
const others = code(() => go('undo'));
versus.step({ op: 'players', text: 'Ana vs Beto' }); go('one_add'); go('swap'); go('change', { sides: [{ name: 'Beto!' }, {}] });
const afterSwap = code(() => go('undo'));
go('one_add'); const { times } = versus.snapshot().versus.scored; go('undo'); go('swap');
const celebrated = versus.snapshot().versus.scored.times - times;
go('one_add');
collection('versus').update((v) => ({ ...v, match: { ...v.match, score: [0, 1], sides: [{ name: 'Zoe' }, { name: 'Leo' }] } }));
const putBack = [versus.snapshot().versus.canUndo, code(() => go('undo')), at()];
go('new'); go('change', { bestOf: 3 }); versus._test.forget();
test('an undo gives back the points a shorter match cut off, and never gives anybody points that were somebody else\'s', () => {
  assert.equal(cut, 'Ana/Beto 1-0 0');
  assert.equal(uncut, 'Ana/Beto 2-0 -1 5');
  assert.equal(others, 'versus_no_undo');
  assert.equal(afterSwap, 'versus_no_undo');
  assert.deepEqual(putBack, [false, 'versus_no_undo', 'Zoe/Leo 0-1 -1'], 'a backup put back is not undone into');
  assert.equal(celebrated, 0, 'an undo or a swap is celebrated as a point');
});

test('what is stored is whole however it was, and only a picture of this install or over https is one', () => {
  assert.deepEqual(shared.cleanMatch(null), { ...shared.EMPTY_MATCH, sides: [shared.cleanSide(), shared.cleanSide()] });
  const m = shared.cleanMatch({ score: ['7', -3], bestOf: 5, winner: 1, sides: [{ name: '  Ana   Luz ', colour: 'red', picture: 'javascript:alert(1)' }, { picture: '/media/a.png', face: 'http://x.y/a.png' }] });
  assert.equal(m.winner, 0, 'the points say who won');
  assert.equal(m.sides[0].name, 'Ana Luz');
  assert.deepEqual([m.sides[0].colour, m.sides[0].picture, m.sides[1].picture, m.sides[1].face], ['', '', '/media/a.png', '']);
  assert.equal(shared.cleanSide({ picture: 'https://x.y/a.png" onerror="x' }).picture, '');
});

// ------------------------------------------------------------ chat

const lines = [];
const wasSay = quotes.say.twitch;
quotes.say.twitch = async (chat, line) => { lines.push(line); };
const writes = async (msg, extra = {}) => { lines.length = 0; await versus._test.onChat({ platform: 'twitch', userId: '1', user: 'Mod', isMod: true, msg, ...extra }); return lines[0]; };
const V = {};
go('change', { bestOf: 3 });
V.start = await writes('!vs Luna vs Mateo'); V.startAt = at();
V.point = await writes('!vs luna'); V.placed = await writes('!vs 2'); V.set = await writes('!vs luna 2'); V.setAt = at();
V.over = await writes('!vs mateo');
V.less = await writes('!vs -luna'); V.lessAt = at();
V.unknown = await writes('!vs luna punto'); V.unknownAt = at();
V.round = await writes('!vs ronda Gran Final'); V.best = await writes('!vs mejor de 5'); V.even = await writes('!vs mejor de 4');
V.plus = await writes('!vs mateo +2'); V.plusAt = at();
V.undo = await writes('!vs deshacer');
V.viewer = await writes('!vs luna', { isMod: false, userId: '2' }); V.viewerAt = at();
V.viewerSoon = await writes('!vs', { isMod: false, userId: '3' });
V.listed = board.commandList().find((c) => c.says === 'versus')?.words;
V.hidden = await writes('!vs ocultar'); versus._test.forget();
V.viewerHidden = await writes('!vs', { isMod: false, userId: '4' });
V.listedHidden = board.commandList().some((c) => c.says === 'versus');
V.bot = await writes('!vs luna', { isBot: true });
V.longer = await writes('!vsx luna');
go('settings', { settings: { word: '!Pelea ahora', enabled: true } });
V.word = versus.getSettings().word; V.oldWord = await writes('!vs luna'); V.newWord = await writes('!pelea luna');
go('settings', { settings: { enabled: false } });
V.off = await writes('!pelea luna');
go('settings', { settings: { enabled: true, word: '!vs' } });
versus.step({ op: 'players', text: 'Team 2 vs Alpha' });
const W = {};
for (const typed of ['team 2', 'team 2', 'undo please', '2/1', 'alpha, bien hecho', 'carla pedro', 'team 2 1', '-team 2', '3 vs 1']) { await writes(`!vs ${typed}`); W[typed + (W[typed] ? '+' : '')] = at(); }
await writes('!vs Ronda vs Amanda'); W.ronda = at();
await writes('!vs carla pedro'); W.fresh = at();
quotes.say.twitch = wasSay;
test('what a moderator dashes off is never another match while one is played, and a number may be part of a name', () => {
  assert.deepEqual(W, {
    'team 2': 'Team 2/Alpha 1-0 -1', 'team 2+': 'Team 2/Alpha 2-0 -1', 'undo please': 'Team 2/Alpha 1-0 -1', '2/1': 'Team 2/Alpha 1-0 -1',
    'alpha, bien hecho': 'Team 2/Alpha 1-0 -1', 'carla pedro': 'Team 2/Alpha 1-0 -1', 'team 2 1': 'Team 2/Alpha 1-0 -1', '-team 2': 'Team 2/Alpha 0-0 -1',
    '3 vs 1': 'Team 2/Alpha 0-0 -1', ronda: 'Ronda/Amanda 0-0 -1', fresh: 'carla/pedro 0-0 -1',
  });
});
test('a moderator runs the match from chat, and is told how it stands or why not', () => {
  assert.equal(V.startAt, 'Luna/Mateo 0-0 -1');
  assert.match(V.start, /Luna 0 – 0 Mateo/);
  assert.match(V.point, /Luna 1 – 0 Mateo/);
  assert.match(V.placed, /Luna 1 – 1 Mateo/);
  assert.equal(V.setAt, 'Luna/Mateo 2-1 0');
  assert.match(V.set, /Gana Luna/);
  assert.match(V.over, /ya terminó/);
  assert.equal(V.lessAt, 'Luna/Mateo 1-1 -1');
  assert.match(V.unknown, /no sé de qué lado/);
  assert.equal(V.unknownAt, V.lessAt, 'a point badly written began another match');
  assert.match(V.best, /^Gran Final: .*al mejor de 5/);
  assert.match(V.even, /impar/);
  assert.equal(V.plusAt, 'Luna/Mateo 1-3 1');
  assert.match(V.undo, /1 – 1/);
});
test('anybody else is told the score, once in a while, and only while it is on stream', () => {
  assert.match(V.viewer, /Luna 1 – 1 Mateo/);
  assert.equal(V.viewerAt, 'Luna/Mateo 1-1 -1', 'a viewer scored');
  assert.equal(V.viewerSoon, undefined);
  assert.equal(V.viewerHidden, undefined);
  assert.deepEqual(V.listed, ['!vs']);
  assert.equal(V.listedHidden, false);
  assert.equal(V.bot, undefined); assert.equal(V.longer, undefined);
  assert.equal(V.word, '!pelea'); assert.equal(V.oldWord, undefined); assert.match(V.newWord, /Luna/); assert.equal(V.off, undefined);
});

// ------------------------------------------------------------ an action

const chatted = [];
const services = { versus: { step: versus.step, whyNot: versus.WHY_NOT }, twitch: { say: (m) => { chatted.push(m); } } };
const act = async (config, ctx = {}) => { const c = { user: { name: 'Eva' }, platform: 'twitch', ...ctx }; await runSteps([{ type: 'versus', config }], c, services).catch(() => {}); return c; };
await act({ versusOp: 'players', versusText: '{input}' }, { input: 'Eva vs Iván' });
await act({ versusOp: 'add', versusWho: '{input}' }, { input: 'iv' });
await act({ versusOp: 'set', versusWho: '1', versusText: '1' });
const acted = at();
const refused = await act({ versusOp: 'add', versusWho: '{input}' }, { input: 'nadie', command: '!punto' });
await act({ versusOp: 'best_of', versusText: '' });
const bestKept = versus.getMatch().bestOf;
const ctx = giveValues({ user: {}, platform: 'system' });
test('the step does what the screen does, says why not in chat, and leaves the score for a message', () => {
  assert.equal(acted, 'Eva/Iván 1-1 -1');
  assert.match(refused.versusSaid, /no sé de qué lado/);
  assert.equal(bestKept, 5, 'nothing typed is not "no end"');
  assert.deepEqual([ctx.versus.line, ctx.versus.leader, ctx.versus.winner, ctx.versus.scoreTwo], ['Eva 1 – 1 Iván', '', '', 1]);
  const view = read('../../web/components/views/ActionsView.tsx');
  const ops = view.match(/\{\[('add', 'subtract'[^\]]*)\]\.map/)[1].match(/'([a-z_]+)'/g).map((x) => x.slice(1, -1));
  assert.ok(ops.length > 10);
  const words = read('../../web/constants.ts');
  for (const op of ops) {
    assert.equal(words.split(`    versusStep_${op}: '`).length - 1, 2, `versusStep_${op}`);
    // The tournament's own go to it (engine/bracket.js).
    assert.notEqual(code(() => (op.startsWith('bracket_') ? bracket.control(op.slice(8)) : versus.step({ op, who: '1', text: op === 'players' ? 'A vs B' : '3' }))), 'unknown_request', op);
  }
});

// ------------------------------------------------------------ the dock, pictures, the layer

versus.step({ op: 'players', text: 'Ana vs Beto' });
await engine.runDockBuiltin('versus_two_add');
const pressed = at();
await engine.runDockBuiltin('versus_undo');
let noUndo = '';
versus._test.forget();
try { await engine.runDockBuiltin('versus_undo'); } catch (err) { noUndo = err.code; }
await engine.runDockBuiltin('versus_toggle');
const offNow = versus.getMatch().shown;
test('the dock scores, undoes and shows it, with each side\'s points on its buttons', () => {
  assert.equal(pressed, 'Ana/Beto 0-1 -1');
  assert.equal(noUndo, 'versus_no_undo');
  assert.equal(offNow, false);
  const live = { versus: { shown: true, score: [4, 2] } };
  assert.deepEqual(buttonNumber({ builtin: 'versus_one_add' }, live), { count: 4 });
  assert.deepEqual(buttonNumber({ builtin: 'versus_two_subtract' }, live), { count: 2 });
  assert.equal(buttonNumber({ builtin: 'versus_undo' }, live), null);
  assert.equal(buttonNumber({ builtin: 'versus_one_add' }, {}), null);
  assert.equal(buttonLit({ builtin: 'versus_toggle' }, [], live), true);
  for (const b of DOCK_BUILTINS.filter((x) => x.category === 'versus')) assert.equal(asksTwice({ builtin: b.id }), false, `${b.id} can be undone, and asks anyway`);
});

const eva = leveling.personFor('tiktok', 'vs-eva', 'EvaVersus', 'https://faces.example/eva.webp');
const found = await versus._test.pictureFor('evaversus');
const stranger = await versus._test.pictureFor('nobody here by this');
versus.step({ op: 'players', text: 'EvaVersus vs Beto' });
await settle(); await settle();
const faced = versus.getMatch().sides[0].face;
go('change', { sides: [{ name: 'Otra' }, {}] });
const faceless = versus.getMatch().sides[0].face;
test('somebody known from chat brings their picture; a stranger by a name does not, and it goes with the person', () => {
  assert.ok(eva);
  assert.equal(found, 'https://faces.example/eva.webp');
  assert.equal(stranger, '');
  assert.equal(faced, 'https://faces.example/eva.webp');
  assert.equal(faceless, '');
});

test('the layer is one of the kinds, checked, dressed by every theme, and in the text layers', () => {
  assert.ok(LAYER_TYPES.includes('versus'));
  const [layer] = normaliseLayout({ id: 'v', name: 'v', layers: [{ type: 'versus', config: { shape: 'ring', points: 'dots', mirror: true, junk: 1 } }] }).layers;
  assert.deepEqual(layer.config, { shape: 'bar', showPictures: true, showNote: true, showRound: true, points: 'dots', mirror: true });
  assert.ok(read('../../web/components/CanvasStage.tsx').includes("case 'versus':"));
  for (const f of ['CanvasStage.tsx', 'views/LayoutsView.tsx']) assert.match(read(`../../web/components/${f}`), /counters: \(system\??\.data as any\)\??\.counters,\s+versus:/, `the text layers in ${f} are not given the match`);
  // Whichever themes this edition comes with.
  const themes = fs.readdirSync(new URL('../../shared/looks/', SCRIPT_URL)).filter((f) => read(`../../shared/looks/${f}`).includes("layerType: 'quote'"));
  assert.ok(themes.length);
  for (const f of themes) assert.ok(read(`../../shared/looks/${f}`).includes("layerType: 'versus'"), `${f} has no look for it`);
  const state = { versus: { sides: [{ name: 'Ana' }, { name: 'Beto' }], score: [2, 1], winner: 0, round: '' } };
  assert.equal(fillTemplate('{versusOne} {versusScoreOne}-{versusScoreTwo} {versusTwo} {versusWinner} {versusRound}', state), 'Ana 2-1 Beto Ana —');
});

test('a moderator may run it, an overlay page only draws it, and a backup has it', () => {
  assert.ok(mayAsk({ role: 'mod' }, C2S.VERSUS, { op: 'add' }));
  assert.equal(mayAsk({ role: 'page' }, C2S.VERSUS, { op: 'add' }), false);
  assert.ok(MANIFEST.some((m) => m.name === 'versus'));
});

// ------------------------------------------------------------ the winner screen

const up = () => Boolean(versus.snapshot().versus.winnerUp);
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const sent = [];
const onConfig = (e) => { if (e.key === 'versus') sent.push(Boolean(e.value.winnerUp)); };
bus.on(EVENTS.CONFIG, onConfig);
versus._test.forget();
go('settings', { settings: { winnerOn: true, winnerSeconds: 5 } });
versus.step({ op: 'players', text: 'Ana vs Beto' });
go('change', { bestOf: 1 });
const early = code(() => go('winner_show'));
go('one_add');
const atOnce = up();
await pause(1000);
const itself = up();
const wasSent = sent.at(-1);
go('swap');
const stillUp = up();
go('undo'); go('undo');
const afterUndo = up();
go('one_add'); go('undo');
await pause(1000);
const takenBack = up();
go('one_add');
await pause(1000);
go('hide');
const hidden = up();
go('undo'); go('one_add');
await pause(1000);
const inPrivate = up();
go('winner_toggle');
const byHand = up();
go('winner_toggle');
const toggledOff = up();
go('show');
go('settings', { settings: { winnerOn: false } });
go('undo'); go('one_add');
await pause(1000);
const switchedOff = up();
versus.read('ganador');
const fromChat = up();
go('rematch');
const afterRematch = up();
versus.step({ op: 'win', who: 'ana' });
await engine.runDockBuiltin('versus_winner');
const fromDock = up();
versus.step({ op: 'winner_hide' });
const stepOff = up();
bus.off(EVENTS.CONFIG, onConfig);
test('the winner screen comes up by itself after a win on the overlays, and goes with an undo', () => {
  assert.equal(early, 'versus_nobody_won');
  assert.ok(versus.WHY_NOT.versus_nobody_won);
  assert.equal(atOnce, false, 'the last point is seen first');
  assert.equal(itself, true);
  assert.equal(wasSent, true, 'the overlays are told');
  assert.equal(stillUp, true, 'changing places is no reason to take it down');
  assert.equal(afterUndo, false);
  assert.equal(takenBack, false, 'a point taken back before it came up leaves nothing to show');
  assert.equal(hidden, false);
  assert.equal(inPrivate, false, 'a match off the overlays is won in private');
});
test('it is put up and taken down by hand, from the dock, chat and actions, and stays off by itself when switched off', () => {
  assert.deepEqual([byHand, toggledOff, switchedOff, fromChat, afterRematch, fromDock, stepOff], [true, false, false, true, false, true, false]);
  assert.equal(buttonLit({ builtin: 'versus_winner' }, [], { versus: { winnerUp: { at: 1 } } }), true);
  assert.equal(buttonLit({ builtin: 'versus_winner' }, [], { versus: { winnerUp: null } }), false);
});
test('how long it stays is one of the times there are, and an older file gets the usual one', () => {
  assert.deepEqual(shared.cleanVersusSettings({ winnerSeconds: 7 }), shared.DEFAULT_VERSUS_SETTINGS);
  assert.equal(shared.cleanVersusSettings({ winnerSeconds: 0 }).winnerSeconds, 0, 'until it is taken down');
  assert.deepEqual(shared.cleanVersusSettings({ enabled: false, word: '!duelo' }), { ...shared.DEFAULT_VERSUS_SETTINGS, enabled: false, word: '!duelo' });
});
test('it says the points with the winner\'s first, and none when nobody counted them', () => {
  const m = shared.cleanMatch({ sides: [{ name: 'Ana' }, { name: 'Beto' }], score: [1, 2], bestOf: 3, round: 'Final' });
  const { side, name, loser, score, round } = shared.winnerOf(m);
  assert.deepEqual({ side, name, loser, score, round }, { side: 1, name: 'Beto', loser: 'Ana', score: '2 – 1', round: 'Final' });
  assert.equal(shared.winnerOf({ ...m, bestOf: 0, score: [0, 0], winner: 0 }).score, '');
  assert.equal(shared.winnerOf({ ...m, winner: -1 }), null);
});
test('the winner screen is a layer, checked, with a look wherever the scoreboard has one, in both languages', () => {
  assert.ok(LAYER_TYPES.includes('winner'));
  const [layer] = normaliseLayout({ id: 'w', name: 'w', layers: [{ type: 'winner', config: { shape: 'ring', ground: 'clear', title: 'x'.repeat(200), confetti: false, junk: 1 } }] }).layers;
  assert.deepEqual(layer.config, { shape: 'full', title: 'x'.repeat(80), showPicture: true, showNote: true, showScore: true, showRound: true, confetti: false, ground: 'clear' });
  assert.deepEqual([layer.width, layer.height], [1920, 1080]);
  const spanish = read('../../shared/looks-es.js');
  const themes = fs.readdirSync(new URL('../../shared/looks/', SCRIPT_URL)).map((f) => read(`../../shared/looks/${f}`)).filter((s) => s.includes("layerType: 'versus'"));
  assert.ok(themes.length);
  for (const s of themes) {
    const id = /id: '([a-z-]+-winner)'/.exec(s)?.[1];
    assert.ok(id && s.includes("layerType: 'winner'"));
    assert.ok(spanish.includes(`'${id}': {`), `${id} has no Spanish name`);
  }
});

bus.off(EVENTS.TRIGGER, onTrigger);
go('settings', { settings: { winnerOn: true, winnerSeconds: 10 } });
go('new'); go('hide'); go('change', { bestOf: 3, sides: [{ colour: '' }, { colour: '' }] });
versus._test.forget();
