/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What arranging the deck is made of, for the two places it is done: the Dock
 * Actions screen, and the deck itself (its pencil, DockDeck). One copy of
 * each, so a button has the same settings wherever it is changed from.
 *
 *   useOwnDeck        the deck as edited here, before the server has said it back
 *   useDeckArrange    carrying a button to another cell or page
 *   deckChoices       everything a button can do, by group
 *   DeckPicker        choosing one of them, with a search
 *   DeckButtonFields  a button's settings: what each input does, colour, icon, pictures
 *   DeckSheet         those settings over the deck, for the one being changed
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Trash2, Upload, X } from 'lucide-react';
import type { DockButton, DockInput, PixelAvatarDef, StreamAction } from '../types';
import { COUNTER_BUILTIN_OPS, DOCK_BUILTINS, counterBuiltinId, dockBuiltin, pixelActionBuiltinId } from '../../shared/dock-builtins.js';
import { asksTwice } from '../../shared/dock-confirm.js';
import { DOCK_INPUTS } from '../../shared/dock-inputs.js';
import { firstFreeSlot, moveToPage, pageOf } from '../../shared/dock-pages.js';
import { AVATAR_ACTIONS_LIST } from '../../shared/avatar.js';
import { youtubeCategoryName } from '../../shared/youtube-categories.js';
import { pixelActionIcon, pixelActionLabel } from './pixelNames';
import { counterName, type CounterDef } from './CounterLayer';
import { customEmojiUrl } from './EmojiField';
import { CommittedInput } from './CommittedInput';
import { StillImg } from './StillPicture';
import { Switch } from './ChatSettingParts';
import { INPUT_WORDS } from './DockActionsGrid';
import { builtinName, refusalWords } from '../words';

/** What changing a deck needs from the app. */
export interface DeckEdit {
  setDockButtons: (next: DockButton[] | ((now: DockButton[]) => DockButton[])) => void;
  counters?: CounterDef[];
  pixelAvatars?: PixelAvatarDef[];
  listAssets: () => Promise<{ name: string; url: string }[]>;
  uploadAsset: (file: File) => Promise<{ url: string }>;
}

export const newButtonId = () => `dock-${Math.random().toString(36).slice(2, 9)}`;

/**
 * What each group of built-in buttons is headed with. A brand name is the same
 * in every language and has no key; anything else is looked up in the strings
 * and falls back to the English here. A category missing from this is headed
 * with its id rather than left without a heading.
 */
const BUILTIN_CATEGORY_NAMES: Record<string, { name: string; key?: string }> = {
  spotify: { name: 'Spotify' },
  plan: { name: 'Stream plan', key: 'dockCategoryPlan' },
  timer: { name: 'Run timer', key: 'dockCategoryTimer' },
  youtube: { name: 'YouTube' },
  avatar: { name: 'Pixel avatar', key: 'dockCategoryAvatar' },
  twitch: { name: 'Twitch' },
  questions: { name: 'Questions', key: 'questionsNav' },
  quotes: { name: 'Quotes', key: 'quotesNav' },
  versus: { name: 'Versus', key: 'versusNav' },
  bracket: { name: 'Tournament', key: 'bracketNav' },
  ticker: { name: 'Omnibar' },
  deaths: { name: 'Deaths', key: 'gameDeaths' },
  counter: { name: 'Your counters', key: 'dockCategoryCounters' },
  countdown: { name: 'Countdown', key: 'countdown' },
  alerts: { name: 'Alerts', key: 'alerts' },
  speech: { name: 'Text-to-speech', key: 'speechNav' },
  panic: { name: 'Chat protection', key: 'protectionNav' },
  obs: { name: 'OBS' },
  droidcam: { name: 'DroidCam' },
};
export const categoryHeading = (category: string, t: any) => {
  const known = BUILTIN_CATEGORY_NAMES[category];
  return (known?.key && t[known.key]) || known?.name || category;
};

/**
 * Colour choices, taken from the palette already in use across the app rather
 * than a free colour picker — a deck reads best when buttons group by colour,
 * which a limited set encourages and an arbitrary one does not. The empty
 * entry restores the action's own platform tint.
 */
