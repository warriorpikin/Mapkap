/**
 * Converts engine data into the GeoJSON that fills the overlay sources declared
 * in build-style.ts. Shared by every renderer (web, React Native).
 */
import { CATEGORY_RANK } from '../data/categories';
import { buildingHeight } from '../data/dataset';
import type { OsmCampusData } from '../data/osm';
import { circlePolygon } from '../geo';
import type { LocationFix } from '../location/location';
import type { CampusDataset, Feature, FeatureCollection, Geometry, Landmark, Position, Route } from '../types';
import { outsideMask } from './build-style';

type FC = FeatureCollection<Geometry, Record<string, unknown>>;
export const EMPTY: FC = { type: 'FeatureCollection', features: [] };

const variantFor = (l: Landmark): 'v' | 'u' | 'o' => (l.verification.status === 'verified' ? 'v' : l.verification.status === 'unverified' ? 'u' : 'o');

/** Marker features for landmarks. Per-feature colour/icon overrides come from the curated dataset. */
export function landmarksToGeoJSON(landmarks: Landmark[], curated?: CampusDataset | null): FC {
  const overrides = new Map<string, { icon?: string; color?: string }>();
  for (const f of curated?.features ?? []) {
    if (f.properties.icon || f.properties.color) overrides.set(f.properties.id, { icon: f.properties.icon, color: f.properties.color });
  }
  return {
    type: 'FeatureCollection',
    features: landmarks.map((l) => {
      const o = overrides.get(l.id);
      const props: Record<string, unknown> = {
        id: l.id,
        name: l.name,
        category: l.category,
        source: l.source,
        status: l.verification.status,
        variant: variantFor(l),
        rank: CATEGORY_RANK[l.category] * 10 + (l.verification.status === 'verified' ? 0 : l.verification.status === 'unverified' ? 1 : 2),
      };
      if (o?.icon) props.icon = o.icon;
      if (o?.color) props.colorHex = o.color.replace('#', '').toLowerCase();
      return { type: 'Feature', id: l.id, geometry: { type: 'Point', coordinates: l.coordinate }, properties: props };
    }),
  };
}

export function buildingsToGeoJSON(ds: CampusDataset | null, defaultHeight: number): FC {
  return {
    type: 'FeatureCollection',
    features: (ds?.features ?? [])
      .filter((f) => f.properties.kind === 'building' && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
      .map((f) => ({
        type: 'Feature',
        id: f.properties.id,
        geometry: f.geometry,
        properties: {
          id: f.properties.id,
          name: f.properties.name ?? '',
          status: f.properties.verification.status,
          renderHeight: buildingHeight(f.properties, defaultHeight),
          minHeight: f.properties.minHeight ?? 0,
          ...(f.properties.color ? { color: f.properties.color } : {}),
        },
      })),
  };
}

export function pathsToGeoJSON(ds: CampusDataset | null): FC {
  return {
    type: 'FeatureCollection',
    features: (ds?.features ?? [])
      .filter((f) => f.properties.kind === 'path' && f.geometry.type === 'LineString')
      .map((f) => ({
        type: 'Feature',
        id: f.properties.id,
        geometry: f.geometry,
        properties: {
          id: f.properties.id,
          name: f.properties.name ?? '',
          pathKind: f.properties.pathKind ?? 'footway',
          status: f.properties.verification.status,
          ...(f.properties.color ? { color: f.properties.color } : {}),
        },
      })),
  };
}

export function osmFootprintsToGeoJSON(osm: OsmCampusData | null): FC {
  return {
    type: 'FeatureCollection',
    features: (osm?.buildings ?? []).map((b) => ({
      type: 'Feature',
      id: b.properties.osmRef,
      geometry: b.geometry,
      properties: { osmRef: b.properties.osmRef, name: b.properties.tags.name ?? '' },
    })),
  };
}

export function boundaryToGeoJSON(g: Geometry | null): FC {
  if (!g) return EMPTY;
  return { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: g, properties: {} }] };
}

export function maskToGeoJSON(g: Geometry | null): FC {
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return EMPTY;
  return { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: outsideMask(g), properties: {} }] };
}

/** Route line plus dashed connectors for the off-network walk at each end. */
export function routeToGeoJSON(route: Route | null): { line: FC; points: FC } {
  if (!route || route.coordinates.length < 2) return { line: EMPTY, points: EMPTY };
  const c = route.coordinates;
  const features: Feature<Geometry, Record<string, unknown>>[] = [];
  let start = 0;
  let end = c.length;
  if (route.offNetwork.start > 1) {
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [c[0], c[1]] }, properties: { role: 'connector' } });
    start = 1;
  }
  if (route.offNetwork.end > 1) {
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [c[c.length - 2], c[c.length - 1]] }, properties: { role: 'connector' } });
    end = c.length - 1;
  }
  const main = c.slice(start, end);
  if (main.length >= 2) features.unshift({ type: 'Feature', geometry: { type: 'LineString', coordinates: main }, properties: { role: 'route' } });
  return {
    line: { type: 'FeatureCollection', features },
    points: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: c[0] }, properties: { role: 'start' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: c[c.length - 1] }, properties: { role: 'end' } },
      ],
    },
  };
}

export function userToGeoJSON(fix: LocationFix | null, heading?: number | null): FC {
  if (!fix) return EMPTY;
  const h = heading ?? fix.heading;
  const puckProps: Record<string, unknown> = { role: 'puck' };
  if (typeof h === 'number' && Number.isFinite(h)) puckProps.heading = h;
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: circlePolygon(fix.coordinate, Math.max(3, fix.accuracy)), properties: { role: 'accuracy' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: fix.coordinate }, properties: puckProps },
    ],
  };
}

export function selectionToGeoJSON(l: Landmark | null, extra?: Geometry | null): FC {
  const features: Feature<Geometry, Record<string, unknown>>[] = [];
  if (l?.footprint) features.push({ type: 'Feature', geometry: l.footprint, properties: {} });
  if (extra) features.push({ type: 'Feature', geometry: extra, properties: {} });
  return { type: 'FeatureCollection', features };
}

export function pointFeature(p: Position, props: Record<string, unknown> = {}): Feature<Geometry, Record<string, unknown>> {
  return { type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: props };
}
