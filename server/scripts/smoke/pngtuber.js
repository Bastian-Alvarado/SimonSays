/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the PNGtuber — talking heard through the microphone in OBS,
 * faces pulled by actions, and the layer of your own pictures.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, fs, bus, EVENTS, engine, chat, settle, test } from './harness.js';
import { LAYER_TYPES, normaliseLayouts } from './backup-and-layouts.js';

const png = await import('../../engine/pngtuber.js');
const { pngtuberFaceNames } = await import('../../../shared/avatar.js');
const read = (path) => fs.readFileSync(new URL(path, SCRIPT_URL), 'utf8');

// OBS's InputVolumeMeters entry for one input: [magnitude, peak, input peak] per channel.
const meters = (name, mul) => [{ inputName: 'Desktop Audio', inputLevelsMul: [[0.9, 0.9, 0.9]] }, { inputName: name, inputLevelsMul: [[mul / 2, mul, mul], [mul / 3, mul / 2, mul / 2]] }];

const talkChanges = [];
bus.on(EVENTS.CONFIG, (c) => { if (c.key === 'micTalk') talkChanges.push({ ...c.value }); });

const cleaned = png.cleanMic({ inputName: '  Mic/Aux  ', threshold: -500, loud: 'x', holdMs: 99999 });
png.setMic({ inputName: 'Mic/Aux', threshold: -30, loud: -10, holdMs: 200 });
png.resetForTests();
talkChanges.length = 0;
const seen = [];
const at = (ms, mul) => { png.onMeters(meters('Mic/Aux', mul), ms); seen.push(png.snapshot().micTalk.talking); };
at(1000, 0.001); // -60 dB: quiet
at(1050, 0.1); //   -20 dB: talking
at(1100, 0.1); //   still talking: nothing new to say
at(1200, 0.001); // quiet, but within the hold
at(1350, 0.001); // past the hold: quiet
const afterQuiet = [...talkChanges];
at(1400, 0.5); //   -6 dB: loud
const loud = png.snapshot().micTalk;
png.onMeters(meters('Some other mic', 1), 1450);
const ignoringOthers = png.snapshot().micTalk;
at(2000, 0.001);

test('the microphone\'s level in OBS says when you talk, holding the mouth open between words', () => {
  assert.equal(Math.round(png.levelDb({ inputLevelsMul: [[1, 1, 1]] })), 0);
  assert.equal(Math.round(png.levelDb({ inputLevelsMul: [[0.05, 0.1, 0.1]] })), -20);
  assert.equal(png.levelDb({ inputLevelsMul: [] }), -100);
  assert.deepEqual(seen.slice(0, 5), [false, true, true, true, false]);
  // Only changes go out: talking, then quiet — not twenty messages a second.
  assert.deepEqual(afterQuiet, [{ talking: true, loud: false, soft: false }, { talking: false, loud: false, soft: false }]);
  assert.deepEqual(loud, { talking: true, loud: true, soft: false });
  assert.deepEqual(ignoringOthers, loud, 'another input changed the answer');
});

test('microphone settings are cleaned on the way in', () => {
  assert.deepEqual(cleaned, { inputName: 'Mic/Aux', threshold: -80, loud: -12, holdMs: 2000 });
  const obs = read('../platforms/obs.js');
  assert.ok(obs.includes('EventSubscription.InputVolumeMeters') && obs.includes("bus.emit('obs:meters'"), 'OBS is not asked for its levels');
  assert.ok(obs.includes('reidentify'), 'turning the microphone on needs a reconnect');
  assert.ok(read('../engine/backup.js').includes("name: 'pngtuber_mic'"), 'the microphone settings are not backed up');
});

// ---------------------------------------------------------------- faces

const faces = [];
bus.on(EVENTS.CONFIG, (c) => { if (c.key === 'avatarFace') faces.push(c.value); });
engine.store.saveCommand({
  id: 'cmd-face', name: 'Face', triggers: ['!face'], enabled: true,
  permissions: { anyone: true, vips: true, subscribers: true, moderators: true, broadcaster: true }, globalCooldown: 0, userCooldown: 0,
});
engine.store.saveAction({
  id: 'act-face', name: 'Face', enabled: true,
  trigger: { id: 't-face', category: 'command', type: 'command_trigger', config: { commandId: 'cmd-face' } },
  actions: [{ id: 's-face', type: 'avatar_face', config: { face: '{input}', seconds: 1 } }],
});
chat('!face Wink');
await settle();
const fromChat = faces[faces.length - 1];
await new Promise((r) => setTimeout(r, 1100));
const afterTime = faces[faces.length - 1];
png.showFace('happy', 30);
png.showFace('none');
const putBack = faces[faces.length - 1];

