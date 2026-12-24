/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Chat protection: the panic button and what it does, the filter's rules, and
 * what the filter caught. From server/engine/chat-protection.js and panic.js.
 * A moderator has the button and the list; the rules are the streamer's.
 */
import React, { useEffect, useState } from 'react';
import { ShieldAlert, Siren } from 'lucide-react';
import { fill, refusalWords } from '../../words';
import { CommittedInput } from '../CommittedInput';
import { Switch } from '../ChatSettingParts';
import { PanicButton, type PanicAsk, type PanicState } from '../PanicBar';
import { cleanProtection, DOES, FILTER_PLATFORMS, RULES } from '../../../shared/chat-protection.js';

export interface Caught { id: string; at: number; platform: string; user: string; text: string; rule: string; what: string; did: string; error?: { code?: string; message?: string; vars?: any } }

interface Props {
  settings?: any; caught?: Caught[]; panic?: PanicState | null;
  layouts?: any[]; types?: any[]; isMod: boolean;
  ask: (payload: Record<string, any>) => Promise<any>; askPanic: PanicAsk; t: any;
}

const panel = 'glass-panel rounded-3xl border border-zinc-800 p-6 space-y-4';
const heading = 'text-[11px] font-black uppercase tracking-widest text-zinc-300 flex-1';
const hint = 'text-[11px] text-zinc-500 leading-relaxed';
const box = 'bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:border-current-accent outline-none';
const check = 'flex items-center gap-2 cursor-pointer text-xs text-zinc-300 min-h-[28px]';
const PLATFORM_NAMES: Record<string, string> = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', discord: 'Discord' };

/** A list typed one to a line: it follows the server except while it is being written in. */
const Lines = ({ list, save, label, mark, placeholder }: { list: string[]; save: (v: string) => void; label: string; mark: string; placeholder?: string }) => {
  const kept = list.join('\n');
  const [text, setText] = useState(kept);
  const [typing, setTyping] = useState(false);
  useEffect(() => { if (!typing) setText(kept); }, [kept, typing]);
  return <textarea value={text} rows={4} aria-label={label} placeholder={placeholder} onFocus={() => setTyping(true)} onChange={(e) => setText(e.target.value)} onBlur={() => { setTyping(false); if (text !== kept) save(text); }} className={`${box} w-full`} data-protect-lines={mark} />;
};

