/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Who somebody is, from a tap on their name in the dock: what SimonSays keeps
 * about them (server/engine/profile-card.js viewerCard — when they were first
 * seen, the streams they came to and their streak, their messages, level,
 * points, what they gave, the giveaways they won, every account linked to
 * them) and their last lines in this dock, on any of those accounts.
 *
 * Two things to do from it: start a reply (what tapping a name did before the
 * card), and, for a Twitch line, a shoutout.
 *
 * Drawn on top of the page (a portal), so a dock that clips its panels does
 * not cut it off; a tap outside it or Escape closes it.
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AtSign, Megaphone, X } from 'lucide-react';
import { ChatMessage } from '../types';
import { PlatformMark } from './ChatMessageRow';
import { fill, refusalWords, shoutoutWords } from '../words';

const PLATFORM_NAMES: Record<string, string> = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', discord: 'Discord', kick: 'Kick' };
/** Their last lines shown, newest first. */
export const CARD_LINES = 5;

/** The account a line came from, as the history keys it: "twitch:1234". */
export const accountKey = (m: { platform?: string; userId?: string | null }) => (m.platform && m.userId ? `${m.platform}:${m.userId}` : '');

/** Their lines in this dock, newest first: on any account linked to them, or (no id to go by) the same name on the same platform. */
export function linesOf(chat: ChatMessage, all: ChatMessage[], keys: string[] = []): ChatMessage[] {
  const mine = new Set([...keys, accountKey(chat)].filter(Boolean));
  return all.filter((m) => !m.isEvent && (mine.size
    ? mine.has(accountKey(m))
    : m.platform === chat.platform && m.user === chat.user)).slice(0, CARD_LINES);
}

/** What they gave, only what there is, in the screen's words. */
export function supportWords(s: any = {}, t: any): string {
  const money = Object.entries(s?.superChat || {}).map(([cur, v]) => `${cur}${Number(v).toLocaleString()}`).join(' + ');
  return [
    s?.bits && fill(t.viewerCardBits || '{n} bits', { n: s.bits }),
    s?.subs && fill(t.viewerCardSubs || '{n} subs', { n: s.subs }),
    s?.gifted && fill(t.viewerCardGifted || '{n} gifted subs', { n: s.gifted }),
    s?.members && fill(t.viewerCardMembers || '{n} memberships', { n: s.members }),
    money && fill(t.viewerCardSuperChats || 'Super Chats {money}', { money }),
    s?.tiktokGifts && fill(t.viewerCardTiktokGifts || '{n} TikTok gifts', { n: s.tiktokGifts }),
  ].filter(Boolean).join(' · ');
}

interface Props {
  chat: ChatMessage;
  /** The dock's lines, newest first. */
  lines: ChatMessage[];
  /** profile_card { op: 'viewer' }. */
  ask: (payload: Record<string, any>) => Promise<any>;
  onMention: (name: string) => void;
  /** A Twitch shoutout, as the Events dock sends one. */
  shoutout: (login: string) => Promise<any>;
  onClose: () => void;
  language: string;
  t: any;
}

const Stat = ({ label, value, id }: { label: string; value: React.ReactNode; id: string }) => (
  <div className="rounded-lg bg-zinc-900/80 border border-zinc-800 px-2.5 py-1.5 min-w-0" data-viewer-card-stat={id}>
    <div className="text-[9px] font-black uppercase tracking-wider leading-tight text-zinc-500 break-words">{label}</div>
    <div className="text-sm font-extrabold text-zinc-100 truncate">{value}</div>
  </div>
);

