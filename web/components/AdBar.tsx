/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Twitch's ads in the dock, on whichever tab is open: how long until they
 * come, from five minutes before, with the button that puts them off, and how
 * long they still have while they run. From server/engine/ad-breaks.js.
 */
import React, { useState } from 'react';
import { Tv } from 'lucide-react';
import { fill, refusalWords } from '../words';
import { AdBreaks, clockOf, useTick } from './AdBreakLayer';

const FROM_MS = 5 * 60_000;

/** Putting the next ads off: the press, and what came of it. */
export const useSnooze = (request: (payload: Record<string, any>) => Promise<any>, t: any) => {
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const snooze = async () => {
    setSaid(''); setBusy(true);
    try { await request({ op: 'ads_snooze' }); setSaid(t.adsSnoozed); } catch (err: any) { setSaid(refusalWords(t, err) || String(err?.message || err)); } finally { setBusy(false); }
    setTimeout(() => setSaid(''), 6000);
  };
  return { said, busy, snooze };
};

export const AdBar = ({ ads, request, t }: { ads?: AdBreaks | null; request: (payload: Record<string, any>) => Promise<any>; t: any }) => {
  const now = useTick(Boolean(ads?.nextAt || ads?.running));
  const { said, busy, snooze } = useSnooze(request, t);
  if (!ads) return null;
  const running = ads.running && ads.running.endsAt > now ? ads.running : null;
  const left = ads.nextAt - now;
  if (!running && (left <= 0 || left > FROM_MS)) return said ? <p className="mt-2 px-2 text-[11px] text-zinc-400" role="status">{said}</p> : null;
  const clock = clockOf(Math.ceil((running ? running.endsAt - now : left) / 1000));
  return (
    <div className="mt-2 rounded-lg border border-[#9146FF]/50 bg-[#9146FF]/10 px-2 py-1.5" data-ad-bar={running ? 'running' : 'soon'}>
      <div className="flex flex-wrap items-center gap-2">
        <Tv size={14} className="text-[#bf94ff] shrink-0" />
        <p className="flex-1 min-w-[8rem] text-[11px] text-zinc-200 tabular-nums">
          {ads.test && <b>{t.adsTestTag} · </b>}{fill(running ? t.adsRunning : t.adsIn, { time: clock })}
        </p>
        {!running && !ads.test && (
          <button onClick={snooze} disabled={busy || !ads.snoozes} title={ads.snoozes ? undefined : t.refuseNoSnoozes} className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 bg-[#9146FF] text-white disabled:opacity-40" data-ad-snooze>
            {fill(t.adsSnooze, { n: ads.snoozes })}
          </button>
        )}
      </div>
      {said && <p className="text-[11px] text-zinc-400" role="status">{said}</p>}
    </div>
  );
};
