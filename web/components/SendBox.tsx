/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
import React, { useMemo, useState } from 'react';
import { suggest, take } from '../../shared/send-suggest.js';
import { ChatMessage, Command, StreamAction } from '../types';
import { PlatformMark } from './ChatMessageRow';

/** What the box can suggest from: the chat kept here, and the streamer's commands with the actions that make them answer. */
export interface SendBoxSuggest {
  lines: ChatMessage[];
  commands: Command[];
  actions: StreamAction[];
  isMod?: boolean;
}

interface Props {
  boxRef: React.MutableRefObject<HTMLInputElement | null>;
  value: string;
  setValue: (value: string) => void;
  onSend: () => void;
  from: SendBoxSuggest;
  placeholder: string;
  disabled: boolean;
  className: string;
  t: any;
}

/**
 * The box a chat message is typed in, in the dock and on the Chat dock screen.
 * An @ suggests who talked lately and a ! the streamer's commands
 * (shared/send-suggest.js), in a list above the box.
 *
 * A tap or Tab takes a suggestion. Enter always sends, unless one was picked
 * out with the arrows first: a whole command typed fast must go, not be
 * swapped for a longer one that happens to start the same.
 *
 * Its parent is positioned, and the list is as wide as it.
 */
export const SendBox = ({ boxRef, value, setValue, onSend, from, placeholder, disabled, className, t }: Props) => {
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  // Which one the arrows are on: none until an arrow is pressed.
  const [on, setOn] = useState(-1);
  // Escape puts the list away until something else is typed.
  const [hidden, setHidden] = useState(false);

  // Read again when something is typed, not when a message comes in (from.lines is left out on purpose):
  // a list that reordered itself under a tap or an arrow would mention somebody else.
  const found = useMemo(() => (focused && !hidden && !disabled
    ? suggest({ text: value, caret, lines: from.lines, commands: from.commands, actions: from.actions, isMod: from.isMod }) : null),
  [focused, hidden, disabled, value, caret, from.commands, from.actions, from.isMod]);
  const items: any[] = found?.items || [];
  const active = on < items.length ? on : -1;

  const pick = (item: any) => {
    if (!found) return;
    const next = take(value, found, item);
    setValue(next.text);
    setCaret(next.caret);
    setOn(-1);
    requestAnimationFrame(() => {
      try { boxRef.current?.focus(); boxRef.current?.setSelectionRange(next.caret, next.caret); } catch { /* gone */ }
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // A key that belongs to the keyboard's own word suggestions (Japanese, some phones).
    if (e.nativeEvent.isComposing) return;
    if (items.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setOn(active < 0 ? (step > 0 ? 0 : items.length - 1) : (active + step + items.length) % items.length);
        return;
      }
      if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && active >= 0)) {
        e.preventDefault();
        pick(items[Math.max(0, active)]);
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); setHidden(true); return; }
    }
    if (e.key === 'Enter') onSend();
  };

  return (
    <>
      {items.length > 0 && (
        <div className="absolute left-0 right-0 bottom-full mb-1 z-30 rounded-xl border border-zinc-700 bg-zinc-900 shadow-xl overflow-hidden" data-send-suggest={found!.kind}>
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-[10px] font-bold text-zinc-500">
            <span>{found!.kind === 'name' ? (t.suggestNames || 'Talked lately') : (t.suggestCommands || 'Commands')}</span>
            <span className="hidden sm:inline">{t.suggestTab || 'Tab picks the first'}</span>
          </div>
          <div className="max-h-48 overflow-y-auto" role="listbox">
            {items.map((item, i) => (
              <button
                key={item.key} type="button" role="option" aria-selected={i === active} tabIndex={-1} data-send-option={item.insert}
                ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                // The box keeps the focus, so a phone's keyboard stays up and the list is still there when the tap lands.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(item)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-bold transition-colors ${i === active ? 'bg-current-accent text-white' : 'text-zinc-300 hover:bg-white/10'}`}
              >
                {item.platform && <span className="shrink-0 flex"><PlatformMark platform={item.platform} size={12} /></span>}
                <span className="truncate">{item.label}</span>
                {item.note && <span className="ml-auto truncate text-[10px] font-medium opacity-70">{item.note}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      <input
        ref={boxRef} type="text" value={value} placeholder={placeholder} disabled={disabled} className={className} autoComplete="off"
        onChange={(e) => { setValue(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); setOn(-1); setHidden(false); }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
      />
    </>
  );
};
