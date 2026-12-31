# Nationwide biodiversity baseline: audit and export plan

Audited December 9, 2026. Scope: existing GBIF-feed archive and a count-only plan
for direct iNaturalist observation metadata. No AWS snapshot, media download,
observation export submission, or live data change is part of this audit.

The subsequent [nationwide GBIF-feed refresh](gbif-us-refresh.md) is now imported
and verified: **32,500,375 unique eligible observations across 50 states plus DC**.
The national AWS import and photo-identifier reconciliation are also verified.
Their canonical merge contains **56,317,789 unique observations**. Geographic
heat aggregation is also built and verified: 37,331,006 occupied fine cells,
plus six coarser levels. These local candidate artifacts have not replaced the
live heat layer. See the [build summary](data/us-biodiversity-build-20261209.json).

Current implementation priority is a nationwide GBIF/AWS snapshot-based heat
release, with observation times optional for rendering and direct exports used
later for gaps. See the [restart handoff](us-biodiversity-handoff.md) for banked
inputs and the next processing steps.

## Existing GBIF coverage

The local file named `gbif-observations-dwca.zip` is iNaturalist's **publisher-side
Research-grade Darwin Core archive prepared for GBIF**. Its EML identifies
iNaturalist contributors, CC0/CC-BY/CC-BY-NC observations, publication date
April 27, 2026, and an upload cutoff of `2026-04-27 15:00:16 -0700`
(`2026-04-27T22:00:16Z`). No GBIF download DOI was found in this local EML.

### Recovering the April snapshot

On December 29, 2026, the owner removed the **157.4 GiB** extracted folder
and kept `%USERPROFILE%\Desktop\gridwild\world\gbif-observations-dwca.zip`
(23.7 GiB). All five entry names and sizes matched the extracted files.
The full integrity check stopped before the two large CSVs finished.
Keep this ZIP to preserve the April snapshot. The [nationwide refresh](gbif-us-refresh.md)
uses a separate November 30 snapshot.

