/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What is going on, on the viewers' page: the poll, the giveaway, the shop,
 * questions, game requests. Anybody sees them; doing something needs a
 * sign-in, and the server decides every time whether it counts.
 *
 * Built from text and elements, never from markup.
 */
const WORDS = {
  es: {
    poll: 'Encuesta', pollClosed: 'Resultados', votes: '{n} votos', vote1: '1 voto', vote: 'Votar', yourVote: 'Tu voto', left: 'Quedan {t}',
    giveaway: 'Sorteo', entered: '{n} participan', enter: 'Participar', inIt: 'Ya participas ({n} boletos)',
    subsOnly: 'Solo para suscriptores: participa desde el chat.', minLevel: 'Desde el nivel {n}.',
    shop: 'Tienda', balance: 'Tienes {n}', buy: 'Canjear', liveOnly: 'Solo en directo', yourText: 'Tu texto', optional: 'Tu texto (opcional)', send: 'Enviar',
    bought: '¡Listo! Te quedan {n}.',
    questions: 'Preguntas', questionHint: 'Escribe tu pregunta para el directo', asked: 'Pregunta enviada.',
    requests: 'Juegos pedidos', requestsHow: 'Los juegos se piden en Discord.', planned: 'Planeado',
    requestsOpenHow: 'Pide un juego o vota por uno de la lista. También se piden en Discord.', requestHint: '¿Qué juego quieres ver?',
    request: 'Pedir', requested: '¡Pedido! Ya está en la lista.', sameGame: 'Ese juego ya estaba pedido: te sumamos a sus votos.', voteFor: 'Votar', voted: 'Votado',
    signInToJoin: 'Inicia sesión para participar.',
    why: {
      link: 'Escribe solo el nombre del juego, sin enlaces.', closed: 'Esto ya terminó.', bad: 'Esa opción no existe.', already: 'Eso ya lo hiciste.', broke: 'No tienes suficientes puntos.',
      cooldown: 'Disponible otra vez en {s} s.', limit: 'Ya no se puede en este directo.', offline: 'Solo funciona en directo.',
      input: 'Necesita un texto.', failed: 'No funcionó; te devolvimos los puntos.', gone: 'Ya no está disponible.',
      off: 'Las preguntas están cerradas.', empty: 'Escribe algo primero.', wait: 'Espera {s} s para enviar otra.',
      subs_only: 'Solo para suscriptores: participa desde el chat.', level: 'Necesitas el nivel {level}.', platform: 'No es para tu plataforma.',
      role: 'Participa desde Discord.', full: 'Ya no caben más.', slow_down: 'Un momento…', signed_out: 'Inicia sesión otra vez.',
      busy: 'Hay mucha gente. Prueba en un momento.', try_again: 'No hubo respuesta. Prueba en un momento.',
      many: 'Ya tienes {n} pedidos esperando. Espera a que se juegue alguno.', requests_off: 'Los pedidos están cerrados.',
    },
  },
  en: {
    poll: 'Poll', pollClosed: 'Results', votes: '{n} votes', vote1: '1 vote', vote: 'Vote', yourVote: 'Your vote', left: '{t} left',
    giveaway: 'Giveaway', entered: '{n} entered', enter: 'Enter', inIt: 'You’re in ({n} tickets)',
    subsOnly: 'Subscribers only: enter from chat.', minLevel: 'From level {n}.',
    shop: 'Shop', balance: 'You have {n}', buy: 'Redeem', liveOnly: 'Live only', yourText: 'Your text', optional: 'Your text (optional)', send: 'Send',
    bought: 'Done! You have {n} left.',
    questions: 'Questions', questionHint: 'Write your question for the stream', asked: 'Question sent.',
    requests: 'Game requests', requestsHow: 'Games are requested on Discord.', planned: 'Planned',
    requestsOpenHow: 'Request a game or vote for one on the list. You can also request on Discord.', requestHint: 'What game do you want to see?',
    request: 'Request', requested: 'Requested! It’s on the list.', sameGame: 'That game was already requested: your vote was added to it.', voteFor: 'Vote', voted: 'Voted',
    signInToJoin: 'Sign in to join in.',
    why: {
      link: 'Write only the game’s name, without links.', closed: 'This has ended.', bad: 'That option doesn’t exist.', already: 'You already did that.', broke: 'You don’t have enough points.',
      cooldown: 'Available again in {s} s.', limit: 'Not available again this stream.', offline: 'Only works while live.',
      input: 'This needs some text.', failed: 'That didn’t work; your points are back.', gone: 'That’s no longer available.',
      off: 'Questions are closed.', empty: 'Write something first.', wait: 'Wait {s} s to send another.',
      subs_only: 'Subscribers only: enter from chat.', level: 'You need level {level}.', platform: 'Not open to your platform.',
      role: 'Enter from Discord.', full: 'No more room.', slow_down: 'One moment…', signed_out: 'Sign in again.',
      busy: 'A lot of people are here. Try again in a moment.', try_again: 'There was no answer. Try again in a moment.',
      many: 'You already have {n} requests waiting. Wait until one is played.', requests_off: 'Requests are closed.',
    },
  },
};