export const ViewerCard = ({ chat, lines, ask, onMention, shoutout, onClose, language, t }: Props) => {
  const [p, setP] = useState<any>(null);
  const [failed, setFailed] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const lang = language === 'es' ? 'es' : 'en';

  useEffect(() => {
    let live = true;
    setP(null);
    setFailed('');
    setNote(null);
    ask({ platform: chat.platform, userId: chat.userId || null })
      .then((r) => { if (live) setP(r || { known: false }); })
      .catch((err) => { if (live) setFailed(refusalWords(t, err)); });
    return () => { live = false; };
  }, [chat.platform, chat.userId, chat.user]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const theirs = linesOf(chat, lines, p?.keys || []);
  const day = (at: number) => new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
  const time = (m: ChatMessage) => new Date(m.localAt || m.at || Date.now()).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  const gave = p?.known ? supportWords(p.support, t) : '';
  const login = chat.platform === 'twitch' ? (chat.login || (/^\w+$/.test(chat.user) ? chat.user.toLowerCase() : '')) : '';
  const avatar = chat.avatar || p?.avatar || '';

  const shout = async () => {
    setBusy(true);
    try { setNote(shoutoutWords(t, await shoutout(login))); } catch (err: any) { setNote({ ok: false, text: refusalWords(t, err) }); }
    setBusy(false);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9995] flex items-end sm:items-center justify-center bg-black/50 p-2" onClick={onClose} data-viewer-card-backdrop>
      <div role="dialog" aria-label={fill(t.viewerCardTitle || 'Who {name} is', { name: chat.user })}
        className="w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl p-3 flex flex-col gap-2.5"
        onClick={(e) => e.stopPropagation()} data-viewer-card={accountKey(chat) || chat.user}>
        <div className="flex items-center gap-2.5">
          {avatar ? <img src={avatar} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" /> : <div className="w-10 h-10 rounded-full bg-zinc-800 shrink-0" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <PlatformMark platform={chat.platform} size={13} />
              <span className="font-extrabold text-zinc-100 truncate">{chat.user}</span>
            </div>
            <div className="text-[10px] text-zinc-500 truncate" data-viewer-card-since>
              {p?.known && p.since ? fill(t.viewerCardSince || 'First seen {date}', { date: day(p.since) })
                : p && !p.known ? (t.viewerCardUnknown || 'Nothing kept about them yet.')
                  : failed ? '' : (t.viewerCardLoading || 'Looking them up…')}
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5" title={t.close || 'Close'} aria-label={t.close || 'Close'} data-viewer-card-close>
            <X size={16} />
          </button>
        </div>

        {failed && <p role="alert" className="text-[11px] font-bold text-red-400">{failed}</p>}

        {p?.known && (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              <Stat id="streams" label={t.viewerCardStreams || 'Streams'} value={p.streams} />
              <Stat id="streak" label={t.viewerCardStreak || 'Streak'} value={p.bestStreak > p.streak ? `${p.streak} (${fill(t.viewerCardBest || 'best {n}', { n: p.bestStreak })})` : p.streak} />
              <Stat id="messages" label={t.viewerCardMessages || 'Messages'} value={Number(p.messages || 0).toLocaleString(lang)} />
              <Stat id="level" label={t.viewerCardLevel || 'Level'} value={p.rank?.rank ? `${p.level} · #${p.rank.rank}` : p.level} />
              <Stat id="points" label={p.pointsName || t.viewerCardPoints || 'Points'} value={`${p.pointsEmoji ? `${p.pointsEmoji} ` : ''}${Number(p.points || 0).toLocaleString(lang)}`} />
              <Stat id="wins" label={t.viewerCardWins || 'Giveaways won'} value={p.wins || 0} />
            </div>
            {gave && <p className="text-[11px] text-zinc-300" data-viewer-card-support><span className="text-zinc-500">{t.viewerCardGave || 'Gave'}:</span> {gave}</p>}
            {p.accounts?.length > 1 && (
              <div className="flex flex-wrap gap-1.5" data-viewer-card-accounts>
                {p.accounts.map((a: any) => (
                  <span key={`${a.platform}-${a.name}`} className="inline-flex items-center gap-1 rounded-md bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300" title={PLATFORM_NAMES[a.platform] || a.platform}>
                    <PlatformMark platform={a.platform} size={10} /> {a.name}
                  </span>
                ))}
              </div>
            )}
          </>
        )}

        <div className="flex flex-col gap-1" data-viewer-card-lines>
          <div className="text-[9px] font-black uppercase tracking-widest text-zinc-500">{t.viewerCardLines || 'Their last lines here'}</div>
          {theirs.length ? theirs.map((m) => (
            <div key={m.id} className="flex gap-2 text-[11px] leading-snug" data-viewer-card-line>
              <span className="shrink-0 font-mono text-zinc-600">{time(m)}</span>
              {m.platform !== chat.platform && <PlatformMark platform={m.platform} size={10} />}
              <span className="text-zinc-300 break-words min-w-0">{m.msg}</span>
            </div>
          )) : <p className="text-[11px] text-zinc-600">{t.viewerCardNoLines || 'Nothing from them in this dock.'}</p>}
        </div>

        {note && <p role="status" className={`text-[11px] font-bold ${note.ok ? 'text-emerald-400' : 'text-red-400'}`} data-viewer-card-note>{note.text}</p>}

        <div className="flex gap-1.5">
          <button type="button" onClick={() => { onMention(chat.user); onClose(); }} data-viewer-card-mention
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-current-accent text-white px-3 py-2 text-[11px] font-black uppercase tracking-widest hover:brightness-110">
            <AtSign size={13} /> {t.viewerCardMention || 'Reply'}
          </button>
          {login && (
            <button type="button" onClick={shout} disabled={busy} data-viewer-card-shoutout
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 text-zinc-200 px-3 py-2 text-[11px] font-black uppercase tracking-widest hover:bg-white/5 disabled:opacity-50">
              <Megaphone size={13} /> {t.viewerCardShoutout || 'Shoutout'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
