# Here 3D

Here loads three classic scripts in order through `ensureGridWildHerePanelLoaded`.
The panel controls the view. The world builder and SVG renderer also run in Node
without Leaflet, browser storage, a network or a DOM.

## Drawing a frame

1. `js/gw-here-panel.js` reads the HUD selection, player, compass, layer settings,
   feature snapshots, elevation cache and camera controls. It manages data requests,
   gestures, redraws and the DOM. `buildHereScene` returns `{ world, view }`.
2. `GridWildHereWorld.build(input)` in `js/gw-here-world.js` prepares the bounded
   grid, heat, fog, footprints, water, habitats, tree candidates, roads, paths,
   places, patches, niches and connected quest regions. The panel supplies the
   coordinate converter and the lookups for this frame.
3. `GridWildHereSvg.render(world, view)` in `js/gw-here-svg.js` returns SVG markup.
   It handles projection, screen visibility, draw limits, depth order, sky colors,
   labels and escaping. To try another renderer, use the same scene at
   `renderHereViewport3d` and keep the SVG renderer as a fallback.

## Conventions

- Grid cell indices are integers. The center is at `(ix + 0.5, iy + 0.5)`.
  Feature vertices use fractional grid coordinates. `gridSizeM` is meters per cell.
  Elevation provides both `metersAt` and the existing scaled terrain height `zAt`.
- The camera view contains `w`, `h`, `headingDeg`, `pitchDeg`, `zoom` and `fovDeg`.
  The world includes the anchor cell used to choose nearby detail. Camera yaw
  does not change the player's heading. Player appearance includes the archetype,
  icon, color and equipped item IDs for future character rendering.
- Treat the model as read-only and frame-local. It contains functions, sets and
  references to loaded data. Rebuild when the requested area, detail level,
  directional ridge samples or source data changes. Replace a feature's points
  array when geometry changes so the weak ring cache sees the update.
- Each tree group's `candidates()` returns a fresh deterministic iterator. The
  renderer applies its visible tree limit after projection so offscreen trees
  do not displace visible ones.

## Checks and rollback

Run `node scripts/test-here-world.js` for the model and renderer tests or
`npm test` for the full suite. With Chrome and `playwright-core` available,
run `node scripts/test-here-3d-browser.js f44bb1810` to compare with Phase 1.
The benchmark compares SVG markup across 18 cases and times interactive redraws.
Its timings include the DOM update and exclude the subsequent browser paint.

On a clean working tree, `git switch codex/here-3d-performance` returns to
Phase 1. Switch back with `git switch codex/here-3d-world-model` and reload.
