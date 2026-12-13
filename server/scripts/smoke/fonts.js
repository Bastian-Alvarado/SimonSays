/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: uploaded fonts read for what they are (engine/fonts.js).
 *
 * An uploaded font was named after its file, so the weights of one family
 * were separate fonts and a look asking for Montserrat in bold never found
 * it; a zip had to be unpacked by hand; a font without accents said nothing;
 * and a new font drew only after a reload. Each of those is checked here.
 *
 * The fonts used are the ones the server's own packages carry, so nothing
 * here depends on what this computer has installed.
 *
 * Runs through scripts/smoke.js, never on its own.
 */

import { SCRIPT_URL, assert, engine, fs, test } from './harness.js';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';

const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const F = await import('../../engine/fonts.js');
const dir = new URL('../node_modules/@fontsource/montserrat/files/', SCRIPT_URL);
const file = (name) => fs.readFileSync(new URL(name, dir));

/** A WOFF's tables put back into a plain TrueType file, to read one the way a .ttf upload is read. */
function sfntOf(woff) {
  const n = woff.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < n; i += 1) {
    const at = 44 + i * 20;
    const off = woff.readUInt32BE(at + 4);
    const comp = woff.readUInt32BE(at + 8);
    const orig = woff.readUInt32BE(at + 12);
    const raw = woff.subarray(off, off + comp);
    tables.push({ tag: woff.toString('latin1', at, at + 4), data: comp < orig ? zlib.inflateSync(raw) : raw });
  }
  const head = Buffer.alloc(12 + n * 16);
  head.writeUInt32BE(woff.readUInt32BE(4), 0);
  head.writeUInt16BE(n, 4);
  let off = head.length;
  const bodies = [];
  tables.forEach((t, i) => {
    head.write(t.tag, 12 + i * 16, 'latin1');
    head.writeUInt32BE(off, 12 + i * 16 + 8);
    head.writeUInt32BE(t.data.length, 12 + i * 16 + 12);
    const padded = Buffer.alloc(Math.ceil(t.data.length / 4) * 4);
    t.data.copy(padded);
    bodies.push(padded);
    off += padded.length;
  });
  return Buffer.concat([head, ...bodies]);
}

