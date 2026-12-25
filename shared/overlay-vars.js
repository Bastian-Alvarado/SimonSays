/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The values a free text layer can put on screen.
 *
 * Named once, here, because three things need the same list: the layer that
 * resolves them, the editor that offers them, and the tests that check the two
 * agree. A picker offering a variable nothing resolves would leave "{foo}" on
 * stream, which is exactly the failure this is arranged to prevent.
 *
 * Everything here is already in the snapshot. Nothing new is fetched, and
 * nothing is computed on the server — a text layer is a different arrangement
 * of what every other overlay is already reading.
 */
import { championOf, matchLine, nextMatch } from './bracket.js';

/**
 * Each entry: the name typed in braces, a label for the picker, and how to get
 * it out of the client's state.
 *
 * Kept as a flat list of single words rather than dotted paths. A person
 * writing "{followers} seguidores" is not thinking about object shapes, and
 * the shapes here are not stable enough to expose — `latestDonation` is a
 * whole object with a currency in it.
 */
export const OVERLAY_VARS = [
  // --- counts ---------------------------------------------------------------
  { name: 'followers', label: 'Follower count', es: 'Cantidad de seguidores', get: (s) => s.stats?.twitchFollowers },
  { name: 'subs', label: 'Subscriber count', es: 'Cantidad de suscriptores', get: (s) => s.stats?.twitchSubs },
  { name: 'viewers', label: 'Viewers now', es: 'Espectadores ahora', get: (s) => s.stats?.twitchViewers },
  { name: 'youtubeViewers', label: 'YouTube viewers now', es: 'Espectadores en YouTube ahora', get: (s) => (s.stats?.youtubeLive ? s.stats?.youtubeViewers : undefined) },
  { name: 'tiktokLikes', label: 'TikTok likes', es: 'Likes de TikTok', get: (s) => s.stats?.tiktokLikes },
  { name: 'tipsTotal', label: 'Tips so far', es: 'Propinas hasta ahora', get: (s) => s.stats?.tipsTotal },

  // --- who did what last ----------------------------------------------------
  { name: 'latestFollower', label: 'Latest follower', es: 'Último seguidor', get: (s) => s.streamTags?.latestFollower?.user },
  { name: 'latestSubscriber', label: 'Latest subscriber', es: 'Último suscriptor', get: (s) => s.streamTags?.latestSubscriber?.user },
  { name: 'latestDonation', label: 'Latest donation (who)', es: 'Última donación (quién)', get: (s) => s.streamTags?.latestDonation?.user },
  { name: 'latestDonationAmount', label: 'Latest donation (how much)', es: 'Última donación (cuánto)', get: (s) => s.streamTags?.latestDonation?.amount },
  { name: 'topDonation', label: 'Biggest donation (who)', es: 'Donación más grande (quién)', get: (s) => s.streamTags?.topDonation?.user },
  { name: 'topDonationAmount', label: 'Biggest donation (how much)', es: 'Donación más grande (cuánto)', get: (s) => s.streamTags?.topDonation?.amount },
  { name: 'latestRaid', label: 'Latest raid', es: 'Última raid', get: (s) => s.streamTags?.latestRaid?.user },

  // --- what is playing ------------------------------------------------------
  { name: 'nowPlaying', label: 'Song playing', es: 'Canción que suena', get: (s) => s.spotifyTrack?.name },
  { name: 'nowPlayingArtist', label: 'Song artist', es: 'Artista de la canción', get: (s) => s.spotifyTrack?.artist },
  // Empty for a song nobody asked for (engine/song-requests.js).
  { name: 'songRequestedBy', label: 'Who asked for the song', es: 'Quién pidió la canción', get: (s) => s.spotifyTrack?.requestedBy },

  // --- what is being played -------------------------------------------------
  { name: 'game', label: 'Game', es: 'Juego', get: (s) => s.run?.game },
  { name: 'platform', label: 'Platform', es: 'Plataforma', get: (s) => s.run?.platform },
  { name: 'gameYear', label: 'Year the game came out', es: 'Año en que salió el juego', get: (s) => s.run?.year },
  { name: 'category', label: 'Category', es: 'Categoría', get: (s) => s.run?.category },
  { name: 'estimate', label: 'Estimate', es: 'Estimado', get: (s) => s.run?.estimate },
  { name: 'runner', label: 'Who is playing', es: 'Quién juega', get: (s) => s.run?.runner?.name },
  { name: 'host', label: 'Who is hosting', es: 'Quién presenta', get: (s) => s.run?.host?.name },
  {
    name: 'commentators',
    label: 'Who is commentating', es: 'Quién comenta',
    // Joined here rather than offered as four variables: a line that reads
    // "con Ana, Bo y Cy" is the thing people write, and building it out of
    // {commentator1}{commentator2} means writing the commas by hand and
    // getting a trailing one whenever somebody leaves. In Spanish, because
    // it is read on stream.
    get: (s) => {
      const names = (s.run?.commentators || []).map((c) => c?.name).filter(Boolean);
      if (names.length < 2) return names[0];
      return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
    },
  },

  // --- what the stream is doing ---------------------------------------------
  {
    name: 'planNow',
    label: 'Plan: happening now', es: 'Plan: lo de ahora',
    get: (s) => (s.plan?.items || []).find((i) => i.id === s.plan?.currentId)?.text,
  },
  {
    name: 'planNext',
    label: 'Plan: up next', es: 'Plan: a continuación',
    get: (s) => {
      const items = s.plan?.items || [];
      const at = items.findIndex((i) => i.id === s.plan?.currentId);
      return items[(at < 0 ? -1 : at) + 1]?.text;
    },
  },

  // --- who is playing tonight ----------------------------------------------
  /*
    From the Players list: "7/15 crewmates" in a lobby, "4 left" in a game.
    Still in is everyone not out, ejected or dead.
  */
  { name: 'playersIn', label: 'Players still in', es: 'Jugadores que siguen dentro', get: (s) => (s.players?.items ? s.players.items.filter((p) => p.state === 'in').length : undefined) },
  { name: 'playersTotal', label: 'Players on the list', es: 'Jugadores en la lista', get: (s) => (s.players?.items ? s.players.items.length : undefined) },

  // --- the poll -------------------------------------------------------------
  { name: 'pollQuestion', label: 'The poll question', es: 'La pregunta de la encuesta', get: (s) => (s.poll && s.poll.mode !== 'idle' ? s.poll.question : undefined) },
  { name: 'pollVotes', label: 'Votes in the poll', es: 'Votos en la encuesta', get: (s) => (s.poll && s.poll.mode !== 'idle' ? s.poll.total : undefined) },
  /* A tie names every answer in it. */
  { name: 'pollLeader', label: 'The answer winning the poll', es: 'La respuesta que va ganando la encuesta', get: (s) => (s.poll?.leaders?.length ? s.poll.leaders.map((i) => s.poll.options[i]).join(' / ') : undefined) },

  // --- the Discord call -----------------------------------------------------
  { name: 'voiceCount', label: 'People in the Discord call', es: 'Personas en la llamada de Discord', get: (s) => (s.voice?.channelId ? (s.voice.members || []).length : undefined) },
  { name: 'voiceTalking', label: 'Who is talking in the Discord call', es: 'Quién habla en la llamada de Discord', get: (s) => ((s.voice?.members || []).filter((m) => m.speaking).map((m) => m.name).join(', ') || undefined) },

  // --- the next stream, from the Twitch schedule ---------------------------
  /*
    In this computer's own time and words, so OBS shows it the way it shows
    {time}. Empty while there is nothing on the schedule, so a line reading
    "Próximo stream: {nextStream}" shows its dash rather than a wrong date.
  */
  { name: 'nextStream', label: 'Next stream: day and time', es: 'Próximo stream: día y hora', get: (s) => nextAt(s, (d) => d.toLocaleString([], { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) },
  { name: 'nextStreamDay', label: 'Next stream: the day', es: 'Próximo stream: el día', get: (s) => nextAt(s, (d) => d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })) },
  { name: 'nextStreamTime', label: 'Next stream: the time', es: 'Próximo stream: la hora', get: (s) => nextAt(s, (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) },
  { name: 'nextStreamIn', label: 'Next stream: how long until', es: 'Próximo stream: cuánto falta', get: (s) => nextAt(s, (d) => untilWords(d)) },
  { name: 'nextStreamTitle', label: 'Next stream: its title', es: 'Próximo stream: su título', get: (s) => s.twitchSchedule?.next?.title || undefined },
  { name: 'nextStreamGame', label: 'Next stream: its game', es: 'Próximo stream: su juego', get: (s) => s.twitchSchedule?.next?.category || undefined },

  // --- counted by hand -------------------------------------------------------
  // "MUERTES: {deaths}". The streamer's other counters are {counter.<id>}, which fillTemplate reads itself.
  { name: 'deaths', label: 'Deaths', es: 'Muertes', get: (s) => s.counters?.deaths ?? 0 },

  // --- the versus ------------------------------------------------------------
  { name: 'versusOne', label: 'Versus: the name on the left', es: 'Versus: el nombre de la izquierda', get: (s) => s.versus?.sides?.[0]?.name },
  { name: 'versusTwo', label: 'Versus: the name on the right', es: 'Versus: el nombre de la derecha', get: (s) => s.versus?.sides?.[1]?.name },
  { name: 'versusScoreOne', label: 'Versus: points on the left', es: 'Versus: los puntos de la izquierda', get: (s) => s.versus?.score?.[0] ?? 0 },
  { name: 'versusScoreTwo', label: 'Versus: points on the right', es: 'Versus: los puntos de la derecha', get: (s) => s.versus?.score?.[1] ?? 0 },
  { name: 'versusRound', label: 'Versus: the round', es: 'Versus: la ronda', get: (s) => s.versus?.round },
  { name: 'versusWinner', label: 'Versus: who won', es: 'Versus: quién ganó', get: (s) => (s.versus?.winner >= 0 ? s.versus.sides?.[s.versus.winner]?.name : undefined) },
  { name: 'bracketNext', label: 'Tournament: the next match', es: 'Torneo: el siguiente versus', get: (s) => matchLine(s.bracket, nextMatch(s.bracket)) || undefined },
  { name: 'bracketChampion', label: 'Tournament: who won it', es: 'Torneo: quién lo ganó', get: (s) => s.bracket?.people?.[championOf(s.bracket)]?.name },

  // --- the clock ------------------------------------------------------------
  { name: 'time', label: 'Time now', es: 'Hora actual', get: () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) },
  { name: 'date', label: "Today's date", es: 'Fecha de hoy', get: () => new Date().toLocaleDateString() },
];

