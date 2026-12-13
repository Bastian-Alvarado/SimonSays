/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Small copies of viewers' profile pictures, kept here instead of borrowed.
 *
 * TikTok hands out a profile picture as a signed link to its own servers that
 * stops working after a while. Chat and events keep the link they came with,
 * so a day later the Events dock was a column of broken pictures, and every
 * page that drew one asked TikTok for it again. So the first time a viewer is
 * seen, a 64 × 64 WebP of their picture (a couple of KB) is saved under
 * assets/faces/, and from then on it is that copy every page is given.
 *
 * A picture is fetched again at most once a day: a viewer seen after midnight
 * has passed since their copy was last checked has it refreshed from the link
 * they just came with, which is how a changed picture arrives. A copy whose
 * viewer has not been seen for a week is deleted.
 *
 * The copies are this install's own: never in a backup, never in the uploads
 * list (they sit in a folder of their own), and rebuilt by themselves when lost.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Resvg } from '@resvg/resvg-js';
import { createLogger } from '../core/logger.js';
import { collection } from '../core/store.js';
import { config } from '../config.js';
import { drawableDataUrl, kindOfBytes } from './picture-still.js';

const log = createLogger('faces');

/** The folder under assets, and the address it is served at. */
export const FACES_DIR = 'faces';
/** Big enough for every place a face is drawn in the dock, small enough to keep thousands. */
export const FACE_PX = 64;
/** Unseen for this long, a copy goes. */
export const FORGET_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** More viewers than this, and the ones seen longest ago go first. */
export const MAX_FACES = 5000;
/** A picture bigger than this is not a profile picture. */
const MAX_DOWNLOAD = 1024 * 1024;
const DOWNLOAD_MS = 8000;
/** At most this many downloads at once: a raid of new viewers must not stall the phone. */
const AT_ONCE = 2;

let store = null;
const running = new Set();
const waiting = [];
/** Viewers whose picture could not be fetched, and when: tried again only after midnight. */
const failed = new Map();

const keyOf = (platform, id) => `${platform}:${String(id)}`;
const fileFor = (key) => `${key.split(':')[0]}-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 16)}.webp`;
const pathOf = (file) => path.join(config.assetsDir, FACES_DIR, file);
const urlOf = (entry) => `/media/${FACES_DIR}/${entry.file}?v=${entry.checkedAt}`;

/** The last local midnight at or before `now`. */
export function lastMidnight(now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Whether a copy checked at `checkedAt` is due to be checked again: midnight has passed since. */
export const dueAgain = (checkedAt, now = Date.now()) => !checkedAt || checkedAt < lastMidnight(now);

const entries = () => (store ? store.get().faces : {});

let webp = null;
async function webpModule() {
  webp ||= await (await import('wasm-webp/dist/esm/webp-wasm.js')).default();
  return webp;
}

/**
 * A picture's bytes as a FACE_PX square WebP, cropped to fill like the dock's
 * round and square frames do. Null for anything that is not a picture.
 */
export async function shrinkFace(bytes) {
  const kind = kindOfBytes(bytes);
  if (!['png', 'jpg', 'gif', 'webp'].includes(kind)) return null;
  const href = await drawableDataUrl(bytes);
  if (!href) return null;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${FACE_PX}" height="${FACE_PX}"><image href="${href}" width="${FACE_PX}" height="${FACE_PX}" preserveAspectRatio="xMidYMid slice"/></svg>`;
  const drawn = new Resvg(svg, { fitTo: { mode: 'original' } }).render();
  const px = new Uint8Array(drawn.pixels);
  // resvg hands colour multiplied by alpha; the encoder wants it as it is.
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a > 0 && a < 255) for (let c = 0; c < 3; c += 1) px[i + c] = Math.min(255, Math.round((px[i + c] * 255) / a));
  }
  const out = (await webpModule()).encode(px, FACE_PX, FACE_PX, true, { lossless: 0, quality: 75 });
  return out?.length ? Buffer.from(out) : null;
}

/** Download a picture, refusing anything slow, huge, not https, or that sends us on to another address. */
async function download(url) {
  if (!/^https:\/\//i.test(url || '')) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_MS), redirect: 'error' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get('content-length') || 0) > MAX_DOWNLOAD) throw new Error('too big');
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_DOWNLOAD) throw new Error('too big');
  return bytes;
}

