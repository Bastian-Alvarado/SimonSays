/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Layouts as a file, to give to somebody else: one layout or a whole
 * overlay profile's, and back again.
 *
 * What a layout is made of travels — its layers, where each sits, its
 * styling and custom CSS, its vertical side, its groups — and, unless asked
 * not to, the pictures and fonts uploaded to this app that it draws with
 * (version 2): the images it shows, the pictures its CSS paints with, the
 * uploaded fonts it names. Without them a layout arrives as boxes in the
 * right places and nothing else.
 *
 * What only makes sense on the setup it was made on is left out by default,
 * the way the layout templates leave it out (server/engine/layout-templates.js):
 * the OBS sources picked, the timers, the OBS scenes it is bound to and its
 * scene type, which avatar it draws (a named avatar, a pixel avatar, an
 * outfit) and which other omnibar it shows. Text stays as it was written.
 *
 * Read back, a file's layouts get ids of their own, so bringing one in never
 * replaces a layout that is there; the server then cleans them as it does
 * any saved layout (server/engine/layouts.js). Its files are added to the
 * uploads, never over one that is there: a picture whose name is taken by a
 * different file comes in under a name of its own, and the layouts are
 * pointed at it (renameMedia).
 */
import { fontFamilyName } from './chat-style.js';
import { assetKindOf } from './asset-kinds.js';

export const SHARE_KIND = 'simonsays-layouts';
export const SHARE_VERSION = 2;

const copy = (v) => JSON.parse(JSON.stringify(v));
const uploaded = (src) => typeof src === 'string' && !/^https?:\/\//i.test(src.trim());
const newId = () => Math.random().toString(36).slice(2, 11);

/**
 * A layout without what is only the sharer's. Also says how many uploaded
 * pictures it left behind, so the screen can say so: none when the pictures
 * go in the file with it (keepUploads).
 */
