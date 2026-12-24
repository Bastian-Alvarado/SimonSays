/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: copies kept somewhere else (engine/away-backup.js) — one file
 * with the data and the uploads and no sign-in in it, in a folder and in the
 * streamer's own Google Drive (a pretend one, here), the old ones cleared
 * without touching anything else, and one brought back as a backup to be put
 * back, with this device's sign-ins kept.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { SCRIPT_URL, assert, fs, test } from './harness.js';

const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const { config } = await import('../../config.js');
const away = await import('../../engine/away-backup.js');
const drive = await import('../../platforms/google-drive.js');
const backups = await import('../../engine/auto-backups.js');
const { collection, flushAll } = await import('../../core/store.js');
const { readTarGz, unpackTarGz, writeTarGz, packTarGz } = await import('../../core/tar.js');
const { MANIFEST, EXCLUDED } = await import('../../engine/backup.js');
const { mayAsk } = await import('../../api/ws.js');
const { fromThisAddress } = await import('../../api/auth.js');
const { C2S } = await import('../../../shared/protocol.js');
const code = async (fn) => { try { await fn(); return ''; } catch (err) { return err.code || err.message; } };
const until = async (ok, ms = 8000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => { setTimeout(r, 15); }); return ok(); };

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'simonsays-away-'));
const R = {};
let live = false;
away.initAwayBackup({ obsService: { getStatus: () => ({ streamStatus: { active: live } }) } });
away.stopAwayBackup();

