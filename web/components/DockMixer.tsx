/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The dock's Sound tab: a fader, a mute and a moving level for every OBS
 * source that makes sound, so a game too loud or a microphone left muted is
 * put right without leaving the chat (server/engine/mixer.js).
 *
 * The faders stand where OBS's own do. The sources in the scene on stream
 * come first; the rest wait folded under them, and any can be hidden.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, EyeOff, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { fill, refusalWords } from '../words';
import { dbText, faderAt, faderDb, meterAt, METER_HOT, METER_LOUD, SILENT_DB } from '../../shared/mixer.js';
import { Level, mixerLevels, mixerNow, mixerState, MixerState, openMixer, Sound } from '../mixer';

interface Props {
  /** Whether the server answers: asked again each time it comes back. */
  linked: boolean;
  request: (payload: Record<string, any>) => Promise<any>;
  t: any;
}

/** How often a moving fader is sent, and how long after letting go what OBS says is waited for. */
const SEND_EVERY_MS = 70;
const SETTLE_MS = 600;
/** How far a finger goes sideways before the fader follows it: less is a tap, or the list being scrolled. */
const SLACK_PX = 6;

const pc = (db: number) => `${Math.round(meterAt(db) * 100)}%`;
const METER = `linear-gradient(to right, #22c55e 0 ${pc(METER_LOUD)}, #eab308 ${pc(METER_LOUD)} ${pc(METER_HOT)}, #ef4444 ${pc(METER_HOT)})`;

/** A volume being moved here: shown at once, sent a few times a second, and OBS's own again once it has caught up. */
function useVolume(sound: Sound, send: (db: number) => void) {
  const [mine, setMine] = useState<number | null>(null);
  const s = useRef({ sentAt: 0, timer: 0, settle: 0, send, late: null as (() => void) | null }).current;
  s.send = send;
  // Gone in the middle of a drag (another tab, another scene): what the fader was last given is still sent.
  useEffect(() => () => { clearTimeout(s.timer); clearTimeout(s.settle); s.late?.(); }, [s]);
  const set = (db: number) => {
    setMine(db);
    clearTimeout(s.timer); clearTimeout(s.settle);
    const go = () => { s.sentAt = Date.now(); s.late = null; s.send(db); };
    const wait = SEND_EVERY_MS - (Date.now() - s.sentAt);
    if (wait <= 0) go(); else { s.late = go; s.timer = window.setTimeout(go, wait); }
    s.settle = window.setTimeout(() => setMine(null), SETTLE_MS);
  };
  /** Held still under the finger, it stays where the finger has it. */
  const hold = () => clearTimeout(s.settle);
  const letGo = () => { clearTimeout(s.settle); s.settle = window.setTimeout(() => setMine(null), SETTLE_MS); };
  return { db: mine ?? sound.db, set, hold, letGo };
}

