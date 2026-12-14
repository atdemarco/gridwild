# iNaturalist export timing pilot

Started December 9, 2026. This pilot measures current CSV exports, local banking,
and validation before committing to the nationwide backfill. No heat data has
been published and no media files are downloaded.

Browser automation could not initialize in this chat. The user operates the
signed-in export page; the agent records status reports and validates downloaded
ZIPs. Generation and readiness times are approximate because submission and
completion were reported by the user, rather than measured by a continuously
polled export job.

## First completed nationwide export

Query, pasted directly into **Create a query**, then applied by pressing Tab:

```text
quality_grade=any&identifications=any&geoprivacy=open&taxon_geoprivacy=open&place_id=1&acc_below=30&created_d1=2026-11-29T00:00:00Z&created_d2=2026-12-02T00:00:00Z
```

| Measurement                                              |                        Result |
| -------------------------------------------------------- | ----------------------------: |
| Download                                                 | `observations-829872.csv.zip` |
| Unique observations                                      |                        86,593 |
| Research / Needs ID / Casual                             |       38,133 / 43,261 / 5,199 |
| ZIP bytes                                                |                    10,470,394 |
| Uncompressed CSV bytes                                   |                    43,855,548 |
| Public-column Parquet bytes                              |                     6,793,972 |
| Initial local banking, validation and Parquet conversion |                  3.64 seconds |
| Checksum-verified resume and revalidation                |                  2.11 seconds |
| Submission observed                                      |                  17:07:59 UTC |
| CSV generation timestamp in README                       |                  17:16:35 UTC |
| Approximate elapsed time to CSV creation                 |          8 minutes 36 seconds |
| Download readiness reported                              |                  17:19:40 UTC |
| Approximate observed elapsed time to readiness           |         11 minutes 41 seconds |

The README is written after CSV generation and before ZIP creation, according to
the upstream exporter. It is not the exact final download-ready timestamp. The
readiness observation also includes an unknown amount of manual checking delay.

Validation found:

- The archive query matches the planned job, including both creation-date bounds.
- Exactly 86,593 distinct numeric IDs; no duplicates or out-of-window rows.
- All records have public open coordinates and known uncertainty strictly below
  30 m; none has exactly 30 m, unknown accuracy, or obscured coordinates.
- CSV timestamps with explicit offsets or `UTC` are parsed before applying UTC
  date boundaries. Original strings and sighting timezone fields are retained.
- The staged Parquet contains the same number of eligible records, and excludes
  private-coordinate, media-URL and other unused columns.
- ZIP, extracted CSV and Parquet SHA-256 checksums were recorded. Re-running
  banking reused the archive and validated the resulting Parquet.

Raw archives, extracted CSVs, Parquet and detailed receipts are under
`.netlify/inat-export-pilot/bank/`, keyed by archive SHA-256. The pilot status and
timing observations are in `.netlify/inat-export-pilot/pilot.json`.

## Second completed nationwide export

The built-in observation-date query succeeded:

```text
quality_grade=any&identifications=any&geoprivacy=open&taxon_geoprivacy=open&place_id=1&acc_below=30&d1=2026-11-29&d2=2026-12-01
```

| Measurement                                                      |                               Result |
| ---------------------------------------------------------------- | -----------------------------------: |
| Download                                                         |        `observations-829902.csv.zip` |
| Unique raw observations                                          |                               56,049 |
| Preflight count                                                  |                               56,046 |
| Accepted into the December 1 upload-cutoff baseline              |                               43,734 |
| Uploaded after the cutoff, retained in the raw bank for catch-up |                               12,315 |
| ZIP bytes                                                        |                            6,737,527 |
| Uncompressed CSV bytes                                           |                           28,308,872 |
| Baseline public-column Parquet bytes                             |                            3,509,910 |
| Local banking, validation and Parquet conversion                 |                         2.73 seconds |
| CSV generation timestamp in README                               | 17:42:46 UTC / 12:42:46 p.m. Eastern |

All raw rows have distinct IDs, public open coordinates, known uncertainty below
30 m, and observation dates in the requested range. The three-record increase
from preflight is consistent with a live source. The excluded rows are solely
uploads after the baseline cutoff, not invalid locations; they remain in the
banked ZIP for the later catch-up phase.

The user reported this export already running at 17:37:55 UTC; its exact
submission time is unknown. CSV creation occurred about 4 minutes 51 seconds
after that report, which is a lower bound on generation duration. The user
stepped away before downloading, so download arrival is not used as generation
time. The README is written before ZIP completion, as in the first pilot.

