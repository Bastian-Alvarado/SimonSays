/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Tips from Ko-fi, StreamElements and Streamlabs (server/engine/tips.js), on
 * Connections: each one's token, how it is doing, and what the goal counts.
 * A token goes to the server and never comes back; here it is only "saved".
 */
import React, { useState } from 'react';
import { Coins, Copy, ExternalLink } from 'lucide-react';
import { fill, refusalWords } from '../words';
import { copyText } from '../utils';
import { CommittedInput } from './CommittedInput';
import { cleanTips, KOFI_PATH, moneyText, TIP_SERVICES } from '../../shared/tips.js';

const box = 'w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-200 focus:border-current-accent outline-none';
const tag = 'block text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-1';
const small = 'px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 min-h-[36px] disabled:opacity-40';
const CURRENCIES = ['USD', 'MXN', 'EUR', 'GBP', 'CAD', 'AUD', 'BRL', 'ARS', 'CLP', 'COP', 'PEN', 'JPY'];

const capital = (s: string) => s.replace(/(^|_)(\w)/g, (_m, _u, c) => c.toUpperCase());
const TONES: Record<string, string> = { on: 'text-emerald-400', refused: 'text-red-400', waiting: 'text-amber-400', no_page: 'text-amber-400' };

export const TipsSettings = ({ tips, request, openPage, lang, t }: { tips?: any; request: (payload: Record<string, any>) => Promise<any>; openPage: () => void; lang: string; t: any }) => {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [said, setSaid] = useState<{ at: string; text: string } | null>(null);
  if (!tips) return null;
  const s = cleanTips(tips.settings);
  const ask = async (at: string, payload: Record<string, any>, done = '') => {
    setSaid(null);
    try { await request(payload); if (done) setSaid({ at, text: `✓ ${done}` }); return true; } catch (err: any) { setSaid({ at, text: `✗ ${refusalWords(t, err) || String(err?.message || err)}` }); return false; }
  };
  const set = (patch: Record<string, any>) => ask('settings', { op: 'settings', settings: patch });
  const says = (at: string) => said?.at === at && <p className="text-[11px] text-zinc-400" role="status">{said.text}</p>;
  const url = tips.address ? `https://${tips.address}${KOFI_PATH}` : '';
  const currency = tips.total?.currency || '';

  return (
    <div className="glass-panel rounded-[40px] border border-zinc-800 bg-zinc-900/20 p-8 space-y-6" data-tips-settings>
      <div className="flex flex-wrap items-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0"><Coins size={24} /></div>
        <div className="flex-1 min-w-[14rem]">
          <h3 className="text-xl font-black uppercase tracking-tight text-white">{t.tipsTitle}</h3>
          <p className="text-xs text-zinc-500 leading-relaxed">{t.tipsHint}</p>
        </div>
        <button type="button" onClick={() => ask('test', { op: 'test' }, t.tipsTestOk)} className={small} data-tips-test>{t.tipsTest}</button>
      </div>
      {says('test')}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {TIP_SERVICES.map(({ id, name, door }: { id: string; name: string; door: boolean }) => {
          const its = tips.services?.[id] || { status: 'off', hasKey: false, last: 0 };
          const key = typed[id] || '';
          return (
            <div key={id} className="rounded-2xl border border-zinc-800 bg-zinc-950/40 p-4 space-y-3 min-w-0" data-tips-service={id} data-tips-status={its.status}>
              <div className="flex items-center gap-2">
                <h4 className="flex-1 text-sm font-black text-white">{name}</h4>
                {its.hasKey && <input type="checkbox" checked={(s.on as any)[id]} onChange={(e) => set({ on: { [id]: e.target.checked } })} aria-label={name} className="accent-current-accent w-5 h-5" data-tips-on={id} />}
              </div>
              <p className={`text-[11px] font-bold ${TONES[its.status] || 'text-zinc-500'}`}>{its.hasKey || its.status !== 'off' ? t[`tipsStatus${capital(its.status)}`] : t.tipsStatusNoKey}</p>
              {its.last > 0 && <p className="text-[10px] text-zinc-500">{fill(t.tipsLast, { time: new Date(its.last).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }) })}</p>}
              <p className="text-[11px] text-zinc-500 leading-relaxed">{t[`tips${capital(id)}Where`]}</p>
              {door && (url ? (
                <div>
                  <span className={tag}>{t.tipsAddress}</span>
                  <div className="flex gap-2">
                    <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label={t.tipsAddress} className={`${box} font-mono min-w-0`} data-tips-address />
                    <button type="button" onClick={async () => { await copyText(url); setSaid({ at: id, text: `✓ ${t.copied || 'Copied'}` }); }} className={small} aria-label={t.copy || 'Copy'}><Copy size={14} /></button>
                  </div>
                </div>
              ) : null)}
              {door && (!url || its.status === 'no_page') && (
                <p className="text-[11px] text-amber-400 leading-relaxed">{t.tipsNeedsPage}{' '}
                  <button type="button" onClick={openPage} className="underline inline-flex items-center gap-1 font-bold">{t.communityNav || 'Community page'} <ExternalLink size={11} /></button>
                </p>
              )}
              <label className="block">
                <span className={tag}>{t[`tips${capital(id)}Key`]}</span>
                <input type="password" autoComplete="off" value={key} onChange={(e) => setTyped((v) => ({ ...v, [id]: e.target.value }))} placeholder={its.hasKey ? t.tipsHasKey : ''} className={`${box} font-mono`} data-tips-key={id} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!key.trim()} onClick={async () => { if (await ask(id, { op: 'key', service: id, key }, t.tipsKeySaved)) setTyped((v) => ({ ...v, [id]: '' })); }} className={small} data-tips-save={id}>{t.tipsSave}</button>
                {its.hasKey && <button type="button" onClick={() => ask(id, { op: 'key', service: id, key: '' })} className={`${small} text-zinc-400`} data-tips-forget={id}>{t.tipsForget}</button>}
              </div>
              {says(id)}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
        <div className="space-y-2">
          <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300 min-h-[28px]"><input type="checkbox" checked={s.messages} onChange={(e) => set({ messages: e.target.checked })} className="accent-current-accent" data-tips-messages />{t.tipsMessages}</label>
          <p className="text-[10px] text-zinc-500 leading-relaxed">{t.tipsMessagesHint}</p>
          <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-300 min-h-[28px]"><input type="checkbox" checked={s.shop} onChange={(e) => set({ shop: e.target.checked })} className="accent-current-accent" data-tips-shop />{t.tipsShop}</label>
        </div>
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <label><span className={tag}>{t.tipsCurrency}</span>
              <select value={s.currency} onChange={(e) => set({ currency: e.target.value })} className={box} data-tips-currency>
                <option value="">{t.tipsCurrencyAuto}</option>
                {[...new Set([...CURRENCIES, ...(s.currency ? [s.currency] : []), ...(currency ? [currency] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label><span className={tag}>{t.tipsTotal}{currency ? ` · ${moneyText(tips.total.value, currency)}` : ''}</span>
              <CommittedInput type="number" value={String(tips.total?.value ?? 0)} onCommit={(v: string) => { ask('settings', { op: 'total', value: v }); }} className={box} data-tips-total />
            </label>
          </div>
          <p className="text-[10px] text-zinc-500 leading-relaxed">{t.tipsTotalHint}</p>
          {says('settings')}
        </div>
      </div>
    </div>
  );
};
