/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Uploaded fonts, read for what they are rather than what their file is called.
 *
 * An uploaded font used to be named after its file: Montserrat-Bold.ttf
 * became a font called "Montserrat-Bold", not Montserrat in bold, so a look
 * that asked for Montserrat at weight 700 never found it, and a family of four
 * weights was four fonts in every picker. Each file is now read for the name,
 * weight and slant written inside it (its name and OS/2 tables), and the files
 * of one family are declared as one font with its weights.
 *
 * The letters a Spanish stream needs are checked as well. A display font that
 * draws only A-Z (Frostbite was one) leaves accents, ñ and ¿ ¡ to some other
 * font on stream, and nothing said so; now the Fonts list does.
 *
 * Read here, with Node's own zlib, so it needs no font library: TrueType and
 * OpenType files, WOFF (tables deflated one by one) and WOFF2 (one Brotli
 * stream; the name, OS/2 and cmap tables are never transformed in it).
 *
 * Fonts also arrive zipped, as most font sites hand them out; fontsFromZip
 * takes the font files out of a .zip and leaves the rest.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fontFamilyName, safeFontName } from '../../shared/chat-style.js';

export const FONT_EXTENSIONS = new Set(['.woff2', '.woff', '.ttf', '.otf']);

/** Letters, digits and marks a stream in English or Spanish uses. A font without some of them is said to lack them. */
export const NEEDED = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789áéíóúüñÁÉÍÓÚÜÑ¿¡.,!?:;\'"()-&@#%+';

// ------------------------------------------------------------------ tables

const tag = (b, at) => b.toString('latin1', at, at + 4);

/** The tables of a TrueType/OpenType file, by tag. */
function sfntTables(b) {
  const n = b.readUInt16BE(4);
  const out = {};
  for (let i = 0; i < n; i += 1) {
    const at = 12 + i * 16;
    const off = b.readUInt32BE(at + 8);
    const len = b.readUInt32BE(at + 12);
    if (off + len <= b.length) out[tag(b, at)] = b.subarray(off, off + len);
  }
  return out;
}

/**
 * The most a packed font may unpack to, all of it together. A small file made
 * to unpack to gigabytes would otherwise take the server down, and again at
 * every start, as each page asks for the fonts.
 */
export const MAX_UNPACKED = 32 * 1024 * 1024;

/** The tables of a WOFF file, each inflated when it is stored deflated. */
function woffTables(b) {
  const n = b.readUInt16BE(12);
  const out = {};
  let room = MAX_UNPACKED;
  for (let i = 0; i < n; i += 1) {
    const at = 44 + i * 20;
    const off = b.readUInt32BE(at + 4);
    const comp = b.readUInt32BE(at + 8);
    const orig = b.readUInt32BE(at + 12);
    if (off + comp > b.length) continue;
    const raw = b.subarray(off, off + comp);
    if (comp < orig) {
      if (orig > room) throw new Error('unpacks to too much');
      room -= orig;
      out[tag(b, at)] = zlib.inflateSync(raw, { maxOutputLength: orig });
    } else out[tag(b, at)] = raw;
  }
  return out;
}

// WOFF2's table tags by number (the WOFF2 specification, 5.1).
const WOFF2_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

/** The tables of a WOFF2 file. glyf, loca and hmtx may be transformed; nothing here reads those as outlines. */
function woff2Tables(b) {
  if (tag(b, 4) === 'ttcf') return {}; // a collection: one font per file is all this reads
  const n = b.readUInt16BE(12);
  const compressed = b.readUInt32BE(20);
  let at = 48;
  const base128 = () => {
    let v = 0;
    for (let i = 0; i < 5; i += 1) {
      const byte = b[at++];
      v = v * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return v;
    }
    throw new Error('bad woff2 number');
  };
  const dir = [];
  for (let i = 0; i < n; i += 1) {
    const flags = b[at++];
    let name = WOFF2_TAGS[flags & 0x3f];
    if ((flags & 0x3f) === 63) { name = tag(b, at); at += 4; }
    const version = flags >> 6;
    const orig = base128();
    const transformed = name === 'glyf' || name === 'loca' ? version !== 3 : version !== 0;
    const length = transformed ? base128() : orig;
    dir.push({ name, length, transformed });
  }
  const data = zlib.brotliDecompressSync(b.subarray(at, at + compressed), { maxOutputLength: MAX_UNPACKED });
  const out = {};
  let off = 0;
  for (const t of dir) {
    if (!t.transformed) out[t.name] = data.subarray(off, off + t.length);
    off += t.length;
  }
  return out;
}

