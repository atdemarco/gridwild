# Paths prototype

## Try it

Run `npm run dev:walk` if the simulator is stopped. Open [the simulator](http://localhost:8891/), refresh and turn on **Layer Controls → Paths · Beta**. Zoom in to street level (Leaflet zoom 16 or closer). **Include streets** also shows residential and smaller roads, tracks, cycleways and bridleways. Both toggles start off on each reload.

Tap a mint line. At a fork, choose by name, length and approximate axis. Tap the title to fold the panel, **Fit** to frame the selection (this releases GPS lock), or **×** to deselect. Double-click still goes to Patches. Tapping the line does not move the avatar. The inset map continues to follow the main camera.

- **Details** shows grid coverage, density, longest gap, life group, peak month, latest date when available, and the inventory. Cached personal records link to iNaturalist.
- **Inspect** shows the corridor, all qualifying squares (including empty ones) and endpoints. Try 3, 6, 12 (default), 25 or 50 m on each side. Compare 10 (default), 15 or 20 m intervals and smoothing off, 20, 30 (default) or 50 m.
- **Map lens** follows Richness, Dominant Life, Seasonal Pulse or Recency, falling back to Documented. The ribbon selector overrides the map independently. Try Density, Your records or Solid line. Toggle the existing geographic heat layer to compare.
- The simulator uses a separate test player. A dash under **You** means personal data is unavailable. Use a normal linked session with cached observations to evaluate real personal history.

## How it works

[gw-path-model.js](../js/gw-path-model.js) builds a local graph from the road and trail features already loaded by GridWild. It clips tile overlap, snaps matching edge vertices within 0.55 m at the same grade, and removes duplicate edges. It joins compatible two-edge runs through bends. Shared vertices at forks, dead ends and changes of name, class or grade make boundaries. Crossings without a shared vertex do not create junctions. Closed loops are traversed once.

Real junctions can leave pieces under 25 m. Runs longer than 200 m are split evenly to approximate 100 m. For experiments, `GridWildPaths.configure({ target: 75 })` changes the target for long runs, clears the selection and rebuilds. The accepted target range is 25–200 m. `GridWildPaths.configure({ nearby: false })` hides the nearby lines and their hit targets for a clean view of a selection. Set it back to true to pick another.

[gw-paths.js](../js/gw-paths.js) owns the panel, tap handling and noninteractive Leaflet SVG overlays. It uses the actual screen transform to hit-test within 15 CSS pixels. It waits 330 ms to distinguish a double-click. Changes to the loaded geometry are debounced. Only a selected segment requests metadata, using the existing manifest, regional bundles and cache in [initgrid.js](../js/initgrid.js). Late responses cannot replace a newer selection. An unreadable bundle shows Retry. Empty squares in a successfully read sparse region contribute zero. There is no new backend, iNaturalist search or permanent copy of the data.

## Reading the numbers

Distances use a local metric approximation with longitude scaled by latitude. A square qualifies when its center is inside the selected half-width, including round end caps. A square near multiple bends contributes once, at the nearest position along the line. Personal records use their coordinates instead, deduplicated by iNaturalist ID. The two sources are never added together.

| Display | Calculation |
| --- | --- |
| Documented | Length of intervals with one or more community records divided by segment length. A final short interval counts only its actual length. |
| You | Same calculation using uploaded locations and account-scoped cached iNaturalist observations from the Patch and quest coverage feed. Walking and unsent drafts give no credit. |
| Squares documented | Existing Patch-style coverage, counting occupied squares divided by all eligible squares. This is a second measure of documentation, not a biodiversity target. |
| Records, density and gap | Sum of record counts in eligible squares, that sum per 100 m, and longest uninterrupted run of empty intervals. Density color runs cool to warm on a logarithmic scale. |
| Inventory and richness | Combine counts by served taxon key. Richness uses GridWild's distinct served labels. Some rows are broader than genus. The optional missing filter compares genus entries with known personal genera inside this corridor. |
| Life, season and recency | GridWild's merged iconic-group and monthly counts determine the most common group and peak month. Recency uses the latest available observation date. The ribbon uses existing map lens colors with an opaque stroke. |

Only the four shared lens colors use the smoothing window, centered by distance along the line. A 30 m window uses 15 m in each direction. Coverage, density, gaps and inventory always use the unsmoothed assignments. These are estimates from the served release, independent of live iNaturalist search and map display filters. Empty stretches can reflect data gaps. Coverage does not measure how completely an area has been surveyed.

## Checks and limits

`npm test` includes geometry and metric fixtures. `npm run test:paths:browser` uses the same local Playwright Core setup as the walking simulator browser test. Set `NODE_PATH` to the directory containing playwright-core if installed separately. Set `GW_PATH_MAP=1` for public map reads around Adams Morgan, Rock Creek, Anhinga Trail and Dagny Johnson. The fixture portion tests rapid reselection, failures and retry, personal updates, overlapping hits, rotation, panning and double-click handling.

- Protomaps is display geometry. Missing access and grade tags, simplified intersections, and unloaded neighboring tiles limit connectivity. Highlighting does not establish public access. **Tile edge** flags a potentially incomplete run. A selected shape stays fixed while panning. Re-select to use newly loaded geometry.
- Coverage near the corridor edge is approximate, especially for narrow widths. Community records are aggregated and cannot be inspected as individual coordinates. Complete species counts, missing species and lifetime personal completion need species-level metadata and more complete account history.
- Large urban networks increase client-side graph and hit-test work. Wide corridors can require multiple bundles. Nearby lines stay neutral to avoid fetching data for every visible trail.
- Phase 4 needs stable network identities across tile loads, named route membership, connected selection and union-based aggregation before bookmarks, sharing or fork comparison. Phase 5 would add directed left/right projections, GPS dwell and accuracy handling independent of selection, and quest, niche and party integration.