/** Fetch, shrink and keep one viewer's picture. Never throws: a face is a nicety. */
async function keep(key, url) {
  try {
    const bytes = await download(url);
    const face = bytes && await shrinkFace(bytes);
    if (!face) throw new Error('not a picture');
    const prev = entries()[key];
    const file = prev?.file || fileFor(key);
    fs.mkdirSync(path.join(config.assetsDir, FACES_DIR), { recursive: true });
    fs.writeFileSync(pathOf(file), face);
    const now = Date.now();
    store.update((v) => ({ faces: { ...v.faces, [key]: { file, checkedAt: now, seenAt: Math.max(now, v.faces[key]?.seenAt || 0) } } }));
    failed.delete(key);
    trim();
  } catch (err) {
    log.debug(`could not keep the picture for ${key}: ${err.message}`);
    // Checked all the same, so a link that is gone is not asked for again until tomorrow.
    failed.set(key, Date.now());
    if (failed.size > MAX_FACES) failed.delete(failed.keys().next().value);
    if (entries()[key]) store.update((v) => ({ faces: { ...v.faces, [key]: { ...v.faces[key], checkedAt: Date.now() } } }));
  }
}

function next() {
  while (running.size < AT_ONCE && waiting.length) {
    const { key, url } = waiting.shift();
    running.add(key);
    keep(key, url).finally(() => { running.delete(key); next(); });
  }
}

const MAX_WAITING = 300;

function ask(key, url) {
  // In a rush of people the rest wait for their next message, with their own link meanwhile.
  if (waiting.length >= MAX_WAITING || running.has(key) || waiting.some((w) => w.key === key)) return;
  waiting.push({ key, url });
  next();
}

/**
 * The picture to show for a viewer: the kept copy when there is one, else the
 * link they came with. Asking is also what keeps a copy: one missing is
 * fetched, one not checked since midnight is checked again, and the viewer is
 * marked as seen so the copy stays another week.
 */
export function faceFor(platform, id, url) {
  if (!store || !id) return url;
  const key = keyOf(platform, id);
  const entry = entries()[key];
  const here = entry && fs.existsSync(pathOf(entry.file));
  if (entry) entry.seenAt = Date.now();
  const due = here ? dueAgain(entry.checkedAt) : dueAgain(failed.get(key));
  if (url && due) ask(key, url);
  return here ? urlOf(entry) : url;
}

/** The kept copy's address for a viewer, or null. For chat and events saved before the copy was. */
export function keptFace(platform, id) {
  if (!store || !id) return null;
  const entry = entries()[keyOf(platform, id)];
  return entry && fs.existsSync(pathOf(entry.file)) ? urlOf(entry) : null;
}

/** A saved chat message or event with its picture swapped for the kept copy, when there is one. */
export function withKeptFace(item) {
  if (!item || item.platform !== 'tiktok') return item;
  const id = item.userId || item.data?.userId;
  const kept = keptFace('tiktok', id);
  return kept && kept !== item.avatar ? { ...item, avatar: kept } : item;
}

/** Forget whoever has not been seen for a week, and the oldest past MAX_FACES. */
export function trim(now = Date.now()) {
  if (!store) return;
  const all = Object.entries(entries());
  const keep = all
    .filter(([, e]) => now - (e.seenAt || e.checkedAt || 0) < FORGET_AFTER_MS)
    .sort(([, a], [, b]) => (b.seenAt || 0) - (a.seenAt || 0))
    .slice(0, MAX_FACES);
  if (keep.length === all.length) return;
  const kept = new Set(keep.map(([k]) => k));
  for (const [k, e] of all) if (!kept.has(k)) fs.rm(pathOf(e.file), { force: true }, () => {});
  store.set({ faces: Object.fromEntries(keep) });
  log.debug(`forgot ${all.length - keep.length} picture(s)`);
}

export function initAvatarCache() {
  store = collection('avatar_cache', { faces: {} });
  if (!store.get()?.faces) store.set({ faces: {} });
  trim();
  // A copy nothing points at any more (its entry lost with the data, say) goes too.
  const known = new Set(Object.values(entries()).map((e) => e.file));
  let names = [];
  try { names = fs.readdirSync(path.join(config.assetsDir, FACES_DIR)); } catch { /* none yet */ }
  for (const name of names) if (!known.has(name)) fs.rm(pathOf(name), { force: true }, () => {});
  // Seen times change in memory with every message; they reach the disk with the next change, or here.
  setInterval(() => { store.update((v) => ({ ...v })); trim(); }, 6 * 60 * 60 * 1000).unref();
}

export const _test = { keyOf, fileFor, pathOf, urlOf, waiting, running, failed };
