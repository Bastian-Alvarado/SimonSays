/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Moderation across the accounts somebody has. When a moderator bans or times
 * somebody out on one platform, the mod log — a private Discord channel —
 * says so, with every other account linked to that person, and buttons to do
 * the same there: ban or time out on Discord, Twitch or YouTube. Nothing is
 * done on its own; a moderator presses, and only a moderator's press counts.
 * The same is on the Role Management screen, for anybody linked.
 *
 * Seen: bans and timeouts on Twitch (its chat says so), bans and timeouts in
 * the Discord server (kicks and bans lifted too), and somebody removed from
 * TikTok's chat. Who did it and why comes a moment apart, from Discord's
 * audit log (the bot needs View Audit Log) and Twitch's EventSub
 * (channel:moderate); without either the entry is written all the same, only
 * without a name. Done: bans and
 * timeouts on Discord (the bot), Twitch (the channel's login, which needs
 * moderator:manage:banned_users) and YouTube (while live, from the day's
 * allowance). TikTok cannot be moderated from outside its app.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as discord from '../platforms/discord.js';
import * as twitch from '../platforms/twitch.js';
import * as youtube from '../platforms/youtube.js';
import * as leveling from '../leveling/index.js';
import * as roleSync from './role-sync.js';

const log = createLogger('moderation');

export const DEFAULT_MODERATION = { logChannelId: '', logTwitch: true, logDiscord: true, logTikTok: true };
const NAMES = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', discord: 'Discord', kick: 'Kick' };
/** What each platform can be made to do, and for how long a timeout is. */
export const CAN = {
  discord: { ban: true, timeoutSec: 3600 },
  twitch: { ban: true, timeoutSec: 600 },
  youtube: { ban: true, timeoutSec: 300 },
};
const LOG_LIMIT = 200;

let store = null;
/** What this did itself, a moment ago: Discord tells of it again, and once in the log is enough. */
const ownActs = new Map();
/** Who did something and why, told apart from the thing itself: "platform:kind:id" → { by, byId, reason, at }, and whoever waits for it. */
const told = new Map();
const waiting = new Map();
/** How long an entry waits for its who and why: they come within a second, before or after. */
export const WHO_WAIT_MS = 3_000;
const TOLD_FOR_MS = 15_000;
let whoWait = WHO_WAIT_MS;

export function cleanModeration(c = {}) {
  return {
    logChannelId: /^\d{5,25}$/.test(String(c.logChannelId || '')) ? String(c.logChannelId) : '',
    logTwitch: c.logTwitch !== false,
    logDiscord: c.logDiscord !== false,
    logTikTok: c.logTikTok !== false,
  };
}
export const getModeration = () => cleanModeration({ ...DEFAULT_MODERATION, ...(store?.get().settings || {}) });

/** Somebody by one of their accounts: their person, and every account they have. */
function personOf(platform, id) {
  const uid = leveling.getAccounts()[`${platform}:${id}`];
  const keys = uid ? leveling.accountsOf(uid) : [`${platform}:${id}`];
  return {
    uid: uid || '',
    accounts: keys.map((key) => {
      const [p, ...rest] = key.split(':');
      return { key, platform: p, id: rest.join(':'), name: roleSync.nameOfAccount(key) || rest.join(':') };
    }),
  };
}

const span = (sec) => (sec >= 86_400 ? `${Math.round(sec / 86_400)} d` : sec >= 3600 ? `${Math.round(sec / 3600)} h` : sec >= 60 ? `${Math.round(sec / 60)} min` : `${sec} s`);

/** Who did it and why, arriving: kept for whoever asks in a moment, or given to whoever is waiting. */
function hearWho(platform, kind, id, said) {
  const key = `${platform}:${kind}:${id}`;
  const now = Date.now();
  for (const [k, v] of told) if (now - v.at > TOLD_FOR_MS) told.delete(k);
  const one = waiting.get(key);
  if (one) one({ ...said, at: now });
  else told.set(key, { ...said, at: now });
}
/** Who did something and why: what has been told already, or what is told in the next few seconds, or null. */
function whoDid(platform, kind, id) {
  const key = `${platform}:${kind}:${id}`;
  const known = told.get(key);
  if (known) {
    told.delete(key);
    if (Date.now() - known.at < TOLD_FOR_MS) return Promise.resolve(known);
  }
  // Told of twice at once: the first one waiting is the one that hears.
  if (waiting.has(key)) return Promise.resolve(null);
  return new Promise((done) => {
    const end = (v) => { clearTimeout(timer); waiting.delete(key); done(v); };
    const timer = setTimeout(() => end(null), whoWait);
    timer.unref?.();
    waiting.set(key, end);
  });
}

