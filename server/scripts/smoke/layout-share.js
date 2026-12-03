/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: sharing layouts as a file (shared/layout-share.js) — one
 * layout or a profile's, without what is only the sharer's unless asked, and
 * back again as new layouts or a new overlay profile, never over what is there.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, engine, fs, test } from './harness.js';

const S = await import('../../../shared/layout-share.js');
const { normaliseLayouts } = await import('../../engine/layouts.js');

const mine = {
  id: 'mine-1', name: 'My gameplay', width: 1920, height: 1080, accent: '#ff0000',
  scenes: ['Gameplay'], sceneType: 'gameplay',
  vertical: { boxes: { t1: { x: 0, y: 0, w: 500, h: 100 } } },
  layers: [
    { uid: 't1', type: 'text', x: 0, y: 0, w: 400, h: 80, config: { text: 'HELLO CHAT' } },
    { uid: 'a1', type: 'avatar', x: 0, y: 0, w: 300, h: 300, config: { character: 'pixel:abc', source: 'player1', costume: 'party', size: 2 } },
    { uid: 's1', type: 'source', x: 0, y: 0, w: 640, h: 360, config: { source: 'Camera' } },
    { uid: 'c1', type: 'countdown', x: 0, y: 0, w: 200, h: 80, config: { timer: 'timer-7' } },
    { uid: 'o1', type: 'omnibar', x: 0, y: 0, w: 1920, h: 60, config: { bar: 'bar-2' } },
    { uid: 'i1', type: 'images', x: 0, y: 0, w: 200, h: 200, config: { sources: ['/media/me.png', 'https://example.com/logo.png', 'media/other.gif'] } },
  ],
};
const layer = (l, uid) => l.layers.find((x) => x.uid === uid);

test('a shared layout leaves out what is the sharer\'s: scenes, scene type, avatar, sources, timers, which omnibar, uploaded pictures', () => {
  const { file, pictures } = S.shareFile([mine]);
  assert.equal(file.kind, 'simonsays-layouts');
  assert.equal(file.version, 2);
  assert.ok(!('files' in file), 'no uploads were asked for, yet the file carries some');
  const out = file.layouts[0];
  assert.ok(!('scenes' in out) && !('sceneType' in out));
  assert.deepEqual(layer(out, 'a1').config, { character: '', size: 2 });
  assert.equal(layer(out, 's1').config.source, '');
  assert.equal(layer(out, 'c1').config.timer, '');
  assert.ok(!('bar' in layer(out, 'o1').config));
  assert.deepEqual(layer(out, 'i1').config.sources, ['https://example.com/logo.png']);
  assert.equal(pictures, 2);
  // What a layout is made of goes as it is.
  assert.equal(layer(out, 't1').config.text, 'HELLO CHAT');
  assert.deepEqual(out.vertical, mine.vertical);
  assert.equal(out.accent, '#ff0000');
  // And the layout it came from is not changed.
  assert.equal(layer(mine, 'a1').config.character, 'pixel:abc');
  assert.deepEqual(mine.scenes, ['Gameplay']);
});

test('asked to, a shared layout keeps everything', () => {
  const { file, pictures } = S.shareFile([mine], { leaveMine: false });
  assert.deepEqual(file.layouts[0], mine);
  assert.equal(pictures, 0);
});

test('a layouts file read back gets ids of its own each time, and a file that is not one is refused with a code the screen can say', () => {
  const text = JSON.stringify(S.shareFile([mine, { ...mine, id: 'mine-2', name: 'x'.repeat(90) }]).file);
  const a = S.readShareFile(text);
  const b = S.readShareFile(text);
  assert.equal(a.length, 2);
  assert.ok(!a.some((l) => l.id.startsWith('mine-')), 'a layout kept the id it had where it was made');
  assert.notEqual(a[0].id, b[0].id);
  assert.equal(a[1].name.length, 60);
  assert.equal(normaliseLayouts(a).length, 2, 'the server would drop a shared layout');
  for (const bad of ['', 'not json', '{"kind":"other","layouts":[{}]}', '{"kind":"simonsays-layouts","layouts":[]}', '[]']) {
    let code = null;
    try { S.readShareFile(bad); } catch (err) { code = err.code; }
    assert.equal(code, 'layout_share_not_a_file', bad);
  }
});

test('a layouts file is named for the layout or profile, safe for any file system', () => {
  assert.equal(S.shareFileName('My gameplay'), 'My-gameplay.simonsays-layouts.json');
  assert.equal(S.shareFileName('a/b:c*?'), 'abc.simonsays-layouts.json');
  assert.equal(S.shareFileName(''), 'layouts.simonsays-layouts.json');
});

