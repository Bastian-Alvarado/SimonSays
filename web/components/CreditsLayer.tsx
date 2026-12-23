/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The end credits: everybody who was part of the stream, rolling up the
 * layer like a film's. The server gathers the names (server/engine/credits.js);
 * this rolls them.
 *
 * What is rolling does not change under the reader: a pass takes the names as
 * they are when it begins, and somebody new is in the next one. It begins
 * when the layer appears, and again when OBS shows a source that was hidden.
 *
 * Plain on purpose, like every layer here; a look dresses it. Its parts name
 * themselves (data-credits="frame", "roll", "title", "part", "heading",
 * "names", "name", "number", "more", "ending"), each part says which it is
 * (data-credits-part="raids"), and the frame says data-credits-state="rolling",
 * "done" or "empty".
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CommittedInput } from './CommittedInput';
import { cleanCredits, creditsToRoll, CREDIT_PARTS, CREDITS_ENDING, CREDITS_TITLE } from '../../shared/credits.js';

export interface StreamCredits { n: number; title: string; parts: { part: string; names: { name: string; n?: number }[]; more: number }[] }

export const CreditsLayer = ({ config, credits }: { config: Record<string, any>; credits?: StreamCredits | null }) => {
  const said = JSON.stringify(config);
  const c = useMemo(() => cleanCredits(config), [said]);
  const [pass, setPass] = useState(0);
  const [done, setDone] = useState(false);
  const latest = useRef(credits);
  latest.current = credits;
  const some = Boolean(credits?.parts?.length);
  // The names as they are when a pass begins; the first to arrive are taken at once.
  const rolling = useMemo(() => creditsToRoll(latest.current, c), [c, pass, some]);

  const frame = useRef<HTMLDivElement>(null);
  const roll = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ frame: 0, roll: 0 });
  useLayoutEffect(() => {
    const measure = () => setSize((was) => {
      const now = { frame: frame.current?.offsetHeight || 0, roll: roll.current?.offsetHeight || 0 };
      return was.frame === now.frame && was.roll === now.roll ? was : now;
    });
    measure();
    const watch = new ResizeObserver(measure);
    if (frame.current) watch.observe(frame.current);
    if (roll.current) watch.observe(roll.current);
    return () => watch.disconnect();
  }, [rolling]);

  const again = () => { setDone(false); setPass((n) => n + 1); };
  // A browser source left loaded behind another scene begins when it is shown, not wherever it had got to.
  useEffect(() => {
    const shown = (e: any) => { if (e?.detail?.active) again(); };
    window.addEventListener('obsSourceActiveChanged', shown);
    return () => window.removeEventListener('obsSourceActiveChanged', shown);
  }, []);

  const seconds = size.roll ? (size.frame + size.roll) / c.speed : 0;
  const state = done ? 'done' : rolling.length ? 'rolling' : 'empty';
  return (
    <div ref={frame} className="w-full h-full overflow-hidden text-white font-black text-center" data-credits="frame" data-credits-state={state} style={{ fontSize: c.size }}>
      <style>{'@keyframes creditsRoll { from { transform: translateY(var(--credits-from)); } to { transform: translateY(var(--credits-to)); } }'}</style>
      <div
        key={pass} ref={roll} data-credits="roll" className="flex flex-col"
        onAnimationEnd={(e) => { if (e.animationName === 'creditsRoll') { if (c.loop) again(); else setDone(true); } }}
        style={{
          '--credits-from': `${size.frame}px`, '--credits-to': `${-size.roll}px`,
          gap: '1.6em', padding: '0 0.5em', visibility: seconds && !done ? 'visible' : 'hidden', willChange: 'transform',
          // The Library shows the names rather than waiting for them to come up.
          animation: seconds && !done ? `creditsRoll ${seconds}s linear ${config.preview ? -(size.frame * 0.85) / c.speed : 0}s 1 both` : 'none',
        } as React.CSSProperties}
      >
        <div data-credits="title" style={{ fontSize: '1.7em', lineHeight: 1.15, color: 'var(--overlay-accent, #ffffff)' }}>{c.title || CREDITS_TITLE}</div>
        {rolling.map(({ part, heading, names, more }) => (
          <section key={part} data-credits="part" data-credits-part={part}>
            <div className="uppercase" data-credits="heading" style={{ fontSize: '0.62em', letterSpacing: '0.18em', marginBottom: '0.8em', color: 'var(--overlay-accent, #ffffff)' }}>{heading}</div>
            <div data-credits="names" style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(c.columns, names.length)}, minmax(0, 1fr))`, gap: '0.35em 1em' }}>
              {names.map((x, i) => (
                <div key={i} className="truncate" data-credits="name" style={{ lineHeight: 1.3 }}>
                  {x.name}
                  {c.numbers && x.n ? <span className="tabular-nums" data-credits="number" style={{ marginLeft: '0.5em', fontSize: '0.7em', opacity: 0.65 }}>{x.n.toLocaleString('es-MX')}</span> : null}
                </div>
              ))}
            </div>
            {more > 0 && <div data-credits="more" style={{ fontSize: '0.7em', opacity: 0.65, marginTop: '0.6em' }}>y {more.toLocaleString('es-MX')} más</div>}
          </section>
        ))}
        <div data-credits="ending" style={{ fontSize: '1.2em', lineHeight: 1.2 }}>{c.ending || CREDITS_ENDING}</div>
      </div>
    </div>
  );
};

/** Credits for the Library, which has no stream of its own. */
export const SAMPLE_CREDITS: StreamCredits = {
  n: 12, title: '', parts: [
    { part: 'subs', names: [{ name: 'Luna' }, { name: 'Mateo' }], more: 0 },
    { part: 'raids', names: [{ name: 'Valentina', n: 42 }], more: 0 },
    { part: 'chat', names: ['Diego', 'Sofía', 'Bruno', 'Camila'].map((name) => ({ name })), more: 0 },
  ],
};

// ------------------------------------------------------------ its settings

const field = 'w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-1.5 py-1 text-[10px] text-zinc-300 outline-none focus:border-current-accent';
const label = 'text-[8px] font-black uppercase tracking-widest text-zinc-600';

export const CreditsLayerPanel = ({ config, patch, credits, t }: { config: Record<string, any>; patch: (next: Record<string, any>) => void; credits?: StreamCredits | null; t: any }) => {
  const c = cleanCredits(config);
  const inPart = (id: string) => { const p = credits?.parts.find((x) => x.part === id); return p ? p.names.length + p.more : 0; };
  const text = (key: 'title' | 'ending' | 'without', words: string, placeholder: string) => (
    <label className="block">
      <span className={label}>{words}</span>
      <CommittedInput value={config[key] ?? ''} placeholder={placeholder} onCommit={(v: string) => patch({ [key]: v })} className={field} />
    </label>
  );
  const slide = (key: 'size' | 'speed', words: string, min: number, max: number, step: number) => (
    <label className="block">
      <span className={label}>{words}</span>
      <input type="range" min={min} max={max} step={step} value={c[key]} onChange={(e) => patch({ [key]: Number(e.target.value) })} className="w-full accent-current-accent" data-credits-option={key} />
    </label>
  );
  const tick = (key: 'numbers' | 'loop', words: string) => (
    <label className="flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked={c[key]} onChange={(e) => patch({ [key]: e.target.checked })} className="accent-current-accent" data-credits-option={key} />
      <span className="text-[9px] text-zinc-400">{words}</span>
    </label>
  );
  return (
    <div className="space-y-2.5 pt-2 border-t border-zinc-800/60" onClick={(e) => e.stopPropagation()} data-credits-panel>
      <p className="text-[9px] text-zinc-500 leading-relaxed">{t.creditsHint}</p>
      {text('title', t.creditsTitle, CREDITS_TITLE)}
      {text('ending', t.creditsEnding, CREDITS_ENDING)}
      <div className="space-y-1">
        <span className={label}>{t.creditsParts}</span>
        {CREDIT_PARTS.map(({ id, heading }) => (
          <div key={id} className="flex items-center gap-2" data-credits-setting={id}>
            <input type="checkbox" checked={c.parts[id]} aria-label={heading} onChange={(e) => patch({ parts: { ...c.parts, [id]: e.target.checked } })} className="accent-current-accent" />
            <CommittedInput value={c.headings[id] ?? ''} placeholder={heading} onCommit={(v: string) => patch({ headings: { ...c.headings, [id]: v } })} className={field} />
            <span className="w-7 shrink-0 text-right text-[9px] tabular-nums text-zinc-500" title={t.creditsNow}>{inPart(id)}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {slide('size', t.creditsSize, 14, 120, 2)}
        {slide('speed', t.creditsSpeed, 20, 600, 10)}
        <label className="block">
          <span className={label}>{t.creditsColumns}</span>
          <select value={c.columns} onChange={(e) => patch({ columns: Number(e.target.value) })} className={field} data-credits-option="columns">
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <div className="space-y-1.5 self-end">
          {tick('numbers', t.creditsNumbers)}
          {tick('loop', t.creditsLoop)}
        </div>
      </div>
      {text('without', t.creditsWithout, 'Nightbot, StreamElements')}
    </div>
  );
};
