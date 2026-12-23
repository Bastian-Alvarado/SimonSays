/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Channel point rewards (server/engine/twitch-rewards.js):
 *
 *   TwitchRewards      the Twitch screen's list, to make, change, pause and
 *                      delete them
 *   RedemptionQueue    what viewers redeemed and still waits, to mark done or
 *                      give the points back: on that screen and in the dock
 *
 * A moderator settles what waits; the rewards themselves are the streamer's.
 */
import React, { useState } from 'react';
import { Check, Copy, Pause, Pencil, Play, Plus, RefreshCcw, Ticket, Trash2, Undo2, X } from 'lucide-react';
import { fill, refusalWords } from '../words';
import { cleanReward, NEW_REWARD, PROMPT_MAX, TITLE_MAX } from '../../shared/twitch-rewards.js';

export interface ChannelReward {
  id: string; title: string; cost: number; prompt: string; color: string; enabled: boolean; paused: boolean; input: boolean;
  skipQueue: boolean; perStream: number; perUser: number; cooldown: number; image: string; ours: boolean;
}
export interface Redemption { id: string; rewardId: string; reward: string; cost: number; user: string; userId: string; input: string; at: number }
export interface ChannelRewards { list: ChannelReward[]; queue: Redemption[]; error: string; at: number }
type Ask = (op: string, payload?: Record<string, any>) => Promise<any>;

const box = 'w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-current-accent';
const tag = 'block text-[9px] font-black uppercase tracking-widest text-zinc-500 mb-1.5';
const button = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-800 text-[10px] font-black uppercase tracking-widest text-zinc-300 hover:text-white hover:border-zinc-600 disabled:opacity-40';
const small = 'p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5 disabled:opacity-40';
const wrong = (t: any, err: any) => refusalWords(t, err) || String(err?.message || err);

