/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Copies kept somewhere else, for the day this device is lost or breaks.
 * The automatic backups (auto-backups.js) are beside the data, and go with
 * it; these are one file with the data and every upload in it, sent where
 * the streamer says:
 *
 *   folder    another drive, or one a sync program watches, that this
 *             computer can write to
 *   drive     their own Google Drive (platforms/google-drive.js)
 *   computer  a folder of any computer that has the dashboard open, which
 *             fetches it and saves it itself (web/keepCopy.ts)
 *
 * and one brought back from any of them, or from the file itself, joins the
 * list of backups to be put back like the others.
 *
 * Sign-ins are never in one: the file leaves the house. Neither is what is
 * only this install's own, or what is kept nowhere else on purpose (chat,
 * what moderators did, TikTok's profile pictures). Bringing one back keeps
 * the sign-ins this device has.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { config } from '../config.js';
import { collection, flushAll } from '../core/store.js';
import { readTarGz, writeTarGz } from '../core/tar.js';
import { twitchLive } from '../core/twitch-live.js';
import { bus, EVENTS } from '../core/bus.js';
import { refusal } from '../core/refusal.js';
import { createLogger } from '../core/logger.js';
import { VERSION } from '../../shared/version.js';
import { ASSET_KINDS } from '../../shared/asset-kinds.js';
import * as drive from '../platforms/google-drive.js';
import { MANIFEST } from './backup.js';
import { backupsDir, beforeRestore } from './auto-backups.js';
import { DRAWN_PREFIX } from './banner-text.js';

const log = createLogger('away-backup');
const DAY_MS = 86_400_000;
const TICK_MS = 10 * 60_000;
/** After one that did not work, and after a start. */
const RETRY_MS = 60 * 60_000;
/** A file made this lately is handed out again rather than made again. */
const FRESH_MS = 10 * 60_000;
export const KEEP_CHOICES = [3, 5, 10, 20];
const ABOUT = 'simonsays-copy.json';
const KIND = 'simonsays-copy';

/** Whole files never in a copy: sign-ins and keys first. Every one of them stays as it is here when a copy is put back. */
export const LEFT_OUT = new Set([
  'spotify_tokens', 'youtube_tokens', 'drive_tokens', 'tips_keys', 'auth_secrets', 'auth_sessions', 'auth_tokens', 'auth_settings', 'community_sessions',
  // This install's own.
  'away_backup', 'community_settings', 'first_run', 'updates', 'surfaces_seen', 'youtube_usage', 'panic', 'later_steps', 'repeat_fired',
  // Kept nowhere else on purpose, or made again by themselves.
  'mod_activity', 'recent_chat', 'viewer_events', 'event_history', 'avatar_cache', 'discord_cache', 'banner_text',
]);
/** Keys inside files that do go: taken out of them. The same ones the configuration backup leaves out. */
const SECRETS = new Map([...MANIFEST.filter((e) => e.strip).map((e) => [e.name, e.strip]), ['moderation', ['log']]]);

const EXTS = new Set(Object.values(ASSET_KINDS).flatMap((k) => [...k.exts]));
const isUpload = (name) => /^[\w-][\w.-]*$/.test(name) && EXTS.has(path.extname(name).toLowerCase()) && !name.startsWith(DRAWN_PREFIX);

const pad = (n) => String(n).padStart(2, '0');
/*
  Which install made it is in the name, and each clears only its own old ones:
  a new device, connected to the same place to get a copy back, would
  otherwise fill it with its own near-empty ones until the good ones were gone.
*/
const nameFor = (d) => `SimonSays-copy-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${get().install}.tar.gz`;
const COPY = /^SimonSays-copy-\d{4}-\d\d-\d\d-\d{4}-([0-9a-f]{6})\.tar\.gz$/;
/** A copy, by its name: nothing else in a folder is ever counted or removed. */
export const isCopy = (name) => COPY.test(name);
const isOurs = (name) => COPY.exec(name)?.[1] === get().install;

const DEFAULTS = { install: '', every: 1, keep: 5, folder: { on: false, path: '' }, drive: { on: false }, last: {}, computers: [] };
let db = null;
let obs = null;
let timer = null;
let making = null;
/** The Google sign-in under way: what it must come back with. */
let begun = {};
/** What is being done now, by place: 'making' | 'sending' and how much of it. */
const busy = {};

