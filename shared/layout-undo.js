/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Undo for one layout, taking back a change rather than putting back a copy.
 *
 * A layout can be edited from two places at once: the phone moves the chat, the
 * PC moves the goal. Putting back the layout as it was before the phone's change
 * would also put back the goal. So a step keeps the layout before and after,
 * and only what differs between the two is changed on the layout as it is now.
 */

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

const plain = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** The fields that differ between `was` and `next`, set on `now` as `next` has them. */
const setFields = (now, was, next, skip = []) => {
  const out = { ...now };
  for (const key of new Set([...Object.keys(was), ...Object.keys(next)])) {
    if (skip.includes(key) || same(was[key], next[key])) continue;
    // Settings inside settings the same way: a new font does not bring back the words an action has replaced since.
    if (plain(now[key]) && plain(was[key]) && plain(next[key])) out[key] = setFields(now[key], was[key], next[key]);
    else if (key in next) out[key] = next[key];
    else delete out[key];
  }
  return out;
};

/**
 * What changed from `was` to `next`, done to `now`. Undoing a step is
 * `applyChange(now, after, before)`; doing it again is the other way round.
 */
export function applyChange(now, was, next) {
  const before = new Map((was.layers || []).map((l) => [l.uid, l]));
  const after = new Map((next.layers || []).map((l) => [l.uid, l]));
  const out = setFields(now, was, next, ['id', 'layers']);

  const layers = (now.layers || [])
    .filter((l) => !(before.has(l.uid) && !after.has(l.uid)))
    .map((l) => (before.has(l.uid) && after.has(l.uid) ? setFields(l, before.get(l.uid), after.get(l.uid)) : l));

  // A layer coming back goes just in front of the one it was in front of.
  const order = [...after.keys()];
  for (const [i, uid] of order.entries()) {
    if (before.has(uid) || layers.some((l) => l.uid === uid)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j -= 1) {
      const under = layers.findIndex((l) => l.uid === order[j]);
      if (under >= 0) { at = under + 1; break; }
    }
    layers.splice(at, 0, after.get(uid));
  }

  // The order only if the step changed it: the layers it knew, in the places those layers hold.
  const kept = order.filter((uid) => before.has(uid));
  if (!same([...before.keys()].filter((uid) => after.has(uid)), kept)) {
    const known = layers.filter((l) => after.has(l.uid)).sort((a, b) => order.indexOf(a.uid) - order.indexOf(b.uid));
    for (let i = 0; i < layers.length; i += 1) if (after.has(layers[i].uid)) layers[i] = known.shift();
  }
  return { ...out, layers };
}
