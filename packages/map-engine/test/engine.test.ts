import { describe, expect, it } from 'vitest';
import {
  buildMapStyle,
  CampusRouter,
  DEFAULT_STYLE_CONFIG,
  destination,
  exportDataset,
  haversine,
  History,
  importGeoJSON,
  LandmarkDatabase,
  NavigationSession,
  newFeature,
  parseCampusData,
  pickCampusBoundary,
  resolveStyleConfig,
  SearchIndex,
  stitchRings,
  validateRegistry,
  type OverpassResponse,
  type Position,
} from '../src';

/**
 * A synthetic campus (NOT real coordinates of any university — test fixture only).
 * Square of four roads with a diagonal footpath across the middle.
 *
 *   C ─────── D
 *   │      ╱  │
 *   │    ╱    │       roads around, footpath A→D diagonal
 *   │  ╱      │
 *   A ─────── B
 */
const O: Position = [0, 0];
const A = O;
const B = destination(O, 400, 90);
const C = destination(O, 400, 0);
const D = destination(C, 400, 90);
const ll = (p: Position) => ({ lat: p[1], lon: p[0] });

const overpass: OverpassResponse = {
  elements: [
    { type: 'way', id: 1, tags: { highway: 'residential', name: 'South Road' }, geometry: [ll(A), ll(B)] },
    { type: 'way', id: 2, tags: { highway: 'residential', name: 'East Road', oneway: 'yes' }, geometry: [ll(B), ll(D)] },
    { type: 'way', id: 3, tags: { highway: 'residential', name: 'North Road' }, geometry: [ll(D), ll(C)] },
    { type: 'way', id: 4, tags: { highway: 'service', name: 'West Road', access: 'private' }, geometry: [ll(C), ll(A)] },
    { type: 'way', id: 5, tags: { highway: 'footway' }, geometry: [ll(A), ll(D)] },
    {
      type: 'way',
      id: 10,
      tags: { building: 'university', name: 'Faculty of Engineering' },
      geometry: [ll(destination(O, 100, 45)), ll(destination(O, 140, 45)), ll(destination(O, 140, 60)), ll(destination(O, 100, 45))],
    },
    { type: 'node', id: 20, lat: B[1], lon: B[0], tags: { barrier: 'gate', name: 'Main Gate' } },
    { type: 'node', id: 21, lat: C[1], lon: C[0], tags: { amenity: 'atm', operator: 'First Bank' } },
    { type: 'node', id: 22, lat: D[1], lon: D[0], tags: { amenity: 'library', name: 'John Harris Library' } },
    { type: 'node', id: 23, lat: D[1] + 0.00001, lon: D[0], tags: {} },
  ],
};

describe('OSM parsing', () => {
  const data = parseCampusData(overpass, [-1, -1, 1, 1]);
  it('separates highways, buildings and pois', () => {
    expect(data.highways).toHaveLength(5);
    expect(data.buildings).toHaveLength(1);
    expect(data.pois.map((p) => p.properties.osmRef).sort()).toEqual(['node/20', 'node/21', 'node/22', 'node/23']);
  });

  it('stitches multipolygon fragments', () => {
    const rings = stitchRings([
      [A, B],
      [D, B],
      [D, C, A],
    ]);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
  });

  it('picks the campus boundary closest to the anchor', () => {
    const json: OverpassResponse = {
      elements: [
        { type: 'way', id: 100, tags: { amenity: 'university', name: 'University of Testland' }, geometry: [ll(A), ll(B), ll(D), ll(C), ll(A)] },
        { type: 'way', id: 101, tags: { amenity: 'university', name: 'Other College' }, geometry: [ll(A), ll(B), ll(D), ll(A)] },
      ],
    };
    const b = pickCampusBoundary(json, { lat: 0.001, lng: 0.001, precision: 'approximate', source: 'test' }, { match: 'Testland' });
    expect(b?.refs).toEqual(['way/100']);
    expect(b?.geometry.type).toBe('Polygon');
  });
});

