/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the omnibar off the screen and back (engine/ticker.js) — the
 * breaks it takes by itself, news in the middle of one, by hand from an
 * action and the dock, and what the layouts and the overlay do with it.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { mock } from 'node:test';
import { SCRIPT_URL, assert, engine, fs, test } from './harness.js';

const ticker = await import('../../engine/ticker.js');
const { bus, EVENTS } = await import('../../core/bus.js');
const { runSteps } = await import('../../engine/steps.js');
const { normaliseLayout } = await import('../../engine/layouts.js');
const omnilayer = await import('../../engine/omnilayer.js');
const shared = await import('../../../shared/ticker.js');
const { buttonLit } = await import('../../../shared/dock-live.js');
const { asksTwice } = await import('../../../shared/dock-confirm.js');

const read = (f) => fs.readFileSync(new URL(f, SCRIPT_URL), 'utf8');

const bar = (breaks, more = {}) => ({ type: 'omnibar', uid: 'o', visible: true, config: breaks ? { breaks: { on: true, show: 60, hide: 120, ...breaks } } : {}, ...more });
const game = { id: 'game', name: 'Game', sceneType: 'st-game', layers: [bar({})] };
const chat = { id: 'chat', name: 'Chatting', sceneType: 'st-chat', layers: [bar(null)] };
const bare = { id: 'bare', name: 'Bare', layers: [{ type: 'text', uid: 't', visible: true }] };
const main = { enabled: true, defaultSeconds: 10, items: [{ id: 'f', type: 'latestFollower' }, { id: 'r', type: 'latestRaid', enabled: false }, { id: 's', type: 'latestSubscriber', seconds: 20 }, { id: 'c', type: 'commands', pinned: true }] };

let layouts = [game, chat, bare];
let onAir = game;
const sent = [];
const onConfig = (e) => { if (e.key === 'ticker') sent.push(e.value); };
const away = () => ticker.snapshot().ticker.away;
const code = (f) => { try { f(); return ''; } catch (e) { return e.code; } };
const follow = (more = {}) => bus.emit(EVENTS.EVENT, { type: 'twitch_follow', user: 'Eva', platform: 'twitch', data: {}, ...more });
/** Everything in it happens on a clock of its own, and the real one is put back whatever fails. */
const timed = (f) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  try {
    layouts = [game, chat, bare]; onAir = game;
    ticker._test.use({ layouts: () => layouts, bars: () => [main], onAir: () => onAir });
    for (const id of [...ticker._test.tickers.keys()]) ticker._test.tickers.delete(id);
    ticker.sync();
    sent.length = 0;
    // A second at a time: a timer set by another one starts from when that one went off.
    f((s) => { for (let i = 0; i < s; i += 1) mock.timers.tick(1000); });
  } finally {
    layouts = []; ticker.sync();
    mock.timers.reset();
  }
};
bus.on(EVENTS.CONFIG, onConfig);

test('an omnibar set to take breaks leaves for as long as it says and comes back, on that layout alone', () => timed((pass) => {
  assert.deepEqual(away(), []);
  pass(59); assert.deepEqual(away(), []);
  pass(1); assert.deepEqual(away(), ['game']);
  pass(119); assert.deepEqual(away(), ['game']);
  pass(1); assert.deepEqual(away(), []);
  pass(60); assert.deepEqual(away(), ['game'], 'one break and no more');
  assert.equal(sent.length, 3, 'the screens are told of each change once');
}));

test('saving something else leaves a break where it was; other times, or none, start again on screen', () => timed((pass) => {
  pass(70);
  layouts = [{ ...game, name: 'Renamed' }, chat]; ticker.sync();
  assert.deepEqual(away(), ['game']);
  pass(110); assert.deepEqual(away(), [], 'the break started over on a save');
  pass(60);
  layouts = [{ ...game, layers: [bar({ show: 30 })] }]; ticker.sync();
  assert.deepEqual(away(), []);
  pass(30); assert.deepEqual(away(), ['game']);
  layouts = [{ ...game, layers: [bar(null)] }]; ticker.sync();
  assert.deepEqual(away(), []);
  pass(999); assert.deepEqual(away(), []);
  layouts = []; ticker.sync();
  assert.equal(ticker._test.tickers.size, 0);
}));

test('a layout coming on stream comes with its omnibar', () => timed((pass) => {
  ticker._test.onLive();
  pass(70); assert.deepEqual(away(), ['game']);
  onAir = chat; ticker._test.onLive();
  assert.deepEqual(away(), ['game']);
  onAir = game; ticker._test.onLive();
  assert.deepEqual(away(), []);
}));

