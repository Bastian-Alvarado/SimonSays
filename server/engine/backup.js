/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Configuration backup — the thing "Export Configuration" always claimed to be.
 *
 * The button it belongs to came from V2, where the browser *was* the database
 * and localStorage held everything. V3 moved all of it onto the server, so the
 * old export quietly produced a file of display preferences: no commands, no
 * actions, no alerts. This reads the collections instead.
 *
 * Everything goes through the live collections rather than the JSON files on
 * disk. Writing the files directly would be shorter, but a running server
 * holds each collection in memory and flushes it later — so a file written
 * underneath it is invisible until restart and then overwritten. Going through
 * the store keeps memory, disk and every connected client in agreement.
 */

import { getCollection } from '../core/store.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import { VERSION } from '../../shared/version.js';

const log = createLogger('backup');

/** What a file has to say about itself to be accepted. */
export const BACKUP_APP = 'SimonSays';
export const BACKUP_KIND = 'config-backup';
export const BACKUP_VERSION = 2;

/**
 * What travels, in the order it is restored.
 *
 * Order matters: dock buttons are dropped on save when they point at an action
 * that does not exist, so actions have to land first. The rest is independent.
 *
 * `strip` removes secrets. They are deliberately not in a backup — a file that
 * carries OAuth tokens is a file that hands over the account to anyone who
 * reads it, and on a new machine those tokens are the wrong ones anyway: the
 * redirect URI includes the host, so the new install has to sign in regardless.
 * Naming what was stripped lets the UI say which connections need attention.
 */
