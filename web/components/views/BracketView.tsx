/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A small tournament: who is in it, who meets whom, and which match is next.
 * The matches are played on the versus, which this puts them on; the server
 * keeps the results (server/engine/bracket.js).
 */
import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Image as ImageIcon, LayoutGrid, Network, Play, Shuffle, SkipForward, Trophy, Undo2, Users } from 'lucide-react';
import { MAX_PEOPLE, MIN_PEOPLE, canPlay, championOf, firstRound, nameKey, nextMatch, ofBracket, readNames, roundsOf } from '../../../shared/bracket.js';
import { firstFreeSlot, pageCount } from '../../../shared/dock-pages.js';
import { BEST_OF, NAME_LENGTH } from '../../../shared/versus.js';
import type { DockButton } from '../../types';
import { builtinKey, fill, refusalWords } from '../../words';
import { BRACKET_SIZE, BracketLayer, type Bracket, type BracketMatch } from '../BracketLayer';
import { CommittedInput } from '../CommittedInput';
import { PicturePick } from '../PicturePick';
import { versusPicture, type VersusMatch } from '../VersusLayer';
import { Place } from './VersusView';

interface Props {
  bracket?: Bracket | null;
  /** The match on the versus, which may be one of these. */
  match?: VersusMatch;
  control: (op: string, payload?: Record<string, any>) => Promise<any>;
  /** Who is still in on the Game night list. */
  players: string[];
  layouts: any[];
  setLayouts: (layouts: any[]) => void;
  dockButtons: DockButton[];
  setDockButtons: (buttons: DockButton[]) => void;
  dockPages?: number;
  listAssets: () => Promise<any[]>;
  uploadAsset: (file: File) => Promise<any>;
  openVersus: () => void;
  readOnly?: boolean;
  t: any;
}

const panel = 'glass-panel rounded-3xl border border-zinc-800 p-5 space-y-4';
const heading = 'text-[11px] font-black uppercase tracking-widest text-zinc-300';
const hint = 'text-[11px] text-zinc-500 leading-relaxed';
const box = 'w-full min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-current-accent';
const small = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-[11px] text-zinc-300 hover:border-zinc-600 disabled:opacity-40';
const strong = 'inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-current-accent text-white text-sm font-black disabled:opacity-40';
const newId = () => Math.random().toString(36).slice(2, 11);
const ON_DOCK = ['bracket_next', 'bracket_toggle'];
const ICONS: Record<string, string> = { bracket_next: '⏭️', bracket_toggle: '📊' };

/** In another order, every order as likely as any other. */
const shuffled = (list: string[]) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};

