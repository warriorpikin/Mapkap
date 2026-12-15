#!/usr/bin/env bash
# Extract Overture Maps building footprints for a bounding box with DuckDB.
#
# Usage:
#   OVERTURE_RELEASE=<release> scripts/overture-buildings.sh <west> <south> <east> <north> <output.geojson>
#
# Find the current release name at https://docs.overturemaps.org/release/latest/
# Requires the DuckDB CLI (https://duckdb.org). Downloads only the rows inside the bbox.
#
# Then open the Studio → Data → Import GeoJSON and choose the file. Every
# building comes in as "unverified" with source "Overture Maps Foundation" so it
# can be checked before it is marked verified.
#
# Overture buildings are distributed under ODbL 1.0 — keep the attribution
# (see DATA_LICENSE.md).
set -euo pipefail

if [ "$#" -ne 5 ]; then
  echo "Usage: OVERTURE_RELEASE=<release> $0 <west> <south> <east> <north> <output.geojson>" >&2
  exit 1
fi
: "${OVERTURE_RELEASE:?Set OVERTURE_RELEASE (see https://docs.overturemaps.org/release/latest/)}"
command -v duckdb >/dev/null || { echo "duckdb CLI not found. Install it from https://duckdb.org" >&2; exit 1; }

W="$1"; S="$2"; E="$3"; N="$4"; OUT="$5"

duckdb -c "
INSTALL spatial; LOAD spatial;
INSTALL httpfs; LOAD httpfs;
SET s3_region='us-west-2';
COPY (
  SELECT
    'building' AS kind,
    names.primary AS name,
    height,
    num_floors AS levels,
    'Overture Maps Foundation, buildings theme ${OVERTURE_RELEASE} (ODbL)' AS source,
    geometry
  FROM read_parquet('s3://overturemaps-us-west-2/release/${OVERTURE_RELEASE}/theme=buildings/type=building/*', hive_partitioning=1)
  WHERE bbox.xmin >= ${W} AND bbox.xmax <= ${E}
    AND bbox.ymin >= ${S} AND bbox.ymax <= ${N}
) TO '${OUT}' WITH (FORMAT GDAL, DRIVER 'GeoJSON');
"
echo "Wrote ${OUT}"