const before = engine.store.profileSummary().find((g) => g.id === 'overlays');
const layoutsBefore = JSON.stringify(engine.store.getLayouts());
const shared = S.readShareFile(JSON.stringify(S.shareFile([mine]).file));
engine.store.profileCreate('overlays', 'From a friend', { layouts: shared, lang: 'en' });
const made = engine.store.profileSummary().find((g) => g.id === 'overlays').profiles.find((p) => !before.profiles.some((b) => b.id === p.id));
const peeked = made ? engine.store.profilePeek('overlays', made.id) : null;

test('a layouts file can be a new overlay profile: its layouts, the starter omnibar, and nothing on screen now touched', () => {
  assert.ok(made, 'no profile was made');
  assert.equal(made.name, 'From a friend');
  assert.equal(engine.store.profileSummary().find((g) => g.id === 'overlays').active, before.active, 'making it switched to it');
  assert.equal(JSON.stringify(engine.store.getLayouts()), layoutsBefore, 'the layouts on screen changed');
  assert.equal(peeked.data.layouts.length, 1);
  assert.equal(peeked.data.layouts[0].name, 'My gameplay');
  assert.equal(peeked.data.omnibar.items[0].text, 'Go to the omnibar tab to modify what appears here!');
  // Only overlay profiles, and only from a list of layouts.
  const ws = fs.readFileSync(new URL('../api/ws.js', SCRIPT_URL), 'utf8');
  assert.ok(ws.includes("if (payload?.layouts !== undefined && (payload?.group !== 'overlays' || !Array.isArray(payload.layouts) || !payload.layouts.length)) throw refusal('layout_share_not_a_file'"));
});

test('the editor shares and adds layouts from a file, and the profile menu makes one from a file, in both languages', () => {
  const view = fs.readFileSync(new URL('../../web/components/views/LayoutsView.tsx', SCRIPT_URL), 'utf8');
  assert.ok(view.includes('<LayoutShare layouts={layouts} working={working ? toStored(working) : null}'), 'the editor has no share');
  const share = fs.readFileSync(new URL('../../web/components/LayoutShare.tsx', SCRIPT_URL), 'utf8');
  assert.ok(share.includes('shareFile(list, { leaveMine, files: gathered ? gathered.files : null })') && share.includes('incoming.layouts.slice(0, room)') && share.includes('onAdd(done.layouts)'), 'sharing or adding lost its rules');
  const menu = fs.readFileSync(new URL('../../web/components/ProfileSwitcher.tsx', SCRIPT_URL), 'utf8');
  assert.ok(menu.includes('bringInUploads(bundle.files, bundle.layouts') && menu.includes('actions.profileCreate(group, name.trim(), { layouts: done.layouts, lang:'), 'the profile menu makes no profile from a file');
  const strings = fs.readFileSync(new URL('../../web/constants.ts', SCRIPT_URL), 'utf8');
  for (const key of ['layoutShare', 'layoutShareAdd', 'layoutShareAddHint', 'layoutShareTitle', 'layoutShareOne', 'layoutShareAll', 'layoutShareLeaveMine', 'layoutShareLeaveMineHint',
    'layoutShareDone', 'layoutShareLeftPictures', 'layoutShareNoRoom', 'layoutShareSomeAdded', 'layoutShareAdded', 'refuseLayoutShareNotAFile', 'profileFromFile', 'profileFromFileHint', 'profileFilePrompt',
    'layoutShareCarry', 'layoutShareCarryHint', 'layoutSharePacking', 'layoutShareDoneFiles', 'layoutShareAddingFiles', 'layoutShareFilesAdded', 'layoutShareFontKept', 'layoutShareFilesFailed']) {
    assert.equal(strings.split(`    ${key}: `).length - 1, 2, key);
  }
});

// ------------------------------------------------ the pictures and fonts a shared layout draws with (version 2)

