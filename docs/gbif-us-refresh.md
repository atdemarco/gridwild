# Nationwide GBIF-feed refresh

Started December 9, 2026. This refresh retrieves iNaturalist's publisher-side
Research Grade Darwin Core archive prepared for GBIF, matching the source of
our April foundation. It is not a GBIF interpreted occurrence download and has
no GBIF download DOI. The live heat pointer is unchanged.

**Current status: nationwide source import complete and verified.** The December 9
evening retry succeeded after the earlier CloudFront HTTP 403 block.
All **23,372,217,302 compressed observation bytes** are banked in 349 checksummed
download chunks. The file size and committed byte count match the ZIP entry.
The download completed at `2026-12-10T00:01:16.647Z` (December 9, 7:01 p.m. EST).

The import finished at `2026-12-10T01:23:34.790Z` (December 9, 8:23 p.m. EST):
**32,500,375 unique eligible observations, covering all 50 states plus DC**.
Its 444 Parquet batches occupy 2,772,690,382 bytes. The full expanded-byte count,
ZIP CRC32, observation-ID uniqueness, state coverage and accuracy checks passed;
retained uncertainty ranges from 0 to 29 m. This verified input has not replaced
the live heat. AWS import and metadata-only photo identity reconciliation are
the next stages of the nationwide candidate build.

Machine-readable checkpoint: [refresh status](data/gbif-us-refresh-20261209.json).

## Source and cutoff

- Dataset: [iNaturalist Research-grade Observations](https://www.gbif.org/dataset/50c9509d-22c7-4a22-a47d-8c48425ef4a7).
- Publisher archive: `https://static.inaturalist.org/observations/gbif-observations-dwca.zip`.
- ETag: `"739ff17fdc2a6caa646e1d44598e1738-5794"`.
- Source publication: November 30, 2026; archive Last-Modified December 5.
- Inclusive upload cutoff: **2026-11-30T23:00:20Z**. This leaves a gap before
  our desired exclusive baseline cutoff, **2026-12-02T00:00:00Z**, for direct
  iNaturalist catch-up.
- Original archive: 30,374,826,777 bytes. The compressed observation entry is
  **23,372,217,302 bytes**. A subsequent identity-reconciliation stage also banked
  the compressed media metadata (6,988,422,634 bytes including its gzip wrapper).
  This contains photo identifiers and attribution, not image files. DNA is omitted.
- Observation entry expands to 118,934,836,147 bytes, but is processed in bounded
  CSV batches rather than saved as one expanded file.

The EML query also has `d1=1600-01-01`, Research Grade, and CC0/CC-BY/CC-BY-NC
source selection. Preserve these source limits when planning direct exports;
this source alone cannot prove completeness for every all-grade observation.
Record contents can change while the publisher assembles the archive. The
import preserves each record's actual license, including any exceptions to
the advertised license selection, and counts those exceptions for review.

## Local storage and checks

Generated files are under ignored `.netlify/gbif-us-refresh/`, outside Git and
Netlify deployment:

- `source.json`, `eml.xml`, `meta.xml`: source identity, ZIP64 directory and metadata.
- `observations.csv.deflate`, `download.json`: compressed observation entry,
  pinned to the ETag with checked byte ranges and resumable per-chunk SHA-256s.
- `parquet/`: public US records with a known, finite uncertainty **0 <= m < 30**,
  valid map coordinates, and membership in the 50 states plus DC. Records with
  nonempty `informationWithheld` are conservatively excluded. There is no media,
  species, genus, or wild-only requirement.
- `build.json`: resumable batch checksums and selection counts. A `completed_at`
  field is written only after the source's expanded-byte count and ZIP CRC32
  match and the final national ID uniqueness/count/state checks pass.

Each scratch CSV is removed only after its corresponding Parquet and receipt
are saved. Native observation IDs, canonical URLs, observation dates/times,
observer attribution, licenses and taxonomy are retained. UUID and per-record
creation time are absent from this publisher feed and remain null; they are
not inferred from observation date or GBIF IDs.

No April source data is overwritten or deleted. This is a new candidate input,
not an app or heat-layer deployment.

## Commands

```powershell
node scripts/refresh-gbif-us.js --inspect
node scripts/refresh-gbif-us.js --download
node scripts/refresh-gbif-us.js --build
node --test scripts/test-gbif-us-refresh.js
```

The optional `--build --follow-download` can consume only committed downloaded
chunks while the transfer continues. All entry bytes and CRC32 must still pass
before the build is accepted. A stopped job resumes its saved checksums. A new
archive version must use a separate `--root` directory; it cannot overwrite an
already banked snapshot.

After verification, compare the new eligible IDs against the old lake and the
direct-export reference to quantify remaining Research Grade gaps. Replan the
direct iNaturalist lookback only after that reconciliation.