test('an action shows a face on every avatar for as long as it says, then puts them back', () => {
  assert.deepEqual(fromChat, { name: 'wink', seconds: 1 });
  assert.equal(afterTime, null, 'the face stayed after its time');
  assert.equal(putBack, null);
  assert.equal(png.snapshot().avatarFace, null);
});

// ---------------------------------------------------------------- the layers

const [layout] = normaliseLayouts([{
  id: 'png', layers: [
    { type: 'pngtuber', uid: 'p1', config: {
      frames: { idle: '/media/me.png', talking: 'https://x.test/talk.png', blink: 'javascript:alert(1)' },
      expressions: [{ name: 'Happy ', idle: '/media/happy.png' }, { name: 'empty' }, { name: 'HAPPY', idle: '/media/other.png' }, { name: ' ' }], hop: false,
    } },
    { type: 'pngtuber', uid: 'p2', config: {} },
    { type: 'avatar', uid: 'a1', config: { talkWith: { id: 'mic', name: 'whatever' } } },
  ],
}]);
const [p1, p2, a1] = layout.layers;

test('a PNGtuber layer keeps only real pictures, and talks with the microphone unless told otherwise', () => {
  assert.ok(LAYER_TYPES.includes('pngtuber'));
  assert.deepEqual(p1.config.frames, { idle: '/media/me.png', talking: 'https://x.test/talk.png' });
  // A face still without pictures stays (it is the one just added), a nameless one does not, and a second of the same name keeps its pictures under another.
  assert.deepEqual(p1.config.expressions, [{ name: 'happy', idle: '/media/happy.png', talking: '' }, { name: 'empty', idle: '', talking: '' }, { name: 'happy-2', idle: '/media/other.png', talking: '' }]);
  assert.ok(fs.readFileSync(new URL('../../web/components/PngtuberLayer.tsx', SCRIPT_URL), 'utf8').includes('e.name === name && (e.idle || e.talking)'), 'a face with no pictures stops the layer’s own from drawing');
  assert.equal(p1.config.hop, false);
  assert.deepEqual(p2.config.talkWith, { id: 'mic', name: 'mic' });
  assert.equal(p2.config.blinks, true);
  assert.deepEqual(a1.config.talkWith, { id: 'mic', name: 'mic' });
  assert.equal(a1.config.shake, true);
});

test('the PNGtuber is on the canvas, in the editor, in the actions and on its own screen, in both languages', () => {
  const canvas = read('../../web/components/CanvasStage.tsx');
  assert.ok(canvas.includes("case 'pngtuber':") && canvas.includes('mic={(system.data as any).micTalk}'));
  assert.ok(read('../../web/components/views/LayoutsView.tsx').includes('<PngtuberLayerPanel'));
  assert.ok(read('../../web/components/views/ActionsView.tsx').includes("type: 'avatar_face'"));
  assert.ok(read('../../web/App.tsx').includes('<PngtuberView'));
  const strings = read('../../web/constants.ts');
  const files = ['views/PngtuberView.tsx', 'PngtuberLayerPanel.tsx', 'AvatarLayerPanel.tsx', 'views/ActionsView.tsx'];
  const keys = new Set(files.flatMap((f) => [...read(`../../web/components/${f}`).matchAll(/t\.((?:pngtuber|avatar)\w+)/g)].map((m) => m[1])));
  for (const key of keys) assert.equal(strings.split(`    ${key}:`).length - 1, 2, `${key} is not in both languages`);
});

const viaDashboard = engine.store.mic({ settings: { holdMs: 300 } });
const meterAsked = engine.store.mic({ op: 'meter' });

test('the dashboard reaches the microphone settings, the meter and the faces through the socket', () => {
  assert.ok(read('../api/ws.js').includes('engine.store.mic(payload)'), 'the socket calls something that is not there');
  assert.equal(viaDashboard.holdMs, 300);
  assert.deepEqual(meterAsked, { ok: true });
});

