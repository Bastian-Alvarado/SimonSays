/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The release package's format: a gzipped tar, written by the release script
 * and read by the updater. Node has gzip but no tar, and a copy of the app
 * may run where the system has no tar either (or one that reads Windows
 * paths its own way), so both ends are here, and both only do what the
 * package needs: files and folders, in POSIX ustar, with paths that fit its
 * 255-byte name.
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

const BLOCK = 512;

function header(name, size, type, mode) {
  const h = Buffer.alloc(BLOCK, 0);
  let prefix = '';
  let base = name;
  // ustar keeps up to 100 bytes of name and 155 of prefix, split at a slash.
  if (Buffer.byteLength(base) > 100) {
    const at = name.lastIndexOf('/', name.length - 1);
    let cut = -1;
    for (let i = at; i > 0; i = name.lastIndexOf('/', i - 1)) {
      if (Buffer.byteLength(name.slice(i + 1)) <= 100 && Buffer.byteLength(name.slice(0, i)) <= 155) { cut = i; break; }
    }
    if (cut < 0) throw new Error(`a path too long for the package: ${name}`);
    prefix = name.slice(0, cut);
    base = name.slice(cut + 1);
  }
  h.write(base, 0, 100, 'utf8');
  h.write(mode.toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii');
  h.write('0000000\0', 108, 8, 'ascii');
  h.write('0000000\0', 116, 8, 'ascii');
  h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  h.write('00000000000\0', 136, 12, 'ascii');
  h.write('        ', 148, 8, 'ascii');
  h.write(type, 156, 1, 'ascii');
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  h.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (let i = 0; i < BLOCK; i += 1) sum += h[i];
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return h;
}

/**
 * Files ({ path, data }) and folders ({ path, dir: true }) as a gzipped tar. Paths use forward slashes, relative.
 * A file's `mode` (0o755 for a program) is kept, so one made on Windows still runs where it is unpacked; 0o644 otherwise.
 */
export function packTarGz(entries) {
  const parts = [];
  for (const e of entries) {
    const name = String(e.path).replace(/\\/g, '/').replace(/^\.?\//, '');
    if (!name || name.split('/').includes('..')) throw new Error(`not a path for the package: ${e.path}`);
    if (e.dir) {
      parts.push(header(name.endsWith('/') ? name : `${name}/`, 0, '5', 0o755));
      continue;
    }
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data ?? '');
    parts.push(header(name, data.length, '0', Number.isInteger(e.mode) ? e.mode & 0o7777 : 0o644), data);
    const pad = (BLOCK - (data.length % BLOCK)) % BLOCK;
    if (pad) parts.push(Buffer.alloc(pad, 0));
  }
  parts.push(Buffer.alloc(BLOCK * 2, 0));
  return zlib.gzipSync(Buffer.concat(parts), { level: 9 });
}

const text = (buf, from, len) => {
  const raw = buf.subarray(from, from + len);
  const end = raw.indexOf(0);
  return raw.subarray(0, end < 0 ? raw.length : end).toString('utf8');
};

/**
 * A gzipped tar's files and folders, read without writing anything: each
 * { path, dir } or { path, data }. Refuses a path that would climb out of
 * the folder it is unpacked into, or one written as absolute.
 */
export function unpackTarGz(gz) {
  const buf = zlib.gunzipSync(gz);
  const out = [];
  let at = 0;
  while (at + BLOCK <= buf.length) {
    const h = buf.subarray(at, at + BLOCK);
    if (h.every((b) => b === 0)) break;
    const name = text(h, 0, 100);
    const prefix = text(h, 345, 155);
    const path = (prefix ? `${prefix}/${name}` : name).replace(/\\/g, '/');
    const size = parseInt(text(h, 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    let sum = 0;
    for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 32 : h[i];
    if (sum !== parseInt(text(h, 148, 8).trim(), 8)) throw new Error('the package is damaged (a header does not add up)');
    if (!path || path.startsWith('/') || /^[a-zA-Z]:/.test(path) || path.split('/').includes('..')) throw new Error(`the package has a path it may not: ${path}`);
    at += BLOCK;
    if (type === '5') out.push({ path: path.replace(/\/$/, ''), dir: true });
    else if (type === '0' || type === '\0') out.push({ path, data: Buffer.from(buf.subarray(at, at + size)) });
    // Anything else (links, devices) is not something the package holds.
    at += Math.ceil(size / BLOCK) * BLOCK;
  }
  return out;
}

// ------------------------------------------------------------- big ones
/*
  The copies kept elsewhere (engine/away-backup.js) hold every upload, far too
  much for a phone to have in memory at once: written and read as a stream,
  one file at a time. A name past ustar's 100 bytes goes ahead in a record of
  its own (GNU's, which every tar reads).
*/
const LONG = '././@LongLink';

/** `entries` (an iterable of { path, read }) into a gzipped tar at `file`. A `read` that gives null leaves that one out. */
export async function writeTarGz(file, entries) {
  async function* blocks() {
    for (const e of entries) {
      const data = await e.read();
      if (!data) continue;
      const bytes = Buffer.byteLength(e.path);
      if (bytes > 100) {
        yield header(LONG, bytes, 'L', 0o644);
        yield padded(Buffer.from(e.path));
      }
      yield header(bytes > 100 ? Buffer.from(e.path).subarray(0, 100).toString('latin1').replace(/[^\x20-\x7e]/g, '_') : e.path, data.length, '0', 0o644);
      yield data;
      const pad = (BLOCK - (data.length % BLOCK)) % BLOCK;
      if (pad) yield Buffer.alloc(pad, 0);
    }
    yield Buffer.alloc(BLOCK * 2, 0);
  }
  await pipeline(Readable.from(blocks(), { objectMode: false }), zlib.createGzip({ level: 6 }), fs.createWriteStream(file));
}

const padded = (data) => Buffer.concat([data, Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK, 0)]);

/**
 * A gzipped tar read from a stream. `into(path, size)` says where each file
 * goes (an absolute path), or nothing to pass over it. Refuses a path that
 * climbs out, and more than `max` bytes in all: a small file can unpack into
 * a full disk.
 */
export async function readTarGz(source, into, { max = 4 * 1024 ** 3 } = {}) {
  const gunzip = zlib.createGunzip();
  const failed = pipeline(source, gunzip).then(() => null, (err) => err);
  const chunks = gunzip[Symbol.asyncIterator]();
  let have = Buffer.alloc(0);
  let total = 0;
  const more = async () => {
    const { value, done } = await chunks.next();
    if (done) return false;
    total += value.length;
    if (total > max) throw new Error('it unpacks into more than it may');
    have = have.length ? Buffer.concat([have, value]) : value;
    return true;
  };
  /** Up to `n` bytes, whatever is here first. */
  const some = async (n) => {
    if (!have.length && !(await more())) throw new Error('it ends too soon');
    const out = have.subarray(0, n);
    have = have.subarray(out.length);
    return out;
  };
  const exactly = async (n) => {
    while (have.length < n) if (!(await more())) return null;
    const out = have.subarray(0, n);
    have = have.subarray(n);
    return out;
  };
  let files = 0;
  let long = '';
  try {
    for (;;) {
      const h = await exactly(BLOCK);
      if (!h) throw new Error('it ends too soon');
      if (h.every((b) => b === 0)) break;
      let sum = 0;
      for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 32 : h[i];
      if (sum !== parseInt(text(h, 148, 8).trim(), 8)) throw new Error('it is damaged (a header does not add up)');
      const size = parseInt(text(h, 124, 12).trim() || '0', 8);
      const type = String.fromCharCode(h[156] || 48);
      const prefix = text(h, 345, 155);
      const name = (long || (prefix ? `${prefix}/${text(h, 0, 100)}` : text(h, 0, 100))).replace(/\\/g, '/').replace(/^\.\//, '');
      let left = size;
      const rest = (BLOCK - (size % BLOCK)) % BLOCK;
      if (type === 'L') {
        if (size > 4096) throw new Error('it is damaged (a name too long)');
        long = text(await exactly(size + rest) || Buffer.alloc(1), 0, size);
        continue;
      }
      long = '';
      const isFile = type === '0' || type === '\0';
      if (isFile && (!name || name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.split('/').includes('..'))) throw new Error(`it has a path it may not: ${name}`);
      const to = isFile ? into(name, size) : null;
      const out = to ? await fs.promises.open(to, 'w') : null;
      try {
        while (left > 0) {
          const b = await some(left);
          if (out) await out.write(b);
          left -= b.length;
        }
      } finally { await out?.close(); }
      if (to) files += 1;
      if (rest && !(await exactly(rest))) throw new Error('it ends too soon');
    }
    return files;
  } catch (err) {
    gunzip.destroy();
    // A gzip that broke says why better than "it ends too soon".
    const why = await Promise.race([failed, new Promise((r) => { setTimeout(r, 50, null); })]);
    throw why && why.code !== 'ERR_STREAM_PREMATURE_CLOSE' ? why : err;
  } finally { gunzip.destroy(); }
}
