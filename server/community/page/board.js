/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The last stream (recap.js), the leaderboard and the commands, on the
 * viewers' page: for anybody, and with a viewer's own place marked once they
 * sign in.
 *
 * Built from text and elements, never from markup.
 */
import { el, fill, windowOf } from './now.js';
import { recapWindow } from './recap.js';

const WORDS = {
  es: {
    board: 'Clasificación', level: 'Nivel', points: 'Puntos', streak: 'Racha', levelN: 'Nivel {n}', streakN: '{n} directos seguidos', you: 'Tú', empty: 'Aquí no hay nadie todavía.',
    hide: 'Ocultarme de la clasificación', unhide: 'Mostrarme en la clasificación', hidden: 'No apareces en la clasificación: solo tú ves tu puesto. Tus logros tampoco se anuncian en el chat.', hideHow: '¿No quieres estar aquí? Inicia sesión y ocúltate.',
    failed: 'No hubo respuesta. Prueba en un momento.',
    commands: 'Comandos', commandsHow: 'Escribe esto en el chat del directo.', subscribers: 'Suscriptores', vips: 'VIP',
    says: {
      rank: 'Tu nivel y tu puesto.', top: 'Quién tiene el nivel más alto.', balance: 'Cuántos puntos tienes.', shopWord: 'Lo que puedes conseguir con tus puntos.',
      redeem: 'Gasta puntos en algo de la tienda.', profile: 'Tu perfil: nivel, puntos y directos.', question: 'Envía una pregunta para el directo.', plan: 'Lo que está previsto para hoy.', uptime: 'Cuánto lleva el directo.', followage: 'Desde cuándo sigues el canal en Twitch.', quote: 'Una frase guardada del directo: cualquiera, por su número o por sus palabras.', versus: 'Cómo va el versus.',
      bet: 'Apuesta puntos: escribe cuántos después.', duel: 'Reta a alguien por puntos: escribe su nombre y cuántos.', heist: 'Prepara un atraco con puntos, o entra al que hay: escribe cuántos después.',
    },
  },
  en: {
    board: 'Leaderboard', level: 'Level', points: 'Points', streak: 'Streak', levelN: 'Level {n}', streakN: '{n} streams in a row', you: 'You', empty: 'Nobody here yet.',
    hide: 'Hide me from the leaderboard', unhide: 'Show me on the leaderboard', hidden: 'You’re hidden: only you see your place. Your achievements aren’t announced in chat either.', hideHow: 'Don’t want to be here? Sign in and hide yourself.',
    failed: 'There was no answer. Try again in a moment.',
    commands: 'Commands', commandsHow: 'Type these in the stream’s chat.', subscribers: 'Subscribers', vips: 'VIPs',
    says: {
      rank: 'Your level and your place.', top: 'Who has the highest level.', balance: 'How many points you have.', shopWord: 'What you can get with your points.',
      redeem: 'Spend points on something from the shop.', profile: 'Your profile: level, points and streams.', question: 'Send a question for the stream.', plan: 'What is planned for today.', uptime: 'How long the stream has been on.', followage: 'Since when you follow the channel on Twitch.', quote: 'Something said on stream and kept: any of them, by its number, or by its words.', versus: 'How the match is going.',
      bet: 'Bet points: type how many after it.', duel: 'Challenge somebody for points: type their name and how many.', heist: 'Start a heist with points, or join the one going on: type how many after it.',
    },
  },
};
/** Asked for again after this long: it changes far slower than a poll does. */
const EVERY_MS = 60_000;