export const RedemptionQueue = ({ queue, ask, t, most = 5 }: { queue: Redemption[]; ask: Ask; t: any; most?: number }) => {
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState('');
  if (!queue.length) return said ? <p className="text-[10px] text-zinc-400" role="status">{said}</p> : null;
  const settle = async (ids: string[], done: boolean) => {
    setSaid(''); setBusy(ids[0]);
    try { await ask('settle', { ids, done }); } catch (err) { setSaid(wrong(t, err)); } finally { setBusy(''); }
  };
  return (
    <div className="rounded-2xl border border-[#9146FF]/30 bg-[#9146FF]/5 px-3 py-2 space-y-1.5" data-redemptions>
      <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-[#bf94ff]">
        <Ticket size={11} /> <span className="flex-1">{fill(t.rewardsWaiting, { n: queue.length })}</span>
        {/* Only the ones on screen: done cannot be undone, and the rest have not been seen. */}
        {queue.length > 1 && <button type="button" onClick={() => settle(queue.slice(0, most).map((x) => x.id), true)} disabled={Boolean(busy)} className="text-zinc-400 hover:text-white" data-redemptions-all>{t.rewardsAllDone}</button>}
      </p>
      {queue.slice(0, most).map((x) => (
        <div key={x.id} className="flex items-start gap-2 text-[11px]" data-redemption={x.id}>
          <p className="flex-1 min-w-0 text-zinc-300 break-words"><span className="font-bold text-zinc-100">{x.user}</span> · {x.reward}{x.input ? <span className="text-zinc-400">: {x.input}</span> : null}</p>
          <button type="button" onClick={() => settle([x.id], true)} disabled={busy === x.id} title={t.rewardsDone} aria-label={t.rewardsDone} className="p-1 rounded-md text-emerald-400 hover:bg-emerald-500/10" data-redemption-done><Check size={13} /></button>
          <button type="button" onClick={() => settle([x.id], false)} disabled={busy === x.id} title={t.rewardsRefund} aria-label={t.rewardsRefund} className="p-1 rounded-md text-rose-400 hover:bg-rose-500/10" data-redemption-refund><Undo2 size={13} /></button>
        </div>
      ))}
      {queue.length > most && <p className="text-[10px] text-zinc-500">{fill(t.speechMore || '{count} more', { count: queue.length - most })}</p>}
      {said && <p className="text-[10px] text-zinc-400" role="status">{said}</p>}
    </div>
  );
};

type Draft = Partial<ChannelReward> & typeof NEW_REWARD;

const RewardForm = ({ draft, save, close, t }: { draft: Draft; save: (r: Draft) => Promise<void>; close: () => void; t: any }) => {
  const [r, setR] = useState<Draft>(draft);
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Draft>) => setR((was) => ({ ...was, ...patch }));
  const number = (key: 'cost' | 'perStream' | 'perUser' | 'cooldown', words: string) => (
    <label className="block">
      <span className={tag}>{words}</span>
      <input type="number" min={key === 'cost' ? 1 : 0} value={r[key]} onChange={(e) => set({ [key]: e.target.value === '' ? '' : Number(e.target.value) } as any)} className={box} data-reward-field={key} />
    </label>
  );
  const tick = (key: 'enabled' | 'input' | 'skipQueue', words: string) => (
    <label className="flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked={r[key]} onChange={(e) => set({ [key]: e.target.checked } as any)} className="accent-current-accent" data-reward-field={key} />
      <span className="text-[11px] text-zinc-400">{words}</span>
    </label>
  );
  const go = async () => {
    setBusy(true); setSaid('');
    try { await save({ ...(r.id ? { id: r.id } : {}), // Emptied is no limit, not the one it had.
      ...cleanReward({ ...r, perStream: r.perStream || 0, perUser: r.perUser || 0, cooldown: r.cooldown || 0 }, draft) } as Draft); } catch (err) { setSaid(wrong(t, err)); setBusy(false); }
  };
  return (
    <div className="rounded-2xl border border-current-accent/50 bg-zinc-950/40 p-4 space-y-3" data-reward-form>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <label className="block min-w-0">
          <span className={tag}>{t.rewardTitle}</span>
          <input value={r.title} maxLength={TITLE_MAX} onChange={(e) => set({ title: e.target.value })} className={box} data-reward-field="title" />
        </label>
        <label className="block">
          <span className={tag}>{t.rewardColor}</span>
          <input type="color" value={r.color} onChange={(e) => set({ color: e.target.value })} className="h-[34px] w-12 rounded-xl bg-zinc-950 border border-zinc-800 cursor-pointer" data-reward-field="color" />
        </label>
      </div>
      <label className="block">
        <span className={tag}>{t.rewardPrompt}</span>
        <textarea value={r.prompt} maxLength={PROMPT_MAX} onChange={(e) => set({ prompt: e.target.value })} className={`${box} resize-y min-h-[44px]`} data-reward-field="prompt" />
        {draft.id && draft.prompt && !r.prompt.trim() && <span className="block text-[10px] text-amber-400 mt-1">{t.rewardPromptKept}</span>}
      </label>
      <div className="grid grid-cols-2 gap-3">
        {number('cost', t.rewardCost)}
        {number('cooldown', t.rewardCooldown)}
        {number('perStream', t.rewardPerStream)}
        {number('perUser', t.rewardPerUser)}
      </div>
      <p className="text-[10px] text-zinc-600">{t.rewardZero}</p>
      {tick('enabled', t.rewardEnabled)}
      {tick('input', t.rewardInput)}
      {tick('skipQueue', t.rewardSkip)}
      {said && <p className="text-[11px] text-rose-400" role="alert">{said}</p>}
      <div className="flex gap-2">
        <button className={button} onClick={go} disabled={busy || !r.title.trim() || !(Number(r.cost) >= 1)} data-reward-save><Check size={12} /> {t.save || 'Save'}</button>
        <button className={button} onClick={close}><X size={12} /> {t.cancel || 'Cancel'}</button>
      </div>
    </div>
  );
};

