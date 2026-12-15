import { closeRing, isPolygonal, roundPosition } from '../geo';
import type {
  CampusDataset,
  CampusFeature,
  CampusFeatureKind,
  CampusFeatureProperties,
  Geometry,
  MultiPolygonGeometry,
  PathKind,
  PolygonGeometry,
  Position,
  VerificationStatus,
} from '../types';
import { isLandmarkCategory } from './categories';

const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** Short random id with a readable prefix, e.g. "lm_k3f9x2qa". */
export function createId(prefix: string): string {
  let s = '';
  const rand = typeof crypto !== 'undefined' && 'getRandomValues' in crypto ? crypto.getRandomValues(new Uint8Array(8)) : null;
  for (let i = 0; i < 8; i++) {
    const r = rand ? rand[i] : Math.floor(Math.random() * 256);
    s += ID_ALPHABET[r % ID_ALPHABET.length];
  }
  return `${prefix}_${s}`;
}

export const KIND_PREFIX: Record<CampusFeatureKind, string> = {
  landmark: 'lm',
  building: 'bld',
  path: 'pth',
  boundary: 'bnd',
};

export function emptyDataset(): CampusDataset {
  return { type: 'FeatureCollection', features: [] };
}

const PATH_KINDS: PathKind[] = ['footway', 'shortcut', 'road', 'steps'];
const STATUSES: VerificationStatus[] = ['verified', 'unverified', 'osm'];

function inferKind(g: Geometry, props: Record<string, unknown>): CampusFeatureKind {
  const k = props.kind;
  if (k === 'landmark' || k === 'building' || k === 'path' || k === 'boundary') return k;
  if (g.type === 'Point') return 'landmark';
  if (g.type === 'LineString') return 'path';
  if (props.boundary || props.amenity === 'university') return 'boundary';
  return 'building';
}

