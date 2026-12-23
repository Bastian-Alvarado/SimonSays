/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What a viewer wrote, made fit to be read aloud: cut to a length, without
 * links, without a letter or a laugh going on for ever, and checked against
 * the streamer's blocked words — however they were dressed up.
 *
 * Used by engine/speech.js for every line spoken, alerts included.
 */

/** Things seen, not heard: accents, zero-width characters, decorated letters. ñ is a letter of its own, or "año" would be another word. */
const flat = (text) => String(text ?? '').replace(/ñ/g, '\u0001').replace(/Ñ/g, '\u0001').normalize('NFKD').replace(/n\u0303/gi, '\u0001')
  .replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase().replace(/\u0001/g, 'ñ');

const LOOKS_LIKE = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const unleet = (w) => (/\p{L}/u.test(w) ? w.replace(/[013457@$!]/g, (c) => LOOKS_LIKE[c]) : w);

/** Every way one written word may be meant: as it is, with 4 for a, and with a letter held down let go of. */
function waysOf(word) {
  const out = new Set();
  for (const w of [word, unleet(word.replace(/!+$/, ''))]) {
    const letters = w.replace(/[^\p{L}\p{N}]/gu, '');
    if (!letters) continue;
    out.add(letters).add(letters.replace(/(.)\1{2,}/gu, '$1')).add(letters.replace(/(.)\1{2,}/gu, '$1$1'));
  }
  return out;
}

/** The ways one chunk between spaces may be meant: whole ("pu-ta"), and each part between marks ("hola,puta"). */
function readings(chunk) {
  const c = flat(chunk);
  const out = waysOf(c);
  for (const part of c.split(/[^\p{L}\p{N}@$!]+/u)) for (const w of waysOf(part)) out.add(w);
  return out;
}

const patternOf = (word) => {
  const parts = flat(word).replace(/[^\p{L}\p{N}*]/gu, '').split('*').map((p) => p.replace(/[^\p{L}\p{N}]/gu, ''));
  return parts.join('') ? new RegExp(`^${parts.join('[\\p{L}\\p{N}]*')}$`, 'u') : null;
};

/** A list as typed, a word or phrase to a line or between commas; "put*" stands for every word that begins so. */
export function cleanWords(list) {
  const lines = Array.isArray(list) ? list : String(list ?? '').split(/[\n,;]/);
  return [...new Set(lines.map((w) => String(w ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter((w) => /[\p{L}\p{N}]/u.test(w)))].slice(0, 500);
}

/**
 * Every blocked word in a text: [{ word, from, to }], in chunks between
 * spaces. A phrase has to come whole; letters written apart are one word.
 */
export function findBlocked(text, words) {
  const chunks = String(text ?? '').split(/\s+/).filter(Boolean);
  const read = chunks.map(readings);
  const has = (i, re) => i < read.length && [...read[i]].some((w) => re.test(w));
  const spelled = [];
  for (let i = 0; i < chunks.length;) {
    let j = i;
    while (j < chunks.length && flat(chunks[j]).replace(/[^\p{L}\p{N}@$!]/gu, '').length === 1) j += 1;
    if (j - i >= 3) spelled.push({ from: i, to: j, ways: waysOf(chunks.slice(i, j).map((c) => flat(c).replace(/[^\p{L}\p{N}@$!]/gu, '')).join('')) });
    i = Math.max(j, i + 1);
  }
  const out = [];
  for (const word of words) {
    const parts = word.split(' ').map(patternOf).filter(Boolean);
    if (!parts.length) continue;
    for (let i = 0; i < chunks.length; i += 1) if (parts.every((re, k) => has(i + k, re))) out.push({ word, from: i, to: i + parts.length });
    // Anywhere in letters written apart: where the word starts and ends in them is anybody's guess.
    const letters = flat(word).replace(/[^\p{L}\p{N}]/gu, '');
    if (letters.length >= 3) for (const s of spelled) if ([...s.ways].some((w) => w.includes(letters))) out.push({ word, from: s.from, to: s.to });
  }
  return out;
}

/** The text without the blocked words in it. */
export function withoutBlocked(text, found) {
  return String(text).split(/\s+/).filter(Boolean).filter((_, i) => !found.some((f) => i >= f.from && i < f.to)).join(' ');
}

/** A word, a dot and an ending is a link; an ending that is also a word ("hola.me voy") only with something after a slash. */
const LINK = /(?:https?:\/\/|www\.)\S+|(?<![\p{L}\p{N}@.])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*(?:\.(?:com|net|org|tv|gg|io|xyz|stream|dev|ly|mx|cl|ru|uk)(?:\/\S*)?(?![\p{L}\p{N}.])|\.\p{L}{2,8}\/\S+)/giu;
export const withoutLinks = (text) => String(text).replace(LINK, ' ');

/** A letter, a laugh, an emoji or a word said over and over, down to a few times. */
export const withoutEcho = (text) => String(text)
  // Not a number people say: 1000000 has six of the same.
  .replace(/(\S{1,8}?)\1{3,}/gu, (all, one) => (/^\d+$/.test(one) && all.length <= 9 ? all : one.repeat(3)))
  .replace(/(?<!\S)(\S+)(?:\s+\1(?!\S)){3,}/gu, '$1 $1 $1');

/** At most this many characters, ending at a word where there is one. 0 for any. */
export function cutTo(text, max) {
  const s = [...String(text)];
  if (!max || s.length <= max) return String(text);
  const cut = s.slice(0, max).join('');
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim();
}
