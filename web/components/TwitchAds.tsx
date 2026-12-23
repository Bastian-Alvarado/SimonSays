/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The Twitch screen's card for ads: when the next ones are, putting them off,
 * running some, and what is said in chat around them.
 */
import React, { useState } from 'react';
import { CommittedInput } from './CommittedInput';
import { fill, refusalWords } from '../words';
import { AdBreaks, clockOf, useTick } from './AdBreakLayer';
import { useSnooze } from './AdBar';
import { AD_LENGTHS, cleanAds } from '../../shared/ad-breaks.js';

const box = 'w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-current-accent';
const tag = 'block text-[9px] font-black uppercase tracking-widest text-zinc-500 mb-1.5';
const button = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-800 text-[10px] font-black uppercase tracking-widest text-zinc-300 hover:text-white hover:border-zinc-600 disabled:opacity-40';

export const TwitchAds = ({ ads, settings, request, isMod, t }: { ads?: AdBreaks | null; settings?: any; request: (payload: Record<string, any>) => Promise<any>; isMod?: boolean; t: any }) => {
  const s = cleanAds(settings);
  const now = useTick(Boolean(ads?.nextAt || ads?.running));
  const { said: snoozed, busy, snooze } = useSnooze(request, t);
  const [length, setLength] = useState(60);
  const [said, setSaid] = useState('');
  const save = (patch: Record<string, any>) => request({ op: 'ads_settings', settings: patch });
  const run = async (payload: Record<string, any>, ok: string) => {
    setSaid('…');
    try { const r = await request(payload); setSaid(r?.ok === false ? `✗ ${t.adsTestBusy}` : `✓ ${ok}`); } catch (err: any) { setSaid(`✗ ${refusalWords(t, err) || String(err?.message || err)}`); }
  };
  const running = ads?.running && ads.running.endsAt > now ? ads.running : null;
  const status = running ? fill(t.adsRunning, { time: clockOf(Math.ceil((running.endsAt - now) / 1000)) })
    : ads?.error === 'scope' ? t.refuseTwitchAdsScope
      : ads?.error === 'affiliate' ? t.refuseTwitchAffiliate
        : ads && ads.nextAt > now ? `${fill(t.adsIn, { time: clockOf(Math.ceil((ads.nextAt - now) / 1000)) })}${ads.seconds ? ` · ${fill(t.adsLong, { n: ads.seconds })}` : ''}`
          : t.adsNone;
  const line = (key: 'soon' | 'started' | 'ended', words: string) => (
    <div className="space-y-1.5" data-ads-line={key}>
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={s[key].chat} onChange={(e) => save({ [key]: { chat: e.target.checked } })} className="accent-current-accent" />
        <span className="text-[11px] text-zinc-400">{words}</span>
      </label>
      {s[key].chat && <CommittedInput as="textarea" value={s[key].message} onCommit={(v: string) => save({ [key]: { message: v } })} className={`${box} resize-y min-h-[44px]`} />}
    </div>
  );
  return (
    <div className="space-y-4" data-twitch-ads>
      <p className="text-[12px] text-zinc-300 tabular-nums" data-ads-status>{status}</p>
      <div className="flex flex-wrap gap-2 items-center">
        <button className={button} onClick={snooze} disabled={busy || Boolean(running) || !ads?.nextAt || !ads.snoozes || ads.test}>{fill(t.adsSnooze, { n: ads?.snoozes ?? 0 })}</button>
        <button className={button} onClick={() => run({ op: 'ads_test' }, t.adsTestOk)} data-ads-test>{t.adsTest}</button>
      </div>
      {!isMod && (
        <div className="flex gap-2 items-center">
          <select value={length} onChange={(e) => setLength(Number(e.target.value))} aria-label={t.adsRunLength} className={`${box} !w-auto`}>
            {AD_LENGTHS.map((n) => <option key={n} value={n}>{n} s</option>)}
          </select>
          <button className={button} onClick={() => run({ op: 'ads_run', seconds: length }, t.adsRunOk)} data-ads-run>{t.adsRun}</button>
        </div>
      )}
      {(snoozed || said) && <p className="text-[10px] text-zinc-500" role="status">{snoozed || said}</p>}
      <label className="block">
        <span className={tag}>{t.adsWarnSeconds}</span>
        <CommittedInput type="number" value={String(s.warnSeconds)} onCommit={(v: string) => save({ warnSeconds: Number(v) })} className={box} />
      </label>
      {line('soon', t.adsSaySoon)}
      {line('started', t.adsSayStarted)}
      {line('ended', t.adsSayEnded)}
      <p className="text-[10px] text-zinc-600 leading-relaxed">{t.adsHint}</p>
    </div>
  );
};
