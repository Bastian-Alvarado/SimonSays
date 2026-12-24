/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The Discord check: one press on the Connections screen, and everything set
 * up for Discord is held against the server as it is now — is the bot in it,
 * are the channels and roles still there, may it write, react and give those
 * roles, are the posts it keeps up to date still up. Each thing wrong says
 * which feature it is, what is missing, and which screen it is on.
 *
 * It only looks. Nothing is posted, no role is given, nothing is changed:
 * what the bot may do in a channel is worked out from its roles and the
 * channel's own permissions, the way Discord does.
 */

import { collection } from '../core/store.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as discord from '../platforms/discord.js';
import * as leveling from '../leveling/index.js';
import * as announce from './announce.js';
import * as gameRequests from './game-requests.js';
import * as giveaway from './giveaway.js';
import * as highlights from './highlights.js';
import * as liveDms from './live-dms.js';
import * as moderation from './moderation.js';
import * as pages from './discord-pages.js';
import * as points from './points.js';
import * as protection from './chat-protection.js';
import * as questions from './discord-questions.js';
import * as relay from './relay.js';
import * as roleSync from './role-sync.js';
import * as scheduleEvents from './schedule-events.js';
import * as slash from './slash-commands.js';
import * as welcome from './welcome.js';
import { getRoleMappings } from './discord-roles.js';

const log = createLogger('discord-check');

/** Discord's permission bits, by the names the screen has words for. */
export const BITS = {
  react: 6n, audit: 7n, admin: 3n, ban: 2n, view: 10n, send: 11n, manageMessages: 13n, embed: 14n, files: 15n, history: 16n,
  mention: 17n, connect: 20n, manageRoles: 28n, manageEvents: 33n, timeout: 40n, createEvents: 44n,
};
const bit = (name) => 1n << BITS[name];
const big = (v) => { try { return BigInt(v || 0); } catch { return 0n; } };
/** Categories, forums and media channels: there, but nothing can be written in them the way the bot writes. */
const NOT_FOR_WRITING = new Set([4, 14, 15, 16]);

/** What the bot may do in the whole server: every role it has, together, and @everyone's (whose id is the server's). */
export function serverPermissions(world) {
  const mine = new Set([world.guildId, ...(world.me?.roles || [])]);
  return world.roles.filter((r) => mine.has(r.id)).reduce((sum, r) => sum | big(r.permissions), 0n);
}

/** What it may do in one channel: the server's, then the channel's own for @everyone, for its roles together, and for it alone. */
export function channelPermissions(channel, world) {
  let perms = serverPermissions(world);
  if (perms & bit('admin')) return ~0n;
  const own = channel.permission_overwrites || [];
  const apply = (deny, allow) => { perms = (perms & ~deny) | allow; };
  const everyone = own.find((o) => o.id === world.guildId);
  if (everyone) apply(big(everyone.deny), big(everyone.allow));
  const roles = own.filter((o) => o.id !== world.guildId && (world.me?.roles || []).includes(o.id));
  apply(roles.reduce((s, o) => s | big(o.deny), 0n), roles.reduce((s, o) => s | big(o.allow), 0n));
  const alone = own.find((o) => o.id === world.me?.user?.id);
  if (alone) apply(big(alone.deny), big(alone.allow));
  return perms;
}

const WRITE = ['view', 'send'];
const CARD = [...WRITE, 'embed'];

/** Every step in an action, however deep: some steps hold steps. */
function stepsOf(value, found = []) {
  if (Array.isArray(value)) for (const v of value) stepsOf(v, found);
  else if (value && typeof value === 'object') {
    if (typeof value.type === 'string' && value.config && typeof value.config === 'object') found.push(value);
    for (const v of Object.values(value)) if (v && typeof v === 'object') stepsOf(v, found);
  }
  return found;
}

/**
 * Everything set up for Discord, as what it needs:
 *   { id, view, on, name?, channels: [{ id, needs, kept?, mentions?, voice? }], roles: [{ id, name }], server: [perms],
 *     nice: [perms], wantsChannel, unposted, webhooks }
 * `kept` are the messages there that the feature keeps up to date; `nice` what
 * it does without, only less of it. What a setup does not use it does not
 * need: no files where no picture is sent.
 */