The CSV has 39 columns: `sound_url` is absent but `image_url` remains present.
No images were downloaded, and image URLs are omitted from the public-column
Parquet. This was not a controlled test of removing both media URL columns.

### Identity reconciliation across the two pilots

- All 43,734 accepted records from the second pilot already occur in the first.
- The combined baseline therefore contains **86,593 unique IDs**, not 130,327.
- Shared numeric IDs have matching UUIDs, with zero UUID mismatches.
- Four shared IDs have different taxon IDs or quality grades between exports.
  Reconciliation must retain newer metadata rather than simply skip seen IDs.

Aggregate evidence: [pilot comparison](data/inat-export-pilot-comparison-20261209.json).
Detailed receipts and both immutable ZIPs remain under `.netlify/inat-export-pilot/`.

### Reconciliation against the existing GBIF lake

An additional exact-ID join used the already-downloaded regional export
`observations-729246.csv.zip` (May 10), after the same public-coordinate and
strict `<30 m` validation, against US records in the existing filtered GBIF lake:

| Measurement                                           | Records |
| ----------------------------------------------------- | ------: |
| Accepted observations in the regional reference       | 197,231 |
| Exact observation IDs shared with GBIF                |  91,966 |
| Duplicate GBIF rows among those matched IDs           |       0 |
| Reference IDs absent from that filtered GBIF snapshot | 105,265 |

This confirms that source overlap can be matched directly by numeric iNaturalist
observation ID. Counting both copies of the shared observations would inflate
the merged heat. The unmatched count is specific to this regional sample and
the old GBIF snapshot, not an estimate of nationwide missing records. The
regional archive is useful for reconciliation tests but does not measure
current export generation time.

Evidence: [GBIF overlap check](data/inat-gbif-overlap-pilot-20261209.json).

Within that accepted reference, 116,135 records are Research Grade. Of those,
91,966 match the old filtered GBIF lake and **24,169 do not**. This is a regional
comparison against an April 27 snapshot; the causes of the missing IDs have not
been separated. It demonstrates why excluding every Research Grade record from
direct exports would leave gaps with the current local GBIF copy. A more
efficient baseline can refresh GBIF, export Needs ID/Casual separately, and
fill remaining Research Grade licensing/freshness gaps with overlapping change
capture. It must still account for grade changes during the backfill.

## Issues caught by the pilot

**The export page drops advanced date parameters from links.** Its initialization
rebuilds the search from visible widgets, omitting `created_d1` and `created_d2`.
The first prefilled link therefore displayed an oversized nationwide query.
Pasting the exact query into the text box and pressing Tab restored the expected
86,600-record preview. The nationwide queue now provides `export_query_text`
separately from the export-page URL. Changing columns on the second attempt also
dropped the advanced date limits. Re-pasting afterward did not reliably fix the
submission error, so the creation-date UI workflow is still unverified for
unattended use. Do not assume the API count proves the form has retained its
filters. Those failed creation-date retries did not start another export; the
subsequent observation-date query produced the successful second ZIP above.

**CSV timestamps need explicit formats.** Historical exports contained both
`2023-01-02 14:30:51 +0100` and `2022-09-16 22:31:59 UTC`. A generic timestamp cast
was slow and could fail on the first format. The importer now parses the known
numeric-offset, UTC, and ISO forms explicitly. A fixture verifies time-zone
boundary handling, strict precision, privacy exclusions, quoted multiline CSV,
public-only Parquet columns, and checksum-preserving resume.

