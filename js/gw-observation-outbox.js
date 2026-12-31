// Durable, device-local consent to submit a reviewed observation. No credentials or photos in jobs.
(function () {
  const storage = window.GridWildDraftStorage;
  if (!storage?.changeMeta) return;
  const KEY = "observation-outbox",
    ACTIVE = new Set(["queued", "uploading", "needs_attention", "paused"]);
  const drafts = () => window.GridWildDraftObservations;
  const copy = (value) => JSON.parse(JSON.stringify(value));
  let cache = null,
    cacheOwner = null,
    worker = null,
    timer = null,
    controller = null,
    currentDraftId = null;
  const state = { running: false, error: "" };
  const blank = () => ({ jobs: [], identity: null, lease: null, cooldownUntil: 0 });
  const actor = () => [storage.owner(), window.GridWildAPI?.getSessionToken?.()].join(":");
  const signedIn = () =>
    storage.owner() === `player:${window.GridWildAPI?.getPlayerId?.()}` &&
    !!window.GridWildAPI?.getSessionToken?.();
  const notify = () => window.dispatchEvent(new CustomEvent("gwObservationOutboxChanged"));
  const stopped = (
    message = "Upload paused. It will resume when GridWild is open and connected."
  ) => Object.assign(new Error(message), { code: "OUTBOX_PAUSED" });
  const attention = (message) => Object.assign(new Error(message), { code: "OUTBOX_ATTENTION" });
  async function load() {
    await storage.ready();
    const owner = storage.owner();
    const value = await storage.readMeta(KEY);
    if (owner !== storage.owner()) throw stopped("Account changed.");
    cache = value || blank();
    cacheOwner = owner;
    notify();
    return copy(cache);
  }
  async function change(update, expectedDraft) {
    const owner = storage.owner();
    const value = await storage.changeMeta(KEY, (old) => update(old || blank()), expectedDraft);
    if (owner === storage.owner()) {
      cache = value;
      cacheOwner = owner;
      notify();
    }
    return value;
  }
  const getJobs = () => (cacheOwner === storage.owner() ? copy(cache?.jobs || []) : []);
  const getJob = (id) => getJobs().find((job) => job.draftId === id) || null;
  const android = window.GridWildNativeUploads?.({
    load,
    change,
    getJob,
    signature,
    drafts,
    signedIn,
    actor,
    notify,
    schedule
  });
  const isPending = (id) => ACTIVE.has(getJob(id)?.status);
  function status(id) {
    const job = getJob(id);
    if (!job) return null;
    const draft = drafts()?.getDraft(id),
      done = Object.keys(draft?.handoff?.uploadedPhotoIds || {}).length;
    const label =
      job.status === "completed"
        ? "Submitted to iNaturalist"
        : job.status === "uploading"
          ? `Uploading · ${done}/${job.photoCount} photos`
          : job.status === "needs_attention"
            ? "Needs attention"
            : job.status === "paused"
              ? "Upload paused"
              : navigator.onLine === false
                ? "Waiting for connection"
                : !signedIn()
                  ? "Sign in to resume upload"
                  : android
                    ? android.label(job)
                    : "Queued for submission";
    return {
      ...job,
      label,
      pending: ACTIVE.has(job.status),
      busy: android
        ? !!job.nativeBusy
        : cache?.lease?.draftId === id && cache.lease.expiresAt > Date.now()
    };
  }
  async function rememberIdentity() {
    const user = window.GridWildINatAuth?.getUser?.();
    if (!signedIn() || !user?.id || !window.GridWildINatAuth?.isConnected?.()) return;
    const who = actor();
    await change((value) => {
      if (who !== actor()) throw stopped();
      value.identity = {
        id: Number(user.id),
        login: String(user.login || window.GridWildINatAuth.getUsername?.() || user.id),
        verifiedAt: new Date().toISOString()
      };
      for (const job of value.jobs)
        if (
          !android &&
          job.status === "needs_attention" &&
          job.blocked === "auth" &&
          job.inatUserId === Number(user.id)
        ) {
          job.status = "queued";
          job.error = "";
          job.nextAttemptAt = 0;
        }
      return value;
    });
  }
  async function submissionIdentity() {
    await load();
    if (navigator.onLine !== false && signedIn() && !window.GridWildINatAuth?.isConnected?.()) {
      try {
        await window.GridWildINatAuth.refresh();
      } catch (error) {
        if ([401, 403].includes(error.status)) throw error;
      }
    }
    await rememberIdentity();
    if (!storage.owner().startsWith("player:") || !cache?.identity)
      throw Object.assign(
        attention(
          "Connect iNaturalist while online before queuing submissions on this device. Your draft can still be saved."
        ),
        { code: "OUTBOX_CONNECT" }
      );
    return copy(cache.identity);
  }
  function signature(draft) {
    return storage.stableJson([
      draft.notes || "",
      draft.observedAt || draft.createdAt,
      draft.location,
      draft.suggestedId || {},
      draft.captiveCultivated || "unsure",
      draft.primaryPhotoId,
      (draft.photos || []).map((photo) => [
        photo.id,
        photo.name,
        photo.contentSha256 || photo.backup?.sha256 || ""
      ])
    ]);
  }
  async function enqueue(id, identity, field = window.GridWildFieldSync?.submission()) {
    await load();
    const who = actor();
    const verified = await submissionIdentity();
    if (verified.id !== identity?.id)
      throw attention("The iNaturalist account changed. Review and confirm the submission again.");
    let draft = drafts().getDraft(id);
    if (!draft) throw attention("Draft not found.");
    if (draft.status === "uploaded") return { ok: true, submitted: true };
    drafts().validateSubmission(draft);
    if (draft.handoff?.inatUserId && Number(draft.handoff.inatUserId) !== verified.id)
      throw attention("Reconnect the iNaturalist account used for this observation.");
    if (getJob(id) && ACTIVE.has(getJob(id).status)) return { ok: true, queued: true };
    if (
      draft.photos.some(
        (photo) => (photo.serverPreview && !photo.backup) || (!photo.dataUrl && !photo.backup)
      )
    )
      throw attention("Restore the full draft photos before submitting.");
    // Retry identities commit before the job authorizes any provider write.
    const firstSave = draft.editorSavedAt === null && !draft.handoff?.inatObservationId;
    draft.editorSavedAt ||= new Date().toISOString();
    draft.handoff = {
      ...draft.handoff,
      gridwildPlayerId: window.GridWildAPI.getPlayerId(),
      inatUserId: verified.id,
      observationUUID: draft.handoff?.observationUUID || window.crypto.randomUUID(),
      photoUUIDs: { ...draft.handoff?.photoUUIDs },
      uploadedPhotoIds: { ...draft.handoff?.uploadedPhotoIds }
    };
    for (const photo of draft.photos)
      draft.handoff.photoUUIDs[photo.id] ||= window.crypto.randomUUID();
    draft = await drafts().upsertDraft(draft);
    if (who !== actor()) throw stopped("Account changed before the upload request was saved.");
    for (let attempt = 0; attempt < 3; attempt++) {
      const latest = drafts().getDraft(id);
      if (!latest || signature(latest) !== signature(draft))
        throw attention("The draft changed. Review and submit it again.");
      try {
        await change((value) => {
          if (who !== actor()) throw stopped();
          if (value.jobs.some((job) => job.draftId === id && ACTIVE.has(job.status))) return value;
          value.jobs = value.jobs.filter((job) => job.draftId !== id);
          value.jobs.push({
            ...(android ? { native: true, field } : {}),
            id: window.crypto.randomUUID(),
            draftId: id,
            playerId: window.GridWildAPI.getPlayerId(),
            inatUserId: verified.id,
            inatLogin: verified.login,
            fingerprint: signature(latest),
            photoCount: latest.photos.length,
            status: "queued",
            queuedAt: new Date().toISOString(),
            attempts: 0,
            nextAttemptAt: 0,
            error: ""
          });
          return value;
        }, latest);
        break;
      } catch (error) {
        if (!error.draftStorageConflict || attempt === 2) throw error;
      }
    }
    // Batch submission can be a draft's first save without opening the editor.
    if (firstSave && who === actor()) {
      window.dispatchEvent(new CustomEvent("gwPhotoObservationSaved", { detail: { draftId: id } }));
    }
    if (android) await android.submit(id);
    else schedule();
    return { ok: true, queued: true };
  }
  async function retry(id) {
    if (android) return android.action(id, "retry");
    await load();
    await change((value) => {
      const job = value.jobs.find((row) => row.draftId === id);
      if (job && job.status !== "uploading" && job.status !== "completed") {
        job.status = "queued";
        job.nextAttemptAt = 0;
        job.error = "";
        job.blocked = null;
      }
      return value;
    });
    schedule(0);
  }
  async function remove(id) {
    if (android) return android.action(id, "remove");
    await load();
    await change((value) => {
      const job = value.jobs.find((row) => row.draftId === id);
      if (value.lease?.draftId === id && value.lease?.expiresAt > Date.now())
        throw attention("This upload is in progress. Pause it and wait before removing it.");
      value.jobs = value.jobs.filter((row) => row.draftId !== id);
      return value;
    });
  }
  async function pause(id) {
    if (android) return android.action(id, "pause");
    await change((value) => {
      const job = value.jobs.find((row) => row.draftId === id);
      if (job && job.status !== "completed") {
        job.status = "paused";
        job.error = "Paused by you.";
      }
      return value;
    });
    if (currentDraftId === id) controller?.abort(stopped("Upload paused by you."));
  }
  function schedule(delay = 500) {
    window.clearTimeout(timer);
    timer = window.setTimeout(
      () =>
        process().catch((error) => {
          state.error = error.message;
          notify();
        }),
      Math.max(0, delay)
    );
  }
  async function process() {
    if (android) {
      if (document.hidden) return;
      state.error = "";
      return android.process();
    }
    if (worker) return worker;
    if (document.hidden || navigator.onLine === false || !signedIn()) return;
    const who = actor(),
      leaseId = window.crypto.randomUUID();
    const run = async (exclusive = false) => {
      await load();
      let acquired = false;
      await change((value) => {
        if (!exclusive && value.lease && value.lease.expiresAt > Date.now()) return value;
        value.lease = { id: leaseId, expiresAt: Date.now() + 90000 };
        acquired = true;
        for (const job of value.jobs) if (job.status === "uploading") job.status = "queued";
        return value;
      });
      if (!acquired) {
        schedule(30000);
        return;
      }
      state.running = true;
      state.error = "";
      notify();
      const aborter = new AbortController();
      controller = aborter;
      const assertWorker = () => {
        if (
          who !== actor() ||
          document.hidden ||
          navigator.onLine === false ||
          aborter.signal.aborted
        )
          throw stopped();
      };
      const guard = async (job) => {
        assertWorker();
        const value = await storage.readMeta(KEY);
        assertWorker();
        const current = value?.jobs.find((row) => row.id === job.id);
        if (value?.lease?.id !== leaseId || !current || current.status !== "uploading")
          throw stopped();
        if (Number(window.GridWildINatAuth?.getUser?.()?.id) !== job.inatUserId)
          throw attention(`Reconnect iNaturalist as @${job.inatLogin} to resume this submission.`);
        const draft = drafts().getDraft(job.draftId);
        if (!draft || signature(draft) !== job.fingerprint)
          throw attention(
            "This draft changed after submission was requested. Remove it from the outbox, review it, and submit again."
          );
        await change((latest) => {
          if (latest.lease?.id !== leaseId) throw stopped();
          latest.lease.expiresAt = Date.now() + 90000;
          return latest;
        });
      };
      const heartbeat = window.setInterval(() => {
        if (who !== actor() || document.hidden) {
          aborter.abort(stopped());
          return;
        }
        change((value) => {
          if (value.lease?.id !== leaseId) throw stopped();
          value.lease.expiresAt = Date.now() + 90000;
          return value;
        }).catch(() => aborter.abort(stopped()));
      }, 20000);
      try {
        while (true) {
          assertWorker();
          await load();
          const value = cache,
            now = Date.now();
          if (value.cooldownUntil > now) {
            schedule(value.cooldownUntil - now);
            break;
          }
          const job = value.jobs.find((row) => row.status === "queued" && row.nextAttemptAt <= now);
          if (!job) {
            const next = value.jobs
              .filter((row) => row.status === "queued")
              .map((row) => row.nextAttemptAt)
              .sort((a, b) => a - b)[0];
            if (next) schedule(next - now);
            break;
          }
          currentDraftId = job.draftId;
          await change((latest) => {
            if (latest.lease?.id !== leaseId) throw stopped();
            latest.lease.draftId = job.draftId;
            const row = latest.jobs.find((row) => row.id === job.id);
            if (row) {
              row.status = "uploading";
              row.attempts++;
            }
            return latest;
          });
          let error = null,
            result;
          try {
            const connection = await window.GridWildINatAuth.refresh();
            assertWorker();
            if (!connection || Number(connection.user.id) !== job.inatUserId)
              throw Object.assign(
                attention(`Reconnect iNaturalist as @${job.inatLogin} to resume this submission.`),
                { blocked: "auth" }
              );
            await guard(job);
            result = await drafts().uploadToINaturalist(job.draftId, {
              signal: aborter.signal,
              guard: () => guard(job)
            });
          } catch (caught) {
            error = caught;
          }
          if (who !== actor()) break;
          await change((latest) => {
            if (latest.lease?.id !== leaseId) throw stopped();
            const row = latest.jobs.find((item) => item.id === job.id);
            if (!row) return latest;
            if (!error) {
              row.status = "completed";
              row.completedAt = new Date().toISOString();
              row.observationId = result.observationId;
              row.error = "";
              return latest;
            }
            if (row.status === "paused") return latest;
            const temporary =
              error.code === "OUTBOX_PAUSED" ||
              error.code === "GRIDWILD_INAT_TIMEOUT" ||
              error.name === "AbortError" ||
              error instanceof TypeError ||
              error.status === 429 ||
              error.status >= 500;
            row.status = temporary ? "queued" : "needs_attention";
            row.error = error.message;
            row.blocked =
              error.blocked ||
              ([401, 403].includes(error.status) ? "auth" : temporary ? "connection" : null);
            row.nextAttemptAt = temporary
              ? Date.now() + Math.min(300000, 30000 * 2 ** Math.min(row.attempts - 1, 4))
              : 0;
            if (error.status === 429) {
              row.blocked = "rate";
              latest.cooldownUntil = Date.now() + Math.max(60000, error.retryAfterMs || 0);
              row.nextAttemptAt = latest.cooldownUntil;
            }
            return latest;
          });
          if (error?.status === 429 || aborter.signal.aborted) break;
        }
      } catch (error) {
        if (error.code !== "OUTBOX_PAUSED") throw error;
      } finally {
        window.clearInterval(heartbeat);
        if (controller === aborter) controller = null;
        currentDraftId = null;
        state.running = false;
        if (who === actor())
          await change((value) => {
            if (value.lease?.id === leaseId) value.lease = null;
            return value;
          });
        notify();
        if (
          who === actor() &&
          !document.hidden &&
          navigator.onLine !== false &&
          getJobs().some((job) => job.status === "queued")
        )
          schedule(30000);
      }
    };
    const locks = navigator.locks;
    if (!locks && storage.getState().mode !== "indexeddb")
      throw attention(
        "Automatic uploads need this browser’s durable storage. Keep your drafts and use a supported browser."
      );
    worker = Promise.resolve(
      locks
        ? locks.request(
            "gw-observation-outbox:" + storage.owner(),
            { ifAvailable: true },
            (lock) => {
              if (lock) return run(true);
              schedule(30000);
            }
          )
        : run()
    )
      .catch((error) => {
        if (who === actor()) {
          state.error = error.message;
          notify();
        }
        throw error;
      })
      .finally(() => {
        worker = null;
        if (who !== actor()) schedule(0);
      });
    return worker;
  }
  window.addEventListener("gwDraftMetaChanged", (event) => {
    if (event.detail?.name === KEY)
      load()
        .then(() => {
          if (
            currentDraftId &&
            (!getJob(currentDraftId) || getJob(currentDraftId)?.status === "paused")
          )
            controller?.abort(stopped());
        })
        .catch(() => {});
  });
  window.addEventListener("gwINatAuthChanged", () => {
    rememberIdentity()
      .then(() => schedule())
      .catch(() => {});
  });
  window.addEventListener("gwINatDisconnected", () =>
    change((value) => {
      value.identity = null;
      return value;
    }).catch(() => {})
  );
  window.addEventListener("gwAccountChanged", () => {
    controller?.abort(stopped());
    cache = null;
    cacheOwner = null;
    load()
      .then(() => schedule())
      .catch(() => {});
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) controller?.abort(stopped());
    else schedule(0);
  });
  window.addEventListener("offline", () => controller?.abort(stopped()));
  ["online", "gwConnectionRestored"].forEach((event) =>
    window.addEventListener(event, () => {
      if (!signedIn()) return;
      change((value) => {
        for (const job of value.jobs)
          if (job.status === "queued" && job.blocked === "connection") job.nextAttemptAt = 0;
        return value;
      })
        .then(() => schedule(0))
        .catch(() => {});
    })
  );
  ["focus", "gwBootstrapReady"].forEach((event) =>
    window.addEventListener(event, () => schedule(0))
  );
  window.GridWildObservationOutbox = {
    linkedUser: () => cacheOwner === storage.owner() ? cache?.identity?.id : null,
    load,
    getJobs,
    getJob,
    status,
    isPending,
    enqueue,
    retry,
    pause,
    remove,
    process,
    submissionIdentity,
    signature,
    getState: () => ({ ...state })
  };
  load()
    .then(() => rememberIdentity())
    .then(() => schedule())
    .catch(() => {});
})();
