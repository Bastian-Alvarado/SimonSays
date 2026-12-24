/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Writing the stream schedule. It is Twitch's: what is changed here is
 * changed there, and read back, and everything that shows it — text layers,
 * the Discord events and pages, the community page — follows from that. So
 * there is no second schedule to disagree with the first.
 *
 * Twitch keeps two kinds: a stream every week on a day, and one on a date
 * (affiliates and partners only). A weekly one is on the schedule as each of
 * its weeks, and here as one thing; deleting any week deletes them all, and
 * the next one alone can be skipped. Twitch does not let the time of a
 * weekly one change: it is made again at the new time and the old one taken
 * off, and put back should the new one be refused.
 */

import { createLogger } from '../core/logger.js';
import { refusal } from '../core/refusal.js';
import { localMoment } from './repeat.js';

const log = createLogger('stream-schedule');

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const WEEK_MINUTES = 7 * 24 * 60;
/** What Twitch takes: half an hour to 23 hours, and a title this long. */
export const SHORTEST = 30;
export const LONGEST = 1380;
export const TITLE_MAX = 140;
/** How far ahead a stream on a date can be: as far as the schedule is read (twitch.js), or it would be written and never seen again. */
export const FARTHEST = 175 * DAY;

const pad = (n) => String(n).padStart(2, '0');
const validZone = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return Boolean(tz); } catch { return false; } };

/** The moment a clock in that zone says this date and time. */
export function momentOf(date, time, tz) {
  const wanted = Date.parse(`${date}T${time}:00Z`);
  const said = (at) => { const m = localMoment(at, tz); return Date.parse(`${m.date}T00:00:00Z`) + m.minutes * MINUTE; };
  let at = wanted;
  // Twice: the first guess can land across a change of the clocks.
  for (let i = 0; i < 2; i += 1) at += wanted - said(at);
  return at;
}

/** The next time it is that weekday and hour in that zone. */
export function nextWeekly(day, time, tz, now = Date.now()) {
  const today = localMoment(now, tz);
  const date = (ahead) => new Date(Date.parse(`${today.date}T00:00:00Z`) + ahead * DAY).toISOString().slice(0, 10);
  const ahead = (day - today.day + 7) % 7;
  const at = momentOf(date(ahead), time, tz);
  return at > now + MINUTE ? at : momentOf(date(ahead + 7), time, tz);
}

/** Twitch's ids name the stream and the week; this is the stream. Empty should they ever say something else. */
function streamIn(id) {
  try { return String(JSON.parse(Buffer.from(String(id), 'base64').toString('utf8')).segmentID || ''); } catch { return ''; }
}
/** What stays the same from one week to the next: the stream in the id, or else its time of the week and its title. */
const keyOf = (s) => streamIn(s.id) || (s.weekly ? `${(Date.parse(s.start) / MINUTE) % WEEK_MINUTES}:${s.title}` : s.id);

/** What Twitch answers, as streams: each weekly one once, by the week that comes next, and the ones on a date. */
export function streamsOf(segments, now = Date.now()) {
  const weekly = new Map();
  const once = [];
  for (const s of segments.map((x) => ({ ...x, key: keyOf(x) })).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))) {
    if (!s.weekly) { once.push(s); continue; }
    const had = weekly.get(s.key);
    // The one on now is not the next one: what is skipped is the one after it.
    if (!had || (Date.parse(had.start) <= now && Date.parse(s.start) > now)) weekly.set(s.key, s);
  }
  return { weekly: [...weekly.values()], once };
}

const REFUSED = {
  scope: 'schedule_scope', affiliate: 'schedule_affiliate', overlap: 'schedule_overlap', past: 'schedule_past', title: 'schedule_title', full: 'schedule_full', gone: 'schedule_gone',
};
/** `back`: the id of a stream that was put back, which is not the one it had. */
const asRefusal = (err) => (err.why ? refusal(REFUSED[err.why] || 'twitch_failed', err.message, err.back ? { id: err.back } : undefined) : err);