export function withoutMine(layout, { keepUploads = false } = {}) {
  const { scenes: _s, sceneType: _t, ...rest } = copy(layout);
  let pictures = 0;
  const layers = (rest.layers || []).map((layer) => {
    const c = { ...(layer.config || {}) };
    if (layer.type === 'avatar') { delete c.source; delete c.costume; c.character = ''; }
    if (layer.type === 'source') c.source = '';
    if (layer.type === 'countdown') c.timer = '';
    if (layer.type === 'omnibar') delete c.bar;
    if (!keepUploads && layer.type === 'images' && Array.isArray(c.sources)) {
      const kept = c.sources.filter((src) => !uploaded(src));
      pictures += c.sources.length - kept.length;
      c.sources = kept;
    }
    return { ...layer, config: c };
  });
  return { layout: { ...rest, layers }, pictures };
}

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Every upload the layouts point at by its address (/media/<name>): images, CSS backgrounds, videos. */
export function mediaNames(layouts) {
  const text = JSON.stringify(layouts || []);
  const names = new Set();
  for (const m of text.matchAll(/\/media\/([^"'\\)\s?#]+)/g)) {
    const name = decode(m[1]);
    if (name !== 'fonts.css' && !name.includes('/')) names.add(name);
  }
  return [...names];
}

/** Every font family the layouts name: in a font field, or in CSS (font-family, font). */
export function fontFamiliesUsed(layouts) {
  const families = new Set();
  const add = (list) => String(list || '').split(',').forEach((f) => {
    const name = f.trim().replace(/^["']|["']$/g, '').trim();
    if (name) families.add(name.toLowerCase());
  });
  JSON.parse(JSON.stringify(layouts || []), (key, value) => {
    if (typeof value !== 'string') return value;
    if (/^font(Family|Name)?$/.test(key)) add(value);
    for (const m of value.matchAll(/font-family\s*:\s*([^;}]+)/gi)) add(m[1]);
    return value;
  });
  return families;
}

/**
 * Which of this app's uploads (the asset list, { name, kind }) the layouts
 * need: the pictures and videos they point at, and the uploaded fonts they
 * name. Only uploads that are here; a web address is not an upload.
 */
export function uploadsUsed(layouts, assets) {
  const have = new Map((assets || []).map((a) => [a.name, a]));
  const used = mediaNames(layouts).filter((n) => have.has(n) && have.get(n).kind !== 'font');
  const families = fontFamiliesUsed(layouts);
  for (const a of assets || []) {
    // By the family written inside the font (every file of it, each weight), or by the name its file gives it, as before.
    const named = [a.family, fontFamilyName(a.name)].filter(Boolean).map((n) => String(n).toLowerCase());
    if (a.kind === 'font' && named.some((n) => families.has(n)) && !used.includes(a.name)) used.push(a.name);
  }
  return used;
}

/**
 * The file: what it is, the app's version that made it, the layouts, each
 * without what is the sharer's unless asked, and the uploads they draw with
 * ({ name, data: base64 }), when given.
 */
export function shareFile(layouts, { leaveMine = true, app = '', files = null } = {}) {
  let pictures = 0;
  const keepUploads = Array.isArray(files);
  const out = (layouts || []).map((l) => {
    if (!leaveMine) return copy(l);
    const done = withoutMine(l, { keepUploads });
    pictures += done.pictures;
    return done.layout;
  });
  const file = { kind: SHARE_KIND, version: SHARE_VERSION, app: String(app || ''), layouts: out };
  if (keepUploads && files.length) file.files = files.map((f) => ({ name: String(f.name), data: String(f.data) }));
  return { file, pictures };
}

/** A name for the file: the layout's, or the profile's, made safe for a file system. */
export const shareFileName = (name) => `${String(name || 'layouts').replace(/[^\w\- ]+/g, '').trim().replace(/[\s-]+/g, '-').slice(0, 60) || 'layouts'}.simonsays-layouts.json`;

const notAFile = () => {
  const err = new Error('that file is not a SimonSays layouts file');
  err.code = 'layout_share_not_a_file';
  return err;
};

/** A name an upload can be saved under: a plain file name of a kind the app takes (as the server's safeAssetName). */
const fileName = (n) => typeof n === 'string' && n.length <= 120 && !/[\\/]/.test(n) && !n.includes('..') && !n.startsWith('.') && /^[\w.-]+$/.test(n) && Boolean(assetKindOf(n));

/**
 * A file's layouts, ready to add (ids of their own), and the uploads it
 * carries. Throws with a code the screen can say when the text is not a
 * layouts file. An upload with a name the app would not take is dropped.
 */
export function readShareBundle(text) {
  let json;
  try { json = JSON.parse(String(text || '')); } catch { json = null; }
  if (!json || json.kind !== SHARE_KIND || !Array.isArray(json.layouts) || !json.layouts.length) throw notAFile();
  const layouts = json.layouts
    .filter((l) => l && typeof l === 'object' && Array.isArray(l.layers))
    .map((l) => ({ ...copy(l), id: newId(), name: String(l.name || 'Overlay').slice(0, 60) }));
  const files = (Array.isArray(json.files) ? json.files : [])
    .filter((f) => f && fileName(f.name) && typeof f.data === 'string' && /^[A-Za-z0-9+/=\s]*$/.test(f.data))
    .map((f) => ({ name: f.name, data: f.data }));
  return { layouts, files };
}

/** A file's layouts only (as before files could carry uploads). */
export const readShareFile = (text) => readShareBundle(text).layouts;

/** How many bytes a base64 text holds. */
export const base64Bytes = (data) => {
  const s = String(data || '').replace(/\s+/g, '');
  return Math.floor((s.length * 3) / 4) - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0);
};

/**
 * What to do with a file's uploads, given this app's (the asset list):
 * one with the same name and size is taken to be the same file and is not
 * sent again; a picture whose name is taken by a different file gets a name
 * of its own (name-2.png, …); a font whose name is taken is left as it is,
 * since its name is the family the layouts ask for.
 * Gives { send: [{ name, as, data }], same: [names], kept: [names], renames: { from: to } }.
 */
export function planUploads(files, assets) {
  const taken = new Map((assets || []).map((a) => [a.name, a]));
  const send = []; const same = []; const kept = []; const renames = {};
  for (const f of files || []) {
    const there = taken.get(f.name);
    if (!there) { send.push({ name: f.name, as: f.name, data: f.data }); taken.set(f.name, { name: f.name }); continue; }
    if (there.size === base64Bytes(f.data)) { same.push(f.name); continue; }
    if (assetKindOf(f.name) === 'font') { kept.push(f.name); continue; }
    const m = /^(.*?)(\.[^.]+)$/.exec(f.name);
    let n = 2; let as = '';
    do { as = `${m[1].slice(0, 110)}-${n++}${m[2]}`; } while (taken.has(as));
    taken.set(as, { name: as });
    send.push({ name: f.name, as, data: f.data });
    renames[f.name] = as;
  }
  return { send, same, kept, renames };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The layouts pointed at uploads' new names (renames: { from: to }), wherever they name them. */
export function renameMedia(layouts, renames) {
  const pairs = Object.entries(renames || {});
  if (!pairs.length) return layouts;
  let text = JSON.stringify(layouts);
  for (const [from, to] of pairs) {
    for (const said of new Set([from, encodeURIComponent(from)])) {
      text = text.replace(new RegExp(`/media/${escapeRe(said)}(?=["'\\\\)\\s?#]|$)`, 'g'), `/media/${encodeURIComponent(to)}`);
    }
  }
  return JSON.parse(text);
}
