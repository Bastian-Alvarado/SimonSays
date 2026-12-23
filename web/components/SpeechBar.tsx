/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What is being read aloud, with the buttons that pause and stop it: in the
 * dock, on whichever tab is open, and only while there is something to stop
 * or it is paused. From
 * server/engine/speech.js.
 */
import React, { useState } from 'react';
import { Pause, Play, Volume2, VolumeX, Square, X } from 'lucide-react';
import { fill, refusalWords } from '../words';

export interface SpokenLine { id: string; text: string; who: string; platform: string; at: number; alert?: boolean; end?: string; word?: string }
export interface SpeechState {
  settings: { on: boolean; maxChars: number; perPerson: number; links: boolean; words: string[]; wordDoes: 'skip' | 'remove' };
  paused: boolean; now: SpokenLine | null; waiting: SpokenLine[]; recent: SpokenLine[];
}
export type SpeechControl = (op: string, payload?: Record<string, any>) => Promise<any>;

/** The presses, and what went wrong with one, the same in the dock and on the screen. */
export const useSpeechControl = (control: SpeechControl, t: any) => {
  const [said, setSaid] = useState('');
  const run = async (op: string, payload: Record<string, any> = {}) => {
    setSaid('');
    try { return await control(op, payload); } catch (err: any) { setSaid(refusalWords(t, err) || String(err?.message || err)); return null; }
  };
  return { said, run };
};

const key = 'px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0';

/** Pause or resume, stop this one, and stop them all. */
export const ReadingButtons = ({ state, run, t }: { state: SpeechState; run: (op: string) => void; t: any }) => (
  <>
    <button onClick={() => run(state.paused ? 'resume' : 'pause')} className={`${key} ${state.paused ? 'bg-current-accent text-white' : 'bg-zinc-800 text-zinc-200 hover:text-white'}`} data-speech-pause={state.paused ? 'resume' : 'pause'}>
      {state.paused ? <Play size={11} fill="currentColor" /> : <Pause size={11} fill="currentColor" />} {state.paused ? (t.speechResume || 'Resume') : (t.speechPause || 'Pause')}
    </button>
    {(state.now || (state.paused && state.waiting.length > 0)) && <button onClick={() => run('skip')} className={`${key} ${state.paused ? 'bg-zinc-800 text-zinc-200 hover:text-white' : 'bg-current-accent text-white'}`} data-speech-skip><Square size={11} fill="currentColor" /> {t.speechStop || 'Stop'}</button>}
    {(state.waiting.length > 0) && <button onClick={() => run('clear')} className={`${key} bg-zinc-800 text-zinc-200 hover:text-white`} data-speech-clear><X size={12} /> {t.speechStopAll || 'Stop all'}</button>}
  </>
);

export const SpeechBar = ({ state, control, t }: { state?: SpeechState; control: SpeechControl; t: any }) => {
  const { said, run } = useSpeechControl(control, t);
  if (!state) return null;
  if (!state.settings.on) {
    return (
      <div className="mt-2 flex items-center gap-2 px-2 text-[11px] text-zinc-500" data-speech-bar="off">
        <VolumeX size={13} className="shrink-0" /><span className="flex-1">{t.speechIsOff || 'Text-to-speech is off.'}</span>
        <button onClick={() => run('on')} className={`${key} bg-zinc-800 text-zinc-200 hover:text-white`} data-speech-on>{t.speechTurnOn || 'Turn it on'}</button>
      </div>
    );
  }
  const line = state.now || state.waiting[0];
  if (!line && !state.paused) return said ? <p className="mt-2 px-2 text-[11px] text-zinc-400" role="status">{said}</p> : null;
  const more = state.waiting.length - (state.now ? 0 : 1);
  return (
    <div className="mt-2 rounded-lg border border-current-accent/50 bg-current-accent/10 px-2 py-1.5" data-speech-bar={state.paused ? 'paused' : 'on'}>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {state.paused ? <Pause size={14} className="text-current-accent shrink-0" /> : <Volume2 size={14} className="text-current-accent shrink-0" />}
        <p className="flex-1 min-w-[9rem] text-[11px] text-zinc-200 line-clamp-2 break-words" title={line?.text}>{!line ? (t.speechPausedHint || 'Paused. New messages wait until you resume; up to 30 fit.') : <>{state.paused && <b>{t.speechPaused || 'Paused'} · </b>}{line.text}</>}{more > 0 && <span className="text-zinc-500"> · {fill(t.speechMore || '{count} more', { count: more })}</span>}</p>
        <ReadingButtons state={state} run={run} t={t} />
      </div>
      {said && <p className="text-[11px] text-zinc-400" role="status">{said}</p>}
    </div>
  );
};
