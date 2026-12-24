/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Protecting the chat: what the streamer sets for the filter that catches
 * links, capitals, repeats, emote walls and banned words, and for the panic
 * button. server/engine/chat-protection.js and server/engine/panic.js do it;
 * web/components/views/ProtectionView.tsx shows it.
 *
 * Not to be mixed up with shared/chat-filter.js, which is what one dock
 * chooses to look at: nothing there takes a message away from anybody else.
 *
 * Plain JavaScript, with no React in it, for the server and the pages alike.
 */

export const RULES = ['words', 'links', 'repeat', 'caps', 'emotes'];
/** What is done to a message caught: taken away, a warning from Twitch too, or a timeout too. */
export const DOES = ['delete', 'warn', 'timeout'];
export const FILTER_PLATFORMS = ['twitch', 'youtube', 'tiktok', 'discord'];
export const MAX_SAY = 200;
export const MAX_SITES = 100;

/** `say` is what the person is told: in Twitch's chat, and as the reason of a warning or a timeout. Empty says nothing. */
export const DEFAULT_PROTECTION = {
  on: false,
  platforms: { twitch: true, youtube: true, tiktok: true, discord: true },
  /** Never caught besides the streamer, the moderators and the bot. */
  spare: { vip: true, sub: false },
  rules: {
    words: { on: true, does: 'delete', minutes: 10, say: '@{user}, cuida lo que escribes, por favor.', list: [] },
    links: { on: true, does: 'delete', minutes: 10, say: '@{user}, pide permiso antes de poner un enlace.', allow: [] },
    repeat: { on: true, does: 'delete', minutes: 10, say: '@{user}, no repitas el mismo mensaje.', times: 3, seconds: 30 },
    caps: { on: true, does: 'delete', minutes: 10, say: '@{user}, sin tantas mayúsculas, por favor.', percent: 80, min: 20 },
    emotes: { on: false, does: 'delete', minutes: 10, say: '@{user}, no tantos emotes, por favor.', max: 15 },
  },
  /** "!permit ana": they may post links for this long. No word, no command. */
  permit: { word: '!permit', seconds: 60 },
  panic: {
    modes: { followersOnly: true, followersMinutes: 10, subscribersOnly: false, emoteOnly: false, slow: false, slowSeconds: 30 },
    hideChat: true,
    speech: true,
    alerts: true,
    filter: true,
    /** Where the stream goes: 'type:<a scene type>', 'layout:<a layout>', or nowhere. */
    goTo: '',
  },
};

const between = (v, low, high, was) => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : was; };
const bool = (v, was) => (typeof v === 'boolean' ? v : was);
const line = (v, max, was) => (typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, max).join('') : was);
const flags = (v, was) => Object.fromEntries(Object.keys(was).map((k) => [k, bool(v?.[k], was[k])]));

/** A site as somebody types it, "https://www.Twitch.tv/simon", down to "twitch.tv/simon". */
export function cleanSite(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  return /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+(\/\S*)?$/u.test(s) ? s.slice(0, 120) : '';
}
const cleanSites = (v, was) => {
  if (v === undefined) return was;
  const list = Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/);
  return [...new Set(list.map(cleanSite).filter(Boolean))].slice(0, MAX_SITES);
};

