# W3 · Live updates while walking

The website and Android builds starting with 0.8.3 share a foreground client. Android
notifications, locked-phone tracking, GPS sampling, uploads and the durable
route queue work independently. No socket stays open in the background.

## What wakes each reader

| Change | Refresh | Quiet interval with a healthy connection |
| --- | --- | --- |
| Direct or party chat delivered to this player | Open chats and inbox | 60 seconds for chat |
| Invitations, friend requests, mail, responses and read receipts | Inbox | 120 seconds |
| Block or unblock | Inbox, open chats and nearby players | Same limits as those readers |
| Party membership, active party or party settings | Party and nearby players | 120 seconds with controls closed |
| Party evidence or activity | Party | 30 seconds while using Party |
| A different party member uploads a route batch | Party and nearby players | At most one route-triggered read per reader every 15 seconds |

Starting with Android 0.8.5 and the matching web client, route signals from
other walkers share one pending read per reader. A join, departure or block
can move that read earlier. Chat and inbox keep their own timing.
The ten-minute simulation with ten walkers submitting staggered batches
every 30 seconds counted 80 party and nearby reads per phone, down from
280 before grouping. Regular polling also made 80 reads. This measures
those two endpoints only. Supabase still delivers individual batch signals.

Opening, writing, waking and reconnecting still read current data. A private
party can discover a join before its next scheduled check. The final minutes
and scheduled starts keep timer checks. The public party list shares party
refreshes so a new public party doesn't wake every phone nationwide.

An empty map checks at roughly one-minute intervals. A pan of a quarter of the
search radius or a 25% change of radius can prompt an earlier check, subject
to the existing eight-second limit. Occupied maps keep 15-second checks.
When sharing HUD presence, a stationary player with an empty map and no
group can skip redundant updates for up to 45 seconds between GPS samples.
Five meters of movement or accuracy change, or 15° of heading change, lets
the next regular update through. No viewed region is registered with Realtime.

## Access and recovery

The existing authenticated inbox offers a rotating, opaque topic on the
player's current account session. The five-minute lease renews during normal
inbox checks. The socket uses the Supabase publishable key and a private
channel. GridWild sends an event name and `{}`. Hosted `realtime.send` adds
a random message `id`. The HUD ignores the payload and refreshes through
the signed-in readers. No account, message content or location goes into
the broadcast. The topic acts
as a short-lived receive capability. Keep it out of logs, URLs and storage.
The GridWild session token goes only to existing GridWild endpoints.

Database triggers target current, unexpired sessions. Incoming chat follows
the existing unread rules. Authoritative data still passes through the
existing reader permissions. SQL groups duplicate changes within one
transaction. The client groups bursts and periodically reconciles. A missed
heartbeat, refused join, expired lease or missing configuration restores
normal polling. Guests continue using the original readers.

A refresh that finds an ended, missing or inaccessible party dismisses it
on the phone. The server clears the saved active party only if its ID still
matches the one being refreshed. Older clients can send an unqualified
clear, so the handler first checks for a valid current membership. Test
this with one phone offline while a second phone starts a new walk.

## Rollout and rollback

The GridWild production database has the sessions and claims protection
(`20270103010000`) and W3 (`20270105000000`). Public Realtime channels are
disabled. The hosted check used the local inbox handler, a disposable
session and a publishable-key connection. It verified receipt of an access
hint, rejection of client broadcasts, denial of public and unissued private
topics, and loss of delivery and rejoin access after revocation. This
database rollout did not enable live updates in the deployed app.

Production also has W2 (`20270104000000`) and W4 (`20270106000000`), applied
after W3. A second dry run found no pending walk migrations in the isolated
release directory. A hosted test verified that the private solo flag clears
when a second walker joins, that only members can read the route, and that
retries, edits and deletions produce the expected changes. Ending the party
cleared change history and kept the recap points. All test rows rolled back.
The database now records route changes. Using the new receipt and incremental
reads on phones still requires the matching functions and client release.

### W3 release checklist

