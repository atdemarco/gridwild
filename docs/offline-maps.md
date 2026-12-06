# Offline map areas

Open the connection pill and use **Save quest area** or **Save at map center**.
Quest downloads include the full resolved target plus a 1 km buffer on each side;
the map-center option saves roughly 2 × 2 km. Large or unsupported targets ask you
to save at the map center instead. One area is kept on this device, with a 32 MB
payload limit and at most 400 tiles. Downloads are explicit and can use mobile data.
Wait for **Map ready on this device** before leaving coverage. Interface readiness
and map readiness are separate. **View saved area** returns to its bounds.

The main map and inset Field Map use the same saved vector tiles, with the existing
street/terrain styles, overzoom, roads, water and labels. The highest available
source detail is retained, up to data zoom 15; areas served by the regional overview
are labeled **Regional detail only here**. Zooming in does not manufacture detail.
The panel reports saved size, time and whether the map center is outside coverage.
Heat, separately fetched structure overlays, walking routes, and other areas are
not downloaded. Saved maps do not change GPS capture or quest verification.

Downloads use only GridWild's own public basemap archives at `assets.gridwild.com`.
They do not bulk-download OSM-operated raster tiles. PMTiles byte-range requests
remain network-only; the app decodes just the selected tiles into a dedicated
`gridwild-offline-map` IndexedDB database. The interface service worker, account
drafts, private photos and tokens are not part of this database. Public map areas
are device-wide; no quest titles, account IDs or credentials are stored in them.

The previous area remains intact while a replacement downloads. All tiles and
metadata replace it in one IndexedDB transaction only after every planned tile
request succeeds. Cancel, failed requests, invalid coverage, size limits and failed
writes retain the old area. A version comparison prevents a stale tab overwriting
another tab's replacement or deletion. Other tabs receive a change notification.
Closing GridWild interrupts preparation; incomplete work is never called ready.
Requests have 15-second deadlines and the overall download has a three-minute
deadline. Retry begins a fresh preparation.

Cold startup checks that every expected tile record exists. Stored tile bytes are
hashed and checked as they are read; missing or damaged data removes readiness and
asks for a fresh download. Empty provider tiles are stored explicitly. An offline
cache miss never starts a provider request. A failed manifest fetch can fall back
to the saved area, while reconnection restores the normal online source selection.

GridWild requests persistent browser storage after a successful download when
supported. Browsers can still evict site data; check map readiness before heading
out. **Remove saved map** frees map storage without touching drafts, photos or the
offline interface.

## Checks

- `npm run test:offline-map`: tile coverage, buffers, source selection, limits,
  source allowlist, empty tiles, and online/offline archive behavior.
- `npm run test:offline-map:browser`: actual app, vector rendering, PMTiles parsing,
  IndexedDB transactions, cancel/failure recovery, cold offline restarts, main and
  inset maps, mobile controls, eviction, and removal. All provider data is generated
  locally; it makes no production map changes or iNaturalist submissions.
