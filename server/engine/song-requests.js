/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Song requests: who asked for which song, in the order they will play.
 *
 * Spotify takes songs into its queue but never gives one back: nothing put
 * there can be taken out or moved. So the list is kept here, and Spotify is
 * handed one song at a time, the one to play next. The rest can still be
 * taken off, moved up or blocked; the one already handed over is skipped as
 * it starts when it is taken off. The list is emptied when the stream ends.
 *
 * Asked for through the "Add to queue" step ("!sr" with {input}), the screen,
 * or, switched on, words of its own. Whoever cannot have a song is told why.
 */
import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as leveling from '../leveling/index.js';
import * as discord from '../platforms/discord.js';
import * as twitch from '../platforms/twitch.js';
import * as youtube from '../platforms/youtube.js';
import { plain } from '../../shared/song-match.js';
import * as commands from './commands.js';

const log = createLogger('songs');

export const DEFAULT_SONG_SETTINGS = {
  /** Whether songs are taken at all. The streamer and moderators always can. */
  open: true,
  /** The longest song, in minutes; 0 for any. */
  maxMinutes: 10,
  /** How many one person may have waiting; 0 for any number. */
  perPerson: 3,
  explicit: true,
  /** { kind: 'song' | 'artist', id, name, artist } */
  blocked: [],
  /** Words of its own in chat, for whoever has no command of their own for it. */
  chat: { enabled: false, ask: '!sr', undo: '!quitar', list: '!lista' },
};
const MAX_WAITING = 100;
const MAX_PLAYED = 50;
const MAX_BLOCKED = 500;
const RETRY_MS = 30_000;
/** Refused this often, a song is held against the one behind it. */
const REFUSED_TIMES = 3;
const ANSWER_EVERY_MS = 2_000;
/** Between one person's asks in chat, found or not: each is a search, and Spotify only takes so many. */
const ASK_EVERY_MS = 5_000;
/** A skip takes a moment to show; the same song is not skipped twice in it. */
const SKIP_SETTLES_MS = 5_000;

let state = null;
let settings = null;
let spotify = null;
let retryAt = 0;
let handing = null;
let missed = { id: '', at: 0, times: 0 };
let listening = false;
let send = null;
let count = 0;
const answered = new Map();
const asked = new Map();
let lastSkip = { id: '', at: 0 };

