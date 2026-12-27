# U.S. elevation for GridWild 3D

Both the [one-metre pilot](https://assets.gridwild.com/terrain/pilot-m1-v1/coverage.json) and the original PNG pilot are in `gridwild-assets`. The grouped nationwide upload passed R2 inventory verification on December 27, 2026. It contains 2,853,126 tiles in 715,147 groups totaling 17,795,008,385 bytes. The [national coverage index](https://assets.gridwild.com/terrain/us-m1-g2-v1/coverage.json) is published and verified through the CDN. The planner is read-only, and the separate uploader cannot publish the national coverage index. No Worker or new Netlify function is needed.

Run `node scripts/test-terrain-pilot-browser.js --national` to sample the published release and check offline reuse. Run `node scripts/test-here-3d-browser.js --webgl --relief-tiles --groups --dem-us` for the integrated 3D views.

## Local nationwide inspection

Run `node scripts/walk-simulator/server.js` and open [Yosemite](http://localhost:8891/?terrainUS=1&sky=day&walkSite=yosemite), [Rock Creek](http://localhost:8891/?terrainUS=1&sky=day&walkSite=creek) or [San Francisco](http://localhost:8891/?terrainUS=1&sky=day&walkSite=sf). The simulator generates the index in memory from the national inventory and proxies read-only requests for covered groups to the existing CDN. No publication or account credentials are required.

Expand **Sim. GPS · US** in full-screen 3D to check the elevation at the camera focus. Compare by switching **Detailed 3D terrain** off and on in Layer Controls. The preview uses a separate local cache and the same 12-group daily download limit. The three starting views together used ten groups in testing. Uncached sites may fall back to standard terrain after the limit. The `sky=day` option only changes lighting.

## National 2×2 layout

The [grouped pilot](https://assets.gridwild.com/terrain/pilot-m1-g2-v1/coverage.json) and national staging use `--groups`, which includes one-metre compression. The national journal is `.netlify/terrain/us-m1-g2-v1.sqlite`. Keep it separate from the earlier individual-tile checkpoint. Use `?relief3d=single` to select the previous individual one-metre release.

- The national inventory contains 715,147 groups covering 2,853,126 source tiles. The index still describes individual tiles. Each group key uses the original zoom and the floor of each tile coordinate divided by two. Its 20-byte header contains ASCII GWG1 and four little-endian uint32 lengths in NW, NE, SW, SE order, followed by the corresponding GWH1 streams. Zero length means outside coverage. No extra padding is downloaded at the national boundary.
- Grouping saves about 75% of R2 writes. The original AWS reads and one-metre precision are unchanged. The 90-tile pilot used 40 groups, adding 800 bytes. Full national groups may include more neighbouring tiles than the pilot. Across five initial views, full groups would take about 269 KB on average against 137 KB for individual tiles, with 17 requests in place of 32. The client caches the whole group and decodes requested members on demand.
- National trial batches of 250 groups each processed about 67, 92 and 107 source tiles per second at 8, 12 and 16 transfers. These were different portions of early regional coverage. Use actual sustained rates for completion estimates. For long national runs, network failures retry with increasing delays up to two minutes, for up to 30 retries. Data integrity errors stop the run.

## One-metre terrain

Use `--metres` without `--groups` for the previous individual one-metre format. Omitting both selects the original PNG tools. Pilot keys, SQLite journals, indexes and phone caches are separate. The app prefers one-metre terrain. Use `?relief3d=png` for the old PNG path or `?relief3d=off` for the classic terrain. Browsers without DecompressionStream take the PNG path. If the selected release is absent, the existing elevation fallback applies.

| Format | Five-site total | Projected U.S. size | Median decode | 95th percentile decode |
| --- | ---: | ---: | ---: | ---: |
| Original PNG | 9.27 MB | 147.3 GB | 6.6 ms | 11.1 ms |
| 10 cm (comparison only) | 3.38 MB | 37.3 GB | 6.4 ms | 9.6 ms |
| 1 m | 1.79 MB | 18.8 GB | 5.8 ms | 7.9 ms |

The U.S. projection weights 192 source tiles per zoom by inventory count. Source downloads still use the full PNGs, and each output tile still takes one PUT. Only storage and outgoing tile size shrink. The 90-tile compressed pilot took 7.5 seconds with four transfers, too short for a sustained throughput prediction. All 91 files passed the public verification.

Sampling preserves all 256 x 256 source positions. Each z13 sample interval spans 3.13 fine GridWild squares. The renderer uses shared corners and interpolated elevations for intermediate positions. Storing every fine corner would require about 9.8 times as many values. Elevations round to the nearest metre before prediction. The maximum added sample error was 0.5 m across 474 tiles. This is separate from the source's native accuracy.

Each binary starts with ASCII GWH1 and a little-endian uint32 giving units per metre (1 in this release). The remaining bytes are a gzip stream of signed, zigzag-encoded base-128 residuals in row order. The predictor is left plus above minus upper left, with absent neighbours equal to zero. The file itself is application/octet-stream with no HTTP Content-Encoding. Never reuse an immutable prefix after changing the output bytes.

Run `node scripts/test-here-3d-browser.js --webgl --compare-elevation` to reproduce paired decoding and camera checks. Set GW_TERRAIN_PREVIEW to an output path prefix for screenshots. The benchmark used desktop Chrome at a 390 x 844 phone viewport with 96 warm local-blob decodes per format. In the bare terrain previews, the 95th percentile of projected visible corner shifts was 0.50–0.78 CSS pixels for 1 m and 0.04–0.07 for 10 cm depending on the site. Small shading differences remain visible. Test sustained walking on Android separately.

## Original PNG coverage and budget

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

## Original PNG pilot results

The [public pilot index](https://assets.gridwild.com/terrain/pilot-v1/coverage.json) covers a 3 by 3 block at each zoom per site. The phone-sized Chrome test used separate clean browser profiles for each site and measured the following values across an 80-cell-wide sample. The elevation results describe the dataset, without independent survey verification.

| Site | Initial tile requests | Center elevation | Local elevation range |
| --- | ---: | ---: | ---: |
| DC | 8 | 59.0 m | 15.3 m |
| Boulder foothills | 6 | 1,962.4 m | 204.4 m |
| Key Largo | 6 | 0.9 m | 10.7 m |
| Mauna Kea | 6 | 4,141.2 m | 142.1 m |
| Adak, Aleutians | 6 | 7.6 m | 4.4 m |

The first process stopped after 12 tiles. The second skipped those 12 and uploaded the remaining 78. The two transfer loops took 6.58 seconds combined with four parallel transfers. That short burst implies about 58 hours for the whole country at a steady 13.7 tiles per second. Source throttling, sleep, retries and sustained upload speed can change this substantially.

- The 45 regional tiles used 4,977,380 bytes and 45 local tiles used 4,291,043 bytes. These five intentionally selected areas include steep slopes. Applying their means by zoom nationwide would give 275 GB, a higher planning scenario than the wider geographic sample. Measure again early in a national run.
- All 90 stored tiles matched the journal by size and ETag. All 91 public files matched SHA-256, CORS and cache checks. The warm run returned 91 edge hits and another 10 same-origin repeats hit. The apex and www origins cached separately.
- Browser checks sampled the ground on both sides of a tile edge at each site. The DC simulator exercised the Here panel, 3D HUD, survey scene, layer toggle, offline tile reuse and fallback on a missing index. Physical Android testing is still pending.

## Operating the uploader

Use the repository's Node 25 environment with built-in SQLite and the existing R2 configuration in .env. Keep the SQLite files under the ignored `.netlify/terrain/` folder. The journal binds the source, bucket, prefix and coverage. Retain it when moving machines, with the process stopped.

- `node scripts/upload-terrain-r2.js --groups` prints the pilot inventory. Add `--stage-us` for the national inventory. Neither command writes to R2 by default.
- `node scripts/upload-terrain-r2.js --groups --upload --limit 12` copies at most 12 outstanding pilot groups. `node scripts/upload-terrain-r2.js --groups --upload --verify` resumes the pilot, lists the result, creates its index only after the inventory matches and verifies public responses. Use `--groups --verify` to check it without writing.
- Start or resume the grouped transfer with `node scripts/upload-terrain-r2.js --groups --stage-us --jobs 16 --upload --verify` after confirming a copy is not running. Interrupt with Ctrl+C to let active transfers finish. Repeat with the same release to resume. National verification with `--groups --stage-us --verify` compares the paginated listing against every local entry. It does not publish the index.
- Each write uses a create-only precondition. An interrupted write that reached R2 is accepted on resume only after a matching HEAD check. A conflict or exhausted retry budget ends the run. Inspect the failing key and error before resuming. Never publish an incomplete inventory.
- Run `npm run test:terrain-upload` offline for uploader tests. With playwright-core configured, `node scripts/test-terrain-pilot-browser.js --groups` checks CORS, decoding and seams across the five sites. `node scripts/test-here-3d-browser.js --webgl --relief-tiles --dem-pilot --groups` tests the integrated interface against the pilot.

## National release checklist

1. Confirm source redistribution terms and [Mapzen source credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), including coastal and international border data. Carry the required notices with the release and make them accessible from the app.
2. Keep image rewriting and lossy conversion disabled for elevation. Confirm the pilot on a real phone at a tile boundary and in airplane mode. Review estimated transfer costs before scaling.
3. For the approved release, combine original `terrarium/{z}/{x}/{y}.png` tiles in `terrain/us-m1-g2-v1/groups/{z}/{groupX}/{groupY}.bin` in the existing assets bucket. Use bounded concurrency, validate 256-square lossless RGB PNGs up to 256 KiB and store application/octet-stream with long immutable caching. Record key, source, bytes, checksum and verified upload in a local resumable journal. Retry transient errors with bounded backoff. Resume skipped work from the journal and reconcile with paginated object listings. Avoid per-file R2 existence checks. Do not stage a national copy on disk.
4. Resolve missing objects or explicitly omit them from coverage. Compare inventory, sizes, checksums and spot checks through the CDN. Only after verifying the entire index, publish `terrain/us-m1-g2-v1/coverage.json` as UTF-8 application/json. `node scripts/plan-terrain-r2.js --groups --manifest` prints the complete planned index. Rows are keyed by zoom then Y, with inclusive X start/end pairs. Do not publish a partial pilot under the final index URL. A cached release is immutable, so change the version prefix and client cache namespace for future replacements.
5. Deploy the client separately after validation. To bypass detail, turn off **Detailed 3D terrain** in Layer Controls or append `?relief3d=off` to the URL. Revert the terrain commit for a site-wide rollback. Leave the old cache and objects in place during validation. Removing an already cached index alone cannot recall a release.

## Client limits and checks

Here, the full-screen HUD and Survey Designer share up to four near and four regional tiles per view. One request runs at a time. Cache Storage holds 48 compressed groups plus the index, with up to eight recent groups and 16 decoded tile arrays in memory. The daily budget reserves up to 12 group downloads of 256 KiB each per browser profile per UTC day. Aborts count. Index, headers, the original service and other map layers are separate. Clearing site storage resets this budget. Offline and data-saver sessions can reuse stored tiles. A missing index backs off for 30 minutes. The app uses the previous terrain when no complete level is available.

- Run `node scripts/test-here-relief.js` for coverage, seam math, decoding and limits.
- With the existing walking simulator Chrome and playwright-core setup, run `node scripts/test-here-3d-browser.js --webgl --relief-tiles` for a simulated CDN, switch, offline reload and missing index. Add `--dem-sample` to have the test harness read real public tiles.
- Run `node scripts/test-here-3d-browser.js --terrain --relief --webgl` for paired simulated hills. Omit `--webgl` to test SVG. This measures desktop Chrome redraws at a mobile viewport. Measure actual phone battery and sustained walking separately.
