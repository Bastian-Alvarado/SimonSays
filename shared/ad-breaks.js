/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Twitch's ad breaks: what the streamer sets, and what an ads layer shows.
 * server/engine/ad-breaks.js follows them; web/components/AdBreakLayer.tsx
 * draws the countdown.
 */

const between = (v, low, high, was) => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : was; };
const words = (v, max, was = '') => (v === undefined || v === null ? was : String(v).slice(0, max));

/** How long ads can be run for, in seconds. */
export const AD_LENGTHS = [30, 60, 90, 120, 150, 180];

/** Nothing is said in chat until the streamer turns it on. */
export const DEFAULT_ADS = {
  /** How long before the ads "ads are coming" is. */
  warnSeconds: 60,
  soon: { chat: false, message: 'En {time} habrá {duration} de anuncios. ¡No se vayan!' },
  started: { chat: false, message: 'Empezaron los anuncios: volvemos en {duration}.' },
  ended: { chat: false, message: '¡Se acabaron los anuncios!' },
};

export function cleanAds(incoming, before = DEFAULT_ADS) {
  const line = (key) => ({
    chat: typeof incoming?.[key]?.chat === 'boolean' ? incoming[key].chat : before[key].chat,
    message: words(incoming?.[key]?.message, 1000, before[key].message),
  });
  return { warnSeconds: between(incoming?.warnSeconds, 15, 600, before.warnSeconds), soon: line('soon'), started: line('started'), ended: line('ended') };
}

/** "1 minuto", "45 segundos", "1 minuto y 30 segundos". */
export function saidSeconds(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const say = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const m = Math.floor(s / 60);
  return [m ? say(m, 'minuto') : '', s % 60 || !m ? say(s % 60, 'segundo') : ''].filter(Boolean).join(' y ');
}

export const AD_LAYER_WORDS = { soon: 'Anuncios en', running: 'Volvemos en' };

export function cleanAdLayer(c) {
  return {
    soonText: words(c?.soonText, 60).trim(),
    runningText: words(c?.runningText, 60).trim(),
    /** How long before the ads it appears; 0 is not before them. */
    soonSeconds: between(c?.soonSeconds, 0, 600, 60),
    showRunning: c?.showRunning !== false,
  };
}

/** What an ads layer shows now: { state, seconds, part } with part how much is left, 0 to 1; or null for nothing. */
export function adLayerNow(ads, config, now = Date.now()) {
  const c = cleanAdLayer(config);
  const run = ads?.running;
  if (run && now < run.endsAt) {
    return c.showRunning ? { state: 'running', seconds: Math.ceil((run.endsAt - now) / 1000), part: Math.min(1, (run.endsAt - now) / Math.max(1, run.endsAt - run.startedAt)) } : null;
  }
  const left = (ads?.nextAt || 0) - now;
  if (!c.soonSeconds || left <= 0 || left > c.soonSeconds * 1000) return null;
  return { state: 'soon', seconds: Math.ceil(left / 1000), part: left / (c.soonSeconds * 1000) };
}