const num = (v, min, max, fallback) => { const n = Math.round(Number(v)); return v !== '' && v !== null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
const word = (v, fallback) => { const w = String(v ?? '').trim().split(/\s+/)[0]; return /^[!?.]?[\p{L}\p{N}_-]{1,24}$/u.test(w) ? w : fallback; };

export function cleanSongSettings(incoming, before = DEFAULT_SONG_SETTINGS) {
  const c = { ...before, ...(incoming && typeof incoming === 'object' ? incoming : {}) };
  const chat = { ...DEFAULT_SONG_SETTINGS.chat, ...before.chat, ...(c.chat || {}) };
  return {
    open: c.open !== false,
    maxMinutes: num(c.maxMinutes, 0, 180, before.maxMinutes),
    perPerson: num(c.perPerson, 0, 50, before.perPerson),
    explicit: c.explicit !== false,
    blocked: (Array.isArray(c.blocked) ? c.blocked : []).filter((b) => b?.name && ['song', 'artist'].includes(b.kind)).slice(-MAX_BLOCKED)
      .map((b) => ({ kind: b.kind, id: String(b.id || '').slice(0, 40), name: String(b.name).slice(0, 200), artist: String(b.artist || '').slice(0, 200) })),
    chat: { enabled: chat.enabled === true, ask: word(chat.ask, '!sr'), undo: word(chat.undo, '!quitar'), list: word(chat.list, '!lista') },
  };
}

export const getSongSettings = () => cleanSongSettings(settings?.get());
const list = () => state?.get().list || [];
export const snapshot = () => ({ songRequests: { settings: getSongSettings(), list: list(), played: state?.get().played || [] } });
const publish = () => bus.emit(EVENTS.CONFIG, { key: 'songRequests', value: snapshot().songRequests });
function save(change) {
  state.set({ list: list(), played: state.get().played || [], ...change });
  publish();
}
const patch = (id, more) => save({ list: list().map((r) => (r.id === id ? { ...r, ...more } : r)) });

/** The same song, by its id or — Spotify swaps one release for another by country — by its name and artist. */
const same = (a, b) => Boolean(a && b) && ((a.trackId || a.id) === (b.trackId || b.id)
  || (plain(a.name) !== '' && plain(a.name) === plain(b.name) && plain(a.artist) === plain(b.artist)));

const isBlocked = (track, cfg) => cfg.blocked.some((b) => (b.kind === 'song'
  ? same({ id: b.id, name: b.name, artist: b.artist }, track)
  : (track.artists || []).some((a) => (b.id && a.id === b.id) || plain(a.name) === plain(b.name))));

const refuse = (why, more = {}) => Object.assign(new Error(`song request: ${why}`), { why, ...more });
const clock = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.round((ms % 60_000) / 1000) % 60).padStart(2, '0')}`;

/** Why a song could not be had, in the stream's language, to follow "@name ". */
export function whyNot(err, said = '!sr') {
  switch (err?.why) {
    case 'empty': return `escribe la canción después de ${said}: el nombre y el artista, o su enlace de Spotify.`;
    case 'link': return 'solo sirven enlaces de canciones de Spotify; también puedes escribir el nombre y el artista.';
    case 'not_found': return 'no encontré esa canción en Spotify.';
    case 'closed': return 'ahora mismo no se están pidiendo canciones.';
    case 'too_long': return `${err.song} dura ${clock(err.ms)} y el máximo es de ${err.max} min.`;
    case 'limit': return err.max === 1 ? 'ya tienes una canción en la lista; espera a que suene.' : `ya tienes ${err.max} canciones en la lista; espera a que suene una.`;
    case 'repeated': return `${err.song} ya está en la lista.`;
    case 'playing': return `${err.song} está sonando ahora.`;
    case 'blocked': return 'esa canción no se puede pedir aquí.';
    case 'explicit': return `${err.song} tiene letra explícita y aquí no se puede pedir.`;
    case 'full': return 'la lista está llena; prueba más tarde.';
    default: return 'no pude pedir la canción, Spotify no respondió.';
  }
}

/** Somebody by their person where they have one, so one cap covers every account they linked. */
const uidOf = (who) => (who?.id && who.platform && who.platform !== 'system' ? leveling.personFor(who.platform, String(who.id), who.name || '', who.avatar || '') : '');

/**
 * Ask for a song: words in any order, or a Spotify link. Answers the song,
 * and how many are to play before it (`position` 1 is next); throws with
 * `why` when it cannot be had. `free` is for the streamer and moderators,
 * who are held only to what is blocked and to no song twice.
 */
export async function request(text, who = {}, { free = false } = {}) {
  const cfg = getSongSettings();
  const typed = String(text ?? '').trim().slice(0, 300);
  if (!cfg.open && !free) throw refuse('closed');
  if (!typed) throw refuse('empty');
  const uid = uidOf(who);
  const mine = () => list().filter((r) => r.status !== 'playing' && !r.dropped && (uid ? r.by.uid === uid : false)).length;
  const capped = () => { if (!free && cfg.perPerson && mine() >= cfg.perPerson) throw refuse('limit', { max: cfg.perPerson }); };
  capped();

  let track;
  try {
    track = await spotify.find(typed);
  } catch (err) {
    const reason = { song_not_found: 'not_found', song_link: 'link' }[err.code] || 'failed';
    if (reason === 'failed') log.warn(`could not look a song up: ${err.message}`);
    throw refuse(reason, { cause: err });
  }
  const song = track.name;
  if (isBlocked(track, cfg)) throw refuse('blocked');
  if (!free && !cfg.explicit && track.explicit) throw refuse('explicit', { song });
  if (!free && cfg.maxMinutes && track.durationMs > cfg.maxMinutes * 60_000) throw refuse('too_long', { song, ms: track.durationMs, max: cfg.maxMinutes });
  if (same(spotify.getNowPlaying?.(), track)) throw refuse('playing', { song });
  if (list().some((r) => !r.dropped && same(r, track))) throw refuse('repeated', { song });
  if (list().length >= MAX_WAITING) throw refuse('full');
  // Two asked for at once: the first may have used the last place while this one was being looked up.
  capped();

  const entry = {
    id: `song-${Date.now().toString(36)}-${(count += 1)}`,
    trackId: track.id, uri: track.uri, url: track.url || '', name: track.name, artist: track.artist, artists: track.artists || [],
    album: track.album || '', coverUrl: track.coverUrl || '', durationMs: track.durationMs || 0, explicit: Boolean(track.explicit),
    by: { name: String(who.name || '').slice(0, 80), platform: who.platform || '', uid },
    at: Date.now(), status: 'waiting',
  };
  save({ list: [...list(), entry] });
  await handOver({ now: true });
  // Straight to Spotify, and Spotify would not have it: nothing was asked for, rather than a song that never comes.
  if (list().find((r) => r.id === entry.id)?.status === 'waiting' && !list().some((r) => r.status === 'next')) {
    save({ list: list().filter((r) => r.id !== entry.id) });
    throw refuse('failed');
  }
  const position = list().filter((r) => r.status !== 'playing' && !r.dropped).findIndex((r) => r.id === entry.id) + 1;
  log.info(`"${entry.name}" by ${entry.artist}, asked for by ${entry.by.name || 'the dashboard'} (${position})`);
  return { ...track, position };
}

/** Give Spotify the next one, when it has none of ours waiting. One at a time, whoever asks. */
function handOver({ now = false } = {}) {
  handing = (handing || Promise.resolve()).then(async () => {
    let next = list().find((r) => r.status === 'waiting');
    if (!next || list().some((r) => r.status === 'next') || (!now && Date.now() < retryAt)) return;
    try {
      await spotify.addToQueue(next.uri);
      retryAt = 0;
    } catch (err) {
      retryAt = Date.now() + RETRY_MS;
      log.warn(`Spotify did not take "${next.name}": ${err.message}`);
      const tries = (next.tries || 0) + 1;
      if (tries <= REFUSED_TIMES) save({ list: list().map((r) => (r.id === next.id ? { ...r, tries } : r)) });
      const [first, behind] = list().filter((r) => r.status === 'waiting');
      // Taken off, or moved down, while Spotify was being asked: whichever is first now has its own turn.
      if (tries < REFUSED_TIMES || first?.id !== next.id || !behind) return;
      // Refused time after time: if it takes the one behind, it is this song and not Spotify, and it stops holding up the rest.
      try { await spotify.addToQueue(behind.uri); } catch { return; }
      retryAt = 0;
      log.warn(`"${next.name}" was taken off the list: Spotify refused it ${tries} times and took the next one`);
      save({ list: list().filter((r) => r.id !== next.id) });
      next = behind;
    }
    // Taken off while Spotify was taking it: it is there all the same, so it is skipped when it comes up.
    const still = list().some((r) => r.id === next.id);
    const handed = { ...next, status: 'next', handedAt: Date.now(), ...(still ? {} : { dropped: true }) };
    const rest = list().filter((r) => r.id !== next.id);
    const at = rest.findIndex((r) => r.status === 'waiting');
    save({ list: at < 0 ? [...rest, handed] : [...rest.slice(0, at), handed, ...rest.slice(at)] });
  }).catch((err) => log.warn(`song requests: ${err.message}`));
  return handing;
}

const over = (r) => [{ ...r, status: 'played', endedAt: Date.now() }, ...(state.get().played || [])].slice(0, MAX_PLAYED);

/** What Spotify says is playing, every few seconds. */
async function onPlayer(track) {
  if (!track || !list().length) return;
  const playing = list().find((r) => r.status === 'playing');
  const next = list().find((r) => r.status === 'next');
  if (next && same(track, next)) {
    save({
      list: list().filter((r) => r !== playing && !(next.dropped && r === next)).map((r) => (r === next ? { ...r, status: 'playing' } : r)),
      ...(playing ? { played: over(playing) } : {}),
    });
    if (next.dropped) {
      // The one after it first, or the skip would land on whatever Spotify had lined up.
      await handOver({ now: true });
      await Promise.resolve(spotify.control('next')).catch((err) => log.warn(`could not skip "${next.name}": ${err.message}`));
      return;
    }
  } else if (playing && !same(track, playing)) {
    save({ list: list().filter((r) => r !== playing), played: over(playing) });
  } else if (next) {
    lookForLost(next);
  }
  await handOver();
}

/*
  The one handed over, gone from Spotify's queue without having played: the
  streamer cleared it there, or jumped past it. Two readings in a row that do
  not have it, and the next one goes in; otherwise the list waits for ever.
*/
function lookForLost(next) {
  const q = spotify.getQueue?.();
  // As many as Spotify ever tells: it may well be further down.
  if (!q?.playing || q.full || q.at < next.handedAt + 10_000 || (missed.id === next.id && q.at <= missed.at)) return;
  if (q.tracks.some((t) => same(t, next))) { missed = { id: '', at: 0, times: 0 }; return; }
  missed = { id: next.id, at: q.at, times: missed.id === next.id ? missed.times + 1 : 1 };
  if (missed.times < 2) return;
  log.info(`"${next.name}" is no longer in Spotify's queue: on to the next request`);
  save({ list: list().filter((r) => r.id !== next.id) });
}

