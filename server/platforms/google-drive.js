/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Google Drive, for one thing: keeping the copies engine/away-backup.js makes
 * in the streamer's own Drive, and getting one back.
 *
 * It signs in with the Google app the streamer made for YouTube, but as a
 * sign-in of its own, with the one permission that reaches only the files
 * this app put there (drive.file): the rest of their Drive cannot be read,
 * and the YouTube sign-in is left as it is. Signing out only forgets the
 * sign-in here. It is not revoked at Google, which would take YouTube's with it.
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { collection } from '../core/store.js';
import { refusal } from '../core/refusal.js';
import { createLogger } from '../core/logger.js';
import { googleClient } from './youtube.js';

const log = createLogger('drive');
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_FOLDER = 'SimonSays backups';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';

/** Where Google is; a test points these at itself. */
const at = { auth: 'https://oauth2.googleapis.com/token', api: 'https://www.googleapis.com/drive/v3', upload: 'https://www.googleapis.com/upload/drive/v3' };
export const setDriveForTests = (next) => Object.assign(at, next);
/** Sent in pieces, so a phone never holds a whole copy in memory and one lost piece is not the whole upload. Google wants multiples of 256 KB. */
const PIECE = 8 * 1024 * 1024;
const CALL_MS = 60_000;
const PIECE_MS = 5 * 60_000;

let tokens = null;
export function initDrive() {
  tokens = collection('drive_tokens', { accessToken: '', refreshToken: '', expiresAt: 0, folder: '' });
}
export const hasApp = () => Boolean(googleClient().id && googleClient().secret);
export const connected = () => Boolean(tokens?.get().refreshToken);
/** Forgotten here only: see above. */
export const logout = () => { tokens?.set({ accessToken: '', refreshToken: '', expiresAt: 0, folder: '' }); };

async function ask(params) {
  const { id, secret } = googleClient();
  if (!id || !secret) throw refusal('drive_no_app', 'set the Google Client ID and secret under YouTube in Connections first');
  let res;
  try {
    res = await fetch(at.auth, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }),
      signal: AbortSignal.timeout(CALL_MS),
    });
  } catch (err) { throw refusal('drive_unreachable', `Google could not be reached: ${err.message}`); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Taken back, or a week old on a Google app still set to "Testing": only signing in again helps.
    if (json.error === 'invalid_grant') throw refusal('drive_signin', 'the Google Drive sign-in ended: connect it again');
    throw refusal('drive_failed', `Google refused: ${json.error_description || json.error || res.status}`, { why: json.error_description || json.error || String(res.status) });
  }
  return json;
}

export async function exchangeCode(code, redirectUri) {
  const json = await ask({ grant_type: 'authorization_code', code: String(code || ''), redirect_uri: String(redirectUri || '') });
  if (!String(json.scope || '').split(/\s+/).includes(DRIVE_SCOPE)) throw refusal('drive_not_allowed', 'the Google Drive permission was not ticked');
  if (!json.refresh_token) throw refusal('drive_signin', 'Google gave no lasting sign-in: connect it again');
  tokens.set({ accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: Date.now() + (json.expires_in || 3600) * 1000, folder: '' });
  log.info('connected');
}

async function token() {
  const t = tokens?.get() || {};
  if (!t.refreshToken) throw refusal('drive_signin', 'Google Drive is not connected');
  if (Date.now() < t.expiresAt - 60_000) return t.accessToken;
  const json = await ask({ grant_type: 'refresh_token', refresh_token: t.refreshToken });
  // Signed out, or in as somebody else, while Google answered: that one stands.
  if (tokens.get().refreshToken !== t.refreshToken) throw refusal('drive_signin', 'Google Drive is not connected');
  tokens.set({ ...tokens.get(), accessToken: json.access_token, expiresAt: Date.now() + (json.expires_in || 3600) * 1000 });
  return json.access_token;
}

/** What Google said no to, in words of ours where there is something to do about it. */
async function refused(res) {
  const text = await res.text().catch(() => '');
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  const why = json?.error?.message || text.slice(0, 200) || String(res.status);
  const reasons = [...(json?.error?.errors || []), ...(json?.error?.details || [])].map((e) => e?.reason).filter(Boolean);
  if (res.status === 401) return refusal('drive_signin', 'the Google Drive sign-in ended: connect it again');
  if (reasons.includes('storageQuotaExceeded')) return refusal('drive_full', 'the Google Drive is full');
  if (reasons.some((r) => ['accessNotConfigured', 'SERVICE_DISABLED'].includes(r)) || /has not been used in project|is disabled/i.test(why)) {
    return refusal('drive_api_off', 'the Google Drive API is not switched on in the Google project');
  }
  return Object.assign(refusal('drive_failed', `Google Drive: ${why}`, { why }), { status: res.status });
}

