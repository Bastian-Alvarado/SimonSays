/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The winner screen: who has just won the versus, large, for as long as the
 * Versus screen says. The server puts it up and takes it down
 * (server/engine/versus.js); this only draws it, and fades it out.
 *
 * Plain on purpose, like every layer here; a look dresses it. Its parts name
 * themselves (data-winner="frame", "rays", "picture", "trophy", "words",
 * "title", "name", "note", "score", "round", "confetti", "piece"). The frame
 * says data-winner-shape="full" or "banner", data-winner-ground="dark" or
 * "clear", and whose it is (data-winner-side="one"). The winner's colour is in
 * --side, and one that reads on it in --on-side.
 */
import { Trophy } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { cleanWinnerLayer, winnerOf } from '../../shared/versus.js';
import { fill } from '../words';
import { CommittedInput } from './CommittedInput';
import { SAMPLE_VERSUS, inkOn, sideColour, versusPicture, type VersusMatch, type VersusSide } from './VersusLayer';

type Winner = VersusSide & { side: number; loser: string; round: string; score: string; champion: boolean };

export const SAMPLE_WINNER: VersusMatch = { ...SAMPLE_VERSUS, score: [3, 1], winner: 0, winnerUp: { at: 1 } };

/** How long it takes to go. */
const LEAVE_MS = 450;

const KEYFRAMES = `
@keyframes simonsaysWinnerIn { from { opacity: 0; } }
@keyframes simonsaysWinnerSlide { from { transform: translateX(-104%); } }
@keyframes simonsaysWinnerPop { from { opacity: 0; transform: scale(.4); } 65% { opacity: 1; transform: scale(1.08); } }
@keyframes simonsaysWinnerRise { from { opacity: 0; transform: translateY(40%); } }
@keyframes simonsaysWinnerTurn { to { transform: translate(-50%, -50%) rotate(360deg); } }
@keyframes simonsaysWinnerFall { from { transform: translate(0, -12cqh) rotate(0deg); } to { transform: translate(var(--drift), 112cqh) rotate(var(--spin)); } }`;

/** The same every time, so nothing jumps when the page draws again. */
const PIECES = Array.from({ length: 56 }, (_, i) => {
  const r = (n: number) => { const x = Math.sin((i + 1) * n) * 43758.5453; return x - Math.floor(x); };
  return { left: r(12.9898) * 100, size: 1.1 + r(78.233) * 1.3, wait: r(37.719) * 2.6, takes: 2.6 + r(93.989) * 2, drift: (r(57.31) - 0.5) * 22, spin: Math.round((r(24.13) - 0.5) * 1440), kind: i % 4 };
});
const PAPER = ['var(--side)', '#ffffff', '#ffd21f', 'var(--overlay-accent, var(--side))'];

const Confetti = () => (
  <div className="absolute inset-0 overflow-hidden pointer-events-none" data-winner="confetti" aria-hidden>
    {PIECES.map((p, i) => (
      <span key={i} data-winner="piece" className="absolute top-0" style={{
        left: `${p.left}%`, height: `min(${p.size}cqmax, ${p.size * 5}cqh)`, aspectRatio: '.55', background: PAPER[p.kind],
        '--drift': `${p.drift}cqw`, '--spin': `${p.spin}deg`,
        // Three falls and it is over: a screen left up does not rain all night.
        animation: `simonsaysWinnerFall ${p.takes}s linear ${p.wait}s 3 both`,
      } as React.CSSProperties} />
    ))}
  </div>
);

const Face = ({ winner, size }: { winner: Winner; size: string }) => {
  const src = versusPicture(winner);
  const [broken, setBroken] = useState('');
  // One that would not load is a cup, like nobody's picture at all.
  if (!src || broken === src) return <span className="shrink-0 flex items-center justify-center" data-winner="trophy" style={{ width: size, height: size, color: 'var(--side)' }}><Trophy color="var(--side)" strokeWidth={1.6} style={{ width: '86%', height: '86%' }} /></span>;
  return <img src={src} alt="" onError={() => setBroken(src)} className="shrink-0 object-cover" data-winner="picture" style={{ width: size, height: size, borderRadius: '50%', boxShadow: `0 0 0 calc(${size} * .035) var(--side)` }} />;
};

