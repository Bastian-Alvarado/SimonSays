/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A code left as a comment on YouTube (4.0.0), for when there is no stream to
 * type it in: on the streamer's latest video, by whoever is signing in or
 * linking on the community page. YouTube says which channel wrote a comment,
 * as it does of a line in chat, so it proves the same.
 *
 * Looked for only while somebody's page is open and waiting for one, at a
 * pace for everybody together and within a share of the day's allowance:
 * strangers ask for this, and what is left is for the stream's own chat.
 */
import { createLogger } from '../core/logger.js';
import * as youtube from '../platforms/youtube.js';

const log = createLogger('community');

/** Between two looks at a video's comments, however many are waiting. */
let LOOK_EVERY_MS = 12_000;
/** The latest video is asked about this often at most. */
const VIDEO_FOR_MS = 10 * 60_000;
/** And after failing, not again for this long. */
const FAILED_FOR_MS = 60_000;
/** Of YouTube's 10,000 units a day: the most these looks take, and what they always leave. */
export const UNITS_A_DAY = 1000;
export const LEAVE_UNITS = 2500;
/** A look still not answered counts as lost after this. */
const LOST_MS = 30_000;

let yt = youtube;
let spent = { day: '', units: 0 };
let latest = { until: 0, said: null, asking: null };
/** video id → { at, busy, looks, failing } */
const looked = new Map();

/** YouTube is signed in, and allowed to read comments. */
export const ready = () => yt.canReadComments();

/** Takes `units` from today's share, or says no. */
function may(units) {
  const day = yt.youtubeDay();
  if (spent.day !== day) spent = { day, units: 0 };
  if (spent.units + units > UNITS_A_DAY || yt.usageToday().left - units < LEAVE_UNITS) return false;
  spent.units += units;
  return true;
}

/** Whether comments can still be looked at today: YouTube signed in, and something left of the share. */
export function open() {
  if (!ready()) return false;
  const used = spent.day === yt.youtubeDay() ? spent.units : 0;
  return used < UNITS_A_DAY && yt.usageToday().left - 1 >= LEAVE_UNITS;
}

/** The video to comment on: { id, title }, or { error }. Asked about once however many want it, and no sooner again for having failed. */
export async function videoToUse(now = Date.now()) {
  if (!ready()) return { error: 'comments_off' };
  if (latest.asking) return latest.asking;
  if (now < latest.until) return latest.said;
  if (!may(3)) return { error: 'comments_off' };
  const mine = latest = { until: 0, said: null, asking: null };
  mine.asking = yt.latestVideo().then((video) => {
    Object.assign(mine, { until: now + VIDEO_FOR_MS, said: video || { error: 'no_video' } });
  }).catch((err) => {
    log.warn(`the latest YouTube video could not be found: ${err.message}`);
    Object.assign(mine, { until: now + FAILED_FOR_MS, said: { error: 'try_again' } });
  }).then(() => { mine.asking = null; return mine.said; });
  return mine.asking;
}

/**
 * A look at a video's newest comments, if it is time for one. Not waited for:
 * the page asks again every few seconds, and `found` has been told by then.
 * Every other look is at those YouTube holds for review, where a comment that
 * is only a code often ends up: whose it is is as certain there.
 */
export function look(videoId, found, now = Date.now()) {
  const had = looked.get(videoId) || { at: 0, busy: false, looks: 0, failing: false };
  if (now - had.at < (had.busy ? LOST_MS : LOOK_EVERY_MS) || !ready() || !may(1)) return null;
  const mine = { at: now, busy: true, looks: had.looks + 1, failing: had.failing };
  if (looked.size > 50) looked.clear();
  looked.set(videoId, mine);
  return yt.commentsOn(videoId, { held: had.looks % 2 === 1 })
    // Oldest first, by when each came to say what it says: the first to write a code is who it is for, not who copied it.
    .then((list) => { for (const c of list.sort((a, b) => a.at - b.at)) found(c); mine.failing = false; })
    .catch((err) => { if (!mine.failing) log.warn(`comments on YouTube could not be read: ${err.message}`); mine.failing = true; })
    .finally(() => { mine.busy = false; });
}

export const _test = {
  setYouTube: (fake) => { yt = fake || youtube; spent = { day: '', units: 0 }; latest = { until: 0, said: null, asking: null }; looked.clear(); },
  every: (ms) => { LOOK_EVERY_MS = ms; },
  spent: () => spent.units,
};
