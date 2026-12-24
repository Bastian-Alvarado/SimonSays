/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Slash commands in Discord: /perfil, /puntos and /tienda, answered so that
 * only whoever asked sees it, in any channel, without a line in the chat.
 * They say what the chat commands and the shop's buttons already say
 * (profile-card.js, points.js); what is here is Discord knowing of them.
 *
 * Off until the streamer switches them on, as everybody in the server sees
 * them in the list the moment they are there. They belong to the one server
 * chosen, are kept as they should be (the points' name is in one of them),
 * and are taken away when switched off. Each is added on its own rather than
 * the whole list replaced, so commands the same bot has from somewhere else
 * stay.
 */

import { collection } from '../core/store.js';
import { bus, EVENTS } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import * as discord from '../platforms/discord.js';
import * as points from './points.js';
import * as profile from './profile-card.js';

const log = createLogger('slash-commands');

export const DEFAULT_SLASH = { enabled: false };
/** Changing the points' name letter by letter is one change. */
const SYNC_SOON_MS = 5_000;
/** Discord's language codes for these words; Spanish is what it shows for every other. */
const ENGLISH = ['en-US', 'en-GB'];

let store = null;
let syncing = null;
let again = false;
let soon = null;
let problem = '';

export const getSlash = () => ({ enabled: store?.get().settings?.enabled === true });
const view = () => ({ ...getSlash(), problem });
function publish() {
  bus.emit(EVENTS.CONFIG, { key: 'slashCommands', value: view() });
}

const inEnglish = (words) => Object.fromEntries(ENGLISH.map((code) => [code, words]));

/** The commands as Discord takes them: a name and a line, in both languages. */
export function commandList(cfg = points.getPoints()) {
  // In a line of plain words a server emoji would be its code.
  const unit = cfg.name.slice(0, 40);
  const one = (name, english, description, descriptionEn) => ({
    type: 1, name, name_localizations: inEnglish(english), description: description.slice(0, 100), description_localizations: inEnglish(descriptionEn.slice(0, 100)),
  });
  return [
    one('perfil', 'profile', 'Tu perfil: nivel, puntos y directos. Solo lo ves tú.', 'Your profile: level, points and streams. Only you see it.'),
    one('puntos', 'points', `Cuántos ${unit} tienes. Solo lo ves tú.`, `How many ${unit} you have. Only you see it.`),
    one('tienda', 'shop', `En qué gastar tus ${unit}. Solo lo ves tú.`, `What to spend your ${unit} on. Only you see it.`),
  ];
}

/** Take away the ones put in a server: gone there already is as good. */
async function takeAway(had) {
  for (const id of had.ids || []) {
    await discord.request('DELETE', `/applications/${had.app}/guilds/${had.guild}/commands/${id}`)
      .catch((err) => { if (err.status !== 404 && err.status !== 403) throw err; });
  }
}

/** Make Discord have what it should: these commands in the server chosen, or none. */
async function bringUpToDate() {
  const had = store.get().registered || {};
  const app = discord.applicationId();
  const guild = discord.getSettings().guildId;
  const wanted = getSlash().enabled && app && guild;
  const list = commandList();
  const now = JSON.stringify(list);
  if (wanted ? had.app === app && had.guild === guild && had.list === now : !had.ids?.length) { problem = ''; return; }

  // Another server, another bot, or switched off. Another bot's cannot be taken away by this one.
  const moved = had.ids?.length && (!wanted || had.app !== app || had.guild !== guild);
  if (moved && (!app || had.app === app)) await takeAway(had);
  if (moved) store.update((v) => ({ ...v, registered: {} }));
  if (!wanted) { problem = ''; return; }

  const ids = [];
  // The ones there from before, still there if this stops half-way: they have to be known to be taken away.
  const before = had.app === app && had.guild === guild ? had.ids || [] : [];
  for (const command of list) {
    const made = await discord.request('POST', `/applications/${app}/guilds/${guild}/commands`, { body: command });
    if (made?.id) ids.push(String(made.id));
    // Written down as they are made: one refused half-way leaves nothing behind that nobody knows of.
    store.update((v) => ({ ...v, registered: { app, guild, ids: [...new Set([...ids, ...before])], list: '' } }));
  }
  store.update((v) => ({ ...v, registered: { app, guild, ids, list: now } }));
  problem = '';
  log.info(`slash commands ready: ${list.map((c) => `/${c.name}`).join(' ')}`);
}

/** One at a time; asked for meanwhile, once more after it. */
export function sync() {
  if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    do {
      again = false;
      try {
        await bringUpToDate();
      } catch (err) {
        problem = err.status === 403 || err.status === 404 ? 'not_allowed' : 'failed';
        log.warn(`slash commands: ${err.message}`);
      }
    } while (again);
  })().finally(() => { syncing = null; publish(); });
  return syncing;
}
function syncSoon() {
  if (!getSlash().enabled) return;
  clearTimeout(soon);
  soon = setTimeout(sync, SYNC_SOON_MS);
  soon.unref?.();
}

/** Somebody used one. */
async function onInteraction(i) {
  if (i?.type !== 2) return;
  switch (i.data?.name) {
    case 'perfil': await profile.answerPrivately(i); break;
    case 'puntos': await points.answerBalance(i); break;
    case 'tienda': await points.answerShop(i); break;
    default: // Somebody else's command, on the same bot.
  }
}

/** From the Points screen: { op: 'settings', settings }, or 'retry'. Says how it went. */
export async function control(payload = {}) {
  if (payload.op === 'settings') {
    store.update((v) => ({ ...v, settings: { enabled: payload.settings?.enabled === true } }));
    publish();
  }
  // Asked for by hand: sent again whatever is thought to be there, in case it was taken away in Discord.
  if (payload.op === 'retry') store.update((v) => ({ ...v, registered: { ...(v.registered || {}), list: '' } }));
  await sync();
  return view();
}

export const snapshot = () => ({ slashCommands: view() });

export function initSlashCommands() {
  store = collection('discord_slash', { settings: DEFAULT_SLASH, registered: {} });
  bus.on('discord:interaction', (i) => { onInteraction(i).catch((err) => log.warn(`slash command: ${err.message}`)); });
  // The bot is there, or another server was chosen: whatever changed meanwhile is caught up with.
  bus.on('discord:ready', sync);
  bus.on('discord:resumed', sync);
  bus.on('discord:server', sync);
  bus.on(EVENTS.CONFIG, (c) => { if (c?.key === 'pointsSettings') syncSoon(); });
}

export const _test = { onInteraction };
