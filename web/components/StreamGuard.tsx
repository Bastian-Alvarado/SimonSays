/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The stream guard (server/engine/stream-guard.js): its warnings in the docks,
 * on whichever tab is open, and its settings beside OBS's on Connections.
 */
import React, { useEffect, useRef, useState } from 'react';
import { HardDrive, MicOff, Monitor, ShieldAlert, Unplug, X } from 'lucide-react';
import { fill, refusalWords } from '../words';
import { CommittedInput } from './CommittedInput';
import { cleanGuard, GUARD_GROUPS, guardPlaces } from '../../shared/stream-guard.js';

export interface GuardWarning { id: string; bad: boolean; since: number; percent?: number; gb?: number; minutes?: number }
export interface GuardState { watching: boolean; test: boolean; list: GuardWarning[] }

export const guardWords = (w: GuardWarning, t: any): string =>
  fill(w.id === 'disk' && w.minutes ? t.guard_diskTime : t[`guard_${w.id}`] || w.id, { n: w.id === 'disk' ? w.minutes : w.percent, gb: w.gb });

const ICONS: Record<string, any> = { muted: MicOff, silent: MicOff, dropped: Unplug, reconnecting: Unplug, cut: Unplug, lagging: Monitor, obs_gone: Monitor, disk: HardDrive };

export const GuardBar = ({ guard, request, canHide, className = 'mt-2', t }: { guard?: GuardState | null; request: (payload: Record<string, any>) => Promise<any>; canHide: boolean; className?: string; t: any }) => {
  const list = guard?.list || [];
  // A phone in the hand or on the desk is felt before it is read. Not on opening the dock.
  const known = useRef<string[] | null>(null);
  const bad = list.filter((w) => w.bad).map((w) => w.id).join(' ');
  useEffect(() => {
    if (!guard) return;
    const now = bad ? bad.split(' ') : [];
    if (known.current && now.some((id) => !known.current!.includes(id))) { try { navigator.vibrate?.([200, 100, 200]); } catch { /* not allowed here */ } }
    known.current = now;
  }, [bad, Boolean(guard)]);
  if (!list.length) return null;
  return (
    <div className={`${className} space-y-1`} data-guard-bar>
      {list.map((w) => {
        const Icon = ICONS[w.id] || ShieldAlert;
        return (
          <div key={w.id} role={w.bad ? 'alert' : 'status'} data-guard={w.id} className={`rounded-lg border px-2 py-1.5 flex items-center gap-2 text-[11px] font-bold ${w.bad ? 'border-red-500/60 bg-red-500/15 text-red-300' : 'border-amber-400/50 bg-amber-400/10 text-amber-300'}`}>
            <Icon size={14} className="shrink-0" />
            <span className="flex-1 min-w-0 leading-snug">{guard!.test && <b>{t.guardTestTag} · </b>}{guardWords(w, t)}</span>
            {canHide && <button type="button" onClick={() => request({ op: 'hush', id: w.id }).catch(() => {})} title={t.guardHide} aria-label={t.guardHide} className="shrink-0 min-w-[28px] min-h-[28px] flex items-center justify-center hover:text-white" data-guard-hide><X size={14} /></button>}
          </div>
        );
      })}
    </div>
  );
};

const box = 'w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-200 focus:border-current-accent outline-none';
const tag = 'block text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-1';
/** OBS's names for a microphone on Windows, Mac and Linux. */
const MIC_KIND = /_input_capture$/;

export const StreamGuardSettings = ({ settings, sources, layouts, types, request, t }: { settings?: any; sources?: any[]; layouts?: any[]; types?: any[]; request: (payload: Record<string, any>) => Promise<any>; t: any }) => {
  const s = cleanGuard(settings);
  const [said, setSaid] = useState('');
  const save = (patch: Record<string, any>) => { setSaid(''); request({ op: 'settings', settings: patch }).catch((err: any) => setSaid(`✗ ${refusalWords(t, err) || String(err?.message || err)}`)); };
  const tryIt = async () => {
    try { const r = await request({ op: 'test' }); setSaid(r?.ok === false ? `✗ ${t.guardTestBusy}` : `✓ ${t.guardTestOk}`); } catch (err: any) { setSaid(`✗ ${refusalWords(t, err) || String(err?.message || err)}`); }
  };
  const mics = [...new Set([...(sources || []).filter((x) => MIC_KIND.test(x?.inputKind || '')).map((x) => String(x.inputName)), ...(s.micName ? [s.micName] : [])])];
  const places = guardPlaces(layouts, types, s.quiet);
  const names: Record<string, string> = { mic: t.guardMic, connection: t.guardConnection, computer: t.guardComputer, disk: t.guardDisk };
  return (
    <div className="relative z-10 mt-8 pt-6 border-t border-zinc-800 space-y-4" data-guard-settings>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[14rem]">
          <h4 className="text-sm font-black uppercase tracking-tight text-white">{t.guardTitle}</h4>
          <p className="text-[11px] text-zinc-500 leading-relaxed">{t.guardHint}</p>
        </div>
        <button type="button" onClick={tryIt} className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200" data-guard-test>{t.guardTest}</button>
      </div>
      {said && <p className="text-[11px] text-zinc-400" role="status">{said}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {GUARD_GROUPS.map((g: string) => (
          <label key={g} className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300 min-h-[28px]">
            <input type="checkbox" checked={(s as any)[g]} onChange={(e) => save({ [g]: e.target.checked })} className="accent-current-accent" data-guard-group={g} />{names[g]}
          </label>
        ))}
      </div>
      {(s.mic || s.disk) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {s.mic && <label><span className={tag}>{t.guardMicName}</span><select value={s.micName} onChange={(e) => save({ micName: e.target.value })} className={box} data-guard-mic><option value="">{t.guardMicAuto}</option>{mics.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>}
          {s.mic && <label><span className={tag}>{t.guardSilentMinutes}</span><CommittedInput type="number" value={String(s.silentMinutes)} onCommit={(v: string) => save({ silentMinutes: v })} className={box} /></label>}
          {s.disk && <label><span className={tag}>{t.guardDiskGb}</span><CommittedInput type="number" value={String(s.diskGb)} onCommit={(v: string) => save({ diskGb: v })} className={box} /></label>}
        </div>
      )}
      {s.mic && places.length > 0 && (
        <div data-guard-quiet>
          <span className={tag}>{t.guardQuiet}</span>
          <div className="flex flex-wrap gap-2">
            {places.map((p: any) => (
              <label key={p.id} className={`flex items-center gap-2 cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs ${p.quiet ? 'border-current-accent text-white' : 'border-zinc-800 text-zinc-400'}`}>
                <input type="checkbox" checked={p.quiet} onChange={(e) => save({ quiet: { ...s.quiet, [p.id]: e.target.checked } })} className="accent-current-accent" />{p.name}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-[10px] text-zinc-500">{t.guardQuietHint}</p>
        </div>
      )}
    </div>
  );
};
