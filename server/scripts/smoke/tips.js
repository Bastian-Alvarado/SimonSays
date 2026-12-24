/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: tips from Ko-fi, StreamElements and Streamlabs
 * (server/engine/tips.js, shared/tips.js) — Ko-fi's through the community
 * page's own program, the other two from pretend services that talk as
 * theirs do.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { SCRIPT_URL, assert, bus, engine, EVENTS, fs, test } from './harness.js';

const tips = await import('../../engine/tips.js');
const tags = await import('../../engine/tags.js');
const { creditOf } = await import('../../engine/credits.js');
const { eventsLine } = await import('../../engine/recap.js');
const { buildTestEvent, CONDITION_FIELDS, ALERT_TYPES } = await import('../../engine/alerts.js');
const goals = await import('../../engine/goals.js');
const community = await import('../../engine/community.js');
const { getSpeechSettings } = await import('../../engine/speech.js');
const { collection } = await import('../../core/store.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');
const { EXCLUDED, MANIFEST } = await import('../../engine/backup.js');
const { addToTotals, emptyTotals, isViewerEvent, kindOf, readMoney } = await import('../../../shared/viewer-events.js');
const { cleanTips, DEFAULT_TIPS, moneyText, TIP_SERVICES } = await import('../../../shared/tips.js');
const { says } = await import('../../../shared/platforms.js');
const { config } = await import('../../config.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const until = async (ok, ms = 8000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => { setTimeout(r, 15); }); return ok(); };
const codeOf = (fn) => { try { fn(); return 'allowed'; } catch (err) { return err.code; } };

const stores = ['tips_settings', 'tips_keys', 'tips_total', 'tags', 'speech_settings', 'community_settings', 'event_totals'].map((n) => collection(n));
const kept = stores.map((s) => JSON.parse(JSON.stringify(s.get())));
const heard = [];
const listen = (e) => { if (e.type === 'tip_cheer') heard.push(e); };
bus.on(EVENTS.EVENT, listen);
const got = () => heard.splice(0).map((e) => [e.platform, e.user, e.data.amount, e.data.message]);
const T = {};

// ------------------------------------------------------------ Ko-fi, by the door

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const port = await freePort();
const post = (body, headers = { 'content-type': 'application/x-www-form-urlencoded' }, method = 'POST') => new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port, path: '/kofi', method, headers, agent: false }, (res) => {
    let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => resolve([res.statusCode, text]));
  });
  req.on('error', () => resolve([0, '']));
  req.end(body);
});
const KEY = 'made-up-kofi-token';
let n = 0;
const kofi = (more = {}) => { n += 1; return { verification_token: KEY, message_id: `m-${n}`, timestamp: '2026-12-23T20:00:00Z', type: 'Donation', is_public: true, from_name: 'Ana', message: 'suerte', amount: '3.00', url: 'https://ko-fi.com/x', email: 'secret@example.com', currency: 'USD', is_subscription_payment: false, kofi_transaction_id: `tx-${n}`, shipping: { street_address: 'Calle Secreta 1' }, ...more }; };
const form = (d) => new URLSearchParams({ data: typeof d === 'string' ? d : JSON.stringify(d) }).toString();

