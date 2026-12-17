/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The words on a drawn picture — the welcome card, the profile card, the words
 * on a banner — made ready to draw: every letter of a name, whatever alphabet
 * or ornament it is written in, and no line wider than its place.
 *
 * The faces the app brings draw Latin letters and Cyrillic. Names are written
 * with far more: 𝓢𝓽𝔂𝓵𝓮𝓭 letters, ツ, ひらがな, ꧁ ornaments ꧂. Those were drawn as
 * boxes, or as nothing at all. The computer this runs on has fonts for most of
 * them (Android, Windows and most Linuxes carry hundreds), so a letter no face
 * of ours has is taken from one of those: its outline alone, packed with the
 * others a picture needs into one small font made on the spot. Nothing is
 * downloaded and no name leaves the computer. resvg reads the outline, as it
 * opens every kind of font there is; satori, which lays the words out, opens
 * neither collections (.ttc) nor CFF2, and that is what Android's Japanese is.
 *
 * What no font has is written plainly when it has a plain form (𝓢 as S), and
 * left out when it has none, rather than drawn as a box.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { createLogger } from '../core/logger.js';
import { glyphFinder, tablesOf } from './fonts.js';
import { smallFont } from './small-font.js';

const log = createLogger('card-text');

// ------------------------------------------------------------------ the computer's fonts

/** Where each system keeps its fonts. Those that are not there are skipped. */
function systemFontDirs() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'), path.join(process.env.LOCALAPPDATA || home, 'Microsoft', 'Windows', 'Fonts')];
  }
  if (process.platform === 'darwin') return ['/System/Library/Fonts', '/Library/Fonts', path.join(home, 'Library', 'Fonts')];
  return ['/system/fonts', '/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.fonts'), path.join(home, '.local', 'share', 'fonts'),
    ...(process.env.PREFIX ? [path.join(process.env.PREFIX, 'share', 'fonts')] : [])];
}

async function filesUnder(dir, depth = 4) {
  let entries = [];
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) out.push(...await filesUnder(full, depth - 1)); }
    else if (/\.(ttf|otf|ttc|otc)$/i.test(e.name)) out.push(full);
  }
  return out;
}

/** Plain upright faces first, the bold of them before the regular as names are drawn bold; slanted, thin and typewriter ones last. */
function rank(file) {
  const n = path.basename(file).toLowerCase();
  return (/italic|oblique|slant/.test(n) ? 16 : 0) + (/thin|light|condensed|hairline/.test(n) ? 8 : 0) + (/mono|consol|cour/.test(n) ? 4 : 0)
    + (/serif|times|georgia/.test(n) ? 2 : 0) + (/bold|bd\./.test(n) ? 0 : 1);
}

/** A font's letters and measures, reading only those parts of the file: the big ones are 30 MB. Null for one with no outlines to take. */
async function readSystemFont(file) {
  let fh;
  try {
    fh = await fs.promises.open(file, 'r');
    const read = async (at, length) => {
      const b = Buffer.alloc(length);
      const { bytesRead } = await fh.read(b, 0, length, at);
      if (bytesRead < length) throw new Error('short file');
      return b;
    };
    const start = await read(0, 16);
    // A collection: its first font, the one resvg finds a letter in too.
    const base = start.toString('latin1', 0, 4) === 'ttcf' ? start.readUInt32BE(12) : 0;
    const count = (await read(base, 12)).readUInt16BE(4);
    const list = await read(base + 12, count * 16);
    const at = {};
    for (let i = 0; i < count; i += 1) at[list.toString('latin1', i * 16, i * 16 + 4)] = [list.readUInt32BE(i * 16 + 8), list.readUInt32BE(i * 16 + 12)];
    if (!at.cmap || !at.head || !at.hhea || !at.hmtx || at.cmap[1] > 4e6) return null;
    if (!at.glyf && !at['CFF '] && !at.CFF2) return null;
    // Emoji come as pictures of their own.
    if (at.COLR || at.CBDT || at.sbix) return null;
    const glyph = glyphFinder(await read(...at.cmap));
    if (!glyph) return null;
    return {
      file, glyph, rank: rank(file),
      perEm: (await read(at.head[0], 20)).readUInt16BE(18) || 1000,
      widths: (await read(at.hhea[0], 36)).readUInt16BE(34),
      hmtx: at.hmtx[0],
    };
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => {});
  }
}

