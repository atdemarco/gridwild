# Nationwide bundled data build — December 10, 2026

The national candidate is `gridwild_us_inat_usa_20261210_v001`, built from the verified AWS/GBIF analytical baseline: **56,317,789 observations, 37,331,006 fine cells and 2,103 complete geographic regions**. This is candidate preparation; no app deployment or live pointer promotion is part of the builder.

## Completion — December 13

The build completed at **7:24 a.m. Eastern on December 13**. All 2,103 regions and the five national catalogs are uploaded and verified: **78,191,113,614 bytes in 251,310 objects**. Both production pointer snapshots are unchanged, the builder has exited and its lock is released. No further compilation is needed to finish this baseline. The sections below document its build and recovery history.

Actual component sizes and the updated R2 budget are in the [hosting cost review](us-heat-hosting-costs.md). Browser validation is a separate step and must pass before production promotion; `complete.json` records build completion with browser validation pending.

### Mobile validation result

The December 13 [national browser report](data/us-heat-national-validation-20261213.json) passes **94 checks at 390 × 844 pixels across 11 locations**, using the current local app, real candidate CDN data and a fixture account backend. Locations include DC, Maryland, San Francisco, Anchorage, Honolulu, New York, Chicago, Orlando, rural Kansas, sparse interior Alaska and a positive-longitude Aleutian location. Basemap and heat render at zooms 11, 14 and 19 after all relevant heat tiles settle. Fine-cell counts, organism names, monthly/unknown-date totals and observer attribution match independently queried, hash-verified source Parquet. Organism filters, both analytical lenses, cross-region dictionary bindings, merged-bundle reuse, download retry and reset during an in-flight request pass. This is not a real-device/offline/account integration test or a country-scale overview test.

National testing exposed and fixed two client issues in `initgrid.js`: tile ranges now intersect each source archive's bounds instead of repeating the whole viewport for every source; coarse tiles are indexed by grid scale so unused scales do not exhaust the selected scale's feature budget. Existing tile and feature budget values remain unchanged. Five new regression checks cover these behaviors, and the combined coverage/map-release/metadata/national suite passes 33 checks.

**Functional validation passes, but production promotion is still on hold for mobile payload optimization.** The coarse archives contain all six grid scales together. The San Francisco zoom-11 phase transferred about 95.6 MB of response payloads and took 43.4 seconds to settle in this run; its three-zoom sequence totaled about 107 MB. Georgetown's initial/wide-view phase was also heavy. Street-level fine heat and sparse areas are much lighter. These are synthetic test measurements, not a typical outing or billed R2 read counts. The next improvement should limit coarse payloads to the grid scales needed at each zoom, preserving this completed baseline, fine archives and metadata. No new national build was started for that optimization.

Both production pointers were re-read and remained unchanged. The disposable browser and fixture server closed successfully. No Netlify deployment or live data promotion occurred. The original build completion receipt is retained; the separate browser report is the current validation evidence.

A subsequent [local coarse transport experiment](us-heat-coarse-transport-pilot.md) preserves all sample cells/attributes while shrinking two dense sample archives about 87% and wide-view range reads 96–97%. Sample compilation is about four times faster. The [replacement implementation](us-heat-coarse-transport-build.md) now passes 102 browser checks and two complete-region benchmarks; its coarse-only nationwide candidate is building. This original national release remains intact as the source of reused fine tiles/metadata. Final national CDN checks and a compatible application rollout remain pending.

The configuration is [us-biodiversity-national.json](../config/us-biodiversity-national.json). The source SHA-256 is `836280cd6a58d274e12e4dec2215a6d935d95281718a71a61f0af040c2718209`. Source coverage and freshness limitations remain those in the [handoff](us-biodiversity-handoff.md): the photo-linked baseline reaches November 27, precision must be below 30 m, and missing observation times are retained without inventing a time of day. No photo images are downloaded.

## Bounded local storage and recovery

