/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Moderating Twitch chat from the dock and the Chat dock screen (2.0.0):
 *
 *   MessageModMenu  on a message: keep it as a quote; and on a Twitch one
 *                   delete it, warn its sender, time them out, ban or unban
 *                   them, with how many warnings they have had (on a
 *                   YouTube one, what YouTube allows)
 *   ChatModes       slow mode, emote-only, followers-only, subscribers-only
 *   AutomodQueue    what AutoMod is holding back, to let through or not
 *
 * All of it goes to the server as C2S.TWITCH_MOD (server/engine/twitch-mod.js),
 * which acts as whoever pressed: a moderator with their own Twitch sign-in,
 * so Twitch's own mod log names them, or the channel's login otherwise.
 * Never offered for the broadcaster's own messages, which Twitch would refuse.
 *
 * A YouTube message has the same menu with less in it: delete, time out and
 * ban, as the channel, each out of the day's allowance, which it says. YouTube
 * cannot end a timeout early, and lifts only a ban made here: those are listed
 * under the chat's modes (BansHere), since a ban takes the person's lines away.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Shield, Trash2, Clock, Ban, Undo2, Check, X, ShieldAlert, AlertTriangle, MessageSquareQuote } from 'lucide-react';
import { fill, refusalWords } from '../words';
import type { Warning, WarnSettings } from './ChatWarnings';
import { PanicButton, type PanicAsk, type PanicState } from './PanicBar';

export type ModAsk = (payload: any) => Promise<any>;

/** How long a timeout from the menu lasts, in seconds. */
const TIMEOUTS = [60, 600, 3600];
const span = (s: number, t: any) => (s < 3600 ? fill(t.modMinutes || '{n} min', { n: Math.round(s / 60) }) : fill(t.modHours || '{n} h', { n: Math.round(s / 3600) }));

interface MenuProps { chat: any; ask: ModAsk; saveQuote?: (quote: { text: string; by: string }) => Promise<any>; warnings?: WarnSettings; t: any }