export const ProtectionView = ({ settings, caught = [], panic, layouts = [], types = [], isMod, ask, askPanic, t }: Props) => {
  const s = cleanProtection(settings, undefined, (v: any) => (Array.isArray(v) ? v : []));
  const [said, setSaid] = useState('');
  const [line, setLine] = useState('');
  const [tried, setTried] = useState<{ rule: string; what: string } | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [permitted, setPermitted] = useState('');
  const failed = (err: any) => setSaid(refusalWords(t, err) || String(err?.message || err));
  const save = (patch: Record<string, any>) => { setSaid(''); setTried(undefined); ask({ op: 'settings', settings: patch }).catch(failed); };
  const rule = (id: string, patch: Record<string, any>) => save({ rules: { [id]: patch } });
  const doPanic = (patch: Record<string, any>) => save({ panic: patch });
  const number = (label: string, value: number, commit: (v: string) => void, mark: string) => (
    <label className="flex items-center gap-2 text-xs text-zinc-300">{label}
      <CommittedInput type="number" value={String(value)} onCommit={commit} className={`${box} w-20 text-right`} data-protect-number={mark} />
    </label>
  );
  const ruleName = (id: string) => t[`protectRule_${id}`] || id;
  const why = (c: { rule: string; what: string }) => (c.what && c.rule !== 'emotes' ? `${ruleName(c.rule)}: ${c.what}` : ruleName(c.rule));
  const used = types.filter((ty: any) => layouts.some((l: any) => l?.sceneType === ty.id));
  const gone = s.panic.goTo && ![...used.map((x: any) => `type:${x.id}`), ...layouts.map((l: any) => `layout:${l.id}`)].includes(s.panic.goTo);

  const options: Record<string, React.ReactNode> = {
    words: (<div className="space-y-1.5">
      <Lines list={s.rules.words.list} save={(list) => rule('words', { list })} label={t.protectWords} mark="words" />
      <p className={hint}>{t.protectWordsHint}</p>
    </div>),
    links: (<div className="space-y-1.5">
      <p className="text-xs text-zinc-300">{t.protectAllow}</p>
      <Lines list={s.rules.links.allow} save={(allow) => rule('links', { allow })} label={t.protectAllow} mark="allow" placeholder={'twitch.tv\nyoutube.com'} />
      <p className={hint}>{t.protectAllowHint}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-xs text-zinc-300">{t.protectPermitWord}<CommittedInput value={s.permit.word} onCommit={(word: string) => save({ permit: { word } })} className={`${box} w-28`} data-protect-permit-word /></label>
        {number(t.protectPermitSeconds, s.permit.seconds, (seconds) => save({ permit: { seconds } }), 'permit')}
      </div>
      <p className={hint}>{fill(t.protectPermitHint, { word: s.permit.word || '!permit' })}</p>
    </div>),
    repeat: (<div className="flex flex-wrap gap-x-6 gap-y-2">
      {number(t.protectTimes, s.rules.repeat.times, (times) => rule('repeat', { times }), 'times')}
      {number(t.protectSeconds, s.rules.repeat.seconds, (seconds) => rule('repeat', { seconds }), 'seconds')}
    </div>),
    caps: (<div className="flex flex-wrap gap-x-6 gap-y-2">
      {number(t.protectPercent, s.rules.caps.percent, (percent) => rule('caps', { percent }), 'percent')}
      {number(t.protectMin, s.rules.caps.min, (min) => rule('caps', { min }), 'min')}
    </div>),
    emotes: number(t.protectMaxEmotes, s.rules.emotes.max, (max) => rule('emotes', { max }), 'emotes'),
  };

  const did = (c: Caught) => (c.did === 'failed' ? fill(t.protectDid_failed, { why: refusalWords(t, c.error) }) : c.did ? t[`protectDid_${c.did}`] || c.did : '…');

  return (
    <div className="animate-fade-in space-y-6 pb-20" data-protection-view>
      <div className={panel}>
        <div className="flex items-center gap-3"><Siren size={16} className="text-red-400" /><span className={heading}>{t.panicTitle}</span></div>
        <p className={hint}>{t.panicHint}</p>
        <PanicButton panic={panic} ask={askPanic} className="w-full sm:w-auto sm:px-8" t={t} />
        {!isMod && (<div className="space-y-3 pt-2 border-t border-zinc-800" data-panic-settings>
          <p className="text-xs font-bold text-zinc-300">{t.panicDoes}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
            {(['hideChat', 'speech', 'alerts', 'filter'] as const).map((k) => (
              <label key={k} className={check}><input type="checkbox" checked={s.panic[k]} onChange={(e) => doPanic({ [k]: e.target.checked })} className="accent-current-accent" data-panic-does={k} />{t[`panicDoes_${k}`]}</label>
            ))}
          </div>
          <p className="text-xs font-bold text-zinc-300 pt-1">{t.panicModes}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
            <label className={check}><input type="checkbox" checked={s.panic.modes.followersOnly} onChange={(e) => doPanic({ modes: { followersOnly: e.target.checked } })} className="accent-current-accent" data-panic-mode="followersOnly" />{t.chatModeFollowers}</label>
            <label className={check}><input type="checkbox" checked={s.panic.modes.subscribersOnly} onChange={(e) => doPanic({ modes: { subscribersOnly: e.target.checked } })} className="accent-current-accent" data-panic-mode="subscribersOnly" />{t.chatModeSubs}</label>
            <label className={check}><input type="checkbox" checked={s.panic.modes.emoteOnly} onChange={(e) => doPanic({ modes: { emoteOnly: e.target.checked } })} className="accent-current-accent" data-panic-mode="emoteOnly" />{t.chatModeEmote}</label>
            <label className={check}><input type="checkbox" checked={s.panic.modes.slow} onChange={(e) => doPanic({ modes: { slow: e.target.checked } })} className="accent-current-accent" data-panic-mode="slow" />{fill(t.chatModeSlow, { n: s.panic.modes.slowSeconds })}</label>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {s.panic.modes.followersOnly && number(t.panicFollowMinutes, s.panic.modes.followersMinutes, (followersMinutes) => doPanic({ modes: { followersMinutes } }), 'follow')}
            {s.panic.modes.slow && number(t.panicSlowSeconds, s.panic.modes.slowSeconds, (slowSeconds) => doPanic({ modes: { slowSeconds } }), 'slow')}
          </div>
          <label className="block text-xs text-zinc-300 space-y-1"><span className="font-bold">{t.panicGoTo}</span>
            <select value={s.panic.goTo} onChange={(e) => doPanic({ goTo: e.target.value })} className={`${box} w-full sm:w-80 block`} data-panic-goto>
              <option value="">{t.panicStay}</option>
              {gone && <option value={s.panic.goTo}>{t.panicGoneLayout}</option>}
              {used.length > 0 && <optgroup label={t.panicTypes}>{used.map((ty: any) => <option key={ty.id} value={`type:${ty.id}`}>{ty.name}</option>)}</optgroup>}
              {layouts.length > 0 && <optgroup label={t.layouts}>{layouts.map((l: any) => <option key={l.id} value={`layout:${l.id}`}>{l.name}</option>)}</optgroup>}
            </select>
          </label>
          <p className={hint}>{t.panicWays}</p>
        </div>)}
      </div>

      {!isMod && (<div className={panel}>
        <div className="flex items-center gap-3"><ShieldAlert size={16} className="text-current-accent" /><span className={heading}>{t.protectTitle}</span></div>
        <p className={hint}>{t.protectHint}</p>
        <div data-protect-on><Switch on={s.on} onChange={(on) => save({ on })} label={s.on ? t.protectOn : t.protectOff} /></div>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          {FILTER_PLATFORMS.map((p: string) => <label key={p} className={check}><input type="checkbox" checked={(s.platforms as any)[p]} onChange={(e) => save({ platforms: { [p]: e.target.checked } })} className="accent-current-accent" data-protect-platform={p} />{PLATFORM_NAMES[p]}</label>)}
        </div>
        <p className={hint}>{t.protectPlatformsHint}</p>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          {(['vip', 'sub'] as const).map((k) => <label key={k} className={check}><input type="checkbox" checked={s.spare[k]} onChange={(e) => save({ spare: { [k]: e.target.checked } })} className="accent-current-accent" data-protect-spare={k} />{t[`protectSpare_${k}`]}</label>)}
        </div>
      </div>)}

      {!isMod && RULES.map((id: string) => {
        const r = (s.rules as any)[id];
        return (
          <div key={id} className={panel} data-protect-rule={id}>
            <Switch on={r.on} onChange={(on) => rule(id, { on })} label={ruleName(id)} />
            {r.on && (<>
              {options[id]}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <label className="flex items-center gap-2 text-xs text-zinc-300">{t.protectDoes}
                  <select value={r.does} onChange={(e) => rule(id, { does: e.target.value })} className={box} data-protect-does>{DOES.map((d: string) => <option key={d} value={d}>{t[`protectDoes_${d}`]}</option>)}</select>
                </label>
                {r.does === 'timeout' && number(t.warnThenMinutes, r.minutes, (minutes) => rule(id, { minutes }), 'minutes')}
              </div>
              <label className="block text-xs text-zinc-300 space-y-1">{t.protectSay}<CommittedInput value={r.say} onCommit={(say: string) => rule(id, { say })} maxLength={200} className={`${box} w-full`} data-protect-say /></label>
            </>)}
          </div>
        );
      })}
      {!isMod && <p className={hint}>{t.protectSayHint}</p>}
      {said && <p className="text-[11px] text-zinc-400" role="status">✗ {said}</p>}

      <div className={panel}>
        <span className={heading}>{t.protectTry}</span>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (line.trim()) ask({ op: 'check', text: line }).then((r) => setTried(r?.broken ?? null)).catch(failed); }}>
          <input value={line} onChange={(e) => { setLine(e.target.value); setTried(undefined); }} maxLength={500} aria-label={t.protectTry} placeholder={t.protectTryPlaceholder} className={`${box} flex-1 min-w-[12rem]`} data-protect-try />
          <button type="submit" className="px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 min-h-[36px]" data-protect-try-go>{t.protectTryGo}</button>
        </form>
        {tried !== undefined && <p className={`text-xs font-bold ${tried ? 'text-amber-300' : 'text-emerald-400'}`} role="status" data-protect-tried>{tried ? fill(t.protectWould, { why: why(tried) }) : t.protectPasses}</p>}
      </div>

      {s.rules.links.on && (s.on || (panic?.on && panic.filter)) && (
        <div className={panel}>
          <span className={heading}>{t.protectPermit}</span>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) ask({ op: 'permit', name }).then((r) => { setName(''); setSaid(''); setPermitted(fill(t.protectPermitted, { name: r.name, n: r.seconds })); }).catch(failed); }}>
            <input value={name} onChange={(e) => { setName(e.target.value); setPermitted(''); }} maxLength={60} aria-label={t.protectPermitName} placeholder={t.protectPermitName} className={`${box} flex-1 min-w-[12rem]`} data-protect-permit />
            <button type="submit" className="px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 min-h-[36px]" data-protect-permit-go>{t.protectPermitGo}</button>
          </form>
          {permitted && <p className="text-xs font-bold text-emerald-400" role="status">{permitted}</p>}
        </div>
      )}

      <div className={panel} data-protect-caught>
        <div className="flex items-center gap-3"><span className={heading}>{t.protectCaught}</span>
          {!isMod && caught.length > 0 && <button type="button" onClick={() => ask({ op: 'clear' }).catch(failed)} className="text-[11px] font-bold text-zinc-400 hover:text-white min-h-[28px]" data-protect-clear>{t.protectClear}</button>}
        </div>
        {!caught.length && <p className={hint}>{t.protectNone}</p>}
        <div className="space-y-2 max-h-[28rem] overflow-y-auto">
          {caught.map((c) => (
            <div key={c.id} className="border-l-2 border-zinc-700 pl-3 text-xs" data-protect-entry={c.rule}>
              <p className="text-zinc-300 break-words"><span className="font-bold text-white">{c.user}:</span> {c.text}</p>
              <p className="text-[10px] text-zinc-500">{new Date(c.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {PLATFORM_NAMES[c.platform] || c.platform} · <span className="text-amber-300">{why(c)}</span> · <span className={c.did === 'failed' ? 'text-red-400' : ''}>{did(c)}</span></p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
