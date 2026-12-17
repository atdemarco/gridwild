# Field Party invitations

Open a party you belong to and select **Participants → + Invite**. The panel uses the party on screen. Guests can share the link, search, and send GridWild invites. A permanent GridWild account is needed for mutual friendships and a linked iNaturalist account for Following and DMs. The username search runs on submit. A matching name alone never connects two accounts.

The existing inbox handles party and friend requests. Select **+ Friend** in search or **Add friend** on a player profile. The other explorer can accept or decline. Select **Friends ✓** twice to remove a friend, or **Requested ✓** twice to cancel a request. Recent shows up to 30 account holders who still share membership with you in another party, including ended parties. Blocking prevents requests in either direction.

In **GridWild Account**, turn off the iNaturalist username option to hide the association. A public iNat username can still appear as an iNat result. Following is read on demand. A message goes through the linked sender only after reviewing the text, recipient, and link and pressing **Send message**. The server checks the account and link again. Limit each party to one DM per iNat recipient. Limit each sender to five DMs per ten minutes and twenty per rolling day. A network timeout leaves the reservation in place. Check the iNat sent folder before sharing another way.

The on-device QR code and fallback link carry the same revocable token in the URL fragment. Treat a private link like an invitation that anyone can forward. Replacing it invalidates the old code and link. Current members and explicit inbox invitations are unaffected. Public parties remain joinable through normal discovery. A link opens a confirmation screen. No chat or location details are returned by the preview.

## Local checks

`npm run test:party` runs the Netlify handler tests using local fixtures. For the isolated database and mobile browser tests, install optional tools outside the application dependencies. In PowerShell run

```powershell
npm.cmd install --prefix .netlify/party-tools --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.14 playwright-core@1.55.0
$env:NODE_PATH=(Resolve-Path .netlify/party-tools/node_modules).Path
npm.cmd run test:party:db
npm.cmd run test:party:browser
```

The browser test uses installed Edge or the executable specified in `CHROME_PATH`. It intercepts every page request and uses fixture identities. Set `GW_SCREENSHOTS=1` to save mobile views under `.netlify`. No live iNaturalist messages are sent.

## Rollout and rollback

- Check that the destination already has the existing player interactions schema (`netlify/schema/player_interactions.sql`), parties, accounts, and OAuth connections. Review the Supabase dry run and apply `20261216000000_party_invitations.sql` before releasing the app. The migration extends the existing interaction type constraint. New data lives in separate service-only tables and functions.
- Use the same origin as the configured iNaturalist OAuth callback for real DMs. A localhost link cannot be sent from a production connection. Test one invitation with a consenting recipient before relying on real delivery.
- Change `invites`, `friends`, or `inatSocial` in `js/gw-social-features.js` and release the client and functions together. Turning all three off restores the previous party entry points, keeps on-device QR rendering, and leaves stored relationships intact. No database rollback or data deletion is needed. The offline build refreshes the browser assets.
