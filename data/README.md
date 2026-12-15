# data/

Everything here is fetched by the app **at runtime**, so updating it needs no code change. Licensed under ODbL 1.0 (see `../DATA_LICENSE.md`).

| Path | What |
| --- | --- |
| `universities.json` | The registry: universities, campuses, search anchors, OpenStreetMap matching, default camera, dataset paths. Validated by `npm run validate:data`. |
| `universities/<uni>/<campus>.geojson` | Curated KampusOne dataset for a campus. Exported from the Studio. |
| `universities/uniben/ugbowo-to-map.md` | Field checklist: KampusOne directory places still to capture with GPS on campus. |
| `universities/<uni>/<campus>.osm.json` | Optional OpenStreetMap snapshot made by `npm run snapshot:osm`. |
| `styles/default.json` | The default style config, for reference. A university can use its own via `"style": "styles/<uni>.json"`. |
| `photos/` | Landmark photos referenced from datasets (`photos/<uni>/<file>.jpg`). |

## Campus anchors

`anchor` is only a starting point for finding the campus in OpenStreetMap. It must cite its source, and `precision` says how good it is:

- `town`: the town's coordinate (for example UNIDEL, Agbor).
- `approximate`: near the campus, such as a published coordinate or an adjacent landmark.
- `verified`: confirmed on site.

The current anchors:

| Campus | Anchor source |
| --- | --- |
| UNIBEN Ugbowo | Wikipedia coordinate of the University of Benin Teaching Hospital, next to the campus |
| UNIBEN Ekehuan | Wikipedia infobox coordinate for the University of Benin |
| UNIDEL Agbor | Wikipedia coordinate of Agbor town |
| Wellspring University | Wikipedia coordinate for Wellspring University |

Once a campus outline is confirmed, set `camera.center` (Studio → Camera → *Use as default view*), or draw the boundary in the Studio.
