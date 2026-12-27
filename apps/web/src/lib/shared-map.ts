import type { CameraConfig, CampusDataset, CampusFeature, StyleConfig } from '@kampusone/map-engine';

/**
 * Shared Studio saves.
 *
 * Every Save sends a *patch*: the features someone added or changed, the ids
 * they deleted, and (if touched) the style and default camera. The server
 * stores each patch as its own append-only file, so two people saving at the
 * same moment never overwrite each other, and every save stays in the history.
 *
 * The shared map is: the committed dataset from the repository, with every
 * patch applied in order (later saves win for the same feature).
 *
 * Pure functions only: used by the browser and by the API route.
 */

export interface MapPatch {
  upserts: CampusFeature[];
  deletes: string[];
  style?: StyleConfig;
  camera?: CameraConfig;
}

export interface SharedOverlay {
  v: 1;
  /** Latest feature version by id, for every feature any save touched. */
  features: Record<string, CampusFeature>;
  /** Ids of features added by saves (not in the repository), in the order they were first saved. */
  order: string[];
  /** Ids deleted by saves. */
  deleted: string[];
  style?: StyleConfig;
  camera?: CameraConfig;
  /** Name of the newest save included; changes whenever anyone saves. */
  rev: string | null;
  saves: number;
  updatedAt: string | null;
  lastBy: string | null;
}

export interface StoredPatch {
  v: 1;
  at: string;
  by: string | null;
  patch: MapPatch;
}

export interface DocLike {
  dataset: CampusDataset;
  style: StyleConfig;
  camera: CameraConfig;
}

export const emptyOverlay = (): SharedOverlay => ({ v: 1, features: {}, order: [], deleted: [], rev: null, saves: 0, updatedAt: null, lastBy: null });

