/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Drafts of layouts (shared/layout-drafts.js): kept here, so one started on
 * the phone goes on at the PC, and survives a restart.
 *
 * Nothing that draws the stream, or moves a source in OBS, ever reads them:
 * a draft reaches viewers only by `publish`, through the same save the
 * editor's own changes go through. Kept by overlay profile, because a copied
 * profile's layouts have the ids of the ones they were copied from.
 */
import { collection } from '../core/store.js';
import { refusal } from '../core/refusal.js';
import { normaliseLayout } from './layouts.js';
import { withDraft } from '../../shared/layout-drafts.js';

let db = null;
let deps = { profile: () => '', profiles: () => [], layouts: () => [], save: () => [] };
const store = () => (db ??= collection('layout_drafts', { on: false, profiles: {} }));

/** @param {{ profile: () => string, profiles: () => string[], layouts: () => object[], save: (list: object[]) => object[] }} given */
export function initLayoutDrafts(given) {
  deps = { ...deps, ...given };
  store();
}

const mine = () => store().get().profiles?.[deps.profile()] || {};

/** Whether changes start a draft, and the drafts of the live profile's layouts that still exist. */
export function layoutDrafts() {
  const there = new Set((deps.layouts() || []).map((l) => l.id));
  return {
    on: Boolean(store().get().on),
    profile: deps.profile(),
    drafts: Object.fromEntries(Object.entries(mine()).filter(([id, d]) => there.has(id) && d?.base && d?.layout)),
  };
}

/** This profile's drafts replaced, and those of profiles that are gone let go. */
function write(drafts) {
  const known = new Set(deps.profiles());
  const others = Object.fromEntries(Object.entries(store().get().profiles || {}).filter(([id]) => known.has(id) && id !== deps.profile()));
  store().set({ ...store().get(), profiles: Object.keys(drafts).length ? { ...others, [deps.profile()]: drafts } : others });
}

export function layoutDraftsOp(payload) {
  if (payload?.op === 'mode') {
    store().set({ ...store().get(), on: payload.on === true });
    return { state: layoutDrafts() };
  }
  // Made on a profile that is no longer the live one: these layouts are not the ones it means.
  if (payload?.profile !== deps.profile()) throw refusal('draft_profile', 'another overlay profile is live now');
  const drafts = { ...layoutDrafts().drafts };
  if (payload.op === 'keep') {
    for (const [id, d] of Object.entries(payload.drafts && typeof payload.drafts === 'object' ? payload.drafts : {})) {
      const live = deps.layouts().find((l) => l.id === id);
      if (!live) continue;
      const base = d?.base && normaliseLayout({ ...d.base, id });
      const layout = d?.layout && normaliseLayout({ ...d.layout, id });
      // One that would change nothing, because it was taken back or is on stream already, is no draft.
      if (base && layout && JSON.stringify(withDraft(live, { base, layout })) !== JSON.stringify(live)) drafts[id] = { base, layout };
      else delete drafts[id];
    }
    write(drafts);
    return { state: layoutDrafts() };
  }
  if (payload.op === 'publish') {
    const ids = (Array.isArray(payload.ids) ? payload.ids : []).filter((id) => drafts[id]);
    const layouts = ids.length ? deps.save(deps.layouts().map((l) => (ids.includes(l.id) ? withDraft(l, drafts[l.id]) : l))) : deps.layouts();
    for (const id of ids) delete drafts[id];
    write(drafts);
    return { state: layoutDrafts(), layouts };
  }
  throw refusal('unknown_request', `no draft op "${payload.op}"`);
}