Only about 18 GB was free at kickoff. The builder therefore exports one region, creates fine and six-scale coarse PMTiles, packs metadata, verifies conservation, uploads it to its own immutable preview prefix and verifies public CDN delivery. Only then does it remove that region's owned, rebuildable scratch directory. It does not remove analytical Parquet, raw banks, older packages or existing R2 releases. Fine geometry is exported directly from verified Parquet, avoiding the duplicate legacy superchunk payload entirely.

Each region checks source-file hashes, observation/cell totals, monthly plus unknown-date totals, observer attribution, packed cell hashes and compiled archive sections. Every uploaded metadata/catalog/dictionary file is fetched from the CDN and compared with its local hash; every archive is checked with a 127-byte range request. Requests run with eight upload workers and bounded retries. A region becomes resumable from R2 only after every file passes verification. An interrupted upload reuses identical immutable objects and rechecks delivery.

An exclusive process lock prevents concurrent builders. A stale lock can be reclaimed only when its recorded PID is no longer running. Scratch deletion checks the exact resolved region path and matching build ownership marker. A free-space guard preserves at least 6 GB, with an additional region-size allowance before export. Candidate caps are 125 GB and 1.2 million served objects; exceeding either stops the job for review.

The builder creates the national entry manifest only after all 2,103 regions have verified receipts and totals agree with the baseline. Its constituent catalogs are uploaded first and the entry manifest last. Catalog generation is deterministic on resume. The two live pointer objects are read for comparison, never written. The final `complete.json` still marks browser validation as pending; it does not mean the candidate is live.

## Running and checking progress

```powershell
# Read-only progress report (does not start another build)
node scripts/build-us-heat-national.js --stage status

# Build, verify, stage and release scratch space one region at a time.
# The same command resumes an interrupted job.
node scripts/build-us-heat-national.js --stage run

# Run the same resumable job in the background, without a visible terminal.
node scripts/build-us-heat-national.js --stage start

# Bounded initial validation, or one selected region
node scripts/build-us-heat-national.js --stage run --max-regions 2
node scripts/build-us-heat-national.js --stage run --region -168_86

node --test scripts/test-us-heat-national.js scripts/test-metadata-bundles.js scripts/test-us-heat-pilot.js scripts/test-coarse-csv-cursor.js
```

The job runs on this laptop and needs it powered on, awake and connected. Closing the lid, sleeping or shutting down can interrupt it; rerun the resume command afterward. Local compilation and uploading are a substantial batch, not paid cloud compute. The first two complete regions took about 71 seconds and 313 seconds to package, plus uploading/verification. Initial timings suggest a multi-day batch; these two samples do not give a dependable national completion time.

Progress and receipts live under `.netlify/usa-biodiversity/national/gridwild_us_inat_usa_20261210_v001/`: `status.json`, `plan.json`, `receipts/<region>.json`, per-region compiler logs, live-pointer snapshots, and the final `complete.json`. Payloads are staged under the matching `previews/<build>/` R2 prefix. Do not browse the unpublished entry URL while the job is running, to avoid caching a pre-upload 404.

Background mode records its PID in `background.json` and appends progress/errors to `background.stdout.log` and `background.stderr.log`. It runs the exact same locked pipeline as foreground mode. It does not install a scheduled task or restart automatically after shutdown. Successfully staged regions are skipped when resumed. The first two verified regions contain 14,118 observations in 11,180 fine cells, totaling 34,147,599 served bytes in 308 files.

Seven new checks cover input consistency, scratch ownership, concurrent builders, truncated archives, complete/deterministic catalog assembly, failure draining and actual DuckDB fine geometry/date/attribution export. The combined initial suite passed 20 checks. The five-area [bundled browser/CDN preview](us-heat-metadata-bundles.md) remains the existing browser compatibility evidence; a national candidate needs its own browser validation before promotion.

After national staging completes: measure actual bytes and object counts, update the [budget](us-heat-hosting-costs.md), test representative populated and sparse locations against the national candidate, and then handle the app release and production pointer switch separately. Incremental daily refresh remains separate work; this job publishes the historical baseline once.

## Travel pause

