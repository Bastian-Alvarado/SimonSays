/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The stream schedule, written here and kept by Twitch
 * (server/engine/stream-schedule.js): weekly streams, streams on a date, the
 * next one of a weekly one skipped, and days off. Every time is shown and
 * typed in the clock of whoever is looking.
 *
 * A moderator sees it; writing it is the streamer's.
 */
import React, { useState } from 'react';
import { CalendarOff, CalendarPlus, Check, Gamepad2, Palmtree, Pencil, Plus, RefreshCcw, Search, Trash2, Undo2, X } from 'lucide-react';
import { fill, refusalWords } from '../words';

export interface ScheduledStream { id: string; key: string; start: string; end: string | null; title: string; category: string; categoryId: string; weekly: boolean; canceled: boolean }
export interface StreamSchedule {
  segments?: ScheduledStream[];
  streams?: { weekly: ScheduledStream[]; once: ScheduledStream[] };
  vacation?: { start: string; end: string } | null;
  next?: ScheduledStream | null;
  error?: string | null;
  fetchedAt?: number | null;
}
interface Draft { id?: string; key?: string; kind: 'weekly' | 'once'; days: number[]; date: string; time: string; until: string; title: string; category: { id: string; name: string } | null }

const box = 'w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-current-accent';
const tag = 'block text-[9px] font-black uppercase tracking-widest text-zinc-500 mb-1.5';
const button = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-800 text-[10px] font-black uppercase tracking-widest text-zinc-300 hover:text-white hover:border-zinc-600 disabled:opacity-40';
const small = 'p-2 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5 disabled:opacity-40';

const pad = (n: number) => String(n).padStart(2, '0');
const clockOf = (iso: string | number) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dateOf = (iso: string | number) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const minutesOf = (clock: string) => { const [h, m] = clock.split(':').map(Number); return h * 60 + m; };
/** From one time to another; past midnight when the second is the earlier. */
export const lengthOf = (time: string, until: string) => ((minutesOf(until) - minutesOf(time) + 1440) % 1440) || 1440;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const HOURS_3 = 3 * 3_600_000;
/** As far ahead as the server reads and takes one (FARTHEST in stream-schedule.js), less a day. */
const FARTHEST = 174 * 86_400_000;

/** A game or category of Twitch's, found by name. */
const CategoryPick = ({ value, onChange, search, t }: { value: Draft['category']; onChange: (c: Draft['category']) => void; search: (q: string) => Promise<any[] | null>; t: any }) => {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!query.trim()) return;
    setBusy(true);
    try { setFound((await search(query.trim())) || []); } catch { setFound([]); } finally { setBusy(false); }
  };
  if (value) return (
    <div className={`${box} flex items-center gap-2`} data-schedule-category={value.id}>
      <Gamepad2 size={13} className="text-current-accent shrink-0" /><span className="flex-1 truncate">{value.name}</span>
      <button type="button" onClick={() => onChange(null)} title={t.planClear} aria-label={t.planClear} className="text-zinc-500 hover:text-white"><X size={13} /></button>
    </div>
  );
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} placeholder={t.planCategorySearch} className={box} data-schedule-search />
        <button type="button" onClick={go} disabled={busy || !query.trim()} aria-label={t.planCategorySearch} className={button} data-schedule-search-go><Search size={13} /></button>
      </div>
      {found && !found.length && <p className="text-[10px] text-zinc-500">{t.scheduleNoGame}</p>}
      {Boolean(found?.length) && (
        <div className="max-h-44 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900" data-schedule-found>
          {found!.map((g) => (
            <button key={g.id} type="button" onClick={() => { onChange({ id: String(g.id), name: g.name }); setFound(null); setQuery(''); }} className="w-full text-left px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 truncate">{g.name}</button>
          ))}
        </div>
      )}
    </div>
  );
};

