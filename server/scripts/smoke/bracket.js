/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the tournament (engine/bracket.js) — the draw for 3 to 8,
 * matches played on the versus and copied back, undo and swaps, results said
 * by hand, names, chat, the action step, its moment, dock buttons, the layer.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After versus.js.
 */

import { SCRIPT_URL, assert, engine, fs, settle, test } from './harness.js';

const bracket = await import('../../engine/bracket.js');
const versus = await import('../../engine/versus.js');
const quotes = await import('../../engine/quotes.js');
const { bus, EVENTS } = await import('../../core/bus.js');
const { runSteps } = await import('../../engine/steps.js');
const { giveValues } = await import('../../engine/run-values.js');
const { mayAsk } = await import('../../api/ws.js');
const { MANIFEST } = await import('../../engine/backup.js');
const { MOMENTS } = await import('../../engine/moments.js');
const { LAYER_TYPES, normaliseLayout } = await import('../../engine/layouts.js');
const { C2S } = await import('../../../shared/protocol.js');
const { fillTemplate } = await import('../../../shared/overlay-vars.js');
const { buttonLit } = await import('../../../shared/dock-live.js');
const { DOCK_BUILTINS } = await import('../../../shared/dock-builtins.js');
const shared = await import('../../../shared/bracket.js');
const { winnerOf } = await import('../../../shared/versus.js');
const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8');

versus.initVersus();
bracket.initBracket();
versus._test.forget();
const go = (op, payload) => bracket.control(op, payload);
const vs = (op, payload) => versus.control(op, payload);
const code = (fn) => { try { fn(); return ''; } catch (err) { return err.code; } };
const board = () => { const m = versus.getMatch(); return `${m.sides.map((s) => s.name).join('/')} ${m.score.join('-')} ${m.winner}`; };
/** Every match as "key: who/who score winner". */
const tree = () => { const b = bracket.getBracket(); return shared.allMatches(b).map((m) => `${m.key}: ${m.who.map((p) => (p === null ? '?' : b.people[p].name)).join('/')} ${m.score.join('-')} ${m.winner}`); };
const winner = () => { const b = bracket.getBracket(); return b.people[shared.championOf(b)]?.name || ''; };

const heard = [];
const onTrigger = (e) => { if (e.type === 'bracket_won') heard.push(e); };
bus.on(EVENTS.TRIGGER, onTrigger);