/** `words` turns the banned words as typed into a list (server/engine/speech-text.js cleanWords, which the pages do not have). */
export function cleanProtection(incoming, before = DEFAULT_PROTECTION, words = (v) => (Array.isArray(v) ? v : [])) {
  const c = incoming && typeof incoming === 'object' ? incoming : {};
  const rule = (id) => {
    const r = c.rules?.[id] || {};
    const was = before.rules[id];
    return { on: bool(r.on, was.on), does: DOES.includes(r.does) ? r.does : was.does, minutes: between(r.minutes, 1, 20160, was.minutes), say: line(r.say, MAX_SAY, was.say) };
  };
  const { words: w, links: l, repeat: p, caps: a, emotes: e } = c.rules || {};
  const r0 = before.rules;
  const m = c.panic?.modes || {};
  const m0 = before.panic.modes;
  const go = c.panic?.goTo;
  const word = c.permit?.word;
  return {
    on: bool(c.on, before.on),
    platforms: flags(c.platforms, before.platforms),
    spare: flags(c.spare, before.spare),
    rules: {
      words: { ...rule('words'), list: w?.list === undefined ? r0.words.list : words(w.list) },
      links: { ...rule('links'), allow: cleanSites(l?.allow, r0.links.allow) },
      repeat: { ...rule('repeat'), times: between(p?.times, 2, 10, r0.repeat.times), seconds: between(p?.seconds, 5, 600, r0.repeat.seconds) },
      caps: { ...rule('caps'), percent: between(a?.percent, 50, 100, r0.caps.percent), min: between(a?.min, 5, 200, r0.caps.min) },
      emotes: { ...rule('emotes'), max: between(e?.max, 1, 100, r0.emotes.max) },
    },
    permit: {
      word: typeof word === 'string' ? word.trim().toLowerCase().split(/\s+/)[0].slice(0, 30) : before.permit.word,
      seconds: between(c.permit?.seconds, 10, 3600, before.permit.seconds),
    },
    panic: {
      modes: {
        followersOnly: bool(m.followersOnly, m0.followersOnly),
        followersMinutes: between(m.followersMinutes, 0, 129_600, m0.followersMinutes),
        subscribersOnly: bool(m.subscribersOnly, m0.subscribersOnly),
        emoteOnly: bool(m.emoteOnly, m0.emoteOnly),
        slow: bool(m.slow, m0.slow),
        slowSeconds: between(m.slowSeconds, 3, 120, m0.slowSeconds),
      },
      hideChat: bool(c.panic?.hideChat, before.panic.hideChat),
      speech: bool(c.panic?.speech, before.panic.speech),
      alerts: bool(c.panic?.alerts, before.panic.alerts),
      filter: bool(c.panic?.filter, before.panic.filter),
      goTo: typeof go === 'string' && (go === '' || /^(type|layout):\S{1,80}$/.test(go)) ? go : before.panic.goTo,
    },
  };
}

/*
  Links, written to be clicked or to get past a filter. Endings that are also
  words ("vale.me voy", "gracias.es que") count only with something after a
  slash; and with a space before the dot ("viewers .com", what spam bots
  write) or "(dot)", only the endings nobody ends a word with. The bare word
  "dot" or "punto" is a word like any other ("buen punto gg"): only with com and a few more.
*/
const PLAIN = 'com|net|org|tv|gg|io|app|dev|stream|ru|xyz|shop|store|online|site|website|space|top|click|link|biz|info|cc|ws|ly|cl|mx|uk|br|de|fr|it|pl|cn|co|to|vip|fun|pro|club|live';
const WITH_PATH = `${PLAIN}|be|me|es|ar|cr|pe|eu|us|ca|la|tk|ml|ga|cf|gl|gle|bio|page`;
/** Endings that are words people start a sentence with, after a dot that lost its space. */
const ALSO_WORDS = new Set(['it', 'de', 'to', 'co', 'pro', 'top', 'club', 'live', 'fun', 'link', 'click', 'space', 'store', 'online', 'info', 'vip', 'site', 'shop']);
const SURE = PLAIN.split('|').filter((x) => !ALSO_WORDS.has(x)).join('|');
const NAMES = '(?:[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])?\\.)+';
const LINK = new RegExp([
  '(?:https?:\\/\\/|www\\.)[^\\s<>"]+',
  `(?<![\\p{L}\\p{N}@._/-])${NAMES}(?:(?:${WITH_PATH})\\/[^\\s<>"]+|(?:${SURE})(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}]))`,
  // A name of two parts is not a sentence, whatever it ends in: "shop.example.live".
  `(?<![\\p{L}\\p{N}@._/-])[\\p{L}\\p{N}-]+\\.${NAMES}(?:${PLAIN})(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`,
].join('|'), 'giu');
const HIDDEN_DOT = new RegExp(`([\\p{L}\\p{N}-]{2,})(?:\\s+\\.\\s?|\\s?[\\[(]\\s?(?:dot|punto|\\.)\\s?[\\])]\\s?)(${SURE}|live|shop|store|site|online|vip|top)(?![\\p{L}\\p{N}-])|([\\p{L}\\p{N}-]{2,})\\s(?:dot|punto)\\s(com|net|org|ru|xyz)(?![\\p{L}\\p{N}-])`, 'giu');

