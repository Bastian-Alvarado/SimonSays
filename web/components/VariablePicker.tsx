/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The list of things you can put in curly braces.
 *
 * Every template field in the app runs through the server's `interpolate()`,
 * which replaces `{path}` by walking the run context. An unknown path is left
 * on screen as-is on purpose — so a typo is visible rather than silently
 * becoming "undefined" in front of chat. That design only helps if the author
 * can find out what the real names are, which is what this panel is for.
 *
 * The catalogue below is written against `server/engine/variables.js` and the
 * event payloads in `server/platforms/*`. If a variable is added there and not
 * here, it still works — this is documentation, not the source of truth.
 */
import React, { useMemo, useState } from 'react';
import { X, Search, Check, Copy, Braces, AlertTriangle } from 'lucide-react';
import { copyText } from '../utils';
import { counterName, type CounterDef } from './CounterLayer';

type Lang = 'en' | 'es';

interface Variable {
  /** Written without braces; the row adds them. */
  token: string;
  en: string;
  es: string;
  /** Shown in a muted column — what it actually looks like when it resolves. */
  sample?: string;
  /** True when the value is only there under some conditions. */
  conditional?: boolean;
}

interface Group {
  id: string;
  en: string;
  es: string;
  /** A one-line caveat shown under the group heading. */
  noteEn?: string;
  noteEs?: string;
  vars: Variable[];
}