const [loudLayout] = normaliseLayouts([{ id: 'loud', layers: [
  { type: 'avatar', config: { talkWith: { id: 'mic' }, loudFace: 'angry' } },
  { type: 'avatar', config: { loudFace: 'dance' } },
  { type: 'pngtuber', config: { loudFace: ' Shout ' } },
] }]);

test('a face for when you are loud is kept, on the pixel avatar and on a PNGtuber', () => {
  const avatarLayer = read('../../web/components/AvatarLayer.tsx');
  assert.ok(avatarLayer.includes('reacted.face || hypeFace || loudFace'), 'an action, an alert or the Hype Train no longer wins over being loud');
  assert.ok(read('../../web/components/PngtuberLayer.tsx').includes('loud && has(config.loudFace)'));
});

const dockFaces = [];
const onDockFace = (c) => { if (c.key === 'avatarFace') dockFaces.push(c.value); };
bus.on(EVENTS.CONFIG, onDockFace);
await engine.runDockBuiltin('avatar_heart_eyes');
await engine.runDockBuiltin('avatar_normal');
bus.off?.(EVENTS.CONFIG, onDockFace);

test('the dock has a button for each of the avatar\'s faces, and one to put it back', () => {
  assert.deepEqual(dockFaces, [{ name: 'heart-eyes', seconds: 5 }, null]);
});

// Soft: talking, but not once up to halfway between talking (-30) and loud (-10), for the hold (300 ms by now).
png.resetForTests();
const softly = [];
const hear = (ms, mul) => { png.onMeters(meters('Mic/Aux', mul), ms); softly.push(png.snapshot().micTalk.soft); };
hear(5000, 0.05); //  -26 dB: talking, softly
hear(5100, 0.05);
hear(5150, 0.15); //  -16.5 dB: past halfway, normal
hear(5250, 0.05); //  soft again, but within the hold
hear(5500, 0.05); //  past the hold: soft
hear(5550, 0.5); //   loud is never soft

test('the microphone also says when the voice is soft, so the mouth can open only a little', () => {
  assert.equal(png.midDb({ threshold: -30, loud: -10 }), -20);
  assert.deepEqual(softly, [true, true, false, false, true, false]);
  const layer = read('../../web/components/AvatarLayer.tsx');
  assert.ok(layer.includes("const voiceNow = loud ? 'loud' : soft ? 'soft' : 'normal';") && layer.includes('pixelFacesNow(kit, { expression, reaction, mouthOpen, blinking, voice: voiceNow })'), 'the mouth ignores how loud the voice is');
  assert.ok(read('../../web/components/views/PngtuberView.tsx').includes('data-mic-soft-mark'), 'the meter does not show where soft ends');
});

// ---------------------------------------------------------------- dressed up by viewers


const [dressLayout] = normaliseLayouts([{ id: 'dress', layers: [{ type: 'avatar', config: {} }, { type: 'avatar', config: { dressable: false } }] }]);

test('a layer wears what viewers put on it unless it says no, their hat in place of its own', () => {
  assert.deepEqual(dressLayout.layers.map((l) => l.config.dressable), [true, false]);
  const layer = read('../../web/components/AvatarLayer.tsx');
  assert.ok(layer.includes("if (config.dressable === false || !dress || (dress.outfit == null && dress.hat == null)) return own;"), 'a layer cannot say no');
  assert.ok(layer.includes("dress.hat === 'none' ? [] : [dress.hat]"), 'a viewer hat does not replace the layer hat');
  assert.ok(layer.includes('extras={worn.extras}') && layer.includes('costume={worn.costume}'), 'what it wears is not what viewers put on');
});

// ---------------------------------------------------------------- something it does: a glass of water

const acts = [];
const onAct = (c) => { if (c.key === 'avatarAction') acts.push(c.value); };
bus.on(EVENTS.CONFIG, onAct);
engine.store.saveCommand({
  id: 'cmd-drink', name: 'Drink', triggers: ['!tomar'], enabled: true,
  permissions: { anyone: true, vips: true, subscribers: true, moderators: true, broadcaster: true }, globalCooldown: 0, userCooldown: 0,
});
engine.store.saveAction({
  id: 'act-drink', name: 'Drink', enabled: true,
  trigger: { id: 't-drink', category: 'command', type: 'command_trigger', config: { commandId: 'cmd-drink' } },
  actions: [{ id: 's-drink', type: 'avatar_action', config: { action: '{input}' } }],
});
chat('!tomar Agua');
await settle();
const drankByChat = acts[acts.length - 1];
chat('!tomar un baile');
await settle();
const afterNonsense = acts.length;
await engine.runDockBuiltin('avatar_drink');
const drankByDock = acts[acts.length - 1];
const heldNow = png.snapshot().avatarAction;
bus.off?.(EVENTS.CONFIG, onAct);

