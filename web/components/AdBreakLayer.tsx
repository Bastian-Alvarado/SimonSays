/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Twitch's ads on stream: a countdown before they come, and another while
 * they run, for whoever sees the stream instead of the ads. The server keeps
 * when they are (adBreaks, server/engine/ad-breaks.js); this only draws it.
 *
 * Plain on purpose, like every layer here; a look dresses it. Its parts name
 * themselves (data-ads="frame", "title", "time", "track", "fill"), and the
 * frame says data-ads-state="soon" or "running".
 */
import React, { useEffect, useState } from 'react';
import { CommittedInput } from './CommittedInput';
import { AD_LAYER_WORDS, adLayerNow, cleanAdLayer } from '../../shared/ad-breaks.js';

export interface AdBreaks {
  nextAt: number; seconds: number; snoozes: number; snoozeAt: number; prerollFree: number;
  running: { startedAt: number; endsAt: number; seconds: number; automatic: boolean } | null;
  error: string; test: boolean;
}

/** "1:05", as a countdown says it. */
export const clockOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;

/** The time now, again four times a second while there is something to count. */
export function useTick(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

export const AdBreakLayer = ({ config, ads, preview = false }: { config: Record<string, any>; ads?: AdBreaks | null; preview?: boolean }) => {
  const now = useTick(!preview && Boolean(ads?.nextAt || ads?.running));
  const c = cleanAdLayer(config);
  const shown = preview ? { state: 'running', seconds: 65, part: 0.6 } : adLayerNow(ads, c, now);
  if (!shown) return null;
  const words = shown.state === 'soon' ? c.soonText || AD_LAYER_WORDS.soon : c.runningText || AD_LAYER_WORDS.running;
  // Sized from the layer's box: the wrapper is that box, so the frame's own sizes can be measured against it.
  return (
    <div className="w-full h-full" style={{ containerType: 'size' }}>
      <div
        className="w-full h-full flex flex-col justify-center overflow-hidden rounded-xl text-white font-black"
        data-ads="frame" data-ads-state={shown.state}
        style={{ background: 'rgba(10,10,11,.72)', padding: '8cqh 4cqw', gap: '10cqh', fontSize: '34cqh' }}
      >
        <div className="flex items-baseline justify-between gap-[3cqw] min-w-0 leading-none">
          <span className="truncate" data-ads="title" style={{ fontSize: '0.8em', lineHeight: 1.15 }}>{words}</span>
          <span className="tabular-nums whitespace-nowrap" data-ads="time" style={{ color: 'var(--overlay-accent, #ffffff)' }}>{clockOf(shown.seconds)}</span>
        </div>
        <div className="w-full overflow-hidden rounded-full" data-ads="track" style={{ height: '12cqh', background: 'rgba(255,255,255,.14)' }}>
          <div className="h-full rounded-full" data-ads="fill" style={{ width: `${shown.part * 100}%`, background: 'var(--overlay-accent, #ffffff)', transition: 'width 250ms linear' }} />
        </div>
      </div>
    </div>
  );
};

// ------------------------------------------------------------ its settings

const field = 'w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-1.5 py-1 text-[10px] text-zinc-300 outline-none focus:border-current-accent';
const label = 'text-[8px] font-black uppercase tracking-widest text-zinc-600';

export const AdBreakLayerPanel = ({ config, patch, t }: { config: Record<string, any>; patch: (next: Record<string, any>) => void; t: any }) => {
  const c = cleanAdLayer(config);
  return (
    <div className="space-y-2.5 pt-2 border-t border-zinc-800/60" onClick={(e) => e.stopPropagation()} data-ads-panel>
      <p className="text-[9px] text-zinc-500 leading-relaxed">{t.adLayerHint}</p>
      <label className="block">
        <span className={label}>{t.adLayerSoonText}</span>
        <CommittedInput value={config.soonText ?? ''} placeholder={AD_LAYER_WORDS.soon} onCommit={(v: string) => patch({ soonText: v })} className={field} />
      </label>
      <label className="block">
        <span className={label}>{t.adLayerSoonSeconds}</span>
        <CommittedInput type="number" value={String(c.soonSeconds)} onCommit={(v: string) => patch({ soonSeconds: Number(v) })} className={field} />
      </label>
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={c.showRunning} onChange={(e) => patch({ showRunning: e.target.checked })} className="accent-current-accent" />
        <span className="text-[9px] text-zinc-400">{t.adLayerRunning}</span>
      </label>
      {c.showRunning && (
        <label className="block">
          <span className={label}>{t.adLayerRunningText}</span>
          <CommittedInput value={config.runningText ?? ''} placeholder={AD_LAYER_WORDS.running} onCommit={(v: string) => patch({ runningText: v })} className={field} />
        </label>
      )}
    </div>
  );
};