describe('Landmark database', () => {
  const data = parseCampusData(overpass, [-1, -1, 1, 1]);
  it('builds landmarks with categories and verification', () => {
    const db = new LandmarkDatabase('test');
    db.setOsm(data);
    const names = db.all().map((l) => l.name).sort();
    expect(names).toEqual(['Faculty of Engineering', 'First Bank ATM', 'John Harris Library', 'Main Gate']);
    expect(db.all().every((l) => l.verification.status === 'osm')).toBe(true);
    expect(db.all().find((l) => l.name === 'Main Gate')?.category).toBe('gate');
    expect(db.all().find((l) => l.name === 'Faculty of Engineering')?.category).toBe('faculty');
  });

  it('lets curated data override OSM objects it adopted', () => {
    const db = new LandmarkDatabase('test');
    db.setOsm(data);
    const curated = newFeature('landmark', { type: 'Point', coordinates: D }, {
      name: 'John Harris Library (main entrance)',
      category: 'library',
      osmRef: 'node/22',
      verification: { status: 'verified', source: 'Site survey' },
    });
    db.setCurated({ type: 'FeatureCollection', features: [curated] });
    const libs = db.byCategory('library');
    expect(libs).toHaveLength(1);
    expect(libs[0].verification.status).toBe('verified');
  });
});

describe('Routing', () => {
  const data = parseCampusData(overpass, [-1, -1, 1, 1]);
  const router = CampusRouter.fromData(data, null);

  it('walks along the diagonal footpath', () => {
    const r = router.route(A, D, 'walk', 'Library');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.route.distance).toBeCloseTo(haversine(A, D), -1);
    expect(r.route.footpathShare).toBeGreaterThan(0.95);
    expect(r.route.steps[r.route.steps.length - 1].instruction).toBe('Arrive at Library');
  });

  it('drives on roads only and respects one-way streets', () => {
    const toD = router.route(A, D, 'drive');
    expect(toD.ok).toBe(true);
    if (toD.ok) expect(toD.route.distance).toBeCloseTo(800, -1);
    // D → B on East Road is against the one-way: must go round via C and A.
    const back = router.route(D, B, 'drive');
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.route.distance).toBeCloseTo(1200, -1);
  });

  it('treats access=private campus roads as usable', () => {
    const r = router.route(C, A, 'drive');
    expect(r.ok && r.route.distance).toBeCloseTo(400, -1);
  });

  it('snaps points off the network and reports the connector distance', () => {
    const near = destination(destination(A, 200, 90), 20, 180); // 20 m south of South Road
    const r = router.route(near, B, 'walk');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.route.offNetwork.start).toBeGreaterThan(15);
      expect(r.route.distance).toBeCloseTo(220, -1);
    }
  });

  it('prefers a curated shortcut and connects it to the network', () => {
    const mid = destination(A, 200, 90); // middle of South Road
    const midNorth = destination(C, 200, 90); // middle of North Road
    const shortcut = newFeature('path', { type: 'LineString', coordinates: [mid, midNorth] }, { pathKind: 'shortcut' });
    const r2 = CampusRouter.fromData(data, { type: 'FeatureCollection', features: [shortcut] });
    const r = r2.route(mid, midNorth, 'walk');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.route.distance).toBeCloseTo(400, -1);
  });

  it('fails gracefully far from the network', () => {
    const far = destination(A, 5000, 200);
    const r = router.route(far, B, 'walk');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('too-far-from-network');
  });
});