Upstream references:
[export-page JavaScript](https://github.com/inaturalist/inaturalist/blob/main/app/assets/javascripts/observations/export.js),
[CSV export implementation](https://github.com/inaturalist/inaturalist/blob/main/app/models/observations_export_flow_task.rb).

## Third completed nationwide export

All three planned pilots are complete and verified. The larger pilot used
built-in observation-date controls for May 5-7:

```text
quality_grade=any&identifications=any&geoprivacy=open&taxon_geoprivacy=open&place_id=1&acc_below=30&d1=2026-05-05&d2=2026-05-07
```

| Measurement                                               |                 Larger-pilot result |
| --------------------------------------------------------- | ----------------------------------: |
| Download                                                  |       `observations-829934.csv.zip` |
| Preflight / actual raw observations                       |                   159,148 / 159,150 |
| Accepted baseline observations                            |                             158,918 |
| Later uploads retained in raw bank for catch-up           |                                 232 |
| ZIP bytes                                                 |                          19,820,253 |
| Uncompressed CSV bytes                                    |                          80,651,557 |
| Baseline public-column Parquet bytes                      |                          12,541,742 |
| Initial local banking and conversion                      |                        4.42 seconds |
| Start observation                                         | 18:27:56 UTC / 1:27:56 p.m. Eastern |
| CSV creation timestamp                                    | 19:03:03 UTC / 2:03:03 p.m. Eastern |
| Approximate elapsed to CSV creation, including queue wait |            **35 minutes 7 seconds** |

The ZIP passed query, ID, privacy, precision, date-window and checksum checks.
There were no duplicate IDs, unknown accuracies, exactly-30 m values, obscured
coordinates or unparsed creation timestamps. Both `image_url` and `sound_url`
are present in this CSV, so it uses the default 40-column shape. URLs did not
cause any image or sound files to be downloaded.

The observed interval includes queue wait plus CSV generation. Server Queued /
Started timestamps were not captured, so it is not an isolated CPU-processing
duration. ZIP compression and the user's later download are outside this interval.

Because the two observation-date selections include later uploads, the importer
separately enforces the December 1 upload cutoff. Those later rows remain in the
immutable raw ZIPs. Undated observations are outside these two selections; the
full baseline still needs a complete selection.

## Combined pilot and planning implications

The three accepted Parquet inputs contain 289,245 rows. A local canonical merge
now contains **245,448 unique observation IDs**, collapsing 43,797 repeated
contributions. It retains the newest parsed `updated_at`, then the newest source
CSV timestamp, and keeps source provenance. The third export shares 63 IDs with
the first; its other 158,855 accepted IDs add to the pilot's unique coverage.
UUID checks found no conflicting identities. The four identification/grade
changes observed between the first two exports were retained correctly.

The merged pilot is `.netlify/inat-export-pilot/canonical-pilot.parquet`
(22,816,450 bytes). The matching receipt records its hash, input hashes, merge
policy and validation counts. This is a partial historical pilot; it is not a
complete nationwide dataset or a published heat layer. Deletions and subsequent
privacy/eligibility changes still require the planned reconciliation mechanism.

| Planning estimate for the audited 77.8 million records   | Approximate amount |
| -------------------------------------------------------- | -----------------: |
| Banked CSV ZIPs at the pilot compression rates           |             9.5 GB |
| Accepted metadata Parquet at the pilot compression rates |             6.1 GB |
| Uncompressed CSV if all intermediates were retained      |            39.4 GB |
| Continuous serial exports at the two timed pilot rates   |      5.4-11.9 days |

These are extrapolations from small, differing selections. Export durations
include variable queue delays and assume continuous operation. Retries,
authentication interruptions, pauses and changing service load can extend them.
The storage estimates exclude taxonomy hydration, generated heat/tiles,
indexes, retained versions and backups. Process uncompressed CSV one batch at
a time rather than retaining all of it as a required working set.

The successful local path is checksum-protected banking, strict validation,
UTC conversion, ID deduplication and metadata updates. The unresolved part is
reliable authenticated export submission at national scale, particularly the
fragile creation-date form filters. No mass backfill, additional export jobs,
or live data publication was started. The next implementation step is a
checkpointed export transport and import queue, or a supported bulk arrangement,
before attempting hundreds of exports.

## Reuse the banking tool

```powershell
node scripts/bank-inat-export.js --archive C:\Users\ad1470\Downloads\observations-829872.csv.zip --job 0483

# An existing regional archive is useful for local processing tests, but does
# not establish current iNaturalist server generation time.
node scripts/bank-inat-export.js --archive C:\Users\ad1470\Downloads\observations-729302.csv.zip --reference

node --test scripts/test-inat-export-bank.js
```

The tool supports `--out`, `--world` and `--plan`. It uses the existing Windows
`tar.exe` to stream explicitly selected ZIP entries into safe generated paths,
and the existing DuckDB binary for strict CSV validation and Parquet conversion.
It does not submit exports, authenticate, delete source downloads, or change
production data. Incomplete outputs retain distinct partial filenames.

Do not treat one pilot's duration or compression ratio as a guaranteed national
average. Additional cases will help separate observation processing, media URL
overhead, and shared export-queue delays.
