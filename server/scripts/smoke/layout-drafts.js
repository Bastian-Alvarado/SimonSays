/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the overlay editor's drafts, the names of its layers, and
 * copying layers. What a draft must never do is reach viewers by itself, or
 * take back what changed on stream while it waited.
 */
import { SCRIPT_URL, assert, engine, fs, test } from './harness.js';

const read = (rel) => fs.readFileSync(new URL(rel, SCRIPT_URL), 'utf8');
const { withDraft, seenLayouts, splitSave } = await import('../../../shared/layout-drafts.js');
const { applyChange } = await import('../../../shared/layout-undo.js');
const { copyOf, pasteInto } = await import('../../../shared/layer-copy.js');
const { layoutDrafts, layoutDraftsOp } = await import('../../engine/layout-drafts.js');
const { normaliseLayout } = await import('../../engine/layouts.js');
const { cleanVertical } = await import('../../../shared/layout-formats.js');
const { mayAsk } = await import('../../api/ws.js');
const { C2S } = await import('../../../shared/protocol.js');

const T = (uid, more = {}) => ({ uid, type: 'text', x: 0, y: 0, config: { text: uid, font: 'A' }, ...more });
const one = { id: 'a', name: 'One', scenes: ['Main'], layers: [T('t1'), T('t2')] };
const two = { id: 'b', name: 'Two', scenes: [], layers: [T('u1')] };

test('with drafts on, an edit waits and the live layout is not touched', () => {
  const moved = { ...one, layers: [T('t1', { x: 50 }), T('t2')] };
  const out = splitSave({ live: [one, two], seen: [one, two], next: [moved, two], on: true });
  assert.equal(out.live, null, 'an edit in a draft went on stream');
  assert.deepEqual(out.drafts, { a: { base: one, layout: moved } });
  // Off, it goes live as it always has, and nothing is kept back.
  const off = splitSave({ live: [one, two], seen: [one, two], next: [moved, two], on: false });
  assert.deepEqual(off, { live: [moved, two], drafts: {} });
  // A layout that has a draft goes on in it after drafts are switched off.
  const more = { ...one, layers: [T('t1', { x: 60 }), T('t2')] };
  const on = splitSave({ live: [one, two], drafts: out.drafts, seen: [moved, two], next: [more, two], on: false });
  assert.equal(on.live, null, 'switching drafts off puts the next edit of a draft on stream');
  // Put back by hand, there is no draft left.
  assert.deepEqual(splitSave({ live: [one, two], drafts: out.drafts, seen: [moved, two], next: [one, two], on: true }).drafts, { a: null });
});

test('its name, scenes and type change at once, and a new or deleted layout too', () => {
  const draft = { a: { base: one, layout: { ...one, layers: [T('t1', { x: 50 }), T('t2')] } } };
  const seen = seenLayouts([one, two], draft);
  assert.equal(seen[1], two, 'a layout without a draft is copied, so the editor takes it for a change');
  const out = splitSave({ live: [one, two], drafts: draft, seen, next: [{ ...seen[0], name: 'New', scenes: [] }, two], on: true });
  assert.equal(out.live[0].name, 'New');
  assert.deepEqual(out.live[0].scenes, []);
  assert.equal(out.live[0].layers[0].x, 0, 'the drafted move went live with the name');
  assert.equal(out.drafts.a.layout.layers[0].x, 50);
  const added = splitSave({ live: [one], seen: [one], next: [one, two], on: true });
  assert.deepEqual(added.live, [one, two]);
  assert.deepEqual(splitSave({ live: [one, two], seen: [one, two], next: [two], on: true }).live, [two]);
});

test('a draft put on stream keeps what changed there meanwhile', () => {
  const draft = { base: one, layout: { ...one, layers: [T('t1', { config: { text: 't1', font: 'B' } }), T('t2')] } };
  // An action wrote in the very text whose font the draft changes, and the scene moved.
  const now = { ...one, scenes: [], layers: [T('t1', { config: { text: 'said on stream', font: 'A' } }), T('t2', { x: 7 })] };
  const out = withDraft(now, draft);
  assert.deepEqual(out.layers[0].config, { text: 'said on stream', font: 'B' });
  assert.equal(out.layers[1].x, 7);
  assert.deepEqual(out.scenes, []);
  // The same for undo.
  assert.deepEqual(applyChange(now, draft.layout, draft.base).layers[0].config, { text: 'said on stream', font: 'A' });
});

