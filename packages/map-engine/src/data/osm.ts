/**
 * OpenStreetMap ingestion via the Overpass API.
 *
 * Data © OpenStreetMap contributors, available under the Open Database License (ODbL).
 * Anything derived from it and committed to this repository must keep that attribution.
 */
import { bboxAround, closeRing, geometryBBox, haversine, pointInPolygon, polygonArea, polygonLabelPoint, positionKey } from '../geo';
import type {
  BBox,
  CampusAnchor,
  CampusOsmConfig,
  Feature,
  LineStringGeometry,
  MultiPolygonGeometry,
  PointGeometry,
  PolygonGeometry,
  Position,
} from '../types';

export const DEFAULT_OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export interface OsmProps {
  /** "node/1", "way/2", "relation/3" */
  osmRef: string;
  tags: Record<string, string>;
}

export type OsmLine = Feature<LineStringGeometry, OsmProps>;
export type OsmArea = Feature<PolygonGeometry | MultiPolygonGeometry, OsmProps>;
export type OsmPoint = Feature<PointGeometry, OsmProps>;

export interface OsmCampusData {
  fetchedAt: string;
  bbox: BBox;
  /** Every `highway=*` way (used for routing). */
  highways: OsmLine[];
  /** Building footprints. */
  buildings: OsmArea[];
  /** Point features (amenities, shops, gates, …). */
  pois: OsmPoint[];
  /** Non-building areas that are interesting (pitches, car parks, …). */
  areas: OsmArea[];
}

export interface CampusBoundaryResult {
  geometry: PolygonGeometry | MultiPolygonGeometry;
  refs: string[];
  names: string[];
  bbox: BBox;
}

// ---------------------------------------------------------------------------
// Query builders
// ---------------------------------------------------------------------------

function bboxToOverpass(b: BBox): string {
  // Overpass wants south,west,north,east
  return `${b[1].toFixed(6)},${b[0].toFixed(6)},${b[3].toFixed(6)},${b[2].toFixed(6)}`;
}

/** Finds `amenity=university|college` objects around a campus anchor. */
export function buildCampusLocatorQuery(anchor: CampusAnchor, osm: CampusOsmConfig): string {
  if (osm.boundaryRef) {
    const [type, id] = osm.boundaryRef.split('/');
    return `[out:json][timeout:30];${type}(${Number(id)});out body geom;`;
  }
  const r = Math.round(osm.searchRadiusM ?? 2500);
  const at = `${anchor.lat.toFixed(6)},${anchor.lng.toFixed(6)}`;
  return [
    '[out:json][timeout:30];',
    '(',
    `way["amenity"~"^(university|college)$"](around:${r},${at});`,
    `relation["amenity"~"^(university|college)$"](around:${r},${at});`,
    ');',
    'out body geom;',
  ].join('');
}