/** The kind of font a file is, by its first bytes. */
export function fontKind(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  const sig = tag(b, 0);
  if (sig === 'wOFF') return 'woff';
  if (sig === 'wOF2') return 'woff2';
  if (sig === 'OTTO' || sig === 'true' || b.readUInt32BE(0) === 0x00010000) return 'sfnt';
  return null;
}

export function tablesOf(b) {
  const kind = fontKind(b);
  if (kind === 'sfnt') return sfntTables(b);
  if (kind === 'woff') return woffTables(b);
  if (kind === 'woff2') return woff2Tables(b);
  return null;
}

/**
 * A TTF, OTF or WOFF as the cards' drawing can read it: a copy without its
 * variations. The parser satori uses takes any font with an fvar table down
 * ("Cannot read properties of undefined (reading '256')"), and as it parses
 * every font it is given, one variable font among the uploads left every card
 * undrawn. Without the table the font is its default weight, which is all the
 * drawing could make of it anyway. The table is renamed rather than cut out,
 * to a name that keeps the list of tables in order.
 */
export function withoutVariations(b) {
  const kind = fontKind(b);
  if (kind !== 'sfnt' && kind !== 'woff') return b;
  const [count, first, step] = kind === 'woff' ? [b.readUInt16BE(12), 44, 20] : [b.readUInt16BE(4), 12, 16];
  for (let at = first, i = 0; i < count && at + step <= b.length; i += 1, at += step) {
    if (tag(b, at) !== 'fvar') continue;
    const out = Buffer.from(b);
    out.write('fvaz', at, 'latin1');
    return out;
  }
  return b;
}

// ------------------------------------------------------------------ name, weight, slant

/** One name from the name table: Windows Unicode English first, then any Windows, then Mac Roman. */
function nameOf(t, id) {
  if (!t || t.length < 6) return '';
  const count = t.readUInt16BE(2);
  const strings = t.readUInt16BE(4);
  let best = null;
  let bestScore = -1;
  for (let i = 0; i < count; i += 1) {
    const at = 6 + i * 12;
    if (at + 12 > t.length) break;
    const platform = t.readUInt16BE(at);
    const lang = t.readUInt16BE(at + 4);
    if (t.readUInt16BE(at + 6) !== id) continue;
    const score = platform === 3 ? (lang === 0x409 ? 3 : 2) : platform === 0 ? 2 : platform === 1 && lang === 0 ? 1 : 0;
    if (score > bestScore) { bestScore = score; best = { platform, len: t.readUInt16BE(at + 8), off: t.readUInt16BE(at + 10) }; }
  }
  if (!best || bestScore === 0) return '';
  const raw = t.subarray(strings + best.off, strings + best.off + best.len);
  if (best.platform === 1) return raw.toString('latin1').trim();
  let s = '';
  for (let i = 0; i + 1 < raw.length; i += 2) s += String.fromCharCode(raw.readUInt16BE(i));
  return s.trim();
}

const WEIGHT_WORDS = [
  [/\s+(thin|hairline)$/i, 100], [/\s+(extra|ultra)[\s-]?light$/i, 200], [/\s+light$/i, 300],
  [/\s+(regular|normal|book)$/i, 400], [/\s+medium$/i, 500], [/\s+(semi|demi)[\s-]?bold$/i, 600],
  [/\s+bold$/i, 700], [/\s+(extra|ultra)[\s-]?bold$/i, 800], [/\s+(black|heavy)$/i, 900],
];