test('a chat command, a dock button or the Avatar screen has every avatar drink a glass of water, once each time', () => {
  assert.equal(drankByChat?.name, 'drink', 'a loose Spanish word did not name it');
  assert.equal(afterNonsense, acts.indexOf(drankByChat) + 1, 'words that name nothing did something');
  assert.equal(drankByDock?.name, 'drink');
  assert.notEqual(drankByDock.key, drankByChat.key, 'asking again would not do it again');
  // Kept a while for the snapshot, then let go, so a page opened later does not drink late.
  assert.deepEqual(heldNow, drankByDock);
  assert.ok(png.AVATAR_ACTION_HOLD_MS >= 5000 && png.AVATAR_ACTION_HOLD_MS <= 30000);
  assert.equal(png.playAvatarAction('bailar'), null);
  assert.ok(read('../engine/index.js').includes("if (payload?.op === 'action') return pngtuber.playAvatarAction(payload.name)"), 'the Avatar screen cannot try it');
  assert.ok(read('../../web/components/CanvasStage.tsx').includes('acted={(system.data as any).avatarAction}'), 'the canvas does not hear about it');
  assert.ok(read('../../web/hooks/useStreamSystem.ts').includes('avatarAction: (snapshot as any).avatarAction ?? null'), 'a page does not keep it');
  assert.ok(read('../../web/components/views/ActionsView.tsx').includes("type: 'avatar_action'"), 'there is no step for it');
  assert.ok(read('../../web/components/views/PngtuberView.tsx').includes('onClick={() => act(a)}'), 'the Avatar screen has no button for it');
});

test('the faces a PNGtuber layer has by names of its own can be tried and asked for, and a face can be added before its pictures', () => {
  assert.deepEqual(pngtuberFaceNames([
    { layers: [{ type: 'pngtuber', config: { expressions: [{ name: 'GG', idle: '/media/gg.png' }, { name: 'happy', idle: '/media/h.png' }, { name: 'face1' }] } }] },
    { layers: [{ type: 'pngtuber', config: { expressions: [{ name: 'gg', talking: '/media/gg2.png' }, { name: 'rage', talking: '/media/r.png' }] } }, { type: 'text', config: {} }] },
    null,
  ]), ['gg', 'rage'], 'built-in names, pictureless faces and repeats are not offered again');
  assert.deepEqual(pngtuberFaceNames(undefined), []);
  const view = read('../../web/components/views/PngtuberView.tsx');
  assert.ok(view.includes('{layerFaces.map((f) => (') && view.includes('onClick={() => face(f, 3)} data-layer-face={f}'), 'the PNGtuber screen cannot try a layer’s own faces');
  assert.ok(!/const isMic = .*dshow/.test(view), 'a webcam is marked as a microphone');
  assert.ok(read('../../web/App.tsx').includes('layerFaces={pngtuberFaceNames((system.data as any).layouts)}'));
  assert.ok(read('../../web/components/views/ActionsView.tsx').includes('{pngtuberFaceNames(layouts).map((f) => <option key={`layer-${f}`} value={f} />)}'), 'the show-a-face step does not suggest them');
  const panel = read('../../web/components/PngtuberLayerPanel.tsx');
  assert.ok(panel.includes('name: freeFaceName(expressions)') && panel.includes("while (expressions.some((e) => e.name === `face${n}`)) n += 1;"), 'adding after a delete makes two faces of one name');
  assert.ok(panel.includes('!expressions.some((o, j) => j !== i && o.name === n)'), 'a face can be renamed to another’s name');
  assert.ok(panel.includes("aria-label={`${title}: ${t.voicePicChoose || 'Choose an upload'}`}"), 'the picture buttons have no names');
});

// ---------------------------------------------------------------- the marks from your voice

