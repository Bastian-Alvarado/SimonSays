/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Quotes: what was said on stream and kept. Added, put right, deleted and put
 * on the overlays here, with how chat asks for them and who else may save
 * one. From server/engine/quotes.js.
 */
import React, { useState } from 'react';
import { MessageSquareQuote, MonitorPlay, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { MAX_QUOTE_LENGTH, QUOTE_SAVERS, findQuotes } from '../../../shared/quotes.js';
import type { Command } from '../../types';
import { fill, refusalWords } from '../../words';
import type { Quote, QuoteSettings } from '../QuoteLayer';

interface Props {
  quotes: Quote[];
  settings?: QuoteSettings;
  shown?: Quote | null;
  control: (op: string, payload?: Record<string, any>) => Promise<any>;
  commands: Command[];
  /** Whether an overlay has a quotes layer to show one on. */
  onOverlay: boolean;
  language: string;
  t: any;
}

const panel = 'glass-panel rounded-3xl border border-zinc-800 p-5 space-y-4';
const heading = 'text-[11px] font-black uppercase tracking-widest text-zinc-300';
const hint = 'text-[11px] text-zinc-500 leading-relaxed';
const box = 'bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-current-accent';
const main = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-current-accent text-white text-xs font-black disabled:opacity-40';
const icon = 'p-2.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5';
/** More than this at once is not read, and is slow to draw on a phone. */
const PAGE = 50;

interface Draft { text: string; by: string; game: string }

/** The words, who said them, and the game: for a new one and for putting one right. */
const Fields = ({ draft, set, t }: { draft: Draft; set: (d: Draft) => void; t: any }) => (
  <>
    <textarea value={draft.text} onChange={(e) => set({ ...draft, text: e.target.value })} maxLength={MAX_QUOTE_LENGTH} rows={2} aria-label={t.quoteText} placeholder={t.quoteTextPlaceholder} className={`${box} w-full resize-y`} data-quote-text />
    <div className="flex flex-wrap gap-2">
      <input value={draft.by} onChange={(e) => set({ ...draft, by: e.target.value })} maxLength={60} aria-label={t.quoteBy} placeholder={t.quoteByPlaceholder} className={`${box} flex-1 min-w-[9rem]`} data-quote-by />
      <input value={draft.game} onChange={(e) => set({ ...draft, game: e.target.value })} maxLength={80} aria-label={t.quoteGame} placeholder={t.quoteGamePlaceholder} className={`${box} flex-1 min-w-[9rem]`} data-quote-game />
    </div>
  </>
);

const NEW: Draft = { text: '', by: '', game: '' };

export const QuotesView = ({ quotes, settings, shown, control, commands, onOverlay, language, t }: Props) => {
  const [draft, setDraft] = useState<Draft>(NEW);
  const [editing, setEditing] = useState<{ id: number; draft: Draft } | null>(null);
  const [asked, setAsked] = useState('');
  const [upTo, setUpTo] = useState(PAGE);
  const [said, setSaid] = useState('');
  if (!settings) return null;

  const run = async (op: string, payload: Record<string, any> = {}, ok?: (r: any) => string) => {
    setSaid('');
    try { const r = await control(op, payload); if (ok) setSaid(ok(r)); return r || true; } catch (err: any) { setSaid(refusalWords(t, err)); return null; }
  };
  const set = (patch: Partial<QuoteSettings>) => run('settings', { settings: patch });
  // Left empty, the game is the one on now; the server knows which.
  const add = async () => {
    const made = await run('add', { text: draft.text, by: draft.by, ...(draft.game.trim() ? { game: draft.game } : {}) }, (r) => fill(r.already ? t.quoteAlready : t.quoteAdded, { n: r.id }));
    if (made) setDraft(NEW);
  };
  const found: Quote[] = findQuotes(quotes, asked.replace(/^#/, '')).concat(quotes.filter((q) => String(q.id) === asked.trim().replace(/^#/, '')));
  const list = [...new Map<number, Quote>(found.map((q) => [q.id, q])).values()].sort((a, b) => b.id - a.id);
  const taken = (word: string) => commands.some((c) => c.enabled && (c.triggers || []).some((w) => String(w).trim().toLowerCase() === word));
  const word = (key: 'word' | 'addWord', about: string) => (
    <label className="block space-y-1">
      <span className="block text-xs text-zinc-300">{about}</span>
      <input key={settings[key]} defaultValue={settings[key]} maxLength={25}
        onBlur={async (e) => { const el = e.currentTarget; const typed = el.value.trim(); if (typed && typed !== settings[key]) { const kept = await run('settings', { settings: { [key]: typed } }); el.value = kept?.[key] ?? settings[key]; } else el.value = settings[key]; }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={`${box} w-40 font-mono`} data-quote-word={key} />
      {taken(settings[key]) && <span className="block text-[11px] text-amber-500">{t.builtInTaken}</span>}
    </label>
  );

  return (
    <div className="animate-fade-in space-y-5 pb-20" data-quotes-view>
      <form className={panel} onSubmit={(e) => { e.preventDefault(); add(); }} data-quote-new>
        <div className="flex items-center gap-3"><MessageSquareQuote size={16} className="text-current-accent" /><span className={heading}>{t.quotesNav}</span></div>
        <p className={hint}>{t.quotesHint}</p>
        <Fields draft={draft} set={setDraft} t={t} />
        <button type="submit" disabled={!draft.text.trim()} className={main} data-quote-add><Plus size={14} /> {t.quoteAdd}</button>
        {said && <p className="text-[11px] text-zinc-300" role="status" data-quotes-said>{said}</p>}
      </form>

      <div className={panel}>
        <div className="flex flex-wrap items-center gap-3">
          <span className={heading}>{fill(t.quotesKept, { n: quotes.length })}</span>
          {quotes.length > 0 && (
            <label className="relative flex-1 min-w-[10rem]">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" />
              <input value={asked} onChange={(e) => { setAsked(e.target.value); setUpTo(PAGE); }} aria-label={t.quotesSearch} placeholder={t.quotesSearch} className={`${box} w-full pl-8`} data-quote-search />
            </label>
          )}
        </div>
        {quotes.length > 0 && !onOverlay && <p className={hint}>{t.quotesNoLayer}</p>}
        {!quotes.length && <p className={hint}>{t.quotesNone}</p>}
        {quotes.length > 0 && !list.length && <p className={hint}>{t.quotesNotFound}</p>}
        <ul className="divide-y divide-zinc-800/70">
          {list.slice(0, upTo).map((q) => (
            <li key={q.id} className="py-3" data-quote-row={q.id}>
              {editing?.id === q.id ? (
                <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run('edit', { id: q.id, ...editing.draft })) setEditing(null); }}>
                  <Fields draft={editing.draft} set={(d) => setEditing({ id: q.id, draft: d })} t={t} />
                  <div className="flex gap-2">
                    <button type="submit" disabled={!editing.draft.text.trim()} className={main} data-quote-save>{t.quoteSave}</button>
                    <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg border border-zinc-800 text-xs text-zinc-300">{t.quoteCancel}</button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <span className="text-xs font-mono text-zinc-500 pt-0.5">#{q.id}</span>
                  <div className="flex-1 min-w-[12rem]">
                    <p className="text-sm text-zinc-100 break-words">“{q.text}”</p>
                    <p className={hint}>{[q.by, q.game, new Date(q.at).toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' }), q.addedBy ? fill(t.quoteAddedBy, { name: q.addedBy }) : ''].filter(Boolean).join(' · ')}</p>
                  </div>
                  <div className="flex ml-auto">
                    {shown?.id === q.id
                      ? <button onClick={() => run('hide')} title={t.quoteHide} aria-label={t.quoteHide} className={`${icon} text-current-accent`} data-quote-hide><X size={15} /></button>
                      : <button onClick={() => run('show', { id: q.id })} title={t.quoteShow} aria-label={t.quoteShow} className={icon} data-quote-show><MonitorPlay size={15} /></button>}
                    <button onClick={() => setEditing({ id: q.id, draft: { text: q.text, by: q.by, game: q.game || '' } })} title={t.quoteEdit} aria-label={t.quoteEdit} className={icon} data-quote-edit><Pencil size={15} /></button>
                    <button onClick={() => { if (window.confirm(fill(t.quoteRemoveAsk, { n: q.id }))) run('remove', { id: q.id }); }} title={t.quoteRemove} aria-label={t.quoteRemove} className={`${icon} hover:text-rose-400`} data-quote-remove><Trash2 size={15} /></button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
        {list.length > upTo && <button onClick={() => setUpTo(upTo + PAGE)} className="px-4 py-2 rounded-lg border border-zinc-800 text-xs text-zinc-300" data-quote-more>{fill(t.quotesMore, { n: list.length - upTo })}</button>}
      </div>

      <div className={panel} data-quote-settings>
        <span className={heading}>{t.quotesChat}</span>
        <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={settings.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="accent-current-accent" data-quote-switch="enabled" /> {t.quotesChatOn}</label>
        {settings.enabled && (
          <>
            <div className="flex flex-wrap gap-x-6 gap-y-4">
              {word('word', t.quotesWordAsk)}
              {word('addWord', t.quotesWordAdd)}
              <label className="block space-y-1">
                <span className="block text-xs text-zinc-300">{t.quotesWho}</span>
                <select value={settings.who} onChange={(e) => set({ who: e.target.value as QuoteSettings['who'] })} className={box} data-quote-who>
                  {QUOTE_SAVERS.map((w: string) => <option key={w} value={w}>{t[`quotesWho_${w}`]}</option>)}
                </select>
              </label>
            </div>
            <p className={hint}>{fill(t.quotesChatHint, { ask: settings.word, add: settings.addWord })}</p>
            <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={settings.onStream} onChange={(e) => set({ onStream: e.target.checked })} className="accent-current-accent" data-quote-switch="onStream" /> {t.quotesOnStream}</label>
          </>
        )}
        <label className="flex items-center gap-2 text-xs text-zinc-300">{t.quotesSeconds}
          <input key={settings.seconds} type="number" min={3} max={120} defaultValue={settings.seconds} onBlur={(e) => { if (e.target.value !== '' && Number(e.target.value) !== settings.seconds) set({ seconds: Number(e.target.value) }); else e.target.value = String(settings.seconds); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={`${box} w-20 text-right`} data-quote-seconds /></label>
      </div>
    </div>
  );
};
