/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What a viewer is told when the song they asked for could not be had, by the
 * reason. These are the usual words; the step that adds a song can have the
 * streamer's own for any of them (`songReplies` on it), written like a chat
 * step: one alternative per line, with variables.
 *
 * Variables besides a chat step's own: {song} what was found, or what was
 * typed when nothing was; {artist}; {time} how long it lasts; {max} the limit
 * it broke, in minutes or songs; {word} what they typed to ask.
 */
export const SONG_REPLIES = [
  { why: 'repeated', text: '{song} ya está en la lista.', vars: ['song', 'artist'] },
  { why: 'playing', text: '{song} está sonando ahora.', vars: ['song', 'artist'] },
  { why: 'limit', text: 'ya tienes {max} canciones en la lista; espera a que suene una.', one: 'ya tienes una canción en la lista; espera a que suene.', vars: ['max'] },
  { why: 'not_found', text: 'no encontré esa canción en Spotify.', vars: ['song'] },
  { why: 'empty', text: 'escribe la canción después de {word}: el nombre y el artista, o su enlace de Spotify.', vars: ['word'] },
  { why: 'link', text: 'solo sirven enlaces de canciones de Spotify; también puedes escribir el nombre y el artista.', vars: ['word'] },
  { why: 'too_long', text: '{song} dura {time} y el máximo es de {max} min.', vars: ['song', 'artist', 'time', 'max'] },
  { why: 'closed', text: 'ahora mismo no se están pidiendo canciones.', vars: [] },
  { why: 'blocked', text: 'esa canción no se puede pedir aquí.', vars: ['song', 'artist'] },
  { why: 'explicit', text: '{song} tiene letra explícita y aquí no se puede pedir.', vars: ['song', 'artist'] },
  { why: 'full', text: 'la lista está llena; prueba más tarde.', vars: [] },
  { why: 'failed', text: 'no pude pedir la canción, Spotify no respondió.', vars: ['song'] },
];

const reasonOf = (why) => SONG_REPLIES.find((r) => r.why === why) || SONG_REPLIES[SONG_REPLIES.length - 1];

/** The usual words for a reason, their variables still in them. */
export const usualSongReply = (why, max) => {
  const r = reasonOf(why);
  return r.one && Number(max) === 1 ? r.one : r.text;
};

/** The streamer's own for a reason, as typed; '' for none. */
export const ownSongReply = (replies, why) => {
  const own = replies?.[reasonOf(why).why];
  return typeof own === 'string' && own.trim() ? own : '';
};

/** How many reasons have words of their own. With any, the step does the answering itself (engine/steps.js). */
export const ownSongReplies = (replies) => SONG_REPLIES.filter((r) => ownSongReply(replies, r.why)).length;