collection('tips_total').set({ byCurrency: {}, seen: [], last: {}, since: 0 });
collection('speech_settings').set({ ...getSpeechSettings(), words: ['zopenco'] });
T.noPage = (tips.control({ op: 'key', service: 'kofi', key: ` ${KEY} ` })).services.kofi;
await community.setSettings({ enabled: true, port, address: 'comunidad.example.com' });
await until(() => community.getState().status === 'open');
T.open = tips.view().services.kofi.status;
T.address = tips.view().address;
T.first = [await post(form(kofi())), got()];
T.twice = [await post(form(kofi({ message_id: 'm-1' }))), got()];
T.badToken = [await post(form(kofi({ verification_token: 'another' }))), await post(form(kofi({ verification_token: undefined }))), await post(form(kofi({ verification_token: { $ne: 1 } }))), got()];
T.notKofi = [await post(form('not json')), await post('x=1'), await post(JSON.stringify(kofi()), { 'content-type': 'application/json' }), await post(form(kofi({ message: 'x'.repeat(40_000) }))), await post(undefined, {}, 'GET'), got()];
T.hidden = [await post(form(kofi({ is_public: false, from_name: 'Reservada', message: 'no lo digas' }))), got()];
T.shopOff = [await post(form(kofi({ type: 'Shop Order' }))), got()];
tips.control({ op: 'settings', settings: { shop: true } });
T.shopOn = [await post(form(kofi({ type: 'Shop Order', message: null }))), got()];
T.words = [await post(form(kofi({ message: 'eres un ZOPENCO', from_name: 'Zopenco' }))), await post(form(kofi({ message: 'mira\nhttps://malo.example/x esto', from_name: 'Be\u0000a https://malo.example' }))), got()];
tips.control({ op: 'settings', settings: { messages: false } });
T.quiet = [await post(form(kofi())), got()];
tips.control({ op: 'settings', settings: { messages: true } });
T.nonsense = [await post(form(kofi({ amount: 'mucho' }))), await post(form(kofi({ amount: '-5' }))), await post(form(kofi({ currency: '<b>' }))), await post(form(kofi({ message_id: '', kofi_transaction_id: '' }))), got()];
const before = tips.view().total;
const lastBefore = tips.view().services.kofi.last;
tips.control({ op: 'test' });
T.ours = [tips.view().services.kofi.last === lastBefore, heard.splice(0).length, tips.view().total];
T.testTip = [await post(form(kofi({ kofi_transaction_id: '00000000-1111-2222-3333-444444444444' }))), heard.splice(0).map((e) => e.data.test), before, tips.view().total];
T.total = tips.view().total;
T.stat = tags.getStats().tipsTotal;
tips.control({ op: 'settings', settings: { on: { kofi: false } } });
T.off = [await post(form(kofi())), got()];
T.stored = JSON.stringify([collection('tips_total').get(), collection('tips_settings').get(), collection('viewer_events').get()]);
T.shown = JSON.stringify(tips.snapshot());
await community.setSettings({ enabled: false });
T.closed = tips.view().services.kofi.status;

// ------------------------------------------------------------ the two that are listened to

const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
await new Promise((r) => { server.on('listening', r); });
const calls = [];
const lines = [];
const heardFrom = [];
server.on('connection', (ws) => { lines.push(ws); ws.on('message', (m) => heardFrom.push(String(m))); });
tips._test.use({ connect: (url) => { calls.push(url); return new WebSocket(`ws://127.0.0.1:${server.address().port}`); }, retryMs: [30, 30], quietMs: 600, moveAfterMs: 0 });
const status = (id) => tips.view().services[id].status;

tips.control({ op: 'key', service: 'streamelements', key: 'aaa.bbb.ccc' });
await until(() => heardFrom.length === 1);
T.seAsks = [calls.at(-1), JSON.parse(heardFrom[0])];
T.seBefore = status('streamelements');
const se = (m) => lines.at(-1).send(JSON.stringify(m));
se({ type: 'response', nonce: 'tips', data: { topic: 'channel.tips' } });
await until(() => status('streamelements') === 'on');
T.seOn = status('streamelements');
const seTip = (id, more = {}, gift = {}) => ({ id: `e-${id}`, type: 'message', topic: 'channel.tips', data: { _id: id, provider: 'paypal', status: 'success', approved: 'allowed', donation: { user: { username: 'Beto', email: 'secret@example.com' }, message: 'hola', amount: 10.5, currency: 'EUR', ...gift }, ...more } });
for (const m of [seTip('a'), seTip('a'), seTip('b', { approved: 'pending' }), seTip('c', { approved: 'denied' }), seTip('d', { status: 'refunded' }), seTip('e', {}, { user: null, message: null }), { type: 'message', topic: 'channel.follow', data: {} }]) se(m);
lines.at(-1).send('not json');
await until(() => heard.length >= 3);
T.seTips = got();
const had = calls.length;
await new Promise((r) => { setTimeout(r, 5); });
se({ type: 'reconnect', data: { reconnect_token: 'x' } });
await until(() => calls.length > had && heardFrom.length === 2);
T.seBack = calls.slice(had);
se({ type: 'response', error: 'err_already_subscribed' });
await until(() => status('streamelements') === 'on');
T.seStill = status('streamelements');
se({ type: 'response', error: 'err_unauthorized', data: { message: 'bad token' } });
await until(() => status('streamelements') === 'refused');
const then = calls.length;
await new Promise((r) => { setTimeout(r, 120); });
T.seRefused = [status('streamelements'), calls.length - then];
tips.control({ op: 'key', service: 'streamelements', key: 'overlaytoken123' });
await until(() => heardFrom.length === 3);
T.seKind = JSON.parse(heardFrom[2]).data.token_type;
T.forgot = tips.control({ op: 'key', service: 'streamelements', key: '' }).services.streamelements;