/** Whose song this is, for {spotify.requestedBy} and what shows the song; '' for one nobody asked for. */
export const askerOf = (track) => list().find((r) => (r.status === 'playing' || r.status === 'next') && !r.dropped && same(r, track))?.by.name || '';

/** Take one off: at once while it waits here, when it starts if Spotify already has it, and now if it is playing. */
async function takeOff(r) {
  if (r.status === 'waiting') save({ list: list().filter((x) => x.id !== r.id) });
  else if (r.status === 'next') patch(r.id, { dropped: true });
  else if (r.status === 'playing') {
    // Over already, by Spotify's word, or being skipped: another skip would land on the song after it.
    const now = spotify.getNowPlaying?.();
    if ((now && !same(now, r)) || (lastSkip.id === r.id && Date.now() - lastSkip.at < SKIP_SETTLES_MS)) return;
    lastSkip = { id: r.id, at: Date.now() };
    try {
      await spotify.control('next');
    } catch (err) {
      lastSkip = { id: '', at: 0 };
      throw err;
    }
  }
}

const find = (id) => {
  const r = list().find((x) => x.id === id) || (state.get().played || []).find((x) => x.id === id);
  if (!r) throw refusal('song_gone', 'that song is no longer on the list');
  return r;
};

/** The screen's and the dock's. */
export async function control({ op, ...p } = {}, who = {}) {
  switch (op) {
    case 'settings':
      settings.set(cleanSongSettings(p.settings, getSongSettings()));
      publish();
      return { ok: true };
    case 'add': {
      try {
        const s = await request(p.text, { name: who.name || '', platform: 'system' }, { free: true });
        return { ok: true, name: s.name, artist: s.artist, position: s.position };
      } catch (err) {
        const code = { empty: 'song_empty', link: 'song_link', not_found: 'song_not_found', repeated: 'song_repeated', playing: 'song_playing', blocked: 'song_blocked', full: 'song_full' }[err.why];
        if (code === 'song_empty') throw refusal('song_empty', 'type a song first');
        if (code === 'song_link') throw refusal('song_link', 'only links to a song on Spotify work');
        if (code === 'song_not_found') throw refusal('song_not_found', 'Spotify has no such song');
        if (code === 'song_repeated') throw refusal('song_repeated', 'that song is on the list already');
        if (code === 'song_playing') throw refusal('song_playing', 'that song is playing now');
        if (code === 'song_blocked') throw refusal('song_blocked', 'that song or its artist is blocked');
        if (code === 'song_full') throw refusal('song_full', 'the list is full');
        throw refusal('song_failed', 'Spotify did not take the song: open Spotify and try again');
      }
    }
    case 'remove': await takeOff(find(p.id)); return { ok: true };
    case 'keep': patch(find(p.id).id, { dropped: false }); return { ok: true };
    case 'first': {
      const r = find(p.id);
      if (r.status !== 'waiting') return { ok: true };
      const rest = list().filter((x) => x.id !== r.id);
      const at = rest.findIndex((x) => x.status === 'waiting');
      save({ list: at < 0 ? [...rest, r] : [...rest.slice(0, at), r, ...rest.slice(at)] });
      return { ok: true };
    }
    case 'block': {
      const r = find(p.id);
      const artist = r.artists?.[0];
      const what = p.what === 'artist'
        ? { kind: 'artist', id: artist?.id || '', name: artist?.name || r.artist, artist: '' }
        : { kind: 'song', id: r.trackId, name: r.name, artist: r.artist };
      const cfg = getSongSettings();
      if (!cfg.blocked.some((b) => b.kind === what.kind && b.id === what.id && b.name === what.name)) settings.set({ ...cfg, blocked: [...cfg.blocked, what] });
      const now = getSongSettings();
      publish();
      // Every one of theirs goes: those to come first, and then the one playing, which Spotify may not let go of.
      const theirs = list().filter((y) => !y.dropped && isBlocked({ ...y, id: y.trackId }, now));
      for (const x of theirs.filter((y) => y.status !== 'playing')) await takeOff(x);
      for (const x of theirs.filter((y) => y.status === 'playing')) await takeOff(x).catch((err) => log.warn(`blocked "${x.name}", but could not skip it: ${err.message}`));
      return { ok: true };
    }
    case 'unblock': {
      const cfg = getSongSettings();
      settings.set({ ...cfg, blocked: cfg.blocked.filter((b) => !(b.kind === p.kind && b.id === p.id && b.name === p.name)) });
      publish();
      return { ok: true };
    }
    case 'clear':
      save({ list: list().filter((r) => r.status !== 'waiting').map((r) => (r.status === 'next' ? { ...r, dropped: true } : r)) });
      return { ok: true };
    default: throw refusal('unknown_request', `no song request op "${op}"`);
  }
}

