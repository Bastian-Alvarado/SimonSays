/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The versus: who plays whom, the points, the round, and best of how many.
 * Run from here during a match, or from the dock, chat and actions; put on an
 * overlay as a layer. The match is the server's (server/engine/versus.js).
 */
import React, { useState } from 'react';
import { ArrowLeftRight, Eye, EyeOff, Image as ImageIcon, Layers, LayoutGrid, Minus, Network, PartyPopper, SkipForward, Plus, RotateCcw, Swords, Trophy, Undo2, UserPlus } from 'lucide-react';
import { firstFreeSlot, pageCount } from '../../../shared/dock-pages.js';
import { MAX_LAYERS } from '../../../shared/layout-formats.js';
import { BEST_OF, MAX_SCORE, NAME_LENGTH, WINNER_SECONDS, pointsToWin } from '../../../shared/versus.js';
import { nextMatch, ofBracket } from '../../../shared/bracket.js';
import type { Command, DockButton } from '../../types';
import { builtinKey, fill, refusalWords } from '../../words';
import { CommittedInput } from '../CommittedInput';
import { PicturePick } from '../PicturePick';
import { VERSUS_SIZES, VersusLayer, inkOn, sideColour, versusPicture, type VersusMatch, type VersusSettings } from '../VersusLayer';
import { WINNER_SIZES, WinnerLayer } from '../WinnerLayer';

interface Props {
  match?: VersusMatch;
  settings?: VersusSettings;
  /** Everything that changes the match. Answers, or refuses. */
  control: (op: string, payload?: Record<string, any>) => Promise<any>;
  /** The tournament, when this match is one of its. */
  bracket?: any;
  bracketControl: (op: string, payload?: Record<string, any>) => Promise<any>;
  /** Names to offer while typing one: the regulars, tonight's players, who is in chat. */
  known: string[];
  commands: Command[];
  layouts: any[];
  setLayouts: (layouts: any[]) => void;
  dockButtons: DockButton[];
  setDockButtons: (buttons: DockButton[]) => void;
  dockPages?: number;
  listAssets: () => Promise<any[]>;
  uploadAsset: (file: File) => Promise<any>;
  /** A moderator runs the match and their dock; the layouts are the streamer's. */
  readOnly?: boolean;
  t: any;
}

const panel = 'glass-panel rounded-3xl border border-zinc-800 p-5 space-y-4';
const heading = 'text-[11px] font-black uppercase tracking-widest text-zinc-300';
const hint = 'text-[11px] text-zinc-500 leading-relaxed';
const box = 'w-full min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-current-accent';
const small = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-[11px] text-zinc-300 hover:border-zinc-600 disabled:opacity-40';
const newId = () => Math.random().toString(36).slice(2, 11);
/** What goes on the dock from here: a point each, and the way back. */
const ON_DOCK = ['versus_one_add', 'versus_two_add', 'versus_undo'];
const ICONS: Record<string, string> = { versus_one_add: '🟥', versus_two_add: '🟦', versus_undo: '↩️' };