heardFrom.length = 0; const slFrom = lines.length;
tips.control({ op: 'key', service: 'streamlabs', key: 'made&up=token' });
await until(() => lines.length > slFrom);
T.slUrl = calls.at(-1);
const sl = (text) => lines.at(-1).send(text);
sl('0{"sid":"x","pingInterval":5000,"pingTimeout":5000}'); sl('40'); sl('2probe');
await until(() => status('streamlabs') === 'on' && heardFrom.length);
T.slOn = [status('streamlabs'), heardFrom[0]];
const event = (e) => sl(`42${JSON.stringify(['event', e])}`);
event({ type: 'donation', message: [{ id: 96164121, name: 'Caro', amount: '13.37', formatted_amount: '$13.37', message: 'vamos', currency: 'USD' }], event_id: 'evt' });
event({ type: 'donation', message: [{ id: 96164121, name: 'Caro', amount: '13.37', message: 'vamos', currency: 'USD' }] });
event({ type: 'bits', for: 'twitch_account', message: [{ id: 1, name: 'X', amount: '100', currency: 'USD' }] });
event({ type: 'donation', message: [{ id: 5, name: 'Test', amount: 1, message: '', currency: 'USD', isTest: true }] });
sl('42["other",{}]'); sl('42{broken');
await until(() => heard.length >= 2);
T.slTips = [heard.map((e) => Boolean(e.data.test)), got()];
const quietFrom = calls.length;
// Nothing said for a while: taken as dead, and called again.
await until(() => calls.length > quietFrom);
T.slDead = calls.length > quietFrom;
await until(() => lines.length > slFrom + 1);
sl('44"unauthorized"');
await until(() => status('streamlabs') === 'refused');
T.slRefused = status('streamlabs');
tips.control({ op: 'key', service: 'streamlabs', key: '' });

// ------------------------------------------------------------ the goal's number

tips.control({ op: 'settings', settings: { currency: 'EUR' } });
T.euros = [tips.view().total, tags.getStats().tipsTotal];
tips.receive('kofi', { id: 'big', name: 'A', amount: 1_200_000, currency: 'COP' });
tips.control({ op: 'settings', settings: { currency: 'COP' } }); T.pesos = tips.view().total; tips.control({ op: 'settings', settings: { currency: 'EUR' } });
tips.control({ op: 'total', value: '0' });
T.zero = tips.view().total;
const reached = [];
const onReached = (e) => { if (e.type === 'goal_reached') reached.push(e.data); };
bus.on(EVENTS.TRIGGER, onReached);
goals.initGoals(() => ({ bars: [{ items: [{ id: 'g1', type: 'goal', text: 'Micro', goalSource: 'tips', goalTarget: 20 }] }], layouts: [], stream: null }));
tips.receive('kofi', { id: 'goal-1', name: 'A', amount: 15, currency: 'EUR' });
await new Promise((r) => { setImmediate(() => setImmediate(r)); });
T.goalNot = reached.length;
tips.receive('kofi', { id: 'goal-2', name: 'A', amount: 5, currency: 'EUR' });
await until(() => reached.length);
T.goal = reached.map((d) => [d.name, d.value, d.source]);
tips.control({ op: 'settings', settings: { currency: 'JPY' } }); tips.control({ op: 'settings', settings: { currency: 'EUR' } });
await new Promise((r) => { setTimeout(r, 30); });
T.goalAgain = reached.length;
bus.off(EVENTS.TRIGGER, onReached);
heard.length = 0;
T.codes = [codeOf(() => tips.control({ op: 'total', value: 'x' })), codeOf(() => tips.control({ op: 'total', value: -1 })), codeOf(() => tips.control({ op: 'key', service: 'paypal', key: 'abcdefghij' })), codeOf(() => tips.control({ op: 'key', service: '__proto__', key: 'abcdefghij' })), codeOf(() => tips.control({ op: 'key', service: 'kofi', key: 'two words' }))];
collection('tips_total').set({ byCurrency: {}, seen: [], last: {}, since: 0 }); tips.control({ op: 'settings', settings: { currency: '' } });
T.noCurrency = [codeOf(() => tips.control({ op: 'total', value: 5 })), tips.view().total];

