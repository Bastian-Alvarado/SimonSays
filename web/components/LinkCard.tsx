/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A link somebody wrote in chat, looked at before it is opened: the site it
 * really goes to, the whole address, and who sent it. Nothing is fetched from
 * it to show this; opening it is a press of its own.
 */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, ExternalLink, X } from 'lucide-react';
import { fill } from '../words';

export interface ChatLink { href: string; host: string; from: string }

export const LinkCard = ({ link, onClose, t }: { link: ChatLink; onClose: () => void; t: any }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Only on a secure page (https, or this computer): elsewhere the address is there to select.
  const canCopy = Boolean(navigator.clipboard && window.isSecureContext);
  const key = 'flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-[11px] font-black uppercase tracking-widest';
  return createPortal(
    <div className="fixed inset-0 z-[9995] flex items-end sm:items-center justify-center bg-black/50 p-2" onClick={onClose} data-link-card-backdrop>
      <div role="dialog" aria-label={t.linkCardTitle} onClick={(e) => e.stopPropagation()} data-link-card={link.host}
        className="w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl p-3 flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <p className="flex-1 min-w-0 text-[11px] font-bold text-zinc-400">{t.linkCardTitle}</p>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5" title={t.close || 'Close'} aria-label={t.close || 'Close'}><X size={16} /></button>
        </div>
        <p className="text-base font-extrabold text-zinc-100 break-all" data-link-card-host>{link.host}</p>
        <p className="max-h-24 overflow-y-auto text-[11px] text-zinc-400 break-all select-text">{link.href}</p>
        <p className="text-[11px] text-zinc-500 leading-snug">{fill(t.linkCardFrom, { name: link.from })}</p>
        <div className="flex gap-1.5">
          {/* Opened in the browser, told nothing about where it came from. */}
          <a href={link.href} target="_blank" rel="noopener noreferrer nofollow" onClick={onClose} className={`${key} bg-current-accent text-white hover:brightness-110`} data-link-card-open><ExternalLink size={13} /> {t.linkCardOpen}</a>
          {canCopy && <button type="button" onClick={() => navigator.clipboard.writeText(link.href).then(() => setCopied(true)).catch(() => {})} className={`${key} border border-zinc-700 text-zinc-200 hover:bg-white/5`} data-link-card-copy><Copy size={13} /> {copied ? t.linkCardCopied : t.linkCardCopy}</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
};
