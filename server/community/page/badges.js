/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A viewer's achievements, on their own card: what they have, then what is
 * still to get and how far it is.
 *
 * Built from text and elements, never from markup.
 */
import { el, fill } from './now.js';

/** One of something, and more of it. */
const WORDS = {
  es: {
    title: 'Logros', count: '{n} de {of}', next: 'Siguiente: {next} · llevas {n}', first: 'Llevas {n} de {next}', done: 'Completado',
    streams: ['1 directo', '{n} directos'], streak: ['1 directo seguido', '{n} directos seguidos'], messages: ['1 mensaje', '{n} mensajes'], level: ['Nivel 1', 'Nivel {n}'],
    years: ['1 año aquí', '{n} años aquí'], platforms: ['1 plataforma', '{n} plataformas vinculadas'], wins: ['1 sorteo ganado', '{n} sorteos ganados'],
    requests: ['1 petición tuya jugada', '{n} peticiones tuyas jugadas'], bought: ['1 compra en la tienda', '{n} compras en la tienda'],
  },
  en: {
    title: 'Achievements', count: '{n} of {of}', next: 'Next: {next} · you’re at {n}', first: 'You’re at {n} of {next}', done: 'Complete',
    streams: ['1 stream', '{n} streams'], streak: ['1 stream in a row', '{n} streams in a row'], messages: ['1 message', '{n} messages'], level: ['Level 1', 'Level {n}'],
    years: ['1 year here', '{n} years here'], platforms: ['1 platform', '{n} linked platforms'], wins: ['1 giveaway won', '{n} giveaways won'],
    requests: ['1 request of yours played', '{n} requests of yours played'], bought: ['1 thing from the shop', '{n} things from the shop'],
  },
};

export function createBadges({ lang, place }) {
  const w = WORDS[lang];
  const number = (n) => Number(n || 0).toLocaleString(lang);
  let drawn = '';

  function badge(b) {
    const shown = b.got || b.next;
    const how = !b.next ? w.done : fill(b.got ? w.next : w.first, { n: number(b.n), next: number(b.next) });
    return el('li', { class: b.got ? (b.next ? 'got' : 'got all') : 'locked' },
      el('span', { class: 'medal', 'aria-hidden': 'true' }, number(shown)),
      el('span', { class: 'badge-text' },
        el('span', { class: 'badge-name' }, fill(w[b.what][shown === 1 ? 0 : 1], { n: number(shown) })),
        el('span', { class: 'small' }, how)));
  }

  return {
    /** Theirs, or nothing when the streamer has them off. */
    show(list) {
      const now = JSON.stringify(list || null);
      if (now === drawn) return;
      drawn = now;
      const known = (list || []).filter((b) => w[b.what]);
      place.hidden = !known.length;
      if (!known.length) return place.replaceChildren();
      const got = known.filter((b) => b.got);
      return place.replaceChildren(
        el('h3', {}, w.title, ' ', el('span', { class: 'small' }, fill(w.count, { n: number(got.length), of: number(known.length) }))),
        el('ul', { class: 'badges' }, ...[...got, ...known.filter((b) => !b.got)].map(badge)));
    },
  };
}
