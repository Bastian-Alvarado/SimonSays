/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Achievements on a viewer's own card on the community page: one badge for
 * each thing they do, which goes up a step at a time, and how far the next
 * step is.
 *
 * Worked out from what is already kept (their history, their level, the game
 * requests) each time they are asked for, so nothing has to be handed out or
 * stored, and what somebody did before there were badges counts too.
 *
 * None is for money: what somebody gave is theirs and the streamer's to know.
 */
import * as leveling from '../leveling/index.js';
import * as history from './viewer-history.js';
import * as gameRequests from './game-requests.js';
import * as points from './points.js';
import { sinceOf } from './profile-card.js';

const YEAR_MS = 365.25 * 24 * 3_600_000;

/** Each badge: its steps, the number it counts, and whether there is a way to earn it here now. */
const BADGES = [
  { what: 'streams', steps: [5, 10, 25, 50, 100, 250], count: (p) => p.history?.streams },
  { what: 'streak', steps: [3, 5, 10, 25, 50], count: (p) => p.history?.bestStreak },
  { what: 'messages', steps: [100, 500, 1000, 5000, 10_000], count: (p) => p.history?.messages },
  { what: 'level', steps: [5, 10, 25, 50, 100], count: (p) => p.user?.level, on: () => leveling.getConfig().enabled !== false, needsOn: true },
  { what: 'years', steps: [1, 2, 3, 5, 10], count: (p, now) => { const since = sinceOf(p.user, p.history); return since ? (now - since) / YEAR_MS : 0; } },
  { what: 'platforms', steps: [2, 3, 4], count: (p) => new Set(p.accounts.map((k) => k.split(':')[0])).size },
  { what: 'wins', steps: [1, 3, 5, 10], count: (p) => p.history?.wins },
  // Counted since 4.0.0; the ones on the board from before are looked up there.
  { what: 'requests', steps: [1, 3, 5, 10], count: (p) => Math.max(p.history?.requested || 0, gameRequests.playedOf(p.accounts)), on: () => Boolean(gameRequests.getRequestSettings().channelId) },
  { what: 'bought', steps: [1, 10, 25, 50, 100], count: (p) => p.history?.bought, on: () => { const cfg = points.getPoints(); return cfg.enabled && cfg.shop.some((it) => it.enabled); } },
];

/**
 * One viewer's badges, for them alone: { what, n, got, step, of, next }.
 * `got` is the step reached (0 for none yet) and `next` the one after (0 when
 * there is none). One that cannot be earned here now is left out, unless they
 * already have it.
 */
export function badgesOf(who, now = Date.now()) {
  const key = `${who.platform}:${who.id}`;
  const uid = leveling.getAccounts()[key];
  return badgesFor(uid, uid ? leveling.accountsOf(uid) : [key], now);
}

/** The same for somebody whose accounts are known already, as when everybody's are worked out at once. `all`: also what cannot be earned here now. */
export function badgesFor(uid, accounts, now = Date.now(), all = false) {
  const person = {
    user: uid ? leveling.getUsers()[uid] : null,
    history: uid ? history.countsOf(uid) : null,
    accounts,
  };
  return BADGES.flatMap(({ what, steps, count, on, needsOn }) => {
    const n = Math.max(0, Math.floor(Number(count(person, now)) || 0));
    const step = steps.filter((s) => n >= s).length;
    if (!all && on && !on() && (needsOn || !step)) return [];
    return [{ what, n, got: steps[step - 1] || 0, step, of: steps.length, next: steps[step] || 0 }];
  });
}
