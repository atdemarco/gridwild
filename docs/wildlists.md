# Wildlist links

The editable collection lives on the device. Sign in and choose **Share** in
My Wildlists or in the viewer to review the public title and select up to 200
finds. **Create and copy link** creates an unlisted, read-only snapshot.
Anyone with the link can open or forward it, including a guest.

The app checks the public iNaturalist records before offering finds for sharing
and again whenever a recipient opens the link. Drafts, missing records, and
private or obscured observations are omitted. Public records can include
locations. Review the title for sensitive details before sharing.

GridWild stores the title, ordered observation IDs, owner, creation time and a
random link token. The guest response contains only the title and IDs. Photos,
descriptions, private locations and party metadata stay out of the snapshot.
The viewer loads current public details without joining them to local drafts.

Editing or deleting a local collection leaves its snapshots intact. Use
**My Wildlists → Manage shared links** on any device signed into the same
account to copy or revoke them. Revocation prevents future opens. Already
viewed or copied material can remain with recipients. Sharing the same selection
and title after revocation creates a new token. Old `?gw_playlist=` links
continue to work on the original device.

## Release and local checks

The `wildlists` Netlify function depends on
`supabase/migrations/20270102000000_wildlist_sharing.sql`. The database
migration must precede enabling sharing in a deployed build. The web and
Android clients use `/open/?wildlist=<token>`.

Run `npm run test:field:flows` with `playwright-core` and
`@electric-sql/pglite` on the Node module path, as in the
[party tests](party-invites.md). Set `CHROME_PATH` if necessary. After a local
Android sync, `npm run test:field:flows -- --android` runs the same checks
against the packaged web assets with a simulated App Link. Both use an
in-memory database, local session fixtures and intercepted network requests.
