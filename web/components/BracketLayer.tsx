/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The tournament on stream: every match, who went through, and who won it
 * all, from left to right. The server keeps it (server/engine/bracket.js) and
 * the matches are played on the versus; by itself it steps aside while one is
 * (bracketVisible in shared/bracket.js).
 *
 * Plain on purpose, like every layer here; a look dresses it. Its parts name
 * themselves (data-bracket="frame", "title", "round", "match", "side",
 * "picture", "name", "score", "line", "champion", "trophy", "champion-name").
 * A match says data-bracket-state="waiting", "ready", "next", "playing" or
 * "won", a side data-bracket-result="won" or "lost", and the frame
 * data-bracket-ground="dark" or "clear".
 */
import { Trophy } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { bracketVisible, championOf, cleanBracketLayer, nextMatch, ofBracket, roundsOf } from '../../shared/bracket.js';
import { versusPicture, type VersusMatch } from './VersusLayer';

export interface BracketPerson { name: string; picture: string; face: string }
export interface Bracket {
  id: string; name: string; shown: boolean; aside: boolean; people: BracketPerson[]; bestOf: number; finalBestOf: number;
  roundNames: string[]; results: Record<string, { who: number[]; score: number[]; winner: number }>;
}
export interface BracketMatch { key: string; round: number; index: number; who: (number | null)[]; bye: boolean; score: number[]; winner: number; bestOf: number; name: string; final: boolean }

export const SAMPLE_BRACKET: Bracket = {
  id: 'sample', name: 'Copa Simon', shown: true, aside: false, bestOf: 3, finalBestOf: 5, roundNames: ['', 'Semifinal', 'Final'],
  people: ['Luna', 'Mateo', 'Sofi', 'Bruno'].map((name) => ({ name, picture: '', face: '' })),
  results: { '0-0': { who: [0, 1], score: [2, 1], winner: 0 }, '0-1': { who: [2, 3], score: [0, 2], winner: 1 }, '1-0': { who: [0, 3], score: [3, 2], winner: 0 } },
};

const LEAVE_MS = 400;
const KEYFRAMES = '@keyframes simonsaysBracketIn { from { opacity: 0; transform: translateY(2%); } }';
/** How wide a match and the space after it are, by how many rounds there are; what is left is the winner's. */
const WIDE: Record<number, [number, number]> = { 2: [29, 7], 3: [22.5, 4.5] };

const Face = ({ person, size }: { person: BracketPerson; size: string }) => {
  const src = versusPicture(person as any);
  const [broken, setBroken] = useState('');
  if (!src || broken === src) return null;
  return <img src={src} alt="" onError={() => setBroken(src)} className="shrink-0 object-cover" data-bracket="picture" style={{ height: size, aspectRatio: '1' }} />;
};