export const MANIFEST = [
  { name: 'commands' },
  { name: 'actions' },
  { name: 'alerts' },
  { name: 'dock_buttons' },
  { name: 'omnibar' },
  { name: 'omnibars' },
  { name: 'viewers' },
  // The chat every layout used to share. Kept so an older backup's layouts,
  // whose chat leaned on it, are filled out from it when they are restored.
  { name: 'chat_settings' },
  { name: 'chat_dock_settings' },
  { name: 'plan' },
  // Plans for nights that repeat, saved to load again.
  { name: 'plan_saved' },
  // Regulars and crews: who is on often, and whole nights of seats.
  { name: 'people' },
  // What is being played. Tonight's state rather than configuration, but so
  // is the plan above it, and a blank run card after an import reads as a
  // bug rather than as a clean slate.
  { name: 'run' },
  // Who is in tonight's game. State rather than configuration, like the run.
  { name: 'players' },
  // Questions are what viewers typed, not configuration — see EXCLUDED.
  // The same goes for a poll's votes and past results, but not for what
  // happens around a poll: its announcements, its command, how long a result stays.
  { name: 'poll_settings' },
  // What the Events dock's "Thank" says in chat. The events and the stream's totals stay behind.
  { name: 'events_dock_settings' },
  // Each moderator's own dock and deck, by their Twitch account: theirs to keep across a move (engine/mod-decks.js).
  { name: 'mod_prefs' },
  // Viewers turned away from the community page: a decision that should survive a move (engine/community-signin.js).
  { name: 'community_blocked' },
  // And viewers who asked to be left out of its leaderboard: theirs to decide, wherever the app moves (engine/community-board.js).
  { name: 'community_hidden' },
  // Which layouts get a button on the home screen (engine/home.js).
  { name: 'home_settings' },
  // Whether alerts wait while nothing on stream shows them. Being paused is not kept, here or anywhere.
  { name: 'alert_settings' },
  // The named pixel avatars, which the layouts' avatar layers wear.
  { name: 'avatar_sources' },
  // How they ask, though, is: the command, its cooldown, the word back.
  { name: 'questions_settings' },
  // The overlay arrangements. Somebody who has spent an afternoon placing
  // layers should not have to do it again on another machine.
  { name: 'layouts' },
  // And what was changed in them and not put on stream yet (engine/layout-drafts.js).
  { name: 'layout_drafts' },
  // The saved configurations themselves. Leaving these behind would export
  // only whichever profile happened to be live.
  { name: 'profiles' },
  // Which phone is the camera, and on what port. No credentials in it.
  { name: 'droidcam_settings' },
  { name: 'countdown' },
  { name: 'stopwatch' },
  // The counters: a playthrough's deaths, carried from one night to the next, and what each is called.
  { name: 'counters' },
  { name: 'counter_list' },
  { name: 'omnilayer' },
  // The remote players' seats: who is in each, and the links regulars keep from one night to the next.
  { name: 'remote_players' },
  // The pixel avatars drawn in the app, examples and all.
  { name: 'pixel_avatars' },
  // The themes made in the app's Library.
  { name: 'user_themes' },
  { name: 'relay_config' },
  // The shape of the button grid, which is arrangement rather than tonight.
  { name: 'dock_grid' },
  { name: 'tags' },
  { name: 'tag_outputs' },
  { name: 'reaction_roles' },
  { name: 'discord_buttons' },
  // Which voice channel the voice overlay shows, and whether the bot joins it.
  { name: 'discord_voice' },
  // Where and how going live is announced, the schedule as Discord events, and the channel pages.
  { name: 'discord_announce' }, { name: 'discord_events' }, { name: 'discord_pages' },
  // How giveaways are told and posted; the giveaway itself is tonight's.
  { name: 'giveaway_settings' }, { name: 'pngtuber_mic' },
  // Shoutouts for raiders and where clips are posted.
  { name: 'twitch_extras' }, { name: 'ad_breaks' }, { name: 'stream_guard' }, { name: 'mixer' },
  // Tips: which services, and what has come in for the goal. Not the keys.
  { name: 'tips_settings' }, { name: 'tips_total' },
  { name: 'welcome_goodbye' },
  { name: 'role_mappings' },
  // Roles for showing up: so many streams, a streak, platforms, messages.
  { name: 'loyalty_roles' },
  { name: 'xp_config' },
  // Viewer levels and the platform accounts linked to them. The whole point of
  // levels is that they accumulate, so a migration that dropped them would be
  // worse than no migration.
  { name: 'users' },
  { name: 'accounts' },
  // What each person has done across streams, and the streams themselves: they
  // accumulate the same way, and nothing could rebuild them.
  { name: 'viewer_history' },
  // Points people have to spend, and the shop's rewards.
  { name: 'points' },
  { name: 'profile_card' },
  // The words !uptime and !followage answer to (engine/stream-words.js).
  { name: 'stream_words' },
  // What was said on stream and kept, and how chat asks for it (engine/quotes.js).
  { name: 'quotes' },
  // The versus: who plays, the score, the sides' colours and its word in chat (engine/versus.js).
  { name: 'versus' },
  // The tournament: who is in it and its results (engine/bracket.js).
  { name: 'bracket' },
  { name: 'highlights' },
  // Who asked to be told privately when the stream starts, and where they watch.
  { name: 'live_dms' },
  // Whether the bot has slash commands, and the ones it put in the server (engine/slash-commands.js).
  { name: 'discord_slash' },
  // Which Discord channels feed the Questions dock.
  { name: 'discord_questions' },
  // The game requests board: what people asked for, their votes, what was played.
  { name: 'game_requests' },
  // How songs are asked for and which are blocked; the list itself is tonight's.
  { name: 'song_request_settings' },
  // The limits and blocked words of what is read aloud.
  { name: 'speech_settings' },
  // Who was warned in chat, and what a warning too many does (engine/chat-warnings.js).
  { name: 'chat_warnings' },
  // What the chat filter catches and what the panic button does.
  { name: 'chat_protection' },
  // Where the mod log goes, and what it said.
  { name: 'moderation' },
  { name: 'stream_sessions' },
  // Accumulated subscriber tenure. Learned from badge-info as people talk, so
  // it cannot be rebuilt on demand — the same reason levels travel.
  { name: 'subscribers' },
  { name: 'discord_settings', strip: ['botToken', 'clientSecret'] },
  { name: 'tiktok_credentials', strip: ['signApiKey'] },
  { name: 'twitch_credentials', strip: ['accessToken', 'botToken'] },
  { name: 'obs_credentials', strip: ['password'] },
  { name: 'spotify_settings', strip: ['clientSecret'] },
  { name: 'youtube_settings', strip: ['clientSecret'] },
  // Nothing in here but the key, so it travels as an empty object. Listed
  // rather than excluded so a later non-secret setting is carried by default.
  { name: 'ai_settings', strip: ['geminiApiKey'] },
];

