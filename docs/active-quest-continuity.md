# Active quest continuity

GridWild saves the active quest's title, instructions, resolved target geometry,
and server-confirmed evidence in its existing IndexedDB metadata store. The record
is scoped to the GridWild account and includes the player ID. Guest snapshots
also check the guest player ID. No account credentials, API tokens, photos, route
downloads, or other explorers' quests are included.

After an offline restart the map redraws the saved target and the Quest sheet
opens the saved instructions and progress. The HUD shows the confirmed count and
that it is a saved copy. Quest Status includes the last confirmation time. Target
sets retain their exact cells and deduplicate credited cells; polygon quests
retain their rings. Missing target geometry is never regenerated at the new map
center. This does not download an offline basemap or walking directions.

Pending drafts, queued uploads and optimistic claims do not become confirmed
progress. Offline copies are read-only: evidence verification, abandonment,
archiving, accepting a different quest, and completion require a refreshed online
quest. Cached progress cannot award rewards. The existing policy of accepting
qualifying observations without waiting for Research Grade stays unchanged.

On reconnect, the bootstrap first confirms the active quest ID. The deferred
quest response refreshes the instructions, geometry and progress. Until then the
saved view remains available. A cleared, paused, abandoned or completed server
quest removes its saved active target. Completion also clears the local record
before a later list refresh can fail; restoring never replays a reward popup.
Refreshing a quest does not close an open observation editor or move the camera.

Snapshot writes commit transactionally and preserve the previous copy on failure.
The Quest UI reports storage problems. Concurrent updates from the same page
coalesce, while stale tabs cannot replace another tab's saved active quest.
Account changes immediately remove the prior quest from memory and the map.
Late requests for a different account or an older quest revision are discarded.

## Creating a quest

**Generate Quest** saves a standalone quest through the same player session and
quest service used by the rest of the app. It appears as Available until the
player chooses Embark. Standalone quests accept one to five observations or
identifications and award zero Wildpoints. Old device-only recipes are not
automatically issued to the current player.

Here uses the GPS cell or the map center. Walking options estimate 80 meters
per minute in a straight line and select a target cell. Check access before
heading out. Anywhere and identification quests have no location restriction.

**Explore without a quest** closes the beginner prompt even without service.
The invitation stays in Quest for later. Capturing and saving a draft works
offline. Claiming the reward requires a qualifying linked iNaturalist record.

Patch Fill Grid and the custom **No mapped records** filter check the current
map snapshot. A missing row in a successfully read sparse area counts as empty.
If the scan fails, the player can retry without starting a partial quest.

## Checks

- `npm run test:field:flows` covers first-run offline capture, standalone
  creation, evidence, reload, map failures, retries and [Wildlist links](wildlists.md).

- `npm run test:quest-continuity`: snapshot contents, exact targets, confirmed
  progress, unique cells, identification evidence, failed writes, account and guest
  isolation, races, stale tabs, completion, and authoritative server refresh.
- `npm run test:quest-continuity:browser`: actual app and service worker, real
  IndexedDB, full offline browser restarts, normal Quest UI, phone widths, account
  changes, reconnection, open-editor preservation, and clearing obsolete targets.
  External services are blocked and all server responses are local fixtures.