/** Groups that apply no matter what fired the action. */
export const VARIABLE_GROUPS: Group[] = [
  {
    id: 'viewer',
    en: 'Viewer', es: 'Espectador',
    vars: [
      { token: 'user', en: 'Who set this off. Short for {user.name}.', es: 'Quién lo activó. Atajo de {user.name}.', sample: 'Nightbot' },
      { token: 'user.name', en: 'The display name.', es: 'El nombre visible.', sample: 'Nightbot' },
      { token: 'user.id', en: 'Platform user id.', es: 'ID del usuario en la plataforma.', sample: '12345678' },
      { token: 'user.avatar', en: 'Avatar image URL.', es: 'URL de la imagen de perfil.' },
      { token: 'user.isSub', en: 'true / false.', es: 'true / false.', sample: 'true' },
      { token: 'user.isMod', en: 'true / false.', es: 'true / false.', sample: 'false' },
      { token: 'user.isVip', en: 'true / false.', es: 'true / false.', sample: 'false' },
      { token: 'user.isBroadcaster', en: 'true / false.', es: 'true / false.', sample: 'false' },
      { token: 'user.platform', en: 'Where they are: twitch, youtube, tiktok, discord.', es: 'Dónde están: twitch, youtube, tiktok, discord.', sample: 'twitch' },
      { token: 'user.points', en: 'The points they have.', es: 'Los puntos que tienen.', sample: '1350' },
      { token: 'user.level', en: 'Their level.', es: 'Su nivel.', sample: '12' },
      { token: 'user.xp', en: 'Their XP.', es: 'Su XP.', sample: '15400' },
      { token: 'user.rank', en: 'Their place among the levels. Blank for you and your bot.', es: 'Su puesto entre los niveles. Vacío para ti y tu bot.', sample: '3' },
    ],
  },
  {
    id: 'message',
    en: 'Message', es: 'Mensaje',
    noteEn: 'On a command, {message} is the text AFTER the trigger word. "!tts hola" gives "hola".',
    noteEs: 'En un comando, {message} es el texto DESPUÉS de la palabra clave. "!tts hola" da "hola".',
    vars: [
      { token: 'message', en: 'What they said, without the trigger word.', es: 'Lo que dijeron, sin la palabra clave.', sample: 'hola mundo' },
      { token: 'message.raw', en: 'The whole line, trigger word included.', es: 'La línea completa, con la palabra clave.', sample: '!tts hola mundo' },
      { token: 'message.content', en: 'The long name for {message}. Identical value.', es: 'El nombre largo de {message}. Mismo valor.', sample: 'hola mundo' },
      { token: 'message.args', en: 'Same as {message} on a command.', es: 'Igual que {message} en un comando.', sample: 'hola mundo' },
      { token: 'message.words', en: 'Every word of the WHOLE line, trigger included, comma-separated when printed.', es: 'Cada palabra de la línea COMPLETA, con la palabra clave, separada por comas al imprimirse.', sample: '!tts,hola,mundo' },
      { token: 'input', en: 'Text after the trigger, or what a viewer typed into a channel-point reward.', es: 'Texto tras la palabra clave, o lo que el espectador escribió en una recompensa de puntos.', sample: 'hola mundo' },
    ],
  },
  {
    id: 'command',
    en: 'Command', es: 'Comando',
    noteEn: 'Only when a command fired the action. Empty on event triggers.',
    noteEs: 'Solo cuando un comando activó la acción. Vacío en disparadores de evento.',
    vars: [
      { token: 'command.name', en: 'The command name you gave it.', es: 'El nombre que le pusiste al comando.', sample: 'Discord', conditional: true },
      { token: 'command.trigger', en: 'Which of its trigger words was typed.', es: 'Cuál de sus palabras clave se escribió.', sample: '!discord', conditional: true },
      { token: 'command.args', en: 'Text after the trigger word.', es: 'Texto tras la palabra clave.', conditional: true },
    ],
  },
  {
    id: 'points',
    en: 'Points', es: 'Puntos',
    noteEn: 'The rest only after a Points step, so put the message after it.',
    noteEs: 'Los demás solo después de un paso de Puntos, así que pon el mensaje después.',
    vars: [
      { token: 'points.name', en: 'What points are called.', es: 'Cómo se llaman los puntos.', sample: 'puntos' },
      { token: 'points.emoji', en: 'Their emoji.', es: 'Su emoji.', sample: '🪙' },
      { token: 'points.amount', en: 'How many were given or taken.', es: 'Cuántos se dieron o quitaron.', sample: '100', conditional: true },
      { token: 'points.who', en: 'Whose they were.', es: 'De quién eran.', sample: 'Ana', conditional: true },
      { token: 'points.balance', en: 'What that person has now.', es: 'Lo que tiene ahora esa persona.', sample: '1250', conditional: true },
      { token: 'points.ok', en: 'Whether it worked.', es: 'Si funcionó.', sample: 'true', conditional: true },
    ],
  },
  {
    id: 'now',
    en: 'The stream now', es: 'El directo ahora',
    vars: [
      { token: 'stream.isLive', en: 'true while you are live.', es: 'true mientras estás en directo.', sample: 'true' },
      { token: 'obs.currentScene', en: 'The scene on air in OBS.', es: 'La escena al aire en OBS.', sample: 'Gameplay' },
      { token: 'obs.isRecording', en: 'true while OBS is recording.', es: 'true mientras OBS está grabando.', sample: 'true' },
      { token: 'time.hour', en: 'The hour, 0 to 23, where SimonSays runs.', es: 'La hora, de 0 a 23, donde corre SimonSays.', sample: '21' },
    ],
  },
  {
    id: 'versus',
    en: 'Versus', es: 'Versus',
    vars: [
      { token: 'versus.line', en: 'How the match stands, with both names.', es: 'Cómo va el versus, con los dos nombres.', sample: 'Ana 2 – 1 Beto' },
      { token: 'versus.one', en: 'Who is on the left.', es: 'Quién está a la izquierda.', sample: 'Ana' },
      { token: 'versus.two', en: 'Who is on the right.', es: 'Quién está a la derecha.', sample: 'Beto' },
      { token: 'versus.scoreOne', en: 'The points on the left.', es: 'Los puntos de la izquierda.', sample: '2' },
      { token: 'versus.scoreTwo', en: 'The points on the right.', es: 'Los puntos de la derecha.', sample: '1' },
      { token: 'versus.leader', en: 'Who is ahead. Empty while they are level.', es: 'Quién va ganando. Vacío si van empatados.', sample: 'Ana' },
      { token: 'versus.winner', en: 'Who won. Empty until somebody does.', es: 'Quién ganó. Vacío hasta que alguien gane.', sample: 'Ana' },
      { token: 'versus.round', en: 'The round, if it has a name.', es: 'La ronda, si tiene nombre.', sample: 'Final' },
      { token: 'bracket.next', en: 'The next match of the tournament.', es: 'El siguiente versus del torneo.', sample: 'Carla vs Dani' },
      { token: 'bracket.round', en: 'The round that match is in.', es: 'La ronda de ese versus.', sample: 'Semifinal' },
      { token: 'bracket.champion', en: 'Who won the tournament. Empty until somebody does.', es: 'Quién ganó el torneo. Vacío hasta que alguien gane.', sample: 'Ana' },
      { token: 'bracket.name', en: 'What the tournament is called.', es: 'Cómo se llama el torneo.', sample: 'Copa Simon' },
    ],
  },
  {
    id: 'quote',
    en: 'Quote', es: 'Cita',
    noteEn: 'Only after a "Quote" step, so put the message after it.',
    noteEs: 'Solo después de un paso "Cita", así que pon el mensaje después.',
    vars: [
      { token: 'quote.line', en: 'All of it, as chat gets it.', es: 'Completa, como sale en el chat.', sample: 'Cita 12: «No me perdí» — Ana', conditional: true },
      { token: 'quote.text', en: 'What was said.', es: 'Lo que se dijo.', sample: 'No me perdí', conditional: true },
      { token: 'quote.by', en: 'Who said it.', es: 'Quién lo dijo.', sample: 'Ana', conditional: true },
      { token: 'quote.number', en: 'Its number.', es: 'Su número.', sample: '12', conditional: true },
      { token: 'quote.game', en: 'What was being played.', es: 'A qué se jugaba.', sample: 'Celeste', conditional: true },
      { token: 'quote.date', en: 'The day it was kept.', es: 'El día que se guardó.', sample: '3 mar 2026', conditional: true },
    ],
  },
  {
    id: 'raid',
    en: 'Raid', es: 'Raid',
    noteEn: 'Only after a "Twitch: raid" step, so put the message after it.',
    noteEs: 'Solo después de un paso "Twitch: raid", así que pon el mensaje después.',
    vars: [
      { token: 'raid.name', en: 'The channel you are raiding.', es: 'El canal al que haces la raid.', sample: 'Ana', conditional: true },
      { token: 'raid.link', en: 'Its link.', es: 'Su enlace.', sample: 'twitch.tv/ana', conditional: true },
      { token: 'raid.game', en: 'What it is playing.', es: 'A qué está jugando.', sample: 'Celeste', conditional: true },
    ],
  },
  {
    id: 'youtube',
    en: 'YouTube', es: 'YouTube',
    noteEn: 'Only after a YouTube: toggle category step, so put the message after it.',
    noteEs: 'Solo después de un paso de YouTube: alternar categoría, así que pon el mensaje después.',
    vars: [
      { token: 'youtube.category', en: 'The category the stream is in now.', es: 'La categoría en la que está el stream ahora.', sample: 'Gaming', conditional: true },
    ],
  },
  {
    id: 'random-user',
    en: 'Somebody around', es: 'Alguien presente',
    noteEn: 'Somebody who talked on stream in the last half hour, not the person who set the action off. The same person all through one run.',
    noteEs: 'Alguien que habló en el directo en la última media hora, que no sea quien activó la acción. La misma persona en toda la ejecución.',
    vars: [
      { token: 'random.user', en: 'Their name.', es: 'Su nombre.', sample: 'Ana' },
    ],
  },
  {
    id: 'response',
    en: 'Web answer', es: 'Respuesta web',
    noteEn: 'Only after a "Fetch a web address" step, so put the message after it.',
    noteEs: 'Solo después de un paso "Consultar una dirección web", así que pon el mensaje después.',
    vars: [
      { token: 'response', en: 'What came back, as text.', es: 'Lo que llegó, como texto.', sample: 'Why did the chicken…', conditional: true },
      { token: 'response.json.name', en: 'One field of a JSON answer: change "name" to the field.', es: 'Un campo de una respuesta JSON: cambia "name" por el campo.', sample: '21', conditional: true },
      { token: 'response.ok', en: 'Whether it worked.', es: 'Si funcionó.', sample: 'true', conditional: true },
      { token: 'response.status', en: 'The HTTP status.', es: 'El estado HTTP.', sample: '200', conditional: true },
    ],
  },
  {
    id: 'match',
    en: 'Chat match', es: 'Coincidencia en el chat',
    noteEn: 'Only for the "Somebody says something" trigger.',
    noteEs: 'Solo con el disparador "Alguien dice algo".',
    vars: [
      { token: 'match', en: 'What matched.', es: 'Lo que coincidió.', sample: 'gg', conditional: true },
      { token: 'match.1', en: 'A pattern\'s first group (and .2, .3…).', es: 'El primer grupo de un patrón (y .2, .3…).', sample: 'youtube.com', conditional: true },
    ],
  },
  {
    id: 'repeat',
    en: 'Repeat', es: 'Repetir',
    noteEn: 'Only inside a Repeat step, in the steps it repeats.',
    noteEs: 'Solo dentro de un paso Repetir, en los pasos que repite.',
    vars: [
      { token: 'repeat.count', en: 'Which time this is, from 1.', es: 'Qué vez es esta, desde 1.', sample: '2', conditional: true },
      { token: 'repeat.times', en: 'How many times it runs in all.', es: 'Cuántas veces se ejecuta en total.', sample: '3', conditional: true },
    ],
  },
  {
    id: 'plan',
    en: 'Stream plan', es: 'Plan del stream',
    noteEn: 'Always present. After a Plan step they describe where it moved to, so put the message after the step.',
    noteEs: 'Siempre disponibles. Tras un paso de Plan describen a dónde se movió, así que pon el mensaje después del paso.',
    vars: [
      { token: 'plan.current', en: 'The activity on now. Empty before the plan starts and after it ends.', es: 'La actividad actual. Vacía antes de empezar y al terminar.', sample: 'Ranked' },
      { token: 'plan.next', en: 'The activity after it.', es: 'La actividad que sigue.', sample: 'Viewer games' },
      { token: 'plan.previous', en: 'The activity before it.', es: 'La actividad anterior.', sample: 'Warm up' },
      { token: 'plan.done', en: 'How many are marked done.', es: 'Cuántas están hechas.', sample: '1' },
      { token: 'plan.total', en: 'How many the plan holds.', es: 'Cuántas tiene el plan.', sample: '3' },
    ],
  },
  {
    id: 'goal',
    en: 'Goal', es: 'Meta',
    noteEn: 'Only after a "Goal: change number" step, and about the goal it changed. Put the message after the step.',
    noteEs: 'Solo después de un paso "Meta: cambiar número", y sobre la meta que cambió. Pon el mensaje después del paso.',
    vars: [
      { token: 'goal.value', en: 'Where the goal is now.', es: 'Dónde va la meta.', sample: '530', conditional: true },
      { token: 'goal.target', en: 'What it is counting to.', es: 'Hasta dónde cuenta.', sample: '1000', conditional: true },
      { token: 'goal.left', en: 'How much is left to go.', es: 'Cuánto falta.', sample: '470', conditional: true },
      { token: 'goal.percent', en: 'How far along it is, in %.', es: 'Qué tan avanzada va, en %.', sample: '53', conditional: true },
    ],
  },
  {
    id: 'timer',
    en: 'Run timer', es: 'Cronómetro',
    noteEn: 'Only after a "Run timer" step. Put the message after the step.',
    noteEs: 'Solo después de un paso "Cronómetro". Pon el mensaje después del paso.',
    vars: [
      { token: 'timer.time', en: 'The time on the clock, as it shows on stream.', es: 'El tiempo en el reloj, como se ve en el stream.', sample: '1:02:03.4', conditional: true },
      { token: 'timer.mode', en: 'idle, running, paused or finished.', es: 'idle, running, paused o finished.', sample: 'finished', conditional: true },
    ],
  },
  {
    id: 'countdown',
    en: 'Countdown', es: 'Cuenta regresiva',
    noteEn: 'Only after a "Countdown" step. Put the message after the step.',
    noteEs: 'Solo después de un paso "Cuenta regresiva". Pon el mensaje después del paso.',
    vars: [
      { token: 'countdown.time', en: 'What is left, as the clock shows it.', es: 'Lo que queda, como lo muestra el reloj.', sample: '4:58', conditional: true },
      { token: 'countdown.label', en: 'What the countdown says above the time.', es: 'Lo que dice la cuenta regresiva sobre el tiempo.', sample: 'Volvemos enseguida', conditional: true },
      { token: 'countdown.mode', en: 'idle, running, paused or finished.', es: 'idle, running, paused o finished.', sample: 'running', conditional: true },
    ],
  },
  {
    id: 'spotify',
    en: 'Spotify', es: 'Spotify',
    noteEn: 'Always present. Empty when nothing is playing or Spotify is not signed in.',
    noteEs: 'Siempre disponibles. Vacías si no suena nada o Spotify no está conectado.',
    vars: [
      { token: 'spotify.track', en: 'Song title playing now.', es: 'Título de la canción actual.', sample: 'Blue Monday' },
      { token: 'spotify.artist', en: 'Artist playing now.', es: 'Artista actual.', sample: 'New Order' },
      { token: 'spotify.album', en: 'Album playing now.', es: 'Álbum actual.' },
      { token: 'spotify.coverUrl', en: 'Cover art URL.', es: 'URL de la portada.' },
      { token: 'spotify.isPlaying', en: 'true / false.', es: 'true / false.', sample: 'true' },
      { token: 'spotify.queuedTrack', en: 'Song a Queue step just added. Put that step BEFORE the message.', es: 'Canción que un paso de Cola acaba de añadir. Pon ese paso ANTES del mensaje.', conditional: true },
      { token: 'spotify.queuedArtist', en: 'Artist of the queued song.', es: 'Artista de la canción encolada.', conditional: true },
      { token: 'spotify.queuedAlbum', en: 'Album of the queued song.', es: 'Álbum de la canción encolada.', conditional: true },
      { token: 'spotify.queuedUrl', en: 'Spotify link to the queued song.', es: 'Enlace de Spotify a la canción encolada.', conditional: true },
      { token: 'spotify.queuedPosition', en: 'Its place among the requests: 1 plays next.', es: 'Su puesto entre las canciones pedidas: 1 es la siguiente.', conditional: true },
      { token: 'spotify.requestedBy', en: 'Who asked for the song playing. Empty when nobody did.', es: 'Quién pidió la canción que suena. Vacío si nadie la pidió.', conditional: true },
      { token: 'spotify.nextRequestedBy', en: 'Who asked for the next song. Empty when nobody did.', es: 'Quién pidió la siguiente canción. Vacío si nadie la pidió.', conditional: true },

      { token: 'spotify.nextTrack', en: 'The song Spotify plays after this one. Follows shuffle and playlist order.', es: 'La canción que Spotify pondrá después de esta. Respeta el aleatorio y el orden de la lista.', sample: 'Burn This City', conditional: true },
      { token: 'spotify.nextArtist', en: 'Artist of the next song.', es: 'Artista de la siguiente canción.', sample: 'Chetta', conditional: true },
      { token: 'spotify.nextAlbum', en: 'Album of the next song.', es: 'Álbum de la siguiente canción.', conditional: true },
      { token: 'spotify.nextCoverUrl', en: 'Cover art URL of the next song.', es: 'URL de la portada de la siguiente canción.', conditional: true },
      { token: 'spotify.nextUrl', en: 'Spotify link to the next song.', es: 'Enlace de Spotify a la siguiente canción.', conditional: true },
    ],
  },
  {
    id: 'misc',
    en: 'Other', es: 'Otros',
    vars: [
      { token: 'platform', en: 'Where the trigger came from.', es: 'De dónde vino el disparador.', sample: 'twitch' },
      { token: 'random.1-100', en: 'A whole number in that range. Any two numbers work: {random.1-6}.', es: 'Un número entero en ese rango. Sirve cualquier par: {random.1-6}.', sample: '37' },
      { token: 'event.type', en: 'Which event fired it.', es: 'Qué evento lo activó.', sample: 'twitch_raid', conditional: true },
    ],
  },
  {
    // shared/platforms.js: one caption, the right word on each platform.
    id: 'words',
    en: 'Platform words', es: 'Palabras de la plataforma',
    noteEn: 'What the platform it came from calls it, in Spanish for the stream: a Twitch "seguidor" is a YouTube "suscriptor".',
    noteEs: 'Cómo lo llama la plataforma de donde vino: un seguidor de Twitch es un suscriptor en YouTube.',
    vars: [
      { token: 'words.follower', en: 'Someone who follows for free.', es: 'Quien sigue gratis.', sample: 'seguidor' },
      { token: 'words.followers', en: 'The same, more than one.', es: 'Lo mismo, en plural.', sample: 'seguidores' },
      { token: 'words.followed', en: 'What they just did.', es: 'Lo que acaba de hacer.', sample: 'siguió el canal' },
      { token: 'words.supporter', en: 'Someone who pays: a sub, a member.', es: 'Quien paga: un sub, un miembro.', sample: 'suscriptor' },
      { token: 'words.supporters', en: 'The same, more than one.', es: 'Lo mismo, en plural.', sample: 'suscriptores' },
      { token: 'words.gift', en: 'A gifted one.', es: 'Uno regalado.', sample: 'sub de regalo' },
      { token: 'words.tip', en: 'Its tip: bits, a Super Chat, coins.', es: 'Su propina: bits, un Super Chat, monedas.', sample: 'bits' },
    ],
  },
];

