/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: what a deck button says once it is pressed (2026-12-23). A step
 * that failed was only in the log, so every press looked like it worked.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, doubles, engine, fs, said, test } from './harness.js';
import { refusalWords } from '../../../web/words.ts';

const store = engine.store;
const { collection } = await import('../../core/store.js');
const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8').split('\r\n').join('\n');

const NEXT = { type: 'spotify_control', config: { spotifyOperation: 'next' } };
const LINE = { type: 'twitch_chat', config: { message: 'hola' } };
const press = async (id, steps) => {
  store.saveAction({
    id, name: `Deck ${id}`, enabled: true,
    trigger: { id: `t-${id}`, category: 'command', type: 'command_trigger', config: { commandId: 'cmd-none' } },
    actions: steps.map((s, i) => ({ id: `${id}-${i}`, ...s })),
  });
  try { return await engine.runDockAction(id); } catch (err) { return { refused: err }; }
};

// ------------------------------------------------------------ steps that fail

const well = await press('dr-well', [NEXT, LINE]);
doubles.controlFails = true;
const nothing = await press('dr-nothing', [NEXT]);
const part = await press('dr-part', [NEXT, LINE]);
const inside = await press('dr-inside', [{ type: 'repeat', config: { times: 1 }, thenActions: [NEXT] }]);
const waits = await press('dr-waits', [{ type: 'wait', config: { seconds: 0.4 } }, NEXT]);
const beforeWait = await press('dr-before-wait', [NEXT, { type: 'wait', config: { seconds: 0.4 } }, LINE]);
const saidAtOnce = said.length;
await new Promise((r) => { setTimeout(r, 500); });
const saidAfter = said.length;
doubles.controlFails = false;
// Steps that keep their failure to themselves, so that what follows and what a viewer paid go on as ever.
doubles.addSong = async () => { throw new Error('Spotify is closed'); };
const noSong = await press('dr-song', [{ type: 'spotify_control', config: { spotifyOperation: 'queue', spotifyUri: 'algo' } }]);
doubles.addSong = null;
doubles.webAnswer = { ok: false, status: 500, text: '', error: '' };
const FETCH = { type: 'web_request', config: { url: 'https://example.com/x' } };
const noWeb = await press('dr-web', [FETCH]);
const noWebRest = await press('dr-web-rest', [FETCH, LINE]);
doubles.webAnswer = null;
const goneInside = await press('dr-gone', [{ type: 'trigger_action', config: { actionId: 'no-such-action' } }]);

test('a press whose steps all went answers as it always did', () => {
  assert.deepEqual(well, { ok: true, name: 'Deck dr-well' });
});

test('a press that did nothing is refused, with the reason the step gave', () => {
  assert.equal(nothing.refused?.message, 'Spotify 403');
  assert.equal(inside.refused?.message, 'Spotify 403', 'a step inside another failed without a word');
  assert.equal(goneInside.refused?.code, 'action_gone', 'an action that runs one since deleted looked like it worked');
});

test('a press that did only part of it answers, and says what did not go', () => {
  assert.equal(part.ok, true);
  assert.equal(part.trouble?.message, 'Spotify 403');
});

test('a failure before a Wait is part of it, as the steps after it still run', () => {
  assert.equal(beforeWait.ok, true, 'refused while the rest was still to come');
  assert.equal(beforeWait.trouble?.message, 'Spotify 403');
  assert.equal(saidAfter, saidAtOnce + 1);
});

test('a step that fails quietly for chat still tells the button', () => {
  assert.ok(noSong.refused, 'a song that was not queued looked queued');
  assert.equal(noWeb.refused?.message, 'example.com: 500');
  // Read by the steps after it, so not worth a warning when they did their part.
  assert.deepEqual(noWebRest, { ok: true, name: 'Deck dr-web-rest' });
  const steps = read('../engine/steps.js');
  for (const now of ['droidcam ${cfg.droidcamOperation} failed: ${err.message}`);\n        trouble(ctx, err);', "clip?.();\n      if (made?.ok === false) trouble(ctx, made);"]) assert.ok(steps.includes(now), now);
  assert.equal(steps.split('trouble(ctx, err); log.warn(`giveaway: ').length, 4);
});

test('an action that waits still answers at once, rather than holding the button', () => {
  assert.deepEqual(waits, { ok: true, name: 'Deck dr-waits' });
});

// ------------------------------------------------------------ switching layouts

