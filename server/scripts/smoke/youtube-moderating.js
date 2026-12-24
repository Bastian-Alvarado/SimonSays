/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: moderating YouTube's live chat from a message in the dock:
 * deleting it, timing its sender out, banning them and lifting that ban, each
 * out of the day's allowance. YouTube is played by a stand-in.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After youtube-send.js.
 */

import { SCRIPT_URL, assert, bus, collection, EVENTS, fs, test } from './harness.js';
import { control } from '../../engine/twitch-mod.js';
import * as activity from '../../engine/mod-activity.js';

const yt = await import('../../platforms/youtube.js');
const tokens = collection('youtube_tokens', {});
const usage = collection('youtube_usage', { day: '', units: 0 });
const bans = collection('youtube_bans', []);

const asked = [];
let refuse = null;
const realFetch = globalThis.fetch;
const reply = (body, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const method = init.method || 'GET';
  if (method !== 'GET') {
    asked.push({ method, path: u.split('/youtube/v3')[1], body: init.body ? JSON.parse(init.body) : null });
    if (refuse) return reply({ error: { code: refuse.status, message: 'no', errors: [{ reason: refuse.reason }] } }, refuse.status);
    return method === 'DELETE' ? reply(null, 204) : reply({ id: `ban${asked.length}` });
  }
  if (u.includes('/channels?')) return reply({ items: [{ snippet: { title: 'I_Am_Streamer', thumbnails: {} } }] });
  if (u.includes('/liveBroadcasts?') && u.includes('broadcastStatus=active')) return reply({ items: [{ id: 'vid1', snippet: { liveChatId: 'chat1' } }] });
  if (u.includes('/liveChat/messages?')) return reply({ items: [], nextPageToken: 'p1', pollingIntervalMillis: 60_000 });
  if (u.includes('/videos?')) return reply({ items: [{ snippet: { categoryId: '20' }, liveStreamingDetails: { concurrentViewers: '3' } }] });
  return reply({ items: [] });
};
const gone = [];
const banned = [];
const onGone = (d) => { if (d.platform === 'youtube') gone.push(d); };
const onBan = (d) => { if (d.platform === 'youtube') banned.push(d); };
bus.on(EVENTS.CHAT_DELETE, onGone);
bus.on('viewer:ban', onBan);
const refused = async (fn) => { try { await fn(); return null; } catch (err) { return err; } };
const mod = { role: 'mod', userId: '77', login: 'una_mod' };
const press = (payload, who = mod) => control(who, { platform: 'youtube', login: 'Ana', ...payload });
const list = async () => (await press({ op: 'list' })).list.map((x) => [x.userId, x.name]);
const letBack = [];
const onUnban = (d) => { if (d.platform === 'youtube') letBack.push(d.id); };
bus.on('viewer:unban', onUnban);

yt.stop();
tokens.set({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000, scope: 'https://www.googleapis.com/auth/youtube.force-ssl' });
usage.set({ day: yt.youtubeDay(), units: 0 });
bans.set([]);
const notLive = await refused(() => press({ op: 'delete', msgId: 'm1', userId: 'UCana' }));
await yt.start();
const spent = async (fn) => { const was = yt.usageToday().used; await fn(); return yt.usageToday().used - was; };

const deleteCost = await spent(() => press({ op: 'delete', msgId: 'm 1', userId: 'UCana' }));
const timeoutCost = await spent(() => press({ op: 'timeout', seconds: 600, userId: 'UCana' }));
const afterTimeout = { list: await list(), banned: banned.length };
const noBan = await refused(() => press({ op: 'unban', userId: 'UCana' }));
await press({ op: 'ban', userId: 'UCana' });
const afterBan = await list();
const costs = await press({ op: 'status' });
const banId = bans.get()[0]?.id;
const unbanCost = await spent(() => press({ op: 'unban', userId: 'UCana' }));
const afterUnban = await list();
const done = asked.splice(0);
const goneThen = gone.splice(0);

refuse = { status: 403, reason: 'liveChatBanInsertionNotAllowed' };
const aModerator = await refused(() => press({ op: 'ban', userId: 'UCmod' }));
const goneOnRefusal = gone.length;
refuse = { status: 404, reason: 'liveChatMessageNotFound' };
const alreadyGone = await refused(() => press({ op: 'delete', msgId: 'm2', userId: 'UCana' }));
refuse = null;
asked.length = 0;
usage.set({ day: yt.youtubeDay(), units: 9_900 });
const noUnits = await refused(() => press({ op: 'ban', userId: 'UCana' }));
const askedWithNone = asked.length;
const unknownOp = await refused(() => press({ op: 'warn', userId: 'UCana' }));
gone.length = 0;
yt.handleMessage({ id: 'x1', snippet: { type: 'userBannedEvent', userBannedDetails: { banType: 'temporary', bannedUserDetails: { channelId: 'UCotro' } } } });
const goneByYoutube = gone.splice(0);

