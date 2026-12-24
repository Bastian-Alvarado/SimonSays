/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The overlay editor for a finger: the canvas on the whole screen, with
 * everything done to it within reach of a thumb.
 *
 * On a phone the page's own canvas is about a fifth of its real size, so a
 * resize handle there is four pixels wide, a drag is a scroll of the page, and
 * a layer's settings open three screens below the thing they change. Here:
 *
 *  - two fingers zoom and move the view; one finger moves it too, unless it
 *    starts on the layer that is picked, which it then drags;
 *  - a tap picks, the smallest layer under the finger first, and tapping again
 *    goes to what is underneath, so a layer over everything hides nothing;
 *  - the outlines and handles are drawn in screen pixels, not canvas pixels,
 *    so they are as big at any zoom, and stand off a layer too small to hold;
 *  - the settings, the list and the layers to add open beside the canvas, never
 *    over it.
 *
 * What a drag does to a layer is LayoutsView's (`grab`), the same as with a
 * mouse: only how it is held differs.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PencilLine,
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, CopyPlus, Eye, EyeOff, Folder, FolderOutput, FolderPlus, Layers, Lock, LockOpen, Maximize2, Minimize2, Monitor,
  Plus, Redo2, Scan, Settings2, Smartphone, Square, SquareCheck, Trash2, Undo2, X, ZoomIn,
} from 'lucide-react';
import type { CanvasLayer, CanvasLayout } from './CanvasStage';
import { displayUnits, groupBox } from '../../shared/layer-groups.js';
import { shownIn } from '../../shared/layout-formats.js';
import { canFullscreen, useFullscreen } from './ScreenControls';

/** A layer, or a group, held: moved by canvas pixels from where it was picked up, then let go or put back. */
export interface Held {
  move: (dx: number, dy: number, free?: boolean) => void;
  drop: () => void;
  cancel: () => void;
}
export type HoldMode = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type Box = { x: number; y: number; width: number; height: number };
type View = { zoom: number; x: number; y: number };
type Sheet = 'settings' | 'layers' | 'add' | null;

interface Props {
  layout: CanvasLayout;
  layouts: { id: string; name: string }[];
  onLayout: (id: string) => void;
  format: 'horizontal' | 'vertical';
  onFormat: (f: 'horizontal' | 'vertical') => void;
  /** The canvas itself, as big as the box it is put in. */
  stage: React.ReactNode;
  selectedLayer: string | null;
  selectedGroup: string | null;
  pick: (layer: string | null, group: string | null) => void;
  /** Take hold of a layer or a group. Nothing if it is locked. `reach`: how near a line it sticks, in canvas pixels. */
  grab: (what: { layer?: string; group?: string }, mode: HoldMode, reach?: number) => Held | null;
  readOnly: boolean;
  nameOf: (layer: CanvasLayer) => string;
  detailOf: (layer: CanvasLayer) => string;
  iconOf: (layer: CanvasLayer) => any;
  /** Everything about what is picked, as the page shows it. */
  settings: React.ReactNode;
  addable: { type: string; name: string; icon: any }[];
  onAdd: (type: any) => void;
  onLock: (locked: boolean) => void;
  onShow: (visible: boolean) => void;
  onLockLayer: (uid: string, locked: boolean) => void;
  onShowLayer: (uid: string, visible: boolean) => void;
  onOrder: (id: string, delta: number) => void;
  /** Ticking layers for a group, as the page's list does it: the words of its button, or nothing while none is being made. */
  grouping: { picked: string[]; toggle: (uid: string) => void; make: () => void; cancel: () => void; words: string } | null;
  onGroup: () => void;
  onLeaveGroup: (uid: string) => void;
  onDuplicate: ((uid: string) => void) | null;
  onRemove: (uid: string) => void;
  /** Whether changes wait in a draft, and the strip that puts them on stream. Null where there is none to have. */
  draft: { on: boolean; hint: string; onSwitch: () => void; bar: React.ReactNode } | null;
  /** What the last press did, said for a moment. */
  said: string;
  undo: (() => void) | null;
  redo: (() => void) | null;
  onClose: () => void;
  t: any;
}