export const TwitchRewards = ({ rewards, ask, isMod, t }: { rewards?: ChannelRewards | null; ask: Ask; isMod?: boolean; t: any }) => {
  const [editing, setEditing] = useState<Draft | null>(null);
  // Counts each opening, so a form opened over another starts afresh.
  const [opened, setOpened] = useState(0);
  const open = (draft: Draft) => { setEditing(draft); setOpened((n) => n + 1); };
  const [said, setSaid] = useState('');
  const [sure, setSure] = useState('');
  const list = rewards?.list || [];
  const run = async (op: string, payload: Record<string, any> = {}) => {
    setSaid(''); setSure('');
    try { await ask(op, payload); return true; } catch (err) { setSaid(wrong(t, err)); return false; }
  };
  const error = ({ scope: t.refuseTwitchRewardsScope, affiliate: t.refuseTwitchAffiliate, offline: t.refuseTwitchOffline, failed: t.refuseTwitchFailed } as Record<string, string>)[rewards?.error || ''];
  const limits = (r: ChannelReward) => [
    r.perStream ? fill(t.rewardSaidStream, { n: r.perStream }) : '', r.perUser ? fill(t.rewardSaidUser, { n: r.perUser }) : '', r.cooldown ? fill(t.rewardSaidCooldown, { n: r.cooldown }) : '',
  ].filter(Boolean).join(' · ');
  const form = (key: string) => editing && (editing.id || 'new') === key ? (
    <RewardForm key={`${key}:${opened}`} draft={editing} t={t} close={() => setEditing(null)} save={async (r) => { await ask('save', { reward: r }); setEditing(null); }} />
  ) : null;
  return (
    <div className="space-y-4" data-twitch-rewards>
      {error && <p className="text-[11px] text-amber-300 leading-relaxed" data-rewards-error>{error}</p>}
      <RedemptionQueue queue={rewards?.queue || []} ask={ask} t={t} most={20} />
      <div className="flex flex-wrap gap-2">
        {!isMod && <button className={button} onClick={() => open({ ...NEW_REWARD })} data-reward-new><Plus size={12} /> {t.rewardNew}</button>}
        <button className={button} onClick={() => run('list')}><RefreshCcw size={12} /> {t.twitchScheduleRefresh}</button>
      </div>
      {form('new')}
      {said && <p className="text-[11px] text-rose-400" role="alert">{said}</p>}
      {!list.length && !error && <p className="text-[11px] text-zinc-500">{t.rewardsNone}</p>}
      <ul className="space-y-2">
        {list.map((r) => (
          <li key={r.id} data-reward={r.id}>
            <div className={`flex items-center gap-3 rounded-2xl border border-zinc-800 px-3 py-2 ${r.enabled && !r.paused ? '' : 'opacity-60'}`}>
              <span className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center" style={{ background: r.color }}>{r.image ? <img src={r.image} alt="" className="w-6 h-6" /> : <Ticket size={14} className="text-white" />}</span>
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-bold text-white break-words">{r.title}</p>
                <p className="text-[10px] text-zinc-500 leading-relaxed"><span className="text-[#bf94ff] tabular-nums">{fill(t.rewardSaidCost, { n: r.cost.toLocaleString() })}</span>{['', !r.enabled ? t.rewardIsOff : r.paused ? t.rewardIsPaused : '', limits(r), r.ours ? '' : t.rewardNotOurs].filter((x, i) => !i || x).join(' · ')}</p>
              </div>
              {!isMod && (r.ours ? (
                <div className="flex shrink-0">
                  <button className={small} title={r.paused ? t.rewardResume : t.rewardPause} aria-label={r.paused ? t.rewardResume : t.rewardPause} onClick={() => run('save', { reward: { id: r.id, paused: !r.paused } })} data-reward-pause>{r.paused ? <Play size={14} /> : <Pause size={14} />}</button>
                  <button className={small} title={t.rewardEdit} aria-label={t.rewardEdit} onClick={() => open(r)} data-reward-edit><Pencil size={14} /></button>
                  <button className={small} title={t.delete || 'Delete'} aria-label={t.delete || 'Delete'} onClick={() => setSure(sure === r.id ? '' : r.id)} data-reward-delete><Trash2 size={14} /></button>
                </div>
              ) : (
                <button className={small} title={t.rewardCopy} aria-label={t.rewardCopy} onClick={() => { const { id, ours, image, paused, ...rest } = r; open({ ...rest }); }} data-reward-copy><Copy size={14} /></button>
              ))}
            </div>
            {sure === r.id && (
              <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-[11px] text-zinc-300" data-reward-sure>
                <span className="flex-1 min-w-[12rem]">{fill(t.rewardDeleteSure, { name: r.title })}</span>
                <button className={button} onClick={() => run('delete', { id: r.id })} data-reward-delete-yes>{t.delete || 'Delete'}</button>
                <button className={button} onClick={() => setSure('')}>{t.cancel || 'Cancel'}</button>
              </div>
            )}
            {form(r.id) && <div className="mt-2">{form(r.id)}</div>}
          </li>
        ))}
      </ul>
      <p className="text-[10px] text-zinc-600 leading-relaxed">{t.rewardsHint}</p>
    </div>
  );
};
