/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Which of the chat's lines the dock shows while a filter is on
 * (web/components/ChatFilter.tsx): one platform's, and of those everything,
 * only what mentions you, or only questions. It decides what is looked at,
 * never what is kept: turning it off brings every line back.
 */

import { fold, bareName } from './send-suggest.js';

/** @typedef {{ platform: string, kind: string }} ChatFilterChoice `platform` '' for all of them; `kind` '' for everything, 'mentions' or 'questions'. */

/** @type {ChatFilterChoice} */
export const NO_FILTER = Object.freeze({ platform: '', kind: '' });
export const filterOn = (f) => Boolean(f?.platform || f?.kind);

/** The names typed in the box, as a list: split on commas, without an @. */
export const nameList = (text) => String(text || '').split(',').map(bareName).filter((n) => n.length > 1);

const PART_OF_A_WORD = /[\p{L}\p{N}_]/u;

/** Whether a message says one of these names, with an @ or without, as a word of its own: "simon" is not in "simonetta". */
export function mentions(msg, names) {
  const text = fold(msg);
  return (names || []).some((name) => {
    const n = fold(bareName(name));
    if (n.length < 2) return false;
    for (let at = text.indexOf(n); at >= 0; at = text.indexOf(n, at + 1)) {
      if (!PART_OF_A_WORD.test(text[at - 1] || '') && !PART_OF_A_WORD.test(text[at + n.length] || '')) return true;
    }
    return false;
  });
}

/**
 * Whether a message asks something: a question mark beside some words, or the
 * question command. A link's "?v=" is not one, nor is "???", nor another
 * command that happens to have the mark in it ("!cancion?").
 */
export function asksSomething(msg, questionWord = '') {
  const text = String(msg || '').trim();
  if (text.startsWith('!')) return Boolean(questionWord) && fold(text.split(/\s+/)[0]) === fold(questionWord);
  const words = text.replace(/\S*(?:https?:\/\/|www\.)\S*/gi, ' ');
  return /[?¿]/.test(words) && /\p{L}/u.test(words);
}

/**
 * The lines to show. For mentions and questions, the channel's own accounts
 * are left out (the streamer's stay for a moderator, whom they may be talking
 * to) and so are events, which nobody typed.
 */
export function filterLines(lines, filter, { names = [], questionWord = '', isMod = false } = {}) {
  if (!filterOn(filter)) return lines;
  return (lines || []).filter((line) => {
    if (filter.platform && line.platform !== filter.platform) return false;
    if (!filter.kind) return true;
    if (line.isEvent || line.isBot || (line.isBroadcaster && !isMod)) return false;
    return filter.kind === 'mentions' ? mentions(line.msg, names) : asksSomething(line.msg, questionWord);
  });
}