/** A message's button and its menu. Moderating is only for Twitch and YouTube messages from somebody the channel can moderate. */
export const MessageModMenu = ({ chat, ask, saveQuote, warnings, t }: MenuProps) => {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState('');
  // Choosing a reason; and how many warnings they have had, asked when the menu opens.
  const [warning, setWarning] = useState(false);
  const [reason, setReason] = useState('');
  const [had, setHad] = useState<Warning[]>([]);
  // Upwards when there is no room under the button: the newest message is at the foot of the dock.
  const [up, setUp] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const onYoutube = chat?.platform === 'youtube';
  const canModerate = (chat?.platform === 'twitch' || onYoutube) && Boolean(chat.userId) && !chat.isBroadcaster;
  // YouTube: what each press costs of what is left today.
  const [yt, setYt] = useState<{ left: number; ban: number; delete: number } | null>(null);
  const words = String((chat?.platform === 'discord' && chat.raw?.plain) || chat?.msg || '').trim();
  const canQuote = Boolean(saveQuote && words);
  useEffect(() => {
    if (!open) { setWarning(false); setReason(''); setSaid(''); return undefined; }
    if (canModerate && onYoutube) ask({ platform: 'youtube', op: 'status', userId: chat.userId }).then(setYt).catch(() => {});
    else if (canModerate) ask({ op: 'warnings', userId: chat.userId }).then((r) => setHad(r?.list || [])).catch(() => {});
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chat?.userId]);
  useLayoutEffect(() => {
    if (!open || !box.current || !menu.current) return;
    // The part of the page the menu can be seen in: what scrolls it cuts it off.
    let holder: HTMLElement | null = box.current.parentElement;
    while (holder && !/auto|scroll|hidden/.test(getComputedStyle(holder).overflowY)) holder = holder.parentElement;
    const room = holder ? holder.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const at = box.current.getBoundingClientRect();
    const need = menu.current.offsetHeight + 8;
    setUp(at.bottom + need > room.bottom && at.top - room.top > room.bottom - at.bottom);
  }, [open, warning, had.length, said, yt]);
  if (!canModerate && !canQuote) return null;

  const run = async (payload: any, done: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setSaid('');
    try {
      const r = await ask({ ...payload, ...(onYoutube ? { platform: 'youtube' } : {}), userId: chat.userId, login: chat.user });
      // A warning too many is a timeout, and says so.
      setSaid(r?.timedOut ? fill(t.warnTimedOut, { n: r.count, span: span(r.minutes * 60, t) }) : done);
      setTimeout(() => setOpen(false), r?.timedOut ? 2500 : 900);
    } catch (err: any) {
      setSaid(refusalWords(t, err) || String(err?.message || err));
    }
  };
  const keep = async () => {
    setSaid('');
    try {
      const r = await saveQuote!({ text: words, by: chat.user });
      setSaid(fill(r?.already ? t.quoteAlready : t.quoteAdded, { n: r?.id }));
      setTimeout(() => setOpen(false), 1400);
    } catch (err: any) { setSaid(refusalWords(t, err) || String(err?.message || err)); }
  };
  const warn = (why: string) => run({ op: 'warn', reason: why }, t.warnGiven);
  const last = Boolean(warnings?.then.enabled && had.length >= warnings.then.after);
  const item = 'w-full flex items-center gap-2 px-3 py-1.5 [@media(hover:none)]:py-2.5 text-left text-[11px] font-bold text-zinc-300 hover:bg-white/5';

  return (
    <div ref={box} className="relative shrink-0" data-mod-menu>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={canModerate ? t.modMenu || 'Moderate' : t.quoteSaveThis}
        aria-label={canModerate ? t.modMenu || 'Moderate' : t.quoteSaveThis}
        aria-expanded={open}
        className={`p-1 rounded-md text-zinc-500 hover:text-white hover:bg-white/10 ${open ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-60'}`}
        data-mod-menu-open
      >
        {canModerate ? <Shield size={12} /> : <MessageSquareQuote size={12} />}
      </button>
      {open && (
        <div ref={menu} className={`absolute right-0 ${up ? 'bottom-full mb-1' : 'top-full mt-1'} z-50 w-56 rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden py-1`}>
          <p className="px-3 py-1 text-[9px] font-black uppercase tracking-widest text-zinc-500 truncate">{chat.user}</p>
          {canModerate && had.length > 0 && (
            <p className="px-3 pb-1.5 text-[10px] text-amber-400 leading-snug break-words" data-mod-had>
              {fill(had.length === 1 ? t.warnCountOne : t.warnCountMany, { n: had.length })}{had[0].reason ? `: ${had[0].reason}` : ''}
            </p>
          )}
          {warning ? (
            <div data-mod-warn-reasons>
              <p className="px-3 py-1 text-[10px] text-zinc-400 leading-snug">{last ? fill(t.warnLast, { span: span(warnings!.then.minutes * 60, t) }) : t.warnPick}</p>
              {(warnings?.reasons || []).map((r) => (
                <button key={r} type="button" className={item} onClick={() => warn(r)} data-mod-warn-reason><span className="break-words min-w-0">{r}</span></button>
              ))}
              <form className="flex gap-1 px-2 py-1" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) warn(reason.trim()); }}>
                <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} aria-label={t.warnOther} placeholder={t.warnOther} className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1.5 text-[11px] text-white outline-none focus:border-current-accent" data-mod-warn-other />
                <button type="submit" disabled={!reason.trim()} title={t.warnGive} aria-label={t.warnGive} className="px-2 rounded-md bg-current-accent text-white disabled:opacity-40"><Check size={12} /></button>
              </form>
              <button type="button" className={item} onClick={() => setWarning(false)}><Undo2 size={12} /> {t.warnBack}</button>
            </div>
          ) : (<>
          {canQuote && (
            <button type="button" className={item} onClick={keep} data-mod-quote>
              <MessageSquareQuote size={12} /> {t.quoteSaveThis}
            </button>
          )}
          {canModerate && (<>
          {chat.id && (
            <button type="button" className={item} onClick={() => run({ op: 'delete', msgId: chat.id }, t.modDeleted || 'Deleted')} data-mod-delete>
              <Trash2 size={12} /> {t.modDelete || 'Delete this message'}
            </button>
          )}
          {!onYoutube && <button type="button" className={`${item} text-amber-400`} onClick={() => setWarning(true)} data-mod-warn>
            <AlertTriangle size={12} /> {t.warnMenu}
          </button>}
          {TIMEOUTS.map((s) => (
            <button key={s} type="button" className={item} onClick={() => run({ op: 'timeout', seconds: s }, t.modTimedOut || 'Timed out')} data-mod-timeout={s}>
              <Clock size={12} /> {fill(t.modTimeoutFor || 'Time out for {span}', { span: span(s, t) })}
            </button>
          ))}
          <button type="button" className={`${item} text-rose-400`} onClick={() => run({ op: 'ban' }, t.modBanned || 'Banned', fill(t.modBanConfirm || 'Ban {name} from the channel?', { name: chat.user }))} data-mod-ban>
            <Ban size={12} /> {t.modBan || 'Ban'}
          </button>
          {!onYoutube && <button type="button" className={item} onClick={() => run({ op: 'unban' }, t.modUnbanned || 'Unbanned')} data-mod-unban>
            <Undo2 size={12} /> {t.modUnban || 'Unban or end the timeout'}
          </button>}
          {onYoutube && yt && <p className="px-3 py-1.5 text-[10px] text-zinc-500 leading-snug border-t border-zinc-800" data-mod-units>{fill(t.modYoutubeUnits, { n: yt.ban, d: yt.delete, left: yt.left.toLocaleString() })}</p>}
          </>)}
          </>)}
          {said && <p className="px-3 py-1.5 text-[10px] text-zinc-400 border-t border-zinc-800" data-mod-said>{said}</p>}
        </div>
      )}
    </div>
  );
};

