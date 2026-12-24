/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The dock's choices for the device it is open on (shared/dock-device.js):
 * its tabs, how big the chat's words are, and messages that mention you.
 */
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, Eye, EyeOff, Minus, Plus, X } from 'lucide-react';
import { DEVICE_DEFAULT, TEXT_MAX, TEXT_MIN, TEXT_STEP, moveTab, orderTabs } from '../../shared/dock-device.js';
import { fill } from '../words';
import { mentionSound } from '../hooks/useMentions';
import type { DockTab } from './DockTabs';

export interface Device { order: string[]; hidden: string[]; first: string; text: number; mention: boolean; sound: boolean }

interface Props {
  device: Device;
  change: (patch: Partial<Device>) => void;
  /** Every tab there is, hidden ones too, in the app's own order. */
  tabs: DockTab[];
  /** The other names they go by, shared with the chat filter. */
  names: { extra: string; setExtra: (v: string) => void };
  onClose: () => void;
  t: any;
}

const heading = 'text-[10px] font-bold text-zinc-500';
const press = 'w-10 h-10 shrink-0 rounded-lg flex items-center justify-center bg-zinc-900 text-zinc-300 hover:text-white disabled:opacity-30';

const Switch = ({ label, on, flip, id }: { label: string; on: boolean; flip: () => void; id: string }) => (
  <button type="button" role="switch" aria-checked={on} onClick={flip} className="w-full min-h-[40px] flex items-center justify-between gap-3 text-left text-xs font-bold text-zinc-200" data-dock-device-switch={id}>
    <span className="min-w-0">{label}</span>
    <span className={`relative w-9 h-5 rounded-full shrink-0 transition-colors ${on ? 'bg-current-accent' : 'bg-zinc-700'}`}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </span>
  </button>
);

export const DockDevice = ({ device, change, tabs, names, onClose, t }: Props) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const placed: DockTab[] = orderTabs(tabs, device.order);
  const shown = placed.filter((x) => !device.hidden.includes(x.id));
  const flip = (id: string) => {
    const hidden = device.hidden.includes(id) ? device.hidden.filter((x) => x !== id) : [...device.hidden, id];
    // The dock cannot open on a tab it does not show.
    change({ hidden, ...(hidden.includes(device.first) ? { first: '' } : {}) });
  };

  return createPortal(
    <div className="fixed inset-0 z-[9995] flex items-end sm:items-center justify-center bg-black/50 p-2" onClick={onClose} data-dock-device-backdrop>
      <div role="dialog" aria-label={t.dockDevice} onClick={(e) => e.stopPropagation()} data-dock-device
        className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl p-3 flex flex-col gap-4">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-extrabold text-zinc-100">{t.dockDevice}</p>
            <p className="text-[11px] text-zinc-500 leading-snug">{t.dockDeviceHint}</p>
          </div>
          <button type="button" onClick={onClose} className={press} title={t.close || 'Close'} aria-label={t.close || 'Close'} data-dock-device-close><X size={16} /></button>
        </div>

        <div className="flex flex-col gap-1.5" data-dock-device-part="tabs">
          <p className={heading}>{t.dockDeviceTabs}</p>
          {placed.map((tab, i) => {
            const off = device.hidden.includes(tab.id);
            const Icon = tab.icon;
            const eye = fill(off ? t.dockDeviceShow : t.dockDeviceHide, { name: tab.label });
            return (
              <div key={tab.id} className="flex items-center gap-1" data-dock-device-tab={tab.id} data-off={off ? 'yes' : undefined}>
                <span className={`flex-1 min-w-0 flex items-center gap-2 text-xs font-bold ${off ? 'text-zinc-600 line-through' : 'text-zinc-200'}`}><Icon size={14} className="shrink-0" /><span className="truncate">{tab.label}</span></span>
                <button type="button" className={press} disabled={i === 0} onClick={() => change({ order: moveTab(tabs, device.order, tab.id, -1) })} title={fill(t.dockDeviceUp, { name: tab.label })} aria-label={fill(t.dockDeviceUp, { name: tab.label })} data-dock-device-up><ChevronUp size={15} /></button>
                <button type="button" className={press} disabled={i === placed.length - 1} onClick={() => change({ order: moveTab(tabs, device.order, tab.id, 1) })} title={fill(t.dockDeviceDown, { name: tab.label })} aria-label={fill(t.dockDeviceDown, { name: tab.label })} data-dock-device-down><ChevronDown size={15} /></button>
                <button type="button" className={press} disabled={!off && shown.length === 1} onClick={() => flip(tab.id)} title={eye} aria-label={eye} aria-pressed={!off} data-dock-device-eye>{off ? <EyeOff size={15} /> : <Eye size={15} />}</button>
              </div>
            );
          })}
          <label className="flex items-center gap-2 mt-1 text-xs font-bold text-zinc-200">
            <span className="flex-1 min-w-0">{t.dockDeviceFirst}</span>
            <select value={device.first} onChange={(e) => change({ first: e.target.value })} className="min-h-[40px] max-w-[60%] rounded-lg bg-zinc-900 border border-zinc-800 px-2 text-xs font-bold text-zinc-200" data-dock-device-first>
              <option value="">{t.dockDeviceFirstLast}</option>
              {shown.map((tab) => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-1" data-dock-device-part="text">
          <p className="flex-1 min-w-0 text-xs font-bold text-zinc-200">{t.dockDeviceText}</p>
          <button type="button" className={press} disabled={device.text <= TEXT_MIN} onClick={() => change({ text: device.text - TEXT_STEP })} aria-label={`${t.dockDeviceText} −`} data-dock-device-smaller><Minus size={15} /></button>
          <span className="w-12 text-center text-xs font-mono font-bold text-zinc-200 tabular-nums" data-dock-device-size>{device.text}%</span>
          <button type="button" className={press} disabled={device.text >= TEXT_MAX} onClick={() => change({ text: device.text + TEXT_STEP })} aria-label={`${t.dockDeviceText} +`} data-dock-device-bigger><Plus size={15} /></button>
        </div>

        <div className="flex flex-col gap-1" data-dock-device-part="mentions">
          <Switch id="mention" label={t.dockDeviceMention} on={device.mention} flip={() => change({ mention: !device.mention })} />
          {/* Heard as it is switched on, which is also what lets the browser play it later. */}
          <Switch id="sound" label={t.dockDeviceSound} on={device.sound} flip={() => { if (!device.sound) mentionSound(); change({ sound: !device.sound }); }} />
          {device.sound && <p className="text-[11px] text-zinc-500 leading-snug">{t.dockDeviceSoundHint}</p>}
          {(device.mention || device.sound) && (
            <label className="block mt-1">
              <span className={`block mb-1 ${heading}`}>{t.chatFilterNames}</span>
              <input value={names.extra} onChange={(e) => names.setExtra(e.target.value)} autoComplete="off" className="w-full min-h-[40px] bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 text-xs font-bold text-zinc-200 outline-none" data-dock-device-names />
            </label>
          )}
        </div>

        <button type="button" onClick={() => change({ ...DEVICE_DEFAULT, order: [], hidden: [] })} className="min-h-[40px] rounded-lg border border-zinc-800 text-[11px] font-bold text-zinc-400 hover:text-white" data-dock-device-reset>{t.dockDeviceReset}</button>
      </div>
    </div>,
    document.body,
  );
};