export const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'on') e.addEventListener('click', v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return e;
};
export const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''));

/** A window like the rest of the page's: a bar with its title, and what goes in it. */
export const windowOf = (id, title, ...kids) => el('section', { class: 'card', id, 'aria-label': title },
  el('div', { class: 'titlebar' }, el('span', { class: 'dots' }, el('i'), el('i'), el('i')), el('span', {}, title)),
  el('div', { class: 'body' }, ...kids));

/**
 * The part of the page about what is going on.
 * `ask(where, send)` is the page's own; `refresh()` asks again for everything.
 */
export function createNow({ lang, ask, refresh, place }) {
  const w = WORDS[lang];
  const number = (n) => Number(n || 0).toLocaleString(lang);
  const votes = (n) => (n === 1 ? w.vote1 : fill(w.votes, { n: number(n) }));
  /** What the last press said, by where it was pressed: it outlives the page being drawn again. */
  const notes = new Map();
  const noteFor = (key) => {
    const e = el('p', { class: 'small', role: 'status' });
    e.dataset.note = key;
    e.textContent = notes.get(key)?.text || '';
    return e;
  };
  const minutes = (ms) => {
    const s = Math.ceil(ms / 1000);
    return s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`;
  };
  /** What came back, said: its own line under what was pressed. */
  const said = (r) => (r.ok ? '' : fill(w.why[r.why || r.error] || w.why.try_again, { s: r.seconds, level: r.level, n: r.n }));

  /** One press at a time; the answer under it, then everything asked for again. */
  async function press(button, note, send, done) {
    button.disabled = true;
    const key = note.dataset.note;
    try {
      const r = await ask('/api/do', send);
      const text = r.ok ? (done ? done(r) : '') : said(r);
      clearTimeout(notes.get(key)?.timer);
      notes.set(key, { text, timer: setTimeout(() => { notes.delete(key); const e = place.querySelector(`[data-note="${CSS.escape(key)}"]`); if (e) e.textContent = ''; }, 10_000) });
      note.textContent = text;
      if (r.ok || r.why === 'already') {
        await refresh();
        // What everybody sees is kept 5 s by the page's program: asked again once that is over, what was just done is in it.
        setTimeout(() => refresh(), 5500);
      }
    } finally { button.disabled = false; }
  }

  function poll(p, mine, signedIn) {
    const most = Math.max(1, ...p.counts);
    const note = noteFor('poll');
    const open = p.mode === 'open';
    return windowOf('poll', open ? w.poll : w.pollClosed,
      el('h2', {}, p.question),
      el('ol', { class: 'answers' }, ...p.options.map((option, i) => {
        const share = p.total ? Math.round((p.counts[i] || 0) / p.total * 100) : 0;
        const chosen = mine?.vote === i;
        const bar = el('span', { class: 'answer-bar' });
        bar.style.width = `${Math.round((p.counts[i] || 0) / most * 100)}%`;
        const row = el('span', { class: 'answer-row' }, el('span', { class: 'answer-text' }, `${i + 1}. ${option}`), el('span', { class: 'answer-share' }, `${share}%`));
        const inside = [bar, row, chosen ? el('span', { class: 'answer-mine' }, w.yourVote) : null];
        if (!open || !signedIn) return el('li', { class: `answer${chosen ? ' chosen' : ''}` }, ...inside);
        const button = el('button', { type: 'button', class: `answer${chosen ? ' chosen' : ''}`, 'aria-pressed': String(chosen) }, ...inside);
        button.addEventListener('click', () => press(button, note, { what: 'vote', option: i }));
        return el('li', {}, button);
      })),
      el('p', { class: 'small' }, [votes(p.total), open && p.left ? fill(w.left, { t: minutes(p.left) }) : ''].filter(Boolean).join(' · ')),
      open && !signedIn ? el('p', { class: 'small' }, w.signInToJoin) : null,
      note);
  }

  function giveaway(g, mine, signedIn) {
    const note = noteFor('giveaway');
    const button = signedIn && !mine?.tickets && !g.subsOnly ? el('button', { type: 'button', class: 'way' }, w.enter) : null;
    if (button) button.addEventListener('click', () => press(button, note, { what: 'enter' }));
    return windowOf('giveaway', w.giveaway,
      el('h2', {}, g.prize || w.giveaway),
      el('p', { class: 'small' }, [fill(w.entered, { n: number(g.count) }), g.left ? fill(w.left, { t: minutes(g.left) }) : ''].filter(Boolean).join(' · ')),
      g.minLevel ? el('p', { class: 'small' }, fill(w.minLevel, { n: g.minLevel })) : null,
      g.subsOnly ? el('p', { class: 'warn' }, w.subsOnly) : null,
      mine?.tickets ? el('p', { class: 'who' }, fill(w.inIt, { n: mine.tickets })) : null,
      button,
      !signedIn && !g.subsOnly ? el('p', { class: 'small' }, w.signInToJoin) : null,
      note);
  }

  function shop(items, unit, balance, signedIn) {
    const name = `${unit.emoji ? `${unit.emoji} ` : ''}${unit.name}`;
    return windowOf('shop', w.shop,
      signedIn ? el('p', { class: 'who' }, fill(w.balance, { n: `${number(balance)} ${name}` })) : el('p', { class: 'small' }, w.signInToJoin),
      el('ul', { class: 'items' }, ...items.map((it) => {
        const note = noteFor(`item-${it.id}`);
        const field = it.input !== 'none' ? el('input', { type: 'text', maxLength: 300, placeholder: it.input === 'required' ? w.yourText : w.optional, 'aria-label': it.input === 'required' ? w.yourText : w.optional }) : null;
        const button = signedIn ? el('button', { type: 'button', class: 'way', disabled: balance < it.cost }, `${w.buy} · ${number(it.cost)}`) : null;
        if (button) {
          button.addEventListener('click', () => press(button, note, { what: 'redeem', item: it.id, input: field?.value || '' }, (r) => {
            if (field) field.value = '';
            return fill(w.bought, { n: `${number(r.balance)} ${name}` });
          }));
        }
        return el('li', { class: 'item' },
          el('p', { class: 'item-name' }, `${it.emoji ? `${it.emoji} ` : ''}${it.name}`),
          el('p', { class: 'item-cost' }, `${number(it.cost)} ${name}${it.liveOnly ? ` · ${w.liveOnly}` : ''}`),
          it.description ? el('p', { class: 'small' }, it.description) : null,
          signedIn ? field : null, button, note);
      })));
  }

  function asking(signedIn) {
    const note = noteFor('ask');
    if (!signedIn) return windowOf('questions', w.questions, el('p', { class: 'small' }, w.signInToJoin));
    const field = el('textarea', { maxLength: 280, rows: 3, placeholder: w.questionHint, 'aria-label': w.questionHint });
    const button = el('button', { type: 'button', class: 'way' }, w.send);
    button.addEventListener('click', () => press(button, note, { what: 'ask', text: field.value }, () => { field.value = ''; return w.asked; }));
    return windowOf('questions', w.questions, field, button, note);
  }

  function requests(list, open, mine, signedIn) {
    const note = noteFor('requests');
    const mineNow = new Set(mine?.requests || []);
    const rows = list.map((r) => {
      const has = mineNow.has(r.id);
      const button = open && signedIn ? el('button', { type: 'button', class: `vote-for${has ? ' chosen' : ''}`, disabled: has, 'aria-pressed': String(has) }, has ? w.voted : w.voteFor) : null;
      if (button && !has) button.addEventListener('click', () => press(button, note, { what: 'second', item: r.id }));
      return el('li', {},
        el('span', { class: 'when' }, r.text),
        el('span', { class: 'what' }, [votes(r.votes), r.planned ? w.planned : ''].filter(Boolean).join(' · ')),
        button);
    });
    let asking = [];
    if (open && signedIn) {
      const field = el('input', { type: 'text', maxLength: 120, placeholder: w.requestHint, 'aria-label': w.requestHint });
      const button = el('button', { type: 'button', class: 'way' }, w.request);
      button.addEventListener('click', () => press(button, note, { what: 'request', text: field.value }, (r) => { field.value = ''; return r.same ? w.sameGame : w.requested; }));
      asking = [field, button];
    } else if (open) asking = [el('p', { class: 'small' }, w.signInToJoin)];
    return windowOf('requests', w.requests,
      rows.length ? el('ol', { class: 'streams requests' }, ...rows) : null,
      el('p', { class: 'small' }, open ? w.requestsOpenHow : w.requestsHow),
      ...asking, note);
  }

  /** Everything drawn again from what the server said. A field being typed in is left alone until it is sent. */
  function show(now, mine, card) {
    if (!now) return;
    const typing = place.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (typing) return;
    const signedIn = Boolean(mine);
    const parts = [];
    if (now.poll) parts.push(poll(now.poll, mine, signedIn));
    if (now.giveaway) parts.push(giveaway(now.giveaway, mine, signedIn));
    if (now.questions) parts.push(asking(signedIn));
    if (now.shop.length && now.points) parts.push(shop(now.shop, now.points, card?.points?.balance || 0, signedIn));
    if (now.requests && (now.requests.length || now.requestsOpen)) parts.push(requests(now.requests, now.requestsOpen, mine, signedIn));
    place.replaceChildren(...parts);
  }

  return { show };
}
