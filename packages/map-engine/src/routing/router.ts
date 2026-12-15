import { angleDiff, bearing, haversine } from '../geo';
import type { CampusDataset, Position, Route, RouteResult, RouteStep, TravelMode } from '../types';
import type { OsmCampusData } from '../data/osm';
import { buildGraph, type GraphEdge, type RoutingGraph } from './graph';
import { campusPathToRoutable, osmWayToRoutable, WALK_SPEED_MS, type RoutableWay, type WayClass } from './profiles';

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(val: number, key: number): void {
    this.keys.push(key);
    this.vals.push(val);
    let i = this.keys.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): { val: number; key: number } | undefined {
    if (this.keys.length === 0) return undefined;
    const top = { val: this.vals[0], key: this.keys[0] };
    const lastK = this.keys.pop()!;
    const lastV = this.vals.pop()!;
    if (this.keys.length) {
      this.keys[0] = lastK;
      this.vals[0] = lastV;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.keys.length && this.keys[l] < this.keys[m]) m = l;
        if (r < this.keys.length && this.keys[r] < this.keys[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.vals[a], this.vals[b]] = [this.vals[b], this.vals[a]];
  }
}

export interface RouterOptions {
  /** Max distance (m) from a point to the network to accept a route. */
  maxSnapM?: number;
  walkSpeedMs?: number;
}

interface Snap {
  edge: number;
  t: number;
  point: Position;
  distance: number;
}

const MAX_VEHICLE_SPEED_MS = 90 / 3.6;
const MIN_WALK_FACTOR = 0.8;

function wayLabel(cls: WayClass, name?: string): string {
  if (name) return name;
  switch (cls) {
    case 'footpath':
      return 'the footpath';
    case 'shortcut':
      return 'the shortcut';
    case 'steps':
      return 'the steps';
    default:
      return 'the road';
  }
}

function cardinal(b: number): string {
  const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return dirs[Math.round(b / 45) % 8];
}

function maneuverFor(turn: number): RouteStep['maneuver'] {
  const a = Math.abs(turn);
  const side = turn < 0 ? 'left' : 'right';
  if (a < 25) return 'continue';
  if (a < 60) return `slight-${side}` as RouteStep['maneuver'];
  if (a < 135) return side as RouteStep['maneuver'];
  if (a < 170) return `sharp-${side}` as RouteStep['maneuver'];
  return 'u-turn';
}

function instructionFor(m: RouteStep['maneuver'], label: string): string {
  switch (m) {
    case 'continue':
      return `Continue onto ${label}`;
    case 'slight-left':
      return `Bear left onto ${label}`;
    case 'slight-right':
      return `Bear right onto ${label}`;
    case 'left':
      return `Turn left onto ${label}`;
    case 'right':
      return `Turn right onto ${label}`;
    case 'sharp-left':
      return `Turn sharp left onto ${label}`;
    case 'sharp-right':
      return `Turn sharp right onto ${label}`;
    case 'u-turn':
      return `Turn around onto ${label}`;
    default:
      return label;
  }
}

/**
 * Campus router. Build it once per campus (and again whenever the curated
 * paths change), then call `route()` as often as needed.
 */
export class CampusRouter {
  readonly graph: RoutingGraph;
  private maxSnapM: number;
  private walkSpeed: number;

  constructor(ways: RoutableWay[], opts: RouterOptions = {}) {
    this.graph = buildGraph(ways);
    this.maxSnapM = opts.maxSnapM ?? 400;
    this.walkSpeed = opts.walkSpeedMs ?? WALK_SPEED_MS;
  }

  static fromData(osm: OsmCampusData | null, curated: CampusDataset | null, opts?: RouterOptions): CampusRouter {
    const ways: RoutableWay[] = [];
    for (const f of osm?.highways ?? []) {
      const w = osmWayToRoutable(f.geometry.coordinates, f.properties.tags, f.properties.osmRef);
      if (w) ways.push(w);
    }
    for (const f of curated?.features ?? []) {
      const w = campusPathToRoutable(f);
      if (w) ways.push(w);
    }
    return new CampusRouter(ways, opts);
  }

  private edgeCost(e: GraphEdge, mode: TravelMode, length = e.length): number {
    const w = this.graph.ways[e.way];
    return mode === 'walk' ? length * w.walkFactor : length / w.speedMs;
  }

  private edgeDuration(e: GraphEdge, mode: TravelMode, length = e.length): number {
    const w = this.graph.ways[e.way];
    return mode === 'walk' ? (length / this.walkSpeed) * w.walkPace : length / w.speedMs;
  }

  /** Can we travel along edge e from node `from`? */
  private canTraverse(e: GraphEdge, from: number, mode: TravelMode): boolean {
    if (mode === 'walk') return e.walk;
    if (!e.drive) return false;
    if (e.oneway === 1) return from === e.a;
    if (e.oneway === -1) return from === e.b;
    return true;
  }