const Screen = ({ winner, config, t }: { winner: Winner; config: Record<string, any>; t?: any }) => {
  const c = cleanWinnerLayer(config);
  const colour = sideColour(winner, winner.side);
  const name = winner.name || (winner.side ? t?.versusRight : t?.versusLeft) || '';
  const title = fill(c.title.trim() || (winner.champion ? t?.winnerTitleChampion : t?.winnerTitleWords) || 'Winner!', { name, loser: winner.loser, score: winner.score, round: winner.round });
  const full = c.shape === 'full';
  const score = c.showScore ? winner.score : '';
  const round = c.showRound ? winner.round : '';
  const note = c.showNote ? winner.note : '';
  /** As large as the room and the name allow: a long one is smaller, not cut off. */
  const large = (height: number, width: number) => `min(${height}cqh, ${(width / Math.max(6, [...name].length) / 0.64).toFixed(2)}cqw)`;
  const pop = (wait: number, by = 'simonsaysWinnerRise') => ({ animation: `${by} .5s cubic-bezier(.2,.9,.3,1) ${wait}s both` });
  const words = (
    <div className={`relative flex flex-col min-w-0 ${full ? 'items-center text-center max-w-full' : 'flex-1 justify-center'}`} data-winner="words" style={{ gap: full ? '1.4cqh' : '3cqh', lineHeight: 1.1 }}>
      <span className="truncate max-w-full" data-winner="title" style={{ fontSize: full ? 'min(6.5cqh, 5cqw)' : 'min(17cqh, 3cqw)', color: 'var(--overlay-accent, #ffffff)', ...pop(0.25) }}>{title}</span>
      <span className="truncate max-w-full" data-winner="name" style={{ fontSize: full ? large(17, 92) : large(40, score ? 58 : 74), ...pop(0.35) }}>{name}</span>
      {full && note && <span className="truncate max-w-full" data-winner="note" style={{ fontSize: 'min(4.5cqh, 4cqw)', opacity: 0.8 }}>{note}</span>}
      {!full && (note || round) && (
        <span className="flex items-baseline max-w-full min-w-0" style={{ gap: '1.6cqw', fontSize: 'min(14cqh, 2.4cqw)' }}>
          {note && <span className="truncate" data-winner="note" style={{ opacity: 0.8 }}>{note}</span>}
          {round && <span className="truncate" data-winner="round" style={{ opacity: 0.8 }}>{round}</span>}
        </span>
      )}
      {full && (score || round) && (
        <span className="flex items-center justify-center max-w-full min-w-0" style={{ gap: '1.6cqw', marginTop: '1.5cqh', ...pop(0.5) }}>
          {score && <span className="shrink-0 tabular-nums leading-none" data-winner="score" style={{ fontSize: 'min(8cqh, 7cqw)', padding: '.16em .4em', background: 'var(--side)', color: 'var(--on-side)' }}>{score}</span>}
          {round && <span className="truncate" data-winner="round" style={{ fontSize: 'min(4.5cqh, 4cqw)', opacity: 0.8 }}>{round}</span>}
        </span>
      )}
    </div>
  );
  const dark = c.ground === 'dark';
  return (
    <div
      data-winner="frame" data-winner-shape={full ? 'full' : 'banner'} data-winner-ground={dark ? 'dark' : 'clear'} data-winner-side={winner.side ? 'two' : 'one'}
      className={`relative w-full h-full overflow-hidden flex items-center text-white font-black ${full ? 'flex-col justify-center' : ''}`}
      style={{
        '--side': colour, '--on-side': inkOn(colour),
        background: dark ? 'rgba(10,10,11,.86)' : 'transparent',
        gap: full ? '3.5cqh' : '2.4cqw',
        padding: full ? '4cqh 3cqw' : '0 3cqw',
        borderTop: full ? undefined : '3cqh solid var(--side)',
        borderBottom: full ? undefined : '3cqh solid var(--side)',
        // Without the dark behind them the words need an edge of their own.
        textShadow: dark ? undefined : '0 .04em .16em rgba(0,0,0,.85)',
        animation: full ? 'simonsaysWinnerIn .35s ease-out both' : 'simonsaysWinnerSlide .5s cubic-bezier(.2,.9,.3,1) both',
      } as React.CSSProperties}
    >
      {full && (
        <span className="absolute left-1/2 pointer-events-none" data-winner="rays" aria-hidden style={{
          top: '36%', width: '150cqmax', height: '150cqmax', opacity: 0.22, transform: 'translate(-50%, -50%)',
          background: 'repeating-conic-gradient(var(--side) 0 10deg, transparent 10deg 20deg)', maskImage: 'radial-gradient(#000, transparent 62%)', WebkitMaskImage: 'radial-gradient(#000, transparent 62%)',
          animation: 'simonsaysWinnerTurn 60s linear infinite',
        }} />
      )}
      {/* Behind the words, which are what it is there to say. */}
      {c.confetti && <Confetti />}
      {c.showPicture && <span className="relative shrink-0 flex" style={pop(0.1, 'simonsaysWinnerPop')}><Face winner={winner} size={full ? 'min(36cqh, 30cqw)' : 'min(74cqh, 18cqw)'} /></span>}
      {words}
      {!full && score && <span className="relative shrink-0 tabular-nums leading-none" data-winner="score" style={{ fontSize: 'min(40cqh, 7cqw)', padding: '.16em .4em', background: 'var(--side)', color: 'var(--on-side)', ...pop(0.5) }}>{score}</span>}
    </div>
  );
};

