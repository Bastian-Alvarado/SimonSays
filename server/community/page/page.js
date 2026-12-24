/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The viewers' page. What it is told is written as text, never as markup.
 *
 * It never holds a sign-in: that is in a cookie no script can read. What
 * Twitch or Discord send back is handed over once and taken out of the
 * address first.
 */
import { createNow } from './now.js';
import { createBoard } from './board.js';
import { createBadges } from './badges.js';

const WORDS = {
  es: {
    title: 'Comunidad', live: 'En directo', away: 'Ahora mismo no se puede cargar. Prueba en un momento.',
    ways: 'Inicia sesión', waysWhy: 'Mira tu nivel, tus puntos y tu racha.', twitch: 'Iniciar sesión con Twitch', discord: 'Iniciar sesión con Discord', code: 'Iniciar sesión con un código',
    hello: 'Hola, {name}', card: 'Tu tarjeta', signout: 'Cerrar sesión',
    level: 'Nivel', xp: '{xp} / {next} XP para el nivel {up}', rank: 'Puesto', rankOf: '#{rank} de {total}', points: 'Puntos',
    streams: 'Directos', streak: 'Racha', best: 'Mejor racha: {n}', since: 'En la comunidad desde {date}',
    fresh: 'Aún no nos conocemos: escribe en el chat del próximo directo y aquí verás tu nivel.',
    how: 'Escribe esto en el chat del directo, en YouTube, TikTok, Twitch o Discord:', copy: 'Copiar', copied: 'Copiado',
    waiting: 'Esperando tu mensaje. El código sirve durante 10 minutos.',
    warn: 'Escribe solo códigos de esta página. Si alguien te manda uno, no lo escribas: esa persona iniciaría sesión como tú.', back: 'Volver',
    isItYou: '¿Eres tú?', on: '{name} en {platform}', yes: 'Sí, soy yo', no: 'No soy yo',
    schedule: 'Próximos directos', zone: 'Los horarios están en tu zona horaria.',
    not_accepted: 'No se pudo iniciar sesión. Prueba otra vez.', try_again: 'No hubo respuesta al iniciar sesión. Prueba en un momento.',
    busy: 'Hay mucha gente iniciando sesión. Prueba en un minuto.', code_gone: 'Ese código ya no sirve. Pide uno nuevo.', cancelled: 'No iniciaste sesión.',
    keptTitle: 'Qué guarda esta página de ti', keptWhat: 'Tus inicios de sesión: cómo y cuándo iniciaste sesión en cada dispositivo. Cada uno se cierra solo en la fecha indicada.', keptHidden: 'También guarda que pediste no aparecer en la clasificación.',
    keptItem: '{way} · desde el {from} · hasta el {until}', byCode: 'Con un código',
    keptChat: 'Tu nivel, tus puntos y tu racha salen del chat y los guarda {name}, como en el directo. Si quieres que los borre, pídeselo.',
    signoutAll: 'Cerrar sesión en todos los dispositivos', theChannel: 'el canal', home: '← Todos los enlaces',
    more: 'Vincula tus otras cuentas', moreWhat: 'Tu nivel y tus puntos de todas partes, juntos en una sola cuenta.', linkWith: 'Vincular {name}', linkCode: 'Vincular {name} con un código',
    linkHow: 'Escribe esto en el chat del directo desde tu otra cuenta, en {name}:', or: ' o ',
    linkAgain: 'Un paso más: confirma que {me} también es tu cuenta. Desde ella, escribe esto en el chat del directo:', linkAgainBar: 'Confirma tu cuenta',
    linkWarn: 'Escribe solo códigos de esta página. Si alguien te manda uno, no lo escribas: tus puntos pasarían a su cuenta.',
    bothYou: '¿También eres tú?', joining: 'Se unirá a {me}, con sus niveles y puntos sumados. Solo {name} puede deshacerlo, y lo sumado no vuelve a separarse.', yesLink: 'Sí, vincular', noLink: 'No, volver',
    linked: 'Listo: {name} de {platform} ahora es parte de tu cuenta.', link_cancelled: 'No se vinculó ninguna cuenta.',
    already_linked: 'Esa cuenta ya es parte de la tuya.', two_of_one: 'No se pudo vincular: quedarían dos cuentas de la misma plataforma. Pídelo en el directo si las dos son tuyas.', signed_out: 'Inicia sesión otra vez.',
    commentWhy: '¿No hay directo? En YouTube también sirve como comentario en el último video.', comment: 'Dejarlo como comentario',
    commentHow: 'Copia el código y déjalo como un comentario nuevo en este video. Puede tardar un minuto en llegar aquí. Cualquiera puede verlo: después puedes borrarlo.', video: 'Abrir «{title}»',
    comments_off: 'Hoy ya no se pueden usar comentarios. Escríbelo en el chat del próximo directo.', no_video: 'No hay ningún video donde comentar. Escríbelo en el chat del próximo directo.',
  },
  en: {
    title: 'Community', live: 'Live now', away: 'This can’t be loaded right now. Try again in a moment.',
    ways: 'Sign in', waysWhy: 'See your level, your points and your streak.', twitch: 'Sign in with Twitch', discord: 'Sign in with Discord', code: 'Sign in with a code',
    hello: 'Hi, {name}', card: 'Your card', signout: 'Sign out',
    level: 'Level', xp: '{xp} / {next} XP to level {up}', rank: 'Rank', rankOf: '#{rank} of {total}', points: 'Points',
    streams: 'Streams', streak: 'Streak', best: 'Best streak: {n}', since: 'In the community since {date}',
    fresh: 'We haven’t met yet: chat during the next stream and your level will show up here.',
    how: 'Type this in the stream’s chat, on YouTube, TikTok, Twitch or Discord:', copy: 'Copy', copied: 'Copied',
    waiting: 'Waiting for your message. The code works for 10 minutes.',
    warn: 'Only type codes from this page. If somebody sends you one, don’t type it: they would be signed in as you.', back: 'Back',
    isItYou: 'Is this you?', on: '{name} on {platform}', yes: 'Yes, that’s me', no: 'Not me',
    schedule: 'Next streams', zone: 'Times are in your time zone.',
    not_accepted: 'That sign-in didn’t work. Try again.', try_again: 'There was no answer while signing in. Try again in a moment.',
    busy: 'A lot of people are signing in. Try again in a minute.', code_gone: 'That code no longer works. Get a new one.', cancelled: 'You weren’t signed in.',
    keptTitle: 'What this page keeps about you', keptWhat: 'Your sign-ins: how and when you signed in, on each device. Each one ends by itself on the date shown.', keptHidden: 'It also keeps that you asked to be left out of the leaderboard.',
    keptItem: '{way} · since {from} · until {until}', byCode: 'With a code',
    keptChat: 'Your level, points and streak come from chat and are kept by {name}, just like on stream. To have them deleted, ask them.',
    signoutAll: 'Sign out on every device', theChannel: 'the channel', home: '← All the links',
    more: 'Link your other accounts', moreWhat: 'Your level and points from everywhere, together in one account.', linkWith: 'Link {name}', linkCode: 'Link {name} with a code',
    linkHow: 'Type this in the stream’s chat from your other account, on {name}:', or: ' or ',
    linkAgain: 'One more step: confirm that {me} is your account too. From it, type this in the stream’s chat:', linkAgainBar: 'Confirm your account',
    linkWarn: 'Only type codes from this page. If somebody sends you one, don’t type it: your points would go to their account.',
    bothYou: 'Is this you too?', joining: 'It will be joined to {me}, with levels and points added together. Only {name} can undo it, and what was added together is not split again.', yesLink: 'Yes, link it', noLink: 'No, go back',
    linked: 'Done: {name} on {platform} is now part of your account.', link_cancelled: 'No account was linked.',
    already_linked: 'That account is already part of yours.', two_of_one: 'It couldn’t be linked: you would have two accounts on the same platform. Ask during the stream if both are yours.', signed_out: 'Sign in again.',
    commentWhy: 'No stream on? On YouTube it also works as a comment on the latest video.', comment: 'Leave it as a comment',
    commentHow: 'Copy the code and post it as a new comment on this video. It can take a minute to get here. Anybody can see it: you can delete it afterwards.', video: 'Open “{title}”',
    comments_off: 'Comments can’t be used any more today. Type it in chat during the next stream.', no_video: 'There is no video to comment on. Type it in chat during the next stream.',
  },
};
const PLATFORMS = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', discord: 'Discord' };
const lang = (navigator.language || 'es').toLowerCase().startsWith('es') ? 'es' : 'en';
const words = WORDS[lang];
const COMMAND = lang === 'es' ? '!entrar' : '!signin';
const LINK_COMMAND = lang === 'es' ? '!vincular' : '!link';
const at = (id) => document.getElementById(id);
const put = (id, text) => { at(id).textContent = text; };
/** The name is whatever somebody called themselves: put in as it is, "$&" and all. */
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''));
const number = (n) => Number(n || 0).toLocaleString(lang);

