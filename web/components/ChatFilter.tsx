/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Filter, X } from 'lucide-react';
import { NO_FILTER, filterLines, filterOn, nameList } from '../../shared/chat-filter.js';
import { PLATFORMS } from '../../shared/platforms.js';
import { ChatMessage } from '../types';
import { PlatformMark } from './ChatMessageRow';

/** The other names the streamer is called in chat, kept on this device. */
const NAMES_KEY = 'dock_my_names';
const CHATS = ['twitch', 'youtube', 'tiktok', 'discord'];
const platformName = (id: string) => (PLATFORMS as any)[id]?.name || id;

interface Options {
  lines: ChatMessage[];
  /** Whether each platform is connected, by its id. */
  status: Record<string, string>;
  /** What this person is called on their accounts. */
  names: string[];
  questionWord: string;
  isMod: boolean;
}

/**
 * The dock's chat filter (shared/chat-filter.js): the choice, and the lines
 * it leaves. Not kept over a reload: a filter forgotten from last stream
 * would hide chat from somebody who thinks it is quiet.
 */
export function useChatFilter({ lines, status, names, questionWord, isMod }: Options) {
  const [filter, setFilter] = useState<{ platform: string; kind: string }>(NO_FILTER);
  const [extra, setExtraState] = useState(() => { try { return localStorage.getItem(NAMES_KEY) || ''; } catch { return ''; } });
  const setExtra = (v: string) => {
    setExtraState(v);
    try { localStorage.setItem(NAMES_KEY, v); } catch { /* this visit only */ }
  };
  const called = names.filter(Boolean).join(',');
  const you: string[] = useMemo(() => [...nameList(called), ...nameList(extra)], [called, extra]);
  const shown: ChatMessage[] = useMemo(
    () => filterLines(lines, filter, { names: you, questionWord, isMod }),
    [lines, filter, you, questionWord, isMod],
  );
  // The ones worth offering: connected, or with lines here already.
  const here = new Set<string>(lines.map((l) => l.platform));
  const platforms = CHATS.filter((id) => status[id] === 'connected' || here.has(id) || filter.platform === id);
  return { filter, setFilter, on: filterOn(filter), shown, extra, setExtra, platforms, called, you };
}

type ChatFilterState = ReturnType<typeof useChatFilter>;

/** The button beside the chat's other controls, and its menu. */
export const ChatFilterButton = ({ state, t }: { state: ChatFilterState; t: any }) => {
  const { filter, setFilter, on, platforms, extra, setExtra, called } = state;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);

  const choice = (part: 'platform' | 'kind', value: string, label: string) => {
    const picked = filter[part] === value;
    return (
      <button
        key={value} type="button" role="menuitemradio" aria-checked={picked} data-chat-filter-choice={`${part}:${value || 'all'}`}
        onClick={() => setFilter({ ...filter, [part]: value })}
        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors ${picked ? 'bg-current-accent text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-white/10'}`}
      >
        {part === 'platform' && value && <PlatformMark platform={value} size={11} />}{label}
      </button>
    );
  };
  const label = t.chatFilter || 'Filter the chat';
  const heading = 'text-[10px] font-bold text-zinc-500 mb-1.5';

  return (
    // Not positioned: the menu sits above the whole footer (which is), so it fits a dock narrower than it.
    <div ref={box} data-chat-filter={on ? 'on' : 'off'}>
      <button type="button" onClick={() => setOpen((v) => !v)} title={label} aria-label={label} aria-expanded={open} data-chat-filter-open
        className={`p-1.5 rounded-lg transition-colors ${on ? 'bg-current-accent text-white' : 'text-zinc-500 hover:text-white hover:bg-white/10'}`}>
        <Filter size={13} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 bottom-full mb-1 z-50 w-64 max-w-full rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl p-3 flex flex-col gap-3" data-chat-filter-menu>
          {platforms.length > 1 && (
            <div>
              <p className={heading}>{t.chatFilterFrom || 'From'}</p>
              <div className="flex flex-wrap gap-1.5">
                {choice('platform', '', t.chatFilterAll || 'All')}
                {platforms.map((id) => choice('platform', id, platformName(id)))}
              </div>
            </div>
          )}
          <div>
            <p className={heading}>{t.chatFilterShow || 'Show'}</p>
            <div className="flex flex-wrap gap-1.5">
              {choice('kind', '', t.chatFilterEverything || 'Everything')}
              {choice('kind', 'mentions', t.chatFilterMentions || 'Mentions you')}
              {choice('kind', 'questions', t.chatFilterQuestions || 'Questions')}
            </div>
          </div>
          {filter.kind === 'mentions' && (
            <label className="block">
              <span className={`block ${heading}`}>{t.chatFilterNames || 'Other names they call you, separated by commas'}</span>
              <input value={extra} onChange={(e) => setExtra(e.target.value)} autoComplete="off" data-chat-filter-names
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-bold text-zinc-200 outline-none" />
              {called && <span className="block mt-1.5 text-[10px] leading-snug text-zinc-500">{(t.chatFilterNamesToo || 'Already counted: {names}').replace('{names}', called.split(',').join(', '))}</span>}
            </label>
          )}
        </div>
      )}
    </div>
  );
};

/** What is being shown while a filter is on, above the box, and the way back to all of it: hidden chat must never look like quiet chat. */
export const ChatFilterBar = ({ state, t }: { state: ChatFilterState; t: any }) => {
  const { filter, setFilter, on, shown } = state;
  if (!on) return null;
  const parts = [
    filter.platform && platformName(filter.platform),
    filter.kind === 'mentions' && (t.chatFilterMentions || 'Mentions you'),
    filter.kind === 'questions' && (t.chatFilterQuestions || 'Questions'),
  ].filter(Boolean).join(' · ');
  return (
    <div className="mb-2 flex items-center gap-2 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-[11px] font-bold text-zinc-200" data-chat-filter-bar>
      <Filter size={12} className="shrink-0" />
      <span className="truncate">{(t.chatFilterOnly || 'Only: {what}').replace('{what}', parts)} ({shown.length})</span>
      <button type="button" onClick={() => setFilter(NO_FILTER)} className="ml-auto shrink-0 flex items-center gap-1 text-zinc-300 hover:text-white" data-chat-filter-clear>
        <X size={12} />{t.chatFilterClear || 'Show all'}
      </button>
    </div>
  );
};

/** In place of the chat when it has lines and the filter leaves none. */
export const ChatFilterEmpty = ({ t }: { t: any }) => (
  <div className="flex flex-col items-center justify-center h-full text-center p-4" data-chat-filter-empty>
    <Filter size={22} className="text-zinc-500 mb-3" />
    <p className="text-xs font-bold text-zinc-500">{t.chatFilterNone || 'No messages like that yet. New ones show up here.'}</p>
  </div>
);