export function features() {
  const settings = discord.getSettings();
  const out = [];
  const add = (id, view, on, more = {}) => out.push({ id, view, on: Boolean(on), channels: [], roles: [], server: [], nice: [], ...more });
  const role = (id, name = '') => ({ id: String(id), name: String(name || '') });

  const guard = protection.getProtection();
  const relays = relay.getRelay();
  const intoDiscord = ['twitchToDiscord', 'tiktokToDiscord', 'youtubeToDiscord', 'kickToDiscord'].some((k) => relays[k]);
  add('chat', 'gallery', settings.channelId, {
    channels: [{ id: settings.channelId, needs: [...WRITE, 'history', ...(guard.on && guard.platforms?.discord ? ['manageMessages'] : [])] }],
  });
  // The same channel as the chat: with one chosen, there is nothing more to look at.
  add('relay', 'gallery', intoDiscord, { wantsChannel: !settings.channelId });

  const live = announce.getAnnounce();
  // The recap has a switch of its own, and goes to the same channel. Marking the post as over reads it first.
  const recap = live.recap?.enabled === true;
  const marks = live.enabled && live.whenOver === 'edit' && !(recap && live.recap.where === 'edit');
  add('announce', 'go-live', live.enabled || recap, {
    wantsChannel: !live.channelId,
    channels: live.channelId ? [{ id: live.channelId, needs: [...(live.card || recap ? CARD : WRITE), ...(marks ? ['history'] : [])], mentions: (live.enabled && live.roleId) || '' }] : [],
  });
  const dms = liveDms.getLiveDms();
  add('liveDms', 'go-live', dms.post.messageId, { channels: [{ id: dms.post.channelId, needs: CARD, kept: [dms.post.messageId] }] });
  const best = highlights.getHighlights();
  // With no channel it still marks and clips: that is a choice, and nothing of Discord's.
  add('highlights', 'go-live', best.enabled && best.channelId, { channels: [{ id: best.channelId, needs: CARD }] });
  add('scheduleEvents', 'go-live', scheduleEvents.getScheduleEvents().enabled, { server: ['manageEvents', 'createEvents'] });

  const draw = giveaway.getSettings();
  add('giveaway', 'giveaway', draw.postToDiscord, { wantsChannel: !draw.discordChannelId, channels: draw.discordChannelId ? [{ id: draw.discordChannelId, needs: CARD }] : [] });
  const asked = gameRequests.getRequestSettings();
  add('requests', 'requests', asked.channelId, { channels: [{ id: asked.channelId, needs: [...(asked.ranking ? CARD : WRITE), 'history', 'react'] }] });
  const shop = points.getPoints().discord;
  add('shop', 'points', shop.messageId, { channels: [{ id: shop.channelId, needs: CARD, kept: [shop.messageId] }] });
  const commands = slash.snapshot().slashCommands;
  add('slash', 'points', commands.enabled, { told: commands.problem ? { code: 'slash', level: 'fix' } : null });
  const said = questions.getDiscordQuestions();
  add('questions', 'questions', said.channelIds.length, { channels: said.channelIds.map((id) => ({ id, needs: ['view', 'history', ...(said.answer ? ['send'] : []), ...(said.mark ? ['react'] : [])] })) });

  const mod = moderation.getModeration();
  add('modLog', 'role-management', mod.logChannelId, { channels: [{ id: mod.logChannelId, needs: CARD }], nice: ['ban', 'timeout', 'audit'] });

  const greet = welcome.getGreetings();
  for (const kind of welcome.GREETING_KINDS) {
    const g = greet[kind];
    const does = kind === 'welcome' && (g.autoRoleId || g.dm?.enabled);
    const files = g.image?.enabled || (g.sendCard && String(g.cardImage || '').startsWith('/media/'));
    add(kind, 'welcome-goodbye', g.enabled, {
      wantsChannel: !g.channelId && !does,
      channels: g.channelId ? [{ id: g.channelId, needs: [...(g.sendCard ? CARD : WRITE), ...(files ? ['files'] : []), ...(g.react ? ['react', 'history'] : [])] }] : [],
      roles: [...(g.autoRoleId ? [role(g.autoRoleId)] : []), ...(g.buttons || []).filter((b) => b.roleId).map((b) => role(b.roleId, b.label))],
    });
  }
  add('testChannel', 'welcome-goodbye', greet.testChannelId, { channels: [{ id: greet.testChannelId, needs: CARD }] });

  for (const p of pages.snapshot().discordPages || []) {
    if (!p.posted?.channelId) continue;
    // What each message was, as it is kept with the post: whether it carries a picture.
    const files = (p.posted.rendered || []).some((m) => /"files":\[\{?"/.test(String(m)));
    add('pages', 'discord-pages', true, { name: p.name, channels: [{ id: p.posted.channelId, needs: [...CARD, ...(files ? ['files'] : []), ...((p.posted.reactions || []).flat().length ? ['react', 'history'] : [])], kept: p.posted.ids || [] }] });
  }
  for (const m of collection('reaction_roles', []).get()) {
    // Its post deleted in Discord while the bot was there is forgotten, and leaves a menu that nobody can use.
    if (!m.messageId) { add('reactionMenus', 'reaction-roles', true, { name: m.name, unposted: true }); continue; }
    add('reactionMenus', 'reaction-roles', true, { name: m.name, channels: [{ id: m.channelId, needs: [...CARD, 'react', 'history', ...(m.mode === 'unique' ? ['manageMessages'] : [])], kept: [m.messageId] }], roles: (m.mappings || []).filter((x) => x.roleId).map((x) => role(x.roleId, x.roleName)) });
  }
  for (const m of collection('discord_buttons', []).get()) {
    if (!m.messageId) { add('buttonMenus', 'discord-buttons', true, { name: m.name, unposted: true }); continue; }
    add('buttonMenus', 'discord-buttons', true, { name: m.name, channels: [{ id: m.channelId, needs: CARD, kept: [m.messageId] }], roles: (m.buttons || []).filter((x) => x.roleId).map((x) => role(x.roleId, x.roleName)) });
  }

  const mapped = Object.values(getRoleMappings()).filter((id) => /^\d{5,25}$/.test(String(id)));
  add('roleSync', 'role-management', mapped.length, { roles: mapped.map((id) => role(id)) });
  const loyal = roleSync.getLoyalty().filter((r) => r.roleId);
  add('loyalty', 'role-management', loyal.length, { roles: loyal.map((r) => role(r.roleId)) });
  const levels = leveling.getConfig();
  const rewards = (levels.roleRewards || []).filter((r) => r.roleId);
  add('levels', 'levels', levels.enabled && (rewards.length || levels.announceChannelId), {
    channels: levels.announceChannelId ? [{ id: String(levels.announceChannelId), needs: WRITE }] : [], roles: rewards.map((r) => role(r.roleId, r.roleName)),
  });

  const voice = collection('discord_voice', {}).get();
  // Following somebody it goes where they are, and the channel chosen before that waits unused.
  add('voice', 'voice', voice.listen === true && (voice.follow?.id || voice.channelId), { channels: voice.follow?.id ? [] : [{ id: voice.channelId, needs: ['view', 'connect'], voice: true }] });

  for (const a of collection('actions', []).get()) {
    if (a.enabled === false) continue;
    const steps = stepsOf(a.steps || a);
    const sends = steps.filter((s) => s.type === 'discord_send');
    const hooks = steps.filter((s) => s.type === 'discord_webhook' && s.config.webhookUrl);
    if (!sends.length && !hooks.length) continue;
    add('actions', 'actions', true, {
      name: a.name, wantsChannel: sends.some((s) => !s.config.channelId),
      channels: sends.filter((s) => s.config.channelId).map((s) => ({ id: String(s.config.channelId), needs: s.config.card ? CARD : WRITE })),
      webhooks: [...new Set(hooks.map((s) => s.config.webhookUrl))],
    });
  }
  return out;
}

/**
 * What is wrong with one feature, in the server as it is.
 *   world: { guildId, me, roles, channels, gone: Set of messages no longer there, deadHooks: Set of addresses }
 * Each: { feature, name, view, level: 'fix' | 'look', code, … }.
 */
export function judge(f, world) {
  const found = [];
  const say = (level, code, more = {}) => found.push({ feature: f.id, name: f.name || '', view: f.view, level, code, ...more });
  if (f.told) say(f.told.level, f.told.code);
  if (f.wantsChannel) say('fix', 'no_channel');
  if (f.unposted) say('look', 'not_posted');

  // Several steps in one channel are one thing to put right.
  const byChannel = new Map();
  for (const c of f.channels) {
    const one = byChannel.get(c.id) || { ...c, needs: [] };
    one.needs = [...new Set([...one.needs, ...c.needs])];
    byChannel.set(c.id, one);
  }
  for (const c of byChannel.values()) {
    const channel = world.channels.find((x) => x.id === c.id);
    if (!channel) { say('fix', 'channel_gone'); continue; }
    if (!c.voice && NOT_FOR_WRITING.has(channel.type)) { say('fix', 'channel_kind', { channel: channel.name }); continue; }
    const may = channelPermissions(channel, world);
    const missing = c.needs.filter((p) => !(may & bit(p)));
    // One it cannot see it can do nothing in: that is the one to give, and the rest is looked at after.
    if (missing.length) say('fix', 'channel_perms', { channel: channel.name, perms: missing.includes('view') ? ['view'] : missing });
    if (c.kept?.some((id) => world.gone.has(id))) say('fix', 'post_gone', { channel: channel.name });
    if (c.mentions) {
      const role = world.roles.find((r) => r.id === c.mentions);
      if (c.mentions !== 'everyone' && !role) say('fix', 'role_gone', { roles: [] });
      else if (!role?.mentionable && !(may & bit('mention'))) say('look', 'channel_perms', { channel: channel.name, perms: ['mention'] });
    }
  }

  const all = serverPermissions(world);
  const admin = Boolean(all & bit('admin'));
  const lacks = (list) => (admin ? [] : list.filter((p) => !(all & bit(p))));
  if (lacks(f.server).length) say('fix', 'server_perms', { perms: lacks(f.server) });
  if (lacks(f.nice).length) say('look', 'server_perms', { perms: lacks(f.nice) });

  if (f.roles.length) {
    const wanted = [...new Map(f.roles.map((r) => [r.id, r])).values()];
    const there = wanted.map((r) => world.roles.find((x) => x.id === r.id));
    const gone = wanted.filter((_, i) => !there[i]);
    if (gone.length) say('fix', 'role_gone', { roles: gone.map((r) => r.name).filter(Boolean), n: gone.length });
    const left = there.filter(Boolean);
    const names = (list) => list.map((r) => r.name);
    if (left.length && lacks(['manageRoles']).length) say('fix', 'server_perms', { perms: ['manageRoles'] });
    // A role Discord keeps for a bot, for boosters or for Twitch's own subscribers: nobody can give it by hand.
    const kept = left.filter((r) => r.managed || r.id === world.guildId);
    if (kept.length) say('fix', 'role_managed', { roles: names(kept) });
    // Administrator or not, only roles under its own highest one can be given.
    const above = left.filter((r) => !kept.includes(r) && !isUnder(r, topRole(world)));
    if (above.length) say('fix', 'role_above', { roles: names(above), mine: topRole(world)?.name || '@everyone' });
  }

  if ((f.webhooks || []).some((url) => world.deadHooks.has(url))) say('fix', 'webhook_gone');
  return found;
}

/** Whether one role is under another: by position, and at the same one by age, the older being higher. */
const isUnder = (r, top) => Boolean(top) && (r.position < top.position || (r.position === top.position && big(r.id) > big(top.id)));
const topRole = (world) => world.roles.filter((r) => (world.me?.roles || []).includes(r.id)).sort((a, b) => (isUnder(a, b) ? 1 : -1))[0] || null;

/** Whether an incoming webhook is still there: its own address says, with no key of the bot's. */
async function webhookGone(url) {
  let at;
  try { at = new URL(url); } catch { return true; }
  try {
    if (!/(^|\.)discord(app)?\.com$/.test(at.hostname) || !at.pathname.startsWith('/api/webhooks/')) return true;
    const res = await fetch(`${at.origin}${at.pathname}`, { signal: AbortSignal.timeout(10_000) });
    return res.status === 404 || res.status === 401;
  } catch {
    return false; // Out of reach is not gone.
  }
}

/** Which of the messages kept up to date are not there any more. One it may not look at is not one that is gone. */
async function goneMessages(list, world) {
  const gone = new Set();
  const look = list.flatMap((f) => f.channels).filter((c) => {
    const channel = c.kept?.length && world.channels.find((x) => x.id === c.id);
    return channel && (channelPermissions(channel, world) & bit('view')) && (channelPermissions(channel, world) & bit('history'));
  }).flatMap((c) => c.kept.filter(Boolean).map((id) => ({ channel: c.id, id })));
  // A few at a time: Discord slows down whoever asks for many at once.
  for (let i = 0; i < look.length; i += 4) {
    await Promise.all(look.slice(i, i + 4).map((c) => discord.request('GET', `/channels/${c.channel}/messages/${c.id}`)
      .catch((err) => { if (err.status === 404) gone.add(c.id); })));
  }
  return gone;
}

/** The same thing wrong in the same channel, for several menus or pages, is one thing to put right: their names together. */
export function together(problems) {
  const by = new Map();
  for (const p of problems) {
    const key = p.channel ? [p.feature, p.level, p.code, p.channel].join('\n') : Symbol('alone');
    const one = by.get(key);
    if (!one) { by.set(key, { ...p }); continue; }
    if (p.name && !one.name.split(', ').includes(p.name)) one.name = [one.name, p.name].filter(Boolean).join(', ');
    if (p.perms) one.perms = [...new Set([...one.perms, ...p.perms])];
  }
  return [...by.values()];
}

const stopped = (code, more = {}) => ({ at: Date.now(), server: '', stopped: { code, ...more }, problems: [], working: [], unused: [] });

/** The whole check. Says { at, server, stopped, problems, working, unused }. */
async function lookAtEverything() {
  const status = discord.getStatus();
  if (!status.hasBotToken) return stopped('no_token');
  let me;
  let guild;
  let roles;
  let channels;
  try {
    await discord.request('GET', '/users/@me');
  } catch (err) {
    return stopped(err.status === 401 ? 'token' : 'offline');
  }
  const { guildId } = discord.getSettings();
  if (!guildId) return stopped('no_server');
  try {
    [guild, me, roles, channels] = await Promise.all([
      discord.request('GET', `/guilds/${guildId}`), discord.getBotMember(guildId), discord.getRoles(guildId), discord.getChannels(guildId),
    ]);
  } catch (err) {
    return stopped(err.status === 403 || err.status === 404 ? 'not_in_server' : 'offline');
  }

  const list = features();
  const world = { guildId, me, roles: roles || [], channels: channels || [], gone: new Set(), deadHooks: new Set() };
  const on = list.filter((f) => f.on);
  const hooks = [...new Set(on.flatMap((f) => f.webhooks || []))];
  const [gone] = await Promise.all([
    goneMessages(on, world),
    ...hooks.map(async (url) => { if (await webhookGone(url)) world.deadHooks.add(url); }),
  ]);
  world.gone = gone;

  const each = on.flatMap((f) => judge(f, world));
  const bad = new Set(each.map((p) => `${p.feature}:${p.name}`));
  // The relay writes in the chat's channel: whatever is wrong there is wrong for it too.
  if (bad.has('chat:')) bad.add('relay:');
  const problems = together(each);
  // It answers to its token and still hears nothing: no menu, no welcome and no chat until it is back.
  if (status.status !== 'connected') problems.unshift({ feature: 'bot', name: '', view: 'gallery', level: 'fix', code: status.problem === 'intents' ? 'intents' : 'not_listening' });
  problems.sort((a, b) => (a.level === b.level ? 0 : a.level === 'fix' ? -1 : 1));
  const kinds = (some) => [...new Map(some.map((f) => [f.id, { feature: f.id, view: f.view }])).values()];
  const working = on.filter((f) => !bad.has(`${f.id}:${f.name || ''}`));
  const used = new Set(on.map((f) => f.id));
  // The lists the screens choose from are brought up to date with what has just been read.
  discord.refreshCache().catch(() => {});
  return { at: Date.now(), server: guild?.name || '', stopped: null, problems, working: kinds(working), unused: kinds(list.filter((f) => !used.has(f.id))) };
}

let running = null;
/** One at a time: a second press waits for the first one's answer. */
export function check() {
  running ??= lookAtEverything()
    .then((r) => { log.info(r.stopped ? `could not look: ${r.stopped.code}` : `${r.problems.length} to look at, ${r.working.length} working`); return r; })
    .catch((err) => { log.warn(`the check failed: ${err.message}`); throw refusal('discord_check_failed', 'the Discord check could not finish'); })
    .finally(() => { running = null; });
  return running;
}