// ------------------------------------------------------------ who is latest and biggest

const tag = (type, data, user = 'Q') => { tags.applyEvent({ type, platform: 'x', user, data, timestamp: Date.now() }); const t = tags.getTags(); return [t.latestDonation?.user, t.topDonation?.user]; };
collection('tags').set({ ...collection('tags').get(), latestDonation: null, topDonation: null });
const file = () => fs.readFileSync(path.join(config.dataDir, 'tags', 'latestDonation.txt'), 'utf8');
tag('tip_cheer', { amount: '$1.00', value: 1, currency: 'USD' }, 'uno'); T.file = [file()]; tag('twitch_cheer', { bits: 7 }, 'siete'); T.file.push(file());
collection('tags').set({ ...collection('tags').get(), latestDonation: null, topDonation: null });
T.tags = [tag('twitch_cheer', { bits: 300 }, 'bits3'), tag('tip_cheer', { amount: '$5.00', value: 5, currency: 'USD' }, 'five'), tag('twitch_cheer', { bits: 400 }, 'bits4'), tag('youtube_cheer', { amount: 'MX$50.00', value: 50, currency: 'MXN' }, 'pesos'), tag('tip_cheer', { amount: '$99.00', value: 99, currency: 'USD', test: true }, 'tried')];

server.close(); for (const ws of server.clients) ws.terminate();
tips.stopTips();
tips._test.use({ quietMs: 90_000 });
bus.off(EVENTS.EVENT, listen);
stores.forEach((s, i) => s.set(kept[i]));
goals.initGoals(() => ({ bars: [], layouts: [], stream: null }));

test('a Ko-fi tip comes in by the community page, once, and only with Ko-fi\'s token', () => {
  assert.deepEqual([T.noPage.status, T.noPage.hasKey, T.open, T.address, T.closed], ['no_page', true, 'on', 'comunidad.example.com', 'off']);
  assert.deepEqual(T.first, [[200, ''], [['kofi', 'Ana', '$3.00', 'suerte']]]);
  assert.deepEqual(T.twice, [[200, ''], []], 'the same one sent again is told it arrived, and is not told twice');
  assert.deepEqual(T.badToken, [[403, ''], [403, ''], [403, ''], []]);
  assert.deepEqual([T.notKofi.slice(0, 5).map((r) => r[0]), T.notKofi[5]], [[403, 400, 400, 400, 404], []]);
  assert.deepEqual(T.off, [[404, ''], []], 'switched off, there is nothing at that address');
});

test('what somebody marked private, or the streamer blocked, does not go on stream; nor their e-mail or address, anywhere', () => {
  assert.deepEqual(T.hidden[1], [['kofi', 'Alguien', '$3.00', '']]);
  assert.deepEqual(T.words[2], [['kofi', 'Alguien', '$3.00', ''], ['kofi', 'Be a', '$3.00', 'mira esto']]);
  assert.deepEqual(T.quiet[1], [['kofi', 'Ana', '$3.00', '']]);
  assert.ok(!/secret@|Calle Secreta|tx-\d|no lo digas|Reservada/.test(T.stored), 'kept only the name, the amount and the message');
  assert.ok(!T.shown.includes(KEY), 'the token never goes back to a screen');
});