yt.stop();
bus.off(EVENTS.CHAT_DELETE, onGone);
bus.off('viewer:ban', onBan);
bus.off('viewer:unban', onUnban);
globalThis.fetch = realFetch;
tokens.set({ accessToken: '', refreshToken: '', expiresAt: 0 });
usage.set({ day: '', units: 0 });
bans.set([]);

test('a YouTube message is deleted, and its sender timed out or banned, as YouTube asks for it', () => {
  assert.deepEqual(done.map((x) => `${x.method} ${x.path}`), [
    'DELETE /liveChat/messages?id=m%201', 'POST /liveChat/bans?part=snippet', 'POST /liveChat/bans?part=snippet', `DELETE /liveChat/bans?id=${banId}`,
  ]);
  assert.deepEqual(done[1].body.snippet, { liveChatId: 'chat1', type: 'temporary', banDurationSeconds: '600', bannedUserDetails: { channelId: 'UCana' } });
  assert.deepEqual(done[2].body.snippet, { liveChatId: 'chat1', type: 'permanent', bannedUserDetails: { channelId: 'UCana' } });
});

test('their lines leave the screens at once, and only a real ban closes the community page to them', () => {
  assert.deepEqual(goneThen.map((d) => [d.msgIds, d.userIds]), [[['m 1'], []], [[], ['UCana']], [[], ['UCana']]]);
  assert.equal(afterTimeout.banned, 0, 'a timeout counted as a ban');
  assert.equal(banned.length, 1);
  assert.deepEqual(goneByYoutube.map((d) => d.userIds), [['UCotro']], 'somebody timed out on YouTube itself stays on screen');
});

test('a ban made here can be lifted here; a timeout or a ban from elsewhere cannot, and says so', () => {
  assert.deepEqual(afterTimeout.list, []);
  assert.equal(noBan?.code, 'youtube_ban_unknown');
  // From a list, by name: whoever is banned has no message left to press on.
  assert.deepEqual(afterBan, [['UCana', 'Ana']]);
  assert.deepEqual(afterUnban, []);
  assert.deepEqual(letBack, ['UCana'], 'the community page still shuts them out');
});

test('each press is counted against the day, and refused before it goes when the day cannot cover it', () => {
  assert.deepEqual([deleteCost, timeoutCost, unbanCost], [20, 200, 200]);
  assert.deepEqual([costs.ban, costs.delete], [200, 20]);
  assert.equal(noUnits?.code, 'youtube_quota');
  assert.equal(askedWithNone, 0, 'asked YouTube with nothing left');
});

test('what YouTube will not do is said, and nothing leaves the screen for it', () => {
  assert.equal(notLive?.code, 'youtube_not_live');
  assert.equal(aModerator?.code, 'youtube_cannot_moderate');
  assert.equal(goneOnRefusal, 0);
  assert.equal(alreadyGone, null, 'a message already gone is an error');
  assert.equal(unknownOp?.code, 'unknown_request');
});

test('asking what can be done is not on the moderators\' record; doing it is, by the name chat knew', () => {
  assert.equal(activity.isLooking('twitch_mod', { platform: 'youtube', op: 'status' }), true);
  assert.equal(activity.isLooking('twitch_mod', { platform: 'youtube', op: 'list' }), true);
  assert.equal(activity.isLooking('twitch_mod', { platform: 'youtube', op: 'ban' }), false);
  const ws = fs.readFileSync(new URL('../api/ws.js', SCRIPT_URL), 'utf8');
  const named = ws.indexOf("chatterName(payload.userId, onYoutube ? 'youtube' : 'twitch')");
  assert.ok(named > 0 && named < ws.indexOf('const reply = (result) => {'), 'named after the ban took their lines away: only a number on the record');
  const tools = fs.readFileSync(new URL('../../web/components/ModTools.tsx', SCRIPT_URL), 'utf8');
  assert.ok(tools.includes('<BansHere ask={ask} t={t} />') && tools.includes('{!onYoutube && <button') && tools.includes('data-mod-units'));
});
