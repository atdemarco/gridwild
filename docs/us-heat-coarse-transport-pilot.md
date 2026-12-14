# Coarse heat transport experiment — December 13, 2026

The initial local A/B test supports replacing the repeated multi-resolution coarse payload. Two retained dense neighborhood pilot shards preserve every cell and attribute at all six scales while reducing archive sizes about **87%**, wide-view reads **96–97%**, and sample compile time about **4×**. The initial experiment below made no uploads or production changes.

Subsequent implementation now passes 102 browser checks and two complete-region benchmarks, and the coarse-only national candidate is building. See the [current implementation and build notes](us-heat-coarse-transport-build.md). Production remains unchanged.

## Controlled comparison

Both variants compile the same GeoJSON polygon geometry and properties with native WSL Tippecanoe, four threads, identical projection/layer/feature-limit flags, verified copies and the same host. The baseline repeats all six resolutions across zooms 0–16. The optimized variant adds per-feature minimum/maximum zoom tags so each scale occupies exactly one transport zoom inside the same archive:

| Grid scale | Transport zoom |
| ---------- | -------------: |
| 4          |             15 |
| 8          |             14 |
| 16         |             13 |
| 32         |             12 |
| 64         |             11 |
| 128        |             10 |

These are transport levels, not a new restriction on the user's map zoom or grid controls. The eventual client must first select its grid scale using the existing rules, then request that scale's transport level. It draws grid geometry from the preserved cell coordinates. This avoids latitude, viewport-budget, manual-selection and hysteresis problems caused by selecting the downloaded scale from map zoom alone. It also avoids multiplying the spatial archive count by six.

| Sample                     | Source cells across six scales | Baseline archive | Optimized archive | Baseline compile | Optimized compile |
| -------------------------- | -----------------------------: | ---------------: | ----------------: | ---------------: | ----------------: |
| DC neighborhood            |                         26,477 |     40,042,981 B |       5,329,873 B |         11.729 s |           2.991 s |
| San Francisco neighborhood |                         23,885 |     39,288,010 B |       5,257,802 B |         10.952 s |           2.616 s |

The samples represent 124,851 and 71,870 observations respectively. Each grid scale conserves that sample's complete observation total. The script decodes both compiled archives at every selected transport level, deduplicates clipped copies, and checks that every selected cell's full property hash matches both the baseline and the source input. This includes counts, dates, monthly summaries, taxonomy and observers. Optimized tiles contain no unrelated grid scales. All **50,362 coarse cells** pass.

Cold local range reads across each complete sample footprint, including archive header/directory overhead:

| Scale                 | DC baseline → optimized | SF baseline → optimized |
| --------------------- | ----------------------: | ----------------------: |
| 64, wide view         |   4,107,166 → 145,417 B |   3,967,390 → 129,104 B |
| 8, intermediate view  | 4,908,981 → 1,530,107 B | 4,974,818 → 1,572,962 B |
| 4, finest coarse view | 5,205,181 → 2,459,447 B | 5,015,553 → 2,411,628 B |

These are actual bytes read from the local archives using the vendored PMTiles reader. They are not cellular download times, R2 billing operations, or the same geographic footprint as the earlier full national browser test. No network bandwidth or cache behavior was modeled.

## What this says about another long build

The [historical native compiler timing audit](data/us-heat-native-timings-20261213.json) records **26,382.565 seconds (7.33 hours)** for 6,990 coarse archives covering 64.55 GB of the national coarse output. Twenty-one early coarse archives used the older compiler path. Native fine compilation took another 1.88 hours and does not need repeating for this change. Region receipts total about 31 hours across all preparation/compilation/upload work and interruptions; that total is not a coarse-only build time.

Applying the two dense samples' roughly fourfold speedup mechanically would imply about **1.8 hours for the recorded coarse compilation portion**. That is an illustration, not a national ETA: tiny archives have fixed overhead, the early dense archives are missing from the native timing set, source geometry must be regenerated, and verification/upload time remains. Plan for a multi-hour coarse-only job; a larger complete-region benchmark is needed before giving a dependable end-to-end duration. The full source merge, detailed tiles and metadata do not need rebuilding.

## Remaining steps

1. Completed: explicit versioned transport metadata and a compatible client handoff.
2. Completed: real renderer A/B checks across five areas, mobile/desktop views, fractional zooms, all grid scales and fine/coarse transitions.
3. Completed: full DC/Maryland and San Francisco region benchmarks.
4. In progress: separate immutable coarse-only national candidate, reusing existing fine/metadata URLs. National CDN/browser checks and a compatible app release are still required before a live switch.

## Reproduce

```powershell
node scripts/test-coarse-transport-pilot.js
```

Inputs are retained pilot GeoJSON under `.netlify/usa-biodiversity/pilot/gridwild_us_inat_pilot_20261210_v001/release/`. Output, compile plans, logs, source/archive SHA-256s and receipts are under `.netlify/usa-biodiversity/coarse-transport-pilot-20261213-v001/`. Reruns regenerate deterministic tagged input and reuse only archives whose source, zoom settings and output hash still match. The original compile timings are retained rather than replaced with cache-reuse times.

The [machine-readable result](data/us-heat-coarse-transport-pilot-20261213.json) records all twelve scale comparisons. No photos, source observations, current national assets, production pointers or app files were changed. No browser/server was started and no nationwide job is running for this experiment.
