/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A ban in chat turns the viewer away from the community page too (4.0.0),
 * on every account linked to them, and lifting the ban lets them back in.
 *
 * Only a real ban does: not a timeout, not a deleted message. It is heard
 * while the page is on —
 *   - Twitch: over chat, whoever banned them and from wherever
 *   - Discord: a ban from the server the app looks after
 *   - YouTube: when its live chat says so, and when it is done from here
 * TikTok says the same thing for a deleted message as for somebody taken out
 * of the chat, so it is left alone.
 *
 * Twitch does not tell chat of a ban being lifted, so those turned away for
 * one are asked about now and then, and whoever is no longer banned is let
 * back in. Somebody the streamer turned away by hand is never let in by this,
 * and somebody let back in by hand stays in until they are banned again.
 */

import { bus } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import * as leveling from '../leveling/index.js';
import * as discord from '../platforms/discord.js';
import * as twitch from '../platforms/twitch.js';
import * as board from './community-board.js';
import * as roleSync from './role-sync.js';
import * as signin from './community-signin.js';

const log = createLogger('community');
const LOOK_EVERY_MS = 10 * 60_000;
/** A ban this new may not be on Twitch's list yet. */
const SETTLES_MS = 2 * 60_000;

let on = () => false;

/** Somebody was banned: { platform, id, name }. Never the streamer, or an account of the app's own. */
function banned({ platform, id, name = '' } = {}) {
  if (!platform || !id || !on()) return;
  const key = `${platform}:${id}`;
  const uid = leveling.getAccounts()?.[key];
  if ((uid && leveling.ownUids().has(uid)) || (platform === 'twitch' && String(twitch.getCredentials()?.userId || '') === String(id))) return;
  if (!signin.block(platform, String(id), roleSync.nameOfAccount(key) || name, Date.now(), 'ban')) return;
  board.refreshBoards();
  log.info(`a viewer banned on ${platform} was turned away from the community page`);
}

/** A ban was lifted. Listened to with the page off as well: nobody should stay out for a ban that is over. */
function unbanned({ platform, id } = {}) {
  if (!signin.liftBan(platform, String(id || ''))) return;
  board.refreshBoards();
  log.info(`a viewer no longer banned on ${platform} was let back in to the community page`);
}

/** Those here for a Twitch ban, checked against Twitch's list. Nothing changes when it cannot be read. */
export async function lookAgain(now = Date.now()) {
  const ours = signin.blockedList().filter((b) => b.from === 'ban' && b.platform === 'twitch' && now - b.at > SETTLES_MS);
  if (!ours.length || twitch.getStatus() !== 'connected') return;
  try {
    const still = await twitch.bannedAmong(ours.map((b) => b.id));
    for (const b of ours) if (!still.has(b.id)) unbanned(b);
  } catch (err) {
    log.debug(`could not look at Twitch's bans: ${err.message}`);
  }
}

const ourServer = (d) => { const guild = discord.getSettings?.().guildId; return Boolean(d?.user?.id) && (!guild || !d.guild_id || d.guild_id === guild); };

/** `on` says whether a ban counts here: the page is on, and so is its switch. */
export function initCommunityBans(deps = {}) {
  if (deps.on) on = deps.on;
  bus.on('viewer:ban', banned);
  bus.on('viewer:unban', unbanned);
  bus.on('discord:member_ban', (d) => { if (ourServer(d)) banned({ platform: 'discord', id: d.user.id, name: d.user.global_name || d.user.username }); });
  bus.on('discord:member_unban', (d) => { if (ourServer(d)) unbanned({ platform: 'discord', id: d.user.id }); });
  setInterval(() => { lookAgain(); }, LOOK_EVERY_MS).unref();
}