let ways = { twitch: '', discord: '', code: false, comment: false };
let timer = 0;
/** Who is signed in, as the server last said: null for nobody. */
let signed = null;
let lastMine = null;
/** Adding another account: the code and the question on screen are about that, and the card waits behind them. */
let linking = false;
/** Whose page it is, for saying who keeps what. */
let channelName = '';
const now = createNow({ lang, ask: (where, send) => ask(where, send), refresh: () => refresh(), place: at('now') });
const board = createBoard({ lang, ask: (where, send) => ask(where, send), refresh: () => refresh(), place: at('more-now') });
const badges = createBadges({ lang, place: at('badges') });

/** Everything asked for again: what is going on, and this viewer's part in it. */
async function refresh() {
  const channel = await ask('/api/channel');
  if (channel.error) return;
  at('live').hidden = !channel.live;
  showSchedule(channel.schedule);
  const said = signed ? await ask('/api/me') : {};
  if (signed && said.me && said.card) { showCard(said.me, said.card, said.kept); showBoard(said); badges.show(said.badges); }
  if (signed && said.status === 200 && !said.me) { signed = null; linking = false; showWays(); }
  // A moment without an answer about them: what was known stays, rather than the page forgetting they signed in.
  if (said.mine) lastMine = { mine: said.mine, card: said.card };
  now.show(channel.now, signed && (said.mine || lastMine?.mine), said.card || lastMine?.card);
  await board.show(signed && myBoard);
}

