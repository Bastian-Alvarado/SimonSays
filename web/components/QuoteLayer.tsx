/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A quote on stream: the one just asked for, for as long as the Quotes screen
 * says, or always one, changing by itself. The server keeps them
 * (server/engine/quotes.js); this only draws them.
 *
 * Plain on purpose, like every layer here; a look dresses it. Its parts name
 * themselves (data-quote="frame", "text", "foot", "by", "about", "number"),
 * and the frame says data-quote-state="asked" or "always". It is drawn anew
 * for each quote, so a look's entrance plays again.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { cleanQuoteLayer, quoteLayerNow } from '../../shared/quotes.js';
import { useTick } from './AdBreakLayer';
import { CommittedInput } from './CommittedInput';

export interface Quote { id: number; text: string; by: string; game?: string; at: number; addedBy?: string }
export interface QuoteSettings { enabled: boolean; word: string; addWord: string; who: 'mods' | 'vips' | 'subs' | 'everyone'; onStream: boolean; seconds: number }

export const sampleQuote = (lang?: string): Quote => ({ id: 12, by: 'Simon', game: 'Lethal Company', at: 0, text: lang === 'es' ? 'No me perdí, estoy explorando con mucho miedo.' : 'I am not lost, I am exploring in a panic.' });

/** The largest words the frame holds. Looks change the font and the padding, so it is measured rather than worked out. */
function useLargest(key: string) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return undefined;
    const fit = () => {
      const { clientHeight, clientWidth } = el;
      if (!clientHeight || !clientWidth) return;
      let low = 6;
      let high = Math.max(low, clientHeight * 0.5);
      for (let i = 0; i < 9; i += 1) {
        const size = (low + high) / 2;
        el.style.fontSize = `${size}px`;
        if (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) low = size; else high = size;
      }
      el.style.fontSize = `${low}px`;
    };
    fit();
    let gone = false;
    // A look's font may arrive after the words do.
    document.fonts?.ready.then(() => { if (!gone) fit(); });
    if (typeof ResizeObserver === 'undefined') return () => { gone = true; };
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => { gone = true; watch.disconnect(); };
  }, [key]);
  return frame;
}

const Card = ({ quote, state, showBy, showGame }: { quote: Quote; state: 'asked' | 'always'; showBy: boolean; showGame: boolean }) => {
  const by = showBy ? quote.by : '';
  const game = showGame ? quote.game : '';
  const frame = useLargest(`${quote.text}|${by}|${game}`);
  return (
    <div
      ref={frame}
      className="w-full h-full flex flex-col justify-center overflow-hidden rounded-xl text-white font-black"
      data-quote="frame" data-quote-state={state}
      style={{ background: 'rgba(10,10,11,.72)', padding: '8cqh 4cqw', gap: '.45em' }}
    >
      <div data-quote="text" style={{ lineHeight: 1.2, overflowWrap: 'anywhere' }}>“{quote.text}”</div>
      {(by || game) && (
        <div className="flex items-baseline min-w-0 shrink-0" data-quote="foot" style={{ gap: '.7em', fontSize: 'max(.55em, 10cqh)', lineHeight: 1.3 }}>
          {by && <span className="truncate" data-quote="by" style={{ color: 'var(--overlay-accent, #ffffff)' }}>{by}</span>}
          {game && <span className="truncate" data-quote="about" style={{ opacity: 0.75 }}>{game}</span>}
          <span className="ml-auto shrink-0 tabular-nums" data-quote="number" style={{ opacity: 0.75 }}>#{quote.id}</span>
        </div>
      )}
    </div>
  );
};

export const QuoteLayer = ({ config, quotes, shown, preview }: { config: Record<string, any>; quotes?: Quote[]; shown?: Quote | null; preview?: Quote }) => {
  const c = cleanQuoteLayer(config);
  const now = useTick(!preview && c.mode === 'always' && Boolean(quotes?.length));
  const it = preview ? { quote: preview, asked: true } : quoteLayerNow({ quotes, shown }, c, now);
  if (!it) return null;
  // The wrapper is the layer's box, so the frame's own sizes can be measured against it.
  return (
    <div className="w-full h-full" style={{ containerType: 'size' }}>
      <Card key={`${it.quote.id}:${(it.quote as any).until || ''}`} quote={it.quote} state={it.asked ? 'asked' : 'always'} showBy={c.showBy} showGame={c.showGame} />
    </div>
  );
};

// ------------------------------------------------------------ its settings

const field = 'w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-1.5 py-1 text-[10px] text-zinc-300 outline-none focus:border-current-accent';
const label = 'text-[8px] font-black uppercase tracking-widest text-zinc-600';

export const QuoteLayerPanel = ({ config, patch, t }: { config: Record<string, any>; patch: (next: Record<string, any>) => void; t: any }) => {
  const c = cleanQuoteLayer(config);
  const tick = (key: 'showBy' | 'showGame', text: string) => (
    <label className="flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked={c[key]} onChange={(e) => patch({ [key]: e.target.checked })} className="accent-current-accent" data-quote-option={key} />
      <span className="text-[9px] text-zinc-400">{text}</span>
    </label>
  );
  return (
    <div className="space-y-2.5 pt-2 border-t border-zinc-800/60" onClick={(e) => e.stopPropagation()} data-quote-panel>
      <label className="block">
        <span className={label}>{t.quoteLayerMode}</span>
        <select value={c.mode} onChange={(e) => patch({ mode: e.target.value })} className={field} data-quote-mode>
          <option value="asked">{t.quoteLayerAsked}</option>
          <option value="always">{t.quoteLayerAlways}</option>
        </select>
      </label>
      {c.mode === 'always' && (
        <label className="block">
          <span className={label}>{t.quoteLayerEvery}</span>
          <CommittedInput type="number" value={String(c.every)} onCommit={(v: string) => patch({ every: Number(v) })} className={field} />
        </label>
      )}
      {tick('showBy', t.quoteLayerBy)}
      {tick('showGame', t.quoteLayerGame)}
      <p className="text-[9px] text-zinc-500 leading-relaxed">{t.quoteLayerHint}</p>
    </div>
  );
};
