/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Text-to-speech: on or off, what is being read and what waits, the limits on
 * what viewers write, the blocked words, and what became of the last lines.
 * From server/engine/speech.js.
 */
import React, { useEffect, useState } from 'react';
import { Speech, X, Play } from 'lucide-react';
import { fill } from '../../words';
import { ReadingButtons, useSpeechControl, type SpeechControl, type SpeechState } from '../SpeechBar';

const panel = 'glass-panel rounded-3xl border border-zinc-800 p-6 space-y-4';
const heading = 'text-[11px] font-black uppercase tracking-widest text-zinc-300 flex-1';
const hint = 'text-[11px] text-zinc-500 leading-relaxed';
const box = 'bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white';

/** What became of a line, in words. */
export const endWords = (t: any, end = '', word = '') => ({
  read: t.speechEndRead || 'Read',
  stopped: t.speechEndStopped || 'Stopped',
  deleted: t.speechEndDeleted || 'Message deleted',
  blocked: fill(t.speechEndBlocked || 'Not read: “{word}” is blocked', { word }),
  off: t.speechEndOff || 'Not read: text-to-speech was off',
  limit: t.speechEndLimit || 'Not read: they had too many waiting',
  full: t.speechEndFull || 'Not read: too many waiting',
  unheard: t.speechEndUnheard || 'Not read: no open page could speak',
} as Record<string, string>)[end] || end;

export const SpeechView = ({ state, control, t }: { state?: SpeechState; control: SpeechControl; t: any }) => {
  const { said, run } = useSpeechControl(control, t);
  const [words, setWords] = useState('');
  const [typing, setTyping] = useState(false);
  const [line, setLine] = useState('');
  const kept = (state?.settings.words || []).join('\n');
  // The box follows the server except while it is being written in.
  useEffect(() => { if (!typing) setWords(kept); }, [kept, typing]);
  if (!state) return null;
  const s = state.settings;
  const set = (settings: Record<string, any>) => run('settings', { settings });
  const number = (label: string, value: number, max: number, change: (n: number) => void, mark: string) => (
    <label className="flex items-center gap-2 text-xs text-zinc-300">{label}
      <input key={value} type="number" min={0} max={max} defaultValue={value} onBlur={(e) => { if (e.target.value !== '' && Number(e.target.value) !== value) change(Number(e.target.value)); else e.target.value = String(value); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={`${box} w-20 text-right`} data-speech-number={mark} /></label>
  );
  const tryIt = async () => { if (line.trim()) { await run('say', { text: line }); } };
  return (
    <div className="animate-fade-in space-y-6 pb-20" data-speech-view>
      <div className={panel}>
        <div className="flex items-center gap-3"><Speech size={16} className="text-current-accent" /><span className={heading}>{t.speechNav || 'Text-to-speech'}</span></div>
        <p className={hint}>{t.speechHint || 'Everything read aloud: actions with a “Speak (TTS)” step, and alerts set to be read. One at a time, on the overlay that shows your alerts, or on the dock when none is open.'}</p>
        <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={s.on} onChange={(e) => run(e.target.checked ? 'on' : 'off')} className="accent-current-accent" data-speech-switch="on" /> {t.speechOn || 'Read aloud'}</label>
        <div className="space-y-2">
          {state.paused
            ? <p className="text-[11px] text-current-accent" data-speech-paused>{t.speechPausedHint || 'Paused. New messages wait until you resume; up to 30 fit.'}</p>
            : !state.now && !state.waiting.length && <p className={hint}>{t.speechNothing || 'Nothing is being read.'}</p>}
          {state.now && <p className="text-xs text-white break-words border-l-2 border-current-accent pl-3" data-speech-now>{state.now.text}</p>}
          {state.waiting.map((l) => (
            <div key={l.id} className="flex items-center gap-2 text-xs text-zinc-400" data-speech-waiting={l.id}>
              <p className="flex-1 min-w-0 break-words pl-3">{l.text}</p>
              <button onClick={() => run('remove', { id: l.id })} className="w-8 h-8 shrink-0 flex items-center justify-center text-zinc-500 hover:text-white" title={t.speechRemove || 'Do not read it'} aria-label={t.speechRemove || 'Do not read it'} data-speech-remove><X size={13} /></button>
            </div>
          ))}
          {s.on && <div className="flex flex-wrap gap-2"><ReadingButtons state={state} run={run} t={t} /></div>}
        </div>
        {said && <p className="text-[11px] text-zinc-400" role="status">{said}</p>}
      </div>

      <div className={panel}>
        <span className={heading}>{t.speechLimits || 'What viewers may say'}</span>
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {number(t.speechMaxChars || 'Longest message, in characters', s.maxChars, 1000, (maxChars) => set({ maxChars }), 'max')}
          {number(t.speechPerPerson || 'Messages waiting per person', s.perPerson, 20, (perPerson) => set({ perPerson }), 'each')}
        </div>
        <p className={hint}>{t.speechLimitsHint || 'A longer message is read up to there; 200 characters take about 15 seconds. 0 is no limit. You and your moderators have none.'}</p>
        <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={s.links} onChange={(e) => set({ links: e.target.checked })} className="accent-current-accent" data-speech-switch="links" /> {t.speechLinks || 'Read links'}</label>
        <div className="space-y-2">
          <label className="block text-xs text-zinc-300" htmlFor="speech-words">{t.speechWords || 'Blocked words'}</label>
          <textarea id="speech-words" value={words} onFocus={() => setTyping(true)} onChange={(e) => setWords(e.target.value)} onBlur={async () => { if (words !== kept) await set({ words }); setTyping(false); }} rows={5} className={`${box} w-full`} data-speech-words />
          <p className={hint}>{t.speechWordsHint || 'One to a line, words or phrases. End one with * for every word that begins that way. Accents, spaces between the letters and numbers for letters do not get around it. They apply to everyone, names included.'}</p>
          <select value={s.wordDoes} onChange={(e) => set({ wordDoes: e.target.value })} aria-label={t.speechWords || 'Blocked words'} className={box} data-speech-word-does>
            <option value="skip">{t.speechWordSkip || 'Do not read the message'}</option>
            <option value="remove">{t.speechWordRemove || 'Read it without the word'}</option>
          </select>
        </div>
        <div className="flex gap-2">
          <input value={line} onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') tryIt(); }} placeholder={t.speechTryPlaceholder || 'Write a message as a viewer would'} aria-label={t.speechTryPlaceholder || 'Write a message as a viewer would'} className={`${box} flex-1 min-w-0`} data-speech-try-text />
          <button onClick={tryIt} disabled={!line.trim()} className="px-3 rounded-lg bg-current-accent text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-40" data-speech-try><Play size={12} /> {t.speechTry || 'Try it'}</button>
        </div>
      </div>

      <div className={panel} data-speech-recent>
        <span className={heading}>{t.speechRecent || 'Lately'}</span>
        {!state.recent.length && <p className={hint}>{t.speechRecentNone || 'Nothing has been read since SimonSays started.'}</p>}
        {state.recent.map((l) => (
          <div key={`${l.id}:${l.end}`} className="text-xs border-b border-zinc-800/60 pb-2">
            <p className="text-zinc-300 break-words">{l.text}</p>
            <p className="text-[11px] text-zinc-500">{l.who ? `${l.who} · ` : ''}{endWords(t, l.end, l.word)}</p>
          </div>
        ))}
      </div>
    </div>
  );
};
