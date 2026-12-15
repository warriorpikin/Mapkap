import { resolveStyleConfig, type CameraConfig, type CampusDataset, type StyleConfig } from '@kampusone/map-engine';

/** Everything the Studio edits for one campus. One undo step = one snapshot of this. */
export interface StudioDoc {
  dataset: CampusDataset;
  style: StyleConfig;
  camera: CameraConfig;
}

interface StoredDraft {
  version: 1;
  savedAt: string;
  doc: StudioDoc;
}

const key = (uni: string, campus: string) => `k1:draft:v1:${uni}:${campus}`;

/**
 * Drafts live only in this browser's localStorage. Nothing reaches the public
 * map until someone exports the files and commits them to the repository.
 */
export function loadDraft(uni: string, campus: string): { doc: StudioDoc; savedAt: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key(uni, campus));
    if (!raw) return null;
    const d = JSON.parse(raw) as StoredDraft;
    if (!d?.doc?.dataset?.features) return null;
    return { doc: { ...d.doc, style: resolveStyleConfig(d.doc.style) }, savedAt: d.savedAt };
  } catch {
    return null;
  }
}

export function saveDraft(uni: string, campus: string, doc: StudioDoc): { ok: true; savedAt: string } | { ok: false; error: string } {
  const savedAt = new Date().toISOString();
  try {
    const payload: StoredDraft = { version: 1, savedAt, doc };
    localStorage.setItem(key(uni, campus), JSON.stringify(payload));
    return { ok: true, savedAt };
  } catch (err) {
    return { ok: false, error: err instanceof Error && err.name === 'QuotaExceededError' ? 'Browser storage is full. Export your work, then remove embedded photos.' : 'Could not save the draft in this browser.' };
  }
}

export function clearDraft(uni: string, campus: string): void {
  try {
    localStorage.removeItem(key(uni, campus));
  } catch {
    /* ignore */
  }
}

export function hasDraft(uni: string, campus: string): boolean {
  try {
    return localStorage.getItem(key(uni, campus)) !== null;
  } catch {
    return false;
  }
}