  /**
   * Snap a point to the network. Among edges within 40 m of the nearest one we
   * prefer the main connected component, so a tiny isolated path segment next
   * to a building doesn't trap the route.
   */
  snap(p: Position, mode: TravelMode): Snap | null {
    const g = this.graph;
    const radius = this.maxSnapM;
    const cands: Snap[] = [];
    for (const ei of g.candidateEdges(p, radius)) {
      const e = g.edges[ei];
      if (!g.edgeAllowed(e, mode)) continue;
      const a = g.position(e.a);
      const b = g.position(e.b);
      // inline projection to avoid importing more helpers
      const proj = projectFast(p, a, b);
      if (proj.distance <= radius) cands.push({ edge: ei, ...proj });
    }
    if (cands.length === 0) return null;
    cands.sort((x, y) => x.distance - y.distance);
    const nearest = cands[0];
    for (const c of cands) {
      if (c.distance > nearest.distance + 40) break;
      const comp = g.componentOf(g.edges[c.edge].a, mode);
      if (comp.size >= comp.largest * 0.5) return c;
    }
    return nearest;
  }

  route(from: Position, to: Position, mode: TravelMode, destinationName?: string): RouteResult {
    const straight = haversine(from, to);
    const straightLine = { distance: straight, duration: straight / this.walkSpeed };
    if (!this.graph.hasMode(mode)) return { ok: false, reason: 'no-network', straightLine };
    const s = this.snap(from, mode);
    const t = this.snap(to, mode);
    if (!s || !t) return { ok: false, reason: 'too-far-from-network', straightLine };

    const g = this.graph;
    const n = g.nodeCount;
    const gScore = new Float64Array(n).fill(Infinity);
    const prevNode = new Int32Array(n).fill(-1);
    const prevEdge = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap = new MinHeap();
    const h = (node: number) => {
      const d = haversine(g.position(node), t.point);
      return mode === 'walk' ? d * MIN_WALK_FACTOR : d / MAX_VEHICLE_SPEED_MS;
    };

    const se = g.edges[s.edge];
    const te = g.edges[t.edge];

    // Seed from the start snap point to both ends of its edge.
    const seed = (node: number, fraction: number, towards: 'a' | 'b') => {
      // Moving from the snap point towards `a` means travelling b→a.
      const from = towards === 'a' ? se.b : se.a;
      if (!this.canTraverse(se, from, mode)) return;
      const cost = this.edgeCost(se, mode, se.length * fraction);
      if (cost < gScore[node]) {
        gScore[node] = cost;
        prevNode[node] = -2; // marks "came from start snap"
        prevEdge[node] = s.edge;
        heap.push(node, cost + h(node));
      }
    };
    seed(se.a, s.t, 'a');
    seed(se.b, 1 - s.t, 'b');

    let best = Infinity;
    let bestEnd = -1; // node from which we enter the target edge; -3 = same-edge direct
    // Same-edge direct path
    if (s.edge === t.edge) {
      const forward = t.t >= s.t; // a→b direction
      if (this.canTraverse(se, forward ? se.a : se.b, mode)) {
        best = this.edgeCost(se, mode, Math.abs(t.t - s.t) * se.length);
        bestEnd = -3;
      }
    }
    const finishCost = (node: number): number => {
      if (node === te.a && this.canTraverse(te, te.a, mode)) return this.edgeCost(te, mode, te.length * t.t);
      if (node === te.b && this.canTraverse(te, te.b, mode)) return this.edgeCost(te, mode, te.length * (1 - t.t));
      return Infinity;
    };

    while (heap.size) {
      const item = heap.pop()!;
      const u = item.val;
      if (closed[u]) continue;
      if (item.key >= best) break;
      closed[u] = 1;
      if (u === te.a || u === te.b) {
        const c = gScore[u] + finishCost(u);
        if (c < best) {
          best = c;
          bestEnd = u;
        }
      }
      for (const ei of g.adj[u]) {
        const e = g.edges[ei];
        if (!this.canTraverse(e, u, mode)) continue;
        const v = e.a === u ? e.b : e.a;
        if (closed[v]) continue;
        const cand = gScore[u] + this.edgeCost(e, mode);
        if (cand < gScore[v]) {
          gScore[v] = cand;
          prevNode[v] = u;
          prevEdge[v] = ei;
          heap.push(v, cand + h(v));
        }
      }
    }

    if (bestEnd === -1) return { ok: false, reason: 'no-path', straightLine };
    return { ok: true, route: this.buildRoute(from, to, s, t, bestEnd, prevNode, prevEdge, mode, destinationName) };
  }