const WHAT = { ban: '🔨 Ban', warn: '⚠️ Aviso', kick: '👢 Expulsión', unban: '🕊️ Ban quitado', untimeout: '🕊️ Timeout quitado' };
/** What there is to do about it elsewhere: nothing after a warning, or after something was lifted. */
const SERIOUS = new Set(['ban', 'timeout', 'kick', 'removed']);

/** The mod log's entry: what happened where, who did it and why, every account of theirs, and buttons for the others. */
export function logEntry({ platform, kind, user, seconds = 0, reason = '', by = '', byId = '' }, person) {
  // Twitch says that something was lifted, not which of the two it was.
  const what = kind === 'unban' && platform === 'twitch' ? '🕊️ Ban o timeout quitado' : kind === 'timeout' ? `⏳ Timeout (${span(seconds)})` : WHAT[kind] || '🧹 Fuera del chat';
  const mod = by || byId ? `Por **${by ? discord.sanitise(by, 60) : `<@${byId}>`}**${by && byId ? ` (<@${byId}>)` : ''}` : '';
  const lines = person.accounts.map((a) => `${a.platform === platform ? '▸' : '•'} **${NAMES[a.platform] || a.platform}** ${discord.sanitise(a.name, 60)}${a.platform === 'discord' ? ` (<@${a.id}>)` : ''}`);
  // A warning is not a reason to ban them everywhere else.
  const others = person.uid && SERIOUS.has(kind) ? person.accounts.filter((a) => a.platform !== platform && CAN[a.platform]) : [];
  const buttons = others.flatMap((a) => [
    { type: 2, style: 4, label: `Ban en ${NAMES[a.platform]}`, custom_id: `mod:ban:${a.platform}:${person.uid}` },
    { type: 2, style: 2, label: `Timeout en ${NAMES[a.platform]}`, custom_id: `mod:timeout:${a.platform}:${person.uid}` },
  ]).slice(0, 10);
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push({ type: 1, components: buttons.slice(i, i + 5) });
  return {
    embed: {
      title: `${what} en ${NAMES[platform] || platform}`,
      description: [`**${discord.sanitise(user || person.accounts[0]?.name || '?', 60)}**`, mod, reason ? `> ${discord.sanitise(reason, 200)}` : '', person.accounts.length > 1 ? `\n${lines.join('\n')}` : ''].filter(Boolean).join('\n'),
      color: kind === 'ban' ? '#ed4245' : '#faa61a',
      footer: person.accounts.length > 1 ? (!SERIOUS.has(kind) ? 'Sus otras cuentas' : 'Sus otras cuentas: un moderador puede hacer lo mismo allí') : 'Sin otras cuentas vinculadas',
    },
    components: rows.length ? rows : undefined,
  };
}

function remember(entry) {
  store.update((v) => ({ ...v, log: [{ at: Date.now(), ...entry }, ...(v.log || [])].slice(0, LOG_LIMIT) }));
  bus.emit(EVENTS.CONFIG, { key: 'moderationLog', value: store.get().log });
}

/** Something a moderator did somewhere: into the mod log, with every account of theirs. */
async function onAction(a) {
  const cfg = getModeration();
  if (!a?.platform || !a.userId) return;
  if (Date.now() - (ownActs.get(`${a.platform}:${a.userId}`) || 0) < 15_000) return;
  const want = { twitch: cfg.logTwitch, discord: cfg.logDiscord, tiktok: cfg.logTikTok }[a.platform];
  // Who and why, unless whoever told of it said so already. TikTok says neither, ever.
  const who = a.by || a.kind === 'warn' || a.platform === 'tiktok' ? null : await whoDid(a.platform, a.kind, a.userId);
  const said = { ...a, by: a.by || who?.by || '', byId: a.byId || who?.byId || '', reason: a.reason || who?.reason || '' };
  const person = personOf(a.platform, a.userId);
  remember({ platform: a.platform, kind: a.kind, user: a.user || person.accounts[0]?.name || a.userId, seconds: a.seconds || 0, reason: said.reason, by: said.by, uid: person.uid });
  if (!cfg.logChannelId || want === false) return;
  const { embed, components } = logEntry(said, person);
  await discord.sendMessage(cfg.logChannelId, '', embed, components, undefined, { allowed_mentions: { parse: [] } })
    .catch((err) => log.warn(`could not write the mod log: ${err.message}`));
}

