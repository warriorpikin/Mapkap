# Architecture

KampusOne Maps keeps **what a campus is** (data), **how it behaves** (engine) and **how it is drawn** (renderers) in separate layers, so the KampusOne app can reuse the first two unchanged.

```
          data/ (registry, GeoJSON datasets, styles, snapshots)
                              │  fetched at runtime
                              ▼
┌────────────────────── @kampusone/map-engine ───────────────────────┐
│ config      registry load/validate, campus lookup                  │
│ data        OSM ingestion (Overpass), curated datasets, categories, │
│             LandmarkDatabase, loadCampus() / buildCampusIndexes()  │
│ routing     RoutingGraph + CampusRouter (A*, walk/drive profiles)  │
│ search      SearchIndex (fuzzy, abbreviations, categories)         │
│ style       StyleConfig → MapLibre style JSON, overlay GeoJSON     │
│ location    LocationProvider contract, NavigationSession           │
│ editor      History (undo/redo), dataset operations               │
│ icons       marker icons as SVG path data                          │
└──────────────┬───────────────────────────────────┬─────────────────┘
               │                                   │
     web adapter (this repo)              React Native adapter (KampusOne)
     apps/web/src/map/                    planned, see below
     • MapLibre GL JS controller          • @maplibre/maplibre-react-native
     • canvas marker images               • react-native-svg marker images
     • navigator.geolocation              • expo-location
     • Cache API                          • AsyncStorage / MMKV
     • DrawController (Studio)
     • RealisticView: CesiumJS +
       Google Photorealistic 3D Tiles
```

## Engine rules

- No imports from the DOM, React, Next.js or MapLibre. The only "platform" types are the small interfaces `Fetcher`, `CacheStore` and `LocationProvider`.
- Everything the UI needs is a pure function or a small class: `loadCampus()`, `buildCampusIndexes()`, `router.route()`, `search.search()`, `buildMapStyle()`, `landmarksToGeoJSON()`, `NavigationSession.update()`.
- GeoJSON is the interchange format: `[longitude, latitude]` everywhere.

## Loading a campus

`loadCampus(university, campus, options)`:

1. Fetches the curated dataset (`campus.dataset`). A missing file means an empty dataset.
2. Gets OpenStreetMap data, trying in order: the committed snapshot (`campus.osmSnapshot`), the local cache (fresh for 7 days), then live Overpass. The live path first finds the campus polygon near `campus.anchor` using `campus.osm.match`, then downloads every highway, building and point of interest in its bounding box plus 150 m. If Overpass fails, stale cache is used.
3. Works out the boundary (curated first, then OpenStreetMap) and the centre.

`buildCampusIndexes(loaded, curatedOverride?)` builds the `LandmarkDatabase` (curated features win over the OpenStreetMap objects they adopted), the `SearchIndex` and the `CampusRouter`. The Studio passes its draft as `curatedOverride`, so search and routing reflect edits live.

## Rendering contract

`buildMapStyle(config, options)` returns a complete MapLibre style (spec v8). It declares these GeoJSON overlay sources, which renderers fill with data from `style/overlays.ts`:

| Source | Filled by |
| --- | --- |
| `k1-boundary`, `k1-mask` | `boundaryToGeoJSON`, `maskToGeoJSON` |
| `k1-buildings`, `k1-paths` | `buildingsToGeoJSON`, `pathsToGeoJSON` |
| `k1-osm-footprints` | `osmFootprintsToGeoJSON` (hit-testing OSM buildings) |
| `k1-landmarks` | `landmarksToGeoJSON` |
| `k1-route`, `k1-route-points` | `routeToGeoJSON` |
| `k1-selection` | `selectionToGeoJSON` |
| `k1-user` | `userToGeoJSON` |
| `k1-network` | `router.graph.toGeoJSON()` (debug) |
| `k1-draw` | Studio only |

Marker images are requested by id (`k1-<icon>-<hex>-<v|u|o>`, built by `markerIconExpression`). Renderers draw them on demand from `ICONS` (the web adapter does this in the `styleimagemissing` handler).

## React Native plan (KampusOne)

The engine runs as-is in React Native (Hermes supports everything it uses). Steps:

1. **Share the package.** Publish `@kampusone/map-engine` to a private registry, or add this repository as a git submodule or workspace. It ships TypeScript source, so Metro compiles it like app code.
2. **Renderer.** Use `@maplibre/maplibre-react-native`. The simplest correct approach is to rebuild the style with data embedded and let MapLibre diff it:

   ```tsx
   const style = useMemo(
     () =>
       buildMapStyle(config, {
         theme,
         threeD,
         focusArea: boundary,
         overlayData: {
           'k1-landmarks': landmarksToGeoJSON(indexes.landmarks.all(), curated),
           'k1-buildings': buildingsToGeoJSON(curated, config.buildings.defaultHeight),
           'k1-paths': pathsToGeoJSON(curated),
           'k1-boundary': boundaryToGeoJSON(boundary),
           'k1-mask': maskToGeoJSON(boundary),
           'k1-route': routeToGeoJSON(route).line,
           'k1-route-points': routeToGeoJSON(route).points,
         },
       }),
     [config, theme, threeD, boundary, indexes, curated, route],
   );
   // <MapView mapStyle={JSON.stringify(style)} … />
   ```

   For data that changes every second (the user's position), use the library's own user-location component or a separate `ShapeSource`, rather than rebuilding the style.
3. **Marker images.** Render `ICONS[key].path` with `react-native-svg` to PNGs at build time, or register them as images keyed by the same `k1-…` ids.
4. **Platform services.** Implement the three interfaces. For example, an untested sketch with `expo-location`:

   ```ts
   import * as Location from 'expo-location';
   import type { LocationProvider } from '@kampusone/map-engine';

   export const expoLocation: LocationProvider = {
     watch(onFix, onError) {
       let sub: Location.LocationSubscription | undefined;
       let cancelled = false;
       Location.requestForegroundPermissionsAsync().then(async ({ status }) => {
         if (status !== 'granted') return onError({ code: 'permission-denied', message: 'Location permission was denied.' });
         const s = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 2 }, (p) =>
           onFix({ coordinate: [p.coords.longitude, p.coords.latitude], accuracy: p.coords.accuracy ?? 50, heading: p.coords.heading, speed: p.coords.speed, timestamp: p.timestamp }),
         );
         if (cancelled) s.remove();
         else sub = s;
       });
       return () => {
         cancelled = true;
         sub?.remove();
       };
     },
     async current() {
       const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
       return { coordinate: [p.coords.longitude, p.coords.latitude], accuracy: p.coords.accuracy ?? 50, timestamp: p.timestamp };
     },
   };
   ```

   `CacheStore` maps directly onto AsyncStorage (`getItem` / `setItem` / `removeItem`). `Fetcher` is `fetch`.
5. **Offline.** Ship the campus snapshot (`*.osm.json`) and dataset inside the app, and point `dataBaseUrl` at a local loader. Routing and search then work without a connection. For an offline base map, use MapLibre offline packs or bundled PMTiles.

## Studio internals

- `StudioDoc = { dataset, style, camera }`. `History<StudioDoc>` stores full snapshots: campus datasets are small, so this is simple and correct.
- Rapid edits to the same field (typing, dragging a colour picker) are merged into one undo step if they happen within 1.5 s of each other.
- Drafts are saved to `localStorage` under `k1:draft:v1:<uni>:<campus>`. The public map reads them only with `?draft=1`, and only in that browser.
- `DrawController` implements drawing, snapping, vertex dragging, midpoint insertion and shape moving directly on MapLibre events. Live drags use `preview()` (no undo step) and commit once on release.
