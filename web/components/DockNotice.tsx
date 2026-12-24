/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What the docks say when something stopped: the server is out of reach, or a
 * platform that was on is not any more. A dock that has lost the server looks
 * like a quiet chat, so without this nobody would know.
 */
import React, { useEffect, useState } from 'react';
import { Loader2, WifiOff, X } from 'lucide-react';
import { fill } from '../words';
import { LINK_NOTICE_AFTER_MS } from './LinkNotice';

interface Props {
  /** Whether the page can reach the server. */
  connected: boolean;
  /** The platforms that were on in this visit and are off now, by name. */
  dropped: string[];
  className?: string;
  t: any;
}

export const DockNotice = ({ connected, dropped, className = 'mt-2', t }: Props) => {
  // A moment first, so a blip or the page loading says nothing.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (connected) { setOffline(false); return undefined; }
    const timer = setTimeout(() => setOffline(true), LINK_NOTICE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [connected]);
  // Hidden by hand, until something else drops or the same one does it again.
  const names = dropped.join(', ');
  const [hidden, setHidden] = useState<string[]>([]);
  // One that came back is no longer hidden, so it is said if it drops again.
  useEffect(() => { setHidden((was) => was.filter((n) => dropped.includes(n))); }, [names]);

  if (!offline && dropped.every((n) => hidden.includes(n))) return null;
  return (
    <div className={className}><div role="status" className="rounded-lg border border-amber-400/50 bg-amber-400/10 px-2 py-1.5 flex items-center gap-2 text-[11px] font-bold text-amber-300" data-dock-notice={offline ? 'offline' : 'dropped'}>
      {offline ? <Loader2 size={14} className="shrink-0 animate-spin" /> : <WifiOff size={14} className="shrink-0" />}
      <span className="flex-1 min-w-0 leading-snug">{offline ? t.dockOffline : fill(t.navDropped, { names })}</span>
      {!offline && <button type="button" onClick={() => setHidden(dropped)} title={t.dockNoticeHide} aria-label={t.dockNoticeHide} className="shrink-0 min-w-[28px] min-h-[28px] flex items-center justify-center hover:text-white"><X size={14} /></button>}
    </div></div>
  );
};
