/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The panic button (server/engine/panic.js) outside its own screen: the bar
 * that says it is on, or what it could not do, over every tab of the docks and
 * every screen, with the way out of it; and the button itself, in the chat
 * dock's shield menu.
 */
import React, { useState } from 'react';
import { Siren, X } from 'lucide-react';
import { fill, refusalWords } from '../words';

export interface PanicState { on: boolean; at: number; by: string; chatFrom: number; hideChat: boolean; filter: boolean; problems: { part: string; code?: string; message?: string; vars?: any }[] }
export type PanicAsk = (op: string) => Promise<any>;

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const PanicBar = ({ panic, ask, className = 'mt-2', t }: { panic?: PanicState | null; ask: PanicAsk; className?: string; t: any }) => {
  const [said, setSaid] = useState('');
  if (!panic || (!panic.on && !panic.problems?.length)) return null;
  const go = (op: string) => { setSaid(''); ask(op).catch((err: any) => setSaid(refusalWords(t, err) || String(err?.message || err))); };
  return (
    <div role="alert" className={`${className} rounded-lg border border-red-500/60 bg-red-500/15 px-2 py-1.5 text-[11px] font-bold text-red-300 space-y-1`} data-panic-bar={panic.on ? 'on' : 'off'}>
      <div className="flex items-center gap-2">
        <Siren size={14} className="shrink-0" />
        <span className="flex-1 min-w-0 leading-snug">{panic.on ? fill(panic.by ? t.panicOnBy : t.panicOn, { time: time(panic.at), name: panic.by }) : t.panicBackTrouble}</span>
        {panic.on
          ? <button type="button" onClick={() => go('stop')} className="shrink-0 rounded-md bg-red-500/25 hover:bg-red-500/40 px-2.5 min-h-[28px] [@media(hover:none)]:min-h-[40px] text-white" data-panic-stop>{t.panicStop}</button>
          : <button type="button" onClick={() => go('seen')} title={t.panicSeen} aria-label={t.panicSeen} className="shrink-0 min-w-[28px] min-h-[28px] flex items-center justify-center hover:text-white" data-panic-seen><X size={14} /></button>}
      </div>
      {(panic.problems || []).map((p) => (
        <p key={p.part} className="font-medium leading-snug text-amber-200 break-words" data-panic-problem={p.part}>{t[`panicPart_${p.part}`] || p.part}: {refusalWords(t, p)}</p>
      ))}
      {said && <p className="font-medium">{said}</p>}
    </div>
  );
};

/** One tap: with the chat on fire nobody has time for a second question. Letting go of it undoes it all. */
export const PanicButton = ({ panic, ask, className = '', t }: { panic?: PanicState | null; ask: PanicAsk; className?: string; t: any }) => {
  const [said, setSaid] = useState('');
  const go = () => { setSaid(''); ask(panic?.on ? 'stop' : 'start').catch((err: any) => setSaid(refusalWords(t, err) || String(err?.message || err))); };
  return (
    <>
      <button type="button" onClick={go} aria-pressed={Boolean(panic?.on)} className={`flex items-center justify-center gap-2 rounded-xl px-4 min-h-[40px] text-xs font-black uppercase tracking-widest text-white ${panic?.on ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-red-600 hover:bg-red-500'} ${className}`} data-panic-button>
        <Siren size={15} /> {panic?.on ? t.panicStop : t.panicStart}
      </button>
      {said && <p className="px-3 py-1 text-[10px] text-zinc-400" role="status">{said}</p>}
    </>
  );
};