const store = engine.store;
const hadLayouts = store.getLayouts();
const hadMode = layoutDrafts().on;
const refuse = (f) => { try { f(); return 'went'; } catch (err) { return err.code || err.message; } };
const live = store.setLayouts([one, two]);
const { profile } = layoutDrafts();
const next = { ...live[0], layers: live[0].layers.map((l, i) => (i ? l : { ...l, x: 120, name: '  The   title ' })) };
const keptState = layoutDraftsOp({ op: 'keep', profile, drafts: { a: { base: live[0], layout: next }, gone: { base: two, layout: one }, b: { base: live[1], layout: live[1] } } }).state;
const liveWhile = JSON.stringify(store.getLayouts());
const wrongProfile = refuse(() => layoutDraftsOp({ op: 'keep', profile: 'another', drafts: {} }));
const unknown = refuse(() => layoutDraftsOp({ op: 'nope', profile }));
const put = layoutDraftsOp({ op: 'publish', profile, ids: ['a', 'zzz'] });
const again = layoutDraftsOp({ op: 'keep', profile, drafts: { a: { base: live[0], layout: next } } }).state;
const modeOn = layoutDraftsOp({ op: 'mode', on: true }).state.on;
layoutDraftsOp({ op: 'keep', profile, drafts: { b: { base: live[1], layout: { ...live[1], layers: [] } } } });
store.setLayouts([one]);
const afterDelete = layoutDrafts().drafts;
layoutDraftsOp({ op: 'keep', profile, drafts: { a: null, b: null } });
layoutDraftsOp({ op: 'mode', on: hadMode });
store.setLayouts(hadLayouts);

test('the server keeps drafts apart, and puts them on stream only when told', () => {
  assert.deepEqual(Object.keys(keptState.drafts), ['a'], 'a draft of nothing, or of no layout, was kept');
  assert.equal(liveWhile, JSON.stringify(live), 'keeping a draft changed the live layouts');
  assert.equal(put.layouts[0].layers[0].x, 120);
  assert.deepEqual(put.state.drafts, {});
  assert.deepEqual(again.drafts, {}, 'a draft that is on stream already came back as one');
  assert.equal(modeOn, true);
  assert.deepEqual(afterDelete, {}, 'a deleted layout still has a draft');
  // Copied profiles share their layouts' ids: one's draft must not land on the other.
  assert.equal(wrongProfile, 'draft_profile');
  assert.equal(unknown, 'unknown_request');
});

test('only the streamer has drafts, no page OBS shows is told of them, and a backup carries them', () => {
  assert.equal(mayAsk({ role: 'mod', userId: 'm' }, C2S.LAYOUT_DRAFTS, { op: 'publish' }), false);
  assert.equal(mayAsk({ role: 'page' }, C2S.LAYOUT_DRAFTS, { op: 'mode' }), false);
  assert.equal(mayAsk({ role: 'owner' }, C2S.LAYOUT_DRAFTS, { op: 'keep' }), true);
  const ws = read('../api/ws.js');
  assert.ok(/const PAGE_HIDDEN = \[[^\]]*'layoutDrafts'/.test(ws), 'the drafts are sent to the pages OBS shows');
  assert.ok(read('../engine/backup.js').includes("{ name: 'layout_drafts' }"));
  const app = read('../../web/App.tsx');
  assert.ok(!app.includes('layoutDrafts'), 'something outside the editor reads drafts: the canvas must not');
});

test('a layer can be given a name, which nothing on stream draws', () => {
  const named = normaliseLayout({ id: 'x', layers: [T('n', { name: `  Big\n title ${'x'.repeat(60)}` }), T('m', { name: '   ' }), T('o', { name: { a: 1 } })] });
  assert.ok(named.layers[0].name.startsWith('Big title x') && named.layers[0].name.length <= 40);
  assert.ok(!('name' in named.layers[1]) && !('name' in named.layers[2]), 'an empty name is saved');
  assert.equal(put.layouts[0].layers[0].name, 'The title');
  assert.ok(!/(layer|l)\.name\b/.test(read('../../web/components/CanvasStage.tsx')), 'the canvas draws the name of a layer');
  const view = read('../../web/components/views/LayoutsView.tsx');
  assert.ok(view.includes('const nameFor = (layer: CanvasLayer) => layer.name || kindName(layer.type);'));
  assert.ok(view.includes('nameOf={nameFor}'), 'the phone editor does not show the names');
});

