# U.S. elevation for GridWild 3D

This is a proposed static R2 release. The planner has no upload command. There is no Worker, new Netlify function, or change to the basemap or heat datasets.

## Coverage and budget

Use the [Mapzen Terrarium PNG dataset on AWS](https://registry.opendata.aws/terrain-tiles/) as the build input. The browser needs only GridWild assets for detailed relief. Current Here and HUD fallback elevation comes from Copernicus GLO-90 via the existing Netlify get-elevation function and Open-Meteo. Survey Designer falls back to the existing local elevation cache.

Run `node scripts/plan-terrain-r2.js` to reproduce the inventory. It scans the basemap boundary in `config/usa-geofabrik.geojson`, including Alaska, both sides of the date line and Hawaii. It includes intersecting tiles and a one-tile buffer for neighboring terrain, so coverage extends offshore and across borders. Some of the tiles are entirely water. These are planned keys, not a check of every source object.

| Level | Use | Planned PNGs | Mean bytes sampled | Estimated decimal GB |
| --- | --- | ---: | ---: | ---: |
| 13 | Local slopes, about 15 m pixel spacing at DC | 2,682,296 | 49,854 | 133.7 |
| 11 | Outer terrain and distant profiles | 170,830 | 79,203 | 13.5 |
| Total | | 2,853,126 | | 147.3 |

Pixel spacing varies with latitude. It does not guarantee native survey accuracy. `node scripts/plan-terrain-r2.js --sample --large` makes 192 evenly spaced public HEAD requests per level in row order. The smaller 48-per-level sample estimated 114 GB. Use 150–200 GB for planning and measure bytes again during the pilot. This range is a working allowance, not a hard bound.

Using [Cloudflare R2 Standard pricing](https://developers.cloudflare.com/r2/pricing/) before any remaining account-wide free allowance, taxes or other GridWild usage:

- Monthly storage of 150–200 GB would be $2.25–$3.00 at $0.015 per GB-month, or $2.78–$3.70 at $0.0185. Existing pre-2027 pay-as-you-go subscriptions change rates on March 15, 2027. Check the actual account rate before release.
- One PUT per PNG and one index come to roughly $9–$13.50 in one month, depending on how much of the shared million free Class A requests remains. This assumes a clean pass and rounding to million-request units. Retries, listing, other traffic and billing boundaries affect the actual bill.
- At 1,000 outings per month in new locations, eight tiles and an index per outing give 9,000 reads before edge hits. A longer outing could use more tiles. The account includes 10 million free Class B operations per month, then $0.36 per million, rounded up. R2 internet egress is free. Normal tile reads bypass Netlify. Budget separately for the machine and network doing the initial transfer, any non-R2 services, and the original fallback.
- A streaming copy through a laptop would transfer roughly 147 GB down and 147 GB up. At 10 successful objects/s the job takes about 79 hours, at 25/s about 32 hours. These are throughput scenarios. Measure the bottleneck before choosing the machine or concurrency.

## Proposed release

1. Confirm source redistribution terms and [Mapzen source credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), including coastal and international border data. Carry the required notices with the release and make them accessible from the app.
2. Pilot isolated R2 keys for DC, steep Rockies, coastal Florida, Hawaii and the Aleutians. Test the actual custom domain from GridWild for CORS, cache headers, edge hits, byte-for-byte PNG integrity and decode. Disable any image rewriting or lossy conversion for elevation. Test a real phone at an edge between tiles and in airplane mode. Measure success rate, throughput and average size. Recalculate costs before scaling.
3. For the approved release, stream each original `terrarium/{z}/{x}/{y}.png` to `terrain/us-v1/terrarium/{z}/{x}/{y}.png` in the existing assets bucket. Use bounded concurrency, validate 256-square lossless RGB PNGs up to 256 KiB and store image/png with long immutable caching. Record key, source, bytes, checksum and verified upload in a local resumable journal. Retry transient errors with bounded backoff. Resume skipped work from the journal and reconcile with paginated object listings. Avoid per-file R2 existence checks. Do not stage a national copy on disk.
4. Resolve missing objects or explicitly omit them from coverage. Compare inventory, sizes, checksums and spot checks through the CDN. Only after verifying the entire index, publish `terrain/us-v1/coverage.json` as UTF-8 application/json. `node scripts/plan-terrain-r2.js --manifest` prints the complete planned index (63,655 bytes). Rows are keyed by zoom then Y, with inclusive X start/end pairs. Do not publish a partial pilot under the final index URL. A cached release is immutable, so change the version prefix and client cache namespace for future replacements.
5. Deploy the client separately after validation. To bypass detail, turn off **Detailed 3D terrain** in Layer Controls or append `?relief3d=off` to the URL. Revert the terrain commit for a site-wide rollback. Leave the old cache and objects in place during validation. Removing an already cached index alone cannot recall a release.

## Client limits and checks

Here, the full-screen HUD and Survey Designer share up to four near and four regional tiles per view. One request runs at a time. Cache Storage holds 48 PNGs plus the index, with 16 decoded arrays in memory. The daily budget reserves up to 12 tile downloads of 256 KiB each per browser profile per UTC day. Aborts count. Index, headers, the original service and other map layers are separate. Clearing site storage resets this budget. Offline and data-saver sessions can reuse stored tiles. A missing index backs off for 30 minutes. The app uses the previous terrain when no complete level is available.

- Run `node scripts/test-here-relief.js` for coverage, seam math, decoding and limits.
- With the existing walking simulator Chrome and playwright-core setup, run `node scripts/test-here-3d-browser.js --webgl --relief-tiles` for a simulated CDN, switch, offline reload and missing index. Add `--dem-sample` to have the test harness read real public tiles.
- Run `node scripts/test-here-3d-browser.js --terrain --relief --webgl` for paired simulated hills. Omit `--webgl` to test SVG. This measures desktop Chrome redraws at a mobile viewport. Measure actual phone battery and sustained walking separately.
