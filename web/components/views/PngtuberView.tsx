/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The PNGtuber microphone (server/engine/pngtuber.js): which of OBS's inputs
 * is your voice, how loud counts as talking and as loud, and how long the
 * mouth stays open between words — with the level live, so the threshold
 * can be set against your own voice, and the avatar talking along to prove
 * it. Faces can be tried from here too.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Mic, AlertTriangle, Ear } from 'lucide-react';
import { micFromVoice } from '../../../shared/mic-tune.js';
import { refusalWords } from '../../words';
import { LivingAvatar } from '../AvatarLayer';
import { kitFor } from '../../../shared/house-avatar.js';
import { pixelHasFace, pixelHats } from '../../../shared/pixel-avatars.js';
import { AVATAR_EXPRESSIONS_LIST, AVATAR_COSTUMES_LIST, AVATAR_HATS, AVATAR_ACTIONS_LIST, AVATAR_DRESS_WORDS } from '../../../shared/avatar.js';
import { avatarFaceNames, avatarCostumeNames, avatarHatNames, avatarActionNames } from '../AvatarLayerPanel';
import { pixelActionLabel, pixelOutfitName, pixelExtraName } from '../pixelNames';
import type { PixelAvatarDef } from '../../types';

interface Props {
  /** The pixel avatars drawn in the Pixel avatars tab: what they do can be tried here too. */
  pixelAvatars?: PixelAvatarDef[];
  /** The faces the PNGtuber layers have by names of their own (pngtuberFaceNames): tried here like the built-in ones. */
  layerFaces?: string[];
  settings?: { inputName: string; threshold: number; loud: number; holdMs: number };
  talk?: { talking: boolean; loud: boolean; soft?: boolean };
  level?: { db: number } | null;
  /** The face an action or a button here asked for, shown by the preview too. */
  asked?: { name: string } | null;
  sources: { inputName: string; inputKind?: string }[];
  obsConnected: boolean;
  save: (patch: Record<string, any>) => void;
  meter: () => void;
  /** A few seconds of the microphone's levels, to place the marks from your voice. */
  listen?: (ms: number) => Promise<{ levels: number[] }>;
  face: (name: string, seconds?: number) => void;
  /** Put on what viewers can put on it, for a few minutes, and take it all off. */
  dress: (what: 'outfit' | 'hat', name: string, minutes?: number) => void;
  undress: () => void;
  /** What it is dressed in now, by viewers or here. */
  dressed?: { outfit?: string | null; hat?: string | null } | null;
  /** Have every avatar on stream do something once — drink water — and what it was last asked to do. */
  act: (name: string) => void;
  acted?: { name: string; key: string } | null;
  t: any;
}

const box = 'w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white outline-none focus:border-current-accent';
const tag = 'text-[9px] font-black uppercase tracking-widest text-zinc-500';
/** Where a level sits on the meter, which runs from -70 dB to 0. */
const at = (db: number) => `${Math.min(100, Math.max(0, ((db + 70) / 70) * 100))}%`;
// Audio capture only: dshow_input is OBS's Video Capture Device, a camera, even when it carries sound.
const isMic = (kind = '') => /input_capture|pulse_input|alsa_input|coreaudio_input|jack/i.test(kind);

type Marks = { threshold: number; loud: number };
/** The three things to do, and for how long: a quiet room, your talking, and a shout (which can be skipped). */
const STEPS = [['quiet', 3000], ['talk', 6000], ['shout', 3000]] as const;

/**
 * Both marks from your own voice: a few seconds each of quiet, talking and a
 * shout, as OBS hears them (shared/mic-tune.js). The marks it finds move on
 * the meter and the sliders straight away, so they can be watched against
 * your voice, and are kept only with "Use these".
 */
