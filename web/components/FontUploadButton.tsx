/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Add a typeface, from wherever a font picker is.
 *
 * Next to the picker rather than on a screen of its own, because wanting a
 * font you do not have happens while you are looking at the list of fonts you
 * do have. There is nothing to configure afterwards: the server declares the
 * face, the picker lists the name, and the name is what a layer stores.
 *
 * The @font-face declarations are a generated stylesheet; when a font is
 * added the server tells every open page, OBS's too, and each links it again,
 * so a new font draws everywhere without a reload.
 *
 * Several files can be chosen at once (a family is usually one file per
 * weight), and a .zip as font sites hand them out: the server keeps the font
 * files in it and says which it left out.
 */
import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { forgetCustomFonts } from '../hooks/useCustomFonts';
import { refusalWords } from '../words';
import { apiFetch } from '../hooks/useBackend';

export const FONT_FILE_TYPES = '.woff2,.woff,.ttf,.otf,.zip';

export interface FontUploadResult { added: string[]; skipped: { name: string; why: string }[]; error?: string }

/**
 * Send font files and zips of them. Each file is its own upload, so one that
 * is refused (too big, not a font) does not stop the rest; what was kept and
 * what was not comes back for the screen to say.
 */
export async function uploadFontFiles(files: File[], t: any): Promise<FontUploadResult> {
  const out: FontUploadResult = { added: [], skipped: [] };
  for (const file of files) {
    const zip = file.name.toLowerCase().endsWith('.zip');
    try {
      const res = await apiFetch(zip ? '/api/fonts/zip' : `/api/assets/${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(body?.error || `Upload failed (${res.status})`), { code: body?.code, vars: body?.vars });
      if (zip) {
        out.added.push(...(body.added || []).map((a: any) => a.name));
        out.skipped.push(...(body.skipped || []));
      } else out.added.push(body.name || file.name);
    } catch (err: any) {
      out.skipped.push({ name: file.name, why: 'error' });
      out.error = refusalWords(t, err) || t.uploadFailed || 'Upload failed';
    }
  }
  if (out.added.length) forgetCustomFonts();
  return out;
}

/** What an upload did, in a line: how many were added, and which were left out. */
export function fontUploadWords(r: FontUploadResult, t: any): string {
  const parts: string[] = [];
  if (r.added.length) parts.push(String(t.fontsAddedLive || 'Added {n} font file(s). Every page and overlay can use them now.').replace('{n}', String(r.added.length)));
  const left = r.skipped.filter((s) => s.why !== 'error');
  if (left.length) parts.push(String(t.fontsLeftOut || 'Left out: {names}').replace('{names}', left.map((s) => s.name).join(', ')));
  if (r.error) parts.push(r.error);
  return parts.join(' ');
}

export const FontUploadButton = ({ onUploaded, t }: { onUploaded?: () => void; t: any }) => {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const upload = async (files: File[]) => {
    setState('busy');
    setMessage('');
    const r = await uploadFontFiles(files, t);
    setMessage(fontUploadWords(r, t));
    setState(r.added.length ? 'done' : 'error');
    if (r.added.length) onUploaded?.();
  };

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <input
        ref={input}
        type="file"
        accept={FONT_FILE_TYPES}
        multiple
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          // Cleared so the same file can be chosen again after a failure.
          e.target.value = '';
          if (files.length) upload(files);
        }}
      />
      <button
        onClick={() => input.current?.click()}
        disabled={state === 'busy'}
        className="flex items-center gap-1 px-1.5 py-1 rounded text-[8px] font-black uppercase tracking-widest border bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-white hover:border-zinc-700 disabled:opacity-50"
      >
        <Upload size={9} />
        {state === 'busy' ? (t.uploading || 'Sending') : (t.addFont || 'Add font')}
      </button>

      {state === 'done' && (
        <p className="text-[9px] text-zinc-500 mt-1 leading-relaxed" data-font-upload="done">{message}</p>
      )}
      {state === 'error' && <p className="text-[9px] text-rose-400 mt-1 leading-relaxed">{message}</p>}
    </div>
  );
};
