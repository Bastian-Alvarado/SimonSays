/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The breaks a layout's omnibar takes: how long it is on screen, how long it
 * is away, and whether something new brings it back early. On the layer, so
 * the same bar can take breaks over a game and none on the starting screen.
 */
import React from 'react';
import { CommittedInput } from './CommittedInput';
import { TICKER_SECONDS, cleanBreaks, roundSeconds } from '../../shared/ticker.js';

interface Props {
  config: Record<string, any>;
  /** The bar the layer shows, for how long once round it takes. */
  bar: any;
  patch: (next: Record<string, any>) => void;
  t: any;
}

const box = 'w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-1.5 py-1 text-[10px] text-zinc-300 outline-none focus:border-current-accent';
const label = 'text-[8px] font-black uppercase tracking-widest text-zinc-600';

export const Tick = ({ on, onClick, text, hint, name }: { on: boolean; onClick: () => void; text: string; hint?: string; name: string }) => (
  <div className="space-y-1">
    <button
      onClick={onClick}
      aria-pressed={on}
      data-tick={name}
      className={`w-full px-2 py-1.5 rounded-md text-[9px] font-bold text-left border transition-colors ${on ? 'bg-current-accent/10 border-current-accent text-current-accent' : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:bg-zinc-800'}`}
    >
      {on ? '✓ ' : ''}{text}
    </button>
    {hint && <p className="text-[9px] text-zinc-600 leading-snug">{hint}</p>}
  </div>
);

export const TickerBreaksPanel = ({ config, bar, patch, t }: Props) => {
  const breaks = cleanBreaks(config.breaks);
  const set = (next: Record<string, any>) => patch({ breaks: cleanBreaks({ ...breaks, ...next }) });
  const round = roundSeconds(bar);
  const field = (key: 'show' | 'hide', text: string) => (
    <label className="block space-y-1">
      <span className={label}>{text}</span>
      <CommittedInput type="number" min={TICKER_SECONDS.least} max={TICKER_SECONDS.most} value={String(breaks[key])} onCommit={(v) => set({ [key]: v })} className={box} data-ticker={key} />
    </label>
  );
  return (
    <div className="space-y-2 pt-2 border-t border-zinc-800/60" onClick={(e) => e.stopPropagation()} data-ticker-breaks>
      <Tick name="breaks" on={breaks.on} onClick={() => set({ on: !breaks.on })} text={t.tickerBreaks} hint={breaks.on ? undefined : t.tickerBreaksHint} />
      {breaks.on && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {field('show', t.tickerShowFor)}
            {field('hide', t.tickerHideFor)}
          </div>
          {round > 0 && <p className="text-[9px] text-zinc-600 leading-snug">{t.tickerRound.replace('{seconds}', String(round))}</p>}
          <Tick name="news" on={breaks.news} onClick={() => set({ news: !breaks.news })} text={t.tickerNews} hint={t.tickerNewsHint} />
        </>
      )}
      <p className="text-[9px] text-zinc-600 leading-snug">{t.tickerByHand}</p>
    </div>
  );
};