/**
 * Event payloads, keyed by trigger type.
 *
 * Taken from what each platform actually emits. A trigger with no entry here
 * carries no extra fields — the viewer group is all there is.
 */
export const EVENT_VARS: Record<string, Variable[]> = {
  twitch_cheer: [
    { token: 'event.bits', en: 'Bits cheered.', es: 'Bits donados.', sample: '500' },
    { token: 'event.amount', en: 'Same number as bits.', es: 'El mismo número que bits.', sample: '500' },
    { token: 'event.currency', en: 'Always BITS.', es: 'Siempre BITS.', sample: 'BITS' },
    { token: 'event.message', en: 'Message attached to the cheer.', es: 'Mensaje que acompaña al cheer.' },
  ],
  twitch_raid: [
    { token: 'event.viewers', en: 'How many came with the raid.', es: 'Cuántos vinieron en la raid.', sample: '20' },
    { token: 'event.amount', en: 'Same number as viewers.', es: 'El mismo número que viewers.', sample: '20' },
    { token: 'event.currency', en: 'Always VIEWERS.', es: 'Siempre VIEWERS.', sample: 'VIEWERS' },
  ],
  twitch_sub: [
    { token: 'event.tier', en: 'Sub tier: 1, 2 or 3.', es: 'Nivel de suscripción: 1, 2 o 3.', sample: '1' },
    { token: 'event.months', en: 'Months, on a resub only.', es: 'Meses, solo en resub.', sample: '6', conditional: true },
    { token: 'event.giftedBy', en: 'Who gifted it, on a gift sub only.', es: 'Quién la regaló, solo en sub regalada.', conditional: true },
  ],
  twitch_redemption: [
    { token: 'event.reward', en: 'Reward title.', es: 'Título de la recompensa.', sample: 'Hydrate' },
    { token: 'event.rewardName', en: 'Same as {event.reward}.', es: 'Igual que {event.reward}.', sample: 'Hydrate' },
    { token: 'event.rewardId', en: 'Reward id.', es: 'ID de la recompensa.' },
    { token: 'event.cost', en: 'Channel points it cost.', es: 'Puntos de canal que costó.', sample: '500' },
    { token: 'event.input', en: 'What the viewer typed into the reward.', es: 'Lo que el espectador escribió en la recompensa.' },
  ],
  youtube_cheer: [
    { token: 'event.amount', en: 'The money as YouTube shows it.', es: 'El dinero como lo muestra YouTube.', sample: '$5.00' },
    { token: 'event.value', en: 'The same money as a number, in its own currency.', es: 'El mismo dinero como número, en su moneda.', sample: '5' },
    { token: 'event.currency', en: 'Its currency.', es: 'Su moneda.', sample: 'USD' },
    { token: 'event.message', en: 'What they wrote with it.', es: 'Lo que escribieron con él.' },
  ],
  tip_cheer: [
    { token: 'event.amount', en: 'The money, written out.', es: 'El dinero, ya escrito.', sample: '$5.00' },
    { token: 'event.value', en: 'The same money as a number, in its own currency.', es: 'El mismo dinero como número, en su moneda.', sample: '5' },
    { token: 'event.currency', en: 'Its currency.', es: 'Su moneda.', sample: 'USD' },
    { token: 'event.service', en: 'Where it came from: Ko-fi, StreamElements or Streamlabs.', es: 'De dónde viene: Ko-fi, StreamElements o Streamlabs.', sample: 'Ko-fi' },
    { token: 'event.message', en: 'What they wrote with it, if it may be shown.', es: 'Lo que escribieron con ella, si se puede mostrar.' },
  ],
  youtube_sub: [
    { token: 'event.tier', en: 'The membership level\'s name.', es: 'El nombre del nivel de membresía.', sample: 'Miembro' },
    { token: 'event.months', en: 'Months, on a milestone only.', es: 'Meses, solo en un aniversario.', sample: '6', conditional: true },
  ],
  youtube_sub_gift_bulk: [
    { token: 'event.count', en: 'How many memberships were gifted.', es: 'Cuántas membresías se regalaron.', sample: '5' },
    { token: 'event.tier', en: 'Their level\'s name.', es: 'El nombre de su nivel.', sample: 'Miembro' },
  ],
  tiktok_gift: [
    { token: 'event.giftName', en: 'Gift name.', es: 'Nombre del regalo.', sample: 'Rose' },
    { token: 'event.count', en: 'How many were sent.', es: 'Cuántos se enviaron.', sample: '5' },
    { token: 'event.diamonds', en: 'Diamond value.', es: 'Valor en diamantes.', sample: '5' },
    { token: 'event.amount', en: 'Same number as diamonds.', es: 'El mismo número que diamonds.', sample: '5' },
    { token: 'event.currency', en: 'Always DIAMONDS.', es: 'Siempre DIAMONDS.', sample: 'DIAMONDS' },
  ],
  spotify_track_change: [
    { token: 'event.title', en: 'Song that just started.', es: 'Canción que acaba de empezar.', sample: 'Blue Monday' },
    { token: 'event.artist', en: 'Its artist.', es: 'Su artista.', sample: 'New Order' },
    { token: 'event.album', en: 'Its album.', es: 'Su álbum.' },
    { token: 'event.coverUrl', en: 'Its cover art URL.', es: 'URL de su portada.' },
  ],
  discord_call_join: [
    { token: 'event.count', en: 'How many are in the call now. {user} is their name on stream.', es: 'Cuántos hay ahora en la llamada. {user} es su nombre en el directo.', sample: '3' },
    { token: 'event.userId', en: 'Their Discord id.', es: 'Su id de Discord.', sample: '306050655881793586' },
  ],
  discord_call_leave: [
    { token: 'event.count', en: 'How many are left in the call. {user} is their name on stream.', es: 'Cuántos quedan en la llamada. {user} es su nombre en el directo.', sample: '2' },
  ],
  discord_call_count: [
    { token: 'event.count', en: 'How many are in the call now.', es: 'Cuántos hay ahora en la llamada.', sample: '4' },
    { token: 'event.previous', en: 'How many there were before.', es: 'Cuántos había antes.', sample: '3' },
  ],
  discord_call_talking: [
    { token: 'event.quietFor', en: 'How long they had been quiet, in milliseconds. {user} is their name on stream.', es: 'Cuánto llevaban callados, en milisegundos. {user} es su nombre en el directo.', sample: '45000' },
  ],
  discord_join: [
    { token: 'event.username', en: 'Their Discord username. {user} is the name they show in the server.', es: 'Su nombre de usuario de Discord. {user} es el nombre que muestran en el servidor.', sample: 'nuevo_123' },
    { token: 'event.accountAge', en: 'How old their account is.', es: 'La edad de su cuenta.', sample: '2 años' },
    { token: 'event.created', en: 'When their account was made.', es: 'Cuándo creó su cuenta.', sample: '1 de julio de 2024' },
    { token: 'event.count', en: 'How many are in the server now.', es: 'Cuántos hay ahora en el servidor.', sample: '54' },
  ],
  discord_boost: [
    { token: 'event.username', en: 'Their Discord username. {user} is the name they show in the server.', es: 'Su nombre de usuario de Discord. {user} es el nombre que muestran en el servidor.', sample: 'booster' },
    { token: 'event.boosts', en: 'How many boosts the server has now.', es: 'Cuántos boosts tiene ahora el servidor.', sample: '3' },
    { token: 'event.accountAge', en: 'How old their account is.', es: 'La edad de su cuenta.', sample: '2 años' },
  ],
  layout_changed: [
    { token: 'event.name', en: 'The layout that went live.', es: 'El layout que salió en vivo.', sample: 'SimonSays - Game 16:9' },
    { token: 'event.from', en: 'The layout that was live before it.', es: 'El layout que estaba en vivo antes.', sample: 'SimonSays - Starting' },
  ],
  countdown_finished: [
    { token: 'event.label', en: 'The label the countdown was showing.', es: 'La etiqueta que mostraba la cuenta atrás.', sample: 'STARTING SOON' },
    { token: 'event.name', en: 'The saved timer it was, by its name. Empty if none was loaded.', es: 'El temporizador guardado que era, por su nombre. Vacío si no había ninguno cargado.', sample: 'Starting soon' },
  ],
  poll_opened: [
    { token: 'event.question', en: 'The question being asked. Also in {user}.', es: 'La pregunta que se hace. También en {user}.', sample: 'Quien es el impostor?' },
    { token: 'event.answers', en: 'The answers, split by " / ".', es: 'Las respuestas, separadas por " / ".', sample: 'Rojo / Azul / Verde' },
    { token: 'event.count', en: 'How many answers there are.', es: 'Cuántas respuestas hay.', sample: '3' },
    { token: 'event.seconds', en: 'How long it runs, in seconds. 0 is until it is closed.', es: 'Cuánto dura, en segundos. 0 es hasta que se cierre.', sample: '60' },
  ],
  giveaway_opened: [
    { token: 'event.prize', en: 'What is being given away. Also in {user}.', es: 'Lo que se sortea. También en {user}.', sample: 'Un juego de Steam' },
    { token: 'event.keyword', en: 'What to type in chat to enter.', es: 'Lo que hay que escribir en el chat para participar.', sample: '!sorteo' },
    { token: 'event.seconds', en: 'How long it runs, in seconds. 0 is until it is closed.', es: 'Cuánto dura, en segundos. 0 es hasta que se cierre.', sample: '300' },
  ],
  question_asked: [
    { token: 'event.question', en: 'What they asked. Also in {message}; {user} is who.', es: 'Lo que preguntaron. También en {message}; {user} es quien.', sample: '¿Cuándo vuelve el terror?' },
  ],
  game_requested: [
    { token: 'event.game', en: 'The game they asked for. Also in {message}; {user} is who.', es: 'El juego que pidieron. También en {message}; {user} es quien.', sample: 'Hollow Knight' },
  ],
  plan_step_started: [
    { token: 'event.step', en: 'The step that started. Also in {user}.', es: 'El paso que empezó. También en {user}.', sample: 'Among Us' },
    { token: 'event.note', en: 'Its note, if it has one.', es: 'Su nota, si tiene.', sample: 'con el chat' },
    { token: 'event.number', en: 'Which step it is, counting from 1.', es: 'Qué número de paso es, contando desde 1.', sample: '2' },
    { token: 'event.count', en: 'How many steps the plan has.', es: 'Cuántos pasos tiene el plan.', sample: '5' },
    { token: 'event.next', en: 'The step after it. Empty on the last one.', es: 'El paso que sigue. Vacío en el último.', sample: 'Preguntas' },
  ],
  goal_reached: [
    { token: 'event.name', en: 'The goal, by its text. Also in {user}.', es: 'La meta, por su texto. También en {user}.', sample: 'Seguidores' },
    { token: 'event.value', en: 'Where the number is now.', es: 'En cuánto está el número ahora.', sample: '1000' },
    { token: 'event.target', en: 'The number it was aiming for.', es: 'El número al que apuntaba.', sample: '1000' },
    { token: 'event.source', en: 'What it counts: manual, followers, subs, viewers or tiktokLikes.', es: 'Lo que cuenta: manual, followers, subs, viewers o tiktokLikes.', sample: 'followers' },
  ],
  points_game_won: [
    { token: 'event.game', en: 'Which game: bet, duel or heist. {user} is who won; in a heist, everybody who got away.', es: 'Qué juego: bet (apuesta), duel (duelo) o heist (atraco). {user} es quien ganó; en un atraco, quienes escaparon.', sample: 'bet' },
    { token: 'event.amount', en: 'The points won, without what was put in. In a heist, all of them together.', es: 'Los puntos ganados, sin contar lo que se puso. En un atraco, los de todos juntos.', sample: '100' },
    { token: 'event.bet', en: 'The points put in.', es: 'Los puntos que se pusieron.', sample: '100' },
    { token: 'event.balance', en: 'What the winner has now. Empty for a heist.', es: 'Lo que tiene ahora quien ganó. Vacío en un atraco.', sample: '1350' },
    { token: 'event.loser', en: 'Who lost, in a duel or a heist. Empty for a bet.', es: 'Quien perdió, en un duelo o un atraco. Vacío en una apuesta.', sample: 'Beto' },
    { token: 'event.count', en: 'How many won.', es: 'Cuántas personas ganaron.', sample: '1' },
  ],
  ad_soon: [
    { token: 'event.time', en: 'How long until they start, in words.', es: 'Cuánto falta para que empiecen, en palabras.', sample: '1 minuto' },
    { token: 'event.duration', en: 'How long they last, in words.', es: 'Cuánto duran, en palabras.', sample: '1 minuto y 30 segundos' },
    { token: 'event.snoozes', en: 'How many times they can still be put off.', es: 'Cuántas veces se pueden posponer todavía.', sample: '2' },
  ],
  ad_started: [
    { token: 'event.duration', en: 'How long they last, in words.', es: 'Cuánto duran, en palabras.', sample: '1 minuto y 30 segundos' },
    { token: 'event.seconds', en: 'The same, as a number of seconds.', es: 'Lo mismo, en número de segundos.', sample: '90' },
  ],
  ad_ended: [
    { token: 'event.duration', en: 'How long they were, in words.', es: 'Cuánto duraron, en palabras.', sample: '1 minuto y 30 segundos' },
  ],
  versus_point: [
    { token: 'event.line', en: 'How the match stands, with both names.', es: 'Cómo va el versus, con los dos nombres.', sample: 'Ana 2 – 1 Beto' },
    { token: 'event.points', en: 'The points of whoever scored. {user} is their name.', es: 'Los puntos de quien anotó. {user} es su nombre.', sample: '2' },
    { token: 'event.against', en: 'The points of the other side.', es: 'Los puntos del otro lado.', sample: '1' },
    { token: 'event.other', en: 'Who is on the other side.', es: 'Quién está del otro lado.', sample: 'Beto' },
    { token: 'event.side', en: 'Which side scored: 1 is the left, 2 the right.', es: 'Qué lado anotó: 1 es la izquierda, 2 la derecha.', sample: '1' },
    { token: 'event.round', en: 'The round, if it has a name.', es: 'La ronda, si tiene nombre.', sample: 'Final' },
  ],
  bracket_won: [
    { token: 'event.winner', en: 'Who won the tournament. Also in {user}.', es: 'Quién ganó el torneo. También en {user}.', sample: 'Ana' },
    { token: 'event.second', en: 'Who lost the final.', es: 'Quién perdió la final.', sample: 'Beto' },
    { token: 'event.name', en: 'What the tournament is called.', es: 'Cómo se llama el torneo.', sample: 'Copa Simon' },
    { token: 'event.people', en: 'How many were in it.', es: 'Cuántos participaron.', sample: '8' },
  ],
  versus_won: [
    { token: 'event.winner', en: 'Who won. Also in {user}.', es: 'Quién ganó. También en {user}.', sample: 'Ana' },
    { token: 'event.loser', en: 'Who lost.', es: 'Quién perdió.', sample: 'Beto' },
    { token: 'event.score', en: 'The score, the winner first.', es: 'El marcador, primero quien ganó.', sample: '2-1' },
    { token: 'event.line', en: 'How it ended, with both names.', es: 'Cómo terminó, con los dos nombres.', sample: 'Ana 2 – 1 Beto' },
    { token: 'event.round', en: 'The round, if it has a name.', es: 'La ronda, si tiene nombre.', sample: 'Final' },
  ],
  heist_started: [
    { token: 'event.amount', en: 'What {user} put in to start it.', es: 'Lo que puso {user} para empezarlo.', sample: '100' },
    { token: 'event.word', en: 'What to type in chat to join, before how many points.', es: 'Lo que hay que escribir en el chat para entrar, antes de cuántos puntos.', sample: '!atraco' },
    { token: 'event.seconds', en: 'How long there is to join, in seconds.', es: 'Cuánto tiempo hay para entrar, en segundos.', sample: '60' },
  ],
  giveaway_winner: [
    { token: 'event.prize', en: 'What they won. {user} is the winner.', es: 'Lo que ganaron. {user} es quien ganó.', sample: 'Un juego de Steam' },
    { token: 'event.entrants', en: 'How many entered.', es: 'Cuántos participaron.', sample: '42' },
    { token: 'event.reroll', en: 'true when drawn again after a reroll.', es: 'true si salió en un nuevo sorteo.', sample: 'false' },
  ],
  chat_highlight: [
    { token: 'event.count', en: 'Messages in that minute, every platform together.', es: 'Mensajes en ese minuto, todas las plataformas juntas.', sample: '42' },
    { token: 'event.ratio', en: 'How many times the usual pace.', es: 'Cuántas veces el ritmo de siempre.', sample: '3.5' },
    { token: 'event.usual', en: 'The usual pace, messages a minute.', es: 'El ritmo de siempre, mensajes por minuto.', sample: '12' },
  ],
  points_redeem: [
    { token: 'event.item', en: 'The reward they bought. {user} is who.', es: 'La recompensa que compraron. {user} es quien.', sample: 'TTS' },
    { token: 'event.cost', en: 'What it cost.', es: 'Lo que costó.', sample: '200' },
    { token: 'event.input', en: 'The words they gave with it, if it asks for any.', es: 'El texto que dieron, si la recompensa lo pide.', sample: 'hola chat' },
    { token: 'event.balance', en: 'What they have left.', es: 'Lo que les queda.', sample: '1350' },
  ],
  badge_earned: [
    { token: 'event.badge', en: 'The achievement, in words. {user} is who earned it.', es: 'El logro, en palabras. {user} es quien lo consiguió.', sample: '10 directos seguidos' },
    { token: 'event.step', en: 'Its number on its own.', es: 'Solo su número.', sample: '10' },
    { token: 'event.kind', en: 'Which one: streams, streak, messages, level, years or requests.', es: 'Cuál es: streams, streak, messages, level, years o requests.', sample: 'streak' },
  ],
  level_up: [
    { token: 'event.level', en: 'The level they reached.', es: 'El nivel que alcanzaron.', sample: '5' },
    { token: 'event.xp', en: 'Their XP now.', es: 'Su XP ahora.', sample: '2500' },
    { token: 'event.rank', en: 'Their place among the chatters.', es: 'Su puesto entre los del chat.', sample: '3' },
  ],
  poll_closed: [
    { token: 'event.winner', en: 'The winning answer. A tie names each answer, split by " / ". Also in {user}.', es: 'La respuesta ganadora. Un empate nombra cada respuesta, separadas por " / ". También en {user}.', sample: 'Rojo' },
    { token: 'event.question', en: 'The question that was asked.', es: 'La pregunta que se hizo.', sample: 'Quien es el impostor?' },
    { token: 'event.votes', en: 'How many votes it got in all.', es: 'Cuántos votos tuvo en total.', sample: '25' },
    { token: 'event.tie', en: 'true when answers tied for first.', es: 'true si hubo empate en el primer puesto.', sample: 'false' },
  ],
};