// ---- what is in one: a sign-in planted in every place there is one
const PLANTED = 'planted-not-a-real-key';
const planted = [];
for (const { name, strip } of MANIFEST.filter((e) => e.strip)) {
  const c = collection(name, {});
  planted.push([c, structuredClone(c.get())]);
  c.set({ ...c.get(), ...Object.fromEntries(strip.map((k) => [k, PLANTED])), kept: 'yes' });
}
for (const name of ['spotify_tokens', 'youtube_tokens', 'tips_keys']) {
  const c = collection(name, {});
  planted.push([c, structuredClone(c.get())]);
  c.set({ ...c.get(), refreshToken: PLANTED });
}
fs.writeFileSync(path.join(config.dataDir, 'auth_secrets.json.corrupt.1'), PLANTED);
fs.mkdirSync(config.assetsDir, { recursive: true });
const longName = `${'a'.repeat(112)}.png`;
const big = Buffer.alloc(300_000, 7);
fs.writeFileSync(path.join(config.assetsDir, 'away-logo.png'), big);
fs.writeFileSync(path.join(config.assetsDir, longName), 'long');
fs.writeFileSync(path.join(config.assetsDir, 'banner-text-x.png'), 'drawn');
fs.writeFileSync(path.join(config.assetsDir, 'notes.txt'), 'not an upload');
const copy = await away.makeCopy({ fresh: 0 });
const [again, twin] = await Promise.all([away.makeCopy(), away.makeCopy()]);
const inside = path.join(scratch, 'inside');
fs.mkdirSync(inside);
const seen = [];
await readTarGz(fs.createReadStream(copy.file), (p) => { seen.push(p); return path.join(inside, p.replace(/\//g, '__')); });
const all = fs.readdirSync(inside).map((f) => fs.readFileSync(path.join(inside, f), 'latin1')).join('\n');

test('a copy has the data and the uploads, and not one sign-in', () => {
  assert.ok(away.isCopy(copy.name) && copy.bytes > 0);
  assert.deepEqual([again.name, twin.file], [copy.name, copy.file], 'made again a moment later');
  for (const p of ['simonsays-copy.json', 'data/commands.json', 'data/twitch_credentials.json', 'assets/away-logo.png', `assets/${longName}`]) assert.ok(seen.includes(p), p);
  assert.ok(!all.includes(PLANTED), 'a key is in it');
  assert.equal(JSON.parse(fs.readFileSync(path.join(inside, 'data__twitch_credentials.json'))).kept, 'yes');
  assert.ok(fs.readFileSync(path.join(inside, 'assets__away-logo.png')).equals(big));
  for (const p of ['data/recent_chat.json', 'data/auth_settings.json', 'data/mod_activity.json', 'data/avatar_cache.json', 'data/away_backup.json', 'data/community_settings.json', 'assets/banner-text-x.png', 'assets/notes.txt']) assert.ok(!seen.includes(p), p);
  // Whatever holds only keys, by its name: never one added later and forgotten here.
  for (const name of EXCLUDED.filter((n) => /token|key|secret|session/.test(n) && n !== 'stream_sessions')) assert.ok(away.LEFT_OUT.has(name), name);
});

// ---- a folder
const mine = away.awayState().install;
const theirs = 'SimonSays-copy-2019-01-01-0300-ffffff.tar.gz';
const usb = path.join(scratch, 'usb');
fs.mkdirSync(usb);
const oldOnes = [1, 2, 3, 4, 5, 6].map((d) => `SimonSays-copy-2020-01-0${d}-0300-${mine}.tar.gz`);
for (const n of [...oldOnes, theirs, 'wedding.tar.gz', 'SimonSays-copy-mine.tar.gz']) fs.writeFileSync(path.join(usb, n), 'x');
R.wrong = [await code(() => away.control({ op: 'folder', on: true, path: 'here' })), await code(() => away.control({ op: 'folder', on: true, path: path.join(scratch, 'nope') })), await code(() => away.control({ op: 'folder', on: true, path: config.dataDir })), await code(() => away.send('folder')), await code(() => away.control({ op: 'send', place: 'moon' }))];
await away.control({ op: 'set', keep: 3 });
await away.control({ op: 'folder', on: true, path: `"${usb}"` });
await until(() => away.awayState().last.folder?.ok);
R.folder = fs.readdirSync(usb).sort();
R.lastFolder = away.awayState().last.folder;
// Its drive taken out, some days ago.
fs.renameSync(usb, `${usb}-away`);
R.gone = await code(() => away.send('folder'));
R.worryNow = away.worry();
R.worryLater = away.worry(undefined, Date.now() + 5 * 86_400_000);
fs.renameSync(`${usb}-away`, usb);

test('in a folder: tried at once, the newest kept, and nothing else in it touched', () => {
  assert.deepEqual(R.wrong, ['away_folder_missing', 'away_folder_missing', 'away_folder_inside', 'away_not_on', 'away_not_on']);
  assert.deepEqual(R.folder, [...oldOnes.slice(-2), copy.name, theirs, 'SimonSays-copy-mine.tar.gz', 'wedding.tar.gz'].sort());
  assert.equal(R.lastFolder.name, copy.name);
  assert.equal(R.gone, 'away_folder_missing');
  assert.equal(R.worryNow, null, 'one missed is not worth a word');
  assert.deepEqual(R.worryLater, { place: 'folder', code: 'away_folder_missing' });
});

// ---- Google Drive, a pretend one
const G = { files: new Map(), up: null, n: 0, tokens: 0, fail: '', drop: 0, asked: [] };
const google = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const say = (status, json, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(json === null ? '' : JSON.stringify(json)); };
    G.asked.push(`${req.method} ${url.pathname}`);
    if (url.pathname === '/token') {
      const q = new URLSearchParams(body.toString());
      if (G.fail === 'signin') return say(400, { error: 'invalid_grant' });
      if (q.get('code') === 'unticked') return say(200, { access_token: 'a', refresh_token: 'r', scope: 'openid' });
      G.tokens += 1;
      return say(200, { access_token: `a${G.tokens}`, refresh_token: q.get('code') ? 'r' : undefined, expires_in: 3600, scope: drive.DRIVE_SCOPE });
    }
    if (!/^Bearer a\d+$/.test(req.headers.authorization || '')) return say(401, {});
    if (G.fail === 'off') return say(403, { error: { message: 'Google Drive API has not been used in project 1 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }] } });
    if (G.fail === 'full' && url.pathname.startsWith('/upload')) return say(403, { error: { message: 'full', errors: [{ reason: 'storageQuotaExceeded' }] } });
    if (url.pathname === '/upload/files') {
      G.up = { ...JSON.parse(body), size: Number(req.headers['x-upload-content-length']), data: Buffer.alloc(0) };
      return say(200, null, { Location: `http://127.0.0.1:${google.address().port}/session` });
    }
    if (url.pathname === '/session') {
      const asks = /^bytes \*/.test(req.headers['content-range']);
      // The second piece is lost on the way, once: only half of it arrived.
      if (!asks && G.drop && G.up.data.length) { G.drop -= 1; G.up.data = Buffer.concat([G.up.data, body.subarray(0, 100)]); return say(503, {}); }
      if (!asks) {
        assert.equal(Number(/^bytes (\d+)-/.exec(req.headers['content-range'])[1]), G.up.data.length, 'sent from the wrong place');
        G.up.data = Buffer.concat([G.up.data, body]);
      }
      if (G.up.data.length < G.up.size) return say(308, null, G.up.data.length ? { Range: `bytes=0-${G.up.data.length - 1}` } : {});
      const id = `f${(G.n += 1)}`;
      G.files.set(id, { id, name: G.up.name, parents: G.up.parents, data: G.up.data, createdTime: new Date(Date.now() + G.n).toISOString() });
      return say(200, { id });
    }
    const id = /^\/files\/(.+)$/.exec(url.pathname)?.[1];
    if (id) {
      const f = G.files.get(id);
      if (!f) return say(404, {});
      if (req.method === 'DELETE') { G.files.delete(id); return say(204, null); }
      if (url.searchParams.get('alt') === 'media') { res.writeHead(200); return res.end(f.data); }
      return say(200, { id, trashed: false });
    }
    if (req.method === 'POST') { const f = { id: 'folder1', ...JSON.parse(body), folder: true }; G.files.set(f.id, f); return say(200, { id: f.id }); }
    const q = url.searchParams.get('q');
    const list = [...G.files.values()].filter((f) => (q.includes('mimeType') ? f.folder : !f.folder && q.includes(`'${f.parents?.[0]}' in parents`)));
    return say(200, { files: list.reverse().map((f) => ({ id: f.id, name: f.name, size: String(f.data?.length || 0), createdTime: f.createdTime })) });
  });
});
await new Promise((r) => { google.listen(0, '127.0.0.1', r); });
const base = `http://127.0.0.1:${google.address().port}`;
drive.setDriveForTests({ auth: `${base}/token`, api: base, upload: `${base}/upload` });
const begin = async () => (await away.control({ op: 'drive_begin' })).state;
const yt = collection('youtube_settings', {});
const ytWas = structuredClone(yt.get());
yt.set({ ...ytWas, clientId: '', clientSecret: '' });
R.noApp = [away.awayState().drive.app, await code(async () => away.control({ op: 'drive_code', code: 'c', state: await begin() }))];
yt.set({ ...ytWas, clientId: 'id', clientSecret: 'secret' });
R.unticked = await code(async () => away.control({ op: 'drive_code', code: 'unticked', state: await begin() }));
R.forged = [await code(() => away.control({ op: 'drive_code', code: 'c', state: 'drive' })), await code(async () => { await begin(); return away.control({ op: 'drive_code', code: 'c', state: 'drive.other' }); })];
G.files.set('folder1', { id: 'folder1', folder: true });
for (let i = 0; i < 4; i += 1) G.files.set(`old${i}`, { id: `old${i}`, name: oldOnes[i], parents: ['folder1'], data: Buffer.from('x') });
G.files.set('mine', { id: 'mine', name: 'mine.txt', parents: ['folder1'], data: Buffer.from('x') });
// Another device's is there: connected, shown, and nothing sent yet.
G.files.set('theirs', { id: 'theirs', name: theirs, parents: ['folder1'], data: Buffer.from('x') });
R.found = (await away.control({ op: 'drive_code', code: 'c', redirectUri: 'http://x/', state: await begin() })).last.drive.found;
await new Promise((r) => { setTimeout(r, 60); });
R.quiet = [Boolean(G.up), (await away.control({ op: 'drive_list' })).copies.map((c) => [c.name, c.other])];
G.files.delete('theirs');
await away.control({ op: 'drive_code', code: 'c', redirectUri: 'http://x/', state: await begin() });
await until(() => away.awayState().last.drive?.ok || away.awayState().last.drive?.code);
R.drive = [away.awayState().last.drive.code, [...G.files.values()].filter((f) => !f.folder).map((f) => f.name).sort()];
G.files.set('theirs', { id: 'theirs', name: theirs, parents: ['folder1'], data: Buffer.from('x') });
// Pressed again and again: there once, and the older ones still there.
for (let i = 0; i < 4; i += 1) await away.send('drive');
R.pressed = [...G.files.values()].filter((f) => !f.folder).map((f) => f.name).sort();
R.sent = [...G.files.values()].find((f) => f.name === copy.name)?.data.equals(fs.readFileSync(copy.file));
// In pieces, with one lost half way.
G.drop = 1;
const lumpy = path.join(scratch, 'lumpy');
fs.writeFileSync(lumpy, Buffer.from(Array.from({ length: 900 }, (_, i) => i % 251)));
const parts = [];
const lumpyId = await drive.upload(lumpy, 'lumpy', { piece: 300, waitMs: 1, onSent: (n) => parts.push(n) });
R.lumpy = [G.files.get(lumpyId).data.equals(fs.readFileSync(lumpy)), parts];
G.files.delete(lumpyId);
R.stopped = await code(() => drive.upload(lumpy, 'x', { piece: 300, stop: () => true }));
for (const [id, f] of G.files) if (f.name === copy.name) G.files.delete(id);
for (const f of ['full', 'off']) { G.fail = f; R[f] = [await code(() => away.send('drive')), away.worry()?.code]; }
G.fail = 'signin';
const tok = collection('drive_tokens', {});
tok.set({ ...tok.get(), expiresAt: 0 });
R.ended = [await code(() => away.send('drive')), away.worry()];
G.fail = '';

test('in Google Drive: into the folder it made, in pieces that survive a lost one, the old cleared and nothing else', () => {
  assert.deepEqual(R.noApp, [false, 'drive_no_app']);
  assert.equal(R.unticked, 'drive_not_allowed');
  assert.deepEqual(R.drive, ['', [copy.name, oldOnes[2], oldOnes[3], 'mine.txt'].sort()]);
  assert.deepEqual(R.forged, ['drive_not_begun', 'drive_not_begun'], 'a link with somebody else’s code connected their Drive');
  assert.deepEqual([R.found, R.quiet[0]], [true, false]);
  assert.ok(R.quiet[1].length === 5 && R.quiet[1].every(([n, other]) => other === (n === theirs)));
  assert.deepEqual(R.pressed, [theirs, ...R.drive[1]].sort());
  assert.equal(R.sent, true);
  assert.equal(R.lumpy[0], true, 'what arrived is not what was sent');
  assert.deepEqual(R.lumpy[1], [300, 700, 900], 'it went on from what Google had');
  assert.equal(R.stopped, 'away_live');
  assert.deepEqual([R.full, R.off], [['drive_full', 'drive_full'], ['drive_api_off', 'drive_api_off']]);
  assert.deepEqual(R.ended, ['drive_signin', { place: 'drive', code: 'drive_signin' }]);
  const src = read('../platforms/google-drive.js');
  assert.ok(!src.includes('/revoke'), 'signing out would take YouTube with it');
});

// ---- when
const night = new Date(2026, 5, 10, 4, 0).getTime();
const evening = new Date(2026, 5, 10, 20, 0).getTime();
const H = 3_600_000;
live = true;
const askedBefore = G.asked.length;
await away.tick(Date.now() + 10 * 86_400_000);
R.whileLive = G.asked.length - askedBefore;
live = false;

test('once a day or a week, at night when it can, never while live, and not again at once after a failure', () => {
  const due = (ok, now, every = 1, tried = ok) => away.isDue({ ok, tried }, every, now);
  assert.deepEqual([due(night - 13 * H, night), due(night - 5 * H, night), due(evening - 13 * H, evening), due(evening - 24 * H, evening)], [true, false, false, true]);
  assert.deepEqual([due(evening - 3 * 24 * H, evening, 7), due(evening - 7 * 24 * H, evening, 7), away.isDue(undefined, 1, evening)], [false, true, true]);
  assert.equal(due(0, evening, 1, evening - H / 2), false);
  assert.equal(R.whileLive, 0);
});

// ---- brought back
tok.set({ ...tok.get(), expiresAt: Date.now() + H });
G.files.set('again', { id: 'again', name: copy.name, parents: ['folder1'], data: fs.readFileSync(copy.file) });
const listed = await away.control({ op: 'drive_list' }).catch((err) => err);
R.coming = [(await away.control({ op: 'drive_get', id: listed.copies.find((c) => c.name === copy.name).id })).fetching, await code(() => away.control({ op: 'drive_get', id: 'x' }))];
await until(() => { const f = away.awayState().last.fetch; return !away.awayState().fetching && (f?.got || f?.code); });
R.got = away.awayState().last.fetch;
const back = path.join(backups.backupsDir(), R.got.got || 'none');
const one = backups.listBackups().find((b) => b.name === R.got.got);
R.notYet = fs.existsSync(path.join(back, 'data', 'youtube_tokens.json'));
fs.rmSync(path.join(back, 'data', 'obs_credentials.json'), { force: true });
// Put back: the uploads missing here come, the ones here stay.
fs.rmSync(path.join(config.assetsDir, 'away-logo.png'));
fs.writeFileSync(path.join(config.assetsDir, longName), 'changed since');
const env = [process.env.SIMONSAYS_ROOT, process.env.SIMONSAYS_LAUNCHER];
process.env.SIMONSAYS_ROOT = path.dirname(config.dataDir);
process.env.SIMONSAYS_LAUNCHER = '2';
const restarts = [];
backups.initAutoBackups({ restarter: (c) => restarts.push(c) });
backups.stopAutoBackups();
backups.restoreBackup(R.got.got);
R.ownKept = [JSON.parse(fs.readFileSync(path.join(back, 'data', 'twitch_credentials.json'))).accessToken, JSON.parse(fs.readFileSync(path.join(back, 'data', 'youtube_tokens.json'))).refreshToken, JSON.parse(fs.readFileSync(path.join(back, 'data', 'obs_credentials.json'))).password];
await until(() => restarts.length, 2000);
fs.rmSync(path.join(path.dirname(config.dataDir), 'restore.json'), { force: true });
[process.env.SIMONSAYS_ROOT, process.env.SIMONSAYS_LAUNCHER] = env;
for (const [i, k] of ['SIMONSAYS_ROOT', 'SIMONSAYS_LAUNCHER'].entries()) if (env[i] === undefined) delete process.env[k];
R.uploads = [fs.readFileSync(path.join(config.assetsDir, 'away-logo.png')).equals(big), fs.readFileSync(path.join(config.assetsDir, longName), 'utf8')];
// What is not a copy, or a copy made to do harm.
const bring = (gz) => code(() => away.bringBack(Readable.from([gz])));
const whole = fs.readFileSync(copy.file);
const said = { path: 'simonsays-copy.json', data: '{"kind":"simonsays-copy","at":1}' };
const listBefore = backups.listBackups().length;
R.bad = [await bring(Buffer.from('hello')), await bring(whole.subarray(0, whole.length - 5000)), await bring(packTarGz([said])), await bring(packTarGz([{ path: 'data/commands.json', data: '[]' }]))];
R.left = backups.listBackups().length - listBefore;
// Closed in the middle of one: no backup in the list, and gone at the next start.
const half = path.join(backups.backupsDir(), 'bringing-away-x');
fs.mkdirSync(path.join(half, 'data'), { recursive: true });
fs.writeFileSync(path.join(half, 'data', 'commands.json'), '[]');
R.half = backups.listBackups().some((b) => b.name.includes('bringing'));
away.initAwayBackup({}); away.stopAwayBackup();
R.halfGone = !fs.existsSync(half);
const evil = await away.bringBack(Readable.from([packTarGz([said, { path: 'data/commands.json', data: '[]' }, { path: 'data/auth_secrets.json', data: '{"owner":"theirs"}' }, { path: 'data/tags/x.txt', data: 'x' }, { path: 'assets/run.html', data: 'x' }, { path: 'start.js', data: 'x' }])]));
R.evil = [fs.readdirSync(path.join(backups.backupsDir(), evil, 'assets')), fs.existsSync(path.join(backups.backupsDir(), evil, 'data', 'auth_secrets.json'))];

test('brought back, it is one more backup to put back, with the sign-ins of this device and the uploads it lacks', () => {
  assert.ok(one && one.kind === 'away' && one.restorable, JSON.stringify(R.got));
  assert.deepEqual(R.coming, [true, 'backup_busy'], 'the screen is not told it is on its way');
  assert.deepEqual([R.notYet, ...R.ownKept], [false, PLANTED, PLANTED, PLANTED]);
  assert.deepEqual(R.uploads, [true, 'changed since']);
  assert.equal(restarts.length, 1);
  assert.deepEqual(R.bad, ['away_not_copy', 'away_not_copy', 'away_not_copy', 'away_not_copy']);
  assert.equal(R.left, 0, 'half of one was left in the list');
  assert.deepEqual([R.half, R.halfGone, away.awayState().install], [false, true, mine]);
  assert.deepEqual(R.evil, [[], false]);
});

// ---- the format, on its own
const tarFile = path.join(scratch, 't.tar.gz');
await writeTarGz(tarFile, [{ path: 'a', read: async () => Buffer.from('1') }, { path: 'gone', read: async () => null }, { path: 'b/c', read: async () => Buffer.alloc(0) }, { path: 'd', read: async () => Buffer.alloc(1024, 1) }]);
const short = unpackTarGz(fs.readFileSync(tarFile));
R.climb = await code(() => readTarGz(Readable.from([(() => { const g = packTarGz([{ path: 'x/yy/z', data: 'x' }]); return g; })()]), (p) => (p === 'x/yy/z' ? null : 'never')));
R.bomb = await code(() => readTarGz(fs.createReadStream(tarFile), () => null, { max: 1000 }));

test('the file is an ordinary .tar.gz, and one that unpacks into too much is refused', () => {
  assert.deepEqual(short.map((e) => [e.path, e.data.length]), [['a', 1], ['b/c', 0], ['d', 1024]]);
  assert.deepEqual([R.climb, R.bomb], ['', 'it unpacks into more than it may']);
});

// ---- the computers, and who may
await away.control({ op: 'kept', id: 'pc', name: 'Chrome, Windows' });
await away.control({ op: 'kept', id: 'pc', name: 'Chrome, Windows' });
R.computers = away.awayState().computers.map((c) => c.id);
await away.control({ op: 'unkept', id: 'pc' });
await away.control({ op: 'drive_out' });
R.out = [drive.connected(), away.awayState().drive.on, away.worry()];
await away.control({ op: 'folder', on: false, path: '' });

test('only the streamer has them, another website cannot fetch one, and a page is told nothing', () => {
  assert.deepEqual(R.computers, ['pc']);
  assert.deepEqual(R.out, [false, false, null]);
  const may = (role) => Boolean(mayAsk({ role, userId: '1' }, C2S.AWAY_BACKUP, { op: 'state' }));
  assert.deepEqual([may('owner'), may('mod'), may('page')], [true, false, false]);
  const from = (origin) => fromThisAddress({ headers: { host: '192.168.1.5:8081', ...(origin ? { origin } : {}) } });
  assert.deepEqual([from(''), from('http://192.168.1.5:8081'), from('https://evil.example')], [true, true, false]);
  const api = read('../api/http.js');
  assert.equal((api.match(/auth\.fromThisAddress\(req\)/g) || []).length, 2);
  assert.ok(!/MOD_API = new Set\([^)]*copy/.test(api) && !/PAGE_API = new Set\([^)]*copy/.test(api));
  assert.ok(/PAGE_HIDDEN = \[[^\]]*'awayBackup'/.test(read('../api/ws.js')));
  assert.deepEqual(Object.keys(away.snapshot().awayBackup).sort(), ['every', 'keep', 'worry']);
  assert.ok(EXCLUDED.includes('drive_tokens') && EXCLUDED.includes('away_backup'));
});

// As it was.
google.close();
google.closeAllConnections?.();
yt.set(ytWas);
for (const [c, v] of planted) if (c.name !== 'youtube_settings') c.set(v);
flushAll();
for (const n of ['away-logo.png', longName, 'banner-text-x.png', 'notes.txt']) fs.rmSync(path.join(config.assetsDir, n), { force: true });
fs.rmSync(path.join(config.dataDir, 'auth_secrets.json.corrupt.1'), { force: true });
for (const n of [R.got.got, evil, 'copies']) if (n) fs.rmSync(path.join(backups.backupsDir(), n), { recursive: true, force: true });
fs.rmSync(scratch, { recursive: true, force: true });
