/**
 * @kampusone/map-engine — platform-neutral campus mapping engine.
 *
 * Modules:
 *  - config     university registry (load, validate, resolve)
 *  - data       categories, OSM ingestion, curated datasets, landmark database, campus loader
 *  - routing    graph + A* router with walking/driving profiles
 *  - search     fuzzy landmark search with campus abbreviations
 *  - style      style config, MapLibre style builder, overlay GeoJSON
 *  - location   location provider contract + navigation session
 *  - editor     undo/redo history and dataset operations for the Studio
 *  - icons      marker icon definitions
 */
export * from './types';
export * from './geo';

export * from './config/registry';

export * from './data/categories';
export * from './data/osm';
export * from './data/dataset';
export * from './data/landmarks';
export * from './data/campus-loader';

export * from './routing/profiles';
export * from './routing/graph';
export * from './routing/router';

export * from './search/search';

export * from './style/style-config';
export * from './style/build-style';
export * from './style/overlays';

export * from './location/location';

export * from './editor/history';
export * from './editor/operations';

export * from './icons/icons';
