/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * TikTok's own chat emojis, as ordinary ones.
 *
 * TikTok's app draws a set of pictures of its own in comments, and sends each
 * as a word in brackets: "[heart]", "[wave]". Nothing in the message says what
 * one looks like, so they showed as those words. Each is turned into the
 * ordinary emoji closest to it as the message arrives, so every place that
 * shows, speaks or keeps chat has it, and no picture is fetched from TikTok.
 *
 * TikTok publishes no list. The first group is the long-known 46; the second
 * is newer ones, by name. A word not listed here is left as it was written.
 *
 * Plain JavaScript, with no React in it, for the server and the pages alike.
 */

export const TIKTOK_EMOJIS = {
  smile: '😊', happy: '😀', angry: '😠', cry: '😢', embarrassed: '☺️', surprised: '😮', wronged: '🥺', shout: '😫',
  flushed: '😳', yummy: '😋', complacent: '😏', drool: '🤤', scream: '😱', weep: '😭', speechless: '😶', funnyface: '😜',
  laughwithtears: '😂', wicked: '😈', facewithrollingeyes: '🙄', sulk: '😒', thinking: '🤔', lovely: '🥰', greedy: '🤑', wow: '😲',
  joyful: '😄', hehe: '😁', slap: '🤦', tears: '🥲', stun: '😵', cute: '🥹', blink: '😉', disdain: '😒',
  astonish: '😲', rage: '😡', cool: '😎', excited: '🤩', proud: '😤', smileface: '🙂', evil: '👿', angel: '😇',
  laugh: '😆', pride: '😌', nap: '😴', loveface: '😍', awkward: '😬', shock: '😨',

  heart: '❤️', hearts: '💕', brokenheart: '💔', heartbroken: '💔', wave: '👋', laughcry: '😂', kiss: '😘', hug: '🤗',
  thumb: '👍', thumbs: '👍', thumbsup: '👍', like: '👍', clap: '👏', ok: '👌', pray: '🙏', thanks: '🙏', rose: '🌹', fire: '🔥', party: '🥳', gg: '🎮',
};

const CODE = /\[([a-z]{2,24})\]/gi;
const emojiOf = (word) => (Object.hasOwn(TIKTOK_EMOJIS, word.toLowerCase()) ? TIKTOK_EMOJIS[word.toLowerCase()] : null);

/** A TikTok comment with its emoji codes as emojis. */
export const withTiktokEmojis = (msg) => String(msg ?? '').replace(CODE, (all, word) => emojiOf(word) ?? all);

/** The words in brackets in a comment that are not a known code: perhaps one TikTok has added. */
export const unknownTiktokCodes = (msg) => [...String(msg ?? '').matchAll(CODE)].map((m) => m[1].toLowerCase()).filter((w) => !emojiOf(w));
