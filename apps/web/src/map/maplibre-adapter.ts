/**
 * Web rendering adapter: drives MapLibre GL JS from engine data.
 * React Native would have a sibling adapter built on @maplibre/maplibre-react-native
 * that consumes the same style document and overlay GeoJSON.
 */
import {
  buildMapStyle,
  INTERACTIVE_LAYERS,
  OVERLAY_SOURCES,
  type BBox,
  type Basemap,
  type BuildStyleOptions,
  type MultiPolygonGeometry,
  type PolygonGeometry,
  type Position,
  type StyleConfig,
  type ThemeName,
} from '@kampusone/map-engine';
import type { GeoJSONSource, Map as MLMap, MapGeoJSONFeature, MapMouseEvent, StyleSpecification } from 'maplibre-gl';
import { ATTRIBUTION, env } from '@/lib/env';
import { drawHeadingCone, drawMarker, MARKER_PIXEL_RATIO } from './marker-images';

type MapLibre = typeof import('maplibre-gl');

let libPromise: Promise<MapLibre> | null = null;
/** MapLibre touches `window` on import, so it is only ever loaded in the browser. */
export function loadMapLibre(): Promise<MapLibre> {
  if (!libPromise) {
    libPromise = import('maplibre-gl').then((m) => ((m as unknown as { default?: MapLibre }).default ?? m) as MapLibre);
  }
  return libPromise;
}

export type OverlayId = (typeof OVERLAY_SOURCES)[keyof typeof OVERLAY_SOURCES];
type FC = { type: 'FeatureCollection'; features: unknown[] };

export interface MapHit {
  layer: string;
  properties: Record<string, unknown>;
  lngLat: Position;
}

export interface ControllerOptions {
  container: HTMLElement;
  config: StyleConfig;
  theme: ThemeName;
  threeD: boolean;
  basemap: Basemap;
  focusArea?: PolygonGeometry | MultiPolygonGeometry | null;
  editor?: boolean;
  center: Position;
  zoom: number;
  bearing?: number;
  pitch?: number;
  onClick?: (hit: MapHit | null, lngLat: Position, e: MapMouseEvent) => void;
}

export class CampusMapController {
  readonly map: MLMap;
  private opts: Omit<ControllerOptions, 'container' | 'center' | 'zoom' | 'onClick'>;
  private overlays = new Map<string, FC>();
  private clickHandler?: ControllerOptions['onClick'];
  private interactive = true;
  private destroyed = false;

  private constructor(lib: MapLibre, o: ControllerOptions) {
    this.opts = { config: o.config, theme: o.theme, threeD: o.threeD, basemap: o.basemap, focusArea: o.focusArea, editor: o.editor };
    this.clickHandler = o.onClick;
    this.map = new lib.Map({
      container: o.container,
      style: this.buildStyle(),
      center: o.center,
      zoom: o.zoom,
      bearing: o.bearing ?? 0,
      pitch: o.threeD ? (o.pitch ?? o.config.camera.pitch3d) : (o.pitch ?? 0),
      minZoom: o.config.camera.minZoom,
      maxZoom: o.config.camera.maxZoom,
      maxPitch: o.config.camera.maxPitch,
      attributionControl: false,
    });
    this.map.addControl(new lib.AttributionControl({ compact: true, customAttribution: ATTRIBUTION }), 'bottom-right');
    this.map.addControl(new lib.ScaleControl({ unit: 'metric', maxWidth: 110 }), 'bottom-left');

    this.map.on('styleimagemissing', (e: { id: string }) => this.provideImage(e.id));
    this.map.on('style.load', () => this.pushAllOverlays());
    this.map.on('click', (e) => this.handleClick(e));
    this.map.on('mousemove', (e) => {
      if (!this.interactive) return;
      const hit = this.hitTest(e.point);
      this.map.getCanvas().style.cursor = hit ? 'pointer' : '';
    });
  }

  static async create(o: ControllerOptions): Promise<CampusMapController> {
    const lib = await loadMapLibre();
    return new CampusMapController(lib, o);
  }

  private buildStyle(): StyleSpecification {
    const b: BuildStyleOptions = {
      theme: this.opts.theme,
      threeD: this.opts.threeD,
      basemap: this.opts.basemap,
      satellite: env.satellite,
      vectorTilesUrl: env.vectorTilesUrl,
      glyphs: env.glyphsUrl,
      focusArea: this.opts.focusArea ?? null,
      editor: this.opts.editor,
    };
    return buildMapStyle(this.opts.config, b) as unknown as StyleSpecification;
  }