/** Their places on the leaderboard, and whether they are left out of it: the one other thing the page keeps of them. */
let myBoard = null;
function showBoard(said) {
  myBoard = said.board ? { ...said.board, name: said.board.name || said.me.name, last: said.last } : null;
  at('kept-hidden').hidden = !said.board?.hidden;
}

function show(which) {
  clearTimeout(timer);
  for (const id of ['in', 'ways', 'typing', 'asking']) at(id).hidden = id !== which;
}
const problem = (code) => put('problem', code ? words[code] || words.not_accepted : '');

/** Asked of the page's own address. { status, ...answer }; a status of 0 is no answer at all. */
async function ask(where, send) {
  try {
    const res = await fetch(where, send ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(send) } : undefined);
    const said = await res.json().catch(() => ({}));
    if (res.status === 429) return { status: 429, error: 'busy' };
    if (res.status >= 500) return { status: res.status, error: 'try_again' };
    return { ...said, status: res.status };
  } catch { return { status: 0, error: 'try_again' }; }
}

// ------------------------------------------------------------ what is on screen

function showWays() {
  // Nobody signed in: the next one to sign in here does not start from somebody else's.
  badges.show(null);
  at('twitch').hidden = !ways.twitch;
  at('discord').hidden = !ways.discord;
  at('code').hidden = !ways.code;
  show(ways.twitch || ways.discord || ways.code ? 'ways' : '');
}

/** A list item of text, with the platform's colour when it has one. */
function item(text, brand) {
  const li = document.createElement('li');
  li.textContent = text;
  if (brand && PLATFORMS[brand]) li.dataset.brand = brand;
  return li;
}

/** Their sign-ins, which is all the page itself keeps of them. */
function showKept(kept) {
  const day = (t) => new Date(t).toLocaleDateString(lang, { day: 'numeric', month: 'long' });
  at('kept-list').replaceChildren(...(kept || []).map((k) => item(fill(words.keptItem, { way: k.way === 'code' ? words.byCode : PLATFORMS[k.way] || k.way, from: day(k.at), until: day(k.until) }))));
  put('kept-chat', fill(words.keptChat, { name: channelName || words.theChannel }));
}