const Setup = ({ players, run, t }: { players: string[]; run: (op: string, payload?: Record<string, any>) => Promise<any>; t: any }) => {
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [bestOf, setBestOf] = useState(3);
  const [finalBestOf, setFinalBestOf] = useState(3);
  const people = readNames(text);
  const keys = people.map(nameKey);
  const twice = people.find((_, i) => keys.indexOf(keys[i]) !== i);
  const right = people.length >= MIN_PEOPLE && people.length <= MAX_PEOPLE && !twice;
  const from = players.slice(0, MAX_PEOPLE);
  const pick = (value: number, set: (n: number) => void, label: string, id: string) => (
    <label className="block space-y-1"><span className="block text-xs text-zinc-300">{label}</span>
      <select value={value} onChange={(e) => set(Number(e.target.value))} className={box} data-bracket-best={id}>
        {BEST_OF.map((n: number) => <option key={n} value={n}>{n === 0 ? t.versusNoEnd : n === 1 ? t.versusBestOfOne : fill(t.versusBestOfN, { n })}</option>)}
      </select>
    </label>
  );
  return (
    <div className={panel} data-bracket-setup>
      <div className="flex items-center gap-3"><Network size={16} className="text-current-accent" /><span className={heading}>{t.bracketNew}</span></div>
      <p className={hint}>{t.bracketHint}</p>
      <label className="block space-y-1"><span className="block text-xs text-zinc-300">{t.bracketName}</span>
        <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t.bracketNamePlaceholder} className={box} data-bracket-name-in />
      </label>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="block space-y-1"><span className="block text-xs text-zinc-300">{t.bracketPeople}</span>
            <textarea value={text} rows={8} onChange={(e) => setText(e.target.value)} placeholder={'Ana\nBeto\nCarla\nDani'} className={`${box} resize-y leading-relaxed`} data-bracket-people />
          </label>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setText(shuffled(people).join('\n'))} disabled={people.length < 2} className={small} data-bracket-shuffle><Shuffle size={13} /> {t.bracketShuffle}</button>
            <button onClick={() => setText(from.join('\n'))} disabled={!from.length} title={from.length ? undefined : t.bracketNoPlayers} className={small} data-bracket-players><Users size={13} /> {fill(t.bracketFromPlayers, { n: from.length })}</button>
          </div>
          {players.length > MAX_PEOPLE && <p className={hint}>{fill(t.bracketTooManyPlayers, { n: MAX_PEOPLE })}</p>}
        </div>
        <div className="space-y-2">
          <span className="block text-xs text-zinc-300">{t.bracketFirst}</span>
          {right ? (
            <ul className="space-y-1.5" data-bracket-pairs>
              {firstRound(people.length).map(([a, b]: (number | null)[], i: number) => (
                <li key={i} className="px-3 py-2 rounded-lg border border-zinc-800 text-xs text-zinc-200 break-words">
                  {b === null ? <>{people[a!]} <span className="text-zinc-500">{t.bracketWaits}</span></> : <>{people[a!]} <span className="text-zinc-500">vs</span> {people[b]}</>}
                </li>
              ))}
            </ul>
          ) : <p className={`text-[11px] ${twice || people.length > MAX_PEOPLE ? 'text-amber-500' : 'text-zinc-500'}`} data-bracket-need>{twice ? fill(t.bracketTwice, { name: twice }) : fill(t.bracketCount, { n: people.length })}</p>}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        {pick(bestOf, setBestOf, t.bracketBestOf, 'all')}
        {pick(finalBestOf, setFinalBestOf, t.bracketFinalBestOf, 'final')}
      </div>
      <button onClick={() => run('start', { name, people, bestOf, finalBestOf, roundNames: [t.bracketRoundQuarter, t.bracketRoundSemi, t.bracketRoundFinal] })} disabled={!right} className={strong} data-bracket-start><Play size={15} /> {t.bracketStart}</button>
    </div>
  );
};

