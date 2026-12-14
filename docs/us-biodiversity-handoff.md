# Nationwide biodiversity build and recovery

Priority: populate the 50 states plus DC from the available iNaturalist GBIF
feed and AWS snapshot first. Fill coverage gaps and richer metadata later,
using the bulk-export request or piecemeal exports.

**Nationwide observation and heat datasets built and verified locally.** Both source downloads are saved locally.
All three AWS metadata files passed full gzip-integrity/header verification,
with compressed SHA-256s recorded. The GBIF US import is complete and verified;
AWS national import and metadata-only photo identity matching are also verified.
The canonical merge contains **56,317,789 unique observations** in 16 Parquet
partitions (5,491,286,906 bytes). The heat build finished December 9 at 11:54 p.m.
EST across 2,103 geographic regions: **37,331,006 occupied fine cells**, plus
six coarser levels, occupying 4,038,742,175 Parquet bytes. The
[build summary](data/us-biodiversity-build-20261209.json) records
counts, source provenance, current phase and limitations.
New build policy: [interim policy](../config/us-biodiversity-interim.json).
AWS verification finished after the laptop returned home; see the
[AWS download receipt](data/inat-aws-refresh-20261209.json).

**December 13 delivery update:** all 2,103 regions are now packaged, uploaded and
verified in the immutable national candidate: 78.19 GB in 251,310 objects.
The mobile candidate passes 94 browser checks across 11 locations after two client
budget fixes. Production remains on the existing regional data; dense zoomed-out
heat payloads need optimization before rollout. See the [national build and
validation notes](us-heat-national-build.md) and [actual hosting budget](us-heat-hosting-costs.md).

## Accepted first-release scope

- Photo-associated observations; do not download any images.
- Include Research Grade, Needs ID and Casual where the source provides them.
- Known public-coordinate uncertainty **strictly below 30 m**, with valid public
  coordinates. Keep privacy and precision checks when adapting the AWS importer.
- Retain observation dates. Time-of-day rendering can wait; do not invent times
  for date-only records. Preserve existing GBIF timestamps for later use.
- Available snapshots can leave coverage and freshness gaps. Reconcile identity
  before combining sources: GBIF uses numeric observation IDs, AWS uses UUIDs,
  and the existing hybrid's grade partition is not a complete crosswalk.

## Banked inputs

1. **GBIF publisher feed:** `.netlify/gbif-us-refresh/`.
   The 23,372,217,302-byte compressed observation entry is fully downloaded.
   Source upload cutoff: November 30, 2026, 23:00:20 UTC. Full import, ZIP CRC32,
   expanded-byte count and uniqueness checks passed: 32,500,375 records across
   50 states plus DC, in 444 batches (2,772,690,382 Parquet bytes).
2. **AWS core metadata:** `.netlify/inat-aws-refresh/`.
   Source objects were last modified November 27, 2026. Only observations,
   taxa and observers are requested, totaling 13,988,643,741 compressed bytes.
   All three are now verified and `complete.json` exists.
   `complete.json` is written only when all three files pass size, SHA-256
   checkpoint and full gzip-integrity/header validation. No expanded CSV is
   stored. Per-file receipts and `.partial` files support interruption/restart.
   The national import completed December 9, 9:36 p.m. EST: **56,282,742 distinct
   UUIDs** (32,225,243 Research Grade, 21,460,596 Needs ID, 2,596,903 Casual),
   with known uncertainty 0–29 m. Its core Parquet occupies 3,530,784,346 bytes.
   It retains 88,558 unidentified and 26,055 undated observations. The source
   merge is verified; national browser packaging is complete, with live publication
   awaiting the separate rollout review described above.

Both folders are ignored by Git and Netlify deployment. Keep them when clearing
space. The live heat remains the regional June hybrid until a separate candidate
build is validated and promoted.

## Continue

If interrupted, resume only the AWS download with:

```powershell
node scripts/download-inat-aws-metadata.js
```

After downloads are verified and the user is ready to resume processing:

```powershell
node scripts/refresh-gbif-us.js --build
```

The AWS national importer is implemented in `scripts/build-us-inat-core.js`.
It reuses the banked local files, uses the strict cutoff and validated TSV
parsing, and checks the actual US boundary (including Alaska and Hawaii).
The US boundary from iNaturalist place 1 and a local DuckDB spatial extension
are prepared under `.netlify/usa-biodiversity/`.
If an import finishes writing Parquet but is interrupted during validation,
`node scripts/build-us-inat-core.js --verify-only` can validate and recover that
completed output without repeating the full gzip scan. Do not run it alongside
an active importer. Identity checks use native UUID values to bound memory.

Build entry points now available:

```powershell
node scripts/build-us-inat-core.js --all
node scripts/build-inat-photo-crosswalk.js --download
# After GBIF US import completes:
node scripts/build-inat-photo-crosswalk.js --gbif-index
node scripts/build-inat-photo-crosswalk.js --aws-match
# After AWS import and crosswalk complete:
node scripts/build-us-inat-canonical.js
node scripts/build-us-inat-heat.js
npm run test:us-inat-build
```

The crosswalk uses photo identifiers as metadata only, not downloaded images.
It excludes ambiguous photo reuse. AWS is the all-grade counting baseline;
GBIF contributes only records with an unambiguous numeric-ID/UUID mapping and
photo evidence. Unmapped GBIF records stay in the source bank for later work.
There are 31,100,839 accepted one-to-one mappings. The canonical merge retains
all 56,282,742 AWS baseline observations, enriches mapped records with newer GBIF
metadata, and adds 35,047 mapped GBIF records absent from the AWS US selection.
All 12 sampled mappings matched the public API. All 13 public-precision samples
still had photos and public uncertainty below 30 m, with zero rounded metres of
coordinate difference. These are small spot checks, not exhaustive privacy
validation of every record.

**Freshness:** mappings depend on the November 27 AWS photo snapshot. The latest
observed date in this candidate is November 27, despite the GBIF feed's November
30 upload cutoff. Newer GBIF-only observations remain banked for later identity
reconciliation. Unmapped source-ID counts do not equal unique observations
missing from the candidate: some may already be present through AWS.
The 6.99 GB generated global GBIF media cache was released after its full US
photo-ID index was verified and saved (55,185,125 associations for 31,493,803
observations, 345,317,343 Parquet bytes). Its receipt retains the original hash
and index hash. Resume with `--gbif-index` / `--aws-match`; do not rerun
`--download`. AWS photo matching streams metadata and must restart its scan if
interrupted before completion; it never stores or requests the photo images.

Canonical reconciliation runs in 16 disjoint UUID prefix partitions. This bounds
memory while matching records whose location changed between snapshots. Each
verified partition is resumable. The resulting Parquet files retain dates,
available GBIF timestamps, original taxonomy and observer attribution.

The heat builder reuses the existing served taxonomy policy and produces fine
6.096 m cells plus bin sizes 4, 8, 16, 32, 64 and 128. It runs in aligned
16,384-cell geographic regions and checks that observation counts agree in
every region and at every scale. Unknown taxa and dates are retained; unknown
dates have a separate count, never an invented month. Regional Parquet output
and receipts live under `.netlify/usa-biodiversity/heat/`.

The completed build contains 54,678 Parquet artifacts. Final reads of the written
fine-cell and taxon files both sum to **56,317,789 observations**. All 26,051
undated observations remain accounted for, and every region conserves counts
at all six coarse scales. All 11 focused build tests pass. No images were
downloaded and no paid cloud compute was used. The temporary Windows wake
request was released when the build ended.

These are compressed analytical heat artifacts, not browser-ready tiles.
After this build, package map tiles and geographically partitioned mobile
metadata, preview representative locations, then publish a candidate release.
Verify origin/cache freshness before promotion; the current basemap pointer has
shown a stale CDN copy. Do not claim national heat is live until it is promoted.

No paid cloud compute has been started. Measure generated tile/metadata sizes
before estimating the final R2 footprint.

December 10: the [five-area browser preview](us-heat-preview.md) is packaged,
staged under an isolated R2 preview prefix, and tested in mobile Chrome. It
contains 209,467 observations across 100,470 occupied cells. Both live pointers
remain unchanged. Read its measurements and remaining packaging work before
expanding this browser release nationwide.

The [December 10 national sizing report](us-heat-hosting-costs.md) inventories the
full data and existing R2 storage. It projects a compact served release around
80 GB and identifies the required removal of duplicate legacy payloads/global
startup index. National byte sizes remain projections, and no production
promotion has occurred.

December 10: [browser metadata bundle support](us-heat-metadata-bundles.md) is
implemented and tested in the separate local v003 candidate. Its five areas use
23 payloads instead of 78, with unchanged cells and observations. All 29 mobile
browser checks pass, including filters, boundaries, retries and cache resets.
The v003 candidate's subsequent upload encountered a cached CDN 404. The equivalent
fresh v004 preview is now staged and verified: 40 public metadata hashes and nine
tile range checks pass, as do all 29 mobile checks using real CDN data. Neither
live pointer changed and no app code was deployed. Use the v004 receipt and explicit
build path rather than assuming the staging script's default selects it.

The [nationwide bundled candidate builder](us-heat-national-build.md) now packages
and stages complete regions with bounded scratch space and per-file CDN checks.
It resumes from verified regional receipts and has no production promotion mode.
Read its status file before starting another process; the national entry manifest
is intentionally withheld until every source region is accounted for.