  private buildRoute(
    from: Position,
    to: Position,
    s: Snap,
    t: Snap,
    endNode: number,
    prevNode: Int32Array,
    prevEdge: Int32Array,
    mode: TravelMode,
    destinationName?: string,
  ): Route {
    const g = this.graph;
    // Segments: [coordStart, coordEnd, edgeIndex, length]
    type Seg = { a: Position; b: Position; edge: number; length: number };
    const segs: Seg[] = [];
    if (endNode === -3) {
      segs.push({ a: s.point, b: t.point, edge: s.edge, length: haversine(s.point, t.point) });
    } else {
      const nodes: number[] = [];
      let cur = endNode;
      while (cur >= 0) {
        nodes.push(cur);
        if (prevNode[cur] === -2) break;
        cur = prevNode[cur];
      }
      nodes.reverse();
      const first = nodes[0];
      segs.push({ a: s.point, b: g.position(first), edge: s.edge, length: haversine(s.point, g.position(first)) });
      for (let i = 1; i < nodes.length; i++) {
        const e = prevEdge[nodes[i]];
        segs.push({ a: g.position(nodes[i - 1]), b: g.position(nodes[i]), edge: e, length: g.edges[e].length });
      }
      const last = nodes[nodes.length - 1];
      segs.push({ a: g.position(last), b: t.point, edge: t.edge, length: haversine(g.position(last), t.point) });
    }
    const usable = segs.filter((x) => x.length > 0.05);

    const coordinates: Position[] = [];
    const startOff = haversine(from, s.point);
    const endOff = haversine(to, t.point);
    if (startOff > 1) coordinates.push(from);
    coordinates.push(s.point);
    for (const sg of usable) coordinates.push(sg.b);
    if (endOff > 1) coordinates.push(to);

    let distance = 0;
    let duration = 0;
    let footLen = 0;
    for (const sg of usable) {
      const e = g.edges[sg.edge];
      distance += sg.length;
      duration += this.edgeDuration(e, mode, sg.length);
      const cls = g.ways[e.way].wayClass;
      if (cls !== 'road') footLen += sg.length;
    }
    const offWalk = (startOff + endOff) / this.walkSpeed;
    const totalDistance = distance + startOff + endOff;
    const totalDuration = duration + offWalk;

    // ---- Steps ----
    const steps: RouteStep[] = [];
    const groups: Array<{ cls: WayClass; name?: string; segs: Seg[] }> = [];
    for (const sg of usable) {
      const w = g.ways[g.edges[sg.edge].way];
      const last = groups[groups.length - 1];
      const sameWay = last && last.cls === w.wayClass && (last.name ?? '') === (w.name ?? '');
      // Split unnamed ways at sharp bends so "the footpath" gets real turns.
      let bend = false;
      if (sameWay && !w.name) {
        const prev = last.segs[last.segs.length - 1];
        bend = Math.abs(angleDiff(bearing(prev.a, prev.b), bearing(sg.a, sg.b))) > 60;
      }
      if (sameWay && !bend) last.segs.push(sg);
      else groups.push({ cls: w.wayClass, name: w.name, segs: [sg] });
    }

    groups.forEach((grp, i) => {
      const len = grp.segs.reduce((acc, x) => acc + x.length, 0);
      const dur = grp.segs.reduce((acc, x) => acc + this.edgeDuration(g.edges[x.edge], mode, x.length), 0);
      const label = wayLabel(grp.cls, grp.name);
      const firstSeg = grp.segs[0];
      if (i === 0) {
        steps.push({
          instruction: `Head ${cardinal(bearing(firstSeg.a, firstSeg.b))} on ${label}`,
          distance: len + startOff,
          duration: dur + startOff / this.walkSpeed,
          coordinate: firstSeg.a,
          maneuver: 'depart',
          wayName: grp.name,
        });
        return;
      }
      const prevGrp = groups[i - 1];
      const prevSeg = prevGrp.segs[prevGrp.segs.length - 1];
      const turn = angleDiff(bearing(prevSeg.a, prevSeg.b), bearing(firstSeg.a, firstSeg.b));
      const m = maneuverFor(turn);
      steps.push({ instruction: instructionFor(m, label), distance: len, duration: dur, coordinate: firstSeg.a, maneuver: m, wayName: grp.name });
    });
    // Merge tiny "continue" steps into the previous one to keep the list readable.
    const merged: RouteStep[] = [];
    for (const st of steps) {
      const prev = merged[merged.length - 1];
      if (prev && st.maneuver === 'continue' && st.distance < 25) {
        prev.distance += st.distance;
        prev.duration += st.duration;
      } else merged.push(st);
    }
    if (merged.length) {
      merged[merged.length - 1].distance += endOff;
      merged[merged.length - 1].duration += endOff / this.walkSpeed;
    }
    merged.push({
      instruction: destinationName ? `Arrive at ${destinationName}` : 'Arrive at your destination',
      distance: 0,
      duration: 0,
      coordinate: to,
      maneuver: 'arrive',
    });

    return {
      mode,
      coordinates,
      distance: totalDistance,
      duration: totalDuration,
      steps: merged,
      footpathShare: distance > 0 ? footLen / distance : 0,
      offNetwork: { start: startOff, end: endOff },
    };
  }
}

function projectFast(p: Position, a: Position, b: Position): { t: number; point: Position; distance: number } {
  const kx = Math.cos((p[1] * Math.PI) / 180);
  const ax = a[0] * kx;
  const bx = b[0] * kx;
  const px = p[0] * kx;
  const dx = bx - ax;
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point: Position = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { t, point, distance: haversine(p, point) };
}
