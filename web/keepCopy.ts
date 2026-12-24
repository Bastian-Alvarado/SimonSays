/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * This computer keeping copies of everything (server/engine/away-backup.js):
 * a folder chosen once in this browser, and while the dashboard is open here
 * the newest copy is fetched and saved in it when one is due. The folder is
 * this browser's (IndexedDB): the server is told only that one was saved.
 *
 * Chrome and Edge only, and only on https or on this computer itself: a
 * browser lets no other page write to a folder.
 */
import { apiFetch } from './hooks/useBackend';

const DAY = 86_400_000;
/** What the server calls one, with which install made it: only that one's old copies are cleared here. */
const NAME = /^SimonSays-copy-\d{4}-\d\d-\d\d-\d{4}-([0-9a-f]{6})\.tar\.gz$/;
const LAST = 'simonsays_copy_last';
const ID = 'simonsays_copy_id';

export type KeepState = {
  /** Whether this browser can at all; `insecure` when only the address is in the way. */
  can: boolean; insecure: boolean;
  /** 'ask': the browser wants to be told again that it may. */
  status: 'off' | 'on' | 'ask' | 'saving' | 'failed';
  folder: string; last: number; why: string;
};

const w = typeof window !== 'undefined' ? (window as any) : ({} as any);
let state: KeepState = {
  can: typeof w.showDirectoryPicker === 'function', insecure: w.isSecureContext === false,
  status: 'off', folder: '', last: 0, why: '',
};
const listeners = new Set<() => void>();
const say = (patch: Partial<KeepState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const subscribeKeep = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const keepState = () => state;

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('simonsays-copies', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('folder');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('folder', mode);
      const r = run(tx.objectStore('folder'));
      tx.oncomplete = () => { open.result.close(); resolve(r.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}

let handle: any = null;
const may = async (ask = false): Promise<boolean> => {
  if (!handle) return false;
  if (await handle.queryPermission({ mode: 'readwrite' }) === 'granted') return true;
  return ask && await handle.requestPermission({ mode: 'readwrite' }) === 'granted';
};

let begun: Promise<void> | null = null;
/** What was chosen before in this browser, read once. */
export const beginKeep = () => {
  begun ||= (async () => {
    if (!state.can) return;
    handle = await store('readonly', (s) => s.get('it')).catch(() => null) || null;
    if (!handle) return;
    say({ status: await may() ? 'on' : 'ask', folder: handle.name, last: Number(localStorage.getItem(LAST)) || 0 });
  })();
  return begun;
};

export const thisComputer = () => {
  let id = localStorage.getItem(ID);
  if (!id) { id = Math.random().toString(36).slice(2, 12); localStorage.setItem(ID, id); }
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return { id, name: [/Edg\//.test(ua) ? 'Edge' : 'Chrome', os].filter(Boolean).join(', ') };
};

type Tell = (payload: Record<string, any>) => Promise<any>;

/** One saved now. Another tab of this browser doing it already is left to it. */
export async function saveCopy(keep: number, tell: Tell, { ask = false } = {}): Promise<void> {
  if (!handle || state.status === 'saving') return;
  if (!(await may(ask))) { say({ status: 'ask' }); return; }
  const run = async () => {
    say({ status: 'saving', why: '' });
    let made = '';
    try {
      const res = await apiFetch('/api/copy');
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error || `HTTP ${res.status}`);
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || '';
      const install = NAME.exec(name)?.[1];
      if (!install) throw new Error('the server did not say what it is called');
      const had = await handle.getFileHandle(name).then(() => true, () => false);
      // An empty file is there from here on: taken away again if this does not end well.
      if (!had) made = name;
      const file = await handle.getFileHandle(name, { create: true });
      // Written beside it and put in its place only when it is all there.
      const out = await file.createWritable();
      await res.body.pipeTo(out);
      const size = Number(res.headers.get('content-length')) || 0;
      if (size && (await file.getFile()).size !== size) throw new Error('it did not arrive whole');
      made = '';
      const names: string[] = [];
      for await (const n of handle.keys()) if (NAME.exec(n)?.[1] === install) names.push(n);
      for (const n of names.sort().reverse().slice(Math.max(1, keep))) await handle.removeEntry(n).catch(() => {});
      localStorage.setItem(LAST, String(Date.now()));
      say({ status: 'on', last: Date.now() });
      tell({ op: 'kept', ...thisComputer() }).catch(() => {});
    } catch (err: any) {
      if (made) await handle?.removeEntry(made).catch(() => {});
      say({ status: 'failed', why: String(err?.message || err) });
    }
  };
  const locks = (navigator as any).locks;
  if (locks?.request) await locks.request('simonsays-copy', { ifAvailable: true }, (lock: any) => (lock ? run() : undefined)); else await run();
}

/** Choose the folder. Closing the browser's own window without choosing changes nothing. */
export async function chooseFolder(keep: number, tell: Tell): Promise<void> {
  let picked: any;
  try { picked = await w.showDirectoryPicker({ id: 'simonsays-copies', mode: 'readwrite' }); } catch (err: any) {
    if (err?.name !== 'AbortError') say({ status: handle ? state.status : 'failed', why: String(err?.message || err) });
    return;
  }
  handle = picked;
  await store('readwrite', (s) => s.put(picked, 'it')).catch(() => {});
  say({ status: 'on', folder: picked.name, why: '' });
  await saveCopy(keep, tell);
}

export async function stopKeeping(tell: Tell): Promise<void> {
  handle = null;
  await store('readwrite', (s) => s.delete('it')).catch(() => {});
  localStorage.removeItem(LAST);
  say({ status: 'off', folder: '', last: 0, why: '' });
  tell({ op: 'unkept', id: thisComputer().id }).catch(() => {});
}

let tried = 0;
/** Now and then while the dashboard is open: saved when due, an hour apart when it fails, and never during a stream. */
export async function keepIfDue({ every, keep, live, tell }: { every: number; keep: number; live: boolean; tell: Tell }) {
  await beginKeep();
  if (!handle || live || state.status === 'saving' || Date.now() - tried < 3_600_000) return;
  // Another tab may have saved it.
  const last = Number(localStorage.getItem(LAST)) || 0;
  if (last !== state.last) say({ last });
  if (Date.now() - last < every * DAY) return;
  tried = Date.now();
  await saveCopy(keep, tell);
}
