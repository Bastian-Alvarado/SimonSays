/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * When a layout's ticker (its omnibar layer) is off the screen: the breaks it
 * takes by itself, which layout a step or a dock button means, and which of
 * its slots a new follower or tip is shown in.
 *
 * Kept on the layer, so one layout's ticker takes breaks and the same bar on
 * another does not. A layout holds one omnibar at most (engine/layouts.js),
 * so its ticker goes by the layout's id.
 */

/** Seconds on screen, and away, that a break may be set to. */
export const TICKER_SECONDS = { least: 5, most: 3600 };
export const DEFAULT_BREAKS = { on: false, show: 90, hide: 180, news: true };

const seconds = (v, fallback) => {
  const n = Math.round(Number(v));
  return v !== '' && v !== null && Number.isFinite(n) ? Math.min(TICKER_SECONDS.most, Math.max(TICKER_SECONDS.least, n)) : fallback;
};

export function cleanBreaks(b) {
  return {
    on: b?.on === true,
    show: seconds(b?.show, DEFAULT_BREAKS.show),
    hide: seconds(b?.hide, DEFAULT_BREAKS.hide),
    news: b?.news !== false,
  };
}

/** The layout's ticker, if it draws one. */
export const tickerOf = (layout) => (layout?.layers || []).find((l) => l.type === 'omnibar' && l.visible !== false) || null;

/**
 * The layouts a step or button is about: the ones of its scene type, the one
 * it names, or — naming none — the one on stream. With nothing known to be on
 * stream (Omnilayer off, OBS on a scene of its own), every one with a ticker.
 */
export function tickerLayouts(layouts, { layoutId, sceneType } = {}, onAir = null) {
  const list = (layouts || []).filter(tickerOf);
  if (sceneType) return list.filter((l) => l.sceneType === sceneType);
  if (layoutId) return list.filter((l) => l.id === layoutId);
  return onAir ? list.filter((l) => l.id === onAir.id) : list;
}

/** Whether the ticker of any of those layouts is on screen; null when none of them has one. */
export function tickerShown(layouts, ticker) {
  if (!layouts.length) return null;
  return layouts.some((l) => !(ticker?.away || []).includes(l.id));
}

/** The slot that says each thing that happens (engine/tags.js keeps the same four). */
const SAYS = {
  twitch_follow: 'latestFollower', tiktok_follow: 'latestFollower',
  twitch_sub: 'latestSubscriber', tiktok_sub: 'latestSubscriber',
  twitch_raid: 'latestRaid',
  twitch_cheer: 'latestDonation', youtube_cheer: 'latestDonation', tip_cheer: 'latestDonation', tiktok_gift: 'latestDonation',
};

/**
 * The slot of a bar that has something new to say after an event, or null: a
 * ticker brought back early to say nothing new would only be in the way. One
 * sent to try it is nobody's latest, so it brings back nothing either.
 */
export function newsSlot(bar, event) {
  if (!bar?.enabled || event?.data?.test || !SAYS[event?.type]) return null;
  const on = (bar.items || []).filter((i) => i.enabled !== false);
  return on.find((i) => i.type === SAYS[event.type]) || on.find((i) => i.type === 'recentEvents') || null;
}

/** How long one time round a bar takes at most: slots with nothing to say are passed over. */
export function roundSeconds(bar) {
  return (bar?.items || []).filter((i) => i.enabled !== false && i.pinned !== true)
    .reduce((sum, i) => sum + (i.seconds || bar.defaultSeconds || 12), 0);
}
