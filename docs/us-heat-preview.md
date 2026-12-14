# Nationwide biodiversity heat preview — December 10, 2026

The five-area candidate is packaged and staged separately from production. Both live R2 pointers (`builds/current.json` and `osm/protomaps/shards/current.json`) retained the same ETags and SHA-256 hashes before and after staging. No Netlify production deployment was run.

Build: `gridwild_us_inat_pilot_20261210_v001`.

[Candidate asset manifest](https://assets.gridwild.com/previews/gridwild_us_inat_pilot_20261210_v001/manifest.json). This is a data manifest, not an application page. Its regional metadata catalog requires the candidate client code in this checkout; the deployed client has not been updated.

| Preview areas                              | Observations | Occupied fine cells |
| ------------------------------------------ | -----------: | ------------------: |
| Georgetown, DC, and Severna Park, Maryland |      127,753 |              51,261 |
| Golden Gate Park, San Francisco            |       71,870 |              42,141 |
| Anchorage, Alaska                          |        5,962 |               4,336 |
| Honolulu, Hawaii                           |        3,882 |               2,732 |
| **Total**                                  |  **209,467** |         **100,470** |

Each area is a complete aligned 1,024-cell square, preserving whole bins at all six coarse scales. The native fine grid remains 6.096 metres in Mercator coordinates. Fine and coarse PMTiles total 106,777,536 bytes across nine archives. The whole staged package is 369,607,771 bytes in 184 objects, including compatibility files and taxonomy policy data.

Compressed spatial metadata totals 2,248,559 bytes across 78 leaves; the largest leaf is 270,265 bytes. Leaves span 256 fine cells. A small root catalog loads regional manifests and dictionaries on demand. Dictionary IDs are scoped to their region, and observer IDs remain globally distinct. Missing dates have an explicit count; all 74 undated observations in the selection are retained.

## Verification

- All selected fine-cell counts match taxon totals; each taxon's monthly counts plus its unknown-date count equal its total.
- Four focused tests cover regional dictionary separation, concurrent loads, retry after failure, the four-region fetch budget, and packaged count conservation.
- Existing map-release, offline-map and offline-startup checks pass: 34 checks.
- All nine public archives return valid PMTiles v3 headers through HTTP 206 byte ranges with CORS and ETags.
- Disposable Chrome at 390 × 844 passes 20 checks across the five areas: actual basemap and coarse/fine heat painting, vector counts against source cells, cell details, organism filters, correct regional names, observer attribution, and warm metadata reuse. Downloads finish before screenshots are captured.
- No full heat CSV or legacy superchunk fallback was fetched. Only the four visited regional dictionaries loaded. The five-area test route transfers approximately 12 MB including response headers; the largest individual heat range is 1,212,019 bytes. This route includes zooming and filtering and is not a typical-session benchmark.
- No JavaScript exceptions or map/metadata interception errors occurred. The fixture deliberately blocks the external iNaturalist profile request, producing one expected profile-fetch warning. No production account or observation writes were made.

Full receipts, request logs, and screenshots are under `.netlify/usa-biodiversity/pilot/gridwild_us_inat_pilot_20261210_v001/`. A compact result is saved in [the test receipt](data/us-heat-pilot-20261210.json).

## Cost

The build ran locally. The preview uses about 0.370 GB of R2 storage: approximately $0.0055 per month at the current $0.015/GB-month rate, before monthly free allowances and billing rounding. Request charges depend on total account usage. R2 includes 10 GB-month of storage, one million writes and ten million reads each month; egress is free. This is a usage estimate, not a check of the account's bill. [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

Cloudflare has announced a standard-storage increase to $0.0185/GB-month for existing subscriptions on March 15, 2027. The same preview's prorated storage component would be about $0.0068/month at that rate. Nationwide storage is not measured yet; these five areas should not be extrapolated directly to the whole country.

The subsequent [national inventory and hosting estimate](us-heat-hosting-costs.md)
uses all source regions and two additional complete-area calibration builds. It
projects roughly 80 GB for a compact national served release; full national
browser artifacts have not yet been compiled.

## Next packaging work

The coarse archives account for most tile bytes. Before building all national browser assets, restrict redundant coarse geometry/attributes to useful zoom levels, measure a larger dense region, and remove the duplicated legacy compatibility payload from the national release contract. Keep per-region metadata loading and count-conservation checks. Test real region boundaries and a mid-zoom transition before any production promotion.

This candidate inherits the [national baseline's limitations](us-biodiversity-handoff.md): the available AWS/GBIF photo-linked subset, freshness through the November 27 AWS snapshot, and incomplete observation times. No photo images were obtained. It is not yet a complete mirror of native iNaturalist search.

To reproduce:

```powershell
node scripts/build-us-heat-pilot.js
node scripts/assemble-us-heat-pilot.js --compile
node --test scripts/test-us-heat-pilot.js
node scripts/test-us-heat-pilot-browser.js
```

Staging can write only immutable `previews/<build>/...` keys. It has no promotion mode. The compiler requires the existing WSL tippecanoe installation, and the browser check requires disposable Chrome access. Reuse the build ID only when source inputs and generated immutable bytes are unchanged.

The original compatibility preview is retained for comparison. The staging tool
now defaults to the [compact successor](us-heat-compact-packaging.md), which must
be assembled separately. It rejects legacy payloads rather than re-uploading
this original compatibility package.