export const featureId = (f: CampusFeature): string => {
  const id = f?.properties?.id ?? f?.id;
  return id === undefined || id === null ? '' : String(id);
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Adds one save to the overlay (mutates and returns it). */
export function foldPatch(ov: SharedOverlay, stored: StoredPatch, rev: string): SharedOverlay {
  const deleted = new Set(ov.deleted);
  const order = new Set(ov.order);
  for (const f of stored.patch.upserts) {
    const id = featureId(f);
    if (!id) continue;
    ov.features[id] = f;
    deleted.delete(id);
    order.add(id);
  }
  for (const id of stored.patch.deletes) {
    delete ov.features[id];
    order.delete(id);
    deleted.add(id);
  }
  if (stored.patch.style) ov.style = stored.patch.style;
  if (stored.patch.camera) ov.camera = stored.patch.camera;
  ov.deleted = [...deleted];
  ov.order = [...order];
  ov.rev = rev;
  ov.saves += 1;
  ov.updatedAt = stored.at;
  ov.lastBy = stored.by;
  return ov;
}

/** The repository dataset with the shared saves applied. Keeps the repository order; new features go at the end. */
export function applyOverlay(ds: CampusDataset, ov: Pick<SharedOverlay, 'features' | 'order' | 'deleted'> | null | undefined): CampusDataset {
  if (!ov) return ds;
  const deleted = new Set(ov.deleted);
  const seen = new Set<string>();
  const features: CampusFeature[] = [];
  for (const f of ds.features) {
    const id = featureId(f);
    if (id && deleted.has(id)) continue;
    if (id && ov.features[id]) {
      features.push(ov.features[id]);
      seen.add(id);
    } else features.push(f);
  }
  for (const id of ov.order) {
    if (!seen.has(id) && ov.features[id]) {
      features.push(ov.features[id]);
      seen.add(id);
    }
  }
  // Anything touched but missing from `order` (e.g. an older snapshot) still shows.
  for (const [id, f] of Object.entries(ov.features)) if (!seen.has(id)) features.push(f);
  return { ...ds, features };
}

/** What changed from `from` to `to`, or null if nothing did. */
export function diffDocs(from: DocLike, to: DocLike): MapPatch | null {
  const before = new Map<string, CampusFeature>();
  for (const f of from.dataset.features) {
    const id = featureId(f);
    if (id) before.set(id, f);
  }
  const upserts: CampusFeature[] = [];
  const kept = new Set<string>();
  for (const f of to.dataset.features) {
    const id = featureId(f);
    if (!id) continue;
    kept.add(id);
    const prev = before.get(id);
    if (!prev || !same(prev, f)) upserts.push(f);
  }
  const deletes = [...before.keys()].filter((id) => !kept.has(id));
  const patch: MapPatch = { upserts, deletes };
  if (!same(from.style, to.style)) patch.style = to.style;
  if (!same(from.camera, to.camera)) patch.camera = to.camera;
  return isEmptyPatch(patch) ? null : patch;
}

export const isEmptyPatch = (p: MapPatch | null | undefined) => !p || (!p.upserts.length && !p.deletes.length && !p.style && !p.camera);

export function patchSize(p: MapPatch | null | undefined): number {
  if (!p) return 0;
  return p.upserts.length + p.deletes.length + (p.style ? 1 : 0) + (p.camera ? 1 : 0);
}

/** Applies a patch on top of a document (used to put unsaved local edits back on top of the newest shared map). */
export function applyPatchToDoc<T extends DocLike>(doc: T, p: MapPatch): T {
  const features: Record<string, CampusFeature> = {};
  const order: string[] = [];
  for (const f of p.upserts) {
    const id = featureId(f);
    if (!id) continue;
    features[id] = f;
    order.push(id);
  }
  return {
    ...doc,
    dataset: applyOverlay(doc.dataset, { features, order, deleted: p.deletes }),
    style: p.style ?? doc.style,
    camera: p.camera ?? doc.camera,
  };
}

// ---------------------------------------------------------------------------
// Validation (server side; also used to sanity-check local drafts)
// ---------------------------------------------------------------------------

export const MAX_PATCH_FEATURES = 5000;
export const ID_RE = /^[a-z0-9][a-z0-9_-]{0,119}$/;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export function validatePatch(x: unknown): { ok: true; patch: MapPatch } | { ok: false; error: string } {
  if (!isObj(x)) return { ok: false, error: 'Patch must be an object.' };
  const { upserts, deletes, style, camera } = x;
  if (!Array.isArray(upserts) || !Array.isArray(deletes)) return { ok: false, error: 'Patch needs upserts and deletes arrays.' };
  if (upserts.length + deletes.length > MAX_PATCH_FEATURES) return { ok: false, error: `Too many changes in one save (max ${MAX_PATCH_FEATURES}).` };
  for (const f of upserts) {
    if (!isObj(f) || f.type !== 'Feature' || !isObj(f.geometry) || typeof f.geometry.type !== 'string' || !isObj(f.properties)) return { ok: false, error: 'Every changed item must be a GeoJSON Feature.' };
    const id = f.properties.id;
    if (typeof id !== 'string' || !id || id.length > 100) return { ok: false, error: 'Every feature needs a text id.' };
  }
  for (const id of deletes) if (typeof id !== 'string' || !id || id.length > 100) return { ok: false, error: 'Deleted ids must be text.' };
  if (style !== undefined && !isObj(style)) return { ok: false, error: 'Style must be an object.' };
  if (camera !== undefined && !isObj(camera)) return { ok: false, error: 'Camera must be an object.' };
  const patch: MapPatch = { upserts: upserts as CampusFeature[], deletes: deletes as string[] };
  if (style) patch.style = style as unknown as StyleConfig;
  if (camera) patch.camera = camera as CameraConfig;
  if (isEmptyPatch(patch)) return { ok: false, error: 'Nothing to save.' };
  return { ok: true, patch };
}

export function cleanName(x: unknown): string | null {
  if (typeof x !== 'string') return null;
  const s = x.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
  return s || null;
}