export const WinnerLayer = ({ config, match, t }: { config: Record<string, any>; match?: VersusMatch | null; t?: any }) => {
  const at = match?.winnerUp?.at || 0;
  const now = at ? (winnerOf(match) as Winner | null) : null;
  // What was on it stays while it fades: an undo has already taken the winner away.
  const last = useRef<{ at: number; winner: Winner } | null>(null);
  if (now) last.current = { at, winner: now };
  const [gone, setGone] = useState(true);
  useEffect(() => {
    if (now) { setGone(false); return undefined; }
    const done = setTimeout(() => setGone(true), LEAVE_MS);
    return () => clearTimeout(done);
  }, [Boolean(now)]);
  if (!last.current || (!now && gone)) return null;
  // The wrapper is the layer's box, so the frame's own sizes can be measured against it.
  return (
    <div className="w-full h-full" style={{ containerType: 'size', opacity: now ? 1 : 0, transition: `opacity ${LEAVE_MS}ms ease-in` }}>
      <style>{KEYFRAMES}</style>
      <Screen key={last.current.at} winner={last.current.winner} config={config} t={t} />
    </div>
  );
};

// ------------------------------------------------------------ its settings

const field = 'w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-1.5 py-1 text-[10px] text-zinc-300 outline-none focus:border-current-accent';
const label = 'text-[8px] font-black uppercase tracking-widest text-zinc-600';

/** The room each shape wants. */
export const WINNER_SIZES: Record<string, { x: number; y: number; width: number; height: number }> = {
  full: { x: 0, y: 0, width: 1920, height: 1080 },
  banner: { x: 0, y: 390, width: 1920, height: 300 },
};

export const WinnerLayerPanel = ({ config, patch, size, resize, t }: { config: Record<string, any>; patch: (next: Record<string, any>) => void; size: { width: number; height: number }; resize: (next: { width: number; height: number }) => void; t: any }) => {
  const c = cleanWinnerLayer(config);
  const banner = c.shape === 'banner';
  // A band in a box as tall as the screen covers what it was chosen not to; the whole screen in a strip has no room.
  const misfit = banner ? size.width / size.height < 2.5 : size.width / size.height > 3.5;
  const wants = banner ? { width: size.width, height: Math.max(80, Math.round(size.width * (300 / 1920))) } : { width: size.width, height: Math.round(size.width * (9 / 16)) };
  const tick = (key: 'showPicture' | 'showNote' | 'showScore' | 'showRound' | 'confetti', text: string) => (
    <label className="flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked={c[key]} onChange={(e) => patch({ [key]: e.target.checked })} className="accent-current-accent" data-winner-option={key} />
      <span className="text-[9px] text-zinc-400">{text}</span>
    </label>
  );
  return (
    <div className="space-y-2.5 pt-2 border-t border-zinc-800/60" onClick={(e) => e.stopPropagation()} data-winner-panel>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={label}>{t.counterLayerShape}</span>
          <select value={c.shape} onChange={(e) => patch({ shape: e.target.value })} className={field} data-winner-shape-pick>
            <option value="full">{t.winnerShapeFull}</option>
            <option value="banner">{t.winnerShapeBanner}</option>
          </select>
        </label>
        <label className="block">
          <span className={label}>{t.winnerGround}</span>
          <select value={c.ground} onChange={(e) => patch({ ground: e.target.value })} className={field} data-winner-ground-pick>
            <option value="dark">{t.winnerGroundDark}</option>
            <option value="clear">{t.winnerGroundClear}</option>
          </select>
        </label>
      </div>
      {misfit && <button type="button" onClick={() => resize(wants)} className="text-[9px] text-current-accent underline text-left" data-winner-fit>{t.versusFit}</button>}
      <label className="block">
        <span className={label}>{t.winnerTitle}</span>
        <CommittedInput value={c.title} maxLength={80} placeholder={t.winnerTitleWords} onCommit={(title: string) => patch({ title })} className={field} data-winner-title />
        <span className="block text-[9px] text-zinc-500 leading-relaxed">{t.winnerTitleHint}</span>
      </label>
      <div className="grid grid-cols-2 gap-2">
        {tick('showPicture', t.versusPicture)}
        {tick('showNote', t.versusShowNote)}
        {tick('showScore', t.versusPoints)}
        {tick('showRound', t.versusRoundLabel)}
        {tick('confetti', t.winnerConfetti)}
      </div>
      <p className="text-[9px] text-zinc-500 leading-relaxed">{t.winnerLayerHint}</p>
    </div>
  );
};