const { micFromVoice } = await import('../../../shared/mic-tune.js');
const listening = png.listen(500);
for (const mul of [0.001, 0.05, 0.1, 0.5]) png.onMeters(meters('Mic/Aux', mul));
png.onMeters(meters('Some other mic', 1));
const listened = await listening;
const unheard = await png.listen(500).then(() => null, (err) => err.code);
const micBefore = png.getMic();
png.setMic({ inputName: '' });
let noMic = null;
try { png.listen(500); } catch (err) { noMic = err.code; }
png.setMic(micBefore);

test('the microphone is listened to for a few seconds, every level OBS sends of it, and says when there is none', () => {
  assert.deepEqual(listened.levels, [-60, -26, -20, -6], 'only the chosen microphone, in dB to a tenth');
  assert.equal(unheard, 'mic_no_level', 'nothing heard from OBS is not a voice');
  assert.equal(noMic, 'mic_none');
  assert.equal(png.LISTEN_MAX_MS, 8000, 'the screen’s six seconds of talking would be cut short, or a listen could hang a request');
  const ws = read('../api/ws.js');
  assert.ok(ws.includes('return reply(await engine.store.mic(payload));'), 'the reply would be a promise, not the levels');
  assert.ok(!/\[C2S\.MIC\]: \[[^\]]*'listen'/.test(ws), 'a moderator could set the streamer’s PNGtuber marks');
  assert.ok(read('../engine/index.js').includes("if (payload?.op === 'listen') return pngtuber.listen(payload.ms);"));
});

test('both marks come from quiet, talking and a shout: above the room, below the quiet ends of words, and a shout is loud where talking is not', () => {
  const span = (lo, hi, n) => Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
  const room = span(-62, -55, 40);
  const voice = [...span(-30, -20, 60), ...span(-60, -55, 20)];
  const ok = micFromVoice({ quiet: room, talk: voice, shout: span(-10, -4, 30) });
  assert.deepEqual(ok.problems, []);
  assert.ok(ok.threshold > -55 && ok.threshold < -30, `talking from ${ok.threshold}: the room or the quiet ends of words fall on the wrong side`);
  assert.ok(ok.loud > -20 && ok.loud < -5, `loud from ${ok.loud}: talking would count as loud, or a shout would not`);
  // No shout: loud a little above the top of the talking.
  const noShout = micFromVoice({ quiet: room, talk: voice, shout: [] });
  assert.ok(noShout.loud > -20 && noShout.problems.length === 0);
  // A shout no louder than talking says so.
  assert.deepEqual(micFromVoice({ quiet: room, talk: voice, shout: span(-28, -22, 20) }).problems, ['shout_quiet']);
  // Nothing above the room: the wrong microphone, or a muted one.
  const silent = micFromVoice({ quiet: room, talk: span(-61, -56, 60), shout: [] });
  assert.deepEqual([silent.threshold, silent.loud, silent.problems], [null, null, ['no_voice']]);
  // A voice barely above a loud room still gets marks, and a warning.
  const close = micFromVoice({ quiet: span(-48, -45, 40), talk: span(-41, -36, 60), shout: [] });
  assert.deepEqual(close.problems, ['close']);
  assert.ok(close.threshold > -45 && close.loud >= close.threshold + 6);
  // Junk is ignored; the marks stay in the sliders' range.
  const odd = micFromVoice({ quiet: ['x', NaN, -200], talk: span(-3, 0, 30), shout: [5] });
  assert.ok(odd.threshold >= -70 && odd.loud <= 0 && odd.loud >= odd.threshold);
});

test('the PNGtuber screen listens in three steps, shows the marks on the meter, and keeps them only with Use these', () => {
  const view = read('../../web/components/views/PngtuberView.tsx');
  assert.ok(view.includes("const STEPS = [['quiet', 3000], ['talk', 6000], ['shout', 3000]] as const;"));
  assert.ok(view.includes('preview={(marks) => setDraft(marks ? { ...draft, ...marks } : s)}'), 'the marks are not shown before they are kept');
  assert.ok(view.includes('use={(marks) => { setDraft({ ...draft, ...marks }); save(marks); }}'));
  assert.ok(view.includes('ready={obsConnected && Boolean(s.inputName)}'), 'it can be started with nothing to hear');
  assert.ok(read('../../web/hooks/useStreamSystem.ts').includes("micListen: (ms: number) => request(C2S.MIC, { op: 'listen', ms }),"));
  assert.ok(read('../../web/App.tsx').includes('listen={(system.actions as any).micListen}'));
});