/** `ask(where, send)` is the page's own; `refresh()` asks again for whoever is signed in. */
export function createBoard({ lang, ask, refresh, place }) {
  const w = WORDS[lang];
  const number = (n) => Number(n || 0).toLocaleString(lang);
  let more = null;
  let askedAt = 0;
  /** This viewer's: { name (as the board has it), hidden, places, last (their part in the last stream) }, or null for nobody signed in. */
  let mine = null;
  let tab = '';
  let songsOpen = false;
  let note = '';
  let drawn = '';

  const amount = (what, n) => (what === 'level' ? fill(w.levelN, { n: number(n) }) : what === 'streak' ? fill(w.streakN, { n: number(n) }) : `${number(n)}${more.unit ? ` ${more.unit}` : ''}`);

  function row(what, r, isMe, apart = false) {
    return el('li', { class: [isMe && 'you', apart && 'apart'].filter(Boolean).join(' ') },
      el('span', { class: 'place' }, `#${number(r.place)}`),
      el('span', { class: 'name' }, r.name, isMe ? el('span', { class: 'badge' }, w.you) : null),
      el('span', { class: 'n' }, amount(what, r.n)));
  }

  function leaderboard(boards) {
    const open = boards.find((b) => b.what === tab) || boards[0];
    const me = mine?.places?.[open.what];
    // The list and their own place are asked for at different times: somebody may have moved up a little in between, so the name decides.
    const myRow = me && !mine.hidden ? open.rows.find((r) => r.name === mine.name && Math.abs(r.place - me.place) <= 3) : null;
    const tabs = el('div', { class: 'tabs', role: 'group', 'aria-label': w.board }, ...boards.map((b) => {
      const button = el('button', { type: 'button', class: 'tab', 'aria-pressed': String(b === open) }, w[b.what]);
      button.dataset.press = b.what;
      button.addEventListener('click', () => { tab = b.what; draw(); });
      return button;
    }));
    let choice = el('p', { class: 'small' }, w.hideHow);
    if (mine) {
      choice = el('button', { type: 'button', class: 'quiet-button' }, mine.hidden ? w.unhide : w.hide);
      choice.dataset.press = 'hide';
      choice.addEventListener('click', async () => {
        choice.disabled = true;
        const said = await ask('/api/do', { what: 'hide', option: !mine.hidden });
        note = said.ok ? '' : w.failed;
        if (said.ok) await load(true);
        await refresh();
        draw();
      });
    }
    return windowOf('board', w.board, tabs,
      open.rows.length ? el('ol', { class: 'board' }, ...open.rows.map((r) => row(open.what, r, r === myRow)),
        // Further down than what is shown, or left out: their own place, which nobody else sees.
        me && !myRow ? row(open.what, { ...me, name: mine.name }, true, true) : null) : el('p', { class: 'small' }, w.empty),
      mine?.hidden ? el('p', { class: 'small' }, w.hidden) : null,
      choice, el('p', { class: 'small', role: 'status' }, note));
  }

  const commands = (list) => windowOf('commands', w.commands, el('p', { class: 'small' }, w.commandsHow),
    el('ul', { class: 'commands' }, ...list.map((c) => el('li', {},
      el('p', { class: 'words', translate: false }, ...c.words.map((t) => el('code', {}, t))),
      el('p', { class: 'what' }, w.says[c.says] || c.about || ''),
      c.who.length || c.cost ? el('p', { class: 'small' }, [...(c.cost ? [`${Number(c.cost).toLocaleString(lang)} ${more.unit || w.points.toLowerCase()}`] : []), ...c.who.map((r) => w[r])].join(' · ')) : null))));

  /** Drawn again only when something changed, with the button that was pressed still in hand. */
  function draw() {
    if (!more) return;
    const now = JSON.stringify([more, mine, tab, note]);
    if (now === drawn) { for (const b of place.querySelectorAll('button')) b.disabled = false; return; }
    drawn = now;
    const held = place.contains(document.activeElement) ? document.activeElement.dataset.press : '';
    place.replaceChildren(...[more.recap ? recapWindow({ lang, recap: more.recap, mine: mine?.last, open: songsOpen, toggled: (is) => { songsOpen = is; } }) : null, more.boards?.length ? leaderboard(more.boards) : null, more.commands?.length ? commands(more.commands) : null].filter(Boolean));
    if (held) place.querySelector(`[data-press="${held}"]`)?.focus();
  }

  async function load(now = false) {
    if (!now && Date.now() - askedAt < EVERY_MS) return;
    askedAt = Date.now();
    const said = await ask('/api/more');
    if (!said.error) more = said;
  }

  return {
    /** What the page knows of whoever is here, and the rest asked for again when it is time. */
    async show(who) { mine = who; await load(); draw(); },
  };
}
