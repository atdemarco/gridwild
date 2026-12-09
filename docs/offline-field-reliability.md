# Offline startup and phone resume

Open GridWild online once and keep it open until the connection panel says
**Ready to reopen offline on this device**. The public interface is saved by a
service worker. It can then reopen at `/` or `/index.html` without a connection.
The camera, saved drafts, and photo editor remain available. Map downloads,
iNaturalist submissions, private account backups, and quest claims need a connection.
Small [offline map areas](offline-maps.md) can be downloaded explicitly from the
connection panel; map readiness is separate from interface readiness. Confirmed submissions
can now wait in the [observation upload outbox](observation-upload-outbox.md).
The [active quest](active-quest-continuity.md) also restores its saved target,
instructions and last server-confirmed progress after an offline restart.

The connection pill checks GridWild with an uncached public JSON request. It
distinguishes offline, checking, connected, interrupted service, and expired login.
Tap it for offline readiness and a retry button. A Wi-Fi indicator alone never
counts as confirmed connectivity. Foreground failures retry after 30 seconds;
successful connections are checked every two minutes. Hidden pages stop checks.

On wake, GridWild restarts one GPS watch, clears a stale capture fix, resizes and
redraws the map, refreshes the current account, and wakes existing backup and
identification queues. It keeps the open editor and unsaved edits in memory.
If the OS discards the browser process, [unsaved editor recovery](editor-working-recovery.md)
offers the last completed on-device checkpoint when the draft is reopened. Work
since that checkpoint may be lost; explicit Save is still needed for account backup.
An expired login requires signing in; reconnection does not clear account drafts.

## Release and storage behavior

`npm run build:offline` produces `offline-manifest.js` from actual deployed bytes.
Netlify runs it on every build. It fingerprints the interface and all local JS,
including modules loaded on demand. A new cache installs only if every listed
file matches its SHA-256. Interrupted installation leaves the old release intact.
API responses, account data, signed photo URLs, third-party requests, PMTiles
ranges, and the connectivity probe never enter this cache. Account drafts still
use their separate account-scoped IndexedDB storage.

An update waits for all GridWild tabs to close. It never reloads an editor or
changes the interface underneath an open page. The connection panel explains
when an update is waiting. Cache cleanup removes only older GridWild interface
caches. Browsers can evict site data; check readiness before heading out.

## Checks

- `npm run test:offline`: cache privacy boundaries, failed installation, coherent
  updates, connectivity failures, resume coordination, GPS watches, stale account
  responses, and stalled response-body deadlines.
- `npm run test:offline:browser`: a disposable Chrome profile runs the actual app
  and service worker against a local server, then tests offline cold startup,
  draft editing, wake-up, reconnect, phone layout, and update behavior. External
  services are blocked and no real observations are submitted.
