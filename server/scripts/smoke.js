/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Headless smoke test.
 *
 * Boots the engine with stub platform services, pushes synthetic chat and
 * events onto the bus, and asserts the pipeline reacts. No browser, no
 * network, no OBS — which is exactly the property V3 exists to provide.
 *
 * The tests live in scripts/smoke/, a file per part of the app. They share
 * one engine and run in this order, because later ones build on what earlier
 * ones left behind; smoke/harness.js boots it and holds the helpers.
 *
 *   node scripts/smoke.js
 */

import fs from 'node:fs';

const { flushAll, results, tmp } = await import('./smoke/harness.js');

await import('./smoke/commands.js');
await import('./smoke/safety.js');
await import('./smoke/chat-steps.js');
await import('./smoke/run-card-and-bars.js');
await import('./smoke/timers.js');
await import('./smoke/music-and-speech.js');
await import('./smoke/subscribers-and-services.js');
await import('./smoke/backup-and-layouts.js');
await import('./smoke/queue-and-plan.js');
await import('./smoke/images-and-alerts.js');
await import('./smoke/alert-controls.js');
await import('./smoke/avatar-sources.js');
await import('./smoke/profiles-and-chat.js');
await import('./smoke/layers.js');
await import('./smoke/drag-order.js');
await import('./smoke/layer-groups.js');
await import('./smoke/layout-drafts.js');
await import('./smoke/dock-pages.js');
await import('./smoke/dock-tools.js');
await import('./smoke/aspect.js');
await import('./smoke/now-playing-and-clock.js');
await import('./smoke/stylesheets.js');
await import('./smoke/looks.js');
await import('./smoke/alert-looks.js');
await import('./smoke/chat-looks.js');
await import('./smoke/chat-layers.js');
await import('./smoke/layer-looks.js');
await import('./smoke/omnibar-exit.js');
await import('./smoke/youtube-and-tiktok.js');
await import('./smoke/youtube-send.js');
await import('./smoke/youtube-moderating.js');
await import('./smoke/players-and-polls.js');
await import('./smoke/discord-voice.js');
await import('./smoke/discord.js');
await import('./smoke/welcome-card.js');
await import('./smoke/welcome-pictures.js');
await import('./smoke/discord-posts.js');
await import('./smoke/discord-chat.js');
await import('./smoke/levels-on-stream.js');
await import('./smoke/repeating.js');
await import('./smoke/logic-steps.js');
await import('./smoke/chat-sound-web.js');
await import('./smoke/random-lines.js');
await import('./smoke/stream-recap.js');
await import('./smoke/schedule-events.js');
await import('./smoke/giveaway.js');
await import('./smoke/covers-calendar-commands.js');
await import('./smoke/linking-youtube.js');
await import('./smoke/linking-tiktok.js');
await import('./smoke/people-linking.js');
await import('./smoke/history-and-streams.js');
await import('./smoke/heard-triggers.js');
await import('./smoke/points.js');
await import('./smoke/profile-card.js');
await import('./smoke/loyalty-roles.js');
await import('./smoke/moments.js');
await import('./smoke/discord-pages.js');
await import('./smoke/live-pages.js');
await import('./smoke/banner-text.js');
await import('./smoke/uploads.js');
await import('./smoke/pages-and-privacy.js');
await import('./smoke/still-pictures.js');
await import('./smoke/discord-emoji-text.js');
await import('./smoke/nav-menu.js');
await import('./smoke/live-dms.js');
await import('./smoke/discord-questions.js');
await import('./smoke/game-requests.js');
await import('./smoke/moderation.js');
await import('./smoke/slash-commands.js');
await import('./smoke/discord-check.js');
await import('./smoke/pixel-avatars.js');
await import('./smoke/house-avatar.js');
await import('./smoke/android-app.js');
await import('./smoke/sandwichxample.js');
await import('./smoke/pngtuber.js');
await import('./smoke/talk-people.js');
await import('./smoke/twitch-extras.js');
await import('./smoke/stream-schedule.js');
await import('./smoke/chat-dock.js');
await import('./smoke/chat-overlay.js');
await import('./smoke/stream-plan.js');
await import('./smoke/dock-plan-add.js');
await import('./smoke/run-screen.js');
await import('./smoke/who-is-on.js');
await import('./smoke/questions.js');
await import('./smoke/song-requests.js');
await import('./smoke/speech.js');
await import('./smoke/points-actions.js');
await import('./smoke/points-games.js');
await import('./smoke/obs-outputs.js');
await import('./smoke/refusals.js');
await import('./smoke/polls.js');
await import('./smoke/deaths.js');
await import('./smoke/counters.js');
await import('./smoke/duplicate-action.js');
await import('./smoke/countdown-steps.js');
await import('./smoke/omnilayer.js');
await import('./smoke/scene-types.js');
await import('./smoke/deck-results.js');
await import('./smoke/dock-confirm.js');
await import('./smoke/dock-inputs.js');
await import('./smoke/remote-players.js');
await import('./smoke/polish.js');
await import('./smoke/updates.js');
await import('./smoke/install.js');
await import('./smoke/portable.js');
await import('./smoke/tray.js');
await import('./smoke/linux.js');
await import('./smoke/vertical.js');
await import('./smoke/roadmap.js');
await import('./smoke/user-themes.js');
await import('./smoke/guides.js');
await import('./smoke/version.js');
await import('./smoke/diagnostics.js');
await import('./smoke/translations.js');
await import('./smoke/tidy.js');
await import('./smoke/events-dock.js');
await import('./smoke/avatar-cache.js');
await import('./smoke/youtube-emojis.js');
await import('./smoke/fonts.js');
await import('./smoke/voice-call.js');
await import('./smoke/call-triggers.js');
// Moderating Twitch chat, against a stand-in Twitch.
await import('./smoke/moderating.js');
// The home screen's own settings and data.
await import('./smoke/home.js');
// Layout templates, made into a profile of their own.
await import('./smoke/layout-templates.js');
await import('./smoke/layout-share.js');
// A new install's first-run setup.
await import('./smoke/first-run.js');
// The community page: a program of its own, started and tried for real.
await import('./smoke/community.js');
// New achievements, told in chat while live.
await import('./smoke/community-announce.js');
// The last stream, on the community page.
await import('./smoke/community-recap.js');
// Moments of the app's own that set actions off.
await import('./smoke/app-moments.js');
await import('./smoke/bans-and-words.js');
await import('./smoke/credits.js');
// Twitch's ads and channel point rewards, each on a stand-in Twitch.
await import('./smoke/ad-breaks.js');
await import('./smoke/stream-guard.js');
await import('./smoke/tips.js');
await import('./smoke/mixer.js');
await import('./smoke/chat-protection.js');
await import('./smoke/away-backup.js');
await import('./smoke/twitch-rewards.js');
// Quotes; and warning somebody in chat before a timeout.
await import('./smoke/quotes.js');
await import('./smoke/versus.js');
await import('./smoke/bracket.js');
await import('./smoke/ticker.js');
await import('./smoke/chat-warnings.js');
// Automatic backups, and putting one back.
await import('./smoke/auto-backups.js');
// Its own server and sockets, switched on and off again within the file.
await import('./smoke/sign-in.js');
await import('./smoke/link.js');
await import('./smoke/discord-connection.js');
// Last: it gives the Spotify module a stand-in token no other file expects.
await import('./smoke/spotify-wake.js');

// ---------------------------------------------------------------- teardown

flushAll();
fs.rmSync(tmp, { recursive: true, force: true });

const { passed, failed } = results();
console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
