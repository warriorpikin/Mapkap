'use client';

import {
  CATEGORIES,
  DEFAULT_STYLE_CONFIG,
  ICONS,
  needsRecapture,
  ICON_KEYS,
  type Basemap,
  type CameraConfig,
  type CampusDataset,
  type LayerVisibility,
  type LoadedCampus,
  type StyleConfig,
  type StyleTheme,
} from '@kampusone/map-engine';
import { useEffect, useState, type ReactNode } from 'react';
import { env } from '@/lib/env';
import type { CampusMapController } from '@/map/maplibre-adapter';
import { categoryLook, MarkerImg } from '../ui/common';
import { Icon } from '../ui/Icon';

type StyleSetter = (next: StyleConfig, coalesceKey?: string) => void;

// ---------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------

const COLOR_GROUPS: Array<{ title: string; keys: Array<[keyof StyleTheme, string]> }> = [
  {
    title: 'Land & water',
    keys: [
      ['background', 'Land'],
      ['campusLanduse', 'Campus land'],
      ['park', 'Parks & vegetation'],
      ['water', 'Water'],
    ],
  },
  {
    title: 'Buildings',
    keys: [
      ['building', 'Base buildings (2D)'],
      ['buildingOutline', 'Base building outline'],
      ['building3d', 'Base buildings (3D)'],
      ['campusBuilding', 'KampusOne buildings (2D)'],
      ['campusBuilding3d', 'KampusOne buildings (3D)'],
    ],
  },
  {
    title: 'Roads & paths',
    keys: [
      ['roadMajor', 'Main roads'],
      ['roadMinor', 'Minor roads'],
      ['roadCasing', 'Road edges'],
      ['footway', 'Footpaths'],
      ['shortcut', 'Pedestrian shortcuts'],
    ],
  },
  {
    title: 'Labels & campus',
    keys: [
      ['label', 'Labels'],
      ['labelHalo', 'Label halo'],
      ['poiLabel', 'Other places'],
      ['boundary', 'Campus boundary'],
      ['outsideMask', 'Outside-campus tint'],
    ],
  },
  {
    title: 'Navigation',
    keys: [
      ['route', 'Route'],
      ['routeCasing', 'Route edge'],
      ['userLocation', 'Your location'],
      ['selection', 'Selection'],
    ],
  },
];

function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [hex, setHex] = useState(value);
  useEffect(() => setHex(value), [value]);
  return (
    <div className="color-row">
      <label>{label}</label>
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      <input
        className="input hex"
        value={hex}
        onChange={(e) => {
          setHex(e.target.value);
          if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase());
        }}
        aria-label={`${label} hex`}
      />
    </div>
  );
}

function RangeRow({ label, value, min, max, step = 1, onChange, unit = '' }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit?: string }) {
  return (
    <div className="range-row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      <span className="mono">
        {value}
        {unit}
      </span>
    </div>
  );
}

