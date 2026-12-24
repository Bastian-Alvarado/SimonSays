/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The numbers behind the dock's sound faders (server/engine/mixer.js,
 * web/components/DockMixer.tsx): a fader that moves as OBS's own does, and a
 * level bar with OBS's marks.
 */

/** Silence, to OBS; and how far above 0 dB it lets a source be raised, from its own window. */
export const SILENT_DB = -100;
export const LOUDEST_DB = 26;

/*
  OBS's own fader (its "logarithmic" one): from 0, silent, to 1, 0 dB, most of
  the way given to the loud end. The same here, so a fader stands at the same
  place in both.
*/
const OFFSET = 6;
const RANGE = 96;
const SPAN = (RANGE + OFFSET) / OFFSET;

/** Where the fader stands for a volume. One raised past 0 dB stands at the end. */
export function faderAt(db) {
  if (!(db > -RANGE)) return 0;
  if (db >= 0) return 1;
  return Math.log((RANGE + OFFSET) / (OFFSET - db)) / Math.log(SPAN);
}
/** The volume of a place on the fader, to a tenth of a decibel. */
export function faderDb(at) {
  if (!(at > 0)) return SILENT_DB;
  if (at >= 1) return 0;
  return Math.round((OFFSET - (RANGE + OFFSET) * SPAN ** -at) * 10) / 10 || 0;
}

/** Whatever was asked for, as a volume OBS takes; null when it is not one. */
export function cleanDb(db) {
  const n = typeof db === 'number' ? db : NaN;
  if (!Number.isFinite(n)) return null;
  return n <= -RANGE ? SILENT_DB : Math.min(LOUDEST_DB, Math.round(n * 10) / 10);
}
export const dbText = (db) => (db <= -RANGE ? '−∞ dB' : `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`);

/** The level bar goes from here to 0 dB, with OBS's marks for loud and too loud on it. */
export const METER_FLOOR = -60;
export const METER_LOUD = -20;
export const METER_HOT = -9;
/** How much of the bar a level fills, 0 to 1. */
export const meterAt = (db) => Math.min(1, Math.max(0, (db - METER_FLOOR) / -METER_FLOOR));

/** What a source is, by the kind OBS gives it: a microphone, what the computer plays, or something in a scene. */
export function soundKind(inputKind) {
  if (/(input_capture|alsa_input|jack_input|sndio_input)/.test(inputKind || '')) return 'mic';
  return /(output_capture|sck_audio_capture)/.test(inputKind || '') ? 'desktop' : 'other';
}
const FIRST = { mic: 0, desktop: 1, other: 2 };
/** The voice first, then the game, then the rest by name: the order they are looked for in a hurry. */
export const inOrder = (sources) => [...sources].sort((a, b) => FIRST[a.kind] - FIRST[b.kind] || a.name.localeCompare(b.name));
