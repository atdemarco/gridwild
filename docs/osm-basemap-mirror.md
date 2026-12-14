# OSM Basemap Mirror

This is the dependency-light path for getting roads, parks, labels, water, and
other OSM-derived context onto GridWild's own Cloudflare R2/CDN origin.

Production switched to nationwide USA coverage on December 9, 2026, using
`gridwild_osm_protomaps_usa_v001_20261208`: 275 regional archives totaling
27.1 GB, built from Protomaps v4.15.2 with native detail through zoom 15.
The prior nine-region DC/Virginia build remains available for rollback. This
release changed the R2 manifest pointer without deploying the Netlify app.

The live pointer is <https://assets.gridwild.com/osm/protomaps/shards/current.json>.
Its `manifest.url` identifies the canonical immutable release manifest. For this
release that is `manifest-cdn1.json`: one staged Gulf Coast URL had a broken
cached EOF response even though its private R2 bytes were intact. A fresh asset
URL restored correct range responses without changing the map data. The revised
release passed 825 public byte-range comparisons and 55 deployed-app checks
before promotion. The original unrevised staged manifest was never made live.
The default live URL then passed the same 55 mobile/offline checks without a
candidate-manifest override. Deployment receipts and both browser reports are
retained under `.netlify/usa-deployment/`.

Use a Protomaps basemap PMTiles archive as the source, extract a broad
Mid-Atlantic cutout, then upload the resulting PMTiles archive with the
`pmtiles` CLI. This avoids hotlinking OpenStreetMap-operated raster tile
servers and avoids adding another Node uploader dependency.

References:

- Protomaps basemap downloads: https://docs.protomaps.com/basemaps/downloads
- Protomaps `pmtiles` CLI: https://docs.protomaps.com/pmtiles/cli
- Protomaps cloud storage notes: https://docs.protomaps.com/pmtiles/cloud-storage
- OpenStreetMap tile-use policy: https://operations.osmfoundation.org/policies/tiles/
- OpenStreetMap copyright and attribution: https://www.openstreetmap.org/copyright

## Region

The default region is `mid_atlantic_broad`.

```text
-83.8,35.6,-71.2,42.8
```

That intentionally over-covers the first production footprint: DC, Virginia,
Maryland, Delaware, Pennsylvania, New Jersey, West Virginia, the NYC/Long Island
edge, and nearby North Carolina/Ohio/New York context.

The default `--maxzoom` is `15`, matching the Protomaps planet archive's normal
z0-z15 basemap detail.

## Tools

Install the Protomaps `pmtiles` CLI as a single binary and make it available on
PATH, or set `PMTILES_BIN` to the binary path.

The script does not require `@aws-sdk/client-s3`. For R2 upload it maps the
existing GridWild-style R2 environment variables into the AWS variable names
that the `pmtiles` CLI/go-cloud uploader expects.

```powershell
$env:CLOUDFLARE_ACCOUNT_ID="YOUR_ACCOUNT_ID"
$env:R2_ACCESS_KEY_ID="YOUR_R2_ACCESS_KEY_ID"
$env:R2_SECRET_ACCESS_KEY="YOUR_R2_SECRET_ACCESS_KEY"
$env:GRIDWILD_R2_BUCKET="gridwild-assets"
$env:GRIDWILD_ASSET_PUBLIC_BASE="https://assets.gridwild.com"
```

You can also set a full bucket URL directly:

```powershell
$env:GRIDWILD_PMTILES_BUCKET_URL="s3://gridwild-assets?region=auto&endpoint=https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com&use_path_style=true"
```

## Dry Run

Pick the current Protomaps PMTiles source URL from the Protomaps builds page or
use a local downloaded planet file. URLs may change, so keep the exact source in
your local notes or shell history rather than baking it into app code.

```powershell
$env:GRIDWILD_OSM_BASEMAP_SOURCE="https://SOURCE-PROTOMAPS-BUILD/planet.pmtiles"
npm.cmd run build:osm-basemap -- --dry-run
```

The dry run prints the exact extract command, PMTiles upload command, and a small
manifest upload command.

## Extract

```powershell
npm.cmd run build:osm-basemap -- --source "$env:GRIDWILD_OSM_BASEMAP_SOURCE"
```

By default, output goes outside the repo:

```text
C:\Users\<you>\Desktop\gridwild\osm\basemaps\mid_atlantic_broad\<build_id>\
```

The script writes:

- `<build_id>.pmtiles`
- `manifest.json`

The manifest records the source, bounding box, R2 keys, public URLs, PMTiles
header/metadata, attribution, and rerunnable commands.

## Upload

Upload the PMTiles archive through the `pmtiles` CLI:

```powershell
npm.cmd run build:osm-basemap -- --skip-extract --upload
```