const Tree = ({ bracket, match, config }: { bracket: Bracket; match?: VersusMatch | null; config: Record<string, any> }) => {
  const c = cleanBracketLayer(config);
  const rounds = roundsOf(bracket) as BracketMatch[][];
  const playing = ofBracket(bracket, match) && match!.winner < 0 ? match!.from!.key : '';
  const upNext = playing ? '' : nextMatch(bracket)?.key;
  const [w, gap] = WIDE[rounds.length];
  const high = rounds.length === 3 ? 19 : 26;
  const middle = (m: BracketMatch) => ((m.index + 0.5) / rounds[m.round].length) * 100;
  const left = (round: number) => round * (w + gap);
  const text = `min(${(high * 0.29).toFixed(2)}cqh, ${(w * 0.092).toFixed(2)}cqw)`;
  /** A long name is written smaller to fit in what the picture and the points leave, down to where it would be hard to read. */
  const fits = (name: string, taken: number) => `${Math.max(0.6, Math.min(1, (9.8 - taken) / 0.66 / Math.max(1, [...name].length)))}em`;
  const champion = bracket.people[championOf(bracket)];
  /** How thick the lines are: a look may say, on the frame. */
  const thick = 'var(--wire, .3cqh)';
  const line = (sides: string): React.CSSProperties => ({ borderWidth: thick, borderColor: 'rgba(255,255,255,.4)', borderStyle: sides });
  const dark = c.ground === 'dark';

  const side = (m: BracketMatch, i: number) => {
    const p = m.who[i] === null ? null : bracket.people[m.who[i]!];
    const result = m.winner < 0 ? undefined : m.winner === i ? 'won' : 'lost';
    // Said to have won with nobody counting: no nought to nought.
    const counted = m.score[0] > 0 || m.score[1] > 0 || m.key === playing;
    return (
      <div key={i} data-bracket="side" data-bracket-result={result} className="flex-1 min-h-0 flex items-center overflow-hidden" style={{ gap: '.45em', paddingRight: '.45em', opacity: result === 'lost' ? 0.45 : 1, borderTop: i ? '1px solid rgba(255,255,255,.14)' : undefined }}>
        {p && c.showPictures && <Face person={p} size="100%" />}
        <span className="flex-1 min-w-0 truncate" style={{ paddingLeft: '.5em' }}>{p && <span data-bracket="name" style={{ fontSize: fits(p.name, (c.showPictures && versusPicture(p as any) ? 2 : 0) + (c.showScores && (counted || result === 'won') ? 1.4 : 0)) }}>{p.name}</span>}</span>
        {p && c.showScores && counted && <span className="shrink-0 tabular-nums" data-bracket="score" style={{ color: result === 'won' ? 'var(--overlay-accent, #ffffff)' : undefined }}>{m.score[i]}</span>}
        {p && c.showScores && !counted && result === 'won' && <span className="shrink-0" data-bracket="score" style={{ color: 'var(--overlay-accent, #ffffff)' }}><Trophy color="currentColor" style={{ width: '.9em', height: '.9em' }} /></span>}
      </div>
    );
  };

  return (
    <div data-bracket="frame" data-bracket-ground={dark ? 'dark' : 'clear'} className="w-full h-full flex flex-col text-white font-black overflow-hidden"
      style={{ background: dark ? 'rgba(10,10,11,.82)' : 'transparent', textShadow: dark ? undefined : '0 .05em .2em rgba(0,0,0,.85)', padding: '3cqh 2.5cqw', gap: '1.5cqh', animation: 'simonsaysBracketIn .45s ease-out both' }}>
      {c.showTitle && bracket.name && <div className="truncate shrink-0 text-center" data-bracket="title" style={{ fontSize: 'min(7cqh, 4.4cqw)', lineHeight: 1.2 }}>{bracket.name}</div>}
      {c.showRounds && (
        <div className="relative shrink-0" style={{ height: 'min(4.6cqh, 2.6cqw)', fontSize: 'min(3.4cqh, 1.9cqw)', lineHeight: 1.25 }}>
          {rounds.map((r, i) => <span key={i} className="absolute truncate text-center" data-bracket="round" style={{ left: `${left(i)}%`, width: `${w}%`, opacity: 0.8 }}>{r[0].name}</span>)}
        </div>
      )}
      <div className="flex-1 min-h-0 relative" style={{ containerType: 'size' }}>
        {rounds.flat().filter((m) => !m.bye).map((m) => {
          const state = m.winner >= 0 ? 'won' : m.key === playing ? 'playing' : m.key === upNext ? 'next' : m.who.includes(null) ? 'waiting' : 'ready';
          const to = m.final ? null : rounds[m.round + 1][m.index >> 1];
          const [from, until] = [middle(m), to ? middle(to) : 0];
          const down = until > from;
          return (
            <React.Fragment key={m.key}>
              <div data-bracket="match" data-bracket-state={state} className="absolute flex flex-col overflow-hidden" style={{
                left: `${left(m.round)}%`, width: `${w}%`, top: `${from - high / 2}%`, height: `${high}%`, fontSize: text, lineHeight: 1.15,
                background: 'rgba(28,28,32,.92)', boxShadow: `inset 0 0 0 ${state === 'playing' || state === 'next' ? '.5cqh var(--overlay-accent, #ffffff)' : '1px rgba(255,255,255,.18)'}`,
              }}>{side(m, 0)}{side(m, 1)}</div>
              {/* Out of this one, and up or down to the middle of the next. */}
              {to && <div data-bracket="line" className="absolute" style={{ left: `${left(m.round) + w}%`, width: `${gap / 2}%`, top: `calc(${Math.min(from, until)}% - ${thick} / 2)`, height: `calc(${Math.abs(until - from)}% + ${thick})`, ...line(down ? 'solid solid none none' : 'none solid solid none') }} />}
              {m.round > 0 && rounds[m.round - 1].some((x) => !x.bye && x.index >> 1 === m.index) && <div data-bracket="line" className="absolute" style={{ left: `calc(${left(m.round) - gap / 2}% - ${thick})`, width: `calc(${gap / 2}% + ${thick})`, top: `calc(${from}% - ${thick} / 2)`, ...line('solid none none none') }} />}
              {m.final && <div data-bracket="line" className="absolute" style={{ left: `${left(m.round) + w}%`, width: `${gap}%`, top: `calc(${from}% - ${thick} / 2)`, ...line('solid none none none') }} />}
            </React.Fragment>
          );
        })}
        <div data-bracket="champion" data-bracket-state={champion ? 'won' : 'waiting'} className="absolute flex flex-col items-center justify-center text-center" style={{ left: `${left(rounds.length)}%`, right: 0, top: 0, bottom: 0, gap: '2cqh', color: 'var(--overlay-accent, #ffffff)' }}>
          <span className="flex" data-bracket="trophy" style={{ opacity: champion ? 1 : 0.35 }}><Trophy color="currentColor" strokeWidth={1.7} style={{ width: 'min(20cqh, 11cqw)', height: 'min(20cqh, 11cqw)' }} /></span>
          {champion && c.showPictures && <Face person={champion} size="min(26cqh, 14cqw)" />}
          {champion && <span className="max-w-full" data-bracket="champion-name" style={{ fontSize: `min(8cqh, ${((100 - left(rounds.length)) / Math.max(5, ...champion.name.split(' ').map((w) => [...w].length)) / 0.74).toFixed(2)}cqw)`, lineHeight: 1.1, overflowWrap: 'anywhere' }}>{champion.name}</span>}
        </div>
      </div>
    </div>
  );
};

