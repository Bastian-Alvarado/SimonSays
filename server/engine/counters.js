/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Numbers the stream keeps count of by hand: how many times you have died,
 * and any others the streamer makes (jumpscares, coffees, "um"s).
 *
 * Nothing measures a death: no game tells the stream it happened. So it is a
 * number somebody changes — a mod's "!muerte", a button on the deck, the
 * Counters screen — held here so that every overlay showing it, and every chat
 * reply quoting it, agrees. Kept between streams: a horror playthrough runs
 * over several nights, and its count is the playthrough's, not the night's.
 * One that is the night's says so (perStream) and goes back to none by itself.
 *
 * Two collections: `counters`, the numbers by id, and `counter_list`, what
 * each is called. The id is made from the first name and never changes, so
 * {counter.jumpscares}, the layers and the buttons go on working through a
 * rename. Deaths was here before the others and is always there.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';

const log = createLogger('counters');

/** The one there always is. No name of its own until it is given one: the screens say it in their language. */
const DEATHS = 'deaths';
const FIRST = { id: DEATHS, name: '', emoji: '💀', perStream: false };
export const MAX_COUNTERS = 20;
/** Past this it is a typo, not a playthrough. */
const MAX = 999999;
export const COUNTER_OPS = ['auto', 'add', 'subtract', 'set', 'reset'];

let state = null;
let list = null;

export function initCounters() {
  state = collection('counters', { [DEATHS]: 0 });
  list = collection('counter_list', { items: [FIRST] });
  // A stream that begins (not one that carries on after a drop) starts the night's own counts from none.
  bus.on('stream:started', () => {
    for (const c of getList()) if (c.perStream) changeCounter(c.id, 'reset');
  });
}

const words = (v, max) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();

/** What each count is called: `{ id, name, emoji, perStream }`, in the order they were made. */
export function getList() {
  const items = (list?.get()?.items || []).filter((c) => c && /^[a-z0-9][a-z0-9-]*$/.test(c.id || ''));
  return items.some((c) => c.id === DEATHS) ? items : [FIRST, ...items];
}

/** Every count, each a whole number. */
export function getCounters() {
  const stored = state?.get() || {};
  return Object.fromEntries(getList().map(({ id }) => [id, clean(Object.hasOwn(stored, id) ? stored[id] : 0)]));
}

/** "Café con leche" as cafe-con-leche, or counter-2 for a name with no letter an id can hold; never one already taken. */
function newId(name) {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
  const taken = new Set(getList().map((c) => c.id));
  if (base && !taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base || 'counter'}-${n}`)) n += 1;
  return `${base || 'counter'}-${n}`;
}

function saveList(items) {
  list.set({ items });
  list.flush();
  bus.emit(EVENTS.CONFIG, { key: 'counterList', value: items });
}

/** Make a count, change what one is called, or take one away with its number. */
export function editCounters(op, { id, name, emoji, perStream } = {}) {
  const items = getList();
  if (op === 'create') {
    const called = words(name, 40);
    if (!called) throw refusal('counter_no_name', 'a counter needs a name');
    if (items.length >= MAX_COUNTERS) throw refusal('counter_limit', `there can be no more than ${MAX_COUNTERS} counters`, { max: MAX_COUNTERS });
    const made = { id: newId(called), name: called, emoji: words(emoji, 80), perStream: perStream === true };
    saveList([...items, made]);
    bus.emit(EVENTS.CONFIG, { key: 'counters', value: getCounters() });
    log.info(`made ${made.id}`);
    return made;
  }
  const held = items.find((c) => c.id === id);
  if (!held) throw refusal('no_counter', `no count called ${id}`);
  if (op === 'remove') {
    if (id === DEATHS) throw refusal('counter_keep', 'the deaths counter cannot be deleted');
    // Its number goes too, so one made later under the same name does not begin with it.
    const { [id]: _, ...rest } = state.get() || {};
    state.set(rest);
    state.flush();
    saveList(items.filter((c) => c.id !== id));
    bus.emit(EVENTS.CONFIG, { key: 'counters', value: getCounters() });
    log.info(`deleted ${id}`);
    return held;
  }
  const next = {
    ...held,
    ...(name === undefined ? {} : { name: words(name, 40) }),
    ...(emoji === undefined ? {} : { emoji: words(emoji, 80) }),
    ...(perStream === undefined ? {} : { perStream: perStream === true }),
  };
  // Deaths may go back to being called what the screens call it; the others have only the name they are given.
  if (!next.name && id !== DEATHS) throw refusal('counter_no_name', 'a counter needs a name');
  saveList(items.map((c) => (c.id === id ? next : c)));
  return next;
}

const clean = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(MAX, Math.max(0, n)) : 0;
};

/**
 * A number out of what was typed: "3", "+2", "-1", "x3". Nothing, or
 * nothing numeric, is null.
 */
const readNumber = (v) => {
  const m = String(v ?? '').replace(/[,\s]/g, '').match(/^([+-]?)(\d+)/);
  return m ? { sign: m[1], n: Number(m[2]) } : null;
};

/**
 * Change one count, and say what it is now.
 *
 * `auto` reads what was typed, the way the goal step does: nothing at all is
 * one more — "!muerte" on its own is the whole point — "+2" adds two, "-1"
 * takes one back, and a bare "5" sets it to five. The others do what they
 * say, with nothing typed meaning one.
 */
export function changeCounter(name, op = 'auto', amount = '') {
  const now = getCounters();
  if (!Object.hasOwn(now, name)) return null;
  const before = now[name];
  const typed = readNumber(amount);
  const by = typed ? typed.n : 1;
  let next = before;
  switch (COUNTER_OPS.includes(op) ? op : 'auto') {
    case 'add': next = before + by; break;
    case 'subtract': next = before - by; break;
    case 'set': next = typed ? typed.n : before; break;
    case 'reset': next = 0; break;
    default:
      next = !typed ? before + 1 : typed.sign === '+' ? before + typed.n : typed.sign === '-' ? before - typed.n : typed.n;
  }
  const value = clean(next);
  if (value !== before) {
    const saved = { ...now, [name]: value };
    state.set(saved);
    state.flush();
    bus.emit(EVENTS.CONFIG, { key: 'counters', value: saved });
    log.info(`${name}: ${before} → ${value}`);
  }
  return { name, value, before };
}
