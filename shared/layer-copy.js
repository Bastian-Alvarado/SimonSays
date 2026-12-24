/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Copying a layer, or a whole group of them, and pasting it: in the same
 * layout, another one, or another profile's.
 */
import { newGroupId } from './layer-groups.js';

const copy = (v) => JSON.parse(JSON.stringify(v));
const newId = () => Math.random().toString(36).slice(2, 11);
/** How far a paste lands from a layer it would cover exactly: seen as a second one, and close enough to know which. */
const ASIDE = 24;

/** What is chosen in a layout, to be pasted later: a layer, a group's layers, or null. */
export function copyOf(layout, uid, gid) {
  const layers = (layout?.layers || []).filter((l) => (uid ? l.uid === uid : gid && l.group === gid));
  if (!layers.length) return null;
  const group = uid ? null : (layout.groups || []).find((g) => g.id === gid);
  return copy({ layers: layers.map(({ group: _g, ...l }) => l), group: group ? { name: group.name } : null });
}

/**
 * Pasted in front of everything, as layers of their own, and unlocked: one
 * that cannot be held cannot be placed. A kind a layout has only one of is
 * left out where there is one already.
 *
 * Always where it can be seen: one from a canvas of another shape is brought
 * inside this one, and one kept to the other side is on both from here on.
 *
 * @returns {{ layers: object[], groups: object[]|undefined, uids: string[], group: string|null, full: boolean }}
 */
export function pasteInto(layout, copied, { max, repeats, side = 'horizontal' }) {
  const have = layout.layers || [];
  const taken = new Set(have.map((l) => l.type));
  const coming = copied.layers.filter((l) => repeats(l.type) || (!taken.has(l.type) && taken.add(l.type)));
  if (coming.length && have.length + coming.length > max) return { layers: have, groups: layout.groups, uids: [], group: null, full: true };
  // Moved together, so a group keeps its shape. Hanging off an edge is a look; the middle being outside is lost.
  const inside = (at, size, room) => {
    const from = Math.min(...coming.map((l) => l[at] || 0));
    const to = Math.max(...coming.map((l) => (l[at] || 0) + (l[size] || 0)));
    const middle = (from + to) / 2;
    return !room || (middle >= 0 && middle <= room) ? 0 : Math.max(0, Math.min(from, room - (to - from))) - from;
  };
  const dx = coming.length ? inside('x', 'width', layout.width) : 0;
  const dy = coming.length ? inside('y', 'height', layout.height) : 0;
  const covers = (by) => coming.some((l) => have.some((h) => h.type === l.type && h.x === l.x + dx + by && h.y === l.y + dy + by && h.width === l.width && h.height === l.height));
  let by = 0;
  while (covers(by)) by += ASIDE;
  const group = copied.group && coming.length ? { id: newGroupId(), name: copied.group.name } : null;
  const layers = coming.map((l) => {
    const { only, ...rest } = copy(l);
    return { ...rest, ...(only === side ? { only } : {}), uid: newId(), x: l.x + dx + by, y: l.y + dy + by, locked: false, ...(group ? { group: group.id } : {}) };
  });
  return {
    layers: [...have, ...layers],
    groups: group ? [...(layout.groups || []), group] : layout.groups,
    uids: layers.map((l) => l.uid),
    group: group?.id || null,
    full: false,
  };
}
