/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The deck's buttons: something else on two taps, three, or a hold
 * (shared/dock-inputs.js); lit while their thing is on, and showing a count or
 * a clock (shared/dock-live.js); searched for, and changed from the deck
 * itself (web/components/DeckEditing.tsx).
 */
import { SCRIPT_URL, assert, engine, fs, test } from './harness.js';
import { outputChange } from '../../platforms/obs.js';
import { lightIn } from '../../platforms/droidcam.js';
import { cleanInputs, inputForTaps, inputOf, tapsWanted } from '../../../shared/dock-inputs.js';
import { buttonLit, buttonNumber, layoutOnAir } from '../../../shared/dock-live.js';
import { counterBuiltinId, dockBuiltin } from '../../../shared/dock-builtins.js';

const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8').split('\r\n').join('\n');
const runs = (builtin) => ({ actionId: '', builtin });

test('a tap runs at once unless two or three taps do something, and then the count says which', () => {
  assert.equal(tapsWanted({}), 1);
  assert.equal(tapsWanted({ more: { hold: runs('alert_skip') } }), 1, 'a button with only a hold makes its tap wait');
  assert.equal(tapsWanted({ more: { double: runs('alert_skip') } }), 2);
  const triple = { more: { triple: runs('alert_skip') } };
  assert.equal(tapsWanted(triple), 3);
  assert.deepEqual([1, 2, 3].map((n) => inputForTaps(triple, n)), ['tap', 'tap', 'triple'], 'two taps with nothing on two are not a tap');
  const both = { id: 'x', more: { double: runs('a'), triple: runs('b') } };
  assert.deepEqual([1, 2, 3, 4].map((n) => inputForTaps(both, n)), ['tap', 'double', 'triple', 'triple']);
  assert.equal(inputOf(both), both);
  assert.equal(inputOf(both, 'hold'), null);
});

const before = engine.store.getDockButtons();
const madeAction = engine.store.saveAction({ id: 'deck-input-action', name: 'Deck input', enabled: true, trigger: { category: 'system', type: 'manual', config: {} }, actions: [] });
engine.store.setDockButtons([{
  id: 'inputs', actionId: '', builtin: 'deaths_add', label: '', page: 0, slot: 0,
  more: { double: { actionId: 'deck-input-action', confirm: true }, triple: { actionId: 'no-such-action' }, hold: { ...runs('alert_skip'), confirm: 'yes' }, shake: runs('alert_skip') },
}, { id: 'plain', actionId: '', builtin: 'alert_skip', label: '', page: 0, slot: 1, more: { hold: { actionId: 'gone' } } }]);
const kept = engine.store.getDockButtons();
engine.store.deleteAction('deck-input-action');
const afterDelete = engine.store.getDockButtons();
engine.store.setDockButtons(before);

test('what a button does on them is kept, less whatever does not exist, and goes with an action deleted', () => {
  assert.ok(madeAction);
  assert.deepEqual(kept[0].more, { double: { actionId: 'deck-input-action', builtin: '', confirm: true }, hold: { actionId: '', builtin: 'alert_skip' } });
  assert.equal('more' in kept[1], false, 'a button with none left keeps an empty place for them');
  assert.deepEqual(afterDelete.find((b) => b.id === 'inputs').more, { hold: { actionId: '', builtin: 'alert_skip' } }, 'an input keeps a deleted action');
  assert.equal(cleanInputs('nonsense', () => true), null);
});

test('the deck counts taps, holds while still down, and asks before the risky ones', () => {
  const grid = read('../../web/components/DockActionsGrid.tsx');
  assert.ok(grid.includes('if (count >= wanted) settle();') && grid.includes('timer: setTimeout(settle, MULTI_MS)'));
  assert.ok(grid.includes("pressNow.current(button, 'hold');") && grid.includes('}, HOLD_MS),'));
  assert.ok(grid.includes("if (held.current === button.id) { held.current = ''; return; }"), 'letting go after a hold taps the button too');
  assert.ok(grid.includes('> HOLD_DRIFT) letGo();'), 'a swipe across a button is a hold');
  assert.ok(grid.includes('if (!armed && asksTwice(runs, streamActions)) {'), 'an input asks by what the tap does');
  assert.ok(grid.includes('if (asking.current === button.id) { press(button, askingInput.current); return; }'), 'the second tap runs the tap instead of what asked');
});

/* ------------------------------------------------------------------- lit */

const layouts = [
  { id: 'game', sceneType: 'st-game', layers: [{ type: 'source', config: { source: 'Player on screen' } }] },
  { id: 'brb', sceneType: 'st-brb', layers: [] },
];
const live = (more = {}) => ({ omnilayer: { enabled: true, scene: 'Omnilayer', live: 'game', types: [{ id: 'st-game' }, { id: 'st-brb' }] }, layouts, obsScene: 'Omnilayer', onScreen: 2, counters: { deaths: 7, falls: 3 }, ...more });
const action = (id, ...actions) => ({ id, actions });
const byType = (sceneType) => ({ type: 'layout_switch', config: { sceneType } });
const actions = [
  action('game', byType('st-game'), { type: 'obs_filter_toggle', config: {} }),
  action('brb', byType('st-brb')),
  action('one', { type: 'layout_switch', config: { layoutId: 'game' } }),
  action('p2', { type: 'remote_on_screen', config: { player: '2', sceneType: 'st-game' } }),
  action('p3', { type: 'remote_on_screen', config: { player: '3', sceneType: 'st-game' } }),
  action('asked', { type: 'remote_on_screen', config: { player: '{input}' } }),
  action('start', byType('st-brb'), { type: 'wait', config: {} }, byType('st-game')),
  action('scene', { type: 'obs_scene', config: { sceneName: 'Omnilayer' } }),
  action('chat', { type: 'chat', config: {} }),
];
const lit = (state) => actions.filter((a) => buttonLit({ actionId: a.id }, actions, state)).map((a) => a.id);

