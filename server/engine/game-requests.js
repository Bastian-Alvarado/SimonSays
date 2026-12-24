/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Game requests: a Discord channel where people suggest what to play becomes
 * a board. Each post is a request; the bot puts 👍 under it so voting is one
 * click, and counts the 👍 people give. The streamer sees them by votes on
 * the Requests screen and puts one in tonight's plan with a press; when that
 * step of the plan starts, the request is played — whoever asked is told in
 * Discord, and given points if points are on.
 *
 * Optionally the channel keeps a ranking of its own, one message edited in
 * place as votes come in. The requests already in the channel can be read in
 * when it is chosen, votes and all.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as discord from '../platforms/discord.js';
import * as leveling from '../leveling/index.js';
import * as plan from './plan.js';
import * as points from './points.js';
import { tell } from './moments.js';

const log = createLogger('requests');

export const VOTE = '👍';
export const DEFAULT_REQUESTS = {
  channelId: '',
  /** A ranking message in the channel, edited as votes change. */
  ranking: false,
  /** Points for whoever asked, when their request is played. */
  playedPoints: 100,
  /** Tell them in Discord when it is played. */
  tell: true,
  /** Viewers signed in on the community page ask and vote from there too. */
  fromPage: true,
};
const MAX_REQUESTS = 300;
/** Open requests one viewer of the page may have at once. */
export const PAGE_OPEN_EACH = 3;
const PLATFORM_NAMES = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', discord: 'Discord', kick: 'Kick' };
const RANKING_EVERY_MS = 30_000;
/** Discord's flag for a message whose links show no preview. */
const NO_PREVIEWS = 4;

let store = null;
let rankingTimer = null;
let rankingDue = false;

export function cleanRequestSettings(c = {}) {
  const n = Math.round(Number(c.playedPoints));
  return {
    channelId: /^\d{5,25}$/.test(String(c.channelId || '')) ? String(c.channelId) : '',
    ranking: c.ranking === true,
    playedPoints: Number.isFinite(n) ? Math.min(100_000, Math.max(0, n)) : DEFAULT_REQUESTS.playedPoints,
    tell: c.tell !== false,
    fromPage: c.fromPage !== false,
  };
}
export const getRequestSettings = () => cleanRequestSettings({ ...DEFAULT_REQUESTS, ...(store?.get().settings || {}) });
const all = () => store.get().requests || [];

/** The board, best first: open and planned ones by votes, then played, then dismissed. */
export function board() {
  const order = { planned: 0, open: 1, played: 2, dismissed: 3 };
  return all().slice().sort((a, b) => (order[a.status] - order[b.status]) || (b.votes - a.votes) || (a.at - b.at));
}

function publish() {
  bus.emit(EVENTS.CONFIG, { key: 'gameRequests', value: { settings: getRequestSettings(), requests: board() } });
  if (getRequestSettings().ranking) rankingDue = true;
}

/** Too many kept: the oldest done with go first, and one still waiting only when there is nothing else. */
function trimmed(list) {
  let over = list.length - MAX_REQUESTS;
  if (over <= 0) return list;
  const kept = list.filter((r) => stillOn(r) || (over -= 1) < 0);
  return kept.slice(-MAX_REQUESTS);
}

function save(list) {
  store.update((v) => ({ ...v, requests: trimmed(list) }));
  publish();
}
const change = (id, patch) => save(all().map((r) => (r.id === id ? { ...r, ...patch } : r)));

/** A request from a Discord message: the words, who asked, when. */
function requestOf(m) {
  const name = m.member?.nick || m.author?.global_name || m.author?.username || '?';
  // The bot's own 👍 is the button, not a vote.
  const vote = (m.reactions || []).find((r) => r.emoji?.name === VOTE);
  return {
    id: String(m.id),
    text: String(m.content || '').trim().slice(0, 200),
    user: name,
    discordId: String(m.author?.id || ''),
    at: m.timestamp ? Date.parse(m.timestamp) : Date.now(),
    votes: vote ? Math.max(0, (vote.count || 0) - (vote.me ? 1 : 0)) : 0,
    status: 'open',
    ...namesOf(discord.mentionNames(m)),
  };
}

/** A request's mentions by name, for the screen; their codes stay in the words. */
const namesOf = (names) => (names ? { names } : {});

/** For the actions that wait for one. */
const requested = (platform, userId, user, game, avatar) => tell('game_requested', { platform, user, avatar, data: { game, message: game, userId: String(userId) } });