export function cleanAway(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    install: /^[0-9a-f]{6}$/.test(r.install) ? r.install : '',
    every: Number(r.every) === 7 ? 7 : 1,
    keep: KEEP_CHOICES.includes(Number(r.keep)) ? Number(r.keep) : DEFAULTS.keep,
    folder: { on: r.folder?.on === true && Boolean(r.folder?.path), path: String(r.folder?.path || '').trim().slice(0, 500) },
    drive: { on: r.drive?.on === true },
    last: r.last && typeof r.last === 'object' && !Array.isArray(r.last) ? r.last : {},
    computers: (Array.isArray(r.computers) ? r.computers : []).slice(0, 8),
  };
}
const get = () => cleanAway(db?.get());
const set = (patch) => { db.set({ ...get(), ...patch }); };

const isLive = () => {
  const s = obs?.getStatus?.() || {};
  return Boolean(s.streamStatus?.active || s.recordingStatus?.active || twitchLive().live);
};

// --------------------------------------------------------------- the file

/** A data file as it goes: its secrets out, or null when it does not go at all. */
function dataEntry(name) {
  if (!name.endsWith('.json')) return null;
  const collectionName = name.slice(0, -5);
  if (!/^[\w-]+$/.test(collectionName) || LEFT_OUT.has(collectionName)) return null;
  return async () => {
    const raw = await fs.promises.readFile(path.join(config.dataDir, name)).catch(() => null);
    const secrets = SECRETS.get(collectionName);
    if (!raw || !secrets) return raw;
    // Not readable: better missing than sent with a key in it.
    try {
      const value = JSON.parse(raw.toString('utf8'));
      for (const k of secrets) delete value[k];
      return Buffer.from(JSON.stringify(value, null, 2));
    } catch { return null; }
  };
}

function* contents(at) {
  yield { path: ABOUT, read: async () => Buffer.from(JSON.stringify({ kind: KIND, version: VERSION, at }, null, 2)) };
  for (const e of fs.readdirSync(config.dataDir, { withFileTypes: true })) {
    const read = e.isFile() ? dataEntry(e.name) : null;
    if (read) yield { path: `data/${e.name}`, read };
  }
  const uploads = fs.existsSync(config.assetsDir) ? fs.readdirSync(config.assetsDir, { withFileTypes: true }) : [];
  for (const e of uploads) {
    if (e.isFile() && isUpload(e.name)) yield { path: `assets/${e.name}`, read: () => fs.promises.readFile(path.join(config.assetsDir, e.name)).catch(() => null) };
  }
}

const copiesDir = () => path.join(backupsDir(), 'copies');

/** The newest copy as a file here, made now unless one was a moment ago: { file, name, bytes, at }. */
export function makeCopy({ fresh = FRESH_MS } = {}) {
  making ||= (async () => {
    const dir = copiesDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const now = new Date();
    for (const n of await fs.promises.readdir(dir)) {
      const { mtimeMs, size } = await fs.promises.stat(path.join(dir, n));
      if (isCopy(n) && now.getTime() - mtimeMs < fresh && mtimeMs <= now.getTime()) return { file: path.join(dir, n), name: n, bytes: size, at: mtimeMs };
    }
    flushAll();
    const name = nameFor(now);
    const file = path.join(dir, name);
    try {
      await writeTarGz(`${file}.partial`, contents(now.getTime()));
      await fs.promises.rename(`${file}.partial`, file);
    } catch (err) {
      await fs.promises.rm(`${file}.partial`, { force: true });
      throw refusal('backup_failed', `the backup could not be taken: ${err.message}`, { why: err.message });
    }
    // Only the newest is kept here: this one is on its way elsewhere. One still being read on Windows goes next time.
    for (const n of await fs.promises.readdir(dir)) if (n !== name) await fs.promises.rm(path.join(dir, n), { force: true }).catch(() => {});
    const { size } = await fs.promises.stat(file);
    log.info(`made ${name} (${(size / 1024 / 1024).toFixed(1)} MB)`);
    return { file, name, bytes: size, at: now.getTime() };
  })().finally(() => { making = null; });
  return making;
}

/** The names past the newest `keep`, this install's only: by name, which is by date. */
export const spare = (names, keep) => [...new Set(names)].filter(isOurs).sort().reverse().slice(keep);

// -------------------------------------------------------------- the places