/** How far a finger wanders before a tap is a drag, in screen pixels. */
const SLOP = 8;
/** Room around the canvas, so the handles of a layer filling it can still be reached. */
const PAD = 22;
/** What a finger needs to hit, and what is left between two handles to drag by. */
const TOUCH = 44;
const MAX_ZOOM = 10;
const HANDLES: { grip: HoldMode; fx: number; fy: number }[] = [
  { grip: 'n', fx: 0.5, fy: 0 }, { grip: 's', fx: 0.5, fy: 1 }, { grip: 'w', fx: 0, fy: 0.5 }, { grip: 'e', fx: 1, fy: 0.5 },
  { grip: 'nw', fx: 0, fy: 0 }, { grip: 'ne', fx: 1, fy: 0 }, { grip: 'sw', fx: 0, fy: 1 }, { grip: 'se', fx: 1, fy: 1 },
];

/** How many letters every layout's name starts with alike, up to a word: "Simon Systems - " tells none of them apart in a narrow list. */
const sameStart = (names: string[]) => {
  if (names.length < 2) return 0;
  let n = 0;
  while (names.every((x) => n < x.length - 1 && x[n] === names[0][n])) n += 1;
  return names[0].slice(0, n).search(/[^\s\-–—:|/·]*$/);
};

/** An arrow that moves what is picked a pixel, and keeps moving it while held, faster after a moment. One press is one save. */
const Nudge = ({ dx, dy, hold, icon: Icon, title }: { dx: number; dy: number; hold: () => Held | null; icon: any; title: string }) => {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    stop.current?.();
    const held = hold();
    if (!held) return;
    let far = 1;
    let ticks = 0;
    let timer = 0;
    const go = () => held.move(dx * far, dy * far, true);
    const tick = () => { ticks += 1; far += ticks > 15 ? 5 : 1; go(); timer = window.setTimeout(tick, 60); };
    go();
    timer = window.setTimeout(tick, 350);
    stop.current = () => { stop.current = null; window.clearTimeout(timer); held.drop(); };
  };
  const end = () => stop.current?.();
  return (
    <button
      type="button" title={title} aria-label={title}
      onPointerDown={start} onPointerUp={end} onPointerCancel={end} onPointerLeave={end} onContextMenu={(e) => e.preventDefault()}
      className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 active:text-current-accent"
      style={{ touchAction: 'none' }}
      data-phone-nudge={`${dx},${dy}`}
    >
      <Icon size={16} />
    </button>
  );
};

const Tool = ({ icon: Icon, label, onClick, on = false, disabled = false, words = false, ...rest }: any) => (
  <button
    type="button" onClick={onClick} disabled={disabled} title={label} aria-label={label}
    className={`h-10 min-w-10 shrink-0 flex items-center justify-center gap-1.5 rounded-lg border text-[11px] font-bold disabled:opacity-30 ${words ? 'px-3' : 'px-0'} ${
      on ? 'bg-current-accent border-transparent text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-300'
    }`}
    {...rest}
  >
    <Icon size={16} className="shrink-0" />{words && <span className="truncate">{label}</span>}
  </button>
);

