/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Discord membership automation: reaction roles, button roles, and
 * welcome/goodbye messages.
 *
 * In V2 these were driven from the browser — a member who joined while the
 * dashboard was closed simply never got their welcome message or auto-role.
 * The gateway events are now consumed here.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import * as discord from '../platforms/discord.js';
import { initWelcome, getGreetings, setGreetings } from './welcome.js';

// Kept here for the callers that always found them here; the posts themselves live in welcome.js.
export { greetingFor } from './welcome.js';

const log = createLogger('discord-roles');

let reactionRoles = null;
let buttonMenus = null;
let roleMappings = null;
let activityLog = null;

const LOG_LIMIT = 100;

export function initDiscordRoles() {
  reactionRoles = collection('reaction_roles', []);
  buttonMenus = collection('discord_buttons', []);
  roleMappings = collection('role_mappings', {});
  activityLog = collection('role_activity_log', []);

  bus.on('discord:reaction_add', (d) => onReaction(d, 'added'));
  bus.on('discord:reaction_remove', (d) => onReaction(d, 'removed'));
  // Welcome, goodbye and the rest: welcome.js.
  initWelcome();
  bus.on('discord:interaction', onInteraction);
  bus.on('discord:message_delete', onMessagesGone);
  // Entries written before names were kept say who by id; name them once the bot is up.
  bus.on('discord:ready', () => { nameOldEntries().catch((err) => log.debug(`could not name old entries: ${err.message}`)); });

  log.info(`ready — ${reactionRoles.get().length} reaction menus, ${buttonMenus.get().length} button menus`);
}

/**
 * One comparable form for an emoji, whichever way it was written down.
 *
 * The gateway describes a reaction as an object — `{name}` for unicode,
 * `{name, id}` for a custom one. A stored mapping may hold either of those, or
 * the markup a person pastes out of Discord: `<:thinking:131…>`, `<a:name:id>`
 * for an animated one. Comparing those literally never matched, so every
 * custom-emoji menu silently did nothing while unicode ones worked — which is
 * a confusing way to fail.
 *
 * Custom emoji key on the id alone: it is the stable identity, so renaming an
 * emoji in Discord no longer breaks the menus that use it.
 */
export function emojiKey(emoji) {
  if (!emoji) return '';

  if (typeof emoji === 'object') {
    return emoji.id ? `id:${emoji.id}` : String(emoji.name ?? '').trim();
  }

  const markup = /^<(a?):([^:]+):(\d+)>$/.exec(String(emoji).trim());
  if (markup) return `id:${markup[3]}`;

  // (The bare `name:id` an earlier key produced was read here until 2.0.0; nothing stored still holds it.)
  return String(emoji).trim();
}

/*
  Who somebody is, by the name the server knows them by — their nickname
  here, else their display name, else their username. A reaction arrives with
  the member attached and a button press with the member too; a reaction
  being taken off does not, so that name is remembered from before or asked
  of Discord once.
*/
const names = new Map();
const nameFromMember = (member) => member?.nick || member?.user?.global_name || member?.user?.username || '';

async function displayName(guildId, userId, member) {
  const known = nameFromMember(member);
  if (known) { names.set(userId, known); return known; }
  if (names.has(userId)) return names.get(userId);
  if (guildId && userId) {
    try {
      const fetched = nameFromMember(await discord.request('GET', `/guilds/${guildId}/members/${userId}`));
      if (fetched) { names.set(userId, fetched); return fetched; }
    } catch { /* gone from the server: the id is all there is */ }
  }
  return String(userId);
}

/** Put names on log entries that only have an id — the ones written before names were kept. */
async function nameOldEntries() {
  const guildId = discord.getSettings().guildId;
  const nameless = [...new Set(activityLog.get().filter((e) => !e.userId && /^\d{15,25}$/.test(String(e.user))).map((e) => String(e.user)))].slice(0, 25);
  if (!nameless.length || !guildId) return;
  for (const id of nameless) await displayName(guildId, id);
  const next = activityLog.update((prev) => prev.map((e) => (
    !e.userId && names.has(String(e.user)) ? { ...e, userId: String(e.user), user: names.get(String(e.user)) } : e
  )));
  bus.emit(EVENTS.CONFIG, { key: 'roleActivityLog', value: next });
  log.info(`named ${nameless.length} people in the role activity log`);
}