let dirs = null; // set by the tests; the system's own otherwise
let indexing = null;
/** Every font on the computer that could lend a letter, best first. Read the first time one is needed, and kept. */
function systemFonts() {
  indexing ??= (async () => {
    const out = [];
    for (const dir of dirs || systemFontDirs()) {
      for (const file of await filesUnder(dir)) {
        const f = await readSystemFont(file);
        if (f) out.push(f);
      }
    }
    out.sort((a, b) => a.rank - b.rank || (a.file < b.file ? -1 : 1));
    log.debug(`${out.length} fonts on this computer can lend letters to cards`);
    return out;
  })();
  return indexing;
}

const EM = 1000;
const MAX_KEPT = 4000;
const outlines = new Map(); // code → { d, width } or null for a letter nothing here can draw

const xml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/** The outline of one letter in one font, in thousandths of the size, or null when it draws nothing. */
async function outlineIn(font, code) {
  const id = font.glyph(code);
  if (!id) return null;
  const svg = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="4000"><text x="1000" y="2000" font-size="${EM}" font-family="lent">${xml(String.fromCodePoint(code))}</text></svg>`,
    { font: { loadSystemFonts: false, fontFiles: [font.file], defaultFontFamily: 'lent' } },
  ).toString();
  const d = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]).join(' ');
  if (!d) return null;
  const fh = await fs.promises.open(font.file, 'r');
  try {
    const b = Buffer.alloc(2);
    await fh.read(b, 0, 2, font.hmtx + Math.min(id, font.widths - 1) * 4);
    return { d, width: Math.round((b.readUInt16BE(0) * EM) / font.perEm) };
  } finally {
    await fh.close();
  }
}

/** The outline of a letter from the best font here that draws it. Null when none does. */
async function outlineOf(code) {
  if (outlines.has(code)) return outlines.get(code);
  let found = null;
  let tries = 0;
  for (const font of await systemFonts()) {
    if (!font.glyph(code)) continue;
    try { found = await outlineIn(font, code); } catch (err) { log.debug(`${path.basename(font.file)}: ${err.message}`); }
    if (found || (tries += 1) >= 4) break;
  }
  if (outlines.size >= MAX_KEPT) outlines.clear();
  outlines.set(code, found);
  return found;
}

/** A small font of just these letters: [[code, { d, width }]]. Their outlines were placed at 1000, 2000, and drawn downwards. */
const fontOf = (letters) => smallFont(letters, EM, (x, y) => [x - 1000, 2000 - y]);

// ------------------------------------------------------------------ what a text becomes

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const EMOJI = /^\p{RGI_Emoji}$/v;
const MARK = /\p{M}/u;
// Fillers that take up room and show nothing: names are padded with them.
const BLANKS = /[\u115f\u1160\u3164\uffa0\u2800\ufff0-\ufffd]/g;
const SMALL_CAPS = Object.fromEntries([...'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ'].map((c, i) => [c, 'ABCDEFGHIJKLMNOPQRSTUVWYZ'[i]]));

/** A letter's plain form: 𝓢 as S, ʟ as L, 🅒 as C. Itself when it has none. */
function plain(c) {
  if (SMALL_CAPS[c]) return SMALL_CAPS[c];
  const code = c.codePointAt(0);
  // Letters in black circles and squares have no plain form in Unicode's own tables.
  if (code >= 0x1f150 && code <= 0x1f169) return String.fromCharCode(65 + code - 0x1f150);
  if (code >= 0x1f170 && code <= 0x1f189) return String.fromCharCode(65 + code - 0x1f170);
  return c.normalize('NFKC');
}

const SCRIPTS = ['Arabic', 'Hebrew', 'Thai', 'Lao', 'Devanagari', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Gujarati', 'Gurmukhi', 'Sinhala', 'Khmer', 'Myanmar', 'Tibetan', 'Cyrillic', 'Greek', 'Latin']
  .map((s) => new RegExp(`\\p{Script=${s}}`, 'u'));
const sameScript = (a, b) => SCRIPTS.some((s) => s.test(a) && s.test(b));

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const RTL_RUN = /[[\p{Script=Arabic}\p{Script=Hebrew}\p{M}]--\p{Nd}]+(?:\s+[[\p{Script=Arabic}\p{Script=Hebrew}\p{M}]--\p{Nd}]+)*/gv;

/*
  Arabic letters change shape with their neighbours, and run right to left.
  Satori does neither, and what it reads fonts with turns some Arabic round and
  some not. Unicode has each shape as a letter of its own (its "presentation
  forms"), so the word is written with those, back to front, and under private
  codes that nothing takes for Arabic.
*/
const PRIVATE = 0xf0000;
let forms = null;
function arabicForms() {
  if (forms) return forms;
  forms = new Map(); // letter → [alone, at the end, at the start, in the middle]
  for (let code = 0xfe80; code <= 0xfefc; code += 1) {
    const letter = String.fromCharCode(code).normalize('NFKC');
    if (/^(.|\u0644.)$/u.test(letter)) forms.set(letter, [...(forms.get(letter) || []), String.fromCharCode(code)]);
  }
  return forms;
}
function rightToLeft(run) {
  const table = arabicForms();
  // Lam and alef together are one shape.
  const letters = run.replace(/\p{M}/gu, '').match(/\u0644[\u0622\u0623\u0625\u0627]|./gu) || [];
  return letters.map((c, i) => {
    const f = table.get(c);
    if (!f) return c;
    const before = table.get(letters[i - 1])?.length === 4; // only those with a middle shape reach the next letter
    const after = f.length === 4 && (table.get(letters[i + 1])?.length || 0) > 1;
    return f[before && after ? 3 : after ? 2 : before && f.length > 1 ? 1 : 0] || c;
  }).reverse().join('');
}

const finders = new WeakMap();
/** A function telling whether any of these fonts has a letter. */
function drawnBy(fonts) {
  const list = fonts.map(({ data }) => {
    if (!finders.has(data)) {
      let find = null;
      try { find = glyphFinder(tablesOf(data)?.cmap); } catch { /* one that cannot be read draws nothing */ }
      finders.set(data, find);
    }
    return finders.get(data);
  }).filter(Boolean);
  return (code) => list.some((f) => f(code));
}

/**
 * One text as it can be drawn. The letters borrowed for it go into `lent`
 * (code → outline). Emoji are left as they are, for the emoji loader.
 */
async function readyText(text, has, lent, hasUpload) {
  const borrow = async (code) => {
    if (has(code) || lent.has(code)) return true;
    const outline = await outlineOf(code);
    if (outline) lent.set(code, outline);
    return Boolean(outline) || hasUpload(code);
  };
  /** A letter, its plain form when nothing draws it, or nothing. */
  const letter = async (c) => {
    if (/\s/.test(c)) return c;
    // A text made ready twice (the profile card's name) has these under their private codes already.
    const code = c.codePointAt(0);
    const letterOf = code > PRIVATE && code <= PRIVATE + 0xffff ? String.fromCodePoint(code - PRIVATE) : c;
    if (RTL.test(letterOf)) {
      const own = PRIVATE + letterOf.codePointAt(0);
      const outline = lent.get(own) || await outlineOf(letterOf.codePointAt(0)) || await outlineOf(letterOf.normalize('NFKC').codePointAt(0));
      if (!outline) return '';
      lent.set(own, outline);
      return String.fromCodePoint(own);
    }
    if (/[\p{C}]/u.test(c)) return '';
    if (await borrow(c.codePointAt(0))) {
      // A line in capitals is turned into them after this.
      for (const up of c.toUpperCase()) if (up !== c) await borrow(up.codePointAt(0));
      return c;
    }
    const simple = plain(c);
    if (simple === c) return '';
    for (const p of simple) if (!await borrow(p.codePointAt(0))) return '';
    return simple;
  };
  let out = '';
  const str = text.replace(BLANKS, ' ').replace(RTL_RUN, (run) => (RTL.test(run) ? rightToLeft(run) : run));
  for (const { segment } of graphemes.segment(str)) {
    // An emoji may have marks heaped on it too.
    const bare = segment.replace(/(?![\ufe0f\u20e3])\p{M}/gu, '');
    // 1️⃣ has no picture satori asks for: the digit alone.
    if (bare.includes('\u20e3')) { out += await letter(bare[0]); continue; }
    if (EMOJI.test(bare)) { out += bare; continue; }
    const [base, ...rest] = segment.normalize('NFC').replace(/[\ufe00-\ufe0f]/g, '');
    // Marks heaped on a letter for decoration land anywhere without the font's own placing: only a script's own are kept.
    if (!base || MARK.test(base)) continue;
    const drawn = await letter(base);
    // A symbol asked for as plain text that no font has: its emoji picture, then.
    out += drawn || (EMOJI.test(`${base}\ufe0f`) ? `${base}\ufe0f` : EMOJI.test(base) ? base : '');
    for (const c of rest) if (!MARK.test(c) || sameScript(base, c)) out += await letter(c);
  }
  return out;
}

// ------------------------------------------------------------------ drawing

/** The same tree with every text in it passed through `change`. */
async function withTexts(node, change) {
  if (typeof node === 'string') return change(node);
  if (Array.isArray(node)) { const out = []; for (const n of node) out.push(await withTexts(n, change)); return out; }
  if (!node?.props || node.props.children === undefined) return node;
  return { ...node, props: { ...node.props, children: await withTexts(node.props.children, change) } };
}

/**
 * Texts made ready to draw, with the fonts to draw them: { texts, fonts }.
 * `fonts` is the list given, and one more with the letters it lacked — ahead
 * of the uploaded ones, as satori takes a missing letter from the first that
 * has it: those are often display faces, and one nobody picked for this card
 * was drawing the Japanese in names. A picked one still comes first of all.
 */
export async function readyTexts(texts, fonts) {
  const lent = new Map();
  const own = fonts.filter((f) => !f.uploaded);
  const uploads = fonts.filter((f) => f.uploaded);
  const has = drawnBy(own);
  const hasUpload = drawnBy(uploads);
  const out = [];
  for (const t of texts) out.push(await readyText(String(t ?? ''), has, lent, hasUpload));
  return { texts: out, fonts: lent.size ? [...own, { name: 'Lent', data: fontOf(lent), weight: 400, style: 'normal' }, ...uploads] : fonts };
}

/** Satori, with every letter in the tree one that can be drawn. */
export async function drawTree(tree, { fonts, ...options }) {
  const found = [];
  await withTexts(tree, (t) => { found.push(t); return t; });
  const ready = await readyTexts(found, fonts);
  let i = 0;
  return satori(await withTexts(tree, () => ready.texts[i++]), { ...options, fonts: ready.fonts });
}

const px = (v) => {
  const n = typeof v === 'string' ? (/^-?[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : NaN) : v;
  return Number.isFinite(n) ? n : null;
};

/** How wide a text is on one line in this style. */
async function widthOf(text, style, options) {
  let width = 0;
  const { position, left, right, top, bottom, width: w, maxWidth, minWidth, flexGrow, flexShrink, transform, overflow, textOverflow, lineClamp, ...own } = style;
  await satori({ type: 'div', props: { style: { ...own, display: 'flex', whiteSpace: 'nowrap' }, children: text } }, {
    ...options, height: 2000, onNodeDetected: (n) => { width = Math.max(width, n.width || 0); },
  });
  return width;
}

/** The smallest a line is made to fit, of the size it was given. Past this it is cut short instead. */
const SMALLEST = 0.4;

/**
 * A line kept within `room`: smaller when it is too wide, and cut short with
 * "…" when that would make it too small to read. Returns { text, style }, both
 * as given when it fits. Draw with the same `options` (fonts and all).
 */
export async function fitLine(text, style, room, options) {
  const size = px(style.fontSize);
  if (!text || !size || !(room > 0)) return { text, style };
  let width = await widthOf(text, style, options);
  if (width <= room) return { text, style };
  let scale = 1;
  let fitted = style;
  for (let i = 0; i < 4 && width > room && scale > SMALLEST; i += 1) {
    scale = Math.max(SMALLEST, scale * (room / width) * (i ? 0.98 : 1));
    const spacing = px(style.letterSpacing);
    fitted = { ...style, fontSize: Math.floor(size * scale * 10) / 10, ...(spacing ? { letterSpacing: spacing * scale } : {}) };
    width = await widthOf(text, fitted, options);
  }
  let cut = [...graphemes.segment(text)].map((g) => g.segment);
  let said = text;
  while (width > room && cut.length > 1) {
    cut = cut.slice(0, Math.max(1, Math.min(cut.length - 1, Math.floor(cut.length * (room / width)))));
    said = `${cut.join('').trimEnd()}…`;
    width = await widthOf(said, fitted, options);
  }
  return { text: said, style: { ...fitted, whiteSpace: 'nowrap' } };
}

/** For the tests: look in these folders instead of the system's, or in its own again. */
export function _useFontDirs(list) { dirs = list; indexing = null; outlines.clear(); }