export const PhoneLayoutEditor = ({
  layout, layouts, onLayout, format, onFormat, stage, selectedLayer, selectedGroup, pick, grab, readOnly,
  nameOf, detailOf, iconOf, settings, addable, onAdd, onLock, onShow, onLockLayer, onShowLayer, onOrder, grouping, onGroup, onLeaveGroup, onDuplicate, onRemove, draft, said, undo, redo, onClose, t,
}: Props) => {
  const [sheet, setSheet] = useState<Sheet>(null);
  // Ticking is done in the list, wherever it was started from.
  useEffect(() => { if (grouping) setSheet('layers'); }, [Boolean(grouping)]);
  const full = useFullscreen();

  // ------------------------------------------------ the room there is
  const pane = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [sideways, setSideways] = useState(false);
  const [short, setShort] = useState(false);
  const [typing, setTyping] = useState(false);
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el) return undefined;
    const measure = () => {
      setRoom({ width: el.clientWidth, height: el.clientHeight });
      // Held sideways, the bars go beside the canvas: height is what there is none of.
      // Not so for a phone upright whose keyboard has taken half of it.
      const typing = Boolean((document.activeElement as HTMLElement | null)?.closest?.('[data-phone-sheet]')) && !window.screen.orientation?.type?.startsWith('landscape');
      setSideways(window.innerWidth > window.innerHeight && window.innerHeight < 600 && !typing);
      setShort(window.innerHeight < 560);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The whole canvas in view is zoom 1, whatever the room.
  const fit = Math.max(0.01, Math.min((room.width - PAD * 2) / layout.width, (room.height - PAD * 2) / layout.height));
  /** A view kept from losing the canvas: centred while it fits, and never dragged past its own edge. */
  const settle = (v: View): View => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom));
    const along = (at: number, size: number, have: number) => (size + PAD * 2 <= have + 1 ? (have - size) / 2 : Math.min(PAD, Math.max(have - size - PAD, at)));
    return { zoom, x: along(v.x, layout.width * fit * zoom, room.width), y: along(v.y, layout.height * fit * zoom, room.height) };
  };
  const [rawView, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const view = settle(rawView);
  const k = fit * view.zoom;
  // Another layout, or its other shape: seen whole again.
  useEffect(() => { setView({ zoom: 1, x: 0, y: 0 }); }, [layout.id, format]);
  // More or less room (a sheet opening, the phone turned): what was in the middle stays there.
  const was = useRef({ room, k, view });
  useLayoutEffect(() => {
    const before = was.current;
    if (before.room.width && (before.room.width !== room.width || before.room.height !== room.height)) {
      const cx = (before.room.width / 2 - before.view.x) / before.k;
      const cy = (before.room.height / 2 - before.view.y) / before.k;
      const next = fit * before.view.zoom;
      setView({ zoom: before.view.zoom, x: room.width / 2 - cx * next, y: room.height / 2 - cy * next });
    }
    was.current = { room, k, view };
  });

  // ------------------------------------------------ what is picked
  const members = selectedGroup ? layout.layers.filter((l) => l.group === selectedGroup) : [];
  const layer = selectedLayer ? layout.layers.find((l) => l.uid === selectedLayer) || null : null;
  const group = !layer && members.length ? (layout.groups || []).find((g) => g.id === selectedGroup) || null : null;
  const box: Box | null = layer || (group ? groupBox(members) : null);
  const locked = layer ? Boolean(layer.locked) : members.some((l) => l.locked);
  const shown = layer ? layer.visible : members.some((l) => l.visible);
  const what = layer ? { layer: layer.uid } : group ? { group: group.id } : null;
  const canMove = Boolean(what && !locked && !readOnly);
  useEffect(() => { if (!what && sheet === 'settings') setSheet(null); }, [Boolean(what), sheet]);

  /** Where a canvas box is on the screen. */
  const onScreen = (b: Box) => ({ left: view.x + b.x * k, top: view.y + b.y * k, width: b.width * k, height: b.height * k });

  /**
   * What a tap could mean, best guess first: the smallest layer under the
   * finger, a grouped one's group before it, and locked layers last, since
   * they are only picked to be unlocked. A near miss counts.
   */
  const under = (cx: number, cy: number) => {
    const near = 14 / k;
    const hits = layout.layers
      .filter((l) => l.visible && shownIn(l, format)
        && cx >= l.x - near && cx <= l.x + l.width + near && cy >= l.y - near && cy <= l.y + l.height + near)
      .sort((a, b) => Number(Boolean(a.locked)) - Number(Boolean(b.locked)) || a.width * a.height - b.width * b.height);
    const list: { key: string; layer: string | null; group: string | null }[] = [];
    for (const l of hits) {
      if (l.group && !list.some((x) => x.key === `g:${l.group}`)) list.push({ key: `g:${l.group}`, layer: null, group: l.group });
      list.push({ key: `l:${l.uid}`, layer: l.uid, group: null });
    }
    return list;
  };
  const [more, setMore] = useState(false);
  const tap = (sx: number, sy: number) => {
    const list = under((sx - view.x) / k, (sy - view.y) / k);
    const now = layer ? `l:${layer.uid}` : group ? `g:${group.id}` : '';
    const next = list.length ? list[(list.findIndex((x) => x.key === now) + 1) % list.length] : null;
    setMore(list.length > 1);
    pick(next?.layer || null, next?.group || null);
  };

  // ------------------------------------------------ fingers
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const act = useRef<any>(null);
  const frame = useRef(0);
  const [holding, setHolding] = useState(false);
  const at = (e: React.PointerEvent) => {
    const r = pane.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinchOf = () => {
    const [a, b] = [...fingers.current.values()];
    return { far: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  // One change a frame, however many times a second the screen reports a finger.
  const later = (fn: () => void) => {
    cancelAnimationFrame(frame.current);
    act.current.todo = fn;
    frame.current = requestAnimationFrame(() => { const a = act.current; if (a?.todo) { a.todo(); a.todo = null; } });
  };
  const flush = () => { cancelAnimationFrame(frame.current); act.current?.todo?.(); if (act.current) act.current.todo = null; };
  useEffect(() => () => { cancelAnimationFrame(frame.current); act.current?.held?.drop(); }, []);

  const onDown = (e: React.PointerEvent) => {
    if (e.button > 0 || fingers.current.size > 1) return;
    const p = at(e);
    const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]')?.dataset.grip as HoldMode | undefined;
    try { pane.current?.setPointerCapture(e.pointerId); } catch { /* gone already */ }
    fingers.current.set(e.pointerId, p);
    if (fingers.current.size === 2) {
      // A second finger is a zoom, so whatever the first had started moving goes back.
      if (act.current) act.current.todo = null;
      act.current?.held?.cancel();
      setHolding(false);
      act.current = { kind: 'pinch', from: pinchOf(), view };
      return;
    }
    let on = false;
    if (box) {
      const s = onScreen(box);
      const ex = Math.max(0, (TOUCH - s.width) / 2);
      const ey = Math.max(0, (TOUCH - s.height) / 2);
      on = p.x >= s.left - ex && p.x <= s.left + s.width + ex && p.y >= s.top - ey && p.y <= s.top + s.height + ey;
    }
    act.current = { kind: 'press', from: p, view, grip, on: on && canMove };
  };

  const onMove = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId) || !act.current) return;
    const p = at(e);
    fingers.current.set(e.pointerId, p);
    const a = act.current;
    if (a.kind === 'press') {
      if (Math.hypot(p.x - a.from.x, p.y - a.from.y) < (a.grip ? 3 : SLOP)) return;
      const held = what && (a.grip || a.on) ? grab(what, a.grip || 'move', 7 / k) : null;
      if (held) { a.kind = 'hold'; a.held = held; a.k = k; setHolding(true); } else a.kind = 'pan';
      // From here, not from where the finger landed, or it would start with a jump.
      a.from = p;
      return;
    }
    if (a.kind === 'hold') later(() => a.held.move((p.x - a.from.x) / a.k, (p.y - a.from.y) / a.k));
    if (a.kind === 'pan') later(() => setView(settle({ zoom: a.view.zoom, x: a.view.x + p.x - a.from.x, y: a.view.y + p.y - a.from.y })));
    if (a.kind === 'pinch' && fingers.current.size === 2) {
      const now = pinchOf();
      later(() => {
        const zoom = Math.min(MAX_ZOOM, Math.max(1, a.view.zoom * (now.far / a.from.far)));
        const by = zoom / a.view.zoom;
        // The spot between the fingers stays between them.
        setView(settle({ zoom, x: now.x - (a.from.x - a.view.x) * by, y: now.y - (a.from.y - a.view.y) * by }));
      });
    }
  };

  const onUp = (e: React.PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    const a = act.current;
    if (!a) return;
    if (e.type === 'pointercancel') a.todo = null;
    flush();
    if (a.kind === 'press' && e.type === 'pointerup' && !a.grip) tap(a.from.x, a.from.y);
    // Taken by the phone itself (a call, its own edge gesture) is not letting go: it goes back.
    if (a.kind === 'hold') { if (e.type === 'pointercancel') a.held.cancel(); else a.held.drop(); setHolding(false); }
    const left = [...fingers.current.values()][0];
    act.current = a.kind === 'pinch' && left ? { kind: 'rest' } : null;
    if (!fingers.current.size) act.current = null;
  };

  const zoomTo = () => {
    if (!box) return;
    const zoom = Math.min(MAX_ZOOM, Math.max(1, Math.min(room.width * 0.6 / (box.width * fit), room.height * 0.6 / (box.height * fit))));
    const n = fit * zoom;
    setView({ zoom, x: room.width / 2 - (box.x + box.width / 2) * n, y: room.height / 2 - (box.y + box.height / 2) * n });
  };

  // The phone's back button closes what is open: the sheet, then the editor.
  const open = useRef(sheet);
  open.current = sheet;
  const closing = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = () => {
      if (open.current && !closing.current) { setSheet(null); window.history.pushState({ phoneEditor: true }, ''); } else close.current();
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const done = () => { closing.current = true; if (window.history.state?.phoneEditor) window.history.back(); else onClose(); };

  // ------------------------------------------------ drawing
  const s = box ? onScreen(box) : null;
  // A layer smaller than its own handles gets them standing off it, with room between to drag it by.
  const off = s ? { x: Math.max(0, (TOUCH + 34 - s.width) / 2), y: Math.max(0, (TOUCH + 34 - s.height) / 2) } : { x: 0, y: 0 };
  /** A handle past the edge of the screen comes back to it, while the layer itself is in view there. */
  const edge = (v: number, have: number, start: number, size: number) => (start > -PAD && start + size < have + PAD ? Math.min(have - 12, Math.max(12, v)) : v);
  const lines = holding && box ? [
    Math.abs(box.x + box.width / 2 - layout.width / 2) < 1 && { x: layout.width / 2 },
    Math.abs(box.x) < 1 && { x: 0 },
    Math.abs(box.x + box.width - layout.width) < 1 && { x: layout.width },
    Math.abs(box.y + box.height / 2 - layout.height / 2) < 1 && { y: layout.height / 2 },
    Math.abs(box.y) < 1 && { y: 0 },
    Math.abs(box.y + box.height - layout.height) < 1 && { y: layout.height },
  ].filter(Boolean) as { x?: number; y?: number }[] : [];
  const toggle = (which: Sheet) => setSheet((now) => (now === which ? null : which));
  const alike = sameStart(layouts.map((l) => l.name));
  const name = layer ? `${nameOf(layer)}${detailOf(layer) ? ` · ${detailOf(layer)}` : ''}` : group ? group.name : '';
  const nudgeWords = t.phoneEditNudge || 'Move 1 px; hold to keep moving';
  const hold = useCallback(() => (what ? grab(what, 'move') : null), [what?.layer, what?.group, grab]);

  const row = (l: CanvasLayer, inside: boolean) => {
    const ticked = grouping?.picked.includes(l.uid);
    const Icon = grouping ? (ticked ? SquareCheck : Square) : iconOf(l);
    return (
      <div key={l.uid} className={`flex items-center gap-1 rounded-lg border ${(grouping ? ticked : selectedLayer === l.uid) ? 'border-current-accent bg-current-accent/10' : 'border-zinc-800 bg-zinc-900/40'} ${inside ? 'ml-4' : ''} ${shownIn(l, format) ? '' : 'opacity-50'}`} data-phone-layer={l.uid}>
        <button type="button" onClick={() => (grouping ? grouping.toggle(l.uid) : pick(l.uid, null))} className="flex-1 min-w-0 h-11 pl-3 flex items-center gap-2 text-left">
          <Icon size={15} className={`shrink-0 ${ticked ? 'text-current-accent' : 'text-zinc-500'}`} />
          <span className="truncate text-xs font-bold text-zinc-200">{nameOf(l)} <span className="font-normal text-zinc-500">{detailOf(l)}</span></span>
        </button>
        {!readOnly && !grouping && [
          ...(inside ? [[FolderOutput, t.layoutGroupLeave || 'Take it out of the group', () => onLeaveGroup(l.uid), false]] : []),
          [ArrowUp, t.phoneEditFront || 'Bring forward', () => onOrder(l.uid, 1), false],
          [ArrowDown, t.phoneEditBack || 'Send back', () => onOrder(l.uid, -1), false],
          [l.locked ? Lock : LockOpen, l.locked ? (t.layoutUnlock || 'Unlock') : (t.layoutLock || 'Lock'), () => onLockLayer(l.uid, !l.locked), l.locked],
          [l.visible ? Eye : EyeOff, l.visible ? (t.hide || 'Hide') : (t.show || 'Show'), () => onShowLayer(l.uid, !l.visible), false],
        ].map(([I, label, go, on]: any, i) => (
          <button key={i} type="button" onClick={go} title={label} aria-label={label} className={`w-9 h-11 shrink-0 flex items-center justify-center ${on ? 'text-current-accent' : 'text-zinc-400'}`}><I size={15} /></button>
        ))}
      </div>
    );
  };

  const sheetTitle = sheet === 'settings' ? name : sheet === 'layers' ? (t.phoneEditLayers || 'Layers') : (t.layoutAdd || 'Add a layer');
  const sheetBody = sheet && (
    <div
      className={`flex flex-col min-h-0 min-w-0 bg-zinc-950 border-zinc-800 ${sideways ? 'border-l' : 'border-t'}`} style={{ gridArea: 'sheet' }} data-phone-sheet={sheet}
      onFocus={(e) => setTyping((e.target as HTMLElement).matches('textarea, input:not([type=range], [type=checkbox], [type=color])'))} onBlur={() => setTyping(false)}
    >
      <div className="shrink-0 h-11 flex items-center gap-2 pl-4 pr-1 border-b border-zinc-800">
        <span className="flex-1 min-w-0 truncate text-xs font-bold text-zinc-200">{sheetTitle}</span>
        <button type="button" onClick={() => setSheet(null)} className="w-11 h-11 flex items-center justify-center text-zinc-400" title={t.phoneEditClose || 'Close'} aria-label={t.phoneEditClose || 'Close'} data-phone-sheet-close><X size={18} /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
        {/* The page's own controls are drawn for a mouse, so they are drawn larger here. */}
        {sheet === 'settings' && <div style={{ zoom: 1.25 } as any}>{settings}</div>}
        {sheet === 'layers' && (
          <div className="space-y-1.5">
            {grouping ? (
              <div className="space-y-1.5" data-phone-grouping>
                <p className="text-xs text-zinc-400">{t.layoutGroupPickHint || 'Tick the layers to put together.'}</p>
                <div className="flex gap-1.5">
                  <Tool icon={FolderPlus} words on={grouping.picked.length > 0} disabled={!grouping.picked.length} label={grouping.words} onClick={grouping.make} data-phone-group-make />
                  <Tool icon={X} words label={t.cancel || 'Cancel'} onClick={grouping.cancel} />
                </div>
              </div>
            ) : !readOnly && layout.layers.length > 0 && <Tool icon={FolderPlus} words label={t.layoutGroupStart || 'Group'} onClick={onGroup} data-phone-group-start />}
            {displayUnits(layout.layers).map((u: any) => (u.group ? (
              <div key={u.id} className="space-y-1.5">
                <div className={`flex items-center rounded-lg border ${selectedGroup === u.group && !selectedLayer ? 'border-current-accent bg-current-accent/10' : 'border-zinc-800 bg-zinc-900/60'}`} data-phone-group-row={u.group}>
                  <button type="button" onClick={() => pick(null, u.group)} className="flex-1 min-w-0 h-11 pl-3 flex items-center gap-2 text-left" data-phone-group={u.group}>
                    <Folder size={15} className="shrink-0 text-zinc-500" />
                    <span className="truncate text-xs font-bold text-zinc-200">{(layout.groups || []).find((g) => g.id === u.group)?.name || u.group}</span>
                  </button>
                  {!readOnly && !grouping && ([[ArrowUp, t.phoneEditFront || 'Bring forward', 1], [ArrowDown, t.phoneEditBack || 'Send back', -1]] as const).map(([I, label, by]) => (
                    <button key={by} type="button" onClick={() => onOrder(u.id, by)} title={label} aria-label={label} className="w-9 h-11 shrink-0 flex items-center justify-center text-zinc-400"><I size={15} /></button>
                  ))}
                </div>
                {u.layers.map((l: CanvasLayer) => row(l, true))}
              </div>
            ) : row(u.layer, false)))}
          </div>
        )}
        {sheet === 'add' && (
          <div className="grid grid-cols-2 gap-1.5">
            {addable.map((a) => (
              <button key={a.type} type="button" onClick={() => { onAdd(a.type); setSheet(null); }} className="h-11 px-3 flex items-center gap-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-300 text-left" data-phone-add={a.type}>
                <a.icon size={15} className="shrink-0 text-zinc-500" /><span className="truncate">{a.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  // Held sideways with nothing open, the column beside the canvas is as narrow as it can be.
  const narrow = sideways && !sheet;
  const topBar = (
    <div className={`min-w-0 bg-zinc-950 border-zinc-800 ${sideways ? 'border-l' : ''}`} style={{ gridArea: 'top' }}>
    <div className={`flex items-center gap-1.5 px-2 py-1.5 border-zinc-800 border-b ${narrow ? 'flex-wrap' : ''}`} data-phone-top>
      <Tool icon={Check} label={t.phoneEditDone || 'Done'} words onClick={done} data-phone-done />
      <select value={layout.id} onChange={(e) => onLayout(e.target.value)} aria-label={t.phoneEditLayout || 'Layout'} className={`flex-1 min-w-0 h-10 bg-zinc-900 border border-zinc-800 rounded-lg px-2 text-xs text-zinc-200 outline-none ${narrow ? 'order-1 basis-3/5' : ''}`} data-phone-layout>
        {layouts.map((l) => <option key={l.id} value={l.id}>{l.name.slice(alike)}</option>)}
      </select>
      <Tool
        icon={format === 'vertical' ? Smartphone : Monitor}
        label={format === 'vertical' ? (t.layoutFormatVertical || 'Vertical') : (t.layoutFormatHorizontal || 'Horizontal')}
        onClick={() => onFormat(format === 'vertical' ? 'horizontal' : 'vertical')} data-phone-format={format}
      />
      {!readOnly && <Tool icon={Undo2} label={t.phoneEditUndo || 'Undo'} disabled={!undo} onClick={() => undo?.()} data-phone-undo />}
      {!readOnly && <Tool icon={Redo2} label={t.phoneEditRedo || 'Redo'} disabled={!redo} onClick={() => redo?.()} data-phone-redo />}
      {canFullscreen() && <Tool icon={full.on ? Minimize2 : Maximize2} label={full.on ? (t.screenFullscreenOff || 'Leave full screen') : (t.screenFullscreenOn || 'Full screen')} onClick={full.toggle} style={narrow ? { order: 2 } : undefined} />}
    </div>
    {draft?.bar}
    </div>
  );

  const tools = (
    <div
      className={`bg-zinc-950 border-t border-zinc-800 px-2 py-1.5 space-y-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] ${sideways ? 'border-l' : ''}`}
      // With the keyboard up there is hardly any room, and none of these are used while typing.
      style={{ gridArea: 'tools', display: typing && short && !sideways ? 'none' : undefined }} data-phone-tools
    >
      {what && box ? (
        <>
          <div className="flex items-center gap-2 px-1 min-w-0">
            <span className="min-w-0 max-w-[45%] truncate text-xs font-bold text-zinc-100" data-phone-picked={layer ? layer.uid : group?.id}>{name}</span>
            <span className="shrink-0 text-[10px] font-mono text-zinc-500">{Math.round(box.x)},{Math.round(box.y)} · {Math.round(box.width)}×{Math.round(box.height)}</span>
            {(locked || more) && <span className="flex-1 min-w-0 truncate text-right text-[10px] text-zinc-500">{locked ? (t.phoneEditLocked || 'Locked: it stays where it is') : (t.phoneEditUnder || 'Tap again to pick what is underneath')}</span>}
          </div>
          {/* Sideways, an open sheet needs the height more. */}
          {!readOnly && !(sideways && sheet) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {!locked && (
                <>
                  <Nudge dx={-1} dy={0} hold={hold} icon={ArrowLeft} title={nudgeWords} />
                  <Nudge dx={1} dy={0} hold={hold} icon={ArrowRight} title={nudgeWords} />
                  <Nudge dx={0} dy={-1} hold={hold} icon={ArrowUp} title={nudgeWords} />
                  <Nudge dx={0} dy={1} hold={hold} icon={ArrowDown} title={nudgeWords} />
                </>
              )}
              <Tool icon={locked ? Lock : LockOpen} on={locked} label={locked ? (t.layoutUnlock || 'Unlock') : (t.layoutLock || 'Lock')} words={locked} onClick={() => onLock(!locked)} data-phone-lock />
              <Tool icon={shown ? Eye : EyeOff} label={shown ? (t.hide || 'Hide') : (t.show || 'Show')} onClick={() => onShow(!shown)} data-phone-show />
              {layer && onDuplicate && <Tool icon={CopyPlus} label={t.duplicateLayer || 'Duplicate'} onClick={() => onDuplicate(layer.uid)} data-phone-duplicate />}
              {layer && <Tool icon={Trash2} label={t.delete || 'Delete'} onClick={() => onRemove(layer.uid)} data-phone-remove />}
            </div>
          )}
        </>
      ) : (
        <p className="px-1 text-[11px] text-zinc-500">{t.phoneEditHint || 'Tap a layer to pick it, then drag it. Two fingers zoom.'}</p>
      )}
      <div className="flex items-center gap-1.5">
        {what && <Tool icon={Settings2} words={!narrow} label={t.phoneEditSettings || 'Settings'} on={sheet === 'settings'} onClick={() => toggle('settings')} data-phone-open="settings" />}
        <Tool icon={Layers} words={!narrow || !what} label={t.phoneEditLayers || 'Layers'} on={sheet === 'layers'} onClick={() => toggle('layers')} data-phone-open="layers" />
        {!readOnly && <Tool icon={Plus} words={!what} label={t.phoneEditAdd || 'Add'} on={sheet === 'add'} onClick={() => toggle('add')} data-phone-open="add" />}
        <span className="flex-1" />
        {!what && draft && <Tool icon={PencilLine} words label={t.layoutDraft || 'Draft'} on={draft.on} title={draft.hint} aria-pressed={draft.on} onClick={draft.onSwitch} data-phone-draft={draft.on ? 'on' : 'off'} />}
        {what && <Tool icon={ZoomIn} label={t.phoneEditZoomTo || 'Zoom in on it'} onClick={zoomTo} data-phone-zoom-to />}
        <Tool icon={Scan} label={t.phoneEditFit || 'See the whole canvas'} disabled={view.zoom === 1} onClick={() => setView({ zoom: 1, x: 0, y: 0 })} data-phone-fit />
      </div>
    </div>
  );

  const canvas = (
    <div
      ref={pane}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onContextMenu={(e) => e.preventDefault()}
      className="relative min-w-0 min-h-0 overflow-hidden select-none bg-black"
      style={{ gridArea: 'canvas', touchAction: 'none' }}
      data-phone-canvas
    >
      {/* Over the canvas, not above it: one that came and went would move the layer from under a finger. */}
      {said && <p className="absolute z-10 inset-x-2 top-2 rounded-lg border border-zinc-700 bg-zinc-900/95 px-3 py-1.5 text-[11px] leading-snug text-zinc-200 pointer-events-none" role="status" data-phone-said>{said}</p>}
      <div
        className="absolute left-0 top-0 pointer-events-none"
        style={{
          width: layout.width * fit, height: layout.height * fit,
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: '0 0',
          backgroundColor: '#09090b',
          backgroundImage: 'repeating-conic-gradient(#18181b 0 25%, transparent 0 50%)', backgroundSize: '20px 20px',
          outline: '1px solid #3f3f46',
        }}
      >
        {room.width > 0 && stage}
      </div>
      {/* Drawn on the screen, not on the canvas, so no zoom makes them too small to see or to hold. */}
      <div className="absolute inset-0 pointer-events-none">
        {!holding && layout.layers.filter((l) => l.visible && l.uid !== selectedLayer && shownIn(l, format)).map((l) => (
          <div key={l.uid} className="absolute" style={{ ...onScreen(l), outline: `1px dashed rgba(255,255,255,${l.locked ? 0.15 : 0.4})` }} />
        ))}
        {lines.map((g, i) => (g.x !== undefined
          ? <div key={i} className="absolute w-px bg-amber-400" style={{ left: view.x + g.x * k, top: view.y, height: layout.height * k }} data-phone-line="x" />
          : <div key={i} className="absolute h-px bg-amber-400" style={{ top: view.y + g.y! * k, left: view.x, width: layout.width * k }} data-phone-line="y" />))}
        {s && (
          <div className="absolute" style={{ ...s, outline: `2px ${group ? 'dashed' : 'solid'} ${locked ? '#a1a1aa' : '#f43f5e'}`, background: holding ? undefined : 'rgba(244,63,94,0.08)' }} data-phone-box />
        )}
        {s && canMove && HANDLES.map(({ grip, fx, fy }) => {
          const side = fx === 0.5 || fy === 0.5;
          // The sides' handles only where they leave the corners alone.
          if (side && (fx === 0.5 ? s.width : s.height) < TOUCH * 3) return null;
          return (
            <div
              key={grip} data-grip={grip}
              className="absolute flex items-center justify-center pointer-events-auto"
              style={{
                width: TOUCH, height: TOUCH, touchAction: 'none',
                left: edge(s.left + s.width * fx + (fx * 2 - 1) * off.x, room.width, s.left, s.width) - TOUCH / 2,
                top: edge(s.top + s.height * fy + (fy * 2 - 1) * off.y, room.height, s.top, s.height) - TOUCH / 2,
              }}
            >
              <span style={{ width: side ? (fx === 0.5 ? 26 : 8) : 16, height: side ? (fx === 0.5 ? 8 : 26) : 16, borderRadius: side ? 4 : 8, background: '#f43f5e', border: '2px solid white' }} />
            </div>
          );
        })}
      </div>
    </div>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[80] grid bg-zinc-950 text-zinc-200 overscroll-none"
      // The same pieces in the same order either way up, so turning the phone keeps an open sheet as it was.
      style={sideways ? {
        gridTemplate: `"canvas top" auto "canvas sheet" minmax(0, 1fr) "canvas tools" auto / minmax(0, 1fr) ${sheet ? '46%' : '252px'}`,
      } : {
        gridTemplate: `"top" auto "canvas" minmax(0, 1fr) "sheet" ${sheet ? '46%' : '0px'} "tools" auto / minmax(0, 1fr)`,
      }}
      role="dialog" aria-modal="true" aria-label={layout.name} data-phone-editor={sideways ? 'sideways' : 'upright'}>
      {topBar}
      {canvas}
      {sheetBody}
      {tools}
    </div>,
    document.querySelector('.ss-root') || document.body,
  );
};

export default PhoneLayoutEditor;
