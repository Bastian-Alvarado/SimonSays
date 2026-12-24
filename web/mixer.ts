/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The sound faders' messages (server/engine/mixer.js), kept apart from the
 * page's own state: the levels come ten times a second, and through there
 * every one would draw the whole dock again.
 */

export interface Sound { name: string; kind: 'mic' | 'desktop' | 'other'; db: number; muted: boolean; active: boolean; hidden: boolean }
export interface MixerState { connected: boolean; ready: boolean; sources: Sound[] }
/** A source, how loud it goes out, and how loud it is before its fader and its mute, in dB. */
export type Level = [name: string, out: number, raw: number];
type Request = (payload: Record<string, any>) => Promise<any>;

let state: MixerState | null = null;
const onState = new Set<(s: MixerState | null) => void>();
const onLevels = new Set<(l: Level[]) => void>();
const tell = (next: MixerState | null) => { state = next; onState.forEach((fn) => fn(next)); };

export const mixerNow = () => state;
export const mixerState = (fn: (s: MixerState | null) => void) => { onState.add(fn); return () => { onState.delete(fn); }; };
export const mixerLevels = (fn: (l: Level[]) => void) => { onLevels.add(fn); return () => { onLevels.delete(fn); }; };

/** One message from the server. */
export function mixerHeard(m: any) {
  if (m?.levels) onLevels.forEach((fn) => fn(m.levels));
  else if (m?.state) tell(m.state);
  else if (m?.one && state) tell({ ...state, sources: state.sources.map((s) => (s.name === m.one.name ? { ...s, ...m.one } : s)) });
}

/*
  Asked for while at least one panel shows the faders: the tab, and the panel
  under the stream, can both be open.
*/
let open = 0;
export function openMixer(request: Request) {
  open += 1;
  if (open === 1) request({ op: 'watch', on: true }).then((s) => { if (open && s?.sources) tell(s); }).catch(() => { /* the link is down: asked again when it is back */ });
  return () => {
    open -= 1;
    if (open) return;
    tell(null);
    request({ op: 'watch', on: false }).catch(() => { /* gone with the connection */ });
  };
}

