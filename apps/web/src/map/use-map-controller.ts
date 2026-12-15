'use client';

import type { Basemap, MultiPolygonGeometry, PolygonGeometry, Position, StyleConfig, ThemeName } from '@kampusone/map-engine';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { CampusMapController, type ControllerOptions } from './maplibre-adapter';

export interface MapControllerInput {
  config: StyleConfig;
  theme: ThemeName;
  threeD: boolean;
  basemap: Basemap;
  focusArea: PolygonGeometry | MultiPolygonGeometry | null;
  editor?: boolean;
  /** Initial camera. The map is created once this is available. */
  initial: { center: Position; zoom: number; bearing?: number; pitch?: number } | null;
  onClick?: ControllerOptions['onClick'];
}

/** Creates a CampusMapController once and keeps it in sync with React state. */
export function useMapController(container: RefObject<HTMLDivElement | null>, input: MapControllerInput) {
  const [controller, setController] = useState<CampusMapController | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const ready = Boolean(input.initial);

  useEffect(() => {
    if (!ready || !container.current) return;
    let disposed = false;
    let ctrl: CampusMapController | null = null;
    const i = latest.current;
    CampusMapController.create({
      container: container.current,
      config: i.config,
      theme: i.theme,
      threeD: i.threeD,
      basemap: i.basemap,
      focusArea: i.focusArea,
      editor: i.editor,
      center: i.initial!.center,
      zoom: i.initial!.zoom,
      bearing: i.initial!.bearing,
      pitch: i.initial!.pitch,
      onClick: (...args) => latest.current.onClick?.(...args),
    }).then((c) => {
      if (disposed) {
        c.destroy();
        return;
      }
      ctrl = c;
      setController(c);
    });
    return () => {
      disposed = true;
      ctrl?.destroy();
      setController(null);
    };
  }, [ready, container]);

  // Style-affecting inputs → one diffed setStyle.
  const { config, theme, threeD, basemap, focusArea } = input;
  useEffect(() => {
    if (!controller) return;
    const o = controller.options;
    const patch: Parameters<CampusMapController['update']>[0] = {};
    if (o.config !== config) patch.config = config;
    if (o.theme !== theme) patch.theme = theme;
    if (o.threeD !== threeD) patch.threeD = threeD;
    if (o.basemap !== basemap) patch.basemap = basemap;
    if (o.focusArea !== focusArea) patch.focusArea = focusArea;
    if (Object.keys(patch).length) controller.update(patch);
  }, [controller, config, theme, threeD, basemap, focusArea]);

  return controller;
}
