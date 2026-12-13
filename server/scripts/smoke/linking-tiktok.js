/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: a TikTok account to link by hand — the people seen on this
 * channel's TikTok, searched by name or @handle, and an @handle looked up on
 * TikTok (answered here; nothing is asked of the real one).
 *
 * Runs in order with the other feature files, through scripts/smoke.js.
 */

import { SCRIPT_URL, assert, bus, EVENTS, fs, normaliseChat, test } from './harness.js';

const roleSync = await import('../../engine/role-sync.js');
const lookup = await import('../../platforms/tiktok-lookup.js');
const leveling = await import('../../leveling/index.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const say = async (userId, user) => {
  bus.emit(EVENTS.CHAT, normaliseChat({ platform: 'tiktok', user, userId, msg: 'hola' }));
  await wait(15);
};
await say('zq.luna_01', '\u{1D4DB}\u{1D4FE}\u{1D4F7}\u{1D4EA} Zq');
await say('zq_other', 'José Zqluna');
await say('zqlast', 'Zq Final');

const asked = [];
const restore = lookup._test.answerWith(async (url) => {
  asked.push(url);
  if (url.endsWith('@zqreal')) return new Response(JSON.stringify({ author_url: 'https://www.tiktok.com/@zqreal', author_name: 'Zq Real' }), { status: 200 });
  if (url.endsWith('@zqdown')) throw new Error('no network');
  if (url.endsWith('@zqbusy')) return new Response('', { status: 429 });
  return new Response('{"code":400}', { status: 400 });
});
const all = await roleSync.findTiktok('');
const fancy = await roleSync.findTiktok('LUNA');
const accent = await roleSync.findTiktok('jose zq');
const byHandle = await roleSync.findTiktok('@zq.luna_01');
const askedWhileListing = asked.length;
const seenHere = await roleSync.findTiktok('@ZQ.Luna_01', { check: true });
const askedForSeen = asked.length;
const real = await roleSync.findTiktok('https://www.tiktok.com/@ZqReal?lang=es', { check: true });
const missing = await roleSync.findTiktok('zqnobody', { check: true });
const down = await roleSync.findTiktok('zqdown', { check: true });
const busy = await roleSync.findTiktok('zqbusy', { check: true });
const bad = await roleSync.findTiktok('two words', { check: true });
restore();

// Linked by hand with capitals, then they chat: the same person.
await roleSync.addAccount({ to: 'tiktok:zqlast', platform: 'tiktok', platformId: '@ZqReal', platformName: 'Zq Real' });
const accounts = leveling.getAccounts();
const linkedSame = accounts['tiktok:zqreal'] && accounts['tiktok:zqreal'] === accounts['tiktok:zqlast'];
const noCapitalKey = !accounts['tiktok:ZqReal'];
roleSync.unlink('tiktok:zqreal');

test('people seen on TikTok are found by name or @handle, fancy letters and accents aside, the last around first', () => {
  const ids = (r) => r.seen.map((p) => p.id);
  assert.equal(ids(all)[0], 'zqlast', ids(all).slice(0, 4).join());
  assert.ok(all.total >= 3 && all.seen.length <= 40);
  assert.deepEqual(ids(fancy).filter((id) => id.startsWith('zq')), ['zq.luna_01', 'zq_other'], 'a name that starts with it does not come first');
  assert.deepEqual(ids(accent), ['zq_other']);
  assert.equal(ids(byHandle)[0], 'zq.luna_01');
  assert.equal(askedWhileListing, 0, 'typing asked TikTok');
});

test('a TikTok @handle is checked there, whoever was seen here is not asked about, and no answer is not a no', () => {
  assert.deepEqual([seenHere.state, seenHere.found.id], ['found', 'zq.luna_01']);
  assert.equal(askedForSeen, 0);
  assert.deepEqual([real.state, real.found], ['found', { id: 'zqreal', name: 'Zq Real', avatar: '' }]);
  assert.equal(missing.state, 'missing');
  assert.equal(down.state, 'unchecked');
  assert.equal(busy.state, 'unchecked');
  assert.equal(bad.state, 'bad');
  assert.equal(lookup.handleIn('https://www.tiktok.com/@Ana.TT/video/1'), 'ana.tt');
});

test('a TikTok account linked with capitals is the one its chat comes from', () => {
  assert.ok(linkedSame && noCapitalKey);
  const view = read('../../web/components/views/RoleManagementView.tsx');
  for (const part of ['data-link-tiktok-people', 'data-link-tiktok-said', 'data-link-tiktok-anyway', 'findTiktok(manualLinkTwitchUser, true)']) assert.ok(view.includes(part), part);
  assert.ok(read('../api/ws.js').includes("op === 'find_tiktok'"));
});