function showCard(me, card, kept) {
  signed = me;
  showKept(kept);
  put('hello', fill(words.hello, { name: me.name }));
  at('accounts').replaceChildren(...(card?.accounts || [me]).map((a) => item([PLATFORMS[a.platform] || a.platform, a.name].filter(Boolean).join(' · '), a.platform)));
  const level = card?.level;
  at('level').hidden = !level;
  if (level) {
    put('level-n', number(level.level));
    const pct = Math.round(Math.min(1, Math.max(0, level.progress)) * 100);
    at('bar-fill').style.width = `${pct}%`;
    at('bar').setAttribute('aria-valuenow', String(pct));
    put('xp', fill(words.xp, { xp: number(level.xp), next: number(level.next), up: number(level.level + 1) }));
  }
  at('rank-tile').hidden = !level?.rank;
  if (level?.rank) put('rank', fill(words.rankOf, { rank: number(level.rank.rank), total: number(level.rank.total) }));
  at('points-tile').hidden = !card?.points;
  if (card?.points) {
    put('points-word', card.points.name || words.points);
    put('points', `${number(card.points.balance)}${card.points.emoji ? ` ${card.points.emoji}` : ''}`);
  }
  put('streams', number(card?.streams));
  put('streak', number(card?.streak));
  at('streak').title = fill(words.best, { n: number(card?.bestStreak) });
  const since = card?.since ? new Date(card.since) : null;
  put('since', since ? fill(words.since, { date: since.toLocaleDateString(lang, { month: 'long', year: 'numeric' }) }) : '');
  // Signed in, but never in chat yet: nothing counted.
  at('new').hidden = Boolean(card?.since);
  showMore((card?.accounts || [me]).map((a) => a.platform));
  if (!linking) show('in');
}

/** The platforms they have no account of here yet: Twitch and Discord by signing in there, the rest by a code in chat. */
let byCode = [];
function showMore(have) {
  const missing = Object.keys(PLATFORMS).filter((p) => !have.includes(p));
  for (const p of ['twitch', 'discord']) at(`link-${p}`).hidden = !missing.includes(p) || !ways[p];
  byCode = ways.code ? missing.filter((p) => !ways[p]) : [];
  at('link-code').hidden = !byCode.length;
  put('link-code', fill(words.linkCode, { name: named(byCode) }));
  at('more').hidden = !missing.some((p) => ways[p]) && !byCode.length;
}
const named = (list) => list.map((p) => PLATFORMS[p]).join(', ').replace(/, ([^,]*)$/, `${words.or}$1`);

/** The code and the question say what they are for: coming in, adding an account, or ('again') the one signed in saying yes too. */
function sayFor(link) {
  linking = link;
  const name = channelName || words.theChannel;
  const mine = fill(words.on, { name: signed?.name, platform: PLATFORMS[signed?.platform] });
  put('typing-bar', link === 'again' ? words.linkAgainBar : link ? words.more : words.code);
  put('how', link === 'again' ? fill(words.linkAgain, { me: mine }) : link ? fill(words.linkHow, { name: named(byCode) }) : words.how);
  put('warn', link ? words.linkWarn : words.warn);
  put('asking-bar', link ? words.more : words.code);
  put('is-it-you', link ? words.bothYou : words.isItYou);
  at('joining').hidden = !link;
  put('joining', link ? fill(words.joining, { me: mine, name }) : '');
  put('yes', link ? words.yesLink : words.yes);
  put('no', link ? words.noLink : words.no);
}

async function showMe(me, focus = true) {
  const said = await ask('/api/me');
  showCard(said.me || me, said.card, said.kept);
  badges.show(said.badges);
  await refresh();
  if (focus) at('hello').focus();
}

/** A code can be a YouTube comment too: offered first, then the video to leave it on. */
function showComment(video) {
  at('by-comment').hidden = !video && !(ways.comment && (linking === 'again' ? signed?.platform === 'youtube' : !linking || byCode.includes('youtube')));
  put('comment-how', video ? words.commentHow : words.commentWhy);
  at('comment').hidden = Boolean(video);
  at('video').hidden = !video;
  if (!video) return;
  at('video').href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
  put('video', fill(words.video, { title: video.title }));
}

async function leaveComment() {
  problem('');
  const said = await ask('/api/code/comment', {});
  if (!said.video) return problem(said.error);
  showComment(said.video);
  at('video').focus();
}

function showCode(code, link = false, video = null) {
  sayFor(link);
  showComment(video);
  put('line', `${link ? LINK_COMMAND : COMMAND} ${code}`);
  put('copy', words.copy);
  show('typing');
  watch();
}

function showAsk(who, link = false) {
  sayFor(link);
  put('typed-by', fill(words.on, { name: who.name, platform: PLATFORMS[who.platform] || who.platform }));
  show('asking');
  at('yes').focus();
}

