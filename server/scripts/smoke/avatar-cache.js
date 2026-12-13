/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: small kept copies of TikTok profile pictures (engine/avatar-cache.js).
 *
 * TikTok's picture links expire, so a day later the Events dock was a column
 * of broken pictures. A viewer's picture is now kept as a 64 px WebP, checked
 * again at most once a day (after midnight has passed since the last check),
 * and forgotten after a week without them.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. The harness only runs
 * plain tests, so the downloads happen up here and the tests check what came of them.
 */

import { SCRIPT_URL, assert, fs, test } from './harness.js';
import path from 'node:path';

const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const faces = await import('../../engine/avatar-cache.js');
const { pngOf } = await import('../../engine/picture-still.js');
const { config } = await import('../../config.js');
const { EXCLUDED } = await import('../../engine/backup.js');
const { collection } = await import('../../core/store.js');
const Module = (await import('wasm-webp/dist/esm/webp-wasm.js')).default;

// A 100 px square picture, as TikTok's thumbnails are.
const SQUARE = (() => {
  const px = new Uint8Array(100 * 100 * 4);
  for (let i = 0; i < px.length; i += 4) { px[i] = 200; px[i + 1] = 40; px[i + 2] = 90; px[i + 3] = 255; }
  return pngOf(px, 100, 100);
})();

/** Answer fetches here, counting them, for as long as `fn` runs. */
async function withFetch(fn) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    if (String(url).includes('expired')) return new Response('Forbidden', { status: 403 });
    return new Response(SQUARE, { status: 200, headers: { 'content-type': 'image/png' } });
  };
  try { return await fn(asked); } finally { globalThis.fetch = real; }
}
const settled = async () => {
  for (let i = 0; i < 300 && (faces._test.running.size || faces._test.waiting.length); i += 1) await new Promise((r) => setTimeout(r, 10));
};
const store = () => collection('avatar_cache', { faces: {} });

// --- the work, done before the tests ---------------------------------------

faces.initAvatarCache();

const shrunk = await faces.shrinkFace(SQUARE);
const shrunkFrames = (await Module()).decodeAnimation(new Uint8Array(shrunk), true);
const shrunkFirst = shrunkFrames.get ? shrunkFrames.get(0) : shrunkFrames[0];
const notAPicture = await faces.shrinkFace(Buffer.from('<html>not a picture</html>'));

const LINK = 'https://p16-sign.tiktokcdn.com/kiko~100x100.webp?x-expires=1';
const seen = await withFetch(async (asked) => {
  const r = {};
  r.first = faces.faceFor('tiktok', 'kiko.plays', LINK);
  await settled();
  r.askedFirst = [...asked];
  r.kept = faces.faceFor('tiktok', 'kiko.plays', LINK);
  r.entry = { ...store().get().faces['tiktok:kiko.plays'] };
  r.onDisk = fs.existsSync(path.join(config.assetsDir, 'faces', r.entry.file));
  // Seen again the same day.
  faces.faceFor('tiktok', 'kiko.plays', LINK);
  await settled();
  r.askedSameDay = asked.length;
  // Last checked before midnight.
  store().get().faces['tiktok:kiko.plays'].checkedAt = faces.lastMidnight() - 60 * 1000;
  r.beforeRefresh = faces.faceFor('tiktok', 'kiko.plays', LINK);
  await settled();
  r.askedNextDay = asked.length;
  r.afterRefresh = faces.faceFor('tiktok', 'kiko.plays', LINK);
  return r;
});

const refused = await withFetch(async (asked) => {
  const r = {};
  r.http = faces.faceFor('tiktok', 'plain.http', 'http://example.com/a.png');
  r.noId = faces.faceFor('tiktok', null, 'https://p16.tiktokcdn.com/b.webp');
  await settled();
  r.asked = [...asked];
  return r;
});

const gone = await withFetch(async (asked) => {
  const link = 'https://p16-sign.tiktokcdn.com/expired~100x100.webp';
  for (let i = 0; i < 3; i += 1) { faces.faceFor('tiktok', 'gone.viewer', link); await settled(); }
  const sameDay = asked.length;
  faces._test.failed.set('tiktok:gone.viewer', faces.lastMidnight() - 60 * 1000);
  faces.faceFor('tiktok', 'gone.viewer', link);
  await settled();
  return { sameDay, nextDay: asked.length, shown: faces.faceFor('tiktok', 'gone.viewer', link) };
});

// --- the tests ----------------------------------------------------------------

test('a picture is checked again only once midnight has passed since its last check', () => {
  const at = (s) => new Date(s).getTime();
  assert.equal(faces.lastMidnight(at('2026-12-06T18:30:00')), at('2026-12-06T00:00:00'));
  assert.equal(faces.dueAgain(at('2026-12-05T23:59:00'), at('2026-12-06T00:01:00')), true, 'a new day did not check again');
  assert.equal(faces.dueAgain(at('2026-12-06T00:05:00'), at('2026-12-06T23:50:00')), false, 'checked twice in one day');
  assert.equal(faces.dueAgain(0), true, 'never checked counts as due');
});