function record(entry) {
  const next = activityLog.update((prev) => [{ id: `${Date.now()}`, timestamp: Date.now(), ...entry }, ...prev].slice(0, LOG_LIMIT));
  // Push it out. The log was only ever sent in the snapshot a client gets
  // when it connects, so a page that was already open never saw a role
  // change — the entries were on disk while the screen said there had been
  // no activity.
  bus.emit(EVENTS.CONFIG, { key: 'roleActivityLog', value: next });
}

async function onReaction(d, direction) {
  const menu = reactionRoles.get().find((m) => m.messageId === d.message_id);
  if (!menu) return;

  const key = emojiKey(d.emoji);
  const mapping = menu.mappings.find((m) => emojiKey(m.emoji) === key);
  if (!mapping) return;

  const guildId = d.guild_id || menu.guildId;

  try {
    if (direction === 'added') {
      // In "unique" mode a member may hold only one role from the menu, so
      // strip the others before granting the new one — and their reactions
      // with them, or the message goes on showing the old choice as theirs.
      if (menu.mode === 'unique') {
        for (const other of menu.mappings) {
          if (other.roleId === mapping.roleId) continue;
          await discord.removeRole(guildId, d.user_id, other.roleId).catch(() => {});
          if (emojiKey(other.emoji) !== key) {
            await discord.removeUserReaction(d.channel_id || menu.channelId, d.message_id, other.emoji, d.user_id).catch(() => {});
          }
        }
      }
      await discord.addRole(guildId, d.user_id, mapping.roleId);
    } else {
      await discord.removeRole(guildId, d.user_id, mapping.roleId);
    }

    record({ user: await displayName(guildId, d.user_id, d.member), userId: d.user_id, action: direction, roleName: mapping.roleName || mapping.roleId, menuName: menu.name });
    log.info(`${direction} ${mapping.roleName || mapping.roleId} for ${names.get(d.user_id) || d.user_id}`);
  } catch (err) {
    log.warn(`reaction role failed: ${err.message}`);
  }
}

async function onInteraction(d) {
  // Type 3 = MESSAGE_COMPONENT (a button press).
  if (d.type !== 3) return;

  const customId = d.data?.custom_id || '';
  if (!customId.startsWith('role:')) return;

  const roleId = customId.slice('role:'.length);
  const userId = d.member?.user?.id;
  const guildId = d.guild_id;
  if (!userId || !guildId) return;

  // Acknowledge FIRST, before going anywhere near the role queue.
  //
  // Discord voids an interaction that is not acknowledged within 3 seconds and
  // shows the presser "This interaction failed" — even though the role change
  // itself still succeeds, which makes it look like a broken menu. Role calls
  // run on a serial 300ms-spaced queue shared with reaction menus, so a handful
  // of simultaneous presses used to blow that budget (measured: eight queued
  // operations reached 3.4s, and that assumed a generous 120ms per API call).
  //
  // Type 5 = DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE, flag 64 = ephemeral: the
  // presser privately sees a pending state, and the result replaces it below.
  // This call is unqueued, so it lands in one round trip however deep the
  // backlog is.
  const answer = await discord.answerSoon(d);
  // In the language their own Discord is in.
  const es = /^es/i.test(String(d.locale || ''));

  const has = (d.member?.roles || []).includes(roleId);
  const menu = buttonMenus.get().find((m) => m.messageId === d.message?.id);
  // A button under a welcome belongs to no menu: the role's own name, from the server's list.
  const label = menu?.buttons.find((b) => b.roleId === roleId)?.roleName || discord.getCache?.()?.roles?.find((r) => r.id === roleId)?.name || roleId;

  let reply;
  try {
    if (has) await discord.removeRole(guildId, userId, roleId);
    else await discord.addRole(guildId, userId, roleId);

    record({
      user: await displayName(guildId, userId, d.member),
      userId,
      action: has ? 'removed' : 'added',
      roleName: label,
      menuName: menu?.name || 'Button Menu',
    });
    reply = es ? (has ? `Te quité el rol **${label}**.` : `Te di el rol **${label}**.`) : (has ? `Removed **${label}**.` : `Added **${label}**.`);
  } catch (err) {
    log.warn(`button role failed: ${err.message}`);
    // Previously the presser just saw a failed interaction with no reason.
    reply = es
      ? `No pude cambiar **${label}**. Puede que al bot le falte el permiso Gestionar roles, o que su propio rol esté por debajo de ese en la lista del servidor.`
      : `Could not update **${label}**. The bot may lack Manage Roles, or its own role may sit below that one in the server list.`;
  }
  await answer(reply);
}

// ------------------------------------------------------------------- public

// ------------------------------------------------------------- button menus

