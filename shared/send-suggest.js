/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What the chat box suggests while somebody types (web/components/SendBox.tsx):
 * after an @, the people who talked lately; after a ! that starts the message,
 * the streamer's own commands. Nothing here sends or changes anything: it only
 * reads what the page already has.
 */

/** How many people are offered at once. Commands are all offered: the list scrolls. */
export const NAMES_SHOWN = 8;

/** A word as it is compared: no capitals and no accents, so "jose" finds "José". */
export const fold = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** A name without the @ YouTube puts on its handles, so a mention never gets two. */
export const bareName = (name) => String(name || '').trim().replace(/^@+/, '');

/**
 * The word being typed at the cursor, when it is one to suggest for.
 *
 * An @ counts at the start or after a space, so an address like a@b is left
 * alone. A ! counts only as the message's first word, which is the only place
 * a command runs from (server/engine/commands.js match).
 */
export function wordAt(text, caret) {
  const value = String(text || '');
  const at = Math.max(0, Math.min(Number.isFinite(caret) ? caret : value.length, value.length));
  const before = value.slice(0, at);
  const from = before.search(/\S*$/);
  const typed = before.slice(from);
  const rest = value.slice(at).match(/^\S*/)[0].length;
  if (typed.startsWith('@')) return { kind: 'name', query: typed.slice(1), from, to: at + rest };
  if (typed.startsWith('!') && !value.slice(0, from).trim()) return { kind: 'command', query: typed, from, to: at + rest };
  return null;
}

/** The people who talked lately, newest first, each once. The channel's own accounts are left out, except the streamer for a moderator. */
export function recentNames(lines, query, { isMod = false } = {}) {
  const q = fold(query);
  const seen = new Set();
  const starts = [];
  const has = [];
  for (const line of lines || []) {
    const name = bareName(line?.user);
    if (!name || line.isBot || (line.isBroadcaster && !isMod)) continue;
    const key = `${line.platform}:${line.userId || fold(name)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const f = fold(name);
    const item = { key, insert: `@${name}`, label: name, platform: line.platform };
    if (f.startsWith(q)) starts.push(item);
    else if (f.includes(q)) has.push(item);
  }
  return [...starts, ...has].slice(0, NAMES_SHOWN);
}

/**
 * The streamer's commands that would answer: on, with an action that is on.
 * A moderator is not offered one that is kept from moderators. Each is there
 * once, under the first of its words that matches what is typed.
 */
export function ownCommands(commands, actions, query, { isMod = false } = {}) {
  const q = fold(query);
  const linked = new Set((actions || [])
    .filter((a) => a?.enabled && a.trigger?.type === 'command_trigger')
    .map((a) => a.trigger.config?.commandId));
  const out = [];
  for (const c of commands || []) {
    if (!c?.enabled || !linked.has(c.id)) continue;
    if (isMod && !(c.permissions?.anyone || c.permissions?.moderators)) continue;
    const word = (c.triggers || []).map((w) => String(w).trim()).find((w) => w.startsWith('!') && fold(w).startsWith(q));
    if (!word) continue;
    out.push({ key: c.id, insert: word, label: word, note: c.name && fold(c.name) !== fold(word) && fold(c.name) !== fold(word.slice(1)) ? c.name : '' });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * What to offer for the box as it is now, or null for nothing: { kind, from,
 * to, items }. A word already typed whole is not offered again, so the list is
 * gone by the time there is nothing left to finish.
 */
export function suggest({ text, caret, lines, commands, actions, isMod = false }) {
  const word = wordAt(text, caret);
  if (!word) return null;
  const items = (word.kind === 'name'
    ? recentNames(lines, word.query, { isMod })
    : ownCommands(commands, actions, word.query, { isMod }))
    // Capitals make no difference to a mention or a command; an accent does, so "@jose" is still offered "@José".
    .filter((i) => i.insert.normalize('NFC').toLowerCase() !== String(text).slice(word.from, word.to).normalize('NFC').toLowerCase());
  return items.length ? { kind: word.kind, from: word.from, to: word.to, items } : null;
}

/** The message with a suggestion put in place of the word being typed, and where the cursor goes: after it and a space. */
export function take(text, found, item) {
  const after = String(text).slice(found.to);
  const head = `${String(text).slice(0, found.from)}${item.insert} `;
  return { text: head + after.replace(/^ /, ''), caret: head.length };
}
