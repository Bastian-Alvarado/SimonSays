/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The points games on the Points screen (shared/points-games.js has the
 * rules, server/engine/points-games.js plays them): each on or off, its
 * words, how much can be put in, the odds and the waits — and what comes
 * back to chat of every 100 points, which the odds alone do not say.
 */
import React from 'react';
import { Dices, Swords, Users } from 'lucide-react';
import { fill } from '../words';
import { comesBack, heistChance } from '../../shared/points-games.js';

type Rules = Record<string, any>;
export interface Games { liveOnly: boolean; youtube: boolean; bet: Rules; duel: Rules; heist: Rules }
type Game = 'bet' | 'duel' | 'heist';

const tag = 'text-[9px] font-black uppercase tracking-widest text-zinc-500';
const ICONS = { bet: Dices, duel: Swords, heist: Users };

const Num = ({ label, value, onChange, step = 1, name }: { label: string; value: number; onChange: (n: number) => void; step?: number; name: string }) => (
  <label className="bg-zinc-950/50 border border-zinc-800 rounded-xl px-3 py-2 flex items-center gap-2">
    <span className="text-[10px] text-zinc-400 flex-1 leading-tight">{label}</span>
    <input type="number" min={0} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-20 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-[11px] text-white text-right" data-game-field={name} />
  </label>
);
const Word = ({ label, value, onChange, name }: { label: string; value: string; onChange: (w: string) => void; name: string }) => (
  <label className="space-y-1 block">
    <span className="text-[10px] text-zinc-500">{label}</span>
    <input value={value} maxLength={25} onChange={(e) => onChange(e.target.value)} className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-current-accent" data-game-field={name} />
  </label>
);

export const PointsGames = ({ games, unit, change, t }: { games: Games; unit: string; change: (next: Games) => void; t: any }) => {
  const set = (game: Game, patch: Rules) => change({ ...games, [game]: { ...games[game], ...patch } });
  const num = (game: Game, key: string, label: string, step?: number) => <Num key={key} name={`${game}.${key}`} label={label} step={step} value={games[game][key]} onChange={(n) => set(game, { [key]: n })} />;
  const word = (game: Game, key: string, label: string) => <Word key={key} name={`${game}.${key}`} label={label} value={games[game][key]} onChange={(w) => set(game, { [key]: w })} />;
  const { bet, duel, heist } = games;

  /** What comes back, and a warning once chat makes points out of nothing. */
  const back = (n: number, text: string) => (
    <p className={`text-[10px] leading-relaxed ${n > 100 ? 'text-amber-500' : 'text-zinc-500'}`} data-game-back={n}>{text}{n > 100 ? ` ${t.pointsGameOver100}` : ''}</p>
  );
  const heistBack = (people: number) => comesBack(heistChance(heist, people), heist.pays);
  const few = Math.max(1, heist.people || 1);
  // The size from which another person makes no difference.
  const many = Math.max(few, heist.perPerson > 0 ? 1 + Math.ceil(Math.max(0, heist.most - heist.chance) / heist.perPerson) : few);

  const card = (game: Game, name: string, how: string, body: React.ReactNode) => {
    const Icon = ICONS[game];
    const on = games[game].enabled;
    return (
      <div className="bg-zinc-950/50 border border-zinc-800 rounded-2xl p-4 space-y-3" data-points-game={game}>
        <div className="flex items-start gap-3">
          <Icon size={15} className={`mt-0.5 shrink-0 ${on ? 'text-current-accent' : 'text-zinc-600'}`} />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white">{name}</p>
            <p className="text-[11px] text-zinc-500 leading-relaxed">{how}</p>
          </div>
          <button type="button" role="switch" aria-checked={on} aria-label={name} onClick={() => set(game, { enabled: !on })} className="p-2 -m-2 shrink-0">
            <span className={`block relative w-9 h-5 rounded-full transition-colors ${on ? 'bg-current-accent' : 'bg-zinc-700'}`}>
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
            </span>
          </button>
        </div>
        {on && body}
      </div>
    );
  };
  const grid = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2';
  const stakes = (game: Game) => [num(game, 'min', t.pointsGameMin), num(game, 'max', t.pointsGameMax)];

  return (
    <div className="glass-panel rounded-3xl border border-zinc-800 p-6 space-y-4" data-points-games>
      <div className="flex items-center gap-3">
        <Dices size={16} className="text-current-accent" />
        <span className="text-[11px] font-black uppercase tracking-widest text-zinc-300 flex-1">{t.pointsGames}</span>
      </div>
      <p className="text-[11px] text-zinc-500 leading-relaxed">{t.pointsGamesHint}</p>

      {card('bet', t.pointsGameBet, fill(t.pointsGameBetHow, { word: bet.word, unit }), (
        <>
          <div className={grid}>{word('bet', 'word', t.pointsGameWord)}</div>
          <div className={grid}>
            {stakes('bet')}
            {num('bet', 'chance', t.pointsGameChance)}
            {num('bet', 'pays', t.pointsGamePays, 0.1)}
            {num('bet', 'waitSec', t.pointsGameWaitEach)}
          </div>
          {back(comesBack(bet.chance, bet.pays), fill(t.pointsGameBack, { n: comesBack(bet.chance, bet.pays) }))}
        </>
      ))}

      {card('duel', t.pointsGameDuel, fill(t.pointsGameDuelHow, { word: duel.word, accept: duel.accept }), (
        <>
          <div className={grid}>{word('duel', 'word', t.pointsGameWord)}{word('duel', 'accept', t.pointsGameAccept)}{word('duel', 'decline', t.pointsGameDecline)}</div>
          <div className={grid}>
            {stakes('duel')}
            {num('duel', 'answerSec', t.pointsGameAnswer)}
            {num('duel', 'waitSec', t.pointsGameWaitEach)}
          </div>
        </>
      ))}

      {card('heist', t.pointsGameHeist, fill(t.pointsGameHeistHow, { word: heist.word }), (
        <>
          <div className={grid}>{word('heist', 'word', t.pointsGameWord)}</div>
          <div className={grid}>
            {stakes('heist')}
            {num('heist', 'joinSec', t.pointsGameJoin)}
            {num('heist', 'people', t.pointsGamePeople)}
            {num('heist', 'waitSec', t.pointsGameWaitAll)}
            {num('heist', 'chance', t.pointsGameChanceOne)}
            {num('heist', 'perPerson', t.pointsGamePerPerson)}
            {num('heist', 'most', t.pointsGameMost)}
            {num('heist', 'pays', t.pointsGamePays, 0.1)}
          </div>
          {back(heistBack(few), fill(t.pointsGameBackPeople, { people: few, n: heistBack(few) }))}
          {many > few && back(heistBack(many), fill(t.pointsGameBackPeople, { people: many, n: heistBack(many) }))}
        </>
      ))}

      <div className="space-y-2">
        <span className={tag}>{t.pointsGameWhere}</span>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={games.liveOnly} onChange={(e) => change({ ...games, liveOnly: e.target.checked })} className="accent-current-accent" data-game-field="liveOnly" />
          <span className="text-[11px] text-zinc-400">{t.pointsGamesLive}</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={games.youtube} onChange={(e) => change({ ...games, youtube: e.target.checked })} className="accent-current-accent" data-game-field="youtube" />
          <span className="text-[11px] text-zinc-400">{t.pointsGamesYoutube}</span>
        </label>
      </div>
    </div>
  );
};
