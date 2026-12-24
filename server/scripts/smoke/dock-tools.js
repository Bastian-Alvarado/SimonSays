/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: what the second dock audit added (2026-12-23). Links in chat
 * that are looked at before they are opened.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, fs, test } from './harness.js';
import { linkOf, splitLinks } from '../../../shared/chat-links.js';
import { filterLines, mentionsYou } from '../../../shared/chat-filter.js';
import { DEVICE_DEFAULT, cleanDevice, moveTab, orderTabs, shownTabs, sizedChat } from '../../../shared/dock-device.js';

const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8').split('\r\n').join('\n');
const APP = read('../../web/App.tsx');
const LINE = read('../../web/components/ChatLine.tsx');
const ROW = read('../../web/components/ChatMessageRow.tsx');

// ------------------------------------------------------- links in chat

const hosts = (text) => splitLinks(text).filter((p) => p.link).map((p) => p.host);

test('a link in chat is found as people write it, and the text around it is kept', () => {
  assert.deepEqual(hosts('mira https://youtu.be/abc?t=3, vale'), ['youtu.be']);
  assert.deepEqual(hosts('clips.twitch.tv/Abc y www.a.com.'), ['clips.twitch.tv', 'a.com']);
  assert.deepEqual(hosts('(twitch.tv/ana) t.me/ana'), ['twitch.tv', 't.me']);
  for (const text of ['mira https://youtu.be/abc?t=3, vale', '(twitch.tv/ana)', 'nada', '']) {
    assert.equal(splitLinks(text).map((p) => p.link || p.text).join(''), text, 'words were lost');
  }
});

test('words with a dot are not links, nor is anything that is not a web page', () => {
  for (const text of ['vale.me voy', 'gracias.es que no', 'hola.que tal', '1.5', 'ana@gmail.com', 'a.b.c', 'javascript:alert(1)', 'file:///c:/x', 'https://localhost/x', 'data:text/html,hola']) {
    assert.deepEqual(hosts(text), [], text);
  }
});

test('the site shown is the one it goes to, whatever is written in front', () => {
  assert.equal(linkOf('https://twitch.tv@evil.com/x').host, 'evil.com');
  assert.equal(linkOf('https://twitch.tv@evil.com/x').href, 'https://evil.com/x');
  // A Cyrillic a: the real name shows, rather than one that reads "paypal".
  assert.equal(linkOf('https://p\u0430ypal.com').host, 'xn--pypal-4ve.com');
});

