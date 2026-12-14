# Nationwide coarse transport replacement — December 13, 2026

The optimized format is implemented in the client and coarse builder. **102 real-browser checks across 46 A/B cases pass**, including mobile/desktop views, five geographic areas, fractional zoom changes, all six grid scales, both analytical lenses, detailed heat and nested metadata reused from a separate asset base. The old and new formats produce identical heat bitmaps with a consistent software-canvas readback backend. GPU readback can differ by a few color-channel units, so the test fixes that backend instead of treating browser rounding as a data change. All source cells/properties are separately checked through compiled archive decoding.

The client uses the versioned `gridwild.coarse-transport.by-bin.v1` contract. It keeps the existing scale-selection rules, then requests the transport level declared for that selected scale. Legacy catalogs retain their original zoom selection. Unknown/missing transport settings fail explicitly while loading the source. The prototype mapping is in [coarse-transport-layout.js](../scripts/coarse-transport-layout.js).

## Completed and validated — December 14

The nationwide build finished at **7:35 a.m. Eastern on December 14**, with all 2,103 regions, 56,317,789 observations and 58,130,719 coarse cells verified. Its 7,011 coarse archives occupy **11,232,653,061 bytes**. Including the reused fine tiles/metadata and served catalogs, the candidate's logical delivery footprint is **22,672,921,202 bytes (22.67 GB)**. The replacement publication adds 11.25 GB; the original baseline remains intact.

The [final national CDN/browser report](data/us-heat-optimized-national-validation-20261214.json) passes **95 checks across 11 locations** at mobile dimensions, using real CDN data and a fixture account. It verifies all public catalog bytes/CORS, receipt totals, transport-level selection, zooms 11/14/19, organism/date/observer details against source Parquet, filters, both analytical lenses, cache reuse, retry and stale-response recovery. Both live pointers remain unchanged. The browser and fixture server closed successfully.

The final audit found zero advisory `pmtiles_bytes` fields left over from pre-compilation catalog generation. Verified upload receipts contain the correct sizes. The finalizer published two **new immutable JSON objects**, leaving every tile and existing object intact. All 7,011 served size fields now agree with the receipts, and the packaging path rejects missing/zero sizes for future publications.

