/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Settings → Data → Copies somewhere else (server/engine/away-backup.js):
 * where a copy of everything goes by itself, in case this device is lost —
 * the streamer's Google Drive, a folder of the computer looking at this
 * page (keepCopy.ts), or a folder the server can write to — and bringing
 * one back.
 */
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Check, CloudUpload, Download, FolderOpen, HardDrive, Laptop, Loader2, Upload } from 'lucide-react';
import { Button } from './Button';
import { apiFetch } from '../hooks/useBackend';
import { fill, refusalKey, refusalWords } from '../words';
import { spotifyRedirectUri } from '../utils';
import { beginKeep, chooseFolder, keepState, saveCopy, stopKeeping, subscribeKeep, thisComputer } from '../keepCopy';

interface Last { found?: boolean; ok?: number; bytes?: number; code?: string; why?: string; got?: string }
interface State {
  every: number; keep: number; keepChoices: number[]; folder: { on: boolean; path: string }; drive: { on: boolean; connected: boolean; app: boolean };
  last: Record<string, Last>; busy: Record<string, { doing: string; part?: number }>; fetching: boolean; computers: { id: string; name: string; at: number }[];
}
interface Copy { id: string; name: string; bytes: number; at: number; other?: boolean }

const mb = (n = 0) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const GOOGLE_API = 'https://console.cloud.google.com/apis/library/drive.googleapis.com';