/** Ban or time somebody out on one platform, by their person. Says what was done. */
export async function act(uid, platform, action, { by = '', key = '' } = {}) {
  // One account when it is named (somebody can have two Discord accounts), or every one they have there.
  const theirs = leveling.accountsOf(uid).filter((k) => k.startsWith(`${platform}:`));
  const targets = key ? theirs.filter((k) => k === key) : theirs;
  if (!targets.length) throw refusal('moderation_no_account', `they have no ${NAMES[platform] || platform} account`, { platform: NAMES[platform] || platform });
  if (!CAN[platform]) throw refusal('moderation_cannot', `${NAMES[platform] || platform} cannot be moderated from here`, { platform: NAMES[platform] || platform });
  const seconds = action === 'timeout' ? CAN[platform]?.timeoutSec || 600 : 0;
  for (const account of targets) await actOn(account, platform, action, seconds, { by, uid });
  return { ok: true, platform, action, seconds, accounts: targets.length };
}

async function actOn(account, platform, action, seconds, { by, uid }) {
  const id = account.slice(platform.length + 1);
  // Before it is asked: Discord tells of a ban before it answers the request for it.
  const before = ownActs.get(account);
  ownActs.set(account, Date.now());
  try {
    await tellPlatform(id, account, platform, action, seconds, by);
  } catch (err) {
    if (before) ownActs.set(account, before); else ownActs.delete(account);
    throw err;
  }
  log.info(`${action} on ${platform} for ${roleSync.nameOfAccount(account) || id}${by ? ` by ${by}` : ''}`);
  remember({ platform, kind: action, user: roleSync.nameOfAccount(account) || id, seconds, reason: '', by, uid, done: true });
}

async function tellPlatform(id, account, platform, action, seconds, by) {
  if (platform === 'discord') {
    const guild = discord.getSettings().guildId;
    if (!guild) throw refusal('moderation_no_server', 'no Discord server is chosen');
    // Discord's own audit log would name only the bot: who pressed goes with it, as the reason.
    const reason = by ? `SimonSays: ${by}` : 'SimonSays';
    if (action === 'ban') await discord.request('PUT', `/guilds/${guild}/bans/${id}`, { reason, body: { delete_message_seconds: 0 } });
    else await discord.request('PATCH', `/guilds/${guild}/members/${id}`, { reason, body: { communication_disabled_until: new Date(Date.now() + seconds * 1000).toISOString() } });
  } else if (platform === 'twitch') {
    await twitch.banUser(id, { seconds, reason: by ? `por ${by}` : '' });
  } else if (platform === 'youtube') {
    await youtube.ban(id, { seconds, name: roleSync.nameOfAccount(account) });
  } else {
    throw refusal('moderation_cannot', `${NAMES[platform] || platform} cannot be moderated from here`, { platform: NAMES[platform] || platform });
  }
}

const reply = (i, content) => discord.request('POST', `/interactions/${i.id}/${i.token}/callback`, { body: { type: 4, data: { content, flags: 64 } } });

/** Why it could not be done, for a moderator reading Spanish; the refusal's own words are English. */
const NOT_DONE = {
  moderation_no_account: (v) => `No tiene cuenta de ${v?.platform}.`,
  moderation_cannot: (v) => `${v?.platform} no se puede moderar desde aquí.`,
  moderation_no_server: () => 'No hay un servidor de Discord elegido.',
  twitch_ban_scope: () => 'Twitch: hay que volver a conectar la cuenta en Conexiones para poder banear.',
  twitch_offline: () => 'Twitch no está conectado.',
};