export const BracketView = ({ bracket, match, control, players, layouts, setLayouts, dockButtons, setDockButtons, dockPages, listAssets, uploadAsset, openVersus, readOnly, t }: Props) => {
  const [said, setSaid] = useState('');
  const [picturing, setPicturing] = useState(-1);
  const [ending, setEnding] = useState(false);
  /** Counts the names refused in each box, so it goes back to what is kept. */
  const [refusedNames, setRefusedNames] = useState<Record<number, number>>({});
  const run = async (op: string, payload: Record<string, any> = {}) => {
    setSaid('');
    try { return await control(op, payload); } catch (err: any) { setSaid(refusalWords(t, err)); return null; }
  };
  const missing = ON_DOCK.filter((id) => !dockButtons.some((b) => b.builtin === id));
  const toDock = () => {
    const pages = pageCount({ pages: dockPages });
    // One after another, so each finds the slot after the last.
    setDockButtons(missing.reduce((all, id) => [...all, {
      id: newId(), actionId: '', builtin: id, label: t[builtinKey(id)], page: 0, slot: firstFreeSlot(all, 0, pages), color: '', icon: ICONS[id], image: '',
    } as DockButton], dockButtons));
  };
  const problem = said && <p className="text-[11px] text-amber-500" role="alert" data-bracket-said>{said}</p>;

  if (!bracket) return <div className="animate-fade-in space-y-5 pb-20" data-bracket-view><Setup players={players} run={run} t={t} />{problem}</div>;

  const rounds = roundsOf(bracket) as BracketMatch[][];
  const next = nextMatch(bracket) as BracketMatch | null;
  const here = ofBracket(bracket, match) ? match!.from!.key : '';
  const playing = here && match!.winner < 0 ? here : '';
  const champion = bracket.people[championOf(bracket)];
  const nameOf = (i: number | null) => (i === null ? t.bracketUnknown : bracket.people[i].name);
  const after = rounds.flat().filter((m) => canPlay(m) && m.key !== playing);

  return (
    <div className="animate-fade-in space-y-5 pb-20" data-bracket-view>
      <div className={panel}>
        <div className="flex flex-wrap items-center gap-3">
          <Network size={16} className="text-current-accent" /><span className={heading}>{bracket.name || t.bracketNav}</span>
          <button onClick={() => run('toggle')} aria-pressed={bracket.shown} className={`ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-black border ${bracket.shown ? 'bg-current-accent border-transparent text-white' : 'border-zinc-800 bg-zinc-900 text-zinc-300'}`} data-bracket-toggle>
            {bracket.shown ? <Eye size={14} /> : <EyeOff size={14} />} {bracket.shown ? t.versusShown : t.versusHidden}
          </button>
        </div>
        <div className="w-full overflow-hidden rounded-xl bg-zinc-950/60" style={{ aspectRatio: '16 / 9' }} data-bracket-preview>
          <BracketLayer config={{ ground: 'clear' }} bracket={bracket} match={match} preview t={t} />
        </div>

        {champion
          ? <p className="flex items-center gap-2 text-base font-black text-white" role="status" data-bracket-champion><Trophy size={18} className="text-amber-400" /> {fill(t.bracketWon, { name: champion.name })}</p>
          : playing
            ? <button onClick={openVersus} className={`${strong} w-full sm:w-auto`} data-bracket-open>{t.bracketGoVersus} <ArrowRight size={15} /></button>
            : next && <button onClick={() => run('next')} className={`${strong} w-full sm:w-auto`} data-bracket-next><SkipForward size={15} /> {fill(t.bracketPlayNext, { match: `${nameOf(next.who[0])} vs ${nameOf(next.who[1])}` })}</button>}
        {problem}
        <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300"><input type="checkbox" checked={bracket.aside} onChange={(e) => run('aside', { on: e.target.checked })} className="accent-current-accent" data-bracket-aside /> {t.bracketAside}</label>
      </div>

      <div className={panel} data-bracket-matches>
        <span className={heading}>{t.bracketMatches}</span>
        <p className={hint}>{t.bracketMatchesHint}</p>
        {rounds.map((round, r) => (
          <div key={r} className="space-y-2">
            <span className="block text-xs font-bold text-zinc-300">{round[0].name}</span>
            <div className="grid lg:grid-cols-2 gap-2">
              {round.filter((m) => !m.bye).map((m) => {
                const both = m.who.every((p) => p !== null);
                return (
                  <div key={m.key} className={`rounded-2xl border p-2.5 space-y-2 min-w-0 ${m.key === playing ? 'border-current-accent' : 'border-zinc-800'}`} data-bracket-match={m.key}>
                    {[0, 1].map((i) => (
                      <div key={i} className="flex items-center gap-2 min-w-0">
                        <span className={`flex-1 min-w-0 truncate text-xs ${m.who[i] === null ? 'text-zinc-600' : m.winner === i ? 'font-black text-white' : m.winner >= 0 ? 'text-zinc-500' : 'text-zinc-200'}`}>{nameOf(m.who[i])}</span>
                        {(m.score[0] > 0 || m.score[1] > 0) && <span className="text-xs tabular-nums text-zinc-300">{m.score[i]}</span>}
                        <button onClick={() => run('result', { match: m.key, winner: m.winner === i ? 0 : i + 1 })} disabled={!both} aria-pressed={m.winner === i}
                          aria-label={m.winner === i ? t.bracketReopen : fill(t.bracketSayWon, { name: nameOf(m.who[i]) })} title={m.winner === i ? t.bracketReopen : fill(t.bracketSayWon, { name: nameOf(m.who[i]) })}
                          className={`w-9 h-9 shrink-0 rounded-lg border flex items-center justify-center disabled:opacity-30 ${m.winner === i ? 'border-transparent bg-current-accent text-white' : 'border-zinc-800 bg-zinc-900 text-zinc-500'}`} data-bracket-say={i + 1}><Trophy size={14} /></button>
                      </div>
                    ))}
                    {m.key === playing
                      ? <p className="text-[11px] text-zinc-400">{t.bracketPlaying}</p>
                      : after.some((x) => x.key === m.key) && <button onClick={() => run('play', { match: m.key })} className={small} data-bracket-play><Play size={12} /> {t.bracketPlay}</button>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className={panel} data-bracket-who>
        <span className={heading}>{t.bracketPeopleHeading}</span>
        <div className="grid sm:grid-cols-2 gap-2">
          {bracket.people.map((p, i) => {
            const src = versusPicture(p as any);
            return (
              <div key={i} className="flex items-center gap-2 min-w-0">
                <button onClick={() => setPicturing(picturing === i ? -1 : i)} aria-expanded={picturing === i} aria-label={`${t.versusPicture}: ${p.name}`} title={t.versusPicture} className="w-9 h-9 shrink-0 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-500 overflow-hidden flex items-center justify-center" data-bracket-picture-open>
                  {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <ImageIcon size={14} />}
                </button>
                <CommittedInput key={refusedNames[i] || 0} value={p.name} maxLength={NAME_LENGTH} aria-label={fill(t.bracketPersonN, { n: i + 1 })} onCommit={async (name: string) => { if (!(await run('person', { person: i, name }))) setRefusedNames((all) => ({ ...all, [i]: (all[i] || 0) + 1 })); }} className={box} data-bracket-person />
              </div>
            );
          })}
        </div>
        {picturing >= 0 && bracket.people[picturing] && (
          <div className="rounded-2xl border border-zinc-800 p-3 space-y-2" data-bracket-picture>
            <p className={hint}>{fill(t.versusPictureHint, { name: bracket.people[picturing].name })}</p>
            <PicturePick key={picturing} value={bracket.people[picturing].picture} onChange={(picture) => run('person', { person: picturing, picture })} listAssets={listAssets} uploadAsset={uploadAsset} t={t} />
          </div>
        )}
      </div>

      <div className={panel}>
        <span className={heading}>{t.versusWhere}</span>
        <Place type="bracket" box={BRACKET_SIZE} layouts={layouts} setLayouts={setLayouts} readOnly={readOnly} nowhere={t.bracketNowhere} t={t}>
          {missing.length
            ? <button onClick={toDock} className={small} data-bracket-to-dock><LayoutGrid size={13} /> {t.versusToDock}</button>
            : <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500" data-bracket-on-dock><LayoutGrid size={13} /> {t.counterOnDock}</span>}
        </Place>
      </div>

      <div className="flex flex-wrap items-center gap-2" data-bracket-end>
        {ending ? (
          <>
            <span className="text-xs text-zinc-300">{t.bracketEndSure}</span>
            <button onClick={() => { setEnding(false); setPicturing(-1); run('clear'); }} className={small} data-bracket-clear>{t.bracketEndYes}</button>
            <button onClick={() => setEnding(false)} className={small}><Undo2 size={13} /> {t.bracketEndNo}</button>
          </>
        ) : <button onClick={() => setEnding(true)} className={small} data-bracket-new>{t.bracketNew}</button>}
      </div>
    </div>
  );
};
