/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The PNGtuber's two marks, from your own voice: a few seconds of quiet, a
 * few of talking the way you do on stream, and a shout (which may be
 * skipped), each a list of levels in dB as OBS heard them.
 *
 * Talking starts a third of the way from the room's noise to the middle of
 * your voice: above a keyboard and a fan, below the quiet ends of words.
 * Loud starts between the top of your talking and your shout, so laughing
 * at something is not a shout and a shout is.
 *
 * What is said back, besides the marks, is what went wrong in a way you can
 * do something about: nothing louder than the quiet was heard (the wrong
 * microphone, or a muted one), your voice is barely above the room, or the
 * shout was no louder than talking.
 */

const pct = (list, p) => {
  if (!list.length) return NaN;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
};
const clean = (list) => (Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isFinite(n) && n > -100 && n <= 0);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(n)));

/** The marks' range, as the screen's sliders and the server (cleanMic) have it. */
export const MIC_DB_MIN = -70;
export const MIC_DB_MAX = 0;

/**
 * { threshold, loud, problems } from { quiet, talk, shout }. problems is a
 * list of codes: 'no_voice', 'close' and 'shout_quiet'. With 'no_voice' the
 * marks are null: there is nothing to place them from.
 */
export function micFromVoice({ quiet, talk, shout } = {}) {
  const q = clean(quiet);
  const t = clean(talk);
  const s = clean(shout);
  // The room: nearly all of the quiet, so one cough does not count as the room.
  const noise = q.length ? pct(q, 0.9) : MIC_DB_MIN;
  // Talking is the part of the talking seconds above the room; the gaps between words are not.
  const voiced = t.filter((d) => d > noise + 3);
  if (voiced.length < Math.max(3, t.length * 0.15)) return { threshold: null, loud: null, noise: Math.round(noise), problems: ['no_voice'] };
  const problems = [];
  const mid = pct(voiced, 0.5);
  const high = pct(voiced, 0.95);
  let threshold = noise + (mid - noise) / 3;
  if (mid - noise < 10) problems.push('close');
  threshold = Math.min(Math.max(threshold, noise + 3), mid - 2);
  let loud;
  const shoutTop = s.length ? pct(s, 0.75) : NaN;
  if (Number.isFinite(shoutTop) && shoutTop > high + 3) loud = (high + shoutTop) / 2;
  else {
    if (s.length) problems.push('shout_quiet');
    loud = high + 6;
  }
  const th = clamp(threshold, MIC_DB_MIN, MIC_DB_MAX - 6);
  return { threshold: th, loud: clamp(Math.max(loud, th + 6), MIC_DB_MIN, MIC_DB_MAX), noise: Math.round(noise), problems };
}
