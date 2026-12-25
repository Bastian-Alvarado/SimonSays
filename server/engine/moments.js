/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Moments of the app's own that set actions off, and nothing else: a giveaway
 * opened, a question asked, a game requested, a step of the plan started, a
 * goal reached (goals.js), a points game won or a heist begun
 * (points-games.js), a point or the win in a versus (versus.js), a tournament won (bracket.js), Twitch's ads coming, beginning and over (ad-breaks.js). Never an alert, never in the history.
 *
 * Told a moment after what happened, not in the middle of it: the action may
 * change the same thing (the plan moves on, a bar's text), and what is halfway
 * through saving has to be saved and shown first.
 *
 * An action can cause the very moment that set it off: "a question was asked"
 * adding a question, a goal starting again and being filled at once. So what
 * an action causes does not run that same action again within LOOP_MS; other
 * actions waiting for it do run. Later than that is somebody's design (a
 * countdown that moves the plan on).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { bus, EVENTS, normaliseEvent } from '../core/bus.js';
import { createLogger } from '../core/logger.js';

const log = createLogger('moments');

export const LOOP_MS = 3000;
export const MOMENTS = ['giveaway_opened', 'question_asked', 'game_requested', 'plan_step_started', 'goal_reached', 'points_game_won', 'heist_started', 'versus_point', 'versus_won', 'bracket_won', 'ad_soon', 'ad_started', 'ad_ended'];

const running = new AsyncLocalStorage();

/** Run an action a moment set off, or let it go when it is what caused the moment. */
export function runOnce(type, action, run) {
  if (!MOMENTS.includes(type)) return run();
  const before = running.getStore() || {};
  if (Date.now() - (before[action.id] || 0) < LOOP_MS) {
    log.warn(`"${action.name || action.id}" caused the ${type} that would run it again, so it was left at that`);
    return undefined;
  }
  return running.run({ ...before, [action.id]: Date.now() }, run);
}

/** Tell the actions. */
export function tell(type, { platform = 'system', user = '', avatar, data = {} } = {}) {
  setImmediate(() => bus.emit(EVENTS.TRIGGER, normaliseEvent({ type, platform: platform || 'system', user: user || '', avatar: avatar || undefined, data })));
}
