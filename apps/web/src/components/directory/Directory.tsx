'use client';

import { buildMapStyle, DEFAULT_STYLE_CONFIG, type UniversityConfig } from '@kampusone/map-engine';
import type { Map as MLMap, StyleSpecification } from 'maplibre-gl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ATTRIBUTION, env } from '@/lib/env';
import { useTheme } from '@/lib/theme';
import { useRegistry } from '@/lib/use-registry';
import { loadMapLibre } from '@/map/maplibre-adapter';
import { Icon } from '../ui/Icon';

function campusHref(mode: 'map' | 'studio', u: UniversityConfig, campusId?: string) {
  const base = mode === 'studio' ? `/studio/${u.id}` : `/u/${u.id}`;
  return campusId && campusId !== u.defaultCampus ? `${base}?campus=${campusId}` : base;
}

export function Directory({ mode }: { mode: 'map' | 'studio' }) {
  const { registry, error } = useRegistry();
  const { resolved } = useTheme();
  const [query, setQuery] = useState('');
  const router = useRouter();
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);

  const universities = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = registry?.universities ?? [];
    if (!q) return list;
    return list.filter((u) => [u.name, u.shortName, u.city, u.state].some((v) => v?.toLowerCase().includes(q)));
  }, [registry, query]);

  // Overview map of campus anchors
  useEffect(() => {
    if (!registry || !mapEl.current) return;
    let disposed = false;
    const features = registry.universities.flatMap((u) =>
      u.campuses
        .filter((c) => c.anchor)
        .map((c) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [c.anchor!.lng, c.anchor!.lat] },
          properties: { href: campusHref(mode, u, c.id), label: `${u.shortName} · ${c.name}` },
        })),
    );
    loadMapLibre().then((lib) => {
      if (disposed || !mapEl.current) return;
      const style = buildMapStyle(DEFAULT_STYLE_CONFIG, { theme: resolved, threeD: false, vectorTilesUrl: env.vectorTilesUrl, glyphs: env.glyphsUrl });
      const map = new lib.Map({
        container: mapEl.current,
        style: style as unknown as StyleSpecification,
        center: [6, 7],
        zoom: 5.4,
        attributionControl: false,
      });
      map.addControl(new lib.AttributionControl({ compact: true, customAttribution: ATTRIBUTION }), 'bottom-right');
      map.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
      mapRef.current = map;
      map.on('load', () => {
        map.addSource('unis', { type: 'geojson', data: { type: 'FeatureCollection', features } });
        map.addLayer({
          id: 'unis-dot',
          type: 'circle',
          source: 'unis',
          paint: { 'circle-radius': 7, 'circle-color': '#5b3fa8', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 },
        });
        map.addLayer({
          id: 'unis-label',
          type: 'symbol',
          source: 'unis',
          layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top' },
          paint: { 'text-color': resolved === 'dark' ? '#ecebe8' : '#1c1c1a', 'text-halo-color': resolved === 'dark' ? '#111214' : '#ffffff', 'text-halo-width': 1.5 },
        });
        if (features.length) {
          const lngs = features.map((f) => f.geometry.coordinates[0]);
          const lats = features.map((f) => f.geometry.coordinates[1]);
          map.fitBounds(
            [
              [Math.min(...lngs), Math.min(...lats)],
              [Math.max(...lngs), Math.max(...lats)],
            ],
            { padding: 80, maxZoom: 11, duration: 0 },
          );
        }
        map.on('click', 'unis-dot', (e) => {
          const href = e.features?.[0]?.properties?.href;
          if (typeof href === 'string') router.push(href);
        });
        map.on('mouseenter', 'unis-dot', () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', 'unis-dot', () => (map.getCanvas().style.cursor = ''));
      });
    });
    return () => {
      disposed = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [registry, resolved, mode, router]);

  return (
    <div className="directory">
      <div className="directory-list">
        <div className="directory-header">
          <div className="brand">
            <span className="brand-mark">K1</span>
            KampusOne Maps
            {mode === 'studio' && <span className="badge badge-osm">Studio</span>}
          </div>
          <p>
            {mode === 'studio'
              ? 'Choose a campus to edit. Changes stay in your browser until you export them and commit them to the repository.'
              : 'Open source maps of Nigerian university campuses — buildings, footpaths, landmarks and walking directions.'}
          </p>
          <div className="search-box" style={{ marginTop: 14, height: 42, boxShadow: 'none', border: '1px solid var(--border-strong)' }}>
            <Icon name="search" style={{ margin: '0 6px 0 8px', color: 'var(--text-3)' }} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search universities" aria-label="Search universities" />
          </div>
        </div>
        <div className="directory-scroll">
          {error && (
            <div className="notice notice-danger">
              <Icon name="alert" size={16} />
              <span style={{ whiteSpace: 'pre-wrap' }}>{error}</span>
            </div>
          )}
          {!registry && !error && <p className="muted" style={{ padding: 12 }}>Loading universities…</p>}
          {universities.map((u) => (
            <div className="uni" key={u.id}>
              <h3>
                <Link href={campusHref(mode, u)} style={{ color: 'inherit' }}>
                  {u.name} <span className="muted" style={{ fontWeight: 500 }}>({u.shortName})</span>
                </Link>
              </h3>
              <div className="uni-meta">
                {[u.city, u.state && `${u.state} State`, u.ownership && `${u.ownership[0].toUpperCase()}${u.ownership.slice(1)}`].filter(Boolean).join(' · ')}
                {u.status ? ` · ${u.status}` : ''}
              </div>
              <div className="campus-links">
                {u.campuses.map((c) => (
                  <Link key={c.id} className="btn btn-sm" href={campusHref(mode, u, c.id)}>
                    <Icon name={mode === 'studio' ? 'edit' : 'map'} size={15} />
                    {c.name}
                  </Link>
                ))}
                {mode === 'map' && (
                  <Link className="btn btn-sm" href={campusHref('studio', u)} title="Open in the Map Development Studio">
                    <Icon name="studio" size={15} />
                    Studio
                  </Link>
                )}
              </div>
            </div>
          ))}
          {registry && universities.length === 0 && <p className="muted" style={{ padding: 12 }}>No university matches “{query}”.</p>}
        </div>
        <div className="directory-footer">
          {mode === 'studio' ? <Link href="/">Public map</Link> : <Link href="/studio">Map Development Studio</Link>}
          {env.repoUrl && (
            <a href={env.repoUrl} target="_blank" rel="noopener">
              Source code
            </a>
          )}
          <span>
            Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>
          </span>
        </div>
      </div>
      <div className="directory-map">
        <div ref={mapEl} style={{ position: 'absolute', inset: 0 }} />
        <div className="status-bar" style={{ bottom: 'auto', top: 12 }}>
          Pins mark approximate search locations, not verified campus positions.
        </div>
      </div>
    </div>
  );
}
