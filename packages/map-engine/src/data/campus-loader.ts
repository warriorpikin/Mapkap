import { joinUrl } from '../config/registry';
import { bboxCenter, bufferBBox, emptyBBox, extendBBox, geometryBBox, geometryPositions, isValidBBox } from '../geo';
import { CampusRouter } from '../routing/router';
import { SearchIndex } from '../search/search';
import type { BBox, CampusConfig, CampusDataset, MultiPolygonGeometry, PolygonGeometry, Position, UniversityConfig } from '../types';
import { datasetBoundary, emptyDataset, importGeoJSON } from './dataset';
import { LandmarkDatabase } from './landmarks';
import {
  buildCampusDataQuery,
  buildCampusLocatorQuery,
  fallbackDataBBox,
  parseCampusData,
  pickCampusBoundary,
  runOverpass,
  type CampusBoundaryResult,
  type Fetcher,
  type OsmCampusData,
} from './osm';

/** Simple async key/value store (Cache API / IndexedDB on web, AsyncStorage on React Native). */
export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete?(key: string): Promise<void>;
}

export type LoadStage = 'dataset' | 'boundary' | 'osm' | 'indexes' | 'done';

export interface CampusLoadOptions {
  dataBaseUrl: string;
  fetcher: Fetcher;
  cache?: CacheStore;
  overpassEndpoints?: string[];
  signal?: AbortSignal;
  onProgress?: (stage: LoadStage) => void;
  /** Cached OSM data younger than this is used without refetching. Default 7 days. */
  maxCacheAgeMs?: number;
  /** Skip the cache and fetch fresh OSM data. */
  forceRefresh?: boolean;
  /** Skip OpenStreetMap entirely (offline / curated-only mode). */
  skipOsm?: boolean;
}

export type BoundarySource = 'kampusone' | 'osm' | 'none';
export type OsmSource = 'snapshot' | 'cache' | 'live' | 'stale-cache' | 'unavailable' | 'skipped';

export interface LoadedCampus {
  university: UniversityConfig;
  campus: CampusConfig;
  curated: CampusDataset;
  boundary: PolygonGeometry | MultiPolygonGeometry | null;
  boundarySource: BoundarySource;
  osmBoundary: CampusBoundaryResult | null;
  osm: OsmCampusData | null;
  osmSource: OsmSource;
  osmFetchedAt?: string;
  osmError?: string;
  /** Area for which data was loaded. */
  dataBBox: BBox | null;
  /** Best known centre of the campus. */
  center: Position | null;
  /** Area to frame on first load: the boundary, else the curated features. */
  extent: BBox | null;
  /** True when the only location we have is the registry anchor. */
  locationIsApproximate: boolean;
}

interface CachedOsm {
  savedAt: number;
  boundary: CampusBoundaryResult | null;
  data: OsmCampusData | null;
}

interface SnapshotFile {
  version: number;
  boundary: CampusBoundaryResult | null;
  data: OsmCampusData;
}

const DATA_BUFFER_M = 150;
const SEVEN_DAYS = 7 * 24 * 3600 * 1000;

export async function loadCuratedDataset(url: string, fetcher: Fetcher): Promise<CampusDataset> {
  const res = await fetcher(url);
  if (res.status === 404) return emptyDataset();
  if (!res.ok) throw new Error(`Could not load campus dataset (${res.status})`);
  const json = await res.json();
  return importGeoJSON(json).dataset;
}

