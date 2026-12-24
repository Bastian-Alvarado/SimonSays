/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What the streamer calls a layer. Empty, it goes by what kind it is.
 *
 * Kept when the field is left, however it is: pressing another layer on the
 * canvas takes this field away before it hears it was left, so going away
 * counts too. Give it the layer's uid as its key.
 */
import React, { useEffect, useRef, useState } from 'react';

export const LayerNameField = ({ name, usual, onName, t }: { name: string; usual: string; onName: (name: string) => void; t: any }) => {
  const [text, setText] = useState(name);
  // What is typed and not kept yet; null when there is nothing.
  const typed = useRef<string | null>(null);
  const keep = useRef(onName);
  useEffect(() => { keep.current = onName; });
  useEffect(() => { if (typed.current === null) setText(name); }, [name]);
  const done = () => {
    const next = typed.current;
    typed.current = null;
    if (next !== null && next.trim() !== name) keep.current(next.trim());
  };
  const leave = useRef(done);
  leave.current = done;
  useEffect(() => () => leave.current(), []);
  return (
    <label className="block" title={t.layerNameHint || 'Only for you, so you can tell layers apart. Viewers never see it.'} onClick={(e) => e.stopPropagation()}>
      <span className="text-[8px] font-black uppercase tracking-widest text-zinc-600">{t.layerName || 'Name'}</span>
      <input
        value={text} placeholder={usual} maxLength={40}
        onChange={(e) => { typed.current = e.target.value; setText(e.target.value); }}
        onBlur={done}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        className="w-full bg-zinc-950/60 border border-zinc-800 rounded-md px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-600 outline-none focus:border-current-accent"
        data-layer-name
      />
    </label>
  );
};