The user requested a pause on December 10 before flying to Florida. The background builder and its scoped Linux compilers were stopped and verified absent; the process lock was released. `pause.json` records the request and confirmation. Five regions, including DC/Maryland, are fully staged and verified: **1,192,731 observations, 1,167,200,464 bytes in 723 files**. San Francisco (`-137_45`) was interrupted during its fine-tile compile; its scratch files were left intact. Resume only when the user requests it. The existing resume command skips the five verified regions and rebuilds the unfinished region safely. No live pointers changed.

The user requested resumption at the hotel that evening. The background builder resumed at **8:40 p.m. Eastern on December 10**, and its new process and lock were verified. It reused the five completed regions and restarted San Francisco export. The pause record now marks this explicit resumption; historical error output from terminating the afternoon compiler is expected and predates the resumed job.

## Compiler storage profiling and checkpoint handoff

Late on December 10, the active compiler repeatedly waited in `p9_client_rpc` while writing PMTiles on `/mnt/c`. WSL had about 15 GB of available memory, no swap use and negligible memory pressure. Windows disk samples showed only about 0.6–1.9 MB/s and queue lengths of 0–1. This points to filesystem-bridge latency rather than SSD bandwidth or a memory shortage; Windows CPU usage includes work servicing these filesystem requests.

An identical 5,000-feature / 11.2 MB coarse sample exceeded 180 seconds with Windows-backed input/output. On WSL-native storage it took 11.178 seconds with two threads and 7.695 seconds with four. These are sample compile timings, not a national ETA. Native two/four-thread benchmark archives were byte-identical. The production helper changes absolute compiler paths in provenance labels; a separate comparison confirmed identical tile headers, root/leaf directories, compressed tile payloads and all data-bearing metadata for the 5,000-feature sample.

`compile-national-tiles.py` copies one input shard into a unique native `/tmp` workspace, compiles there with four threads, verifies archive sections, copies the result back to a sibling partial file, checks its SHA-256, and only then replaces the destination. It checks the shared host disk reserve before allocating native working files and removes only its own temporary workspace. Region conservation, immutable uploads, CDN verification and live-pointer protection remain unchanged. `GRIDWILD_NATIVE_TILE_COMPILE=0` restores the legacy compiler path for troubleshooting.

The already-running builder does not reload code. `handoff-us-heat-build.js` therefore waits for San Francisco (`-137_45`) to become `staged_verified`, verifies the earlier receipt hashes, checks for scoped Linux compilers, stops only the identity-checked old Windows builder tree, checks Linux is idle again and starts the resumable native compiler. It cancels if the original builder is stopped or replaced before the checkpoint. Any unexpected identity, receipt or compiler state fails safely. This preserves all completed regions and lets the current region finish without restarting it. Its state and log are `performance-handoff.json` and `performance-handoff.log` under the build root.

Validation commands:

```powershell
node --test scripts/test-us-heat-national.js scripts/test-heat-build-handoff.js
wsl.exe --exec env PYTHONDONTWRITEBYTECODE=1 python3 /mnt/c/Users/ad1470/Documents/GitHub/gridwild/scripts/test-national-tile-compiler.py
```

## December 11 restart recovery

Windows restarted at 3:20 a.m. Eastern. The performance handoff had completed at 12:03 a.m.; the faster compiler subsequently reached 26 uploaded/verified regions, 13,878,397 observations and 13,814,323,112 served bytes. Region `-110_35` had finished packaging another 392,453 observations but its upload was interrupted. All 272 local packaged files survived with their expected sizes. The resumed uploader hashes every local file against its saved receipt before reusing or uploading immutable objects.

At the user's request, the background build resumed at 5:54 a.m. Eastern on December 11. The old process was confirmed absent, the stale lock was reclaimed by the normal startup path, and the resumed process and lock were verified. It skipped the 26 verified regions and resumed `-110_35` directly at upload, reaching 250/272 delivery checks immediately. No completed region or compiled payload needed rebuilding. Plugged-in idle sleep and hibernation were both confirmed disabled; closing the lid still requests sleep. No Windows power settings or production pointers were changed during recovery.

## December 11 upload transport recovery

