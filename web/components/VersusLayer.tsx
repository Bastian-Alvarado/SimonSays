/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The versus on stream: two sides with their pictures, their points, the
 * round, and best of how many. The server keeps the match
 * (server/engine/versus.js); this only draws it, and draws nothing while the
 * Versus screen has it off the overlays.
 *
 * Plain on purpose, like every layer here; a look dresses it. Its parts name
 * themselves (data-versus="frame", "side", "picture", "words", "name",
 * "note", "points", "dot", "middle", "round", "best", "vs"). The frame says
 * data-versus-shape="bar", "cards" or "stack" and data-versus-state="playing"
 * or "won"; a side says which it is (data-versus-side="one"), how it did
 * (data-versus-result="won" or "lost") and, for a moment, that it scored
 * (data-versus-scored="true"). Each side has its colour in --side, and one
 * that reads on it in --on-side.
 */
import React, { useEffect, useRef, useState } from 'react';
import { SIDE_COLOURS, cleanVersusLayer, pointsToWin } from '../../shared/versus.js';
import { httpBase } from '../hooks/useBackend';
import { fill } from '../words';

export interface VersusSide { name: string; note: string; picture: string; face: string; colour: string }
export interface VersusMatch { shown: boolean; sides: VersusSide[]; score: number[]; round: string; bestOf: number; winner: number; canUndo?: boolean; scored?: { side: number; times: number }; winnerUp?: { at: number } | null; settling?: boolean; from?: { id: string; key: string; who: number[]; flipped: boolean; final: boolean } | null }
export interface VersusSettings { enabled: boolean; word: string; winnerOn: boolean; winnerSeconds: number }

/** How long a side says it scored. */
const SCORED_MS = 900;

export const sideColour = (side: VersusSide | undefined, i: number) => side?.colour || SIDE_COLOURS[i];
/** Black or white, whichever reads on a colour. */
export const inkOn = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) || 0);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#0a0a0b' : '#ffffff';
};
export const versusPicture = (side?: VersusSide) => { const src = side?.picture || side?.face || ''; return src.startsWith('/') ? `${httpBase()}${src}` : src; };

const Picture = ({ side, turned, style }: { side: VersusSide; turned: boolean; style?: React.CSSProperties }) => {
  const src = versusPicture(side);
  // One that would not load is left out, not drawn as a broken picture.
  const [broken, setBroken] = useState('');
  if (!src || broken === src) return null;
  return <img src={src} alt="" onError={() => setBroken(src)} className="object-cover shrink-0" data-versus="picture" style={{ ...style, transform: turned ? 'scaleX(-1)' : undefined }} />;
};

const Points = ({ value, bestOf, dots, size, back }: { value: number; bestOf: number; dots: boolean; size: string; back: boolean }) => {
  const need = pointsToWin(bestOf);
  // A best of one has one point to win, and no end has none to count towards: a number says those better.
  if (dots && need > 1) {
    return (
      <span className={`flex shrink-0 items-center ${back ? 'flex-row-reverse' : ''}`} data-versus="points" data-versus-points="dots" style={{ gap: `calc(${size} * .16)`, fontSize: size }}>
        {Array.from({ length: need }, (_, i) => (
          <span key={i} data-versus="dot" data-versus-dot={i < value ? 'won' : 'open'} style={{ width: '.34em', height: '.34em', borderRadius: '50%', background: i < value ? 'var(--side)' : 'transparent', boxShadow: `inset 0 0 0 .05em ${i < value ? 'var(--side)' : 'rgba(255,255,255,.55)'}` }} />
        ))}
      </span>
    );
  }
  return (
    <span
      className="flex shrink-0 items-center justify-center tabular-nums leading-none" data-versus="points" data-versus-points="number"
      style={{ fontSize: size, minWidth: '1.35em', padding: '.12em .2em', background: 'var(--side)', color: 'var(--on-side)' }}
    >{value}</span>
  );
};