This writes the archive to:

```text
osm/protomaps/mid_atlantic_broad/<build_id>/<build_id>.pmtiles
```

The public URL will be:

```text
https://assets.gridwild.com/osm/protomaps/mid_atlantic_broad/<build_id>/<build_id>.pmtiles
```

`pmtiles upload` is convenient for large PMTiles archives, but it may not set
long-lived object cache metadata. The PMTiles archive URL is build-versioned, so
it should be immutable-cacheable. If the response is missing `Cache-Control`,
upload or replace the PMTiles object with Wrangler:

```powershell
wrangler r2 object put gridwild-assets/osm/protomaps/mid_atlantic_broad/<build_id>/<build_id>.pmtiles --file C:\path\to\<build_id>.pmtiles --content-type application/vnd.pmtiles --cache-control "public, max-age=31536000, immutable"
```

Upload the tiny manifest with Wrangler or the R2 dashboard:

```powershell
wrangler r2 object put gridwild-assets/osm/protomaps/mid_atlantic_broad/<build_id>/manifest.json --file C:\path\to\manifest.json --content-type application/json --cache-control "public, max-age=31536000, immutable"
```

Verify the PMTiles archive is range-friendly and cacheable:

```powershell
curl.exe -I https://assets.gridwild.com/osm/protomaps/mid_atlantic_broad/<build_id>/<build_id>.pmtiles
curl.exe -I -H "Range: bytes=0-16383" https://assets.gridwild.com/osm/protomaps/mid_atlantic_broad/<build_id>/<build_id>.pmtiles
```

The full response should include `Accept-Ranges: bytes`, `Content-Length`, and
`Cache-Control: public, max-age=31536000, immutable`. The range response should
return `206 Partial Content` with `Content-Range`.

## Sharded Production Workflow

The single broad archive is useful as a source artifact, but it is too large and
too easy to serve incorrectly from object storage. The production runtime should
use small named Protomaps PMTiles shards plus a manifest.

Edit the shard coverage file:

```text
config/osm-basemap-shards.mid-atlantic.json
```

Each shard is a named bbox:

```json
{
  "id": "georgetown_dc",
  "label": "Georgetown and DC Core",
  "bbox": [-77.12, 38.86, -76.95, 39.02]
}
```

For future coverage expansion, add more shard entries rather than changing app
code. Keep shard boxes modest, with a little overlap. If a shard grows beyond
Wrangler's upload limit or becomes slow to build, split it into smaller named
boxes.

Dry-run the exact extraction and upload plan:

```powershell
$src = "C:\Users\<you>\Desktop\gridwild\osm\basemaps\mid_atlantic_broad\<source_build>\<source_build>.pmtiles"
npm.cmd run build:osm-basemap-shards -- --source "$src" --dry-run
```

Build one starter shard:

```powershell
npm.cmd run build:osm-basemap-shards -- --source "$src" --only georgetown_dc --verify
```

Upload the selected shard and its manifest to the existing `assets.gridwild.com`
asset host:

```powershell
$env:npm_config_cache="$PWD\.npm-cache"
npm.cmd run build:osm-basemap-shards -- --source "$src" --only georgetown_dc --skip-extract --upload
```

The starter upload writes a versioned preview manifest. Build and verify the full
shard set before using `--upload --publish-current` without `--only` to release it.

The script uploads PMTiles objects as `application/vnd.pmtiles` and JSON manifests
as `application/json`, with immutable cache headers for build-versioned files.
The moving `current.json` pointer uses a short cache. The script uses `wrangler`
if it is installed, otherwise it falls back to `npm exec --package wrangler`.
The public asset host may still apply its own cache policy to JSON responses, so
GridWild cache-busts `current.json` at runtime while leaving build-versioned
manifests and PMTiles archives cacheable.

The important uploaded JSON pointer is:

```text
https://assets.gridwild.com/osm/protomaps/shards/current.json
```

GridWild reads that pointer by default, selects the shard that best covers the
current map view, and only fetches that shard. To test a different manifest
without editing code:

```text
?gwBasemapManifest=https://assets.gridwild.com/osm/protomaps/shards/<build_id>/manifest.json
```

To force a specific PMTiles archive:

```text
?gwBasemapUrl=https://assets.gridwild.com/path/to/archive.pmtiles
```

The old giant Mid-Atlantic archive is now opt-in only:

```text
?gwBasemapLegacy=1
```

Verify every uploaded shard with a range request:

```powershell
curl.exe -sS -D - -o NUL -r 0-16383 https://assets.gridwild.com/osm/protomaps/shards/<build_id>/shards/<shard_id>/<file>.pmtiles
```

Expected signal:

```text
HTTP/1.1 206 Partial Content
Content-Length: 16384
Content-Range: bytes 0-16383/<total bytes>
```

