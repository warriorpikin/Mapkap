import { haversine, positionKey, projectOnSegment } from '../geo';
import type { BBox, Feature, FeatureCollection, LineStringGeometry, Position, TravelMode } from '../types';
import type { RoutableWay, WayClass } from './profiles';

export interface GraphEdge {
  a: number;
  b: number;
  length: number;
  way: number;
  walk: boolean;
  drive: boolean;
  oneway: 0 | 1 | -1;
}

export interface WayMeta {
  name?: string;
  wayClass: WayClass;
  walkFactor: number;
  walkPace: number;
  speedMs: number;
  source: 'osm' | 'kampusone';
  ref: string;
}

/** Cell size for the spatial index, in degrees (~110 m). */
const CELL = 0.001;

/**
 * An undirected graph where each edge is one straight segment of a way.
 * Directional rules (one-way streets) are evaluated during the search.
 */
export class RoutingGraph {
  lng: number[] = [];
  lat: number[] = [];
  adj: number[][] = [];
  edges: GraphEdge[] = [];
  ways: WayMeta[] = [];
  private keyToNode = new Map<string, number>();
  private grid = new Map<string, number[]>();
  /** Connected-component id per node, per mode. */
  private components: Record<TravelMode, Int32Array | null> = { walk: null, drive: null };
  private componentSize: Record<TravelMode, Map<number, number>> = { walk: new Map(), drive: new Map() };

  get nodeCount(): number {
    return this.lng.length;
  }

  position(n: number): Position {
    return [this.lng[n], this.lat[n]];
  }

  private node(p: Position): number {
    const key = positionKey(p);
    let id = this.keyToNode.get(key);
    if (id === undefined) {
      id = this.lng.length;
      this.lng.push(p[0]);
      this.lat.push(p[1]);
      this.adj.push([]);
      this.keyToNode.set(key, id);
    }
    return id;
  }

  private cellKey(x: number, y: number): string {
    return `${x},${y}`;
  }

  private indexEdge(e: number): void {
    const edge = this.edges[e];
    const x1 = Math.floor(Math.min(this.lng[edge.a], this.lng[edge.b]) / CELL);
    const x2 = Math.floor(Math.max(this.lng[edge.a], this.lng[edge.b]) / CELL);
    const y1 = Math.floor(Math.min(this.lat[edge.a], this.lat[edge.b]) / CELL);
    const y2 = Math.floor(Math.max(this.lat[edge.a], this.lat[edge.b]) / CELL);
    for (let x = x1; x <= x2; x++) {
      for (let y = y1; y <= y2; y++) {
        const k = this.cellKey(x, y);
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(e);
      }
    }
  }

  private addEdge(a: number, b: number, way: number, w: RoutableWay): number {
    const length = haversine(this.position(a), this.position(b));
    const e = this.edges.length;
    this.edges.push({ a, b, length, way, walk: w.walk, drive: w.drive, oneway: w.oneway });
    this.adj[a].push(e);
    this.adj[b].push(e);
    this.indexEdge(e);
    return e;
  }

  addWay(w: RoutableWay): void {
    if (w.coordinates.length < 2) return;
    const wayIndex = this.ways.length;
    this.ways.push({
      name: w.name,
      wayClass: w.wayClass,
      walkFactor: w.walkFactor,
      walkPace: w.walkPace,
      speedMs: w.speedKmh / 3.6,
      source: w.source,
      ref: w.ref,
    });
    let prev = this.node(w.coordinates[0]);
    for (let i = 1; i < w.coordinates.length; i++) {
      const cur = this.node(w.coordinates[i]);
      if (cur !== prev) this.addEdge(prev, cur, wayIndex, w);
      prev = cur;
    }
    this.components = { walk: null, drive: null };
  }

  /** Edge indices whose cells lie within `radiusM` of p. */
  candidateEdges(p: Position, radiusM: number): number[] {
    const dLat = radiusM / 111_320;
    const dLng = radiusM / (111_320 * Math.cos((p[1] * Math.PI) / 180));
    const x1 = Math.floor((p[0] - dLng) / CELL);
    const x2 = Math.floor((p[0] + dLng) / CELL);
    const y1 = Math.floor((p[1] - dLat) / CELL);
    const y2 = Math.floor((p[1] + dLat) / CELL);
    const out = new Set<number>();
    for (let x = x1; x <= x2; x++) {
      for (let y = y1; y <= y2; y++) {
        const list = this.grid.get(this.cellKey(x, y));
        if (list) for (const e of list) out.add(e);
      }
    }
    return Array.from(out);
  }

  edgeAllowed(e: GraphEdge, mode: TravelMode): boolean {
    return mode === 'walk' ? e.walk : e.drive;
  }

  /**
   * Split an edge at a point, returning the new middle node.
   * Used to attach dangling curated paths to the OSM network.
   */
  splitEdge(edgeIndex: number, p: Position): number {
    const edge = this.edges[edgeIndex];
    const mid = this.node(p);
    if (mid === edge.a || mid === edge.b) return mid;
    const wayMeta = this.ways[edge.way];
    const proto: RoutableWay = {
      coordinates: [],
      wayClass: wayMeta.wayClass,
      walk: edge.walk,
      drive: edge.drive,
      oneway: edge.oneway,
      walkFactor: wayMeta.walkFactor,
      walkPace: wayMeta.walkPace,
      speedKmh: wayMeta.speedMs * 3.6,
      source: wayMeta.source,
      ref: wayMeta.ref,
    };
    // Turn the existing edge into a→mid, add mid→b.
    const oldB = edge.b;
    this.adj[oldB] = this.adj[oldB].filter((x) => x !== edgeIndex);
    edge.b = mid;
    edge.length = haversine(this.position(edge.a), p);
    this.adj[mid].push(edgeIndex);
    this.indexEdge(edgeIndex);
    this.addEdge(mid, oldB, edge.way, proto);
    this.components = { walk: null, drive: null };
    return mid;
  }

