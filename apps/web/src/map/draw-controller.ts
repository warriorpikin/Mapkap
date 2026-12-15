/**
 * Drawing and vertex editing for the Map Development Studio, built directly on
 * MapLibre events (no third-party draw plugin, so it works the same with every
 * MapLibre version and can be ported to React Native gesture handlers).
 */
import {
  addFeature,
  closeRing,
  deleteVertex,
  findFeature,
  insertVertex,
  listVertices,
  moveVertex,
  newFeature,
  translateGeometry,
  type CampusDataset,
  type CampusFeatureKind,
  type CampusFeatureProperties,
  type Feature,
  type Geometry,
  type Position,
  type VertexAddress,
} from '@kampusone/map-engine';
import type { MapMouseEvent, MapTouchEvent } from 'maplibre-gl';
import type { CampusMapController } from './maplibre-adapter';

export type DrawMode = 'select' | 'landmark' | 'building' | 'path' | 'boundary';

export interface DrawCallbacks {
  getDataset(): CampusDataset;
  /** Apply a change as one undo step. */
  commit(ds: CampusDataset): void;
  /** Apply a change without an undo step (live dragging). */
  preview(ds: CampusDataset): void;
  onCreated(id: string): void;
  onDrawingChange(info: { mode: DrawMode; points: number }): void;
  /** Vertices that new drawings snap to. */
  getSnapTargets(): Position[];
  newFeatureDefaults(kind: CampusFeatureKind): Partial<CampusFeatureProperties>;
}

const SNAP_PX = 10;
const DRAW_LAYERS = ['k1-draw-vertices', 'k1-draw-midpoints', 'k1-draw-fill', 'k1-draw-line'];

type Drag =
  | { type: 'vertex'; id: string; address: VertexAddress; base: CampusDataset }
  | { type: 'move'; id: string; start: Position; original: Geometry; base: CampusDataset };

export class DrawController {
  mode: DrawMode = 'select';
  selectedId: string | null = null;
  private points: Position[] = [];
  private cursor: Position | null = null;
  private drag: Drag | null = null;
  private dragMoved = false;
  private raf = 0;
  private disposers: Array<() => void> = [];

  constructor(
    private ctrl: CampusMapController,
    private cb: DrawCallbacks,
  ) {
    const map = ctrl.map;
    const on = <T>(type: string, fn: (e: T) => void) => {
      map.on(type as 'mousemove', fn as never);
      this.disposers.push(() => map.off(type as 'mousemove', fn as never));
    };
    on<MapMouseEvent>('mousemove', (e) => this.onMove([e.lngLat.lng, e.lngLat.lat], e.point));
    on<MapMouseEvent>('mousedown', (e) => this.onDown(e, [e.lngLat.lng, e.lngLat.lat], e.point));
    on<MapMouseEvent>('mouseup', () => this.onUp());
    on<MapTouchEvent>('touchstart', (e) => {
      if (e.points.length === 1) this.onDown(e, [e.lngLat.lng, e.lngLat.lat], e.point);
    });
    on<MapTouchEvent>('touchmove', (e) => {
      if (this.drag) this.onMove([e.lngLat.lng, e.lngLat.lat], e.point);
    });
    on<MapTouchEvent>('touchend', () => this.onUp());
    on<MapMouseEvent>('dblclick', (e) => this.onDoubleClick(e));
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    for (const d of this.disposers) d();
    this.disposers = [];
    this.ctrl.map.dragPan.enable();
    this.ctrl.map.doubleClickZoom.enable();
  }

  get isDrawing(): boolean {
    return this.mode !== 'select';
  }

  get pointCount(): number {
    return this.points.length;
  }

  setMode(mode: DrawMode): void {
    this.mode = mode;
    this.points = [];
    this.cursor = null;
    if (mode === 'select') this.ctrl.map.doubleClickZoom.enable();
    else {
      this.ctrl.map.doubleClickZoom.disable();
      this.selectedId = null;
    }
    this.ctrl.setInteractive(mode === 'select');
    this.ctrl.map.getCanvas().style.cursor = mode === 'select' ? '' : 'crosshair';
    this.cb.onDrawingChange({ mode, points: 0 });
    this.render();
  }

  setSelected(id: string | null): void {
    this.selectedId = id;
    this.render();
  }

  /** Called by the screen for map clicks while drawing. Returns true when consumed. */
  handleClick(lngLat: Position, point: { x: number; y: number }): boolean {
    if (this.mode === 'select') return false;
    const p = this.snap(lngLat, point);
    if (this.mode === 'landmark') {
      this.create('landmark', { type: 'Point', coordinates: p });
      return true;
    }
    // Close polygons by clicking the first point.
    if ((this.mode === 'building' || this.mode === 'boundary') && this.points.length >= 3) {
      const first = this.ctrl.map.project(this.points[0]);
      if (Math.hypot(first.x - point.x, first.y - point.y) < SNAP_PX * 1.5) {
        this.finish();
        return true;
      }
    }
    this.points.push(p);
    this.cb.onDrawingChange({ mode: this.mode, points: this.points.length });
    this.render();
    return true;
  }