const VoiceTune = ({ listen, ready, preview, use, t }: {
  listen: (ms: number) => Promise<{ levels: number[] }>;
  ready: boolean;
  preview: (marks: Marks | null) => void;
  use: (marks: Marks) => void;
  t: any;
}) => {
  const [step, setStep] = useState<'' | 'quiet' | 'talk' | 'shout'>('');
  const [left, setLeft] = useState(0);
  const [found, setFound] = useState<(Marks & { problems: string[] }) | null>(null);
  const [error, setError] = useState('');
  const skip = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // The seconds left in this step, counted down on the button.
  useEffect(() => {
    if (!step) return undefined;
    const id = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(id);
  }, [step]);

  const run = async () => {
    setFound(null);
    setError('');
    preview(null);
    const heard: Record<string, number[]> = {};
    try {
      for (const [name, ms] of STEPS) {
        if (!alive.current) return;
        setStep(name);
        setLeft(Math.round(ms / 1000));
        const got = listen(ms).then((r) => r.levels);
        // The shout can be skipped: what was heard of it until then is not used.
        heard[name] = name === 'shout'
          ? await Promise.race([got, new Promise<number[]>((done) => { skip.current = () => done([]); })])
          : await got;
        skip.current = null;
      }
      if (!alive.current) return;
      const r = micFromVoice({ quiet: heard.quiet, talk: heard.talk, shout: heard.shout });
      if (r.threshold == null || r.loud == null) setError(t.pngtuberListenNoVoice || 'Your talking was hardly louder than the quiet. Check that the right microphone is chosen and not muted, or talk closer to it.');
      else {
        const marks = { threshold: r.threshold, loud: r.loud };
        setFound({ ...marks, problems: r.problems });
        preview(marks);
      }
    } catch (err: any) {
      if (alive.current) setError(refusalWords(t, err) || String(err?.message || err));
    } finally {
      skip.current = null;
      if (alive.current) setStep('');
    }
  };

  const words: Record<string, string> = {
    quiet: t.pngtuberListenQuiet || 'Stay quiet…',
    talk: t.pngtuberListenTalk || 'Talk the way you do on stream…',
    shout: t.pngtuberListenShout || 'Now shout, once or twice…',
  };
  const problemWords: Record<string, string> = {
    close: t.pngtuberListenClose || 'Your voice is only a little louder than the room, so noises may open the mouth too. A closer microphone, or a noise suppression filter on it in OBS, helps.',
    shout_quiet: t.pngtuberListenShoutQuiet || 'The shout was not much louder than your talking, so loud starts a little above your talking.',
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-3 space-y-2" data-mic-tune>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button" onClick={run} disabled={!ready || Boolean(step)} data-mic-tune="start"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest border bg-zinc-900 border-zinc-700 text-zinc-200 hover:text-white hover:border-zinc-500 disabled:opacity-50"
        >
          <Ear size={11} /> {step ? `${words[step]} ${left}` : (found ? (t.pngtuberListenAgain || 'Listen again') : (t.pngtuberListenStart || 'Set them from my voice'))}
        </button>
        {step === 'shout' && (
          <button type="button" onClick={() => skip.current?.()} data-mic-tune="skip" className="px-2 py-1 rounded-md border border-zinc-800 text-[9px] text-zinc-400 hover:text-white">
            {t.pngtuberListenSkip || 'Skip the shout'}
          </button>
        )}
      </div>
      {!step && !found && !error && (
        <p className="text-[10px] text-zinc-600 leading-relaxed">{t.pngtuberListenHint || 'Three steps of a few seconds: stay quiet, talk, then shout. Both marks are placed from what the microphone heard.'}</p>
      )}
      {found && (
        <div className="space-y-1.5" data-mic-tune="found">
          <p className="text-[10px] text-zinc-300 leading-relaxed">
            {String(t.pngtuberListenFound || 'Talking from {threshold} dB, loud from {loud} dB. The marks show them on the meter; talk to check.').replace('{threshold}', String(found.threshold)).replace('{loud}', String(found.loud))}
          </p>
          {found.problems.map((p) => problemWords[p] && (
            <p key={p} className="flex items-start gap-1.5 text-[10px] text-amber-300 leading-relaxed" data-mic-tune-problem={p}>
              <AlertTriangle size={11} className="shrink-0 mt-0.5" /> {problemWords[p]}
            </p>
          ))}
          <div className="flex gap-1.5">
            <button type="button" onClick={() => { use(found); setFound(null); }} data-mic-tune="use"
              className="px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-widest border bg-emerald-500/10 border-emerald-500/60 text-emerald-200 hover:bg-emerald-500/20">
              {t.pngtuberListenUse || 'Use these'}
            </button>
            <button type="button" onClick={() => { setFound(null); preview(null); }} data-mic-tune="cancel"
              className="px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-widest border bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white">
              {t.cancel || 'Cancel'}
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-[10px] text-rose-400 leading-relaxed" data-mic-tune="error">{error}</p>}
    </div>
  );
};

export const PngtuberView = ({ settings, talk, level, asked, sources, obsConnected, save, meter, listen, face, dress, undress, dressed, act, acted, pixelAvatars = [], layerFaces = [], t }: Props) => {
  const houseKit = kitFor('', pixelAvatars);
  // What the pixel avatars from the Pixel avatars tab do as well, named as they name it.
  // Each pixel avatar's own moves, under its name; one the built-in avatar has too is with the built-in ones.
  const [moveFilter, setMoveFilter] = useState('');
  const moveQuery = moveFilter.trim().toLowerCase();
  const matches = (label: string, name: string) => !moveQuery || label.toLowerCase().includes(moveQuery) || name.toLowerCase().includes(moveQuery);
  const builtInShown = (AVATAR_ACTIONS_LIST as string[]).filter((a) => matches((avatarActionNames(t) as Record<string, string>)[a] || a, a));
  // The house avatar's moves first after the built-in ones: it is the one on stream.
  const allTheirGroups = [...pixelAvatars].sort((a, b) => Number(b.id === houseKit?.id) - Number(a.id === houseKit?.id))
    .map((p) => ({ id: p.id, name: p.name, moves: p.actions.filter((a) => !(AVATAR_ACTIONS_LIST as string[]).includes(a.name)).map((a) => ({ name: a.name, label: pixelActionLabel(p, a.name, t) })) }))
    .filter((g) => g.moves.length);
  const theirGroups = allTheirGroups.map((g) => ({ ...g, moves: g.moves.filter((a) => matches(a.label, a.name)) })).filter((g) => g.moves.length);
  const actionCount = AVATAR_ACTIONS_LIST.length + allTheirGroups.reduce((n, g) => n + g.moves.length, 0);
  // Which groups are open: the built-in one and the house avatar's to start with, and whichever were opened, for as long as the screen is.
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set(['built', ...(houseKit?.id ? [houseKit.id] : [])]));
  const toggleGroup = (id: string, open: boolean) => {
    if (moveQuery) return; // A search opens them all for the moment, and changes nothing after it.
    setOpenGroups((now) => { const next = new Set(now); if (open) next.add(id); else next.delete(id); return next; });
  };
  const s = settings || { inputName: '', threshold: -38, loud: -12, holdMs: 220 };
  // Sliders move freely and save when let go.
  const [draft, setDraft] = useState(s);
  useEffect(() => { setDraft(s); }, [s.inputName, s.threshold, s.loud, s.holdMs]);

  // The level only flows while somebody is looking at it.
  useEffect(() => {
    meter();
    const id = setInterval(meter, 5000);
    return () => clearInterval(id);
  }, []);

  const inputs = [...sources].sort((a, b) => Number(isMic(b.inputKind)) - Number(isMic(a.inputKind)));
  const commit = (key: 'threshold' | 'loud' | 'holdMs') => { if (draft[key] !== s[key]) save({ [key]: draft[key] }); };
  const db = level?.db ?? -100;
  const faces = avatarFaceNames(t);
  // What it can be dressed in: the house avatar's own outfits and hats when there is one, else the built-in avatar's.
  // Each outfit is [its name, the word that asks for it, what the button says]; the one it was drawn in is asked for by its own word.
  const builtInBaseWord: string = (AVATAR_DRESS_WORDS as any).outfit['']?.[0] || '';
  const outfits: [string, string, string][] = houseKit
    ? ['', ...houseKit.outfits.map((o) => o.name)].filter((o) => o || houseKit.baseWords?.length).map((o) => [o, o || houseKit.baseWords[0], pixelOutfitName(houseKit, o, t)])
    : AVATAR_COSTUMES_LIST.filter((c: string) => c || builtInBaseWord).map((c: string) => [c, c || builtInBaseWord, avatarCostumeNames(t)[c] || c]);
  const hats: [string, string][] = houseKit
    ? (pixelHats(houseKit) as string[]).map((h) => [h, pixelExtraName(houseKit, h, t)])
    : AVATAR_HATS.map((h: string) => [h, avatarHatNames(t)[h] || h]);

  return (
    <div className="animate-fade-in space-y-6 pb-20">
      <div className="glass-panel rounded-3xl border border-zinc-800 p-6 space-y-5">
        <div className="flex items-center gap-3">
          <Mic size={16} className="text-current-accent" />
          <span className="text-[11px] font-black uppercase tracking-widest text-zinc-300 flex-1">{t.pngtuberNav || 'Avatar & mic'}</span>
          <span className={`text-[10px] font-bold ${talk?.talking ? 'text-emerald-400' : 'text-zinc-600'}`} data-mic-talking={talk?.talking ? 'true' : 'false'}>
            {talk?.loud ? (t.pngtuberLoud || 'Loud') : talk?.talking ? (talk?.soft ? (t.pngtuberSoftNow || 'Talking softly') : (t.pngtuberTalkingNow || 'Talking')) : (t.pngtuberQuiet || 'Quiet')}
          </span>
        </div>
        <p className="text-[11px] text-zinc-500 leading-relaxed">
          {t.pngtuberHint || 'Choose the microphone OBS hears, and any Pixel avatar or PNGtuber layer set to talk with "my microphone" opens its mouth when you talk — no Discord call needed.'}
        </p>
        {!obsConnected && (
          <p className="flex items-center gap-2 text-[11px] text-amber-400">
            <AlertTriangle size={13} /> {t.pngtuberNoObs || 'OBS is not connected. It hears the microphone, so open OBS on the PC (with its WebSocket server on) and this comes alive.'}
          </p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_220px] gap-6 items-start">
          <div className="space-y-5">
            <label className="space-y-1 block">
              <span className={tag}>{t.pngtuberInput || 'Microphone in OBS'}</span>
              <select value={s.inputName} onChange={(e) => save({ inputName: e.target.value })} className={box}>
                <option value="">{t.pngtuberInputNone || 'None — off'}</option>
                {s.inputName && !inputs.some((i) => i.inputName === s.inputName) && <option value={s.inputName}>{s.inputName}</option>}
                {inputs.map((i) => <option key={i.inputName} value={i.inputName}>{i.inputName}{isMic(i.inputKind) ? ' 🎙' : ''}</option>)}
              </select>
            </label>

            <div className="space-y-1.5">
              <span className={tag}>{t.pngtuberLevel || 'Level'}</span>
              <div className="relative h-5 rounded-md bg-zinc-900 border border-zinc-800 overflow-hidden" data-mic-meter>
                <div className="absolute inset-y-0 left-0 bg-zinc-600 transition-[width] duration-100" style={{ width: at(db), background: db >= draft.loud ? '#f43f5e' : db >= draft.threshold ? '#22c55e' : '#52525b' }} />
                <div className="absolute inset-y-0 w-0.5 bg-emerald-300" style={{ left: at(draft.threshold) }} title={t.pngtuberThreshold || 'Talking from'} />
                <div className="absolute inset-y-0 w-0.5 bg-rose-300" style={{ left: at(draft.loud) }} title={t.pngtuberLoudFrom || 'Loud from'} />
                {/* Halfway between them: under it the mouth opens only a little. */}
                <div className="absolute inset-y-0 w-0 border-l border-dashed border-zinc-300/70" style={{ left: at((draft.threshold + draft.loud) / 2) }} title={t.pngtuberSoftUnder || 'Soft under here'} data-mic-soft-mark />
              </div>
              <p className="text-[10px] text-zinc-600">
                {level ? `${db.toFixed(1)} dB` : (t.pngtuberNoLevel || 'No level yet — it shows once OBS is connected and a microphone is chosen.')}
              </p>
            </div>

            {([
              ['threshold', t.pngtuberThreshold || 'Talking from (dB)', -70, 0, 1],
              ['loud', t.pngtuberLoudFrom || 'Loud from (dB)', -70, 0, 1],
              ['holdMs', t.pngtuberHold || 'Mouth stays open after (ms)', 0, 1000, 10],
            ] as const).map(([key, text, min, max, step]) => (
              <label key={key} className="space-y-1 block">
                <span className={tag}>{text}: <span className="text-zinc-300">{draft[key]}</span></span>
                <input
                  type="range" min={min} max={max} step={step} value={draft[key]}
                  onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
                  onMouseUp={() => commit(key)} onTouchEnd={() => commit(key)} onKeyUp={() => commit(key)} onBlur={() => commit(key)}
                  className="w-full accent-current-accent"
                />
              </label>
            ))}
            {listen && (
              <VoiceTune
                listen={listen} ready={obsConnected && Boolean(s.inputName)} t={t}
                preview={(marks) => setDraft(marks ? { ...draft, ...marks } : s)}
                use={(marks) => { setDraft({ ...draft, ...marks }); save(marks); }}
              />
            )}
            <p className="text-[10px] text-zinc-600 leading-relaxed">
              {t.pngtuberTuneHint || 'Talk normally and put the green mark just under where your voice sits, and the red one where you shout. If the mouth flickers between words, keep it open for longer.'}
            </p>
            <p className="text-[10px] text-zinc-600 leading-relaxed">
              {t.pngtuberMouthHint || 'The pixel avatar\'s mouth follows your voice: a little open under the dotted mark, halfway between the two, open above it, and wide once you are loud.'}
            </p>
          </div>

          <div className="space-y-3">
            <div className="aspect-square rounded-2xl border border-zinc-800 bg-zinc-950/60 overflow-hidden">
              {/* The house avatar (shared/house-avatar.js), or the built-in one when there is none. */}
              <LivingAvatar speaking={Boolean(talk?.talking)} loud={Boolean(talk?.loud)} soft={Boolean(talk?.soft)} reaction={asked?.name && (houseKit ? pixelHasFace(houseKit, asked.name) : (AVATAR_EXPRESSIONS_LIST as string[]).includes(asked.name)) ? asked.name : null} action={acted} kit={houseKit} />
            </div>
            <span className={tag}>{t.pngtuberTryFace || 'Show a face on stream for 3 s'}</span>
            <div className="flex flex-wrap gap-1">
              {AVATAR_EXPRESSIONS_LIST.filter((f: string) => !['neutral', 'talking', 'blink'].includes(f)).map((f: string) => (
                <button key={f} onClick={() => face(f, 3)} className="px-2 py-1 rounded-md border border-zinc-800 text-[10px] text-zinc-400 hover:text-white hover:border-zinc-600">{faces[f]}</button>
              ))}
              {layerFaces.map((f) => (
                <button key={`layer-${f}`} onClick={() => face(f, 3)} data-layer-face={f} title={t.pngtuberLayerFace || 'A face of your PNGtuber layer'}
                  className="px-2 py-1 rounded-md border border-dashed border-zinc-800 text-[10px] text-zinc-400 hover:text-white hover:border-zinc-600">{f}</button>
              ))}
            </div>
            {/* What the "Avatar: do something" step does, to try: on every avatar on stream, once. */}
            <span className={tag}>{t.pngtuberTryAction || 'Do something on stream'}</span>
            {/* One folding group per avatar, the built-in one open: dozens of moves in one heap were hard to find. */}
            <div className="space-y-1" data-action-buttons>
              {actionCount > 12 && (
                <input
                  value={moveFilter} onChange={(e) => setMoveFilter(e.target.value)} data-action-filter
                  placeholder={t.pngtuberFindMove || 'Find a move…'} aria-label={t.pngtuberFindMove || 'Find a move…'}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-[10px] text-white outline-none focus:border-current-accent"
                />
              )}
              <details open={openGroups.has('built') || Boolean(moveQuery)} onToggle={(e) => toggleGroup('built', (e.target as HTMLDetailsElement).open)} data-action-group="built" hidden={!builtInShown.length}>
                <summary className="cursor-pointer text-[9px] text-zinc-500 py-0.5 select-none">{t.pngtuberMovesBuiltIn || 'Built-in avatar'} · {builtInShown.length}</summary>
                <div className="flex flex-wrap gap-1 pt-1">
                  {builtInShown.map((a: string) => (
                    <button key={a} onClick={() => act(a)} className="px-2 py-1 rounded-md border border-zinc-800 text-[10px] text-zinc-400 hover:text-white hover:border-zinc-600">
                      {(avatarActionNames(t) as Record<string, string>)[a] || a}
                    </button>
                  ))}
                </div>
              </details>
              {theirGroups.map((g) => (
                <details key={g.id} open={openGroups.has(g.id) || Boolean(moveQuery)} onToggle={(e) => toggleGroup(g.id, (e.target as HTMLDetailsElement).open)} data-action-group={g.id}>
                  <summary className="cursor-pointer text-[9px] text-zinc-500 py-0.5 select-none">{g.name} · {g.moves.length}</summary>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {g.moves.map((a) => (
                      <button key={`pa-${a.name}`} onClick={() => act(a.name)} data-pixel-action={a.name} className="px-2 py-1 rounded-md border border-dashed border-zinc-800 text-[10px] text-zinc-400 hover:text-white hover:border-zinc-600">
                        {a.label}
                      </button>
                    ))}
                  </div>
                </details>
              ))}
              {moveQuery && !builtInShown.length && !theirGroups.length && (
                <p className="text-[10px] text-zinc-600">{t.pngtuberNoMove || 'No move by that name.'}</p>
              )}
            </div>
            {/* What viewers can do with the "Avatar: dress up" step, to try: on every avatar on stream for a minute. */}
            <span className={tag}>{t.pngtuberTryDress || 'Dress it up on stream for 1 min'}</span>
            <div className="flex flex-wrap gap-1" data-dress-buttons>
              {outfits.map(([c, word, name]) => (
                <button
                  key={c || 'base'} onClick={() => dress('outfit', word, 1)}
                  className={`px-2 py-1 rounded-md border text-[10px] hover:text-white ${dressed?.outfit === c ? 'border-current-accent text-white' : 'border-zinc-800 text-zinc-400 hover:border-zinc-600'}`}
                >
                  {name}
                </button>
              ))}
              {[...hats, ['none', t.avatarHatNone || 'None']].map(([h, name]) => (
                <button
                  key={h} onClick={() => dress('hat', h, 1)}
                  className={`px-2 py-1 rounded-md border text-[10px] hover:text-white ${dressed?.hat === h ? 'border-current-accent text-white' : 'border-zinc-800 text-zinc-400 hover:border-zinc-600'}`}
                >
                  {h === 'none' ? `${t.avatarHat || 'Hat'}: ${name}` : name}
                </button>
              ))}
              <button onClick={undress} className="px-2 py-1 rounded-md border border-zinc-800 text-[10px] text-zinc-500 hover:text-white hover:border-zinc-600">{t.pngtuberUndress || 'Own outfit back'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