const Fader = ({ sound, send, label }: { sound: Sound; send: (db: number) => void; label: string }) => {
  const { db, set, hold, letGo } = useVolume(sound, send);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; from: number; moving: boolean } | null>(null);
  const at = faderAt(db);
  /** To a place on the fader. One raised past 0 dB in OBS stands at its end, and pushed against it stays as it is. */
  const to = (place: number) => { if (!(place >= 1 && db > 0)) set(faderDb(place)); };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const box = track.current!.getBoundingClientRect();
    track.current!.setPointerCapture(e.pointerId);
    const place = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    /*
      A mouse takes the fader to where it is pressed. A finger does not: it
      lands anywhere on its way down the list, and a jump to full volume on
      stream is no small slip. It moves the fader by as much as it moves.
    */
    const jump = e.pointerType === 'mouse' && Math.abs(place - at) * box.width > 9;
    drag.current = { x: e.clientX, from: jump ? place : at, moving: e.pointerType === 'mouse' };
    if (jump) to(place);
    hold();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moving) {
      if (Math.abs(e.clientX - d.x) < SLACK_PX) return;
      Object.assign(d, { x: e.clientX, moving: true });
    }
    if (e.clientX === d.x && d.from === at) return;
    to(d.from + (e.clientX - d.x) / track.current!.clientWidth);
    hold();
  };
  const up = () => { if (drag.current) { drag.current = null; letGo(); } };
  const key = (e: React.KeyboardEvent) => {
    const by = ({ ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -6, PageUp: 6 } as Record<string, number>)[e.key];
    const next = e.key === 'Home' ? SILENT_DB : e.key === 'End' ? 0 : by ? (db <= -60 && by > 0 ? -60 : Math.min(Math.max(0, db), db + by)) : null;
    if (next === null) return;
    e.preventDefault();
    set(next < -60 ? SILENT_DB : next);
  };

  return (
    <>
      <div
        ref={track} role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at * 100)} aria-valuetext={dbText(db)}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onKeyDown={key}
        className="relative flex-1 min-w-0 h-7 cursor-pointer select-none rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-current-accent"
        style={{ touchAction: 'pan-y' }} data-mixer-fader={sound.name}
      >
        <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-zinc-800" />
        <span className="absolute left-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-current-accent" style={{ width: `${at * 100}%`, opacity: sound.muted ? 0.35 : 1 }} />
        <span className="absolute top-1/2 w-3 h-5 -translate-x-1/2 -translate-y-1/2 rounded bg-white border border-zinc-400 shadow" style={{ left: `calc(6px + ${at} * (100% - 12px))` }} />
      </div>
      <span className="w-[66px] shrink-0 text-right text-[11px] font-mono text-zinc-400 whitespace-nowrap" data-mixer-db={db}>{dbText(db)}</span>
    </>
  );
};