  /** Change theme, 3D, basemap, style config or focus area. Applied as a style diff. */
  update(patch: Partial<Pick<ControllerOptions, 'config' | 'theme' | 'threeD' | 'basemap' | 'focusArea'>>): void {
    const prev = this.opts;
    this.opts = { ...this.opts, ...patch };
    if (patch.config) {
      this.map.setMinZoom(patch.config.camera.minZoom);
      this.map.setMaxZoom(patch.config.camera.maxZoom);
      this.map.setMaxPitch(patch.config.camera.maxPitch);
    }
    this.map.setStyle(this.buildStyle(), { diff: true });
    // A diff keeps source data; a full reload triggers 'style.load' which re-pushes.
    this.pushAllOverlays();
    if (patch.threeD !== undefined && patch.threeD !== prev.threeD) {
      this.map.easeTo({ pitch: patch.threeD ? this.opts.config.camera.pitch3d : 0, duration: 600 });
    }
  }

  get options() {
    return this.opts;
  }

  setOverlay(id: OverlayId, data: FC): void {
    this.overlays.set(id, data);
    const src = this.map.getSource(id) as GeoJSONSource | undefined;
    src?.setData(data as unknown as Parameters<GeoJSONSource['setData']>[0]);
  }

  private pushAllOverlays(): void {
    for (const [id, data] of this.overlays) {
      const src = this.map.getSource(id) as GeoJSONSource | undefined;
      src?.setData(data as unknown as Parameters<GeoJSONSource['setData']>[0]);
    }
  }

  private provideImage(id: string): void {
    if (this.map.hasImage(id)) return;
    if (id === 'k1-heading') {
      this.map.addImage(id, drawHeadingCone(this.opts.config.themes[this.opts.theme].userLocation), { pixelRatio: MARKER_PIXEL_RATIO });
      return;
    }
    const data = drawMarker(id);
    if (data) this.map.addImage(id, data, { pixelRatio: MARKER_PIXEL_RATIO });
  }

  setInteractive(on: boolean): void {
    this.interactive = on;
    if (!on) this.map.getCanvas().style.cursor = '';
  }

  setClickHandler(h: ControllerOptions['onClick']): void {
    this.clickHandler = h;
  }

  private hitLayers(): string[] {
    return INTERACTIVE_LAYERS.filter((id) => this.map.getLayer(id) && this.map.getLayoutProperty(id, 'visibility') !== 'none');
  }

  hitTest(point: { x: number; y: number }, layers = this.hitLayers()): MapGeoJSONFeature | null {
    if (!layers.length) return null;
    const pad = 6;
    const feats = this.map.queryRenderedFeatures(
      [
        [point.x - pad, point.y - pad],
        [point.x + pad, point.y + pad],
      ],
      { layers },
    );
    // Prefer markers over footprints over paths.
    const order = (f: MapGeoJSONFeature) => Math.max(0, INTERACTIVE_LAYERS.indexOf(f.layer.id));
    return feats.sort((a, b) => order(a) - order(b))[0] ?? null;
  }

  private handleClick(e: MapMouseEvent): void {
    if (!this.clickHandler) return;
    // While drawing, features are not selectable but the click is still delivered.
    const f = this.interactive ? this.hitTest(e.point) : null;
    const lngLat: Position = [e.lngLat.lng, e.lngLat.lat];
    this.clickHandler(f ? { layer: f.layer.id, properties: (f.properties ?? {}) as Record<string, unknown>, lngLat } : null, lngLat, e);
  }

  fitBBox(b: BBox, opts: { padding?: number | { top: number; bottom: number; left: number; right: number }; maxZoom?: number; duration?: number } = {}): void {
    if (![b[0], b[1], b[2], b[3]].every(Number.isFinite)) return;
    this.map.fitBounds(
      [
        [b[0], b[1]],
        [b[2], b[3]],
      ],
      { padding: opts.padding ?? 60, maxZoom: opts.maxZoom ?? 18, duration: opts.duration ?? 700 },
    );
  }

  flyTo(center: Position, zoom?: number): void {
    this.map.flyTo({ center, zoom: zoom ?? Math.max(this.map.getZoom(), 17), duration: 800, essential: true });
  }

  camera() {
    const c = this.map.getCenter();
    return {
      center: [Number(c.lng.toFixed(6)), Number(c.lat.toFixed(6))] as Position,
      zoom: Number(this.map.getZoom().toFixed(2)),
      pitch: Number(this.map.getPitch().toFixed(1)),
      bearing: Number(this.map.getBearing().toFixed(1)),
    };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.map.remove();
  }
}