/** The next stream's start as a Date, put into words by `say`, or nothing when there is none. */
function nextAt(s, say) {
  const iso = s?.twitchSchedule?.next?.start;
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? say(d) : undefined;
}

/** "in 2 days", "in 5 hours", "tomorrow" — in this computer's language. */
function untilWords(d, now = Date.now()) {
  const words = new Intl.RelativeTimeFormat([], { numeric: 'auto' });
  const minutes = Math.round((d.getTime() - now) / 60000);
  if (Math.abs(minutes) < 60) return words.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 36) return words.format(hours, 'hour');
  return words.format(Math.round(hours / 24), 'day');
}

const BY_NAME = new Map(OVERLAY_VARS.map((v) => [v.name, v]));

/**
 * Fill in a template against the current state.
 *
 * An unknown name is left exactly as typed rather than blanked. That is
 * deliberate and matches how the rest of this app interpolates: a typo that
 * disappears is a mystery, and a typo that shows up as "{folowers}" on the
 * preview is a thing you can see and fix before it goes out.
 *
 * A known name whose value is missing — no song playing, no raid yet — is
 * replaced with the fallback, because that is an absence rather than a
 * mistake, and an overlay reading "undefined" is worse than one reading "—".
 */
export function fillTemplate(template, state, fallback = '—') {
  return String(template ?? '').replace(/\{(counter\.[a-z0-9-]+|[a-zA-Z]+)\}/g, (whole, name) => {
    if (name.startsWith('counter.')) {
      const which = name.slice(8);
      return Object.hasOwn(state?.counters || {}, which) ? Number(state.counters[which]).toLocaleString() : whole;
    }
    const entry = BY_NAME.get(name);
    if (!entry) return whole;
    let value;
    try {
      value = entry.get(state || {});
    } catch {
      value = undefined;
    }
    if (value === undefined || value === null || value === '') return fallback;
    return typeof value === 'number' ? value.toLocaleString() : String(value);
  });
}
