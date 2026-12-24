/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * /perfil, /puntos and /tienda in Discord, on the Points screen: one switch,
 * and what to do when Discord does not let the bot have them
 * (server/engine/slash-commands.js). It takes effect at once, apart from the
 * screen's draft.
 */
import React, { useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, RefreshCw, TerminalSquare } from 'lucide-react';
import { botInviteUrl } from '../../shared/discord-invite.js';

interface Props {
  state?: { enabled: boolean; problem: string };
  control: (op: string, payload?: Record<string, any>) => Promise<any>;
  clientId?: string | null;
  botConnected: boolean;
  t: any;
}

const COMMANDS: [string, string, string][] = [
  ['/perfil', 'slashProfile', 'their profile as a picture'],
  ['/puntos', 'slashPoints', 'how many points they have'],
  ['/tienda', 'slashShop', 'the shop, with its buttons'],
];

export const SlashCommands = ({ state, control, clientId, botConnected, t }: Props) => {
  const [busy, setBusy] = useState(false);
  const on = state?.enabled === true;
  // Said while off too: switched off with Discord out of reach, they are still there.
  const problem = state?.problem || '';
  const invite = botInviteUrl(clientId);
  const run = async (op: string, payload?: Record<string, any>) => {
    setBusy(true);
    try { await control(op, payload); } catch { /* what went wrong is in the state */ } finally { setBusy(false); }
  };
  return (
    <div className="glass-panel rounded-3xl border border-zinc-800 p-6 space-y-4" data-slash-commands>
      <div className="flex items-center gap-3">
        <TerminalSquare size={16} className="text-[#8b95ff]" />
        <span className="text-[11px] font-black uppercase tracking-widest text-zinc-300 flex-1">{t.slashTitle || 'Slash commands in Discord'}</span>
        {busy && <Loader2 size={13} className="animate-spin text-zinc-500" />}
        <button
          type="button" role="switch" aria-checked={on} aria-label={t.slashTitle || 'Slash commands in Discord'} disabled={busy}
          onClick={() => run('settings', { settings: { enabled: !on } })}
          className={`w-12 h-7 rounded-full p-1 transition-colors disabled:opacity-60 ${on ? 'bg-current-accent' : 'bg-zinc-700'}`} data-slash-toggle
        >
          <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${on ? 'translate-x-5' : ''}`} />
        </button>
      </div>
      <p className="text-[11px] text-zinc-500 leading-relaxed">{t.slashHint || 'Anybody in your server types / and picks one, in any channel. Only they see the answer, in Spanish or English as their Discord is. Everybody sees the commands in the list while this is on.'}</p>
      <ul className="text-[11px] text-zinc-400 space-y-1">
        {COMMANDS.map(([name, key, fallback]) => (
          <li key={name}><code className="text-zinc-200 font-mono">{name}</code> · {t[key] || fallback}</li>
        ))}
      </ul>
      {on && !botConnected && <p className="text-[11px] text-amber-400">{t.slashNoBot || 'The bot is not connected. They are added when it is.'}</p>}
      {problem && botConnected && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2" data-slash-problem={problem}>
          <p className="text-[11px] text-amber-300 flex items-start gap-2"><AlertTriangle size={13} className="shrink-0 mt-0.5" /> {problem === 'not_allowed'
            ? (t.slashNotAllowed || 'Discord does not let the bot add commands in this server. Open the bot\'s link, choose your server and authorise it again, then try again here.')
            : (t.slashFailed || 'Discord could not be asked just now. Try again in a moment.')}</p>
          <div className="flex gap-2 flex-wrap">
            {problem === 'not_allowed' && invite && (
              <a href={invite} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#5865F2]/60 text-[#aab4ff] text-[10px] font-bold hover:bg-[#5865F2]/10" data-slash-invite><ExternalLink size={11} /> {t.botLinkAgain || 'Open the bot\'s link'}</a>
            )}
            <button onClick={() => run('retry')} disabled={busy} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-[10px] font-bold text-zinc-300 hover:text-white disabled:opacity-40" data-slash-retry><RefreshCw size={11} /> {t.slashRetry || 'Try again'}</button>
          </div>
        </div>
      )}
    </div>
  );
};