/**
 * Left out on purpose:
 *   event_history, recent_chat  — a log of what happened, not configuration
 *   viewer_events               — a runtime ring of the last few events
 *   discord_cache, role_activity_log — rebuilt from the source at runtime
 *   spotify_tokens              — nothing but secrets
 *   youtube_tokens              — the same
 *   tips_keys                   — the same: Ko-fi's, StreamElements' and Streamlabs'
 *   youtube_usage               — today's count of YouTube's allowance, by this app
 *   youtube_bans                — the ids YouTube gave for bans made here, to
 *                                 lift them: that channel's, not configuration
 *   stream_credits              — who did what in tonight's stream, for its
 *                                 end credits
 *   points_heist                — who is in the heist going on, given back their
 *                                 points if it is cut short
 *   stream_tally                — tonight's stream so far, for its recap
 *   stream_live                 — the stream on now, until it is kept with the rest
 *   banner_text                 — which drawn banner each page block has: drawn again when missing
 *   giveaway                    — who entered tonight's giveaway: tonight's, not setup
 *   repeat_fired                — when each calendar action last ran
 *   later_steps                 — Later steps waiting their turn: tonight's,
 *                                 and a backup put back days later, or on
 *                                 another computer, would run them out of time
 *   xp_data                     — the pre-migration shape, already converted
 *   poll                        — who voted for what: tonight's, not setup
 *   poll_history                — the last few polls' results, the same
 *   event_totals                — tonight's follows, subs and bits, the same
 *   role_sync                   — what each viewer is (sub, VIP, bits), learned
 *                                 from chat and events and learned again
 *   questions                   — what viewers typed during a segment, not
 *                                 configuration, and stale the moment it ends
 *   twitch_rewards              — names Twitch owns, refetched on connect, and
 *                                 belonging to whichever channel is signed in
 *                                 rather than to this configuration
 *   pixel_avatar_versions       — each pixel avatar's earlier versions: an undo
 *                                 history, up to a dozen whole avatars each,
 *                                 where the avatars themselves (pixel_avatars)
 *                                 travel
 *   auth_*                      — the sign-in: whether it is on, the owner and
 *                                 page keys, who is signed in and moderators'
 *                                 Twitch tokens; secrets, and this install's own
 *   first_run                   — whether this install's first-run setup was
 *                                 done: this install's own, not configuration
 *   community_settings          — the community page's port and address, and
 *                                 whether it is open: this computer's own
 *   away_backup, drive_tokens   — where copies of this install go (away-backup.js),
 *                                 and the Google Drive sign-in: this install's own
 *   community_sessions          — who is signed in on that page: this
 *                                 install's own, and worth nothing elsewhere
 *   community_badges            — which achievements chat was told of: worked
 *                                 out again from everybody's history
 *   avatar_cache                — the small copies of TikTok profile pictures
 *                                 (avatar-cache.js): rebuilt by themselves
 */
export const EXCLUDED = ['updates', 'event_history', 'recent_chat', 'viewer_events', 'discord_cache', 'role_activity_log', 'spotify_tokens', 'youtube_tokens', 'tips_keys', 'xp_data', 'twitch_rewards', 'questions', 'poll', 'poll_history', 'event_totals', 'role_sync', 'pixel_avatar_versions', 'youtube_usage', 'youtube_bans', 'points_heist', 'stream_credits', 'stream_tally', 'stream_live', 'giveaway', 'repeat_fired', 'later_steps', 'banner_text', 'community_settings', 'community_sessions', 'away_backup', 'drive_tokens', 'community_badges', 'song_requests', 'auth_settings', 'auth_secrets', 'auth_sessions', 'auth_tokens', 'mod_activity', 'panic', 'surfaces_seen', 'first_run', 'avatar_cache'];