test('the kept copy is a 64 px WebP of a couple of KB, and anything that is not a picture is refused', () => {
  assert.equal(shrunk.toString('latin1', 0, 4), 'RIFF');
  assert.equal(shrunk.toString('latin1', 8, 12), 'WEBP');
  assert.ok(shrunk.length < 4096, `the copy is ${shrunk.length} bytes, not tiny`);
  assert.deepEqual([shrunkFirst.width, shrunkFirst.height], [faces.FACE_PX, faces.FACE_PX]);
  assert.equal(notAPicture, null);
});

test('the first time a TikTok viewer is seen their link is used while a copy is made; after that, the copy', () => {
  assert.equal(seen.first, LINK, 'nothing to show until the copy is there');
  assert.deepEqual(seen.askedFirst, [LINK]);
  assert.match(seen.kept, /^\/media\/faces\/tiktok-[0-9a-f]{16}\.webp\?v=\d+$/);
  assert.ok(seen.onDisk, 'the copy is not on disk');
});

test('seen again the same day it is not fetched; seen after midnight it is checked once more, under a new address', () => {
  assert.equal(seen.askedSameDay, 1, 'fetched again on the same day');
  assert.equal(seen.askedNextDay, 2, 'not checked after midnight');
  assert.notEqual(seen.afterRefresh, seen.beforeRefresh, 'a refreshed picture keeps the old address, so pages show the old one');
});

test('a link that is not https, or a viewer with no id, is never fetched', () => {
  assert.equal(refused.http, 'http://example.com/a.png');
  assert.equal(refused.noId, 'https://p16.tiktokcdn.com/b.webp');
  assert.deepEqual(refused.asked, []);
});

test('a link that no longer works is tried once a day, not with every message', () => {
  assert.equal(gone.sameDay, 1, `a dead link was fetched ${gone.sameDay} times in one day`);
  assert.equal(gone.nextDay, 2, 'not tried again after midnight');
  assert.equal(gone.shown, 'https://p16-sign.tiktokcdn.com/expired~100x100.webp', 'with no copy, the link it came with is shown');
});

test('chat and events saved with an old link are sent with the kept copy', () => {
  const kept = faces.keptFace('tiktok', 'kiko.plays');
  assert.ok(kept);
  const event = { platform: 'tiktok', type: 'tiktok_gift', avatar: 'https://expired', data: { userId: 'kiko.plays' } };
  assert.equal(faces.withKeptFace(event).avatar, kept);
  assert.equal(faces.withKeptFace({ platform: 'tiktok', userId: 'kiko.plays', avatar: 'https://expired' }).avatar, kept);
  const twitch = { platform: 'twitch', userId: 'kiko.plays', avatar: 'https://twitch' };
  assert.equal(faces.withKeptFace(twitch), twitch, 'another platform’s picture was touched');
  const src = read('../engine/index.js');
  assert.ok(src.includes('eventHistory: db.history.get().map(withKeptFace),') && src.includes('recentChat: db.recentChat.get().map(withKeptFace),') && src.includes('viewerEvents: db.viewerEvents.get().map(withKeptFace),'));
});

test('a viewer unseen for a week is forgotten, picture and all', () => {
  const entry = store().get().faces['tiktok:kiko.plays'];
  const file = path.join(config.assetsDir, 'faces', entry.file);
  faces.trim(Date.now() + 6 * 24 * 60 * 60 * 1000);
  assert.ok(store().get().faces['tiktok:kiko.plays'], 'forgotten after six days');
  faces.trim(Date.now() + 8 * 24 * 60 * 60 * 1000);
  assert.ok(!store().get().faces['tiktok:kiko.plays'], 'kept after eight days unseen');
  assert.equal(faces.keptFace('tiktok', 'kiko.plays'), null);
  fs.rmSync(file, { force: true }); // the delete is fire-and-forget; leave nothing behind either way
});

test('TikTok hands on the kept copy for chat and every event, the copies stay out of backups and uploads, and a dead link shows the event’s icon', () => {
  const tiktok = read('../platforms/tiktok.js');
  assert.ok(tiktok.includes("const avatarOf = (d) => faceFor('tiktok', idOf(d),"));
  // Every event says who, so a saved one can find its copy.
  for (const type of ['tiktok_share', 'tiktok_sub', 'tiktok_follow']) {
    const at = tiktok.indexOf(`type: '${type}'`);
    assert.ok(tiktok.slice(at, at + 200).includes('userId: idOf(d)'), `${type} does not say who`);
  }
  assert.ok(EXCLUDED.includes('avatar_cache'), 'the copies would ride along in a backup');
  assert.ok(read('../engine/index.js').includes('initAvatarCache();'));
  const feed = read('../../web/components/EventFeed.tsx');
  assert.ok(feed.includes('e.avatar && !broken[e.avatar]') && feed.includes('onError={() => setBroken('), 'a dead picture shows as broken');
});
