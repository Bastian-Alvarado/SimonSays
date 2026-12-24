/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Drafts of layouts: changed in the editor, unseen by viewers until they are
 * put on stream.
 *
 * A draft is two copies of the layout: `base`, as it was live when the draft
 * was last saved, and `layout`, as it was made. What was changed is the
 * difference, and that is what goes on stream, onto the layout as it is live
 * by then: an action that wrote a new line of text in it, or another device
 * that changed it, is not undone by the draft (applyChange).
 *
 * The layout's name, the OBS scenes it is shown in and its scene type are not
 * part of how it looks, so they are never kept in a draft: they change at once.
 */
import { applyChange } from './layout-undo.js';

/** What is about the layout rather than in it. */
export const AT_ONCE = ['name', 'scenes', 'sceneType'];

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const withAtOnce = (layout, from) => {
  const out = { ...layout };
  for (const k of AT_ONCE) {
    if (k in from) out[k] = from[k];
    else delete out[k];
  }
  return out;
};

/** A live layout with its draft's changes made to it. */
export const withDraft = (live, draft) => (draft ? applyChange(live, withAtOnce(draft.base, live), withAtOnce(draft.layout, live)) : live);

/** The layouts as the editor shows them. One without a draft is the very same object, so nothing takes it for a change. */
export const seenLayouts = (live, drafts) => live.map((l) => (drafts?.[l.id] ? withDraft(l, drafts[l.id]) : l));

/**
 * A save from the editor, taken apart: what goes live now, and what stays in
 * drafts. A layout that has a draft keeps going to it; one without starts one
 * only while drafts are switched on.
 *
 * @returns {{ live: object[]|null, drafts: Record<string, {base: object, layout: object}|null> }}
 *   `live`: the list to save, or null when nothing live changed. A draft of
 *   null is one that holds no change any more.
 */
export function splitSave({ live, drafts = {}, seen, next, on }) {
  const kept = {};
  const list = next.map((n) => {
    const now = live.find((l) => l.id === n.id);
    const was = seen.find((l) => l.id === n.id);
    if (!now || !was) return n;
    if (same(was, n)) return now;
    if (!drafts[n.id] && !on) return n;
    const base = same(withAtOnce(now, n), now) ? now : withAtOnce(now, n);
    // Nothing left that differs from what is live: the draft goes, if there was one.
    if (!same(base, withAtOnce(n, base))) kept[n.id] = { base, layout: withAtOnce(n, base) };
    else if (drafts[n.id]) kept[n.id] = null;
    return base;
  });
  const changed = list.length !== live.length || list.some((l, i) => !same(l, live[i]));
  return { live: changed ? list : null, drafts: kept };
}