  /** Connect a node to another node with a short connector edge. */
  connect(a: number, b: number, template: RoutableWay): void {
    if (a === b) return;
    const wayIndex = this.ways.length;
    this.ways.push({
      name: undefined,
      wayClass: template.wayClass,
      walkFactor: template.walkFactor,
      walkPace: template.walkPace,
      speedMs: template.speedKmh / 3.6,
      source: template.source,
      ref: template.ref,
    });
    this.addEdge(a, b, wayIndex, template);
    this.components = { walk: null, drive: null };
  }

  nodeAt(p: Position): number | undefined {
    return this.keyToNode.get(positionKey(p));
  }

  degree(n: number): number {
    return this.adj[n].length;
  }

  /** Nearest edge to p (any mode filter), excluding edges touching `excludeNode`. */
  nearestEdge(p: Position, radiusM: number, filter?: (e: GraphEdge, index: number) => boolean) {
    let best: { edge: number; t: number; point: Position; distance: number } | null = null;
    for (const ei of this.candidateEdges(p, radiusM)) {
      const e = this.edges[ei];
      if (filter && !filter(e, ei)) continue;
      const proj = projectOnSegment(p, this.position(e.a), this.position(e.b));
      if (proj.distance <= radiusM && (!best || proj.distance < best.distance)) {
        best = { edge: ei, t: proj.t, point: proj.point, distance: proj.distance };
      }
    }
    return best;
  }

  private computeComponents(mode: TravelMode): Int32Array {
    const comp = new Int32Array(this.nodeCount).fill(-1);
    const sizes = new Map<number, number>();
    let next = 0;
    const stack: number[] = [];
    for (let s = 0; s < this.nodeCount; s++) {
      if (comp[s] !== -1) continue;
      const hasEdge = this.adj[s].some((e) => this.edgeAllowed(this.edges[e], mode));
      if (!hasEdge) continue;
      comp[s] = next;
      let size = 0;
      stack.push(s);
      while (stack.length) {
        const u = stack.pop()!;
        size++;
        for (const ei of this.adj[u]) {
          const e = this.edges[ei];
          if (!this.edgeAllowed(e, mode)) continue;
          const v = e.a === u ? e.b : e.a;
          if (comp[v] === -1) {
            comp[v] = next;
            stack.push(v);
          }
        }
      }
      sizes.set(next, size);
      next++;
    }
    this.componentSize[mode] = sizes;
    return comp;
  }

  componentOf(node: number, mode: TravelMode): { id: number; size: number; largest: number } {
    if (!this.components[mode]) this.components[mode] = this.computeComponents(mode);
    const comp = this.components[mode]!;
    const id = comp[node] ?? -1;
    const sizes = this.componentSize[mode];
    let largest = 0;
    for (const s of sizes.values()) if (s > largest) largest = s;
    return { id, size: sizes.get(id) ?? 0, largest };
  }

  hasMode(mode: TravelMode): boolean {
    return this.edges.some((e) => this.edgeAllowed(e, mode));
  }

  bbox(): BBox | null {
    if (this.nodeCount === 0) return null;
    return [Math.min(...this.lng), Math.min(...this.lat), Math.max(...this.lng), Math.max(...this.lat)];
  }

  /** Debug view of the network, for the Studio's "routing network" layer. */
  toGeoJSON(): FeatureCollection<LineStringGeometry, { walk: boolean; drive: boolean; wayClass: WayClass; source: string; oneway: number }> {
    const features: Feature<LineStringGeometry, { walk: boolean; drive: boolean; wayClass: WayClass; source: string; oneway: number }>[] = this.edges.map((e) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [this.position(e.a), this.position(e.b)] },
      properties: { walk: e.walk, drive: e.drive, wayClass: this.ways[e.way].wayClass, source: this.ways[e.way].source, oneway: e.oneway },
    }));
    return { type: 'FeatureCollection', features };
  }
}

/**
 * Build a graph from routable ways. Curated (KampusOne) paths whose ends do
 * not share a vertex with the network are joined to the nearest segment within
 * `snapM` metres, so a shortcut drawn in the Studio immediately becomes usable.
 */
export function buildGraph(ways: RoutableWay[], snapM = 12): RoutingGraph {
  const g = new RoutingGraph();
  for (const w of ways) g.addWay(w);

  for (const w of ways) {
    if (w.source !== 'kampusone' || w.coordinates.length < 2) continue;
    for (const end of [w.coordinates[0], w.coordinates[w.coordinates.length - 1]]) {
      const n = g.nodeAt(end);
      if (n === undefined || g.degree(n) > 1) continue;
      const touching = new Set(g.adj[n]);
      const near = g.nearestEdge(end, snapM, (e, i) => !touching.has(i) && e.a !== n && e.b !== n);
      if (!near) continue;
      const mid = g.splitEdge(near.edge, near.point);
      g.connect(n, mid, { ...w, coordinates: [], name: undefined, oneway: 0 });
    }
  }
  return g;
}
