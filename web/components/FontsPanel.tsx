/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The uploaded fonts, as families: a line of each, its weights, and the
 * letters it does not have.
 *
 * Fonts were uploads like any other, listed by file. A family of four weights
 * was four files with no say in how they went together, and a display font
 * that drew only A-Z left á, ñ and ¿ to some other font on stream without a
 * word. The server now reads each file for its family, weight and letters
 * (server/engine/fonts.js); this is where that is shown, and where fonts are
 * added — several files, or a .zip as font sites hand them out — and taken away.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Trash2, Upload, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../hooks/useBackend';
import { forgetCustomFonts, useCustomFonts } from '../hooks/useCustomFonts';
import { FONT_FILE_TYPES, uploadFontFiles, fontUploadWords } from './FontUploadButton';
import { refusalWords } from '../words';

interface FontFile { name: string; url: string; size: number; weight: number; italic: boolean; missing: string; used?: boolean }
export interface FontFamily { family: string; files: FontFile[]; missing: string }

/** What a weight is called, as font menus say it. */
const WEIGHT_NAMES: Record<number, string> = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
export const weightName = (w: number) => WEIGHT_NAMES[Math.round(w / 100) * 100] || String(w);

/** The letters a font lacks, worth saying: accents and Spanish marks first, as those are what a stream shows. */
export function missingWords(missing: string, t: any): string {
  if (!missing) return '';
  const shown = [...missing].slice(0, 24).join(' ');
  return String(t.fontsMissing || 'Does not draw: {chars}. Those show in another font.').replace('{chars}', shown + (missing.length > 24 ? ' …' : ''));
}

export const FontsPanel = ({ readOnly = false, t }: { readOnly?: boolean; t: any }) => {
  const [families, setFamilies] = useState<FontFamily[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sure, setSure] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = () => apiFetch('/api/fonts')
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => setFamilies(Array.isArray(list) ? list : []))
    .catch(() => setFamilies([]));
  // The pickers' list is fetched again whenever fonts change anywhere (another page, a moderator, a zip):
  // a new list each time, even when the names stay the same, as a new weight of a family does.
  const names = useCustomFonts();
  useEffect(() => { load(); }, [names]);

  const add = async (files: File[]) => {
    setBusy(true);
    setError('');
    setMessage('');
    const r = await uploadFontFiles(files, t);
    setMessage(fontUploadWords(r, t));
    setBusy(false);
    load();
  };

  /** A family goes with every file of it. */
  const remove = async (fam: FontFamily) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      for (const f of fam.files) {
        const res = await apiFetch(`/api/assets/${encodeURIComponent(f.name)}`, { method: 'DELETE' });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw Object.assign(new Error(body?.error || `Delete failed (${res.status})`), { code: body?.code });
        }
      }
      forgetCustomFonts();
    } catch (err: any) {
      setError(refusalWords(t, err));
    } finally {
      setSure(null);
      setBusy(false);
      load();
    }
  };

  return (
    <section className="glass-panel rounded-2xl border border-zinc-800 p-4 space-y-3" data-fonts="panel">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-300 flex-1 min-w-[10rem]">{t.fontsTitle || 'Fonts'}</h3>
        <input
          ref={input}
          type="file"
          accept={FONT_FILE_TYPES}
          multiple
          className="hidden"
          data-fonts="file"
          onChange={(e) => {
            const files = [...(e.target.files || [])];
            e.target.value = '';
            if (files.length) add(files);
          }}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          data-fonts="add"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest border bg-zinc-900 border-zinc-700 text-zinc-200 hover:text-white hover:border-zinc-500 disabled:opacity-50"
        >
          <Upload size={11} /> {busy ? (t.uploading || 'Sending') : (t.fontsAdd || 'Add fonts')}
        </button>
      </div>
      <p className="text-[10px] text-zinc-500 leading-relaxed">
        {t.fontsHint || 'Font files (.ttf, .otf, .woff, .woff2) or a .zip of them, several at once. The weights of one family become one font, and every page and overlay can use it straight away.'}
      </p>
      {message && <p className="text-[10px] text-emerald-400 leading-relaxed" data-fonts="message">{message}</p>}
      {error && <p role="alert" className="text-[10px] text-rose-400 leading-relaxed">{error}</p>}

      {families && families.length === 0 && (
        <p className="text-[10px] text-zinc-600 uppercase tracking-widest" data-fonts="none">{t.fontsNone || 'No fonts added yet.'}</p>
      )}
      <div className="space-y-2">
        {(families || []).map((fam) => (
          <div key={fam.family} className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-1.5" data-fonts="family" data-font-family={fam.family}>
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-[9px] font-black uppercase tracking-widest text-zinc-500 truncate">{fam.family}</p>
                {/* The family's own letters, the Spanish ones among them, at the size a chat line is drawn. */}
                <p className="text-xl text-zinc-100 truncate leading-snug" style={{ fontFamily: `"${fam.family}", sans-serif` }} data-fonts="sample">
                  {t.fontsSample || 'Simon Says 123 ¿Qué tal? áéíóú ñ ¡Vamos!'}
                </p>
              </div>
              {!readOnly && (
                sure === fam.family ? (
                  <span className="flex items-center gap-1.5 shrink-0">
                    <button type="button" onClick={() => remove(fam)} disabled={busy} data-fonts="delete-yes"
                      className="px-2 py-1 rounded-md text-[9px] font-black uppercase tracking-widest border bg-rose-500/10 border-rose-500/60 text-rose-200 hover:bg-rose-500/20">
                      {t.fontsDeleteYes || 'Delete'}
                    </button>
                    <button type="button" onClick={() => setSure(null)} className="px-2 py-1 rounded-md text-[9px] font-black uppercase tracking-widest border bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white">
                      {t.cancel || 'Cancel'}
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setSure(fam.family)} title={t.fontsDelete || 'Delete this font, every weight of it'} aria-label={t.fontsDelete || 'Delete this font, every weight of it'} data-fonts="delete"
                    className="p-1.5 rounded-md border border-zinc-800 text-zinc-500 hover:text-rose-300 hover:border-rose-500/50 shrink-0">
                    <Trash2 size={12} />
                  </button>
                )
              )}
            </div>
            <div className="flex flex-wrap gap-1" data-fonts="weights">
              {fam.files.map((f) => (
                <span key={f.name} title={f.used === false ? `${f.name} — ${t.fontsUnused || 'Not used: another file has this weight too, and that one draws.'}` : f.name}
                  data-fonts={f.used === false ? 'unused' : 'weight'}
                  className={`px-1.5 py-0.5 rounded border border-zinc-800 text-[9px] font-mono ${f.used === false ? 'text-zinc-600 line-through' : 'text-zinc-400'}`}
                  style={{ fontFamily: `"${fam.family}", sans-serif`, fontWeight: f.weight, fontStyle: f.italic ? 'italic' : 'normal' }}>
                  {weightName(f.weight)}{f.italic ? ` ${t.fontsItalic || 'Italic'}` : ''}
                </span>
              ))}
            </div>
            {fam.missing && (
              <p className="flex items-start gap-1.5 text-[10px] text-amber-300 leading-relaxed" data-fonts="missing">
                <AlertTriangle size={11} className="shrink-0 mt-0.5" /> {missingWords(fam.missing, t)}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
};
