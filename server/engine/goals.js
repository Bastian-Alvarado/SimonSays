/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A goal being reached, for the actions that wait for it (moments.js).
 *
 * Every goal there is: the slots on the omnibars and the goal layers of the
 * layouts. Reached is going from under the target to it or past it while we
 * watch. A goal already past when first seen is where things stand, not news:
 * after a restart, a new goal, another target, another profile, a backup.
 *
 * Goals that count the same thing to the same number are one goal, however
 * many layouts show it. Followers and subs go down as well as up, so one is
 * told again only after falling a tenth under its target; viewers, once a
 * stream. One kept by hand, each time it gets there.
 *
 * Viewers are 0 whenever Twitch reconnects, so a 0 says nothing: which stream
 * it is comes from stream-sessions.js, which knows a dropped connection or a
 * restart from another stream.
 */
import { bus, EVENTS } from '../core/bus.js';
import * as tags from './tags.js';
import { tell } from './moments.js';

/** The number behind each source, as web/components/GoalBar.tsx reads it. */
const STATS = { followers: 'twitchFollowers', subs: 'twitchSubs', viewers: 'twitchViewers', tiktokLikes: 'tiktokLikes', tips: 'tipsTotal' };

/** A stream found this soon after a goal was first seen may have been on already: its first number is only learned. */
const SETTLE_MS = 2 * 60_000;
const MAX_KEPT = 500;

let read = () => ({ bars: [], layouts: [], stream: null });
/** key -> { value (null: not known, or not on any bar or layout last time), told, at (first seen), stream } */
let seen = new Map();
let learning = false;

/** Every goal, those that are the same one together: key -> { ids, name, source, target, value }. */
function goalsNow(stats, { bars, layouts, stream }) {
  const goals = new Map();
  const add = (id, name, source, target, byHand) => {
    const aim = Math.max(1, Number(target) || 100);
    const key = source === 'manual' ? `manual:${id}:${aim}` : `${source}:${aim}`;
    const g = goals.get(key);
    if (g) { g.ids.push(id); g.name ||= name; return; }
    const value = source === 'manual' ? Number(byHand) || 0 : stats[STATS[source]];
    const known = source === 'viewers' ? Boolean(stream) && value > 0 : Number.isFinite(value);
    goals.set(key, { ids: [id], name, source, target: aim, value: known ? value : null });
  };
  for (const bar of bars) for (const i of bar?.items || []) if (i.type === 'goal') add(i.id, i.text || i.label || '', i.goalSource || 'followers', i.goalTarget, i.goalValue);
  for (const l of layouts) for (const y of l?.layers || []) if (y.type === 'goal') add(`${l.id}/${y.uid}`, y.config?.label || '', y.config?.source || 'manual', y.config?.target, y.config?.manualValue);
  return goals;
}

const startsOver = (g) => (g.source === 'manual' ? g.value < g.target : g.source !== 'viewers' && g.value < g.target * 0.9);

/** Look at every goal, and tell the ones that have just got there. */
export function check(change = {}) {
  const now = Date.now();
  const setup = read();
  const goals = goalsNow({ ...tags.getStats(), ...change }, setup);
  // Taken off every bar and layout: back later, it is learned again, but one told stays told.
  for (const [key, was] of seen) if (!goals.has(key)) seen.set(key, { ...was, value: null });
  for (const [key, g] of goals) {
    let was = seen.get(key) || { value: null, told: false, at: now };
    if (g.value === null) { seen.set(key, was); continue; }
    if (g.source === 'viewers' && was.stream !== setup.stream.id) {
      // Another stream: from nobody, unless it was on already when we came.
      was = { ...was, stream: setup.stream.id, told: false, value: setup.stream.startedAt >= was.at + SETTLE_MS ? 0 : null };
    }
    const there = g.value >= g.target;
    const news = !learning && there && !was.told && was.value !== null && was.value < g.target;
    seen.set(key, { ...was, value: g.value, told: there || (was.told && !startsOver(g)) });
    if (news) tell('goal_reached', { user: g.name, data: { name: g.name, value: g.value, target: g.target, source: g.source, goalIds: g.ids } });
  }
  // Every target ever typed is a goal of its own here: the oldest that are nowhere now go first.
  for (const [key, was] of seen) { if (seen.size <= MAX_KEPT) break; if (was.value === null && !goals.has(key)) seen.delete(key); }
}

/** Another profile or a backup being put in place: its numbers are where things stand. */
export function learnFrom(run) {
  learning = true;
  try { return run(); } finally { learning = false; }
}

export function initGoals(source) {
  read = source;
  seen = new Map();
  check();
  bus.on(EVENTS.STAT, ({ key, value } = {}) => { if (Object.values(STATS).includes(key)) check({ [key]: value }); });
}