## Nationwide USA Build

The nationwide build uses `config/osm-basemap-usa.json` and the checked-in
Geofabrik USA extraction boundary, retrieved on December 8, 2026 from
<https://download.geofabrik.de/north-america/us.geojson>. This covers the 50
states and DC, including Alaska, Hawaii, and the Aleutians on both sides of the
date line. Territories are outside this build. The boundary includes offshore
and border context; this is not a precise political-border mask.

The pinned source is the December 8, 2026 Protomaps v4.15.2 build. A PMTiles CLI
1.30.3 dry run estimated about 17 GB for the country archive through zoom 15.
Upstream daily builds expire: if the source URL is no longer available, choose
an available v4 build at <https://maps.protomaps.com/builds>, update both source
fields and the build ID, and rerun the estimate before downloading.

Preparation does not upload files or change the live map. Generated files belong
outside Git: use an external drive or `assets/osm_basemap/`, which is ignored.
Allow roughly 40–50 GB for the country source, extracted release files, and free
space. The source stage refuses to start with less than 30 GB available; shard
extraction also keeps a 2 GiB reserve. An interrupted source extraction restarts
that file; completed and verified source/shard files can be reused.

```powershell
$env:PMTILES_BIN = "C:\Users\<you>\bin\pmtiles\pmtiles.exe"
$mapBuildDir = "E:\gridwild\usa-20261208" # Replace with a drive/directory with space.

# Reads indexes only; saves the measured country estimate.
npm.cmd run prepare:us-basemap -- --stage estimate --out-dir "$mapBuildDir"

# Downloads just the USA, then verifies before accepting the complete source.
npm.cmd run prepare:us-basemap -- --stage source --out-dir "$mapBuildDir"

# Uses the local USA index to split dense regions into smaller files.
npm.cmd run prepare:us-basemap -- --stage plan --out-dir "$mapBuildDir"

# Extracts and verifies the proposed release; no upload.
npm.cmd run build:osm-basemap-shards -- --config "$mapBuildDir\shards.config.json" --out-dir "$mapBuildDir\release" --resume --verify
```

The planner makes a country overview through zoom 8 and detailed regional files
for zooms 0–15. Each regional file keeps its lower-zoom context so the existing
single-source offline map package can still zoom out after an offline restart.
The planner checks the highest zoom actually present in each region, skips
regions containing only overview context, and records lower native limits when
appropriate. This prevents clipped boundary context from being mislabeled as
zoom 15 and failing PMTiles verification.
It pads region boundaries, targets 180 MB using a conservative
estimate margin, and the builder rejects actual files above 250 MB. Detailed
files retain native zoom-15 data; GridWild can display them at higher zooms.
The actual storage total, including duplicated overlap, must be checked in the
completed release manifest before uploading. The earlier 25% cost allowance was
a planning assumption, not a measured bound on this layout.

Releases with more than 32 configured shards store identical PMTiles metadata
once at `pmtiles.metadata`, keeping each archive's header beside its shard entry.
This avoids sending the same layer schema hundreds of times to mobile clients.
Archives with differing metadata retain their individual metadata instead.

Planning estimates are cached so an interrupted planning run can continue.
`--resume` reuses completed regional outputs whose source, geometry, zoom range,
and recorded size match, and `--verify` checks their PMTiles indexes again.
New output is first written to `.partial`; failed or oversized files are not
accepted as finished archives. Uploads begin only after all selected files pass
their checks. `--only` cannot be combined with `--publish-current`, preventing a
test subset from replacing national coverage.

Before release, inspect the manifest's total and maximum byte sizes, check
rendering in DC/Maryland, NYC, a rural area, Alaska, Hawaii, and at shard seams at
both overview and close zooms, and test the field minimap and offline downloads.
Then upload to the new build prefix, verify every public URL returns HTTP 206
for byte ranges with suitable CORS/cache headers, and preview using
`?gwBasemapManifest=.../<build_id>/manifest.json`. Changing `current.json` is the
final release step. Keep the previous manifest and its files for rollback.

Run the local build checks with `npm.cmd run test:basemap-build`.

### R2 publication and rollback