/** A button's emoji as Discord wants it: a custom one by id, a unicode one by itself. */
function buttonEmoji(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const custom = /^<(a?):([^:]+):(\d+)>$/.exec(s);
  return custom ? { id: custom[3], name: custom[2], animated: custom[1] === 'a' } : { name: s };
}

/**
 * A menu's buttons as Discord message components: rows of up to five, at
 * most five rows. Each button's id is `role:<id>`, which is what a press is
 * matched on (onInteraction above). One button per role — Discord refuses a
 * message with two buttons sharing an id.
 */
export function buttonRows(buttons) {
  const seen = new Set();
  const usable = (Array.isArray(buttons) ? buttons : [])
    .filter((b) => b?.roleId && (b.label || b.emoji) && !seen.has(b.roleId) && seen.add(b.roleId))
    .slice(0, 25);
  const rows = [];
  for (let i = 0; i < usable.length; i += 5) {
    rows.push({
      type: 1,
      components: usable.slice(i, i + 5).map((b) => ({
        type: 2,
        style: [1, 2, 3, 4].includes(Number(b.style)) ? Number(b.style) : 1,
        custom_id: `role:${b.roleId}`,
        ...(b.label ? { label: String(b.label).slice(0, 80) } : {}),
        ...(buttonEmoji(b.emoji) ? { emoji: buttonEmoji(b.emoji) } : {}),
      })),
    });
  }
  return rows;
}

/**
 * Put a button menu in Discord, or bring the one there up to date.
 *
 * The menu used to be saved and never posted, so there was never anything in
 * the server to press. The message is edited in place once it exists; if it
 * was deleted in Discord, a new one is posted and remembered instead.
 */
export async function publishButtonMenu(id) {
  const menu = buttonMenus.get().find((m) => m.id === id);
  if (!menu) throw refusal('button_menu_missing', 'no such button menu');
  if (!menu.channelId) throw refusal('button_menu_no_channel', 'choose a channel for the menu first');
  const components = buttonRows(menu.buttons);
  if (!components.length) throw refusal('button_menu_no_roles', 'give at least one button a role first');
  // Discord will not post buttons on an otherwise empty message.
  const content = menu.content || (menu.embed ? '' : menu.name || '');

  let messageId = menu.messageId;
  if (messageId) {
    try {
      await discord.editMessage(menu.channelId, messageId, content, menu.embed, components);
    } catch (err) {
      if (err.status !== 404) throw err;
      messageId = '';
    }
  }
  if (!messageId) {
    const posted = await discord.sendMessage(menu.channelId, content, menu.embed, components);
    messageId = posted?.id;
    if (!messageId) throw refusal('discord_no_message_id', 'Discord did not say which message it posted');
    const next = buttonMenus.update((prev) => prev.map((m) => (m.id === id ? { ...m, messageId } : m)));
    bus.emit(EVENTS.CONFIG, { key: 'discordButtonConfigs', value: next });
  }
  log.info(`button menu "${menu.name}" is in Discord`);
  return { messageId };
}

/** Emojis being put on a menu, by menu: a second press waits its turn rather than posting a second copy. */
const publishing = new Map();

/**
 * Put a reaction menu in Discord with its reactions on, or bring the one
 * there up to date. The message is edited in place once it exists — a new
 * one would orphan every reaction people have already left — and posted again
 * only when it was deleted there.
 *
 * Answers once the message is up: the reactions go on after it, one at a
 * time, which for a long menu takes longer than a screen waits.
 */
export function publishReactionRole(id) {
  const before = publishing.get(id) || Promise.resolve();
  const posted = before.then(() => putReactionRole(id));
  // The next press waits for the reactions too, or both would be putting the same ones on.
  const whole = posted.then((p) => p.reacting).catch(() => {});
  publishing.set(id, whole);
  whole.then(() => { if (publishing.get(id) === whole) publishing.delete(id); });
  return posted.then(({ messageId }) => ({ messageId }));
}