test('news brings it back on the slot that says it, for that slot\'s time, once a minute', () => timed((pass) => {
  pass(60);
  follow({ data: { test: true } }); assert.deepEqual(away(), ['game'], 'one sent to try it');
  follow({ type: 'twitch_raid' }); assert.deepEqual(away(), ['game'], 'the slot that would say it is off');
  follow();
  assert.deepEqual(away(), []);
  assert.equal(ticker.snapshot().ticker.news.game.slot, 'f');
  pass(10); assert.deepEqual(away(), ['game']);
  assert.deepEqual(ticker.snapshot().ticker.news, {});
  follow(); assert.deepEqual(away(), ['game'], 'back again within the minute');
  pass(51); follow({ type: 'twitch_sub' });
  assert.equal(ticker.snapshot().ticker.news.game.slot, 's');
  pass(19); assert.deepEqual(away(), []);
  pass(1); assert.deepEqual(away(), ['game']);
  // The break goes on underneath and ends when it would have.
  pass(39); assert.deepEqual(away(), []);
  layouts = [{ ...game, layers: [bar({ news: false })] }]; ticker.sync();
  pass(60); follow(); assert.deepEqual(away(), ['game'], 'told not to');
}));

test('by hand comes before its times, and before news, until it is given back or the stream ends', () => timed((pass) => {
  assert.equal(ticker.control({ op: 'hide' }).did, 'hide');
  assert.deepEqual(away(), ['game']);
  pass(500); follow(); assert.deepEqual(away(), ['game']);
  onAir = chat; ticker._test.onLive(); onAir = game; ticker._test.onLive();
  assert.deepEqual(away(), ['game'], 'a change of layout put it back');
  assert.equal(ticker.control({ op: 'toggle' }).did, 'show');
  pass(500); assert.deepEqual(away(), []);
  ticker.control({ op: 'auto' });
  pass(60); assert.deepEqual(away(), ['game']);
  assert.equal(ticker.control({}).did, 'show', 'on a break, the button brings it back');
  ticker.control({ op: 'hide' });
  ticker._test.onEnded();
  assert.deepEqual([away(), ticker.snapshot().ticker.hand], [[], {}]);
}));

test('for some seconds only, and then back to how it was', () => timed((pass) => {
  // On one with no times of its own, so only what is asked moves it.
  layouts = [chat]; ticker.sync(); onAir = chat;
  ticker.control({ op: 'hide', seconds: '30' });
  pass(29); assert.deepEqual(away(), ['chat']);
  pass(1); assert.deepEqual(away(), []);
  ticker.control({ op: 'hide' });
  ticker.control({ op: 'show', seconds: 10 });
  assert.deepEqual(away(), []);
  ticker.control({ op: 'show', seconds: 10 });
  pass(10); assert.deepEqual(away(), ['chat'], 'it forgot it was hidden');
  ticker.control({ op: 'show', seconds: 'nonsense' });
  pass(4000); assert.deepEqual(away(), []);
}));

test('which one: a layout, a type, the one on stream, or all of them when nothing is known to be', () => timed(() => {
  ticker.control({ op: 'hide', layoutId: 'chat' }); assert.deepEqual(away(), ['chat']);
  ticker.control({ op: 'auto', sceneType: 'st-chat' }); assert.deepEqual(away(), []);
  onAir = null;
  ticker.control({ op: 'hide' }); assert.deepEqual(away().sort(), ['chat', 'game']);
  onAir = bare;
  assert.equal(code(() => ticker.control({ op: 'hide' })), 'ticker_none');
  assert.equal(code(() => ticker.control({ op: 'explode' })), 'ticker_op');
}));

const asked = [];
const services = { ticker: { control: (what) => asked.push(what) } };
await runSteps([
  { type: 'ticker', config: {} },
  { type: 'ticker', config: { tickerOp: 'hide', sceneType: 'st-game', tickerSeconds: '{input}' } },
], { event: {}, user: {}, input: '45' }, services);
test('the step says what, where and for how long', () => {
  assert.deepEqual(asked, [
    { op: 'toggle', layoutId: '', sceneType: '', seconds: '' },
    { op: 'hide', layoutId: '', sceneType: 'st-game', seconds: '45' },
  ]);
});

/* Against the engine itself, as the harness booted it. */
let engineLayouts = [normaliseLayout({ id: 'e', name: 'E', layers: [{ type: 'omnibar' }] })];
ticker._test.use({ layouts: () => engineLayouts, bars: () => [main], onAir: () => null });
ticker.sync();
await engine.runDockBuiltin('ticker_toggle');
const pressed = away();
await engine.runDockBuiltin('ticker_toggle');
const again = away();
const handAfter = { ...ticker.snapshot().ticker.hand };
await engine.runDockBuiltin('ticker_auto');
const givenBack = ticker.snapshot().ticker.hand;
test('the dock button hides it and shows it, without asking twice', () => {
  assert.deepEqual([pressed, again], [['e'], []]);
  assert.equal(asksTwice({ builtin: 'ticker_toggle' }), false);
  assert.deepEqual([handAfter, givenBack], [{ e: 'shown' }, {}], 'the other button gives it back to its times');
});