const SWATCHES = ['', '#f43f5e', '#9146FF', '#ff0050', '#1DB954', '#5865F2', '#f59e0b', '#06b6d4', '#22c55e', '#a855f7'];

/**
 * The deck as this screen has it: an edit shows at once, and stands until the
 * server's answer has had time to come back, so that a second edit is made on
 * top of the first rather than on the deck from before it.
 */
const SETTLES_MS = 1500;
export function useOwnDeck(buttons: DockButton[], send: (next: DockButton[]) => void) {
  const [mine, setMine] = useState<DockButton[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // The newest there is, even before this is drawn again: leaving a name for a colour is two edits in one tap.
  const latest = useRef(buttons);
  latest.current = mine || buttons;
  const set = (change: DockButton[] | ((now: DockButton[]) => DockButton[])) => {
    const next = typeof change === 'function' ? change(latest.current) : change;
    latest.current = next;
    setMine(next);
    send(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMine(null), SETTLES_MS);
  };
  return [mine || buttons, set] as const;
}

/* --------------------------------------------------------------- carrying */

/**
 * What is being carried, and the cell it is over.
 *
 * Nothing moves while a drag is in progress. Crossing a cell used to place
 * the button in it there and then, which meant dragging across a full row
 * dealt every button in it a new home on the way past — a gesture that had
 * not finished yet rewriting the board behind the pointer. The cell under the
 * pointer is only noted; the board changes once, on the drop.
 *
 * Both live in refs as well as in state. The state is what draws the button
 * being carried and the cell it is over; the refs are what the drop reads,
 * because a dragover can arrive in the same tick as the dragstart that set it
 * and the drop before React has committed the last crossing — reading state,
 * the first crossing would count for nothing and the drop would land on the
 * cell before the one you are actually over.
 */
export function useDeckArrange(dockButtons: DockButton[], setDockButtons: (next: DockButton[]) => void, page: number, pages: number) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCell, setOverCell] = useState<number | null>(null);
  const dragRef = useRef<string | null>(null);
  const overRef = useRef<number | null>(null);

  // Or the page tab it is over, which takes it to that page instead of a cell on this one.
  const [overPage, setOverPage] = useState<number | null>(null);
  const overPageRef = useRef<number | null>(null);

  const startDrag = (id: string) => { dragRef.current = id; setDragId(id); };
  const dragOverCell = (cell: number) => {
    if (overPageRef.current !== null) { overPageRef.current = null; setOverPage(null); }
    if (!dragRef.current || overRef.current === cell) return;
    overRef.current = cell;
    setOverCell(cell);
  };
  const dragOverPage = (target: number) => {
    // Only a page's tab is one: the dock's own page is marked too, by name.
    if (!dragRef.current || !Number.isInteger(target) || overPageRef.current === target) return;
    overRef.current = null;
    setOverCell(null);
    overPageRef.current = target;
    setOverPage(target);
  };

  const clearDrag = () => {
    dragRef.current = null;
    overRef.current = null;
    overPageRef.current = null;
    setDragId(null);
    setOverCell(null);
    setOverPage(null);
  };

  /*
    The drop. The button takes the cell it was let go over, and if somebody was
    already there that one takes the cell it came from — they trade, which is
    the only answer that moves nothing nobody touched.
  */
  const dropIt = () => {
    const id = dragRef.current;
    const cell = overRef.current;
    const toPage = overPageRef.current;
    clearDrag();
    // Onto another page's tab: to that page, in its first free cell.
    if (id !== null && toPage !== null && toPage !== page) {
      setDockButtons(moveToPage(dockButtons, id, toPage, pages) as DockButton[]);
      return;
    }
    if (id === null || cell === null) return;
    const held = dockButtons.find((b) => b.id === id);
    if (!held || held.slot === cell) return;
    // Only a button on this page sits in this page's cells.
    const sitting = dockButtons.find((b) => b.id !== id && b.slot === cell && pageOf(b, pages) === page);
    setDockButtons(dockButtons.map((b) => (
      b.id === held.id ? { ...b, slot: cell }
        : sitting && b.id === sitting.id ? { ...b, slot: held.slot }
          : b
    )));
  };

  return {
    dragId,
    overPage,
    /** For the grid. */
    arrange: { dragId, overCell, start: startDrag, over: dragOverCell, overPage: dragOverPage, drop: dropIt },
    /** For a page's tab, with a mouse; a finger finds it by data-dock-page. */
    pageDrop: (i: number) => ({
      onDragOver: (e: React.DragEvent) => { if (!dragRef.current) return; e.preventDefault(); dragOverPage(i); },
      onDrop: (e: React.DragEvent) => { e.preventDefault(); dropIt(); },
    }),
  };
}

