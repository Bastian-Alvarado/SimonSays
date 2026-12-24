/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The Discord check, on the Discord card of Connections: one button, then
 * what is wrong — which feature, what is missing, how to put it right, and a
 * way to its screen — and what works (server/engine/discord-check.js). It
 * only looks: nothing is posted or changed.
 */
import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, ExternalLink, Info, Loader2, Stethoscope } from 'lucide-react';
import { botInviteUrl } from '../../shared/discord-invite.js';
import { fill, refusalWords } from '../words';

interface Problem { feature: string; name: string; view: string; level: 'fix' | 'look'; code: string; channel?: string; perms?: string[]; roles?: string[]; n?: number; mine?: string }
interface Result { at: number; server: string; stopped: { code: string } | null; problems: Problem[]; working: { feature: string; view: string }[]; unused: { feature: string; view: string }[] }
interface Props { check: () => Promise<Result>; open?: (view: string) => void; clientId?: string | null; t: any }

const FEATURES: Record<string, string> = {
  bot: 'The bot', chat: 'Discord chat in the dock', relay: 'Chat relay', announce: 'Go-live post', liveDms: 'Private go-live messages', highlights: 'Highlights',
  scheduleEvents: 'Discord events from your schedule', giveaway: 'Giveaways', requests: 'Game requests', shop: 'Points shop', slash: 'Slash commands', questions: 'Questions from Discord',
  modLog: 'Mod log', welcome: 'Welcome', goodbye: 'Goodbye', boost: 'Boost post', ban: 'Ban post', testChannel: 'Test channel', pages: 'Discord page', reactionMenus: 'Reaction menu',
  buttonMenus: 'Button menu', roleSync: 'Roles for linked accounts', loyalty: 'Loyalty roles', levels: 'Level roles and posts', voice: 'Voice call overlay', actions: 'Action',
};
const PERMS: Record<string, string> = {
  view: 'View Channel', send: 'Send Messages', embed: 'Embed Links', files: 'Attach Files', history: 'Read Message History', react: 'Add Reactions', mention: 'Mention Everyone',
  manageMessages: 'Manage Messages', connect: 'Connect', manageRoles: 'Manage Roles', manageEvents: 'Manage Events', createEvents: 'Create Events', ban: 'Ban Members', timeout: 'Timeout Members', audit: 'View Audit Log',
};
const PROBLEMS: Record<string, string> = {
  no_channel: 'It is on, with no channel chosen, so it posts nothing.',
  channel_gone: 'Its channel is not in the server any more, or the bot cannot see it. Choose another one.',
  channel_kind: '#{channel} is not a text channel. Choose one the bot can write in.',
  channel_perms: 'In #{channel} the bot is missing: {perms}. Give it to the bot\'s role in that channel\'s settings, under Permissions.',
  server_perms: 'The bot is missing in the server: {perms}. Open the bot\'s link and authorise it again, or give it to the bot\'s role in Server Settings.',
  post_gone: 'Its post in #{channel} was deleted in Discord. Post it again.',
  role_gone: 'A role it uses is not in the server any more{roles}. Choose another one.',
  role_managed: 'Discord does not let anybody give this role by hand: {roles}. Choose another one.',
  role_above: 'The bot cannot give a role that is not under its own: {roles}. In Server Settings, Roles, drag "{mine}" above it.',
  not_posted: 'It is not posted in Discord right now, so nobody can use it. Post it from its screen.',
  webhook_gone: 'The webhook in one of its steps does not exist any more. Make a new one in Discord and paste it.',
  slash: 'Discord did not take the commands. Its panel says what to do.',
  intents: 'Discord refused the bot. In the Developer Portal, on its Bot page, switch on Server Members Intent and Message Content Intent.',
  not_listening: 'The bot is not connected right now, so it hears nothing. It keeps trying by itself.',
};
const STOPPED: Record<string, string> = {
  no_token: 'There is no bot token yet. The setup steps are in Guides, under Discord.',
  token: 'Discord does not accept the bot token. Copy a new one from the Developer Portal, on the Bot page, and save it above.',
  offline: 'Discord did not answer. Try again in a moment.',
  no_server: 'No server is chosen yet. Choose it above.',
  not_in_server: 'The bot is not in the server you chose. Invite it with the button above.',
};
const pascal = (s: string) => s.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');