// ------------------------------------------------------------ words of its own in chat

const say = {
  twitch: (text) => twitch.say(text, { useBot: true }),
  youtube: (text) => youtube.say(text, { cut: true }),
  discord: (text, chat) => discord.sendMessage(chat.raw?.channelId, text, null, null, null, { allowed_mentions: { parse: [] } }),
};
function reply(chat, text) {
  const now = Date.now();
  if (!send[chat.platform] || now - (answered.get(chat.platform) || 0) < ANSWER_EVERY_MS) return;
  answered.set(chat.platform, now);
  Promise.resolve(send[chat.platform](`@${chat.platform === 'discord' ? discord.sanitise(chat.user) : chat.user} ${text}`, chat)).catch((err) => log.debug(`could not answer on ${chat.platform}: ${err.message}`));
}

export const placeWords = (position) => (position <= 1 ? 'suena después de esta' : `va en el puesto ${position}`);

async function onChat(chat) {
  const { chat: words } = getSongSettings();
  if (!words.enabled || !chat?.userId || chat.isBot || chat.raw?.sentToBoth) return;
  const said = String(chat.msg ?? '').trim();
  const first = said.split(/\s+/)[0].toLowerCase();
  const which = ['ask', 'undo', 'list'].find((k) => words[k].toLowerCase() === first);
  if (!which || commands.ownCommandAnswers(collection('commands', []).get(), collection('actions', []).get(), said, chat.platform)) return;
  const who = { id: chat.userId, name: chat.user, platform: chat.platform, avatar: chat.avatar };
  if (which === 'list') {
    const waiting = list().filter((r) => r.status !== 'playing' && !r.dropped);
    reply(chat, waiting.length ? `${waiting.slice(0, 5).map((r, i) => `${i + 1}. ${r.name} (${r.by.name || '—'})`).join(' · ')}${waiting.length > 5 ? ` y ${waiting.length - 5} más` : ''}` : 'no hay canciones pedidas.');
    return;
  }
  if (which === 'undo') {
    const uid = uidOf(who);
    const last = list().findLast((r) => r.status !== 'playing' && !r.dropped && r.by.uid === uid);
    if (last) await takeOff(last);
    reply(chat, last ? `quité ${last.name} de la lista.` : 'no tienes canciones en la lista.');
    return;
  }
  const free = Boolean(chat.isMod || chat.isBroadcaster);
  const key = `${chat.platform}:${chat.userId}`;
  const now = Date.now();
  if (!free && now - (asked.get(key) || 0) < ASK_EVERY_MS) return;
  if (asked.size > 500) asked.clear();
  asked.set(key, now);
  try {
    const s = await request(said.slice(first.length), who, { free });
    reply(chat, `${s.name} de ${s.artist}: ${placeWords(s.position)}.`);
  } catch (err) {
    reply(chat, whyNot(err, words.ask));
  }
}

