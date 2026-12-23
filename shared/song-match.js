/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Which of Spotify's answers is the song somebody asked for.
 *
 * Asked for one result, Spotify often gives another song by that artist, or
 * another artist's: "Linkin Park Numb" answered "What I've Done". Asked for
 * ten, the right one is nearly always among them, though not always first. So
 * ten are asked for and compared here with what was typed, in whatever order:
 * "numb linkin park", "linkin park numb", "numb de linkin park", "numb".
 */

/** Joins a song to its artist when typed; counted only when the song's own name has it. */
const JOINERS = new Set(['de', 'del', 'by', 'from', 'por', 'ft', 'feat', 'featuring', 'con', 'with', 'y', 'and', 'the', 'la', 'el', 'los', 'las']);
/** Said about a song rather than being part of its name. */
const CHATTER = new Set(['song', 'cancion', 'official', 'oficial', 'video', 'videoclip', 'lyrics', 'lyric', 'letra', 'audio', 'hd', '4k', 'mv']);
/** Another version of a song: never the one meant unless it was asked for. */
const VERSIONS = ['karaoke', 'instrumental', 'cover', 'tribute', 'tributo', 'remix', 'mix', 'live', 'vivo', 'acoustic', 'acustico', 'acustica', 'slowed', 'reverb', 'sped', 'speed', 'nightcore', 'hardtekk', 'lofi', '8d', 'demo', 'edit', 'version', 'orchestral', 'piano', 'arranged'];

export const plain = (text) => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const wordsOf = (text) => plain(text).split(' ').filter(Boolean);

/** A song's name without what follows it: "Creep - Acoustic", "Shallow (From …)". */
const bare = (name) => String(name ?? '').replace(/\s+[-–—]\s+.*$/, '').replace(/\s*[([].*$/, '').trim() || String(name ?? '');

/** Letters to change to make one word the other, up to `most`; past it, more than `most`. */
function apart(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** How well a typed word is one of these: 1 the same, a little less with a slip in a long one, 0 not there. */
function among(word, list) {
  if (list.includes(word)) return 1;
  const slips = word.length >= 8 ? 2 : word.length >= 5 ? 1 : 0;
  return slips && list.some((w) => apart(word, w, slips) <= slips) ? 0.8 : 0;
}

/** What was typed without the words said about a song, for a second try: "la cancion numb official video" is "numb". */
export const withoutChatter = (typed) => plain(typed).replace(/^(la|una|the) (?=cancion|song)/, '').split(' ').filter((w) => w && !CHATTER.has(w)).join(' ');

/** A score under this is not what was typed. */
export const FITS = 2;

/** 0 to about 6: how much this song is what was typed. */
export function songScore(track, typed) {
  const asked = wordsOf(typed);
  const title = wordsOf(bare(track.name));
  const whole = wordsOf(track.name);
  const artists = (track.artists || []).flatMap((a) => wordsOf(a.name ?? a));
  const all = [...whole, ...artists];
  const matters = asked.filter((w) => !CHATTER.has(w) && !(JOINERS.has(w) && !all.includes(w)));
  if (!matters.length || !title.length) return 0;
  const found = matters.reduce((n, w) => n + among(w, all), 0) / matters.length;
  const named = title.reduce((n, w) => n + among(w, asked), 0) / title.length;
  const extra = whole.filter((w) => VERSIONS.includes(w) && !asked.includes(w)).length;
  const missing = VERSIONS.filter((w) => asked.includes(w) && !whole.includes(w) && !artists.includes(w)).length;
  return found * 3 + named * 2 + (track.popularity || 0) / 100 - Math.min(1.2, extra * 0.6) - missing * 0.4;
}

/**
 * The song meant, out of Spotify's answers in Spotify's order; null for none.
 *
 * When none of them has the words typed, Spotify found it some other way — by
 * a line of its lyrics, or a name in other letters — and its first is taken.
 */
export function pickSong(tracks, typed) {
  const list = (tracks || []).filter((t) => t?.uri && t.is_playable !== false);
  if (!list.length) return null;
  const scored = list.map((track, i) => ({ track, score: songScore(track, typed) - i * 0.03 }));
  const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
  return best.score >= FITS ? best.track : list[0];
}
