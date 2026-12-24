/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * In the step that adds a song: what to tell a viewer whose song could not be
 * added, a box for each reason (shared/song-replies.js). Folded, as most
 * streams do well with the usual words, which each empty box shows.
 */
import React, { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { SONG_REPLIES, ownSongReplies, ownSongReply } from '../../shared/song-replies.js';
import { fill } from '../words';

export const SongRepliesFields = ({ replies, onChange, t }: { replies?: Record<string, string>; onChange: (next: Record<string, string>) => void; t: any }) => {
  const own = ownSongReplies(replies);
  const [open, setOpen] = useState(false);
  const boxes = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const set = (why: string, text: string) => onChange({ ...(replies || {}), [why]: text });

  /** A variable goes in where the cursor is. */
  const insert = (why: string, name: string) => {
    const box = boxes.current[why];
    const now = replies?.[why] || '';
    const at = box?.selectionStart ?? now.length;
    const end = box?.selectionEnd ?? at;
    set(why, `${now.slice(0, at)}{${name}}${now.slice(end)}`);
    requestAnimationFrame(() => { box?.focus(); box?.setSelectionRange(at + name.length + 2, at + name.length + 2); });
  };

  return (
    <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/50" data-song-replies>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-xs font-bold text-zinc-300 hover:text-white">
        <span className="flex-1 min-w-0">{t.songReplies}</span>
        {own > 0 && <span className="text-[10px] font-bold text-[#1DB954]" data-song-replies-own>{fill(t.songRepliesCount, { n: String(own) })}</span>}
        <ChevronDown size={14} className={`text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-3 border-t border-zinc-800 pt-3">
          <p className="text-[10px] text-zinc-500 leading-relaxed">{t.songRepliesHint} {own > 0 ? t.songRepliesWhere : t.songRepliesNone}</p>
          {SONG_REPLIES.map(({ why, text, vars }) => (
            <div key={why} className="space-y-1" data-song-reply={why}>
              <div className="flex flex-wrap items-center gap-1.5">
                <label htmlFor={`song-reply-${why}`} className={`flex-1 min-w-[9rem] text-[11px] font-bold ${ownSongReply(replies, why) ? 'text-zinc-100' : 'text-zinc-400'}`}>{t[`songReply_${why}`]}</label>
                {['user', ...vars].map((name) => (
                  <button key={name} onClick={() => insert(why, name)} className="px-1.5 py-1 rounded bg-zinc-800 text-[10px] font-mono text-zinc-400 hover:text-white">{`{${name}}`}</button>
                ))}
              </div>
              <textarea
                id={`song-reply-${why}`}
                ref={(el) => { boxes.current[why] = el; }}
                value={replies?.[why] || ''}
                onChange={(e) => set(why, e.target.value)}
                placeholder={`@{user} ${text}`}
                rows={2}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-[#1DB954] resize-y"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
