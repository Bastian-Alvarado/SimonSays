/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Twitch's chat warnings: what the streamer sets. server/engine/chat-warnings.js
 * gives and counts them; web/components/ModTools.tsx and ChatWarnings.tsx show them.
 */

const between = (v, low, high, was) => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : was; };

export const MAX_WARN_REASONS = 8;
/** What Twitch takes. */
export const MAX_WARN_REASON = 500;

export const DEFAULT_WARNINGS = {
  /** Ready to pick from the menu; the first is given when none is chosen. */
  reasons: ['Respeta a los demás.', 'Sin spam, por favor.', 'Sin spoilers, por favor.'],
  /** With this on, another warning after so many is a timeout instead. */
  then: { enabled: false, after: 2, minutes: 10 },
  /** For how long one counts, and is kept. */
  days: 30,
};

export function cleanWarnings(incoming, before = DEFAULT_WARNINGS) {
  const reasons = Array.isArray(incoming?.reasons)
    ? [...new Set(incoming.reasons.map((r) => String(r ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean))].slice(0, MAX_WARN_REASONS)
    : before.reasons;
  return {
    reasons,
    then: {
      enabled: typeof incoming?.then?.enabled === 'boolean' ? incoming.then.enabled : before.then.enabled,
      after: between(incoming?.then?.after, 1, 10, before.then.after),
      // Twitch's longest timeout is two weeks.
      minutes: between(incoming?.then?.minutes, 1, 20160, before.then.minutes),
    },
    days: between(incoming?.days, 1, 90, before.days),
  };
}
