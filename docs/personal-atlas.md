# Personal Atlas

Use **Me → Recent Observations → Sync now** for changes and **Get more observations** to fetch older history. **Layer Controls → Me** maps eligible records saved on this device in 2D, 3D and Here. The recent list can hold up to 10,000 observations. The map can include older records, even when the device is offline. A new device needs to download its own history.

## Data flow

- `gw-inat-recent.js` validates the linked GridWild player and iNaturalist user. Only open observations with known positive accuracy of at most 20 m enter the Atlas. Sync and area downloads use the shared Pyrite read queue. Opening the map never starts an iNaturalist history download.
- `gw-observation-store.js` commits the recent list, summary, revision and affected numeric ID pages together. Corrections, privacy changes and deletions can affect a page without changing the newest observation. Read the owner-scoped numeric pages in one transaction. Each already includes records that can also appear in Recent.
- `gw-personal-atlas.js` owns the page format. Map readers use `visitHeatRows` with signed fine-grid coordinates and the local observation day. The compact pages contain no images, image URLs or precise GPS coordinates.
- `gw-atlas-heat.js` implements the existing `GridWildMeOverlayFilter`. When the recent list covers the Atlas it can serve immediately. Otherwise it is a preview until the complete index replaces it. Keep private records out of public Pyrite, map tiles and Vista thumbnails.
- `gw-atlas-spatial.js` shares one unfiltered tile index between Me and personal coverage. The map uses 16 bytes per row plus tile heads and a genus/group dictionary. Large archives add 8 bytes per row for numeric observation IDs. At 250,000 observations these arrays occupy 6 MB. Turning off Me releases its rendering caches. An index used for coverage can remain in memory until the underlying records or account change.
- A tile covers 32 × 32 fine squares. Apply life group and seasonal filters before reducing the rows. Only recently used tiles keep detailed cell metrics. Wide views group in aligned blocks using the same median calculation as community heat. Here resolves painted cells separately from rectangular bounds. Its existing preview limit still applies to large selections.

## Personal history and discovery

Open **Me → My Knowledge** to review genera across all years and places saved on this device. Tap a genus and expand **Your Atlas** for its monthly counts. The first and latest dates use the local observation day. **Gaps** distinguishes a genus you have seen in another month from one you have never saved. The area's community records supply the local opportunities.

- `gw-atlas-history.js` reads the current player's compact list if complete. For larger collections it streams the Atlas pages once, using the taxon and day fields. The pages include Recent, so only one source contributes to a count.
- My Knowledge, genus cards, Discover nearby, Walk ideas and 3D hints share an in-memory summary. New Atlas revisions, including reidentifications and removals, invalidate it. It works independently of the Me map layer. It stores no new photos, positions or personal data on the server.
- Each genus has a count, first and latest known dates and twelve monthly counts. A sighting without a date contributes only to the total. Unknown and higher-rank IDs are excluded. For older unranked single-word names, the guide must recognize the genus.
- History here means eligible observations already saved to this device. The comparison does not initiate any iNaturalist sync. A read failure suppresses personalized suggestions until the history can be read. Individual 3D pins still use the recent list and saved drafts.

## Classroom and field goals

Open **Duo Classroom → Field Guide** to compare your lessons with what you’ve seen. The guide uses the same history as My Knowledge, including observations older than the Recent list. Each lesson shows counts for its two genera and the current calendar month across all years. A sighting of any species in the genus counts, even before you studied it.

- The overview counts each course genus once. It also shows how many mastered lessons have sightings of both genera. Finishing a lesson still marks both genera studied. Only a perfect run earns mastery.
- After a perfect run, **Find in the field** saves a goal for an unseen genus. When the Atlas contains a match, the saved goal shows **Found** and the latest known sighting date. Reidentifications or removals can change the result. The goal stays saved until removed.
- Scores and goal choices use the existing private Classroom sync. The device computes sightings and Found status locally. During a failed Atlas read, lessons and saved goals remain accessible with a retry option. Missing history never counts as evidence that a genus is unseen.

## Personal Patch and Path coverage

- `gw-atlas-coverage.js` combines the existing account-checked point records and confirmed uploads with archived grid squares. A precise record takes precedence by observation ID even when it falls outside the selected area. Unsubmitted photo drafts and walking alone earn no coverage. The archive never supplies synthetic GPS points for evidence.
- The location banner, Patch preview, saved details and Patch Explorer use the same square-center test. Each occupied square counts once. Large boundaries retain their estimated total, with an exact check of the occupied squares inside the boundary.
- Paths use precise locations where available and the corridor’s existing square-center assignments for older records. Each occupied interval contributes its length once, including a shorter final interval. The **You** percentage shows ≈ when it includes archived square centers. Details explains the estimate and pages through iNaturalist links 40 at a time. The personal ribbon is shared by both HUDs.
- Personal coverage always compares all saved records for the area, independently of Me, season and life group filters. Community coverage stays separate. An interrupted archive read falls back to available point records and labels the result as partial.

## Activity

- Open **Me → Activity** to explore saved, mapped observations across all years. Select a year, month, day or hour. A month selected without a year spans all years. The phone switches between Overview and Timeline, while a wide screen shows both together.
- The calendar uses the observation date. The hour chart uses the device’s time zone because the archive does not retain original time zones. Observations with no time appear in daily totals and are excluded from hour filters.
- **Show on map** applies the selected period to personal heat in 2D and 3D. Tap the period on the HUD to reopen Activity or use × to restore the previous layer settings. A Wildlist selection does not restrict map totals.
- Make a Wildlist from a period with up to 200 finds, or pick up to 200 across dates and timeline pages. **Clear** resets the picks. The saved list retains iNaturalist links and available metadata without inventing precise positions for older records.
- Activity reads the current player’s saved data locally. The timeline displays 40 records at a time. Closing Activity releases its temporary index. Opening an observation on iNaturalist requires a connection.