/** Put one of its layers on an overlay, and say where it is already. */
export const Place = ({ type, box: at, layouts, setLayouts, readOnly, nowhere, children, t }: { type: 'versus' | 'winner' | 'bracket'; box: { x: number; y: number; width: number; height: number }; layouts: any[]; setLayouts: (layouts: any[]) => void; readOnly?: boolean; nowhere: string; children?: React.ReactNode; t: any }) => {
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState('');
  const has = (l: any) => [l, l.vertical].some((side: any) => (side?.layers || []).some((x: any) => x.type === type));
  const on = layouts.filter(has).map((l) => l.name);
  const place = (id: string) => {
    const layout = layouts.find((l) => l.id === id);
    if (!layout || (layout.layers || []).length >= MAX_LAYERS) return;
    const layer = { type, uid: newId(), ...at, config: {} };
    setLayouts(layouts.map((l) => (l.id === id ? { ...l, layers: [...(l.layers || []), layer] } : l)));
    setPlacing(false);
    setPlaced(layout.name);
  };
  return (
    <div className="space-y-3" data-versus-place={type}>
      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && <button onClick={() => { setPlaced(''); setPlacing(!placing); }} aria-expanded={placing} className={small} data-versus-to-overlay><Layers size={13} /> {t.counterToOverlay}</button>}
        {children}
      </div>
      {placing && (
        <div className="space-y-2">
          <p className={hint}>{layouts.length ? t.counterToOverlayPick : t.counterNoLayouts}</p>
          <div className="flex flex-wrap gap-2">{layouts.map((l) => {
            const full = (l.layers || []).length >= MAX_LAYERS;
            // One is enough: a second would only cover the first.
            return <button key={l.id} onClick={() => place(l.id)} disabled={full || (l.layers || []).some((x: any) => x.type === type)} title={full ? fill(t.layoutFull, { max: MAX_LAYERS }) : undefined} className={small}>{l.name}{full ? ` (${MAX_LAYERS}/${MAX_LAYERS})` : ''}</button>;
          })}</div>
        </div>
      )}
      {placed ? <p className="text-[11px] text-zinc-200" role="status" data-versus-placed>{fill(t.counterOnOverlay, { layout: placed })}</p>
        : on.length > 0 ? <p className={hint}>{fill(t.counterOnLayouts, { names: on.join(', ') })}</p>
          : <p className={hint} data-versus-nowhere>{nowhere}</p>}
    </div>
  );
};

/** The match as the winner screen would have it: won already, or by the left one, to see how it would look. */
const asWon = (match: VersusMatch): VersusMatch => (match.winner >= 0 ? match : { ...match, winner: 0, score: [Math.max(match.score[0], pointsToWin(match.bestOf)), Math.min(match.score[1], Math.max(0, pointsToWin(match.bestOf) - 1))] });

