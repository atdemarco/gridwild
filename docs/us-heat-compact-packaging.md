# Compact served package and sparse metadata packing — December 10, 2026

The five-area compact package is built and tested locally. Its served-file list is **112,805,037 bytes in 104 files**, down from **369,607,771 bytes in 184 files**. That removes **256.8 MB, or 69.5%**, while preserving all 209,467 observations, 100,470 occupied fine cells, and the existing nine map archives.

Build: `gridwild_us_inat_compact_20261210_v002`.

This candidate has not been uploaded or switched live. The previous preview and production releases remain intact.

## Duplicate payload removal

The served manifest no longer references the bulk heat CSV, legacy detail superchunks, global superchunk index, legacy square summary, or source policy CSV. The shared release-file collector follows only the manifest's actual references. It rejects a compact release that attempts to add legacy payloads back, and the preview staging script now defaults to the compact candidate and requires its explicit `legacy_payloads: false` contract.

The compact package retains fine/coarse PMTiles, regional metadata manifests and dictionaries, compressed cell records, and an empty observer bootstrap dictionary. Regional observer names load when needed. Source policy versions and provenance remain in the manifest; the full source policy and analytical inputs remain in the local source bank.

The client understands the compact contract: heat CSV and legacy detail URLs are disabled, including forced CSV fallback. Uncovered cells return empty details. A failed metadata catalog can retry instead of requesting a removed payload. Existing releases retain their original fallback behavior.

Validation: 23 mobile-browser checks pass at 390 × 844 across all five areas. These include coarse/fine heat, source counts, cell details, filters, attribution, warm-cache reuse, uncovered cells, forced-CSV rejection, and a simulated metadata failure followed by recovery. Candidate heat data was served from local files at the normal CDN-shaped URLs; the nationwide basemap was read from the CDN. This does not constitute a CDN staging check of the new release. Map/metadata JavaScript exceptions and interception errors were absent; the expected blocked iNaturalist profile request and injected HTTP 503 produced warnings.

The focused package, map and offline-map suite passes 29 checks; offline-startup checks pass another 13. No new lint errors were introduced; the five existing `initgrid.js` warnings remain.

## Sparse packing prototype

The recommended approach is to merge nearby sparse metadata pieces using **actual encoded size**, keeping every original fine-cell record:

- Start from the existing 256 × 256 cell pieces and group them in aligned spatial blocks.
- Try a 1,024 × 1,024 block. Merge only if it fits **192 KiB gzip and 2 MiB decoded JSON**. Otherwise split into 512-cell blocks, then retain the original 256-cell pieces where needed.
- Keep merges within one region/dictionary namespace. Validate source cell coordinates and reject duplicate cells.
- Hash all canonical cell arrays before and after encoding to verify that organism, date, unknown-date, location and observer metadata did not change.

| Sample package                          | Original files | Packed files |   Original gzip |     Packed gzip |
| --------------------------------------- | -------------: | -----------: | --------------: | --------------: |
| San Francisco preview                   |             16 |           10 |       933,403 B |       934,054 B |
| Anchorage preview                       |             14 |            1 |        76,396 B |        73,111 B |
| Honolulu preview                        |             16 |            1 |        48,999 B |        45,518 B |
| DC/Maryland preview                     |             32 |           11 |     1,189,761 B |     1,186,710 B |
| Complete sparse Alaska region           |            263 |           87 |        58,175 B |        29,984 B |
| Complete mixed-density Carolinas region |            779 |          202 |       298,492 B |       199,516 B |
| **Total**                               |      **1,120** |      **312** | **2,605,226 B** | **2,468,893 B** |

The prototype removes **72% of these metadata files** while preserving **111,650 cells**. Overall gzip bytes fall about 5%; most of the benefit is fewer uploads, requests and file headers. Dense San Francisco data grows slightly in compressed bytes after packing, so byte savings should not be assumed everywhere.

Three original dense leaves already exceed the 192 KiB target. They are retained without further merging; no merged pack exceeds either size limit. A later dense-leaf splitter could impose a uniform hard limit if needed.

The standalone packing experiment remains explicitly marked `prototype_only`, and the release-file collector rejects such catalogs. Browser support is now implemented and validated in a separate local bundled candidate, described in [metadata bundle validation](us-heat-metadata-bundles.md). The assembler's explicit `--bundle-metadata` option produces the stable served schema after validating record conservation; the earlier v002 candidate remains unchanged.

Completed for the local bundled candidate:

1. Resolve a requested fine cell to its variable-span pack using the regional index.
2. Deduplicate pending downloads and cache by pack file, since several original addresses can share one pack.
3. Deduplicate packs in filtered rendering so shared data is counted once.
4. Add cross-boundary and mobile tests for packed lookups, filters and retries.

Still needed for incremental publishing: stable dictionary IDs plus content hashes so unchanged packs can keep their URLs. Daily updates should publish changed packs rather than copy the entire release. No production switch has been made.

The earlier nationwide estimate of roughly 278,000 metadata packs was based on a simple cell-count threshold. The byte-budgeted nationwide count remains unmeasured. The prototype supports the approach without treating that earlier forecast as a guarantee.

## Reproduction

```powershell
node scripts/assemble-compact-grid-release.js
node --test scripts/test-compact-grid-release.js scripts/test-us-heat-pilot.js scripts/test-map-release.js scripts/test-offline-map.js
node scripts/test-us-heat-pilot-browser.js --release-root .netlify/usa-biodiversity/pilot/gridwild_us_inat_compact_20261210_v002 --local

# Optional local packing experiment; it does not stage or publish:
node scripts/pack-sparse-metadata.js --asset-dir .netlify/usa-biodiversity/sizing-20261210/samples/-90_40/assets --out-dir .netlify/usa-biodiversity/sparse-packing-prototype/carolinas
```

The compact package/report and browser receipts are under `.netlify/usa-biodiversity/pilot/gridwild_us_inat_compact_20261210_v002/`. Packing outputs are under `.netlify/usa-biodiversity/sparse-packing-prototype/`. The [compact result receipt](data/us-heat-compact-20261210.json) records the measurements and validation status. The [national hosting estimate](us-heat-hosting-costs.md) remains a projection pending a full national tile build.