const styled = {
  id: 'rito', name: 'Rito', fontFamily: 'Oswald', css: ':scope { --line: red; }',
  layers: [
    { uid: 'i1', type: 'images', config: { sources: ['/media/rito-decor.png'] } },
    { uid: 'b1', type: 'shape', css: ':scope { background: url("/media/rito-fire%201.webp") center / cover; }', config: {} },
    { uid: 't1', type: 'text', css: ':scope { font-family: "Anton", sans-serif; }', config: { text: 'RITO' } },
    { uid: 'w1', type: 'images', config: { sources: ['https://example.com/logo.png'] } },
  ],
};
const assets = [
  { name: 'rito-decor.png', kind: 'image', size: 3 }, { name: 'rito-fire 1.webp', kind: 'image', size: 3 },
  { name: 'Anton.ttf', kind: 'font', size: 3 }, { name: 'Oswald.ttf', kind: 'font', size: 3 },
  { name: 'Unused.ttf', kind: 'font', size: 3 }, { name: 'unused.png', kind: 'image', size: 3 },
];

test('a shared layout finds the uploads it draws with: its images, the pictures its CSS paints with, the uploaded fonts it names', () => {
  assert.deepEqual(S.uploadsUsed([styled], assets).sort(), ['Anton.ttf', 'Oswald.ttf', 'rito-decor.png', 'rito-fire 1.webp']);
  assert.deepEqual(S.uploadsUsed([styled], []), [], 'only uploads that are here');
});

test('with its uploads, a shared layout keeps its pictures, styles and custom CSS, and the file carries the files', () => {
  const files = [{ name: 'rito-decor.png', data: 'QUJD' }];
  const { file, pictures } = S.shareFile([styled], { files });
  assert.equal(pictures, 0);
  assert.deepEqual(file.files, files);
  const out = file.layouts[0];
  assert.deepEqual(layer(out, 'i1').config.sources, ['/media/rito-decor.png'], 'an uploaded picture was taken out although it travels');
  assert.equal(out.css, styled.css);
  assert.equal(layer(out, 'b1').css, styled.layers[1].css);
  assert.equal(out.fontFamily, 'Oswald');
  const back = S.readShareBundle(JSON.stringify(file));
  assert.deepEqual(back.files, files);
  assert.equal(S.readShareFile(JSON.stringify(file)).length, 1, 'the old reader still reads it');
});

test('a file\'s uploads are added, never over one that is there: same file skipped, a taken picture name gets its own, a taken font name kept', () => {
  const files = [
    { name: 'rito-decor.png', data: 'QUJD' }, // 3 bytes, as the one here: the same file
    { name: 'rito-fire 1.webp', data: 'QUJDRA==' }, // invalid name (a space): dropped on reading
    { name: 'new.webp', data: 'QQ==' },
    { name: 'Anton.ttf', data: 'QUJDRA==' }, // a different font by that name
    { name: '../evil.png', data: 'QQ==' }, { name: 'page.html', data: 'QQ==' }, { name: 'x.png', data: '<script>' },
  ];
  const read = S.readShareBundle(JSON.stringify({ kind: 'simonsays-layouts', version: 2, layouts: [styled], files }));
  assert.deepEqual(read.files.map((f) => f.name), ['rito-decor.png', 'new.webp', 'Anton.ttf'], 'a name the app would not take, or data that is not base64, came through');
  const plan = S.planUploads([...read.files, { name: 'rito-decor.png', data: 'QUJDREVG' }], [...assets, { name: 'rito-decor-2.png', kind: 'image', size: 1 }]);
  assert.deepEqual(plan.same, ['rito-decor.png']);
  assert.deepEqual(plan.kept, ['Anton.ttf']);
  assert.deepEqual(plan.send.map((f) => f.as), ['new.webp', 'rito-decor-3.png']);
  const moved = S.renameMedia([styled], plan.renames)[0];
  assert.deepEqual(layer(moved, 'i1').config.sources, ['/media/rito-decor-3.png']);
  assert.equal(layer(moved, 'b1').css, styled.layers[1].css, 'a picture that was not renamed was touched');
});

test('the share menu can put the uploads in the file, remembered, and adding a file adds its uploads before its layouts', () => {
  const share = fs.readFileSync(new URL('../../web/components/LayoutShare.tsx', SCRIPT_URL), 'utf8');
  assert.ok(share.includes('data-layout-share-carry') && share.includes("const CARRY_KEY = 'layout_share_carry_uploads'"), 'no choice to carry the uploads');
  assert.ok(share.indexOf('bringInUploads(incoming.files') < share.indexOf('onAdd(done.layouts)'), 'layouts are added before their uploads');
  const helper = fs.readFileSync(new URL('../../web/components/layoutShareFiles.ts', SCRIPT_URL), 'utf8');
  assert.ok(helper.includes('planUploads(files, await listAssets())') && helper.includes('renameMedia(layouts, plan.renames)'));
});
