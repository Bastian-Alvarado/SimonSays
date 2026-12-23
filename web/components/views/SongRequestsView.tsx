/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Song requests: what viewers may ask for, the list as it will play, what has
 * played, and what is blocked. From server/engine/song-requests.js.
 */
import React from 'react';
import { Music, Trash2, X } from 'lucide-react';
import { fill } from '../../words';
import { BlockButtons, SongList, SongRow, useSongControl, type SongState } from '../SongList';

interface Props { state?: SongState; control: (op: string, payload?: Record<string, any>) => Promise<any>; connected: boolean; t: any }

const panel = 'glass-panel rounded-3xl border border-zinc-800 p-6 space-y-4';
const heading = 'text-[11px] font-black uppercase tracking-widest text-zinc-300 flex-1';
const hint = 'text-[11px] text-zinc-500 leading-relaxed';
const box = 'bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white';

export const SongRequestsView = ({ state, control, connected, t }: Props) => {
  const { busy, said, run } = useSongControl(control, t);
  if (!state) return null;
  const s = state.settings;
  const set = (settings: Record<string, any>) => run('settings', { settings });
  const tick = (label: string, on: boolean, change: (on: boolean) => void, mark: string) => (
    <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} className="accent-current-accent" data-songs-switch={mark} /> {label}</label>
  );
  /** Kept as it is left, so half a number is not. */
  const number = (label: string, value: number, max: number, change: (n: number) => void, mark: string) => (
    <label className="flex items-center gap-2 text-xs text-zinc-300">{label}
      <input key={value} type="number" min={0} max={max} defaultValue={value} onBlur={(e) => { if (e.target.value !== '' && Number(e.target.value) !== value) change(Number(e.target.value)); else e.target.value = String(value); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={`${box} w-20 text-right`} data-songs-number={mark} /></label>
  );
  const word = (label: string, key: 'ask' | 'undo' | 'list') => (
    <label className="flex items-center gap-2 text-xs text-zinc-300">{label}
      <input key={s.chat[key]} defaultValue={s.chat[key]} maxLength={25} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== s.chat[key]) set({ chat: { ...s.chat, [key]: e.target.value } }); else e.target.value = s.chat[key]; }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={`${box} w-28`} data-songs-word={key} /></label>
  );
  return (
    <div className="animate-fade-in space-y-6 pb-20" data-songs-view>
      <div className={panel}>
        <div className="flex items-center gap-3"><Music size={16} className="text-current-accent" /><span className={heading}>{t.songsNav || 'Song requests'}</span></div>
        <p className={hint}>{t.songsHint || 'Songs asked for with a command whose action has the Spotify step “Add to Queue”. They play in order, between the songs of your own playlist. The list is emptied when the stream ends.'}</p>
        {!connected && <p className="text-[11px] text-amber-500">{t.songsOffline || 'Spotify is not connected. Connect it on the Connections screen.'}</p>}
        {tick(t.songsOpen || 'Take requests', s.open, (open) => set({ open }), 'open')}
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {number(t.songsMaxMinutes || 'Longest song, in minutes', s.maxMinutes, 180, (maxMinutes) => set({ maxMinutes }), 'max')}
          {number(t.songsPerPerson || 'Songs waiting per person', s.perPerson, 50, (perPerson) => set({ perPerson }), 'each')}
        </div>
        <p className={hint}>{t.songsLimitsHint || '0 is no limit. You and your moderators have none.'}</p>
        {tick(t.songsExplicit || 'Songs with explicit lyrics', s.explicit, (explicit) => set({ explicit }), 'explicit')}
        {tick(t.songsChat || 'Ready-made chat commands', s.chat.enabled, (enabled) => set({ chat: { ...s.chat, enabled } }), 'chat')}
        <p className={hint}>{t.songsChatHint || 'Viewers ask for a song, take back their last one, or see the list. A command of your own with the same word answers instead.'}</p>
        {s.chat.enabled && <div className="flex flex-wrap gap-x-6 gap-y-3">{word(t.songsWordAsk || 'Ask', 'ask')}{word(t.songsWordUndo || 'Take back', 'undo')}{word(t.songsWordList || 'The list', 'list')}</div>}
        {said && <p className="text-[11px] text-zinc-400" role="status">{said}</p>}
      </div>

      <div className={panel}>
        <div className="flex items-center gap-2">
          <span className={heading}>{t.songsList || 'To play'}</span>
          {state.list.some((r) => r.status === 'waiting') && <button onClick={() => { if (window.confirm(t.songsClearAsk || 'Take every waiting song off the list?')) run('clear'); }} disabled={busy} className="text-[11px] text-zinc-400 hover:text-white inline-flex items-center gap-1" data-songs-clear><Trash2 size={12} /> {t.songsClear || 'Clear the list'}</button>}
        </div>
        <SongList state={state} control={control} t={t} />
      </div>

      {state.played.length > 0 && (
        <details className={panel} data-songs-played>
          <summary className={`${heading} cursor-pointer`}>{fill(t.songsPlayed || 'Played lately ({count})', { count: state.played.length })}</summary>
          <div className="space-y-2 pt-3">{state.played.map((r) => <SongRow key={r.id} song={r} t={t}><BlockButtons song={r} run={run} busy={busy} t={t} /></SongRow>)}</div>
        </details>
      )}

      <div className={panel} data-songs-blocked>
        <span className={heading}>{t.songsBlocked || 'Blocked'}</span>
        {s.blocked.length === 0 && <p className={hint}>{t.songsBlockedNone || 'Nothing blocked. Use the buttons beside a song to block it or its artist.'}</p>}
        <div className="flex flex-wrap gap-2">
          {s.blocked.map((b) => (
            <span key={`${b.kind}:${b.id}:${b.name}`} className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 pl-3 pr-1 py-1 text-xs text-zinc-300">
              {b.kind === 'artist' ? fill(t.songsBlockedArtist || '{name} (artist)', { name: b.name }) : `${b.name} · ${b.artist}`}
              <button onClick={() => run('unblock', b)} disabled={busy} className="w-7 h-7 flex items-center justify-center text-zinc-500 hover:text-white" title={t.songsUnblock || 'Unblock'} aria-label={`${t.songsUnblock || 'Unblock'}: ${b.name}`} data-song-unblock><X size={12} /></button>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
