# KampusOne Maps

An open source mapping platform for Nigerian universities. It is the research, development and testing environment for KampusOne's campus navigation: we build and perfect campus maps here, then plug the same engine into the KampusOne app.

- **Public map:** anyone can open a campus, search for places, and get walking or driving directions. No sign-up.
- **Map Development Studio:** anyone can draw buildings, footpaths, shortcuts and landmarks, restyle the map, and export the result. Edits stay in the editor's own browser until someone exports them and commits them to this repository, so visitors can't damage the public map.
- **Reusable engine:** routing, search, data, styling and navigation logic live in `packages/map-engine`, a plain TypeScript package with no browser or React dependencies.

It starts with the **University of Benin (UNIBEN)**, Ugbowo and Ekehuan campuses, plus the University of Delta (UNIDEL) and Wellspring University.

> **No invented data.** The curated datasets start empty. Campus outlines, buildings, roads and footpaths come from OpenStreetMap until someone verifies them. Each campus has a *search anchor* with a cited source (see `data/universities.json`). Anchors are only used to find the campus in OpenStreetMap and are never shown as verified positions.

---

## Contents

- [Quick start](#quick-start)
- [What you get](#what-you-get)
- [Repository structure](#repository-structure)
- [How the data works](#how-the-data-works)
- [Using the Studio](#using-the-studio)
- [Mapping a campus on the ground](#mapping-a-campus-on-the-ground)
- [Adding a university](#adding-a-university)
- [Routing](#routing)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Integrating with KampusOne](#integrating-with-kampusone)
- [Scripts](#scripts)
- [Licences and attribution](#licences-and-attribution)

## Quick start

Requires **Node.js 20.9 or newer** and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000. `npm run dev` copies `data/` into `apps/web/public/data/` first. The copy is generated, so edit files in `data/`, not in `public/data/`.

```bash
npm test            # engine unit tests (routing, search, parsing, styles…)
npm run typecheck   # TypeScript for the engine and the web app
npm run build       # production build of the web app
```

## What you get

**Map** (`/u/<university>`)

- Full-screen MapLibre map with OpenFreeMap vector tiles (OpenStreetMap data).
- 2D and 3D: extruded buildings, tilt, rotation, compass and zoom controls.
- Campus outline with the surroundings dimmed. Light and dark themes (or follow the system). Fullscreen.
- Satellite view when you configure a licensed imagery provider, and a **Realistic 3D** view with Google Photorealistic 3D Tiles when you add a Google Maps key (see [Configuration](#configuration)).
- Real-time location with accuracy ring and compass heading.
- Search with typo tolerance and campus abbreviations ("fac of eng", "LT", "lib"), plus category chips (faculties, hostels, food, ATMs, gates, shuttle parks…).
- Place details: category, photos, description, extra information, and a clear **Verified / Unverified / OpenStreetMap** status.
- Directions from your location, a place, or any point on the map. Walking and driving, distance and time, turn-by-turn steps, live navigation with off-route rerouting. Walking routes prefer footpaths and mapped shortcuts.
- Shareable links to places (`?place=<id>`), and campus switching (`?campus=ekehuan`).

**Studio** (`/studio/<university>`)

- Tools: select, add landmark, draw building, draw path (footpath / shortcut / road / steps), draw campus boundary.
- Vertex editing: drag corners, drag midpoints to add corners, double-click a corner to remove it, drag whole shapes with a mouse. New points snap to existing paths and OpenStreetMap roads.
- **Adopt** any OpenStreetMap building or place into the KampusOne dataset, then correct its position, shape, name, height and category.
- GPS tools for field work: drop a landmark where you stand, or record a path by walking it.
- Property editor: name, other names, category, icon, colour, description, photos, extra fields, height, floors, path type, vehicle access, one-way, and verification (status, source, verifier, date, notes).
- Style editor: every colour in both themes, building heights and opacity, label sizes, marker size, per-category colour, icon and visibility.
- Layer visibility, including a routing network debug layer. Camera defaults and limits.
- Undo/redo for every change (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z), with live preview.
- Import GeoJSON (merge or replace). Export campus GeoJSON, style config and the university config. Reset to the committed data.
- Keyboard: `V` select, `L` landmark, `B` building, `P` path, `O` boundary, `Enter` finish, `Esc` cancel, `Backspace` remove the last point, `Delete` delete the selection.

## Repository structure

```
kampusone-maps/
├── apps/web/                    Next.js app (TypeScript, React, App Router)
│   └── src/
│       ├── app/                 Routes: /, /u/[universityId], /studio, /studio/[universityId]
│       ├── components/
│       │   ├── directory/       University directory
│       │   ├── map/             Map screen, search, place panel, directions, controls
│       │   ├── studio/          Studio screen, feature editor, style/layers/camera/data panels
│       │   └── ui/              Icons and shared UI
│       ├── map/                 Web adapters: MapLibre controller, marker images,
│       │                        browser location provider, Studio drawing controller
│       └── lib/                 Env, registry/campus hooks, drafts, theme, platform helpers
├── packages/map-engine/         Platform-neutral engine (no DOM / React / MapLibre imports)
│   ├── src/
│   │   ├── config/              University registry: load, validate, resolve
│   │   ├── data/                Categories, OpenStreetMap ingestion, curated datasets,
│   │   │                        landmark database, campus loader
│   │   ├── routing/             Graph builder, A* router, walking/driving profiles
│   │   ├── search/              Fuzzy search with campus abbreviations
│   │   ├── style/               Style config, MapLibre style builder, overlay GeoJSON
│   │   ├── location/            Location provider contract, navigation session
│   │   ├── editor/              Undo/redo history and dataset operations
│   │   └── icons/               Marker icon definitions (SVG paths)
│   └── test/                    Unit tests (Vitest)
├── data/                        Everything that describes the world (ODbL, see DATA_LICENSE.md)
│   ├── universities.json        University registry
│   ├── universities/<uni>/<campus>.geojson   Curated campus datasets
│   ├── styles/                  Style configurations
│   └── photos/                  Landmark photos
├── scripts/                     Data sync, OSM snapshots, validation, Overture extraction
└── docs/                        Architecture and KampusOne integration notes
```

## How the data works

A campus map is built from these layers:

1. **Base map:** OpenFreeMap vector tiles (OpenMapTiles schema, OpenStreetMap data). This gives roads, buildings, water and labels everywhere.
2. **OpenStreetMap campus data:** the paths, buildings and points of interest inside the campus, read from the Overpass API. The engine finds the campus by searching OpenStreetMap for an `amenity=university` area whose name matches `osm.match`, near the campus anchor. This data powers search, routing and landmarks, and is labelled **OpenStreetMap** in the interface. It is cached in the browser for 7 days. You can also commit a snapshot (see `npm run snapshot:osm`).
3. **The KampusOne dataset** (`data/universities/<uni>/<campus>.geojson`): curated landmarks, buildings, paths and an optional boundary. Each feature is **verified** or **unverified**, and records its source. Curated features replace the OpenStreetMap objects they were adopted from.

The KampusOne dataset is plain GeoJSON. Each feature's `properties` follow `CampusFeatureProperties` in `packages/map-engine/src/types.ts`:

```json
{
  "type": "Feature",
  "geometry": { "type": "Point", "coordinates": [5.6, 6.4] },
  "properties": {
    "id": "lm_k3f9x2qa",
    "kind": "landmark",
    "name": "…",
    "category": "library",
    "aliases": ["…"],
    "description": "…",
    "photos": ["photos/uniben/….jpg"],
    "info": { "Opening hours": "…" },
    "verification": {
      "status": "verified",
      "source": "Site survey with GPS",
      "verifiedBy": "github-handle",
      "verifiedAt": "2026-12-14"
    }
  }
}
```

(The coordinates above only show the format.) The `kind` field is `landmark`, `building` (with `height`, `levels` or `minHeight`), `path` (with `pathKind`: `footway`, `shortcut`, `road` or `steps`, plus `vehicles` and `oneway`) or `boundary`.

## Using the Studio

1. Open `/studio`, then choose a campus.
2. Edit. Your work is saved automatically as a **draft in this browser only**.
3. Use **Preview** to open the public map with your draft. Only you see it.
4. When you're happy, click **Export** to download `<campus>.geojson`. Replace the file in `data/universities/<uni>/`, run `npm run validate:data`, and open a pull request.
5. Style changes: export the style config, save it as `data/styles/<uni>.json`, and set `"style": "styles/<uni>.json"` on the university in `universities.json`. **Export university config** writes that entry for you, including the default camera view.

## Mapping a campus on the ground

Only add what you have checked. A good UNIBEN workflow:

1. Open the Studio on your phone on campus and turn on the **Routing network** layer to see which paths exist.
2. Stand at a landmark and use **Add landmark at my location** (GPS icon). Name it, set the category, and add a photo. Keep it **unverified** until a second person confirms it, then mark it verified with the source (for example "Site survey with GPS, ±5 m").
3. Walk the shortcuts students actually use with **Record GPS path**, choosing *Shortcut*. Routing uses them immediately.
4. Adopt OpenStreetMap buildings that are already mapped, and fix their names, categories and heights.
5. Export and commit regularly.

Please don't copy from Google Maps or other sources whose licence forbids it, and don't trace from imagery unless its licence allows tracing. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Adding a university

Add an entry to `data/universities.json`:

```json
{
  "id": "uniport",
  "name": "University of Port Harcourt",
  "shortName": "UNIPORT",
  "city": "Port Harcourt",
  "state": "Rivers",
  "ownership": "federal",
  "defaultCampus": "main",
  "campuses": [
    {
      "id": "main",
      "name": "Main Campus",
      "anchor": { "lat": 0, "lng": 0, "precision": "approximate", "source": "Cite where this coordinate came from" },
      "osm": { "match": "University of Port Harcourt|UNIPORT", "searchRadiusM": 2500 },
      "dataset": "universities/uniport/main.geojson"
    }
  ]
}
```

Replace the zeros with a coordinate from a citable source. Then create the empty dataset file and run `npm run validate:data`. If `osm.match` finds nothing, set `osm.boundaryRef` (for example `"way/123456"`) or draw the boundary in the Studio.

**No rebuild needed:** the registry and datasets are fetched at runtime. Point `NEXT_PUBLIC_DATA_BASE_URL` at any static host (for example the raw GitHub URL of `data/`). New universities and dataset updates then appear without redeploying the site.

## Routing

- The router builds a graph from OpenStreetMap `highway=*` ways plus KampusOne paths, then runs A*.
- **Walking** may use footpaths, paths, steps and most roads. Footpaths cost 0.9× their length, KampusOne footpaths 0.85×, KampusOne **shortcuts 0.8×**, and busy roads 1.15×, so routes prefer real campus paths. Durations assume about 4.8 km/h, and steps are slower.
- **Driving** uses roads only, respects one-way streets and `maxspeed`, and treats `access=private` campus roads as usable, since students and staff are allowed on them.
- The start and end snap to the nearest mapped path, preferring the main connected network. The walk to the network is shown as a dashed line.
- Shortcut ends drawn within 12 m of another path are joined to it automatically.
- If the network has a gap, the app says so and shows a straight-line estimate instead of inventing a route.

## Configuration

Copy `.env.example` to `apps/web/.env.local`. All variables are optional.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_DATA_BASE_URL` | `/data` | Where `universities.json` and datasets are fetched from |
| `NEXT_PUBLIC_VECTOR_TILES_URL` | `https://tiles.openfreemap.org/planet` | TileJSON URL of an OpenMapTiles-schema source |
| `NEXT_PUBLIC_GLYPHS_URL` | OpenFreeMap fonts | Font glyphs URL template |
| `NEXT_PUBLIC_OVERPASS_ENDPOINTS` | public Overpass servers | Comma-separated Overpass API endpoints |
| `NEXT_PUBLIC_SATELLITE_TILES` | *(unset: satellite off)* | Comma-separated XYZ raster tile URL templates |
| `NEXT_PUBLIC_SATELLITE_ATTRIBUTION` | `Satellite imagery` | Attribution required by your imagery provider |
| `NEXT_PUBLIC_SATELLITE_MAXZOOM` | `19` | Maximum zoom of the imagery |
| `NEXT_PUBLIC_REPO_URL` | *(unset)* | Link to this repository in the footer |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | *(unset: Realistic 3D off)* | Google Maps Platform key with the **Map Tiles API** enabled, for the Realistic 3D view |
| `NEXT_PUBLIC_CESIUM_ION_TOKEN` | *(unset)* | Alternative to the Google key: loads Google Photorealistic 3D Tiles through Cesium ion |

**Realistic 3D** (the cube button on the map) renders Google Photorealistic 3D Tiles with CesiumJS, the same technique as [gods-eye-view](https://github.com/bilawalsidhu/gods-eye-view), with KampusOne landmarks, the campus outline, routes and your location drawn on top. To turn it on:

1. In Google Cloud Console, create a project with billing, and enable the **Map Tiles API**.
2. Create an API key. Restrict it to the Map Tiles API and to your site's domains (for example `kampusone-maps.vercel.app/*`).
3. Set `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` in Vercel and redeploy.

Google's detailed 3D buildings only cover some cities; elsewhere you get 3D terrain with aerial imagery. Google's terms allow the tiles for visualisation only: they must not be cached or used to extract data, and Google's logo and attribution must stay visible (Cesium shows them). Nothing from Google is ever written into the KampusOne dataset.

**Satellite imagery** must come from a provider whose terms allow your use, for example a MapTiler, Mapbox or Esri plan, or your own drone imagery served as tiles. Set the tile URL with your key and the attribution they require. No imagery provider is bundled by default.

## Deployment

**Vercel:** import the repository, set **Root Directory** to `apps/web`, and keep the defaults. The `prebuild` step copies `data/` in. Add environment variables in the project settings.

**Any Node host:**

```bash
npm ci
npm run build
npm run start   # serves on port 3000
```

**Data hosting:** to update data without redeploying, host `data/` on any static host or CDN with CORS enabled, and set `NEXT_PUBLIC_DATA_BASE_URL` to it.

Be kind to shared infrastructure. For production traffic, commit OSM snapshots (`npm run snapshot:osm`) so visitors don't each query Overpass, or run your own Overpass instance and set `NEXT_PUBLIC_OVERPASS_ENDPOINTS`. Consider self-hosting tiles too.

## Integrating with KampusOne

The engine is built to be lifted into KampusOne unchanged. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module map and the React Native plan. In short:

- `@kampusone/map-engine` has no DOM, React or MapLibre imports. The same registry, datasets, landmark database, search, router, navigation session and style builder run in React Native.
- Renderers are adapters. `apps/web/src/map/` is the web adapter. A React Native adapter would use `@maplibre/maplibre-react-native` with the same style JSON and overlay GeoJSON.
- Platform services are interfaces: `LocationProvider` (browser geolocation here, `expo-location` on mobile), `CacheStore` (Cache API here, AsyncStorage/MMKV on mobile) and `Fetcher`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Web app |
| `npm test` | Engine unit tests |
| `npm run typecheck` | TypeScript in all workspaces |
| `npm run validate:data` | Validates the registry and every campus dataset (run before a PR) |
| `npm run snapshot:osm -- [uni[/campus]]` | Downloads OpenStreetMap data and commits it as a snapshot (`--print-query` to only print queries) |
| `npm run sync-data` | Copies `data/` into the web app (runs automatically) |
| `scripts/overture-buildings.sh` | Extracts Overture Maps building footprints for a bounding box with DuckDB, ready to import in the Studio |

## Licences and attribution

- **Code:** MIT ([LICENSE](LICENSE)).
- **Data in `data/`:** Open Database License (ODbL) 1.0, because it is combined with OpenStreetMap data ([DATA_LICENSE.md](DATA_LICENSE.md)).
- **Map data:** © OpenStreetMap contributors. **Tiles:** OpenFreeMap, © OpenMapTiles. **Rendering:** MapLibre GL JS (BSD-3-Clause). Attribution is shown on every map.
- **Overture Maps** data, if imported, keeps its own licence and attribution (buildings: ODbL).