function showSchedule(list) {
  at('schedule').hidden = !list?.length;
  if (!list?.length) return;
  const when = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  at('streams-list').replaceChildren(...list.map((s) => {
    const li = document.createElement('li');
    const date = document.createElement('span');
    date.className = 'when';
    date.textContent = Number.isNaN(Date.parse(s.start)) ? '' : when.format(new Date(s.start));
    const what = document.createElement('span');
    what.className = 'what';
    what.textContent = [s.title, s.category].filter(Boolean).join(' · ');
    li.append(date, what);
    return li;
  }));
}

/** Whether the code was typed yet, asked every few seconds while it is on screen. */
function watch() {
  timer = setTimeout(async () => {
    const said = await ask('/api/code');
    if (at('typing').hidden) return;
    if (said.error) return watch();
    if (said.problem) return stopLinking(said.problem);
    if (said.again) { if (said.agreed) return (await confirmLink()) === 'retry' ? watch() : undefined; }
    else if (said.who) return showAsk(said.who, said.link);
    if (said.code && said.commentsOff && !at('video').hidden) { at('by-comment').hidden = true; problem('comments_off'); }
    if (!said.code) { if (linking) return stopLinking((await ask('/api/me')).me === null ? 'signed_out' : 'code_gone'); problem('code_gone'); return showWays(); }
    return watch();
  }, 3000);
}

async function getCode() {
  problem('');
  const said = await ask('/api/code', {});
  if (!said.code) { problem(said.error); return showWays(); }
  return showCode(said.code);
}

// ------------------------------------------------------------ their other accounts

/** Back to the card, with what went wrong if anything did. */
async function stopLinking(code = '') {
  linking = false;
  show('in');
  problem(code);
  if (code === 'signed_out') { signed = null; showWays(); }
  await ask('/api/link/cancel', {});
}

/** What Twitch or Discord sent back, or nothing for a code to type: then either the question or the code. */
async function addAccount(send = {}) {
  problem('');
  put('linked-note', '');
  const said = await ask('/api/link', send);
  if (said.who) return showAsk(said.who, true);
  if (said.code) return showCode(said.code, true);
  return stopLinking(said.error || 'try_again');
}

async function confirmLink() {
  problem('');
  const said = await ask('/api/link/confirm', {});
  if (said.again) return showCode(said.again, 'again');
  if (!said.linked && (said.error === 'busy' || said.error === 'try_again')) { problem(said.error); return 'retry'; }
  if (!said.linked) return stopLinking(said.error);
  linking = false;
  await showMe(signed);
  put('linked-note', fill(words.linked, { name: said.linked.name, platform: PLATFORMS[said.linked.platform] || said.linked.platform }));
}

// ------------------------------------------------------------ Twitch and Discord

const STATE = 'community-signin';