export const BracketLayer = ({ config, bracket, match, preview }: { config: Record<string, any>; bracket?: Bracket | null; match?: VersusMatch | null; preview?: boolean; t?: any }) => {
  const on = Boolean(bracket) && (preview || bracketVisible(bracket, match));
  const [last, setLast] = useState<Bracket | null>(null);
  useEffect(() => {
    if (on) { setLast(bracket!); return undefined; }
    // Kept for as long as it takes to fade.
    const done = setTimeout(() => setLast(null), LEAVE_MS);
    return () => clearTimeout(done);
  }, [on, bracket]);
  const drawn = on ? bracket : last;
  if (!drawn) return null;
  return (
    <div className="w-full h-full" style={{ containerType: 'size', opacity: on ? 1 : 0, transition: `opacity ${LEAVE_MS}ms ease-in` }}>
      <style>{KEYFRAMES}</style>
      <Tree key={drawn.id} bracket={drawn} match={match} config={config} />
    </div>
  );
};

// ------------------------------------------------------------ its settings

const field = 'w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-1.5 py-1 text-[10px] text-zinc-300 outline-none focus:border-current-accent';
const label = 'text-[8px] font-black uppercase tracking-widest text-zinc-600';

export const BRACKET_SIZE = { x: 160, y: 90, width: 1600, height: 900 };

export const BracketLayerPanel = ({ config, patch, t }: { config: Record<string, any>; patch: (next: Record<string, any>) => void; t: any }) => {
  const c = cleanBracketLayer(config);
  const tick = (key: 'showTitle' | 'showRounds' | 'showPictures' | 'showScores', text: string) => (
    <label className="flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked={c[key]} onChange={(e) => patch({ [key]: e.target.checked })} className="accent-current-accent" data-bracket-option={key} />
      <span className="text-[9px] text-zinc-400">{text}</span>
    </label>
  );
  return (
    <div className="space-y-2.5 pt-2 border-t border-zinc-800/60" onClick={(e) => e.stopPropagation()} data-bracket-panel>
      <label className="block">
        <span className={label}>{t.winnerGround}</span>
        <select value={c.ground} onChange={(e) => patch({ ground: e.target.value })} className={field} data-bracket-ground-pick>
          <option value="dark">{t.winnerGroundDark}</option>
          <option value="clear">{t.winnerGroundClear}</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        {tick('showTitle', t.bracketName)}
        {tick('showRounds', t.bracketRounds)}
        {tick('showPictures', t.versusShowPictures)}
        {tick('showScores', t.versusPoints)}
      </div>
      <p className="text-[9px] text-zinc-500 leading-relaxed">{t.bracketLayerHint}</p>
    </div>
  );
};
