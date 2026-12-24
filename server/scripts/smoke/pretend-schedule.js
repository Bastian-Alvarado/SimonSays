/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A pretend Twitch that keeps a stream schedule by Twitch's own rules, as its
 * API reference gives them: weekly streams that show as each of their weeks,
 * no two weekly ones over each other, none in the past, no moving a weekly
 * one, the whole of it gone when any week is deleted, and only the next week
 * cancelled. Not a test itself: stream-schedule.js uses it.
 */

const MIN = 60_000;
const WEEK = 7 * 24 * 60 * MIN;

export function pretendSchedule({ affiliate = true } = {}) {
  const T = { series: [], once: [], vacation: null, affiliate, calls: [], fail: null, n: 0 };
  const answer = (status, json) => new Response(status === 204 ? null : JSON.stringify(json), { status });
  const no = (status, message) => answer(status, { status, message });
  const idOf = (uid, week) => Buffer.from(JSON.stringify({ segmentID: uid, isoYear: 2026, isoWeek: week })).toString('base64');
  const uidOf = (id) => { try { return JSON.parse(Buffer.from(id, 'base64').toString()).segmentID; } catch { return ''; } };
  const shown = (s, start, week, weekly) => ({
    id: idOf(s.uid, week), start_time: new Date(start).toISOString(), end_time: new Date(start + s.minutes * MIN).toISOString(), title: s.title,
    canceled_until: s.off === start ? new Date(start + s.minutes * MIN).toISOString() : null, category: s.category ? { id: s.category, name: `Game ${s.category}` } : null, is_recurring: weekly,
  });
  const next = (s, now = Date.now()) => { let at = s.start; while (at <= now) at += WEEK; return at; };
  const all = () => {
    const out = T.once.map((s) => shown(s, s.start, 0, false));
    for (const s of T.series) for (let i = 0; i < 30; i += 1) out.push(shown(s, next(s) + i * WEEK, i, true));
    return out.sort((a, b) => a.start_time.localeCompare(b.start_time));
  };
  const overlaps = (start, minutes, but) => T.series.some((s) => {
    if (s === but) return false;
    const gap = (((start - s.start) % WEEK) + WEEK) % WEEK;
    return gap < s.minutes * MIN || WEEK - gap < minutes * MIN;
  });
  T.handle = (url, { method = 'GET', body } = {}) => {
    const u = new URL(url);
    const b = body ? JSON.parse(body) : {};
    T.calls.push([method, u.pathname.replace('/helix', ''), b]);
    if (T.fail) { const f = T.fail(method, u, b); if (f) return no(...f); }
    if (u.pathname.endsWith('/schedule/settings')) {
      if (!T.series.length && !T.once.length) return no(404, 'schedule not found');
      T.vacation = u.searchParams.get('is_vacation_enabled') === 'true' ? { start_time: u.searchParams.get('vacation_start_time'), end_time: u.searchParams.get('vacation_end_time') } : null;
      return answer(204);
    }
    if (u.pathname.endsWith('/schedule')) {
      const list = all();
      if (!list.length) return no(404, 'segments were not found');
      const from = Number(u.searchParams.get('after') || 0);
      const upTo = from + Number(u.searchParams.get('first'));
      return answer(200, { data: { segments: list.slice(from, upTo), vacation: T.vacation }, pagination: upTo < list.length ? { cursor: String(upTo) } : {} });
    }
    const uid = uidOf(u.searchParams.get('id') || '');
    const s = [...T.series, ...T.once].find((x) => x.uid === uid);
    if (method !== 'POST' && !s) return no(404, 'segment not found');
    if (method === 'DELETE') { T.series = T.series.filter((x) => x !== s); T.once = T.once.filter((x) => x !== s); return answer(204); }
    const weekly = method === 'POST' ? b.is_recurring : T.series.includes(s);
    if (method === 'POST' && !weekly && !T.affiliate) return no(403, 'Only partners and affiliates may add non-recurring broadcast segments.');
    if (method === 'PATCH' && weekly && b.start_time) return no(400, 'start_time may not be changed on a recurring segment');
    if (b.start_time && Date.parse(b.start_time) < Date.now()) return no(400, 'The date and time in the start_time field is in the past.');
    if (/badword/.test(b.title || '')) return no(400, 'The title did not pass AutoMod');
    if (weekly && (b.start_time || b.duration) && overlaps(b.start_time ? Date.parse(b.start_time) : s.start, Number(b.duration || s?.minutes), s)) return no(400, 'The segment overlaps another segment');
    const kept = s || { uid: `u${T.n += 1}` };
    if (b.start_time) kept.start = Date.parse(b.start_time);
    if (b.duration) kept.minutes = Number(b.duration);
    if (b.title !== undefined) kept.title = b.title;
    if (b.category_id !== undefined) kept.category = b.category_id;
    if (b.timezone) kept.tz = b.timezone;
    if (b.is_canceled !== undefined) kept.off = b.is_canceled ? (weekly ? next(kept) : kept.start) : null;
    if (!s) (weekly ? T.series : T.once).push(kept);
    return answer(200, { data: { segments: [shown(kept, weekly ? next(kept) : kept.start, 0, weekly)], vacation: T.vacation } });
  };
  return T;
}