function cleanPosition(p: unknown): Position | null {
  if (!Array.isArray(p) || p.length < 2) return null;
  const lng = Number(p[0]);
  const lat = Number(p[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return roundPosition([lng, lat]);
}

function cleanRing(r: unknown): Position[] | null {
  if (!Array.isArray(r)) return null;
  const ring = r.map(cleanPosition).filter((p): p is Position => p !== null);
  const closed = closeRing(ring);
  return closed.length >= 4 ? closed : null;
}

/** Validate/normalise a geometry. Unsupported types (MultiLineString, …) return null. */
export function cleanGeometry(g: unknown): Geometry | null {
  if (!g || typeof g !== 'object') return null;
  const geom = g as { type?: string; coordinates?: unknown };
  switch (geom.type) {
    case 'Point': {
      const p = cleanPosition(geom.coordinates);
      return p ? { type: 'Point', coordinates: p } : null;
    }
    case 'LineString': {
      if (!Array.isArray(geom.coordinates)) return null;
      const c = geom.coordinates.map(cleanPosition).filter((p): p is Position => p !== null);
      return c.length >= 2 ? { type: 'LineString', coordinates: c } : null;
    }
    case 'Polygon': {
      if (!Array.isArray(geom.coordinates)) return null;
      const rings = geom.coordinates.map(cleanRing).filter((r): r is Position[] => r !== null);
      return rings.length ? { type: 'Polygon', coordinates: rings } : null;
    }
    case 'MultiPolygon': {
      if (!Array.isArray(geom.coordinates)) return null;
      const polys = geom.coordinates
        .map((poly) => (Array.isArray(poly) ? poly.map(cleanRing).filter((r): r is Position[] => r !== null) : []))
        .filter((p) => p.length > 0);
      return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
    }
    default:
      return null;
  }
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}
function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

/**
 * Turn arbitrary GeoJSON properties into valid campus feature properties.
 * Unknown properties are kept under `info` so nothing is silently lost.
 */
export function cleanProperties(raw: Record<string, unknown>, g: Geometry, now = new Date().toISOString()): CampusFeatureProperties {
  const kind = inferKind(g, raw);
  const v = (raw.verification ?? {}) as Record<string, unknown>;
  const status = STATUSES.includes(v.status as VerificationStatus) ? (v.status as VerificationStatus) : 'unverified';
  const props: CampusFeatureProperties = {
    id: str(raw.id) ?? createId(KIND_PREFIX[kind]),
    kind,
    verification: {
      status: status === 'osm' ? 'unverified' : status,
      source: str(v.source) ?? str(raw.source),
      verifiedBy: str(v.verifiedBy),
      verifiedAt: str(v.verifiedAt),
      notes: str(v.notes),
    },
    updatedAt: str(raw.updatedAt) ?? now,
  };
  const name = str(raw.name);
  if (name) props.name = name;
  if (Array.isArray(raw.aliases)) props.aliases = raw.aliases.map(str).filter((s): s is string => Boolean(s));
  if (isLandmarkCategory(raw.category)) props.category = raw.category;
  const description = str(raw.description);
  if (description) props.description = description;
  if (Array.isArray(raw.photos)) props.photos = raw.photos.map(str).filter((s): s is string => Boolean(s));
  if (raw.info && typeof raw.info === 'object') {
    props.info = Object.fromEntries(
      Object.entries(raw.info as Record<string, unknown>)
        .map(([k, val]) => [k, typeof val === 'string' ? val : String(val)] as [string, string])
        .filter(([, val]) => val.trim() !== ''),
    );
  }
  if (kind === 'building') {
    const h = num(raw.height);
    const l = num(raw.levels);
    const mh = num(raw.minHeight);
    if (h !== undefined) props.height = Math.max(0, h);
    if (l !== undefined) props.levels = Math.max(0, Math.round(l));
    if (mh !== undefined) props.minHeight = Math.max(0, mh);
  }
  if (kind === 'path') {
    props.pathKind = PATH_KINDS.includes(raw.pathKind as PathKind) ? (raw.pathKind as PathKind) : 'footway';
    if (typeof raw.vehicles === 'boolean') props.vehicles = raw.vehicles;
    if (typeof raw.oneway === 'boolean') props.oneway = raw.oneway;
  }
  const color = str(raw.color);
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) props.color = color.toLowerCase();
  const icon = str(raw.icon);
  if (icon) props.icon = icon;
  const osmRef = str(raw.osmRef);
  if (osmRef && /^(node|way|relation)\/\d+$/.test(osmRef)) props.osmRef = osmRef;
  return props;
}

export interface ImportResult {
  dataset: CampusDataset;
  imported: number;
  skipped: number;
  warnings: string[];
}

/** Parse and normalise GeoJSON text (FeatureCollection, Feature or bare geometry). */
export function importGeoJSON(input: unknown): ImportResult {
  const warnings: string[] = [];
  let skipped = 0;
  let features: unknown[] = [];
  const obj = input as { type?: string; features?: unknown[] };
  if (obj?.type === 'FeatureCollection' && Array.isArray(obj.features)) features = obj.features;
  else if (obj?.type === 'Feature') features = [obj];
  else if (obj && typeof obj === 'object' && 'coordinates' in obj) features = [{ type: 'Feature', geometry: obj, properties: {} }];
  else throw new Error('Not a GeoJSON FeatureCollection, Feature or geometry.');

  const out: CampusFeature[] = [];
  const ids = new Set<string>();
  for (const raw of features) {
    const f = raw as { geometry?: unknown; properties?: Record<string, unknown> | null };
    const g = cleanGeometry(f.geometry);
    if (!g) {
      skipped++;
      continue;
    }
    const props = cleanProperties(f.properties ?? {}, g);
    if (ids.has(props.id)) {
      warnings.push(`Duplicate id ${props.id} was replaced with a new id.`);
      props.id = createId(KIND_PREFIX[props.kind]);
    }
    ids.add(props.id);
    if ((props.kind === 'building' || props.kind === 'boundary') && !isPolygonal(g)) {
      warnings.push(`${props.id}: ${props.kind} must be a polygon; imported as ${g.type === 'Point' ? 'landmark' : 'path'}.`);
      props.kind = g.type === 'Point' ? 'landmark' : 'path';
    }
    if (props.kind === 'landmark' && g.type !== 'Point') {
      props.kind = isPolygonal(g) ? 'building' : 'path';
    }
    out.push({ type: 'Feature', id: props.id, geometry: g, properties: props });
  }
  if (skipped) warnings.push(`${skipped} feature(s) had missing or unsupported geometry and were skipped.`);
  return { dataset: { type: 'FeatureCollection', features: out }, imported: out.length, skipped, warnings };
}

/** Stable, diff-friendly export: sorted by kind then id, coordinates rounded. */
export function exportDataset(ds: CampusDataset): string {
  const order: Record<CampusFeatureKind, number> = { boundary: 0, building: 1, path: 2, landmark: 3 };
  const features = ds.features
    .slice()
    .sort((a, b) => order[a.properties.kind] - order[b.properties.kind] || a.properties.id.localeCompare(b.properties.id))
    .map((f) => ({ type: 'Feature' as const, id: f.properties.id, geometry: f.geometry, properties: f.properties }));
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2) + '\n';
}

export function datasetBoundary(ds: CampusDataset | null): PolygonGeometry | MultiPolygonGeometry | null {
  if (!ds) return null;
  const polys: Position[][][] = [];
  for (const f of ds.features) {
    if (f.properties.kind !== 'boundary') continue;
    if (f.geometry.type === 'Polygon') polys.push(f.geometry.coordinates);
    else if (f.geometry.type === 'MultiPolygon') polys.push(...f.geometry.coordinates);
  }
  if (polys.length === 0) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

/** Building height in metres from height/levels with a default. */
export function buildingHeight(p: Pick<CampusFeatureProperties, 'height' | 'levels'>, defaultHeight: number, metresPerLevel = 3.4): number {
  if (typeof p.height === 'number') return p.height;
  if (typeof p.levels === 'number') return p.levels * metresPerLevel;
  return defaultHeight;
}

/** True for features whose position still comes from Google Maps screenshots and must be re-captured before publishing. */
export function needsRecapture(p: Pick<CampusFeatureProperties, 'verification'>): boolean {
  return /google maps screenshot/i.test(p.verification?.source ?? '');
}
