/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The viewers' side of SimonSays (4.0.0, "The community update"): a program
 * of its own, on a port of its own, for an address of its own.
 *
 * The dashboard's server is not reached through here. This one is started by
 * it (server/engine/community.js) and holds nothing: no settings, no tokens,
 * no data folder — Node itself refuses it any file outside this folder, any
 * other program and any worker. What it shows it asks of the server, over
 * the pipe the two are joined by, and the server answers a short list of
 * questions and checks each one itself.
 *
 * So this file treats everybody as a stranger, and the server treats this
 * file as one too.
 *
 * Only Node's own modules, and nothing from the rest of the app: anything
 * more it could read would be more to take.
 */
import fs from 'node:fs';
import http from 'node:http';

/** What each address may ask in a minute, and how many addresses are kept count of. */
const PER_MINUTE = 120;
/** Of those, how many may sign in, or do something: buy, vote, ask, enter. */
const SIGN_INS_PER_MINUTE = 20;
/** Of those, how many are taken to Twitch or Discord to check: the server checks so many a minute for everybody, and one person is not to use them up. */
const CHECKS_PER_MINUTE = 6;
const MAX_ADDRESSES = 5000;
/** How long the server's answer is used again: a crowd opening the page asks it once. */
const KEEP_MS = 5000;
/** Longer than it waits for Twitch or Discord. */
const ANSWER_WITHIN_MS = 20_000;
const MAX_WAITING = 500;
/** What a request may carry: nothing here needs more than a token and a word. */
const MAX_BODY = 2048;
/** Ko-fi's notice of a tip: a message and, with a shop order, what was bought. */
const MAX_NOTICE = 32_768;
const NOTICES_PER_MINUTE = 60;

const page = (name, type) => ({ type, body: fs.readFileSync(new URL(`./page/${name}`, import.meta.url)) });
/** Every file there is to have, read once. An address is looked up here and never made into a path. */
const FILES = new Map([
  ['/', page('index.html', 'text/html; charset=utf-8')],
  ['/page.css', page('page.css', 'text/css; charset=utf-8')],
  ['/page.js', page('page.js', 'text/javascript; charset=utf-8')],
  ['/now.js', page('now.js', 'text/javascript; charset=utf-8')],
  ['/board.js', page('board.js', 'text/javascript; charset=utf-8')],
  ['/recap.js', page('recap.js', 'text/javascript; charset=utf-8')],
  ['/badges.js', page('badges.js', 'text/javascript; charset=utf-8')],
  ['/fonts/chakra-petch.woff2', page('fonts/chakra-petch-latin-700.woff2', 'font/woff2')],
  ['/fonts/montserrat.woff2', page('fonts/montserrat-latin.woff2', 'font/woff2')],
  ['/fonts/jetbrains-mono.woff2', page('fonts/jetbrains-mono-latin.woff2', 'font/woff2')],
]);

const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Robots-Tag': 'noindex, nofollow',
};

// ------------------------------------------------------------ the server

let asked = 0;
/** id → { done, timer } */
const waiting = new Map();

function ask(what, sent) {
  return new Promise((resolve, reject) => {
    if (!process.connected || waiting.size >= MAX_WAITING) { reject(new Error('busy')); return; }
    const id = (asked += 1);
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('no answer')); }, ANSWER_WITHIN_MS);
    waiting.set(id, { timer, resolve, reject });
    process.send({ type: 'ask', id, what, sent });
  });
}

const kept = new Map();
/** What the server says, asked at most once every few seconds however many are looking. */
function known(what) {
  const had = kept.get(what);
  if (had && Date.now() - had.at < KEEP_MS) return had.answer;
  const answer = ask(what);
  kept.set(what, { at: Date.now(), answer });
  answer.catch(() => kept.delete(what));
  return answer;
}

// ------------------------------------------------------------ who asks

const local = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
/**
 * The home network: a tunnel on another computer of the house (one that reaches
 * this one by its 192.168… address) arrives from here. Someone on the same
 * network could write the header too, but all it buys them is their own counting.
 */
const home = (a) => {
  const v4 = a.replace(/^::ffff:/, '');
  return local(a) || /^10\./.test(v4) || /^192\.168\./.test(v4) || /^172\.(1[6-9]|2\d|3[01])\./.test(v4) || /^f[cd]/i.test(a) || /^fe80:/i.test(a);
};

/** One home's IPv6 addresses are millions, all with the same first half: that half is who it is. */
function homeOf(a) {
  if (!a.includes(':') || a.includes('.')) return a;
  const [head, tail] = a.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const all = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return all.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, '')).join(':');
}

/**
 * Whose request it is, for counting. The tunnel runs on this computer or on
 * another one at home, so through it everybody arrives from there and
 * Cloudflare's header says who they are; from anywhere else the header is only
 * something they wrote. Behind another kind of proxy everybody counts as one.
 */
