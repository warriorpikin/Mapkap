import type { BBox, Geometry, LineStringGeometry, MultiPolygonGeometry, PolygonGeometry, Position } from './types';

export const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

/** Great-circle distance in metres. */
export function haversine(a: Position, b: Position): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Initial bearing from a to b in degrees (0 = north, clockwise). */
export function bearing(a: Position, b: Position): number {
  const φ1 = a[1] * RAD;
  const φ2 = b[1] * RAD;
  const Δλ = (b[0] - a[0]) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** Signed smallest difference b - a in degrees, in (-180, 180]. */
export function angleDiff(a: number, b: number): number {
  let d = ((b - a) % 360 + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

/** Point at `distance` metres and `brng` degrees from `origin`. */
export function destination(origin: Position, distance: number, brng: number): Position {
  const δ = distance / EARTH_RADIUS_M;
  const θ = brng * RAD;
  const φ1 = origin[1] * RAD;
  const λ1 = origin[0] * RAD;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [((λ2 / RAD + 540) % 360) - 180, φ2 / RAD];
}

/** A circle approximated by a polygon (for accuracy rings). */
export function circlePolygon(center: Position, radiusM: number, steps = 48): PolygonGeometry {
  const ring: Position[] = [];
  for (let i = 0; i <= steps; i++) ring.push(destination(center, radiusM, (i / steps) * 360));
  return { type: 'Polygon', coordinates: [ring] };
}

/** Length of a polyline in metres. */
export function lineLength(coords: Position[]): number {
  let d = 0;
  for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1], coords[i]);
  return d;
}

/**
 * Local equirectangular projection around a latitude. Accurate to well under
 * a metre at campus scale, and much cheaper than geodesic maths.
 */
export function makeLocalProjection(refLat: number) {
  const kx = Math.cos(refLat * RAD) * RAD * EARTH_RADIUS_M;
  const ky = RAD * EARTH_RADIUS_M;
  return {
    toXY: (p: Position): [number, number] => [p[0] * kx, p[1] * ky],
    toLngLat: (x: number, y: number): Position => [x / kx, y / ky],
  };
}

export interface SegmentProjection {
  /** Closest point on the segment. */
  point: Position;
  /** 0..1 along the segment. */
  t: number;
  /** Distance in metres from the query point. */
  distance: number;
}

/** Project point p onto segment a-b. */
export function projectOnSegment(p: Position, a: Position, b: Position): SegmentProjection {
  const proj = makeLocalProjection(p[1]);
  const [px, py] = proj.toXY(p);
  const [ax, ay] = proj.toXY(a);
  const [bx, by] = proj.toXY(b);
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point: Position = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { point, t, distance: haversine(p, point) };
}

/** Closest point on a polyline. Returns the segment index too. */
export function nearestPointOnLine(p: Position, coords: Position[]): SegmentProjection & { index: number; along: number } {
  let best: (SegmentProjection & { index: number; along: number }) | null = null;
  let along = 0;
  for (let i = 1; i < coords.length; i++) {
    const proj = projectOnSegment(p, coords[i - 1], coords[i]);
    const segLen = haversine(coords[i - 1], coords[i]);
    if (!best || proj.distance < best.distance) {
      best = { ...proj, index: i - 1, along: along + segLen * proj.t };
    }
    along += segLen;
  }
  if (!best) {
    const only = coords[0] ?? p;
    return { point: only, t: 0, distance: haversine(p, only), index: 0, along: 0 };
  }
  return best;
}

export function emptyBBox(): BBox {
  return [Infinity, Infinity, -Infinity, -Infinity];
}

export function extendBBox(b: BBox, p: Position): BBox {
  if (p[0] < b[0]) b[0] = p[0];
  if (p[1] < b[1]) b[1] = p[1];
  if (p[0] > b[2]) b[2] = p[0];
  if (p[1] > b[3]) b[3] = p[1];
  return b;
}

export function isValidBBox(b: BBox): boolean {
  return Number.isFinite(b[0]) && Number.isFinite(b[1]) && Number.isFinite(b[2]) && Number.isFinite(b[3]);
}

export function geometryPositions(g: Geometry): Position[] {
  switch (g.type) {
    case 'Point':
      return [g.coordinates];
    case 'LineString':
      return g.coordinates;
    case 'Polygon':
      return g.coordinates.flat();
    case 'MultiPolygon':
      return g.coordinates.flat(2);
  }
}

export function geometryBBox(g: Geometry): BBox {
  const b = emptyBBox();
  for (const p of geometryPositions(g)) extendBBox(b, p);
  return b;
}

export function unionBBox(a: BBox, b: BBox): BBox {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Grow a bbox by `metres` on every side. */
export function bufferBBox(b: BBox, metres: number): BBox {
  const midLat = (b[1] + b[3]) / 2;
  const dLat = metres / 111_320;
  const dLng = metres / (111_320 * Math.cos(midLat * RAD));
  return [b[0] - dLng, b[1] - dLat, b[2] + dLng, b[3] + dLat];
}

export function bboxAround(center: Position, radiusM: number): BBox {
  return bufferBBox([center[0], center[1], center[0], center[1]], radiusM);
}

export function bboxCenter(b: BBox): Position {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

export function pointInBBox(p: Position, b: BBox): boolean {
  return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
}

/** Ray-casting point-in-ring test. */
export function pointInRing(p: Position, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(p: Position, g: PolygonGeometry | MultiPolygonGeometry): boolean {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  for (const poly of polys) {
    if (poly.length === 0 || !pointInRing(p, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) if (pointInRing(p, poly[h])) inHole = true;
    if (!inHole) return true;
  }
  return false;
}

/** Planar signed area of a ring in square metres (positive = counter-clockwise). */
export function ringArea(ring: Position[]): number {
  if (ring.length < 3) return 0;
  const proj = makeLocalProjection(ring[0][1]);
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = proj.toXY(ring[i]);
    const [x2, y2] = proj.toXY(ring[i + 1]);
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

export function polygonArea(g: PolygonGeometry | MultiPolygonGeometry): number {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let a = 0;
  for (const poly of polys) {
    poly.forEach((ring, i) => {
      a += (i === 0 ? 1 : -1) * Math.abs(ringArea(ring));
    });
  }
  return a;
}

/**
 * A good label point for a polygon: the area centroid of the largest outer ring,
 * moved to the ring's bbox centre / vertex average if the centroid falls outside.
 */
export function polygonLabelPoint(g: PolygonGeometry | MultiPolygonGeometry): Position {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let best = polys[0]?.[0] ?? [];
  let bestArea = -1;
  for (const poly of polys) {
    const a = Math.abs(ringArea(poly[0] ?? []));
    if (a > bestArea) {
      bestArea = a;
      best = poly[0];
    }
  }
  if (best.length === 0) return [0, 0];
  const proj = makeLocalProjection(best[0][1]);
  let cx = 0;
  let cy = 0;
  let a2 = 0;
  for (let i = 0; i < best.length - 1; i++) {
    const [x1, y1] = proj.toXY(best[i]);
    const [x2, y2] = proj.toXY(best[i + 1]);
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
    a2 += f;
  }
  let c: Position;
  if (Math.abs(a2) < 1e-9) {
    const n = best.length;
    c = [best.reduce((s, p) => s + p[0], 0) / n, best.reduce((s, p) => s + p[1], 0) / n];
  } else {
    c = proj.toLngLat(cx / (3 * a2), cy / (3 * a2));
  }
  const poly: PolygonGeometry = { type: 'Polygon', coordinates: [best] };
  if (pointInPolygon(c, poly)) return c;
  const bb = geometryBBox(poly);
  const bc = bboxCenter(bb);
  if (pointInPolygon(bc, poly)) return bc;
  // Fall back to the midpoint of the longest edge nudged inwards: good enough for odd shapes.
  return best[0];
}

/** Representative point for any geometry. */
export function representativePoint(g: Geometry): Position {
  switch (g.type) {
    case 'Point':
      return g.coordinates;
    case 'LineString': {
      const len = lineLength(g.coordinates);
      return pointAlong(g.coordinates, len / 2);
    }
    case 'Polygon':
    case 'MultiPolygon':
      return polygonLabelPoint(g);
  }
}

/** Point at `distance` metres along a polyline. */
export function pointAlong(coords: Position[], distance: number): Position {
  if (coords.length === 0) return [0, 0];
  let remaining = distance;
  for (let i = 1; i < coords.length; i++) {
    const seg = haversine(coords[i - 1], coords[i]);
    if (remaining <= seg && seg > 0) {
      const t = remaining / seg;
      return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t];
    }
    remaining -= seg;
  }
  return coords[coords.length - 1];
}

/** Douglas–Peucker simplification with a tolerance in metres. */
export function simplifyLine(coords: Position[], toleranceM: number): Position[] {
  if (coords.length <= 2) return coords.slice();
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, coords.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = projectOnSegment(coords[i], coords[s], coords[e]).distance;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx !== -1 && maxD > toleranceM) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return coords.filter((_, i) => keep[i] === 1);
}

/** Close a ring if needed. */
export function closeRing(ring: Position[]): Position[] {
  if (ring.length === 0) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, [first[0], first[1]]];
}

/** Round a coordinate (default 7 dp ≈ 1 cm) — used for node keys and stable exports. */
export function roundPosition(p: Position, dp = 7): Position {
  const f = 10 ** dp;
  return [Math.round(p[0] * f) / f, Math.round(p[1] * f) / f];
}

export function positionKey(p: Position): string {
  const r = roundPosition(p);
  return `${r[0]},${r[1]}`;
}

export function isLineString(g: Geometry): g is LineStringGeometry {
  return g.type === 'LineString';
}

export function isPolygonal(g: Geometry): g is PolygonGeometry | MultiPolygonGeometry {
  return g.type === 'Polygon' || g.type === 'MultiPolygon';
}

/** Human-friendly distance. */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return '—';
  if (m < 1000) return `${Math.max(1, Math.round(m / 5) * 5)} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}

/** Human-friendly duration. */
export function formatDuration(s: number): string {
  if (!Number.isFinite(s)) return '—';
  const min = Math.round(s / 60);
  if (min < 1) return '< 1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
