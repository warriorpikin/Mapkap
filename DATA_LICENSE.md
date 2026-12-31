# Data licence

The contents of the `data/` directory (the university registry, campus datasets, OpenStreetMap snapshots, styles and photos contributed for the map) are made available under the **Open Database License (ODbL) v1.0**:
https://opendatacommons.org/licenses/odbl/1-0/

Individual contents of the database are licensed under the **Database Contents License (DbCL) v1.0**:
https://opendatacommons.org/licenses/dbcl/1-0/

Photographs are © their contributors and are shared under the terms stated in the pull request that added them. If no terms are stated, contributors agree to license them under CC BY-SA 4.0.

## Why ODbL

Campus datasets are combined with, and partly adopted from, OpenStreetMap, which is licensed under the ODbL. Derived databases must be shared under the same licence.

## Required attribution

Anyone using this data (including the KampusOne apps) must show:

> Map data © OpenStreetMap contributors, KampusOne Maps contributors

Base map tiles: OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors.

Some UNIBEN landmarks come from the **Overture Maps Foundation places theme** (release 2026-09-23.1). Each one names its provider and licence in `verification.source`. Places from Meta and Microsoft are licensed under CDLA-Permissive-2.0 (https://cdla.dev/permissive-2-0/), and places from AllThePlaces under CC0-1.0. Credit: "© Overture Maps Foundation". Overture buildings, if imported, are ODbL.

Place *names* marked "from the KampusOne app directory" were contributed by the KampusOne team. No position in this dataset is copied from Google Maps.

This file is a summary, not legal advice. The full licence texts linked above govern.

## Nigeria campus atlas, December 2026

The underlying OSM extract and adapted OSM database remain available under the ODbL. See [campus-sources.txt](data/campus-sources.txt) for attribution, data providers, modifications and the full CDLA-Permissive-2.0 text. Individual source records retain applicable upstream licences. Wikidata search points are CC0, GeoNames town points are CC BY 4.0, and Overture Places from Meta are CDLA-Permissive-2.0.

The [packed atlas](data/campus-atlas.json) is also shipped by the KampusOne mobile application. The build generates individual OSM snapshots under `apps/web/public/data/atlas`, omitting Overture IDs and town previews. [The integration notes](docs/campus-atlas.md) explain publication.