export const VersusLayer = ({ config, match, preview, t }: { config: Record<string, any>; match?: VersusMatch | null; preview?: boolean; t?: any }) => {
  const c = cleanVersusLayer(config);
  const [scored, setScored] = useState(-1);
  // The server says who scored and how many points there have been: a swap or an undo moves the numbers too.
  const { side: scorer, times } = match?.scored || { side: -1, times: 0 };
  const last = useRef<number | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = match ? times : null;
    if (was === null || times <= was) { setScored(-1); return undefined; }
    setScored(scorer);
    const done = setTimeout(() => setScored(-1), SCORED_MS);
    return () => clearTimeout(done);
  }, [times, Boolean(match)]);

  if (!match || (!match.shown && !preview)) return null;
  const { shape } = c;
  const won = match.winner >= 0;
  const dots = c.points === 'dots';
  const best = match.bestOf > 1 ? fill(t?.versusBestOfN || 'Best of {n}', { n: match.bestOf }) : '';
  const middle = c.showRound ? [match.round && <span key="round" className="truncate max-w-full" data-versus="round">{match.round}</span>, best && <span key="best" className="truncate max-w-full" data-versus="best" style={{ opacity: 0.75, fontSize: '.8em' }}>{best}</span>].filter(Boolean) : [];

  const side = (i: number) => {
    const s = match.sides[i];
    const colour = sideColour(s, i);
    return {
      s,
      right: i === 1,
      which: i ? 'two' : 'one',
      up: scored === i ? 'true' : undefined,
      result: won ? (match.winner === i ? 'won' : 'lost') : undefined,
      style: { '--side': colour, '--on-side': inkOn(colour), opacity: won && match.winner !== i ? 0.45 : 1, transition: 'opacity 400ms ease-out' } as React.CSSProperties,
      grow: { transform: scored === i ? 'scale(1.14)' : 'none', transition: 'transform 180ms ease-out', display: 'flex' } as React.CSSProperties,
    };
  };
  /** A long name is written smaller rather than cut off, down to where it would be hard to read. */
  const fits = (name: string) => `${Math.max(0.6, Math.min(1, 13 / Math.max(1, name.length)))}em`;
  const names = (s: VersusSide, size: string, align: 'left' | 'right' | 'center') => (
    <span className="flex flex-col min-w-0" data-versus="words" style={{ textAlign: align, fontSize: size, lineHeight: 1.15 }}>
      {s.name && <span className="truncate" data-versus="name" style={{ fontSize: fits(s.name) }}>{s.name}</span>}
      {c.showNote && s.note && <span className="truncate" data-versus="note" style={{ fontSize: '.55em', opacity: 0.75 }}>{s.note}</span>}
    </span>
  );
  const ground = 'rgba(10,10,11,.82)';
  const state = won ? 'won' : 'playing';

  if (shape === 'cards') {
    const card = (i: number) => {
      const { s, right, which, up, result, style, grow } = side(i);
      return (
        <div key={i} data-versus="side" data-versus-side={which} data-versus-scored={up} data-versus-result={result} className="relative flex-1 min-w-0 flex flex-col overflow-hidden" style={{ ...style, background: ground, borderBottom: '1.4cqh solid var(--side)' }}>
          <div className="flex-1 min-h-0">{c.showPictures && <Picture side={s} turned={right && c.mirror} style={{ width: '100%', height: '100%' }} />}</div>
          <div className="flex flex-col items-center min-w-0" style={{ padding: '2.5cqh 2cqw', gap: '1.5cqh' }}>
            {names(s, 'min(9cqh, 4.6cqw)', 'center')}
            <span style={grow}><Points value={match.score[i]} bestOf={match.bestOf} dots={dots} size="min(13cqh, 7cqw)" back={false} /></span>
          </div>
        </div>
      );
    };
    return (
      <div className="w-full h-full" style={{ containerType: 'size' }}>
        <div data-versus="frame" data-versus-shape={'cards'} data-versus-state={state} className="relative w-full h-full flex text-white font-black" style={{ gap: '1.2cqw' }}>
          {card(0)}{card(1)}
          <div className="absolute left-1/2 top-1/2 flex flex-col items-center text-center" data-versus="middle" style={{ transform: 'translate(-50%, -50%)', maxWidth: '40cqw', background: ground, padding: '2cqh 2.4cqw', fontSize: 'min(4.5cqh, 2.6cqw)', lineHeight: 1.2 }}>
            <span className="leading-none" data-versus="vs" style={{ fontSize: '2.6em', color: 'var(--overlay-accent, #ffffff)' }}>VS</span>
            {middle}
          </div>
        </div>
      </div>
    );
  }

  if (shape === 'stack') {
    const row = (i: number) => {
      const { s, right, which, up, result, style, grow } = side(i);
      return (
        <div key={i} data-versus="side" data-versus-side={which} data-versus-scored={up} data-versus-result={result} className="flex-1 min-h-0 flex items-center overflow-hidden" style={{ ...style, background: ground, borderLeft: '2.4cqw solid var(--side)', gap: '3cqw' }}>
          {c.showPictures && <Picture side={s} turned={right && c.mirror} style={{ height: '100%', aspectRatio: '1' }} />}
          <span className="flex-1 min-w-0" style={{ paddingLeft: '2cqw' }}>{names(s, 'min(22cqh, 7.5cqw)', 'left')}</span>
          <span style={{ ...grow, paddingRight: '2.5cqw' }}><Points value={match.score[i]} bestOf={match.bestOf} dots={dots} size="min(27cqh, 11cqw)" back={false} /></span>
        </div>
      );
    };
    return (
      <div className="w-full h-full" style={{ containerType: 'size' }}>
        <div data-versus="frame" data-versus-shape={'stack'} data-versus-state={state} className="w-full h-full flex flex-col text-white font-black" style={{ gap: '2cqh' }}>
          {middle.length > 0 && <div className="flex items-baseline justify-between min-w-0" data-versus="middle" style={{ background: ground, gap: '3cqw', padding: '1.5cqh 3cqw', fontSize: 'min(13cqh, 4.6cqw)', lineHeight: 1.25 }}>{middle}</div>}
          {row(0)}{row(1)}
        </div>
      </div>
    );
  }

  const half = (i: number) => {
    const { s, right, which, up, result, style, grow } = side(i);
    return (
      <div key={i} data-versus="side" data-versus-side={which} data-versus-scored={up} data-versus-result={result} className={`flex-1 min-w-0 flex items-center overflow-hidden ${right ? 'flex-row-reverse' : ''}`} style={{ ...style, background: ground, [right ? 'borderRight' : 'borderLeft']: '.7cqw solid var(--side)', gap: '1.4cqw' }}>
        {c.showPictures && <Picture side={s} turned={right && c.mirror} style={{ height: '100%', aspectRatio: '1' }} />}
        <span className="flex-1 min-w-0" style={{ [right ? 'paddingRight' : 'paddingLeft']: '1cqw' }}>{names(s, 'min(36cqh, 3cqw)', right ? 'right' : 'left')}</span>
        <span style={{ ...grow, [right ? 'paddingLeft' : 'paddingRight']: '1.2cqw' }}><Points value={match.score[i]} bestOf={match.bestOf} dots={dots} size="min(62cqh, 5.4cqw)" back={right} /></span>
      </div>
    );
  };
  return (
    <div className="w-full h-full" style={{ containerType: 'size' }}>
      <div data-versus="frame" data-versus-shape={'bar'} data-versus-state={state} className="w-full h-full flex items-stretch text-white font-black" style={{ gap: '.4cqw' }}>
        {half(0)}
        <div className="flex flex-col items-center justify-center text-center shrink-0" data-versus="middle" style={{ background: ground, minWidth: '8cqw', maxWidth: '22cqw', padding: '0 1.4cqw', fontSize: 'min(24cqh, 1.9cqw)', lineHeight: 1.25 }}>
          {middle.length ? middle : <span className="leading-none" data-versus="vs" style={{ fontSize: '1.8em', color: 'var(--overlay-accent, #ffffff)' }}>VS</span>}
        </div>
        {half(1)}
      </div>
    </div>
  );
};

