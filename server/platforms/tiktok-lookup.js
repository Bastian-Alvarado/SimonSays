/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Whether a TikTok @handle is a real account, and the name on it: TikTok's
 * public embed answer (oembed), which needs no sign-in. It takes the exact
 * @handle and gives a name, no picture: TikTok has no search by name to ask.
 */

const URL_BASE = 'https://www.tiktok.com/oembed?url=https://www.tiktok.com/@';
const WAIT_MS = 6000;

let ask = (url) => fetch(url, { signal: AbortSignal.timeout(WAIT_MS) });

/** The @handle in what somebody typed or pasted: "@Ana.tt", "ana.tt" or a link to a profile. '' when there is none. */
export function handleIn(text) {
  const typed = String(text ?? '').trim();
  const link = /tiktok\.com\/@([\w.-]+)/i.exec(typed);
  const handle = (link ? link[1] : typed.replace(/^@/, '')).toLowerCase();
  return /^[\w.-]{2,64}$/.test(handle) ? handle : '';
}

/**
 * Ask TikTok about one: { state: 'found', id, name }, or { state: 'missing' }
 * when it shows no such account, or { state: 'unchecked' } when it did not
 * answer. "Missing" is TikTok's word, not proof: it also says it of some
 * accounts that are there and not shown to everybody.
 */
export async function lookup(handle) {
  try {
    const res = await ask(`${URL_BASE}${encodeURIComponent(handle)}`);
    if (res.status === 400 || res.status === 404) return { state: 'missing' };
    if (!res.ok) return { state: 'unchecked' };
    const data = await res.json();
    // The address it answers with has the @handle as TikTok writes it.
    const id = handleIn(data?.author_url);
    if (!id) return { state: 'unchecked' };
    return { state: 'found', id, name: String(data.author_name || '').trim() || id };
  } catch {
    return { state: 'unchecked' };
  }
}

/** For tests. */
export const _test = { answerWith: (fn) => { const before = ask; ask = fn; return () => { ask = before; }; } };