const Row = ({ sound, request, editing, onError, meter, t }: { sound: Sound; request: Props['request']; editing: boolean; onError: (err: any) => void; meter: (name: string, el: HTMLElement | null) => void; t: any }) => {
  const send = (payload: Record<string, any>) => { request({ name: sound.name, ...payload }).then(() => onError(null), onError); };
  const Icon = sound.kind === 'mic' ? (sound.muted ? MicOff : Mic) : sound.muted ? VolumeX : Volume2;
  const what = fill(sound.muted ? t.mixerUnmute : t.mixerMute, { name: sound.name });
  return (
    <div className={`rounded-lg border border-zinc-800 bg-zinc-900/40 px-2 py-1.5 ${sound.hidden ? 'opacity-50' : ''}`} data-mixer-row={sound.name} data-mixer-muted={sound.muted || undefined}>
      <div className="flex items-center gap-2 text-[11px] leading-tight">
        <span className="flex-1 min-w-0 truncate font-bold text-zinc-200" title={sound.name}>{sound.name}</span>
        {sound.muted && <span className="shrink-0 text-[9px] font-black uppercase tracking-widest text-red-400">{t.mixerMuted}</span>}
      </div>
      <div className="flex items-center gap-2 mt-1">
        <button
          type="button" onClick={() => send({ op: 'mute', muted: !sound.muted })} aria-pressed={sound.muted} title={what} aria-label={what}
          className={`w-9 h-8 shrink-0 rounded-md border flex items-center justify-center ${sound.muted ? 'bg-red-600 border-red-500 text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-600'}`}
          data-mixer-mute={sound.name}
        ><Icon size={15} /></button>
        <Fader sound={sound} send={(db) => send({ op: 'volume', db })} label={fill(t.mixerVolume, { name: sound.name })} />
        {editing && (
          <button
            type="button" onClick={() => send({ op: 'hide', hidden: !sound.hidden })} title={fill(sound.hidden ? t.mixerShow : t.mixerHide, { name: sound.name })} aria-label={fill(sound.hidden ? t.mixerShow : t.mixerHide, { name: sound.name })}
            className="w-9 h-8 shrink-0 rounded-md border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white flex items-center justify-center" data-mixer-hide={sound.name}
          >{sound.hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
        )}
      </div>
      {/* The level: all of it painted, and what is not reached covered. Muted, it still moves, in gray: a voice nobody hears. */}
      <div className="relative h-1.5 mt-1.5 rounded-full overflow-hidden bg-zinc-800" style={{ backgroundImage: METER, filter: sound.muted ? 'grayscale(1)' : undefined }} aria-hidden="true">
        <span ref={(el) => meter(sound.name, el)} className="absolute inset-0 bg-zinc-800 origin-right" style={{ transition: 'transform 90ms linear' }} data-mixer-level={sound.name} />
      </div>
    </div>
  );
};

export const DockMixer = ({ linked, request, t }: Props) => {
  const [state, setState] = useState<MixerState | null>(mixerNow);
  const [editing, setEditing] = useState(false);
  const [idleOpen, setIdleOpen] = useState(false);
  const [said, setSaid] = useState('');
  const [seen, setSeen] = useState(() => !document.hidden);
  const ask = useRef(request);
  ask.current = request;

  useEffect(() => mixerState(setState), []);
  // A phone put away, or a dock behind another in OBS, asks OBS for nothing.
  useEffect(() => {
    const look = () => setSeen(!document.hidden);
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  useEffect(() => (linked && seen ? openMixer((p) => ask.current(p)) : undefined), [linked, seen]);

  // The bars are moved by hand, outside React: ten times a second, for every source.
  const bars = useRef(new Map<string, HTMLElement>());
  const muted = useRef(new Set<string>());
  muted.current = new Set((state?.sources || []).filter((s) => s.muted).map((s) => s.name));
  const meter = (name: string, el: HTMLElement | null) => { if (el) bars.current.set(name, el); else bars.current.delete(name); };
  useEffect(() => mixerLevels((levels: Level[]) => {
    const now = new Map(levels.map(([name, out, raw]) => [name, muted.current.has(name) ? raw : out]));
    bars.current.forEach((el, name) => { el.style.transform = `scaleX(${1 - meterAt(now.get(name) ?? -100)})`; });
  }), []);

  const onError = (err: any) => setSaid(err ? refusalWords(t, err) || String(err?.message || err) : '');
  const note = (text: string) => <p className="text-[11px] text-zinc-500 italic p-2" data-mixer-note>{text}</p>;
  if (!state) return note(t.mixerLoading);
  if (!state.connected) return note(t.mixerOffline);
  if (!state.ready) return note(t.mixerLoading);
  if (!state.sources.length) return note(t.mixerNone);

  const shown = state.sources.filter((s) => editing || !s.hidden);
  const here = shown.filter((s) => s.active);
  const idle = shown.filter((s) => !s.active);
  const row = (s: Sound) => <Row key={s.name} sound={s} request={request} editing={editing} onError={onError} meter={meter} t={t} />;
  const grid = 'grid gap-1.5 grid-cols-[repeat(auto-fill,minmax(min(100%,230px),1fr))]';
  return (
    <div className="p-1 space-y-1.5" data-mixer>
      {said && <p className="text-[11px] text-red-400" role="alert" data-mixer-said>{said}</p>}
      {here.length > 0 && <div className={grid}>{here.map(row)}</div>}
      {!shown.length && note(t.mixerAllHidden)}
      <div className="flex items-center gap-2">
        {idle.length > 0 && (
          <button type="button" onClick={() => setIdleOpen(!idleOpen)} aria-expanded={idleOpen || editing} className="flex items-center gap-1 py-1 text-[11px] font-bold text-zinc-500 hover:text-zinc-300" data-mixer-idle>
            <ChevronDown size={12} className={idleOpen || editing ? '' : '-rotate-90'} /> {fill(t.mixerIdle, { n: idle.length })}
          </button>
        )}
        <button type="button" onClick={() => setEditing(!editing)} aria-pressed={editing} className="ml-auto flex items-center gap-1 py-1 text-[11px] font-bold text-zinc-500 hover:text-zinc-300" data-mixer-edit>
          <Eye size={12} /> {editing ? t.mixerEditDone : t.mixerEdit}
        </button>
      </div>
      {idle.length > 0 && (idleOpen || editing) && <div className={grid}>{idle.map(row)}</div>}
    </div>
  );
};
