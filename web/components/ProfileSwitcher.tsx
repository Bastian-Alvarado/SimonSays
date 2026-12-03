/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The profile bar that sits above a section it applies to.
 *
 * One group can cover several screens — commands, actions and dock actions are
 * one profile between them, because a dock button names an action and an action
 * names the command that triggers it. So the same bar appears on all three, and
 * switching from any of them moves all three together.
 *
 * Switching is confirmed, and confirming it saves: the server has no path
 * through a switch that loses work. Abandoning changes is what Revert is for,
 * and it has to happen before the switch rather than after — which is why the
 * unsaved marker is on screen rather than buried in a menu.
 */
import React, { useState } from 'react';
import { Button } from './Button';
import { fill } from '../words';
import { LAYOUT_TEMPLATES } from '../../shared/layout-template-list.js';
import { readShareBundle } from '../../shared/layout-share.js';
import { bringInUploads } from './layoutShareFiles';
import { uploadsSaid } from './LayoutShare';
import {
  Layers, Plus, Copy, Pencil, Trash2, Save, Undo2, Check, ChevronDown, LayoutTemplate, Upload,
} from 'lucide-react';

export interface ProfileGroupState {
  id: string;
  label: string;
  collections: string[];
  active: string;
  /** Whether the live configuration differs from this profile's saved copy. */
  dirty: boolean;
  profiles: { id: string; name: string; items: number }[];
  /** A moderator looking at another profile (hooks/useStreamSystem.ts peek): the live one's id. */
  liveId?: string;
  peeking?: boolean;
}

interface ProfileSwitcherProps {
  /** Which group this section belongs to: automation, alerts or overlays. */
  group: string;
  profiles: ProfileGroupState[];
  actions: {
    profileSwitch: (group: string, id: string) => void;
    profileSave: (group: string) => void;
    profileRevert: (group: string) => void;
    profileCreate: (group: string, name: string, from?: { template?: string; layouts?: any[]; lang: string }) => void;
    profileDuplicate: (group: string, name: string) => void;
    profileRename: (group: string, id: string, name: string) => void;
    profileDelete: (group: string, id: string) => void;
    /** This app's uploads: a layouts file's pictures and fonts are added to them. */
    listAssets: () => Promise<any[]>;
    uploadAsset: (file: File) => Promise<any>;
  };
  /**
   * A moderator's bar (2.0.0): `browse` lists the profiles to look at — the
   * stream stays on the live one — and `fixed` only says which is live.
   * Neither saves, reverts, creates or deletes: the profiles are the streamer's.
   */
  looking?: 'browse' | 'fixed';
  /** The link to the server (useStreamSystem): "saved" is only said of what the server has heard. */
  link?: { connected: boolean; loaded: boolean; layoutsUnsaved: boolean };
  t: any;
}

/** The server names the groups in English; the bar says them in the screen's language. */
const GROUP_KEYS: Record<string, string> = {
  automation: 'profileGroupAutomation',
  alerts: 'profileGroupAlerts',
  overlays: 'profileGroupOverlays',
};