/** What is typed is kept by the editor: the list can change under an open form, and a form may move or outlive its row. */
const StreamForm = ({ d, set, was, said, busy, go, close, search, language, t }: { d: Draft; set: (patch: Partial<Draft>) => void; was?: ScheduledStream; said: string; busy: boolean; go: () => void; close: () => void; search: (q: string) => Promise<any[] | null>; language: string; t: any }) => {
  // Monday first; 2024-01-07 was a Sunday.
  const names = [1, 2, 3, 4, 5, 6, 0].map((n) => [n, new Date(2024, 0, 7 + n).toLocaleDateString(language, { weekday: 'short' })] as const);
  const pick = (n: number) => set({ days: d.id ? [n] : d.days.includes(n) ? d.days.filter((x) => x !== n) : [...d.days, n] });
  const moved = Boolean(was?.weekly && (d.days[0] !== new Date(was.start).getDay() || d.time !== clockOf(was.start)));
  const ready = d.time && d.until && (d.kind === 'once' ? d.date : d.days.length);
  return (
    <div className="rounded-2xl border border-current-accent/50 bg-zinc-950/40 p-4 space-y-3" data-schedule-form>
      {!d.id && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup">
          {(['weekly', 'once'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={d.kind === k} onClick={() => set({ kind: k })} className={`${button} justify-center ${d.kind === k ? 'border-current-accent text-white bg-current-accent/10' : ''}`} data-schedule-kind={k}>{k === 'weekly' ? t.scheduleWeekly : t.scheduleOnce}</button>
          ))}
        </div>
      )}
      {d.kind === 'weekly' ? (
        <div>
          <span className={tag}>{d.id ? t.scheduleDay : t.scheduleDays}</span>
          <div className="grid grid-cols-7 gap-1">
            {names.map(([n, name]) => (
              <button key={n} type="button" aria-pressed={d.days.includes(n)} onClick={() => pick(n)} className={`py-2 rounded-lg border text-[10px] font-bold ${d.days.includes(n) ? 'border-current-accent bg-current-accent/20 text-white' : 'border-zinc-800 text-zinc-400 hover:text-white'}`} data-schedule-day={n}>{name}</button>
            ))}
          </div>
        </div>
      ) : (
        <label className="block">
          <span className={tag}>{t.scheduleDate}</span>
          <input type="date" value={d.date} min={dateOf(Date.now())} max={dateOf(Date.now() + FARTHEST)} onChange={(e) => set({ date: e.target.value })} className={box} data-schedule-field="date" />
          <span className="block text-[10px] text-zinc-600 mt-1">{t.scheduleOnceHint}</span>
        </label>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className={tag}>{t.scheduleFrom}</span><input type="time" value={d.time} onChange={(e) => set({ time: e.target.value })} className={box} data-schedule-field="time" /></label>
        <label className="block"><span className={tag}>{t.scheduleUntil}</span><input type="time" value={d.until} onChange={(e) => set({ until: e.target.value })} className={box} data-schedule-field="until" /></label>
      </div>
      <p className="text-[10px] text-zinc-600">{fill(t.scheduleZone, { tz: zone().replace(/_/g, ' ') })}</p>
      <label className="block">
        <span className={tag}>{t.scheduleTitle}</span>
        <input value={d.title} maxLength={140} onChange={(e) => set({ title: e.target.value })} className={box} data-schedule-field="title" />
      </label>
      <div><span className={tag}>{t.planCategory}</span><CategoryPick value={d.category} onChange={(category) => set({ category })} search={search} t={t} /></div>
      {moved && <p className="text-[10px] text-amber-300 leading-relaxed" data-schedule-moved>{t.scheduleMoved}</p>}
      {said && <p className="text-[11px] text-rose-400" role="alert">{said}</p>}
      <div className="flex gap-2">
        <button className={button} onClick={go} disabled={busy || !ready} data-schedule-save><Check size={12} /> {busy ? t.scheduleSaving : t.save || 'Save'}</button>
        <button className={button} onClick={close}><X size={12} /> {t.cancel || 'Cancel'}</button>
      </div>
    </div>
  );
};

export const ScheduleEditor = ({ schedule, request, search, allowed, isMod, language, t }: {
  schedule?: StreamSchedule | null; request: (payload: Record<string, any>) => Promise<any>; search: (q: string) => Promise<any[] | null>;
  /** Whether Twitch has let SimonSays write it. */
  allowed: boolean; isMod?: boolean; language: string; t: any;
}) => {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formSaid, setFormSaid] = useState('');
  const [sure, setSure] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [away, setAway] = useState<{ from: string; to: string } | null>(null);
  const { weekly = [], once = [] } = schedule?.streams || {};
  const mine = !isMod && allowed;
  // In the order of the week, from Monday.
  const week = [...weekly].sort((a, b) => ((new Date(a.start).getDay() + 6) % 7) - ((new Date(b.start).getDay() + 6) % 7) || clockOf(a.start).localeCompare(clockOf(b.start)));
  const day = (iso: string) => new Date(iso).toLocaleDateString(language, { weekday: 'long', day: 'numeric', month: 'short' });
  const hour = (iso: string) => new Date(iso).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
  const hours = (s: ScheduledStream) => (s.end ? `${hour(s.start)} – ${hour(s.end)}` : hour(s.start));

  const run = async (payload: Record<string, any>) => {
    setBusy(true); setSaid(''); setSure('');
    try { await request(payload); return true; } catch (err) { setSaid(refusalWords(t, err as any) || String(err)); return false; } finally { setBusy(false); }
  };
  const open = (next: Draft) => { setSaid(''); setSure(''); setFormSaid(''); setDraft(next); };
  const fresh = (): Draft => {
    const like = weekly[0] || once[0];
    return { kind: 'weekly', days: [], date: '', time: like ? clockOf(like.start) : '20:00', until: like?.end ? clockOf(like.end) : like ? clockOf(Date.parse(like.start) + HOURS_3) : '23:00', title: '', category: null };
  };
  const edit = (s: ScheduledStream): Draft => ({
    id: s.id, key: s.key, kind: s.weekly ? 'weekly' : 'once', days: [new Date(s.start).getDay()], date: dateOf(s.start), time: clockOf(s.start), until: clockOf(s.end || Date.parse(s.start) + HOURS_3),
    title: s.title, category: s.categoryId ? { id: s.categoryId, name: s.category || s.categoryId } : null,
  });
  // The row being changed, whichever week of it is next by now.
  const changing = draft?.id ? [...weekly, ...once].find((s) => s.id === draft.id || s.key === draft.key) : undefined;
  const save = async () => {
    if (!draft) return;
    const { until, key, ...d } = draft;
    setBusy(true); setFormSaid('');
    try {
      await request({ op: 'schedule_save', stream: { ...d, id: changing?.id || d.id, minutes: lengthOf(d.time, until), tz: zone() } });
      setDraft(null);
    } catch (err: any) {
      setFormSaid(refusalWords(t, err) || String(err));
      // Put back, it has another id; gone, saving again adds it.
      if (err?.vars?.id) setDraft((now) => now && { ...now, id: err.vars.id, key: undefined });
      else if (err?.code === 'schedule_lost' || err?.code === 'schedule_gone') setDraft((now) => now && { ...now, id: undefined, key: undefined });
    } finally { setBusy(false); }
  };
  const form = draft && <StreamForm d={draft} set={(patch) => setDraft((now) => now && { ...now, ...patch })} was={changing} said={formSaid} busy={busy} go={save} close={() => setDraft(null)} search={search} language={language} t={t} />;

  const row = (s: ScheduledStream) => (
    <li key={s.key || s.id} data-schedule-stream={s.id}>
      <div className="flex items-start gap-2 rounded-2xl border border-zinc-800 px-3 py-2">
        <div className={`flex-1 min-w-0 ${s.canceled ? 'opacity-60' : ''}`}>
          <p className="text-[12px] font-bold text-white first-letter:uppercase">{s.weekly ? fill(t.scheduleEvery, { day: new Date(s.start).toLocaleDateString(language, { weekday: 'long' }) }) : day(s.start)} <span className="text-zinc-400 font-normal tabular-nums">· {hours(s)}</span></p>
          {(s.title || s.category) && <p className="text-[11px] text-zinc-400 break-words">{[s.title, s.category].filter(Boolean).join(' · ')}</p>}
          {s.canceled && <p className="text-[10px] text-amber-300" data-schedule-skipped>{s.weekly ? fill(t.scheduleSkipped, { day: day(s.start) }) : t.scheduleCanceled}</p>}
        </div>
        {mine && (
          <div className="flex shrink-0">
            {(s.weekly || s.canceled) && <button className={small} disabled={busy} title={s.canceled ? t.scheduleUnskip : t.scheduleSkip} aria-label={s.canceled ? t.scheduleUnskip : t.scheduleSkip} onClick={() => run({ op: 'schedule_skip', id: s.id, skip: !s.canceled })} data-schedule-skip>{s.canceled ? <Undo2 size={14} /> : <CalendarOff size={14} />}</button>}
            <button className={small} disabled={busy} title={t.scheduleEdit} aria-label={t.scheduleEdit} onClick={() => open(edit(s))} data-schedule-edit><Pencil size={14} /></button>
            <button className={small} disabled={busy} title={t.delete || 'Delete'} aria-label={t.delete || 'Delete'} onClick={() => setSure(sure === s.key ? '' : s.key)} data-schedule-delete><Trash2 size={14} /></button>
          </div>
        )}
      </div>
      {sure === s.key && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-[11px] text-zinc-300">
          <span className="flex-1 min-w-[12rem]">{s.weekly ? t.scheduleDeleteWeekly : t.scheduleDeleteOnce}</span>
          <button className={button} onClick={() => run({ op: 'schedule_remove', id: s.id })} data-schedule-delete-yes>{t.delete || 'Delete'}</button>
          <button className={button} onClick={() => setSure('')}>{t.cancel || 'Cancel'}</button>
        </div>
      )}
      {changing === s && <div className="mt-2">{form}</div>}
    </li>
  );

  return (
    <div className="space-y-4" data-schedule-editor>
      {schedule?.error && <p className="text-[11px] text-rose-400">{schedule.error}</p>}
      {schedule?.next && <p className="text-[12px] text-zinc-200" data-schedule-next>{fill(t.scheduleNext, { when: `${day(schedule.next.start)}, ${hour(schedule.next.start)}` })}</p>}
      {!schedule?.error && !week.length && !once.length && <p className="text-[11px] text-zinc-500">{t.twitchScheduleEmpty}</p>}
      {week.length > 0 && <ul className="space-y-2" data-schedule-weekly>{week.map(row)}</ul>}
      {once.length > 0 && <ul className="space-y-2" data-schedule-once>{once.map(row)}</ul>}
      {said && <p className="text-[11px] text-rose-400" role="alert" data-schedule-said>{said}</p>}
      {!isMod && !allowed && <p className="text-[11px] text-amber-300 leading-relaxed" data-schedule-scope>{t.refuseScheduleScope}</p>}
      <div className="flex flex-wrap gap-2">
        {mine && <button className={button} onClick={() => open(fresh())} data-schedule-new><Plus size={12} /> {t.scheduleNew}</button>}
        {mine && !schedule?.vacation && (week.length > 0 || once.length > 0) && <button className={button} onClick={() => setAway(away ? null : { from: dateOf(Date.now()), to: '' })} data-schedule-away><Palmtree size={12} /> {t.scheduleAway}</button>}
        <button className={button} disabled={busy} onClick={() => run({ op: 'schedule' })}><RefreshCcw size={12} /> {t.twitchScheduleRefresh}</button>
      </div>
      {!changing && form}
      {schedule?.vacation && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3 py-2" data-schedule-vacation>
          <p className="flex-1 min-w-[12rem] text-[11px] text-amber-200">{fill(t.scheduleAwayNow, { from: day(schedule.vacation.start), to: day(schedule.vacation.end) })}</p>
          {mine && <button className={button} disabled={busy} onClick={() => run({ op: 'schedule_vacation' })} data-schedule-back><CalendarPlus size={12} /> {t.scheduleAwayEnd}</button>}
        </div>
      )}
      {away && mine && !schedule?.vacation && (
        <div className="rounded-2xl border border-current-accent/50 bg-zinc-950/40 p-4 space-y-3" data-schedule-away-form>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className={tag}>{t.scheduleAwayFrom}</span><input type="date" value={away.from} onChange={(e) => setAway({ ...away, from: e.target.value })} className={box} data-schedule-field="from" /></label>
            <label className="block"><span className={tag}>{t.scheduleAwayTo}</span><input type="date" value={away.to} min={away.from} onChange={(e) => setAway({ ...away, to: e.target.value })} className={box} data-schedule-field="to" /></label>
          </div>
          <p className="text-[10px] text-zinc-600 leading-relaxed">{t.scheduleAwayHint}</p>
          <div className="flex gap-2">
            <button className={button} disabled={busy || !away.from || !away.to} onClick={async () => { if (await run({ op: 'schedule_vacation', ...away, tz: zone() })) setAway(null); }} data-schedule-away-save><Check size={12} /> {t.save || 'Save'}</button>
            <button className={button} onClick={() => setAway(null)}><X size={12} /> {t.cancel || 'Cancel'}</button>
          </div>
        </div>
      )}
      <p className="text-[10px] text-zinc-600 leading-relaxed">{t.twitchScheduleHint}</p>
    </div>
  );
};