async function putReactionRole(id) {
  const menu = reactionRoles.get().find((m) => m.id === id);
  if (!menu) throw refusal('button_menu_missing', 'no such menu');
  if (!menu.channelId) throw refusal('button_menu_no_channel', 'choose a channel for the menu first');
  const content = menu.content || (menu.embed ? '' : menu.name || '');
  let messageId = menu.messageId;
  if (messageId) {
    try {
      await discord.editMessage(menu.channelId, messageId, content, menu.embed || null);
    } catch (err) {
      if (err.status !== 404) throw err;
      messageId = '';
    }
  }
  if (!messageId) {
    const posted = await discord.sendMessage(menu.channelId, content, menu.embed);
    messageId = posted?.id;
    if (!messageId) throw refusal('discord_no_message_id', 'Discord did not say which message it posted');
    setPosted(reactionRoles, 'reactionRoleConfigs', (m) => (m.id === id ? { ...m, messageId } : m));
  }
  // On the menu itself, so whichever screen is open says it: the press was answered before the reactions went on.
  const said = (problem) => { if ((reactionRoles.get().find((m) => m.id === id)?.problem || '') !== problem) setPosted(reactionRoles, 'reactionRoleConfigs', (m) => (m.id === id ? { ...m, problem } : m)); };
  const reacting = reactTo(menu, messageId).then(() => said(''), (err) => {
    log.warn(`could not put every reaction on "${menu.name}": ${err.message}`);
    said(String(err.message).slice(0, 300));
  });
  log.info(`reaction menu "${menu.name}" is in Discord`);
  return { messageId, reacting };
}

/** The menu's reactions on its message: the missing ones on, the bot's own for a role no longer on it off. */
async function reactTo(menu, messageId) {
  const wanted = (menu.mappings || []).filter((m) => m.emoji && m.roleId);
  const keys = new Set(wanted.map((m) => emojiKey(m.emoji)));
  const there = ((await discord.getMessage(menu.channelId, messageId))?.reactions || []).filter((r) => r.me);
  const has = new Set(there.map((r) => emojiKey(r.emoji)));
  for (const r of there) if (!keys.has(emojiKey(r.emoji))) await discord.removeOwnReaction(menu.channelId, messageId, r.emoji);
  let failed = null;
  for (const m of wanted) {
    if (has.has(emojiKey(m.emoji))) continue;
    has.add(emojiKey(m.emoji));
    // One emoji Discord does not take does not keep the rest off.
    try { await discord.addReaction(menu.channelId, messageId, m.emoji); } catch (err) { failed = err; }
  }
  if (failed) throw failed;
}

function setPosted(menus, key, change) {
  const next = menus.update((prev) => prev.map(change));
  bus.emit(EVENTS.CONFIG, { key, value: next });
}

/** Menus whose message was taken down in Discord: they say so here, and the next post is a new one. */
function onMessagesGone({ ids }) {
  for (const [menus, key] of [[reactionRoles, 'reactionRoleConfigs'], [buttonMenus, 'discordButtonConfigs']]) {
    if (menus.get().some((m) => m.messageId && ids.includes(m.messageId))) setPosted(menus, key, (m) => (ids.includes(m.messageId) ? { ...m, messageId: '' } : m));
  }
}

/**
 * A list saved by a screen that had not yet heard a menu was posted keeps
 * what is known here: without its message's id a menu answers nobody, and
 * would be posted twice.
 */
const keepPosted = (menus, v) => (Array.isArray(v) ? v.map((m) => {
  const known = m?.messageId ? null : menus.get().find((x) => x.id === m?.id);
  return known?.messageId ? { ...m, messageId: known.messageId } : m;
}) : v);

/** Take a menu's message out of Discord, when the menu is deleted here. Gone already is fine. */
export async function unpublishReactionRole(id) {
  return takeDown(reactionRoles.get().find((m) => m.id === id));
}
export async function unpublishButtonMenu(id) {
  return takeDown(buttonMenus.get().find((m) => m.id === id));
}
async function takeDown(menu) {
  if (!menu?.messageId || !menu.channelId) return { ok: true };
  await discord.deleteMessage(menu.channelId, menu.messageId).catch((err) => {
    if (err.status !== 404) throw err;
  });
  return { ok: true };
}

/** Stream status → Discord role, as set on the Role Management screen. See role-sync.js. */
export const getRoleMappings = () => roleMappings?.get() || {};

export const snapshot = () => ({
  reactionRoleConfigs: reactionRoles.get(),
  discordButtonConfigs: buttonMenus.get(),
  welcomeGoodbyeConfig: getGreetings(),
  roleMappings: roleMappings.get(),
  roleActivityLog: activityLog.get(),
});

export const store = {
  setReactionRoles: (v) => reactionRoles.set(keepPosted(reactionRoles, v)),
  setButtonMenus: (v) => buttonMenus.set(keepPosted(buttonMenus, v)),
  // Cleaned on the way in (welcome.js), the picture card like a layer.
  setWelcomeGoodbye: (v) => setGreetings(v),
  setRoleMappings: (v) => roleMappings.set(v),
  clearActivityLog: () => activityLog.set([]),
};