export const ProfileSwitcher: React.FC<ProfileSwitcherProps> = ({ group, profiles, actions, looking, link, t }) => {
  const [open, setOpen] = useState(false);
  const state = profiles.find((g) => g.id === group);
  if (!state) return null;

  const active = state.profiles.find((p) => p.id === state.active);
  const label = t[GROUP_KEYS[group]] || state.label;
  const atCapacity = state.profiles.length >= 12;

  if (looking) {
    const live = state.profiles.find((p) => p.id === (state.liveId || state.active));
    return (
      <div className="glass-panel rounded-2xl border border-zinc-800 px-4 py-3 flex flex-wrap items-center gap-3 relative z-50" data-profile-looking={looking}>
        <div className="flex items-center gap-2 shrink-0">
          <Layers size={13} className="text-current-accent" />
          <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500">{label}</span>
        </div>
        <div className="relative">
          <button
            onClick={() => looking === 'browse' && setOpen((v) => !v)}
            disabled={looking !== 'browse'}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900/60 border border-zinc-800 hover:border-zinc-700 disabled:hover:border-zinc-800 transition-all"
          >
            <span className="text-[10px] font-black uppercase tracking-widest text-zinc-200">{active?.name}</span>
            {looking === 'browse' && <ChevronDown size={12} className="text-zinc-500" />}
          </button>
          {open && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
              <div className="absolute left-0 top-full mt-1 z-50 w-64 rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden">
                {state.profiles.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => { setOpen(false); actions.profileSwitch(group, p.id); }}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-white/5 transition-colors ${p.id === state.active ? 'text-current-accent' : 'text-zinc-300'}`}
                    data-profile-look={p.id}
                  >
                    <span className="w-3 shrink-0">{p.id === state.active && <Check size={11} />}</span>
                    <span className="flex-1 text-[10px] font-bold truncate">{p.name}</span>
                    {p.id === (state.liveId || state.active) && <span className="text-[8px] font-black uppercase tracking-widest text-emerald-400">{t.profileLive || 'Live'}</span>}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <span className="ml-auto text-[9px] font-bold text-zinc-500" data-profile-looking-note>
          {state.peeking
            ? fill(t.profileJustLooking || 'Just looking: the stream stays on “{live}”.', { live: live?.name || '' })
            : looking === 'browse'
              ? (t.profileLookHint || 'Pick another to look at it. Only the streamer changes what is live.')
              : (t.profileStreamerOnly || 'Only the streamer switches profiles.')}
        </span>
      </div>
    );
  }

  const switchTo = (id: string) => {
    setOpen(false);
    if (id === state.active) return;
    const target = state.profiles.find((p) => p.id === id);
    // Naming what is about to be saved, and what is about to replace it. The
    // switch is not reversible by switching back once the outgoing profile has
    // been overwritten with the current work.
    const names = { active: active?.name, target: target?.name, group: label.toLowerCase() };
    const message = state.dirty
      ? fill(t.profileSaveAndLoadConfirm || 'Save your changes to “{active}” and load “{target}”?\n\nEverything in {group} is replaced.', names)
      : fill(t.profileLoadConfirm || 'Load “{target}”?\n\nEverything in {group} is replaced.', names);
    if (!window.confirm(message)) return;
    actions.profileSwitch(group, id);
  };

  const create = () => {
    setOpen(false);
    const name = window.prompt(t.profileNewPrompt || 'Name for the new, empty profile');
    // In this screen's language: a new overlay profile's starter omnibar slot says where to change it.
    if (name?.trim()) actions.profileCreate(group, name.trim(), { template: '', lang: t.lang === 'es' ? 'es' : 'en' });
  };

  // A new profile from a layout template: every scene, ready, in this screen's language; nothing that is there now is touched.
  const fromTemplate = (tpl: (typeof LAYOUT_TEMPLATES)[number]) => {
    setOpen(false);
    const lang = t.lang === 'es' ? 'es' : 'en';
    const name = window.prompt(fill(t.profileTemplatePrompt || 'Name for the new profile, made from “{name}”', { name: tpl.name[lang] }), tpl.name[lang]);
    if (name?.trim()) actions.profileCreate(group, name.trim(), { template: tpl.id, lang });
  };

  // A new profile from a layouts file somebody shared (shared/layout-share.js): its layouts, with ids of their own; nothing here is touched.
  const fromFile = async (file: File | undefined) => {
    setOpen(false);
    if (!file) return;
    let bundle: { layouts: any[]; files: { name: string; data: string }[] };
    try { bundle = readShareBundle(await file.text()); } catch {
      window.alert(t.refuseLayoutShareNotAFile || 'That file is not a SimonSays layouts file.');
      return;
    }
    const suggested = file.name.replace(/(\.simonsays-layouts)?\.json$/i, '').replace(/[-_]+/g, ' ').trim();
    const name = window.prompt(fill(t.profileFilePrompt || 'Name for the new profile (layouts in that file: {n})', { n: bundle.layouts.length }), suggested);
    if (!name?.trim()) return;
    // Its pictures and fonts first, so the layouts point at what is here (shared/layout-share.js planUploads).
    const done = await bringInUploads(bundle.files, bundle.layouts, actions.listAssets, actions.uploadAsset);
    actions.profileCreate(group, name.trim(), { layouts: done.layouts, lang: t.lang === 'es' ? 'es' : 'en' });
    if (done.kept.length || done.failed.length) window.alert(uploadsSaid(t, done));
  };

  const duplicate = () => {
    setOpen(false);
    const name = window.prompt(t.profileCopyPrompt || 'Name for the copy', fill(t.profileCopyName || '{name} copy', { name: active?.name }));
    if (name?.trim()) actions.profileDuplicate(group, name.trim());
  };

  const rename = () => {
    setOpen(false);
    const name = window.prompt(t.profileRenamePrompt || 'Rename this profile', active?.name || '');
    if (name?.trim()) actions.profileRename(group, state.active, name.trim());
  };

  const remove = (id: string, name: string) => {
    setOpen(false);
    // The server refuses to delete the live one, but saying so here is kinder
    // than letting the request bounce.
    if (id === state.active) {
      window.alert(t.profileDeleteActive || 'Switch to another profile before deleting this one.');
      return;
    }
    if (!window.confirm(fill(t.profileDeleteConfirm || 'Delete “{name}”? This cannot be undone.', { name }))) return;
    actions.profileDelete(group, id);
  };

  const revert = () => {
    if (!window.confirm(fill(t.profileRevertConfirm || 'Throw away your changes and go back to the saved “{name}”?', { name: active?.name }))) return;
    actions.profileRevert(group);
  };

  return (
    /*
      `relative z-50` on the bar itself, not just on the menu.

      glass-panel carries a backdrop-filter, and that creates a stacking
      context — so the menu's own z-50 only ever ranked it against its
      siblings *inside* this bar. The view below is a later sibling with its
      own blur-made context, and with both at z-index auto the later one wins
      on document order alone. The menu was drawn behind the panel no matter
      how high its z-index went. Raising the bar is what actually moves it.
    */
    <div className="glass-panel rounded-2xl border border-zinc-800 px-4 py-3 flex flex-wrap items-center gap-3 relative z-50">
      <div className="flex items-center gap-2 shrink-0">
        <Layers size={13} className="text-current-accent" />
        <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500">{label}</span>
      </div>

      {/* which profile is live */}
      <div className="relative">
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900/60 border border-zinc-800 hover:border-zinc-700 transition-all"
        >
          <span className="text-[10px] font-black uppercase tracking-widest text-zinc-200">{active?.name}</span>
          {state.dirty && (
            // The whole reason Save and Revert are on screen.
            <span title={t.profileUnsaved || 'Unsaved changes'} className="w-1.5 h-1.5 rounded-full bg-amber-400" />
          )}
          <ChevronDown size={12} className="text-zinc-500" />
        </button>

        {open && (
          <>
            {/* click anywhere else to dismiss */}
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <div className="absolute left-0 top-full mt-1 z-50 w-64 rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden">
              {state.profiles.map((p) => (
                <div key={p.id} className="flex items-center group">
                  <button
                    onClick={() => switchTo(p.id)}
                    className={`flex-1 flex items-center gap-2 px-3 py-2 text-left hover:bg-white/5 transition-colors ${
                      p.id === state.active ? 'text-current-accent' : 'text-zinc-300'
                    }`}
                  >
                    <span className="w-3 shrink-0">{p.id === state.active && <Check size={11} />}</span>
                    <span className="flex-1 text-[10px] font-bold truncate">{p.name}</span>
                    <span className="text-[9px] font-mono text-zinc-600">{p.items}</span>
                  </button>
                  {p.id !== state.active && (
                    <button
                      onClick={() => remove(p.id, p.name)}
                      title={t.delete || 'Delete'}
                      className="px-2 py-2 text-zinc-700 hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              ))}

              <div className="border-t border-zinc-800">
                <button onClick={create} disabled={atCapacity} className="w-full flex items-center gap-2 px-3 py-2 text-left text-[10px] font-bold text-zinc-400 hover:bg-white/5 hover:text-white disabled:opacity-30 transition-colors">
                  <Plus size={11} /> {t.profileNew || 'New empty profile'}
                </button>
                {group === 'overlays' && LAYOUT_TEMPLATES.map((tpl) => (
                  <button key={tpl.id} onClick={() => fromTemplate(tpl)} disabled={atCapacity} title={tpl.hint[t.lang === 'es' ? 'es' : 'en']} data-profile-template={tpl.id}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left text-[10px] font-bold text-zinc-400 hover:bg-white/5 hover:text-white disabled:opacity-30 transition-colors">
                    <LayoutTemplate size={11} /> {fill(t.profileFromTemplate || 'New from a template: {name}', { name: tpl.name[t.lang === 'es' ? 'es' : 'en'] })}
                  </button>
                ))}
                {group === 'overlays' && (
                  <label title={t.profileFromFileHint || 'Layouts somebody shared as a file, as a profile of their own'} data-profile-from-file
                    className={`w-full flex items-center gap-2 px-3 py-2 text-left text-[10px] font-bold text-zinc-400 hover:bg-white/5 hover:text-white transition-colors ${atCapacity ? 'opacity-30 pointer-events-none' : 'cursor-pointer'}`}>
                    <Upload size={11} /> {t.profileFromFile || 'New from a file'}
                    <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.currentTarget.value = ''; fromFile(f); }} />
                  </label>
                )}
                <button onClick={duplicate} disabled={atCapacity} className="w-full flex items-center gap-2 px-3 py-2 text-left text-[10px] font-bold text-zinc-400 hover:bg-white/5 hover:text-white disabled:opacity-30 transition-colors">
                  <Copy size={11} /> {t.profileDuplicate || 'Duplicate this one'}
                </button>
                <button onClick={rename} className="w-full flex items-center gap-2 px-3 py-2 text-left text-[10px] font-bold text-zinc-400 hover:bg-white/5 hover:text-white transition-colors">
                  <Pencil size={11} /> {t.profileRename || 'Rename'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* save and revert, only worth offering when there is something to act on */}
      <div className="flex items-center gap-2 ml-auto">
        {link && (!link.connected || !link.loaded) ? (
          // Not something to save or revert yet: the server has not heard what was changed, so it cannot say.
          <span className="text-[9px] font-bold text-amber-400/90" data-profile-link="offline">{t.profileOffline || 'Not connected: not saved'}</span>
        ) : link?.layoutsUnsaved && group === 'overlays' ? (
          <span className="text-[9px] font-bold text-amber-400/90" data-profile-link="sending">{t.profileSending || 'Sending your changes…'}</span>
        ) : state.dirty ? (
          <>
            <span className="text-[9px] font-bold text-amber-400/90 hidden sm:inline">
              {t.profileUnsaved || 'Unsaved changes'}
            </span>
            <Button size="sm" variant="secondary" icon={<Undo2 size={12} />} onClick={revert}>
              {t.profileRevertBtn || 'Revert'}
            </Button>
            <Button size="sm" icon={<Save size={12} />} onClick={() => actions.profileSave(group)}>
              {t.profileSave || 'Save'}
            </Button>
          </>
        ) : (
          <span className="text-[9px] font-bold text-zinc-600">{t.profileSaved || 'All changes saved'}</span>
        )}
      </div>
    </div>
  );
};
