/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The fonts the user has uploaded, for the pickers to offer.
 *
 * Only the names. The faces themselves are declared by the server in a
 * generated stylesheet the page already links, so nothing here has to load
 * anything — by the time a name appears in a list, the browser can render it.
 *
 * A hook rather than a prop threaded through every panel with a font control:
 * there are four of them in different parts of the tree, and the list is the
 * same list for all of them.
 */
import { useEffect, useState } from 'react';
import { fontFamilyName } from '../../shared/chat-style.js';
import { apiFetch } from './useBackend';

/** Shared across every caller, so opening four panels is still one request. */
let cache: string[] | null = null;
let inFlight: Promise<string[]> | null = null;

const load = (): Promise<string[]> => {
  if (cache) return Promise.resolve(cache);
  if (inFlight) return inFlight;
  inFlight = apiFetch('/api/assets')
    .then((r) => (r.ok ? r.json() : []))
    .then((list: any[]) => {
      const names = (Array.isArray(list) ? list : [])
        .filter((a) => a?.kind === 'font')
        // The family written inside the font (the server reads it), so the weights of one family are one name.
        .map((a) => a.family || fontFamilyName(a.name))
        .filter(Boolean);
      // A family uploaded as both woff2 and ttf is one font, not two.
      cache = [...new Set(names)].sort((a, b) => a.localeCompare(b));
      return cache;
    })
    .catch(() => [])
    .finally(() => { inFlight = null; });
  return inFlight;
};

/** Every picker showing the list, told when it changes. */
const listeners = new Set<(fonts: string[]) => void>();

/** Forget the list and fetch it again, so an upload shows up in every open picker without a reload. */
export const forgetCustomFonts = () => {
  cache = null;
  load().then((f) => { for (const l of listeners) l(f); });
};

/**
 * The server says the fonts changed (fontsVersion): link its stylesheet again
 * so a new font draws on this page, OBS's included, without a reload. The new
 * link goes in before the old one leaves, so text never flashes unstyled.
 */
export const relinkFonts = (version: number | string) => {
  if (typeof document === 'undefined') return;
  const old = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((l) => (l.getAttribute('href') || '').includes('/media/fonts.css'));
  const base = (old[0]?.getAttribute('href') || '/media/fonts.css').split('?')[0];
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `${base}?v=${encodeURIComponent(String(version))}`;
  link.dataset.fonts = 'uploaded';
  const done = () => { for (const l of old) l.remove(); };
  link.onload = done;
  link.onerror = done;
  document.head.appendChild(link);
  forgetCustomFonts();
};

export const useCustomFonts = (): string[] => {
  const [fonts, setFonts] = useState<string[]>(cache || []);
  useEffect(() => {
    let alive = true;
    const hear = (f: string[]) => { if (alive) setFonts(f); };
    listeners.add(hear);
    load().then(hear);
    return () => { alive = false; listeners.delete(hear); };
  }, []);
  return fonts;
};
