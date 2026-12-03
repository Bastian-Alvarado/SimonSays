/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The uploads a shared layouts file carries (shared/layout-share.js): read
 * from this app's uploads to go in the file, and added to the uploads of the
 * app that brings the file in, before its layouts are saved.
 */
import { uploadsUsed, planUploads, renameMedia, base64Bytes } from '../../shared/layout-share.js';
import { apiFetch } from '../hooks/useBackend';

export interface ShareUpload { name: string; data: string }

const toBase64 = (buf: ArrayBuffer) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

const fromBase64 = (data: string) => {
  const s = atob(data.replace(/\s+/g, ''));
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
};

/** The uploads these layouts draw with, read from this app, and how many bytes they come to. */
export async function gatherUploads(layouts: any[], listAssets: () => Promise<any[]>): Promise<{ files: ShareUpload[]; bytes: number }> {
  const assets = await listAssets();
  const files: ShareUpload[] = [];
  let bytes = 0;
  for (const name of uploadsUsed(layouts, assets)) {
    const asset = assets.find((a) => a.name === name);
    const res = await apiFetch(asset?.url || `/media/${encodeURIComponent(name)}`);
    if (!res.ok) continue;
    const buf = await res.arrayBuffer();
    bytes += buf.byteLength;
    files.push({ name, data: toBase64(buf) });
  }
  return { files, bytes };
}

/**
 * A file's uploads added here, never over one that is: the layouts come back
 * pointed at any picture that had to take a new name. Says what happened:
 * added, already here, a different font of that name kept, and any that
 * could not be added (too big, or refused), by name.
 */
export async function bringInUploads(
  files: ShareUpload[], layouts: any[],
  listAssets: () => Promise<any[]>, uploadAsset: (file: File) => Promise<any>,
): Promise<{ layouts: any[]; added: number; same: number; kept: string[]; failed: string[] }> {
  if (!files.length) return { layouts, added: 0, same: 0, kept: [], failed: [] };
  const plan = planUploads(files, await listAssets());
  const failed: string[] = [];
  let added = 0;
  for (const f of plan.send) {
    try {
      await uploadAsset(new File([fromBase64(f.data)], f.as));
      added++;
    } catch {
      failed.push(f.name);
    }
  }
  return { layouts: renameMedia(layouts, plan.renames), added, same: plan.same.length, kept: plan.kept, failed };
}

/** Megabytes, one decimal, for saying how big the file got. */
export const megabytes = (bytes: number) => (Math.round((bytes / 1024 / 1024) * 10) / 10).toString();

export { base64Bytes };