/** A post in the requests channel: a request, with the vote under it. */
function onMessage(chat) {
  const cfg = getRequestSettings();
  if (!cfg.channelId || chat?.raw?.channelId !== cfg.channelId || chat.isBot || !chat.userId) return;
  const text = String(chat.msg || '').trim();
  if (!text || /^[!?]/.test(text)) return;
  const id = String(chat.raw?.messageId || chat.id);
  if (all().some((r) => r.id === id)) return;
  save([...all(), { id, text: text.slice(0, 200), user: chat.user, discordId: String(chat.userId), at: Date.now(), votes: 0, status: 'open', ...namesOf(chat.names) }]);
  discord.addReaction(cfg.channelId, id, VOTE).catch(() => {});
  log.info(`game request from ${chat.user}: ${text.slice(0, 60)}`);
  requested('discord', chat.userId, chat.user, text.slice(0, 200), chat.avatar);
}

function onReaction(d, delta) {
  if (d?.emoji?.name !== VOTE) return;
  const r = all().find((x) => x.id === String(d.message_id));
  if (!r) return;
  change(r.id, { votes: Math.max(0, r.votes + delta) });
}

/** Read the requests already in the channel: its newest messages, with their votes. */
export async function readChannel() {
  const cfg = getRequestSettings();
  if (!cfg.channelId) throw refusal('requests_no_channel', 'choose the requests channel first');
  const raw = (await discord.listMessages(cfg.channelId, 100)) || [];
  const known = new Set(all().map((r) => r.id));
  const fresh = raw.filter((m) => !m.author?.bot && !m.webhook_id && (m.type === 0 || m.type === 19) && String(m.content || '').trim() && !/^[!?]/.test(m.content.trim()) && !known.has(String(m.id)))
    .map(requestOf);
  // Votes on the ones already known, as Discord counts them now, and the page's on top.
  const counts = new Map(raw.map((m) => [String(m.id), requestOf(m).votes]));
  save([...all().map((r) => (counts.has(r.id) ? { ...r, votes: counts.get(r.id) + (r.pageVoters?.length || 0) } : r)), ...fresh]);
  for (const r of fresh) discord.addReaction(cfg.channelId, r.id, VOTE).catch(() => {});
  return { read: fresh.length, total: all().length };
}

/** Into tonight's plan: as the next activity, or at the end. */
export function planIt(id, where = 'end') {
  const r = all().find((x) => x.id === id);
  if (!r) throw refusal('request_missing', 'that request is gone');
  const before = new Set(plan.getPlan().items.map((i) => i.id));
  const after = plan.service.add(r.text, r.user ? `Pedido por ${r.user}` : '', where === 'next' ? 'next' : undefined);
  const item = after?.items?.find((i) => !before.has(i.id));
  if (!item) throw refusal('plan_full', 'the plan is full', { n: plan.MAX_PLAN_ITEMS });
  change(id, { status: 'planned', planItemId: item.id });
  return { planItemId: item.id };
}

/** Whose request it is. Asked from the page: whoever signed in there, on their own platform. */
function askerOf(r) {
  const [platform, ...id] = (r.from || '').split(':');
  return r.from ? { platform, id: id.join(':') } : r.discordId ? { platform: 'discord', id: r.discordId } : null;
}

/** How many of the played requests still on the board were asked by one of these accounts ("platform:id"). */
export function playedOf(accounts) {
  return all().filter((r) => { const a = r.status === 'played' && askerOf(r); return a && accounts.includes(`${a.platform}:${a.id}`); }).length;
}

/** Played: whoever asked is told, and given points. */
export async function played(id) {
  const r = all().find((x) => x.id === id);
  if (!r || r.status === 'played') return { ok: false };
  const cfg = getRequestSettings();
  change(id, { status: 'played', playedAt: Date.now() });
  const asker = askerOf(r);
  if (cfg.playedPoints && asker?.id) {
    const uid = leveling.personFor(asker.platform, asker.id, r.user);
    points.add(uid, cfg.playedPoints, `request played: ${r.text.slice(0, 30)}`, { now: true, name: r.user });
  }
  // Put back on the board and played again is the same request.
  if (asker?.id && !r.playedAt) {
    const uid = leveling.getAccounts()[`${asker.platform}:${asker.id}`];
    bus.emit('request:played', { ...asker, name: r.user, least: uid ? playedOf(leveling.accountsOf(uid)) : 0 });
  }
  if (cfg.tell && cfg.channelId && (r.discordId || r.from)) {
    const unit = points.getPoints();
    const extra = cfg.playedPoints ? ` (+${cfg.playedPoints} ${unit.emoji && !/^<a?:/.test(unit.emoji) ? unit.emoji : unit.name})` : '';
    // Somebody from another platform has no Discord to be called by: their name, and the post it answers.
    const text = r.discordId ? `🎮 <@${r.discordId}> ¡se está jugando tu petición!${extra}` : `🎮 ¡Se está jugando la petición de **${discord.sanitise(r.user, 60)}**!${extra}`;
    await discord.sendMessage(cfg.channelId, text, null, null, undefined, {
      allowed_mentions: { users: r.discordId ? [r.discordId] : [] },
      message_reference: { message_id: r.id, fail_if_not_exists: false },
    }).catch((err) => log.warn(`could not tell ${r.user}: ${err.message}`));
  }
  return { ok: true };
}