/** A .zip holding these entries, deflated, as font sites hand them out. */
function zipOf(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = zlib.deflateRawSync(e.bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(e.bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(e.bytes.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('a font is read for the family, weight and slant written inside it, as WOFF2, WOFF or TrueType', () => {
  const regular = F.readFontInfo(file('montserrat-latin-400-normal.woff'));
  assert.deepEqual(regular, { family: 'Montserrat', weight: 400, italic: false, missing: '' });
  const semiItalic = F.readFontInfo(file('montserrat-latin-600-italic.woff'));
  assert.equal(semiItalic.family, 'Montserrat', 'a SemiBold Italic file is its own family');
  assert.equal(semiItalic.weight, 600);
  assert.equal(semiItalic.italic, true);
  // The same font as a plain .ttf reads the same.
  assert.deepEqual(F.readFontInfo(sfntOf(file('montserrat-latin-400-normal.woff'))), regular);
  const woff2 = F.readFontInfo(file('montserrat-latin-400-normal.woff2'));
  assert.equal(woff2.weight, 400);
  assert.equal(woff2.missing, '');
  assert.equal(F.fontKind(file('montserrat-latin-400-normal.woff2')), 'woff2');
  assert.equal(F.readFontInfo(Buffer.from('not a font at all, just words')), null);
});

test('the letters a font does not draw are found, accents and ¿ ¡ among them', () => {
  // The extended-Latin part of Montserrat has the rarer letters but not a-z.
  const ext = F.readFontInfo(file('montserrat-latin-ext-600-italic.woff'));
  for (const ch of ['a', 'Z', '0', 'é', 'ñ', '¿', '¡']) assert.ok(ext.missing.includes(ch), `${ch} is not said to be missing`);
  assert.ok(!F.readFontInfo(file('montserrat-latin-600-italic.woff')).missing, 'a font with every letter is said to lack some');
  // An accented letter that is only its plain letter (Frostbite's á) counts as missing.
  assert.ok(read('../engine/fonts.js').includes("return Array.isArray(parts) && parts.length < 2 && ch.normalize('NFD').length > 1;"));
});

test('a family’s weight word comes off its name only when it is the font’s own weight', () => {
  const src = read('../engine/fonts.js');
  assert.ok(src.includes('if (re.test(out) && Math.abs(w - weight) <= 50)'), '"Archivo Black" at weight 400 would lose its name');
});

test('the files of one family are declared as one font, each at its weight, and an old file-given name still draws', () => {
  const files = [
    { name: 'Montserrat-Bold.ttf', url: '/media/Montserrat-Bold.ttf', kind: 'font', family: 'Montserrat', weight: 700, italic: false, missing: '', legacy: 'Montserrat-Bold' },
    { name: 'Montserrat.woff2', url: '/media/Montserrat.woff2', kind: 'font', family: 'Montserrat', weight: 400, italic: false, missing: '', legacy: 'Montserrat' },
    { name: 'Montserrat-Italic.woff', url: '/media/Montserrat-Italic.woff', kind: 'font', family: 'Montserrat', weight: 400, italic: true, missing: 'ñ', legacy: 'Montserrat-Italic' },
  ];
  const css = F.fontFaceCss(files);
  assert.ok(css.includes('@font-face { font-family: "Montserrat"; src: url("/media/Montserrat-Bold.ttf") format("truetype"); font-weight: 700; font-style: normal; font-display: swap; }'));
  assert.ok(css.includes('font-family: "Montserrat"; src: url("/media/Montserrat-Italic.woff") format("woff"); font-weight: 400; font-style: italic;'));
  assert.ok(css.includes('@font-face { font-family: "Montserrat-Bold"; src: url("/media/Montserrat-Bold.ttf") format("truetype"); font-display: swap; }'), 'a layer saved with the old name stops drawing');
  assert.ok(!css.includes('font-family: "Montserrat"; src: url("/media/Montserrat.woff2") format("woff2"); font-display'), 'a file named as its family is declared twice');
  const [fam] = F.fontFamilies(files);
  assert.equal(fam.family, 'Montserrat');
  assert.deepEqual(fam.files.map((f) => [f.weight, f.italic]), [[400, false], [400, true], [700, false]]);
  assert.equal(fam.missing, '', 'what the family lacks is what its regular face lacks');
});

test('the font files in a .zip are taken out of it, wherever they sit in it, and nothing else', () => {
  const woff = file('montserrat-latin-400-normal.woff');
  const zip = zipOf([
    { name: 'Montserrat/static/Montserrat-Regular.woff', bytes: woff },
    { name: 'Montserrat/OFL.txt', bytes: Buffer.from('licence') },
    { name: '__MACOSX/Montserrat/._Montserrat-Regular.woff', bytes: Buffer.from('mac') },
  ]);
  const out = F.fontsFromZip(zip);
  assert.deepEqual(out.map((f) => f.name), ['Montserrat-Regular.woff']);
  assert.ok(out[0].bytes.equals(woff), 'the font came out changed');
  assert.throws(() => F.fontsFromZip(Buffer.from('plainly not a zip file, no end record here')), (err) => err.code === 'fonts_not_zip');
});

test('the uploads folder is read once per version of a file, and a file it cannot read keeps its file-given name', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'simonsays-fonts-'));
  try {
    fs.writeFileSync(path.join(tmp, 'Montserrat-Regular.woff'), file('montserrat-latin-400-normal.woff'));
    fs.writeFileSync(path.join(tmp, 'Broken_Font.ttf'), Buffer.from('not really a font'));
    const assets = [
      { name: 'Montserrat-Regular.woff', url: '/media/Montserrat-Regular.woff', kind: 'font' },
      { name: 'Broken_Font.ttf', url: '/media/Broken_Font.ttf', kind: 'font' },
    ];
    const files = F.fontFiles(assets, tmp);
    assert.deepEqual(files.map((f) => [f.family, f.read]), [['Montserrat', true], ['Broken Font', false]]);
    assert.equal(F.infoOfFile(tmp, 'Montserrat-Regular.woff'), F.infoOfFile(tmp, 'Montserrat-Regular.woff'), 'read twice');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('two files for one weight of a family: the one that draws more letters is used, the other only under its old name', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'simonsays-fonts-'));
  try {
    // Montserrat's latin-ext part has the weight and name of the whole font but not its plain letters;
    // first by name, so only the letters can make the other one win.
    fs.writeFileSync(path.join(tmp, 'A_Montserrat.woff'), file('montserrat-latin-ext-400-normal.woff'));
    fs.writeFileSync(path.join(tmp, 'Montserrat-Regular.woff'), file('montserrat-latin-400-normal.woff'));
    const assets = [
      { name: 'A_Montserrat.woff', url: '/media/A_Montserrat.woff', kind: 'font' },
      { name: 'Montserrat-Regular.woff', url: '/media/Montserrat-Regular.woff', kind: 'font' },
    ];
    const files = F.fontFiles(assets, tmp);
    assert.deepEqual(files.map((f) => [f.family, f.weight, f.used]), [['Montserrat', 400, false], ['Montserrat', 400, true]]);
    assert.ok(files[0].missing.length > files[1].missing.length);
    const css = F.fontFaceCss(files);
    assert.ok(css.includes('font-family: "Montserrat"; src: url("/media/Montserrat-Regular.woff")'));
    assert.ok(!css.includes('font-family: "Montserrat"; src: url("/media/A_Montserrat.woff")'), 'both files declared for one weight: which draws is down to order');
    assert.ok(css.includes('font-family: "A Montserrat"; src: url("/media/A_Montserrat.woff")'), 'a layer saved with the old name stops drawing');
    const [fam] = F.fontFamilies(files);
    assert.deepEqual(fam.files.map((f) => [f.name, f.used]), [['Montserrat-Regular.woff', true], ['A_Montserrat.woff', false]]);
    assert.equal(fam.missing, files[1].missing, 'the family warns about the file it does not draw with');
    // Same letters: the first by name, whatever order the folder lists them in.
    const same = [{ name: 'b.ttf', missing: '' }, { name: 'a.ttf', missing: '' }];
    assert.equal([...same].sort(F.betterFace)[0].name, 'a.ttf');
    assert.equal([...same].reverse().sort(F.betterFace)[0].name, 'a.ttf');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('the welcome card and the Fonts list follow the same choice of file, and the list refreshes on any font change', () => {
  const card = fs.readFileSync(new URL('../engine/welcome-card.js', SCRIPT_URL), 'utf8');
  assert.ok(card.includes('betterFace(face, list[same]) < 0'), 'the card draws with a different file than the pages');
  const panel = fs.readFileSync(new URL('../../web/components/FontsPanel.tsx', SCRIPT_URL), 'utf8');
  assert.ok(panel.includes('useEffect(() => { load(); }, [names]);'), 'a new weight of a family already listed does not show until a reload');
  assert.ok(panel.includes("data-fonts={f.used === false ? 'unused' : 'weight'}"));
});

test('a font added or taken away tells every page, which links the fonts again, OBS’s too', () => {
  const before = F.fontsVersion();
  assert.ok(F.touchFonts() > before);
  assert.equal(engine.snapshot().fontsVersion, F.fontsVersion(), 'a page connecting now is told another version');
  const http = read('../api/http.js');
  assert.ok(http.includes("if (assetKind(path.extname(name).toLowerCase()) === 'font') fontsChanged();"), 'an upload or delete does not say');
  assert.ok(http.includes("bus.emit(EVENTS.CONFIG, { key: 'fontsVersion', value: fonts.touchFonts() });"));
  assert.ok(read('../engine/index.js').includes('fontsVersion: fontsVersion(),'), 'a page that reconnects misses a change');
  const app = read('../../web/App.tsx');
  assert.ok(app.includes('if (seenFontsVersion.current != null && seenFontsVersion.current !== fontsVersion) relinkFonts(fontsVersion);'));
  assert.ok(read('../../web/hooks/useCustomFonts.ts').includes("link.href = `${base}?v=${encodeURIComponent(String(version))}`;"));
});

test('fonts come as families to every list, a zip can be sent, and moderators and OBS pages may read the list', () => {
  const http = read('../api/http.js');
  assert.ok(http.includes("const MOD_API = new Set(['GET /api/assets', 'POST /api/assets/*', 'GET /api/fonts', 'POST /api/fonts/zip']);"));
  assert.ok(http.includes("const PAGE_API = new Set(['GET /api/assets', 'GET /api/fonts']);"), 'an OBS page may now send fonts');
  assert.ok(http.includes("if (kind === 'font') entry.family = fonts.infoOfFile(config.assetsDir, f)?.family || undefined;"));
  assert.ok(http.includes("if (me?.role === 'mod' && fs.existsSync(path.join(config.assetsDir, name))) { skipped.push({ name, why: 'exists' }); continue; }"), 'a moderator’s zip replaces the streamer’s fonts');
  assert.ok(read('../../shared/layout-share.js').includes('const named = [a.family, fontFamilyName(a.name)]'), 'a shared layout leaves out the other weights');
  assert.ok(read('../../web/hooks/useCustomFonts.ts').includes('.map((a) => a.family || fontFamilyName(a.name))'));
  assert.ok(read('../engine/welcome-card.js').includes('const info = infoOfFile(config.assetsDir, file);'));
  const button = read('../../web/components/FontUploadButton.tsx');
  assert.ok(button.includes("export const FONT_FILE_TYPES = '.woff2,.woff,.ttf,.otf,.zip';") && button.includes('multiple'));
  assert.ok(read('../../web/components/views/LibraryView.tsx').includes('{!searching && !open && <FontsPanel readOnly={readOnly} t={t} />}'));
  const words = read('../../web/constants.ts');
  for (const key of ['fontsAddedLive', 'fontsLeftOut', 'fontsTitle', 'fontsAdd', 'fontsHint', 'fontsNone', 'fontsSample', 'fontsMissing', 'fontsDelete', 'fontsDeleteYes', 'fontsItalic', 'refuseFontsZipEmpty', 'refuseFontsNotZip']) {
    assert.equal(words.split(`\n    ${key}:`).length - 1, 2, `${key} is not in both languages once`);
  }
  assert.ok(!words.includes('\n    fontAdded:'), 'the words still say a reload is needed');
});

test('a small font file made to unpack to far too much is refused, not unpacked', () => {
  const big = Buffer.alloc(F.MAX_UNPACKED + 1024);
  const woff = (orig) => {
    const packed = zlib.deflateSync(big);
    const head = Buffer.alloc(64);
    head.write('wOFF', 0, 'latin1');
    head.writeUInt16BE(1, 12);
    head.write('name', 44, 'latin1');
    head.writeUInt32BE(64, 48);
    head.writeUInt32BE(packed.length, 52);
    head.writeUInt32BE(orig, 56);
    return Buffer.concat([head, packed]);
  };
  assert.throws(() => F.tablesOf(woff(big.length)), /too much/);
  // One that lies about its size stops at the size it gave.
  assert.throws(() => F.tablesOf(woff(1024 * 1024)), { code: 'ERR_BUFFER_TOO_LARGE' });
  const packed = zlib.brotliCompressSync(big, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } });
  const head = Buffer.alloc(48);
  head.write('wOF2', 0, 'latin1');
  head.writeUInt32BE(packed.length, 20);
  assert.throws(() => F.tablesOf(Buffer.concat([head, packed])), { code: 'ERR_BUFFER_TOO_LARGE' });
  assert.equal(F.readFontInfo(woff(big.length)), null, 'a page asking for the fonts would fail over it');
  const http = read('../api/http.js');
  assert.ok(http.includes('(over ? reject(tooBig()) : resolve(Buffer.concat(chunks)))'), 'a zip too big is cut off before the browser hears why');
});