async function call(url, { method = 'GET', headers = {}, body, ms = CALL_MS, ok = [] } = {}) {
  const auth = `Bearer ${await token()}`;
  let res;
  try {
    res = await fetch(url, { method, headers: { Authorization: auth, ...headers }, body, redirect: 'manual', signal: ms ? AbortSignal.timeout(ms) : undefined });
  } catch (err) { throw refusal('drive_unreachable', `Google Drive could not be reached: ${err.message}`); }
  if (!res.ok && !ok.includes(res.status)) throw await refused(res);
  return res;
}

const query = (q, more = {}) => `${at.api}/files?${new URLSearchParams({ q, spaces: 'drive', pageSize: '100', ...more })}`;

/** The folder the copies are in: the one kept, else the one made before (on another device, say), else a new one. */
async function folder({ make = true } = {}) {
  const kept = tokens.get().folder;
  if (kept) {
    const res = await call(`${at.api}/files/${encodeURIComponent(kept)}?fields=id,trashed`, { ok: [404] });
    if (res.ok && !(await res.json()).trashed) return kept;
  }
  const found = await (await call(query(`name = '${DRIVE_FOLDER}' and mimeType = '${FOLDER_TYPE}' and trashed = false`, { fields: 'files(id)', orderBy: 'createdTime' }))).json();
  let id = found.files?.[0]?.id || '';
  if (!id && make) {
    const res = await call(`${at.api}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: DRIVE_FOLDER, mimeType: FOLDER_TYPE }) });
    id = (await res.json()).id;
  }
  tokens.set({ ...tokens.get(), folder: id });
  return id;
}

/** The copies there, newest first. */
export async function list() {
  const id = await folder({ make: false });
  if (!id) return [];
  const json = await (await call(query(`'${id}' in parents and trashed = false`, { fields: 'files(id,name,size,createdTime)', orderBy: 'createdTime desc' }))).json();
  return (json.files || []).map((f) => ({ id: f.id, name: String(f.name || ''), bytes: Number(f.size) || 0, at: Date.parse(f.createdTime) || 0 }));
}

/** One file sent, in pieces. `stop` is asked before each: true leaves it there, and Google forgets it by itself. */
export async function upload(file, name, { stop = () => false, onSent = () => {}, piece = PIECE, waitMs = 3000 } = {}) {
  const { size } = fs.statSync(file);
  const parent = await folder();
  const begun = await call(`${at.upload}/files?uploadType=resumable&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/gzip', 'X-Upload-Content-Length': String(size) },
    body: JSON.stringify({ name, parents: [parent] }),
  });
  const to = begun.headers.get('location');
  if (!to) throw refusal('drive_failed', 'Google Drive gave no address to send it to', { why: 'no address' });
  const fd = await fs.promises.open(file, 'r');
  try {
    let sent = 0;
    let tries = 0;
    while (sent < size) {
      if (stop()) throw refusal('away_live', 'not while the stream is on');
      const buf = Buffer.alloc(Math.min(piece, size - sent));
      await fd.read(buf, 0, buf.length, sent);
      try {
        const res = await call(to, { method: 'PUT', headers: { 'Content-Range': `bytes ${sent}-${sent + buf.length - 1}/${size}` }, body: buf, ms: PIECE_MS, ok: [308] });
        if (res.status !== 308) { onSent(size, size); return (await res.json()).id; }
        // How much of it Google has: usually all of this piece, never assumed.
        const got = /-(\d+)$/.exec(res.headers.get('range') || '');
        const next = got ? Number(got[1]) + 1 : 0;
        // Not one byte further: counted as a failed try, so it cannot go round for ever.
        if (next <= sent) throw refusal('drive_unreachable', 'Google Drive took none of it');
        sent = next;
        tries = 0;
        onSent(sent, size);
      } catch (err) {
        // The connection, or Google having a moment: three more tries at the same piece.
        if (!(err.code === 'drive_unreachable' || err.status >= 500) || tries >= 3) throw err;
        tries += 1;
        await new Promise((r) => { setTimeout(r, waitMs * tries); });
        const res = await call(to, { method: 'PUT', headers: { 'Content-Range': `bytes */${size}` }, ok: [308] }).catch(() => null);
        if (res?.ok) { onSent(size, size); return (await res.json()).id; }
        const got = /-(\d+)$/.exec(res?.headers.get('range') || '');
        if (res) sent = got ? Number(got[1]) + 1 : 0;
      }
    }
    throw refusal('drive_failed', 'Google Drive did not confirm it', { why: 'not confirmed' });
  } finally { await fd.close(); }
}

export const remove = (id) => call(`${at.api}/files/${encodeURIComponent(id)}`, { method: 'DELETE', ok: [404] });

/** One copy's bytes, as they come. */
export async function download(id) {
  const res = await call(`${at.api}/files/${encodeURIComponent(id)}?alt=media`, { ms: 0 });
  return Readable.fromWeb(res.body);
}