async function checkFolder(dir) {
  if (!path.isAbsolute(dir)) throw refusal('away_folder_missing', 'write the whole path of a folder that exists');
  const stat = await fs.promises.stat(dir).catch(() => null);
  if (!stat?.isDirectory()) throw refusal('away_folder_missing', 'there is no folder there');
  const home = path.resolve(path.dirname(backupsDir()));
  const rel = path.relative(home, path.resolve(dir));
  if (!rel || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw refusal('away_folder_inside', 'that folder is inside SimonSays’ own, and would be lost with it');
}

const PLACES = {
  async folder(copy, s) {
    await checkFolder(s.folder.path);
    const to = path.join(s.folder.path, copy.name);
    try {
      await fs.promises.copyFile(copy.file, `${to}.partial`);
      await fs.promises.rename(`${to}.partial`, to);
    } catch (err) {
      await fs.promises.rm(`${to}.partial`, { force: true }).catch(() => {});
      throw refusal('away_folder_write', `it could not be written there: ${err.message}`, { why: err.message });
    }
    for (const n of spare(await fs.promises.readdir(s.folder.path), s.keep)) await fs.promises.rm(path.join(s.folder.path, n), { force: true }).catch(() => {});
  },
  async drive(copy, s, { auto }) {
    // The one made a moment ago, sent already: there once is enough.
    if ((await drive.list()).some((f) => f.name === copy.name && f.bytes === copy.bytes)) return;
    await drive.upload(copy.file, copy.name, { stop: () => auto && isLive(), onSent: (n, all) => { busy.drive = { doing: 'sending', part: n / all }; } });
    const there = await drive.list();
    const old = new Set(spare(there.map((f) => f.name), s.keep));
    for (const f of there) if (old.has(f.name)) await drive.remove(f.id).catch((err) => log.warn(`an old copy stayed in Google Drive: ${err.message}`));
  },
};
const isOn = (place, s = get()) => (place === 'drive' ? s.drive.on && drive.connected() : s.folder.on);

const note = (place, patch) => { set({ last: { ...get().last, [place]: { ...get().last[place], ...patch } } }); publish(); };

/** A copy to one place now. */
export async function send(place, { auto = false } = {}) {
  if (!PLACES[place]) throw refusal('backup_unknown_op', 'unknown place');
  if (!isOn(place)) throw refusal('away_not_on', 'that place is not set up');
  if (busy[place]) throw refusal('backup_busy', 'a backup is already being taken');
  busy[place] = { doing: 'making' };
  try {
    const copy = await makeCopy();
    busy[place] = { doing: 'sending', part: 0 };
    await PLACES[place](copy, get(), { auto });
    note(place, { ok: Date.now(), bytes: copy.bytes, name: copy.name, tried: Date.now(), code: '', why: '', found: false });
    log.info(`${copy.name} is in the ${place}`);
  } catch (err) {
    // A stream began: nothing went wrong, it goes later.
    if (err.code !== 'away_live') {
      note(place, { tried: Date.now(), code: String(err.code || 'backup_failed'), why: String(err.vars?.why || err.message).slice(0, 200) });
      log.warn(`no copy to the ${place}: ${err.message}`);
    }
    throw err;
  } finally { delete busy[place]; }
}

/** At night when it can, so it never competes with anybody; otherwise as soon as it is due. */
export function isDue(last = {}, every = 1, now = Date.now()) {
  if (now - (last.tried || 0) < RETRY_MS) return false;
  const hour = new Date(now).getHours();
  return now - (last.ok || 0) >= every * DAY_MS - (hour >= 3 && hour < 7 ? DAY_MS / 2 : 0);
}

export async function tick(now = Date.now()) {
  if (isLive()) return;
  for (const place of Object.keys(PLACES)) {
    const s = get();
    if (isOn(place, s) && !busy[place] && isDue(s.last[place], s.every, now)) await send(place, { auto: true }).catch(() => {});
  }
}

/** The place that wants looking at, for the home screen: one that needs the streamer at once, or has gone too long without. */
export function worry(s = get(), now = Date.now()) {
  for (const place of Object.keys(PLACES)) {
    if (place === 'drive' ? !s.drive.on : !s.folder.on) continue;
    const l = s.last[place] || {};
    if (l.code && (['drive_signin', 'drive_full', 'drive_api_off', 'drive_no_app'].includes(l.code) || now - (l.ok || l.since || 0) > (s.every + 2) * DAY_MS)) return { place, code: l.code };
  }
  return null;
}

// ----------------------------------------------------------- bringing back

/**
 * This device's own sign-ins into a copy about to be put back: they are in
 * none, and would be gone. Asked when it is put back, not when it was
 * brought: accounts may have been connected in between.
 */
function keepOwn(data) {
  flushAll();
  const at = (dir, name) => path.join(dir, `${name}.json`);
  for (const name of LEFT_OUT) if (fs.existsSync(at(config.dataDir, name))) fs.copyFileSync(at(config.dataDir, name), at(data, name));
  for (const [name, fields] of SECRETS) {
    const read = (dir) => { try { return JSON.parse(fs.readFileSync(at(dir, name), 'utf8')); } catch { return null; } };
    const here = read(config.dataDir);
    if (!here) continue;
    // Not in the copy at all: this device's, whole.
    const there = read(data) || here;
    for (const f of fields) if (here[f]) there[f] = here[f];
    fs.writeFileSync(at(data, name), JSON.stringify(there, null, 2));
  }
}

const BRINGING = 'bringing-';
let fetching = false;
/** One on its way from Google Drive, before there is anything to unpack. */
let coming = false;
/** A copy's bytes, unpacked into the list of backups: nothing here changes until it is put back from there. Its name. */
export async function bringBack(source) {
  if (fetching) throw refusal('backup_busy', 'a backup is already being read');
  fetching = true;
  const name = `away-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  // Under a name that is no backup's until all of it is there: half of one must never be put back.
  const dir = path.join(backupsDir(), `${BRINGING}${name}`);
  try {
    await fs.promises.mkdir(path.join(dir, 'data'), { recursive: true });
    await fs.promises.mkdir(path.join(dir, 'assets'), { recursive: true });
    const about = path.join(dir, 'about.json');
    try {
      flushAll();
      await readTarGz(source, (p) => {
        if (p === ABOUT) return about;
        const data = /^data\/([\w-]+)\.json$/.exec(p);
        if (data) return LEFT_OUT.has(data[1]) ? null : path.join(dir, 'data', `${data[1]}.json`);
        const upload = /^assets\/([^/]+)$/.exec(p);
        return upload && isUpload(upload[1]) ? path.join(dir, 'assets', upload[1]) : null;
      });
    } catch (err) { throw refusal('away_not_copy', `that is not a whole SimonSays copy: ${err.message}`); }
    let said = {};
    try { said = JSON.parse(await fs.promises.readFile(about, 'utf8')); } catch { /* refused below */ }
    const files = await fs.promises.readdir(path.join(dir, 'data'));
    if (said?.kind !== KIND || !files.includes('commands.json')) throw refusal('away_not_copy', 'that is not a SimonSays copy');
    await fs.promises.rm(about, { force: true });
    await fs.promises.writeFile(path.join(dir, 'backup.json'), JSON.stringify({ kind: 'away', at: Number(said.at) || Date.now(), version: String(said.version || '').slice(0, 20) }, null, 2));
    await fs.promises.rename(dir, path.join(backupsDir(), name));
    log.info(`a copy from ${new Date(Number(said.at) || 0).toISOString()} is ready to be put back: ${name}`);
    return name;
  } catch (err) {
    await fs.promises.rm(dir, { recursive: true, force: true });
    throw err;
  } finally { fetching = false; }
}

// ---------------------------------------------------------------- control

export function awayState() {
  const s = get();
  return { ...s, drive: { ...s.drive, connected: drive.connected(), app: drive.hasApp() }, busy: { ...busy }, fetching: fetching || coming, keepChoices: KEEP_CHOICES };
}

/** For every page: whether something wants looking at, and how many each computer keeps. Never where. */
export const snapshot = () => ({ awayBackup: { worry: worry(), keep: get().keep, every: get().every } });
const publish = () => bus.emit(EVENTS.CONFIG, { key: 'awayBackup', value: snapshot().awayBackup });

/** A slow one, begun: the screen asks how it goes (`state`). */
const begin = (place) => { send(place).catch(() => {}); };

export async function control(payload = {}) {
  const s = get();
  switch (payload.op) {
    case 'state': return awayState();
    case 'set': {
      const next = cleanAway({ ...s, ...(payload.every !== undefined ? { every: payload.every } : {}), ...(payload.keep !== undefined ? { keep: payload.keep } : {}) });
      set(next); publish();
      return awayState();
    }
    // A folder turned on is tried at once, so a wrong one is known now and not the day it is needed.
    case 'folder': {
      const dir = String(payload.path || '').trim().replace(/^(['"])(.*)\1$/, '$2');
      if (payload.on) await checkFolder(dir);
      set({ folder: { on: Boolean(payload.on), path: dir }, last: { ...s.last, folder: { since: Date.now() } } });
      publish();
      if (payload.on) begin('folder');
      return awayState();
    }
    // Off to Google, and back with this: a link somebody made with a code of theirs would connect their Drive, and send it everything.
    case 'drive_begin': {
      const nonce = crypto.randomBytes(12).toString('hex');
      begun = { nonce, at: Date.now() };
      return { state: `drive.${nonce}` };
    }
    case 'drive_code': {
      const right = begun.nonce && payload.state === `drive.${begun.nonce}` && Date.now() - begun.at < 30 * 60_000;
      begun = {};
      if (!right) throw refusal('drive_not_begun', 'that sign-in was not started here: connect again from Settings');
      await drive.exchangeCode(payload.code, payload.redirectUri);
      set({ drive: { on: true }, last: { ...s.last, drive: { ok: s.last.drive?.ok || 0, since: Date.now() } } });
      publish();
      // Another device's are there: maybe this is a new one, come for them. They are shown first, and its own goes later by itself.
      const others = (await drive.list().catch(() => [])).some((f) => isCopy(f.name) && !isOurs(f.name));
      if (others) note('drive', { tried: Date.now(), found: true }); else begin('drive');
      return awayState();
    }
    case 'drive_out': {
      drive.logout();
      set({ drive: { on: false }, last: { ...s.last, drive: {} } });
      publish();
      return awayState();
    }
    case 'send': {
      if (!isOn(payload.place, s) || !PLACES[payload.place]) throw refusal('away_not_on', 'that place is not set up');
      if (busy[payload.place]) throw refusal('backup_busy', 'a backup is already being taken');
      begin(payload.place);
      return awayState();
    }
    case 'drive_list': return { copies: (await drive.list()).filter((f) => isCopy(f.name)).map((f) => ({ ...f, other: !isOurs(f.name) })) };
    case 'drive_get': {
      if (fetching || coming) throw refusal('backup_busy', 'a backup is already being read');
      coming = true;
      set({ last: { ...s.last, fetch: {} } });
      const id = String(payload.id || '');
      drive.download(id).then(bringBack).then(
        (name) => set({ last: { ...get().last, fetch: { got: name } } }),
        (err) => set({ last: { ...get().last, fetch: { code: String(err.code || 'drive_failed'), why: String(err.vars?.why || err.message).slice(0, 200) } } }),
      ).finally(() => { coming = false; });
      return awayState();
    }
    // A computer saved one in a folder of its own.
    case 'kept': {
      const id = String(payload.id || '').slice(0, 40);
      if (!id) throw refusal('backup_unknown_op', 'unknown request');
      const one = { id, name: String(payload.name || '').slice(0, 60), at: Date.now() };
      set({ computers: [one, ...s.computers.filter((c) => c.id !== id)].slice(0, 8) });
      return awayState();
    }
    case 'unkept': set({ computers: s.computers.filter((c) => c.id !== String(payload.id || '')) }); return awayState();
    default: throw refusal('backup_unknown_op', 'unknown request');
  }
}

export function initAwayBackup({ obsService } = {}) {
  obs = obsService || obs;
  drive.initDrive();
  db = collection('away_backup', DEFAULTS);
  db.set({ ...get(), install: get().install || crypto.randomBytes(3).toString('hex') });
  beforeRestore.away = keepOwn;
  // One the app was closed in the middle of bringing.
  for (const n of fs.existsSync(backupsDir()) ? fs.readdirSync(backupsDir()) : []) if (n.startsWith(`${BRINGING}away-`)) fs.rmSync(path.join(backupsDir(), n), { recursive: true, force: true });
  clearInterval(timer);
  timer = setInterval(() => { tick().catch((err) => log.warn(err.message)); }, TICK_MS);
  timer.unref?.();
}
export const stopAwayBackup = () => { clearInterval(timer); timer = null; };
