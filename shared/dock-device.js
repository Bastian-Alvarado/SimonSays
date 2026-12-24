/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What the dock keeps for the device it is open on, and nowhere else: which
 * tabs it shows and in what order, the one it opens on, how big the chat's
 * words are, and what it does when somebody mentions you. The phone beside
 * the keyboard and the dock inside OBS want different things of each.
 */

export const DEVICE_KEY = 'dock_device';
export const TEXT_MIN = 80;
export const TEXT_MAX = 200;
export const TEXT_STEP = 10;

/** As it is until somebody changes something. `first` '' is the last tab used. */
export const DEVICE_DEFAULT = Object.freeze({ order: [], hidden: [], first: '', text: 100, mention: true, sound: false });

const ids = (list) => [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x))].slice(0, 20);

/** Whatever was stored, made into choices that can be used. */
export function cleanDevice(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const text = Math.round(Number(d.text) / TEXT_STEP) * TEXT_STEP;
  return {
    order: ids(d.order),
    hidden: ids(d.hidden),
    first: typeof d.first === 'string' ? d.first : '',
    text: Number.isFinite(text) && text > 0 ? Math.min(TEXT_MAX, Math.max(TEXT_MIN, text)) : 100,
    mention: d.mention !== false,
    sound: d.sound === true,
  };
}

/** Every tab in the chosen order. One nobody has placed yet (a new one, or Songs coming and going) keeps the place it has among its neighbours. */
export function orderTabs(tabs, order) {
  const out = tabs.filter((x) => order.includes(x.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  tabs.forEach((tab, i) => {
    if (order.includes(tab.id)) return;
    const before = tabs.slice(0, i).reverse().find((x) => out.includes(x));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, tab);
  });
  return out;
}

/** The tabs to show. Never none: with all of them hidden, all of them show. */
export function shownTabs(tabs, device) {
  const placed = orderTabs(tabs, device.order);
  const left = placed.filter((x) => !device.hidden.includes(x.id));
  return left.length ? left : placed;
}

/** The order after moving one a place earlier (-1) or later (1). */
export function moveTab(tabs, order, id, by) {
  const now = orderTabs(tabs, order).map((x) => x.id);
  const at = now.indexOf(id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= now.length) return now;
  [now[at], now[to]] = [now[to], now[at]];
  return now;
}

/** The chat's settings with this device's text size. */
export function sizedChat(settings, text) {
  if (!text || text === 100) return settings;
  const by = (n) => (Number.isFinite(Number(n)) && n ? Math.round(Number(n) * text / 100) : n);
  return { ...settings, fontSize: by(settings.fontSize), usernameFontSize: by(settings.usernameFontSize), emoteSize: by(settings.emoteSize) };
}
