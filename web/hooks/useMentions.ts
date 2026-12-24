/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
import { useEffect, useMemo, useRef } from 'react';
import { mentionsYou } from '../../shared/chat-filter.js';
import type { ChatMessage } from '../types';

/** At most one sound in this long: a chat calling your name at once is still one thing to look at. */
const QUIET_MS = 4000;

let audio: AudioContext | null = null;
/** Two short notes, made here: nothing to load. Before a first tap on the page a browser plays nothing, and that is all that happens. */
export function mentionSound() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    void ctx.resume();
    [660, 880].forEach((hz, i) => {
      const at = ctx.currentTime + i * 0.12;
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      tone.type = 'sine';
      tone.frequency.value = hz;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.18, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      tone.connect(gain).connect(ctx.destination);
      tone.start(at);
      tone.stop(at + 0.25);
    });
  } catch { /* no sound on this device */ }
}

/** The lines that mention you, by id; with `sound`, a new one is also heard. */
export function useMentions(lines: ChatMessage[], { names, isMod, mark, sound }: { names: string[]; isMod: boolean; mark: boolean; sound: boolean }) {
  const found = useMemo(() => (mark || sound
    ? new Set(lines.filter((l) => mentionsYou(l, { names, isMod })).map((l) => l.id)) : new Set<ChatMessage['id']>()), [lines, names, isMod, mark, sound]);
  // Only what arrives from now on: not the lines the page opened with, nor any of them again.
  const seen = useRef(Date.now());
  const played = useRef(0);
  useEffect(() => {
    const fresh = lines.find((l) => found.has(l.id) && (l.localAt || 0) > seen.current);
    if (!fresh) return;
    seen.current = fresh.localAt || Date.now();
    if (!sound || Date.now() - played.current < QUIET_MS) return;
    played.current = Date.now();
    mentionSound();
  }, [lines, found, sound]);
  return mark ? found : null;
}