/**
 * A family name without the weight or slant a font without a separate family
 * name (name 16) puts on the end of it: "Montserrat SemiBold" at weight 600 is
 * Montserrat. Only a word that matches the font's own weight goes, so a family
 * whose name merely ends in one ("Archivo Black", at weight 400) stays itself.
 */
function familyWithoutStyle(name, weight, italic) {
  let out = String(name || '').trim();
  if (italic) out = out.replace(/\s+(italic|oblique)$/i, '');
  for (const [re, w] of WEIGHT_WORDS) {
    if (re.test(out) && Math.abs(w - weight) <= 50) { out = out.replace(re, ''); break; }
  }
  return out || String(name || '').trim();
}

// ------------------------------------------------------------------ which letters it draws

/** A function telling whether the font maps a character to a glyph, and to which. Null when its cmap cannot be read. */
export function glyphFinder(t) {
  if (!t || t.length < 4) return null;
  const n = t.readUInt16BE(2);
  const subs = [];
  for (let i = 0; i < n; i += 1) {
    const at = 4 + i * 8;
    const off = t.readUInt32BE(at + 4);
    if (off + 4 > t.length) continue;
    subs.push({ platform: t.readUInt16BE(at), encoding: t.readUInt16BE(at + 2), off, format: t.readUInt16BE(off) });
  }
  const twelve = subs.find((s) => s.format === 12 && (s.platform === 3 || s.platform === 0));
  if (twelve) {
    const groups = t.readUInt32BE(twelve.off + 12);
    return (code) => {
      for (let g = 0; g < groups; g += 1) {
        const at = twelve.off + 16 + g * 12;
        const start = t.readUInt32BE(at);
        const end = t.readUInt32BE(at + 4);
        if (code >= start && code <= end) return t.readUInt32BE(at + 8) + (code - start);
      }
      return 0;
    };
  }
  const four = subs.find((s) => s.format === 4 && (s.platform === 3 || s.platform === 0));
  if (four) {
    const o = four.off;
    const segs = t.readUInt16BE(o + 6) / 2;
    const ends = o + 14;
    const starts = ends + segs * 2 + 2;
    const deltas = starts + segs * 2;
    const ranges = deltas + segs * 2;
    return (code) => {
      for (let i = 0; i < segs; i += 1) {
        if (code > t.readUInt16BE(ends + i * 2)) continue;
        const start = t.readUInt16BE(starts + i * 2);
        if (code < start) return 0;
        const delta = t.readInt16BE(deltas + i * 2);
        const range = t.readUInt16BE(ranges + i * 2);
        if (!range) return (code + delta) & 0xffff;
        const at = ranges + i * 2 + range + (code - start) * 2;
        const glyph = at + 2 <= t.length ? t.readUInt16BE(at) : 0;
        return glyph ? (glyph + delta) & 0xffff : 0;
      }
      return 0;
    };
  }
  return null;
}

/**
 * Whether a TrueType glyph fails to draw a character: no outline at all, or —
 * for a letter with an accent — a composite of one piece, which is the plain
 * letter with the accent left off. Frostbite's "á" was exactly that: an entry
 * in the font that drew "a". As good as missing, and worse, as it looks right
 * until somebody reads it.
 */
function emptyGlyphFinder(tables) {
  const { head, loca, glyf } = tables;
  if (!head || !loca || !glyf || head.length < 54) return null;
  const long = head.readInt16BE(50) === 1;
  const at = (g) => (long ? (g * 4 + 4 <= loca.length ? loca.readUInt32BE(g * 4) : -1) : (g * 2 + 2 <= loca.length ? loca.readUInt16BE(g * 2) * 2 : -1));
  /** The glyphs a composite is made of; null for a simple glyph, [] for one that draws nothing. */
  const pieces = (g) => {
    const a = at(g);
    const z = at(g + 1);
    if (a < 0 || z < 0 || z <= a || a + 10 > glyf.length) return [];
    const contours = glyf.readInt16BE(a);
    if (contours === 0) return [];
    if (contours > 0) return null;
    const out = [];
    let p = a + 10;
    for (let guard = 0; guard < 64 && p + 4 <= z; guard += 1) {
      const flags = glyf.readUInt16BE(p);
      out.push(glyf.readUInt16BE(p + 2));
      p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
      if (!(flags & 0x20)) break;
    }
    return out;
  };
  const draws = (g, depth = 0) => {
    const parts = pieces(g);
    if (parts === null) return true;
    if (depth > 4) return parts.length > 0;
    return parts.some((p) => draws(p, depth + 1));
  };
  return (g, ch) => {
    if (!draws(g)) return true;
    const parts = pieces(g);
    // A letter with an accent needs the letter and the accent.
    return Array.isArray(parts) && parts.length < 2 && ch.normalize('NFD').length > 1;
  };
}