/** The YouTube bans made here, each to be lifted. Nothing at all while there are none. */
const BansHere = ({ ask, t }: { ask: ModAsk; t: any }) => {
  const [list, setList] = useState<{ userId: string; name: string; at: number }[]>([]);
  const [said, setSaid] = useState('');
  useEffect(() => { ask({ platform: 'youtube', op: 'list' }).then((r) => setList(r?.list || [])).catch(() => {}); }, [ask]);
  const lift = async (userId: string) => {
    setSaid('');
    try { setList((await ask({ platform: 'youtube', op: 'unban', userId }))?.list || []); setSaid(t.modUnbanned || 'Unbanned'); } catch (err: any) { setSaid(refusalWords(t, err) || String(err?.message || err)); }
  };
  if (!list.length && !said) return null;
  return (
    <div className="border-t border-zinc-800 py-1" data-mod-bans>
      <p className="px-3 py-1 text-[9px] font-black uppercase tracking-widest text-zinc-500">{t.modBansHere}</p>
      <div className="max-h-40 overflow-y-auto">
        {list.map((x) => (
          <div key={x.userId} className="flex items-center gap-2 px-3 py-1 text-[11px] font-bold text-zinc-300" data-mod-ban-here={x.userId}>
            <span className="flex-1 min-w-0 truncate" title={x.userId}>{x.name || x.userId}</span>
            <button type="button" onClick={() => lift(x.userId)} className="shrink-0 rounded-md px-2 py-1 [@media(hover:none)]:py-2.5 text-[10px] font-bold text-zinc-300 hover:bg-white/10" data-mod-lift>{t.modUnbanOnly}</button>
          </div>
        ))}
      </div>
      {said && <p className="px-3 py-1 text-[10px] text-zinc-400" data-mod-bans-said>{said}</p>}
    </div>
  );
};

