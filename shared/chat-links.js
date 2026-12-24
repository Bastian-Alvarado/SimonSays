/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The addresses in a chat message, so the dock can offer them to be opened.
 *
 * Anybody can write one, so an address is only ever taken when it is plainly
 * one: http or https, "www.", or a name ending in one of the endings below.
 * Nothing else is a link: no javascript:, no file:, no app's own scheme. What
 * is shown before opening is worked out from the address itself, never from
 * how it was written.
 */

/*
  Endings that make a link without "www." or "https://" in front. Those that
  are also words are one only with something after a slash: in "vale.me voy"
  and "gracias.es que" a dot has lost its space.
*/
const ENDINGS = 'com|net|org|tv|gg|io|app|dev|stream';
const WITH_PATH = `${ENDINGS}|be|me|es|co|live|info|mx|ar|cl|cr|pe|uk|eu|ly|to`;
const FIND = new RegExp(`(?:https?://|www\\.)[^\\s<>"]+|(?<![\\p{L}\\p{N}@._/-])(?:[a-z0-9-]+\\.)+(?:(?:${WITH_PATH})/[^\\s<>"]+|(?:${ENDINGS})(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])(?:[/?#][^\\s<>"]*)?)`, 'giu');

/** What a sentence puts after an address: "(see twitch.tv/ana)." ends before the bracket. */
function trimEnd(text) {
  let out = text;
  for (;;) {
    const last = out[out.length - 1];
    if (/[.,;:!?'"*…]/.test(last || '')) out = out.slice(0, -1);
    else if (last === ')' && !out.includes('(')) out = out.slice(0, -1);
    else if (last === ']' && !out.includes('[')) out = out.slice(0, -1);
    else return out;
  }
}

/** The address as it will be opened, and the site it goes to, or null when it is not one to open. */
export function linkOf(text) {
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.')) return null;
    // "https://twitch.tv@somewhere.else" goes to somewhere.else: the name in front is only there to mislead.
    url.username = '';
    url.password = '';
    return { href: url.href, host: url.hostname.replace(/^www\./, '') };
  } catch { return null; }
}

/**
 * A text cut into its words and its links, in order.
 * @param {string} text
 * @returns {Array<{text: string} | {link: string, href: string, host: string}>} `link` is as it was written.
 */
export function splitLinks(text) {
  const whole = String(text ?? '');
  const parts = [];
  let at = 0;
  for (const m of whole.matchAll(FIND)) {
    const written = trimEnd(m[0]);
    const link = written && linkOf(written);
    if (!link) continue;
    if (m.index > at) parts.push({ text: whole.slice(at, m.index) });
    parts.push({ link: written, ...link });
    at = m.index + written.length;
  }
  if (at < whole.length || !parts.length) parts.push({ text: whole.slice(at) });
  return parts;
}