export function StylePanel({ style, onStyle, editTheme, setEditTheme, onImport, onExport }: { style: StyleConfig; onStyle: StyleSetter; editTheme: 'light' | 'dark'; setEditTheme: (t: 'light' | 'dark') => void; onImport: () => void; onExport: () => void }) {
  const theme = style.themes[editTheme];
  const setTheme = (k: keyof StyleTheme, v: string | number) => onStyle({ ...style, themes: { ...style.themes, [editTheme]: { ...theme, [k]: v } } }, `theme:${editTheme}:${k}`);
  return (
    <div>
      <section>
        <h3>Colours</h3>
        <div className="segmented" style={{ marginBottom: 10 }}>
          <button aria-pressed={editTheme === 'light'} onClick={() => setEditTheme('light')}>
            Light theme
          </button>
          <button aria-pressed={editTheme === 'dark'} onClick={() => setEditTheme('dark')}>
            Dark theme
          </button>
        </div>
        {COLOR_GROUPS.map((g) => (
          <div key={g.title} style={{ marginBottom: 10 }}>
            <div className="small muted" style={{ fontWeight: 600, margin: '6px 0 2px' }}>
              {g.title}
            </div>
            {g.keys.map(([k, label]) => (
              <ColorRow key={k} label={label} value={String(theme[k])} onChange={(v) => setTheme(k, v)} />
            ))}
          </div>
        ))}
        <RangeRow label="Outside tint" value={theme.outsideMaskOpacity} min={0} max={0.9} step={0.05} onChange={(v) => setTheme('outsideMaskOpacity', v)} />
      </section>

      <section>
        <h3>Buildings</h3>
        <RangeRow label="Default height" value={style.buildings.defaultHeight} min={3} max={40} unit=" m" onChange={(v) => onStyle({ ...style, buildings: { ...style.buildings, defaultHeight: v } }, 'bh')} />
        <RangeRow label="3D opacity" value={style.buildings.extrusionOpacity} min={0.3} max={1} step={0.02} onChange={(v) => onStyle({ ...style, buildings: { ...style.buildings, extrusionOpacity: v } }, 'bo')} />
      </section>

      <section>
        <h3>Labels & markers</h3>
        <RangeRow label="Place labels" value={style.labels.landmarkSize} min={9} max={18} unit="px" onChange={(v) => onStyle({ ...style, labels: { ...style.labels, landmarkSize: v } }, 'ls')} />
        <RangeRow label="Road labels" value={style.labels.roadSize} min={8} max={16} unit="px" onChange={(v) => onStyle({ ...style, labels: { ...style.labels, roadSize: v } }, 'rs')} />
        <RangeRow label="Area labels" value={style.labels.placeSize} min={9} max={20} unit="px" onChange={(v) => onStyle({ ...style, labels: { ...style.labels, placeSize: v } }, 'ps')} />
        <RangeRow label="Markers from zoom" value={style.labels.landmarkMinZoom} min={11} max={18} step={0.5} onChange={(v) => onStyle({ ...style, labels: { ...style.labels, landmarkMinZoom: v } }, 'lmz')} />
        <RangeRow label="Marker size" value={style.markers.size} min={16} max={44} unit="px" onChange={(v) => onStyle({ ...style, markers: { ...style.markers, size: v } }, 'ms')} />
      </section>

      <section>
        <h3>Categories</h3>
        {CATEGORIES.map((c) => {
          const o = style.markers.categories[c.id] ?? {};
          const look = categoryLook(c.id, style);
          const set = (patch: typeof o, k?: string) => onStyle({ ...style, markers: { ...style.markers, categories: { ...style.markers.categories, [c.id]: { ...o, ...patch } } } }, k);
          return (
            <div className="cat-row" key={c.id}>
              <MarkerImg icon={look.icon} color={look.color} size={22} />
              <span>{c.label}</span>
              <input type="color" value={look.color} onChange={(e) => set({ color: e.target.value }, `cat:${c.id}:color`)} aria-label={`${c.label} colour`} />
              <select className="select" value={o.icon ?? c.icon} onChange={(e) => set({ icon: e.target.value })} aria-label={`${c.label} icon`}>
                {ICON_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {ICONS[k].label}
                  </option>
                ))}
              </select>
              <input type="checkbox" checked={o.visible !== false} onChange={(e) => set({ visible: e.target.checked })} aria-label={`Show ${c.label}`} title="Visible" />
            </div>
          );
        })}
      </section>

      <section>
        <h3>Style file</h3>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={onExport}>
            <Icon name="download" size={15} /> Export style
          </button>
          <button className="btn btn-sm" onClick={onImport}>
            <Icon name="upload" size={15} /> Import style
          </button>
          <button
            className="btn btn-sm btn-danger"
            onClick={() => {
              if (window.confirm('Reset all colours and style settings to the KampusOne defaults?')) onStyle(DEFAULT_STYLE_CONFIG);
            }}
          >
            Reset style
          </button>
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------