## Lifetime statistics and milestones

Open **Me → Achievements → Achievement Codex**. The overview shows observation, species, genus, occupied square and research-grade counts alongside the life group breakdown. Open a milestone card and select an earned date to see that day in Activity. The dates for first, latest and busiest days are shortcuts too.

- Private milestones reflect the current eligible iNaturalist records saved on this device. A sync, correction, privacy change or removal can change a count, move an earned date or remove a milestone. Drafts, GPS tracks and unsynced observations never count. A partial download covers only what has arrived so far.
- Main milestones continue past 100 through 1,000,000. An observation with no date can contribute to totals but cannot provide an earned date. Observation dates determine calendar months, weekends, active days and consecutive days. The hour rules require a time and follow the same device time zone as Activity.
- Species totals require an explicit species or supported infraspecific rank. Subspecies, varieties and forms count with the parent species. Genera use the My Knowledge rule. Specialist tracks are estimates based on available names, iconic taxa and insect orders, without ancestry lookups.
- The Codex shares Activity’s compact timeline and yields between batches. The saved summary in memory is scoped to the current player, linked iNaturalist account, Atlas revision and device time zone. It does not retain a second timeline. Historical downloads use the normal Me controls and their shared request limits.
- **Verified** shows account achievements from the server. The Atlas cannot grant store access, profile badges or currency. Refreshing verified progress uses the existing account endpoint. Opening the Codex, editing a draft and adding Atlas pages do not call that endpoint. Older browser-wide achievement data is ignored.

## Survey participation and walk recaps

Open a survey to see **My coverage**. The list, coverage map, path corridors, zones, stations and optional 2D and 3D highlights include matching iNaturalist photo observations from the full Atlas saved on this device. An older sighting can count even if it predates joining. Survey dates, taxon, exclusions and the 20 m accuracy limit still apply. Each eligible square counts once, even with several matching observations.

- The coverage worker uses Recent directly for smaller collections. For a larger collection it reads the current player's Atlas pages once for the open surveys. It indexes grid squares, dates, photo flags and survey groups in memory. It releases the index after 30 seconds without another calculation. This works offline and ignores HUD lens and Activity filters.
- Account-checked observations take priority by iNaturalist ID, even when a correction moves a point outside the survey. An upload receipt alone cannot supersede a verified observation. Pending local photos remain separate. Missing photo or insect order details require **Check iNaturalist history**. This explicit check uses the existing paced requests. Authorized private points stay in memory and never enter the Atlas.
- A walk recap uses the same history to distinguish new survey squares from revisits. A failed or stale archive read displays partial coverage and suppresses new-square claims. **Retry** reloads local history. Historical squares never supply coordinates for quest evidence, and no personal coverage is sent to survey owners.

## Performance and release checks

Run `npm run audit:atlas` with Chrome and `playwright-core`. It runs offline in a disposable phone-sized browser profile. The 5,000, 50,000 and 250,000 record datasets populate Recent up to its normal 10,000 record cap. The test checks counts, cache limits, reuse, gallery paging and account isolation from live services. The browser's long-task observer measures interruptions of at least 50 ms. A zero means none were detected during that operation.

These are example desktop Chrome measurements using the 250,000 record profile. Timings vary with machine load. A pan sample measures just the local heat lookup.

| Operation | Before PA5 | After PA5 |
| --- | ---: | ---: |
| Longest main-thread task while opening Activity | 507 ms | None detected |
| Longest main-thread task while calculating the Codex | 481 ms | None detected |
| Select all years | 181 ms | 24 ms |
| Select a calendar month, median | 42 ms | 7 ms |
| Activity cold load, elapsed | 1.42 s | 1.82 s |
| Codex cold load, elapsed | 2.37 s | 2.63 s |

The separate `--bench` stress test uses 8,000 species and a 250,000-record archive with an empty Recent list. With the Android build finished, the full Activity screen opened in 2.81 s and the Codex calculation took 3.37 s. The median heat lookup was 6.5 ms across 80 sampled viewports. These are desktop measurements. Simultaneous builds significantly distorted the cold load timings.

- The large timeline takes longer to finish in this run. Sorting and computing hours in a worker leaves the main thread free during that work. Concurrent readers share the same worker. Closing the views releases their temporary arrays. Summaries are private and account-scoped. Changing the linked account or revision invalidates outstanding results.
- Small collections use Recent without scanning the archive. Filters skip whole calendar days and reuse the device hour stored in the temporary timeline. No change to the persistent database format is required for PA5.
- Me expands only its visible recent observations. The gallery shows 48 at a time. Its range selector jumps between pages, and only visible or nearby placeholders request missing thumbnails. Browsing does not start a historical sync.
- A physical Android walk is still needed. Install over the previous test build, verify the linked account and existing drafts, then check the [Android field steps](../native/README.md). Large cold map and history reads, memory pressure, power use and touch responsiveness need real-device testing.

## Local verification

Run `npm run test:atlas` for storage, filter and scheduling tests. With Chrome and `playwright-core` available, run `npm run test:atlas:browser -- --bench` to exercise the offline HUDs and measure a synthetic 250,000-observation Atlas. The browser tests intercept network requests and use a disposable profile. The reported row size excludes tile keys, the dictionary, display caches and IndexedDB overhead.

Run `node --test scripts/test-survey-progress.js scripts/test-walk-goals.js` for survey and walk coverage rules. Run `node scripts/test-survey-designer-browser.js --progress` for the mobile coverage panel, account changes, archived corrections and highlights.
