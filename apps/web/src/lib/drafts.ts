import { resolveStyleConfig, type CameraConfig, type CampusDataset, type StyleConfig } from '@kampusone/map-engine';
import { validatePatch, type MapPatch } from './shared-map';

/** Everything the Studio edits for one campus. One undo step = one snapshot of this. */
export interface StudioDoc {
  dataset: CampusDataset;
  style: StyleConfig;
  camera: CameraConfig;
}

/**
 * This browser's unsaved changes: only what differs from the shared map, so
 * when the person comes back their edits are put on top of the newest shared
 * map (including what others saved in the meantime).
 */
interface StoredDraftV2 {
  version: 2;
  savedAt: string;
  pending: MapPatch;
}

/** Drafts from before shared saving: a full copy of the document. */
interface StoredDraftV1 {
  version: 1;
  savedAt: string;
  doc: StudioDoc;
}

export type LoadedDraft = { savedAt: string; pending: MapPatch; legacyDoc?: undefined } | { savedAt: string; legacyDoc: StudioDoc; pending?: undefined };

const keyV2 = (uni: string, campus: string) => `k1:draft:v2:${uni}:${campus}`;
const keyV1 = (uni: string, campus: string) => `k1:draft:v1:${uni}:${campus}`;

export function loadDraft(uni: string, campus: string): LoadedDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(keyV2(uni, campus));
    if (raw) {
      const d = JSON.parse(raw) as StoredDraftV2;
      const v = validatePatch(d?.pending);
      if (v.ok) return { savedAt: d.savedAt, pending: v.patch };
    }
    const old = localStorage.getItem(keyV1(uni, campus));
    if (old) {
      const d = JSON.parse(old) as StoredDraftV1;
      if (d?.doc?.dataset?.features) return { savedAt: d.savedAt, legacyDoc: { ...d.doc, style: resolveStyleConfig(d.doc.style) } };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function saveDraft(uni: string, campus: string, pending: MapPatch): { ok: true; savedAt: string } | { ok: false; error: string } {
  const savedAt = new Date().toISOString();
  try {
    const payload: StoredDraftV2 = { version: 2, savedAt, pending };
    localStorage.setItem(keyV2(uni, campus), JSON.stringify(payload));
    // The old full-copy draft is now represented by `pending`.
    localStorage.removeItem(keyV1(uni, campus));
    return { ok: true, savedAt };
  } catch (err) {
    return { ok: false, error: err instanceof Error && err.name === 'QuotaExceededError' ? 'This device is out of storage. Tap Save to share your work, then remove large embedded photos.' : 'Could not keep your changes on this device.' };
  }
}

export function clearDraft(uni: string, campus: string): void {
  try {
    localStorage.removeItem(keyV2(uni, campus));
    localStorage.removeItem(keyV1(uni, campus));
  } catch {
    /* ignore */
  }
}

export function hasDraft(uni: string, campus: string): boolean {
  try {
    return localStorage.getItem(keyV2(uni, campus)) !== null || localStorage.getItem(keyV1(uni, campus)) !== null;
  } catch {
    return false;
  }
}
