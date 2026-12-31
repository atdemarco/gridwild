// GridWild Observation Editor: staged drafts and gesture-based photo editing.
(function () {
  let session = null;
  let openSequence = 0;
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const neutral = () => ({ zoom: 1, panX: 0, panY: 0, rotation: 0, exposure: 0 });
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const angle = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]
    );
  const store = () => window.GridWildDraftObservations;
  const recovery = () => window.GridWildEditorRecovery;

  function recoveryStatus(s) {
    const el = s?.root.querySelector(".gw-obs-recovery");
    if (!el || !s.recovery) return;
    el.textContent = s.recovery.message;
    el.style.color = s.recovery.error ? "#efbb91" : "#9ff0ce";
  }
  function snapshot(s) {
    return {
      working: clone(s.working),
      transforms: [...s.transforms],
      selectedPhotoId: s.selectedPhotoId,
      tab: s.tab,
      observedAtInput: s.observedAtInput
    };
  }
  async function flushRecovery(s = session, force = false) {
    const r = s?.recovery;
    if (!r || r.disabled || r.closed || (r.paused && !force)) return false;
    window.clearTimeout(r.timer);
    r.firstAt = 0;
    while (r.run) await r.run;
    if (r.closed || (r.paused && !force)) return false;
    const run = (async () => {
      try {
        readFields(s);
        if (!force && !isDirty(s)) {
          if (r.version) await recovery().clear(s.working.id, r.writer, r.owner);
          r.version = null;
          r.fingerprint = null;
          r.message = "Changes recover on this device. Save draft to keep them.";
          r.error = false;
          recoveryStatus(s);
          return true;
        }
        const value = snapshot(s),
          fingerprint = JSON.stringify(value);
        if (fingerprint === r.fingerprint) return true;
        r.version = await recovery().write(
          s.working.id,
          value,
          r.baseHash,
          r.writer,
          r.version,
          r.owner
        );
        r.original = null;
        r.fingerprint = fingerprint;
        r.error = false;
        r.message = "Unsaved work protected on this device · Save draft to keep it.";
        recoveryStatus(s);
        return true;
      } catch (error) {
        r.error = true;
        r.fingerprint = null;
        r.message = `Recovery needs attention: ${error.message} Save draft before closing.`;
        recoveryStatus(s);
        return false;
      }
    })();
    r.run = run;
    try {
      return await run;
    } finally {
      if (r.run === run) r.run = null;
    }
  }
  function scheduleRecovery(s = session) {
    const r = s?.recovery;
    if (!r || r.disabled || r.closed || r.paused) return;
    window.clearTimeout(r.timer);
    r.firstAt ||= Date.now();
    if (!r.error) {
      r.message = "Protecting unsaved work…";
      recoveryStatus(s);
    }
    r.timer = window.setTimeout(
      () => flushRecovery(s),
      Math.min(350, Math.max(0, 1500 - (Date.now() - r.firstAt)))
    );
  }
  async function pauseRecovery(s) {
    if (!s.recovery) return;
    s.recovery.paused = true;
    window.clearTimeout(s.recovery.timer);
    while (s.recovery.run) await s.recovery.run;
  }
  async function clearRecovery(s) {
    const r = s.recovery;
    if (!r || r.disabled) return;
    await recovery().clear(s.working.id, r.writer, r.owner);
    if (r.original)
      await recovery().clear(s.working.id, r.original.writer, r.owner, r.original.version);
  }

  function localTime(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function notify(message) {
    if (session) {
      session.message = message;
      const status = session.root.querySelector(".gw-obs-status");
      if (status) status.textContent = message;
    }
    window.showGridWildToast?.(message);
  }

  function injectStyles() {
    if (document.getElementById("gwObservationEditorStyles")) return;
    const style = document.createElement("style");
    style.id = "gwObservationEditorStyles";
    style.textContent = `
      .gw-obs-backdrop { position:fixed; inset:0; z-index:99997; background:rgba(8,12,10,.72); display:flex; align-items:center; justify-content:center; padding:14px; box-sizing:border-box; }
      .gw-obs-editor { width:min(960px,96vw); height:min(860px,94vh); height:min(860px,94dvh); min-height:0; display:grid; grid-template-rows:auto auto minmax(0,1fr) auto auto; gap:8px; border-radius:24px; background:linear-gradient(180deg,#2f2821,#14110f); color:#efe6d3; border:2px solid #d7b77494; box-shadow:0 24px 80px #0009; padding:14px; box-sizing:border-box; overflow:hidden; }
      .gw-obs-title { font-size:20px; font-weight:950; color:#f0d18a; margin:0; }
      .gw-obs-sub { font-size:11px; color:#efe6d3aa; }
      .gw-obs-recovery { height:30px; font-size:10px; line-height:15px; overflow:auto; color:#9ff0ce; }
      .gw-obs-tabs { display:none; }
      .gw-obs-body { display:grid; grid-template-columns:minmax(0,1.35fr) minmax(260px,.8fr); min-height:0; gap:12px; }
      .gw-obs-photo-pane { min-height:0; min-width:0; display:grid; grid-template-rows:minmax(80px,1fr) auto auto auto auto; gap:6px; }
      .gw-obs-mainimg { min-height:0; min-width:0; border-radius:14px; background:#14110f; border:1px solid #d7b77444; display:flex; align-items:center; justify-content:center; overflow:hidden; }
      .gw-obs-viewport { position:relative; flex:none; overflow:hidden; touch-action:none; user-select:none; -webkit-user-select:none; cursor:grab; outline-offset:-3px; background:#14110f; }
      .gw-obs-viewport:active { cursor:grabbing; }
      .gw-obs-viewport:focus-visible { outline:2px solid #ffe082; }
      .gw-obs-viewport img { width:100%; height:100%; max-width:none; display:block; pointer-events:none; transform-origin:center; will-change:transform,filter; }
      .gw-obs-gesture-hint { font-size:11px; text-align:center; color:#efe6d3aa; line-height:15px; }
      .gw-obs-thumbs { display:flex; gap:6px; overflow-x:auto; min-width:0; }
      .gw-obs-thumb { width:48px; height:48px; flex:0 0 auto; padding:0; border-radius:9px; overflow:hidden; border:2px solid transparent; background:#ffffff14; cursor:pointer; position:relative; }
      .gw-obs-thumb.active { border-color:#ffe082; }
      .gw-obs-thumb img { width:100%; height:100%; object-fit:cover; }
      .gw-obs-copytag { position:absolute; bottom:0; left:0; right:0; background:#000b; color:#ffe082; font-size:9px; }
      .gw-obs-tools { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:4px; }
      .gw-obs-photo-actions { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; }
      .gw-obs-btn { border:1px solid #d7b77444; border-radius:10px; padding:8px; min-height:42px; font:inherit; font-size:12px; font-weight:850; cursor:pointer; background:#ffffff12; color:#efe6d3; text-align:center; text-decoration:none; box-sizing:border-box; }
      .gw-obs-btn.primary { background:#ffe082; color:#21301f; }
      .gw-obs-btn.danger { background:#a032284d; color:#ffd9d3; }
      .gw-obs-btn:disabled { opacity:.45; cursor:default; }
      .gw-obs-btn:focus-visible { outline:2px solid #ffe082; outline-offset:1px; }
      dialog.gw-repair { width:min(420px,92vw); box-sizing:border-box; max-height:90dvh; overflow-y:auto; overscroll-behavior:contain; color:#f8eedc; background:#261e17; border:1px solid #a6844c; padding:16px; border-radius:18px; font-size:14px; line-height:1.4; }
      .gw-repair::backdrop { background:#0b0806bd; }
      .gw-repair h2 { margin:0; font-size:20px; }
      .gw-repair :is(h2,strong) { color:#ffdf91; }
      .gw-repair-map { height:clamp(135px,28dvh,260px); margin-bottom:10px; border-radius:12px; }
      .gw-repair-actions { display:flex; gap:8px; }
      .gw-repair-actions button { flex:1; }
      .gw-obs-details { min-height:0; overflow-y:auto; overscroll-behavior:contain; }
      .gw-obs-panel { border-radius:14px; background:#ffffff0d; border:1px solid #d7b77430; padding:10px; margin-bottom:8px; }
      .gw-obs-label { display:block; font-size:11px; font-weight:850; color:#d7b774; margin-bottom:5px; }
      .gw-obs-panel input,.gw-obs-panel textarea,.gw-obs-panel select { width:100%; min-width:0; box-sizing:border-box; border-radius:10px; border:1px solid #d7b7744d; background:#14110fe0; color:#efe6d3; padding:9px; font:inherit; font-size:16px; }
      .gw-obs-footer { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
      .gw-obs-submit { grid-column:1/-1; }
      .gw-obs-status { height:30px; min-height:30px; overflow:auto; font-size:11px; line-height:15px; color:#9ff0ce; }
      .gw-obs-party-chip { padding:8px; margin-bottom:8px; border:1px solid #d7b77444; border-radius:10px; font-size:12px; }
      .gw-obs-party-chip-sub { font-size:11px; color:#efe6d3aa; }
      @media(max-width:760px) {
        .gw-obs-backdrop { padding:0; }
        .gw-obs-editor { width:100vw; height:100vh; height:100dvh; border-radius:0; padding:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left)); gap:6px; }
        .gw-obs-title { font-size:18px; }
        .gw-obs-tabs { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
        .gw-obs-tabs .gw-obs-btn { min-height:34px; padding:5px; }
        .gw-obs-tabs [aria-selected=true] { color:#ffe082; border-color:#ffe082; background:#ffe08216; }
        .gw-obs-body { display:block; min-height:0; overflow:hidden; }
        .gw-obs-photo-pane { height:100%; }
        .gw-obs-details { height:100%; display:none; }
        .gw-obs-editor[data-tab=details] .gw-obs-photo-pane { display:none; }
        .gw-obs-editor[data-tab=details] .gw-obs-details { display:block; }
        .gw-obs-tools .gw-obs-btn { min-height:38px; padding:5px; }
        .gw-obs-photo-actions .gw-obs-btn { min-height:38px; padding:5px; }
      }
    `;
    document.head.appendChild(style);
  }

  function getSelectedPhoto(s = session) {
    return (
      s?.working.photos.find((p) => p.id === s.selectedPhotoId) || s?.working.photos[0] || null
    );
  }

  function transformFor(photoId) {
    return session.transforms.get(photoId) || neutral();
  }
  function isEdited(t) {
    return (
      Math.abs(t.zoom - 1) > 0.001 ||
      Math.abs(t.panX) > 0.001 ||
      Math.abs(t.panY) > 0.001 ||
      Math.abs(t.rotation) > 0.05 ||
      Math.abs(t.exposure) > 0.1
    );
  }

  function readFields(s = session) {
    if (!s) return;
    const card = s.root;
    const kingdom = card.querySelector("#gwObsKingdom")?.value;
    if (kingdom !== undefined && kingdom !== (s.working.suggestedId?.kingdom || "Unknown"))
      s.working.suggestedId = {
        kingdom,
        iconicTaxon: kingdom,
        taxonName: "",
        confidence: null,
        source: "manual_group"
      };
    const time = card.querySelector("#gwObsObservedAt")?.value;
    if (time !== undefined) s.observedAtInput = time;
    if (time && time !== localTime(s.working.observedAt || s.working.createdAt)) {
      const date = new Date(time);
      if (!Number.isNaN(date.getTime())) {
        s.working.observedAt = date.toISOString();
        if (s.working.location?.source === "estimated" && !s.working.handoff?.observationUUID &&
            !s.working.handoff?.inatObservationId && s.working.status !== "uploaded") {
          s.working.location = missingLocation();
          s.message = "Time changed. Review the location estimate again before submitting.";
        }
      }
    }
    const notes = card.querySelector("#gwObsNotes");
    if (notes) s.working.notes = notes.value;
    const wild = card.querySelector("#gwObsCaptive");
    if (wild) s.working.captiveCultivated = wild.value;
  }

  function draftContent(draft) {
    const stringify = window.GridWildDraftStorage?.stableJson || JSON.stringify;
    return stringify({
      photos: (draft.photos || []).map((photo) => ({
        id: photo.id,
        name: photo.name,
        kind: photo.kind,
        sourcePhotoId: photo.sourcePhotoId,
        role: photo.role,
        dataUrl: photo.dataUrl,
        transforms: photo.transforms,
        serverPreview: !!photo.serverPreview
      })),
      primaryPhotoId: draft.primaryPhotoId,
      notes: draft.notes || "",
      observedAt: draft.observedAt,
      location: draft.location,
      suggestedId: draft.suggestedId,
      captiveCultivated: draft.captiveCultivated || "unsure",
      handoff: draft.handoff,
      status: draft.status
    });
  }

  function isDirty(s) {
    return (
      draftContent(s.working) !== draftContent(s.baseline) ||
      (s.observedAtInput !== undefined &&
        s.observedAtInput !== localTime(s.baseline.observedAt || s.baseline.createdAt)) ||
      [...s.transforms.values()].some(isEdited)
    );
  }

  async function ask(options, s = session) {
    if (s?.confirming) return false;
    const dialog = window.GridWildQuests?.openQuestConfirmDialog;
    if (!dialog) {
      notify("Dialogs are still loading. Please try again.");
      return false;
    }
    const focused = document.activeElement;
    if (s) {
      s.confirming = true;
      s.root.querySelector(".gw-obs-editor").inert = true;
    }
    try {
      return await dialog(options);
    } finally {
      if (s) {
        s.confirming = false;
        s.root.querySelector(".gw-obs-editor").inert = false;
      }
      if (focused?.isConnected) focused.focus({ preventScroll: true });
    }
  }

  function close(s) {
    s.photoId?.destroy();
    if (s.recovery) {
      s.recovery.closed = true;
      window.clearTimeout(s.recovery.timer);
    }
    s.resizeObserver?.disconnect();
    s.photoGestures?.destroy();
    s.root.remove();
    if (session === s) session = null;
    if (s.previousFocus?.isConnected) s.previousFocus.focus({ preventScroll: true });
    window.initGridWildMobilePanels?.();
  }

  async function requestCancel() {
    const s = session;
    if (!s || s.busy || s.confirming) return false;
    readFields(s);
    const neverSaved = s.baseline.editorSavedAt === null && !s.baseline.handoff?.inatObservationId;
    if (neverSaved || isDirty(s)) {
      const discard = await ask(
        {
          title: neverSaved ? "Discard this observation?" : "Discard unsaved edits?",
          message: neverSaved
            ? "This observation has never been saved. Its photos and notes will be discarded."
            : "Your last saved draft will stay intact. Only changes made since that save will be discarded.",
          confirmLabel: neverSaved ? "Discard observation" : "Discard edits",
          cancelLabel: "Keep editing",
          danger: true
        },
        s
      );
      if (!discard || session !== s) return false;
    }
    try {
      await pauseRecovery(s);
      const latest = store().getDraft(s.working.id);
      if (
        neverSaved &&
        latest?.editorSavedAt === null &&
        !latest.handoff?.inatObservationId &&
        draftContent(latest) === draftContent(s.baseline)
      ) {
        await store().deleteDraft(s.working.id);
        if (store().getActiveDraftId?.() === s.working.id) store().setActiveDraftId(null);
      }
      await clearRecovery(s);
      close(s);
      return true;
    } catch (error) {
      if (s.recovery) s.recovery.paused = false;
      notify(error.message || "Could not discard the observation.");
      return false;
    }
  }

  async function open(draftId, options = {}) {
    const sequence = ++openSequence;
    const scope = window.GridWildDraftStorage?.owner?.();
    try {
      await store()?.ready?.();
      await window.GridWildObservationOutbox?.load?.();
      if (window.GridWildObservationOutbox?.isPending(draftId)) {
        notify(
          "This observation is in the upload outbox. Use Me → Draft Observations to pause, retry, or remove it before editing."
        );
        return;
      }
    } catch (error) {
      notify(error.message);
      return;
    }
    if (sequence !== openSequence || scope !== window.GridWildDraftStorage?.owner?.()) return;
    if (session?.working.id === draftId) return;
    if (session && !(await requestCancel())) return;
    let draft = store()?.getDraft?.(draftId);
    if (!draft) return;
    let recoveryMessage = "";
    if (window.GridWildDraftBackup && draft.photos?.some((photo) => photo.serverPreview)) {
      notify("Restoring draft photos from your account…");
      try {
        draft = await window.GridWildDraftBackup.restore(draftId);
      } catch (error) {
        recoveryMessage = error.message;
        draft = store().getDraft(draftId);
        if (!draft) return;
      }
    }
    if (sequence !== openSequence || scope !== window.GridWildDraftStorage?.owner?.()) return;
    let checkpoint = null,
      recoveryError = "",
      baseHash = null,
      asCopy = false;
    if (recovery()) {
      try {
        baseHash = await recovery().hash(draftContent(draft));
        checkpoint = await recovery().read(draftId);
        if (checkpoint && draft._editorRecoveryApplied === checkpoint.writer) {
          await recovery().clear(draftId, checkpoint.writer, scope);
          checkpoint = null;
        }
        if (checkpoint) {
          asCopy = checkpoint.baseHash !== baseHash;
          const accepted = await ask(
            {
              title: asCopy ? "Recover as a separate draft?" : "Recover unsaved observation work?",
              message: asCopy
                ? "This draft was saved elsewhere after the recovery copy was made. Recover your earlier work separately to keep both versions. Save will create a new draft."
                : `Unsaved notes, photos or image adjustments were protected on this device at ${new Date(checkpoint.at).toLocaleString()}. Your last saved draft stays unchanged until you choose Save.`,
              confirmLabel: asCopy ? "Recover separate draft" : "Recover work",
              cancelLabel: "Not now"
            },
            null
          );
          if (!accepted) return;
        }
      } catch (error) {
        recoveryError = error.message;
        checkpoint = null;
      }
    }
    if (sequence !== openSequence || scope !== window.GridWildDraftStorage?.owner?.()) return;
    // A backup or another tab may have saved while the recovery dialog was open.
    const current = store().getDraft(draftId);
    if (!current) return;
    if (draftContent(current) !== draftContent(draft)) {
      notify("This draft changed while opening. Reopen it to choose the latest recovery safely.");
      return;
    }
    draft = current;
    injectStyles();
    const root = document.createElement("div");
    root.className = "gw-obs-backdrop";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "gwObsEditorTitle");
    root.innerHTML = `<div class="gw-obs-editor" id="gwObsEditorCard"></div>`;
    session = {
      root,
      baseline: clone(draft),
      working: checkpoint ? clone(checkpoint.snapshot.working) : clone(draft),
      selectedPhotoId:
        checkpoint?.snapshot.selectedPhotoId || draft.primaryPhotoId || draft.photos[0]?.id,
      transforms: new Map(checkpoint?.snapshot.transforms || []),
      tab: options?.repair || checkpoint?.snapshot.tab === "details" ? "details" : "photo",
      observedAtInput: checkpoint?.snapshot.observedAtInput,
      recovery: recovery()
        ? {
            owner: scope,
            writer: window.crypto.randomUUID(),
            version: checkpoint?.version || null,
            original: checkpoint
              ? { writer: checkpoint.writer, version: checkpoint.version }
              : null,
            baseHash: checkpoint?.baseHash || baseHash,
            asCopy,
            disabled: !!recoveryError,
            error: !!recoveryError,
            message: recoveryError
              ? `Recovery unavailable: ${recoveryError} Save draft before closing.`
              : "Changes recover on this device. Save draft to keep them."
          }
        : null,
      busy: false,
      confirming: false,
      message:
        recoveryMessage ||
        (store().hasUsableLocation(draft.location)
          ? "Edits save as copies; your original photos stay in the draft."
          : "No GPS fix. Check Location in Details for repair options."),
      previousFocus: document.activeElement
    };
    if (asCopy)
      session.message =
        "Recovered earlier work. Save creates a separate draft; the newer saved observation stays intact.";
    document.body.appendChild(root);
    root.addEventListener("click", (e) => {
      if (e.target === root) requestCancel();
    });
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        requestCancel();
      }
    });
    render();
    const opened = session;
    root.addEventListener("input", () => scheduleRecovery(opened));
    root.addEventListener("change", () => scheduleRecovery(opened));
    if (checkpoint) await flushRecovery(opened, true);
    root.querySelector(".gw-obs-viewport, #gwObsCancelBtn")?.focus({ preventScroll: true });
    if (options?.repair && opened === session) await repairLocation();
  }

  function render() {
    const s = session;
    if (!s) return;
    s.photoId?.destroy();
    s.resizeObserver?.disconnect();
    s.photoGestures?.destroy();
    const draft = s.working,
      photo = getSelectedPhoto(s);
    const card = s.root.querySelector("#gwObsEditorCard");
    card.dataset.tab = s.tab;
    card.innerHTML = `
      <header><h2 class="gw-obs-title" id="gwObsEditorTitle">Observation Editor</h2><div class="gw-obs-sub">${draft.photos.length} photo${draft.photos.length === 1 ? "" : "s"} · <span data-obs-cell>${esc(draft.location?.cellKey || "no cell")}</span>${draft.handoff?.inatObservationId ? ` · <a href="https://www.inaturalist.org/observations/${encodeURIComponent(draft.handoff.inatObservationId)}" target="_blank" rel="noopener noreferrer">View on iNaturalist</a>` : ""}</div><div class="gw-obs-recovery" role="status" aria-live="polite"></div></header>
      <div class="gw-obs-tabs" role="tablist" aria-label="Observation editor sections"><button class="gw-obs-btn" type="button" role="tab" id="gwObsPhotoTab" aria-controls="gwObsPhotoPane" aria-selected="${s.tab === "photo"}" data-obs-tab="photo">Photo</button><button class="gw-obs-btn" type="button" role="tab" id="gwObsDetailsTab" aria-controls="gwObsDetailsPane" aria-selected="${s.tab === "details"}" data-obs-tab="details">Details & notes</button></div>
      <div class="gw-obs-body">
        <section class="gw-obs-photo-pane" id="gwObsPhotoPane" aria-label="Photo editor">
          <div class="gw-obs-mainimg">${photo ? `<div class="gw-obs-viewport" tabindex="0" aria-label="Photo: drag to pan, pinch to zoom, twist to rotate. Keyboard: arrows to pan, plus or minus to zoom, brackets to rotate, zero to reset."><img id="gwObsMainImage" src="${esc(photo.dataUrl)}" alt="Selected observation photo" draggable="false"></div>` : "<span>No photo yet. Add a photo below.</span>"}</div>
          <div class="gw-obs-gesture-hint">Drag to pan · Pinch to zoom · Twist to rotate<br>Mouse: drag / scroll · Keyboard: arrows, + −, [ ]</div>
          <div class="gw-obs-thumbs">${draft.photos.length > 1 ? draft.photos.map((p, i) => `<button class="gw-obs-thumb ${p.id === photo?.id ? "active" : ""}" type="button" data-photo-id="${esc(p.id)}" aria-label="Photo ${i + 1}${p.kind === "derived" ? ", edited copy" : ""}${p.id === draft.primaryPhotoId ? ", primary" : ""}" aria-pressed="${p.id === photo?.id}"><img src="${esc(p.dataUrl)}" alt=""><span class="gw-obs-copytag">${p.id === draft.primaryPhotoId ? "Primary" : p.kind === "derived" ? "Copy" : ""}</span></button>`).join("") : ""}</div>
          <div class="gw-obs-tools" aria-label="Photo adjustments"><button class="gw-obs-btn" type="button" data-photo-tool="left" aria-label="Rotate photo left 15 degrees">↶</button><button class="gw-obs-btn" type="button" data-photo-tool="right" aria-label="Rotate photo right 15 degrees">↷</button><button class="gw-obs-btn" type="button" data-photo-tool="darker">Darker</button><button class="gw-obs-btn" type="button" data-photo-tool="lighter">Lighter</button><button class="gw-obs-btn" type="button" data-photo-tool="reset">Reset</button></div>
          <div class="gw-obs-photo-actions"><button class="gw-obs-btn" id="gwObsAddPhotoBtn" type="button">Add photo</button><button class="gw-obs-btn" id="gwObsSetPrimaryBtn" type="button" ${!photo || photo.id === draft.primaryPhotoId ? "disabled" : ""}>Set primary</button><button class="gw-obs-btn danger" id="gwObsDeletePhotoBtn" type="button" ${!photo ? "disabled" : ""}>Delete photo</button><input id="gwObsPhotoInput" type="file" accept="image/*" capture="environment" multiple hidden></div>
        </section>
        <section class="gw-obs-details" id="gwObsDetailsPane" aria-label="Observation details">
          ${window.GridWildParty?.renderDraftPartyChipHtml?.(draft) || ""}
          <div class="gw-obs-panel"><label class="gw-obs-label" for="gwObsObservedAt">Observation date / time</label><input id="gwObsObservedAt" type="datetime-local" value="${esc(s.observedAtInput ?? localTime(draft.observedAt || draft.createdAt))}"></div>
          <div class="gw-obs-panel"><label class="gw-obs-label" for="gwObsKingdom">Suggested identification</label><select id="gwObsKingdom">${["Unknown", "Plantae", "Animalia", "Fungi", "Insecta", "Aves", "Mammalia"].map((k) => `<option value="${k}" ${(draft.suggestedId?.kingdom || "Unknown") === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
          <div class="gw-obs-panel"><label class="gw-obs-label" for="gwObsCaptive">Wild status</label><select id="gwObsCaptive">${[
            ["unsure", "Unsure"],
            ["wild", "Wild / naturalized"],
            ["captive_cultivated", "Captive / cultivated"]
          ]
            .map(
              ([value, label]) =>
                `<option value="${value}" ${(draft.captiveCultivated || "unsure") === value ? "selected" : ""}>${label}</option>`
            )
            .join("")}</select></div>
          <div class="gw-obs-panel"><label class="gw-obs-label" for="gwObsNotes">Notes</label><textarea id="gwObsNotes" rows="4" placeholder="Field notes, microhabitat, behavior...">${esc(draft.notes || "")}</textarea></div>
          <div class="gw-obs-panel" id="gwObsLocation"><div class="gw-obs-label">Location</div>${locationContent(draft)}</div>
        </section>
      </div>
      <div class="gw-obs-status" role="status" aria-live="polite">${esc(s.message)}</div>
      <footer class="gw-obs-footer"><button class="gw-obs-btn" id="gwObsCancelBtn" type="button">Cancel</button><button class="gw-obs-btn primary" id="gwObsSaveBtn" type="button">Save draft</button><button class="gw-obs-btn gw-obs-submit" id="gwObsSendBtn" type="button" ${draft.status === "uploaded" || !draft.photos.length ? "disabled" : ""}>${draft.status === "uploaded" ? "Uploaded to iNaturalist" : draft.handoff?.inatObservationId ? "Resume iNaturalist upload" : "Submit to iNaturalist"}</button></footer>`;
    bind(card, s);
    recoveryStatus(s);
  }

  function updatePreview() {
    const photo = getSelectedPhoto();
    const img = session?.root.querySelector("#gwObsMainImage");
    if (!photo || !img) return;
    const t = transformFor(photo.id),
      frame = img.parentElement;
    img.style.transform = `translate(${t.panX * frame.clientWidth}px,${t.panY * frame.clientHeight}px) rotate(${t.rotation}deg) scale(${t.zoom})`;
    img.style.filter = `brightness(${100 + t.exposure}%)`;
  }

  function editPhoto(change) {
    const s = session,
      photo = getSelectedPhoto();
    if (!s || !photo || s.busy || s.confirming || photo.serverPreview) return;
    const t = { ...transformFor(photo.id) };
    change(t);
    t.zoom = clamp(t.zoom, 1, 6);
    t.panX = clamp(t.panX, -1.5, 1.5);
    t.panY = clamp(t.panY, -1.5, 1.5);
    t.rotation = angle(t.rotation);
    t.exposure = clamp(t.exposure, -60, 60);
    if (isEdited(t)) s.transforms.set(photo.id, t);
    else s.transforms.delete(photo.id);
    s.photoId?.reset();
    updatePreview();
    scheduleRecovery(s);
  }

  function bindGestures(card, s) {
    const frame = card.querySelector(".gw-obs-viewport"),
      img = card.querySelector("#gwObsMainImage");
    if (!frame || !img) return;
    const fit = () => {
      const stage = card.querySelector(".gw-obs-mainimg");
      if (!img.naturalWidth || !stage.clientHeight) return;
      const scale = Math.min(
        (stage.clientWidth - 2) / img.naturalWidth,
        (stage.clientHeight - 2) / img.naturalHeight
      );
      frame.style.width = `${Math.max(1, img.naturalWidth * scale)}px`;
      frame.style.height = `${Math.max(1, img.naturalHeight * scale)}px`;
      updatePreview();
    };
    if (window.ResizeObserver) {
      s.resizeObserver = new window.ResizeObserver(fit);
      s.resizeObserver.observe(card.querySelector(".gw-obs-mainimg"));
    }
    img.addEventListener("load", fit);
    if (img.complete) fit();
    s.photoGestures = window.GridWildPhotoGestures.bind(frame, {
      getTransform: () => transformFor(getSelectedPhoto(s).id),
      setTransform: (next) => editPhoto((t) => Object.assign(t, next)),
      resetTransform: neutral,
      isEnabled: () =>
        session === s && !s.busy && !s.confirming && !getSelectedPhoto(s)?.serverPreview
    });
  }

  function setBusy(s, busy) {
    if (busy) s.photoId?.destroy();
    s.busy = busy;
    s.root.querySelectorAll("button,input,select,textarea").forEach((el) => {
      el.disabled = busy;
    });
    if (!busy) render();
  }

  function missingLocation() {
    return { lat:null, lng:null, accuracyMeters:null, source:"missing", recordedAt:null, cellKey:null };
  }

  function locationContent(draft) {
    const locked = draft.handoff?.observationUUID || draft.handoff?.inatObservationId || draft.status === "uploaded";
    const loc = draft.location;
    if (store().hasUsableLocation(loc)) {
      const estimated = loc.source === "estimated";
      return `${estimated ? "Estimated location" : "GPS"} ${loc.accuracyMeters == null ? "accuracy unavailable" : `±${Math.round(Number(loc.accuracyMeters))} m`}<br>
        Cell: ${esc(loc.cellKey || "unknown")}
        ${estimated && !locked ? '<br><button class="gw-obs-btn" id="gwObsRemoveEstimate" type="button">Remove estimate</button>' : ""}`;
    }
    if (locked) return "No confirmed capture location.";
    const repairable = window.GridWildLocationRepair?.neighbors(draft);
    return `No confirmed capture location. You can still save this draft.
      ${repairable ? '<br><button class="gw-obs-btn primary" id="gwObsRepairBtn" type="button">Repair location</button><br>Review an estimate from nearby photos.' : ""}
      <br><button class="gw-obs-btn" id="gwObsUseGpsBtn" type="button">Use current GPS location</button><br>Only use this if you are still where you made the observation.`;
  }

  function bindLocation(card, s) {
    const repair = card.querySelector("#gwObsRepairBtn");
    if (repair) repair.onclick = repairLocation;
    const remove = card.querySelector("#gwObsRemoveEstimate");
    if (remove) remove.onclick = () => {
      readFields(s);
      s.working.location = missingLocation();
      scheduleRecovery(s);
      notify("Estimate removed. Save draft to keep this change.");
      render();
    };
    const gps = card.querySelector("#gwObsUseGpsBtn");
    if (gps) gps.onclick = useCurrentGps;
  }

  async function repairLocation() {
    const s = session, repair = window.GridWildLocationRepair;
    if (!s || s.busy || s.confirming || !repair) return;
    readFields(s);
    const pair = repair.neighbors(s.working);
    if (!pair || s.observedAtInput === "") {
      notify("No reliable estimate for this observation time. Keep the draft for later.");
      render();
      return;
    }
    const who = window.GridWildAPI?.getPlayerId?.();
    setBusy(s,true);
    try {
      notify("Checking nearby locations…");
      const route = await repair.trackFor(pair.at,who);
      if (session !== s || who !== window.GridWildAPI?.getPlayerId?.()) return;
      const suggestion = repair.estimate(pair,route,who);
      if (!suggestion) {
        notify("The walk track and nearby photos disagree. Location left unchanged.");
        return;
      }
      const accepted = await repair.review(s.working,suggestion);
      if (session !== s || who !== window.GridWildAPI?.getPlayerId?.()) return;
      if (!accepted) {
        notify("Location unchanged.");
        return;
      }
      const current = repair.estimate(repair.neighbors(s.working),route,who);
      if (!current || JSON.stringify(current) !== JSON.stringify(suggestion)) {
        notify("The nearby observations changed. Review the location again.");
        return;
      }
      const { lat, lng, accuracyMeters } = suggestion;
      s.working.location = {lat,lng,accuracyMeters,source:"estimated", recordedAt:null,
        cellKey:window.getCellKeyForLatLng?.(lat,lng) || null};
      scheduleRecovery(s);
      notify(`Estimated location ±${accuracyMeters} m. Save draft to keep it.`);
    } catch {
      if (session === s) notify("Unable to review a location right now. Your draft is unchanged.");
    } finally {
      if (session === s) {
        setBusy(s,false);
        s.root.querySelector("#gwObsLocation")?.scrollIntoView?.({block:"nearest"});
      }
    }
  }

  async function useCurrentGps() {
    const s = session;
    if (!s || s.busy || s.confirming || s.working.handoff?.observationUUID) return;
    readFields(s);
    if (
      !(await ask(
        {
          title: "Use your current location?",
          message:
            "Only do this if you are still where you made this observation. This sets its location to your current GPS position.",
          confirmLabel: "Use current GPS",
          cancelLabel: "Keep draft location"
        },
        s
      )) ||
      session !== s
    )
      return;
    setBusy(s, true);
    notify("Getting your current GPS location…");
    try {
      const location = await store().getCurrentGpsLocation();
      if (session !== s) return;
      s.working.location = location;
      scheduleRecovery(s);
      notify("GPS location added. Save draft to keep it.");
    } catch (error) {
      if (session === s)
        notify(error.message || "Could not get your GPS location. Your draft is unchanged.");
    } finally {
      if (session === s) setBusy(s, false);
    }
  }

  async function addFiles(fileList) {
    const s = session;
    if (!s || s.busy || s.confirming) return;
    readFields(s);
    setBusy(s, true);
    const count = s.working.photos.length;
    try {
      await store().addFilesToWorkingDraft(s.working, fileList);
      s.selectedPhotoId = s.working.photos[count]?.id || s.selectedPhotoId;
      s.message = "Photo added. Save draft to keep it.";
    } catch (error) {
      notify(error.message || "Could not add this photo.");
    } finally {
      if (session === s) {
        setBusy(s, false);
        scheduleRecovery(s);
      }
    }
  }

  function bind(card, s) {
    card.querySelectorAll("[data-obs-tab]").forEach(
      (button) =>
        (button.onclick = () => {
          readFields(s);
          s.tab = button.dataset.obsTab;
          scheduleRecovery(s);
          render();
          s.root.querySelector(`[data-obs-tab="${s.tab}"]`).focus();
        })
    );
    card.querySelectorAll(".gw-obs-thumb").forEach(
      (button) =>
        (button.onclick = () => {
          readFields(s);
          s.selectedPhotoId = button.dataset.photoId;
          scheduleRecovery(s);
          render();
        })
    );
    card.querySelectorAll("[data-photo-tool]").forEach(
      (button) =>
        (button.onclick = () =>
          editPhoto((t) => {
            switch (button.dataset.photoTool) {
              case "left":
                t.rotation -= 15;
                break;
              case "right":
                t.rotation += 15;
                break;
              case "darker":
                t.exposure -= 10;
                break;
              case "lighter":
                t.exposure += 10;
                break;
              case "reset":
                Object.assign(t, neutral());
            }
          }))
    );
    card.querySelector("#gwObsAddPhotoBtn").onclick = () =>
      card.querySelector("#gwObsPhotoInput").click();
    card.querySelector("#gwObsPhotoInput").onchange = (e) => addFiles(e.target.files);
    card.querySelector("#gwObsSetPrimaryBtn").onclick = () => {
      readFields(s);
      s.working.primaryPhotoId = getSelectedPhoto(s)?.id;
      scheduleRecovery(s);
      render();
    };
    card.querySelector("#gwObsDeletePhotoBtn").onclick = async () => {
      const photo = getSelectedPhoto(s);
      if (!photo || s.busy) return;
      if (
        !(await ask(
          {
            title: "Delete this photo?",
            message: "Cancel can undo this change until you save the draft.",
            confirmLabel: "Delete photo",
            cancelLabel: "Keep photo",
            danger: true
          },
          s
        )) ||
        session !== s
      )
        return;
      readFields(s);
      s.working.photos = s.working.photos.filter((p) => p.id !== photo.id);
      s.transforms.delete(photo.id);
      if (s.working.primaryPhotoId === photo.id)
        s.working.primaryPhotoId = s.working.photos[0]?.id || null;
      s.selectedPhotoId = s.working.primaryPhotoId;
      scheduleRecovery(s);
      render();
    };
    card.querySelector("#gwObsCancelBtn").onclick = requestCancel;
    card.querySelector("#gwObsSaveBtn").onclick = save;
    card.querySelector("#gwObsSendBtn").onclick = submit;
    const time = card.querySelector("#gwObsObservedAt");
    time.onchange = () => {
      readFields(s);
      scheduleRecovery(s);
      const panel = card.querySelector("#gwObsLocation");
      panel.innerHTML = `<div class="gw-obs-label">Location</div>${locationContent(s.working)}`;
      card.querySelector("[data-obs-cell]").textContent = s.working.location?.cellKey || "no cell";
      card.querySelector(".gw-obs-status").textContent = s.message;
      bindLocation(card, s);
    };
    bindLocation(card, s);
    bindGestures(card, s);
    const selected = getSelectedPhoto(s);
    if (selected && !selected.serverPreview && s.working.status !== "uploaded")
      s.photoId = window.GridWildPhotoId?.attach({
        select: card.querySelector("#gwObsKingdom"),
        photo: selected,
        index: s.working.photos.indexOf(selected),
        confirm: (options) => ask(options, s),
        getPhoto: async () => {
          const transform = s.transforms.get(selected.id);
          if (!transform) return store().dataUrlToBlob(selected.dataUrl);
          const canvas = await renderEditedPhoto(selected, transform);
          return new Promise((resolve, reject) =>
            canvas.toBlob(
              (blob) => (blob ? resolve(blob) : reject(new Error("Cannot read edited photo."))),
              "image/jpeg",
              0.82
            )
          );
        }
      });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load the photo for saving."));
      img.src = src;
    });
  }

  async function renderEditedPhoto(photo, t) {
    const img = await loadImage(photo.dataUrl),
      scale = Math.min(1, 1000 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d"),
      w = canvas.width,
      h = canvas.height;
    ctx.fillStyle = "#14110f";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.filter = `brightness(${100 + t.exposure}%)`;
    ctx.translate(w / 2 + t.panX * w, h / 2 + t.panY * h);
    ctx.rotate((t.rotation * Math.PI) / 180);
    ctx.scale(t.zoom, t.zoom);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
    return canvas;
  }

  async function bakeEdits(s) {
    for (const [photoId, t] of [...s.transforms]) {
      if (!isEdited(t)) continue;
      const photo = s.working.photos.find((p) => p.id === photoId);
      if (!photo) continue;
      if (photo.serverPreview)
        throw new Error("Restore the full photo from your account before saving image edits.");
      const canvas = await renderEditedPhoto(photo, t),
        w = canvas.width,
        h = canvas.height;
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      const id = `photo_copy_${Date.now()}_${Math.random().toString(16).slice(2)}`;
      s.working.photos.push({
        ...photo,
        id,
        kind: "derived",
        sourcePhotoId: photo.id,
        name: `${photo.name || "photo"} edited copy`,
        mimeType: "image/jpeg",
        dataUrl,
        storedSizeBytes: Math.round(((dataUrl.split(",")[1] || "").length * 3) / 4),
        createdAt: new Date().toISOString(),
        storedWidth: w,
        storedHeight: h,
        role: "detail_copy",
        quality: { ...(photo.quality || {}), qualityLabel: "edited" },
        transforms: {
          ...t,
          panXFraction: t.panX,
          panYFraction: t.panY,
          outputWidth: w,
          outputHeight: h
        }
      });
      if (s.working.primaryPhotoId === photo.id) s.working.primaryPhotoId = id;
      if (s.selectedPhotoId === photo.id) s.selectedPhotoId = id;
      s.transforms.delete(photoId);
    }
  }

  async function persist(s) {
    if (window.GridWildObservationOutbox?.isPending(s.working.id))
      throw new Error(
        "Remove this observation from the outbox before editing its submitted contents. Your working edits are still here."
      );
    readFields(s);
    if (
      s.observedAtInput !== undefined &&
      (!s.observedAtInput || Number.isNaN(new Date(s.observedAtInput).getTime()))
    )
      throw new Error(
        "Enter a valid observation date and time. Your working edits are still here."
      );
    await pauseRecovery(s);
    await bakeEdits(s);
    await flushRecovery(s, true);
    if (session !== s) throw new Error("The editor was closed before saving.");
    const latest = store().getDraft(s.working.id);
    if (!latest || draftContent(latest) !== draftContent(s.baseline))
      throw new Error("This draft changed elsewhere. Cancel and reopen it before saving.");
    const latestPhotos = new Map((latest.photos || []).map((photo) => [photo.id, photo]));
    const asCopy = s.recovery?.asCopy;
    const next = {
      ...latest,
      ...s.working,
      _storageRevision: latest._storageRevision,
      serverMirror: latest.serverMirror,
      photos: s.working.photos.map((photo) => {
        const prior = latestPhotos.get(photo.id);
        return prior?.dataUrl === photo.dataUrl
          ? { ...prior, ...photo, backup: prior.backup, contentSha256: prior.contentSha256 }
          : photo;
      }),
      editorSavedAt: new Date().toISOString(),
      ...(s.recovery ? { _editorRecoveryApplied: s.recovery.writer } : {}),
      ...(asCopy
        ? {
            id: `draft_obs_recovered_${window.crypto.randomUUID()}`,
            _storageRevision: 0,
            handoff: { status: "not_sent", inatObservationId: null },
            serverMirror: null,
            status: "draft",
            recoveredFromDraftId: latest.id
          }
        : {})
    };
    const saved = await store().upsertDraft(next);
    // Camera capture also writes a draft. Only a deliberate first save counts.
    if (
      saved.photos.length &&
      (latest.editorSavedAt === null || !latest.photos?.length) &&
      !latest.handoff?.inatObservationId &&
      !asCopy
    ) {
      s.newPhotoObservation = saved.id;
    } else if (
      saved.photos.length &&
      !asCopy &&
      !latest.handoff?.inatObservationId &&
      !store().hasUsableLocation(latest.location) &&
      store().hasUsableLocation(saved.location)
    ) {
      // A draft first saved without a GPS fix can be placed later. Keep this
      // separate from the first-save event so it cannot prompt another walk.
      window.dispatchEvent(
        new CustomEvent("gwPhotoLocationConfirmed", { detail: { draftId: saved.id } })
      );
    }
    try {
      await clearRecovery(s);
    } catch {
      /* The saved draft marker prevents replay if cleanup failed. */
    }
    s.working = clone(saved);
    s.baseline = clone(saved);
    if (s.recovery) {
      Object.assign(s.recovery, {
        writer: window.crypto.randomUUID(),
        version: null,
        original: null,
        baseHash: await recovery().hash(draftContent(saved)),
        asCopy: false,
        paused: false,
        fingerprint: null,
        message: "Draft saved. Further edits recover on this device.",
        error: false
      });
    }
    window.initGridWildMobilePanels?.();
  }

  function announceNewObservation(s) {
    if (!s.newPhotoObservation || !s.working.photos.length) return;
    window.dispatchEvent(
      new CustomEvent("gwPhotoObservationSaved", { detail: { draftId: s.newPhotoObservation } })
    );
    s.newPhotoObservation = null;
  }

  async function save() {
    const s = session;
    if (!s || s.busy || s.confirming) return false;
    setBusy(s, true);
    try {
      await persist(s);
      if (session !== s) return false;
      close(s);
      notify("Observation draft saved.");
      announceNewObservation(s);
      return true;
    } catch (error) {
      notify(error.message || "Could not save the draft.");
      return false;
    } finally {
      if (s.recovery) s.recovery.paused = false;
      if (session === s) setBusy(s, false);
    }
  }

  async function submit() {
    const s = session;
    if (!s || s.busy || s.confirming || s.working.status === "uploaded") return;
    let savedForUpload = false;
    readFields(s);
    if (!s.working.handoff?.inatObservationId && !store().hasUsableLocation(s.working.location)) {
      s.tab = "details";
      notify(
        "Review the location options before submitting. You can also save the draft for later."
      );
      render();
      s.root.querySelector("#gwObsLocation")?.scrollIntoView?.({block:"nearest"});
      return;
    }
    setBusy(s, true);
    try {
      const outbox = window.GridWildObservationOutbox;
      if (outbox) {
        let identity;
        try {
          identity = await outbox.submissionIdentity();
        } catch (error) {
          if (error.code !== "OUTBOX_CONNECT") throw error;
          await persist(s);
          savedForUpload = true;
          if (navigator.onLine === false) {
            notify(error.message);
            return;
          }
          notify("Draft saved. Connecting to iNaturalist…");
          await window.GridWildINatAuth.connect();
          return;
        }
        const confirmed = await ask(
          {
            title: "Submit to iNaturalist?",
            message: `Queue this observation and its photos for @${identity.login}? ${window.GridWildUploadOptions?.description() || "It will upload when GridWild is open and connected."} Your reviewed draft will be saved first.`,
            confirmLabel: "Queue submission",
            cancelLabel: "Keep editing"
          },
          s
        );
        if (!confirmed || session !== s) return;
        const field = window.GridWildFieldSync?.submission();
        await persist(s);
        savedForUpload = true;
        await outbox.enqueue(s.working.id, identity, field);
        if (session === s) {
          close(s);
          notify(
            window.GridWildUploadOptions
              ? "Submission queued. " + window.GridWildUploadOptions.description()
              : "Submission saved in the outbox. It will upload when GridWild is open and connected."
          );
          announceNewObservation(s);
        }
        return;
      }
      const connection = await window.GridWildINatAuth.refresh();
      if (session !== s) return;
      if (!connection) {
        await persist(s);
        savedForUpload = true;
        notify("Draft saved. Connecting to iNaturalist…");
        await window.GridWildINatAuth.connect();
        return;
      }
      const confirmed = await ask(
        {
          title: "Submit to iNaturalist?",
          message: `Submit this observation and its photos as @${connection.user.login}? Your draft will be saved first.`,
          confirmLabel: "Submit observation",
          cancelLabel: "Keep editing"
        },
        s
      );
      if (!confirmed || session !== s) return;
      await persist(s);
      savedForUpload = true;
      notify("Submitting observation and photos to iNaturalist…");
      await store().uploadToINaturalist(s.working.id);
      if (session !== s) return;
      s.working = clone(store().getDraft(s.working.id));
      s.baseline = clone(s.working);
      notify("Observation submitted to iNaturalist.");
      announceNewObservation(s);
    } catch (error) {
      if (session !== s) return;
      const latest = store().getDraft(s.working.id);
      if (
        savedForUpload &&
        (latest?.handoff?.inatObservationId || latest?.handoff?.observationUUID)
      ) {
        s.working = clone(latest);
        s.baseline = clone(latest);
      }
      notify(
        error.message || "Could not submit the observation. Your saved draft is ready to retry."
      );
    } finally {
      if (s.recovery) s.recovery.paused = false;
      if (session === s) setBusy(s, false);
    }
  }

  window.addEventListener("gwAccountChanged", () => {
    if (session) {
      close(session);
      notify("Account changed. Reopen the observation to continue editing.");
    }
  });
  document.addEventListener?.("visibilitychange", () => {
    if (document.hidden) flushRecovery();
  });
  window.addEventListener("storage", (event) => {
    if (
      session?.recovery &&
      (event.key === null || ["gwAccount", "gwPlayerId"].includes(event.key)) &&
      session.recovery.owner !== window.GridWildDraftStorage?.owner?.()
    ) {
      close(session);
      notify("Account changed in another tab. Recovery stays with the original account.");
    }
  });
  window.addEventListener("pagehide", () => flushRecovery());
  window.GridWildObservationEditor = {
    open,
    openActiveDraft: () => {
      const id = store()?.getActiveDraftId?.();
      if (id) return open(id);
    },
    save,
    requestCancel,
    addFiles,
    flushRecovery: () => flushRecovery(),
    notify
  };
})();