Check free space first. Restore only the entries needed into
`%USERPROFILE%\Desktop\gridwild\world\gbif-observations-dwca\`, directly
inside that folder. A full extraction needs 157.4 GiB free plus working space.

- The original silver build reads `observations.csv` (93.5 GiB).
  `scripts/audit-us-biodiversity.js` also needs `eml.xml`.
- With local DuckDB installed, `scripts/test-gbif-us-refresh.js` opens
  `observations.csv` for its header. For a test-only fix, read the header
  from the ZIP or use a small fixture to avoid extracting the entire CSV.

### April audit results

| Existing product                                   |                   Measured coverage |
| -------------------------------------------------- | ----------------------------------: |
| Raw observation CSV                                |               100,379,046,452 bytes |
| Raw observations worldwide                         |                         148,617,244 |
| Raw US observations                                |                          61,380,220 |
| Processed Parquet worldwide                        |                          59,977,063 |
| Processed US, known uncertainty **strictly <30 m** |                      **27,086,147** |
| US states represented                              |                  **50 states + DC** |
| Processed Parquet storage                          | 5,807,929,455 bytes in 16,990 files |
| US records at exactly 30 m, excluded               |                             304,217 |
| US records with unknown accuracy, excluded         |                          10,312,388 |

The raw CSV was fully parsed with CSV errors fatal. Its eligible row totals
match the processed lake globally and in every US state. Numeric observation
IDs match `catalogNumber`, and no retained records lack an observation ID or
observer identity. This is a row-count/field-consistency audit, not an exact
observation-ID uniqueness or content-hash comparison.

The existing lake is already geographically nationwide. The currently advertised
live heat pointer is the regional
`gridwild_gold_dc_va_hybrid_served_v002_coarse_v002_20260616` build. National raw
coverage does not mean national heat has been built or published.

The publisher cutoff refers to uploads, not an atomic historical record state.
Some source records were modified as late as April 29 while this archive was
assembled. Keep the original EML and retrieved-at times with the source.

Full state counts: [state coverage CSV](data/gbif-us-state-coverage-20261209.csv).
Machine-readable evidence: [audit summary](data/us-biodiversity-audit-20261209.json).
Large SQL outputs and original-input paths are under `.netlify/biodiversity-audit/`.

## Agreed baseline selection

The original audit query below did not require photos. The subsequent nationwide
candidate follows the later photo-associated scope, recorded in
[us-biodiversity-interim.json](../config/us-biodiversity-interim.json). Neither
scope requests image files. Keep that distinction when comparing these audit
counts with the resulting candidate.

The policy is checked in as [inat-us-baseline.json](../config/inat-us-baseline.json).
It preserves the user's previous query anatomy:

```text
quality_grade=any&identifications=any&geoprivacy=open&taxon_geoprivacy=open&place_id=1&acc_below=30
```

- iNaturalist US place 1, including Alaska and Hawaii; verify state membership
  against the 50-state/DC list on import. US territories are outside this plan.
- Known, nonnegative positional uncertainty **strictly less than 30 metres**.
  Exactly 30, larger values, and unknown values are excluded.
- Both observer and taxon geoprivacy open; use only public coordinates and reject
  obscured records again on import. Never use private-coordinate columns.
- Research, Needs ID, and Casual included, with grade retained. No `verifiable=true`,
  photo, sound, genus, species, or wild-only requirement is added.
- Observation licensing/attribution retained independently of media availability.
- Uploaded through **December 1, 2026 UTC**, represented by the logical exclusive
  end `2026-12-02T00:00:00Z`. This is an upload cutoff; preserve actual sighting
  date, time, original date string, and timezone separately. There is no lower
  sighting-date limit. Do not carry the old `d1=2023-01-02`/`d2=2026-04-01` bounds.
- Export the configured identity, date/time, observer, public-coordinate,
  quality/license, and taxonomy columns. Do not download media. Image/sound URLs,
  descriptions, private fields, and other unneeded columns can be omitted.

Current upstream API code implements `acc_below=30` as a strict `lt` comparison:
[query builder](https://github.com/inaturalist/iNaturalistAPI/blob/main/lib/models/observation_query_builder.js).
The standard exporter permits at most 200,000 records and one active export per
user: [export implementation](https://github.com/inaturalist/inaturalist/blob/main/app/models/observations_export_flow_task.rb).

## Direct iNaturalist coverage and size

Count-only requests on December 9, using the above selection and upload cutoff:

| Quality grade | Matching observations |
| ------------- | --------------------: |
| Research      |            43,210,861 |
| Needs ID      |            29,429,726 |
| Casual        |             5,175,297 |
| **Total**     |        **77,815,885** |

The complete daily upload histogram reconciles to the national count. The grade
counts were requested separately and sum to one fewer record, consistent with
changes during retrieval. There are 582,865 matching observations without either photos or sounds.
About 12.57 million matching uploads are newer than the existing archive's
creation cutoff. About 4.87 million older matching uploads have been updated
since then. These are retrieval-time counts, subject to change.

**Do not subtract 27.1 million from 77.8 million and label the difference exact
missing observations.** Licenses, identifications, grades, locations, privacy,
deletions, and eligibility change. The exact overlap requires joining direct
records to the existing lake by iNaturalist observation ID.

Exporting only today's non-Research records would leave stale or missing
Research-grade records. A complete direct all-grade pass gives one reliable
canonical source; the existing GBIF lake can seed coverage while it runs and
provide reconciliation checks. Keep both provenances but count each ID once.

## Planned exports

The generated queue has **483 jobs** covering the historical upload range,
with a target of 180,000 records per job and a largest estimated job of 179,970.
Even perfect packing at the 200,000 hard limit would require at least 390
exports for this selection.

Downloadable/reviewable queue:
[483 planned exports](data/inat-us-export-jobs-20261209.csv).
The full generated JSON, API count receipts, SQL, and resumable count cache are
under `.netlify/biodiversity-audit/`.

The recommended partitions are **nationwide upload-date windows**, sized from
the daily creation histogram. This avoids county maintenance, state-border
overlap, and country observations not assigned to a state. Geographic
partitioning remains possible, but is not needed to keep these jobs under the
limit. Imported state coverage is still a required national completion check.

First window covers uploads through March 30, 2015 (179,839 estimated records).
The last covers November 29 through December 1, 2026 (86,593 estimated records).
The intervening dates are contiguous. Use explicit UTC timestamp query bounds,
including the right endpoint conservatively; assign imported records to their
logical half-open range. This avoids subsecond gaps and calendar-date timezone
ambiguity. Query endpoint overlap is removed by range validation and ID deduplication.

The CSV provides an export-page link and a separate exact `export_query_text`.
**Paste that text into Create a query, press Tab and wait for the preview.**
The exporter rebuilds URL filters on initial load and drops advanced
`created_d1`/`created_d2` parameters; do not rely on a prefilled URL or change the
filter widgets after pasting. This was confirmed during the December 9 pilot:
the URL initially showed an oversized nationwide query, while pasting the exact
query restored the expected approximately 86,600-record preview. The
runner/operator must also select the columns recorded in the policy. A subsequent
attempt to change columns dropped those dates again, and re-pasting did not
reliably resolve the submission error. The creation-date query is valid (the
first ZIP proves it), but its export UI transport is not yet dependable enough
for an unattended run. The links and text do not create or start an export.
The queue states are all `planned`, not downloaded or verified.

## Execution and reconciliation work still to implement

1. Create a durable one-at-a-time runner with states `planned`, `counted`,
   `exporting`, `downloaded`, `verified`, `imported`, and `reconciled`. Recount
   immediately before export and split if the count exceeds the 180,000 target.
   Respect the one-active-export restriction; use supported authenticated export
   access and checkpoints rather than downloading the country through API pages.
2. Bank each completed archive and README with query, selected columns,
   export/retrieval times, hash, byte size, row count, and logical date range.
   Parse CSV correctly, including quoted multiline fields. Keep completed work
   when authentication expires or the laptop sleeps.
3. Stream batches into partitioned Parquet, validating strict accuracy, public
   privacy, coordinates, dates, numeric IDs and UUIDs. Retain unknown/high-rank
   taxa as activity without inventing species. Keep stable observer IDs as well
   as current usernames. Preserve sighting times/timezones without silently
   manufacturing midnight when only a date is known.
4. Join GBIF records to direct records using `inat:<numeric observation ID>`;
   retain UUID crosswalks and source provenance. Prefer newer direct metadata,
   keep one countable observation, and report exact source overlap. The current
   hybrid builder lacks a complete numeric-ID/UUID crosswalk and is not the
   canonical nationwide merge. Current Gold genus/date filters also need an
   explicit policy for all-grade observations.
5. Capture changes during backfill from a recorded start watermark with overlap
   and checkpoints. Once history is reconciled, catch up through a declared
   completed watermark. A daily new-upload-only fetch misses old sightings
   uploaded late and changes to existing records. Reconciliation must remove
   contributions when records are deleted, become obscured, lose precision,
   or move outside coverage. A query restricted to currently eligible records
   cannot itself discover every record that ceased to be eligible.
6. Build regional fine heat, coarse PMTiles and observer/taxon metadata from the
   reconciled source. Rebuild affected regions/tiles on changes, including the
   old location when an observation moves. Publish a candidate national catalog,
   test dense/rural/AK/HI/border areas, and promote with rollback as with basemaps.

Daily sync volume must be measured separately using updated records, including
seasonal peaks. November's matching new uploads were about 31,000/day on average;
that does not establish summer or changed-record volume. Follow iNaturalist's
[API guidance](https://www.inaturalist.org/pages/api+recommended+practices), and
consider a supported bulk/update arrangement with iNaturalist for a national
mirror. No messages have been sent on the user's behalf.

## Previously banked regional exports

Nine `observations-*.csv.zip` files were found in Downloads, exported March-May 2026. Their README queries and sizes are retained in the audit summary. The most
recent is `observations-729302.csv.zip`, matching the user's pasted query for
place 738 and observation dates January 2, 2023 through April 1, 2026.

Older files differ: some use `verifiable=true`, one uses `acc_below=29`, and some
omit the explicit privacy filters. Reuse them only after validation and ID-based
deduplication. They are overlapping regional archives, not proof of a complete
national baseline or of which records are still current.

## Reproduce the audit and plan

```powershell
# Reads the existing Parquet lake; writes only local ignored reports.
node scripts/audit-us-biodiversity.js

# Full 100 GB original CSV scan; errors are fatal, inputs remain unchanged.
node scripts/audit-us-biodiversity.js --raw

# Count-only public API requests; resumes cached counts, starts no exports.
node scripts/plan-inat-us-exports.js

# Fresh counts instead of the existing count cache.
node scripts/plan-inat-us-exports.js --refresh

node --test scripts/test-inat-export-plan.js
```

Both scripts support `--out`; the local audit also supports `--world`, and the
planner supports `--config`. Defaults are the current local world folder and
the checked-in baseline policy. Preserve original raw data, generated Parquet,
and future banked observation archives outside Git and Netlify app deployment.

Three export/import pilots are now verified; see the
[pilot results](inat-export-pilot.md). Their metadata compression rates suggest
roughly 9.5 GB of banked ZIPs and 6.1 GB of Parquet for the audited baseline.
The two timed cases project roughly 5-12 days of continuous serial exporting,
before interruptions or changing queue load. These estimates do not include
taxonomy hydration, generated heat/tiles, backups or retained versions.
Reliable authenticated submission and reconciliation still need implementation;
the 483-job plan has not been launched. The laptop had about 40.9 GB free at
the start of this audit, so retain uncompressed working CSV one batch at a time.