test('buttons are lit by where it is, however it got there', () => {
  const live = (ids) => ({ omnilayer: { enabled: true, scene: '', live: 'game' }, layouts: [game, chat, bare], obsScene: '', ticker: { away: ids } });
  const act = (config) => [{ id: 'a', actions: [{ type: 'ticker', config }] }];
  const lit = (config, ids) => buttonLit({ actionId: 'a' }, act(config), live(ids));
  assert.deepEqual([[], ['game'], ['chat']].map((ids) => buttonLit({ builtin: 'ticker_toggle' }, [], live(ids))), [true, false, true]);
  const byItself = (hand) => buttonLit({ builtin: 'ticker_auto' }, [], { ...live([]), ticker: { away: [], hand } });
  assert.deepEqual([byItself({}), byItself({ game: 'shown' }), byItself({ chat: 'hidden' })], [true, false, true]);
  assert.deepEqual([lit({ tickerOp: 'hide' }, []), lit({ tickerOp: 'hide' }, ['game'])], [false, true]);
  assert.deepEqual([lit({ tickerOp: 'show' }, []), lit({ tickerOp: 'toggle' }, ['game'])], [true, false]);
  assert.equal(lit({ tickerOp: 'hide', layoutId: 'chat' }, ['chat']), true);
  assert.equal(lit({ tickerOp: 'auto' }, []), false);
  assert.equal(lit({ tickerOp: 'hide', layoutId: 'bare' }, []), false);
});

test('the times are checked, kept on the layer, and other layers can go with it', () => {
  assert.deepEqual(shared.cleanBreaks({ on: 'yes', show: 1, hide: 1e9, news: 0 }), { on: false, show: 5, hide: 3600, news: true });
  assert.deepEqual(shared.cleanBreaks({ on: true, show: '', hide: 'x', news: false }), { on: true, show: 90, hide: 180, news: false });
  const layers = normaliseLayout({ id: 'n', name: 'n', layers: [
    { type: 'omnibar', withTicker: true, config: { bar: 'b1', breaks: { on: true, show: 40 } } },
    { type: 'text', withTicker: true }, { type: 'text' }, { type: 'source', withTicker: true },
  ] }).layers;
  assert.deepEqual(layers[0].config, { bar: 'b1', breaks: { on: true, show: 40, hide: 180, news: true } });
  assert.deepEqual(layers.map((l) => l.withTicker), [undefined, true, undefined, undefined]);
  assert.deepEqual(normaliseLayout({ id: 'n', name: 'n', layers: [{ type: 'omnibar', config: { bar: 'b1' } }] }).layers[0].config, { bar: 'b1' }, 'one nobody set is saved as it was');
  assert.equal(shared.roundSeconds(main), 30);
  assert.equal(shared.newsSlot({ ...main, enabled: false }, { type: 'twitch_follow' }), null);
  assert.equal(shared.newsSlot({ enabled: true, items: [{ id: 'x', type: 'recentEvents' }] }, { type: 'tip_cheer' }).id, 'x');
});

test('the overlay is given it, slides it, and never in the editor', () => {
  assert.ok(read('../api/ws.js').includes('...ticker.snapshot(),'));
  assert.ok(read('../../web/hooks/useStreamSystem.ts').includes('ticker: (snapshot as any).ticker,'));
  const stage = read('../../web/components/CanvasStage.tsx');
  assert.ok(stage.includes('const bar = showGuides ? null : tickerOf(layout)'));
  assert.ok(stage.includes('layer === bar || layer.withTicker'));
  for (const f of ['Omnibar', 'TallOmnibar']) assert.ok(read(`../../web/components/${f}.tsx`).includes('useReturn(away, news, '), `${f} does not wait while it is away`);
  const actions = read('../../web/components/views/ActionsView.tsx');
  assert.ok(actions.includes("{ type: 'ticker', key: 'tickerStep'") && actions.includes("run?.kind === 'ticker'"));
});

/* Back to the engine's own. */
bus.off(EVENTS.CONFIG, onConfig);
const { collection } = await import('../../core/store.js');
ticker._test.use({ layouts: () => collection('layouts').get() || [], bars: () => [collection('omnibar').get(), ...(collection('omnibars').get() || [])], onAir: omnilayer.onAir });
ticker.sync();
