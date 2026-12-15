# Contributing to KampusOne Maps

Thank you for helping map Nigerian campuses. You can contribute **data**, which is the most valuable kind, or **code**.

## Data contributions

### Ground rules

1. **Never invent locations.** Add only what you have checked on site, recorded with GPS, or taken from a source whose licence allows reuse. If you're unsure, leave it out or keep it `unverified`.
2. **Always say where it came from.** Every feature has `verification.source`. A `verified` feature must have one, and `npm run validate:data` fails without it.
3. **Respect licences.** The dataset is ODbL and is combined with OpenStreetMap data, so:
   - ✅ Your own GPS tracks, photos and on-site observations.
   - ✅ OpenStreetMap data (keep the `osmRef` link created when you adopt a feature).
   - ✅ Overture Maps data, keeping its attribution.
   - ✅ University documents, only when the university has given permission to reuse them.
   - ❌ Google Maps, Apple Maps, Bing or any other proprietary map: don't copy names, positions or shapes.
   - ❌ Don't trace from satellite imagery unless its licence explicitly allows tracing for open data.
4. **Verified means a person confirmed it.** Use `unverified` for anything imported or not yet checked. Mark a feature `verified` only when someone has confirmed it on the ground or from an authoritative, licensed source, and fill in `verifiedBy` and `verifiedAt`.
5. **Photos:** use only photos you took or have permission to share. Commit them to `data/photos/<uni>/` and reference them by path. Avoid photographing people.

### Workflow

1. Open the Studio (`/studio/<university>`), make your changes, and export the campus GeoJSON.
2. Replace `data/universities/<uni>/<campus>.geojson` with the export.
3. Run `npm run validate:data`.
4. Open a pull request that describes what you mapped and how you checked it.

Small, focused pull requests (one faculty, one hostel area, one set of shortcuts) are much easier to review than whole-campus dumps.

### Improving OpenStreetMap too

If you fix something that came from OpenStreetMap, consider fixing it on [openstreetmap.org](https://www.openstreetmap.org) as well. Everyone benefits, and future snapshots pick it up.

## Code contributions

- TypeScript everywhere. The engine (`packages/map-engine`) must stay free of DOM, React and MapLibre imports, so it keeps working in React Native.
- Before opening a pull request:

  ```bash
  npm run typecheck
  npm test
  npm run build
  ```

- Add or update tests in `packages/map-engine/test/` for engine changes. Use synthetic coordinates in tests (see the existing fixture), not real campus positions.
- Keep the interface minimal and map-first. Don't add decorative UI.
- Scope: this project is about university mapping, geographic data, navigation and map development. Features outside that belong in KampusOne itself.

## Adding a university

See [Adding a university](README.md#adding-a-university) in the README. Every campus anchor must cite its source in `anchor.source`.