interface VariablePickerProps {
  open: boolean;
  onClose: () => void;
  /** Current trigger type, so its own event fields can be listed first. */
  triggerType?: string;
  /** Human label for that trigger, for the context line. */
  triggerLabel?: string;
  /** The streamer's counters, each a value of its own. */
  counters?: CounterDef[];
  t: any;
}

export const VariablePicker: React.FC<VariablePickerProps> = ({ open, onClose, triggerType, triggerLabel, counters, t }) => {
  const [query, setQuery] = useState('');
  /** Which row was last pressed, and whether the copy actually succeeded. */
  const [copied, setCopied] = useState<{ token: string; ok: boolean } | null>(null);
  const lang: Lang = t?.lang === 'es' ? 'es' : 'en';

  const eventVars = triggerType ? EVENT_VARS[triggerType] : undefined;
  const isCommand = triggerType === 'command_trigger';

  /** Everything, with this trigger's own event fields promoted to the top. */
  const groups = useMemo(() => {
    const base: Group[] = [];
    if (eventVars?.length) {
      base.push({ id: 'this-event', en: 'From this trigger', es: 'De este disparador', vars: eventVars });
    }
    // The command group is noise on an event trigger, and vice versa.
    for (const g of VARIABLE_GROUPS) {
      if (g.id === 'command' && triggerType && !isCommand) continue;
      base.push(g);
    }
    if (counters?.length) {
      base.push({
        id: 'counters', en: 'Your counters', es: 'Tus contadores',
        vars: counters.map((c) => ({ token: c.id === 'deaths' ? 'deaths' : `counter.${c.id}`, en: counterName(c, t), es: counterName(c, t), sample: '12' })),
      });
    }
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base
      .map((g) => ({ ...g, vars: g.vars.filter((v) => `${v.token} ${v[lang]}`.toLowerCase().includes(q)) }))
      .filter((g) => g.vars.length > 0);
  }, [query, eventVars, triggerType, isCommand, lang, counters, t]);

  if (!open) return null;

  /**
   * A tick that appears whether or not the text was copied is worse than no
   * tick, so the result of the copy decides what the row shows. When it does
   * fail, the token is selected in place so Ctrl+C still works.
   */
  const copy = (token: string, el: HTMLElement) => {
    const ok = copyText(`{${token}}`);
    if (!ok) {
      const code = el.querySelector('code');
      if (code) {
        const range = document.createRange();
        range.selectNodeContents(code);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
    setCopied({ token, ok });
    setTimeout(() => setCopied((c) => (c?.token === token ? null : c)), ok ? 1200 : 4000);
  };

  const totalShown = groups.reduce((n, g) => n + g.vars.length, 0);

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="max-w-2xl w-full max-h-[85vh] glass-panel rounded-[40px] border border-zinc-800 bg-zinc-950 shadow-2xl flex flex-col overflow-hidden">

        <div className="p-6 border-b border-zinc-800 bg-zinc-950/50 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-current-accent/10 rounded-xl text-current-accent shrink-0"><Braces size={20} /></div>
            <div className="min-w-0">
              <h2 className="text-xl font-black uppercase tracking-tight truncate">{t.variables || 'Variables'}</h2>
              <p className="text-[10px] font-bold text-zinc-500 truncate">{t.variablesHint}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-zinc-500 hover:text-white transition-colors shrink-0"><X size={20} /></button>
        </div>

        <div className="px-6 pt-4 pb-2 shrink-0 space-y-3">
          <div className="relative">
            <Search size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-600" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.variablesSearch}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 py-2.5 text-xs font-bold text-white outline-none focus:border-current-accent"
            />
          </div>
          {triggerLabel && (
            <p className="text-[10px] font-bold text-zinc-600">
              {t.variablesForTrigger} <span className="text-current-accent">{triggerLabel}</span>
            </p>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-6 space-y-6">
          {totalShown === 0 && (
            <p className="text-xs text-zinc-600 text-center py-10">{t.variablesNone}</p>
          )}

          {groups.map((g) => (
            <div key={g.id}>
              <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-1">{g[lang]}</h3>
              {(lang === 'es' ? g.noteEs : g.noteEn) && (
                <p className="text-[10px] text-zinc-600 mb-2 leading-relaxed flex items-start gap-1.5">
                  <AlertTriangle size={11} className="mt-0.5 shrink-0 text-amber-600/70" />
                  <span>{lang === 'es' ? g.noteEs : g.noteEn}</span>
                </p>
              )}
              <div className="space-y-1">
                {g.vars.map((v) => (
                  <button
                    key={g.id + v.token}
                    onClick={(e) => copy(v.token, e.currentTarget)}
                    title={t.variablesCopy}
                    className="w-full text-left bg-zinc-900/40 hover:bg-zinc-900 border border-zinc-800/60 hover:border-current-accent/50 rounded-xl px-3 py-2 transition-all flex items-center gap-3 group"
                  >
                    <code className="text-[11px] font-mono font-bold text-current-accent shrink-0 select-all">{`{${v.token}}`}</code>
                    <span className="text-[10px] text-zinc-500 flex-1 min-w-0 truncate">
                      {copied?.token === v.token && !copied.ok ? t.variablesCopyFailed : v[lang]}
                    </span>
                    {v.sample && <span className="text-[9px] font-mono text-zinc-700 shrink-0 hidden sm:inline">{`-> ${v.sample}`}</span>}
                    {v.conditional && <span className="w-1.5 h-1.5 rounded-full bg-amber-600/60 shrink-0" title={t.variablesConditional} />}
                    <span className="shrink-0 text-zinc-700 group-hover:text-current-accent">
                      {copied?.token === v.token
                        ? (copied.ok ? <Check size={12} className="text-green-500" /> : <AlertTriangle size={12} className="text-amber-500" />)
                        : <Copy size={12} />}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          <p className="text-[10px] text-zinc-600 leading-relaxed border-t border-zinc-800/50 pt-4">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-600/60 mr-1.5 align-middle" />
            {t.variablesConditional}
          </p>
        </div>
      </div>
    </div>
  );
};