/** A stream as typed: what it is, how long and when, or why not. */
export function cleanStream(raw = {}, now = Date.now()) {
  const tz = validZone(raw.tz) ? raw.tz : '';
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.time ?? '')) ? raw.time : '';
  const kind = raw.kind === 'once' ? 'once' : 'weekly';
  if (!tz || !time) throw refusal('schedule_no_time', 'a stream needs a time');
  const minutes = Math.round(Number(raw.minutes));
  if (!(minutes >= SHORTEST && minutes <= LONGEST)) throw refusal('schedule_length', 'Twitch takes streams of half an hour to 23 hours');
  const category = /^\d{1,20}$/.test(String(raw.category?.id ?? '')) ? String(raw.category.id) : '';
  const base = { kind, tz, time, minutes, title: String(raw.title ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX), category };
  if (kind === 'once') {
    const date = String(raw.date ?? '');
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw refusal('schedule_no_day', 'pick a date');
    const at = momentOf(date, time, tz);
    if (at > now + FARTHEST) throw refusal('schedule_far', 'that is too far ahead');
    return { ...base, starts: [at] };
  }
  const days = [...new Set((Array.isArray(raw.days) ? raw.days : []).map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  if (!days.length) throw refusal('schedule_no_day', 'pick a day');
  return { ...base, days, starts: days.map((d) => nextWeekly(d, time, tz, now)) };
}

const lengthOf = (s) => (s.end ? Math.round((Date.parse(s.end) - Date.parse(s.start)) / MINUTE) : 0);
/** Minutes into the week, for telling whether two weekly streams touch. */
const inWeek = (at) => (at / MINUTE) % WEEK_MINUTES;
const touch = (a, aLength, b, bLength) => {
  const gap = (inWeek(b) - inWeek(a) + WEEK_MINUTES) % WEEK_MINUTES;
  return gap < aLength || WEEK_MINUTES - gap < bLength;
};

/** One change at a time: two at once would each be told of a schedule the other has already changed. */
let line = Promise.resolve();
const inLine = (work) => { const mine = line.then(work); line = mine.catch(() => {}); return mine; };

/** The dashboard's requests. `deps`: Twitch, the streams as last read, and reading them again. */
export async function control(payload, deps) {
  return inLine(async () => {
    try {
      switch (payload.op) {
        case 'schedule_save': await save(payload.stream || {}, deps); break;
        case 'schedule_remove': await remove(payload.id, deps); break;
        case 'schedule_skip': await deps.api.saveStream((await find(payload.id, deps)).id, { is_canceled: payload.skip !== false }); break;
        case 'schedule_vacation': await vacation(payload, deps); break;
        default: throw new Error(`unknown op ${payload.op}`);
      }
    } catch (err) {
      // Refused is sometimes because Twitch has something else by now: shown as it is.
      await deps.refresh();
      throw asRefusal(err);
    }
    await deps.refresh();
    return { ok: true };
  });
}

/** The stream with this id, or the id of another week of it, asking Twitch again when it is not among what was read. */
async function find(id, deps) {
  const among = () => { const { weekly, once } = deps.streams(); return [...weekly, ...once].find((s) => s.id === id || (streamIn(id) && s.key === streamIn(id))); };
  const found = among() || (await deps.refresh(), among());
  if (!found) throw refusal('schedule_gone', 'that stream is not on Twitch any more');
  return found;
}

/** Off Twitch; gone already is as good. */
async function remove(id, { api }) {
  if (!id) throw refusal('schedule_gone', 'no stream named');
  try { await api.deleteStream(String(id)); } catch (err) { if (err.why !== 'gone') throw err; }
}

const bodyOf = (stream, start) => ({
  start_time: new Date(start).toISOString(), timezone: stream.tz, duration: String(stream.minutes), is_recurring: stream.kind === 'weekly',
  title: stream.title, ...(stream.category ? { category_id: stream.category } : {}),
});

async function save(raw, deps) {
  const { api } = deps;
  const now = Date.now();
  const stream = cleanStream(raw, now);
  if (!raw.id) {
    if (stream.starts.some((at) => at <= now)) throw refusal('schedule_past', 'that time has passed');
    const made = [];
    try {
      for (const start of stream.starts) made.push(await api.saveStream('', bodyOf(stream, start)));
    } catch (err) {
      // All the days or none: half a week would have to be found and finished by hand.
      for (const m of made) await remove(m?.id, deps).catch((e) => log.warn(`could not take back a stream: ${e.message}`));
      throw err;
    }
    log.info(`on the schedule: ${stream.starts.length} new`);
    return;
  }
  const was = await find(raw.id, deps);
  const [start] = stream.starts;
  const changed = {
    ...(stream.title !== was.title ? { title: stream.title } : {}),
    ...(stream.category !== was.categoryId ? { category_id: stream.category } : {}),
    ...(stream.minutes !== lengthOf(was) ? { duration: String(stream.minutes) } : {}),
  };
  if (!was.weekly) {
    if (stream.kind !== 'once') throw refusal('schedule_kind', 'a stream on a date cannot become weekly');
    if (start !== Date.parse(was.start)) {
      if (start <= now) throw refusal('schedule_past', 'that time has passed');
      Object.assign(changed, { start_time: new Date(start).toISOString(), timezone: stream.tz });
    }
    if (Object.keys(changed).length) await api.saveStream(was.id, changed);
    return;
  }
  if (stream.kind !== 'weekly' || stream.starts.length !== 1) throw refusal('schedule_kind', 'a weekly stream is changed one day at a time');
  const at = localMoment(Date.parse(was.start), stream.tz);
  const time = `${pad(Math.floor(at.minutes / 60))}:${pad(at.minutes % 60)}`;
  if (at.day === stream.days[0] && time === stream.time) {
    if (Object.keys(changed).length) await api.saveStream(was.id, changed);
    return;
  }
  // Another time: Twitch has no moving a weekly one, so another is made.
  if (!touch(Date.parse(was.start), lengthOf(was), start, stream.minutes)) {
    const made = await api.saveStream('', bodyOf(stream, start));
    await skipToo(was, start, made, api);
    try { await remove(was.id, deps); } catch (err) {
      await remove(made?.id, deps).catch((e) => log.warn(`could not take back a stream: ${e.message}`));
      throw err;
    }
    return;
  }
  // Over its own old hours, which Twitch refuses while they are there.
  await remove(was.id, deps);
  let made;
  try { made = await api.saveStream('', bodyOf(stream, start)); } catch (err) {
    try {
      const old = { kind: 'weekly', tz: stream.tz, minutes: Math.min(LONGEST, Math.max(SHORTEST, lengthOf(was) || stream.minutes)), title: was.title, category: was.categoryId };
      const again = nextWeekly(at.day, time, stream.tz);
      const back = await api.saveStream('', bodyOf(old, again));
      await skipToo(was, again, back, api);
      err.back = back?.id;
    } catch (e) {
      log.error(`a weekly stream was taken off and could not be put back: ${e.message}`);
      throw refusal('schedule_lost', `the stream could not be put back: ${e.message}`, { title: was.title || time });
    }
    throw err;
  }
  await skipToo(was, start, made, api);
}

/** The week that was skipped stays skipped in the one that takes its place. */
async function skipToo(was, start, made, api) {
  if (!was.canceled || !made?.id || Math.abs(start - Date.parse(was.start)) > 3.5 * DAY) return;
  await api.saveStream(made.id, { is_canceled: true }).catch((e) => log.warn(`could not skip it again: ${e.message}`));
}

/** Days off: nothing on the schedule counts between them. Without dates, back from them. */
async function vacation({ from, to, tz }, { api }) {
  if (!from && !to) return api.setVacation(null);
  const day = (v) => /^\d{4}-\d\d-\d\d$/.test(String(v ?? '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
  if (!day(from) || !day(to) || !validZone(tz)) throw refusal('schedule_no_day', 'pick both dates');
  const [start, end] = [Math.max(Date.now(), momentOf(from, '00:00', tz)), momentOf(to, '23:59', tz)];
  if (end <= start) throw refusal('schedule_vacation_order', 'the last day is before the first, or has passed');
  try { return await api.setVacation({ start: new Date(start).toISOString(), end: new Date(end).toISOString(), tz }); } catch (err) {
    // Twitch has nowhere to keep them until there is a first stream.
    if (err.why === 'gone') throw refusal('schedule_empty', 'there is no schedule yet');
    throw err;
  }
}