/** A button in the mod log: only a moderator's press does anything. */
async function onInteraction(i) {
  const id = i?.data?.custom_id || '';
  if (!id.startsWith('mod:')) return;
  const [, action, platform, uid] = id.split(':');
  const guild = i.guild_id || discord.getSettings().guildId;
  const presser = i.member?.user?.id;
  const es = discord.langOf(i) === 'es';
  if (!presser || !discord.isModerator(guild, presser, i.member)) {
    await reply(i, es ? '🚫 Solo un moderador puede hacer eso.' : '🚫 Only a moderator can do that.');
    return;
  }
  // Several accounts, each on a platform of its own, can take longer than Discord waits.
  const answer = await discord.answerSoon(i);
  const by = i.member?.nick || i.member?.user?.global_name || i.member?.user?.username || '';
  try {
    const r = await act(uid, platform, action, { by });
    const done = `${action === 'ban' ? 'Ban' : `Timeout (${span(r.seconds)})`} en ${NAMES[platform]}`;
    await answer(es ? `✅ ${done}.` : `✅ ${done.replace(' en ', ' on ')}.`);
    await noteDone(i.message, `✅ ${done} — por ${discord.sanitise(by || '?', 60)}`);
  } catch (err) {
    await answer(`⚠️ ${(es && NOT_DONE[err.code]?.(err.vars)) || err.message}`);
  }
}

/** What has been noted under each entry: two presses one after another carry the same message, from before either. */
const notedUnder = new Map();
let noting = Promise.resolve();
/** Under the entry whose button was pressed: what was done, and by whom, for the other moderators. */
async function noteDone(message, line) {
  const embed = message?.embeds?.[0];
  if (!embed || !message.channel_id || !message.id) return;
  const { title, description, color, footer, fields = [] } = embed;
  // One field, a line for each press: Discord takes 1,024 characters of it, so the oldest go first.
  let lines = [...(notedUnder.get(message.id) || String(fields[0]?.value || '').split('\n').filter(Boolean)), line];
  while (lines.join('\n').length > 1024 && lines.length > 1) lines = lines.slice(1);
  if (notedUnder.size > 200) notedUnder.clear();
  notedUnder.set(message.id, lines);
  const write = () => discord.request('PATCH', `/channels/${message.channel_id}/messages/${message.id}`, {
    body: { embeds: [{ title, description, color, ...(footer?.text ? { footer: { text: footer.text } } : {}), fields: [{ name: 'Hecho', value: lines.join('\n').slice(0, 1024) }] }], allowed_mentions: { parse: [] } },
  });
  // One after another, so the one with every line is the last to arrive.
  noting = noting.then(write, write);
  await noting.catch((err) => log.warn(`could not note it in the mod log: ${err.message}`));
}

/** The bot may sit in other servers, whose bans are not this one's. */
const ourServer = (d) => { const guild = discord.getSettings().guildId; return !guild || !d?.guild_id || d.guild_id === guild; };

/** Discord: a ban, and a timeout that has just been put on somebody. */
function onDiscordBan(d) {
  if (!d?.user?.id || !ourServer(d)) return;
  onAction({ platform: 'discord', kind: 'ban', userId: String(d.user.id), user: d.user.global_name || d.user.username }).catch(() => {});
}
function onDiscordUnban(d) {
  if (!d?.user?.id || !ourServer(d)) return;
  onAction({ platform: 'discord', kind: 'unban', userId: String(d.user.id), user: d.user.global_name || d.user.username }).catch(() => {});
}
/** Discord's audit log numbers for what the mod log tells of. */
const AUDIT = { 20: 'kick', 22: 'ban', 23: 'unban', 24: 'member' };
/**
 * Discord's audit log, as it is written: who did it and why. A kick is told
 * only here — to everybody else it looks like somebody leaving — so it is
 * the entry itself; the rest belong to one told of on its own.
 */
