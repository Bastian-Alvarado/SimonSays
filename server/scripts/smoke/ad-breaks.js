/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: Twitch's ads (server/engine/ad-breaks.js, shared/ad-breaks.js)
 * — the warning, the countdown while they run, putting them off, and what is
 * said about it. Twitch is a stand-in, so nothing leaves this machine.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, bus, EVENTS, fs, test } from './harness.js';

const ads = await import('../../engine/ad-breaks.js');
const { runSteps } = await import('../../engine/steps.js');
const { twitchLive } = await import('../../core/twitch-live.js');
const { MOMENTS } = await import('../../engine/moments.js');
const { LAYER_TYPES, normaliseLayouts } = await import('../../engine/layouts.js');
const { adLayerNow, cleanAdLayer, cleanAds, saidSeconds } = await import('../../../shared/ad-breaks.js');
const { DOCK_BUILTINS } = await import('../../../shared/dock-builtins.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

const schedule = { nextAt: 0, seconds: 90, snoozes: 2, snoozeAt: 0, prerollFree: 0 };
const said = [];
const told = [];
let refuse = '';
const no = () => { if (refuse) throw Object.assign(new Error(`Twitch: ${refuse}`), { why: refuse }); };
const fake = {
  adSchedule: async () => { no(); return { ...schedule }; },
  snoozeAds: async () => { no(); schedule.nextAt += 300_000; schedule.snoozes -= 1; return { nextAt: schedule.nextAt, snoozes: schedule.snoozes, snoozeAt: 0 }; },
  runAds: async (s) => { no(); return { seconds: s, retryAfter: 480 }; },
  say: async (text) => { said.push(text); },
};
const onEvent = (e) => { if (String(e?.type).startsWith('ad_')) told.push(e); };
const wasLive = twitchLive();
const kept = ads.getAds();
const live = (value) => bus.emit(EVENTS.STAT, { key: 'twitchLive', value });

const G = {};
try {
  ads.initAdBreaks();
  ads._test.use(fake);
  ads._test.reset();

  bus.on(EVENTS.TRIGGER, onEvent);
  live(false);
  ads.setAds(cleanAds({}));

  // Off: nothing is asked for or known.
  G.off = { ...ads._test.state() };

  // Live, with ads a minute and a bit away, and every line on.
  ads.setAds({ warnSeconds: 60, soon: { chat: true, message: 'En {time}, {duration}' }, started: { chat: true, message: 'Van {duration}' }, ended: { chat: true, message: 'Ya' } });
  schedule.nextAt = Date.now() + 60_400;
  live(true);
  await wait(30);
  G.known = { ...ads._test.state() };
  await wait(600);
  G.warned = { said: [...said], told: told.map((e) => [e.type, e.data]) };
  // The same ads are not announced twice, though Twitch's time moved a little.
  schedule.nextAt += 2_000;
  await ads.ask();
  await wait(60);
  G.once = said.length;

  // They begin, and are counted down from what Twitch said.
  bus.emit('twitch:ads', { seconds: 90, startedAt: Date.now() - 2_000, automatic: true });
  G.running = structuredClone(ads._test.state());
  // Their end is counted here: Twitch never tells of it.
  bus.emit('twitch:ads', { seconds: 1, startedAt: 0, automatic: false });
  schedule.nextAt = Date.now() + 1_800_000;
  await wait(1_100);
  G.after = { said: said.slice(1), told: told.slice(1).map((e) => e.type), state: { ...ads._test.state() } };

  // Put off: the time moves and so does the warning.
  said.length = 0; told.length = 0;
  schedule.nextAt = Date.now() + 70_000;
  await ads.ask();
  G.snoozed = await ads.snooze();
  G.snoozedState = { ...ads._test.state() };
  // Put off on Twitch itself, just before the warning: nothing is announced.
  schedule.nextAt += 300_000;
  await ads._test.warn();
  await wait(30);
  G.movedOnTwitch = said.length;

  // Refused: why, in words for chat and as a code for the screens.
  refuse = 'no_snoozes';
  G.refused = await ads.snooze();
  G.code = await ads.control({ op: 'ads_snooze' }).catch((e) => e.code);
  const steps = [];
  const services = { twitchAds: { snooze: ads.snooze, run: ads.runNow, whyNot: ads.whyNotAds }, twitch: { say: async (m) => { steps.push(m); } } };
  await runSteps([{ type: 'twitch_ads', config: { adOp: 'snooze' } }], { user: { name: 'Ana' }, command: { name: '!pausa' }, platform: 'twitch', chatId: 'x' }, services).catch(() => {});
  G.chat = [...steps];
  await runSteps([{ type: 'twitch_ads', config: { adOp: 'snooze' } }], { user: { name: 'Ana' }, platform: 'system' }, services).catch(() => {});
  G.quiet = steps.length;
  refuse = 'scope';
  await ads.ask();
  G.scope = { ...ads._test.state() };
  refuse = '';
  G.run = [await ads.runNow(90), await ads.runNow(9999)];

  // A try-out: on the layers, with nothing said and nothing set off.
  await ads.ask();
  said.length = 0; told.length = 0;
  ads.test();
  G.test = structuredClone(ads._test.state());
  ads.began({ seconds: 1 }, { test: true });
  G.testRunning = structuredClone(ads._test.state());
  await wait(1_100);
  G.testOver = { ...ads._test.state(), quiet: said.length + told.length };
  // Real ads during a try-out win.
  ads.test();
  bus.emit('twitch:ads', { seconds: 60, startedAt: 0, automatic: true });
  G.realWins = structuredClone(ads._test.state());
  live(false);
  live(true);
  ads.test();
  ads.began({ seconds: 20 }, { test: true });
  live(false);
  G.testCut = ads._test.state().test;
  G.gone = { ...ads._test.state() };
} catch (err) {
  G.error = err;
} finally {

  bus.off(EVENTS.TRIGGER, onEvent);
  ads.setAds(kept);
  ads._test.reset();
  ads._test.use(null);
  if (wasLive.live) live(true); else live(false);
}

test('ads are followed while live: the warning once, the countdown, and their end counted here', () => {
  if (G.error) throw G.error;
  assert.equal(G.off.nextAt, 0);
  assert.equal(G.known.seconds, 90);
  assert.ok(G.known.nextAt > Date.now() - 60_000);
  assert.deepEqual(G.warned.said, ['En 1 minuto, 1 minuto y 30 segundos']);
  assert.deepEqual(G.warned.told.map(([type]) => type), ['ad_soon']);
  assert.equal(G.warned.told[0][1].time, '1 minuto');
  assert.equal(G.once, 1, 'the same ads were announced twice');
  assert.equal(G.running.running.endsAt - G.running.running.startedAt, 90_000);
  assert.ok(G.running.running.startedAt < Date.now(), 'counted from Twitch’s own time');
  assert.deepEqual(G.after.told, ['ad_started', 'ad_started', 'ad_ended']);
  assert.equal(G.after.said.at(-1), 'Ya');
  assert.equal(G.after.state.running, null);
  assert.ok(G.after.state.nextAt > Date.now() + 1_000_000, 'the next ones were not asked for');
});

test('ads are put off, and one put off on Twitch is not announced', () => {
  assert.equal(G.snoozed.ok, true);
  assert.equal(G.snoozedState.snoozes, 1);
  assert.ok(G.snoozedState.nextAt > Date.now() + 300_000);
  assert.equal(G.movedOnTwitch, 0);
});

test('an ads request that Twitch refuses says why: in chat to who asked there, as a code to the screens', () => {
  assert.equal(G.refused.why, 'no_snoozes');
  assert.equal(G.code, 'no_snoozes');
  assert.equal(G.chat.length, 1);
  assert.ok(G.chat[0].includes('@Ana') && G.chat[0].includes('pospuestas'), G.chat[0]);
  assert.equal(G.quiet, 1, 'an action nobody asked for in chat spoke there');
  assert.equal(G.scope.error, 'scope');
  assert.equal(G.scope.nextAt, 0);
  assert.deepEqual(G.run.map((r) => r.seconds), [90, 30], 'a length Twitch does not have is the shortest');
});

test('trying the ads countdown says nothing in chat and sets nothing off, and real ads win over it', () => {
  assert.equal(G.test.test, true);
  assert.ok(G.test.nextAt > Date.now() - 5_000);
  assert.equal(G.testRunning.running.seconds, 1);
  assert.equal(G.testOver.test, false);
  assert.equal(G.testOver.quiet, 0);
  assert.equal(G.realWins.test, false);
  assert.equal(G.realWins.running.seconds, 60);
  assert.equal(G.testCut, false, 'the stream ending left the try-out on, and no ads would be followed again');
  assert.equal(G.gone.running, null, 'the stream went off with ads still counted');
});

test('the ads settings and the layer keep within bounds, and the layer shows only near or during ads', () => {
  const s = cleanAds({ warnSeconds: 3, soon: { chat: 'yes', message: 'x'.repeat(2000) } });
  assert.deepEqual([s.warnSeconds, s.soon.chat, s.soon.message.length, s.ended.chat], [15, false, 1000, false]);
  assert.equal(cleanAds({ started: { chat: true } }, s).soon.message.length, 1000, 'a change to one line lost another');
  assert.equal(saidSeconds(61), '1 minuto y 1 segundo');
  const now = 1_000_000;
  const at = (a, c = {}) => adLayerNow({ nextAt: 0, running: null, ...a }, c, now);
  assert.equal(at({}), null);
  assert.equal(at({ nextAt: now + 61_000 }), null);
  assert.deepEqual(at({ nextAt: now + 30_000 }), { state: 'soon', seconds: 30, part: 0.5 });
  assert.equal(at({ nextAt: now + 30_000 }, { soonSeconds: 0 }), null);
  assert.deepEqual(at({ running: { startedAt: now - 30_000, endsAt: now + 30_000 } }), { state: 'running', seconds: 30, part: 0.5 });
  assert.equal(at({ running: { startedAt: now - 30_000, endsAt: now + 30_000 } }, { showRunning: false }), null);
  assert.equal(at({ running: { startedAt: now - 30_000, endsAt: now - 1 } }), null);
  assert.equal(cleanAdLayer({ soonSeconds: '' }).soonSeconds, 60);
  assert.ok(LAYER_TYPES.includes('adbreak'));
  const [layout] = normaliseLayouts([{ id: 'l', name: 'L', layers: [{ type: 'adbreak', config: { soonText: ' Ya casi ', soonSeconds: 9999, junk: 1 } }] }]);
  assert.deepEqual(layout.layers[0].config, { soonText: 'Ya casi', runningText: '', soonSeconds: 600, showRunning: true });
});

test('ads are wired: the moments, the dock button, the backup, the login, and a moderator may put off but not run', () => {
  for (const m of ['ad_soon', 'ad_started', 'ad_ended']) assert.ok(MOMENTS.includes(m), m);
  assert.ok(DOCK_BUILTINS.some((b) => b.id === 'twitch_ads_snooze' && b.op === 'ads_snooze'));
  assert.ok(read('../engine/backup.js').includes("{ name: 'ad_breaks' }"));
  const login = read('../../web/hooks/useStreamSystem.ts');
  for (const scope of ['channel:read:ads', 'channel:manage:ads', 'channel:edit:commercial', 'channel:manage:redemptions']) assert.ok(login.includes(`'${scope}'`), `the login does not ask for ${scope}`);
  const ws = read('../api/ws.js');
  assert.ok(/\[C2S\.TWITCH_EXTRAS\]: \['ads_run'\]/.test(ws));
  assert.ok(read('../platforms/twitch.js').includes("'channel.ad_break.begin'"));
  assert.ok(read('../../web/components/CanvasStage.tsx').includes("case 'adbreak':"));
});