/** Everything needed for one campus: paths, buildings and points of interest. */
export function buildCampusDataQuery(bbox: BBox): string {
  return [
    `[out:json][timeout:90][bbox:${bboxToOverpass(bbox)}];`,
    '(',
    'way["highway"];',
    'way["building"];',
    'relation["building"]["type"="multipolygon"];',
    'node["amenity"];',
    'way["amenity"];',
    'node["shop"];',
    'way["shop"];',
    'node["office"];',
    'way["office"];',
    'nwr["healthcare"];',
    'nwr["leisure"~"^(sports_centre|stadium|pitch|swimming_pool|fitness_centre|track|sports_hall)$"];',
    'node["barrier"~"^(gate|entrance|lift_gate)$"];',
    'node["entrance"];',
    'node["highway"="bus_stop"];',
    'node["public_transport"];',
    'nwr["tourism"="hostel"];',
    ');',
    'out body geom;',
  ].join('');
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

export type Fetcher = (url: string, init?: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

/** POST a query to the first Overpass endpoint that answers. */
export async function runOverpass(
  query: string,
  opts: { fetcher: Fetcher; endpoints?: string[]; signal?: AbortSignal },
): Promise<OverpassResponse> {
  const endpoints = opts.endpoints?.length ? opts.endpoints : DEFAULT_OVERPASS_ENDPOINTS;
  let lastError: unknown = null;
  for (const url of endpoints) {
    try {
      const res = await opts.fetcher(url, {
        method: 'POST',
        body: `data=${encodeURIComponent(query)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: opts.signal,
      });
      if (!res.ok) {
        lastError = new Error(`Overpass ${url} answered ${res.status}`);
        continue;
      }
      const json = (await res.json()) as OverpassResponse;
      if (!json || !Array.isArray(json.elements)) {
        lastError = new Error(`Overpass ${url} returned an unexpected payload`);
        continue;
      }
      return json;
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('All Overpass endpoints failed');
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

interface OverpassLatLon {
  lat: number;
  lon: number;
}
interface OverpassNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}
interface OverpassWay {
  type: 'way';
  id: number;
  geometry?: Array<OverpassLatLon | null>;
  tags?: Record<string, string>;
}
interface OverpassRelation {
  type: 'relation';
  id: number;
  members?: Array<{ type: string; ref: number; role: string; geometry?: Array<OverpassLatLon | null> }>;
  tags?: Record<string, string>;
}
export type OverpassElement = OverpassNode | OverpassWay | OverpassRelation;
export interface OverpassResponse {
  elements: OverpassElement[];
  osm3s?: { timestamp_osm_base?: string };
}

function toPositions(geom: Array<OverpassLatLon | null> | undefined): Position[] {
  if (!geom) return [];
  const out: Position[] = [];
  for (const g of geom) if (g) out.push([g.lon, g.lat]);
  return out;
}

function isClosed(c: Position[]): boolean {
  return c.length >= 4 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1];
}

const AREA_HIGHWAY_VALUES = new Set(['pedestrian', 'footway', 'service', 'platform']);

/** Decide if a closed way represents an area rather than a line. */
function wayIsArea(tags: Record<string, string>): boolean {
  if (tags.area === 'yes') return true;
  if (tags.area === 'no') return false;
  if (tags.highway) return false;
  return Boolean(tags.building || tags.amenity || tags.leisure || tags.shop || tags.office || tags.landuse || tags.tourism || tags.healthcare);
}

/**
 * Join way fragments into closed rings (used for multipolygon relations).
 * Fragments that cannot be closed are dropped.
 */
export function stitchRings(parts: Position[][]): Position[][] {
  const pending = parts.filter((p) => p.length >= 2).map((p) => p.slice());
  const rings: Position[][] = [];
  while (pending.length) {
    let ring = pending.shift()!;
    let guard = 0;
    while (!isClosed(ring) && guard++ < 10_000) {
      const endKey = positionKey(ring[ring.length - 1]);
      let joined = false;
      for (let i = 0; i < pending.length; i++) {
        const p = pending[i];
        if (positionKey(p[0]) === endKey) {
          ring = ring.concat(p.slice(1));
        } else if (positionKey(p[p.length - 1]) === endKey) {
          ring = ring.concat(p.slice(0, -1).reverse());
        } else continue;
        pending.splice(i, 1);
        joined = true;
        break;
      }
      if (!joined) break;
    }
    if (isClosed(ring)) rings.push(ring);
  }
  return rings;
}

/** Build a (multi)polygon from a multipolygon relation's members. */
export function relationToPolygon(rel: OverpassRelation): PolygonGeometry | MultiPolygonGeometry | null {
  const members = rel.members ?? [];
  const outers = stitchRings(members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => toPositions(m.geometry)));
  const inners = stitchRings(members.filter((m) => m.type === 'way' && m.role === 'inner').map((m) => toPositions(m.geometry)));
  if (outers.length === 0) return null;
  const polys: Position[][][] = outers.map((o) => [o]);
  for (const inner of inners) {
    const probe = inner[0];
    const host = polys.find((p) => pointInPolygon(probe, { type: 'Polygon', coordinates: [p[0]] }));
    if (host) host.push(inner);
  }
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

/** Convert a raw Overpass response into campus data. */
export function parseCampusData(json: OverpassResponse, bbox: BBox): OsmCampusData {
  const highways: OsmLine[] = [];
  const buildings: OsmArea[] = [];
  const pois: OsmPoint[] = [];
  const areas: OsmArea[] = [];
  const seen = new Set<string>();

  for (const el of json.elements) {
    const ref = `${el.type}/${el.id}`;
    if (seen.has(ref)) continue;
    seen.add(ref);
    const tags = el.tags ?? {};

    if (el.type === 'node') {
      if (!el.tags) continue; // untagged geometry node
      pois.push({ type: 'Feature', id: ref, geometry: { type: 'Point', coordinates: [el.lon, el.lat] }, properties: { osmRef: ref, tags } });
      continue;
    }

    if (el.type === 'way') {
      const coords = toPositions(el.geometry);
      if (coords.length < 2) continue;
      if (tags.highway && !(tags.area === 'yes' && isClosed(coords))) {
        highways.push({ type: 'Feature', id: ref, geometry: { type: 'LineString', coordinates: coords }, properties: { osmRef: ref, tags } });
        continue;
      }
      if (tags.highway && tags.area === 'yes' && AREA_HIGHWAY_VALUES.has(tags.highway)) {
        // Pedestrian plazas: walk around their edge so they connect to the network.
        highways.push({ type: 'Feature', id: ref, geometry: { type: 'LineString', coordinates: coords }, properties: { osmRef: ref, tags: { ...tags, highway: 'footway' } } });
        continue;
      }
      if (isClosed(coords) && wayIsArea(tags)) {
        const f: OsmArea = { type: 'Feature', id: ref, geometry: { type: 'Polygon', coordinates: [coords] }, properties: { osmRef: ref, tags } };
        if (tags.building && tags.building !== 'no') buildings.push(f);
        else areas.push(f);
      }
      continue;
    }

    if (el.type === 'relation') {
      const geom = relationToPolygon(el);
      if (!geom) continue;
      const f: OsmArea = { type: 'Feature', id: ref, geometry: geom, properties: { osmRef: ref, tags } };
      if (tags.building && tags.building !== 'no') buildings.push(f);
      else areas.push(f);
    }
  }

  return {
    fetchedAt: json.osm3s?.timestamp_osm_base ?? new Date().toISOString(),
    bbox,
    highways,
    buildings,
    pois,
    areas,
  };
}

const NAME_KEYS = ['name', 'name:en', 'alt_name', 'short_name', 'official_name', 'old_name'];

/**
 * Pick the campus boundary from a locator response.
 * All matching objects within the search radius are merged into one geometry,
 * because campuses are often mapped as several adjacent polygons.
 */
export function pickCampusBoundary(json: OverpassResponse, anchor: CampusAnchor | undefined, osm: CampusOsmConfig): CampusBoundaryResult | null {
  let re: RegExp;
  try {
    re = new RegExp(osm.match, 'i');
  } catch {
    re = /$^/;
  }
  const candidates: Array<{ ref: string; name: string; geometry: PolygonGeometry | MultiPolygonGeometry; distance: number; area: number }> = [];

  for (const el of json.elements) {
    const tags = el.tags ?? {};
    const names = NAME_KEYS.map((k) => tags[k]).filter(Boolean) as string[];
    if (!osm.boundaryRef && !names.some((n) => re.test(n))) continue;
    let geometry: PolygonGeometry | MultiPolygonGeometry | null = null;
    if (el.type === 'way') {
      const c = closeRing(toPositions(el.geometry));
      if (c.length >= 4) geometry = { type: 'Polygon', coordinates: [c] };
    } else if (el.type === 'relation') {
      geometry = relationToPolygon(el);
    }
    if (!geometry) continue;
    const anchorPos: Position | null = anchor ? [anchor.lng, anchor.lat] : null;
    const distance = anchorPos ? (pointInPolygon(anchorPos, geometry) ? 0 : haversine(anchorPos, polygonLabelPoint(geometry))) : 0;
    candidates.push({ ref: `${el.type}/${el.id}`, name: names[0] ?? '', geometry, distance, area: polygonArea(geometry) });
  }
  if (candidates.length === 0) return null;

  // Ignore tiny polygons (often a single building mis-tagged as the university)
  // when a bigger candidate exists.
  const maxArea = Math.max(...candidates.map((c) => c.area));
  const kept = candidates.filter((c) => c.area >= maxArea * 0.02).sort((a, b) => a.distance - b.distance);

  const polys: Position[][][] = [];
  for (const c of kept) {
    if (c.geometry.type === 'Polygon') polys.push(c.geometry.coordinates);
    else polys.push(...c.geometry.coordinates);
  }
  const geometry: PolygonGeometry | MultiPolygonGeometry = polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
  return {
    geometry,
    refs: kept.map((c) => c.ref),
    names: Array.from(new Set(kept.map((c) => c.name).filter(Boolean))),
    bbox: geometryBBox(geometry),
  };
}

/** The area to download data for when no boundary is known yet. */
export function fallbackDataBBox(anchor: CampusAnchor, osm?: CampusOsmConfig): BBox {
  return bboxAround([anchor.lng, anchor.lat], Math.min(osm?.searchRadiusM ?? 1500, 2500));
}

/** Short, human description of an OSM feature's type (e.g. "Building", "Footpath"). */
export function describeOsmTags(tags: Record<string, string>): string {
  if (tags.highway) {
    const h = tags.highway;
    if (h === 'footway' || h === 'path' || h === 'pedestrian') return 'Footpath';
    if (h === 'steps') return 'Steps';
    return 'Road';
  }
  if (tags.amenity) return tags.amenity.replace(/_/g, ' ');
  if (tags.shop) return `${tags.shop.replace(/_/g, ' ')} shop`;
  if (tags.leisure) return tags.leisure.replace(/_/g, ' ');
  if (tags.building) return tags.building === 'yes' ? 'Building' : `${tags.building.replace(/_/g, ' ')} building`;
  return 'Place';
}
