/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The drafts of layouts (shared/layout-drafts.js) as this page has them: the
 * server's, with what was changed here and it has not answered for yet on top.
 * Kept until it answers and sent again when the connection is back, as the
 * layouts themselves are (useStreamSystem), so a change made on a connection
 * that drops is neither lost nor shown as saved.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { C2S } from '../../shared/protocol.js';

type Draft = { base: any; layout: any } | null;
type Pending = Record<string, Draft>;
export interface LayoutDrafts { on: boolean; profile: string; drafts: Record<string, NonNullable<Draft>> }

export function useLayoutDrafts({ state, request, loaded, showRefused }: {
  state?: LayoutDrafts; request: (type: string, payload?: any) => Promise<any>; loaded: boolean; showRefused: (what: any) => void;
}) {
  const [pending, setPendingState] = useState<{ profile: string; drafts: Pending }>({ profile: '', drafts: {} });
  const pendingRef = useRef(pending);
  const setPending = useCallback((next: { profile: string; drafts: Pending }) => { pendingRef.current = next; setPendingState(next); }, []);
  const profile = state?.profile || '';

  /** What was sent, answered for: anything changed again since then is still waiting. */
  const settle = useCallback((sent: Pending) => {
    const left = Object.fromEntries(Object.entries(pendingRef.current.drafts).filter(([id, d]) => !(id in sent) || sent[id] !== d));
    setPending({ ...pendingRef.current, drafts: left });
  }, [setPending]);

  const send = useCallback((on: string, drafts: Pending) => {
    request(C2S.LAYOUT_DRAFTS, { op: 'keep', profile: on, drafts }).then(() => settle(drafts)).catch((err: any) => {
      if (err?.message === 'not connected') return;
      if (/timed out/.test(String(err?.message))) {
        const still = Object.fromEntries(Object.entries(drafts).filter(([id, d]) => pendingRef.current.profile === on && pendingRef.current.drafts[id] === d && id in pendingRef.current.drafts));
        if (Object.keys(still).length) send(on, still);
        return;
      }
      settle(drafts);
      showRefused({ ...(err?.code ? { code: err.code, vars: err.vars } : {}), message: err?.message || '', for: C2S.LAYOUT_DRAFTS });
    });
  }, [request, settle, showRefused]);

  const keep = useCallback((drafts: Pending) => {
    const before = pendingRef.current.profile === profile ? pendingRef.current.drafts : {};
    setPending({ profile, drafts: { ...before, ...drafts } });
    send(profile, drafts);
  }, [profile, send, setPending]);

  useEffect(() => {
    const p = pendingRef.current;
    if (!loaded || !Object.keys(p.drafts).length) return;
    // Another profile is live now: these were not made for its layouts.
    if (p.profile !== profile) { setPending({ profile, drafts: {} }); return; }
    send(profile, p.drafts);
  }, [loaded, profile, send, setPending]);

  const drafts = useMemo(() => {
    const out: Record<string, NonNullable<Draft>> = { ...(state?.drafts || {}) };
    if (pending.profile === profile) for (const [id, d] of Object.entries(pending.drafts)) { if (d) out[id] = d; else delete out[id]; }
    return out;
  }, [state?.drafts, pending, profile]);

  const setOn = useCallback((on: boolean) => request(C2S.LAYOUT_DRAFTS, { op: 'mode', on }), [request]);
  /** Put on stream: what these drafts change, on the layouts as they are live. Answers, or refuses. */
  const publish = useCallback((ids: string[]) => request(C2S.LAYOUT_DRAFTS, { op: 'publish', profile, ids }), [request, profile]);

  const unsaved = Object.keys(pending.drafts).length > 0;
  return useMemo(() => ({ on: Boolean(state?.on), drafts, unsaved, keep, setOn, publish }), [state?.on, drafts, unsaved, keep, setOn, publish]);
}