Use the existing R2 object credentials (`R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, and `CLOUDFLARE_ACCOUNT_ID` or an R2 endpoint). The
publisher streams files through the existing S3 SDK, with three uploads in
parallel, checksum validation, and reuse of already matching immutable objects.
It never uploads the 17 GB country source. Public manifests omit local paths.

```powershell
npm.cmd run publish:us-basemap -- --stage prepare
npm.cmd run publish:us-basemap -- --stage upload --pilot
npm.cmd run publish:us-basemap -- --stage upload
npm.cmd run publish:us-basemap -- --stage verify
npm.cmd run test:basemap-build:browser -- --manifest assets/osm_basemap/usa-20261208/release/public-manifest.json --remote
npm.cmd run publish:us-basemap -- --stage promote
npm.cmd run test:basemap-build:browser -- --manifest assets/osm_basemap/usa-20261208/release/public-manifest.json --remote --live
```

The prepare step saves the original pointer and ETag locally. Upload also saves
an immutable rollback copy in R2. Verification compares header, middle, and tail
byte ranges from every public archive with local bytes, requiring HTTP 206,
production-origin CORS, and suitable cache headers. The remote browser check uses
the deployed app and real CDN, while fulfilling account/observation API calls
with isolated test fixtures. It covers regional boundaries and a cold offline
restart as well as the sampled cities and rural locations.

Promotion requires matching successful CDN and browser reports and uses a
conditional write against the original pointer's ETag. It stops if another
release changed that pointer. Existing archive files stay available for rollback.
This updates the CDN data without deploying the Netlify application.

```powershell
# Restore the captured pointer if the promoted release has a problem.
npm.cmd run publish:us-basemap -- --stage rollback
```

Deployment reports and rollback files are in `.netlify/usa-deployment/`, and CDN
browser results are in `.netlify/usa-map-browser-cdn/`. Preserve the pre-promotion
report before running the post-promotion check. Use fresh deployment state for a
future release so its rollback baseline is captured from that release's live
pointer. Test publication guards with `npm.cmd run test:basemap-publish`.

After extraction, run the real mobile-rendering checks against the local release:

```powershell
npm.cmd run test:basemap-build:browser -- --manifest "$mapBuildDir\release\manifest.json"
```

This launches disposable headless Chrome, fulfills map range requests from the
local archives, and blocks production data APIs. It checks urban, rural, Alaska,
Hawaii, and Aleutian locations at overview and close zooms. Screenshots and the
request/byte report are saved under `.netlify/usa-map-browser/`. Featureless
natural terrain can legitimately render with one background color at close zoom;
the test still requires loaded, painted tiles and the detailed archive.

## Runtime Wiring

GridWild's main `street` basemap is wired to hosted PMTiles through the locally
vendored `protomaps-leaflet` browser bundle. Normal startup reads the basemap
shard manifest:

```text
https://assets.gridwild.com/osm/protomaps/shards/current.json
```

Use the blank local fallback when debugging or when you want to prove the app is
not touching public raster tile servers:

```text
?gwBasemap=blank
```

Test another PMTiles archive without editing source:

```text
?gwBasemapUrl=https://assets.gridwild.com/path/to/other.pmtiles
```

Keep PMTiles archive URLs queryless. The R2/custom-domain path currently serves
byte ranges correctly for the plain object URL, but query-string variants can
fall back to a full-file `200 OK` response, which breaks Protomaps byte-range
loading.

If `protomaps-leaflet` is unavailable, GridWild now returns a blank local layer
instead of falling back to Carto, OpenTopoMap, or OpenStreetMap raster tiles.

## Runtime Dependencies

The static map runtime is self-hosted by the app:

- Leaflet CSS, JavaScript, and marker images are served from `vendor/leaflet/`.
- Protomaps Leaflet is served from `vendor/protomaps-leaflet/`.
- The heat PMTiles decoder modules are served from `vendor/pmtiles/`.
- Street, terrain, overview, location picker, campaign designer, playlist, and
  party recap maps use the R2-hosted PMTiles basemap or the blank local fallback.

This does not mirror live product APIs. iNaturalist, Nominatim, Overpass,
Open-Meteo, QR image generation, and outbound Google Maps links still need their
own proxy/cache/mirror strategy if the deployment must be fully independent of
third-party runtime services.

## OSM Service Switches

GridWild defaults to not calling public Overpass or Nominatim endpoints. The app
will still render the R2-hosted PMTiles basemap, use cached OSM context when it
exists, and accept typed coordinates in the location picker.

Temporarily allow public OSM APIs for local debugging:

```text
?gwPublicOsm=1
```

Point the browser at your own Overpass/Nominatim-compatible services:

```text
?gwOverpassUrl=https://osm.gridwild.com/api/interpreter
?gwNominatimSearchUrl=https://osm.gridwild.com/search
?gwNominatimReverseUrl=https://osm.gridwild.com/reverse
```

Or configure the same thing before `js/mapinit.js` loads:

```html
<script>
  window.GridWildExternalServices = {
    publicOsmApis: false,
    osm: {
      overpassUrl: "https://osm.gridwild.com/api/interpreter",
      nominatimSearchUrl: "https://osm.gridwild.com/search",
      nominatimReverseUrl: "https://osm.gridwild.com/reverse"
    }
  };
</script>
```
