/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A name a viewer typed that nobody goes by, for the app's answer to repeat.
 * Only what could be a name is repeated: a link typed as one would otherwise
 * be posted by the bot, which chat filters let through.
 */
export function saidName(name) {
  const plain = String(name ?? '').trim().replace(/^@/, '');
  return /^[\p{L}\p{M}\p{N}_ -]{1,30}$/u.test(plain) ? plain : 'Esa persona';
}