test('copying pastes layers of their own, unlocked, and never over the limit', () => {
  const L = { id: 'a', groups: [{ id: 'g', name: 'Title' }], layers: [T('t1', { group: 'g', locked: true }), T('t2', { group: 'g' }), { uid: 'c', type: 'chat', x: 0, y: 0 }] };
  const rules = { max: 40, repeats: (type) => type === 'text' };
  const layer = copyOf(L, 't1', null);
  const out = pasteInto(L, layer, rules);
  const pasted = out.layers.at(-1);
  assert.equal(out.layers.length, 4);
  assert.ok(pasted.uid !== 't1' && !pasted.locked && !pasted.group);
  // t2 is in the same place as t1 in this layout, so it lands beside both; pasted again, beside that one too.
  assert.deepEqual([pasted.x, pasted.y], [24, 24]);
  assert.equal(pasteInto({ ...L, layers: out.layers }, layer, rules).layers.at(-1).x, 48);
  // Somewhere else, in the very same place.
  assert.equal(pasteInto({ id: 'b', layers: [] }, layer, rules).layers[0].x, 0);
  const group = pasteInto(L, copyOf(L, null, 'g'), rules);
  assert.equal(group.uids.length, 2);
  assert.ok(group.group && group.group !== 'g' && group.groups.at(-1).name === 'Title');
  assert.ok(group.layers.slice(-2).every((l) => l.group === group.group));
  // From a tall canvas onto a wide one: brought inside it, a group in one piece, and not kept to a side it is not on.
  const tall = { layers: [T('a', { x: 100, y: 1500, width: 200, height: 100, only: 'vertical' }), T('b', { x: 100, y: 1600, width: 200, height: 100 })], group: { name: 'G' } };
  const wide = pasteInto({ id: 'w', width: 1920, height: 1080, layers: [] }, tall, rules).layers;
  assert.deepEqual(wide.map((l) => [l.x, l.y]), [[100, 880], [100, 980]]);
  assert.ok(!wide[0].only, 'pasted where it is not drawn');
  assert.equal(pasteInto({ id: 'w', layers: [] }, tall, { ...rules, side: 'vertical' }).layers[0].only, 'vertical');
  // A second chat would draw the same thing twice.
  assert.deepEqual(pasteInto(L, copyOf(L, 'c', null), rules).uids, []);
  assert.equal(pasteInto(L, layer, { ...rules, max: 3 }).full, true);
  assert.equal(copyOf(L, null, null), null);
});

test('undoing a delete brings back the layer\'s place on the vertical side too', () => {
  const full = normaliseLayout({ id: 'v', layers: [T('t1'), T('t2')], vertical: { boxes: { t1: { x: 5, y: 900, width: 300, height: 100 } } } });
  assert.ok(full.vertical?.boxes?.t1, 'the vertical place was not kept to begin with');
  const cut = { ...full, layers: full.layers.filter((l) => l.uid !== 't1') };
  const { vertical: _v, ...rest } = cut;
  const clean = cleanVertical(cut.vertical, ['t2']);
  const step = { ...rest, ...(clean ? { vertical: clean } : {}) };
  assert.deepEqual(applyChange(normaliseLayout(cut), step, full).vertical, full.vertical);
  assert.ok(read('../../web/components/views/LayoutsView.tsx').includes('cleanVertical(as.vertical, as.layers.map((l) => l.uid))'), 'the editor remembers a delete as it was sent');
});

test('the keys keep away from typing, dialogs, locked layers and moderators', () => {
  const view = read('../../web/components/views/LayoutsView.tsx');
  const keys = view.slice(view.indexOf('const onKey = (e: KeyboardEvent)'), view.indexOf('const onKeyRef'));
  assert.ok(keys.includes('if (e.defaultPrevented || typing || dragging.current) return;'));
  assert.ok(keys.includes('[role="dialog"]'), 'Delete in a dialog deletes a layer behind it');
  assert.ok(keys.indexOf('if (readOnly) return;') < keys.indexOf("key === 'z'"), 'a moderator has the keys');
  assert.ok(view.includes('if (going.some((l) => l.locked)) { setSaid('), 'Delete removes a locked layer');
  // Undo of something made in a draft must not show it to viewers.
  assert.ok(view.includes('draftsOn || step.draft'), 'undo puts a drafted change on stream');
});
