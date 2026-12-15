'use client';

/**
 * Realistic 3D view: Google Photorealistic 3D Tiles rendered with CesiumJS
 * (the same approach as gods-eye-view), with KampusOne data drawn on top.
 *
 * This is a second renderer for the same engine data: landmarks, boundary,
 * route and your location come from the map screen unchanged.
 *
 * Google's terms: the tiles are for visualisation only (no caching or
 * extraction), and Google's logo and data attribution must stay visible.
 * Cesium's credit display shows both.
 */
import { CATEGORY_BY_ID, type Landmark, type LocationFix, type MultiPolygonGeometry, type PolygonGeometry, type Position, type Route, type StyleConfig } from '@kampusone/map-engine';
import { useEffect, useRef, useState } from 'react';
import { env } from '@/lib/env';
import { markerDataUrl } from '@/map/marker-images';
import { Icon } from '../ui/Icon';

type CesiumLib = typeof import('cesium');
type Viewer = import('cesium').Viewer;
type CustomDataSource = import('cesium').CustomDataSource;

export interface RealisticCamera {
  center: Position;
  zoom: number;
  pitch: number;
  bearing: number;
}

interface Props {
  camera: RealisticCamera;
  boundary: PolygonGeometry | MultiPolygonGeometry | null;
  landmarks: Landmark[];
  config: StyleConfig;
  theme: 'light' | 'dark';
  route: Route | null;
  selected: Landmark | null;
  fix: LocationFix | null;
  onSelect: (landmarkId: string) => void;
  /** Click on the scene that did not hit a landmark (used for "choose on map"). */
  onPoint?: (p: Position) => void;
}

