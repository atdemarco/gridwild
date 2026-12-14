# Nationwide heat package and R2 budget — December 13, 2026

**December 14 update:** the [optimized successor](us-heat-coarse-transport-build.md) is complete and passes nationwide CDN/browser validation. It serves a logical **22.67 GB** including reused detailed tiles and metadata, with **11.25 GB** of new objects published. The original 78.19 GB candidate below remains retained; these optimizations do not imply automatic deletion or an already-reduced storage invoice. Production has not switched. The tables below document the original package and its budget assumptions.

The completed national candidate occupies **78,191,113,614 bytes (78.19 decimal GB) in 251,310 objects**. All 2,103 regions are uploaded and verified under the immutable preview prefix. Production has not switched. This replaces the December 10 size projection with measured artifacts; the earlier [estimate and assumptions](data/us-heat-hosting-estimate-20261210.json) remain available for comparison.

The [actual size receipt](data/us-heat-national-size-20261213.json) records the measured totals and component breakdown.

## Actual package

| Component                                      |       Actual bytes | Decimal GB |
| ---------------------------------------------- | -----------------: | ---------: |
| Fine PMTiles                                   |      9,565,352,907 |       9.57 |
| Six coarse scales in PMTiles                   |     66,762,541,126 |      66.76 |
| Compressed spatial metadata bundles            |        670,886,107 |       0.67 |
| Regional taxon, date and observer dictionaries |      1,094,831,964 |       1.09 |
| Regional and national catalogs                 |         97,501,510 |       0.10 |
| **Total**                                      | **78,191,113,614** |  **78.19** |

The fine grid and six coarse scales retain their existing attributes. Duplicate legacy superchunk JSON, heat CSV and the global legacy index are omitted. Sparse metadata bundles combine neighboring 256-cell areas into 512- or 1,024-cell files when size limits allow; dense areas remain separate. The completed release is substantially below the earlier roughly 1.15-million-object fixed-leaf layout. The browser uses regional catalogs and dictionaries and requests only relevant bundles and PMTiles byte ranges.

Raw AWS/GBIF banks and analytical Parquet are outside this served package. No photos were downloaded or included. Source coverage, freshness and unknown dates are described in the [baseline handoff](us-biodiversity-handoff.md).

## Monthly storage

At the current existing-subscription R2 Standard rate, the national candidate alone represents about **$1.20/month gross storage** before account allowances. Cloudflare's announced rate increase would make that approximately **$1.46/month**. These are full-month estimates, not the actual invoice for a partial month. [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

The December 10 read-only inventory found another **46,298,335,105 bytes** in the bucket before this national upload. Assuming that inventory otherwise remains unchanged:

| Retention                            | Estimated bucket storage | Current monthly storage | After existing-subscription rate increase |
| ------------------------------------ | -----------------------: | ----------------------: | ----------------------------------------: |
| Earlier assets + one national copy   |                124.49 GB |                   $1.73 |                                     $2.13 |
| Earlier assets + two national copies |                202.68 GB |                   $2.90 |                                     $3.57 |

Those bucket estimates apply one shared 10 GB storage allowance and round billable units up. Other buckets can consume the same allowance. Existing objects were not deleted, and the account-wide meter was not inspected. A production pointer change reuses this already-uploaded candidate; it does not require another national copy.

R2 Standard is $0.015/GB-month for subscriptions existing before January 1, 2027, increasing to $0.0185 from March 15, 2027. New subscriptions from January 1 use the higher rate immediately. The shared monthly allowances include 10 GB storage, one million Class A operations and ten million Class B operations. [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

## Publishing and serving

This release's **251,310 objects** fit the one-million-write monthly allowance if the account has that much allowance left. The builder also performs object checks and CDN verification; retries add requests. The exact billed operations depend on existing objects, multipart uploads, caching and other account activity. Without any free operations, 251,310 basic PUTs cost about **$1.13** before rounding, with read/verification operations charged separately. This is a request-cost illustration, not a billing-meter measurement. [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

At the selected **1,000 map sessions/month**, 100, 500 or 2,000 origin reads per session imply 0.1, 0.5 or 2 million reads/month. Each fits the shared ten-million-read allowance if available. With no free reads remaining, the rounded Class B charges are approximately $0.36, $0.36 or $0.72. CDN cache hits can reduce R2-origin reads. R2 egress is free. A browser's request count does not directly equal billed origin operations. [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

Those session figures are scenarios. The national browser validation separately records its requests and transferred ranges; it deliberately visits many distant areas and zoom levels and is not a measured typical outing. Mobile download size and response time still matter even where egress is free.

The [December 13 mobile report](data/us-heat-national-validation-20261213.json) passes functional checks, but dense zoomed-out views remain heavy: the San Francisco zoom-11 phase alone accounted for about 95.6 MB of response payloads. Coarse delivery optimization is the remaining rollout gate. This affects phone data and loading time even though R2 bandwidth charges are zero.

For this baseline and modest serving, **$5/month remains a reasonable storage-and-R2-request planning allowance**, not a guaranteed bill. Frequent complete replacement releases change the picture: thirty full uploads of this layout would mean about 7.54 million basic writes per month, before verification and retries. Prefer incremental updates and a bounded retention policy. An incremental publisher is separate work.

## Netlify

These map tiles and metadata are served from the existing R2/CDN origin. They do not add this 78 GB package to Netlify's delivery path. No Netlify production deployment was performed for this build or validation. A later successful production app deployment consumes **15 credits** on credit-based plans; R2-only data updates can avoid another app deployment. Existing app/backend usage remains separate. [Netlify credit billing](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/)

## Reproducing the measurement

The build's immutable local receipts are under `.netlify/usa-biodiversity/national/gridwild_us_inat_usa_20261210_v001/receipts/`. The validation script sums their file sizes and adds the five national catalogs, checking all region, observation and cell totals. It also compares every public national catalog with local bytes.

```powershell
node scripts/build-us-heat-national.js --stage status
node scripts/test-us-heat-national-browser.js
node --test scripts/test-heat-tile-coverage.js scripts/test-us-heat-national.js scripts/test-metadata-bundles.js
```

The browser command uses disposable mobile Chrome, real candidate CDN data and a local account fixture. It writes `validation/actual-package.json` and a success or failure report. It performs no production promotion. The [national build notes](us-heat-national-build.md) describe recovery, source conservation and the separate release step.
