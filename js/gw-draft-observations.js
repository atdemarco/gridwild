// -----------------------------------------------------------------------------
// GridWild Draft Observations
// One observation may contain many photos.
// iNaturalist uploads use the account's saved authorization.
// -----------------------------------------------------------------------------

(function () {
  const STORAGE_KEY = "gw_draft_observations_v1";
  const PRIMARY_CAPTURE_MAX_SIDE = 1000;
  const PRIMARY_CAPTURE_QUALITY = 0.62;
  const FALLBACK_CAPTURE_MAX_SIDE = 720;
  const FALLBACK_CAPTURE_QUALITY = 0.5;
  const SERVER_PREVIEW_LINEAR_RATIO = 0.05;
  const SERVER_PREVIEW_MIN_SIDE = 96;
  const SERVER_PREVIEW_MAX_SIDE = 240;
  const SERVER_PREVIEW_QUALITY = 0.48;
  const SERVER_MIRROR_DEBOUNCE_MS = 1400;
  const SERVER_MIRROR_MAX_DRAFTS = 50;
  const SERVER_PREVIEW_POLICY = "gridwild_preview_linear_5pct";
  const CAPTURE_GPS_MAX_AGE_MS = 60000;
  const storage = window.GridWildDraftStorage;
  let pendingCaptureDraft = null;
  let pendingCaptureOwner = null;
  const ready = () => storage?.ready() || Promise.resolve();
  let activeDraftId = null;
  let mirrorTimer = null;
  let mirrorSyncInFlight = false;
  let mirrorSyncQueued = false;
  let mirrorUnavailableUntil = 0;
  let serverHydratedForPlayerId = null;

  function nowISO() {
    return new Date().toISOString();
  }

  function isServerMirrorEligible() {
    return Boolean(
      window.GridWildAPI?.getPlayerId?.() &&
      window.GridWildAPI?.getSessionToken?.() &&
      window.GridWildAPI?.upsertDraftObservationMirrors
    );
  }

  function noteMirrorUnavailable(unavailable = true) {
    if (!unavailable) return;
    mirrorUnavailableUntil = Date.now() + 60 * 1000;
  }

  function suppressMirrorError(err) {
    const message = String(err?.message || "");
    if (err?.status === 401 || /GridWild login expired|account session/i.test(message)) return;
    if (/draft_observations|schema cache|relation .* does not exist/i.test(message)) {
      noteMirrorUnavailable(true);
      return;
    }

    console.warn("Could not mirror draft observations:", err);
  }

  function loadDrafts() {
    if (storage) return storage.list();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function isQuotaExceededError(err) {
    if (err?.isGridWildDraftQuotaError) return true;

    return (
      err?.name === "QuotaExceededError" ||
      err?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      err?.name === "GridWildDraftQuotaError" ||
      err?.code === 22 ||
      err?.code === 1014 ||
      /quota|exceeded/i.test(String(err?.message || ""))
    );
  }

  function compactDraftsForStorage(drafts) {
    return (drafts || [])
      .filter((draft) => {
        if (!draft?.id) return false;
        if (draft.id === activeDraftId) return true;
        if ((draft.photos || []).length > 0) return true;
        if (String(draft.notes || "").trim()) return true;
        return draft.handoff?.status && draft.handoff.status !== "not_sent";
      })
      .map((draft) => {
        if (draft.status !== "uploaded") return draft;

        return {
          ...draft,
          photos: [],
          primaryPhotoId: null,
          storageCompactedAt: nowISO()
        };
      });
  }

  function saveDrafts(drafts, options = {}) {
    if (storage)
      return (async () => {
        await ready();
        const ids = new Set((drafts || []).map((draft) => draft.id));
        for (const existing of storage.list())
          if (!ids.has(existing.id)) await storage.remove(existing.id, existing._storageRevision);
        for (const draft of drafts || []) await storage.put(draft);
        window.dispatchEvent(new CustomEvent("gwDraftObservationsChanged"));
        if (options.mirror !== false) scheduleServerMirror();
      })();
    const rows = drafts || [];

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
    } catch (err) {
      if (!isQuotaExceededError(err)) throw err;

      const compacted = compactDraftsForStorage(rows);

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(compacted));
      } catch (retryErr) {
        if (!isQuotaExceededError(retryErr)) throw retryErr;

        const storageErr = new Error(
          "Draft photo storage quota is full. Delete or upload older draft observations, then try again."
        );
        storageErr.name = "GridWildDraftQuotaError";
        storageErr.isGridWildDraftQuotaError = true;
        throw storageErr;
      }
    }

    window.dispatchEvent(new CustomEvent("gwDraftObservationsChanged"));
    if (options.mirror !== false) {
      scheduleServerMirror();
    }
  }

  function coordinate(value, limit) {
    if (value == null || value === "" || typeof value === "boolean") return null;
    const number = Number(value);
    return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
  }

  function locationAccuracy(value) {
    if (typeof value === "boolean") return null;
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.max(1, Math.round(number)) : null;
  }

  function hasUsableLocation(location) {
    return (
      coordinate(location?.lat, 90) !== null &&
      coordinate(location?.lng, 180) !== null &&
      location?.source !== "missing" &&
      (location?.source === "gps" || locationAccuracy(location?.accuracyMeters) !== null)
    );
  }

  function gpsLocation(fix, timestamp) {
    const lat = coordinate(fix?.latitude, 90),
      lng = coordinate(fix?.longitude, 180);
    const time = Number(timestamp),
      age = Date.now() - time;
    if (
      lat === null ||
      lng === null ||
      !Number.isFinite(time) ||
      age < -5000 ||
      age > CAPTURE_GPS_MAX_AGE_MS
    )
      return null;
    return {
      lat,
      lng,
      accuracyMeters: locationAccuracy(fix?.accuracy),
      source: "gps",
      recordedAt: new Date(time).toISOString(),
      cellKey: window.getCellKeyForLatLng?.(lat, lng) || null
    };
  }

  function makeLocationSnapshot() {
    const fix = typeof lastFix !== "undefined" ? lastFix : null;
    return (
      gpsLocation(fix, fix?.timestamp) || {
        lat: null,
        lng: null,
        accuracyMeters: null,
        cellKey: null,
        source: "missing",
        recordedAt: null
      }
    );
  }

  function getCurrentGpsLocation() {
    return new Promise((resolve, reject) => {
      const geolocation = window.navigator?.geolocation;
      if (!geolocation) {
        reject(
          new Error("GPS is unavailable. Your photos and notes can still be saved as a draft.")
        );
        return;
      }
      let finished = false;
      const finish = (error, location) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        if (error) reject(error);
        else resolve(location);
      };
      const timer = window.setTimeout(
        () =>
          finish(
            new Error(
              "GPS did not respond in time. Your draft is unchanged; try again where you have a clear signal."
            )
          ),
        15000
      );
      try {
        geolocation.getCurrentPosition(
          (position) => {
            const location = gpsLocation(position.coords, position.timestamp ?? Date.now());
            finish(
              location
                ? null
                : new Error(
                    "GPS did not return a fresh, usable location. Your draft is unchanged."
                  ),
              location
            );
          },
          (error) =>
            finish(
              new Error(
                error.code === 1
                  ? "Location permission is blocked. Allow location access in your browser, then try again. Your draft is unchanged."
                  : "Could not get your GPS location. Your draft is unchanged; try again where you have a clear signal."
              )
            ),
          { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }
        );
      } catch (error) {
        finish(error);
      }
    });
  }

  function submissionLocation(draft) {
    if (!hasUsableLocation(draft.location))
      throw new Error(
        "This draft has no confirmed capture location. In Details, use current GPS only if you are still where you made the observation. Your photos and notes can still be saved."
      );
    return {
      lat: Number(draft.location.lat),
      lng: Number(draft.location.lng),
      accuracy: locationAccuracy(draft.location.accuracyMeters)
    };
  }

  function makeDraft() {
    const location = makeLocationSnapshot();

    return {
      id: `draft_obs_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      status: "draft",
      editorSavedAt: null,
      createdAt: nowISO(),
      updatedAt: nowISO(),
      observedAt: nowISO(),
      location,
      notes: "",
      captiveCultivated: "unsure",
      suggestedId: {
        kingdom: "Unknown",
        iconicTaxon: "Unknown",
        taxonName: "",
        confidence: null,
        source: "placeholder"
      },
      photos: [],
      primaryPhotoId: null,
      handoff: {
        status: "not_sent",
        inatObservationId: null
      }
    };
  }

  function getDraft(id) {
    if (storage)
      return (
        storage.get(id) ||
        (pendingCaptureDraft?.id === id && pendingCaptureOwner === storage.owner()
          ? JSON.parse(JSON.stringify(pendingCaptureDraft))
          : null)
      );
    return loadDrafts().find((d) => d.id === id) || null;
  }

  function upsertDraft(draft, options = {}) {
    if (storage)
      return (async () => {
        await ready();
        const next = {
          ...draft,
          updatedAt: options.preserveUpdatedAt ? draft.updatedAt : nowISO()
        };
        const saved = await storage.put(next);
        window.dispatchEvent(new CustomEvent("gwDraftObservationsChanged"));
        if (options.mirror !== false && !storage.confirmedUpload?.(saved)) {
          const native = window.GridWildDraftBackup?.native;
          if (native) await native.queue(saved.id);
          else scheduleServerMirror();
        }
        return saved;
      })();
    const drafts = loadDrafts();
    const idx = drafts.findIndex((d) => d.id === draft.id);

    draft.updatedAt = nowISO();

    if (idx >= 0) drafts[idx] = draft;
    else drafts.unshift(draft);

    saveDrafts(drafts);
    return draft;
  }

  function fileToDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("FileReader failed."));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(file);
    });
  }

  function dataUrlByteLength(dataUrl) {
    const text = String(dataUrl || "");
    const b64 = text.split(",")[1] || "";
    return Math.round((b64.length * 3) / 4);
  }

  function loadImageFromDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not read draft image."));
      img.src = dataUrl;
    });
  }

  async function fileToCompressedImage(
    file,
    maxSide = PRIMARY_CAPTURE_MAX_SIDE,
    quality = PRIMARY_CAPTURE_QUALITY
  ) {
    const img = new Image();
    img.src = await fileToDataURL(file);
    await img.decode();

    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);

    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    return {
      dataUrl,
      originalWidth: img.width,
      originalHeight: img.height,
      storedWidth: canvas.width,
      storedHeight: canvas.height,
      sourceSizeBytes: Number(file.size) || null,
      storedSizeBytes: dataUrlByteLength(dataUrl)
    };
  }

  async function fileToCompressedDataURL(
    file,
    maxSide = PRIMARY_CAPTURE_MAX_SIDE,
    quality = PRIMARY_CAPTURE_QUALITY
  ) {
    return (await fileToCompressedImage(file, maxSide, quality)).dataUrl;
  }

  async function scorePhotoPlaceholder(dataUrl) {
    // Placeholder. Later: blur, exposure, subject size, classifier.
    return {
      blurScore: null,
      exposureScore: null,
      qualityLabel: "unchecked"
    };
  }

  async function makePhotoRecord(file, draft, options = {}) {
    const image = await fileToCompressedImage(
      file,
      options.maxSide || PRIMARY_CAPTURE_MAX_SIDE,
      options.quality || PRIMARY_CAPTURE_QUALITY
    );
    const quality = await scorePhotoPlaceholder(image.dataUrl);

    return {
      id: `photo_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      kind: "original",
      sourcePhotoId: null,
      name: file.name || "capture.jpg",
      mimeType: file.type || "image/jpeg",
      createdAt: nowISO(),
      dataUrl: image.dataUrl,
      originalWidth: image.originalWidth,
      originalHeight: image.originalHeight,
      storedWidth: image.storedWidth,
      storedHeight: image.storedHeight,
      sourceSizeBytes: image.sourceSizeBytes,
      storedSizeBytes: image.storedSizeBytes,
      role: draft.photos.length === 0 ? "primary" : "detail",
      quality,
      transforms: null
    };
  }

  function addPhotoRecordToDraft(draft, photo) {
    draft.photos.push(photo);
    if (!draft.primaryPhotoId) draft.primaryPhotoId = photo.id;
  }

  function removePhotoRecordFromDraft(draft, photoId) {
    draft.photos = draft.photos.filter((photo) => photo.id !== photoId);
    if (draft.primaryPhotoId === photoId) {
      draft.primaryPhotoId = draft.photos[0]?.id || null;
    }
  }

  async function addFilesToDraft(draftId, fileList) {
    let draft = getDraft(draftId);
    if (!draft) throw new Error("No active draft observation.");

    const files = Array.from(fileList || []);
    for (const file of files) {
      let photo = await makePhotoRecord(file, draft);
      addPhotoRecordToDraft(draft, photo);

      try {
        draft = await upsertDraft(draft);
        continue;
      } catch (err) {
        if (!isQuotaExceededError(err)) throw err;
      }

      removePhotoRecordFromDraft(draft, photo.id);

      photo = await makePhotoRecord(file, draft, {
        maxSide: FALLBACK_CAPTURE_MAX_SIDE,
        quality: FALLBACK_CAPTURE_QUALITY
      });
      addPhotoRecordToDraft(draft, photo);

      draft = await upsertDraft(draft);
    }

    return draft;
  }

  function startCaptureForNewObservation() {
    const draft = makeDraft();
    activeDraftId = draft.id;

    if (storage) {
      pendingCaptureDraft = draft;
      pendingCaptureOwner = storage.owner();
      const input = document.getElementById("cameraInput");
      if (input) input.click();
      else {
        activeDraftId = null;
        pendingCaptureDraft = null;
        (window.GridWildObservationEditor?.notify || window.showGridWildToast)?.(
          "Camera input is missing."
        );
      }
      return;
    }

    try {
      upsertDraft(draft);
    } catch (err) {
      activeDraftId = null;
      console.warn("Could not start draft observation:", err);
      (window.GridWildObservationEditor?.notify || window.showGridWildToast)?.(
        err?.message || "Could not start a draft observation."
      );
      return;
    }

    const input = document.getElementById("cameraInput");
    if (!input) {
      activeDraftId = null;
      (window.GridWildObservationEditor?.notify || window.showGridWildToast)?.(
        "Camera input is missing."
      );
      return;
    }

    input.click();
  }

  function addPhotoToExistingDraft(draftId) {
    activeDraftId = draftId;
    document.getElementById("cameraInput")?.click();
  }

  // The editor stages photos without changing its last saved draft.
  async function addFilesToWorkingDraft(draft, fileList) {
    for (const file of Array.from(fileList || [])) {
      const photo = await makePhotoRecord(file, draft);
      addPhotoRecordToDraft(draft, photo);
    }
    return draft;
  }

  async function addFilesToActiveDraft(files) {
    await ready();
    if (storage && pendingCaptureDraft && pendingCaptureOwner === storage.owner()) {
      await upsertDraft(pendingCaptureDraft);
      pendingCaptureDraft = null;
    }
    if (!activeDraftId) {
      const draft = makeDraft();
      activeDraftId = draft.id;

      try {
        await upsertDraft(draft);
      } catch (err) {
        activeDraftId = null;
        throw err;
      }
    }

    return addFilesToDraft(activeDraftId, files);
  }

  function updateDraftFields(draftId, patch) {
    const draft = getDraft(draftId);
    if (!draft) return null;

    Object.assign(draft, patch || {});
    return upsertDraft(draft);
  }

  function deleteDraft(draftId, { retire = false, synced, revision } = {}) {
    if (storage)
      return (async () => {
        const scope = storage.owner();
        await ready();
        if (scope !== storage.owner()) return;
        const draft = getDraft(draftId);
        if (draft) await storage.remove(draftId, revision ?? draft._storageRevision, retire, synced);
        if (scope !== storage.owner()) return;
        if (draft) await window.GridWildDraftBackup?.native?.remove(draftId);
        if (scope !== storage.owner()) return;
        await window.GridWildEditorRecovery?.forgetDeleted?.(draftId).catch(() => {});
        if (!retire && !synced) scheduleServerMirror();
        window.dispatchEvent(new CustomEvent("gwDraftObservationsChanged"));
      })();
    saveDrafts(loadDrafts().filter((d) => d.id !== draftId));
    deleteServerMirror(draftId);
  }

  // Both the web uploader and Android write the final draft before the outbox
  // finishes. Recheck the stored revision and outbox together inside remove().
  let cleanupTimer, cleaning = false;
  async function retireUploads() {
    if (cleaning) return;
    cleaning = true;
    const scope = storage.owner();
    let changed = false;
    try {
      for (const row of storage.displayRows()) {
        if (scope !== storage.owner()) break;
        if (!storage.confirmedUpload(row)) continue;
        const job = window.GridWildObservationOutbox?.getJob(row.id);
        if (job && (job.status !== "completed" || job.nativeBusy)) continue;
        if (window.GridWildEditorRecovery?.has(row.id)) continue;
        try {
          await deleteDraft(row.id, { retire: true });
          changed = true;
        } catch (error) {
          console.warn("Keeping upload until cleanup can finish", error.message);
        }
      }
    } finally {
      cleaning = false;
      if (changed && scope === storage.owner()) window.GridWildDraftBackup?.schedule();
    }
  }
  if (storage?.confirmedUpload) {
    const schedule = () => {
      if (cleanupTimer) return;
      cleanupTimer = window.setTimeout(() => {
        cleanupTimer = null;
        retireUploads().catch(error => console.warn("Upload cleanup deferred", error.message));
      }, 350);
    };
    window.addEventListener("gwDraftStorageChanged", schedule);
    window.addEventListener("gwEditorRecoveryChanged", schedule);
    window.addEventListener("gwObservationOutboxChanged", schedule);
    schedule();
  }

  function removePhoto(draftId, photoId) {
    const draft = getDraft(draftId);
    if (!draft) return null;

    draft.photos = draft.photos.filter((p) => p.id !== photoId);

    if (draft.primaryPhotoId === photoId) {
      draft.primaryPhotoId = draft.photos[0]?.id || null;
    }

    return upsertDraft(draft);
  }

  function setPrimaryPhoto(draftId, photoId) {
    const draft = getDraft(draftId);
    if (!draft) return null;

    if (draft.photos.some((p) => p.id === photoId)) {
      draft.primaryPhotoId = photoId;
    }

    return upsertDraft(draft);
  }

  function addDerivedPhoto(draftId, sourcePhotoId, dataUrl, transforms) {
    const draft = getDraft(draftId);
    if (!draft) return null;

    const source = draft.photos.find((p) => p.id === sourcePhotoId);
    if (!source) return null;

    draft.photos.push({
      id: `photo_copy_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      kind: "derived",
      sourcePhotoId,
      name: `${source.name || "photo"} edited copy`,
      mimeType: "image/jpeg",
      createdAt: nowISO(),
      dataUrl,
      originalWidth: source.originalWidth || source.storedWidth || null,
      originalHeight: source.originalHeight || source.storedHeight || null,
      storedWidth: transforms?.outputWidth || null,
      storedHeight: transforms?.outputHeight || null,
      storedSizeBytes: dataUrlByteLength(dataUrl),
      role: "detail_copy",
      quality: {
        blurScore: null,
        exposureScore: null,
        qualityLabel: "edited"
      },
      transforms
    });

    return upsertDraft(draft);
  }

  function cloneWithoutDataUrl(value, depth = 0) {
    if (depth > 8) return null;
    if (value == null) return value;
    if (typeof value === "string") {
      if (/^data:image\//i.test(value)) return null;
      return value;
    }
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (Array.isArray(value)) return value.map((item) => cloneWithoutDataUrl(item, depth + 1));
    if (typeof value !== "object") return null;

    const out = {};
    Object.entries(value).forEach(([key, child]) => {
      if (/^(dataUrl|originalDataUrl|sourceDataUrl|rawDataUrl)$/i.test(key)) return;
      out[key] = cloneWithoutDataUrl(child, depth + 1);
    });
    return out;
  }

  function photoMetadataForMirror(photo) {
    return {
      id: photo.id,
      kind: photo.kind || "original",
      sourcePhotoId: photo.sourcePhotoId || null,
      name: photo.name || "capture.jpg",
      mimeType: photo.mimeType || "image/jpeg",
      createdAt: photo.createdAt || null,
      role: photo.role || "detail",
      quality: cloneWithoutDataUrl(photo.quality || {}),
      transforms: cloneWithoutDataUrl(photo.transforms || null),
      originalWidth: Number(photo.originalWidth) || null,
      originalHeight: Number(photo.originalHeight) || null,
      storedWidth: Number(photo.storedWidth) || null,
      storedHeight: Number(photo.storedHeight) || null,
      sourceSizeBytes: Number(photo.sourceSizeBytes) || null,
      storedSizeBytes: Number(photo.storedSizeBytes) || null
    };
  }

  function targetPreviewMaxSide(photo, image) {
    const sourceMax = Math.max(
      Number(photo.originalWidth) || Number(photo.storedWidth) || image.width,
      Number(photo.originalHeight) || Number(photo.storedHeight) || image.height
    );
    const target = Math.round(sourceMax * SERVER_PREVIEW_LINEAR_RATIO);
    return Math.max(SERVER_PREVIEW_MIN_SIDE, Math.min(SERVER_PREVIEW_MAX_SIDE, target));
  }

  async function previewForPhoto(photo) {
    const sourceDataUrl = photo?.dataUrl || photo?.preview?.dataUrl || "";
    if (!sourceDataUrl) {
      return {
        ...photoMetadataForMirror(photo || {}),
        preview: null
      };
    }

    const image = await loadImageFromDataUrl(sourceDataUrl);
    const maxSide = targetPreviewMaxSide(photo, image);
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, width, height);

    const previewDataUrl = canvas.toDataURL("image/jpeg", SERVER_PREVIEW_QUALITY);

    return {
      ...photoMetadataForMirror({
        ...photo,
        storedWidth: photo.storedWidth || image.width,
        storedHeight: photo.storedHeight || image.height,
        storedSizeBytes: photo.storedSizeBytes || dataUrlByteLength(sourceDataUrl)
      }),
      preview: {
        dataUrl: previewDataUrl,
        mimeType: "image/jpeg",
        width,
        height,
        generatedAt: nowISO(),
        policy: SERVER_PREVIEW_POLICY,
        sourceWidth: Number(photo.originalWidth) || image.width,
        sourceHeight: Number(photo.originalHeight) || image.height,
        targetMaxSide: maxSide,
        byteLength: dataUrlByteLength(previewDataUrl)
      }
    };
  }

  async function draftToMirrorPayload(draft) {
    const photos = [];
    for (const photo of draft.photos || []) {
      photos.push(await previewForPhoto(photo));
    }

    return {
      id: draft.id,
      status: draft.status || "draft",
      createdAt: draft.createdAt || null,
      updatedAt: draft.updatedAt || null,
      observedAt: draft.observedAt || draft.createdAt || null,
      location: cloneWithoutDataUrl(draft.location || {}),
      notes: draft.notes || "",
      captiveCultivated: draft.captiveCultivated || "unsure",
      suggestedId: cloneWithoutDataUrl(draft.suggestedId || {}),
      photos,
      primaryPhotoId: draft.primaryPhotoId || photos[0]?.id || null,
      handoff: cloneWithoutDataUrl(draft.handoff || {}),
      metadata: {
        ...cloneWithoutDataUrl(draft),
        photos: (draft.photos || []).map(photoMetadataForMirror),
        mirror: {
          version: 1,
          previewOnly: true,
          previewPolicy: SERVER_PREVIEW_POLICY,
          previewLinearRatio: SERVER_PREVIEW_LINEAR_RATIO,
          generatedAt: nowISO()
        }
      }
    };
  }

  async function mirrorDraftsNow() {
    if (window.GridWildDraftBackup) return window.GridWildDraftBackup.sync();
    await ready();
    if (!isServerMirrorEligible()) return false;
    if (Date.now() < mirrorUnavailableUntil) return false;

    if (mirrorSyncInFlight) {
      mirrorSyncQueued = true;
      return false;
    }

    mirrorSyncInFlight = true;
    mirrorSyncQueued = false;

    try {
      const playerId = window.GridWildAPI.getPlayerId();
      const drafts = loadDrafts()
        .filter((draft) => draft.editorSavedAt !== null || draft.handoff?.inatObservationId)
        .filter(
          (draft) => !draft.handoff?.gridwildPlayerId || draft.handoff.gridwildPlayerId === playerId
        )
        .slice(0, SERVER_MIRROR_MAX_DRAFTS);
      if (!drafts.length) return true;

      const payloads = [];
      for (const draft of drafts) {
        payloads.push(await draftToMirrorPayload(draft));
      }

      const result = await window.GridWildAPI.upsertDraftObservationMirrors(payloads);
      noteMirrorUnavailable(result?.unavailable === true);
      return !result?.unavailable;
    } catch (err) {
      suppressMirrorError(err);
      return false;
    } finally {
      mirrorSyncInFlight = false;
      if (mirrorSyncQueued) {
        mirrorSyncQueued = false;
        scheduleServerMirror();
      }
    }
  }

  function scheduleServerMirror() {
    if (window.GridWildDraftBackup?.native) return window.GridWildDraftBackup.schedule(0);
    if (!isServerMirrorEligible()) return;
    if (Date.now() < mirrorUnavailableUntil) return;

    window.clearTimeout(mirrorTimer);
    mirrorTimer = window.setTimeout(() => {
      mirrorTimer = null;
      mirrorDraftsNow();
    }, SERVER_MIRROR_DEBOUNCE_MS);
  }

  function draftUpdatedTime(draft) {
    const time = Date.parse(
      draft?.updatedAt || draft?.serverMirror?.syncedAt || draft?.createdAt || ""
    );
    return Number.isFinite(time) ? time : 0;
  }

  function mergeRemotePhoto(localPhoto, remotePhoto) {
    if (!localPhoto) return remotePhoto;
    if (localPhoto.dataUrl && !localPhoto.serverPreview) {
      return {
        ...remotePhoto,
        ...localPhoto,
        preview: remotePhoto.preview || localPhoto.preview || null,
        serverPreviewDataUrl: remotePhoto.dataUrl || localPhoto.serverPreviewDataUrl || null
      };
    }
    return {
      ...localPhoto,
      ...remotePhoto,
      dataUrl: localPhoto.dataUrl || remotePhoto.dataUrl || ""
    };
  }

  function mergeRemoteDraft(localDraft, remoteDraft) {
    if (!localDraft) return remoteDraft;

    const localTime = draftUpdatedTime(localDraft);
    const remoteTime = draftUpdatedTime(remoteDraft);
    if (localTime > remoteTime) return localDraft;

    const localPhotosById = new Map((localDraft.photos || []).map((photo) => [photo.id, photo]));
    const mergedPhotos = (remoteDraft.photos || []).map((photo) =>
      mergeRemotePhoto(localPhotosById.get(photo.id), photo)
    );

    for (const localPhoto of localDraft.photos || []) {
      if (!mergedPhotos.some((photo) => photo.id === localPhoto.id)) {
        mergedPhotos.push(localPhoto);
      }
    }

    return {
      ...localDraft,
      ...remoteDraft,
      photos: mergedPhotos,
      primaryPhotoId:
        remoteDraft.primaryPhotoId || localDraft.primaryPhotoId || mergedPhotos[0]?.id || null
    };
  }

  function mergeRemoteDrafts(localDrafts, remoteDrafts) {
    const rowsById = new Map((localDrafts || []).map((draft) => [draft.id, draft]));

    for (const remoteDraft of remoteDrafts || []) {
      if (!remoteDraft?.id) continue;
      rowsById.set(remoteDraft.id, mergeRemoteDraft(rowsById.get(remoteDraft.id), remoteDraft));
    }

    return Array.from(rowsById.values()).sort((a, b) => draftUpdatedTime(b) - draftUpdatedTime(a));
  }

  async function hydrateServerMirrors(options = {}) {
    if (window.GridWildDraftBackup) return window.GridWildDraftBackup.hydrate(options);
    await ready();
    if (!isServerMirrorEligible()) return [];
    if (Date.now() < mirrorUnavailableUntil && options.force !== true) return [];

    const playerId = window.GridWildAPI?.getPlayerId?.() || "";
    if (serverHydratedForPlayerId === playerId && options.force !== true) return [];

    try {
      const result = await window.GridWildAPI.getDraftObservationMirrors();
      noteMirrorUnavailable(result?.unavailable === true);
      if (result?.unavailable) return [];

      const remoteDrafts = Array.isArray(result?.drafts) ? result.drafts : [];
      if (remoteDrafts.length) {
        await saveDrafts(mergeRemoteDrafts(loadDrafts(), remoteDrafts), { mirror: false });
      }
      serverHydratedForPlayerId = playerId;
      return remoteDrafts;
    } catch (err) {
      suppressMirrorError(err);
      return [];
    }
  }

  function deleteServerMirror(draftId) {
    if (!isServerMirrorEligible() || !draftId) return;
    if (Date.now() < mirrorUnavailableUntil) return;

    window.GridWildAPI.deleteDraftObservationMirror(draftId)
      .then((result) => noteMirrorUnavailable(result?.unavailable === true))
      .catch(suppressMirrorError);
  }

  function bindServerMirrorLifecycle() {
    if (window.__gwDraftObservationMirrorBound) return;
    window.__gwDraftObservationMirrorBound = true;

    const hydrateAndSync = () => {
      if (window.GridWildDraftBackup?.native) return scheduleServerMirror();
      hydrateServerMirrors()
        .then(() => scheduleServerMirror())
        .catch(suppressMirrorError);
    };

    window.addEventListener("gwBootstrapReady", hydrateAndSync);
    window.addEventListener("gwAccountChanged", () => {
      serverHydratedForPlayerId = null;
      hydrateAndSync();
    });

    if (window.__gwState?.player?.id) {
      window.setTimeout(hydrateAndSync, 600);
    }
  }

  async function prepareINaturalistHandoff(draftId) {
    await ready();
    const draft = getDraft(draftId);
    if (!draft) throw new Error("Draft not found.");
    if (!draft.photos?.length) throw new Error("Add at least one photo first.");

    const { lat, lng, accuracy } = submissionLocation(draft);

    const taxonGuess =
      draft.suggestedId?.taxonName ||
      draft.suggestedId?.iconicTaxon ||
      draft.suggestedId?.kingdom ||
      "";

    const handoff = {
      status: "prepared",
      preparedAt: nowISO(),
      destination: "iNaturalist",
      phase: "manual_export",
      inatObservationId: null
    };

    draft.handoff = {
      ...(draft.handoff || {}),
      ...handoff
    };

    await upsertDraft(draft);

    const fieldPacket = {
      species_guess: taxonGuess || "Unknown organism",
      observed_on_string: draft.observedAt || draft.createdAt,
      latitude: lat,
      longitude: lng,
      positional_accuracy: accuracy ?? "",
      captive_cultivated: draft.captiveCultivated === "captive_cultivated",
      description: [
        draft.notes || "",
        "",
        "Prepared in GridWild.",
        draft.location?.cellKey ? `GridWild cell: ${draft.location.cellKey}` : ""
      ]
        .filter(Boolean)
        .join("\n"),
      photo_count: draft.photos.length
    };

    return {
      ok: true,
      draft,
      fieldPacket,
      message: "iNaturalist handoff prepared. No upload has occurred yet."
    };
  }

  async function getINatJWT() {
    return window.GridWildINatAuth.getAPIToken();
  }

  function dataUrlToBlob(dataUrl) {
    const [meta, b64] = dataUrl.split(",");
    const mime = meta.match(/data:(.*?);base64/)?.[1] || "image/jpeg";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);

    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }

    return new Blob([bytes], { type: mime });
  }

  const activeUploads = new Map();
  let uploadTail = Promise.resolve();
  let lastWriteAt = 0;

  function uploadToINaturalist(draftId, options = {}) {
    if (activeUploads.has(draftId)) return activeUploads.get(draftId);
    const owner = window.GridWildAPI.getSessionToken();
    const operation = uploadTail
      .catch(() => {})
      .then(() => performINatUpload(draftId, owner, options))
      .finally(() => activeUploads.delete(draftId));
    activeUploads.set(draftId, operation);
    uploadTail = operation;
    return operation;
  }

  async function uploadDraftsToINaturalist(draftIds, onProgress = () => {}) {
    await getINatJWT();
    const owner = window.GridWildAPI.getSessionToken();
    const results = [];
    const ids = [...new Set(draftIds)];
    for (const draftId of ids) {
      if (owner !== window.GridWildAPI.getSessionToken()) break;
      try {
        const result = await uploadToINaturalist(draftId);
        results.push({ draftId, ...result });
      } catch (error) {
        results.push({ draftId, ok: false, error: error.message });
      }
      onProgress({ results: [...results], completed: results.length, total: ids.length });
      if (!window.GridWildINatAuth.isConnected()) break;
    }
    return results;
  }

  async function readINatResponse(response) {
    let data;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const detail = data?.error || data?.errors;
      const message =
        typeof detail === "string" ? detail : Array.isArray(detail) ? detail.flat().join("; ") : "";
      const error = new Error(
        response.status === 429
          ? "iNaturalist is busy. Wait a minute, then retry."
          : message ||
              `iNaturalist upload failed (HTTP ${response.status}). Retry to resume this observation.`
      );
      error.status = response.status;
      const retryAfter = response.headers?.get?.("Retry-After");
      if (retryAfter)
        error.retryAfterMs = /^\d+$/.test(retryAfter)
          ? Number(retryAfter) * 1000
          : Math.max(0, Date.parse(retryAfter) - Date.now());
      throw error;
    }
    return Array.isArray(data) ? data[0] : data?.results?.[0] || data;
  }

  function submissionPayload(draft) {
    const { lat, lng, accuracy } = submissionLocation(draft);
    const taxonGuess =
      draft.suggestedId?.taxonName ||
      draft.suggestedId?.iconicTaxon ||
      draft.suggestedId?.kingdom ||
      "Unknown organism";

    const groupTaxa = {
      Animalia: 1,
      Plantae: 47126,
      Fungi: 47170,
      Insecta: 47158,
      Aves: 3,
      Mammalia: 40151
    };
    const taxonId = Number(
      draft.suggestedId?.taxonId ||
        groupTaxa[draft.suggestedId?.iconicTaxon || draft.suggestedId?.kingdom]
    );

    return {
      observation: {
        uuid: draft.handoff.observationUUID,
        species_guess: taxonGuess,
        ...(Number.isSafeInteger(taxonId) && taxonId > 0 ? { taxon_id: taxonId } : {}),
        observed_on_string: draft.observedAt || draft.createdAt,
        latitude: lat,
        longitude: lng,
        positional_accuracy: accuracy,
        ...(draft.captiveCultivated === "unsure"
          ? {}
          : { captive_flag: draft.captiveCultivated === "captive_cultivated" }),
        description: [draft.notes || "", "", "Uploaded from GridWild."].filter(Boolean).join("\n")
      }
    };
  }

  function validateSubmission(draft) {
    if (!draft?.photos?.length) throw new Error("Add at least one photo first.");
    if (!draft.handoff?.inatObservationId) submissionLocation(draft);
  }
  async function performINatUpload(draftId, expectedOwner, options = {}) {
    await ready();
    if (window.GridWildDraftBackup) await window.GridWildDraftBackup.restore(draftId);
    let draft = getDraft(draftId);
    if (!draft) throw new Error("Draft not found.");
    let savedSnapshot = JSON.parse(JSON.stringify(draft));
    const receiptContent = (value) => {
      const copy = JSON.parse(JSON.stringify(value));
      delete copy._storageRevision;
      delete copy._storageOwner;
      delete copy.serverMirror;
      for (const photo of copy.photos || []) {
        delete photo.backup;
        delete photo.contentSha256;
      }
      return (storage?.stableJson || JSON.stringify)(copy);
    };
    async function saveReceipt() {
      for (let attempt = 0; attempt < 3; attempt++) {
        const latest = getDraft(draftId);
        if (!latest || receiptContent(latest) !== receiptContent(savedSnapshot))
          throw new Error("This draft changed during submission. Reopen it to resume safely.");
        const photos = new Map((latest.photos || []).map((photo) => [photo.id, photo]));
        const next = {
          ...draft,
          _storageRevision: latest._storageRevision,
          _storageOwner: latest._storageOwner,
          serverMirror: latest.serverMirror,
          photos: draft.photos.map((photo) => ({
            ...photo,
            backup: photos.get(photo.id)?.backup,
            contentSha256: photos.get(photo.id)?.contentSha256
          }))
        };
        try {
          const saved = await upsertDraft(next);
          savedSnapshot = JSON.parse(JSON.stringify(saved));
          return saved;
        } catch (error) {
          if (!error.draftStorageConflict || attempt === 2) throw error;
        }
      }
    }
    if (!expectedOwner || expectedOwner !== window.GridWildAPI.getSessionToken())
      throw new Error("GridWild account changed. Sign back in to resume this upload.");
    await getINatJWT();
    const user = window.GridWildINatAuth.getUser();
    const owner = window.GridWildAPI.getSessionToken();
    if (owner !== expectedOwner)
      throw new Error("GridWild account changed. Sign back in to resume this upload.");
    if (
      draft.handoff?.gridwildPlayerId &&
      draft.handoff.gridwildPlayerId !== window.GridWildAPI.getPlayerId()
    ) {
      throw new Error(
        "This draft belongs to a different GridWild account. Sign in to that account to resume it."
      );
    }
    if (draft.handoff?.inatUserId && Number(draft.handoff.inatUserId) !== Number(user.id)) {
      throw new Error(
        "This draft was submitted with a different iNaturalist account. Reconnect that account to resume it."
      );
    }
    if (draft.status === "uploaded" && draft.handoff?.inatObservationId) {
      return {
        ok: true,
        observationId: draft.handoff.inatObservationId,
        url: `https://www.inaturalist.org/observations/${draft.handoff.inatObservationId}`
      };
    }
    if (!draft.photos?.length) throw new Error("Add at least one photo first.");
    const completedPhotos = draft.handoff?.uploadedPhotoIds || {};
    if (
      draft.photos.some(
        (photo) => !completedPhotos[photo.id] && (photo.serverPreview || !photo.dataUrl)
      )
    ) {
      throw new Error(
        "This device has only draft previews. Submit from the device where you added the photos."
      );
    }

    // A receipt means only photos remain. Do not relocate the observation.
    validateSubmission(draft);

    draft.handoff = {
      ...(draft.handoff || {}),
      status: "uploading",
      inatUserId: user.id,
      gridwildPlayerId: window.GridWildAPI.getPlayerId(),
      observationUUID: draft.handoff?.observationUUID || window.crypto.randomUUID(),
      photoUUIDs: draft.handoff?.photoUUIDs || {},
      uploadedPhotoIds: completedPhotos
    };
    for (const photo of draft.photos) {
      draft.handoff.photoUUIDs[photo.id] ||= window.crypto.randomUUID();
    }
    // Save retry identities before the first network write, including lost responses.
    draft = await saveReceipt();

    async function write(url, options) {
      const wait = Math.max(0, 1100 - (Date.now() - lastWriteAt));
      if (wait) await new Promise((resolve) => window.setTimeout(resolve, wait));
      if (owner !== window.GridWildAPI.getSessionToken())
        throw new Error("GridWild account changed. Sign back in to resume this upload.");
      await uploadGuard();
      lastWriteAt = Date.now();
      try {
        return await readINatResponse(
          await window.GridWildINatAuth.apiFetch(url, { ...options, signal: uploadSignal })
        );
      } catch (error) {
        draft.handoff.status = "incomplete";
        draft.handoff.lastError = error.message;
        draft = await saveReceipt();
        throw error;
      }
    }
    const uploadSignal = options.signal;
    const uploadGuard = async () => {
      if (uploadSignal?.aborted) throw uploadSignal.reason || new Error("Upload paused.");
      await options.guard?.();
    };

    let obsId = draft.handoff.inatObservationId;
    if (!obsId) {
      const obsData = await write("https://api.inaturalist.org/v1/observations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(submissionPayload(draft))
      });

      obsId = obsData?.id;
      if (!obsId)
        throw new Error(
          "iNaturalist did not return an observation ID. Retry to resume the submission."
        );
      draft.handoff.inatObservationId = obsId;
      draft = await saveReceipt();
    }

    for (const photo of draft.photos) {
      if (draft.handoff.uploadedPhotoIds[photo.id]) continue;
      const form = new FormData();

      form.append("observation_photo[observation_id]", String(obsId));
      form.append("observation_photo[uuid]", draft.handoff.photoUUIDs[photo.id]);

      const blob = dataUrlToBlob(photo.dataUrl);
      form.append("file", blob, photo.name || "gridwild-photo.jpg");

      const photoData = await write("https://api.inaturalist.org/v1/observation_photos", {
        method: "POST",
        body: form
      });
      if (!photoData?.id)
        throw new Error("iNaturalist did not confirm the photo. Retry to resume the upload.");
      draft.handoff.uploadedPhotoIds[photo.id] = photoData.id;
      draft = await saveReceipt();
    }

    draft.status = "uploaded";
    draft.handoff = {
      ...(draft.handoff || {}),
      status: "uploaded",
      uploadedAt: nowISO(),
      lastError: null,
      inatObservationId: obsId
    };

    draft = await saveReceipt();

    window.dispatchEvent(
      new CustomEvent("gwINatObservationUploaded", {
        detail: {
          draftId,
          observationId: String(obsId),
          inatUserId: draft.handoff.inatUserId,
          playerId: draft.handoff.gridwildPlayerId
        }
      })
    );

    return {
      ok: true,
      observationId: obsId,
      url: `https://www.inaturalist.org/observations/${obsId}`
    };
  }

  window.GridWildDraftObservations = {
    dataUrlToBlob,
    draftToMirrorPayload,
    ready,
    validateSubmission,
    submissionPayload,
    hasUsableLocation,
    getCurrentGpsLocation,
    loadDrafts,
    saveDrafts,
    getDraft,
    upsertDraft,
    deleteDraft,
    removePhoto,
    setPrimaryPhoto,
    addDerivedPhoto,
    updateDraftFields,
    startCaptureForNewObservation,
    addPhotoToExistingDraft,
    uploadToINaturalist,
    isUploading: (id) => activeUploads.has(id),
    uploadDraftsToINaturalist,
    addFilesToActiveDraft,
    addFilesToWorkingDraft,
    prepareINaturalistHandoff,
    hydrateServerMirrors,
    mirrorDraftsNow,
    getActiveDraftId: () => activeDraftId,
    setActiveDraftId: (id) => {
      activeDraftId = id;
    }
  };

  window.addEventListener("gwDraftStorageChanged", () =>
    window.dispatchEvent(new CustomEvent("gwDraftObservationsChanged"))
  );
  window.addEventListener("gwAccountChanged", () => {
    activeDraftId = null;
    pendingCaptureDraft = null;
  });

  bindServerMirrorLifecycle();
})();
