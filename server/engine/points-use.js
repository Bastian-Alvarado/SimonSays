/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Points outside the shop: a command that costs some, and the step that
 * gives or takes them (server/engine/points.js keeps the balances).
 *
 * The streamer never pays, having nothing to earn them with, and nor does a
 * button, a timer or a test, which nobody set off. With points switched off
 * nobody can earn any, so nothing is asked of anyone and actions run as if
 * there were none.
 */

import { createLogger } from '../core/logger.js';
import * as leveling from '../leveling/index.js';
import * as points from './points.js';
import { interpolate } from './variables.js';

const log = createLogger('points');
const MOST = 10_000_000;

export const cleanCost = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(MOST, Math.max(0, n)) : 0; };

const ownAccount = (uid) => Boolean(leveling.getUsers()[uid]?.own);

/**
 * Take what a command costs from whoever typed it. { ok, paid, uid }; not ok
 * when they cannot pay, and they are told so in the chat they typed it in.
 */
export function charge(command, chat, trigger) {
  const cost = cleanCost(command.cost);
  if (!cost || !points.getPoints().enabled || chat.isBroadcaster || (command.costFreeMods && chat.isMod)) return { ok: true, paid: 0 };
  if (!chat.userId) return { ok: false, paid: 0 };
  const uid = leveling.personFor(chat.platform, chat.userId, chat.user, chat.avatar);
  if (ownAccount(uid)) return { ok: true, paid: 0 };
  const balance = points.balanceOf(uid);
  if (balance < cost) {
    points.tellShort(chat, trigger, cost, balance);
    return { ok: false, paid: 0 };
  }
  points.add(uid, -cost, trigger, { now: true, name: chat.user });
  return { ok: true, paid: cost, uid };
}

/** What they paid for came to nothing (steps.js ctx.happened): theirs again. `said` when the action has already told them why. */
export function refund({ paid, uid }, chat, trigger, said = false) {
  if (!paid) return;
  points.add(uid, paid, `↩ ${trigger}`, { now: true, name: chat.user });
  if (!said) points.tellBack(chat, trigger);
}

/**
 * The Points step. What came of it is {points.ok}, {points.amount},
 * {points.who} and {points.balance}. Answers true when the action is to stop
 * there: they had not enough, and the step says to stop; or a command named
 * nobody known, or no number, and whoever typed it has been told.
 */
export function changeStep(cfg, ctx) {
  const p = points.getPoints();
  const taking = cfg.pointsOp === 'take';
  const short = ['all', 'go'].includes(cfg.pointsShort) ? cfg.pointsShort : 'stop';
  const came = (r) => { ctx.points = { ...ctx.points, name: p.name, emoji: p.emoji, ok: false, amount: 0, who: '', balance: 0, ...r }; };
  // Typed in a chat, it can be answered there; what an event set off is not.
  const chat = ctx.chatId || ctx.command ? { platform: ctx.user?.platform, user: ctx.user?.name, raw: { channelId: ctx.discordChannelId } } : null;

  // Only an empty box is whoever set it off: one that came out empty ("!regalar" with no name after it) is nobody.
  const named = String(cfg.pointsWho || '').trim();
  const filled = flatName(interpolate(named, ctx));
  const said = /^\{[\w.-]+\}$/.test(filled) ? '' : filled;
  const self = !named || (Boolean(said) && said.toLowerCase() === flatName(ctx.user?.name).toLowerCase());
  // Told in chat, there is nothing left for the action to say; unless it takes what it can and goes on.
  // Stopped here, what the command cost comes back (engine/index.js): ctx.refused, 'told' when they know why.
  const stops = (told) => { ctx.refused = told ? 'told' : 'quiet'; return true; };
  const ends = (tell) => { if (chat) tell(); return !(taking && short !== 'stop') && Boolean(chat || taking) && stops(chat); };
  if (!p.enabled) { came({ ok: true, who: self ? ctx.user?.name || '' : said }); return false; }

  const id = ctx.user?.id ?? ctx.event?.userId;
  let person = null;
  if (!self) {
    person = said ? leveling.findByName(said) : null;
    if (!person) {
      came({ who: said });
      log.info(`no points ${taking ? 'taken from' : 'given to'} "${said.slice(0, 40)}": nobody known by that name`);
      return ends(() => points.tellUnknown(chat, said, ctx.command?.trigger));
    }
  } else {
    // A button, a timer, a test: nobody to give to or take from.
    if (!id) { came({ ok: true, who: ctx.user?.name || '' }); return false; }
    const uid = leveling.personFor(ctx.user.platform || ctx.platform, id, ctx.user.name, ctx.user.avatar || '');
    person = leveling.getUsers()[uid];
    if (taking && (ctx.user.isBroadcaster || ownAccount(uid))) { came({ ok: true, who: person.username, balance: points.balanceOf(uid) }); return false; }
  }

  const balance = points.balanceOf(person.id);
  const written = interpolate(String(cfg.pointsAmount ?? ''), ctx).replace(/[,\s]/g, '');
  // Whole and above nothing: "-500" typed by a viewer is not a way to give.
  let amount = /^\d{1,12}$/.test(written) ? Math.min(MOST, Number(written)) : 0;
  if (!amount) {
    came({ who: person.username, balance });
    log.warn(`points step: "${written.slice(0, 40)}" is not a number of points, so nothing changed`);
    return ends(() => points.tellNoNumber(chat));
  }
  if (taking && balance < amount) {
    if (short !== 'all') {
      came({ who: person.username, balance });
      if (short === 'stop' && chat && self) points.tellShort(chat, '', amount, balance);
      return short === 'stop' && stops(chat && self);
    }
    amount = balance;
  }
  const why = `${ctx.command?.trigger || 'action'}${self ? '' : ` by ${ctx.user?.name || ''}`}`;
  const after = points.add(person.id, taking ? -amount : amount, why, { now: true, name: person.username });
  // Points given are something: what the command cost is not given back on top. Taken from whoever ran it, they are not.
  if (amount && !(taking && self)) ctx.happened = true;
  came({ ok: true, who: person.username, amount, balance: after });
  return false;
}

const flatName = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^@/, '');
