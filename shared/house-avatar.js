/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The house avatar: the one drawn wherever the app wants "the avatar" and
 * nobody chose one — an avatar layer that names none, somebody in the voice
 * call with no look of their own, the Avatar & mic screen's preview.
 *
 * '' is the built-in one (shared/avatar.js and its art files). Anything else
 * is the id of a pixel avatar in the Pixel avatars tab, which then stands in
 * for the built-in one everywhere it would have been drawn: an edition that
 * ships without the built-in character's art names its example here.
 */
export const HOUSE_CHARACTER = 'example-sandwichxample';

/**
 * The pixel avatar to draw for `id` (a layer's character, a look's kit):
 * that one when it is in `avatars`, else the house one when there is one,
 * else null — the built-in avatar.
 *
 * An edition with a house avatar has no built-in art to fall back on, so
 * with the house one deleted too it draws the first pixel avatar there is
 * rather than nothing. Somebody who deleted the example and brought in their
 * own avatar got empty layers, and a "Drawn as" list showing their avatar as
 * if it were chosen while the layer drew nothing — choosing it again changed
 * nothing, since it already looked chosen. Null there only with no pixel
 * avatar at all.
 */
export function kitFor(id, avatars = []) {
  const list = (Array.isArray(avatars) ? avatars : []).filter((p) => p && typeof p === 'object');
  const named = id ? list.find((p) => p.id === id) : null;
  if (named) return named;
  if (!HOUSE_CHARACTER) return null;
  return list.find((p) => p.id === HOUSE_CHARACTER) || list[0] || null;
}