function ensureCss(href: string) {
  if (document.querySelector(`link[data-k1="${href}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = href;
  l.dataset.k1 = href;
  document.head.appendChild(l);
}

const iconCache = new Map<string, string>();
function iconFor(l: Landmark, config: StyleConfig): string {
  const def = CATEGORY_BY_ID[l.category] ?? CATEGORY_BY_ID.other;
  const o = config.markers.categories[l.category] ?? {};
  const icon = o.icon ?? def.icon;
  const color = o.color ?? def.color;
  const variant = l.verification.status === 'verified' ? 'v' : l.verification.status === 'unverified' ? 'u' : 'o';
  const key = `${icon}|${color}|${variant}`;
  let url = iconCache.get(key);
  if (!url) {
    url = markerDataUrl(icon, color, variant);
    iconCache.set(key, url);
  }
  return url;
}

export function RealisticView(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const lib = useRef<CesiumLib | null>(null);
  const viewer = useRef<Viewer | null>(null);
  const layers = useRef<{ landmarks: CustomDataSource; overlays: CustomDataSource } | null>(null);
  const latest = useRef(p);
  latest.current = p;
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  // ---- Create the viewer once ----
  useEffect(() => {
    let disposed = false;
    let handlerDestroy: (() => void) | null = null;
    (async () => {
      try {
        if (!env.googleMapsKey && !env.cesiumIonToken) throw new Error('No Google Maps API key or Cesium ion token is configured.');
        (window as unknown as { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = '/cesium';
        ensureCss('/cesium/Widgets/widgets.css');
        const C = await import('cesium');
        if (disposed || !el.current) return;
        lib.current = C;
        C.Ion.defaultAccessToken = env.cesiumIonToken || '';

        const v = new C.Viewer(el.current, {
          globe: false,
          baseLayer: false,
          animation: false,
          timeline: false,
          baseLayerPicker: false,
          geocoder: false,
          homeButton: false,
          sceneModePicker: false,
          navigationHelpButton: false,
          fullscreenButton: false,
          infoBox: false,
          selectionIndicator: false,
          requestRenderMode: true,
        });
        viewer.current = v;
        if (v.scene.skyAtmosphere) v.scene.skyAtmosphere.show = true;
        v.creditDisplay.addStaticCredit(new C.Credit('KampusOne data © OpenStreetMap contributors, KampusOne Maps contributors', true));

        const landmarks = new C.CustomDataSource('landmarks');
        const overlays = new C.CustomDataSource('overlays');
        await v.dataSources.add(overlays);
        await v.dataSources.add(landmarks);
        layers.current = { landmarks, overlays };

        // Camera: match the 2D map's view.
        const { center, zoom, pitch, bearing } = latest.current.camera;
        const mpp = (156543.03392 * Math.cos((center[1] * Math.PI) / 180)) / 2 ** zoom;
        const range = Math.max(250, mpp * el.current.clientHeight * 0.9);
        v.camera.lookAt(
          C.Cartesian3.fromDegrees(center[0], center[1], 0),
          new C.HeadingPitchRange(C.Math.toRadians(bearing), C.Math.toRadians(pitch >= 30 ? -(90 - pitch) : -45), range),
        );
        v.camera.lookAtTransform(C.Matrix4.IDENTITY);

        // Clicks: landmark first, otherwise the point on the 3D surface.
        const handler = new C.ScreenSpaceEventHandler(v.scene.canvas);
        handler.setInputAction((m: { position: import('cesium').Cartesian2 }) => {
          const picked = v.scene.pick(m.position) as { id?: { id?: unknown } } | undefined;
          const id = picked?.id?.id;
          if (typeof id === 'string' && id.startsWith('lm:')) {
            latest.current.onSelect(id.slice(3));
            return;
          }
          if (latest.current.onPoint && v.scene.pickPositionSupported) {
            const cart = v.scene.pickPosition(m.position);
            if (cart) {
              const c = C.Cartographic.fromCartesian(cart);
              latest.current.onPoint([C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude)]);
            }
          }
        }, C.ScreenSpaceEventType.LEFT_CLICK);
        handlerDestroy = () => handler.destroy();

        // Google Photorealistic 3D Tiles (direct key, or via Cesium ion when only a token is set).
        const tileset = await C.createGooglePhotorealistic3DTileset(
          env.googleMapsKey ? { key: env.googleMapsKey, onlyUsingWithGoogleGeocoder: true } : { onlyUsingWithGoogleGeocoder: true },
          { enableCollision: true },
        );
        if (disposed) return;
        v.scene.primitives.add(tileset);
        setStatus('ready');
        v.scene.requestRender();
      } catch (err) {
        if (disposed) return;
        setError(err instanceof Error ? err.message : String(err));
        setStatus('error');
      }
    })();
    return () => {
      disposed = true;
      handlerDestroy?.();
      if (viewer.current && !viewer.current.isDestroyed()) viewer.current.destroy();
      viewer.current = null;
      layers.current = null;
    };
  }, []);

  // ---- Landmarks ----
  const { landmarks, config } = p;
  useEffect(() => {
    const C = lib.current;
    const ds = layers.current?.landmarks;
    if (!C || !ds) return;
    ds.entities.suspendEvents();
    ds.entities.removeAll();
    for (const l of landmarks) {
      ds.entities.add({
        id: `lm:${l.id}`,
        position: C.Cartesian3.fromDegrees(l.coordinate[0], l.coordinate[1], 0),
        billboard: {
          image: iconFor(l, config),
          width: config.markers.size,
          height: config.markers.size,
          heightReference: C.HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new C.DistanceDisplayCondition(0, 6000),
        },
        label: {
          text: l.name,
          font: `500 ${config.labels.landmarkSize + 1}px system-ui, sans-serif`,
          fillColor: C.Color.WHITE,
          outlineColor: C.Color.fromCssColorString('#111111'),
          outlineWidth: 3,
          style: C.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new C.Cartesian2(0, config.markers.size * 0.9),
          heightReference: C.HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new C.DistanceDisplayCondition(0, 1500),
        },
      });
    }
    ds.entities.resumeEvents();
    viewer.current?.scene.requestRender();
  }, [landmarks, config, status]);

  // ---- Boundary, route, your location ----
  const { boundary, route, fix, theme } = p;
  useEffect(() => {
    const C = lib.current;
    const ds = layers.current?.overlays;
    if (!C || !ds) return;
    const t = config.themes[theme];
    ds.entities.removeAll();
    const rings = boundary ? (boundary.type === 'Polygon' ? [boundary.coordinates[0]] : boundary.coordinates.map((poly) => poly[0])) : [];
    for (const ring of rings) {
      ds.entities.add({
        polyline: {
          positions: C.Cartesian3.fromDegreesArray(ring.flat()),
          width: 3,
          material: C.Color.fromCssColorString(t.boundary).withAlpha(0.85),
          clampToGround: true,
        },
      });
    }
    if (route && route.coordinates.length >= 2) {
      ds.entities.add({
        polyline: {
          positions: C.Cartesian3.fromDegreesArray(route.coordinates.flat()),
          width: 9,
          material: new C.PolylineOutlineMaterialProperty({ color: C.Color.fromCssColorString(t.route), outlineColor: C.Color.fromCssColorString(t.routeCasing), outlineWidth: 2 }),
          clampToGround: true,
        },
      });
      const end = route.coordinates[route.coordinates.length - 1];
      ds.entities.add({
        position: C.Cartesian3.fromDegrees(end[0], end[1], 0),
        point: { pixelSize: 14, color: C.Color.fromCssColorString(t.route), outlineColor: C.Color.WHITE, outlineWidth: 3, heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY },
      });
    }
    if (fix) {
      ds.entities.add({
        position: C.Cartesian3.fromDegrees(fix.coordinate[0], fix.coordinate[1], 0),
        point: { pixelSize: 15, color: C.Color.fromCssColorString(t.userLocation), outlineColor: C.Color.WHITE, outlineWidth: 3, heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY },
      });
    }
    viewer.current?.scene.requestRender();
  }, [boundary, route, fix, theme, config, status]);

  // ---- Fly to the selected place ----
  const { selected } = p;
  useEffect(() => {
    const C = lib.current;
    const v = viewer.current;
    if (!C || !v || !selected || status !== 'ready') return;
    const [lng, lat] = selected.coordinate;
    v.camera.flyToBoundingSphere(new C.BoundingSphere(C.Cartesian3.fromDegrees(lng, lat, 0), 60), {
      offset: new C.HeadingPitchRange(v.camera.heading, C.Math.toRadians(-35), 380),
      duration: 1.6,
    });
  }, [selected, status]);

  return (
    <div className="realistic-view">
      <div ref={el} className="realistic-canvas" />
      {status === 'loading' && (
        <div className="status-bar">
          <span className="spinner" /> Loading Google Photorealistic 3D Tiles…
        </div>
      )}
      {status === 'error' && (
        <div className="status-bar" style={{ maxWidth: 'min(560px, calc(100% - 24px))', borderRadius: 14, alignItems: 'flex-start' }}>
          <Icon name="alert" size={16} style={{ color: 'var(--warn)', marginTop: 2 }} />
          <span>
            Realistic 3D couldn’t load: {error} Check that the key has the Map Tiles API enabled and allows this website.
          </span>
        </div>
      )}
    </div>
  );
}
