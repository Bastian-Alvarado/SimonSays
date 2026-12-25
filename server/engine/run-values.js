/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What an action can know besides what set it off: the points, level and
 * place of whoever did ({user.points}, {user.level}, {user.xp}, {user.rank}),
 * what points are called, the counters ({counter.jumpscares}, and {deaths} by
 * itself), the versus ({versus.line}), the tournament ({bracket.next}), whether a stream is on, the scene in OBS and the time. For its texts and its conditions alike.
 *
 * Read when they are asked for, so a message after a Points step says the new
 * balance, and an action that asks for none costs nothing. Nothing here makes
 * a person: somebody never seen before has 0 of everything.
 */

import * as leveling from '../leveling/index.js';
import * as counters from './counters.js';
import * as points from './points.js';
import * as sessions from './stream-sessions.js';
import * as versus from './versus.js';
import * as bracket from './bracket.js';

/** On a context that has them. Not kept by a Later step, whose context comes back as plain data and is given them again. */
const GIVEN = Symbol('values');

const live = (on, name, get) => Object.defineProperty(on, name, { get, enumerable: true, configurable: true });

let known = {};
/** The platforms, for what is given values outside a run: an alert's caption. */
export const connectValues = (services) => { known = services; };

export function giveValues(ctx, services = known) {
  if (!ctx || ctx[GIVEN]) return ctx;
  ctx[GIVEN] = true;
  const user = (ctx.user ||= {});
  // An event names its viewer in its own data, not as a chatter.
  const id = user.id ?? ctx.event?.userId;
  const person = () => (id ? leveling.findUser(user.platform || ctx.platform, id) : null);
  live(user, 'points', () => { const p = person(); return p ? points.balanceOf(p.id) : 0; });
  live(user, 'level', () => person()?.level || 0);
  live(user, 'xp', () => person()?.xp || 0);
  // Nobody's place is a blank, not a number: the channel's own accounts have none.
  live(user, 'rank', () => { const p = person(); return (p && leveling.rankOf(p.id)?.rank) || ''; });
  const { name, emoji } = points.getPoints();
  ctx.points = { ...ctx.points, name, emoji };
  ctx.counter = {};
  for (const { id: which } of counters.getList()) live(ctx.counter, which, () => counters.getCounters()[which]);
  live(ctx, 'deaths', () => counters.getCounters().deaths);
  ctx.versus = {};
  for (const which of ['one', 'two', 'scoreOne', 'scoreTwo', 'round', 'winner', 'leader', 'line']) live(ctx.versus, which, () => versus.values()[which]);
  ctx.bracket = {};
  for (const which of ['name', 'next', 'round', 'champion']) live(ctx.bracket, which, () => bracket.values()[which]);
  ctx.stream = live({}, 'isLive', () => Boolean(sessions.current()));
  const obs = () => services?.obs || known.obs;
  ctx.obs = live({}, 'currentScene', () => obs()?.currentScene?.() || '');
  live(ctx.obs, 'isRecording', () => Boolean(obs()?.isRecording?.()));
  ctx.time = live({}, 'hour', () => new Date().getHours());
  return ctx;
}