const layoutsBefore = collection('layouts', []).get();
const omniBefore = (({ enabled, live, scene, transition, types }) => ({ enabled, live, scene, transition, types }))(await store.omnilayer({ op: 'set', settings: {} }));
const sceneBefore = doubles.obsScene;
const go = (config) => ({ type: 'layout_switch', config: { transition: 'cut', ...config } });
store.setLayouts([{ id: 'dr-one', name: 'Uno', width: 1920, height: 1080, scenes: [], layers: [], sceneType: 'st-dr' }]);

await store.omnilayer({ op: 'set', settings: { enabled: false } });
const omniOff = await press('dr-omni-off', [go({ layoutId: 'dr-one' })]);
const omniOffRest = await press('dr-omni-off-rest', [go({ layoutId: 'dr-one' }), LINE]);
await store.omnilayer({ op: 'set', settings: { enabled: true, scene: 'Omnilayer', transition: 'cut', types: [{ id: 'st-dr', name: 'Uno' }, { id: 'st-none', name: 'Cuatro' }] } });
const noType = await press('dr-no-type', [go({ sceneType: 'st-none' })]);
const switched = await press('dr-switched', [go({ layoutId: 'dr-one' })]);
doubles.obsConnected = false;
const obsOff = await press('dr-obs-off', [go({ layoutId: 'dr-one' })]);
doubles.obsConnected = undefined;
await store.omnilayer({ op: 'set', settings: omniBefore });
store.setLayouts(layoutsBefore);
doubles.obsScene = sceneBefore;

test('a layout button says when Omnilayer is off, unless the rest of the action is what it was for', () => {
  assert.equal(omniOff.refused?.code, 'omnilayer_off');
  assert.deepEqual(omniOffRest, { ok: true, name: 'Deck dr-omni-off-rest' });
});

test('a layout button says when no layout is that type, by the type\'s own name', () => {
  assert.equal(noType.refused?.code, 'no_type_layout');
  assert.deepEqual(noType.refused?.vars, { type: 'Cuatro' });
});

test('with OBS away the overlay changes and the button says OBS did not', () => {
  assert.deepEqual(switched, { ok: true, name: 'Deck dr-switched' });
  assert.equal(obsOff.ok, true);
  assert.equal(obsOff.trouble?.code, 'obs_offline');
});

// ------------------------------------------------------------ on the button

const GRID = read('../../web/components/DockActionsGrid.tsx');
const CSS = read('../../web/ss-ui.css');
const MIN = read('../../web/ss-minimal.css');
const WORDS = read('../../web/constants.ts');

test('the reasons have words in both languages', () => {
  for (const key of ['dockActionsPartly', 'refuseNoTypeLayout', 'refuseOmniNoScene', 'refuseOmniSceneMissing', 'refuseObsOffline', 'refuseOmnilayerOff', 'refuseRemoteNoSeat']) {
    assert.equal((WORDS.match(new RegExp(`^    ${key}: `, 'gm')) || []).length, 2, key);
  }
  assert.equal(refusalWords({ refuseNoTypeLayout: 'no hay “{type}”' }, noType.refused), 'no hay “Cuatro”');
});

test('a failure stays long enough to read, in words on the screen and not only in a tooltip', () => {
  assert.ok(GRID.includes('const SHOWN_MS = { ok: 1800, partly: 6000, failed: 6000 };'));
  assert.ok(GRID.includes('role="alert"') && GRID.includes('data-deck-why='));
  assert.ok(GRID.includes('const why = said && !preview && createPortal('), 'the preview on the Dock Actions screen says it too');
  // A press goes through it, and a second press is not cleared by the first one's clock.
  assert.ok(GRID.includes('pointer-events-none') && GRID.includes('clearTimeout(clocks.current[button.id]);'));
});

test('a chosen colour shows on the button in both dock styles, and a result shows over it', () => {
  assert.ok(GRID.includes("data-cap-color={custom ? 'yes' : undefined}") && GRID.includes("'--cap': button.color"));
  assert.ok(CSS.includes('.ss-cap[data-cap-color] { border-color: var(--cap) !important; }'));
  assert.ok(MIN.includes('.ss-cap[data-cap-color]::before { background: var(--cap) !important; }'));
  for (const state of ['ok', 'partly', 'failed']) assert.ok(CSS.includes(`.ss-cap[data-cap-state="${state}"] { --cap: `), state);
  // The colours to pick from show theirs too, on this screen and in every other palette.
  assert.equal(CSS.split(':not(.ss-key, :disabled, [style*="background"])').length, 7, 'a palette is grey');
  // Not while a result is showing, or a red button would read as a failed one.
  assert.ok(GRID.includes('const custom = button.color && !state'));
});
