# Campus atlas and publication

Mapkap's registry covers 328 schools and 352 campus or town views. [Data licences](../DATA_LICENSE.md) apply. The app and Mapkap must share the same packed atlas. Copy the release version from KampusOne's `mobile/public/maps/campus-atlas.json` and `campus-sources.txt` to `data/` when refreshing the atlas. Keep existing manual campus IDs and datasets. A campus with a mapped OSM snapshot has an `osmSnapshot` path of `atlas/<branch UUID>.json`.

Run `npm run sync-data` to generate individual campus snapshots during the web build. When using `NEXT_PUBLIC_DATA_BASE_URL`, publish the generated contents of `apps/web/public/data/` to that location. The build creates 279 snapshots for this release. Town anchors are area previews only. Preserve the public source and credits files. Confirm `npm run validate:data`, `npm run typecheck` and `npm test` pass.

Point `CAMPUS_ONE_API_URL` at the deployed KampusOne origin after applying the campus search-anchor and incremental-save migrations and updating the API. The editor link must include the school and allow deployment. Saving with a deploy-enabled link sends the edited features only, after the shared save succeeds. The API checks them, verifies a revision-bound stamp, and merges them without deleting other places. Deletions, outlines, conflicts and error responses require the existing Deploy live review. A team-only editor can save without publishing. Never infer a place's location from a private map screenshot.

A foreground student map checks the signed-in institution for revisions every 20 seconds. Other institutions retain the bundled atlas. Verify the complete staging flow before switching on publication for a school.
