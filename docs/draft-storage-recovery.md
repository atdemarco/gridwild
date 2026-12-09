# Draft storage and recovery

Drafts use the `gridwild-drafts` IndexedDB database. Draft metadata and photo blobs
commit in one transaction. Save reports success after that transaction commits;
failed writes keep the editor's working copy open. Confirmed iNaturalist upload
receipts also commit before another photo is sent.

[Unsaved editor work](editor-working-recovery.md) has a separate on-device recovery
copy. Reopening a draft can restore it after a browser restart while preserving
the last explicit Save and Cancel boundary.

## Existing drafts and accounts

The `gw_draft_observations_v1` localStorage array migrates transactionally. The
old copy is removed only after import commits. Malformed data, conflicting IDs,
or a failed migration keep the original copy available for recovery.

Drafts with an existing GridWild upload owner stay with that account. Unassigned
older drafts become device/guest drafts. In **Me → Draft Observations**, a signed-in
user can explicitly recover those drafts into their account. Guest drafts are
not automatically assigned to whoever next signs in on a shared browser.

Signing out hides the account's local drafts. Signing back into that account
restores access, including offline access to photos already on the device.
Local revision checks reject stale writes from another tab.

## Private account backup

Explicitly saved drafts back up their metadata and full draft photo bytes when
the user is signed in and online. These are the upload-quality draft images,
including edited copies. Current capture compression still applies.

The existing `draft_observations` table holds previews and backup references.
Full images use the private Supabase bucket `gridwild-draft-photos`, configured
by `supabase/migrations/20261206000000_private_draft_photos.sql`. The bucket has
no anonymous object-access policies. Account-authenticated Netlify functions
issue per-photo signed upload/download links; credentials stay server-side.

Photo paths are immutable and include an owner, draft/photo ID hashes, and a
SHA-256 content digest. Backup resumes missing files after interruption. A
photo is confirmed only after the storage API reports the expected object size.
Recovery verifies both byte length and SHA-256 before replacing a preview.
The limits are 5 MB per photo and 50 photos per draft.

The draft list distinguishes on-device copies, pending backups, completed
backups, and old preview-only mirrors. Full photos download when a restored
draft is opened or submitted. Previews cannot be exported as edited originals.

## Conflicts and deletion

Account saves compare the version read from the server. A stale device cannot
silently overwrite another device's newer copy. **Keep both versions** saves the
device's version as a separate draft before restoring the current account copy.

Deleting a saved draft records an on-device tombstone before removing local
bytes. Account cleanup retries after reconnection, and hydration skips pending
deletions. A newer account edit blocks deletion rather than losing that edit.
Use **Recover changed account drafts** to restore those newer edits. A small
account deletion marker prevents stale devices from recreating a deleted draft.
Private photo cleanup failures retain references and retry after reconnection.
Deleting a draft does not delete an observation already submitted to iNaturalist.

## Checks

- `npm run test:storage`: authorization, ownership, backup confirmation, metadata
  retries, stale writes, and safe account deletion.
- `npm run test:storage:browser`: real IndexedDB migration and transaction failures,
  full browser restart, account isolation, interrupted transfer, recovery in a
  second browser context, integrity failures, conflicts, and offline deletion.
  This uses local account/storage fixtures; it creates no real observations.
- The browser check finds Chrome/Chromium or accepts `GRIDWILD_TEST_CHROME`.

Persistent browser storage can be requested from the draft list. A completed
account backup is still needed for device-loss recovery. For reopening the app
offline and recovery after phone sleep, see [Offline field reliability](offline-field-reliability.md).