test('the draw: everybody is in it once, nobody waits twice, and it ends in one final', () => {
  for (let n = shared.MIN_PEOPLE; n <= shared.MAX_PEOPLE; n += 1) {
    const first = shared.firstRound(n);
    assert.deepEqual(first.flat().filter((p) => p !== null), Array.from({ length: n }, (_, i) => i), `${n} people, in the order written`);
    // Play it all, the first of each always winning: one fewer match than people.
    const b = shared.cleanBracket({ id: 'x', people: Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}` })) });
    let played = 0;
    for (let m = shared.nextMatch(b); m; m = shared.nextMatch(b)) { b.results[m.key] = { who: m.who, score: [2, 0], winner: 0 }; played += 1; assert.ok(played < 9); }
    assert.equal(played, n - 1, `${n} people`);
    assert.equal(shared.championOf(b), 0);
    assert.equal(shared.roundsOf(b).at(-1).length, 1);
  }
  assert.deepEqual(shared.firstRound(6), [[0, 1], [2, null], [3, null], [4, 5]], 'the two who wait are apart');
});

test('a tournament stored badly is none, and one half right is put right', () => {
  for (const bad of [null, {}, { id: 'a', people: [{ name: 'Ana' }, { name: 'Beto' }] }, { id: 'a', people: [{ name: 'Ana' }, { name: '' }, { name: 'Carla' }] }]) assert.equal(shared.cleanBracket(bad), null);
  const b = shared.cleanBracket({ id: 'a', people: ['Ana', 'Beto', 'Carla'].map((name) => ({ name })), bestOf: 4, results: { '9-9': { who: [0, 1] }, '0-0': { who: [0, 1], score: ['x', 2], winner: 7 }, '0-1': 'no' } });
  assert.equal(b.bestOf, 3);
  assert.deepEqual(b.results, { '0-0': { who: [0, 1], score: [0, 2], winner: -1 } });
});

// ------------------------------------------------------------ starting one

const none = ['next', 'show', 'toggle', 'clear'].map((op) => code(() => go(op)));
const refused = [
  code(() => go('start', { people: ['Ana', 'Beto'] })),
  code(() => go('start', { people: 'A,B,C,D,E,F,G,H,I' })),
  code(() => go('start', { people: ['Ana', 'Beto', '@ana'] })),
  code(() => go('start', { people: ['Ana', 'Beto', 'Carla'], bestOf: 4 })),
];
go('start', { name: '  Copa   Simon ', people: 'Ana\nBeto, Carla\n\n Dani ', bestOf: 3, finalBestOf: 5, roundNames: ['Quarterfinal', 'Semi', 'Grand final'] });
const begun = tree();
const beganAs = bracket.getBracket();
test('three to eight different names begin one, and anything else says why not', () => {
  assert.deepEqual(none, Array(4).fill('bracket_none'));
  assert.deepEqual(refused, ['bracket_few', 'bracket_many', 'bracket_same_name', 'versus_best_of']);
  assert.deepEqual(begun, ['0-0: Ana/Beto 0-0 -1', '0-1: Carla/Dani 0-0 -1', '1-0: ?/? 0-0 -1']);
  assert.deepEqual([beganAs.name, beganAs.shown, beganAs.bestOf, beganAs.finalBestOf], ['Copa Simon', true, 3, 5]);
});

// ------------------------------------------------------------ playing it on the versus

go('next');
const put = { board: board(), ...versus.getMatch() };
const visiblePlaying = shared.bracketVisible(bracket.getBracket(), versus.snapshot().versus);
vs('one_add');
const midway = tree()[0];
const twice = code(() => go('next'));
vs('one_add');
const after = { tree: tree(), settling: versus.snapshot().versus.settling, visible: shared.bracketVisible(bracket.getBracket(), versus.snapshot().versus) };
vs('winner_hide');
const visibleAfter = shared.bracketVisible(bracket.getBracket(), versus.snapshot().versus);
vs('undo');
const undone = tree();
vs('one_add');
test('the next match goes on the scoreboard, and what happens there is copied back, an undo too', () => {
  assert.equal(put.board, 'Ana/Beto 0-0 -1');
  assert.deepEqual([put.round, put.bestOf, put.shown], ['Semi', 3, true]);
  assert.equal(midway, '0-0: Ana/Beto 1-0 -1');
  assert.equal(twice, 'bracket_playing', 'pressed by mistake, a match being played stays');
  assert.deepEqual(after.tree, ['0-0: Ana/Beto 2-0 0', '0-1: Carla/Dani 0-0 -1', '1-0: Ana/? 0-0 -1']);
  assert.deepEqual(undone, ['0-0: Ana/Beto 1-0 -1', '0-1: Carla/Dani 0-0 -1', '1-0: ?/? 0-0 -1']);
});
test('the drawing steps aside for the match and its winner screen, and comes back', () => {
  assert.deepEqual([visiblePlaying, after.settling, after.visible, visibleAfter], [false, true, false, true]);
  const b = { ...beganAs, aside: false };
  const m = { shown: true, winner: -1, from: { id: b.id } };
  assert.equal(shared.bracketVisible(b, m), true, 'unless told to stay');
  assert.equal(shared.bracketVisible(beganAs, { ...m, from: { id: 'other' } }), true, 'nor for a match that is not of it');
  assert.equal(shared.bracketVisible({ ...beganAs, shown: false }, null), false);
});

go('next');
vs('swap');
vs('add', { side: 1 }); vs('add', { side: 1 });
const swapped = { board: board(), tree: tree() };
go('next');
const finalBoard = { board: board(), bestOf: versus.getMatch().bestOf, round: versus.getMatch().round };
vs('one_add'); vs('one_add');
const beforeCrown = heard.length;
vs('one_add');
await settle();
const crowned = { heard: heard.splice(0), name: winner(), over: code(() => go('next')), champion: winnerOf(versus.getMatch()).champion };
test('sides swapped on the scoreboard keep each their own points in the tournament', () => {
  assert.equal(swapped.board, 'Dani/Carla 2-0 0');
  assert.deepEqual(swapped.tree.slice(1), ['0-1: Carla/Dani 0-2 1', '1-0: Ana/Dani 0-0 -1']);
});
test('the final has its own best of, and winning it is told to the actions once', () => {
  assert.deepEqual(finalBoard, { board: 'Ana/Dani 0-0 -1', bestOf: 5, round: 'Grand final' });
  assert.equal(beforeCrown, 0);
  assert.equal(crowned.heard.length, 1);
  assert.equal(crowned.heard[0].user, 'Ana');
  assert.deepEqual([crowned.heard[0].data.second, crowned.heard[0].data.name, crowned.heard[0].data.people], ['Dani', 'Copa Simon', 4]);
  assert.deepEqual([crowned.name, crowned.over, crowned.champion], ['Ana', 'bracket_over', true]);
  assert.ok(MOMENTS.includes('bracket_won'));
});

// ------------------------------------------------------------ by hand, and changed afterwards

go('result', { match: '0-0', winner: 2 });
const changed = tree();
go('result', { match: '0-0', winner: 1 });
const putBack = tree();
go('result', { match: '1-0', winner: 0 });
const reopened = { tree: tree()[2], from: versus.getMatch().from };
vs('undo');
const loose = tree()[2];
const early = code(() => { go('result', { match: '0-0', winner: 0 }); go('play', { match: '1-0' }); });
const nobody = code(() => go('result', { match: '1-0', winner: 1 }));
test('another winner in an early match empties what came of it, and the same one again brings it back', () => {
  assert.deepEqual(changed, ['0-0: Ana/Beto 0-0 1', '0-1: Carla/Dani 0-2 1', '1-0: Beto/Dani 0-0 -1']);
  assert.equal(putBack[2], '1-0: Ana/Dani 3-0 0');
});
test('a result said by hand lets the scoreboard go: its undo no longer touches the tournament', () => {
  assert.deepEqual(reopened, { tree: '1-0: Ana/Dani 0-0 -1', from: null });
  assert.equal(loose, '1-0: Ana/Dani 0-0 -1');
});
test('a match still missing somebody is neither played nor won', () => assert.deepEqual([early, nobody], ['bracket_not_ready', 'bracket_not_ready']));

// ------------------------------------------------------------ names

go('play', { match: '0-0' });
vs('two_add');
go('person', { person: 1, name: 'Alberto' });
const renamed = { board: board(), tree: tree()[0] };
vs('change', { sides: [{ name: 'Anita' }, {}] });
const renamedThere = tree()[0];
const badNames = [code(() => go('person', { person: 0, name: 'alberto' })), code(() => go('person', { person: 0, name: ' ' })), code(() => go('person', { person: 9, name: 'X' }))];
go('person', { person: 0, picture: 'https://example.com/a.png' });
const pictured = [bracket.getBracket().people[0].picture, versus.getMatch().sides[0].picture];
vs('new', { sides: [{ name: 'Otro' }, { name: 'Mas' }] });
vs('one_add');
const strangers = tree()[0];
test('a name put right in either place is right in both, and the match goes on', () => {
  assert.deepEqual(renamed, { board: 'Ana/Alberto 0-1 -1', tree: '0-0: Ana/Alberto 0-1 -1' });
  assert.equal(renamedThere, '0-0: Anita/Alberto 0-1 -1');
  assert.deepEqual(badNames, ['bracket_same_name', 'bracket_empty', 'bracket_no_match']);
  assert.deepEqual(pictured, ['https://example.com/a.png', 'https://example.com/a.png']);
});
test('a match begun by hand is not the tournament\'s', () => assert.equal(strangers, '0-0: Anita/Alberto 0-1 -1'));

go('next');
const resumed = board();
test('a match left half way goes back on with the points it had', () => assert.equal(resumed, 'Anita/Alberto 0-1 -1'));

// ------------------------------------------------------------ chat, actions, dock

const wasSay = quotes.say.twitch;
const answers = [];
quotes.say.twitch = async (chat, line) => { answers.push(line); };
const writes = (msg, who = { isMod: true }) => versus._test.onChat({ platform: 'twitch', userId: '1', user: 'Mod', msg, ...who });
await writes('!vs siguiente');
vs('two_add');
const wonIt = board();
await writes('!vs next', { isMod: false });
const byViewer = board();
await writes('!vs next');
const byMod = board();
await writes('!vs siguiente');
go('result', { match: '1-0', winner: 1 });
await writes('!vs siguiente');
go('result', { match: '1-0', winner: 0 });
quotes.say.twitch = wasSay;
heard.length = 0;
test('a moderator puts the next one on from chat, in either language, and is told why not', () => {
  assert.equal(wonIt, 'Anita/Alberto 0-2 1');
  assert.equal(byViewer, wonIt, 'anybody else is only told how it goes');
  assert.equal(byMod, 'Alberto/Dani 0-0 -1');
  assert.equal(answers[0], '@Mod, el versus de ahora no ha terminado.');
  assert.match(answers.at(-3), /Grand final: Alberto/);
  assert.deepEqual(answers.slice(-2), ['@Mod, el versus de ahora no ha terminado.', '@Mod, el torneo ya terminó.']);
});
const said = [];
const lines = giveValues({ user: {}, platform: 'system' });
const values = { next: lines.bracket.next, round: lines.bracket.round, name: lines.bracket.name, champion: lines.bracket.champion };
await runSteps([{ type: 'versus', config: { versusOp: 'bracket_hide' } }], { event: {}, user: {} }, { versus: { step: (w) => { said.push(w.op); return go(w.op.slice(8)); }, whyNot: {} } });
const hidden = bracket.getBracket().shown;
await engine.runDockBuiltin('bracket_toggle');
const shownAgain = bracket.getBracket().shown;
await engine.runDockBuiltin('bracket_next');
const byDock = board();
test('a message, a step of an action and the dock all reach it', () => {
  assert.deepEqual(values, { next: 'Alberto vs Dani', round: 'Grand final', name: 'Copa Simon', champion: '' });
  assert.deepEqual(said, ['bracket_hide']);
  assert.deepEqual([hidden, shownAgain], [false, true]);
  assert.equal(byDock, 'Alberto/Dani 0-0 -1');
  assert.equal(DOCK_BUILTINS.filter((b) => b.category === 'bracket').length, 2);
  assert.equal(buttonLit({ builtin: 'bracket_toggle' }, [], { bracket: { shown: true } }), true);
  assert.equal(buttonLit({ builtin: 'bracket_toggle' }, [], { bracket: null }), false);
  const index = read('../engine/index.js');
  assert.ok(index.includes('/^bracket_/.test(what.op) ? bracket.control(what.op.slice(8))'));
});
test('overlay text can name the next match and who won', () => {
  const b = bracket.getBracket();
  assert.equal(fillTemplate('{bracketNext}', { bracket: b }), 'Alberto vs Dani');
  assert.equal(fillTemplate('{bracketChampion}', { bracket: shared.cleanBracket({ ...beganAs, results: { '0-0': { who: [0, 1], score: [2, 0], winner: 0 }, '0-1': { who: [2, 3], score: [2, 0], winner: 0 }, '1-0': { who: [0, 2], score: [1, 3], winner: 1 } } }) }), 'Carla');
});

// ------------------------------------------------------------ changed while something else is on the scoreboard

const again = () => { go('start', { people: ['Ana', 'Beto', 'Carla', 'Dani'], bestOf: 3 }); go('next'); vs('one_add'); vs('one_add'); go('next'); };
again();
go('result', { match: '0-0', winner: 2 });
vs('undo');
const kept = tree()[0];
again();
go('person', { person: 1, name: 'Alberto' }); go('person', { person: 1, picture: 'https://example.com/b.png' });
vs('undo');
const keptName = [tree()[0], bracket.getBracket().people[1].picture, board()];
go('next'); vs('one_add'); vs('one_add'); go('next');
const inFinal = board();
go('result', { match: '0-0', winner: 2 });
const ghost = [versus.getMatch().from, tree()[2], code(() => go('next')), board()];
const taken = [code(() => vs('change', { sides: [{ name: 'dani' }, {}] })), board(), tree()[2]];
vs('undo');
const stillUndoes = board();
go('next');
test('an undo does not take back what was put right on the tournament meanwhile', () => {
  assert.equal(kept, '0-0: Ana/Beto 0-0 1');
  assert.deepEqual(keptName, ['0-0: Ana/Alberto 2-0 0', 'https://example.com/b.png', 'Ana/Alberto 2-0 0']);
});
test('a match on the scoreboard that is between two others by now is let go, and the right one can be played', () => {
  assert.equal(inFinal, 'Ana/Carla 0-0 -1');
  assert.deepEqual(ghost, [null, '1-0: Alberto/Carla 0-0 -1', '', 'Alberto/Carla 0-0 -1']);
});
test('a name written on the scoreboard cannot be somebody else in the tournament', () => assert.deepEqual(taken, ['bracket_same_name', 'Alberto/Carla 0-0 -1', '1-0: Alberto/Carla 0-0 -1']));
test('a name refused leaves the undo as it was', () => assert.equal(stillUndoes, 'Ana/Carla 0-0 -1'));

// ------------------------------------------------------------ ending it, and where it is kept

go('clear');
const cleared = { bracket: bracket.getBracket(), from: versus.getMatch().from, board: board() };
test('deleting it leaves the scoreboard as it is', () => assert.deepEqual(cleared, { bracket: null, from: null, board: 'Alberto/Carla 0-0 -1' }));

test('it goes in the backup, may be run by whoever runs the versus, and has a layer in every theme', () => {
  assert.ok(MANIFEST.some((m) => m.name === 'bracket'));
  assert.equal(mayAsk({ role: 'mod' }, C2S.BRACKET), mayAsk({ role: 'mod' }, C2S.VERSUS));
  assert.ok(LAYER_TYPES.includes('bracket'));
  const layer = normaliseLayout({ id: 'l', name: 'L', layers: [{ uid: 'b', type: 'bracket', config: { showScores: false, ground: 'pink', extra: 1 } }] }).layers[0];
  const { showTitle, showRounds, showPictures, showScores, ground } = layer.config;
  assert.deepEqual({ showTitle, showRounds, showPictures, showScores, ground }, { showTitle: true, showRounds: true, showPictures: true, showScores: false, ground: 'dark' });
  const spanish = read('../../shared/looks-es.js');
  // Every theme here: the public edition has fewer.
  const themes = fs.readdirSync(new URL('../../shared/looks/', SCRIPT_URL)).map((f) => read(`../../shared/looks/${f}`)).filter((t) => t.includes("layerType: 'winner'"));
  assert.ok(themes.length);
  for (const theme of themes) {
    const id = /id: '([a-z-]+-bracket)'/.exec(theme)?.[1];
    assert.ok(id && theme.includes("layerType: 'bracket'") && spanish.includes(`'${id}': {`), 'a theme has no bracket look in both languages');
  }
});

bus.off(EVENTS.TRIGGER, onTrigger);
vs('new'); vs('hide'); vs('change', { bestOf: 3, sides: [{ name: '', picture: '' }, { name: '', picture: '' }] });
versus._test.forget();
