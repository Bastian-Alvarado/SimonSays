/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The end credits' parts, in the order they roll, and what a credits layer
 * may be set to. server/engine/credits.js gathers the names;
 * web/components/CreditsLayer.tsx rolls them.
 */

/** Each part, its heading on stream until the streamer writes another, and whether it is shown at first. */
export const CREDIT_PARTS = [
  { id: 'subs', heading: 'Suscripciones' },
  { id: 'gifts', heading: 'Subs regaladas' },
  { id: 'cheers', heading: 'Bits' },
  { id: 'superchats', heading: 'Super Chats' },
  { id: 'tips', heading: 'Propinas' },
  { id: 'tiktok', heading: 'Regalos de TikTok' },
  { id: 'raids', heading: 'Raids' },
  { id: 'follows', heading: 'Follows' },
  { id: 'mods', heading: 'Moderación' },
  { id: 'chat', heading: 'En el chat' },
];

export const CREDITS_TITLE = 'Gracias por este directo';
export const CREDITS_ENDING = '¡Hasta la próxima!';

const between = (v, low, high, was) => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : was; };
const words = (v, max) => String(v ?? '').trim().slice(0, max);

export function cleanCredits(c) {
  return {
    title: words(c?.title, 80),
    ending: words(c?.ending, 120),
    parts: Object.fromEntries(CREDIT_PARTS.map(({ id }) => [id, c?.parts?.[id] !== false])),
    headings: Object.fromEntries(CREDIT_PARTS.map(({ id }) => [id, words(c?.headings?.[id], 40)]).filter(([, v]) => v)),
    /** Names left out, split by commas: another bot, a second account. */
    without: words(c?.without, 400),
    numbers: c?.numbers !== false,
    columns: between(c?.columns, 1, 4, 1),
    /** Canvas pixels: how tall the names are, and how far they move in a second. */
    size: between(c?.size, 14, 120, 36),
    speed: between(c?.speed, 20, 600, 90),
    loop: c?.loop !== false,
  };
}

/** The names left out, as they are compared: no @, no capitals. */
const plain = (name) => String(name || '').trim().replace(/^@/, '').toLowerCase();

/** What rolls, with a layer's settings: [{ part, heading, names, more }], and nothing for a part with nobody in it. */
export function creditsToRoll(credits, config) {
  const c = cleanCredits(config);
  const out = new Set(c.without.split(',').map(plain).filter(Boolean));
  return (credits?.parts || []).flatMap(({ part, names, more }) => {
    const known = CREDIT_PARTS.find((p) => p.id === part);
    const left = known && c.parts[part] ? names.filter((x) => !out.has(plain(x.name))) : [];
    return left.length ? [{ part, heading: c.headings[part] || known.heading, names: left, more: more || 0 }] : [];
  });
}