function addressOf(req) {
  const from = req.socket.remoteAddress || '';
  const said = req.headers['cf-connecting-ip'];
  return home(from) && typeof said === 'string' && said ? homeOf(said.slice(0, 64)) : homeOf(from);
}

let counts = new Map();
setInterval(() => { counts = new Map(); }, 60_000).unref();

function tooMany(req, kind, most) {
  const who = `${kind} ${addressOf(req)}`;
  // A list that is full counts the newcomers as one: it never grows, and never lets them past uncounted.
  const key = counts.has(who) || counts.size < MAX_ADDRESSES ? who : `${kind} everyone else`;
  const n = (counts.get(key) || 0) + 1;
  counts.set(key, n);
  return n > most;
}

let hosts = new Set();
/** Only by the address the streamer gave it, or from this computer: a page elsewhere cannot point its own name here. */
function ourName(req) {
  const name = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  return name === 'localhost' || name === '127.0.0.1' || hosts.has(name);
}

/*
  The two cookies: a sign-in, and a code waiting to be typed in chat. "__Host-"
  has the browser keep each to this address alone, so nothing else under the
  same domain can set or read one; a page elsewhere never sends them, and no
  script sees them, ours included.
*/
const SESSION = '__Host-viewer';
const TICKET = '__Host-code';
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;

function cookieOf(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim().slice(0, 100);
  }
  return '';
}

/** Sent by our own page: a browser always says where a POST comes from, and no page can change what it says. */
function fromOurPage(req) {
  let from;
  try { from = new URL(req.headers.origin); } catch { return false; }
  return from.host === String(req.headers.host || '').toLowerCase() && /^application\/json\b/.test(req.headers['content-type'] || '');
}

