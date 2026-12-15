'use client';

import type { Basemap, StyleConfig } from '@kampusone/map-engine';
import { useEffect, useState, type ReactNode } from 'react';
import { env } from '@/lib/env';
import type { ThemePreference } from '@/lib/theme';
import type { CampusMapController } from '@/map/maplibre-adapter';
import { MarkerImg } from '../ui/common';
import { Icon } from '../ui/Icon';

export type LocateState = 'off' | 'locating' | 'shown' | 'following';

interface Props {
  controller: CampusMapController | null;
  config: StyleConfig;
  threeD: boolean;
  setThreeD: (v: boolean) => void;
  basemap: Basemap;
  setBasemap: (b: Basemap) => void;
  themePreference: ThemePreference;
  setThemePreference: (t: ThemePreference) => void;
  locate: LocateState;
  onLocate: () => void;
  extra?: ReactNode;
  dataInfo?: ReactNode;
  realistic: boolean;
  onToggleRealistic: () => void;
}

export function MapControls(p: Props) {
  const [bearing, setBearing] = useState(0);
  const [layersOpen, setLayersOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  useEffect(() => {
    setCanFullscreen(typeof document !== 'undefined' && !!document.documentElement.requestFullscreen);
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    const map = p.controller?.map;
    if (!map) return;
    const on = () => setBearing(map.getBearing());
    map.on('rotate', on);
    on();
    return () => {
      map.off('rotate', on);
    };
  }, [p.controller]);

  const map = p.controller?.map;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    else document.documentElement.requestFullscreen().catch(() => undefined);
  };

  return (
    <div className="controls">
      {!p.realistic && (
        <div className="control-group">
          <button aria-label="Layers and settings" aria-pressed={layersOpen} onClick={() => setLayersOpen((o) => !o)}>
            <Icon name="layers" />
          </button>
        </div>
      )}
      <div className="control-group">
        <button aria-label="Realistic 3D view" aria-pressed={p.realistic} onClick={p.onToggleRealistic} title={p.realistic ? 'Back to the map' : 'Realistic 3D (Google Photorealistic 3D Tiles)'}>
          <Icon name="cube" />
        </button>
      </div>
      {!p.realistic && (
      <>
      <div className="control-group">
        <button aria-label="Zoom in" onClick={() => map?.zoomIn()}>
          <Icon name="plus" />
        </button>
        <button aria-label="Zoom out" onClick={() => map?.zoomOut()}>
          <Icon name="minus" />
        </button>
      </div>
      <div className="control-group">
        <button
          aria-label="Reset to north"
          title="Compass — click to face north"
          onClick={() => map?.easeTo({ bearing: 0, pitch: p.threeD ? map.getPitch() : 0, duration: 500 })}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" style={{ transform: `rotate(${-bearing}deg)`, transition: 'transform 0.1s' }} aria-hidden>
            <path d="M12 3l3.5 9h-7L12 3z" fill="#d93025" />
            <path d="M12 21l-3.5-9h7L12 21z" fill="currentColor" opacity="0.55" />
          </svg>
        </button>
        <button aria-label="3D buildings" aria-pressed={p.threeD} onClick={() => p.setThreeD(!p.threeD)} title={p.threeD ? 'Switch to 2D' : 'Switch to 3D'}>
          <span style={{ fontSize: 12, fontWeight: 700 }}>{p.threeD ? '2D' : '3D'}</span>
        </button>
        <button aria-label="Show my location" aria-pressed={p.locate === 'following'} onClick={p.onLocate} title="My location">
          {p.locate === 'locating' ? <span className="spinner" /> : <Icon name="locate" style={{ color: p.locate !== 'off' ? 'var(--accent)' : undefined }} />}
        </button>
        {canFullscreen && (
          <button aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFullscreen}>
            <Icon name={fullscreen ? 'fullscreen-exit' : 'fullscreen'} />
          </button>
        )}
      </div>
      </>
      )}
      {p.extra}

      {layersOpen && !p.realistic && (
        <div className="floating popover" role="dialog" aria-label="Map settings">
          <section>
            <h4>Map type</h4>
            <div className="segmented">
              <button aria-pressed={p.basemap === 'vector'} onClick={() => p.setBasemap('vector')}>
                <Icon name="map" size={16} /> Map
              </button>
              <button
                aria-pressed={p.basemap === 'satellite'}
                onClick={() => p.setBasemap('satellite')}
                disabled={!env.satellite}
                title={env.satellite ? undefined : 'Set NEXT_PUBLIC_SATELLITE_TILES to a licensed imagery provider to enable'}
              >
                <Icon name="satellite" size={16} /> Satellite
              </button>
            </div>
            {!env.satellite && <p className="small muted" style={{ margin: '6px 0 0' }}>Satellite needs a licensed imagery provider (see README).</p>}
          </section>
          <section>
            <h4>Appearance</h4>
            <div className="segmented">
              {(['system', 'light', 'dark'] as const).map((t) => (
                <button key={t} aria-pressed={p.themePreference === t} onClick={() => p.setThemePreference(t)}>
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </section>
          <section>
            <h4>Legend</h4>
            <div className="legend-item">
              <MarkerImg icon="library" color="#9a5b1f" variant="v" size={22} /> Verified by KampusOne
            </div>
            <div className="legend-item">
              <MarkerImg icon="library" color="#9a5b1f" variant="u" size={22} /> In KampusOne, not yet verified
            </div>
            <div className="legend-item">
              <MarkerImg icon="library" color="#9a5b1f" variant="o" size={22} /> From OpenStreetMap
            </div>
            <div className="legend-item">
              <svg width="22" height="10" aria-hidden>
                <line x1="1" y1="5" x2="21" y2="5" stroke={p.config.themes.light.shortcut} strokeWidth="2.5" strokeDasharray="2 2.5" />
              </svg>
              Pedestrian shortcut
            </div>
          </section>
          {p.dataInfo && <section>{p.dataInfo}</section>}
        </div>
      )}
    </div>
  );
}