async function onDiscordAudit(d) {
  let kind = AUDIT[d?.action_type];
  if (!kind || !d.target_id || !ourServer(d)) return;
  if (kind === 'member') {
    // One number for every change to a member; only a timeout is a moderator's act.
    const change = (d.changes || []).find((c) => c.key === 'communication_disabled_until');
    if (!change) return;
    kind = Date.parse(change.new_value || '') > Date.now() ? 'timeout' : 'untimeout';
  }
  const id = String(d.target_id);
  // The bot's own: this has written it down already, with whoever pressed.
  if (Date.now() - (ownActs.get(`discord:${id}`) || 0) < TOLD_FOR_MS) return;
  const byId = String(d.user_id || '');
  // The entry is waiting: a name slow to come is left out, and the mention of them says it.
  const by = byId ? await discord.memberName(d.guild_id, byId, 1_000) : '';
  const said = { by, byId, reason: String(d.reason || '') };
  if (kind === 'kick' || kind === 'untimeout') {
    const user = roleSync.nameOfAccount(`discord:${id}`) || await discord.memberName(d.guild_id, id);
    await onAction({ platform: 'discord', kind, userId: id, user, ...said });
    return;
  }
  hearWho('discord', kind, id, said);
}
/** Twitch's EventSub, on a ban, a timeout or either lifted: who and why. Chat tells of the first two without them, and never of the third. */
function onTwitchBan({ kind, e } = {}) {
  const id = String(e?.user_id || '');
  if (!id) return;
  const said = { by: String(e.moderator_user_name || e.moderator_user_login || ''), reason: String(e.reason || '') };
  if (kind === 'unban') {
    onAction({ platform: 'twitch', kind, userId: id, user: String(e.user_name || e.user_login || ''), ...said }).catch((err) => log.warn(err.message));
    return;
  }
  hearWho('twitch', e.is_permanent === false ? 'timeout' : 'ban', id, said);
}
function onDiscordMember(d) {
  const id = d?.user?.id;
  const until = d?.communication_disabled_until ? Date.parse(d.communication_disabled_until) : 0;
  if (!id || !ourServer(d)) return;
  /*
    Every change to a member says their timeout again — a new role, a new
    name — so the ones already told are kept, and kept on disk: after a
    restart, somebody a week into one is not timed out anew.
  */
  const told = store.get().timeouts || {};
  const was = told[id] || 0;
  if (until !== was) {
    const now = Date.now();
    const still = Object.fromEntries(Object.entries(told).filter(([who, end]) => who !== id && end > now));
    if (until > now) still[id] = until;
    store.update((v) => ({ ...v, timeouts: still }));
  }
  if (until > Date.now() && until !== was) {
    onAction({ platform: 'discord', kind: 'timeout', userId: String(id), user: d.nick || d.user.global_name || d.user.username, seconds: Math.round((until - Date.now()) / 1000) }).catch(() => {});
  }
}
/** TikTok: somebody taken out of the chat. */
function onDelete(e) {
  if (e?.platform !== 'tiktok') return;
  for (const userId of e.userIds || []) onAction({ platform: 'tiktok', kind: 'removed', userId: String(userId) }).catch(() => {});
}

/** From the Role Management screen. */
export async function control(payload = {}) {
  if (payload.op === 'act') return act(String(payload.uid || ''), String(payload.platform || ''), payload.action === 'ban' ? 'ban' : 'timeout', { by: 'el panel', key: String(payload.key || '') });
  if (payload.op === 'log') return store.get().log || [];
  const next = cleanModeration({ ...getModeration(), ...(payload.settings || {}) });
  store.update((v) => ({ ...v, settings: next }));
  bus.emit(EVENTS.CONFIG, { key: 'moderation', value: next });
  return next;
}

export const snapshot = () => ({ moderation: getModeration(), moderationLog: (store?.get().log || []).slice(0, 50) });

export function initModeration() {
  store = collection('moderation', { settings: DEFAULT_MODERATION, log: [] });
  bus.on('mod:action', (a) => { onAction(a).catch((err) => log.warn(err.message)); });
  bus.on('discord:member_ban', onDiscordBan);
  bus.on('discord:member_unban', onDiscordUnban);
  bus.on('discord:member_update', onDiscordMember);
  bus.on('discord:audit', (d) => { onDiscordAudit(d).catch((err) => log.warn(`audit log: ${err.message}`)); });
  bus.on('twitch:ban', onTwitchBan);
  bus.on(EVENTS.CHAT_DELETE, onDelete);
  bus.on('discord:interaction', (i) => { onInteraction(i).catch((err) => log.warn(`mod button: ${err.message}`)); });
}

export const _test = { onAction, onInteraction, onDiscordMember, onDiscordAudit, waitForWho: (ms = WHO_WAIT_MS) => { whoWait = ms; } };
