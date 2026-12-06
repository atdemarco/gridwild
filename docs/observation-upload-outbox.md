# Observation upload outbox

Choosing **Submit to iNaturalist**, then confirming **Queue submission**, saves the
reviewed draft and a durable submission request before any provider write. The
editor closes immediately. **Me → Draft Observations** shows waiting, uploading,
submitted, paused, and needs-attention states, plus retry, pause and remove controls.
Saving a draft alone never authorizes a submission. Existing partial uploads are
not automatically added to the outbox.

Offline queuing uses the iNaturalist ID and username previously verified for this
GridWild account on this device. First connect online to establish that association.
The worker verifies both accounts again before sending anything. A changed login,
missing capture location, unavailable original photo, changed reviewed content,
or a permanent provider validation error requires attention. Removing a job keeps
the draft; any existing observation on iNaturalist remains there.

Jobs live in the existing IndexedDB `meta` store, scoped to their GridWild owner.
Each job holds IDs, a fingerprint of reviewed content, timestamps and state. It
contains no session tokens, API JWTs, signed URLs or photo data. Submission intent
is local to this device; account photo backups do not authorize other devices to
upload. Pending jobs block draft editing and deletion until removed. Requests and
draft revisions are checked together in an IndexedDB transaction when enqueueing.

## Recovery and concurrency

Uploads run while the app is open, visible, signed in and connected. Closing the
browser does not leave a server-side uploader running. Reopening or reconnecting
wakes pending jobs. Sleep and loss of connection pause in-flight requests; transient
failures retry with backoff. Rate limiting pauses the whole outbox and honors
`Retry-After`. Validation and account errors retain the job for review.

A Web Lock serializes workers across tabs. An IndexedDB lease supports browsers
without Web Locks, expires after a crashed worker, and is checked before each
provider write. A reopened worker holding the Web Lock can reclaim abandoned jobs
immediately. Confirmed observation/photo receipts commit before the next write.
The same saved UUIDs are reused after ambiguous responses, supported by iNaturalist's
[observation creation](https://github.com/inaturalist/inaturalist/blob/main/app/controllers/observations_controller.rb)
and [observation-photo creation](https://github.com/inaturalist/inaturalist/blob/main/app/controllers/observation_photos_controller.rb)
handlers. Confirmed photos are skipped. Successful submissions still emit the
existing event used for quest-evidence discovery.

## Checks

- `npm run test:outbox`: consent, durable enqueue failures, restart recovery,
  ambiguous receipts, partial uploads, two workers, account isolation, frozen
  review content, rate limiting and permanent errors.
- `npm run test:outbox:browser`: real editor and IndexedDB, offline queueing,
  full browser restarts, concurrent tabs, interrupted photos, queue write failure,
  removal and narrow-phone controls. Uses local fixtures and submits no real observations.
- `npm run test:storage:browser` continues to check existing draft migration,
  private backup, recovery, conflicts and deletion behavior.
