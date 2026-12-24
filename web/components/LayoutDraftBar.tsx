/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What says a layout has changes viewers do not see yet, and what is done
 * about them: put on stream, or let go (shared/layout-drafts.js). The same
 * strip over the canvas on the PC and in the phone's full-screen editor.
 */
import React from 'react';
import { PencilLine } from 'lucide-react';
import { fill } from '../words';

export const LayoutDraftBar = ({ count, busy, onPut, onPutAll, onDiscard, touch = false, t }: {
  /** How many layouts have a draft, this one among them. */
  count: number; busy: boolean; onPut: () => void; onPutAll: () => void; onDiscard: () => void; touch?: boolean; t: any;
}) => {
  const chip = `shrink-0 rounded-lg px-3 text-[10px] font-black uppercase tracking-wider border disabled:opacity-40 ${touch ? 'h-10' : 'py-1.5'}`;
  // A phone held sideways has no height for the words: the strip and its buttons say it.
  const low = '[@media(max-height:500px)]:hidden';
  return (
    <div title={t.layoutDraftBar || 'Draft: viewers do not see these changes yet'} className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 bg-amber-500/10 border-amber-500/40 ${touch ? 'px-2 py-1.5 border-b' : 'px-3 py-2 mb-3 border rounded-xl'}`} onPointerDown={(e) => e.stopPropagation()} data-draft-bar>
      <PencilLine size={14} className={`shrink-0 text-amber-400 ${touch ? low : ''}`} />
      <span className={`flex-1 min-w-[9rem] text-[11px] leading-snug text-amber-200 ${touch ? low : ''}`}>{t.layoutDraftBar || 'Draft: viewers do not see these changes yet'}</span>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={onDiscard} disabled={busy} title={t.layoutDraftDiscardHint || 'Back to how it is on stream. Undo brings the draft back.'} className={`${chip} border-zinc-700 text-zinc-300 hover:text-white`} data-draft-discard>
          {t.layoutDraftDiscard || 'Discard'}
        </button>
        {count > 1 && (
          <button type="button" onClick={onPutAll} disabled={busy} className={`${chip} border-amber-500/60 text-amber-200 hover:text-white`} data-draft-put-all>
            {fill(t.layoutDraftPutAll || 'Put all {n} on stream', { n: String(count) })}
          </button>
        )}
        <button type="button" onClick={onPut} disabled={busy} className={`${chip} border-transparent bg-current-accent text-white`} data-draft-put>
          {t.layoutDraftPut || 'Put on stream'}
        </button>
      </div>
    </div>
  );
};