export const AwayBackupsPanel = ({ ask, driveLogin, openConnections, onBrought, language, light, t }: {
  ask: (payload: Record<string, any>) => Promise<any>;
  driveLogin: () => Promise<any>;
  openConnections?: () => void;
  /** A copy was brought back: the list of backups has one more. */
  onBrought: (name: string) => void;
  language: string;
  light: boolean;
  t: any;
}) => {
  const [state, setState] = useState<State | null>(null);
  const [folder, setFolder] = useState('');
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [copies, setCopies] = useState<Copy[] | null>(null);
  const [doing, setDoing] = useState('');
  const here = useSyncExternalStore(subscribeKeep, keepState);
  const file = useRef<HTMLInputElement>(null);
  const muted = light ? 'text-zinc-600' : 'text-zinc-400';
  const box = `rounded-2xl border px-4 py-3 ${light ? 'border-zinc-200' : 'border-white/10'}`;
  const field = `text-xs rounded-lg px-2 py-2 min-h-[36px] ${light ? 'bg-white border border-zinc-300 text-zinc-900' : 'bg-zinc-900 border border-zinc-800 text-white'}`;
  const when = (at: number) => new Date(at).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' });

  const act = (payload: Record<string, any>) => ask(payload).then((s) => { if (s?.keepChoices) setState(s); return s; });
  const tell = (payload: Record<string, any>) => act(payload);
  const press = async (id: string, run: () => Promise<any>) => {
    setDoing(id); setSaid(null);
    try { await run(); } catch (err: any) { setSaid({ ok: false, text: refusalWords(t, err) }); } finally { setDoing(''); }
  };

  useEffect(() => { beginKeep(); act({ op: 'state' }).then((s) => setFolder(s?.folder?.path || '')).catch(() => {}); }, []);
  // Asked how it goes only while something is going.
  const going = Boolean(state && (state.fetching || Object.keys(state.busy).length));
  useEffect(() => {
    if (!going) return undefined;
    const timer = setInterval(() => { act({ op: 'state' }).catch(() => {}); }, 1500);
    return () => clearInterval(timer);
  }, [going]);
  // One being brought from Google Drive, ready or not.
  const waiting = useRef(false);
  useEffect(() => {
    if (!state) return;
    if (state.fetching) { waiting.current = true; return; }
    const got = state.last.fetch;
    if (!waiting.current || (!got?.got && !got?.code)) return;
    waiting.current = false;
    if (got.got) { setCopies(null); setSaid({ ok: true, text: t.awayBrought }); onBrought(got.got); } else setSaid({ ok: false, text: failure(got) });
  }, [state]);
  if (!state) return null;

  const failure = (l: Last) => fill(t[refusalKey(l.code || '')] || l.why || '', { why: l.why || '' });
  const goingWords = (b: { doing: string; part?: number }) => (b.doing === 'making' ? t.awayMaking : fill(t.awaySending, { n: Math.round((b.part || 0) * 100) }));
  /** How a place is doing: going, wrong, saved or not yet. */
  const status = (place: 'drive' | 'folder') => {
    const l = state.last[place] || {};
    if (state.busy[place]) return <p className={`text-xs flex items-center gap-2 ${muted}`} data-away-busy={place}><Loader2 size={13} className="animate-spin text-current-accent shrink-0" /> {goingWords(state.busy[place])}</p>;
    return (
      <>
        {l.code && <p className="text-xs flex items-start gap-2 text-amber-400" data-away-wrong={l.code}><AlertTriangle size={13} className="shrink-0 mt-0.5" /> <span>{failure(l)} {l.code === 'drive_api_off' && <a href={GOOGLE_API} target="_blank" rel="noreferrer" className="underline">{t.awayDriveApiLink}</a>}</span></p>}
        <p className={`text-xs flex items-center gap-2 ${muted}`} data-away-last={place}>{l.ok ? <><Check size={13} className="text-emerald-400 shrink-0" /> {fill(t.awayLast, { when: when(l.ok), size: mb(l.bytes) })}</> : !l.code && t.awayNotYet}</p>
      </>
    );
  };
  const title = (Icon: any, text: string) => <h5 className="text-xs font-black flex items-center gap-2"><Icon size={14} className="text-current-accent shrink-0" /> {text}</h5>;

  const upload = (f: File) => press('file', async () => {
    const res = await apiFetch('/api/copy', { method: 'POST', body: f, headers: { 'Content-Type': 'application/gzip' } });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw json || new Error(res.status === 413 ? t.awayTooBig : `HTTP ${res.status}`);
    setSaid({ ok: true, text: t.awayBrought });
    onBrought(json.name);
  });
  const others = state.computers.filter((c) => c.id !== (here.can ? thisComputer().id : ''));

  return (
    <div className={`mt-8 pt-6 border-t ${light ? 'border-zinc-200' : 'border-white/10'}`} data-away-backups>
      <h4 className="text-sm font-black uppercase tracking-widest flex items-center gap-3"><CloudUpload size={18} className="text-current-accent" /> {t.awayTitle}</h4>
      <p className={`mt-2 text-xs ${muted}`}>{t.awayHint}</p>
      <p className={`mt-1 text-xs ${muted}`}>{t.awayPrivate}</p>

      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs">
        <label className="flex items-center gap-2">{t.awayEvery}
          <select value={state.every} onChange={(e) => press('set', () => act({ op: 'set', every: Number(e.target.value) }))} className={field} data-away-every>
            <option value={1}>{t.awayDaily}</option><option value={7}>{t.awayWeekly}</option>
          </select>
        </label>
        <label className="flex items-center gap-2">{t.awayKeep}
          <select value={state.keep} onChange={(e) => press('set', () => act({ op: 'set', keep: Number(e.target.value) }))} className={field} data-away-keep>
            {state.keepChoices.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      <div className="mt-4 grid gap-3">
        <div className={`${box} space-y-2`} data-away-place="drive">
          {title(CloudUpload, 'Google Drive')}
          <p className={`text-xs ${muted}`}>{t.awayDriveHint}</p>
          {state.drive.connected ? status('drive') : state.last.drive?.code && status('drive')}
          {state.last.drive?.found && <p className="text-xs text-amber-400" data-away-found>{t.awayDriveFound}</p>}
          {!state.drive.app && <p className="text-xs text-amber-400">{t.awayDriveNoApp}</p>}
          <div className="flex flex-wrap gap-2">
            {!state.drive.app
              ? openConnections && <Button size="sm" variant="secondary" onClick={openConnections}>{t.connections}</Button>
              : (!state.drive.connected || state.last.drive?.code === 'drive_signin') && <Button size="sm" disabled={!!doing} onClick={() => press('login', driveLogin)} data-away-drive-login>{t.awayDriveConnect}</Button>}
            {state.drive.connected && (
              <>
                <Button size="sm" variant="secondary" disabled={!!state.busy.drive || !!doing} onClick={() => press('drive', () => act({ op: 'send', place: 'drive' }))} data-away-send="drive">{t.awayNow}</Button>
                <Button size="sm" variant="secondary" disabled={state.fetching || !!doing} onClick={() => press('list', async () => setCopies(copies ? null : (await ask({ op: 'drive_list' })).copies))} data-away-list>{doing === 'list' ? <Loader2 size={13} className="animate-spin" /> : t.awayDriveBrowse}</Button>
                <Button size="sm" variant="ghost" disabled={!!doing} onClick={() => press('out', () => act({ op: 'drive_out' }))} data-away-drive-out>{t.awayDriveOut}</Button>
              </>
            )}
          </div>
          {!state.drive.connected && state.drive.app && <p className={`text-[11px] ${muted}`}>{t.awayDriveSteps} <a href={GOOGLE_API} target="_blank" rel="noreferrer" className="underline">{t.awayDriveApiLink}</a><br /><span className="break-all">{fill(t.awayDriveRedirect, { url: spotifyRedirectUri() })}</span></p>}
          {state.fetching && <p className={`text-xs flex items-center gap-2 ${muted}`}><Loader2 size={13} className="animate-spin" /> {t.awayBringing}</p>}
          {copies && (copies.length === 0 ? <p className={`text-xs ${muted}`}>{t.awayDriveNone}</p> : (
            <ul className={`divide-y ${light ? 'divide-zinc-200' : 'divide-white/5'}`} data-away-copies>
              {copies.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
                  <span className="flex-1 min-w-[10rem]">{when(c.at)} <span className={muted}>· {mb(c.bytes)}{c.other ? ` · ${t.awayOtherDevice}` : ''}</span></span>
                  <button disabled={state.fetching || !!doing} onClick={() => press('get', () => act({ op: 'drive_get', id: c.id }))} className="font-bold text-current-accent hover:underline disabled:opacity-40 min-h-[32px]">{t.awayBring}</button>
                </li>
              ))}
            </ul>
          ))}
        </div>

        <div className={`${box} space-y-2`} data-away-place="computer">
          {title(Laptop, t.awayComputer)}
          <p className={`text-xs ${muted}`}>{t.awayComputerHint}</p>
          {!here.can ? <p className={`text-xs ${muted}`} data-away-cannot>{here.insecure ? t.awayComputerInsecure : t.awayComputerCannot}</p> : (
            <>
              {here.status === 'saving' && <p className={`text-xs flex items-center gap-2 ${muted}`}><Loader2 size={13} className="animate-spin text-current-accent" /> {t.awayComputerSaving}</p>}
              {here.status === 'ask' && <p className="text-xs text-amber-400">{fill(t.awayComputerAsk, { folder: here.folder })}</p>}
              {here.why && <p className="text-xs text-amber-400">{fill(t.awayComputerFailed, { why: here.why })}</p>}
              {here.folder && <p className={`text-xs ${muted}`}>{fill(t.awayComputerFolder, { folder: here.folder })} {here.last ? fill(t.awayLastShort, { when: when(here.last) }) : ''}</p>}
              <div className="flex flex-wrap gap-2">
                {here.folder && <Button size="sm" variant={here.status === 'ask' ? 'primary' : 'secondary'} disabled={here.status === 'saving'} onClick={() => saveCopy(state.keep, tell, { ask: true })} data-away-send="computer">{here.status === 'ask' ? t.awayAllow : t.awayNow}</Button>}
                <Button size="sm" variant={here.folder ? 'ghost' : 'primary'} disabled={here.status === 'saving'} icon={<FolderOpen size={13} />} onClick={() => chooseFolder(state.keep, tell)} data-away-choose>{here.folder ? t.awayChange : t.awayChoose}</Button>
                {here.folder && <Button size="sm" variant="ghost" disabled={here.status === 'saving'} onClick={() => stopKeeping(tell)}>{t.awayStop}</Button>}
              </div>
            </>
          )}
          {others.map((c) => <p key={c.id} className={`text-xs flex items-center gap-2 ${muted}`}><Check size={13} className="text-emerald-400 shrink-0" /> <span className="flex-1">{fill(t.awayOther, { name: c.name, when: when(c.at) })}</span><button onClick={() => press('unkept', () => act({ op: 'unkept', id: c.id }))} className="hover:underline min-h-[28px]">{t.awayForget}</button></p>)}
        </div>

        <div className={`${box} space-y-2`} data-away-place="folder">
          {title(HardDrive, t.awayFolder)}
          <p className={`text-xs ${muted}`}>{t.awayFolderHint}</p>
          {state.folder.on && status('folder')}
          <div className="flex flex-wrap gap-2">
            <input value={folder} onChange={(e) => setFolder(e.target.value)} disabled={state.folder.on} placeholder="D:\SimonSays" aria-label={t.awayFolder} className={`${field} flex-1 min-w-[12rem] font-mono disabled:opacity-60`} data-away-path />
            {state.folder.on ? (
              <>
                <Button size="sm" variant="secondary" disabled={!!state.busy.folder || !!doing} onClick={() => press('folder', () => act({ op: 'send', place: 'folder' }))} data-away-send="folder">{t.awayNow}</Button>
                <Button size="sm" variant="ghost" disabled={!!doing} onClick={() => press('folder', () => act({ op: 'folder', on: false, path: folder }))}>{t.awayStop}</Button>
              </>
            ) : <Button size="sm" disabled={!folder.trim() || !!doing} onClick={() => press('folder', () => act({ op: 'folder', on: true, path: folder }))} data-away-folder-on>{t.awayFolderUse}</Button>}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={<Download size={13} />} disabled={!!doing} onClick={() => press('download', async () => {
          const res = await apiFetch('/api/copy');
          if (!res.ok) throw await res.json().catch(() => new Error(`HTTP ${res.status}`));
          const a = document.createElement('a');
          a.href = URL.createObjectURL(await res.blob());
          a.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'SimonSays-copy.tar.gz';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
        })} data-away-download>{doing === 'download' ? <Loader2 size={13} className="animate-spin" /> : t.awayDownload}</Button>
        <Button size="sm" variant="secondary" icon={<Upload size={13} />} disabled={!!doing} onClick={() => file.current?.click()} data-away-upload>{doing === 'file' ? <Loader2 size={13} className="animate-spin" /> : t.awayFromFile}</Button>
        <input ref={file} type="file" accept=".gz,application/gzip" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} data-away-file />
      </div>
      {said && <p className={`mt-3 text-xs ${said.ok ? 'text-emerald-400' : 'text-rose-400'}`} data-away-said={said.ok ? 'ok' : 'no'}>{said.text}</p>}
    </div>
  );
};
