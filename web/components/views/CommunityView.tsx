/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The Community page screen (4.0.0): the viewers' own page, a program of its
 * own on a port of its own (server/engine/community.js).
 *
 * The streamer's part: on or off, its address and port, how viewers sign in,
 * and the setup steps that make it reachable — a Cloudflare tunnel, and the
 * page's address added to the Twitch and Discord apps. A moderator's part:
 * who is signed in, signing one out, turning one away and letting them back.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Globe2, Users, Ban, Undo2, LogOut, ExternalLink, Loader2, Check, AlertTriangle, BookOpen } from 'lucide-react';
import { Button } from '../Button';
import { Switch } from '../ChatSettingParts';
import { fill, refusalWords } from '../../words';

interface Settings { enabled: boolean; port: number; address: string; home: string; turnAway: { bans: boolean }; signIn: { twitch: boolean; discord: boolean; code: boolean; comment: boolean }; shows: { recap: boolean; board: boolean; commands: boolean; requests: boolean; badges: boolean }; announce: { badges: boolean } }
interface State { settings: Settings; status: 'off' | 'starting' | 'open' | 'failed'; error: string; port: number; dashboardPort: number; ready: { twitch: boolean; discord: boolean; code: boolean; comment: boolean }; signedIn: number }
interface Viewer { platform: string; id: string; name: string; ways: string[]; devices: number; since: number; last: number }
interface Blocked { platform: string; id: string; name: string; at: number; from?: 'ban' }

const PLATFORM: Record<string, string> = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', discord: 'Discord' };

interface Props {
  /** C2S.COMMUNITY: { op: 'state' | 'set' | 'viewers' | 'signout' | 'block' | 'unblock', … }. */
  ask: (payload: any) => Promise<any>;
  /** A moderator: the viewers, not the settings. */
  isMod: boolean;
  language: string;
  light: boolean;
  openConnections: () => void;
  t: any;
}