test('a link is pressed only in the dock, and shown before it is opened', () => {
  assert.ok(LINE.includes('onLink={(link) => does.current.link(link)}') && APP.includes('link: setLinkFor,'));
  assert.ok(ROW.includes('const drawLink = onLink ?'), 'a chat with nobody to press it draws links');
  assert.ok(!read('../../web/components/CanvasStage.tsx').includes('onLink'), 'the chat on stream has links');
  const card = read('../../web/components/LinkCard.tsx');
  assert.ok(card.includes('target="_blank" rel="noopener noreferrer nofollow"') && card.includes('data-link-card-host>{link.host}'));
  assert.ok(!/fetch\(|<img/.test(card), 'looking at a link asks its site for something');
});

// ------------------------------------------- what waits on the Chat tab

test('messages AutoMod holds and rewards redeemed are counted on the Chat tab while another tab is open', () => {
  assert.ok(APP.includes("const toDecide = ((system.data as any).automodHeld || []).length + ((system.data as any).channelRewards?.queue || []).length;"));
  assert.ok(APP.includes('icon: MessageSquare, count: toDecide }') && APP.includes("(x.id === 'chat' && panel === 'chat' ? { ...x, count: 0 } : x)"), 'counted beside the very boxes it counts, or not at all');
});

// ------------------------------------------------- messages that name you

test('a message that names you stands out; an event, a bot and you yourself do not', () => {
  const you = { names: ['i_might_be_a_bot', 'Simón'] };
  const line = (msg, more = {}) => ({ msg, platform: 'twitch', ...more });
  assert.equal(mentionsYou(line('oye @i_might_be_a_bot mira'), you), true);
  assert.equal(mentionsYou(line('simon jaja'), you), true, 'an accent made it another name');
  assert.equal(mentionsYou(line('simonetta'), you), false);
  assert.equal(mentionsYou(line('simon', { isEvent: true }), you), false);
  assert.equal(mentionsYou(line('simon', { isBot: true }), you), false);
  assert.equal(mentionsYou(line('simon', { isBroadcaster: true }), you), false);
  assert.equal(mentionsYou(line('ana?', { isBroadcaster: true }), { names: ['ana'], isMod: true }), true, 'the streamer talking to a moderator');
  // The filter goes by the same rule.
  assert.equal(filterLines([line('simon'), line('otra'), line('simon', { isBot: true })], { platform: '', kind: 'mentions' }, you).length, 1);
});

test('the sound is off until asked for, only in the dock, and only for what arrives', () => {
  const hook = read('../../web/hooks/useMentions.ts');
  assert.ok(APP.includes("sound: mode === 'dock' && device.sound"));
  assert.ok(hook.includes('const seen = useRef(Date.now());') && hook.includes('if (!sound || Date.now() - played.current < QUIET_MS) return;'));
  assert.ok(LINE.includes('was.mentioned === now.mentioned'), 'a line already drawn never starts to stand out');
});

// ------------------------------------------------- choices of this device

const tabs = (...ids) => ids.map((id) => ({ id }));
const idsOf = (list) => list.map((x) => x.id).join(' ');
const ALL = tabs('chat', 'actions', 'plan', 'questions', 'events', 'songs');

test('tabs go in the chosen order and hidden ones leave, but never all of them', () => {
  const d = (more) => cleanDevice({ ...DEVICE_DEFAULT, ...more });
  assert.equal(idsOf(shownTabs(ALL, d({}))), 'chat actions plan questions events songs');
  assert.equal(idsOf(shownTabs(ALL, d({ order: ['events', 'chat', 'actions', 'plan', 'questions', 'songs'], hidden: ['plan', 'songs'] }))), 'events chat actions questions');
  assert.equal(idsOf(shownTabs(ALL, d({ hidden: ALL.map((x) => x.id) }))), idsOf(ALL), 'a dock with nothing in it');
  assert.equal(idsOf(shownTabs(tabs('chat'), d({ hidden: ['chat'] }))), 'chat', 'hidden while the others are away');
});

test('a tab nobody has placed keeps its neighbour, and one that is away keeps its place', () => {
  // Songs only shows with Spotify connected; a later version may bring a tab.
  assert.equal(idsOf(orderTabs(tabs('chat', 'new', 'actions'), ['actions', 'chat'])), 'actions chat new');
  assert.equal(idsOf(orderTabs(tabs('new', 'chat', 'actions'), ['actions', 'chat'])), 'new actions chat');
  assert.deepEqual(moveTab(tabs('chat', 'actions', 'plan'), [], 'plan', -1), ['chat', 'plan', 'actions']);
  assert.deepEqual(moveTab(tabs('chat', 'actions'), [], 'chat', -1), ['chat', 'actions'], 'moved off the end');
});

test('the text size is this device\'s, on top of the shared one, and whatever was stored is usable', () => {
  const chat = { fontSize: 14, usernameFontSize: 12, emoteSize: 24, theme: 'x' };
  assert.equal(sizedChat(chat, 100), chat, 'a new object each time draws the whole chat again');
  assert.deepEqual(sizedChat(chat, 150), { fontSize: 21, usernameFontSize: 18, emoteSize: 36, theme: 'x' });
  assert.deepEqual(cleanDevice(null), { ...DEVICE_DEFAULT });
  assert.deepEqual(cleanDevice({ order: 'chat', hidden: [1, 'plan', 'plan'], first: 4, text: 9000, mention: 0, sound: 'yes' }), { order: [], hidden: ['plan'], first: '', text: 200, mention: true, sound: false });
  assert.ok(APP.includes("mode === 'dock' ? sizedChat(system.settings, device.text) : system.settings"), 'the stream\'s chat grew with it');
});

test('the panel: this browser only, at least one tab stays, and a tab that is hidden is not the one it opens on', () => {
  const panel = read('../../web/components/DockDevice.tsx');
  assert.ok(APP.includes('localStorage.setItem(DEVICE_KEY, JSON.stringify(next))') && APP.includes("mode === 'dock' ? shownTabs(ALL_TABS, device) : ALL_TABS"));
  assert.ok(APP.includes('if (device.first) return device.first;'));
  const below = read('../../web/components/DockBelow.tsx');
  assert.ok(below.includes("choices.some((c) => c.id === chosen) ? chosen : choices[0]?.id ?? 'none'"), 'a hidden tab shows under the stream');
  assert.ok(panel.includes('disabled={!off && shown.length === 1}') && panel.includes("hidden.includes(device.first) ? { first: '' }"));
});

// ---------------------------------------------------- the dock under a finger

test('bigger buttons are for touch screens alone: the dock in OBS stays as it was', () => {
  const css = read('../../web/dock-touch.css').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  assert.ok(css.startsWith('@media (hover: none) and (pointer: coarse) {') && css.endsWith('}'));
  let deep = 0;
  for (const [i, c] of [...css].entries()) {
    if (c === '{') deep += 1;
    if (c === '}') { deep -= 1; assert.ok(deep > 0 || i === css.length - 1, 'rules outside the touch screens\' own'); }
  }
  assert.ok(!css.includes(':has('), 'the browser looks for it again at every message');
  const start = read('../../web/index.tsx');
  assert.ok(start.indexOf("'./dock-touch.css'") > start.indexOf("'./ss-minimal.css'"), 'the minimal style wins over it');
  for (const name of ['data-dock-clear', 'data-dock-emoji', 'data-dock-sender="bot"']) assert.ok(APP.includes(name) && css.includes(name.split('=')[0]), name);
});