/** Everything needed to stand this install up somewhere else. */
export function buildBundle() {
  const collections = {};
  const stripped = [];
  const missing = [];

  for (const entry of MANIFEST) {
    const c = getCollection(entry.name);
    if (!c) { missing.push(entry.name); continue; }

    const value = structuredClone(c.get());
    // Points in a heist going on are still theirs: the heist itself does not travel.
    if (entry.name === 'points' && value?.balances) {
      for (const [uid, x] of Object.entries(getCollection('points_heist')?.get()?.open?.in || {})) value.balances[uid] = (value.balances[uid] || 0) + x.amount;
    }
    if (entry.strip && value && typeof value === 'object') {
      for (const field of entry.strip) {
        if (value[field]) { delete value[field]; stripped.push(`${entry.name}.${field}`); }
        else delete value[field];
      }
    }
    collections[entry.name] = value;
  }

  log.info(`exported ${Object.keys(collections).length} collections`
    + (stripped.length ? `, ${stripped.length} secret field(s) left out` : ''));

  return {
    meta: {
      app: BACKUP_APP,
      kind: BACKUP_KIND,
      version: BACKUP_VERSION,
      // Which app wrote it, for whoever reads it later. `version` is the file's own format.
      appVersion: VERSION,
      exportedAt: new Date().toISOString(),
      // So the file itself says what it does not contain.
      stripped,
      excluded: EXCLUDED,
      unavailable: missing,
    },
    collections,
  };
}

/**
 * Restore a bundle, replacing what is there.
 *
 * Collections absent from the file are left alone rather than emptied: an older
 * backup should not wipe something it predates.
 */
export function applyBundle(bundle, { healCommands, setDockButtons } = {}) {
  if (!bundle || typeof bundle !== 'object') throw refusal('backup_not_file', 'not a backup file');

  const meta = bundle.meta;
  if (!meta || meta.app !== BACKUP_APP) throw refusal('backup_not_simonsays', 'not a SimonSays backup file');
  if (!bundle.collections || typeof bundle.collections !== 'object') throw refusal('backup_empty', 'backup file has no collections');

  const restored = [];
  const skipped = [];

  for (const entry of MANIFEST) {
    if (!(entry.name in bundle.collections)) continue;
    const value = bundle.collections[entry.name];
    if (value === undefined || value === null) continue;

    // Dock buttons go through the engine so the same validation that guards a
    // normal save applies here: colours checked, icons bounded, buttons whose
    // action is missing dropped.
    if (entry.name === 'dock_buttons' && setDockButtons) {
      setDockButtons(value);
      restored.push(entry.name);
      continue;
    }

    const c = getCollection(entry.name);
    if (!c) { skipped.push(entry.name); continue; }

    if (entry.strip) {
      // A backup carries no secrets, so writing it verbatim would delete the
      // ones already here — importing onto a machine that is signed in would
      // sign it out. Keep what this machine holds and take everything else
      // from the file. If the imported settings belong to a different account
      // the stored sign-in is simply the wrong one, and reconnecting replaces
      // it; that is recoverable, whereas a wiped token is not.
      const current = (c.get() && typeof c.get() === 'object') ? c.get() : {};
      const keep = {};
      for (const field of entry.strip) {
        if (current[field] !== undefined) keep[field] = current[field];
      }
      c.set({ ...current, ...value, ...keep });
    } else {
      c.set(value);
    }
    restored.push(entry.name);
  }

  // Same healing the boot path applies, so a hand-edited or older file cannot
  // leave a command missing fields the engine expects.
  if (restored.includes('commands') && healCommands) healCommands();
  // Everybody's history from another day: what they have in it is not news (community-announce.js starts over from it).
  if (restored.includes('viewer_history')) getCollection('community_badges')?.set({ seeded: false, known: {} });

  log.info(`imported ${restored.length} collections`
    + (skipped.length ? `; ${skipped.length} had no home on this server` : ''));

  return { restored, skipped, exportedAt: meta.exportedAt ?? null, stripped: meta.stripped ?? [] };
}