test('a button is lit while what it puts up is what is on, however it got there', () => {
  assert.deepEqual(lit(live()), ['game', 'one', 'p2', 'start', 'scene']);
  assert.deepEqual(lit(live({ omnilayer: { ...live().omnilayer, live: 'brb' } })), ['brb', 'scene'], 'a player is on screen in a layout that shows none');
  // OBS on a scene of its own, Omnilayer off, OBS away.
  assert.deepEqual(lit(live({ obsScene: 'Other' })), []);
  assert.deepEqual(lit(live({ omnilayer: { ...live().omnilayer, enabled: false }, obsScene: '' })), []);
  assert.equal(layoutOnAir(live({ obsScene: '' })).id, 'game', 'not what the server says is on air with OBS away');
  // A type since deleted goes by the layout named, as the step does.
  assert.equal(buttonLit({ actionId: 'z' }, [action('z', { type: 'layout_switch', config: { sceneType: 'st-gone', layoutId: 'game' } })], live()), true);
  assert.equal(buttonLit({ actionId: 'game' }, actions, undefined), false);
});

test('a built-in one is lit by what it turns on', () => {
  const on = { spotify_play_pause: 'playing', alert_pause: 'alertsPaused', speech_pause: 'speechPaused', speech_toggle: 'speechOn', panic_toggle: 'panic', obs_record_toggle: 'recording', obs_record_pause: 'recordingPaused', droidcam_torch: 'light', timer_toggle: 'timerRunning', countdown_toggle: 'countdownRunning' };
  for (const [builtin, key] of Object.entries(on)) {
    assert.ok(dockBuiltin(builtin), `there is no ${builtin} button`);
    assert.equal(buttonLit({ builtin }, [], live({ [key]: true })), true, builtin);
    assert.equal(buttonLit({ builtin }, [], live()), false, builtin);
  }
  assert.equal(buttonLit({ builtin: 'spotify_next' }, [], live({ playing: true })), false);
});

test('a button about a count or a clock shows it', () => {
  const n = (builtin, more) => buttonNumber({ builtin }, live(more));
  assert.deepEqual(n('deaths_add'), { count: 7 });
  assert.deepEqual(n(counterBuiltinId('falls', 'add')), { count: 3 });
  assert.deepEqual(n('timer_toggle'), { clock: 'timer' });
  assert.deepEqual(n('countdown_toggle'), { clock: 'countdown' });
  assert.deepEqual(n('question_next', { questionsWaiting: 2 }), { count: 2 });
  assert.equal(n('alert_pause'), null);
  assert.deepEqual(n('alert_pause', { alertsHeld: 4 }), { count: 4 });
  assert.equal(n('spotify_next'), null);
  assert.equal(buttonNumber({ actionId: 'game' }, live()), null);
});

test('a held recording says so, and the camera light only what the phone says', () => {
  assert.deepEqual([outputChange({ outputActive: true, outputState: 'OBS_WEBSOCKET_OUTPUT_PAUSED' }, true).state, outputChange({ outputActive: true, outputState: 'OBS_WEBSOCKET_OUTPUT_PAUSED' }, true).active], ['PAUSED', true]);
  assert.ok(read('../platforms/obs.js').includes("obsState.recordingStatus = { active, paused: active && state === 'PAUSED' };"));
  const ws = read('../api/ws.js');
  assert.ok(ws.slice(ws.indexOf('function buildSnapshot()')).includes('droidcamLight: droidcam.lightOn(),'), 'the light is forgotten when a page loads');
  assert.deepEqual([{ led_on: 1 }, { torch: true }, { ledOn: '0' }, { flash: 'off' }, { zmValue: 2 }, null, 'text'].map(lightIn), [true, true, false, false, null, null, null]);
});

test('the deck and the setup screen change buttons with the same pieces', () => {
  const app = read('../../web/App.tsx');
  assert.equal(app.split('edit={deckEdit}').length - 1, 2, 'one of the two decks has no pencil');
  assert.equal(app.split('live={deck}').length - 1, 3, 'a deck does not know what is on');
  const deck = read('../../web/components/DockDeck.tsx');
  assert.ok(deck.includes('data-dock-edit') && deck.includes("pages < 2 || editing) return;"), 'dragging a button turns the page');
  const view = read('../../web/components/views/DockActionsView.tsx');
  const shared = read('../../web/components/DeckEditing.tsx');
  for (const [name, text] of [['the screen', view], ['the deck', shared]]) assert.ok(text.includes('<DeckButtonFields') && text.includes('<DeckSearch'), name);
  // The dock's own page carries data-dock-page="deck": let go over it, a button went to page 1.
  assert.ok(shared.includes('!Number.isInteger(target)'), 'a drop beside the cells sends a button to the first page');
  assert.ok(view.includes('dockButtons.filter((b) => b.id !== button.id)'), 'taking one button off takes its copies too');
  assert.ok(shared.includes('change(latest.current)'), 'two quick edits undo each other');
  const words = read('../../web/constants.ts');
  for (const key of new Set([...`${shared}${deck}${view}`.matchAll(/\bt\.(dock(?:Input|Search|Edit)[A-Za-z]*)/g)].map((m) => m[1]).concat(['dockInputTap', 'dockInputDouble', 'dockInputTriple', 'dockInputHold']))) {
    assert.equal((words.match(new RegExp(`^    ${key}: `, 'gm')) || []).length, 2, key);
  }
});
