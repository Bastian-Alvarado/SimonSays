/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What a pretend event carries: for the Alerts screen's "Fire on stream"
 * (engine/alerts.js buildTestEvent) and for the preview beside it, so the two
 * say the same thing. Shaped like the real events — each platform's emit —
 * so a caption using any field a real one carries tests true, instead of
 * reaching the stream as a literal "{event.level}".
 */

/** The platforms a viewer can be on; anything else (obs, spotify) is the app's own. */
const VIEWER_PLATFORMS = ['twitch', 'youtube', 'tiktok', 'discord', 'kick'];

/**
 * An alert for a kind ("follow", "cheer") answers on any platform, so a test
 * of one has to pick: Twitch, except for the kinds only TikTok has.
 */
const KIND_ON = { gift: 'tiktok', share: 'tiktok' };
const KINDS = ['follow', 'sub', 'sub_gift_bulk', 'cheer', 'raid', 'gift', 'share'];

const SAID = 'Esto es una prueba del mensaje';

export const SAMPLE_DATA = {
  twitch_cheer: { amount: 500, bits: 500, currency: 'BITS', message: SAID },
  twitch_raid: { amount: 42, viewers: 42, currency: 'VIEWERS' },
  // A tier is a number by the time an alert sees it (twitch.js), not Twitch's "1000".
  twitch_sub: { tier: 1, months: 3, message: SAID },
  twitch_sub_gift_bulk: { count: 5, amount: 5, tier: 1 },
  // Both names a real redemption carries: the Events dock reads `reward`, captions often `rewardName`.
  twitch_redemption: { reward: 'Recompensa de prueba', rewardName: 'Recompensa de prueba', cost: 500, input: SAID },
  // YouTube says the amount as it is shown, currency and all.
  youtube_cheer: { amount: '$5.00', value: 5, currency: 'USD', message: SAID },
  tip_cheer: { amount: '$5.00', value: 5, currency: 'USD', message: SAID, service: 'Ko-fi' },
  youtube_sub: { tier: 'Miembro', months: 3 },
  youtube_sub_gift_bulk: { count: 5, tier: 'Miembro' },
  tiktok_gift: { giftName: 'Rose', count: 10, amount: 10, diamonds: 10, currency: 'DIAMONDS' },
  level_up: { level: 5, xp: 1200, rank: 3 },
  giveaway_winner: { prize: 'Premio de prueba', entrants: 12, reroll: false },
  points_redeem: { item: 'Hidratarse', cost: 500, input: SAID, balance: 1500 },
  badge_earned: { badge: '10 directos seguidos', kind: 'streak', step: 10 },
  obs_scene_changed: { sceneName: 'Gameplay' },
};

/** The type a pretend event for an alert of `type` has: a kind becomes that kind on its platform. */
export function sampleType(type) {
  const t = String(type || '');
  return KINDS.includes(t) ? `${KIND_ON[t] || 'twitch'}_${t}` : t;
}

/**
 * The platform it happened on. Levels, giveaways and the points shop happen
 * to a viewer in a chat, so Twitch; OBS and Spotify are their own.
 */
export function samplePlatform(type) {
  const head = sampleType(type).split('_')[0];
  if (VIEWER_PLATFORMS.includes(head)) return head;
  if (head === 'tip') return 'kofi';
  return ['obs', 'spotify'].includes(head) ? head : 'twitch';
}

/** A pretend event for an alert of `type`, by `user`. */
export function sampleEvent(type, user = 'TestUser') {
  const concrete = sampleType(type);
  const data = { ...(SAMPLE_DATA[concrete] || {}) };
  // A scene change is "by" the scene, as obs.js raises it.
  return { type: concrete, platform: samplePlatform(type), user: concrete === 'obs_scene_changed' ? data.sceneName : user, data };
}

/** How many real viewers a test goes round. */
const SAMPLE_VIEWERS = 12;
/** What stands in for somebody who gave no name: nobody to show. */
const NOBODY = /^(an[oó]nimo|anonymous|ananonymous(gifter|cheerer))$/i;

/**
 * Real people to try an alert with, so a test looks like the stream: whoever
 * last did this very thing, then whoever did anything on that platform, then
 * anybody else in the list of what viewers did (shared/viewer-events.js, newest
 * first). Each once. Nobody banned since (markBanned there): a test is shown on
 * stream. Nor the made-up giver of a test tip. Empty on a new install, and for what no viewer does
 * (a scene, a song).
 */
export function sampleViewers(type, events = []) {
  const concrete = sampleType(type);
  const platform = samplePlatform(type);
  if (['obs', 'spotify'].includes(platform)) return [];
  const low = (name) => String(name || '').trim().toLowerCase();
  const seen = new Set();
  const people = [];
  const add = (fits) => {
    for (const e of events || []) {
      const name = low(e?.user);
      if (!name || seen.has(name) || NOBODY.test(name) || e.banned || e.data?.test || !fits(e)) continue;
      seen.add(name);
      people.push({ user: String(e.user).trim(), avatar: e.avatar });
    }
  };
  add((e) => e.type === concrete);
  add((e) => e.platform === platform);
  add(() => true);
  return people.slice(0, SAMPLE_VIEWERS);
}
