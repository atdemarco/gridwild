# Browser metadata bundles — December 10, 2026

Browser support is implemented and tested locally in `gridwild_us_inat_bundled_20261210_v003`. The equivalent `gridwild_us_inat_bundled_20261210_v004` candidate is now staged at an isolated CDN preview and passed all 29 mobile browser checks against CDN data. No app deployment was made and neither live pointer changed.

| Five-area package   | Fixed pieces (v002) | Spatial bundles (v003) |
| ------------------- | ------------------: | ---------------------: |
| Metadata payloads   |                  78 |                     23 |
| All served files    |                 104 |                     49 |
| All served bytes    |         112,805,037 |            112,776,960 |
| Observations        |             209,467 |                209,467 |
| Occupied fine cells |             100,470 |                100,470 |

The nine PMTiles archives and original cell records are unchanged. The primary benefit is fewer small files and requests; total package bytes decline only slightly. These measurements cover Georgetown, Severna Park, San Francisco, Anchorage and Honolulu, not a full nationwide browser package.

## Client behavior

The regional index maps each original 256-cell address to its containing 256-, 512- or 1,024-cell bundle. Coordinates in catalog `sx`/`sy` remain expressed in base-grid units; `span` is expressed in fine cells. Negative coordinates and exact boundaries are covered by tests. Fixed-size legacy metadata remains supported.

Concurrent cell lookups share one pending request per bundle file. Every covered base address points to the same decoded object in both metadata caches. Filtered heat selects each bundle once, avoiding duplicate counts while making all its cells available to existing cell lookups. Taxonomy and observer dictionaries remain scoped to their region.

Failed requests can retry. Clearing metadata during an in-flight download prevents that older response from repopulating the new cache. Asset-manifest failures also release rejected pending requests; a missing manifest can recover without silently retaining the wrong grid size. Explicitly pinned asset catalogs have a 12-second startup allowance; automatic fallback discovery retains its shorter timeout.

The assembler emits stable `gridwild.metadata-shards.v2` catalogs only with `--bundle-metadata`. Its packing pass checks cell-array hashes and size limits. Standalone experimental catalogs remain marked `prototype_only` and are rejected by the served-file collector. Existing oversized dense leaves are preserved, as documented in the [packing measurements](us-heat-compact-packaging.md).

## Validation

- **29 mobile Chrome checks passed at 390 × 844**, across all five locations. These cover fine/coarse heat, cell details, filters and attribution, plus shared bundle downloads, warm reuse, original-piece and adjacent-bundle boundaries, source-count agreement, failed download retries, resets during a download, and recovery without a cached asset manifest.
- **36 focused automated checks passed** for packaging, metadata bundles, map release behavior and saved maps.
- **13 offline startup and recovery checks passed.**
- No JavaScript exceptions or fixture interception errors occurred. Warnings were limited to the intentionally blocked iNaturalist profile request and the injected metadata-catalog HTTP 503. Lint has no errors; five existing `initgrid.js` warnings remain.

The initial v003 run served candidate app code and heat/metadata through a local fixture using production-shaped URLs. The national basemap was read from the CDN. The subsequent v004 run used the same candidate app fixture with real CDN heat/metadata. Account services remained fixtures, so no observations, quests or account state were changed. Browser service workers were bypassed for these delivery checks; offline startup was tested separately.

The [result receipt](data/us-heat-bundles-20261210.json) records the checks. Full local reports and screenshots are in `.netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v003/`. The analytical source banks and earlier v001/v002 releases remain intact.

## CDN preview verification

Preview manifest: [v004 metadata bundle release](https://assets.gridwild.com/previews/gridwild_us_inat_bundled_20261210_v004/manifest.json). This is a data manifest, not a deployed preview of the new app code.

- All **49 served files** were uploaded under the immutable v004 preview prefix, totaling **112,776,960 bytes**.
- All **40 metadata/catalog/dictionary files** returned HTTP 200, matched their local SHA-256 hashes, and parsed successfully. Compressed cell files arrived as gzip files without a second HTTP decompression layer.
- All **nine PMTiles archives** returned correct HTTP 206 ranges, archive headers, lengths and ETags. Range preflight, origin access, immutable caching and browser access to ETags passed. Content-Range was verified in server responses; its current lack of browser exposure is recorded in the report and is not required by the client's range guard.
- The **29 mobile checks passed again with CDN data** at 390 × 844 across all five areas. Failure and reset probes intentionally intercepted selected requests; successful metadata and tile responses came from the CDN. There were no JavaScript exceptions or interception errors. The blocked iNaturalist profile and injected HTTP 503 warnings were expected.
- Both live pointer bodies and ETags matched the pre-upload snapshots. The 15 focused packaging/metadata checks also passed after the preview script changes; lint and formatting checks passed for those scripts.

The first v003 upload exposed an earlier cached HTTP 404 at its fine-tile catalog URL, despite correct R2 bytes. A cache-bypassing request confirmed the diagnosis. v004 uses a fresh prefix, and the staging script now uploads the entry manifest last. No cache purge or bucket-wide configuration change was made. v003 remains intact for diagnosis and is not the verified CDN candidate.

The [CDN result receipt](data/us-heat-bundles-cdn-20261210.json) records this follow-up. Full staging, CDN verification, browser reports and screenshots are in `.netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v004/`; browser outputs use `browser-cdn/`, preserving earlier local receipts. The staging script still defaults to v002, so always pass the explicit v004 build and root below.

## Reproduction

```powershell
node scripts/assemble-compact-grid-release.js --bundle-metadata --source .netlify/usa-biodiversity/pilot/gridwild_us_inat_compact_20261210_v002/release --output .netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v003 --build-id gridwild_us_inat_bundled_20261210_v003
node --test scripts/test-metadata-bundles.js scripts/test-compact-grid-release.js scripts/test-us-heat-pilot.js scripts/test-map-release.js scripts/test-offline-map.js
npm run test:offline
node scripts/test-us-heat-pilot-browser.js --release-root .netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v003 --local

# Existing uploaded v004 candidate: read-only verification and browser checks
node scripts/verify-us-heat-preview.js --release-root .netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v004
node scripts/test-us-heat-pilot-browser.js --release-root .netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v004

# Staging is explicit and immutable; this never promotes a live pointer
node scripts/stage-us-heat-pilot.js --build-id gridwild_us_inat_bundled_20261210_v004 --release-root .netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v004
```

The assembly command requires a fresh output directory; do not overwrite an existing candidate. Full nationwide byte-budgeted packaging and stable dictionary IDs/content hashes for incremental updates remain separate work.