test('shop orders only when asked for, nonsense never, and a test is shown but counted nowhere', () => {
  assert.deepEqual([T.shopOff[1], T.shopOn[1]], [[], [['kofi', 'Ana', '$3.00', '']]]);
  assert.deepEqual([T.shopOff[0][0], T.nonsense.slice(0, 4).map((r) => r[0]), T.nonsense[4]], [200, [200, 200, 200, 200], []], 'said to have arrived: refused, it would be sent again');
  assert.deepEqual(T.testTip.slice(1), [[true], T.testTip[2], T.testTip[2]]);
  assert.deepEqual(T.ours, [true, 1, T.testTip[2]], 'our own test says nothing of Ko-fi');
  assert.deepEqual([['CLP 5,000', 5000], ['¥1,000', 1000], ['CLP 1,500,000', 1500000], ['$1,234.50', 1234.5], ['1.234,56 €', 1234.56], ['5,50 €', 5.5], ['$5.00', 5]].map(([s, v]) => readMoney(s).value - v), [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([T.total, T.stat], [{ currency: 'USD', value: 18 }, 18]);
  const e = { type: 'tip_cheer', user: 'A', platform: 'kofi', data: { amount: '$5.00', value: 5 } };
  assert.deepEqual([isViewerEvent(e), kindOf(e.type)], [true, 'support']);
  const t = addToTotals(addToTotals(emptyTotals(), e), { ...e, data: { ...e.data, test: true } });
  assert.deepEqual([t.tipCount, t.tips], [1, { $: 5 }]);
  assert.equal(eventsLine(t), '1 propina', 'the recap in Discord says how many, not how much');
  assert.deepEqual(creditOf(e), [['tips', 'kofi:a', 'A', 0]]);
  assert.deepEqual([creditOf({ ...e, user: 'Alguien' }), creditOf({ ...e, data: { test: true } })], [[], []]);
});

test('StreamElements is asked for tips only, says them once, and a wrong token is not tried again and again', () => {
  assert.deepEqual(T.seAsks, ['wss://astro.streamelements.com/', { type: 'subscribe', nonce: 'tips', data: { topic: 'channel.tips', token: 'aaa.bbb.ccc', token_type: 'jwt' } }]);
  assert.deepEqual([T.seBefore, T.seOn, T.seKind], ['connecting', 'on', 'apikey']);
  assert.deepEqual(T.seTips, [['streamelements', 'Beto', '€10.50', 'hola'], ['streamelements', 'Beto', '€10.50', ''], ['streamelements', 'Alguien', '€10.50', '']]);
  assert.deepEqual([T.seBack, T.seStill], [['wss://astro.streamelements.com/?reconnect_token=x'], 'on']);
  assert.deepEqual(T.seRefused, ['refused', 0]);
  assert.deepEqual([T.forgot.status, T.forgot.hasKey], ['off', false]);
});

test('Streamlabs is heard in its own old way: its donations, and nothing the platforms already tell', () => {
  assert.equal(T.slUrl, 'wss://sockets.streamlabs.com/socket.io/?token=made%26up%3Dtoken&EIO=3&transport=websocket');
  assert.deepEqual(T.slOn, ['on', '3probe']);
  assert.deepEqual(T.slTips, [[false, true], [['streamlabs', 'Caro', '$13.37', 'vamos'], ['streamlabs', 'Test', '$1.00', '']]]);
  assert.deepEqual([T.slDead, T.slRefused], [true, 'refused']);
  assert.ok(!/log\.\w+\([^\n]*(url|keyOf|err\.message\)\);)/.test(read('../engine/tips.js').replace(/could not read what it sent.*/g, '')), 'an address with the token in it could reach the log');
});

test('a goal can count tips, in one currency, and be started over', () => {
  assert.deepEqual(T.euros, [{ currency: 'EUR', value: 31.5 }, 31.5]);
  assert.deepEqual(T.zero, { currency: 'EUR', value: 0 });
  assert.deepEqual([T.goalNot, T.goal, T.goalAgain], [0, [['Micro', 20, 'tips']], 1], 'looking at another currency and back is not reaching it again');
  assert.deepEqual(T.pesos, { currency: 'COP', value: 1_200_000 });
  assert.deepEqual(T.codes, ['tips_bad_total', 'tips_bad_total', 'tips_unknown', 'tips_unknown', 'tips_bad_key']);
  assert.deepEqual(T.noCurrency, ['tips_no_currency', { currency: '', value: 0 }]);
  for (const f of ['../engine/index.js', '../engine/layouts.js']) assert.ok(read(f).includes("'tiktokLikes', 'tips']"));
  assert.ok(read('../../web/components/GoalLayerPanel.tsx').includes("{ value: 'tips'") && read('../../web/components/GoalBar.tsx').includes('Math.floor(stats.tipsTotal)'));
});

test('the biggest donation compares bits and money by what they are worth', () => {
  assert.deepEqual(T.tags, [['bits3', 'bits3'], ['five', 'five'], ['bits4', 'five'], ['pesos', 'five'], ['pesos', 'five']]);
  assert.deepEqual(T.file, ['uno $1.00', 'siete 7 BITS'], 'the currency is not said twice');
});

test('tips are an alert, a trigger and a line everywhere events are, and only the streamer has the keys', () => {
  assert.ok(ALERT_TYPES.includes('tip_cheer') && CONDITION_FIELDS.find((f) => f.field === 'value').types.includes('tip_cheer'));
  const e = buildTestEvent({ type: 'tip_cheer' });
  assert.deepEqual([e.platform, e.data.amount, says('kofi', 'tip'), says('kofi', 'follower')], ['kofi', '$5.00', 'una propina', 'seguidor']);
  for (const f of ['components/EventFeed.tsx', 'components/Omnibar.tsx', 'components/TallOmnibar.tsx', 'components/ChatMessageRow.tsx']) assert.ok(read(`../../web/${f}`).includes("case 'tip_cheer'"), f);
  for (const f of ['components/views/ActionsView.tsx', 'components/views/AlertsView.tsx', 'components/VariablePicker.tsx', 'types.ts']) assert.ok(read(`../../web/${f}`).includes('tip_cheer'), f);
  const words = read('../../web/constants.ts');
  for (const k of ['tipsTitle', 'tipsHint', ...['Kofi', 'Streamelements', 'Streamlabs'].flatMap((s) => [`tips${s}Key`, `tips${s}Where`]), ...['Off', 'NoKey', 'NoPage', 'Connecting', 'Waiting', 'On', 'Refused'].map((s) => `tipsStatus${s}`), 'refuseTipsBadKey', 'refuseTipsBadTotal', 'refuseTipsNoCurrency', 'refuseTipsUnknown', 'triggerTip', 'alertTypeTipCheer', 'eventLineTip', 'chatEventTip', 'omnibarEventTip']) assert.equal((words.match(new RegExp(`^ +${k}: `, 'gm')) || []).length, 2, k);
  const may = (role) => mayAsk({ role, userId: '1' }, C2S.TIPS, { op: 'key' });
  assert.deepEqual([may('owner'), may('mod'), may('page')].map(Boolean), [true, false, false]);
  const ws = read('../api/ws.js');
  assert.ok(/PAGE_HIDDEN = \[[^\]]*'tips'/.test(ws) && ws.includes("if ('tips' in payload) payload = { ...payload, tips: null };"));
  assert.ok(EXCLUDED.includes('tips_keys') && ['tips_settings', 'tips_total'].every((x) => MANIFEST.some((m) => m.name === x)));
  assert.deepEqual(cleanTips({ on: { kofi: 'yes', other: true }, currency: ' mxn ', shop: 1 }), { ...DEFAULT_TIPS, currency: 'MXN' });
  assert.deepEqual([moneyText(5, 'USD'), moneyText(100, 'MXN'), moneyText('x', 'USD'), TIP_SERVICES.length], ['$5.00', 'MX$100.00', '$0.00', 3]);
  assert.equal(typeof engine.store.tips, 'function');
});
