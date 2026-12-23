/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The counters: numbers kept by hand, deaths and any others the streamer
 * makes. Each is changed here, named, put on an overlay as a layer of its own
 * and on the dock as a button. From server/engine/counters.js.
 */
import React, { useState } from 'react';
import { Hash, Layers, LayoutGrid, Minus, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { counterBuiltinId } from '../../../shared/dock-builtins.js';
import { firstFreeSlot, pageCount } from '../../../shared/dock-pages.js';
import { MAX_LAYERS } from '../../../shared/layout-formats.js';
import { DockButton } from '../../types';
import { copyText } from '../../utils';
import { fill, refusalWords } from '../../words';
import { counterName, type CounterDef } from '../CounterLayer';
import { EmojiField, customEmojiUrl } from '../EmojiField';

interface Props {
  counters: Record<string, number>;
  list: CounterDef[];
  /** Change a number, or the counters there are. Answers, or refuses. */
  control: (payload: Record<string, any>) => Promise<any>;
  layouts: any[];
  setLayouts: (layouts: any[]) => void;
  dockButtons: DockButton[];
  setDockButtons: (buttons: DockButton[]) => void;
  dockPages?: number;
  emojis: any[];
  /** A moderator changes counters and the dock; the layouts are the streamer's. */
  readOnly?: boolean;
  t: any;
}

const panel = 'glass-panel rounded-3xl border border-zinc-800 p-5 space-y-4';
const hint = 'text-[11px] text-zinc-500 leading-relaxed';
const box = 'bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white';
const round = 'w-10 h-10 rounded-xl border flex items-center justify-center disabled:opacity-30';
const small = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-[11px] text-zinc-300 hover:border-zinc-600 disabled:opacity-40';

const newId = () => Math.random().toString(36).slice(2, 11);
const token = (id: string) => (id === 'deaths' ? '{deaths}' : `{counter.${id}}`);
/** Whether a layer shows this counter: one of its own, or a text with it in. */
const shows = (layer: any, id: string) => (layer.type === 'counter' && (layer.config?.counter || 'deaths') === id)
  || (layer.type === 'text' && [token(id), `{counter.${id}}`].some((k) => String(layer.config?.text || '').includes(k)));

/**
 * A box that keeps what is being typed while the number, or the name, is
 * changed from somewhere else, and hands it over on leaving it. Left without
 * typing, it changes nothing: chat may have counted one meanwhile.
 */
const Held = ({ value, onCommit, ...rest }: { value: string; onCommit: (next: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur'>) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest} value={draft ?? value} onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== null && draft.trim() !== value) onCommit(draft.trim()); setDraft(null); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
};

export const CountersView = ({ counters, list, control, layouts, setLayouts, dockButtons, setDockButtons, dockPages, emojis, readOnly, t }: Props) => {
  const [said, setSaid] = useState('');
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  // Which counter is asking for the overlay to go on, and what the last one said.
  const [placing, setPlacing] = useState('');
  const [placed, setPlaced] = useState<{ id: string; layout: string } | null>(null);
  const [copied, setCopied] = useState('');

  const run = async (payload: Record<string, any>) => {
    setSaid('');
    try { await control(payload); return true; } catch (err: any) { setSaid(refusalWords(t, err)); return false; }
  };
  const create = async () => {
    if (await run({ op: 'create', name, emoji })) { setName(''); setEmoji(''); }
  };
  const place = (id: string, layoutId: string) => {
    const layout = layouts.find((l) => l.id === layoutId);
    if (!layout || (layout.layers || []).length >= MAX_LAYERS) return;
    // Each a little under the last, so a second does not land on the first and hide it.
    const already = (layout.layers || []).filter((l: any) => l.type === 'counter').length;
    const layer = { type: 'counter', uid: newId(), x: 60, y: 60 + (already % 7) * 124, width: 420, height: 110, config: { counter: id } };
    setLayouts(layouts.map((l) => (l.id === layoutId ? { ...l, layers: [...(l.layers || []), layer] } : l)));
    setPlacing('');
    setPlaced({ id, layout: layout.name });
  };
  const toDock = (c: CounterDef) => {
    const pages = pageCount({ pages: dockPages });
    setDockButtons([...dockButtons, {
      id: newId(), actionId: '', builtin: counterBuiltinId(c.id, 'add'), label: `${counterName(c, t)} +1`, page: 0, slot: firstFreeSlot(dockButtons, 0, pages),
      // A server's own emoji is a picture, which a dock button's icon cannot be.
      color: '', icon: customEmojiUrl(c.emoji) ? '' : c.emoji, image: '',
    } as DockButton]);
  };

  return (
    <div className="animate-fade-in space-y-5 pb-20" data-counters-view>
      <div className={panel}>
        <div className="flex items-center gap-3"><Hash size={16} className="text-current-accent" /><span className="text-[11px] font-black uppercase tracking-widest text-zinc-300">{t.countersNav || 'Counters'}</span></div>
        <p className={hint}>{t.countersHint || 'Numbers you keep by hand: deaths, jumpscares, coffees. Change them here, from chat with an action, or with a dock button.'}</p>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); create(); }} data-counter-new>
          <EmojiField value={emoji} onChange={setEmoji} customEmojis={emojis} title={t.counterEmoji || 'Emoji'} t={{ ...t, greetNoRole: t.counterEmoji || 'Emoji' }} />
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label={t.counterNew || 'New counter'} placeholder={t.counterNamePlaceholder || 'e.g. Jumpscares'} className={`${box} flex-1 min-w-[9rem] py-2`} data-counter-new-name />
          <button type="submit" disabled={!name.trim()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-current-accent text-white text-xs font-black disabled:opacity-40" data-counter-create><Plus size={14} /> {t.counterAdd || 'Add'}</button>
        </form>
        {said && <p className="text-[11px] text-amber-500" role="alert" data-counters-said>{said}</p>}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {list.map((c) => {
          const value = counters[c.id] ?? 0;
          const called = counterName(c, t);
          const on = layouts.filter((l) => (l.layers || []).some((x: any) => shows(x, c.id))).map((l) => l.name);
          const onDock = dockButtons.some((b) => b.builtin === counterBuiltinId(c.id, 'add'));
          return (
            <div key={c.id} className={panel} data-counter={c.id}>
              <div className="flex items-center gap-2">
                <EmojiField size="sm" value={c.emoji} onChange={(next) => run({ op: 'edit', id: c.id, emoji: next })} customEmojis={emojis} title={t.counterEmoji || 'Emoji'} t={{ ...t, greetNoRole: t.counterEmoji || 'Emoji' }} />
                {/* Emptied, deaths goes back to what the screens call it; the others keep the name they had. */}
                <Held value={called} onCommit={(next) => { if (next || c.id === 'deaths') run({ op: 'edit', id: c.id, name: next }); }} maxLength={40} aria-label={t.counterName || 'Name'} className={`${box} flex-1 min-w-0 font-bold`} data-counter-name />
                {c.id !== 'deaths' && (
                  <button onClick={() => { if (window.confirm(fill(t.counterRemoveAsk || 'Delete {name}? Its layers, dock buttons and steps stop working.', { name: called }))) run({ op: 'remove', id: c.id }); }} title={t.counterRemove || 'Delete'} className="p-2 text-zinc-500 hover:text-rose-400" data-counter-remove><Trash2 size={14} /></button>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button onClick={() => run({ name: c.id, op: 'subtract' })} disabled={!value} title={t.counterLess || 'One fewer'} className={`${round} border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600`} data-counter-less><Minus size={16} /></button>
                <Held
                  value={String(value)} type="number" min={0} max={999999} aria-label={t.counterSet || 'Set the number'} title={t.counterSet || 'Set the number'}
                  onCommit={(next) => { if (next !== '' && Number.isFinite(Number(next))) run({ name: c.id, op: 'set', value: String(Math.max(0, Math.round(Number(next)))) }); }}
                  className="w-28 bg-transparent text-center text-3xl font-black tabular-nums text-white outline-none rounded-lg focus:bg-zinc-950" data-counter-value
                />
                <button onClick={() => run({ name: c.id, op: 'add' })} title={t.counterMore || 'One more'} className={`${round} border-current-accent/60 bg-current-accent/10 text-current-accent hover:bg-current-accent/20`} data-counter-more><Plus size={16} /></button>
                <button onClick={() => { if (window.confirm(fill(t.counterResetAsk || 'Put {name} back to zero?', { name: called }))) run({ name: c.id, op: 'reset' }); }} disabled={!value} title={t.counterReset || 'Back to zero'} className="ml-auto p-2 text-zinc-500 hover:text-white disabled:opacity-30" data-counter-reset><RotateCcw size={16} /></button>
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300">
                <input type="checkbox" checked={c.perStream} onChange={(e) => run({ op: 'edit', id: c.id, perStream: e.target.checked })} className="accent-current-accent" data-counter-per-stream /> {t.counterPerStream || 'Back to zero on each new stream'}
              </label>

              <div className="flex flex-wrap items-center gap-2">
                {!readOnly && <button onClick={() => { setPlaced(null); setPlacing(placing === c.id ? '' : c.id); }} className={small} aria-expanded={placing === c.id} data-counter-to-overlay><Layers size={13} /> {t.counterToOverlay || 'Add to an overlay'}</button>}
                {onDock
                  ? <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500" data-counter-on-dock><LayoutGrid size={13} /> {t.counterOnDock || 'On the dock'}</span>
                  : <button onClick={() => toDock(c)} className={small} data-counter-to-dock><LayoutGrid size={13} /> {t.counterToDock || 'Add to the dock'}</button>}
              </div>
              {placing === c.id && (
                <div className="space-y-2" data-counter-place>
                  <p className={hint}>{layouts.length ? t.counterToOverlayPick || 'Which overlay?' : t.counterNoLayouts || 'There are no overlays yet. Make one on the Overlays screen.'}</p>
                  <div className="flex flex-wrap gap-2">{layouts.map((l) => {
                    const full = (l.layers || []).length >= MAX_LAYERS;
                    return <button key={l.id} onClick={() => place(c.id, l.id)} disabled={full} title={full ? fill(t.layoutFull || 'This overlay is full: {max} layers at most.', { max: MAX_LAYERS }) : undefined} className={small} data-counter-layout={l.id}>{l.name}{full ? ` (${MAX_LAYERS}/${MAX_LAYERS})` : ''}</button>;
                  })}</div>
                </div>
              )}
              {placed?.id === c.id && <p className="text-[11px] text-zinc-200" role="status" data-counter-placed>{fill(t.counterOnOverlay || 'Added to {layout}. Move it on the Overlays screen.', { layout: placed.layout })}</p>}
              {on.length > 0 && placed?.id !== c.id && <p className={hint} data-counter-on>{fill(t.counterOnLayouts || 'On: {names}', { names: on.join(', ') })}</p>}
              <button onClick={() => { if (copyText(token(c.id))) setCopied(c.id); }} className="block text-left text-[10px] text-zinc-600 hover:text-zinc-400" title={t.variablesCopy || 'Copy'} data-counter-token>
                {fill(t.counterUse || 'In messages and text layers: {token}', { token: token(c.id) })}{copied === c.id ? ' ✓' : ''}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