  finish(): void {
    if (this.mode === 'path' && this.points.length >= 2) {
      this.create('path', { type: 'LineString', coordinates: this.points.slice() });
    } else if ((this.mode === 'building' || this.mode === 'boundary') && this.points.length >= 3) {
      this.create(this.mode, { type: 'Polygon', coordinates: [closeRing(this.points.slice())] });
    }
  }

  cancel(): void {
    this.points = [];
    this.cb.onDrawingChange({ mode: this.mode, points: 0 });
    this.render();
  }

  removeLastPoint(): void {
    this.points.pop();
    this.cb.onDrawingChange({ mode: this.mode, points: this.points.length });
    this.render();
  }

  private create(kind: CampusFeatureKind, geometry: Geometry): void {
    const f = newFeature(kind, geometry, this.cb.newFeatureDefaults(kind));
    this.cb.commit(addFeature(this.cb.getDataset(), f));
    this.points = [];
    this.setMode('select');
    this.selectedId = f.properties.id;
    this.cb.onCreated(f.properties.id);
    this.render();
  }

  private snap(lngLat: Position, point: { x: number; y: number }): Position {
    const map = this.ctrl.map;
    const bounds = map.getBounds();
    let best: Position | null = null;
    let bestD = SNAP_PX;
    for (const t of this.points.length ? [...this.points, ...this.cb.getSnapTargets()] : this.cb.getSnapTargets()) {
      if (!bounds.contains(t)) continue;
      const s = map.project(t);
      const d = Math.hypot(s.x - point.x, s.y - point.y);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best ?? lngLat;
  }

  /** True when the point is over an editing handle or the selected shape. */
  isHandleAt(point: { x: number; y: number }): boolean {
    return this.mode === 'select' && !!this.selectedId && this.hitDrawLayer(point) !== null;
  }

  private hitDrawLayer(point: { x: number; y: number }) {
    const map = this.ctrl.map;
    const layers = DRAW_LAYERS.filter((l) => map.getLayer(l));
    if (!layers.length) return null;
    const pad = 8;
    const feats = map.queryRenderedFeatures(
      [
        [point.x - pad, point.y - pad],
        [point.x + pad, point.y + pad],
      ],
      { layers },
    );
    return feats.sort((a, b) => DRAW_LAYERS.indexOf(a.layer.id) - DRAW_LAYERS.indexOf(b.layer.id))[0] ?? null;
  }

  private onDown(e: MapMouseEvent | MapTouchEvent, lngLat: Position, point: { x: number; y: number }): void {
    if (this.mode !== 'select' || !this.selectedId) return;
    if ('originalEvent' in e && e.originalEvent instanceof MouseEvent && e.originalEvent.button !== 0) return;
    const hit = this.hitDrawLayer(point);
    if (!hit) return;
    const ds = this.cb.getDataset();
    const f = findFeature(ds, this.selectedId);
    if (!f) return;
    const props = hit.properties as Record<string, number | string>;
    if (hit.layer.id === 'k1-draw-vertices') {
      this.drag = { type: 'vertex', id: f.properties.id, address: { part: Number(props.part), ring: Number(props.ring), index: Number(props.index) }, base: ds };
    } else if (hit.layer.id === 'k1-draw-midpoints') {
      const address = { part: Number(props.part), ring: Number(props.ring), index: Number(props.index) };
      const inserted = insertVertex(f.geometry, address, lngLat);
      const next = replaceGeometry(ds, f.properties.id, inserted);
      this.cb.preview(next);
      this.drag = { type: 'vertex', id: f.properties.id, address: { ...address, index: address.index + 1 }, base: ds };
    } else {
      // Moving a whole shape is mouse-only, so touch users can still pan across a selected building.
      if (!('originalEvent' in e) || !(e.originalEvent instanceof MouseEvent)) return;
      this.drag = { type: 'move', id: f.properties.id, start: lngLat, original: f.geometry, base: ds };
    }
    this.dragMoved = false;
    e.preventDefault();
    this.ctrl.map.dragPan.disable();
  }

  private onMove(lngLat: Position, point: { x: number; y: number }): void {
    if (this.drag) {
      this.dragMoved = true;
      const ds = this.cb.getDataset();
      const f = findFeature(ds, this.drag.id);
      if (!f) return;
      let g: Geometry;
      if (this.drag.type === 'vertex') {
        g = moveVertex(f.geometry, this.drag.address, this.snapVertex(lngLat, point, this.drag.id));
      } else {
        g = translateGeometry(this.drag.original, lngLat[0] - this.drag.start[0], lngLat[1] - this.drag.start[1]);
      }
      this.cb.preview(replaceGeometry(ds, this.drag.id, g));
      this.scheduleRender();
      return;
    }
    if (this.mode !== 'select' && this.mode !== 'landmark' && this.points.length) {
      this.cursor = this.snap(lngLat, point);
      this.scheduleRender();
    }
  }

  /** While dragging a vertex, snap to other features' vertices but not to its own. */
  private snapVertex(lngLat: Position, point: { x: number; y: number }, ownId: string): Position {
    const own = findFeature(this.cb.getDataset(), ownId);
    const ownSet = new Set(own ? listVertices(own.geometry).map((v) => `${v.position[0]},${v.position[1]}`) : []);
    const map = this.ctrl.map;
    let best: Position | null = null;
    let bestD = SNAP_PX;
    for (const t of this.cb.getSnapTargets()) {
      if (ownSet.has(`${t[0]},${t[1]}`)) continue;
      const s = map.project(t);
      const d = Math.hypot(s.x - point.x, s.y - point.y);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best ?? lngLat;
  }

  private onUp(): void {
    if (!this.drag) return;
    const drag = this.drag;
    this.drag = null;
    this.ctrl.map.dragPan.enable();
    if (!this.dragMoved) {
      // A tap on a midpoint without moving still inserts a vertex (as one undo step).
      const cur = this.cb.getDataset();
      if (drag.type === 'vertex' && cur !== drag.base) {
        this.cb.preview(drag.base);
        this.cb.commit(cur);
      }
      this.render();
      return;
    }
    // Commit relative to the dataset before the drag so undo restores it in one step.
    const final = this.cb.getDataset();
    this.cb.preview(drag.base);
    this.cb.commit(final);
    this.render();
  }

  private onDoubleClick(e: MapMouseEvent): void {
    if (this.mode === 'path' || this.mode === 'building' || this.mode === 'boundary') {
      e.preventDefault();
      // The second click of the double-click already added a point; drop it.
      if (this.points.length > (this.mode === 'path' ? 2 : 3)) this.points.pop();
      this.finish();
      return;
    }
    if (this.mode === 'select' && this.selectedId) {
      const hit = this.hitDrawLayer(e.point);
      if (hit?.layer.id === 'k1-draw-vertices') {
        e.preventDefault();
        const ds = this.cb.getDataset();
        const f = findFeature(ds, this.selectedId);
        if (!f) return;
        const p = hit.properties as Record<string, number>;
        const g = deleteVertex(f.geometry, { part: Number(p.part), ring: Number(p.ring), index: Number(p.index) });
        if (g) this.cb.commit(replaceGeometry(ds, f.properties.id, g));
      }
    }
  }

  private scheduleRender(): void {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.render());
  }

  render(): void {
    const features: Feature<Geometry, Record<string, unknown>>[] = [];
    if (this.mode === 'select' && this.selectedId) {
      const f = findFeature(this.cb.getDataset(), this.selectedId);
      if (f) {
        features.push({ type: 'Feature', geometry: f.geometry, properties: { role: 'shape' } });
        for (const v of listVertices(f.geometry)) {
          features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: v.position }, properties: { role: 'vertex', ...v.address } });
        }
        // Midpoints for inserting vertices
        const rings: Array<{ coords: Position[]; part: number; ring: number; closed: boolean }> = [];
        if (f.geometry.type === 'LineString') rings.push({ coords: f.geometry.coordinates, part: 0, ring: 0, closed: false });
        if (f.geometry.type === 'Polygon') f.geometry.coordinates.forEach((r, ri) => rings.push({ coords: r, part: 0, ring: ri, closed: true }));
        if (f.geometry.type === 'MultiPolygon') f.geometry.coordinates.forEach((poly, pi) => poly.forEach((r, ri) => rings.push({ coords: r, part: pi, ring: ri, closed: true })));
        for (const r of rings) {
          for (let i = 0; i < r.coords.length - 1; i++) {
            const a = r.coords[i];
            const b = r.coords[i + 1];
            features.push({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] },
              properties: { role: 'midpoint', part: r.part, ring: r.ring, index: i },
            });
          }
        }
      }
    }
    if (this.mode !== 'select' && this.points.length) {
      const pts = this.points;
      const isPoly = this.mode === 'building' || this.mode === 'boundary';
      if (isPoly && pts.length >= 3) {
        features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [closeRing(pts.slice())] }, properties: { role: 'shape' } });
      } else if (pts.length >= 2) {
        features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: { role: 'shape' } });
      }
      if (this.cursor) {
        const guide: Position[] = [pts[pts.length - 1], this.cursor];
        if (isPoly && pts.length >= 2) guide.push(pts[0]);
        features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: guide }, properties: { role: 'guide' } });
      }
      pts.forEach((p, i) => features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: { role: 'vertex', part: 0, ring: 0, index: i } }));
    }
    this.ctrl.setOverlay('k1-draw', { type: 'FeatureCollection', features });
  }
}

function replaceGeometry(ds: CampusDataset, id: string, g: Geometry): CampusDataset {
  return { ...ds, features: ds.features.map((f) => (f.properties.id === id ? { ...f, geometry: g } : f)) };
}