export const CommunityView = ({ ask, isMod, language, light, openConnections, t }: Props) => {
  const [state, setState] = useState<State | null>(null);
  const [people, setPeople] = useState<{ signedIn: Viewer[]; blocked: Blocked[] }>({ signedIn: [], blocked: [] });
  const [address, setAddress] = useState('');
  const [port, setPort] = useState('');
  const [home, setHome] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  // The actions are new on every change of the snapshot, each chat message among them: kept in a ref,
  // or a busy chat would ask for all of this again with every message.
  const asking = useRef(ask);
  asking.current = ask;
  const words = useRef(t);
  words.current = t;
  const load = useCallback(async () => {
    try {
      const [s, v] = await Promise.all([isMod ? null : asking.current({ op: 'state' }), asking.current({ op: 'viewers' })]);
      if (s) setState(s);
      setPeople(v);
    } catch (err: any) { setNote(refusalWords(words.current, err)); }
  }, [isMod]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [load]);
  // The fields start from what is saved, and are left alone while being typed in.
  useEffect(() => {
    if (!state) return;
    setAddress((a) => (busy === 'typing' ? a : state.settings.address));
    setPort((p) => (busy === 'typing' ? p : String(state.settings.port)));
    setHome((h) => (busy === 'typing' ? h : state.settings.home || ''));
  }, [state?.settings.address, state?.settings.port, state?.settings.home]);

  const set = async (settings: Partial<Omit<Settings, 'signIn' | 'shows'>> & { signIn?: Partial<Settings['signIn']>; shows?: Partial<Settings['shows']> }, what = 'set') => {
    setBusy(what); setNote('');
    try { setState(await ask({ op: 'set', settings })); } catch (err: any) { setNote(refusalWords(t, err)); } finally { setBusy(''); }
  };
  const act = async (op: 'signout' | 'block' | 'unblock', v: { platform: string; id: string; name?: string }) => {
    if (op === 'block' && !window.confirm(fill(t.communityBlockConfirm || 'Turn {name} away from the community page? They are signed out everywhere and cannot sign in again until you let them back.', { name: v.name || PLATFORM[v.platform] }))) return;
    setBusy(`${op}:${v.platform}:${v.id}`); setNote('');
    try { setPeople(await ask({ op, platform: v.platform, id: v.id, name: v.name || '' })); load(); } catch (err: any) { setNote(refusalWords(t, err)); } finally { setBusy(''); }
  };

  const card = `rounded-3xl border p-5 ${light ? 'bg-zinc-50 border-zinc-200' : 'bg-zinc-900/50 border-zinc-800'}`;
  const heading = `text-sm font-black uppercase tracking-widest ${light ? 'text-zinc-800' : 'text-zinc-200'}`;
  const muted = light ? 'text-zinc-600' : 'text-zinc-400';
  const box = `w-full ${light ? 'bg-white border-zinc-300 text-zinc-900' : 'bg-zinc-950 border-zinc-800 text-white'} border rounded-xl px-4 py-2 text-sm focus:border-current-accent outline-none`;
  const day = (at: number) => new Date(at).toLocaleDateString(language, { day: 'numeric', month: 'short' });
  const wayName = (w: string) => (w === 'code' ? (t.communityWayCodeShort || 'With a code') : PLATFORM[w] || w);

  const s = state?.settings;
  // Only where the dashboard itself is open on that computer: elsewhere "localhost" is the wrong computer.
  const here = s && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) ? `http://localhost:${s.port}/` : '';
  const out = s?.address ? `https://${s.address}/` : '';
  const status = !state ? null : state.status === 'open'
    ? { tone: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/5', icon: <Check size={14} />, text: fill(t.communityOpen || 'Open on port {port}', { port: state.port }) }
    : state.status === 'starting' ? { tone: 'text-zinc-300 border-zinc-500/30', icon: <Loader2 size={14} className="animate-spin" />, text: t.communityStarting || 'Starting…' }
      : state.status === 'failed' ? { tone: 'text-amber-300 border-amber-500/30 bg-amber-500/5', icon: <AlertTriangle size={14} />, text: state.error === 'port_taken' ? fill(t.communityPortTaken || 'Port {port} is used by another program. Pick another port.', { port: s?.port }) : state.error === 'node_too_old' ? (t.communityNodeOld || 'This copy’s Node.js is too old to run the page locked down. Update Node.js to 22.13 or newer.') : (t.communityFailed || 'It stopped. Trying again by itself.') }
        : { tone: `${muted} border-zinc-500/30`, icon: null, text: t.communityOff || 'Off' };
  const portChanged = s && (address.trim() !== s.address || port.trim() !== String(s.port) || home.trim() !== (s.home || ''));

  return (
    <div className="animate-fade-in space-y-6 pb-20" data-community>
      <section className={card}>
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <Globe2 className="text-current-accent" />
          <h3 className="text-xl font-extrabold uppercase tracking-tight flex-1">{t.communityNav || 'Community page'}</h3>
          {status && <span className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${status.tone}`} data-community-status={state?.status}>{status.icon}{status.text}</span>}
        </div>
        <p className={`text-xs leading-relaxed max-w-3xl ${muted}`}>
          {t.communityIntro || 'A page of your own for viewers: they sign in with Twitch, Discord or a code typed in chat, then see their level, points and streak, vote in polls, enter giveaways, spend points in the shop and send questions. It is a separate program on a port of its own, and it can only ask SimonSays for what is meant for viewers.'}
        </p>

        {s && !isMod && (
          <div className="mt-5 space-y-5 max-w-2xl">
            <Switch label={t.communityEnabled || 'Community page on'} on={s.enabled} onChange={(on) => set({ enabled: on }, 'enabled')} />
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <label className="space-y-1">
                <span className="text-[10px] text-zinc-500 font-extrabold uppercase tracking-widest">{t.communityAddress || 'Address'}</span>
                <input value={address} onChange={(e) => { setBusy('typing'); setAddress(e.target.value); }} onBlur={() => setBusy((b) => (b === 'typing' ? '' : b))} placeholder="community.example.com" className={box} data-community-address />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-zinc-500 font-extrabold uppercase tracking-widest">{t.communityPort || 'Port'}</span>
                <input value={port} inputMode="numeric" onChange={(e) => { setBusy('typing'); setPort(e.target.value); }} onBlur={() => setBusy((b) => (b === 'typing' ? '' : b))} className={box} data-community-port />
              </label>
            </div>
            <p className={`text-[11px] ${muted}`}>{fill(t.communityAddressHint || 'The address viewers open, from your Cloudflare tunnel (see the setup steps below). The port is any free one from 1024 to 65535, except the dashboard’s ({port}).', { port: state?.dashboardPort })}</p>
            <label className="block space-y-1">
              <span className="text-[10px] text-zinc-500 font-extrabold uppercase tracking-widest">{t.communityHome || 'Your links page (optional)'}</span>
              <input value={home} onChange={(e) => { setBusy('typing'); setHome(e.target.value); }} onBlur={() => setBusy((b) => (b === 'typing' ? '' : b))} placeholder="https://example.com" className={box} data-community-home />
              <span className={`block text-[11px] ${muted}`}>{t.communityHomeHint || 'A link back to it shows at the top of the community page.'}</span>
            </label>
            {portChanged && (
              <Button size="sm" onClick={() => set({ address: address.trim(), port: Number(port), home: home.trim() }, 'address')} disabled={busy === 'address'} data-community-save>
                {t.communitySave || 'Save'}
              </Button>
            )}

            <div className="space-y-3">
              <h4 className={heading}>{t.communityWays || 'How viewers sign in'}</h4>
              <Switch label={t.communityWayTwitch || 'With Twitch'} on={s.signIn.twitch} onChange={(on) => set({ signIn: { twitch: on } }, 'ways')} />
              {s.signIn.twitch && !state!.ready.twitch && <p className="text-[11px] text-amber-300">{t.communityNeedsTwitch || 'Needs your Twitch app’s Client ID, in Connections.'}</p>}
              <Switch label={t.communityWayDiscord || 'With Discord'} on={s.signIn.discord} onChange={(on) => set({ signIn: { discord: on } }, 'ways')} />
              {s.signIn.discord && !state!.ready.discord && <p className="text-[11px] text-amber-300">{t.communityNeedsDiscord || 'Needs your Discord app’s Client ID and Client Secret, in Connections.'}</p>}
              <Switch label={t.communityWayCode || 'With a code typed in chat (YouTube, TikTok, Twitch, Discord)'} on={s.signIn.code} onChange={(on) => set({ signIn: { code: on } }, 'ways')} />
              {s.signIn.code && <Switch label={t.communityWayComment || 'With that code as a comment on your latest YouTube video, when there is no stream'} on={s.signIn.comment} onChange={(on) => set({ signIn: { comment: on } }, 'ways')} />}
              {s.signIn.code && s.signIn.comment && (state!.ready.comment
                ? <p className={`text-[11px] ${muted}`}>{t.communityWayCommentHint || 'Viewers leave it on your newest public video with comments on. SimonSays looks for it only while somebody is waiting on the page, and uses at most 1,000 of YouTube’s 10,000 units a day.'}</p>
                : <p className="text-[11px] text-amber-300" data-community-needs-youtube>{t.communityNeedsYouTube || 'Needs YouTube signed in, in Connections.'}</p>)}
              <p className={`text-[11px] ${muted}`}>{t.communityWaysHint || 'Turning a way off signs out everybody who came in by it. In chat, !signout ends every sign-in of whoever types it.'}</p>
              {((s.signIn.twitch && !state!.ready.twitch) || (s.signIn.discord && !state!.ready.discord)) && <Button size="sm" variant="secondary" onClick={openConnections}>{t.communityOpenConnections || 'Open Connections'}</Button>}
            </div>

            <div className="space-y-3" data-community-shows>
              <h4 className={heading}>{t.communityShows || 'What the page shows'}</h4>
              <Switch label={t.communityShowRecap || 'Last stream'} on={s.shows.recap} onChange={(on) => set({ shows: { recap: on } }, 'shows')} />
              <p className={`text-[11px] ${muted}`}>{t.communityShowRecapHint || 'What your last stream was: its title, games, length, the VOD, the most watched clips and the songs. No names of who was there and no viewer numbers. Streams under 10 minutes are skipped.'}</p>
              <Switch label={t.communityShowBoard || 'Leaderboard'} on={s.shows.board} onChange={(on) => set({ shows: { board: on } }, 'shows')} />
              <p className={`text-[11px] ${muted}`}>{t.communityShowBoardHint || 'The top 10 by level, points and streams in a row, by name, for anybody who opens the page. You and your bot are left out, and so is anybody you turned away. A viewer who signs in can hide themselves.'}</p>
              <Switch label={t.communityShowCommands || 'Commands'} on={s.shows.commands} onChange={(on) => set({ shows: { commands: on } }, 'shows')} />
              <p className={`text-[11px] ${muted}`}>{t.communityShowCommandsHint || 'What viewers can type in chat. Commands only for moderators, turned off or without an action are left out. Edit a command to say what it does or leave it out.'}</p>
              <Switch label={t.communityShowRequests || 'Game requests'} on={s.shows.requests} onChange={(on) => set({ shows: { requests: on } }, 'shows')} />
              <p className={`text-[11px] ${muted}`}>{t.communityShowRequestsHint || 'The 10 most voted posts of your Discord requests channel that are still to be played, for anybody who opens the page, without who asked. Off, nobody can request or vote from the page either.'}</p>
              <Switch label={t.communityShowBadges || 'Achievements'} on={s.shows.badges} onChange={(on) => set({ shows: { badges: on } }, 'shows')} />
              <p className={`text-[11px] ${muted}`}>{t.communityShowBadgesHint || 'On each viewer’s own card, for streams, streaks, messages, level, giveaways won and more. Only they see the whole list.'}</p>
              {s.shows.badges && (
                <div className="space-y-2 pl-4" data-community-announce>
                  <Switch label={t.communityAnnounceBadges || 'Announce new achievements in chat'} on={s.announce.badges} onChange={(on) => set({ announce: { badges: on } }, 'shows')} />
                  <p className={`text-[11px] ${muted}`}>{t.communityAnnounceBadgesHint || 'While you are live, in the chat of whoever earned it: at most one line a minute, and one every 5 minutes on YouTube, where each line uses some of the daily allowance. Viewers who hid themselves from the leaderboard are never named. For an alert on stream, use “Earned an achievement” on the Alerts screen.'}</p>
                </div>
              )}
            </div>

            {s.enabled && (
              <div className="flex flex-wrap gap-3 text-xs">
                {here && <a href={here} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-bold text-current-accent hover:underline" data-community-here><ExternalLink size={12} /> {t.communityOpenHere || 'Open on this computer'}</a>}
                {out && <a href={out} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-bold text-current-accent hover:underline" data-community-out><ExternalLink size={12} /> {out}</a>}
              </div>
            )}
          </div>
        )}
        {note && <p className="mt-4 text-xs text-rose-400" data-community-refused>{note}</p>}
      </section>

      {/* ------------------------------------------------ setting it up */}
      {s && !isMod && (
        <section className={card} data-community-steps>
          <div className="flex items-center gap-2 mb-4">
            <BookOpen size={16} className="text-current-accent" />
            <h4 className={heading}>{t.communitySteps || 'Setup steps'}</h4>
          </div>
          <ol className={`list-decimal pl-5 space-y-3 text-xs leading-relaxed max-w-3xl ${muted}`}>
            <li>{fill(t.communityStepTunnel || 'In Cloudflare Zero Trust → Networks → Tunnels, open the tunnel this computer runs and add a public hostname, for example community.yourdomain.com, with the service http://localhost:{port}. Without it, only this computer can open the page. It must be a hostname of its own, not the dashboard’s.', { port: s.port })}</li>
            <li>{t.communityStepAddress || 'Type that hostname in Address above and save.'}</li>
            <li>{fill(t.communityStepTwitch || 'For Twitch sign-in: in dev.twitch.tv → Your Console → Applications, open your app and add {url} under OAuth Redirect URLs.', { url: out || 'https://community.yourdomain.com/' })}</li>
            <li>{fill(t.communityStepDiscord || 'For Discord sign-in: in discord.com/developers → your app → OAuth2, add {url} under Redirects. The Client Secret must be in Connections.', { url: out || 'https://community.yourdomain.com/' })}</li>
            <li>{t.communityStepTell || 'Share the address with your viewers. On YouTube and TikTok they sign in by typing the code the page shows, like !signin ABC-123 (or !entrar in Spanish). With no stream on, YouTube viewers can leave it as a comment on your latest video.'}</li>
          </ol>
          <p className={`mt-4 text-[11px] ${muted}`}>{t.communityStepPrivacy || 'The page keeps only who is signed in, for 30 days (7 for a code), and who asked to be left out of the leaderboard. Only the leaderboard shows other viewers’ names, never their accounts, and viewers can see and end their own sign-ins on it.'}</p>
        </section>
      )}

      {/* ------------------------------------------------ who is signed in */}
      <section className={card} data-community-viewers>
        <div className="flex items-center gap-2 mb-4">
          <Users size={16} className="text-current-accent" />
          <h4 className={`${heading} flex-1`}>{t.communitySignedIn || 'Signed in now'}</h4>
          <span className={`text-xs font-bold ${muted}`}>{people.signedIn.length}</span>
        </div>
        {people.signedIn.length === 0 ? (
          <p className={`text-xs ${muted}`} data-community-nobody>{t.communityNobody || 'Nobody is signed in to the page.'}</p>
        ) : (
          <ul className={`divide-y rounded-2xl border max-h-96 overflow-y-auto ${light ? 'divide-zinc-200 border-zinc-200' : 'divide-white/5 border-white/10'}`}>
            {people.signedIn.map((v) => (
              <li key={`${v.platform}:${v.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5" data-community-viewer={`${v.platform}:${v.id}`}>
                <span className="text-sm font-bold min-w-[8rem]">{v.name || PLATFORM[v.platform]}</span>
                <span className={`text-xs flex-1 min-w-[10rem] ${muted}`}>
                  {PLATFORM[v.platform] || v.platform} · {v.ways.map(wayName).join(', ')} · {fill(t.communitySince || 'since {date}', { date: day(v.since) })}{v.devices > 1 ? ` · ${fill(t.communityDevices || '{count} devices', { count: v.devices })}` : ''}
                </span>
                <button onClick={() => act('signout', v)} disabled={!!busy} className="text-xs font-bold text-current-accent hover:underline flex items-center gap-1 disabled:opacity-40" data-community-signout><LogOut size={12} /> {t.communitySignOut || 'Sign out'}</button>
                <button onClick={() => act('block', v)} disabled={!!busy} className="text-xs font-bold text-rose-400 hover:underline flex items-center gap-1 disabled:opacity-40" data-community-block><Ban size={12} /> {t.communityBlock || 'Turn away'}</button>
              </li>
            ))}
          </ul>
        )}

        {s && !isMod && (
          <div className="mt-6 space-y-2" data-community-bans>
            <Switch label={t.communityBans || 'Turn away whoever is banned in chat'} on={s.turnAway.bans} onChange={(on) => set({ turnAway: { bans: on } }, 'shows')} />
            <p className={`text-[11px] max-w-3xl ${muted}`}>{t.communityBansHint || 'A ban on Twitch, on your Discord server or in a YouTube live chat also closes this page to them, on every account they have linked. When a Twitch or Discord ban is lifted they can come back in, and you can let anybody back in from this list. Timeouts do not count, and TikTok does not tell the app about bans.'}</p>
          </div>
        )}

        {people.blocked.length > 0 && (
          <div className="mt-6" data-community-blocked>
            <h4 className={`${heading} mb-3`}>{t.communityBlocked || 'Turned away'}</h4>
            <ul className={`divide-y rounded-2xl border ${light ? 'divide-zinc-200 border-zinc-200' : 'divide-white/5 border-white/10'}`}>
              {people.blocked.map((b) => (
                <li key={`${b.platform}:${b.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                  <span className="text-sm font-bold min-w-[8rem]">{b.name || PLATFORM[b.platform]}</span>
                  <span className={`text-xs flex-1 ${muted}`}>{PLATFORM[b.platform] || b.platform} · {b.from === 'ban' ? `${t.communityBanned || 'banned in chat'} · ` : ''}{day(b.at)}</span>
                  <button onClick={() => act('unblock', b)} disabled={!!busy} className="text-xs font-bold text-current-accent hover:underline flex items-center gap-1 disabled:opacity-40" data-community-unblock><Undo2 size={12} /> {t.communityUnblock || 'Let back in'}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
};