export async function loadCampus(university: UniversityConfig, campus: CampusConfig, opts: CampusLoadOptions): Promise<LoadedCampus> {
  const { fetcher } = opts;
  opts.onProgress?.('dataset');
  let curated = emptyDataset();
  if (campus.dataset) {
    try {
      curated = await loadCuratedDataset(joinUrl(opts.dataBaseUrl, campus.dataset), fetcher);
    } catch (err) {
      // A missing/invalid curated dataset should not stop the map from loading.
      console.warn('[kampusone] curated dataset unavailable', err);
    }
  }

  const curatedBoundary = datasetBoundary(curated);
  const cacheKey = `k1:osm:v1:${university.id}:${campus.id}`;
  let osmBoundary: CampusBoundaryResult | null = null;
  let osm: OsmCampusData | null = null;
  let osmSource: OsmSource = opts.skipOsm ? 'skipped' : 'unavailable';
  let osmError: string | undefined;

  if (!opts.skipOsm) {
    // 1. Committed snapshot
    if (campus.osmSnapshot && !opts.forceRefresh) {
      try {
        const res = await fetcher(joinUrl(opts.dataBaseUrl, campus.osmSnapshot));
        if (res.ok) {
          const snap = (await res.json()) as SnapshotFile;
          if (snap?.data?.highways) {
            osm = snap.data;
            osmBoundary = snap.boundary;
            osmSource = 'snapshot';
          }
        }
      } catch {
        /* fall through */
      }
    }
    // 2. Local cache
    let stale: CachedOsm | null = null;
    if (!osm && opts.cache && !opts.forceRefresh) {
      try {
        const raw = await opts.cache.get(cacheKey);
        if (raw) {
          const c = JSON.parse(raw) as CachedOsm;
          if (Date.now() - c.savedAt < (opts.maxCacheAgeMs ?? SEVEN_DAYS)) {
            osm = c.data;
            osmBoundary = c.boundary;
            osmSource = 'cache';
          } else stale = c;
        }
      } catch {
        /* ignore corrupt cache */
      }
    }
    // 3. Live Overpass
    if (!osm) {
      try {
        if (campus.osm && campus.anchor) {
          opts.onProgress?.('boundary');
          const locJson = await runOverpass(buildCampusLocatorQuery(campus.anchor, campus.osm), {
            fetcher,
            endpoints: opts.overpassEndpoints,
            signal: opts.signal,
          });
          osmBoundary = pickCampusBoundary(locJson, campus.anchor, campus.osm);
        }
        const area = curatedBoundary ?? osmBoundary?.geometry ?? null;
        const bbox = area ? bufferBBox(geometryBBox(area), DATA_BUFFER_M) : campus.anchor ? fallbackDataBBox(campus.anchor, campus.osm) : null;
        if (bbox) {
          opts.onProgress?.('osm');
          const json = await runOverpass(buildCampusDataQuery(bbox), { fetcher, endpoints: opts.overpassEndpoints, signal: opts.signal });
          osm = parseCampusData(json, bbox);
          osmSource = 'live';
          if (opts.cache) {
            const payload: CachedOsm = { savedAt: Date.now(), boundary: osmBoundary, data: osm };
            opts.cache.set(cacheKey, JSON.stringify(payload)).catch(() => undefined);
          }
        }
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        osmError = err instanceof Error ? err.message : String(err);
        if (stale) {
          osm = stale.data;
          osmBoundary = stale.boundary;
          osmSource = 'stale-cache';
        }
      }
    }
  }

  const boundary = curatedBoundary ?? osmBoundary?.geometry ?? null;
  const boundarySource: BoundarySource = curatedBoundary ? 'kampusone' : osmBoundary ? 'osm' : 'none';
  const dataBBox = osm?.bbox ?? (boundary ? bufferBBox(geometryBBox(boundary), DATA_BUFFER_M) : null);
  let extent: BBox | null = boundary ? geometryBBox(boundary) : null;
  if (!extent && curated.features.length) {
    const b = emptyBBox();
    for (const f of curated.features) for (const p of geometryPositions(f.geometry)) extendBBox(b, p);
    if (isValidBBox(b)) extent = b;
  }
  let center: Position | null = null;
  if (campus.camera?.center) center = campus.camera.center;
  else if (extent) center = bboxCenter(extent);
  else if (campus.anchor) center = [campus.anchor.lng, campus.anchor.lat];

  opts.onProgress?.('done');
  return {
    university,
    campus,
    curated,
    boundary,
    boundarySource,
    osmBoundary,
    osm,
    osmSource,
    osmFetchedAt: osm?.fetchedAt,
    osmError,
    dataBBox,
    center,
    extent,
    locationIsApproximate: !campus.camera?.center && !extent,
  };
}

export interface CampusIndexes {
  landmarks: LandmarkDatabase;
  search: SearchIndex;
  router: CampusRouter;
}

/** Build the landmark database, search index and router for a loaded campus. */
export function buildCampusIndexes(loaded: LoadedCampus, curatedOverride?: CampusDataset): CampusIndexes {
  const curated = curatedOverride ?? loaded.curated;
  const landmarks = new LandmarkDatabase(loaded.campus.id);
  landmarks.setOsm(loaded.osm);
  landmarks.setCurated(curated);
  const search = new SearchIndex();
  search.setLandmarks(landmarks.all());
  const router = CampusRouter.fromData(loaded.osm, curated);
  return { landmarks, search, router };
}