/** What was sent, read by `read` (as an object, unless told otherwise), or null for anything else or anything too long. */
const asObject = (text) => { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; };
function bodyOf(req, read = asObject, most = MAX_BODY) {
  return new Promise((resolve) => {
    let size = 0;
    const parts = [];
    req.on('data', (d) => { size += d.length; if (size > most) { resolve(null); req.pause(); } else parts.push(d); });
    req.on('end', () => { try { resolve(read(Buffer.concat(parts).toString('utf8'))); } catch { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}

// ------------------------------------------------------------ answers

function answer(req, res, status, type, body, extra = {}) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', ...extra });
  res.end(req.method === 'HEAD' ? undefined : body);
}
const json = (req, res, status, value, extra) => answer(req, res, status, 'application/json; charset=utf-8', JSON.stringify(value), extra);

/** The server's answer, with the keys in it turned into cookies: the page is told everything but those. */
function carry(req, res, said, extra = []) {
  const { session, ticket, seconds, ...rest } = said;
  const set = [...extra];
  if (session) set.push(cookie(SESSION, session, seconds));
  if (ticket) set.push(cookie(TICKET, ticket, seconds));
  return json(req, res, said.error ? 400 : 200, rest, set.length ? { 'Set-Cookie': set } : {});
}

/** What can be asked for (GET) and done (POST) about whoever is here. Everything is decided by the server. */
const ASKED = {
  '/api/me': async (req, res) => carry(req, res, await ask('me', { session: cookieOf(req, SESSION) })),
  '/api/code': async (req, res) => carry(req, res, await ask('code', { ticket: cookieOf(req, TICKET), session: cookieOf(req, SESSION) })),
};
const DONE = {
  '/api/signin': async (req, res, b) => carry(req, res, await ask('signin', { way: b.way, proof: b.proof, origin: req.headers.origin })),
  '/api/signout': async (req, res) => carry(req, res, await ask('signout', { session: cookieOf(req, SESSION) }), [cookie(SESSION, '', 0)]),
  '/api/signout/all': async (req, res) => carry(req, res, await ask('signout_all', { session: cookieOf(req, SESSION) }), [cookie(SESSION, '', 0)]),
  '/api/code': async (req, res) => carry(req, res, await ask('code_new', { ticket: cookieOf(req, TICKET) })),
  // The code left as a comment on YouTube: which video, and that it is looked for there.
  '/api/code/comment': async (req, res) => carry(req, res, await ask('code_comment', { ticket: cookieOf(req, TICKET) })),
  // Another account of whoever is signed in: shown to be theirs, then asked about, then one person.
  '/api/link': async (req, res, b) => carry(req, res, await ask('link', { session: cookieOf(req, SESSION), ticket: cookieOf(req, TICKET), way: b.way, proof: b.proof, origin: req.headers.origin })),
  '/api/link/confirm': async (req, res) => {
    const said = await ask('link_confirm', { session: cookieOf(req, SESSION), ticket: cookieOf(req, TICKET) });
    return carry(req, res, said, said.linked ? [cookie(TICKET, '', 0)] : []);
  },
  '/api/link/cancel': async (req, res) => carry(req, res, await ask('link_cancel', { ticket: cookieOf(req, TICKET) }), [cookie(TICKET, '', 0)]),
  '/api/do': async (req, res, b) => {
    const said = await ask('do', { session: cookieOf(req, SESSION), what: b.what, item: b.item, input: b.input, option: b.option, text: b.text });
    // Something changed: whoever asks next sees it, not the answer kept from before.
    if (said?.ok) { kept.delete('channel'); if (b.what === 'hide') kept.delete('more'); }
    return json(req, res, 200, said);
  },
  '/api/code/confirm': async (req, res) => {
    const said = await ask('code_confirm', { ticket: cookieOf(req, TICKET) });
    // Used up only by a sign-in: one not typed yet is still waited for.
    return carry(req, res, said, said.session ? [cookie(TICKET, '', 0)] : []);
  },
};
const notNow = (req, res) => json(req, res, 503, { error: 'not now' }, { 'Retry-After': '5' });

/**
 * A tip, told by Ko-fi: the one thing here that no page of ours sends, so it
 * may say no origin, and is a form with everything in one field. Passed on
 * as it came: the server knows Ko-fi by the token inside. Answers with
 * nothing but how it went, and Ko-fi sends again what was not received.
 */
async function notice(req, res) {
  const empty = (status) => answer(req, res, status, 'text/plain; charset=utf-8', '', status === 200 ? {} : { Connection: 'close' });
  if (tooMany(req, 'notice', NOTICES_PER_MINUTE)) return empty(429);
  if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers['content-type'] || '')) return empty(400);
  const data = await bodyOf(req, (text) => new URLSearchParams(text).get('data'), MAX_NOTICE);
  if (!data) return empty(400);
  let said;
  try { said = await ask('kofi', { data }); } catch { return empty(503); }
  return empty([200, 403, 404].includes(said?.status) ? said.status : 503);
}

async function handle(req, res) {
  if (!ourName(req)) return json(req, res, 421, { error: 'not this address' });
  if (tooMany(req, 'all', PER_MINUTE)) return json(req, res, 429, { error: 'too many requests' }, { 'Retry-After': '60' });
  const where = req.url.split('?')[0];
  if (req.method === 'POST' && where === '/kofi') return notice(req, res);
  if (req.method === 'POST' && Object.hasOwn(DONE, where)) {
    // Closed after a refusal: what was sent with it is not read.
    if (!fromOurPage(req)) return json(req, res, 403, { error: 'not from this page' }, { Connection: 'close' });
    if (tooMany(req, 'sign-in', SIGN_INS_PER_MINUTE)) return json(req, res, 429, { error: 'too many requests' }, { 'Retry-After': '60', Connection: 'close' });
    const body = await bodyOf(req);
    if (!body) return json(req, res, 400, { error: 'not understood' }, { Connection: 'close' });
    if ((where === '/api/signin' || where === '/api/link') && body.proof !== undefined && tooMany(req, 'check', CHECKS_PER_MINUTE)) return json(req, res, 429, { error: 'too many requests' }, { 'Retry-After': '60' });
    try { return await DONE[where](req, res, body); } catch { return notNow(req, res); }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, res, 405, { error: 'only for reading' }, { Allow: 'GET, HEAD', Connection: 'close' });
  const file = FILES.get(where);
  if (file) return answer(req, res, 200, file.type, file.body);
  if (where === '/api/channel' || where === '/api/more') {
    try { return json(req, res, 200, await known(where.slice(5))); } catch { return notNow(req, res); }
  }
  if (Object.hasOwn(ASKED, where)) {
    try { return await ASKED[where](req, res); } catch { return notNow(req, res); }
  }
  return json(req, res, 404, { error: 'nothing here' });
}

const server = http.createServer({ maxHeaderSize: 8192, headersTimeout: 10_000, requestTimeout: 15_000, keepAliveTimeout: 5000 }, (req, res) => {
  handle(req, res).catch(() => { if (!res.headersSent) json(req, res, 500, { error: 'something went wrong' }); else res.destroy(); });
});
server.maxConnections = 300;
server.on('upgrade', (req, socket) => socket.destroy());
server.on('connect', (req, socket) => socket.destroy());
server.on('clientError', (err, socket) => socket.destroy());
server.on('error', (err) => {
  if (process.connected) process.send({ type: 'failed', code: String(err.code || 'error') }, () => process.exit(1));
  else process.exit(1);
});

process.on('message', (m) => {
  if (m?.type === 'open') {
    hosts = new Set(m.hosts);
    server.listen(m.port, m.host, () => process.send({ type: 'open', port: server.address().port }));
  } else if (m?.type === 'answer') {
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    clearTimeout(w.timer);
    if (m.ok) w.resolve(m.value); else w.reject(new Error('refused'));
  }
});
// The server went, however it went: nothing is left answering on its own.
process.on('disconnect', () => process.exit(0));
// The server ends it. Ctrl+C in a terminal reaches both, and the server still has its goodbyes to say.
process.on('SIGINT', () => {});
process.send({ type: 'started' });