describe('Search', () => {
  const data = parseCampusData(overpass, [-1, -1, 1, 1]);
  const db = new LandmarkDatabase('test');
  db.setOsm(data);
  const idx = new SearchIndex();
  idx.setLandmarks(db.all());

  it('expands abbreviations', () => {
    expect(idx.search('fac of eng')[0]?.landmark.name).toBe('Faculty of Engineering');
  });
  it('tolerates typos', () => {
    expect(idx.search('libary')[0]?.landmark.name).toBe('John Harris Library');
  });
  it('finds by category word', () => {
    expect(idx.search('atm')[0]?.landmark.name).toBe('First Bank ATM');
    expect(idx.search('gates')[0]?.landmark.name).toBe('Main Gate');
  });
});

describe('Datasets', () => {
  it('imports arbitrary GeoJSON and exports stably', () => {
    const res = importGeoJSON({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [5.6, 6.4] }, properties: { name: 'X', category: 'food' } },
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[5.6, 6.4], [5.61, 6.41]] }, properties: { pathKind: 'shortcut' } },
        { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [] }, properties: {} },
      ],
    });
    expect(res.imported).toBe(2);
    expect(res.skipped).toBe(1);
    expect(res.dataset.features[0].properties.kind).toBe('landmark');
    expect(res.dataset.features[0].properties.verification.status).toBe('unverified');
    const out = JSON.parse(exportDataset(res.dataset));
    expect(out.features[0].properties.kind).toBe('path');
  });
});

describe('Style', () => {
  it('builds a valid-looking MapLibre style', () => {
    const cfg = resolveStyleConfig({ themes: { dark: { route: '#ff0000' } }, layers: { routingNetwork: true }, bogus: 1 });
    expect(cfg.themes.dark.route).toBe('#ff0000');
    expect(cfg.themes.dark.water).toBe(DEFAULT_STYLE_CONFIG.themes.dark.water);
    const style = buildMapStyle(cfg, { theme: 'dark', threeD: true, editor: true });
    expect(style.version).toBe(8);
    const ids = style.layers.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of style.layers) if (l.source) expect(style.sources[l.source]).toBeDefined();
    expect(style.layers.find((l) => l.id === 'building-3d')?.layout?.visibility).toBe('visible');
    expect(style.layers.find((l) => l.id === 'k1-network')?.layout?.visibility).toBe('visible');
  });

  it('can embed overlay data for renderers without setData', () => {
    const fc = { type: 'FeatureCollection', features: [] as unknown[] };
    const style = buildMapStyle(DEFAULT_STYLE_CONFIG, { theme: 'light', threeD: false, overlayData: { 'k1-landmarks': fc } });
    expect((style.sources['k1-landmarks'] as { data: unknown }).data).toBe(fc);
    expect(style.sources['k1-draw']).toBeUndefined();
  });
});

describe('Navigation', () => {
  const data = parseCampusData(overpass, [-1, -1, 1, 1]);
  const router = CampusRouter.fromData(data, null);
  it('tracks progress and off-route', () => {
    const r = router.route(A, B, 'walk');
    if (!r.ok) throw new Error('route failed');
    const nav = new NavigationSession(r.route);
    const half = nav.update({ coordinate: destination(A, 200, 90), accuracy: 5, timestamp: 0 });
    expect(half.progress).toBeCloseTo(0.5, 1);
    expect(half.offRoute).toBe(false);
    const away = destination(A, 200, 0);
    nav.update({ coordinate: away, accuracy: 5, timestamp: 1 });
    expect(nav.update({ coordinate: away, accuracy: 5, timestamp: 2 }).offRoute).toBe(true);
    expect(nav.update({ coordinate: B, accuracy: 5, timestamp: 3 }).arrived).toBe(true);
  });
});

describe('History and registry', () => {
  it('undoes and redoes', () => {
    const h = new History(1);
    h.push(2);
    h.push(3);
    expect(h.undo()).toBe(2);
    expect(h.redo()).toBe(3);
    h.undo();
    h.push(9);
    expect(h.canRedo).toBe(false);
  });
  it('validates the registry', () => {
    expect(validateRegistry({ universities: [{ id: 'X', name: '', shortName: 'x', campuses: [] }] }).length).toBeGreaterThan(0);
  });
});
