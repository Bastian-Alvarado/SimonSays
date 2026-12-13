/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The chat dock's settings, on its own screen.
 *
 * In folding sections, ordered by how often each is reached for, each holding
 * everything about one thing (see ChatSettingParts, which a chat layer's
 * panel is built from too).
 *
 * Only what does something on the dock. Its look is always CHAT.LOG, so
 * there is no theme to pick and nothing a look leaves out, and it never hides
 * old messages, so the overlay's auto-hide has no place here. A chat layer on
 * the Overlays screen has its own panel (ChatLayerPanel).
 */
import React from 'react';
import { Copy, ExternalLink, PaintBucket, RotateCcw } from 'lucide-react';
import { Choice, Colour, Switch, labelClass, useChatSections } from './ChatSettingParts';
import { copyText } from '../utils';
import { dockDefaultLook } from '../../shared/chat-style.js';

interface Props {
  /** The dock's whole set of chat settings, as the server holds them. */
  values: Record<string, any>;
  /** Change one or more of them. */
  patch: (next: Record<string, any>) => void;
  dockUrl: string;
  t: any;
}

export const ChatDockSettings = ({ values, patch, dockUrl, t }: Props) => {
  const v = values || {};
  const set = (key: string) => (value: any) => patch({ [key]: value });
  /*
    CHAT.LOG is assembled like the Custom look, so every placement it has a
    control for is drawn — nothing is left out the way Retro leaves out the
    badges.
  */
  const s = useChatSections({
    values: v,
    patch,
    t,
    draws: { marks: true, slots: true },
    reset: { word: t.dockDefault || 'Default', hint: t.dockDefaultHint || 'Back to the CHAT.LOG look' },
    storageKey: 'chat_dock_sections',
  });

  return (
    <div className="flex flex-col" data-dock-settings>
      <p className="text-[10px] text-zinc-500 leading-relaxed pb-4">
        {t.dockIntro || 'Your own copy of chat. It wears the CHAT.LOG look and keeps its own settings, whatever the stream is showing.'}
      </p>

      {/* Setting it up in OBS: the link, and a window of its own. */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-2 mb-4" data-dock-use>
        <span className={labelClass}>{t.dockUseInObs || 'Use in OBS'}</span>
        <div className="flex bg-zinc-950 rounded-lg border border-zinc-800 overflow-hidden">
          <input readOnly type="text" value={dockUrl} className="bg-transparent text-[10px] font-mono text-zinc-400 p-2 w-full outline-none" />
          <button onClick={() => copyText(dockUrl)} title={t.copy || 'Copy'} className="px-3 hover:bg-zinc-800 text-zinc-500 hover:text-white border-l border-zinc-800 transition-colors"><Copy size={12} /></button>
          <button
            onClick={() => window.open(dockUrl, '_blank', 'width=400,height=600,menubar=no,toolbar=no,location=no,status=no')}
            title={t.popout || 'Popout'}
            className="px-3 hover:bg-zinc-800 text-zinc-500 hover:text-white border-l border-zinc-800 transition-colors"
            data-dock-popout
          >
            <ExternalLink size={12} />
          </button>
        </div>
        <p className="text-[9px] text-zinc-600 leading-relaxed">{t.dockUseInObsHint || 'Add this link in OBS as a custom browser dock, or pop it out into a window of its own.'}</p>
      </div>

      {/*
        The style every dock page wears: Regular, the SS-APP look, or Simon
        Systems Minimal (ss-minimal.css). Outside the folds, beside the link,
        since it changes the whole page rather than the messages on it; and
        "Use the default look" leaves it alone.
      */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-2 mb-4" data-dock-style-pick>
        <Choice
          label={t.dockStyle || 'Dock style'}
          value={v.dockStyle === 'minimal' ? 'minimal' : 'regular'}
          options={[
            { value: 'regular', label: t.dockStyleRegular || 'Regular' },
            { value: 'minimal', label: t.dockStyleMinimal || 'Minimal' },
          ]}
          onChange={set('dockStyle')}
        />
        <p className="text-[9px] text-zinc-600 leading-relaxed">{t.dockStyleHint || 'Minimal is the quieter Simon Systems look: one window, flat parts, everything still there. Every dock opened from this link changes with it.'}</p>
      </div>

      {s.size}
      {s.shows}
      {s.text}
      {s.box}
      {s.ranks}
      {s.events}
      {s.motion}

      {s.fold('background', <PaintBucket size={13} />, t.dockSecBackground || 'Dock background', <>
        <Switch label={t.transparentBg || 'Transparent background'} on={Boolean(v.transparentBackground)} onChange={set('transparentBackground')} />
        <Colour label={t.backgroundColor || 'Background colour'} value={v.dockBackgroundColor} fallback="#09090b"
          onChange={set('dockBackgroundColor')} disabled={Boolean(v.transparentBackground)} />
      </>)}

      <button
        onClick={() => { if (window.confirm(t.dockLookConfirm || 'Put every look setting on this dock back to its default? Which events show stays as it is.')) patch(dockDefaultLook()); }}
        className="mt-4 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-900/60 text-[10px] font-black uppercase tracking-widest text-zinc-400 hover:text-white transition-colors"
        data-dock-default-look
      >
        <RotateCcw size={12} /> {t.dockLookButton || 'Use the default look'}
      </button>
    </div>
  );
};