export const VersusView = ({ match, settings, control, bracket, bracketControl, known, commands, layouts, setLayouts, dockButtons, setDockButtons, dockPages, listAssets, uploadAsset, readOnly, t }: Props) => {
  const [said, setSaid] = useState('');
  const [picturing, setPicturing] = useState(-1);
  // Drawn anew each time, so its entrance plays again.
  const [played, setPlayed] = useState(1);
  // Points past what wins are cut to it: the box is drawn anew, or it would go on saying what was typed.
  const [typed, setTyped] = useState(0);
  /** The names refused on each side (somebody else's in the tournament): the box goes back to the one kept. */
  const [refused, setRefused] = useState([0, 0]);
  if (!match || !settings) return null;

  const run = async (op: string, payload: Record<string, any> = {}) => {
    setSaid('');
    try { return await control(op, payload); } catch (err: any) { setSaid(refusalWords(t, err)); return null; }
  };
  const setSide = (i: number, patch: Record<string, any>) => run('change', { sides: i ? [{}, patch] : [patch, {}] });
  const over = match.winner >= 0;
  const nameOf = (i: number) => match.sides[i].name || (i ? t.versusRight : t.versusLeft);
  const missing = ON_DOCK.filter((id) => !dockButtons.some((b) => b.builtin === id));
  const toDock = () => {
    const pages = pageCount({ pages: dockPages });
    // One after another, so each finds the slot after the last.
    setDockButtons(missing.reduce((all, id) => [...all, {
      id: newId(), actionId: '', builtin: id, label: t[builtinKey(id)], page: 0, slot: firstFreeSlot(all, 0, pages), color: '', icon: ICONS[id], image: '',
    } as DockButton], dockButtons));
  };
  const taken = commands.some((c) => c.enabled && (c.triggers || []).some((w) => String(w).trim().toLowerCase() === settings.word));

  return (
    <div className="animate-fade-in space-y-5 pb-20" data-versus-view>
      <div className={panel}>
        <div className="flex flex-wrap items-center gap-3">
          <Swords size={16} className="text-current-accent" /><span className={heading}>{t.versusNav}</span>
          <button onClick={() => run('toggle')} aria-pressed={match.shown} className={`ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-black border ${match.shown ? 'bg-current-accent border-transparent text-white' : 'border-zinc-800 bg-zinc-900 text-zinc-300'}`} data-versus-toggle>
            {match.shown ? <Eye size={14} /> : <EyeOff size={14} />} {match.shown ? t.versusShown : t.versusHidden}
          </button>
        </div>
        <p className={hint}>{t.versusHint}</p>
        <div className="w-full overflow-hidden rounded-xl bg-zinc-950/60" style={{ aspectRatio: '10 / 1' }} data-versus-preview>
          <VersusLayer config={{ shape: 'bar' }} match={match} preview t={t} />
        </div>

        <datalist id="versus-known">{known.map((n) => <option key={n} value={n} />)}</datalist>
        <div className="grid grid-cols-2 gap-3 sm:gap-5">
          {[0, 1].map((i) => {
            const s = match.sides[i];
            const colour = sideColour(s, i);
            const src = versusPicture(s);
            return (
              <div key={i} className={`min-w-0 rounded-2xl border p-3 space-y-3 ${match.winner === i ? 'border-current-accent' : 'border-zinc-800'}`} data-versus-edit={i + 1}>
                  <CommittedInput key={`name-${refused[i]}`} value={s.name} list="versus-known" maxLength={NAME_LENGTH} placeholder={i ? t.versusRight : t.versusLeft} aria-label={i ? t.versusRight : t.versusLeft} onCommit={async (name: string) => { if (!(await setSide(i, { name }))) setRefused((all) => all.map((n, at) => (at === i ? n + 1 : n))); }} className={`${box} font-bold`} data-versus-name />
                <div className="flex items-center justify-center gap-2 sm:gap-4">
                  <button onClick={() => run('subtract', { side: i + 1 })} disabled={!match.score[i]} title={t.versusLess} aria-label={`${t.versusLess}: ${nameOf(i)}`} className="w-10 h-10 shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 flex items-center justify-center disabled:opacity-30" data-versus-less><Minus size={16} /></button>
                  <CommittedInput key={typed} type="number" min={0} max={MAX_SCORE} value={String(match.score[i])} aria-label={`${t.versusPoints}: ${nameOf(i)}`} onCommit={async (value: string) => { if (value !== '') await run('set', { side: i + 1, value }); setTyped((n) => n + 1); }} className="w-14 bg-transparent text-center text-3xl font-black tabular-nums text-white outline-none rounded-lg focus:bg-zinc-950" data-versus-score />
                  {/* As wide as the button on the other side, so the number is over the middle of the +1. */}
                  <span className="w-10 hidden sm:block" aria-hidden />
                  <span className="sr-only" aria-live="polite">{match.winner === i ? fill(t.versusWon, { name: nameOf(i) }) : ''}</span>
                </div>
                <button onClick={() => run('add', { side: i + 1 })} disabled={over} className="w-full h-14 rounded-xl flex items-center justify-center gap-1.5 text-sm font-black disabled:opacity-30" style={{ background: colour, color: inkOn(colour) }} aria-label={`${t.versusMore}: ${nameOf(i)}`} data-versus-more><Plus size={18} /> 1</button>
                <CommittedInput value={s.note} maxLength={60} placeholder={t.versusNote} aria-label={`${t.versusNote}: ${nameOf(i)}`} onCommit={(note: string) => setSide(i, { note })} className={box} data-versus-note />
                <div className="flex items-center gap-2">
                <input type="color" value={colour} onChange={(e) => setSide(i, { colour: e.target.value })} title={t.versusColour} aria-label={`${t.versusColour}: ${nameOf(i)}`} className="w-8 h-9 shrink-0 bg-transparent cursor-pointer" data-versus-colour />
                <button onClick={() => setPicturing(picturing === i ? -1 : i)} aria-expanded={picturing === i} className={`${small} flex-1 min-w-0 justify-center`} data-versus-picture-open>
                  {src ? <img src={src} alt="" className="w-5 h-5 rounded object-cover" /> : <ImageIcon size={13} />} {t.versusPicture}
                </button>
                </div>
              </div>
            );
          })}
        </div>
        {picturing >= 0 && (
          <div className="rounded-2xl border border-zinc-800 p-3 space-y-2" data-versus-picture>
            <p className={hint}>{fill(t.versusPictureHint, { name: nameOf(picturing) })}</p>
            <PicturePick key={picturing} value={match.sides[picturing].picture} onChange={(picture) => setSide(picturing, { picture })} listAssets={listAssets} uploadAsset={uploadAsset} t={t} />
          </div>
        )}
        {over && (
          <p className="flex items-center gap-2 text-sm font-black text-white" data-versus-over><Trophy size={16} className="text-amber-400" /> {fill(t.versusWon, { name: nameOf(match.winner) })}</p>
        )}
        {ofBracket(bracket, match) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400" data-versus-bracket>
            <Network size={13} /> {t.bracketCounts}
            {over && nextMatch(bracket) && <button onClick={async () => { setSaid(''); try { await bracketControl('next'); } catch (err: any) { setSaid(refusalWords(t, err)); } }} className={small} data-versus-bracket-next><SkipForward size={13} /> {t.bracketNext}</button>}
          </div>
        )}
        {said && <p className="text-[11px] text-amber-500" role="alert" data-versus-said>{said}</p>}

        <div className="flex flex-wrap gap-2">
          <button onClick={() => run('undo')} disabled={!match.canUndo} className={small} data-versus-undo><Undo2 size={13} /> {t.versusUndo}</button>
          <button onClick={() => run('swap')} className={small} data-versus-swap><ArrowLeftRight size={13} /> {t.versusSwap}</button>
          <button onClick={() => run('rematch')} className={small} data-versus-rematch><RotateCcw size={13} /> {t.versusRematch}</button>
          <button onClick={() => { setPicturing(-1); run('new'); }} className={small} data-versus-new><UserPlus size={13} /> {t.versusNew}</button>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block space-y-1"><span className="block text-xs text-zinc-300">{t.versusRoundLabel}</span>
            <CommittedInput value={match.round} maxLength={40} placeholder={t.versusRoundPlaceholder} onCommit={(round: string) => run('change', { round })} className={box} data-versus-round />
          </label>
          <label className="block space-y-1"><span className="block text-xs text-zinc-300">{t.versusBestOf}</span>
            <select value={match.bestOf} onChange={(e) => run('change', { bestOf: Number(e.target.value) })} className={box} data-versus-best>
              {BEST_OF.map((n: number) => <option key={n} value={n}>{n === 0 ? t.versusNoEnd : n === 1 ? t.versusBestOfOne : fill(t.versusBestOfN, { n })}</option>)}
            </select>
          </label>
        </div>
        {match.bestOf === 0 && !over && (
          <div className="flex flex-wrap items-center gap-2" data-versus-declare>
            <span className="text-xs text-zinc-300">{t.versusDeclare}</span>
            {[0, 1].map((i) => <button key={i} onClick={() => run('win', { side: i + 1 })} className={small}><Trophy size={13} /> {nameOf(i)}</button>)}
          </div>
        )}
      </div>

      <div className={panel}>
        <span className={heading}>{t.versusWhere}</span>
        <Place type="versus" box={VERSUS_SIZES.bar} layouts={layouts} setLayouts={setLayouts} readOnly={readOnly} nowhere={t.versusNowhere} t={t}>
          {missing.length
            ? <button onClick={toDock} className={small} data-versus-to-dock><LayoutGrid size={13} /> {t.versusToDock}</button>
            : <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500" data-versus-on-dock><LayoutGrid size={13} /> {t.counterOnDock}</span>}
        </Place>
      </div>

      <div className={panel} data-versus-winner>
        <div className="flex flex-wrap items-center gap-3">
          <PartyPopper size={16} className="text-current-accent" /><span className={heading}>{t.winnerHeading}</span>
          <button onClick={() => run('winner_toggle')} disabled={!over} aria-pressed={Boolean(match.winnerUp)} title={over ? undefined : t.refuseVersusNobodyWon} className={`${small} ml-auto`} data-winner-toggle>
            {match.winnerUp ? <EyeOff size={13} /> : <Eye size={13} />} {match.winnerUp ? t.winnerTakeDown : t.winnerPutUp}
          </button>
        </div>
        <p className={hint}>{t.winnerHint}</p>
        <div className="grid sm:grid-cols-2 gap-4 items-start">
          <div className="space-y-2">
            <div className="w-full overflow-hidden rounded-xl bg-zinc-950/60" style={{ aspectRatio: '16 / 9' }} data-winner-preview>
              <WinnerLayer config={{}} match={{ ...asWon(match), winnerUp: { at: played } }} t={t} />
            </div>
            <button onClick={() => setPlayed((n) => n + 1)} className={small} data-winner-replay><RotateCcw size={13} /> {t.winnerReplay}</button>
          </div>
          <div className="space-y-3">
            <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={settings.winnerOn} onChange={(e) => run('settings', { settings: { winnerOn: e.target.checked } })} className="accent-current-accent" data-winner-on /> {t.winnerOn}</label>
            <label className="block space-y-1"><span className="block text-xs text-zinc-300">{t.winnerFor}</span>
              <select value={settings.winnerSeconds} onChange={(e) => run('settings', { settings: { winnerSeconds: Number(e.target.value) } })} className={box} data-winner-seconds>
                {WINNER_SECONDS.map((n: number) => <option key={n} value={n}>{n ? fill(t.winnerSecondsN, { n }) : t.winnerNoEnd}</option>)}
              </select>
            </label>
            <Place type="winner" box={WINNER_SIZES.full} layouts={layouts} setLayouts={setLayouts} readOnly={readOnly} nowhere={t.winnerNowhere} t={t} />
          </div>
        </div>
      </div>

      <div className={panel} data-versus-chat>
        <span className={heading}>{t.quotesChat}</span>
        <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={settings.enabled} onChange={(e) => run('settings', { settings: { enabled: e.target.checked } })} className="accent-current-accent" data-versus-chat-on /> {t.versusChatOn}</label>
        {settings.enabled && (
          <>
            <label className="block space-y-1"><span className="block text-xs text-zinc-300">{t.versusChatWord}</span>
              <CommittedInput value={settings.word} maxLength={25} onCommit={(word: string) => run('settings', { settings: { word } })} className={`${box} !w-40 font-mono`} data-versus-word />
              {taken && <span className="block text-[11px] text-amber-500">{t.builtInTaken}</span>}
            </label>
            <p className={hint}>{fill(t.versusChatAnyone, { word: settings.word })}</p>
            <ul className="space-y-1 text-[11px] text-zinc-400" data-versus-chat-list>
              {[['Ana vs Beto', t.versusChatStart], ['ana', t.versusChatPoint], ['-ana', t.versusChatLess], ['ana 2', t.versusChatSet], [t.versusChatUndoWord, t.versusChatUndo], [t.versusChatRoundWord, t.versusChatRound], [t.versusChatRematchWord, t.versusChatRematch], [t.versusChatWinnerWord, t.versusChatWinner], [t.versusChatNextWord, t.versusChatNext], [t.versusChatHideWord, t.versusChatHide]].map(([typed, does]) => (
                <li key={does}><code className="text-zinc-200">{settings.word} {typed}</code>: {does}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};