const LAYER_LABELS: Array<[keyof LayerVisibility, string, string]> = [
  ['landmarks', 'KampusOne landmarks', 'Curated places (verified and unverified)'],
  ['osmLandmarks', 'OpenStreetMap places', 'Live community data not yet in KampusOne'],
  ['campusBuildings', 'KampusOne buildings', 'Curated footprints and heights'],
  ['campusPaths', 'KampusOne paths', 'Footpaths, shortcuts and roads you drew'],
  ['boundary', 'Campus boundary', ''],
  ['outsideMask', 'Dim outside campus', ''],
  ['baseBuildings', 'Base buildings', 'OpenStreetMap footprints from the vector tiles'],
  ['baseFootpaths', 'Base footpaths', ''],
  ['basePois', 'Places outside campus', ''],
  ['roadLabels', 'Road names', ''],
  ['placeLabels', 'Area names', ''],
  ['routingNetwork', 'Routing network (debug)', 'Blue: walk+drive · purple: drive only · green: OSM walk · orange: KampusOne walk'],
];

export function LayersPanel({
  style,
  onStyle,
  threeD,
  setThreeD,
  basemap,
  setBasemap,
  previewTheme,
  setPreviewTheme,
}: {
  style: StyleConfig;
  onStyle: StyleSetter;
  threeD: boolean;
  setThreeD: (v: boolean) => void;
  basemap: Basemap;
  setBasemap: (b: Basemap) => void;
  previewTheme: 'light' | 'dark';
  setPreviewTheme: (t: 'light' | 'dark') => void;
}) {
  return (
    <div>
      <section>
        <h3>View</h3>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="segmented">
            <button aria-pressed={!threeD} onClick={() => setThreeD(false)}>
              2D
            </button>
            <button aria-pressed={threeD} onClick={() => setThreeD(true)}>
              3D
            </button>
          </div>
          <div className="segmented">
            <button aria-pressed={previewTheme === 'light'} onClick={() => setPreviewTheme('light')}>
              Light
            </button>
            <button aria-pressed={previewTheme === 'dark'} onClick={() => setPreviewTheme('dark')}>
              Dark
            </button>
          </div>
          <div className="segmented">
            <button aria-pressed={basemap === 'vector'} onClick={() => setBasemap('vector')}>
              Map
            </button>
            <button aria-pressed={basemap === 'satellite'} disabled={!env.satellite} onClick={() => setBasemap('satellite')} title={env.satellite ? undefined : 'Configure NEXT_PUBLIC_SATELLITE_TILES'}>
              Satellite
            </button>
          </div>
        </div>
      </section>
      <section>
        <h3>Features</h3>
        {LAYER_LABELS.map(([k, label, hint]) => (
          <label className="check" key={k} style={{ alignItems: 'flex-start' }}>
            <input type="checkbox" checked={style.layers[k]} onChange={(e) => onStyle({ ...style, layers: { ...style.layers, [k]: e.target.checked } })} style={{ marginTop: 2 }} />
            <span>
              {label}
              {hint && <span className="small muted" style={{ display: 'block' }}>{hint}</span>}
            </span>
          </label>
        ))}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

export function CameraPanel({
  controller,
  camera,
  style,
  onCamera,
  onStyle,
}: {
  controller: CampusMapController | null;
  camera: CameraConfig;
  style: StyleConfig;
  onCamera: (c: CameraConfig) => void;
  onStyle: StyleSetter;
}) {
  const [live, setLive] = useState(() => controller?.camera() ?? null);
  useEffect(() => {
    const map = controller?.map;
    if (!map) return;
    const on = () => setLive(controller.camera());
    on();
    map.on('move', on);
    return () => {
      map.off('move', on);
    };
  }, [controller]);
  const c = style.camera;
  return (
    <div>
      <section>
        <h3>Current view</h3>
        {live ? (
          <table className="info-table">
            <tbody>
              <tr>
                <th>Centre</th>
                <td className="mono">
                  {live.center[1]}, {live.center[0]}
                </td>
              </tr>
              <tr>
                <th>Zoom</th>
                <td className="mono">{live.zoom}</td>
              </tr>
              <tr>
                <th>Tilt</th>
                <td className="mono">{live.pitch}°</td>
              </tr>
              <tr>
                <th>Rotation</th>
                <td className="mono">{live.bearing}°</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="muted">Map is loading…</p>
        )}
        <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" disabled={!live} onClick={() => live && onCamera({ ...camera, ...live })}>
            Use as default view
          </button>
          <button
            className="btn btn-sm"
            disabled={!camera.center}
            onClick={() => camera.center && controller?.map.flyTo({ center: camera.center, zoom: camera.zoom ?? 16, pitch: camera.pitch ?? 0, bearing: camera.bearing ?? 0 })}
          >
            Go to default view
          </button>
        </div>
        {camera.center ? (
          <p className="small muted">
            Default: {camera.center[1]}, {camera.center[0]} · zoom {camera.zoom ?? '—'} · tilt {camera.pitch ?? 0}° · rotation {camera.bearing ?? 0}°.{' '}
            <button className="btn btn-sm" style={{ height: 24, marginLeft: 4 }} onClick={() => onCamera({ zoom: camera.zoom })}>
              Clear
            </button>
          </p>
        ) : (
          <p className="small muted">No default view yet: the map fits the campus outline.</p>
        )}
      </section>
      <section>
        <h3>Limits</h3>
        <RangeRow label="Min zoom" value={c.minZoom} min={3} max={c.maxZoom - 1} onChange={(v) => onStyle({ ...style, camera: { ...c, minZoom: v } }, 'cmin')} />
        <RangeRow label="Max zoom" value={c.maxZoom} min={c.minZoom + 1} max={22} onChange={(v) => onStyle({ ...style, camera: { ...c, maxZoom: v } }, 'cmax')} />
        <RangeRow label="Max tilt" value={c.maxPitch} min={0} max={85} unit="°" onChange={(v) => onStyle({ ...style, camera: { ...c, maxPitch: v } }, 'cmp')} />
        <RangeRow label="3D tilt" value={c.pitch3d} min={20} max={Math.min(80, c.maxPitch)} unit="°" onChange={(v) => onStyle({ ...style, camera: { ...c, pitch3d: v } }, 'cp3')} />
      </section>
      <p className="small muted">The default view is saved with the campus in universities.json (Data → Export university config). Limits are part of the style.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

export function DataPanel({
  dataset,
  loaded,
  savedAt,
  saveError,
  unsaved,
  sharedInfo,
  campusFile,
  onImport,
  onExportDataset,
  onExportStyle,
  onExportUniversity,
  onCopy,
  onReset,
  onRefreshOsm,
  children,
}: {
  dataset: CampusDataset;
  loaded: LoadedCampus | null;
  savedAt: string | null;
  saveError: string | null;
  unsaved: number;
  sharedInfo: { saves: number; updatedAt: string | null; lastBy: string | null } | null;
  campusFile: string;
  onImport: (mode: 'merge' | 'replace') => void;
  onExportDataset: () => void;
  onExportStyle: () => void;
  onExportUniversity: () => void;
  onCopy: () => void;
  onReset: () => void;
  onRefreshOsm: () => void;
  children?: ReactNode;
}) {
  const count = (kind: string) => dataset.features.filter((f) => f.properties.kind === kind).length;
  const verified = dataset.features.filter((f) => f.properties.verification.status === 'verified').length;
  const pending = dataset.features.filter((f) => needsRecapture(f.properties)).length;
  return (
    <div>
      <section>
        <h3>This campus</h3>
        <div className="stat-grid">
          <div className="stat">
            <b>{count('landmark')}</b>
            <span>Landmarks</span>
          </div>
          <div className="stat">
            <b>{count('building')}</b>
            <span>Buildings</span>
          </div>
          <div className="stat">
            <b>{count('path')}</b>
            <span>Paths</span>
          </div>
        </div>
        <p className="small muted">
          {verified} of {dataset.features.length} features verified · boundary: {count('boundary') ? 'drawn in KampusOne' : loaded?.boundarySource === 'osm' ? 'from OpenStreetMap' : 'not drawn yet'}
        </p>
        {pending > 0 && (
          <div className="notice notice-warn" style={{ marginBottom: 8 }}>
            <Icon name="alert" size={16} />
            <span>{pending} place(s) still use positions from Google Maps screenshots. Re-capture each with “Move to my GPS position” before publishing.</span>
          </div>
        )}
        <div className={`notice${saveError ? ' notice-danger' : ''}`}>
          <Icon name={saveError ? 'alert' : 'info'} size={16} />
          <span>
            {saveError ??
              (unsaved
                ? `${unsaved} unsaved change(s), kept on this device${savedAt ? ` (${new Date(savedAt).toLocaleTimeString()})` : ''}. Tap Save so everyone with the link sees them.`
                : 'Everything here is saved and visible to everyone with the link.')}
            {sharedInfo?.saves ? ` ${sharedInfo.saves} save(s) so far${sharedInfo.updatedAt ? `, latest ${new Date(sharedInfo.updatedAt).toLocaleString()}` : ''}${sharedInfo.lastBy ? ` by ${sharedInfo.lastBy}` : ''}.` : ''}
          </span>
        </div>
      </section>

      <section>
        <h3>Export</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button className="btn btn-primary" onClick={onExportDataset}>
            <Icon name="download" size={17} /> Campus GeoJSON
          </button>
          <button className="btn" onClick={onExportStyle}>
            <Icon name="download" size={17} /> Style config
          </button>
          <button className="btn" onClick={onExportUniversity}>
            <Icon name="download" size={17} /> University config (with default view)
          </button>
          <button className="btn" onClick={onCopy}>
            <Icon name="copy" size={17} /> Copy GeoJSON
          </button>
        </div>
        <p className="small muted">
          Exports include everyone&apos;s saved changes. To make them permanent in the repository: replace <span className="mono">data/{campusFile}</span> with the exported file, run <span className="mono">npm run validate:data</span>, and open a pull request.
        </p>
      </section>

      <section>
        <h3>Import GeoJSON</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          Points become landmarks, lines become paths and polygons become buildings (set <span className="mono">kind</span> to override). Everything imports as unverified.
        </p>
        <div className="row">
          <button className="btn btn-sm" onClick={() => onImport('merge')}>
            <Icon name="upload" size={15} /> Add to dataset
          </button>
          <button className="btn btn-sm" onClick={() => onImport('replace')}>
            Replace dataset
          </button>
        </div>
      </section>

      <section>
        <h3>OpenStreetMap</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          Source: {loaded?.osmSource.replace('-', ' ') ?? '—'}
          {loaded?.osmFetchedAt ? ` · data as of ${loaded.osmFetchedAt.slice(0, 10)}` : ''}
          {loaded?.osm ? ` · ${loaded.osm.highways.length} ways, ${loaded.osm.buildings.length} buildings, ${loaded.osm.pois.length} points` : ''}
        </p>
        <button className="btn btn-sm" onClick={onRefreshOsm}>
          <Icon name="refresh" size={15} /> Refresh from OpenStreetMap
        </button>
      </section>

      {children}

      <section>
        <h3>Reset</h3>
        <button className="btn btn-sm btn-danger" onClick={onReset}>
          Discard unsaved changes
        </button>
        <p className="small muted">Goes back to the last saved shared map. Changes already saved are not affected.</p>
      </section>
    </div>
  );
}