/** The chat's modes, switched from the dock. Read from Twitch when opened, as Twitch's own screens change them too. */
export const ChatModes = ({ ask, t, inline = false, panic, askPanic }: { ask: ModAsk; t: any; inline?: boolean; panic?: PanicState | null; askPanic?: PanicAsk }) => {
  const [open, setOpen] = useState(inline);
  const [modes, setModes] = useState<any>(null);
  const [said, setSaid] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    setSaid('');
    ask({ op: 'get-chat-settings' }).then(setModes).catch((err) => setSaid(refusalWords(t, err) || String(err?.message || err)));
    if (inline) return undefined;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open, ask, t, inline]);

  const set = async (patch: any) => {
    setSaid('');
    try { setModes(await ask({ op: 'chat-settings', settings: patch })); } catch (err: any) { setSaid(refusalWords(t, err) || String(err?.message || err)); }
  };
  const row = (label: string, on: boolean, flip: () => void, key: string) => (
    <button type="button" onClick={flip} className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-[11px] font-bold text-zinc-300 hover:bg-white/5" data-chat-mode={key} data-on={on ? 'on' : 'off'}>
      <span>{label}</span>
      <span className={`w-8 h-4 rounded-full relative transition-colors ${on ? 'bg-current-accent' : 'bg-zinc-700'}`}>
        <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${on ? 'left-4' : 'left-0.5'}`} />
      </span>
    </button>
  );

  return (
    <div ref={box} className="relative" data-chat-modes={inline ? 'inline' : 'button'}>
      {!inline && (
        <button type="button" onClick={() => setOpen((v) => !v)} title={t.chatModes || 'Chat modes'} className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10" data-chat-modes-open>
          <Shield size={13} />
        </button>
      )}
      {open && (
        <div className={inline ? 'py-1' : 'absolute right-0 bottom-full mb-2 z-50 w-60 rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden py-1'}>
          {askPanic && <div className="px-3 py-2"><PanicButton panic={panic} ask={askPanic} className="w-full" t={t} /></div>}
          <p className="px-3 py-1 text-[9px] font-black uppercase tracking-widest text-zinc-500">{t.chatModes || 'Chat modes'}</p>
          {!modes ? (
            <p className="px-3 py-2 text-[11px] text-zinc-500">{said || t.modsLoading || 'Loading…'}</p>
          ) : (
            <>
              {row(fill(t.chatModeSlow || 'Slow mode ({n} s)', { n: modes.slowSeconds || 30 }), Boolean(modes.slow), () => set({ slow: !modes.slow, slowSeconds: modes.slowSeconds || 30 }), 'slow')}
              {row(t.chatModeEmote || 'Emotes only', Boolean(modes.emoteOnly), () => set({ emoteOnly: !modes.emoteOnly }), 'emote')}
              {row(t.chatModeFollowers || 'Followers only', Boolean(modes.followersOnly), () => set({ followersOnly: !modes.followersOnly }), 'followers')}
              {row(t.chatModeSubs || 'Subscribers only', Boolean(modes.subscribersOnly), () => set({ subscribersOnly: !modes.subscribersOnly }), 'subscribers')}
            </>
          )}
          {modes && said && <p className="px-3 py-1.5 text-[10px] text-zinc-400 border-t border-zinc-800">{said}</p>}
          <BansHere ask={ask} t={t} />
        </div>
      )}
    </div>
  );
};

/** What AutoMod is holding back, newest first, to let through or not. Nothing on screen while it holds nothing. */
export const AutomodQueue = ({ held, ask, t }: { held: any[]; ask: ModAsk; t: any }) => {
  const [said, setSaid] = useState('');
  if (!held?.length) return null;
  const decide = async (h: any, allow: boolean) => {
    setSaid('');
    try { await ask({ op: 'automod', msgId: h.msgId, userId: h.userId, login: h.login, allow }); } catch (err: any) { setSaid(refusalWords(t, err) || String(err?.message || err)); }
  };
  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 space-y-1.5" data-automod>
      <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-amber-300">
        <ShieldAlert size={11} /> {fill(held.length === 1 ? (t.automodOne || 'AutoMod is holding 1 message') : (t.automodMany || 'AutoMod is holding {n} messages'), { n: held.length })}
      </p>
      {held.slice(0, 5).map((h) => (
        <div key={h.msgId} className="flex items-start gap-2 text-[11px]" data-automod-held={h.msgId}>
          <p className="flex-1 min-w-0 text-zinc-300 break-words"><span className="font-bold text-zinc-100">{h.name || h.login}:</span> {h.text}{h.reason ? <span className="text-zinc-500"> · {h.reason}</span> : null}</p>
          <button type="button" onClick={() => decide(h, true)} title={t.automodAllow || 'Let it through'} className="p-1 rounded-md text-emerald-400 hover:bg-emerald-500/10" data-automod-allow><Check size={13} /></button>
          <button type="button" onClick={() => decide(h, false)} title={t.automodDeny || 'Keep it out'} className="p-1 rounded-md text-rose-400 hover:bg-rose-500/10" data-automod-deny><X size={13} /></button>
        </div>
      ))}
      {said && <p className="text-[10px] text-zinc-400">{said}</p>}
    </div>
  );
};