/** A match for the Library, which has none of its own. */
const NOBODY = { note: '', picture: '', face: '', colour: '' };
export const SAMPLE_VERSUS: VersusMatch = {
  shown: true, score: [2, 1], round: 'Final', bestOf: 5, winner: -1,
  sides: [{ ...NOBODY, name: 'Luna' }, { ...NOBODY, name: 'Mateo' }],
};

// ------------------------------------------------------------ its settings

const field = 'w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-1.5 py-1 text-[10px] text-zinc-300 outline-none focus:border-current-accent';
const label = 'text-[8px] font-black uppercase tracking-widest text-zinc-600';

/** The room each shape wants, for one put on from the Versus screen and for the button that fits the box to it. */
export const VERSUS_SIZES: Record<string, { x: number; y: number; width: number; height: number }> = {
  bar: { x: 360, y: 24, width: 1200, height: 120 },
  cards: { x: 360, y: 180, width: 1200, height: 720 },
  stack: { x: 60, y: 60, width: 460, height: 190 },
};

export const VersusLayerPanel = ({ config, patch, size, resize, t }: { config: Record<string, any>; patch: (next: Record<string, any>) => void; size: { width: number; height: number }; resize: (next: { width: number; height: number }) => void; t: any }) => {
  const c = cleanVersusLayer(config);
  const wants = VERSUS_SIZES[c.shape];
  // Wide for a line, tall for cards: a box made for one squeezes another.
  const misfit = Math.abs(Math.log((size.width / size.height) / (wants.width / wants.height))) > 0.7;
  const tick = (key: 'showPictures' | 'showNote' | 'showRound' | 'mirror', text: string) => (
    <label className="flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked={c[key]} onChange={(e) => patch({ [key]: e.target.checked })} className="accent-current-accent" data-versus-option={key} />
      <span className="text-[9px] text-zinc-400">{text}</span>
    </label>
  );
  return (
    <div className="space-y-2.5 pt-2 border-t border-zinc-800/60" onClick={(e) => e.stopPropagation()} data-versus-panel>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={label}>{t.counterLayerShape}</span>
          <select value={c.shape} onChange={(e) => patch({ shape: e.target.value })} className={field} data-versus-shape-pick>
            <option value="bar">{t.versusShapeBar}</option>
            <option value="cards">{t.versusShapeCards}</option>
            <option value="stack">{t.versusShapeStack}</option>
          </select>
        </label>
        <label className="block">
          <span className={label}>{t.versusPoints}</span>
          <select value={c.points} onChange={(e) => patch({ points: e.target.value })} className={field} data-versus-points-pick>
            <option value="number">{t.versusPointsNumber}</option>
            <option value="dots">{t.versusPointsDots}</option>
          </select>
        </label>
      </div>
      {misfit && <button type="button" onClick={() => resize({ width: wants.width, height: wants.height })} className="text-[9px] text-current-accent underline text-left" data-versus-fit>{t.versusFit}</button>}
      <div className="grid grid-cols-2 gap-2">
        {tick('showPictures', t.versusShowPictures)}
        {tick('showNote', t.versusShowNote)}
        {tick('showRound', t.versusShowRound)}
        {tick('mirror', t.versusMirror)}
      </div>
      <p className="text-[9px] text-zinc-500 leading-relaxed">{t.versusLayerHint}</p>
    </div>
  );
};