// ---------------------------------------------------------------- the mouth a little open and wide; the moves in groups

const [widths] = normaliseLayouts([{ id: 'png-widths', layers: [{ type: 'pngtuber', uid: 'w1', config: {
  frames: { idle: '/media/q.png', talking: '/media/t.png', soft: '/media/s.png', loud: '/media/l.png', shout: '/media/x.png' },
} }] }]);

test('a PNGtuber layer can have a picture for talking softly and one for loud, drawn only when it has them', () => {
  assert.deepEqual(widths.layers[0].config.frames, { idle: '/media/q.png', talking: '/media/t.png', soft: '/media/s.png', loud: '/media/l.png' }, 'they are not kept, or anything else is');
  const layer = read('../../web/components/PngtuberLayer.tsx');
  assert.ok(layer.includes('const open = speaking ? ((loud && f.loud) || (soft && !loud && f.soft) || talking) : idle;'), 'soft and loud do not pick their pictures, or a missing one is not the talking one');
  assert.ok(layer.includes('const { speaking, loud, soft } = talkingNow(') && layer.includes('pngtuberPicture(config, { speaking, blinking, face, soft, loud })'));
  assert.ok(layer.includes('[f.idle, f.talking, f.soft, f.loud, f.blink, f.blinkTalking,'), 'they are not loaded up front, so the first shout shows a picture still on its way');
  const panel = read('../../web/components/PngtuberLayerPanel.tsx');
  assert.ok(panel.includes("['soft', t.pngtuberSoftFrame || 'Talking softly']") && panel.includes("['loud', t.pngtuberLoudFrame || 'Loud']"));
  assert.ok(panel.includes('<div className="grid grid-cols-3 gap-1.5" data-pngtuber-frames>'), 'six pictures in a row of four');
});

test('the PNGtuber screen’s moves fold in a group per avatar, the built-in one open, with a search once there are many', () => {
  const view = read('../../web/components/views/PngtuberView.tsx');
  assert.ok(view.includes("useState<Set<string>>(() => new Set(['built', ...(houseKit?.id ? [houseKit.id] : [])]))"), 'the built-in and the house avatar’s moves do not start open, or every group does');
  assert.ok(view.includes('Number(b.id === houseKit?.id) - Number(a.id === houseKit?.id)'), 'the house avatar’s moves are not first');
  assert.ok(view.includes('data-action-group={g.id}') && view.includes('{g.name} · {g.moves.length}'), 'a pixel avatar’s moves are not under its name');
  assert.ok(view.includes('{actionCount > 12 && ('), 'no search over dozens of moves');
  assert.ok(view.includes("open={openGroups.has('built') || Boolean(moveQuery)}"), 'a search does not open the groups it found moves in');
  assert.ok(view.includes('.filter((a) => !(AVATAR_ACTIONS_LIST as string[]).includes(a.name))'), 'a move the built-in avatar has shows twice');
});

test('the microphone screen is called Avatar & mic, and the menu still finds it as PNGtuber', () => {
  const strings = read('../../web/constants.ts');
  assert.equal(strings.split("pngtuberNav: 'Avatar & mic',").length - 1, 1, 'the English name is not Avatar & mic');
  assert.equal(strings.split("pngtuberNav: 'Avatar y micrófono',").length - 1, 1, 'the Spanish name is not Avatar y micrófono');
  assert.ok(!strings.includes("pngtuberNav: 'PNGtuber'") && !strings.includes('PNGtuber screen') && !strings.includes('pantalla PNGtuber'), 'a word still names the PNGtuber screen');
  const app = read('../../web/App.tsx');
  assert.ok(app.includes("pngtuber: t.pngtuberNav || 'Avatar & mic',"));
  assert.ok(app.includes("{ view: 'pngtuber', label: t.pngtuberNav || 'Avatar & mic', icon: <Mic size={I} />, keywords: 'pngtuber avatar voice microphone faces moves micrófono' }"), 'searching the menu for PNGtuber no longer finds it');
  assert.ok(read('../../web/components/views/PngtuberView.tsx').includes("{t.pngtuberNav || 'Avatar & mic'}"));
});
