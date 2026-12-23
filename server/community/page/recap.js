/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The last stream, on the viewers' page: for whoever missed it, and with
 * their own part in it for somebody signed in.
 *
 * Built from text and elements, never from markup.
 */
import { el, fill, windowOf } from './now.js';

const WORDS = {
  es: { title: 'Último directo', vod: 'Ver el directo en Twitch', clips: 'Clips', clip: 'Clip', songs1: 'La canción que sonó', songs: 'Las {n} canciones que sonaron', there1: 'Estuviste ahí: escribiste 1 mensaje.', there: 'Estuviste ahí: escribiste {n} mensajes.' },
  en: { title: 'Last stream', vod: 'Watch it on Twitch', clips: 'Clips', clip: 'Clip', songs1: 'The song that played', songs: 'The {n} songs that played', there1: 'You were there: you wrote 1 message.', there: 'You were there: you wrote {n} messages.' },
};

/** "2 h 5 min". */
const length = (minutes) => [Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} h` : '', minutes % 60 ? `${minutes % 60} min` : ''].filter(Boolean).join(' ');
const link = (url, text, props = {}) => (/^https:\/\//.test(url) ? el('a', { href: url, target: '_blank', rel: 'noopener', ...props }, text) : null);

/** `mine` is { messages } or nothing; `open` is whether the songs are unfolded, and `toggled` hears it change. */
export function recapWindow({ lang, recap, mine, open, toggled }) {
  const w = WORDS[lang];
  const day = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(recap.startedAt));
  const vod = link(recap.vod, w.vod, { class: 'way' });
  if (vod) vod.dataset.brand = 'twitch';
  let songs = null;
  if (recap.songs.length) {
    songs = el('details', { class: 'songs', open },
      el('summary', {}, fill(recap.songs.length === 1 ? w.songs1 : w.songs, { n: recap.songs.length })),
      el('ul', { class: 'song-list' }, ...recap.songs.map((s) => el('li', {}, el('b', {}, s.title), s.artist ? ` · ${s.artist}` : ''))));
    songs.addEventListener('toggle', () => toggled(songs.open));
  }
  return windowOf('recap', w.title,
    el('p', { class: 'small' }, [day, length(recap.minutes)].filter(Boolean).join(' · ')),
    recap.title ? el('h2', {}, recap.title) : null,
    recap.games.length ? el('ul', { class: 'chips' }, ...recap.games.map((g) => el('li', {}, g))) : null,
    mine ? el('p', { class: 'linked-note' }, fill(mine.messages === 1 ? w.there1 : w.there, { n: Number(mine.messages).toLocaleString(lang) })) : null,
    vod,
    recap.clips.length ? el('div', { class: 'more' }, el('h3', {}, w.clips),
      el('ul', { class: 'clips' }, ...recap.clips.map((c) => el('li', {}, link(c.url, c.title || w.clip))))) : null,
    songs);
}