/** Off to Twitch or Discord, with a word of our own for them to bring back: a link somebody else made has not got it. */
function leaveFor(way, link = false) {
  const state = `${way}.${link ? 'link' : 'in'}.${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  sessionStorage.setItem(STATE, state);
  const to = new URL(way === 'twitch' ? 'https://id.twitch.tv/oauth2/authorize' : 'https://discord.com/oauth2/authorize');
  to.search = new URLSearchParams({
    client_id: ways[way], redirect_uri: `${location.origin}/`, state,
    response_type: way === 'twitch' ? 'token' : 'code', scope: way === 'twitch' ? '' : 'identify',
    // Always their own page first, with the account it is about: the browser may be signed in to another one.
    ...(way === 'twitch' ? { force_verify: 'true' } : { prompt: 'consent' }),
  });
  location.assign(to);
}

/** Back from one of them: what they sent, taken out of the address before anything else. */
function cameBack() {
  const sent = new URLSearchParams(location.hash.slice(1) || location.search);
  const state = sent.get('state');
  if (!state) return null;
  history.replaceState(null, '', '/');
  const ours = sessionStorage.getItem(STATE);
  sessionStorage.removeItem(STATE);
  if (state !== ours) return { error: 'not_accepted' };
  const [way, why] = state.split('.');
  const link = why === 'link';
  if (sent.get('error')) return { error: link ? 'link_cancelled' : 'cancelled', link };
  return { way, link, proof: sent.get(way === 'twitch' ? 'access_token' : 'code') };
}

// ------------------------------------------------------------ the buttons

/** One press at a time. */
const on = (id, fn) => at(id).addEventListener('click', async () => {
  at(id).disabled = true;
  try { await fn(); } finally { at(id).disabled = false; }
});
on('twitch', () => leaveFor('twitch'));
on('discord', () => leaveFor('discord'));
on('code', getCode);
on('link-twitch', () => leaveFor('twitch', true));
on('link-discord', () => leaveFor('discord', true));
on('link-code', () => addAccount());
on('comment', leaveComment);
on('back', () => { if (linking) return stopLinking(); problem(''); return showWays(); });
on('no', () => (linking ? stopLinking() : getCode()));
on('yes', async () => {
  if (linking) return confirmLink();
  problem('');
  const said = await ask('/api/code/confirm', {});
  if (said.me) return showMe(said.me);
  problem(said.error);
  // Busy or cut off: the code is still good, and so is the button.
  if (said.error === 'code_gone' || said.error === 'not_accepted') showWays();
});
/** Signed out here, or everywhere: the page goes back to its ways in. */
async function leave(where) {
  const said = await ask(where, {});
  if (said.error) return problem(said.error);
  problem('');
  signed = null;
  put('linked-note', '');
  at('kept').open = false;
  showWays();
  await refresh();
}
on('signout', () => leave('/api/signout'));
on('signout-all', () => leave('/api/signout/all'));
on('copy', async () => {
  try { await navigator.clipboard.writeText(at('line').textContent); put('copy', words.copied); } catch { getSelection().selectAllChildren(at('line')); }
});

// ------------------------------------------------------------ starting

document.documentElement.lang = lang;
document.title = words.title;
const LABELS = {
  home: 'home', tag: 'title', live: 'live', 'card-title': 'card', 'ways-bar': 'ways', 'ways-title': 'ways', 'ways-why': 'waysWhy', twitch: 'twitch', discord: 'discord', code: 'code',
  'level-word': 'level', 'rank-word': 'rank', 'points-word': 'points', 'streams-word': 'streams', 'streak-word': 'streak', new: 'fresh', signout: 'signout', 'kept-title': 'keptTitle', 'kept-what': 'keptWhat', 'kept-hidden': 'keptHidden', 'signout-all': 'signoutAll', 'more-title': 'more', 'more-what': 'moreWhat',
  'typing-bar': 'code', how: 'how', copy: 'copy', comment: 'comment', waiting: 'waiting', warn: 'warn', back: 'back',
  'asking-bar': 'code', 'is-it-you': 'isItYou', yes: 'yes', no: 'no', 'schedule-bar': 'schedule', 'schedule-title': 'schedule', 'schedule-zone': 'zone',
};
for (const [id, word] of Object.entries(LABELS)) put(id, words[word]);
for (const p of ['twitch', 'discord']) put(`link-${p}`, fill(words.linkWith, { name: PLATFORMS[p] }));

const back = cameBack();
const channel = await ask('/api/channel');
if (channel.error) {
  put('name', words.title);
  put('note', words.away);
} else {
  channelName = channel.name || '';
  put('name', channel.name || words.title);
  if (/^https:\/\//.test(channel.home || '')) { at('home').href = channel.home; at('home').hidden = false; }
  if (channel.name) document.title = `${channel.name} · ${words.title}`;
  at('live').hidden = !channel.live;
  ways = channel.signIn;
  showSchedule(channel.schedule);
  const said = back?.proof && !back.link ? await ask('/api/signin', { way: back.way, proof: back.proof }) : await ask('/api/me');
  if (said.me && said.card) showCard(said.me, said.card, said.kept);
  else if (said.me) await showMe(said.me, false);
  else {
    // Come back to with a code still going: a phone may have dropped the page while its owner was in the chat.
    const code = back ? {} : await ask('/api/code');
    if (code.who) showAsk(code.who);
    else if (code.code) showCode(code.code, false, code.video);
    else showWays();
    // Back from linking with nobody signed in any more: say so, rather than only show the ways in.
    problem(back?.error || said.error || (back?.link ? 'signed_out' : ''));
  }
}
// Signed in, and halfway through adding an account: back from Twitch or Discord, or with a code still going.
if (signed) {
  if (back?.link && back.proof) await addAccount({ way: back.way, proof: back.proof });
  else if (back?.error) problem(back.error);
  else {
    const code = await ask('/api/code');
    if (code.link && code.problem) await stopLinking(code.problem);
    else if (code.again) { if (!code.agreed || (await confirmLink()) === 'retry') showCode(code.code, 'again', code.video); }
    else if (code.link && code.who) showAsk(code.who, true);
    else if (code.link && code.code) showCode(code.code, true, code.video);
  }
}
// What is going on, drawn now and asked for again while the page is in view.
if (!channel.error) {
  if (!signed) { now.show(channel.now, null, null); board.show(null); }
  else await refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 15_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