/**
 * What a font file is: { family, weight, italic, missing } or null when it is
 * not a font this can read. `missing` lists the characters of NEEDED it does
 * not draw, as a string; empty when it draws them all or when that cannot be told.
 */
export function readFontInfo(bytes) {
  let tables;
  try { tables = tablesOf(bytes); } catch { return null; }
  if (!tables || !tables.name) return null;
  const os2 = tables['OS/2'];
  let weight = os2 && os2.length >= 6 ? os2.readUInt16BE(4) : 400;
  if (weight > 0 && weight < 10) weight *= 100; // a few old fonts count 1-9
  weight = Math.min(1000, Math.max(1, weight || 400));
  const italic = Boolean((os2 && os2.length >= 64 && (os2.readUInt16BE(62) & 0x201))
    || (tables.head && tables.head.length >= 46 && (tables.head.readUInt16BE(44) & 2)));
  const typographic = nameOf(tables.name, 16);
  const family = safeFontName(typographic || familyWithoutStyle(nameOf(tables.name, 1), weight, italic));
  if (!family) return null;
  let missing = '';
  try {
    const glyph = glyphFinder(tables.cmap);
    const empty = emptyGlyphFinder(tables);
    if (glyph) {
      for (const ch of NEEDED) {
        const g = glyph(ch.codePointAt(0));
        if (!g || (empty && empty(g, ch))) missing += ch;
      }
    }
  } catch { missing = ''; }
  return { family, weight, italic, missing };
}

// ------------------------------------------------------------------ the uploads folder

const known = new Map(); // file name → { key, info }

/** Changes whenever a font is added or taken away; pages link the stylesheet again when it does. */
let version = Date.now();
export const fontsVersion = () => version;
export function touchFonts() {
  version = Math.max(Date.now(), version + 1);
  return version;
}

/** The info of an uploaded font file, read once per version of the file. */
export function infoOfFile(dir, name) {
  const file = path.join(dir, name);
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  const key = `${stat.size}:${stat.mtimeMs}`;
  const kept = known.get(name);
  if (kept?.key === key) return kept.info;
  let info = null;
  try { info = readFontInfo(fs.readFileSync(file)); } catch { info = null; }
  known.set(name, { key, info });
  return info;
}

/** The face a family, weight and slant come to: two files for one are a choice. */
export const faceKey = (f) => `${f.family}\u0000${f.weight}\u0000${f.italic ? 1 : 0}`;

/**
 * Of two files for the same face, the one to draw with: the one that draws
 * more of the letters a stream shows (a patched copy over the original it was
 * made from), then the first by name, so the choice never depends on the
 * order the folder lists them in.
 */
export const betterFace = (a, b) => (a.missing || '').length - (b.missing || '').length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * Every uploaded font file with what it is. A file that cannot be read keeps
 * the name its file gives it, as every upload had before. `used` is false for
 * a file another one of the same family, weight and slant wins over: declaring
 * both would leave which one draws to the order of the stylesheet.
 */
export function fontFiles(assets, dir) {
  const files = assets
    .filter((a) => a.kind === 'font')
    .map((a) => {
      const info = infoOfFile(dir, a.name);
      const legacy = fontFamilyName(a.name);
      return { ...a, family: info?.family || legacy, weight: info?.weight || 400, italic: Boolean(info?.italic), missing: info?.missing || '', read: Boolean(info), legacy };
    })
    .filter((f) => f.family);
  const best = new Map();
  for (const f of files) {
    const k = faceKey(f);
    if (!best.has(k) || betterFace(f, best.get(k)) < 0) best.set(k, f);
  }
  return files.map((f) => ({ ...f, used: best.get(faceKey(f)) === f }));
}

