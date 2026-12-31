# Short walks

Open **Explore nearby** in Here or Quest. Pan the map, make a selection or choose **Short walk** from a Patch’s quest menu. The full **Fill Grid** challenge remains available.

## Choosing what to look for

- One illustrated clue comes from genera recorded in the area with a matching field lesson. Repeated records this month take priority, followed by next month. Saved goals and gaps in the player’s saved observation history help choose among them. The named species is a teaching example. A player with no saved history just sees local records.
- The starting area is the 15 × 15 squares at the map center, or the selected squares or Patch. Larger areas use up to 512 nearby squares within 24 grid steps of the starting square.
- A blank square has no record in the complete map data for the area. A revisit has a last recorded observation at least 365 days old. A missing date on an occupied square is insufficient. Filters never turn an occupied square into a blank one. A failed read offers a retry. Map records reflect a snapshot and do not establish who has actually visited a square.
- The picker skips squares with recent local sightings or saved photos. It mixes first records and revisits when available. **Swap squares** offers alternatives. Distances are straight-line estimates between grid centers. The app has no access or trail check.
- **Start quest** uses up to three different targets. A qualifying iNaturalist photo observation for each square needs GPS accuracy of 20 m or better and must meet the existing today rule. Map and selection quests use the usual zero-Wildpoint practice rules. Patch quests use existing Patch scoring. Starting a quest requires a connection.
- **Follow clue only** starts a private recap without creating a quest. A walk can also start without a clue or map data. A recap alone never starts GPS recording or a Field Party.

## Reviewing the walk

**Review walk** in Here or Quest shows saved photos awaiting upload, iNaturalist observations and verified quest credit separately. The recap checks matching observations against joined surveys. It counts each eligible square once across surveys and compares it with qualifying earlier records in saved history. This tally depends on the history available to this device. The follow-up opens a related field lesson when available, or offers another area to explore.

**Finish walk** ends the local time window. If left open it ends at local midnight. An active quest, route recording or party has its own controls. **Your last walk** rechecks the results when opened, including late uploads and quest credit. Starting the next walk replaces the previous recap. The device stores only the time window, optional genus and optional quest ID and target count under the draft owner. The recap reads the existing photo, observation, survey and quest stores. It creates no second copy of the route or photos.

A participant’s live trip report uses only that participant’s counted party finds. The private section is mounted separately from the shared report and replay. Neither dispatches new observation uploads.

## Local checks

- `npm run test:survey` includes ranking, swaps, midnight, private record matching, verified claims and survey coverage.
- `npm run test:field:flows` runs intercepted phone-width browser scenarios, including missing map data, Patch actions, Here, swaps, reload, late uploads and a lesson. After `npm --prefix native run sync` use `npm run test:field:flows -- --android` to exercise the packaged files.
- `node native/test-replay.cjs --web` checks private and shared report views. Omit `--web` to check the Android bundle.