/* --------------------------------------------------------------- choosing */

const plain = (s: string) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Whether every word of what was typed is somewhere in the names given, accents and capitals aside. */
export const deckMatches = (query: string, ...names: (string | undefined)[]) => {
  const all = plain(names.filter(Boolean).join(' '));
  return plain(query).split(/\s+/).filter(Boolean).every((word) => all.includes(word));
};

/** What the pixel avatars from the Pixel avatars tab do, each a button of its own; drinking water is already one. */
export const pixelDeckActions = (pixelAvatars: PixelAvatarDef[], t: any) => pixelAvatars
  .flatMap((p) => p.actions.map((a) => ({ name: a.name, label: pixelActionLabel(p, a.name, t) })))
  .filter((a, i, all) => !(AVATAR_ACTIONS_LIST as string[]).includes(a.name) && all.findIndex((b) => b.name === a.name) === i);

/** Something a button can do. `label` and `buttonIcon` are for the ones whose own name would not say which it is. */
export interface DeckChoice { key: string; actionId: string; builtin: string; name: string; icon: string; label: string; buttonIcon: string; also?: string }

/** A counter's op as a choice: "Falls +1", with its own emoji. */
export const counterChoice = (c: CounterDef, op: { op: string; icon: string; suffix: string }, t: any): DeckChoice => {
  const id = counterBuiltinId(c.id, op.op);
  const name = `${counterName(c, t)}${op.suffix}`;
  const icon = op.op === 'add' && c.emoji && !customEmojiUrl(c.emoji) ? c.emoji : op.icon;
  return { key: id, actionId: '', builtin: id, name, icon, label: name, buttonIcon: icon };
};

/** Everything a button can do, by group: their own actions first, which is what most buttons are for. */
export function deckChoices({ streamActions, counters = [], pixelAvatars = [], t }: { streamActions: StreamAction[]; counters?: CounterDef[]; pixelAvatars?: PixelAvatarDef[]; t: any }): { id: string; heading: string; items: DeckChoice[] }[] {
  const own = counters.filter((c) => c.id !== 'deaths');
  return [
    { id: 'actions', heading: t.dockActionsFromActions || 'From your actions', items: streamActions.map((a) => ({ key: a.id, actionId: a.id, builtin: '', name: a.name, icon: '', label: '', buttonIcon: '' })) },
    ...[...new Set(DOCK_BUILTINS.map((b: any) => b.category))].map((category: any) => ({
      id: category,
      heading: categoryHeading(category, t),
      items: DOCK_BUILTINS.filter((b: any) => b.category === category).map((b: any) => ({ key: b.id, actionId: '', builtin: b.id, name: builtinName(t, b), icon: b.icon, label: '', buttonIcon: '', also: b.name })),
    })),
    { id: 'counter', heading: categoryHeading('counter', t), items: own.flatMap((c) => COUNTER_BUILTIN_OPS.map((op: any) => counterChoice(c, op, t))) },
    {
      id: 'pixel',
      heading: t.dockPixelActions || 'What the pixel avatars do',
      items: pixelDeckActions(pixelAvatars, t).map((a) => {
        const id = pixelActionBuiltinId(a.name);
        return { key: id, actionId: '', builtin: id, name: a.label, icon: pixelActionIcon(a.name), label: a.label, buttonIcon: pixelActionIcon(a.name) };
      }),
    },
  ].filter((g) => g.items.length > 0);
}

