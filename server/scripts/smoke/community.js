/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the community page (4.0.0) — a program of its own that
 * strangers reach. It is started for real and tried the way somebody trying
 * to get past it would: for files that are not its own, by other names, by
 * flooding it, and from the inside, as if it had been taken over.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { SCRIPT_URL, assert, fs, test } from './harness.js';

const community = await import('../../engine/community.js');
const { config } = await import('../../config.js');
const { mayAsk } = await import('../../api/ws.js');
const { EXCLUDED, MANIFEST } = await import('../../engine/backup.js');
const { isLooking } = await import('../../engine/mod-activity.js');
const { C2S } = await import('../../../shared/protocol.js');
const sessions = await import('../../engine/stream-sessions.js');
const { sinceOf } = await import('../../engine/profile-card.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const until = async (ok, ms = 15_000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => { setTimeout(r, 25); }); return ok(); };
const codeOf = async (fn) => { try { await fn(); return 'allowed'; } catch (err) { return err.code; } };

let port = await freePort();
/** A request written by hand: the path goes as it is, which fetch would tidy first. */
const ask = (where, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port, path: where, method, headers, agent: false }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }));
  });
  req.on('error', (err) => resolve({ status: 0, error: err.code, body: '' }));
  req.end(body);
});

/*
  Signing in, through the page's own program, as a browser would: with
  Twitch and Discord played by the two functions below, and chat by the bus.
*/
const signs = {};
const { collection } = await import('../../core/store.js');
const { bus, EVENTS, normaliseChat } = await import('../../core/bus.js');
const signin = await import('../../engine/community-signin.js');
const comments = await import('../../engine/community-comments.js');
async function signingIn() {
  const twitchStore = collection('twitch_credentials');
  const discordStore = collection('discord_settings');
  const had = [twitchStore.get(), discordStore.get()];
  twitchStore.set({ ...had[0], clientId: 'ourapp' });
  discordStore.set({ ...had[1], clientId: '4242', clientSecret: 'made-up' });
  const outside = [];
  const says = (status, body) => ({ ok: status < 400, status, json: async () => body });
  signin._test.setFetch(async (url, init) => {
    outside.push({ url: String(url), body: String(init?.body || '') });
    const token = String(init?.headers?.Authorization || '').split(' ')[1];
    if (String(url).includes('/validate')) {
      if (token === 'goodtoken1') return says(200, { client_id: 'ourapp', user_id: '77', login: 'ana' });
      if (token === 'otherapp1') return says(200, { client_id: 'another', user_id: '77', login: 'ana' });
      if (token === 'brokenup1') throw new Error('no network');
      return says(401, {});
    }
    if (String(url).includes('/helix/users')) return says(200, { data: [{ display_name: 'An\u202Ea <3' }] });
    if (String(url).includes('/oauth2/token')) return new URLSearchParams(String(init.body)).get('code') === 'goodcode1' ? says(200, { access_token: 'dtoken' }) : says(400, {});
    if (String(url).includes('/users/@me')) return says(200, { id: '88', username: 'ana_d', global_name: 'Ana D' });
    return says(404, {});
  });
  const origin = `http://127.0.0.1:${port}`;
  let visitor = 0;
  /** One browser: it keeps its cookies, and says where it is. */
  const browser = () => {
    const jar = new Map();
    const ip = `198.51.100.${visitor += 1}`;
    const go = async (method, where, send, headers = {}) => {
      const res = await ask(where, { method, body: send === undefined ? undefined : typeof send === 'string' ? send : JSON.stringify(send), headers: {
        'CF-Connecting-IP': ip, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(method === 'POST' ? { Origin: origin, 'Content-Type': 'application/json' } : {}), ...headers } });
      for (const c of res.headers?.['set-cookie'] || []) { const [k, v] = c.split(';')[0].split('='); if (v) jar.set(k, v); else jar.delete(k); }
      return { status: res.status, cookies: res.headers?.['set-cookie'] || [], said: res.body ? JSON.parse(res.body) : null, text: res.body };
    };
    return { jar, get: (w, h) => go('GET', w, undefined, h), post: (w, b = {}, h) => go('POST', w, b, h) };
  };
  const type = (msg, extra = {}) => bus.emit(EVENTS.CHAT, normaliseChat({ platform: 'youtube', user: 'Beto', userId: 'UCbeto', msg, ...extra }));
  try {
    const ana = browser();
    signs.off = await ana.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    await community.setSettings({ signIn: { twitch: true, discord: true } });
    await until(() => community.getState().status === 'open');
    signs.ways = (await ana.get('/api/channel')).said.signIn;
    signs.nobody = (await ana.get('/api/me')).said;
    signs.twitch = await ana.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    signs.me = (await ana.get('/api/me')).said;
    // Somebody the app already knows from chat, with points and a history: their own numbers, and nothing else.
    const leveling = await import('../../leveling/index.js');
    const points = await import('../../engine/points.js');
    const uid = leveling.personFor('twitch', '77', 'ana', '');
    leveling.link({ platform: 'twitch', id: '77', username: 'ana' }, { platform: 'youtube', id: 'UCana', username: 'Ana YT' });
    points.add(uid, 1234, 'a test', { name: 'ana' });
    signs.card = (await ana.get('/api/me')).said;
    signs.cardDirect = community.cardOf({ platform: 'twitch', id: '77', name: 'Ana' });
    signs.badges = await (async () => {
      const { badgesOf } = await import('../../engine/community-badges.js');
      const history = await import('../../engine/viewer-history.js');
      const { bus, EVENTS } = await import('../../core/bus.js');
      const people = collection('viewer_history');
      const requests = collection('game_requests');
      const [hadPeople, hadRequests] = [structuredClone(people.get()), structuredClone(requests.get())];
      const who = { platform: 'twitch', id: 'badge-1', name: 'Bea' };
      const B = { offered: [] };
      const of = (what, p = who) => badgesOf(p).find((b) => b.what === what);
      try {
        const id = leveling.personFor('twitch', 'badge-1', 'Bea', '');
        leveling.link({ platform: 'twitch', id: 'badge-1', username: 'Bea' }, { platform: 'youtube', id: 'UCbea', username: 'Bea' });
        const put = (rec) => people.set({ ...people.get(), people: { ...people.get().people, [id]: { first: 1, last: 1, msgs: {}, attended: [], best: 0, support: {}, wins: 0, ...rec } } });
        put({ first: Date.now() - 800 * 86_400_000, msgs: { twitch: 60, youtube: 39 }, attended: [1, 2, 3, 4, 9], best: 4, wins: 1 });
        B.first = Object.fromEntries(['streams', 'streak', 'messages', 'years', 'platforms', 'wins'].map((w) => [w, of(w)]));
        history._test.onChat({ platform: 'twitch', userId: 'badge-1', user: 'Bea', msg: 'one more' }, { stream: false });
        B.hundred = of('messages');
        put({ attended: Array.from({ length: 300 }, (_, i) => i + 1) });
        B.top = of('streams');
        // Requests: off with no channel, the ones already played looked up, one played again counted once, and both accounts theirs.
        requests.set({ ...hadRequests, settings: { ...hadRequests.settings, channelId: '' }, requests: [] });
        B.noChannel = of('requests');
        const ask = (n, more) => ({ id: `b${n}`, text: `g${n}`, user: 'Bea', at: 1, votes: 0, status: 'open', discordId: '', from: 'twitch:badge-1', ...more });
        requests.set({ ...hadRequests, settings: { ...hadRequests.settings, channelId: '123456', tell: false, playedPoints: 0 }, requests: [ask(1, { status: 'played', playedAt: 1 }), ask(2, { from: 'youtube:UCbea' }), ask(3, { from: 'twitch:other' })] });
        const gameRequests = await import('../../engine/game-requests.js');
        B.before = of('requests').n;
        await gameRequests.played('b2');
        await gameRequests.played('b3');
        await gameRequests.control({ op: 'reopen', id: 'b2' });
        await gameRequests.played('b2');
        requests.set({ ...requests.get(), requests: [] });
        B.after = of('requests').n;
        for (let i = 0; i < 2; i += 1) bus.emit(EVENTS.EVENT, { id: `buy-${i}`, type: 'points_redeem', platform: 'youtube', user: 'Bea', data: { userId: 'UCbea' } });
        B.bought = people.get().people[id].bought;
        // Won from the page by somebody who never said a word in chat.
        bus.emit(EVENTS.EVENT, { id: 'won-1', type: 'giveaway_winner', platform: 'twitch', user: 'Quiet', data: { userId: 'badge-quiet' } });
        B.quiet = of('wins', { platform: 'twitch', id: 'badge-quiet' }).got;
        const wasOn = leveling.getConfig().enabled;
        leveling.setConfig({ enabled: true });
        B.levels = [Boolean(of('level'))];
        leveling.setConfig({ enabled: false });
        B.levels.push(Boolean(of('level')));
        leveling.setConfig({ enabled: wasOn });
        const cfg = structuredClone(points.getPoints());
        points.setPoints({ enabled: false });
        B.shopOff = [of('bought')?.got, of('bought', { platform: 'tiktok', id: 'nobody' })];
        points.setPoints(cfg);
        B.stranger = badgesOf({ platform: 'tiktok', id: 'nobody' }).map((b) => b.got + b.n * (b.what !== 'platforms'));
        B.known = Boolean(leveling.getAccounts()['tiktok:nobody']);
        const other = leveling.personFor('discord', 'badge-2', 'Bea D', '');
        people.set({ ...people.get(), people: { ...people.get().people, [other]: { first: 1, last: 1, msgs: {}, attended: [], best: 0, support: {}, wins: 0, requested: 3, bought: 4 } } });
        leveling.link({ platform: 'twitch', id: 'badge-1', username: 'Bea' }, { platform: 'discord', id: 'badge-2', username: 'Bea D' });
        const joined = people.get().people[leveling.getAccounts()['twitch:badge-1']];
        B.joined = [joined.requested, joined.bought];
        await community.control({ op: 'set', settings: { shows: { badges: false } } });
        B.off = (await ana.get('/api/me')).said.badges;
        await community.control({ op: 'set', settings: { shows: { badges: true } } });
        B.on = (await ana.get('/api/me')).said.badges.map((b) => b.what);
      } finally { people.set(hadPeople); requests.set(hadRequests); }
      return B;
    })();
    signs.more = await (async () => {
      const board = await import('../../engine/community-board.js');
      const history = await import('../../engine/viewer-history.js');
      const cmds = collection('commands', []);
      const acts = collection('actions', []);
      const keep = [cmds.get(), acts.get()];
      const viewer = browser();
      const M = {};
      const lists = async () => { board.refreshBoards(); return (await community.answerTo('more')).value; };
      const names = (m, what) => m.boards.find((b) => b.what === what).rows.map((r) => r.name);
      const command = (id, more = {}) => ({ id, name: id, enabled: true, triggers: [`!${id}`], permissions: { anyone: true }, ...more });
      const only = (...on) => ({ permissions: { anyone: false, subscribers: on.includes('subscribers'), vips: on.includes('vips'), moderators: true, broadcaster: true } });
      try {
        const own = leveling.personFor('twitch', 'own-1', 'TheStreamer', '');
        leveling.getUsers()[own].own = true;
        points.add(own, 9_000_000, 'a test', { name: 'TheStreamer' });
        cmds.set([command('redes', { about: 'Todas mis redes', triggers: ['!redes', '!links'] }), command('skip', only('subscribers')), command('title', only()), command('off', { enabled: false }), command('dead'), command('secret', { page: false }), command('late', { triggers: ['!links', '!late'] })]);
        acts.set(['redes', 'skip', 'title', 'off', 'secret', 'late'].map((id) => ({ id: `a-${id}`, enabled: true, trigger: { type: 'command_trigger', config: { commandId: id } } })));
        const all = await lists();
        M.commands = all.commands;
        M.points = names(all, 'points');
        M.rowKeys = [...new Set(all.boards.flatMap((b) => b.rows.flatMap((r) => Object.keys(r))))].sort();
        M.most = Math.max(...all.boards.map((b) => b.rows.length));
        M.open = (await viewer.get('/api/more')).said;
        M.nobody = (await viewer.post('/api/do', { what: 'hide', option: true })).said;
        community._test.actEvery(0);
        const mine = (await ana.get('/api/me')).said.board;
        M.place = [mine.hidden, mine.places.points];
        M.odd = (await ana.post('/api/do', { what: 'hide', option: 'yes' })).said;
        M.hide = (await ana.post('/api/do', { what: 'hide', option: true })).said;
        // Straight after, from the page: nothing kept from before.
        M.gone = names((await viewer.get('/api/more')).said, 'points');
        M.still = (await ana.get('/api/me')).said.board;
        M.otherAccount = board.isHidden({ platform: 'youtube', id: 'UCana' });
        // Back from their other account: the choice is the person's.
        board.setHidden({ platform: 'youtube', id: 'UCana' }, false);
        M.back = [board.isHidden({ platform: 'twitch', id: '77' }), names(await lists(), 'points').includes('ana')];
        await community.control({ op: 'block', platform: 'youtube', id: 'UCana' });
        M.blocked = names((await community.answerTo('more')).value, 'points').includes('ana');
        await community.control({ op: 'unblock', platform: 'youtube', id: 'UCana' });
        // That was one of her accounts, and it signed her out of the page as the other.
        await ana.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
        const pid = community._test.child().pid;
        await community.control({ op: 'set', settings: { shows: { board: false, commands: false } } });
        M.off = (await community.answerTo('more')).value;
        await community.setSettings({ shows: { requests: false } });
        M.noRequests = [(await community.answerTo('channel')).value.now.requests, (await community.answerTo('channel')).value.now.requestsOpen, ...await Promise.all([{ what: 'request', text: 'Celeste' }, { what: 'second', item: 'x' }].map(async (b) => (await community.answerTo('do', { ...b, session: ana.jar.get('__Host-viewer') })).value.why))];
        await community.setSettings({ shows: { requests: true } });
        M.offMine = (await community.answerTo('me', { session: '' })).ok;
        M.samePid = community._test.child().pid === pid;
        await community.control({ op: 'set', settings: { shows: { board: true, commands: true } } });
        M.shows = community.getSettings().shows;
        // Three streams, the last one now: two on a streak, one who missed the last two, and one who only came to this one.
        const past = collection('stream_sessions');
        const people = collection('viewer_history');
        const [hadPast, hadPeople] = [structuredClone(past.get()), structuredClone(people.get())];
        try {
          const latest = sessions.current()?.n || sessions.finished().at(-1)?.n;
          const ids = ['Long', 'Short', 'Gone', 'New'].map((n) => leveling.personFor('twitch', `run-${n}`, n, ''));
          const at = (attended) => ({ first: 1, last: 1, msgs: {}, attended, best: 0, support: {}, wins: 0 });
          const all = { ...people.get().people };
          [[-2, -1, 0], [-1, 0], [-4, -3], [0]].forEach((when, i) => { all[ids[i]] = at(when.map((d) => latest + d)); });
          people.set({ ...people.get(), people: all });
          M.latest = latest;
          M.streaks = history.currentStreaks(2).filter(([u]) => ids.includes(u)).map(([u, n]) => [leveling.getUsers()[u].username, n]);
          M.agree = history.currentStreaks(1).every(([u, n]) => history.historyOf(u).streak === n);
          M.streakRows = names(await lists(), 'streak').filter((n) => ['Long', 'Short', 'Gone', 'New'].includes(n));
        } finally { past.set(hadPast); people.set(hadPeople); }
        const unit = points.getPoints().emoji;
        points.setPoints({ emoji: '<:coin:123456789012345678>' });
        M.unit = [(await community.answerTo('more')).value.unit, (await community.answerTo('channel')).value.now.points.emoji];
        points.setPoints({ emoji: unit });
      } finally { cmds.set(keep[0]); acts.set(keep[1]); }
      return M;
    })();
    signs.stranger = community.cardOf({ platform: 'tiktok', id: 'never-seen', name: 'New' });

    // Taking part: a poll, a giveaway, the shop and questions, as Ana, from her browser.
    const polls = await import('../../engine/polls.js');
    const giveaway = await import('../../engine/giveaway.js');
    const questions = await import('../../engine/questions.js');
    const shopBefore = points.getPoints().shop;
    const qBefore = questions.getQuestions().items.length;
    const draftBefore = polls.getState().draft;
    community._test.actEvery(0);
    try {
      points.setPoints({ enabled: true, shop: [{ id: 'hola', name: 'Hola', cost: 100, liveOnly: false, input: 'optional' }, { id: 'caro', name: 'Caro', cost: 999_999, liveOnly: false }] });
      polls.control('open', { question: '¿Qué juego?', options: ['Uno', 'Dos'] });
      await giveaway.control('open', { prize: 'Un juego', keyword: '!sorteo' });
      const doing = (b, who = ana) => who.post('/api/do', b).then((r) => r.said);
      const bought = [];
      const heard = (e) => { if (e.type === 'points_redeem') bought.push(e.data.input); };
      bus.on(EVENTS.EVENT, heard);
      signs.act = {
        nobody: await doing({ what: 'vote', option: 0 }, browser()),
        vote: await doing({ what: 'vote', option: 1 }),
        badVote: await doing({ what: 'vote', option: 7 }),
        weird: await doing({ what: 'vote', option: '1' }),
        enter: await doing({ what: 'enter' }),
        again: await doing({ what: 'enter' }),
        buy: await doing({ what: 'redeem', item: 'hola', input: 'hi <b>\r\nPRIVMSG #other :spam' }),
        broke: await doing({ what: 'redeem', item: 'caro' }),
        noItem: await doing({ what: 'redeem', item: '__proto__' }),
        ask: await doing({ what: 'ask', text: '  ¿Qué\r\ntal?  ' }),
        askAgain: await doing({ what: 'ask', text: 'otra' }),
        empty: await doing({ what: 'ask', text: '   ' }),
        unknown: await doing({ what: 'constructor' }),
      };
      bus.off(EVENTS.EVENT, heard);
      signs.act.bought = bought;
      // Somebody signed in who never wrote in chat: nothing to spend, and no record made of them by trying.
      const dee = browser();
      await dee.post('/api/signin', { way: 'discord', proof: 'goodcode1' });
      signs.act.stranger = [await doing({ what: 'redeem', item: 'hola' }, dee), Boolean(leveling.getAccounts()['discord:88'])];
      signs.mine = (await ana.get('/api/me')).said.mine;
      // Asked of the server itself: the page's program keeps its answer a few seconds.
      signs.now = (await community.answerTo('channel')).value.now;
      community._test.actEvery(2000);
      signs.act.fast = [await doing({ what: 'vote', option: 0 }), await doing({ what: 'vote', option: 0 })].map((r) => r.why || 'ok');
      signs.asked = questions.getQuestions().items.at(-1);
      signs.grew = questions.getQuestions().items.length - qBefore;
    } finally {
      community._test.actEvery(2000);
      polls.control('reset');
      polls.control('setDraft', draftBefore);
      questions.resetCooldownsForTests?.();
      await giveaway.control('reset');
      points.setPoints({ shop: shopBefore });
      const q = signs.asked;
      if (q?.text === '¿Qué tal?') questions.setStatus(q.id, 'rejected');
    }
    leveling.forget([uid]);
    signs.otherBrowser = (await browser().get('/api/me')).said;
    signs.kept = JSON.stringify(signin._test.sessions());
    signs.key = ana.jar.get('__Host-viewer');
    signs.asFile = signin.me(Object.keys(signin._test.sessions())[0]);

    const eve = browser();
    signs.bad = [];
    for (const b of [{ way: 'twitch', proof: 'otherapp1' }, { way: 'twitch', proof: 'nonsense1' }, { way: 'twitch', proof: { toString: 1 } }, { way: 'code', proof: 'goodtoken1' }, { way: '__proto__', proof: 'goodtoken1' }, {}]) signs.bad.push(await eve.post('/api/signin', b));
    signs.down = await eve.post('/api/signin', { way: 'twitch', proof: 'brokenup1' });
    // From other pages, or not as our page sends it.
    const mal = browser();
    signs.forged = [];
    for (const h of [{ Origin: 'https://evil.example.com' }, { Origin: 'null' }, { Origin: '' }, { Origin: 'http://127.0.0.1:1' }, { 'Content-Type': 'text/plain' }]) signs.forged.push((await mal.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' }, h)).status);
    signs.long = (await browser().post('/api/signin', { way: 'twitch', proof: 'x'.repeat(50_000) })).status;
    signs.junk = (await browser().post('/api/signin', '[not json')).status;
    const many = browser();
    const tries = [];
    for (let i = 0; i < 22; i += 1) tries.push((await many.post('/api/signin', { way: 'twitch', proof: 'nonsense1' })).status);
    signs.tries = [tries[0], tries.at(-1)];

    outside.length = 0;
    const dana = browser();
    signs.discord = await dana.post('/api/signin', { way: 'discord', proof: 'goodcode1' });
    signs.sentBack = new URLSearchParams(outside.find((o) => o.url.includes('/oauth2/token')).body).get('redirect_uri');
    signs.signedOut = await dana.post('/api/signout');
    signs.after = (await dana.get('/api/me')).said;

    const beto = browser();
    signs.codeNone = await beto.post('/api/code/confirm');
    const { code } = (await beto.post('/api/code')).said;
    signs.code = code;
    signs.early = (await beto.post('/api/code/confirm')).said;
    signs.waiting = (await beto.get('/api/code')).said;
    type(`!signin ${code}`, { isBot: true });
    type(`!signin ${code}`, { raw: { sentToBoth: true } });
    // Said by the app as the streamer, a viewer's words in it: not the streamer typing their code.
    type(`!signin ${code}`, { isBroadcaster: true, raw: { byApp: true } });
    type(`!signin ${code}`, { userId: null });
    type(`look: !signin ${code}`);
    signs.notYet = (await beto.get('/api/code')).said.who;
    type(` !ENTRAR ${code.replace('-', '').toLowerCase()} `);
    type(`!signin ${code}`, { user: 'Copycat', userId: 'UCcopy' });
    signs.typed = (await beto.get('/api/code')).said.who;
    signs.notTheirs = (await browser().post('/api/code/confirm')).said;
    signs.confirmed = await beto.post('/api/code/confirm');
    signs.twice = (await beto.post('/api/code/confirm')).said;
    // "Not me": another code, and the one before it is worth nothing.
    const again = browser();
    const one = (await again.post('/api/code')).said.code;
    const two = (await again.post('/api/code')).said.code;
    type(`!signin ${one}`);
    signs.replaced = [one !== two, (await again.get('/api/code')).said.who];
    // Signed out from chat: that account's, everywhere, and nobody else's.
    type(`!signin ${two}`);
    type('!signout', { user: 'Copycat', userId: 'UCcopy' });
    signs.stillIn = (await beto.get('/api/me')).said.me;
    type('!signout');
    signs.chatOut = [(await beto.get('/api/me')).said.me, (await again.post('/api/code/confirm')).said, Boolean((await ana.get('/api/me')).said.me)];

    // The dashboard's side: who is signed in, on how many devices; turned away, and let back in.
    const ana2 = browser();
    await ana2.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    const listed = (await community.control({ op: 'viewers' })).signedIn.find((v) => v.id === '77');
    signs.listed = listed && { platform: listed.platform, name: listed.name, ways: listed.ways, devices: listed.devices };
    signs.keptOf = (await ana.get('/api/me')).said.kept;
    await community.control({ op: 'block', platform: 'twitch', id: '77', name: 'Ana' });
    signs.blocked = [(await ana.get('/api/me')).said.me, (await ana2.get('/api/me')).said.me, (await browser().post('/api/signin', { way: 'twitch', proof: 'goodtoken1' })).said];
    signs.blockedList = (await community.control({ op: 'viewers' })).blocked.map((b) => `${b.platform}:${b.id}:${b.name}`);
    signs.blockedAct = (await ana.post('/api/do', { what: 'vote', option: 0 })).said;
    signs.unknownViewer = await codeOf(() => community.control({ op: 'block', platform: 'myspace', id: '1' }));
    await community.control({ op: 'unblock', platform: 'twitch', id: '77' });
    signs.back = (await ana.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' })).said.me?.name;
    // A viewer ends every sign-in of theirs from the page itself.
    const ana3 = browser();
    await ana3.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    signs.everywhere = await ana3.post('/api/signout/all');
    signs.everywhereAfter = [(await ana.get('/api/me')).said.me, (await ana3.get('/api/me')).said.me, (await community.control({ op: 'viewers' })).signedIn.some((v) => v.id === '77')];
    await ana.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    signs.key = ana.jar.get('__Host-viewer');

    // Their other accounts: shown to be theirs, asked about, and one person from then on.
    const lia = browser();
    const L = signs.link = {};
    L.nobody = (await lia.post('/api/link', {})).said;
    await lia.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    const tw = leveling.personFor('twitch', '77', 'ana', '');
    points.add(tw, 100, 'a test', { name: 'ana', now: true });
    points.add(leveling.personFor('discord', '88', 'ana_d', ''), 40, 'a test', { name: 'ana_d', now: true });
    L.forged = (await lia.post('/api/link', { way: 'discord', proof: 'goodcode1' }, { Origin: 'https://evil.example.com' })).status;
    L.bad = (await lia.post('/api/link', { way: 'discord', proof: 'nonsense1' })).said;
    L.same = (await lia.post('/api/link', { way: 'twitch', proof: 'goodtoken1' })).said;
    L.proven = await lia.post('/api/link', { way: 'discord', proof: 'goodcode1' });
    L.notYet = leveling.getAccounts()['discord:88'] === tw;
    L.asked = (await lia.get('/api/code')).said;
    L.notSignIn = (await lia.post('/api/code/confirm')).said;
    // The same ticket in a browser signed in as somebody else, or as nobody, is worth nothing.
    const thief = browser();
    thief.jar.set('__Host-code', lia.jar.get('__Host-code'));
    L.thief = [(await thief.get('/api/code')).said, (await thief.post('/api/link/confirm')).said];
    await thief.post('/api/signin', { way: 'discord', proof: 'goodcode1' });
    L.thief.push((await thief.get('/api/code')).said, (await thief.post('/api/link/confirm')).said);
    L.yes = await lia.post('/api/link/confirm');
    L.twice = (await lia.post('/api/link/confirm')).said;
    L.joined = leveling.getAccounts()['discord:88'] === tw && points.balanceOf(tw);
    L.card = (await lia.get('/api/me')).said.card.accounts.map((a) => a.platform).sort();
    L.again = (await lia.post('/api/link', { way: 'discord', proof: 'goodcode1' })).said;
    // With a code, from YouTube: "!signin" with it does nothing, and a sign-in code typed with "!link" neither.
    const toLink = (await lia.post('/api/link', {})).said.code;
    const toEnter = browser();
    const entering = (await toEnter.post('/api/code')).said.code;
    type(`!signin ${toLink}`, { user: 'Lia YT', userId: 'UClia' });
    type(`!link ${entering}`, { user: 'Lia YT', userId: 'UClia' });
    L.crossed = [(await lia.get('/api/code')).said.who, (await toEnter.get('/api/code')).said.who];
    type(`!vincular ${toLink.toLowerCase()}`, { user: 'Lia YT', userId: 'UClia' });
    L.typed = (await lia.get('/api/code')).said;
    L.byCode = (await lia.post('/api/link/confirm')).said;
    L.three = leveling.accountsOf(tw).sort();
    // Turned away on one account is turned away on all of them, and let back in on all of them.
    await community.control({ op: 'block', platform: 'youtube', id: 'UClia', name: 'Lia YT' });
    const phone = browser();
    L.shutOut = [(await lia.get('/api/me')).said.me, (await browser().post('/api/signin', { way: 'discord', proof: 'goodcode1' })).said, signin.signedIn().some((v) => v.id === '77')];
    await community.control({ op: 'unblock', platform: 'youtube', id: 'UClia' });
    // "Sign out on every device" from one account is every device of theirs, whichever account each came in with.
    await phone.post('/api/signin', { way: 'discord', proof: 'goodcode1' });
    await lia.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    L.bothKept = (await lia.get('/api/me')).said.kept.map((k) => k.way).sort();
    await phone.post('/api/signout/all');
    L.everyDevice = [(await phone.get('/api/me')).said.me, (await lia.get('/api/me')).said.me];
    // Her seventh in a minute, more than one address may have checked: from another.
    L.letBack = (await lia.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' }, { 'CF-Connecting-IP': '198.51.101.1' })).said.me?.name;
    await ana.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    signs.key = ana.jar.get('__Host-viewer');
    // With no stream on: the same code as a comment on the latest video, from whoever wrote it first.
    const C = signs.comment = { asked: [] };
    const said = (text, over = {}) => ({ channelId: 'UCnoa', name: '@noa', text, at: 5, ...over });
    let there = [];
    let left = 9000;
    comments._test.setYouTube({
      canReadComments: () => true, youtubeDay: () => 'today', usageToday: () => ({ left }),
      latestVideo: async () => { C.asked.push('video'); return { id: 'abcdefghijk', title: 'Latest' }; },
      commentsOn: async (id, { held }) => { C.asked.push(`${id}${held ? ' held' : ''}`); return there.filter((c) => Boolean(c.held) === held); },
    });
    comments._test.every(0);
    const later = () => new Promise((r) => { setTimeout(r, 20); });
    try {
      const noa = browser();
      C.ways = (await community.answerTo('channel')).value.signIn.comment;
      C.none = (await noa.post('/api/code/comment')).said;
      const its = (await noa.post('/api/code')).said.code;
      await noa.get('/api/code');
      C.notAsked = C.asked.length;
      C.video = await noa.post('/api/code/comment');
      there = [said(`!signin ${its}`, { channelId: 'UCcopy', name: '@copy', at: 9 }), said(`!signin ${its}`), said(`!link ${its}`, { channelId: 'UCno', at: 1 }), said('nice video', { channelId: 'UCno', at: 2 })];
      C.before = (await noa.get('/api/code')).said;
      await later();
      C.after = (await noa.get('/api/code')).said;
      C.in = (await noa.post('/api/code/confirm')).said;
      C.way = (await noa.get('/api/me')).said.kept.map((k) => k.way);
      // Linking, with a comment YouTube holds for review: found on the second look.
      const kim = browser();
      await kim.post('/api/signin', { way: 'discord', proof: 'goodcode1' });
      const hers = (await kim.post('/api/link', {})).said.code;
      await kim.post('/api/code/comment');
      there = [said(`!link ${hers}`, { channelId: 'UCkim', name: '@kim', held: true })];
      for (let i = 0; i < 3; i += 1) { await kim.get('/api/code'); await later(); }
      C.linking = (await kim.get('/api/code')).said.who;
      // Turned off, out of today's share, and with too little left for the stream's own chat.
      comments._test.every(60_000);
      const was = C.asked.length;
      const wait = browser();
      await wait.post('/api/code');
      await wait.post('/api/code/comment');
      for (let i = 0; i < 4; i += 1) await wait.get('/api/code');
      C.pace = C.asked.length - was;
      comments._test.every(0);
      left = comments.LEAVE_UNITS;
      await wait.get('/api/code');
      C.saved = C.asked.length - was;
      C.told = (await wait.get('/api/code')).said.commentsOff;
      left = 9000;
      for (let i = 0; i < comments.UNITS_A_DAY + 50; i += 1) await comments.look(`v${i % 40}`, () => {});
      C.spent = comments._test.spent();
      // YouTube failing: asked once, however many want to know, and not again straight away.
      let tries = 0;
      comments._test.setYouTube({ canReadComments: () => true, youtubeDay: () => 'today', usageToday: () => ({ left: 9000 }), latestVideo: async () => { tries += 1; throw new Error('a test failure'); } });
      C.failing = [...await Promise.all([comments.videoToUse(), comments.videoToUse()]), await comments.videoToUse()].map((v) => v.error);
      C.tries = tries;
      await community.setSettings({ signIn: { comment: false } });
      await until(() => community.getState().status === 'open');
      C.off = [(await community.answerTo('channel')).value.signIn.comment, (await community.answerTo('code_comment', {})).value];
    } finally {
      comments._test.setYouTube(null);
      comments._test.every(12_000);
      await community.setSettings({ signIn: { comment: true } });
      await until(() => community.getState().status === 'open');
    }
    // Somebody who already has an account on one of these platforms: two people, as far as the page can tell.
    const other = leveling.personFor('tiktok', 'zoe', 'zoe', '');
    leveling.link({ platform: 'tiktok', id: 'zoe', username: 'zoe' }, { platform: 'youtube', id: 'UCzoe' });
    type(`!link ${(await lia.post('/api/link', {})).said.code}`, { platform: 'tiktok', user: 'zoe', userId: 'zoe' });
    L.two = [(await lia.get('/api/code')).said.problem, (await lia.post('/api/link/confirm')).said, leveling.accountsOf(other).length];
    // Turned away from the page: not let in as part of somebody else either.
    const max = browser();
    await max.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    await community.control({ op: 'block', platform: 'tiktok', id: 'gone' });
    type(`!link ${(await max.post('/api/link', {})).said.code}`, { platform: 'tiktok', user: 'gone', userId: 'gone' });
    L.blocked = (await max.post('/api/link/confirm')).said;
    await community.control({ op: 'unblock', platform: 'tiktok', id: 'gone' });
    await max.post('/api/link', {});
    L.cancelled = [await max.post('/api/link/cancel'), (await max.get('/api/code')).said];
    leveling.forget([tw, other, leveling.getAccounts()['tiktok:gone']].filter(Boolean));
    // Somebody got a viewer to type a sign-in code: they see the page as them, and cannot join them to their own account.
    const trick = browser();
    const pat = { user: 'Pat', userId: 'UCpat' };
    type(`!signin ${(await trick.post('/api/code')).said.code}`, pat);
    await trick.get('/api/code');
    await trick.post('/api/code/confirm');
    await trick.post('/api/link', { way: 'discord', proof: 'goodcode1' });
    const more = await trick.post('/api/link/confirm');
    const A = L.again2 = { said: more.said, ticket: more.cookies.some((c) => c.startsWith('__Host-code=') && !c.includes('=;')) };
    type(`!link ${more.said.again}`, { user: 'Trickster', userId: '88', platform: 'discord' });
    type(`!signin ${more.said.again}`, pat);
    A.others = [(await trick.get('/api/code')).said, (await trick.post('/api/link/confirm')).said, leveling.getAccounts()['youtube:UCpat'] === (leveling.getAccounts()['discord:88'] || 'nobody')];
    // Gone with a "!signout" from that account.
    type('!signout', pat);
    A.out = [(await trick.get('/api/me')).said.me, [...signin._test.codes.values()].filter((c) => c.link?.id === 'UCpat').length];
    // The same, done by the viewer themselves: typed from the account they came in with.
    type(`!signin ${(await trick.post('/api/code')).said.code}`, pat);
    await trick.post('/api/code/confirm');
    await trick.post('/api/link', { way: 'discord', proof: 'goodcode1' });
    type(`!link ${(await trick.post('/api/link/confirm')).said.again}`, pat);
    A.agreed = (await trick.get('/api/code')).said.agreed;
    A.done = (await trick.post('/api/link/confirm')).said;
    leveling.forget([leveling.getAccounts()['youtube:UCpat']].filter(Boolean));

    // Ana was signed out with the rest of her devices above: in again, for what follows.
    await ana.post('/api/signin', { way: 'twitch', proof: 'goodtoken1' });
    signs.key = ana.jar.get('__Host-viewer');

    // A way turned off: whoever came in by it is out, and can still sign out from chat.
    await community.setSettings({ signIn: { twitch: false } });
    signs.wayOff = signin.me(signs.key).me;
    signs.listedOff = signin.signedIn().some((v) => v.id === '77');
    await community.setSettings({ signIn: { twitch: true } });
    signs.wayOn = signin.me(signs.key).me?.name;

    // Time: a code after ten minutes, a sign-in after its days.
    const t = Date.now();
    const { ticket } = signin.newCode('', null, t - 11 * 60_000);
    signs.oldCode = signin.codeState(ticket).code;
    signs.days = [signin.whoIs(signs.key, t + 29 * 86_400_000)?.name, signin.whoIs(signs.key, t + 31 * 86_400_000)];
  } finally {
    signin._test.setFetch((...a) => fetch(...a));
    twitchStore.set(had[0]);
    discordStore.set(had[1]);
    await community.setSettings({ signIn: { twitch: false, discord: false } });
    await until(() => community.getState().status === 'open');
  }
}

community.initCommunity({ streamer: () => '<b>Simón</b>' });
const before = { state: community.getState(), child: community._test.child() };
const bad = {
  port: await codeOf(() => community.setSettings({ port: config.port })),
  low: await codeOf(() => community.setSettings({ port: 80 })),
  address: await codeOf(() => community.setSettings({ address: 'not an address' })),
  home: await codeOf(() => community.setSettings({ home: 'javascript:alert(1)' })),
  op: await codeOf(() => community.control({ op: 'toString' })),
};

await community.control({ op: 'set', settings: { enabled: true, port, address: 'https://Comunidad.example.com/', home: 'links.example.com' } });
const opened = await until(() => community.getState().status === 'open');
const openState = community.getState();
const got = {};
try {
  got.home = await ask('/');
  got.head = await ask('/', { method: 'HEAD' });
  got.channel = await ask('/api/channel');
  got.live = Boolean(sessions.current());
  got.schedule = JSON.parse(got.channel.body).schedule;
  got.fonts = [];
  for (const f of ['chakra-petch', 'montserrat', 'jetbrains-mono']) { const res = await ask(`/fonts/${f}.woff2`); got.fonts.push([res.status, res.headers['content-type']]); }
  got.notFonts = [(await ask('/fonts/OFL-Montserrat.txt')).status, (await ask('/fonts/montserrat-latin.woff2')).status];
  got.byAddress = await ask('/', { headers: { Host: 'comunidad.example.com' } });
  got.otherNames = [];
  for (const Host of ['evil.example.com', 'comunidad.example.com.evil.com', 'simonsays.example.com']) got.otherNames.push((await ask('/', { headers: { Host } })).status);
  // No name at all, which a browser never sends: by hand, as Node would fill one in.
  got.noName = await new Promise((resolve) => {
    const c = net.connect(port, '127.0.0.1', () => c.write('GET / HTTP/1.1\r\nHost:\r\n\r\n'));
    c.on('data', (d) => { resolve(Number(String(d).split(' ')[1])); c.destroy(); });
    c.on('error', () => resolve(0));
  });
  got.files = [];
  for (const p of ['/../door.mjs', '/..%2fdoor.mjs', '/door.mjs', '/page/index.html', '/%2e%2e/%2e%2e/config.js', '/../../data/auth_secrets.json', '//etc/passwd', '/media/fonts.css', '/api/health', '/api/snapshot', '/auth/config', '/auth/me', '/__proto__', '/constructor']) got.files.push([p, (await ask(p)).status]);
  got.writes = [];
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) got.writes.push((await ask('/api/channel', { method, body: method === 'OPTIONS' ? undefined : 'x'.repeat(50_000) })).status);
  got.upgrade = (await ask('/', { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version': '13' } })).error;
  got.long = (await ask('/', { headers: { 'X-Long': 'a'.repeat(20_000) } })).status;
  // A flood from one person, told apart by Cloudflare's header; somebody else is still answered.
  const flood = [];
  // Sign-ins to be checked with Twitch or Discord: a few a minute from one place, so nobody uses up everybody's.
  const guess = (ip) => ask('/api/signin', { method: 'POST', body: JSON.stringify({ way: 'twitch', proof: 'junkjunk' }), headers: { 'CF-Connecting-IP': ip, Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' } }).then((r) => r.status);
  got.guesses = [];
  for (let i = 0; i < 7; i += 1) got.guesses.push(await guess('203.0.113.77'));
  got.guesses.push(await guess('203.0.113.78'));
  for (let i = 0; i < 130; i += 1) flood.push((await ask('/page.css', { headers: { 'CF-Connecting-IP': '203.0.113.9' } })).status);
  got.flood = { first: flood[0], last: flood.at(-1) };
  got.other = (await ask('/', { headers: { 'CF-Connecting-IP': '203.0.113.10' } })).status;
  await signingIn();
  // One home, changing its IPv6 address every time; the home next door is another.
  let v6 = 0;
  for (let i = 0; i < 130; i += 1) v6 = (await ask('/page.css', { headers: { 'CF-Connecting-IP': `2001:db8:0:7::${i.toString(16)}` } })).status;
  got.v6 = [v6, (await ask('/', { headers: { 'CF-Connecting-IP': '2001:db8:0:7:1:2:3:4' } })).status, (await ask('/', { headers: { 'CF-Connecting-IP': '2001:db8:0:8::1' } })).status];
  // Cut off from outside: it comes back by itself.
  const first = community._test.child();
  first.kill('SIGKILL');
  await until(() => community._test.child() !== first);
  got.back = await until(() => community.getState().status === 'open') && (await ask('/')).status;
  // Its port taken by something else.
  const squatter = net.createServer();
  const taken = await new Promise((r) => { squatter.listen(0, config.host, () => r(squatter.address().port)); });
  await community.setSettings({ port: taken });
  await until(() => community.getState().status === 'failed');
  got.taken = community.getState().error;
  squatter.close();
  // Two changes at once leave one program, on the last one's port.
  const last = await freePort();
  await Promise.all([community.setSettings({ port }), community.setSettings({ port: last })]);
  port = last;
  got.twice = await until(() => community.getState().status === 'open' && community.getState().port === last) && (await ask('/')).status;
} finally {
  await community.setSettings({ enabled: false });
}
const closed = { state: community.getState(), child: community._test.child(), answer: (await ask('/')).status };

/*
  From the inside: a program started the same way, trying what one that had
  been taken over would.
*/
const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ss-door-')));
const inside = path.join(folder, 'in');
fs.mkdirSync(inside);
fs.writeFileSync(path.join(folder, 'secret.json'), '{"token":"made up"}');
fs.writeFileSync(path.join(inside, 'probe.mjs'), `
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
const t = (fn) => { try { fn(); return 'done'; } catch (err) { return err.code; } };
process.send({
  own: t(() => fs.readFileSync(new URL('./probe.mjs', import.meta.url))),
  outside: t(() => fs.readFileSync(${JSON.stringify(path.join(folder, 'secret.json'))})),
  list: t(() => fs.readdirSync(${JSON.stringify(folder)})),
  write: t(() => fs.writeFileSync(new URL('./new.txt', import.meta.url), 'x')),
  program: t(() => spawnSync(process.execPath, ['-v'])),
  worker: t(() => new Worker('1', { eval: true })),
  env: Object.keys(process.env),
}, () => process.exit(0));
`);
process.env.SMOKE_MADE_UP_SECRET = 'made up';
const probe = await new Promise((resolve) => {
  const p = spawn(process.execPath, [...community.lockedDown(inside), path.join(inside, 'probe.mjs')], { cwd: inside, env: community.bareEnv(), stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  let said = null;
  let err = '';
  p.stderr.on('data', (d) => { err += d; });
  p.on('message', (m) => { said = m; });
  p.on('exit', () => resolve(said || { failed: err }));
});
delete process.env.SMOKE_MADE_UP_SECRET;
fs.rmSync(folder, { recursive: true, force: true });

test('the community page is off until it is turned on: no program, no port', () => {
  assert.deepEqual(before.state, { settings: { enabled: false, port: 8082, address: '', home: '', signIn: { twitch: false, discord: false, code: true, comment: true }, shows: { recap: true, board: true, commands: true, requests: true, badges: true }, announce: { badges: true }, turnAway: { bans: true } }, status: 'off', error: '', port: 0, dashboardPort: config.port, ready: before.state.ready, signedIn: 0 });
  assert.deepEqual(Object.keys(before.state.ready).sort(), ['code', 'comment', 'discord', 'twitch']);
  assert.equal(before.child, null);
});

test('turned on, it answers on its own port with its own page, and turned off it is gone', () => {
  assert.ok(opened, `it did not open: ${JSON.stringify(openState)}`);
  assert.equal(openState.settings.address, 'comunidad.example.com');
  assert.equal(got.home.status, 200);
  assert.ok(got.home.body.includes('/page.js'));
  assert.deepEqual([got.head.status, got.head.body], [200, '']);
  assert.deepEqual({ ...JSON.parse(got.channel.body), now: undefined }, { now: undefined, name: '<b>Simón</b>', home: 'https://links.example.com/', live: got.live, signIn: { twitch: '', discord: '', code: true, comment: false }, schedule: got.schedule });
  assert.equal(closed.state.status, 'off');
  assert.equal(closed.child, null);
  assert.equal(closed.answer, 0, 'something still answers');
});

test('it answers to the address it was given and to this computer, and to no other name', () => {
  assert.equal(got.byAddress.status, 200);
  assert.deepEqual([...got.otherNames, got.noName], [421, 421, 421, 421]);
});

test('there is nothing of the dashboard on it, and no way to a file through its addresses', () => {
  assert.deepEqual(got.files.filter(([, status]) => status !== 404), []);
});

test('it takes nothing in: no writes, no live connection, no oversized headers', () => {
  // 0: closed on them while they were still sending.
  assert.ok(got.writes.every((s) => s === 405 || s === 0), String(got.writes));
  assert.ok(got.upgrade, 'a live connection was let in');
  assert.ok(got.long === 431 || got.long === 0, String(got.long));
});

test('its pages cannot run anything but their own script, nor be shown inside another site', () => {
  const csp = got.home.headers['content-security-policy'];
  assert.ok(csp.includes("default-src 'none'") && csp.includes("script-src 'self'") && csp.includes("frame-ancestors 'none'") && !csp.includes('unsafe'));
  assert.equal(got.home.headers['x-content-type-options'], 'nosniff');
  assert.equal(got.home.headers['access-control-allow-origin'], undefined);
  const page = read('../community/page/page.js');
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write|eval\(/.test(page), 'what it is told could be read as markup');
});

test('one person flooding it is stopped, and everybody else is still answered', () => {
  assert.deepEqual(got.flood, { first: 200, last: 429 });
  assert.deepEqual(got.guesses.map((s) => s === 429), [false, false, false, false, false, false, true, false], JSON.stringify(got.guesses));
  assert.equal(got.other, 200);
  assert.deepEqual(got.v6, [429, 429, 200]);
});

test('it comes back when it falls, says when its port is taken, and two changes at once leave one of it', () => {
  assert.equal(got.back, 200);
  assert.equal(got.taken, 'port_taken');
  assert.equal(got.twice, 200);
});

test('taken over from the inside, it still reads no file of yours, writes none, starts nothing and knows no secret', () => {
  assert.equal(probe.failed, undefined, probe.failed);
  assert.equal(probe.own, 'done');
  for (const what of ['outside', 'list', 'write', 'program', 'worker']) assert.equal(probe[what], 'ERR_ACCESS_DENIED', `${what}: ${probe[what]}`);
  assert.deepEqual(probe.env.filter((k) => !['SystemRoot', 'LD_LIBRARY_PATH', 'NODE_CHANNEL_FD', 'NODE_CHANNEL_SERIALIZATION_MODE'].map((x) => x.toLowerCase()).includes(k.toLowerCase())
    // Windows gives every program these itself.
    && !(process.platform === 'win32' && /^(systemdrive|windir|path|pathext|comspec|temp|tmp|userprofile|username|userdomain|homedrive|homepath|logonserver|programdata)$/i.test(k))), []);
  const door = read('../community/door.mjs');
  assert.deepEqual([...door.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]), ['node:fs', 'node:http'], 'it depends on something of the app');
});

const answers = [];
for (const what of ['channel', '', 'settings', 'constructor', '__proto__', 'toString', null, 7, {}, ['channel']]) answers.push(await community.answerTo(what));
test('the server answers it only what is on the list, whatever it asks', () => {
  assert.equal(answers[0].ok, true);
  for (const a of answers.slice(1)) assert.deepEqual(a, { ok: false });
});

test('a viewer signs in with Twitch or Discord, and only where the streamer switched it on', () => {
  assert.deepEqual([signs.off.status, signs.off.said.error], [400, 'not_accepted']);
  assert.deepEqual(signs.ways, { twitch: 'ourapp', discord: '4242', code: true, comment: false });
  assert.deepEqual(signs.nobody, { me: null });
  // The character that turns text back to front is gone from the name; the rest is as they wrote it.
  assert.deepEqual(signs.twitch.said, { me: { platform: 'twitch', name: 'Ana <3' } });
  assert.deepEqual(signs.me.me, signs.twitch.said.me);
  assert.equal(signs.me.card.level.level, 0);
  assert.deepEqual(signs.otherBrowser, { me: null });
  assert.deepEqual(signs.discord.said, { me: { platform: 'discord', name: 'Ana D' } });
  assert.equal(signs.sentBack, `http://127.0.0.1:${signs.sentBack.match(/:(\d+)/)[1]}/`);
  assert.deepEqual([signs.signedOut.said, signs.after], [{ me: null }, { me: null }]);
});

test('a signed-in viewer sees their own level, points, place and streams, and nothing the dashboard keeps besides', () => {
  const card = signs.card.card;
  assert.deepEqual(signs.card.me, { platform: 'twitch', name: 'Ana <3' });
  assert.equal(typeof card.level.level, 'number');
  assert.ok(card.level.rank === null || card.level.rank.rank >= 1);
  assert.ok(card.points.balance >= 1234, JSON.stringify(card.points));
  assert.deepEqual(card.accounts.map((a) => a.platform).sort(), ['twitch', 'youtube']);
  assert.deepEqual(Object.keys(card).sort(), ['accounts', 'bestStreak', 'level', 'points', 'since', 'streak', 'streams']);
  // Their badges count their messages, which is theirs to see: the card itself does not.
  const { badges, ...rest } = signs.card;
  assert.ok(badges.every((b) => Object.keys(b).sort().join() === 'got,n,next,of,step,what'));
  const text = JSON.stringify(rest);
  for (const kept of ['UCana', '"77"', 'support', 'uid', 'keys', 'a test', 'messages']) assert.ok(!text.includes(kept), `${kept} reached the page`);
  assert.deepEqual(signs.cardDirect.accounts.length, 2);
  assert.deepEqual([signs.stranger.level.level, signs.stranger.points.balance, signs.stranger.since, signs.stranger.accounts], [0, 0, 0, [{ platform: 'tiktok', name: 'New' }]]);
});

test('a signed-in viewer votes, enters, buys and asks, under the same rules as chat, and nobody signed out does', () => {
  const a = signs.act;
  assert.deepEqual(a.nobody, { ok: false, why: 'signed_out' });
  assert.deepEqual([a.vote, a.badVote, a.weird], [{ ok: true }, { ok: false, why: 'bad' }, { ok: false, why: 'bad' }]);
  assert.deepEqual([a.enter, a.again], [{ ok: true, tickets: 1 }, { ok: false, why: 'already' }]);
  assert.equal(a.buy.ok, true);
  assert.ok(a.buy.balance >= 1134 - 100 && a.buy.balance < 1234 + 100, JSON.stringify(a.buy));
  assert.equal(a.broke.why, 'broke');
  assert.deepEqual(a.noItem, { ok: false, why: 'gone' });
  assert.deepEqual([a.ask, a.askAgain.why, a.empty.why], [{ ok: true }, 'wait', 'empty']);
  assert.deepEqual(a.unknown, { ok: false, why: 'gone' });
  assert.deepEqual(a.stranger, [{ ok: false, why: 'broke', balance: 0 }, false]);
  assert.deepEqual(a.fast, ['ok', 'slow_down']);
  assert.deepEqual(signs.mine, { vote: 1, tickets: 1, requests: [] });
  assert.equal(signs.grew, 1);
  // Written over two lines, or meant to be a second command to Twitch: one line, as chat's always is.
  assert.deepEqual(a.bought, ['hi <b> PRIVMSG #other :spam']);
  assert.deepEqual([signs.asked.text, signs.asked.platform, signs.asked.status], ['¿Qué tal?', 'twitch', 'pending']);
});

test('what anybody sees going on has no names, ids or votes of anybody', () => {
  const n = signs.now;
  assert.deepEqual([n.poll.question, n.poll.options, n.poll.counts, n.poll.total], ['¿Qué juego?', ['Uno', 'Dos'], [0, 1], 1]);
  assert.deepEqual([n.giveaway.prize, n.giveaway.count], ['Un juego', 1]);
  assert.deepEqual(n.shop.map((i) => [i.id, i.cost]), [['hola', 100], ['caro', 999_999]]);
  assert.equal(n.questions, true);
  const text = JSON.stringify(n);
  for (const kept of ['twitch:77', '"77"', 'Ana', 'voters', 'entrants', 'actionId', 'used']) assert.ok(!text.includes(kept), `${kept} reached the page`);
});

test('the schedule shown is what Twitch shows anybody, and the page brings its own fonts', () => {
  assert.ok(Array.isArray(got.schedule) && got.schedule.length <= 5);
  for (const s of got.schedule) assert.deepEqual(Object.keys(s), ['start', 'end', 'title', 'category']);
  assert.deepEqual(got.fonts, Array(3).fill([200, 'font/woff2']));
  assert.deepEqual(got.notFonts, [404, 404]);
  assert.ok(got.home.headers['content-security-policy'].includes("font-src 'self'"));
});

test('a sign-in is a cookie no script sees and no other address gets, and the file they are kept in opens nothing', () => {
  for (const part of ['__Host-viewer=', 'Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict']) assert.ok(signs.twitch.cookies[0].includes(part), part);
  assert.ok(!signs.twitch.text.includes(signs.key) && !('session' in signs.twitch.said), 'the page was told the key');
  assert.ok(signs.key.length === 43 && !signs.kept.includes(signs.key), 'the key is in the file');
  assert.ok(!signs.kept.includes('goodtoken1'), 'what Twitch gave was kept');
  assert.deepEqual(signs.asFile, { me: null });
  assert.ok(EXCLUDED.includes('community_sessions'));
  assert.deepEqual(signs.days, ['Ana <3', null]);
});

test('a sign-in made for another app, made up, or sent by another page is not taken', () => {
  assert.deepEqual(signs.bad.map((b) => [b.status, b.said.error, b.cookies.length]), signs.bad.map(() => [400, 'not_accepted', 0]));
  assert.deepEqual([signs.down.status, signs.down.said.error], [400, 'try_again']);
  assert.deepEqual(signs.forged, [403, 403, 403, 403, 403]);
  assert.ok(signs.long === 400 || signs.long === 0, String(signs.long));
  assert.equal(signs.junk, 400);
  assert.deepEqual(signs.tries, [400, 429]);
});

test('a code typed in chat signs in whoever typed it first, once, in the browser that asked for it', () => {
  assert.ok(/^[2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{3}$/.test(signs.code), signs.code);
  assert.deepEqual([signs.codeNone.said, signs.early, signs.notTheirs, signs.twice], Array(4).fill({ error: 'code_gone' }));
  assert.deepEqual([signs.waiting, signs.notYet], [{ code: signs.code, who: null, link: false }, null]);
  assert.deepEqual(signs.typed, { platform: 'youtube', name: 'Beto' });
  assert.deepEqual(signs.confirmed.said, { me: { platform: 'youtube', name: 'Beto' } });
  assert.equal(signs.confirmed.cookies.length, 2);
  assert.deepEqual(signs.replaced, [true, null]);
  assert.equal(signs.oldCode, null);
});

test('with no stream on, the code works as a comment on the latest video, from whoever wrote it first', () => {
  const C = signs.comment;
  assert.equal(C.ways, true);
  assert.deepEqual([C.none, C.notAsked], [{ error: 'code_gone' }, 0], 'comments were looked at without anybody asking for it');
  assert.deepEqual([C.video.status, C.video.said], [200, { video: { id: 'abcdefghijk', title: 'Latest' } }]);
  assert.deepEqual([C.before.who, C.before.video.id], [null, 'abcdefghijk']);
  assert.deepEqual(C.after.who, { platform: 'youtube', name: '@noa' });
  assert.deepEqual([C.in, C.way], [{ me: { platform: 'youtube', name: '@noa' } }, ['code']]);
  assert.deepEqual(C.linking, { platform: 'youtube', name: '@kim' }, 'one held for review was not found');
  assert.deepEqual(C.off, [false, { error: 'comments_off' }]);
});

test('comments are looked at only now and then, and never with what the stream needs of the day\'s allowance', () => {
  const C = signs.comment;
  assert.equal(C.asked.filter((a) => a === 'video').length, 1);
  assert.ok(C.pace <= 1 && C.saved === C.pace, `${C.pace} looks, then ${C.saved}`);
  assert.equal(C.spent, comments.UNITS_A_DAY);
  assert.equal(C.told, true, 'the page goes on promising a comment nobody looks for');
  assert.deepEqual([C.failing, C.tries], [['try_again', 'try_again', 'try_again'], 1]);
});

const videoCheck = await (async () => {
  const youtube = await import('../../platforms/youtube.js');
  const tokens = collection('youtube_tokens');
  const had = tokens.get();
  const realFetch = globalThis.fetch;
  const video = (id, day, over = {}) => ({ id, snippet: { title: id, publishedAt: `2026-12-${day}T00:00:00Z`, liveBroadcastContent: over.live || 'none' }, status: { privacyStatus: over.privacy || 'public' }, statistics: over.closed ? {} : { commentCount: '0' } });
  const videos = [video('privatevid1', 20, { privacy: 'private' }), video('unlistedvi1', 19, { privacy: 'unlisted' }), video('upcomingvi1', 18, { live: 'upcoming' }), video('commentsoff', 17, { closed: true }), video('oldervideo1', 10), video('thelatestv1', 16)];
  const urls = [];
  const answer = (u) => {
    if (u.includes('/channels?')) return { items: [{ contentDetails: { relatedPlaylists: { uploads: 'UUx' } } }] };
    if (u.includes('/playlistItems?')) return { items: videos.map((v) => ({ contentDetails: { videoId: v.id } })) };
    if (u.includes('/videos?')) return { items: videos };
    return { items: [{ snippet: { topLevelComment: { snippet: { authorDisplayName: '@noa', authorChannelId: { value: 'UCnoa' }, textDisplay: '!signin ABC-234', publishedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z' } } } }, { snippet: { topLevelComment: { snippet: { authorDisplayName: 'gone', textDisplay: 'hi' } } } }] };
  };
  try {
    globalThis.fetch = async (url) => { urls.push(String(url)); return { ok: true, status: 200, text: async () => JSON.stringify(answer(String(url))) }; };
    tokens.set({ ...had, accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000, scope: 'https://www.googleapis.com/auth/youtube' });
    const narrow = youtube.canReadComments();
    tokens.set({ ...tokens.get(), scope: youtube.SCOPES });
    return { may: [narrow, youtube.canReadComments()], latest: await youtube.latestVideo(), held: await youtube.commentsOn('thelatestv1', { held: true }), url: urls.at(-1) };
  } finally {
    globalThis.fetch = realFetch;
    tokens.set(had);
  }
})();

test('the latest video is one anybody can watch and comment on, and a comment is whoever\'s channel wrote it', () => {
  assert.deepEqual(videoCheck.may, [false, true]);
  assert.deepEqual(videoCheck.latest, { id: 'thelatestv1', title: 'thelatestv1' });
  assert.deepEqual(videoCheck.held, [{ channelId: 'UCnoa', name: '@noa', text: '!signin ABC-234', at: Date.parse('2026-12-02T00:00:00Z') }]);
  assert.ok(videoCheck.url.includes('moderationStatus=heldForReview') && videoCheck.url.includes('order=time'));
});

test('"!signout" in chat ends every sign-in of whoever writes it, and nobody else\'s', () => {
  assert.deepEqual(signs.stillIn, { platform: 'youtube', name: 'Beto' });
  assert.deepEqual(signs.chatOut, [null, { error: 'code_gone' }, true]);
  assert.deepEqual([signs.wayOff, signs.wayOn], [null, 'Ana <3']);
  assert.equal(signs.listedOff, false, 'the dashboard still lists somebody whose way in was turned off');
});

test('the streamer and moderators see who is signed in, and turn one away until they let them back', () => {
  assert.deepEqual(signs.listed, { platform: 'twitch', name: 'Ana <3', ways: ['twitch'], devices: 2 });
  assert.deepEqual(signs.blocked, [null, null, { error: 'not_accepted' }]);
  assert.deepEqual(signs.blockedList, ['twitch:77:Ana']);
  assert.deepEqual(signs.blockedAct, { ok: false, why: 'signed_out' });
  assert.equal(signs.unknownViewer, 'community_unknown_viewer');
  assert.equal(signs.back, 'Ana <3');
  for (const op of ['viewers', 'signout', 'block', 'unblock']) assert.equal(mayAsk({ role: 'mod' }, C2S.COMMUNITY, { op }), true, op);
  assert.equal(mayAsk({ role: 'mod' }, C2S.COMMUNITY, { op: 'set' }), false);
  assert.equal(mayAsk({ role: 'page' }, C2S.COMMUNITY, { op: 'viewers' }), false);
  assert.ok(MANIFEST.some((e) => e.name === 'community_blocked') && !EXCLUDED.includes('community_blocked'), 'who was turned away is kept in backups');
  assert.equal(isLooking(C2S.COMMUNITY, { op: 'viewers' }), true, 'the screen asking who is signed in is not a moderator doing something');
});

test('a viewer sees what the page keeps of them, and ends it on every device from the page', () => {
  assert.equal(signs.keptOf.length, 2);
  for (const k of signs.keptOf) assert.deepEqual(Object.keys(k).sort(), ['at', 'until', 'way']);
  assert.equal(signs.everywhere.status, 200);
  assert.ok(signs.everywhere.cookies.some((c) => c.startsWith('__Host-viewer=;')));
  assert.deepEqual(signs.everywhereAfter, [null, null, false]);
  assert.ok(read('../community/page/index.html').includes('id="signout-all"') && read('../community/page/page.js').includes("'/api/signout/all'"));
});

test('the leaderboard shows names, places and numbers and nothing else, without the channel\'s own accounts', () => {
  const M = signs.more;
  assert.deepEqual(M.rowKeys, ['n', 'name', 'place']);
  assert.ok(M.points.includes('ana') && !M.points.includes('TheStreamer'), M.points.join());
  assert.ok(M.most <= 10);
  assert.ok(M.open.boards.length && M.open.commands.length, 'it is for anybody, signed in or not');
  assert.ok(!/UCana|own-1|"77"|uid/.test(JSON.stringify(M.open)), 'an account id reached the page');
  assert.ok(M.latest > 0, 'no stream to have a streak in');
  assert.deepEqual(M.streaks, [['Long', 3], ['Short', 2]]);
  assert.deepEqual(M.streakRows, ['Long', 'Short']);
  assert.equal(M.agree, true, 'the board and the viewer\'s own card disagree');
  assert.deepEqual(M.unit, ['', ''], 'a Discord emoji\'s code was shown');
});

test('a viewer hides from the leaderboard, whichever account they use, and still sees their own place', () => {
  const M = signs.more;
  assert.deepEqual(M.nobody, { ok: false, why: 'signed_out' });
  assert.equal(M.place[0], false);
  assert.ok(M.place[1].place >= 1 && M.place[1].n >= 1234);
  assert.deepEqual([M.odd, M.hide], [{ ok: false, why: 'bad' }, { ok: true }]);
  assert.equal(M.gone.includes('ana'), false, 'still shown after hiding');
  assert.deepEqual(M.still, { hidden: true, name: 'ana', places: M.still.places });
  assert.ok(read('../community/page/board.js').includes('r.name === mine.name'), 'the row is theirs by name, not by a place that may have moved');
  assert.deepEqual(M.still.places.points, M.place[1]);
  assert.equal(M.otherAccount, true);
  assert.deepEqual(M.back, [false, true]);
  assert.equal(M.blocked, false, 'somebody turned away is still on it');
  assert.ok(MANIFEST.some((e) => e.name === 'community_hidden') && !EXCLUDED.includes('community_hidden'));
});

test('the commands are those a viewer can use: not a moderator\'s, one turned off, one that does nothing, or one kept off the page', () => {
  const M = signs.more;
  const own = M.commands.filter((c) => !c.says);
  assert.deepEqual(own, [
    { words: ['!redes', '!links'], about: 'Todas mis redes', who: [] },
    { words: ['!skip'], about: 'skip', who: ['subscribers'] },
    { words: ['!late'], about: 'late', who: [] },
  ]);
  const words = read('../community/page/board.js');
  for (const c of M.commands.filter((x) => x.says)) assert.equal((words.match(new RegExp(`\\b${c.says}: '`, 'g')) || []).length, 2, c.says);
  assert.ok(M.commands.some((c) => c.says === 'balance'));
});

test('each list has its own switch, which cuts nobody off', () => {
  const M = signs.more;
  assert.deepEqual([M.off.boards, M.off.commands], [null, null]);
  assert.equal(M.samePid, true, 'the page was restarted for it');
  assert.deepEqual(M.shows, { recap: true, board: true, commands: true, requests: true, badges: true });
  assert.deepEqual(M.noRequests, [null, false, 'requests_off', 'requests_off']);
  assert.ok(read('../../web/components/views/CommunityView.tsx').includes('shows: { board: on }'));
  assert.ok(read('../../web/components/CommandEditorModal.tsx').includes('data-command-about'));
});

test('only the streamer opens it, and its address and port stay with this computer', () => {
  assert.deepEqual(bad, { port: 'community_bad_port', low: 'community_bad_port', address: 'community_bad_address', home: 'community_bad_home', op: 'community_unknown_op' });
  assert.equal(mayAsk({ role: 'mod' }, C2S.COMMUNITY, { op: 'state' }), false);
  assert.equal(mayAsk({ role: 'page' }, C2S.COMMUNITY, { op: 'state' }), false);
  assert.equal(mayAsk({ role: 'owner' }, C2S.COMMUNITY, { op: 'set' }), true);
  assert.ok(/mayChangeThisComputer\(ws, payload, \['set'\]\);\s*return reply\(await community\.control/.test(read('../api/ws.js')));
  assert.ok(EXCLUDED.includes('community_settings'));
});

test('a tunnel on another computer at home reaches it: it listens where the dashboard does, and trusts Cloudflare\'s header from home', () => {
  assert.ok(read('../engine/community.js').includes("send({ type: 'open', port, host: config.host,"));
  const door = read('../community/door.mjs');
  assert.ok(door.includes('return home(from) && typeof said'));
  for (const net of ['192\\.168\\.', '10\\.', '172\\.(1[6-9]|2\\d|3[01])\\.']) assert.ok(door.includes(net), net);
  // "Open on this computer" only shows where the dashboard is opened on that same computer.
  assert.ok(/const here = s && \['localhost', '127\.0\.0\.1', '\[::1\]'\]\.includes\(window\.location\.hostname\)/.test(read('../../web/components/views/CommunityView.tsx')));
});

test('viewers request games and vote from the page, through the same board as Discord', () => {
  const engine = read('../engine/community.js');
  assert.ok(engine.includes('return gameRequests.requestFromPage(person,') && engine.includes('return gameRequests.voteFromPage(person,'));
  assert.ok(engine.includes('requests: gameRequests.votedBy(person)') && engine.includes('requestsOpen: Boolean(showRequests && asking.fromPage)'));
  const now = read('../community/page/now.js');
  assert.ok(now.includes("{ what: 'request', text: field.value }") && now.includes("{ what: 'second', item: r.id }"));
  for (const k of ['many', 'requests_off']) assert.equal((now.match(new RegExp(`\\b${k}: '`, 'g')) || []).length, 2, k);
});

test('after a press, the page asks again once what everybody sees is no longer kept, so a new request shows', () => {
  assert.ok(read('../community/door.mjs').includes('const KEEP_MS = 5000;'));
  assert.ok(read('../community/page/now.js').includes('setTimeout(() => refresh(), 5500);'));
});

test('the link back goes to an https page of the streamer\'s and nowhere else', () => {
  assert.equal(community.cleanHome(' Example.com/links '), 'https://example.com/links');
  assert.equal(community.cleanHome(''), '');
  for (const no of ['http://example.com', 'javascript:alert(1)', 'data:text/html,x', 'https://a:b@example.com', 'https://localhost/', 'https://10.0.0.1/', 'two words']) assert.equal(community.cleanHome(no), null, no);
  assert.ok(read('../community/page/index.html').includes('<a id="home" class="home" hidden>'));
});

test('a signed-in viewer links an account they show is theirs, only after a yes, and only in their own browser', () => {
  const L = signs.link;
  assert.deepEqual(L.nobody, { error: 'signed_out' });
  assert.equal(L.forged, 403);
  assert.deepEqual([L.bad, L.same, L.again], [{ error: 'not_accepted' }, { error: 'already_linked' }, { error: 'already_linked' }]);
  assert.deepEqual(L.proven.said, { who: { platform: 'discord', name: 'Ana D' } });
  assert.equal(L.notYet, false, 'joined before they said yes');
  assert.deepEqual(L.asked, { code: null, who: { platform: 'discord', name: 'Ana D' }, link: true, problem: '' });
  assert.deepEqual(L.notSignIn, { error: 'code_gone' });
  const none = { code: null, who: null, link: false };
  assert.deepEqual(L.thief, [none, { error: 'signed_out' }, none, { error: 'code_gone' }]);
  assert.deepEqual(L.yes.said, { linked: { platform: 'discord', name: 'Ana D' } });
  assert.ok(L.yes.cookies.some((c) => c.startsWith('__Host-code=;')));
  assert.deepEqual(L.twice, { error: 'code_gone' });
  assert.equal(L.joined, 140, 'their points were not added together');
  assert.deepEqual(L.card, ['discord', 'twitch']);
});

test('turned away on one account is turned away on every linked one', () => {
  const L = signs.link;
  assert.deepEqual(L.shutOut, [null, { error: 'not_accepted' }, false]);
  assert.ok(L.letBack, 'not let back in');
  assert.deepEqual([L.bothKept, L.everyDevice], [['discord', 'twitch'], [null, null]]);
});
test('signed in by a code, an account is joined to another only once that same account types one more', () => {
  const A = signs.link.again2;
  assert.match(A.said.again, /^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
  assert.ok(A.ticket, 'the ticket did not last as long as the new code');
  assert.equal(A.others[0].agreed, false, 'somebody else said yes for them');
  assert.equal(A.others[1].again, A.said.again);
  assert.equal(A.others[2], false, 'joined without their yes');
  assert.equal(A.out[0], null);
  assert.equal(A.out[1], 0, 'the code outlived their "!signout"');
  assert.equal(A.agreed, true);
  assert.deepEqual(A.done, { linked: { platform: 'discord', name: 'Ana D' } });
});
test('linking by a code in chat has its own command; two accounts of one platform, or one turned away, are refused', () => {
  const L = signs.link;
  assert.deepEqual(L.crossed, [null, null], 'a code did the other thing');
  assert.deepEqual([L.typed.who, L.typed.link, L.typed.problem], [{ platform: 'youtube', name: 'Lia YT' }, true, '']);
  assert.deepEqual(L.byCode, { linked: { platform: 'youtube', name: 'Lia YT' } });
  assert.deepEqual(L.three, ['discord:88', 'twitch:77', 'youtube:UClia']);
  assert.deepEqual(L.two, ['two_of_one', { error: 'two_of_one' }, 2]);
  assert.deepEqual(L.blocked, { error: 'not_accepted' });
  assert.deepEqual([L.cancelled[0].status, L.cancelled[1]], [200, { code: null, who: null, link: false }]);
});
test('Twitch and Discord always ask which account first, so whoever is on the wrong one can change it', () => {
  const leave = read('../community/page/page.js').match(/function leaveFor[\s\S]*?\n\}/)[0];
  assert.ok(leave.includes("way === 'twitch' ? { force_verify: 'true' } : { prompt: 'consent' }"));
});

test('a viewer\'s badges come from what is already kept: the step reached, and how far the next is', () => {
  const B = signs.badges;
  assert.deepEqual(B.first.streams, { what: 'streams', n: 5, got: 5, step: 1, of: 6, next: 10 });
  assert.deepEqual(B.first.streak, { what: 'streak', n: 4, got: 3, step: 1, of: 5, next: 5 });
  assert.deepEqual([B.first.messages.got, B.first.messages.n, B.first.messages.next], [0, 99, 100]);
  assert.deepEqual([B.hundred.got, B.hundred.next], [100, 500]);
  assert.deepEqual([B.first.years.got, B.first.platforms.got, B.first.wins.got], [2, 2, 1]);
  assert.deepEqual([B.top.got, B.top.next], [250, 0], 'nothing after the last step');
  assert.ok(B.stranger.every((n) => n === 0) && !B.known, 'somebody never met has none, and is not made a record of');
});

test('played requests and shop purchases count once each, on any of their accounts, and add up when accounts are joined', () => {
  const B = signs.badges;
  assert.equal(B.noChannel, undefined, 'a badge nobody can earn here was offered');
  assert.deepEqual([B.before, B.after], [1, 2], 'the old one, plus one that was played twice');
  assert.equal(B.bought, 2);
  assert.equal(B.quiet, 1);
  assert.deepEqual(B.levels, [true, false], 'the level badge goes with levels');
  assert.deepEqual(B.shopOff, [1, undefined], 'earned stays; not earned is not offered while the shop is off');
  assert.deepEqual(B.joined, [5, 6]);
});

test('the badges have a switch, and words in both languages for each one', () => {
  const B = signs.badges;
  assert.equal(B.off, null);
  assert.ok(B.on.length >= 6);
  assert.ok(read('../../web/components/views/CommunityView.tsx').includes('shows: { badges: on }'));
  const page = read('../community/page/badges.js');
  for (const what of [...read('../engine/community-badges.js').matchAll(/\{ what: '(\w+)'/g)].map((m) => m[1])) assert.equal((page.match(new RegExp(`\\b${what}: \\['`, 'g')) || []).length, 2, what);
  assert.ok(!/innerHTML/.test(page));
  // One viewer's are gone before the next signs in on the same screen.
  assert.ok(/function showWays\(\) \{[^}]*badges\.show\(null\);/.test(read('../community/page/page.js')));
});

test('in the community since whichever is older: their first message kept, or their level', () => {
  assert.deepEqual([sinceOf({ createdAt: 5 }, { first: 9 }), sinceOf({ createdAt: 9 }, { first: 5 }), sinceOf({ createdAt: 9 }, { first: 0 }), sinceOf(null, { first: 5 }), sinceOf(null, null)], [5, 5, 9, 5, 0]);
});