1. Keep `GW_LIVE_UPDATES` unset during initial rollout. Run
   `supabase db query --remote --read-only --file supabase/sql/check_walk_live_access.sql`
   on the intended project. Apply `20270103010000_protect_gridwild_sessions_and_claims.sql`
   to restrict sessions and identification claims to the backend before
   distributing a publishable key. Check that both `sessions_and_claims_protected`
   and `server_access` are true. Review the project's
   [publishable key permissions](https://supabase.com/docs/guides/api/api-keys)
   before exposing a key. Audit anonymous table, view and RPC access, including
   account, session, location and chat data. Verify the existing policies on
   `realtime.messages` don't allow arbitrary reads or writes.
2. Apply `supabase/migrations/20270105000000_walk_live_hints.sql` after chat
   cues. Verify [private channel authorization](https://supabase.com/docs/guides/realtime/authorization)
   and disable public Realtime access after checking other consumers. Test a
   private join and a denied join against a hosted test project. Rerun the
   catalog check. Expect the feed table and RPC checks to pass, with only
   `gridwild_receive_live SELECT {anon}` on Realtime messages. Use a disposable
   session and the publishable key. An issued private topic should receive a
   server hint. A random private topic and a public channel should both be
   denied. A service-role socket would bypass the client access rules.
3. Deploy the matching functions and HUD. Set `SUPABASE_PUBLISHABLE_KEY`
   to the project's `sb_publishable_` key in the functions environment and
   enable `GW_LIVE_UPDATES=on` for the test environment first. Only that
   public key format is accepted. Never put a secret or service key in the app.
4. Test two accounts, a second device on one account, a block, leaving a
   party, a network interruption and a screen lock. Compare Netlify requests,
   function time and bytes alongside Supabase messages, concurrent connections
   and database load. Include a crowded party and a quiet private walk.
5. To roll back, turn off `GW_LIVE_UPDATES` in the deployed functions.
   Existing leases stop renewing and expire within five minutes. Clients
   keep polling. The additive migration can stay in place.

## Local checks

- `node --test scripts/test-walk-traffic.js` uses a virtual walk and clock.
- `node --test scripts/test-live-feed-db.js` uses PGlite with a local substitute
  for `realtime.send`. Include `@electric-sql/pglite` on `NODE_PATH`.
- `node scripts/test-live-browser.js` uses Playwright Core, Chrome and a local
  WebSocket fixture. Set `CHROME_PATH` and optionally pass
  `native/android/app/src/main/assets/public` to test the Android bundle.

## Incremental party routes

W4 works with polling and with W3. After the first route download, the web
HUD or Android app (0.8.4 and later) sends the last revision with its regular party
refresh. The server includes each affected point once and lists IDs that
were removed. The phone sorts points by capture time and overlays pending
GPS fixes from its outbox. This keeps a late upload in the right place.
The HUD sorts the first page set even when the Party sheet code loads later.
The GPS filter compares each new fix to that walker's own previous fix.

The revision and confirmed points live in memory for one viewer and party.
Changing either, restarting the app or falling behind the change history
requires another snapshot. While disconnected, a running app keeps its
last complete route. During a large snapshot it requests up to 1,000 points
per page in ID order, then reconciles changes since page one. Interrupting
a page leaves the old route intact. A late read cannot undo a write receipt.
Recaps, replay and location repair continue to use complete routes.

### Rollout and fallback

1. Apply `supabase/migrations/20270106000000_party_route_changes.sql` before
   releasing the matching functions and HUD. No historical backfill is needed.
   The service-only reader checks membership on every page. The database
   keeps at most 64 batches of changed point IDs per active party, discarding
   them when the party ends. More than 2,000 changes trigger a fresh snapshot.
2. Check an existing walk, a second device, leaving and rejoining, a period
   offline, and the final distance and replay. A quiet refresh should have
   an empty route array and an unchanged revision. During a walk the array
   in a response can be partial. Only the HUD's assembled route is complete.
3. Set `GW_PARTY_ROUTE_SYNC=off` in the functions to use the earlier full
   reader. This leaves the bounded database history in place. Older clients
   and servers also use full reads. The W3 socket switch is independent.

### Measurement

With PGlite on `NODE_PATH`, run
`node --test scripts/test-party-route-sync-db.js scripts/test-party-route-rpc-db.js`.
The local 52-minute example records one fix per walker every eight seconds,
with two walkers and 104 reads by one viewer. It compares the same point
objects in full and incremental responses, including the revision header.
Uncompressed route JSON fell from 9,555,136 bytes to 194,639 bytes with all
780 points accounted for. The test holds request count constant. Other
party fields, network compression, uploads, function runtime, database
write costs and production credit usage are outside that measurement.