/** The search box over a list of them. */
export const DeckSearch = ({ value, onChange, autoFocus, t }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; t: any }) => (
  <div className="relative flex-shrink-0">
    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange(''); } }}
      placeholder={t.dockSearch}
      aria-label={t.dockSearch}
      autoFocus={autoFocus}
      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-9 pr-9 py-2 text-xs font-bold text-white outline-none focus:border-current-accent placeholder:text-zinc-600"
      data-dock-search
    />
    {value && (
      <button onClick={() => onChange('')} title={t.dockActionsClear} aria-label={t.dockActionsClear} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-zinc-500 hover:text-white">
        <X size={12} />
      </button>
    )}
  </div>
);

/** One of everything a button can do. */
export const DeckPicker = ({ choices, onPick, chosen = '', className = 'max-h-56', t }: {
  choices: ReturnType<typeof deckChoices>; onPick: (choice: DeckChoice) => void; chosen?: string; className?: string; t: any;
}) => {
  const [query, setQuery] = useState('');
  const shown = choices
    .map((g) => ({ ...g, items: g.items.filter((it) => deckMatches(query, it.name, it.also, g.heading)) }))
    .filter((g) => g.items.length > 0);
  return (
    <div className="space-y-2" data-deck-picker>
      <DeckSearch value={query} onChange={setQuery} t={t} />
      <div className={`${className} overflow-y-auto pr-1 space-y-1`}>
        {shown.length === 0 && <p className="text-[11px] text-zinc-500 py-2 px-1">{t.dockSearchNone}</p>}
        {shown.map((g) => (
          <div key={g.id} className="space-y-1">
            <p className="text-[9px] font-black uppercase tracking-widest text-zinc-500 px-1 pt-1.5">{g.heading}</p>
            {g.items.map((it) => (
              <button
                key={it.key}
                onClick={() => onPick(it)}
                aria-pressed={chosen === it.key}
                className={`w-full flex items-center gap-2.5 text-left rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${chosen === it.key ? 'border-current-accent text-current-accent bg-current-accent/10' : 'border-zinc-800 bg-zinc-950/50 text-zinc-200 hover:border-zinc-600'}`}
                data-deck-choice={it.key}
              >
                {it.icon && <span className="w-4 text-center leading-none shrink-0">{it.icon}</span>}
                <span className="min-w-0 truncate">{it.name}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------- a button's settings */

const heading = 'text-[8px] font-black uppercase tracking-widest text-zinc-600 mb-1.5';

export const DeckButtonFields = ({ button, streamActions, choices, onPatch, listAssets, uploadAsset, t }: {
  button: DockButton; streamActions: StreamAction[]; choices: ReturnType<typeof deckChoices>;
  onPatch: (fields: Partial<DockButton>) => void;
  listAssets: DeckEdit['listAssets']; uploadAsset: DeckEdit['uploadAsset']; t: any;
}) => {
  const [choosing, setChoosing] = useState('');
  const [assets, setAssets] = useState<{ name: string; url: string }[]>([]);
  const [uploadError, setUploadError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadState = useRef('');
  // What it is by the time an upload is done, which may be some edits later.
  const now = useRef({ button, onPatch });
  now.current = { button, onPatch };

  useEffect(() => {
    let gone = false;
    listAssets().then((all) => { if (!gone) setAssets(all); }).catch(() => {});
    return () => { gone = true; };
  }, []);

  const builtin = button.builtin ? (dockBuiltin(button.builtin) as any) : null;
  const twice = asksTwice(button, streamActions);
  // "Start / pause" is a name two groups have, so a built-in one is said with its group.
  const nameOf = (runs?: { actionId: string; builtin?: string } | null) => {
    if (!runs) return t.dockInputNothing;
    const group = choices.find((g) => g.items.some((it) => it.key === (runs.builtin || runs.actionId)));
    const name = group?.items.find((it) => it.key === (runs.builtin || runs.actionId))?.name || builtinName(t, runs.builtin ? dockBuiltin(runs.builtin) : null);
    return name ? (runs.builtin && group ? `${name} · ${group.heading}` : name) : t.dockActionsMissing;
  };

  /** What an input does; null for nothing. The tap is the button itself, so a new one starts with its own name again. */
  const setInput = (kind: string, choice: DeckChoice | null) => {
    setChoosing('');
    if (kind === 'tap') {
      if (choice) onPatch({ actionId: choice.actionId, builtin: choice.builtin, label: choice.label, icon: choice.buttonIcon, confirm: undefined });
      return;
    }
    const more: Record<string, DockInput> = { ...(button.more || {}) };
    if (choice) more[kind] = { actionId: choice.actionId, builtin: choice.builtin };
    else delete more[kind];
    onPatch({ more: Object.keys(more).length ? more : undefined });
  };

  /*
    Where a picture goes: the button's one, or the one for a state of it.
  */
  const setPicture = (state: string, url: string) => {
    const { button: b, onPatch: save } = now.current;
    save(state ? { stateImages: { ...(b.stateImages || {}), [state]: url } } : { image: url });
  };
  const chooseFile = (state = '') => {
    uploadState.current = state;
    setUploadError('');
    fileInput.current?.click();
  };
  const onFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset immediately so picking the same file twice still fires a change.
    e.target.value = '';
    if (!file) return;
    const state = uploadState.current;
    try {
      const { url } = await uploadAsset(file);
      setPicture(state, url);
      setAssets(await listAssets());
    } catch (err: any) {
      setUploadError(refusalWords(t, err) || t.uploadFailed || 'Upload failed');
    }
  };

  return (
    <div className="space-y-3">
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" onChange={onFilePicked} className="hidden" />

      {/* What a tap does, and what two, three or a hold do instead. */}
      <div data-dock-inputs>
        <p className={heading}>{t.dockInputs}</p>
        <div className="space-y-1.5">
          {['tap', ...DOCK_INPUTS].map((kind) => {
            const runs = kind === 'tap' ? button : button.more?.[kind as 'hold'];
            const open = choosing === kind;
            return (
              <div key={kind} data-dock-input={kind}>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setChoosing(open ? '' : kind)}
                    aria-expanded={open}
                    className={`flex-1 min-w-0 flex items-center gap-2 text-left rounded-lg border px-2.5 py-2 transition-colors ${open ? 'border-current-accent' : 'border-zinc-800 hover:border-zinc-600'} bg-zinc-900`}
                  >
                    <span className="w-20 shrink-0 text-[10px] font-bold text-zinc-500">{t[INPUT_WORDS[kind]]}</span>
                    <span className={`flex-1 min-w-0 truncate text-[11px] font-bold ${runs ? 'text-zinc-100' : 'text-zinc-600'}`}>{nameOf(runs)}</span>
                  </button>
                  {kind !== 'tap' && runs && (
                    <button onClick={() => setInput(kind, null)} title={t.dockActionsClear} aria-label={`${t.dockActionsClear}: ${t[INPUT_WORDS[kind]]}`} className="p-2 text-zinc-600 hover:text-red-500">
                      <X size={12} />
                    </button>
                  )}
                </div>
                {open && (
                  <div className="mt-1.5 mb-2">
                    <DeckPicker choices={choices} chosen={runs ? (runs.builtin || runs.actionId) : ''} onPick={(choice) => setInput(kind, choice)} t={t} />
                  </div>
                )}
                {kind !== 'tap' && runs && (
                  <div className="mt-1 pl-2.5">
                    <Switch
                      label={t.dockInputTwice}
                      on={asksTwice(runs as any, streamActions)}
                      onChange={(confirm) => onPatch({ more: { ...button.more, [kind]: { ...(runs as DockInput), confirm } } })}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {(button.more?.double || button.more?.triple) && <p className="text-[9px] text-zinc-500 mt-1.5 leading-snug">{t.dockInputsHint}</p>}
      </div>

      {/* Colour */}
      <div>
        <p className={heading}>{t.dockActionsColor}</p>
        <div className="flex flex-wrap gap-1.5">
          {SWATCHES.map((c) => (
            <button
              key={c || 'default'}
              onClick={() => onPatch({ color: c })}
              title={c || t.dockActionsColorDefault}
              style={c ? { backgroundColor: c } : undefined}
              className={`w-7 h-7 rounded-md border transition-all ${button.color === c ? 'border-white scale-110' : 'border-zinc-700'} ${c ? '' : 'bg-zinc-800 text-[9px] text-zinc-400 font-black'}`}
              data-dock-swatch={c || 'default'}
            >
              {c ? '' : 'A'}
            </button>
          ))}
        </div>
      </div>

      {/* Two taps: any button can ask, or stop asking. */}
      <div data-dock-confirm>
        <Switch label={t.dockConfirm} on={twice} onChange={(confirm) => onPatch({ confirm })} />
        <p className="text-[9px] text-zinc-500 mt-1 leading-snug">{t.dockConfirmHint}</p>
      </div>

      {/* Icon */}
      <div>
        <p className={heading}>{t.dockActionsIcon}</p>
        <div className="flex items-center gap-2">
          <input
            value={button.icon}
            onChange={(e) => onPatch({ icon: [...e.target.value].slice(0, 4).join('') })}
            placeholder="🎬"
            className="w-16 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-center text-sm outline-none focus:border-current-accent"
          />
          {button.icon && (
            <button onClick={() => onPatch({ icon: '' })} className="text-[9px] font-black uppercase tracking-widest text-zinc-600 hover:text-white">
              {t.dockActionsClear}
            </button>
          )}
        </div>
      </div>

      {/*
        Background image. A button that shows a state has one per state
        instead — the YouTube one, a picture for each of its two categories —
        and swaps between them as the category changes.
      */}
      {(builtin?.categories
        ? builtin.categories.map((state: string) => ({
          state,
          label: `${t.dockActionsImageWhen || 'Background when'} ${youtubeCategoryName(state, t.lang === 'es' ? 'es' : 'en')}`,
        }))
        : [{ state: '', label: t.dockActionsImage }]
      ).map(({ state, label }: { state: string; label: string }) => {
        const current = state ? (button.stateImages?.[state] || '') : button.image;
        return (
          <div key={state || 'image'} data-dock-image={state || 'image'}>
            <p className={heading}>{label}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {assets.map((a) => (
                <button
                  key={a.url}
                  onClick={() => setPicture(state, a.url)}
                  title={a.name}
                  className={`w-9 h-9 rounded-md overflow-hidden border transition-all ${current === a.url ? 'border-current-accent scale-110' : 'border-zinc-700 hover:border-zinc-500'}`}
                >
                  <StillImg src={a.url} width={36} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
              <button
                onClick={() => chooseFile(state)}
                title={t.dockActionsUpload}
                className="w-9 h-9 rounded-md border border-dashed border-zinc-700 text-zinc-500 hover:text-white hover:border-zinc-500 flex items-center justify-center"
              >
                <Upload size={12} />
              </button>
              {current && (
                <button onClick={() => setPicture(state, '')} className="text-[9px] font-black uppercase tracking-widest text-zinc-600 hover:text-white ml-1">
                  {t.dockActionsClear}
                </button>
              )}
            </div>
          </div>
        );
      })}
      {uploadError && <p className="text-[9px] text-red-500">{uploadError}</p>}
    </div>
  );
};

/* ------------------------------------------------------------ on the deck */

/**
 * Over the deck, from the bottom: the settings of the button being changed, or
 * what to put in the empty cell that was tapped. `look` is the dock's own
 * style, which the page wears further in than this is drawn.
 */
export const DeckSheet = ({ open, onClose, buttons, streamActions, edit, page, pages, pageLabel, look, t }: {
  open: { id: string } | { cell: number }; onClose: () => void; buttons: DockButton[]; streamActions: StreamAction[];
  edit: DeckEdit; page: number; pages: number; pageLabel: (i: number) => string; look?: string; t: any;
}) => {
  const { setDockButtons, counters, pixelAvatars, listAssets, uploadAsset } = edit;
  const button = 'id' in open ? buttons.find((b) => b.id === open.id) : null;
  const choices = deckChoices({ streamActions, counters, pixelAvatars, t });
  // Taken off from another screen meanwhile.
  const gone = 'id' in open && !button;
  useEffect(() => { if (gone) onClose(); }, [gone]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  if (gone) return null;

  const patch = (fields: Partial<DockButton>) => setDockButtons((now) => now.map((b) => (b.id === button!.id ? { ...b, ...fields } : b)));
  const add = (choice: DeckChoice) => {
    const cell = 'cell' in open ? open.cell : 0;
    const taken = buttons.some((b) => pageOf(b, pages) === page && b.slot === cell);
    setDockButtons([...buttons, {
      id: newButtonId(), actionId: choice.actionId, ...(choice.builtin ? { builtin: choice.builtin } : {}), label: choice.label, page, slot: taken ? firstFreeSlot(buttons, page, pages) : cell, color: '', icon: choice.buttonIcon, image: '',
    } as DockButton]);
    onClose();
  };
  const named = button && (button.label || builtinName(t, button.builtin ? dockBuiltin(button.builtin) : null) || streamActions.find((a) => a.id === button.actionId)?.name || '');

  return createPortal(
    <div className="fixed inset-0 z-[9980] flex items-end justify-center bg-black/60 font-sans text-white" data-dock-style={look} onClick={onClose} data-deck-sheet>
      <div
        role="dialog" aria-modal="true" aria-label={named || t.dockEditAdd}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[80dvh] flex flex-col rounded-t-2xl border border-b-0 border-zinc-700 bg-zinc-950"
      >
        <div className="flex items-center gap-2 pl-4 pr-2 py-2 border-b border-zinc-800 flex-shrink-0">
          <p className="flex-1 min-w-0 truncate text-sm font-black">{named || t.dockEditAdd}</p>
          <button onClick={onClose} title={t.dockEditDone} aria-label={t.dockEditDone} className="w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-white" data-deck-sheet-close>
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
          {!button ? <DeckPicker choices={choices} onPick={add} className="max-h-none" t={t} /> : (
            <>
              <div>
                <p className={heading}>{t.dockEditLabel}</p>
                <CommittedInput
                  value={button.label}
                  onCommit={(label: string) => patch({ label })}
                  placeholder={builtinName(t, button.builtin ? dockBuiltin(button.builtin) : null) || streamActions.find((a) => a.id === button.actionId)?.name || ''}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2.5 text-sm font-bold text-white outline-none focus:border-current-accent placeholder:text-zinc-600"
                  data-deck-label
                />
              </div>
              <DeckButtonFields button={button} streamActions={streamActions} choices={choices} onPatch={patch} listAssets={listAssets} uploadAsset={uploadAsset} t={t} />
              {pages > 1 && (
                <div data-deck-page-move>
                  <p className={heading}>{t.dockEditPage}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: pages }, (_, i) => (
                      <button
                        key={i}
                        onClick={() => { if (pageOf(button, pages) !== i) setDockButtons((now) => moveToPage(now, button.id, i, pages) as DockButton[]); }}
                        aria-pressed={pageOf(button, pages) === i}
                        className={`px-3 py-2 rounded-lg border text-[11px] font-bold ${pageOf(button, pages) === i ? 'border-current-accent text-current-accent bg-current-accent/10' : 'border-zinc-800 text-zinc-400 hover:text-white'}`}
                      >
                        {pageLabel(i)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button
                onClick={() => { setDockButtons((now) => now.filter((b) => b.id !== button.id)); onClose(); }}
                className="w-full flex items-center justify-center gap-2 rounded-lg border border-red-500/40 text-red-400 hover:border-red-400 px-3 py-2.5 text-xs font-bold"
                data-deck-remove
              >
                <Trash2 size={13} /> {t.dockEditRemove}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
