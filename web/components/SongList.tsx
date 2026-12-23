/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The songs viewers asked for, in the order they play: who asked, how long
 * each is, and what can be done with it. The Song requests screen's list and
 * the dock's Songs tab, from server/engine/song-requests.js.
 */
import React, { useState } from 'react';
import { Plus, Loader2, ArrowUpToLine, X, Ban, Undo2, Music, SkipForward, UserX } from 'lucide-react';
import { refusalWords, fill } from '../words';

export interface Song {
  id: string; trackId: string; name: string; artist: string; artists: { id: string; name: string }[]; coverUrl: string; durationMs: number; explicit: boolean; url: string;
  by: { name: string; platform: string }; at: number; status: 'waiting' | 'next' | 'playing' | 'played'; dropped?: boolean; endedAt?: number;
}
export interface Blocked { kind: 'song' | 'artist'; id: string; name: string; artist: string }
export interface SongState {
  settings: { open: boolean; maxMinutes: number; perPerson: number; explicit: boolean; blocked: Blocked[]; chat: { enabled: boolean; ask: string; undo: string; list: string } };
  list: Song[]; played: Song[];
}
type Control = (op: string, payload?: Record<string, any>) => Promise<any>;

export const songClock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
const small = 'w-8 h-8 shrink-0 rounded-md border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white hover:border-zinc-600 flex items-center justify-center disabled:opacity-40';

/** One song, with the buttons it is given. */
export const SongRow = ({ song, note, children, t }: { song: Song; note?: string; children?: React.ReactNode; t: any }) => (
  <div className={`flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 ${song.status === 'playing' ? 'border-current-accent bg-current-accent/10' : 'border-zinc-800 bg-zinc-900/40'} ${song.dropped ? 'opacity-50' : ''}`} data-song={song.id} data-song-status={song.dropped ? 'dropped' : song.status}>
    {song.coverUrl ? <img src={song.coverUrl} alt="" className="w-9 h-9 rounded shrink-0 object-cover" /> : <span className="w-9 h-9 rounded shrink-0 bg-zinc-800 flex items-center justify-center text-zinc-600"><Music size={14} /></span>}
    <div className="flex-1 min-w-[120px]">
      <div className="text-xs font-bold text-white break-words">{song.name}{song.explicit && <span className="ml-1 text-[9px] font-black text-zinc-500 border border-zinc-700 rounded px-1" title={t.songsExplicitTag || 'Explicit lyrics'}>E</span>}</div>
      <div className="text-[11px] text-zinc-500 break-words">{song.artist} · {songClock(song.durationMs)}</div>
      <div className="text-[11px] text-current-accent break-words">{note ? `${note} · ` : ''}{song.by.name ? fill(t.songsAskedBy || 'Asked for by {name}', { name: song.by.name }) : (t.songsAddedHere || 'Added from here')}</div>
    </div>
    <div className="flex items-center gap-1">{children}</div>
  </div>
);

/** Its Block song and Block artist buttons. */
export const BlockButtons = ({ song, run, busy, t }: { song: Song; run: (op: string, payload?: Record<string, any>) => void; busy: boolean; t: any }) => (
  <>
    <button onClick={() => run('block', { id: song.id, what: 'song' })} disabled={busy} className={small} title={t.songsBlockSong || 'Block this song'} aria-label={t.songsBlockSong || 'Block this song'} data-song-block><Ban size={13} /></button>
    <button onClick={() => run('block', { id: song.id, what: 'artist' })} disabled={busy} className={small} title={fill(t.songsBlockArtist || 'Block {artist}', { artist: song.artists?.[0]?.name || song.artist })} aria-label={fill(t.songsBlockArtist || 'Block {artist}', { artist: song.artists?.[0]?.name || song.artist })} data-song-block-artist><UserX size={13} /></button>
  </>
);

/** The refusals and the presses, the same on the screen and in the dock. */
export const useSongControl = (control: Control, t: any) => {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const run = async (op: string, payload: Record<string, any> = {}, ok?: (r: any) => string) => {
    setBusy(true); setSaid('');
    try { const r = await control(op, payload); if (ok) setSaid(ok(r)); return true; } catch (err: any) { setSaid(refusalWords(t, err) || String(err?.message || err)); return false; } finally { setBusy(false); }
  };
  return { busy, said, run };
};

export const SongList = ({ state, control, compact = false, t }: { state?: SongState; control: Control; compact?: boolean; t: any }) => {
  const { busy, said, run } = useSongControl(control, t);
  const [text, setText] = useState('');
  const list = state?.list || [];
  const add = async () => {
    if (!text.trim() || busy) return;
    if (await run('add', { text }, (r) => fill(t.songsAdded || 'Added: {song} by {artist}', { song: r?.name ?? '', artist: r?.artist ?? '' }))) setText('');
  };
  return (
    <div className={`space-y-2 ${compact ? 'p-1' : ''}`} data-song-list>
      <div className="flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} maxLength={300} placeholder={t.songsAddPlaceholder || 'Song and artist, or a Spotify link'} aria-label={t.songsAddPlaceholder || 'Song and artist, or a Spotify link'} className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" data-song-add-text />
        <button onClick={add} disabled={busy || !text.trim()} className="px-3 rounded-lg bg-current-accent text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-40" data-song-add>{busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} {t.songsAdd || 'Add'}</button>
      </div>
      {said && <p className="text-[11px] text-zinc-400" role="status" data-songs-said>{said}</p>}
      {state && !state.settings.open && <p className="text-[11px] text-amber-500">{t.songsClosedNote || 'Requests are closed: only you and your moderators can add songs.'}</p>}
      {list.length === 0 && <p className="text-[11px] text-zinc-500 italic">{t.songsNone || 'No songs asked for yet.'}</p>}
      {list.map((s) => (
        <SongRow key={s.id} song={s} t={t} note={s.dropped ? (t.songsDropped || 'Will be skipped') : s.status === 'playing' ? (t.songsPlaying || 'Playing') : s.status === 'next' ? (t.songsNext || 'Next') : ''}>
          {s.dropped
            ? <button onClick={() => run('keep', { id: s.id })} disabled={busy} className={small} title={t.songsKeep || 'Play it after all'} aria-label={t.songsKeep || 'Play it after all'} data-song-keep><Undo2 size={13} /></button>
            : (
              <>
                {s.status === 'waiting' && <button onClick={() => run('first', { id: s.id })} disabled={busy} className={small} title={t.songsFirst || 'Move to the front'} aria-label={t.songsFirst || 'Move to the front'} data-song-first><ArrowUpToLine size={13} /></button>}
                <BlockButtons song={s} run={run} busy={busy} t={t} />
                <button onClick={() => run('remove', { id: s.id })} disabled={busy} className={small} title={s.status === 'playing' ? (t.songsSkip || 'Skip it') : (t.songsRemove || 'Take it off')} aria-label={s.status === 'playing' ? (t.songsSkip || 'Skip it') : (t.songsRemove || 'Take it off')} data-song-remove>{s.status === 'playing' ? <SkipForward size={13} /> : <X size={13} />}</button>
              </>
            )}
        </SongRow>
      ))}
    </div>
  );
};
