import { editorKey } from './editor';
import type { MapPatch, SharedOverlay } from './shared-map';

const url = (uni: string, campus: string) => `/api/shared/${encodeURIComponent(uni)}/${encodeURIComponent(campus)}`;

export type SharedResult = { ok: true; overlay: SharedOverlay } | { ok: false; error: string; unavailable?: boolean; needsLink?: boolean };

async function parse(r: Response): Promise<SharedResult> {
  let j: unknown = null;
  try {
    j = await r.json();
  } catch {
    /* ignore */
  }
  if (r.ok && j && typeof j === 'object' && (j as SharedOverlay).v === 1) return { ok: true, overlay: j as SharedOverlay };
  const error = (j as { error?: string } | null)?.error ?? `Server error (${r.status})`;
  return { ok: false, error, unavailable: r.status === 503 || r.status === 404, needsLink: r.status === 401 };
}

export async function fetchShared(uni: string, campus: string, signal?: AbortSignal): Promise<SharedResult> {
  try {
    return await parse(await fetch(url(uni, campus), { cache: 'no-store', signal }));
  } catch {
    return { ok: false, error: 'Offline: could not reach the shared map.' };
  }
}

export async function saveShared(uni: string, campus: string, patch: MapPatch, by: string | null): Promise<SharedResult & { savedButNotReloaded?: boolean }> {
  try {
    const r = await fetch(url(uni, campus), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(editorKey() ? { Authorization: `Bearer ${editorKey()}` } : {}) },
      body: JSON.stringify({ patch, by }),
    });
    if (r.status === 202) {
      const again = await fetchShared(uni, campus);
      return again.ok ? again : { ok: false, error: 'Saved, but could not reload the shared map.', savedButNotReloaded: true };
    }
    return await parse(r);
  } catch {
    return { ok: false, error: 'Offline: your changes are kept on this device. Save again when you are connected.' };
  }
}

const NAME_KEY = 'k1:editor-name';
export function getEditorName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}
export function setEditorName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name.trim().slice(0, 40));
  } catch {
    /* ignore */
  }
}
