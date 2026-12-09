# Unsaved observation editor recovery

The editor protects a separate working copy in the on-device
`gridwild-editor-recovery` IndexedDB database. It does not replace the saved draft,
set `editorSavedAt`, authorize an upload, or send the working copy to account backup.
Use **Save draft** to commit changes and make them eligible for private backup.

Notes and metadata, added/deleted photos, primary photo selection, image transforms,
the selected photo and editor tab are included. Image adjustments remain unbaked
until Save, so recovery does not create duplicate edited copies. Added photos have
their full compressed draft bytes stored as blobs; unchanged image bytes are reused
by content digest. Metadata and new blobs commit atomically, retaining the previous
checkpoint if storage fails. Photos are verified by SHA-256 when recovered.

Typing is checkpointed after 350 ms of inactivity, with a 1.5-second maximum wait
during continuous input. The editor also flushes when the page hides or leaves.
The fixed-height recovery status distinguishes protecting, protected and failed
writes. An abrupt OS termination can still lose changes since the last completed
checkpoint; waiting for **Unsaved work protected on this device** confirms a write.
Recovery is local to that browser/device and does not cover loss of the device.

After reopening GridWild, **Me → Draft Observations** labels recoverable drafts
with **Recover edits**. Opening one offers recovery; **Not now** leaves both copies
untouched. Account-scoped records stay with their original GridWild account. Guest
working copies stay in device scope. Signing out closes the editor and hides the
previous account's recovery until that account returns.

If saved content changed after the checkpoint, the dialog offers **Recover separate
draft**. Saving then creates a new observation draft, preserving the newer saved
one and clearing all old iNaturalist upload identities from the new copy. Recovery
never automatically merges competing changes or queues a submission.

Cancel retains the existing confirmation: a never-saved observation is discarded
in full, while a saved observation loses only the staged edits. Pending checkpoint
writes finish before cleanup, so discarded work cannot be recreated by a late
autosave. A newer competing draft is retained. Explicit deletion also removes its
recovery blobs. Version comparisons prevent stale editors replacing another
editor's recovery. A saved commit marker prevents replay if cleanup after Save
fails; subsequent edits may replace that already-consumed checkpoint.

## Checks

- `npm run test:editor`: saved/working separation, write failures, in-flight writes,
  Cancel, newer drafts, copy recovery, photo baking, gestures and upload consent.
- `npm run test:editor:browser`: actual app, real IndexedDB, full offline restarts,
  normal recovery dialogs and draft list, complete photo bytes and transforms,
  mobile controls, account changes, storage failures, concurrent writers, integrity
  checks and cleanup recovery. Uses local server fixtures and disposable Chrome;
  it does not submit observations or deploy anything.
