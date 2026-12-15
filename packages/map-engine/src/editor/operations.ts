import { createId, KIND_PREFIX } from '../data/dataset';
import { categoryFromOsmTags } from '../data/categories';
import type { OsmArea, OsmLine, OsmPoint } from '../data/osm';
import { roundPosition, simplifyLine } from '../geo';
import type { CampusDataset, CampusFeature, CampusFeatureKind, CampusFeatureProperties, Geometry, PathKind, Position } from '../types';

const now = () => new Date().toISOString();

function roundGeometry(g: Geometry): Geometry {
  switch (g.type) {
    case 'Point':
      return { type: 'Point', coordinates: roundPosition(g.coordinates) };
    case 'LineString':
      return { type: 'LineString', coordinates: g.coordinates.map((p) => roundPosition(p)) };
    case 'Polygon':
      return { type: 'Polygon', coordinates: g.coordinates.map((r) => r.map((p) => roundPosition(p))) };
    case 'MultiPolygon':
      return { type: 'MultiPolygon', coordinates: g.coordinates.map((poly) => poly.map((r) => r.map((p) => roundPosition(p)))) };
  }
}

export function newFeature(kind: CampusFeatureKind, geometry: Geometry, props: Partial<CampusFeatureProperties> = {}): CampusFeature {
  const id = props.id ?? createId(KIND_PREFIX[kind]);
  const base: CampusFeatureProperties = {
    id,
    kind,
    verification: { status: 'unverified', source: 'KampusOne Studio' },
    updatedAt: now(),
  };
  if (kind === 'path') base.pathKind = 'footway';
  if (kind === 'landmark') base.category = 'other';
  return { type: 'Feature', id, geometry: roundGeometry(geometry), properties: { ...base, ...props, id, kind } };
}

export function addFeature(ds: CampusDataset, f: CampusFeature): CampusDataset {
  return { ...ds, features: [...ds.features, f] };
}

export function findFeature(ds: CampusDataset, id: string): CampusFeature | undefined {
  return ds.features.find((f) => f.properties.id === id);
}

export function updateFeature(ds: CampusDataset, id: string, patch: { properties?: Partial<CampusFeatureProperties>; geometry?: Geometry }): CampusDataset {
  return {
    ...ds,
    features: ds.features.map((f) => {
      if (f.properties.id !== id) return f;
      const properties = { ...f.properties, ...(patch.properties ?? {}), id: f.properties.id, kind: f.properties.kind, updatedAt: now() };
      // Remove keys explicitly set to undefined so exports stay clean.
      for (const k of Object.keys(properties) as Array<keyof CampusFeatureProperties>) if (properties[k] === undefined) delete properties[k];
      return { ...f, geometry: patch.geometry ? roundGeometry(patch.geometry) : f.geometry, properties };
    }),
  };
}

export function removeFeature(ds: CampusDataset, id: string): CampusDataset {
  return { ...ds, features: ds.features.filter((f) => f.properties.id !== id) };
}

/**
 * Merge imported features into a dataset. Features with an id that already
 * exists replace the old feature; others are added.
 */
export function mergeDatasets(base: CampusDataset, incoming: CampusDataset): CampusDataset {
  const byId = new Map(base.features.map((f) => [f.properties.id, f]));
  for (const f of incoming.features) byId.set(f.properties.id, f);
  return { type: 'FeatureCollection', features: Array.from(byId.values()) };
}

/**
 * Copy an OpenStreetMap object into the curated dataset so it can be corrected
 * (moved, renamed, re-categorised). The copy keeps a link to the OSM object and
 * starts as unverified.
 */
export function adoptOsmFeature(f: OsmArea | OsmPoint | OsmLine): CampusFeature {
  const tags = f.properties.tags;
  const ref = f.properties.osmRef;
  const source = `OpenStreetMap ${ref} (© OpenStreetMap contributors, ODbL)`;
  if (f.geometry.type === 'LineString') {
    const h = tags.highway;
    const pathKind: PathKind = h === 'steps' ? 'steps' : h === 'footway' || h === 'path' || h === 'pedestrian' ? 'footway' : 'road';
    return newFeature('path', f.geometry, {
      name: tags.name,
      pathKind,
      osmRef: ref,
      verification: { status: 'unverified', source },
    });
  }
  const category = categoryFromOsmTags(tags) ?? undefined;
  const levels = tags['building:levels'] ? Number(tags['building:levels']) : undefined;
  const height = tags.height ? Number.parseFloat(tags.height) : undefined;
  const kind: CampusFeatureKind = f.geometry.type === 'Point' ? 'landmark' : 'building';
  return newFeature(kind, f.geometry, {
    name: tags.name,
    category,
    description: tags.description,
    levels: Number.isFinite(levels) ? levels : undefined,
    height: Number.isFinite(height) ? height : undefined,
    osmRef: ref,
    verification: { status: 'unverified', source },
  });
}

