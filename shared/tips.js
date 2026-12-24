/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Tips from outside the streaming platforms: the services they are read
 * from, and what the streamer chooses about them. Read only — the money goes
 * from the viewer to the service to the streamer, and never through here.
 *
 * `door`: Ko-fi sends each tip to an address, so it needs the community
 * page's. The other two are listened to, and need no address.
 */
export const TIP_SERVICES = [
  { id: 'kofi', name: 'Ko-fi', door: true },
  { id: 'streamelements', name: 'StreamElements', door: false },
  { id: 'streamlabs', name: 'Streamlabs', door: false },
];
export const serviceName = (id) => TIP_SERVICES.find((s) => s.id === id)?.name || '';

/** Where on the community page's address Ko-fi sends them. */
export const KOFI_PATH = '/kofi';

export const DEFAULT_TIPS = {
  on: { kofi: false, streamelements: false, streamlabs: false },
  /** What they wrote goes with the tip, unless they marked it private or it has one of the blocked words. */
  messages: true,
  /** Ko-fi's shop orders and commissions count as tips too. */
  shop: false,
  /** The currency the goal counts: '' for the first one a tip comes in. */
  currency: '',
};

/** "usd " → "USD"; '' for something that is no currency's code. */
export const cleanCurrency = (v) => { const c = String(v ?? '').trim().toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : ''; };

export function cleanTips(c, before = DEFAULT_TIPS) {
  const pick = (v, was) => (typeof v === 'boolean' ? v : was);
  return {
    on: Object.fromEntries(TIP_SERVICES.map(({ id }) => [id, pick(c?.on?.[id], before.on?.[id] === true)])),
    messages: pick(c?.messages, before.messages !== false),
    shop: pick(c?.shop, before.shop === true),
    currency: c?.currency === undefined ? cleanCurrency(before.currency) : cleanCurrency(c.currency),
  };
}

/** 5, "USD" → "$5.00": as YouTube writes a Super Chat's, so both read and add up the same way. */
export function moneyText(value, currency) {
  const n = Number(value) || 0;
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n).replace(/\u00a0/g, ' '); } catch { return `${n.toFixed(2)} ${currency || ''}`.trim(); }
}