The 1:30 p.m. Eastern health check found the builder had stopped at 8:28 a.m. on `ssl/tls alert bad record mac` during delivery of region `-94_52`. Its 264 compiled files survived. Sixty regions were already uploaded and verified: 22,881,306 observations and 24,333,764,487 bytes. Disk space remained about 23.6 GB, with no memory pressure.

The outer delivery retry classifier recognized resets/timeouts but not this TLS record error. It now recognizes both known bad-record error codes and the observed OpenSSL message, including wrapped causes, and retries the complete delivery at most three times with fresh file streams from the existing immutable uploader. It logs retry attempts, retains certificate verification, and does not retry certificate failures, authorization failures or immutable-hash mismatches. Three new checks exercise recovery, exhaustion, and those permanent failures; all ten national checks pass.

The background build resumed at 1:32 p.m. Eastern with that fix. It skipped the 60 verified regions and resumed the existing `-94_52` upload. The historical failure remains in the append-only error log; subsequent transport warnings are not proof of a stopped job. Consult the current process, lock, new progress and receipt state together.

Recovery was verified at 1:33 p.m.: `-94_52` became `staged_verified`, bringing the total to 61 regions, 23,052,955 observations and 24,575,000,654 bytes. The builder then began exporting `-107_35`. About 24.4 GB remained free, and live pointers were unchanged.

A second health check at 2:32 p.m. found a different TLS transport failure: `EPROTO` / `tlsv1 alert decrypt error` had stopped the job at 2:11 p.m. while uploading `-124_38`. At that point 67 regions, 24,122,547 observations and 25,982,517,622 bytes were verified. The completed region payload was intact. The retry classifier and regression cases were extended to this protocol/decryption error, including a check that a nested certificate failure still prevents retry. All ten national checks passed. The build resumed at 2:34 p.m., reusing the saved upload without recompilation.

At 2:36 p.m. `-124_38` passed delivery verification, bringing the total to 68 verified regions and 24,305,888 observations. The stopped region was recovered without losing compiled or uploaded progress.

## Automatic upload recovery

The short, three-attempt delivery retry is now followed by an automatic recovery loop for temporary TLS, socket, DNS, timeout, throttling and service-availability failures. It backs off for 15, 30, 60, 120 and 240 seconds, then at most five minutes between rounds, continuing until connectivity returns. This applies to region delivery, national catalog delivery and the initial/final read-only live-pointer checks. No photos, source filters, map resolution or production pointers change.

Before retrying a region, all active workers finish. Files that already passed immutable-object and CDN checks are retained in memory and skipped in later recovery rounds; compiled payloads and completed region receipts remain intact. A restart still rechecks saved files and reuses matching immutable remote objects. Progress is logged every 50 verified files and on completion. Concurrent permanent failures take priority over temporary failures so an integrity problem cannot be hidden by a network outage.

Certificate/protocol configuration errors, bad credentials, integrity mismatches, missing files, disk failures and programming errors still stop for attention. TLS certificate verification stays enabled. Stopping the build cancels its in-process recovery; this does not install a Windows startup task or automatically resume after a reboot.

`upload-recovery.json` records the current process, phase, region, verified-file count, recovery attempts, error summary and next retry time. `--stage status` includes that record. Its states are `active`, `waiting_to_retry`, `healthy` (the last delivery succeeded) and `action_required`; it does not replace the overall region completion count. The checkpoint handoff for enabling this change uses `upload-recovery-handoff.json` and waits for `-93_48` to finish verification before switching builders.

Validation passed 20 recovery/national/handoff checks and seven native-compiler checks. It includes a 12-failure simulated outage, capped backoff, cancellation, permanent-error handling, state-storage failure, simultaneous worker failures, and actual region delivery recovering after short retries are exhausted without delivering the already-verified file again.

The checkpoint handoff completed at 2:49 p.m. Eastern on December 11. Region `-93_48` was fully verified first, bringing the total to 70 regions and 24,700,629 observations. The new builder acquired its own lock, completed the initial live-pointer check through the automatic recovery wrapper, and resumed region `-101_46`. Its recovery record reports the new process and a healthy initial check. The new behavior is active in the running build; no app deployment was needed.