/** Turn a GPS trace into a path, dropping jitter. */
export function pathFromTrace(points: Position[], pathKind: PathKind = 'shortcut', toleranceM = 3): CampusFeature | null {
  if (points.length < 2) return null;
  const simplified = simplifyLine(points, toleranceM);
  if (simplified.length < 2) return null;
  return newFeature('path', { type: 'LineString', coordinates: simplified }, {
    pathKind,
    verification: { status: 'unverified', source: 'GPS trace recorded in KampusOne Studio' },
  });
}

/** Translate a geometry by a delta in degrees. */
export function translateGeometry(g: Geometry, dLng: number, dLat: number): Geometry {
  const m = (p: Position): Position => [p[0] + dLng, p[1] + dLat];
  switch (g.type) {
    case 'Point':
      return { type: 'Point', coordinates: m(g.coordinates) };
    case 'LineString':
      return { type: 'LineString', coordinates: g.coordinates.map(m) };
    case 'Polygon':
      return { type: 'Polygon', coordinates: g.coordinates.map((r) => r.map(m)) };
    case 'MultiPolygon':
      return { type: 'MultiPolygon', coordinates: g.coordinates.map((poly) => poly.map((r) => r.map(m))) };
  }
}

/** Rings / lines as flat vertex lists with addresses, for vertex editing. */
export type VertexAddress = { part: number; ring: number; index: number };

export function listVertices(g: Geometry): Array<{ address: VertexAddress; position: Position }> {
  const out: Array<{ address: VertexAddress; position: Position }> = [];
  if (g.type === 'Point') out.push({ address: { part: 0, ring: 0, index: 0 }, position: g.coordinates });
  else if (g.type === 'LineString') g.coordinates.forEach((p, i) => out.push({ address: { part: 0, ring: 0, index: i }, position: p }));
  else if (g.type === 'Polygon')
    g.coordinates.forEach((r, ri) => r.slice(0, -1).forEach((p, i) => out.push({ address: { part: 0, ring: ri, index: i }, position: p })));
  else
    g.coordinates.forEach((poly, pi) =>
      poly.forEach((r, ri) => r.slice(0, -1).forEach((p, i) => out.push({ address: { part: pi, ring: ri, index: i }, position: p }))),
    );
  return out;
}

function setRingVertex(ring: Position[], index: number, p: Position): Position[] {
  const r = ring.slice();
  r[index] = p;
  if (index === 0) r[r.length - 1] = p;
  return r;
}

export function moveVertex(g: Geometry, a: VertexAddress, p: Position): Geometry {
  switch (g.type) {
    case 'Point':
      return { type: 'Point', coordinates: p };
    case 'LineString': {
      const c = g.coordinates.slice();
      c[a.index] = p;
      return { type: 'LineString', coordinates: c };
    }
    case 'Polygon':
      return { type: 'Polygon', coordinates: g.coordinates.map((r, ri) => (ri === a.ring ? setRingVertex(r, a.index, p) : r)) };
    case 'MultiPolygon':
      return {
        type: 'MultiPolygon',
        coordinates: g.coordinates.map((poly, pi) => (pi === a.part ? poly.map((r, ri) => (ri === a.ring ? setRingVertex(r, a.index, p) : r)) : poly)),
      };
  }
}

/** Insert a vertex after `a.index` (used by midpoint handles). */
export function insertVertex(g: Geometry, a: VertexAddress, p: Position): Geometry {
  const ins = (arr: Position[]) => [...arr.slice(0, a.index + 1), p, ...arr.slice(a.index + 1)];
  switch (g.type) {
    case 'Point':
      return g;
    case 'LineString':
      return { type: 'LineString', coordinates: ins(g.coordinates) };
    case 'Polygon':
      return { type: 'Polygon', coordinates: g.coordinates.map((r, ri) => (ri === a.ring ? ins(r) : r)) };
    case 'MultiPolygon':
      return { type: 'MultiPolygon', coordinates: g.coordinates.map((poly, pi) => (pi === a.part ? poly.map((r, ri) => (ri === a.ring ? ins(r) : r)) : poly)) };
  }
}

/** Remove a vertex if the geometry stays valid. Returns null if it can't. */
export function deleteVertex(g: Geometry, a: VertexAddress): Geometry | null {
  const delRing = (r: Position[]): Position[] | null => {
    const open = r.slice(0, -1);
    if (open.length <= 3) return null;
    open.splice(a.index, 1);
    return [...open, open[0]];
  };
  switch (g.type) {
    case 'Point':
      return null;
    case 'LineString': {
      if (g.coordinates.length <= 2) return null;
      const c = g.coordinates.slice();
      c.splice(a.index, 1);
      return { type: 'LineString', coordinates: c };
    }
    case 'Polygon': {
      const r = delRing(g.coordinates[a.ring]);
      if (!r) return null;
      return { type: 'Polygon', coordinates: g.coordinates.map((x, ri) => (ri === a.ring ? r : x)) };
    }
    case 'MultiPolygon': {
      const r = delRing(g.coordinates[a.part][a.ring]);
      if (!r) return null;
      return { type: 'MultiPolygon', coordinates: g.coordinates.map((poly, pi) => (pi === a.part ? poly.map((x, ri) => (ri === a.ring ? r : x)) : poly)) };
    }
  }
}
