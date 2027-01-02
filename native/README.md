# GridWild for Android · Party walk updates

The test package is `native/artifacts/GridWild-debug.apk`. It installs as
`com.gridwild.app`, version 0.8.5. Use a phone with an up-to-date Android
System WebView. The minimum Android API level is 24 and the target is 36.

Install over the previous test build to keep your data. For the party walk checks, see
[Finish and recover a route](#native-6d--finish-and-recover-a-route) and
[Walk traffic](#walk-traffic). This build can use the earlier
server endpoints until the matching functions are deployed.

## Personal Atlas field check

1. Install the update over 0.7.12. Keep the app's storage intact. On Wi-Fi,
   open **Me** and check the linked iNaturalist username, saved count and
   progress. Use **Sync now** for changes and **Get more observations** for
   earlier history. Each device keeps its own Atlas.
2. Open the gallery and try the range selector. In **Activity**, choose a
   month, show it on the map and compare the same area in 2D and 3D.
3. With the phone offline, close and reopen the app. Check an older sighting
   in Activity, the Achievement Codex and a downloaded survey. Verify that
   private drafts remain separate. See [Personal Atlas](../docs/personal-atlas.md).

## Short walk field check

1. Open **Quest → Explore nearby** while connected. Check the local clue and
   map, swap any inaccessible squares and start the quest.
2. Save a photo in a target square. Open **Quest → Review walk** and check
   that drafts, uploads and verified squares are shown separately.
3. Tap **Finish walk** and reopen **Your last walk** after syncing. Stop any
   GPS tracking separately. See [Short walks](../docs/walk-goals.md) for details.

## Native 7E field check

1. Sign in on Wi-Fi and link iNaturalist. Accept a photo quest and download the
   region. Follow the 7D checks below, then explicitly submit some matching
   photos while offline. Leave another as a private draft.
2. Reconnect and reopen GridWild. Android can deliver queued photos in the
   background. The open app checks completed receipts in batches of up to 50
   against the linked iNaturalist account. It saves compact public observation
   details on this phone for survey coverage. No extra region download is needed.
3. Only submissions queued in this build for the same still-active quest can
   claim automatically. GridWild checks the issued rules, asks the server to
   verify each match, and completes the quest once it has enough verified
   evidence. Prior uploads remain available for manual claims.
4. If a receipt check needs attention, tap the connection pill and choose
   **Retry field sync**. This refreshes server state without resubmitting photos.
   An upload paused in the outbox still needs review in Me.

The packaged `native/test-field-offline.cjs` fixture exercises a flaky
connection and a lost acknowledgement. It uses synthetic data throughout.

## Native 7D field check

1. While signed in on Wi-Fi, join a survey and accept a photo quest. In **Quest**
   check for the saved survey timestamp and the offline quest confirmation.
   Download the relevant map region separately.
2. Enable airplane mode, leave location on and reopen GridWild in the same account.
   Open the quest banner, then **Quest → Explore Surveys**. Check the target,
   rules, paths and stations. Show and Hide last until refresh or restart.
3. Save photos in an eligible square. Check **Quest Status → Evidence** for
   possible matches. Multiple photos in a grid-fill square count as one possible
   square. Survey details mark potential new squares in gold. Drafts need a
   confirmed location, an appropriate group and survey accuracy of 20 m or better.
4. Reconnect, submit the photos you want to share and check iNaturalist history
   and quest evidence. Only verified matches affect coverage or quest credit.
   New quests and membership changes require connectivity.

After an Android sync, run `node native/test-field-offline.cjs` with the same
Playwright and Chrome setup as the region test. All remote responses are fixtures.

## Native 7C field check

1. In the connection pill, choose **Offline regions**. On Wi-Fi, tap
   **Add details** on a previous map or save a new region. Keep GridWild open
   through both stages until **Genus details saved** appears. A map stays
   available if the second stage stops. Use **Resume details** on Wi-Fi.
2. Turn off Wi-Fi and cellular data, restart and tap **View**. Zoom in on a
   populated part of the saved map. Open **Here → Discover nearby**, choose
   a genus and inspect the local counts and monthly chart. Try the seasonal
   and organism filters, then check that 3D still shows nearby heat.
3. If you move beyond the saved area, Here flags incomplete coverage.
   Removing a region deletes its details too. The same 64 MB per region
   and 192 MB total limits include the compressed genus data.

Downloads use the public map's regional taxon/date dictionaries and only
the bundles overlapping each region. Counts reflect the served map snapshot,
including records grouped above genus. Photos, observer names, live
iNaturalist data and national season charts are outside the region download.

## Native 7B field check

1. On Wi-Fi, pan to a destination. Tap the connection pill and find
   Offline regions. Enter a name, choose 1, 2 or 4 km and tap Save map center.
   Save quest area uses the active target plus half the selected width on
   every side. The region names and maps stay on this device across accounts.
2. Pause, close and reopen the app, then tap Resume on Wi-Fi. Leave the app
   open until the region says Ready. Add a second destination. The limits are
   six regions, 64 MB of tiles per region and 192 MB of tiles in total.
3. Disconnect Wi-Fi and mobile data. Reopen the app and tap View on each
   region. Check the main map, inset, Explorer heat and 3D elevation. Walk
   with GPS lock on inside coverage. A phone without service still needs a
   GPS fix to follow your location.
4. Remove one region, restart offline and check the other. Previous single
   basemap downloads remain separate. Clearing app data removes local maps.

The explicit download uses Android Wi-Fi for public GridWild assets only.
Region downloads pause in the background. Fresh directions, weather,
and complete species lists still need connectivity.
This release uses the national fine heat tiles at zoom 16 plus the six
overview levels. It doesn't download photos or observation histories.

The opt-in `node native/test-regions.cjs --pilot` check needs the packaged
assets, playwright-core and CHROME_PATH. It reads two small public DC areas,
caches test fixtures in .netlify/region-pilot, then simulates a cold offline
restart. Omit --pilot to repeat with local fixtures.

## Native 7A field check

1. Sign in and disable Wi-Fi. Take a photo and tap Save draft. In Me,
   look for “Private backup queued · Wi-Fi only”. No iNaturalist submission
   should appear. Edit the notes and save again.
2. Minimize GridWild and restore Wi-Fi. Leave the phone locked for a few
   minutes. Android schedules transfers and can defer work in Battery Saver.
   Avoid Force stop.
3. On another device signed into the same account, use Back up / recover now.
   Check the latest notes and restore the full photo. Reopen the first
   device and check for “Backed up to your account”.
4. Try deleting a second queued draft while offline. Reconnect and reopen
   to finish account cleanup. Check that the deleted draft stays gone.

Private uploads use Wi-Fi regardless of the iNaturalist upload preference.
Recovery, conflict resolution and account deletions run in the open app.
Signing out removes staged Android jobs. Local drafts remain account-scoped.

## Install and check

1. Copy the APK to the test phone by USB, open it in Files and choose Install.
   For an existing installation, choose Update and keep the app's storage.
2. Open GridWild. Grant precise location while using the app. Check that
   the explorer, inset and map agree with your actual location.
3. Sign in to the existing GridWild account. The app has its own storage.
   Chrome's local drafts, login and downloaded areas stay in Chrome.
4. Switch to 3D. Try a distant Vista, return to GPS and check the inset.
5. Take a test photo, save a draft and reopen it. In airplane mode try
   Details & notes → Suggest ID. The built-in model needs no download.
   Below 60%, check that the top group and score appear with a warning
   and leave your selection alone. Account actions, backups and submissions
   use production services. Avoid submitting a test sighting.
6. Test GPS recovery and the opt-in screen-off behavior below.
7. Save an offline area before testing airplane mode. The bundled interface
   and identification files are local. New areas and account sync need data.

This is a debug build for private testing. Keep the local signing key private
and use the same key for updates. Removing the app clears its local data.
Back up or submit drafts before removing it. Website releases do not update
the packaged interface. Install a new APK to pick up interface changes.

## Android App Links and sharing

The local 0.4.2 checkpoint is `a81df7386`. Publishing the web changes and
installing the new APK are separate steps. For end-to-end testing, publish
the matching website first. Check that https://www.gridwild.com/.well-known/assetlinks.json
serves JSON with HTTP 200 without redirects, then update the app in place.
The association uses the private test build's public signing fingerprint.
For Google Play, use the Play app signing certificate fingerprint for the
distributed app. Remove the test fingerprint when retiring private builds.

Only https://www.gridwild.com/open/ is registered. Plain home links and old
query links still use the browser. New links fall back to the existing web
handlers when opened without Android. The native listener handles startup
and subsequent taps without reloading the HUD. Never log invitation URLs
or sign-in return links.

1. Send a new party link to another test phone through Share invitation.
   Tap the link in a messaging app with GridWild closed, check that the
   invitation appears before joining, then repeat with GridWild running.
   Replace the invitation and confirm that the old link stops working.
2. Share an unlisted Vista snapshot through Android and check its original
   framing. Test a shareable survey and party recap too. Confirm the same
   links work in a browser without the app. Verify that the homepage stays
   in the browser. A typed or pasted URL can stay in the browser.
3. Connect iNaturalist from a test account. Authorization uses the external
   browser. If it stays there, tap **Return to GridWild**. The app must
   finish within two minutes with the original account and state cookie.
   Check the connected username in Me. Declining should leave the account
   unchanged. There is no change to the registered iNaturalist callback.
4. On a connected development device running Android 12 or later, use
   `adb shell pm get-app-links com.gridwild.app` to inspect verification.
   For a build installed before publication, request verification with
   `adb shell pm verify-app-links --re-verify com.gridwild.app`.

## Background upload field test

1. Update in place. While online, open Me → Accounts and confirm the linked
   iNaturalist account on this phone. Check any submissions left from 0.3.2
   against iNaturalist before tapping Retry to move them to Android.
2. In Layer Controls, choose **Wi-Fi only for iNaturalist uploads** if desired.
   The default allows mobile data too. This preference applies to this device.
3. In airplane mode, take two photos of one real sighting. Save a draft and
   check that saving alone leaves it private. Choose Submit to iNaturalist
   when ready to publish. Wait for the queued status before leaving GridWild.
4. Minimize the app and restore connectivity with the phone locked. For a
   Wi-Fi-only test, restore cellular first and confirm the upload waits.
   Android schedules the work and may delay it. Avoid Force stop.
5. Check iNaturalist from another device for one observation with both photos.
   Reopen GridWild and check Me for the completed upload. For a batch, check
   that the uploaded count advances without restarting and that the submit
   button disappears when no drafts are selectable. Private draft backups
   use an independent Wi-Fi-only queue.
6. If a write loses its response, Android checks for the observation or photo
   by UUID. If it cannot confirm delivery, review the record on iNaturalist
   before authorizing another attempt. An explicit retry can duplicate a
   submission if iNaturalist still hasn't returned its receipt.

The Android outbox stages photos in private storage until completion or removal.
It protects the queued GridWild session with Android Keystore and obtains the
iNaturalist API token in memory for the linked account. The HUD reconciles
receipts with the saved draft on return. The browser keeps its existing outbox.

## Walk field test

1. Open Layer Controls → Start Walk. With no active quest or party, this
   opens the usual Field Party creator with Private selected. Start a solo
   party online. Confirm the separate GPS prompt and allow notifications
   and precise location while using the app. Check for the timer and Stop
   tracking action in Android notifications before leaving the app.
2. Walk outdoors along a short route with a turn. Minimize GridWild, lock
   the phone for several minutes, then return. Look for the turn in the
   existing party route after sync. Check visited squares with Fog of war.
3. Use Stop tracking from the notification. It stops background recording
   only. Foreground party tracking continues. End the party to save its recap.
4. Start a walking quest and decline tracking. Confirm no notification.
   Enable it from Layer Controls, lock and unlock, then leave the quest.
   Quest-only tracking updates visits and checks the target on return.
   Observation evidence is still required. No quest-only route is uploaded.
5. Check that sign-out, leaving a party, and removing the app from Recents
   stop tracking. Test with notifications denied and check that no walk starts.

## Native 6A · Background party route sync

The foreground location service starts from a visible app after confirmation.
Android stores timestamped fixes while the activity is paused. Party walks
use the existing player session (including guests) in memory. Quest-only walks
send no route. Route uploads never update general player presence.

The server advertises batch support on create-party and get-party. Before
that deployment, the prompt says points sync on return. To roll back, turn
off those capability flags and leave add-party-route-point batch handling
available for in-progress walks and pending retries.

1. Install the APK as an update. Start a party and join from a second phone.
   On the walking phone, confirm the prompt mentions batches, then lock it.
2. Walk for five minutes with a turn. Check the party route on the second
   phone before unlocking the first. Allow for the viewer's normal party refresh.
3. Repeat in Battery Saver. Compare the battery use over similar routes and
   durations with the same screen-off time, signal and GPS conditions.
4. Disable data for part of a walk, then restore it with the phone locked.
   Verify the gap fills. Unlock and check for a continuous route without
   repeated points, and verify visited squares under Fog of war.
5. End the party from the other phone during a data outage. Only samples
   taken within the membership and party window should appear after recovery.
   Try Stop tracking from the notification, sign-out and a quest-only walk.

The service uses the existing GPS feed. The first queued point schedules one
transfer after about 90 seconds, or 180 seconds in Battery Saver. Sleep may
delay delivery. No new wake locks, periodic network polls or GPS listeners.
Offline recovery waits for a validated connection and drains up to 100 samples
per request. Temporary failures back off to 12 minutes. The server derives
each route ID from the player, party and capture millisecond so retries and
simultaneous HUD recovery can safely overlap.

Acknowledged fixes remain available for fog on return. The existing local
party outbox takes over unsent points, including the tail of a stopped walk.
The native buffer deletes processed fixes after acknowledgment and prunes
unprocessed fixes older than seven days on the next read. Remote changes
are learned on reconnect. The local limit is the scheduled party end or
four hours, whichever is earlier. No automatic restart after process death.

## Native 6B and 6C · Party markers and remote changes

Apply `20261230000000_party_walk_markers.sql` before enabling the new feed.
Start Walk with a signed-in account and HUD visibility enabled. Only members
currently in that same active party can see a background marker, subject to
blocks and the normal nearby radius. Both HUDs show the local capture time.
Markers expire four minutes after the fix. Turning visibility off disables
the marker for the remainder of that walk. Stop tracking attempts to clear
the marker immediately. The existing party route and history are separate.

While locked, each route upload checks membership and active party state.
End the party or leave from another device and verify tracking stops on the
next batch or online return. Only an actual end should trigger a recap alert.
Without new samples or internet, local tracking can continue to its deadline.
There is no stationary status poll. Check a hidden player, a blocked viewer
and a quest-only walk separately. To roll back markers, omit the party ID
from the nearby query and leave the batch endpoint in place.

## Native 6D · Finish and recover a route

The HUD can send up to 1,200 queued fixes for one party in a single write.
Android continues to transfer up to 100 at a time with the screen locked.
Historical phone fixes still require a membership and time check before
upload. Ending or leaving a party is a separate server operation.

1. Take a walk with two accounts. Lock one phone and finish on it immediately
   after unlocking. Check the final turn in the recap and the sync status in
   Party. Finish only stops the matching party walk.
2. As host, lose connectivity before finishing. Check Party for pending work.
   Reconnect and verify automatic recovery or tap Retry. An acknowledged point
   should appear only once, even when the response to the first write was lost.
3. As a member, Leave tries the final save once. If the save fails but Leave
   succeeds, the warning is retained on this phone. Lost membership prevents
   retry. If Leave itself fails, try Leave again after reconnecting.

Finish status is local to the signed-in player on this device. It tracks the
route and party end queues separately from observation and photo uploads.

## Walk traffic

Apply `20270103000000_party_route_batch.sql` after the marker and trip summary
migrations, followed by `20270104000000_private_walk_cadence.sql`. Then release
the functions and HUD together. Earlier clients can keep using the same
batch format. Android 0.8.2 adds the new locked-phone timing.
Android 0.8.3 adds optional foreground live updates. See
[W3 rollout and fallback](../docs/walk-live-updates.md) before enabling the socket.
Android 0.8.5 groups route updates from multiple walkers, sorts the initial
route before the first GPS comparison and drops stale parties locally.
Deploy the matching handlers to extend the active party protection to older phones.

- **W1** combines signed-in session validation, party access, route storage
  and an optional party marker in one service-role database call. Preserve
  the existing batch IDs and receipts when changing either writer. Guests,
  older sessions and timer transitions keep the existing handlers. A missing
  function falls back before writing. A timeout or bad receipt leaves points
  queued for retry. Set `GW_PARTY_BATCH_RPC=off` to use the previous writer.
- **W2** keeps every accepted fix. When the HUD is open and Party is closed,
  a private party of one refreshes and batches points about once a minute.
  Public parties, groups, open Party controls and the final minute use
  normal timing (15-second refresh and 30-second batches). Reopening,
  finishing and explicit changes still bypass routine delays.
  On a locked phone the first batch waits about 90 seconds. Only a signed-in
  server receipt confirming a private party of one extends subsequent batches
  to three minutes. Each batch rechecks membership. A remote join or end may
  take that long to appear, plus any network or sleep delay. Battery Saver
  keeps three minutes throughout. Older servers and missing hints retain the
  original timing. Set `GW_PARTY_ADAPTIVE_SYNC=off` to stop sending the hint.
- **W3** shares a private change feed across chat, inbox, party and presence.
  An empty map checks roughly once a minute and after a meaningful pan.
  Occupied maps retain 15-second location checks. The locked-phone GPS
  service and Android notification settings remain independent.
- **W4** lets the web HUD and Android (0.8.4 and later) request only changed route
  points after the first read of an active walk. Apply
  `20270106000000_party_route_changes.sql` before releasing the functions.
  This works with polling or W3. Recaps, location repair and older clients
  continue to request the complete track. Use `GW_PARTY_ROUTE_SYNC=off` to
  return to full reads. See [route synchronization](../docs/walk-live-updates.md#incremental-party-routes)
  for recovery and testing.
- **W5** lets the HUD request due lists and a member-only route alongside
  the party snapshot. Recaps also request weather. The server accepts older
  clients and the HUD can fetch missing sections separately. Set
  `GW_PARTY_REFRESH=off` to disable bundled reads and activation at creation.
  These switches belong to the Netlify functions environment. Rolling back
  the HUD and functions together can leave the unused database functions in place.

Run `node scripts/test-walk-traffic.js` to compare foreground request counts.
Use `scripts/test-party-route-rpc-db.js` with PGlite and
`scripts/test-party-membership-browser.js` with Playwright for the database
and mobile flow checks. These tests run locally. To measure credits, compare
Netlify function time, request count and transferred bytes on similar walks,
separating time with the phone locked from time in the foreground.

## Local alert field test

1. In Layer Controls, tap Enable field alerts and allow notifications.
   If already authorized, open Notification preferences for Android's channel controls.
2. Start a walking quest outside its target and accept Start Walk. Lock the
   screen and enter the target. Tap the arrival alert to open Quest Status.
   Check that leaving and reentering produces no second alert. Also test
   with a different quest in the visible HUD. Screen-off arrivals need active
   background GPS. No location is sent to a push service.
3. Start a private party and decline tracking. Check the five-minute reminder
   and end alert. Tap them for the party cover and recap. Android can delay
   inexact alarms. A late warning uses the remaining time, and a warning
   delivered after the deadline is skipped. Leaving cancels pending timers.
4. During a separate tracked walk, disable location services. Tap the
   interruption alert to return to Layer Controls. A voluntary stop should
   stay quiet. Force-stopping Android apps prevents reliable alerts.
5. Only uploads that transition into Needs attention should notify. Tap to
   open Me at the affected draft. Success, paused uploads and automatic
   retries stay quiet.

The Android module adds `alerts.js`, a private alarm receiver and four
notification channels. Only the current active party is scheduled. Remote
changes are learned when party data refreshes. After a phone reboot, reopen
GridWild to restore party timers. Notification tap destinations are tied
to the active player. Arrival deduplication stays local to this installation.

## Two-phone party test

Use two different accounts. Create a public party on the first phone and accept
an invite on the second. Check End on the leader's banner and Leave on the
member's. With the leader's party open, leave on the second phone. On the
next foreground refresh, check that the count drops and that chat and Activity
name the departing explorer. Rejoin from Live nearby. Private parties should
stay out of that list. If an older app dismissed a public party after a rejected
End, use Live nearby → View → Leave Party while the party is still active.

## Social push field test

1. Install the latest update, sign in to GridWild and open Layer Controls.
   Choose Enable social alerts and allow notifications if asked. Tap Test.
   The test uses the real Firebase connection and opens the GridWild inbox.
   Allow one minute between tests.
2. With the screen locked, have another player invite you to a party, then
   join it and try party chat. Test a direct message, friend request and a
   shared Vista. The system shows a generic description. Open it to see
   the content inside the app. Tapping an invitation never accepts it.
3. Edit a joined survey from a different owner's account to test updates.
   Copying a survey link has no named recipient and sends no push.
4. Tap Social alerts • On to stop receiving these alerts. GPS, party
   timers and quest arrival alerts operate independently. Sign-out clears
   the local binding. Push requires connectivity and Google Play services.
5. Handle a request in GridWild without tapping the Android notification.
   Check that its notification leaves the shade and any unrelated alerts
   remain. Read the latest chat in one room and check that only that room's
   alert clears. Launcher badges depend on the remaining notifications.

## Notification preferences

1. In Layer Controls → Notification preferences, set individual field and
   social categories to Alert, Silent or Off. Use Sound & vibration in Android
   to change system channel behavior. Android can further restrict delivery.
   Settings are saved per player on this installation. Social alerts still
   require a separate opt-in.
2. Quiet hours are off by default. Choose a window that includes the current
   local time and tap Save. Use Test next to Social alerts. Check that a
   notification appears silently. Try again outside the window after the
   one-minute test cooldown. Quiet hours cover every category, including GPS
   interruptions. The active tracking notice and Stop control remain available.
3. The lock screen defaults to the alert type. Generic mode also redacts the
   tray. Hidden mode requests no lock-screen notification. Changing privacy
   clears previously posted notices and refreshes an active walk notice.
4. Set Party chat to Off. Check that a message still appears in the party.
   The phone filters incoming pushes locally. In-game messages, existing
   sharing links, and other installations are unaffected. Copying a link
   by itself does not address a player or trigger a push.

## Messaging setup

The Android build uses the ignored `android/app/google-services.json` for
`com.gridwild.app` in Firebase project `gridwild-field-alerts`. Download it
from Firebase project settings on a fresh checkout before building for push.
The sender credential belongs only in the Supabase secret `GW_PUSH_SENDER`
(base64 service-account JSON with cloudmessaging.messages.create).
Do not bundle a sender credential. FCM auto-initialization is disabled.

The migration `20261228000000_android_social_alerts.sql` checks recipient
sessions, blocks and membership, then queues a one-use ticket via pg_net.
The `field-push` Edge Function uses GridWild account sessions and database
tickets. Deploy with --no-verify-jwt, since GridWild sessions are opaque.
Push is best effort. Existing inbox and chat refresh behavior remains.
To pause all outbound database notifications, disable the three gw_push
triggers on player_interactions, chat_messages and surveys. To retest the
database rules, run native/test/push.sql inside BEGIN and ROLLBACK only.

## Rebuild

From the repository root, use a current Node.js version supported by
Capacitor 8, Git, JDK 21, Android SDK Platform 36 and Build Tools 35.0.0.
On a new checkout set `JAVA_HOME` and `ANDROID_HOME` for the local toolchain.
This Windows checkout can also reuse the tools and debug key in the ignored
`.netlify/native-tools` directory. Keep its `android-user/debug.keystore`
when cleaning the download cache.

```sh
npm --prefix native ci
npm --prefix native run android
```

The build copies only approved client assets to `native/www`, synchronizes
Capacitor, tests the bundle and runs the Android upload unit tests in Gradle.
Run `node --test scripts/test-observation-outbox.js` for shared outbox checks.
New client files need to be
tracked by Git for inclusion. Generated files and the APK stay out of Git.
With Playwright Core available to Node and Chrome installed, run
`node native/test-walk.cjs` from the repository root after the build. It
uses the packaged HUD with simulated bridge calls and no external traffic.
Compile `native/test/AlertRulesCheck.java` alongside `AlertRules.java` with
JDK 21 and run `com.gridwild.app.AlertRulesCheck` for geometry and timer tests.
For a connected development device, the Gradle task `:app:connectedDebugAndroidTest`
checks the package identity and the presence of the bundled HUD.

## Integration

Capacitor serves bundled HTML and JavaScript under the existing HTTPS origin
to preserve relative URLs, CDN access and shared links. MainActivity passes
the connection probe and Netlify function calls through to the network.
The app skips the website service worker. External sign-in opens in the
browser. The Android callback returns a sealed receipt through an App Link.
The system camera handles photo capture and the file provider
shares only the app's Pictures directory. The native bundle adds `walk.js`.
The website does not load the Android bridge or request new permissions.
