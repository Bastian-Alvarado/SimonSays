/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A small TrueType font made of a handful of outlines (card-text.js), for
 * satori to lay out and draw. Only the tables a reader needs, no hinting.
 */

const ASCENT = 968;
const DESCENT = -251;

/** One SVG path (M L C Q Z, absolute) as TrueType contours: [[x, y, onCurve]]. `place` turns a point into font units. */
function contoursOf(d, place) {
  const out = [];
  let now = null;
  let at = [0, 0];
  const point = (p, on) => now.push([...place(...p).map(Math.round), on]);
  for (const [, op, rest] of d.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const n = (rest.match(/-?[\d.]+(?:e-?\d+)?/g) || []).map(Number);
    if (op === 'Z') { now = null; continue; }
    if (op === 'M' || !now) { now = []; out.push(now); point(op === 'M' ? n.slice(0, 2) : at, true); if (op === 'M') { at = n.slice(0, 2); continue; } }
    if (op === 'L') point(n, true);
    else if (op === 'Q') { point(n.slice(0, 2), false); point(n.slice(2), true); }
    else {
      // TrueType has only one-handled curves: each two-handled one as four of them.
      const p = [at, n.slice(0, 2), n.slice(2, 4), n.slice(4, 6)];
      const on = (t) => [0, 1].map((k) => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k]);
      const lean = (t) => [0, 1].map((k) => 3 * ((1 - t) ** 2 * (p[1][k] - p[0][k]) + 2 * (1 - t) * t * (p[2][k] - p[1][k]) + t * t * (p[3][k] - p[2][k])));
      for (let i = 0; i < 4; i += 1) {
        const [a, b, la, lb] = [on(i / 4), on((i + 1) / 4), lean(i / 4), lean((i + 1) / 4)];
        point([0, 1].map((k) => (a[k] + b[k]) / 2 + (la[k] - lb[k]) / 16), false);
        point(b, true);
      }
    }
    at = n.slice(-2);
  }
  for (const c of out) {
    const last = c[c.length - 1];
    if (c.length > 1 && last[2] && last[0] === c[0][0] && last[1] === c[0][1]) c.pop();
  }
  return out.filter((c) => c.length > 2);
}

/**
 * A letter kept between the top and bottom of the line: ornaments such as ꧁
 * hang far below it in their own fonts, over the words underneath.
 */
function withinLine({ contours, width }) {
  const ys = contours.flat().map((p) => p[1]);
  if (!ys.length) return { contours, width };
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  if (low >= DESCENT && high <= ASCENT) return { contours, width };
  const scale = Math.min(1, (ASCENT - DESCENT) / (high - low));
  const lift = low * scale < DESCENT ? DESCENT - low * scale : Math.min(0, ASCENT - high * scale);
  return { contours: contours.map((c) => c.map(([x, y, on]) => [Math.round(x * scale), Math.round(y * scale + lift), on])), width: Math.round(width * scale) };
}

/** A glyph's entry in the glyf table. */
function glyphData(contours) {
  const points = contours.flat();
  if (!points.length) return { data: Buffer.alloc(0), points: 0, contours: 0, box: [0, 0, 0, 0] };
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const size = 10 + contours.length * 2 + 2 + points.length * 5;
  const b = Buffer.alloc((size + 3) & ~3);
  b.writeInt16BE(contours.length, 0);
  box.forEach((v, i) => b.writeInt16BE(v, 2 + i * 2));
  let at = 10;
  let end = -1;
  for (const c of contours) { end += c.length; b.writeUInt16BE(end, at); at += 2; }
  at += 2; // no instructions
  for (const p of points) b[at++] = p[2] ? 1 : 0;
  for (const k of [0, 1]) {
    let before = 0;
    for (const p of points) { b.writeInt16BE(p[k] - before, at); before = p[k]; at += 2; }
  }
  return { data: b, points: points.length, contours: contours.length, box };
}

const words = (...list) => { const b = Buffer.alloc(list.length * 2); list.forEach((v, i) => b.writeUInt16BE(v & 0xffff, i * 2)); return b; };
const longs = (...list) => { const b = Buffer.alloc(list.length * 4); list.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4)); return b; };

/**
 * A font of these letters, [[code, { d, width }]], `em` units to the size.
 * `place` turns a point of `d` into font units, upwards from the line.
 */
export function smallFont(letters, em, place) {
  const list = [...letters].sort((a, b) => a[0] - b[0]);
  const glyphs = [{ ...glyphData([]), width: em / 2 }, ...list.map(([, { d, width }]) => {
    const kept = withinLine({ contours: contoursOf(d, place), width });
    return { ...glyphData(kept.contours), width: kept.width };
  })];
  const offsets = [0];
  for (const g of glyphs) offsets.push(offsets[offsets.length - 1] + g.data.length);
  const box = [0, 1, 2, 3].map((i) => Math[i < 2 ? 'min' : 'max'](...glyphs.map((g) => g.box[i])));
  const widest = Math.max(...glyphs.map((g) => g.width));
  const tables = {
    'OS/2': Buffer.concat([
      words(4, em / 2, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0), Buffer.alloc(10), longs(0, 0, 0, 0), Buffer.from('SIMO'),
      words(0x40, Math.min(0xffff, list[0]?.[0] || 0), Math.min(0xffff, list[list.length - 1]?.[0] || 0), ASCENT, DESCENT, 0, ASCENT, -DESCENT), longs(0, 0), words(500, 700, 0, 32, 1),
    ]),
    cmap: Buffer.concat([words(0, 1, 3, 10), longs(12), words(12, 0), longs(16 + list.length * 12, 0, list.length), ...list.map(([code], i) => longs(code, code, i + 1))]),
    glyf: Buffer.concat(glyphs.map((g) => g.data)),
    head: Buffer.concat([longs(0x10000, 0x10000, 0, 0x5f0f3cf5), words(3, em), longs(0, 0, 0, 0), words(...box, 0, 8, 2, 1, 0)]),
    hhea: Buffer.concat([longs(0x10000), words(ASCENT, DESCENT, 0, widest, 0, 0, widest, 1, 0, 0, 0, 0, 0, 0, 0, glyphs.length)]),
    hmtx: Buffer.concat(glyphs.map((g) => words(g.width, g.box[0]))),
    loca: longs(...offsets),
    maxp: Buffer.concat([longs(0x10000), words(glyphs.length, Math.max(...glyphs.map((g) => g.points)), Math.max(...glyphs.map((g) => g.contours)), 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)]),
    name: words(0, 0, 6),
    post: longs(0x30000, 0, 0, 0, 0, 0, 0, 0),
  };
  const tags = Object.keys(tables);
  const directory = Buffer.alloc(12 + tags.length * 16);
  directory.writeUInt32BE(0x10000, 0);
  directory.writeUInt16BE(tags.length, 4);
  let off = directory.length;
  const parts = [directory];
  tags.forEach((t, i) => {
    const data = tables[t];
    const at = 12 + i * 16;
    directory.write(t, at, 'latin1');
    directory.writeUInt32BE(off, at + 8);
    directory.writeUInt32BE(data.length, at + 12);
    const padded = Buffer.alloc((data.length + 3) & ~3);
    data.copy(padded);
    parts.push(padded);
    off += padded.length;
  });
  return Buffer.concat(parts);
}