**Validated entry URL:** [manifest.sizes-v1.json](https://assets.gridwild.com/previews/gridwild_us_inat_usa_20261213_transport_v002/manifest.sizes-v1.json). Use this revision for release review; the unversioned original catalog retains its historical fields.

In the comparable national test, San Francisco's zoom-11 response payload fell from about **95.6 MB to 6.4 MB**, and the phase settled in about **3.4 seconds**, versus 43.4 seconds in the earlier run. Georgetown's initial/wide-view phase fell from roughly 80 MB to 7 MB. These are synthetic test measurements on different runs; timing depends on network/cache/host conditions and is not a cellular guarantee.

**Next: compatible app release review and deployment.** The local client supports the format, but the deployed app and legacy pointer have not changed. Pin the compatible app to the validated manifest, preserve the old pointer for cached/offline clients, and keep the original assets available for rollback. No further nationwide compilation is needed. The original build completion receipt remains historical; `validation/acceptance.json` and the final browser report record current acceptance.

## Complete-region evidence

| Complete region         | Observations | Coarse cells across scales | Old coarse archives | New coarse archives | Local export/build/verification |
| ----------------------- | -----------: | -------------------------: | ------------------: | ------------------: | ------------------------------: |
| DC/Maryland `-86_47`    |    1,055,475 |                    722,608 |       847,867,260 B |       123,400,770 B |                           207 s |
| San Francisco `-137_45` |    1,548,233 |                    930,815 |     1,203,275,498 B |       167,076,475 B |                           373 s |

Both regions conserve their complete observation totals at every scale. Every compiled cell property matches its generated input; cell counts, scale counts and geographic bounds match the original national archive receipts. These timings exclude uploading, include source hash checks and use the same four-thread native compiler. The two dense-region measurements support a **6–10 hour planning allowance** for the coarse-only national run, including verification/upload and sparse-region overhead. This remains an estimate, not a completion guarantee.

Evidence: [DC region](data/us-heat-coarse-region-dc-20261213.json), [SF region](data/us-heat-coarse-region-sf-20261213.json), [browser comparison](data/us-heat-coarse-transport-browser-20261213.json). The browser test uses a fixture account and local heat files with a read-only CDN basemap; it is not yet the final national CDN validation.

## Running candidate

Candidate: `gridwild_us_inat_usa_20261213_transport_v002`.

The resumable background run started December 13 and is now complete. Its lock was released. The commands below document progress/resume operations; running start/run on this completed candidate now reports status without republishing immutable catalogs. The original full national release remains intact.

```powershell
# Read-only progress; does not start another job.
node scripts/build-us-coarse-transport.js --stage status

# Resume in the background after a restart/shutdown.
node scripts/build-us-coarse-transport.js --stage start

# Foreground resume, optionally bounded to one region or a small batch.
node scripts/build-us-coarse-transport.js --stage run
node scripts/build-us-coarse-transport.js --stage run --region -86_47
node scripts/build-us-coarse-transport.js --stage run --max-regions 2
```

For future interrupted builds, keep the laptop powered, awake and online while processing. This build used local compilation and no paid cloud compiler. There is no reboot/startup task. Finished regions survive interruption, and temporary upload outages use the existing automatic recovery/backoff implementation. Integrity, certificate, authorization and disk failures stop for attention. This completed build no longer needs the laptop to remain awake.

State is under `.netlify/usa-biodiversity/national/gridwild_us_inat_usa_20261213_transport_v002/`: `status.json`, `identity.json`, `plan.json`, `receipts/`, `local_receipts/`, `upload-recovery.json`, `background.json` and logs. A process lock prevents duplicate builders. Source identity, layout mapping and generator/compiler hashes are checked on resume. A 6 GB disk reserve and 25 GB replacement-payload cap remain enforced.

Each region is exported from verified analytical Parquet, built, decoded/checked, uploaded under its own immutable preview prefix, and CDN-verified. Only then is its exact owned scratch directory removed. The two verified benchmark outputs were adopted through checked hard links rather than compiled again; their benchmark receipts are retained. No source Parquet or raw AWS/GBIF bank is removed.

## Reuse and rollout

Only coarse archives and catalogs are republished. Detailed tiles, metadata bundles, dictionaries and their catalogs remain at the original `gridwild_us_inat_usa_20261210_v001` URLs. The new entry manifest declares `asset_base_url` for those reused relative paths; its coarse catalog and archive URLs are absolute and point at the replacement prefix. This also preserves nested metadata/dictionary resolution without copying those payloads.

The national entry manifest is uploaded last, only after all 2,103 region receipts match the baseline. Both live pointer objects are read and compared, never written. There is no promote operation in this builder. After completion, run national CDN/browser checks against the new entry URL before any application release.

**Do not point cached old clients at the new format through the shared legacy pointer.** Production rollout needs a compatible app release pinned to the new manifest, or a capability-specific pointer with a legacy fallback. The old pointer and release must remain available for cached/offline older clients. No Netlify deployment or live pointer switch occurred in this work.

## Validation commands

```powershell
node --test scripts/test-us-coarse-transport.js scripts/test-coarse-transport.js scripts/test-heat-tile-coverage.js scripts/test-coarse-csv-cursor.js scripts/test-map-release.js scripts/test-metadata-bundles.js scripts/test-heat-delivery-recovery.js scripts/test-us-heat-national.js scripts/test-heat-build-handoff.js
wsl.exe --exec env PYTHONDONTWRITEBYTECODE=1 python3 /mnt/c/Users/ad1470/Documents/GitHub/gridwild/scripts/test-national-tile-compiler.py
node scripts/test-coarse-transport-pilot.js --extended
node scripts/test-coarse-transport-browser.js
node scripts/finalize-us-coarse-transport.js --publish
node scripts/test-us-heat-national-browser.js --coarse-transport
```

The browser command closes its disposable Chrome and fixture server. It forces each supported scale as a transport test and exercises normal automatic selection separately; forcing is test instrumentation, not a new user control. Visible A/B pixels are compared, while off-canvas draw-candidate counts can legitimately differ because transport-tile clipping buffers differ.