/** deps: `spotify` (find, addToQueue, control, getNowPlaying, getQueue, nameAskers), and `say` for tests. */
export function initSongRequests(deps = {}) {
  spotify = deps.spotify || spotify;
  send = { ...say, ...(deps.say || {}) };
  state = collection('song_requests', { list: [], played: [] });
  settings = collection('song_request_settings', DEFAULT_SONG_SETTINGS);
  retryAt = 0;
  spotify?.nameAskers?.(askerOf);
  if (listening) return;
  listening = true;
  bus.on(EVENTS.STATUS, (s) => { if (s?.platform === 'spotify' && s.track) onPlayer(s.track).catch((err) => log.warn(`song requests: ${err.message}`)); });
  bus.on(EVENTS.CHAT, (chat) => { onChat(chat).catch((err) => log.warn(`song request from chat failed: ${err.message}`)); });
  // What was not reached tonight is not played to the next stream, nor to the streamer on their own.
  bus.on('stream:ended', () => { if (list().length) control({ op: 'clear' }).catch(() => {}); });
  const people = (change) => save({ list: list().map(change), played: (state.get().played || []).map(change) });
  bus.on('people:merged', ({ into, from }) => people((r) => (r.by.uid === from ? { ...r, by: { ...r.by, uid: into } } : r)));
  bus.on('people:forgotten', ({ uids }) => people((r) => (uids?.includes(r.by.uid) ? { ...r, by: { name: '', platform: '', uid: '' } } : r)));
}

export const _test = { onPlayer: (t) => onPlayer(t) };