/** What a viewer typed, as a request: one line, no Discord codes, no mentions. */
const cleanAsked = (text) => String(text || '').replace(/<[@#][!&]?\d+>|<a?:\w+:\d+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
const sameText = (a, b) => a.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === b.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const stillOn = (r) => r.status === 'open' || r.status === 'planned';
/** An address to open. "agar.io" on its own is a game, and nothing to press in Discord. */
const LINK = /(?:https?:\/\/|www\.)\S|[\p{L}\p{N}-]\.\p{L}{2,8}\/\S/iu;
/** Being posted right now: { from, text }. */
const posting = new Set();

/**
 * A request from the community page: posted by the bot in the requests
 * channel, so it is on the same board and voted the same way. One already
 * there by other words of the same game gets their vote instead.
 * person: { platform, userId, name }. Answers { ok } or { ok: false, why }.
 */
export async function requestFromPage(person, typed) {
  const cfg = getRequestSettings();
  if (!cfg.channelId || !cfg.fromPage) return { ok: false, why: 'requests_off' };
  const text = cleanAsked(typed);
  if (text.length < 2) return { ok: false, why: 'empty' };
  // The bot would be the one posting it.
  if (LINK.test(text)) return { ok: false, why: 'link' };
  const from = `${person.platform}:${person.userId}`;
  const same = all().find((r) => stillOn(r) && sameText(r.text, text));
  if (same) {
    const voted = voteFromPage(person, same.id);
    return voted.ok || voted.why === 'already' ? { ok: true, same: true } : voted;
  }
  if (all().filter((r) => stillOn(r) && r.from === from).length >= PAGE_OPEN_EACH) return { ok: false, why: 'many', n: PAGE_OPEN_EACH };
  // Theirs, or the same game, still on its way to Discord: it is not on the board to be counted yet.
  if ([...posting].some((p) => p.from === from || sameText(p.text, text))) return { ok: false, why: 'slow_down' };
  const name = String(person.name || '?').slice(0, 60);
  const mine = { from, text };
  posting.add(mine);
  const sent = await discord.sendMessage(cfg.channelId, `🎮 **${discord.sanitise(name, 60)}** (${PLATFORM_NAMES[person.platform] || person.platform}) — ${discord.sanitise(text, 120)}`, null, null, undefined, { allowed_mentions: { parse: [] }, flags: NO_PREVIEWS }).catch((err) => { log.warn(`page request: ${err.message}`); return null; }).finally(() => posting.delete(mine));
  if (!sent?.id) return { ok: false, why: 'try_again' };
  const id = String(sent.id);
  save([...all(), { id, text, user: name, discordId: person.platform === 'discord' ? String(person.userId) : '', from, at: Date.now(), votes: 0, status: 'open', pageVoters: [] }]);
  discord.addReaction(cfg.channelId, id, VOTE).catch(() => {});
  log.info(`game request from the page, ${name}: ${text.slice(0, 60)}`);
  requested(person.platform, person.userId, name, text, person.avatar);
  return { ok: true };
}

/** A vote from the page: one per viewer and request, counted with the 👍 in Discord. */
export function voteFromPage(person, id) {
  const cfg = getRequestSettings();
  if (!cfg.channelId || !cfg.fromPage) return { ok: false, why: 'requests_off' };
  const r = all().find((x) => x.id === String(id || ''));
  if (!r || !stillOn(r)) return { ok: false, why: 'gone' };
  const key = `${person.platform}:${person.userId}`;
  if (r.from === key || (r.pageVoters || []).includes(key)) return { ok: false, why: 'already' };
  change(r.id, { votes: r.votes + 1, pageVoters: [...(r.pageVoters || []), key].slice(-5000) });
  return { ok: true };
}

/** Which of the board one page viewer asked for or voted. */
export function votedBy(person) {
  const key = `${person.platform}:${person.userId}`;
  return all().filter((r) => stillOn(r) && (r.from === key || (r.pageVoters || []).includes(key))).map((r) => r.id);
}

/** The plan moved: a planned request whose step has started is played. */
function onPlan(p) {
  const started = new Set((p?.items || []).filter((i) => typeof i.startedAt === 'number').map((i) => i.id));
  for (const r of all()) {
    if (r.status === 'planned' && r.planItemId && started.has(r.planItemId)) played(r.id).catch(() => {});
  }
}

/** The ranking message in the channel: the top ten still to play, by votes. */
export function rankingMessage() {
  const top = board().filter((r) => r.status === 'open' || r.status === 'planned').slice(0, 10);
  const lines = top.map((r, i) => `**${i + 1}.** ${discord.sanitise(r.text, 80)} — ${VOTE} ${r.votes}${r.status === 'planned' ? ' · 📋 en el plan' : ''}`);
  return { title: '🏆 Peticiones más votadas', description: lines.join('\n') || 'Todavía no hay peticiones.', color: '#f5a623', footer: `Vota con ${VOTE} en cada petición` };
}

async function updateRanking() {
  if (!rankingDue) return;
  rankingDue = false;
  const cfg = getRequestSettings();
  if (!cfg.ranking || !cfg.channelId) return;
  const at = store.get().rankingMessage;
  const embed = rankingMessage();
  try {
    if (at?.channelId === cfg.channelId && at.messageId) {
      await discord.editMessage(cfg.channelId, at.messageId, '', embed, undefined, { allowed_mentions: { parse: [] } });
      return;
    }
  } catch (err) {
    if (err.status !== 404) { log.warn(`ranking: ${err.message}`); return; }
  }
  const sent = await discord.sendMessage(cfg.channelId, '', embed, undefined, undefined, { allowed_mentions: { parse: [] } }).catch(() => null);
  if (sent?.id) store.update((v) => ({ ...v, rankingMessage: { channelId: cfg.channelId, messageId: String(sent.id) } }));
}

/** From the Requests screen. */
export async function control(payload = {}) {
  switch (payload.op) {
    case 'settings': {
      const next = cleanRequestSettings({ ...getRequestSettings(), ...(payload.settings || {}) });
      store.update((v) => ({ ...v, settings: next }));
      publish();
      return next;
    }
    case 'read': return readChannel();
    case 'plan': return planIt(String(payload.id || ''), payload.where);
    case 'played': return played(String(payload.id || ''));
    case 'dismiss': change(String(payload.id || ''), { status: 'dismissed' }); return { ok: true };
    case 'reopen': change(String(payload.id || ''), { status: 'open' }); return { ok: true };
    case 'remove': save(all().filter((r) => r.id !== String(payload.id || ''))); return { ok: true };
    default: throw new Error(`unknown requests operation "${payload.op}"`);
  }
}

export const snapshot = () => ({ gameRequests: { settings: getRequestSettings(), requests: board() } });

export function initGameRequests() {
  store = collection('game_requests', { settings: DEFAULT_REQUESTS, requests: [], rankingMessage: null });
  bus.on('discord:message_elsewhere', onMessage);
  bus.on(EVENTS.CHAT, (c) => { if (c?.platform === 'discord') onMessage(c); });
  // Taken down in Discord by whoever asked, or a moderator: off the board. One planned or played already stays.
  bus.on('discord:message_delete', ({ channelId, ids }) => {
    if (channelId !== getRequestSettings().channelId) return;
    const left = all().filter((r) => r.status !== 'open' || !ids.includes(r.id));
    if (left.length !== all().length) save(left);
  });
  bus.on('discord:reaction_add', (d) => onReaction(d, 1));
  bus.on('discord:reaction_remove', (d) => onReaction(d, -1));
  bus.on(EVENTS.CONFIG, (c) => { if (c?.key === 'plan') onPlan(c.value); });
  bus.on('plan:step_started', (item) => onPlan({ items: [{ ...item, startedAt: item?.startedAt || Date.now() }] }));
  // Forgotten people: what they asked for stays on the board, without who it was.
  bus.on('people:forgotten', ({ keys = [] }) => {
    const gone = new Set(keys);
    if (!all().some((r) => gone.has(r.from) || gone.has(`discord:${r.discordId}`) || r.pageVoters?.some((v) => gone.has(v)))) return;
    save(all().map((r) => ({
      ...r,
      ...(gone.has(r.from) || gone.has(`discord:${r.discordId}`) ? { user: '', from: '', discordId: '' } : {}),
      ...(r.pageVoters ? { pageVoters: r.pageVoters.filter((v) => !gone.has(v)) } : {}),
    })));
  });
  clearInterval(rankingTimer);
  rankingTimer = setInterval(() => { updateRanking().catch(() => {}); }, RANKING_EVERY_MS);
  rankingTimer.unref?.();
}

export const _test = { onMessage, onReaction, onPlan, updateRanking: () => { rankingDue = true; return updateRanking(); } };
