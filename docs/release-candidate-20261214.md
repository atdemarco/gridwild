# December 14 nationwide release candidate

Production deployment is deliberately paused. Neither the biodiversity pointer
(`builds/current.json`) nor the basemap pointer was changed.

## Included changes

- Nationwide photo-associated iNaturalist metadata from GBIF and the AWS snapshot:
  56,317,789 unique observations across 2,103 regions, with public coordinate
  uncertainty strictly below 30 metres. No photos are downloaded.
- Sparse metadata bundles and regional dictionaries; fine tiles are reused.
- Coarse heat archives carry each grid scale at its designated transport zoom.
  The complete served package is 22.67 GB; the replacement coarse archives are
  11.23 GB. All observation counts are preserved.
- Patch completion labels refresh automatically, including delayed responses.
- Discrete Dominant Life and twelve-month Season Pulse legends match the map.
- Cold-start connection checks wait for later account scripts to load, preventing
  a spurious interrupted state and a 30-second retry delay.
- Existing unsaved observation editor recovery is included in this release.

The new client pins
`https://assets.gridwild.com/previews/gridwild_us_inat_usa_20261213_transport_v002/manifest.sizes-v1.json`.
Older cached clients keep their existing release and shared pointer. The patch
boundary geometry experiment remains reverted.

## Validation

- Full application tests, including function authorization and economy audits.
- All 291 JavaScript unit/regression checks and eight native compiler checks.
- ESLint: zero errors; 40 existing warnings remain.
- Repository formatting check and offline asset fingerprint check.
- Real mobile browser checks: patch completion and stale responses, both legends,
  unsaved editor recovery, offline startup/sleep/reconnection, and saved maps.
- Previously completed CDN/data validation: 95 checks across eleven US locations;
  102 browser A/B checks show identical rendering with the smaller archives.

The packaged preview contains only public application files, not local data banks,
credentials, browser profiles, development dependencies, or research artifacts.
Its deployed default configuration will be tested separately before approval.

## Limits and release gate

The AWS baseline is November 27 and the GBIF refresh cutoff is November 30, 2026.
This is a historical baseline, not a daily feed. Unknown observation dates/times
remain unknown. Browser gameplay/account tests use fixture accounts and do not
submit identifications or observations to iNaturalist.

Netlify's production branch is `main` in `atdemarco/gridwild`. Work stays on
`codex/editor-work-recovery`. The next production deployment requires a separate
user go-ahead after reviewing the preview and its checks.