/** The families, each with its files sorted by weight and slant, for the Fonts list and the pickers. */
export function fontFamilies(files) {
  const by = new Map();
  for (const f of files) {
    if (!by.has(f.family)) by.set(f.family, []);
    by.get(f.family).push(f);
  }
  return [...by.entries()]
    .map(([family, list]) => ({
      family,
      files: list
        .sort((a, b) => a.weight - b.weight || Number(a.italic) - Number(b.italic) || Number(b.used !== false) - Number(a.used !== false))
        .map((f) => ({ name: f.name, url: f.url, size: f.size, weight: f.weight, italic: f.italic, missing: f.missing, used: f.used !== false })),
      // What the family as a whole cannot draw: a letter missing from the regular face it draws with is what shows on stream.
      missing: (list.find((f) => f.weight === 400 && !f.italic && f.used !== false) || list.find((f) => f.used !== false) || list[0]).missing,
    }))
    .sort((a, b) => a.family.localeCompare(b.family));
}

const FORMAT = { '.woff2': 'woff2', '.woff': 'woff', '.ttf': 'truetype', '.otf': 'opentype' };

/**
 * The stylesheet declaring every uploaded font: each file once under its
 * family with its weight and slant, so the files of one family are one font.
 * A file whose old, file-given name differs is declared under that name too,
 * so a layer saved with "Montserrat-Bold" before this still draws.
 */
export function fontFaceCss(files) {
  let out = '/* Uploaded fonts. Generated; do not edit. */\n';
  for (const f of files) {
    const fmt = FORMAT[path.extname(f.name).toLowerCase()];
    const src = `url("${f.url}")${fmt ? ` format("${fmt}")` : ''}`;
    // A file another of the same weight wins over is left out of its family (fontFiles), never out of its old name.
    if (f.used !== false) out += `@font-face { font-family: "${f.family}"; src: ${src}; font-weight: ${f.weight}; font-style: ${f.italic ? 'italic' : 'normal'}; font-display: swap; }\n`;
    if (f.legacy && f.legacy !== f.family) out += `@font-face { font-family: "${f.legacy}"; src: ${src}; font-display: swap; }\n`;
  }
  return out;
}

// ------------------------------------------------------------------ zip

/** At most this many font files out of one zip, and this many bytes unpacked in all. */
export const ZIP_MAX_FONTS = 60;
export const ZIP_MAX_BYTES = 80 * 1024 * 1024;

/**
 * The font files in a .zip: [{ name, bytes }], by their own file name (the
 * folders inside the zip dropped). Anything else in it — licences, previews,
 * macOS's __MACOSX copies — is left. Throws on something that is not a zip.
 */
export function fontsFromZip(zip) {
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw Object.assign(new Error('not a zip file'), { code: 'fonts_not_zip', statusCode: 400 });
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const out = [];
  let total = 0;
  for (let i = 0; i < count && at + 46 <= zip.length; i += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) break;
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const compSize = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const full = zip.toString('utf8', at + 46, at + 46 + nameLen);
    at += 46 + nameLen + extraLen + commentLen;
    const base = full.split('/').pop();
    if (!base || full.includes('__MACOSX/') || base.startsWith('._') || (flags & 1)) continue;
    if (!FONT_EXTENSIONS.has(path.extname(base).toLowerCase())) continue;
    if (out.length >= ZIP_MAX_FONTS || total + size > ZIP_MAX_BYTES) break;
    if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) continue;
    const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(dataAt, dataAt + compSize);
    let bytes;
    try {
      if (method === 0) bytes = Buffer.from(raw);
      else if (method === 8) bytes = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, size) });
      else continue;
    } catch { continue; }
    total += bytes.length;
    out.push({ name: base, bytes });
  }
  return out;
}
