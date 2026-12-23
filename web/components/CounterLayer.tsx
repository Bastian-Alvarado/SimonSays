/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * One of the streamer's counters on stream: deaths, or any other they made on
 * the Counters screen, with its emoji, name and number. The server keeps the
 * number (server/engine/counters.js); this only draws it. A counter that was
 * deleted draws nothing.
 *
 * Plain on purpose, like every layer here; a look dresses it. Its parts name
 * themselves (data-count="frame", "emoji", "name", "number"), and for a moment
 * after the number changes the frame says data-count-changed="true", and which
 * way with data-count-way="up" or "down", so a look can answer it.
 */
import React, { useEffect, useRef, useState } from 'react';
import { CommittedInput } from './CommittedInput';
import { customEmojiUrl } from './EmojiField';

export interface CounterDef { id: string; name: string; emoji: string; perStream: boolean }

export interface CounterLayerConfig {
  counter?: string;
  /** Said instead of the counter's own name. */
  title?: string;
  showName?: boolean;
  showEmoji?: boolean;
  shape?: 'row' | 'stack';
}

/** What a counter is called: its own name, or the screen's word for deaths until it is given one. */
export const counterName = (c: CounterDef | undefined, t: any) => c?.name || (c?.id === 'deaths' ? t?.gameDeaths || 'Deaths' : '');

/** How long the frame says it changed. */
const CHANGED_MS = 900;

const Emoji = ({ value, size }: { value: string; size: string }) => {
  const url = customEmojiUrl(value);
  return url
    ? <img src={url} alt="" className="object-contain shrink-0" data-count="emoji" style={{ height: size, width: size }} />
    : <span className="shrink-0 leading-none" data-count="emoji" style={{ fontSize: size }}>{value}</span>;
};

export const CounterLayer = ({ config, counters, list, t }: {
  config: CounterLayerConfig; counters?: Record<string, number>; list?: CounterDef[]; t?: any;
}) => {
  const id = config.counter || 'deaths';
  const def = (list || []).find((c) => c.id === id);
  const value = Number(counters?.[id]) || 0;
  const [changed, setChanged] = useState<'' | 'up' | 'down'>('');
  // What was last drawn, and for which counter: choosing another in the editor is not a change of the number.
  const last = useRef({ id, value });
  useEffect(() => {
    const was = last.current;
    last.current = { id, value };
    if (was.id !== id) setChanged('');
    if (was.id !== id || was.value === value) return;
    setChanged(value > was.value ? 'up' : 'down');
    const done = setTimeout(() => setChanged(''), CHANGED_MS);
    return () => clearTimeout(done);
  }, [id, value]);

  if (!def) return null;
  const stack = config.shape === 'stack';
  const name = config.showName === false ? '' : config.title || counterName(def, t);
  const emoji = config.showEmoji === false ? '' : def.emoji;
  return (
    <div className="w-full h-full" style={{ containerType: 'size' }}>
      <div
        className={`w-full h-full flex items-center overflow-hidden rounded-xl text-white font-black ${stack ? 'flex-col justify-center text-center' : name ? 'justify-between' : 'justify-center'}`}
        data-count="frame" data-count-shape={stack ? 'stack' : 'row'} data-count-changed={changed ? 'true' : undefined} data-count-way={changed || undefined}
        style={{ background: 'rgba(10,10,11,.72)', padding: '6cqh 5cqw', gap: stack ? '3cqh' : '3cqw' }}
      >
        {(emoji || name) && (
          <span className="flex items-center min-w-0 max-w-full" style={{ gap: '2cqw' }}>
            {emoji && <Emoji value={emoji} size={stack ? 'min(26cqh, 14cqw)' : 'min(42cqh, 11cqw)'} />}
            {name && (
              <span className="truncate uppercase tracking-widest" data-count="name" style={{ fontSize: stack ? 'min(20cqh, 10cqw)' : 'min(30cqh, 7cqw)', lineHeight: 1.25 }}>{name}</span>
            )}
          </span>
        )}
        <span
          className="tabular-nums leading-none shrink-0" data-count="number"
          style={{
            fontSize: stack ? 'min(56cqh, 24cqw)' : 'min(64cqh, 17cqw)', color: 'var(--overlay-accent, #ffffff)',
            transform: changed ? 'scale(1.18)' : 'none', transition: 'transform 180ms ease-out',
          }}
        >
          {value.toLocaleString()}
        </span>
      </div>
    </div>
  );
};

/** Counters for the Library, which has none of its own. */
export const SAMPLE_COUNTERS = { counters: { deaths: 12 }, list: [{ id: 'deaths', name: '', emoji: '💀', perStream: false }] as CounterDef[] };

// ------------------------------------------------------------ its settings

const field = 'w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-1.5 py-1 text-[10px] text-zinc-300 outline-none focus:border-current-accent';
const label = 'text-[8px] font-black uppercase tracking-widest text-zinc-600';

/** Which counter: the ones there are, and the one chosen even when it has since been deleted. */
export const CounterPicker = ({ value, list, onChange, className, t }: { value: string; list: CounterDef[]; onChange: (id: string) => void; className: string; t: any }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} className={className} data-counter-picker>
    {!list.some((c) => c.id === value) && <option value={value}>{t.counterGone || 'No counter: choose one'}</option>}
    {list.map((c) => <option key={c.id} value={c.id}>{counterName(c, t)}</option>)}
  </select>
);

export const CounterLayerPanel = ({ config, patch, list, t }: { config: Record<string, any>; patch: (next: Record<string, any>) => void; list: CounterDef[]; t: any }) => {
  const id = config.counter || 'deaths';
  const tick = (key: 'showName' | 'showEmoji', text: string) => (
    <label className="flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked={config[key] !== false} onChange={(e) => patch({ [key]: e.target.checked })} className="accent-current-accent" data-counter-option={key} />
      <span className="text-[9px] text-zinc-400">{text}</span>
    </label>
  );
  return (
    <div className="space-y-2.5 pt-2 border-t border-zinc-800/60" onClick={(e) => e.stopPropagation()} data-counter-panel>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={label}>{t.counterLayerWhich || 'Counter'}</span>
          <CounterPicker value={id} list={list} onChange={(counter) => patch({ counter })} className={field} t={t} />
        </label>
        <label className="block">
          <span className={label}>{t.counterLayerShape || 'Shape'}</span>
          <select value={config.shape || 'row'} onChange={(e) => patch({ shape: e.target.value })} className={field} data-counter-shape>
            <option value="row">{t.counterLayerRow || 'In a row'}</option>
            <option value="stack">{t.counterLayerStack || 'Name above the number'}</option>
          </select>
        </label>
      </div>
      <label className="block">
        <span className={label}>{t.counterLayerTitle || 'Its name on screen'}</span>
        <CommittedInput value={config.title ?? ''} placeholder={counterName(list.find((c) => c.id === id), t)} onCommit={(v) => patch({ title: v })} className={field} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        {tick('showName', t.counterLayerShowName || 'Name')}
        {tick('showEmoji', t.counterLayerShowEmoji || 'Emoji')}
      </div>
      <p className="text-[9px] text-zinc-600 leading-relaxed">{t.counterLayerHint || 'Make counters and change their numbers on the Counters screen.'}</p>
    </div>
  );
};