export const DiscordCheck = ({ check, open, clientId, t }: Props) => {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState('');
  const run = async () => {
    setBusy(true); setFailed('');
    try { setResult(await check()); } catch (err: any) { setResult(null); setFailed(refusalWords(t, err) || String(err?.message || err)); } finally { setBusy(false); }
  };
  const feature = (id: string) => t[`dcFeature_${id}`] || FEATURES[id] || id;
  const list = (items: string[]) => items.join(', ');
  const words = (p: Problem) => fill(t[`dcProblem${pascal(p.code)}`] || PROBLEMS[p.code] || p.code, {
    channel: p.channel || '', mine: p.mine || '',
    perms: list((p.perms || []).map((k) => t[`dcPerm_${k}`] || PERMS[k] || k)),
    // A role that is gone may have left no name behind.
    roles: p.code === 'role_gone' ? (p.roles?.length ? ` (${list(p.roles)})` : '') : list(p.roles || []),
  });
  const invite = botInviteUrl(clientId);
  const fixes = result?.problems.filter((p) => p.level === 'fix').length || 0;
  return (
    <div className="pt-4 border-t border-zinc-800 space-y-3 text-left relative z-10" data-discord-check={busy ? 'busy' : result ? 'done' : 'idle'}>
      <button onClick={run} disabled={busy} className="w-full flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-zinc-200 hover:text-white hover:border-zinc-500 disabled:opacity-60" data-discord-check-run>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Stethoscope size={14} />} {busy ? (t.dcChecking || 'Checking…') : (t.dcRun || 'Check my Discord')}
      </button>
      {!result && !failed && <p className="text-[10px] text-zinc-600">{t.dcHint || 'Looks at the bot\'s permissions and at every channel, role and post your features use, and says what to fix. It posts and changes nothing.'}</p>}
      {failed && <p className="text-[11px] text-rose-300" role="alert">{failed}</p>}
      {result && !busy && (
        <div className="space-y-3" role="status" data-discord-check-result={result.stopped ? result.stopped.code : fixes}>
          {result.stopped ? (
            <p className="text-[11px] text-amber-300 flex items-start gap-2"><AlertTriangle size={13} className="shrink-0 mt-0.5" /> {t[`dcStopped${pascal(result.stopped.code)}`] || STOPPED[result.stopped.code]}</p>
          ) : (
            <p className={`text-xs font-bold flex items-start gap-2 ${fixes ? 'text-amber-300' : 'text-emerald-400'}`}>
              {fixes ? <AlertTriangle size={14} className="shrink-0 mt-0.5" /> : <CheckCircle2 size={14} className="shrink-0 mt-0.5" />}
              {fill(fixes === 0 ? (t.dcAllGood || 'Everything you use works in {server}.') : fixes === 1 ? (t.dcOneFix || 'One thing to fix in {server}.') : (t.dcFixes || '{n} things to fix in {server}.'), { n: fixes, server: result.server || 'Discord' })}
            </p>
          )}
          {result.problems.length > 0 && (
            <ul className="space-y-2">
              {result.problems.map((p, i) => (
                <li key={`${p.feature}-${p.name}-${p.code}-${i}`} className={`rounded-xl border p-3 space-y-2 ${p.level === 'fix' ? 'border-amber-500/30 bg-amber-500/5' : 'border-zinc-800 bg-zinc-900/50'}`} data-discord-problem={`${p.feature}:${p.code}`}>
                  <div className="text-[11px] font-bold text-white flex items-center gap-1.5 break-words">{p.level === 'look' && <Info size={12} className="text-zinc-400 shrink-0" />}{feature(p.feature)}{p.name ? ` · ${p.name}` : ''}</div>
                  <p className="text-[11px] text-zinc-300 leading-relaxed break-words">{words(p)}{p.level === 'look' && p.code !== 'not_posted' && <> <span className="text-zinc-500">{t.dcWorksWithout || 'It works, but not all of it.'}</span></>}</p>
                  <div className="flex flex-wrap gap-2">
                    {p.code === 'server_perms' && invite && <a href={invite} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#5865F2]/60 text-[#aab4ff] text-[10px] font-bold"><ExternalLink size={11} /> {t.botLinkAgain || 'Open the bot\'s link'}</a>}
                    {open && p.view !== 'gallery' && <button onClick={() => open(p.view)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-700 text-zinc-200 text-[10px] font-bold hover:text-white" data-discord-check-open={p.view}>{t.dcOpen || 'Open its screen'} <ArrowRight size={11} /></button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {result.working.length > 0 && <p className="text-[11px] text-zinc-400 leading-relaxed" data-discord-check-working><span className="text-emerald-400 font-bold">{t.dcWorking || 'Working:'}</span> {list(result.working.map((f) => feature(f.feature)))}</p>}
          {result.unused.length > 0 && <p className="text-[10px] text-zinc-600 leading-relaxed" data-discord-check-unused>{t.dcUnused || 'Not in use:'} {list(result.unused.map((f) => feature(f.feature)))}</p>}
        </div>
      )}
    </div>
  );
};
