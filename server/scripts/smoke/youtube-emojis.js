/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: YouTube's own chat emojis drawn as pictures (shared/youtube-emojis.js).
 *
 * YouTube's API gives a message as plain text, with its own emojis left in
 * as codes like ":hand-pink-waving:", so they showed as words. They are now
 * marked the way Twitch marks its emotes, and drawn from YouTube's picture server.
 *
 * Runs through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, fs, test } from './harness.js';

const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const yt = await import('../../../shared/youtube-emojis.js');
const { splitEmotes, emoteImageUrl } = await import('../../../shared/emotes.js');

test('a YouTube emoji code in a message is marked where it is, counted in whole characters', () => {
  assert.deepEqual(yt.youtubeEmotes('hola :hand-pink-waving:'), { 'yt:hand-pink-waving': ['5-22'] });
  // An emoji ahead of it is one character, not two.
  assert.deepEqual(yt.youtubeEmotes('😀 :hand-pink-waving: :hand-pink-waving:'), { 'yt:hand-pink-waving': ['2-19', '21-38'] });
  assert.deepEqual(splitEmotes('😀 :hand-pink-waving:!', yt.youtubeEmotes('😀 :hand-pink-waving:!')),
    [{ text: '😀 ' }, { emote: 'yt:hand-pink-waving', name: ':hand-pink-waving:' }, { text: '!' }]);
});

test('words between colons that are not one of YouTube’s emojis stay words', () => {
  assert.equal(yt.youtubeEmotes('a las 10:30:00 nos vemos'), undefined);
  assert.equal(yt.youtubeEmotes(':not-an-emoji: :_memberThing:'), undefined);
  assert.equal(yt.youtubeEmotes('nothing here'), undefined);
  assert.equal(yt.youtubeEmotes(''), undefined);
  // A colon that ends an unknown code can still start a known one.
  assert.deepEqual(yt.youtubeEmotes(':nope:hand-pink-waving:'), { 'yt:hand-pink-waving': ['5-22'] });
});

test('a YouTube emoji is drawn from YouTube’s picture server at the size it is shown; a Twitch emote is untouched', () => {
  const small = emoteImageUrl('yt:hand-pink-waving', 28, 1);
  assert.match(small, /^https:\/\/yt3\.ggpht\.com\/[\w-]+=w28-h28-c-k-nd$/);
  assert.match(emoteImageUrl('yt:hand-pink-waving', 37, 2), /=w74-h74-c-k-nd$/);
  assert.equal(emoteImageUrl('25', 28, 1), 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0');
  // The set gathered from YouTube's live chats: the common ones are all there.
  assert.ok(Object.keys(yt.YOUTUBE_EMOJIS).length >= 50, 'YouTube’s emojis are missing');
  for (const code of ['yt', 'face-blue-smiling', 'oops', 'face-red-heart-shape']) assert.ok(yt.isYoutubeEmoji(`yt:${code}`), code);
  assert.deepEqual(yt.youtubeEmotes(':face-blue-smiling::oops:'), { 'yt:face-blue-smiling': ['0-18'], 'yt:oops': ['19-24'] }, 'two codes back to back');
  // An id that only looks like one is still a Twitch id, not a missing picture.
  assert.equal(yt.isYoutubeEmoji('yt:made-up'), false);
  assert.ok(Object.values(yt.YOUTUBE_EMOJIS).every((u) => /^https:\/\/yt3\.ggpht\.com\/[\w-]+$/.test(u)), 'every picture is YouTube’s own, without a size');
});

test('YouTube chat and Super Chat comments carry their emojis marked, and so does a test line', () => {
  const src = read('../platforms/youtube.js');
  assert.ok(src.includes("msg: snippet.displayMessage || '', emotes: youtubeEmotes(snippet.displayMessage)"));
  assert.ok(src.includes('msg: comment, emotes: youtubeEmotes(comment), highlighted: true'));
  assert.ok(read('../api/http.js').includes("(b.platform === 'youtube' ? youtubeEmotes(b.msg) : undefined)"));
});
