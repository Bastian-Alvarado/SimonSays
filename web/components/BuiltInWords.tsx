/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The answers the app gives by itself to "!uptime" and "!followage"
 * (server/engine/stream-words.js), on the Commands screen: each on or off,
 * and the word it answers to.
 */
import React, { useEffect, useState } from 'react';
import { Terminal } from 'lucide-react';
import { fill } from '../words';
import type { Command } from '../types';

type Id = 'uptime' | 'followage';
type Words = Record<Id, { enabled: boolean; word: string }>;

const Row = ({ id, now, about, taken, save, t }: { id: Id; now: Words[Id]; about: string; taken: boolean; save: (patch: Partial<Words[Id]>) => Promise<Words | null | void>; t: any }) => {
  const [word, setWord] = useState(now.word);
  useEffect(() => { setWord(now.word); }, [now.word]);
  // A word the server does not take comes back as the one it was.
  const done = async () => {
    const typed = word.trim();
    const kept = typed && typed !== now.word ? await save({ word: typed }) : null;
    setWord(kept ? kept[id].word : now.word);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-zinc-800 bg-zinc-900/40 px-4 py-3" data-builtin-setting={id}>
      <input
        value={word}
        onChange={(e) => setWord(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        aria-label={fill(t.builtInWord || 'Word for {command}', { command: `!${id}` })}
        maxLength={25}
        className="w-36 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white font-mono focus:border-current-accent outline-none"
      />
      <div className="flex-1 min-w-[10rem]">
        <p className="text-xs text-zinc-400">{about}</p>
        {taken && <p className="text-[11px] text-amber-500 mt-0.5" data-builtin-taken>{t.builtInTaken || 'Your own command answers this one.'}</p>}
      </div>
      <button type="button" role="switch" aria-checked={now.enabled} aria-label={now.word} onClick={() => save({ enabled: !now.enabled })} className="p-2 -m-2 shrink-0">
        <span className={`block relative w-9 h-5 rounded-full transition-colors ${now.enabled ? 'bg-current-accent' : 'bg-zinc-700'}`}>
          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${now.enabled ? 'left-[18px]' : 'left-0.5'}`} />
        </span>
      </button>
    </div>
  );
};

export const BuiltInWords = ({ words, commands, save, t }: { words?: Words; commands: Command[]; save: (patch: Partial<Record<Id, Partial<Words[Id]>>>) => Promise<Words | null | void>; t: any }) => {
  if (!words) return null;
  const about: Record<Id, string> = {
    uptime: t.builtInUptime || 'How long the stream has been on.',
    followage: t.builtInFollowage || 'Since when somebody follows you on Twitch: themselves, or whoever they name.',
  };
  const taken = (word: string) => commands.some((c) => c.enabled && (c.triggers || []).some((w) => String(w).trim().toLowerCase() === word));
  return (
    <section className="space-y-3" data-builtin-settings>
      <div className="flex items-center gap-2">
        <Terminal size={14} className="text-current-accent" />
        <h3 className="text-[11px] font-black uppercase tracking-widest text-zinc-300">{t.builtInWords || 'Built in'}</h3>
      </div>
      <p className="text-[11px] text-zinc-500 leading-relaxed max-w-3xl">{t.builtInWordsHint || 'Two answers the app gives by itself on Twitch, YouTube and Discord. A command of yours with the same word answers instead. If another bot already answers one of these, turn it off here or there.'}</p>
      {(['uptime', 'followage'] as Id[]).map((id) => (
        <Row key={id} id={id} now={words[id]} about={about[id]} taken={taken(words[id].word)} save={(patch) => save({ [id]: patch })} t={t} />
      ))}
    </section>
  );
};