/** Every address in a text, as "site/path" in small letters. */
export function linksIn(text) {
  const s = String(text ?? '').normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '');
  const plain = [...s.matchAll(LINK)].map((m) => m[0]);
  const hidden = [...s.replace(LINK, ' ').matchAll(HIDDEN_DOT)].map((m) => `${m[1] || m[3]}.${m[2] || m[4]}`);
  return [...plain, ...hidden].map((x) => cleanSite(x.replace(/[.,;:!?'"*…)\]]+$/, '')) || x.toLowerCase());
}

/** Whether a link is to an allowed site: the site itself, a part of it ("clips.twitch.tv"), and only under its path when it has one. */
export function siteAllowed(link, allow) {
  // What is before an @ is a name, not the site: "https://twitch.tv@bad.example" goes to bad.example.
  const [host, ...rest] = link.split('/');
  if (host.includes('@') || host.includes(':')) return false;
  return allow.some((site) => {
    const [h, ...p] = site.split('/');
    if (host !== h && !host.endsWith(`.${h}`)) return false;
    return p.every((x, i) => rest[i] === x);
  });
}

const EMOJI = /\p{Extended_Pictographic}(?:[\ufe0f\u{1f3fb}-\u{1f3ff}]|\u200d\p{Extended_Pictographic})*|[\u{1f1e6}-\u{1f1ff}]{2}/gu;
/** A platform's own emotes, as its messages write them. */
const CODES = { youtube: /:[\w-]+:/g, discord: /<a?:\w+:\d+>/g, tiktok: /\[\w+\]/g };

/** A message without its emotes, and how many it had. */
export function withoutEmotes(chat) {
  let text = String(chat?.msg ?? '');
  let emotes = 0;
  if (chat?.platform === 'twitch' && chat.emotes && typeof chat.emotes === 'object') {
    // Twitch says where each one is, counting characters as people do.
    const letters = [...text];
    for (const places of Object.values(chat.emotes)) {
      for (const at of Array.isArray(places) ? places : []) {
        const [from, to] = String(at).split('-').map(Number);
        if (!(to >= from)) continue;
        emotes += 1;
        for (let i = from; i <= to && i < letters.length; i += 1) letters[i] = ' ';
      }
    }
    text = letters.join('');
  } else if (CODES[chat?.platform]) {
    text = text.replace(CODES[chat.platform], () => { emotes += 1; return ' '; });
  }
  text = text.replace(EMOJI, () => { emotes += 1; return ' '; });
  return { text, emotes };
}

/** Whether a text is mostly capitals: names called and links left out, and only with enough letters to say. */
export function isShouting(text, { percent, min }) {
  const letters = String(text).replace(LINK, ' ').replace(/@\S+/g, ' ').replace(/[^\p{Lu}\p{Ll}]/gu, '');
  if (letters.length < min) return false;
  return (letters.replace(/[^\p{Lu}]/gu, '').length / letters.length) * 100 >= percent;
}

/** A message as compared with the one before: capitals, marks and spaces say nothing new. */
export const sameAs = (text) => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[\u200b-\u200f\u2060\ufeff\u{e0000}-\u{e007f}]/gu, '').replace(/[\s.,;:!?¡¿'"*_~-]+/g, ' ').trim();
