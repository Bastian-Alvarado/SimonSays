/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Chat warnings, on the Twitch screen: the reasons ready to pick, when a
 * warning becomes a timeout, and who has been warned lately. From
 * server/engine/chat-warnings.js; they are given from the message menu in the
 * dock (ModTools.tsx).
 */
import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { MAX_WARN_REASONS } from '../../shared/chat-warnings.js';
import { fill, refusalWords } from '../words';

export interface Warning { at: number; reason: string; by: string; seen?: number }
export interface WarnSettings { reasons: string[]; then: { enabled: boolean; after: number; minutes: number }; days: number }
export interface Warned { userId: string; name: string; list: Warning[] }

const box = 'bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-current-accent';
const hint = 'text-[11px] text-zinc-500 leading-relaxed';

const Num = ({ value, min, max, set, mark, label }: { value: number; min: number; max: number; set: (n: number) => void; mark: string; label: string }) => (
  <input key={value} type="number" min={min} max={max} defaultValue={value} aria-label={label}
    onBlur={(e) => { if (e.target.value !== '' && Number(e.target.value) !== value) set(Number(e.target.value)); else e.target.value = String(value); }}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={`${box} w-20 text-right`} data-warn-number={mark} />
);

export const ChatWarnings = ({ settings, warned, ask, isMod, language, t }: { settings?: WarnSettings; warned: Warned[]; ask: (payload: any) => Promise<any>; isMod?: boolean; language: string; t: any }) => {
  const [reason, setReason] = useState('');
  const [said, setSaid] = useState('');
  if (!settings) return null;
  const run = async (payload: any) => {
    setSaid('');
    try { await ask(payload); return true; } catch (err: any) { setSaid(refusalWords(t, err) || String(err?.message || err)); return false; }
  };
  const save = (patch: Record<string, any>) => run({ op: 'warn-settings', settings: patch });
  const add = async () => { if (await save({ reasons: [...settings.reasons, reason] })) setReason(''); };
  return (
    <div className="space-y-4" data-warnings>
      <p className={hint}>{t.warnCardHint}</p>
      {!isMod && (
        <>
          <div className="space-y-2">
            <p className="text-xs font-bold text-zinc-300">{t.warnReasons}</p>
            <ul className="space-y-1.5">
              {settings.reasons.map((r) => (
                <li key={r} className="flex items-center gap-2 rounded-lg border border-zinc-800 pl-3 pr-1 text-xs text-zinc-300" data-warn-reason>
                  <span className="flex-1 min-w-0 break-words py-1.5">{r}</span>
                  <button onClick={() => save({ reasons: settings.reasons.filter((x) => x !== r) })} title={t.warnReasonRemove} aria-label={t.warnReasonRemove} className="p-2 text-zinc-500 hover:text-rose-400"><X size={13} /></button>
                </li>
              ))}
            </ul>
            {settings.reasons.length < MAX_WARN_REASONS && (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) add(); }}>
                <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} aria-label={t.warnReasonNew} placeholder={t.warnReasonNew} className={`${box} flex-1 min-w-0 px-3 py-2`} data-warn-reason-new />
                <button type="submit" disabled={!reason.trim()} title={t.warnReasonAdd} aria-label={t.warnReasonAdd} className="px-3 rounded-lg bg-current-accent text-white disabled:opacity-40" data-warn-reason-add><Plus size={14} /></button>
              </form>
            )}
          </div>
          <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={settings.then.enabled} onChange={(e) => save({ then: { enabled: e.target.checked } })} className="accent-current-accent" data-warn-then /> {t.warnThen}</label>
          {settings.then.enabled && (
            <div className="flex flex-wrap gap-x-6 gap-y-2 pl-6">
              <label className="flex items-center gap-2 text-xs text-zinc-300">{t.warnThenAfter} <Num value={settings.then.after} min={1} max={10} set={(after) => save({ then: { after } })} mark="after" label={t.warnThenAfter} /></label>
              <label className="flex items-center gap-2 text-xs text-zinc-300">{t.warnThenMinutes} <Num value={settings.then.minutes} min={1} max={20160} set={(minutes) => save({ then: { minutes } })} mark="minutes" label={t.warnThenMinutes} /></label>
            </div>
          )}
          <label className="flex items-center gap-2 text-xs text-zinc-300">{t.warnDays} <Num value={settings.days} min={1} max={90} set={(days) => save({ days })} mark="days" label={t.warnDays} /></label>
        </>
      )}
      {warned.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold text-zinc-300">{t.warnedLately}</p>
          <ul className="space-y-1.5 max-h-60 overflow-y-auto">
            {warned.map((p) => (
              <li key={p.userId} className="flex items-start gap-2 text-xs" data-warned={p.userId}>
                <p className="flex-1 min-w-0 text-zinc-400 break-words">
                  <span className="font-bold text-zinc-200">{p.name || p.userId}</span> · {fill(p.list.length === 1 ? t.warnCountOne : t.warnCountMany, { n: p.list.length })} · {new Date(p.list[0].at).toLocaleDateString(language === 'es' ? 'es' : 'en', { day: 'numeric', month: 'short' })}
                  {p.list[0].reason ? ` · ${p.list[0].reason}` : ''} · {p.list[0].seen ? t.warnSeen : t.warnNotSeen}
                </p>
                <button onClick={() => { if (window.confirm(fill(t.warnForgetAsk, { name: p.name || p.userId }))) run({ op: 'warn-forget', userId: p.userId, login: p.name }); }} title={t.warnForget} aria-label={t.warnForget} className="p-1.5 text-zinc-500 hover:text-rose-400" data-warn-forget><X size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {said && <p className="text-[11px] text-amber-500" role="alert">{said}</p>}
    </div>
  );
};
