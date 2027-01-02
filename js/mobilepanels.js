// Mobile bottom-sheet content + lightweight wiring for GridWild

(function () {
  const RECENT_OBS_LIST_LIMIT = 3;
  let explorerRequest = 0;
  const distanceLabels = ["Standard", "Far", "Horizon"];
  const distanceKey = "gw_here_render_distance";
  const reliefKey = "gw_here_detailed_terrain";
  const reliefAvailable = !["terrain3d", "relief3d"].some(
    (key) => new URLSearchParams(window.location.search).get(key) === "off"
  );
  let reliefEnabled = true;
  try {
    reliefEnabled = localStorage.getItem(reliefKey) !== "0";
  } catch {}
  window.gridWildDetailedTerrain = () => reliefAvailable && reliefEnabled;
  const windKey = "gw_here_plant_wind";
  const cameraInfoKey = "gw_here_camera_info";
  let cameraInfoEnabled = false;
  try { cameraInfoEnabled = localStorage.getItem(cameraInfoKey) === "1"; } catch {}
  window.gridWildCameraInfo = () => cameraInfoEnabled;
  const natureParams = new URLSearchParams(window.location.search);
  const windAvailable =
    (natureParams.get("foliage3d") !== "classic" && natureParams.get("vegetation3d") !== "off") ||
    (natureParams.get("ripples3d") !== "classic" && natureParams.get("water3d") !== "off") ||
    natureParams.get("ambient3d") !== "off";
  let windEnabled = true;
  try {
    windEnabled = localStorage.getItem(windKey) !== "0";
  } catch {}
  window.gridWildNatureMotion = () => windAvailable && windEnabled;
  const weatherAvailable = natureParams.get("weather3d") !== "off";
  const weatherKey = "gw_here_live_weather";
  let weatherEnabled = true;
  try {
    weatherEnabled = localStorage.getItem(weatherKey) !== "0";
  } catch {}
  window.gridWildLiveWeather = () => weatherAvailable && weatherEnabled;
  window.addEventListener("storage", (event) => {
    if (event.key !== weatherKey) return;
    weatherEnabled = event.newValue !== "0";
    const toggle = document.getElementById("toggleLiveWeather_clone");
    if (toggle) toggle.checked = weatherEnabled;
    window.dispatchEvent(new CustomEvent("gwWeatherChange"));
  });
  const discovery = { markers: true, hints: true };
  const discoveryAvailable =
    new URLSearchParams(window.location.search).get("discovery3d") !== "off";
  for (const key of Object.keys(discovery)) {
    try {
      discovery[key] = localStorage.getItem("gw_here_" + key) !== "0";
    } catch {}
  }
  window.GridWildDiscoveryOptions = discovery;
  let distanceLevel = 0;
  try {
    const saved = Number(localStorage.getItem(distanceKey));
    if (distanceLabels[saved]) distanceLevel = saved;
  } catch {
    /* Settings remain available in memory. */
  }
  window.GridWildRenderDistance = {
    level: () => distanceLevel,
    preview(level) {
      if (!distanceLabels[level] || level === distanceLevel) return;
      distanceLevel = level;
      const slider = $("gwRenderDistance");
      if (slider) {
        slider.value = level;
        slider.dispatchEvent(new Event("input"));
      }
      window.dispatchEvent(new CustomEvent("gridwild:renderdistance"));
    }
  };

  function $(id) {
    return document.getElementById(id);
  }

  function isGridWildOnlineGameplayReady() {
    return window.GridWildOnline?.isReady?.() === true || window.__gwState?.bootstrapReady === true;
  }

  // --------------------------------------------------------------------------
  // Sheet body templates
  // --------------------------------------------------------------------------

  function renderMeContent() {
    return `
      <div id="gwMeAccounts"></div>

      <div class="gw-card" id="gwPresenceCard">
        <div class="gw-card-title">HUD Presence</div>
        <div class="gw-layer-option">
          <label>
            <input id="gwPresenceVisibilityToggle" type="checkbox" ${window.GridWildPresence ? "" : "disabled"}>
            <span>Show me on the HUD</span>
          </label>
          <button type="button" id="gwPresenceHelp" class="gw-layer-help" aria-haspopup="dialog"
            aria-label="About HUD Presence" aria-controls="gwPresenceDialog"><span aria-hidden="true">?</span></button>
        </div>
        <dialog id="gwPresenceDialog" class="gw-layer-help-dialog" aria-labelledby="gwPresenceTitle"
          aria-describedby="gwPresenceDescription gwPresenceStatusLine">
          <form method="dialog">
            <h2 id="gwPresenceTitle">HUD Presence</h2>
            <p id="gwPresenceDescription">Show your avatar’s live location to nearby signed-in players.</p>
            <p id="gwPresenceStatusLine" role="status">Live HUD presence is unavailable in this session.</p>
            <button class="gw-mini-btn" type="submit" autofocus>Got it</button>
          </form>
        </dialog>
      </div>

      <div class="gw-card">
      <div class="gw-card-title">GridWild Identity</div>
      <div id="gwCharacterSummaryBody">
        Loading character...
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;">
        <button class="gw-mini-btn" id="gwOpenProfileBtn">Profile</button>
        <button class="gw-mini-btn" id="gwOpenAvatarInspectionBtn">My Field Look</button>
        <button class="gw-mini-btn" id="gwOpenStoreBtn">Store</button>
        <button class="gw-mini-btn" id="gwOpenInventoryBtn">Inventory</button>
        <button class="gw-mini-btn" id="gwEditCharacterBtn">Edit Character</button>
        <button type="button" class="gw-mini-btn" id="gwMyKnowledgeBtn" aria-haspopup="dialog">My Knowledge</button>
      </div>
    </div>

      <div class="gw-card">
        <div class="gw-card-title">Exploration Map</div>
          <div id="gwFogProgressBody">
            Loading exploration progress...
          </div>
      </div>

      <div class="gw-card">
        <div class="gw-card-title">Draft Observations</div>
        <button class="gw-mini-btn" id="gwOpenDrafts" type="button" aria-haspopup="dialog">Open drafts</button>
      </div>

      <div class="gw-card">
        <div class="gw-card-title">Recent Observations</div>

        <div id="gwRecentINatActions" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="gw-mini-btn" id="gwRefreshRecentINatBtn" type="button">
            Sync now
          </button>
          <button class="gw-mini-btn" id="gwGetMoreRecentINatBtn" type="button">
            Get more observations
          </button>
          <div class="gw-muted" id="gwAtlasStatus" role="status"
               style="grid-column:1/-1;font-size:12px;line-height:1.4;min-height:1.4em"></div>
        </div>

        <div id="gwRecentINatProgress" style="visibility:hidden;margin-top:4px;">
          <div class="gw-muted" id="gwRecentINatProgressText" hidden style="font-size:12px;margin-bottom:6px;">
            Preparing download...
          </div>

          <div style="
            height:6px;
            border-radius:999px;
            overflow:hidden;
            background:rgba(255,255,255,0.08);
            border:1px solid rgba(215,183,116,0.16);
          " role="progressbar" aria-label="Observation sync" aria-valuemin="0" aria-valuemax="100">
            <div id="gwRecentINatProgressBar" style="
              width:0%;
              height:100%;
              background:linear-gradient(90deg, rgba(140,110,54,0.95), rgba(240,209,138,0.98));
              transition:width 160ms ease;
            "></div>
          </div>
        </div>

        <div id="gwRecentINatList" style="margin-top:12px;">
          <div class="gw-muted">No recent observations loaded yet.</div>
        </div>
      </div>

      <div class="gw-card">
        <div class="gw-card-title">Wildlists</div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="gw-mini-btn" id="gwCreateWildlistBtn">Create</button>
          <button class="gw-mini-btn" id="gwOpenWildlistsBtn">My Wildlists</button>
        </div>

        <div id="gwWildlistsSummary" style="margin-top:10px;"></div>
      </div>

      <div class="gw-card">
        <div class="gw-card-title">Field Progress</div>
        <div id="gwUserProgressBody">
          Loading progression...
        </div>
      </div>

      <div class="gw-card">
        <div class="gw-card-title">Collection</div>
        <div id="gwUserExtraStats">
          Loading collection stats...
        </div>
      </div>

    ${window.GridWildPlayerInteractions ? window.GridWildPlayerInteractions.renderMessagesSectionHtml() : ""}
    ${window.GridWildAchievements ? window.GridWildAchievements.renderButtonHtml() : ""}
    `;
  }
  //  ${window.GridWildOutfitter ? window.GridWildOutfitter.renderButtonHtml() : ""}

  function injectINatAccountStyles() {
    if (document.getElementById("gwINatAccountStyles")) return;

    const style = document.createElement("style");
    style.id = "gwINatAccountStyles";
    style.textContent = `
      .gw-obs-backdrop {
        position: fixed;
        inset: 0;
        z-index: 99997;
        background: rgba(8,12,10,0.72);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 14px;
        box-sizing: border-box;
      }

      .gw-obs-editor {
        width: min(520px, 96vw);
        max-height: 92vh;
        overflow: auto;
        border-radius: 24px;
        background: linear-gradient(180deg, rgba(47,40,33,0.99), rgba(20,17,15,0.99));
        color: #efe6d3;
        border: 2px solid rgba(215,183,116,0.58);
        box-shadow: 0 24px 80px rgba(0,0,0,0.55);
        padding: 14px;
        box-sizing: border-box;
      }

      .gw-obs-title {
        font-size: 20px;
        font-weight: 950;
        color: #f0d18a;
        margin-bottom: 4px;
      }

      .gw-obs-sub {
        font-size: 12px;
        color: rgba(239,230,211,0.66);
        margin-bottom: 12px;
      }

      .gw-obs-panel {
        border-radius: 18px;
        background: rgba(255,255,255,0.07);
        border: 1px solid rgba(215,183,116,0.18);
        padding: 12px;
        margin-bottom: 10px;
      }

      .gw-obs-label {
        display: block;
        font-size: 10px;
        font-weight: 950;
        letter-spacing: 0.09em;
        text-transform: uppercase;
        color: #d7b774;
        margin-bottom: 5px;
      }

      .gw-obs-panel input,
      .gw-obs-panel textarea {
        width: 100%;
        box-sizing: border-box;
        border-radius: 12px;
        border: 1px solid rgba(215,183,116,0.30);
        background: rgba(20,17,15,0.88);
        color: #efe6d3;
        padding: 9px;
      }

      .gw-obs-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }

      .gw-obs-btn {
        appearance: none;
        border: 0;
        border-radius: 999px;
        padding: 11px 12px;
        font-weight: 900;
        cursor: pointer;
        background: rgba(255,255,255,0.12);
        color: #efe6d3;
      }

      .gw-obs-btn.primary {
        background: #ffe082;
        color: #21301f;
      }

      .gw-observation-gallery-modal {
        width: min(980px, 96vw);
        position: relative;
        padding-bottom: 74px;
      }

      .gw-observation-gallery-head {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        align-items: flex-start;
        margin-bottom: 14px;
      }

      .gw-observation-gallery-title {
        color: #f0d18a;
        font-size: 22px;
        font-weight: 950;
        line-height: 1.1;
      }

      .gw-observation-gallery-subtitle {
        color: rgba(239,230,211,0.68);
        font-size: 12px;
        margin-top: 4px;
      }

      .gw-observation-gallery-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
        gap: 10px;
      }

      .gw-observation-gallery-tile {
        appearance: none;
        display: block;
        text-align: left;
        cursor: pointer;
        padding: 0;
        overflow: hidden;
        border-radius: 16px;
        border: 1px solid rgba(215,183,116,0.22);
        color: #efe6d3;
        background: linear-gradient(180deg, rgba(57,48,39,0.92), rgba(34,28,23,0.96));
        box-shadow: 0 8px 20px rgba(0,0,0,0.22);
      }

      .gw-observation-gallery-photo,
      .gw-observation-gallery-placeholder {
        width: 100%;
        aspect-ratio: 1 / 1;
        display: grid;
        place-items: center;
        background: linear-gradient(135deg, rgba(79,116,67,0.74), rgba(28,38,29,0.98));
        color: #f0d18a;
        font-size: 24px;
        font-weight: 950;
      }

      .gw-observation-gallery-photo {
        object-fit: cover;
      }

      .gw-observation-gallery-meta {
        padding: 9px;
      }

      .gw-observation-gallery-name {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 12px;
        font-weight: 900;
        color: #f4e8cf;
      }

      .gw-observation-gallery-date {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        margin-top: 3px;
        font-size: 10px;
        color: rgba(239,230,211,0.62);
      }

      .gw-observation-detail-photo {
        width: 100%;
        max-height: 320px;
        object-fit: cover;
        border-radius: 16px;
        border: 1px solid rgba(215,183,116,0.18);
        background: rgba(255,255,255,0.05);
      }

      .gw-observation-detail-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-top: 12px;
      }

      .gw-observation-detail-field {
        padding: 10px;
        border-radius: 14px;
        border: 1px solid rgba(215,183,116,0.14);
        background: rgba(255,255,255,0.05);
      }

      .gw-observation-detail-label {
        color: rgba(239,230,211,0.58);
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        margin-bottom: 3px;
      }

      .gw-observation-detail-value {
        color: #f4e8cf;
        font-size: 12px;
        line-height: 1.35;
        overflow-wrap: anywhere;
      }

      .gw-observation-gallery-nav {
        position: sticky;
        bottom: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        width: fit-content;
        max-width: 100%;
        margin: 18px auto -54px;
        padding: 4px;
        border-radius: 24px;
        background: #281f18;
        border: 1px solid rgba(215,183,116,0.42);
        box-shadow: 0 -8px 26px rgba(0,0,0,0.28), 0 8px 22px rgba(0,0,0,0.28);
      }
      .gw-observation-gallery-nav select {
        color: #f0d18a;
        background: #281f18;
        border: 0;
        min-height: 40px;
        min-width: 0;
        font-weight: 700;
      }
      .gw-observation-gallery-nav button:disabled { opacity: .35; }
      .gw-observation-gallery-floating-close {
        background: linear-gradient(180deg, #f0d18a, #b8893e);
        color: #201510;
      }

      @media (max-width: 560px) {
        .gw-observation-detail-grid {
          grid-template-columns: 1fr;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function openINatAccountModal() {
    injectINatAccountStyles();

    const connected = window.GridWildINatAuth?.isConnected?.();
    const username = window.GridWildINatAuth?.getUsername?.() || "";

    const modal = document.createElement("div");
    modal.className = "gw-obs-backdrop";
    modal.innerHTML = `
    <div class="gw-obs-editor" style="max-width:520px;">
      <div class="gw-obs-title">iNaturalist Account</div>
      <div class="gw-obs-sub">
        Connect iNaturalist so GridWild can upload draft observations.
      </div>

      <div class="gw-obs-panel">
        ${connected ? `Connected as <b>@${escapeHtmlLocal(username)}</b>.` : "Authorize GridWild on iNaturalist to submit your own observations. Your connection will be remembered with your GridWild account."}
      </div>

      <div class="gw-obs-actions">
        <button class="gw-obs-btn" id="gwINatCancelBtn">Cancel</button>
        ${connected ? '<button class="gw-obs-btn" id="gwINatDisconnectBtn">Disconnect</button>' : ""}
        <button class="gw-obs-btn primary" id="gwINatSaveBtn">${connected ? "Reconnect iNaturalist" : "Connect iNaturalist"}</button>
      </div>
    </div>
  `;

    document.body.appendChild(modal);

    modal.querySelector("#gwINatCancelBtn").onclick = () => modal.remove();

    modal.querySelector("#gwINatDisconnectBtn")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await window.GridWildINatAuth.disconnect();
        modal.remove();
        window.initGridWildMobilePanels?.();
      } catch (error) {
        alert(error.message);
        button.disabled = false;
      }
    });

    modal.querySelector("#gwINatSaveBtn").onclick = async () => {
      try {
        await window.GridWildINatAuth.connect();
      } catch (err) {
        alert(err.message);
      }

      modal.remove();
      window.initGridWildMobilePanels?.();
    };

    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.remove();
    });
  }

  function formatDraftObservedAt(d) {
    const raw = d?.observedAt || d?.createdAt || d?.updatedAt;
    if (!raw) return "No date set";

    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return "No date set";

    return date.toLocaleString([], {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  }

  function getRecentObsGenus(o) {
    if (o?.genus_name) return o.genus_name;

    const sci = String(o?.scientific_name || "").trim();
    const m = sci.match(/^([A-Z][a-zA-Z-]+)(?:\s|$)/);
    if (m) return m[1];

    return "";
  }

  const selectedINatDrafts = new Set();
  let inatBatchRunning = false;
  let inatBatchProgress = "";
  let inatBatchIds = [];

  function batchProgress(drafts, jobs) {
    if (!inatBatchIds.length) return inatBatchProgress;
    const byId = new Map(drafts.map((d) => [d.id, d]));
    const counts = {
      uploaded: 0,
      uploading: 0,
      queued: 0,
      paused: 0,
      "need attention": 0,
      "not queued": 0
    };
    for (const id of inatBatchIds) {
      const draft = byId.get(id);
      if (!draft && window.GridWildDraftStorage?.hasUploadReceipt?.(id)) {
        counts.uploaded++;
        continue;
      }
      if (!draft) return "";
      const status = jobs.get(id)?.status;
      if (draft.status === "uploaded" || status === "completed") counts.uploaded++;
      else if (status === "needs_attention") counts["need attention"]++;
      else if (["queued", "uploading", "paused"].includes(status)) counts[status]++;
      else if (!inatBatchRunning) counts["not queued"]++;
    }
    const { uploaded, ...remaining } = counts;
    return [
      `${uploaded} of ${inatBatchIds.length} uploaded to iNaturalist`,
      ...Object.entries(remaining)
        .filter(([, n]) => n)
        .map(([label, n]) => `${n} ${label}`)
    ].join(" · ");
  }

  function draftStorageControls() {
    const info = window.GridWildDraftStorage?.getState?.(),
      backup = window.GridWildDraftBackup?.getState?.();
    if (!info) return "";
    const message =
      info.error ||
      (info.loading
        ? "Opening saved drafts…"
        : info.mode === "legacy"
          ? "Limited browser storage. Keep this device’s data until account backup finishes."
          : window.GridWildDraftBackup?.native
            ? "Saved drafts back up privately over Wi-Fi, even in the background, when you’re signed in. This doesn’t submit them to iNaturalist."
            : "Draft photos are saved on this device. Saved drafts back up privately when you are signed in.");
    return `<div class="gw-muted" role="status" style="font-size:12px;margin-bottom:8px;">${escapeHtmlLocal(message)}${info.warning ? `<br>${escapeHtmlLocal(info.warning)}` : ""}${info.photoRecoveryNeeded ? `<br>${info.photoRecoveryNeeded} saved photo(s) need recovery. Open the draft to restore available account photos.` : ""}${backup?.error ? `<br>Backup paused: ${escapeHtmlLocal(backup.error)}` : ""}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
        ${info.error ? '<button class="gw-mini-btn" type="button" data-draft-storage-retry>Retry opening drafts</button>' : ""}
        <button class="gw-mini-btn" type="button" data-draft-backup-now ${backup?.running || info.loading ? "disabled" : ""}>${backup?.running ? "Backing up…" : "Back up / recover now"}</button>
        ${backup?.deletionConflicts ? '<button class="gw-mini-btn" type="button" data-draft-recover-changed>Recover changed account drafts</button>' : ""}
        ${!info.persistent && info.mode === "indexeddb" ? '<button class="gw-mini-btn" type="button" data-draft-protect>Protect on-device drafts</button>' : ""}
        ${info.owner.startsWith("player:") && info.guestDrafts ? `<button class="gw-mini-btn" type="button" data-draft-adopt>Recover ${info.guestDrafts} older / guest draft${info.guestDrafts === 1 ? "" : "s"}</button>` : ""}
      </div>`;
  }
  function bindDraftStorageControls(el) {
    const notify = (message) => window.showGridWildToast?.(message);
    el.querySelectorAll("[data-outbox-action]").forEach((button) =>
      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        const outbox = window.GridWildObservationOutbox,
          id = button.dataset.outboxId;
        try {
          if (button.dataset.outboxAction === "remove") {
            const dialog = window.GridWildQuests?.openQuestConfirmDialog;
            if (
              !dialog ||
              !(await dialog({
                title: "Remove this submission from the outbox?",
                message:
                  "Your draft stays on this device and becomes editable. Any observation or photos already submitted to iNaturalist stay there.",
                confirmLabel: "Remove from outbox",
                cancelLabel: "Keep queued"
              }))
            )
              return;
            await outbox.remove(id);
          } else if (button.dataset.outboxAction === "process") await outbox.process();
          else if (button.dataset.outboxAction === "pause") await outbox.pause(id);
          else await outbox.retry(id);
        } catch (error) {
          notify(error.message);
        }
        renderDraftObservationsList();
      })
    );
    el.querySelector("[data-draft-recover-changed]")?.addEventListener("click", async () => {
      try {
        await window.GridWildDraftBackup.recoverChangedDeletions();
        notify("Newer account drafts recovered. Their edits have been kept.");
      } catch (error) {
        notify(error.message);
      }
      renderDraftObservationsList();
    });
    el.querySelector("[data-draft-backup-now]")?.addEventListener("click", async () => {
      try {
        if (!window.GridWildAccount?.isSignedIn?.()) {
          notify("Sign in to GridWild to back up or recover account drafts.");
          return;
        }
        await window.GridWildDraftBackup.sync();
      } catch (error) {
        notify(error.message);
      }
      renderDraftObservationsList();
    });
    el.querySelector("[data-draft-storage-retry]")?.addEventListener("click", async () => {
      try {
        await window.GridWildDraftStorage.retry();
      } catch (error) {
        notify(error.message);
      }
    });
    el.querySelector("[data-draft-protect]")?.addEventListener("click", async () => {
      const granted = await window.GridWildDraftStorage.requestPersistence();
      notify(
        granted
          ? "This browser granted persistent draft storage. Account backups still protect against device loss."
          : "This browser did not grant persistent storage. Keep account backups up to date."
      );
      renderDraftObservationsList();
    });
    el.querySelector("[data-draft-adopt]")?.addEventListener("click", async () => {
      const dialog = window.GridWildQuests?.openQuestConfirmDialog;
      if (
        !dialog ||
        !(await dialog({
          title: "Recover device drafts into this account?",
          message:
            "These older or guest drafts will move into your current GridWild account and back up privately. Only continue if they are your observations.",
          confirmLabel: "Recover my drafts",
          cancelLabel: "Keep on this device"
        }))
      )
        return;
      try {
        const count = await window.GridWildDraftStorage.adoptGuestDrafts();
        notify(`${count} draft${count === 1 ? "" : "s"} recovered into this account.`);
        window.GridWildDraftBackup?.schedule(0);
      } catch (error) {
        notify(error.message);
      }
      renderDraftObservationsList();
    });
    el.querySelectorAll("[data-draft-keep-both]").forEach((button) =>
      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        const dialog = window.GridWildQuests?.openQuestConfirmDialog;
        if (
          !dialog ||
          !(await dialog({
            title: "Keep both draft versions?",
            message:
              "Your device’s version will be saved as a separate draft. The latest account version will also be kept.",
            confirmLabel: "Keep both",
            cancelLabel: "Cancel"
          }))
        )
          return;
        try {
          await window.GridWildDraftBackup.keepBoth(button.dataset.draftKeepBoth);
          notify("Both versions have been kept.");
        } catch (error) {
          notify(error.message);
        }
        renderDraftObservationsList();
      })
    );
    el.querySelectorAll("[data-draft-delete]").forEach((button) =>
      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        const dialog = window.GridWildQuests?.openQuestConfirmDialog;
        if (
          !dialog ||
          !(await dialog({
            title: "Delete this draft and its backup?",
            message:
              "This removes the draft from this device and queues deletion of its private account backup. Any observation already on iNaturalist stays there.",
            confirmLabel: "Delete draft",
            cancelLabel: "Keep draft",
            danger: true
          }))
        )
          return;
        try {
          await window.GridWildDraftObservations.deleteDraft(button.dataset.draftDelete);
          selectedINatDrafts.delete(button.dataset.draftDelete);
          notify(
            "Draft deleted on this device. Account backup deletion will finish when connected."
          );
        } catch (error) {
          notify(error.message);
        }
        renderDraftObservationsList();
      })
    );
    el.querySelectorAll("[data-draft-repair]").forEach(button => {
      button.onclick = () => window.GridWildObservationEditor?.open?.(button.dataset.draftRepair, {repair:true});
    });
    el.querySelectorAll("[data-draft-edit]").forEach((button) =>
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        window.GridWildObservationEditor?.open?.(button.dataset.draftEdit);
      })
    );
  }

  function openDrafts() {
    if (document.getElementById("gwDraftPopup")) return;
    const popup = document.createElement("div");
    popup.id = "gwDraftPopup";
    popup.innerHTML = `<section role="dialog" aria-modal="true" aria-label="Draft Observations">
      <header><strong>Draft Observations</strong><button type="button" class="gw-mini-btn">Close</button></header>
      <div id="gwDraftObservationsList"></div></section>`;
    document.body.appendChild(popup);
    const close = popup.querySelector("header button");
    close.onclick = () => {
      popup.remove();
      document.getElementById("gwOpenDrafts")?.focus();
    };
    popup.onclick = e => { if (e.target === popup) close.click(); };
    popup.onkeydown = e => {
      if (e.key === "Escape") { e.stopPropagation(); close.click(); }
    };
    renderDraftObservationsList();
    close.focus();
  }

  function renderDraftObservationsList() {
    const opener = document.getElementById("gwOpenDrafts");
    const el = document.getElementById("gwDraftObservationsList");
    if (!opener && !el) return;
    const all = (el ? null : window.GridWildDraftStorage?.displayRows?.()) ||
      window.GridWildDraftObservations?.loadDrafts?.() || [];
    const drafts = all.filter(d => d.status !== "uploaded");
    const jobs = window.GridWildObservationOutbox?.getJobs() || [];
    if (opener) {
      opener.onclick = openDrafts;
      opener.textContent = `Open drafts (${drafts.length}) · ${jobs.filter(job => job.status !== "completed").length} in outbox`;
    }
    if (!el) return;
    const byDraft = new Map(jobs.map((job) => [job.draftId, job]));
    const problems = new Map();
    const selectable = new Set();
    for (const d of drafts) {
      if (byDraft.has(d.id)) continue;
      try {
        window.GridWildDraftObservations?.validateSubmission?.(d);
        selectable.add(d.id);
      } catch (err) {
        problems.set(d.id, err.message);
      }
    }
    for (const id of selectedINatDrafts) if (!selectable.has(id)) selectedINatDrafts.delete(id);
    el.innerHTML = `
    ${draftStorageControls()}
    ${!drafts.length ? '<div class="gw-muted">No pending drafts.</div>' : ""}
    ${window.GridWildObservationOutbox?.getState().error ? `<div class="gw-muted" role="status" style="font-size:12px;margin-bottom:8px;">Outbox paused: ${escapeHtmlLocal(window.GridWildObservationOutbox.getState().error)} <button type="button" class="gw-mini-btn" data-outbox-action="process">Retry pending uploads</button></div>` : ""}
    ${window.GridWildObservationOutbox ? `<div class="gw-muted" role="status" style="font-size:12px;margin-bottom:8px;">Observation outbox: ${jobs.filter((job) => job.status === "queued").length} waiting · ${jobs.filter((job) => job.status === "uploading").length} uploading · ${jobs.filter((job) => ["needs_attention", "paused"].includes(job.status)).length} need attention. ${window.GridWildUploadOptions?.description() || "Submissions resume while GridWild is open and connected."}</div>` : ""}
    <div style="margin-bottom:10px;">
      ${selectable.size && !inatBatchRunning ? '<div style="display:flex;gap:8px;margin:8px 0"><button class="gw-mini-btn" data-select-drafts="all">Select all</button><button class="gw-mini-btn" data-select-drafts="none">None</button></div>' : ""}
      ${selectable.size || inatBatchRunning ? `<button class="gw-mini-btn" id="gwUploadSelectedINat" ${inatBatchRunning || !selectedINatDrafts.size ? "disabled" : ""}>${inatBatchRunning ? (inatBatchIds.length ? "Preparing submissions…" : "Uploading…") : "Submit selected to iNaturalist"}</button>` : ""}
      <div class="gw-muted" role="status" id="gwINatBatchProgress">${escapeHtmlLocal(batchProgress(all, byDraft))}</div>
    </div>
    <div class="gw-list">
      ${drafts
        .map((d) => {
          const primary = d.photos.find((p) => p.id === d.primaryPhotoId) || d.photos[0];
          const backup = window.GridWildDraftBackup?.status?.(d);
          const upload = window.GridWildObservationOutbox?.status(d.id);
          const recovery = window.GridWildEditorRecovery?.has(d.id);
          const repair = problems.has(d.id) && window.GridWildLocationRepair?.neighbors(d,all);

          return `
          <div class="gw-rowline gw-draft-obs-row" data-draft-id="${escapeHtmlLocal(d.id)}" style="cursor:pointer;display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;">
            <span>${selectable.has(d.id) ? `<input type="checkbox" class="gw-select-inat-draft" aria-label="Select observation from ${escapeHtmlLocal(formatDraftObservedAt(d))} for upload" value="${escapeHtmlLocal(d.id)}" ${selectedINatDrafts.has(d.id) ? "checked" : ""} ${inatBatchRunning ? "disabled" : ""}>` : ""}</span>
            <span style="display:flex;align-items:center;gap:10px;min-width:0;">
              <span style="
                width:42px;height:42px;border-radius:10px;overflow:hidden;
                background:rgba(0,0,0,0.08);display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;
              ">
                ${
                  primary?.dataUrl
                    ? `<img src="${primary.dataUrl}" style="width:100%;height:100%;object-fit:cover;">`
                    : "📷"
                }
              </span>

              <span style="min-width:0; flex:1 1 0;">
                <span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  ${d.status === "uploaded" ? "Uploaded observation" : upload?.pending ? "Observation in outbox" : d.recoveredFromDraftId ? "Recovered device version" : d.handoff?.inatObservationId ? "Upload incomplete — retry to resume" : "Draft observation"}
                </span>
                  <span class="gw-muted" style="font-size:11px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                    ${formatDraftObservedAt(d)} · ${d.photos.length} photo${d.photos.length === 1 ? "" : "s"}
                  </span>
              </span>
            </span>

            <span style="grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;min-width:0;font-size:11px;">
              ${repair ? `<span style="flex-basis:100%;color:#ffda91">Missing GPS · Nearby photos available</span>
                <button type="button" class="gw-mini-btn" data-draft-repair="${escapeHtmlLocal(d.id)}">Repair location</button>`
                : problems.has(d.id) ? `<span style="flex-basis:100%;color:#ffda91">${escapeHtmlLocal(problems.get(d.id))}</span>` : ""}
              ${d.location?.source === "estimated" ? `<span class="gw-muted">Estimated location ±${Math.round(d.location.accuracyMeters)} m</span>` : ""}
              ${backup ? `<span class="gw-muted" style="flex:1 1 96px;min-width:0;overflow-wrap:anywhere;">${escapeHtmlLocal(backup.label)}</span>` : ""}
              ${backup?.conflict ? `<button class="gw-mini-btn" type="button" data-draft-keep-both="${escapeHtmlLocal(d.id)}" ${upload?.pending ? "disabled" : ""}>Keep both versions</button>` : ""}
              ${recovery ? '<span class="gw-muted" style="flex:1 1 120px;">Unsaved editor work on this device</span>' : ""}
              <button class="gw-mini-btn" type="button" data-draft-edit="${escapeHtmlLocal(d.id)}" ${upload?.pending ? "disabled" : ""}>${recovery ? "Recover edits" : "Edit"}</button>
              <button class="gw-mini-btn" type="button" data-draft-delete="${escapeHtmlLocal(d.id)}" aria-label="Delete draft observation" ${inatBatchRunning || upload?.pending || window.GridWildDraftObservations?.isUploading?.(d.id) ? "disabled" : ""}>Delete</button>
            </span>
            ${
              upload
                ? `<div style="grid-column:1/-1;font-size:12px;overflow-wrap:anywhere;" role="status">
              <strong>${escapeHtmlLocal(upload.label)}</strong> · @${escapeHtmlLocal(upload.inatLogin)}
              ${upload.error ? `<div class="gw-muted">${escapeHtmlLocal(upload.error)}</div>` : ""}
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                ${["paused", "needs_attention"].includes(upload.status) ? `<button type="button" class="gw-mini-btn" data-outbox-action="retry" data-outbox-id="${escapeHtmlLocal(d.id)}" ${upload.busy ? "disabled" : ""}>Retry upload</button>` : ""}
                ${upload.status === "uploading" || (upload.native && upload.status === "queued") ? `<button type="button" class="gw-mini-btn" data-outbox-action="pause" data-outbox-id="${escapeHtmlLocal(d.id)}">Pause upload</button>` : ""}
                ${upload.pending ? `<button type="button" class="gw-mini-btn" data-outbox-action="remove" data-outbox-id="${escapeHtmlLocal(d.id)}" ${upload.busy ? "disabled" : ""}>Remove from outbox</button>` : ""}
                ${d.handoff?.inatObservationId ? `<a href="https://www.inaturalist.org/observations/${encodeURIComponent(d.handoff.inatObservationId)}" target="_blank" rel="noopener noreferrer">View on iNaturalist</a>` : ""}
              </div></div>`
                : ""
            }
          </div>
        `;
        })
        .join("")}
    </div>
  `;

    el.querySelectorAll(".gw-draft-obs-row").forEach((row) => {
      row.addEventListener("click", (event) => {
        if (event.target.closest("input,button")) return;
        window.GridWildObservationEditor?.open?.(row.dataset.draftId);
      });
    });
    bindDraftStorageControls(el);

    el.querySelectorAll("[data-select-drafts]").forEach(button => {
      button.onclick = () => {
        const checked = button.dataset.selectDrafts === "all";
        selectedINatDrafts.clear();
        if (checked) selectable.forEach(id => selectedINatDrafts.add(id));
        el.querySelectorAll(".gw-select-inat-draft").forEach(input => { input.checked = checked; });
        el.querySelector("#gwUploadSelectedINat").disabled = !selectedINatDrafts.size;
      };
    });
    el.querySelectorAll(".gw-select-inat-draft").forEach((input) => {
      input.onchange = () => {
        if (input.checked) selectedINatDrafts.add(input.value);
        else selectedINatDrafts.delete(input.value);
        el.querySelector("#gwUploadSelectedINat").disabled =
          inatBatchRunning || !selectedINatDrafts.size;
      };
    });
    const submit = el.querySelector("#gwUploadSelectedINat");
    if (!submit) return;
    submit.onclick = async () => {
      if (inatBatchRunning) return;
      const ids = [...selectedINatDrafts].filter((id) =>
        drafts.some(
          (draft) =>
            draft.id === id &&
            draft.status !== "uploaded" &&
            !window.GridWildObservationOutbox?.isPending(id)
        )
      );
      try {
        const outbox = window.GridWildObservationOutbox;
        if (outbox) {
          const identity = await outbox.submissionIdentity();
          const dialog = window.GridWildQuests?.openQuestConfirmDialog;
          if (
            !ids.length ||
            !dialog ||
            !(await dialog({
              title: "Queue observations for iNaturalist?",
              message: `Queue ${ids.length} reviewed observation(s) and their photos for @${identity.login}? ${window.GridWildUploadOptions?.description() || "They will upload when GridWild is open and connected."}`,
              confirmLabel: "Queue submissions",
              cancelLabel: "Keep drafts"
            }))
          )
            return;
          inatBatchRunning = true;
          inatBatchIds = ids;
          const field = window.GridWildFieldSync?.submission();
          renderDraftObservationsList();
          const errors = [];
          for (const id of ids) {
            try {
              await outbox.enqueue(id, identity, field);
              selectedINatDrafts.delete(id);
            } catch (error) {
              errors.push(error.message);
            }
          }
          if (errors.length) window.showGridWildToast?.(errors.join(" "));
          return;
        }
        const connection = await window.GridWildINatAuth.refresh();
        if (!connection) {
          await window.GridWildINatAuth.connect();
          return;
        }
        if (
          !ids.length ||
          !confirm(
            `Submit ${ids.length} reviewed observation(s), with their photos, to iNaturalist as @${connection.user.login}?`
          )
        )
          return;
        inatBatchRunning = true;
        inatBatchIds = [];
        inatBatchProgress = `Uploading 0 of ${ids.length} observations…`;
        renderDraftObservationsList();
        const results = await window.GridWildDraftObservations.uploadDraftsToINaturalist(
          ids,
          ({ completed, total }) => {
            inatBatchProgress = `Processed ${completed} of ${total} observations…`;
            renderDraftObservationsList();
          }
        );
        const uploaded = results.filter((result) => result.ok);
        uploaded.forEach((result) => selectedINatDrafts.delete(result.draftId));
        const failed = results.filter((result) => !result.ok);
        inatBatchProgress = `${uploaded.length} uploaded; ${ids.length - uploaded.length} remaining.`;
        if (failed.length) alert(failed.map((result) => result.error).join("\n"));
      } catch (error) {
        window.showGridWildToast?.(error.message);
      } finally {
        inatBatchRunning = false;
        renderDraftObservationsList();
      }
    };
  }

  if (!window.__gwDraftObsListenerBound) {
    window.__gwDraftObsListenerBound = true;
    window.addEventListener("gwAccountChanged", () => {
      document.getElementById("gwDraftPopup")?.remove();
      recentLimit = RECENT_OBS_LIST_LIMIT;
      selectedINatDrafts.clear();
      inatBatchIds = [];
      inatBatchProgress = "";
      renderRecentINatList();
    });

    window.addEventListener("gwDraftObservationsChanged", () => {
      renderRecentINatList();
      renderDraftObservationsList();
    });
    window.addEventListener("gwDraftBackupChanged", renderDraftObservationsList);
    window.addEventListener("gwEditorRecoveryChanged", renderDraftObservationsList);
    window.addEventListener("gwObservationOutboxChanged", renderDraftObservationsList);
    window.addEventListener("gwINatAuthChanged", () => {
      renderAccounts();
      loadINatUserProfileIntoPanel();
      renderRecentINatList();
    });
    window.addEventListener("gwRecentINatUpdated", renderRecentINatList);
    window.addEventListener("gwRecentINatUpdated", renderAtlasStatus);
    window.addEventListener("gwAtlasSyncChanged", renderAtlasStatus);
    window.addEventListener("gwRecentUploadsUpdated", renderRecentINatList);
  }

  if (!window.__gwQuestEvidenceListenerBound) {
    window.__gwQuestEvidenceListenerBound = true;

    window.addEventListener("gwQuestEvidenceChanged", () => {
      renderRecentINatList();
    });

    window.addEventListener("gwQuestStarted", () => {
      renderRecentINatList();
    });
  }

  let recentLimit = RECENT_OBS_LIST_LIMIT;
  function recentPage(start, limit) {
    const finds = window.GridWildTripFinds;
    if (finds?.recentPage) return finds.recentPage(start, limit);
    const rows = finds?.recent() || window.GridWildRecentINat?.getRecentObservations?.() || [];
    return { items: rows.slice(start, start + limit), total: rows.length };
  }

  function renderRecentINatList() {
    const el = document.getElementById("gwRecentINatList");
    if (!el) return;

    const { items: obs, total } = recentPage(0, recentLimit);
    window.GridWildTripFinds?.ensureUploads?.(obs);
    const atlas = window.GridWildRecentINat?.getCache?.();
    const hasOlder = atlas?.atlas_count > atlas?.observations?.length;

    if (!obs.length) {
      el.innerHTML = `<div class="gw-muted">No recent observations loaded yet.</div>`;
      return;
    }

    el.innerHTML = `
    <div class="gw-list">
      ${obs
        .map((o) => {
          const genus = getRecentObsGenus(o);
          const displayName = o.taxon || o.common_name || o.scientific_name || "Unknown taxon";
          const sci = o.scientific_name || "";

          const questBadge = window.GridWildQuestEvidence
            ? window.GridWildQuestEvidence.renderRecentObservationBadge(o)
            : "";

          return `
          <div
            class="gw-rowline gw-genus-open-row"
            data-genus="${escapeHtmlLocal(genus)}"
            style="cursor:${genus ? "pointer" : "default"};"
          >
            <a href="https://www.inaturalist.org/observations/${encodeURIComponent(o.id)}"
               target="_blank" rel="noopener noreferrer" class="gw-recent-inat-link"
               aria-label="View ${escapeHtmlLocal(displayName)} on iNaturalist" title="View on iNaturalist">
              ${renderObservationPhotoSlot(o, "recent")}
            </a>

            <span style="min-width:0;flex:1 1 0;">
              <span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                ${escapeHtmlLocal(displayName)}
              </span>

              <span class="gw-muted" style="font-size:11px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                ${escapeHtmlLocal(sci || (o.awaitingINat ? "Uploaded" : "iNaturalist"))} · ${escapeHtmlLocal(o.observed_on || "unknown date")} ${o.accuracy != null ? "· ±" + Math.round(o.accuracy) + "m" : ""}
              </span>
            </span>

                <span
                  style="display:flex;align-items:center;gap:6px;flex-wrap:nowrap;justify-content:flex-end;flex:0 0 auto;min-width:max-content;"
                >

                ${questBadge}

                <button
                  class="gw-mini-btn gw-add-wildlist-from-recent-btn"
                  data-obs-id="${escapeHtmlLocal(o.id)}"
                  title="Add to Wildlist"
                  style="padding:5px 7px;font-size:10px;"
                >
                  + Wildlist
                </button>

                <span
                  class="gw-codex-link"
                title="${genus ? "Open genus codex" : "No genus available"}"
              >
                ${genus ? `<span>${escapeHtmlLocal(genus)}</span><span class="gw-codex-chevron">›</span>` : "—"}
              </span>
            </span>
          </div>
        `;
        })
        .join("")}
    </div>

    ${
      total > recentLimit
        ? `
      <div class="gw-muted" style="font-size:11px;margin-top:8px;">
        Showing ${recentLimit} of ${formatNum(total)} recent observations. <button class="gw-mini-btn" data-more-recent>Show more</button>
      </div>
    `
        : ""
    }

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;">
      <button class="gw-mini-btn" id="gwAllPriorObservationsBtn" type="button">
        ${hasOlder ? "Recent gallery" : "All Prior Observations"}
      </button>
      <button class="gw-mini-btn" id="gwObservationActivityBtn" type="button">
        Activity
      </button>
    </div>
  `;

    el.querySelector("[data-more-recent]")?.addEventListener("click", () => {
      recentLimit += 30;
      renderRecentINatList();
    });
    el.querySelectorAll(".gw-genus-open-row").forEach((row) => {
      row.addEventListener("click", (event) => {
        if (event.target.closest("a,button")) return;
        const genus = row.dataset.genus || "";
        if (!genus) return;
        window.GridWildGenusCodex?.open?.(genus);
      });
    });

    el.querySelectorAll(".gw-add-wildlist-from-recent-btn").forEach((btn) => {
      btn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();

        window.GridWildPlaylists?.addObservationToWildlist?.(btn.dataset.obsId);
      });
    });

    el.querySelector("#gwAllPriorObservationsBtn")?.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      openObservationGallery();
    });

    el.querySelector("#gwObservationActivityBtn")?.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      window.GridWildObservationActivity?.open?.();
    });

    requestObservationThumbnails(
      obs.filter(o => !getObservationPhotoUrl(o)).map((o) => o.id),
      el
    );
  }

  function getObservationDisplayName(obs) {
    return obs?.taxon || obs?.common_name || obs?.scientific_name || "Unknown taxon";
  }

  function getObservationPhotoUrl(obs) {
    return obs?.photo_square_url || obs?.photo_url || obs?.photo_medium_url || obs?.preview || "";
  }

  function getObservationInitial(obs) {
    return getObservationDisplayName(obs).trim().slice(0, 1).toUpperCase() || "?";
  }

  function renderObservationPhotoSlot(obs, variant = "gallery") {
    const id = escapeHtmlLocal(obs?.id || "");
    const photo = getObservationPhotoUrl(obs);
    const initial = escapeHtmlLocal(getObservationInitial(obs));

    if (variant === "recent") {
      return `
      <span
        class="gw-recent-obs-thumb"
        data-obs-photo-slot="recent"
        data-obs-id="${id}"
        aria-hidden="true"
        style="width:34px;height:34px;flex:0 0 34px;border-radius:10px;overflow:hidden;background:rgba(0,0,0,0.22);display:grid;place-items:center;color:#f0d18a;font-size:13px;font-weight:950;"
      >
        ${
          photo
            ? `<img src="${escapeHtmlLocal(photo)}" loading="lazy" decoding="async" alt="" style="width:100%;height:100%;object-fit:cover;">`
            : `<span>${initial}</span>`
        }
      </span>
    `;
    }

    return photo
      ? `<img class="gw-observation-gallery-photo" data-obs-photo-slot="gallery" data-obs-id="${id}" src="${escapeHtmlLocal(photo)}" loading="lazy" decoding="async" alt="">`
      : `<span class="gw-observation-gallery-placeholder" data-obs-photo-slot="gallery" data-obs-id="${id}" aria-hidden="true">${initial}</span>`;
  }

  function updateObservationPhotoSlots(root, ids) {
    if (!root.isConnected) return;
    const recent = window.GridWildRecentINat;
    const rows = recent?.getRecentByIds?.(ids) || recent?.getRecentObservations?.() || [];
    const latest = new Map(rows.map(o => [String(o.id), o]));

    root.querySelectorAll("[data-obs-photo-slot]").forEach((slot) => {
      const obs = latest.get(String(slot.dataset.obsId || ""));
      const photo = getObservationPhotoUrl(obs);
      if (!photo) return;

      if (slot.dataset.obsPhotoSlot === "recent") {
        if (slot.querySelector("img")) return;
        slot.innerHTML = `<img src="${escapeHtmlLocal(photo)}" loading="lazy" decoding="async" alt="" style="width:100%;height:100%;object-fit:cover;">`;
        return;
      }

      if (slot.tagName === "IMG") return;

      const img = document.createElement("img");
      img.className = "gw-observation-gallery-photo";
      img.dataset.obsPhotoSlot = slot.dataset.obsPhotoSlot || "gallery";
      img.dataset.obsId = slot.dataset.obsId || "";
      img.src = photo;
      img.loading = "lazy";
      img.decoding = "async";
      img.alt = "";
      slot.replaceWith(img);
    });
  }

  function requestObservationThumbnails(ids, root = document) {
    const ensure = window.GridWildRecentINat?.ensureObservationPhotos;
    if (typeof ensure !== "function" || navigator.onLine === false) return Promise.resolve();

    const cleaned = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))];
    if (!cleaned.length) return Promise.resolve();

    return ensure(cleaned)
      .then(() => updateObservationPhotoSlots(root, cleaned))
      .catch((err) => console.warn("Could not fetch observation thumbnails:", err));
  }

  function observeObservationThumbnails(root = document) {
    if (navigator.onLine === false) return;
    // Only placeholders lack photos. No history lookup is needed per tile.
    const slots = Array.from(root.querySelectorAll(".gw-observation-gallery-placeholder"));

    if (!slots.length) return;

    if (!("IntersectionObserver" in window)) {
      requestObservationThumbnails(
        slots.slice(0, 24).map((slot) => slot.dataset.obsId),
        root
      );
      return;
    }

    const queued = new Set();
    let timer = null;
    const flush = () => {
      timer = null;
      const ids = [...queued];
      queued.clear();
      requestObservationThumbnails(ids, root);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = entry.target.dataset.obsId;
          if (id) queued.add(id);
          observer.unobserve(entry.target);
        });

        if (queued.size && !timer) {
          timer = setTimeout(flush, 80);
        }
      },
      {
        root: root.querySelector(".gw-obs-editor") || null,
        rootMargin: "220px"
      }
    );

    slots.forEach((slot) => observer.observe(slot));
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      queued.clear();
    };
  }

  function openObservationGallery() {
    injectINatAccountStyles();

    const pageSize = 48;
    const first = recentPage(0, pageSize);

    if (!first.total) {
      alert("No cached recent observations are available yet.");
      return;
    }

    const modal = document.createElement("div");
    modal.className = "gw-obs-backdrop";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "gwObservationGalleryTitle");

    modal.innerHTML = `
    <div class="gw-obs-editor gw-observation-gallery-modal">
      <div class="gw-observation-gallery-head">
        <div>
          <div class="gw-observation-gallery-title" id="gwObservationGalleryTitle">
            Observation Gallery
          </div>
          <div class="gw-observation-gallery-subtitle">
            ${formatNum(first.total)} recent observations on this device
          </div>
        </div>
        <button class="gw-obs-btn" id="gwObservationGalleryCloseBtn" type="button">Close</button>
      </div>

      <div class="gw-observation-gallery-grid"></div>
      <div class="gw-observation-gallery-nav">
        <button class="gw-obs-btn" type="button" data-prev aria-label="Previous page">‹</button>
        <select aria-label="Observation range"></select>
        <button class="gw-obs-btn" type="button" data-next aria-label="Next page">›</button>
        <button class="gw-obs-btn gw-observation-gallery-floating-close" id="gwObservationGalleryFloatingCloseBtn" type="button">Close</button>
      </div>
    </div>
  `;

    document.body.appendChild(modal);

    const grid = modal.querySelector(".gw-observation-gallery-grid");
    const ranges = modal.querySelector("select");
    const prev = modal.querySelector("[data-prev]");
    const next = modal.querySelector("[data-next]");
    const pages = Math.ceil(first.total / pageSize);
    for (let i = 0; i < pages; i++) {
      const from = i * pageSize;
      ranges.add(new window.Option(`${formatNum(from + 1)}–${formatNum(Math.min(from + pageSize, first.total))}`, i));
    }
    for (const el of [prev, next, ranges]) el.hidden = pages === 1;
    let disconnect, visible;
    const listeners = new AbortController();
    const identity = () => {
      const cache = window.GridWildRecentINat?.getCache?.();
      return JSON.stringify([cache?.player_id, cache?.inat_id, cache?.username]);
    };
    const owner = identity();
    const close = () => {
      listeners.abort();
      disconnect?.();
      modal.remove();
    };
    for (const name of ["gwINatDisconnected", "gwAccountChanged"])
      window.addEventListener(name, close, { signal: listeners.signal });
    for (const name of ["gwRecentINatUpdated", "gwINatAuthChanged"])
      window.addEventListener(name, () => {
        if (identity() !== owner) close();
      }, { signal: listeners.signal });

    function show(page, result = recentPage(page * pageSize, pageSize)) {
      disconnect?.();
      ranges.selectedIndex = page;
      prev.disabled = !page;
      next.disabled = page === pages - 1;
      visible = result.items;
      grid.innerHTML = visible.map(o => `
        <button class="gw-observation-gallery-tile" type="button" data-obs-id="${escapeHtmlLocal(o.id)}">
          ${renderObservationPhotoSlot(o, "gallery")}
          <span class="gw-observation-gallery-meta">
            <span class="gw-observation-gallery-name">${escapeHtmlLocal(getObservationDisplayName(o))}</span>
            <span class="gw-observation-gallery-date">${escapeHtmlLocal(o.observed_on || "unknown date")}</span>
          </span>
        </button>`).join("");
      modal.querySelector(".gw-obs-editor").scrollTop = 0;
      disconnect = observeObservationThumbnails(modal);
    }
    prev.onclick = () => show(ranges.selectedIndex - 1);
    next.onclick = () => show(ranges.selectedIndex + 1);
    ranges.onchange = () => show(ranges.selectedIndex);
    modal.querySelector("#gwObservationGalleryCloseBtn").onclick = close;
    modal.querySelector("#gwObservationGalleryFloatingCloseBtn").onclick = close;
    modal.addEventListener("click", (evt) => {
      if (evt.target === modal) close();
    });

    modal.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") close();
    });

    grid.onclick = (evt) => {
      const id = evt.target.closest(".gw-observation-gallery-tile")?.dataset.obsId;
      if (!id) return;
      const selected = window.GridWildRecentINat?.getRecentByIds?.([id])[0] ||
        visible.find(o => String(o.id) === id);
      if (selected) openObservationDetails(selected, listeners.signal);
    };
    show(0, first);
  }

  function openObservationDetails(obs, gallery) {
    injectINatAccountStyles();

    const photo = getObservationPhotoUrl(obs);
    const modal = document.createElement("div");
    modal.className = "gw-obs-backdrop";
    modal.style.zIndex = "99999";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "gwObservationDetailsTitle");

    modal.innerHTML = `
    <div class="gw-obs-editor" style="max-width:640px;">
      <div class="gw-observation-gallery-head">
        <div>
          <div class="gw-observation-gallery-title" id="gwObservationDetailsTitle">
            Observation Details
          </div>
          <div class="gw-observation-gallery-subtitle">
            ${escapeHtmlLocal(getObservationDisplayName(obs))}
          </div>
        </div>
        <button class="gw-obs-btn" id="gwObservationDetailsCloseBtn" type="button">Close</button>
      </div>

      ${
        photo
          ? `<img class="gw-observation-detail-photo" src="${escapeHtmlLocal(photo)}" alt="">`
          : `<div class="gw-observation-gallery-placeholder" style="border-radius:16px;min-height:180px;" aria-hidden="true">${escapeHtmlLocal(getObservationInitial(obs))}</div>`
      }

      <div class="gw-observation-detail-grid">
        ${renderObservationDetailField("Common name", obs.common_name || obs.taxon || "Unknown")}
        ${renderObservationDetailField("Scientific name", obs.scientific_name || "Unknown")}
        ${renderObservationDetailField("Observed", obs.observed_on || "Unknown date")}
        ${renderObservationDetailField("Accuracy", Number.isFinite(Number(obs.accuracy)) ? `${Math.round(Number(obs.accuracy))} m` : "Unknown")}
        ${renderObservationDetailField("Place", obs.place_guess || "Unknown")}
        ${renderObservationDetailField("Quality", obs.quality_grade || "Unknown")}
      </div>

      <div class="gw-obs-actions" style="margin-top:14px;">
        ${obs.uri ? `<a class="gw-obs-btn" href="${escapeHtmlLocal(obs.uri)}" target="_blank" rel="noopener" style="text-decoration:none;text-align:center;">Open iNaturalist</a>` : ""}
        <button class="gw-obs-btn primary" id="gwObservationDetailsDoneBtn" type="button">Done</button>
      </div>
    </div>
  `;

    document.body.appendChild(modal);

    const close = () => {
      gallery.removeEventListener("abort", close);
      modal.remove();
    };
    gallery.addEventListener("abort", close, { once: true });

    modal.querySelector("#gwObservationDetailsCloseBtn").onclick = close;
    modal.querySelector("#gwObservationDetailsDoneBtn").onclick = close;
    modal.addEventListener("click", (evt) => {
      if (evt.target === modal) close();
    });

    modal.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") close();
    });
  }

  function renderObservationDetailField(label, value) {
    return `
    <div class="gw-observation-detail-field">
      <div class="gw-observation-detail-label">${escapeHtmlLocal(label)}</div>
      <div class="gw-observation-detail-value">${escapeHtmlLocal(value)}</div>
    </div>
  `;
  }

  let atlasProgress = null;
  function renderAtlasStatus() {
    const label = document.getElementById("gwAtlasStatus");
    if (!label) return;
    const cache = window.GridWildRecentINat?.getCache?.() || {};
    const {busy, gettingHistory, error} = window.GridWildINatSync?.state() || {};
    const btn = document.getElementById("gwRefreshRecentINatBtn");
    const more = document.getElementById("gwGetMoreRecentINatBtn");
    const offline = navigator.onLine === false;
    if (btn) {
      btn.textContent = busy ? "Syncing…" : "Sync now";
      btn.disabled = offline || !!busy || gettingHistory;
    }
    if (more) {
      more.textContent = gettingHistory ? "Getting history…" : "Get more observations";
      more.disabled = offline || !!busy || gettingHistory;
    }
    const count = cache.atlas_count ?? cache.observations?.length ?? 0;
    const time = cache.refreshed_at && new Date(cache.refreshed_at).toLocaleString(undefined, {
      month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
    });
    const status = offline ? "Offline" : error || (cache.deletionLimit ? "Some deletions may be missing" :
      cache.continuation ? "More updates pending" :
      time ? "Synced " + time : "Syncs hourly while open");
    const hint = count > cache.observations?.length ? " · Map all saved sightings in Layer Controls → Me" : "";
    label.textContent = atlasProgress?.message ||
      `Personal Atlas · ${formatNum(count)} saved · ${status}${hint}`;
  }

  function bindRecentINatButton() {
    const btn = document.getElementById("gwRefreshRecentINatBtn");
    const moreBtn = document.getElementById("gwGetMoreRecentINatBtn");
    if (!btn && !moreBtn) return;

    renderAtlasStatus();

    if (btn)
      btn.onclick = async () => {
        try {
          const cache = await window.GridWildINatSync.sync();
          showObservationCacheToast(cache?.continuation ? "History saved. Tap Sync now to continue." :
            cache?.deletionLimit ? "Sync finished. Some older deletions may be missing." : "Recent changes synced");
          renderFogProgress();
          renderRecentINatList();
        } catch (err) {
          console.warn("Recent iNat refresh failed:", err);
          showObservationCacheToast(err.message || "Sync paused. Try again.");
        } finally {
          renderAtlasStatus();
        }
      };

    if (moreBtn)
      moreBtn.onclick = async () => {
        if (!window.GridWildRecentINat?.getMoreObservations) {
          showObservationCacheToast("Observation history is still loading.");
          return;
        }

        try {
          const result = await window.GridWildINatSync.history();
          if (!result) return;

          renderFogProgress();
          renderRecentINatList();
          showObservationCacheToast(
            result.complete && !result.added ? "No older observations found" :
              `${formatNum(result.added)} observations added to your atlas`
          );
        } catch (err) {
          console.warn("More iNat observations failed:", err);
          showObservationCacheToast(err.message || "Could not load older observations.");
        } finally {
          renderAtlasStatus();
        }
      };
  }

  function showObservationCacheToast(message) {
    if (typeof window.showGridWildToast === "function") {
      window.showGridWildToast(message);
      return;
    }

    document.querySelectorAll(".gw-observation-cache-toast").forEach((el) => el.remove());

    const toast = document.createElement("div");
    toast.className = "gw-observation-cache-toast";
    toast.textContent = message;
    Object.assign(toast.style, {
      position: "fixed",
      left: "50%",
      bottom: "calc(max(16px, env(safe-area-inset-bottom)) + 94px)",
      transform: "translateX(-50%)",
      zIndex: "100000",
      padding: "10px 14px",
      borderRadius: "999px",
      border: "1px solid rgba(240,209,138,0.45)",
      background: "rgba(20,17,15,0.94)",
      color: "#f0d18a",
      fontSize: "12px",
      fontWeight: "900",
      boxShadow: "0 12px 30px rgba(0,0,0,0.35)"
    });

    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3400);
  }

  function updateRecentINatProgressUI(detail) {
    if (detail.context === "atlas") {
      atlasProgress = detail.status === "done" ? null : detail;
      renderAtlasStatus();
    } else if (atlasProgress) return;
    const wrap = document.getElementById("gwRecentINatProgress");
    const bar = document.getElementById("gwRecentINatProgressBar");
    const text = document.getElementById("gwRecentINatProgressText");

    if (!wrap || !bar || !text) return;

    wrap.style.visibility = detail.status === "done" ? "hidden" : "visible";
    text.hidden = detail.context === "atlas" || detail.status === "done";

    const pct = Number.isFinite(Number(detail.pct))
      ? Math.max(0, Math.min(100, Number(detail.pct)))
      : Math.min(95, (Number(detail.page || 0) / 10) * 100);

    bar.style.width = `${pct}%`;
    bar.parentElement.setAttribute("aria-valuenow", Math.round(pct));
    if (detail.context === "atlas") return;

    const duplicateText = detail.duplicates ? ` · cached ${detail.duplicates}` : "";

    text.textContent = `Page ${detail.page || 0} · accepted ${detail.accepted || 0} · rejected ${detail.rejected || 0}`;
    if (duplicateText) text.textContent += duplicateText;
  }

  function escapeHtmlLocal(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function clearExploredSquaresCache() {
    if (!window.GridWildFog?.clearAllFogProgress) {
      alert("Exploration cache is not available yet.");
      return;
    }

    const stats = window.GridWildFog.getStats?.();
    const n = Number(stats?.storedCells || 0);

    const ok = confirm(
      `Clear explored-square cache? This will forget ${n.toLocaleString()} explored cells on this device.`
    );
    if (!ok) return;

    window.GridWildFog.clearMovementExploration();

    // Reset God’s Eye movement debounce so it can immediately repaint from the current center.
    if (window.__gwState) {
      window.__gwState.lastGodsEyeCenterKey = null;
    }

    if (typeof window.updateGrid === "function") {
      window.updateGrid();
    }

    if (window.GridWildFogCanvas) {
      window.GridWildFogCanvas.scheduleRender();
    }

    if (typeof renderFogProgress === "function") {
      renderFogProgress();
    }

    if (typeof window.refreshGridWildMobileInfo === "function") {
      window.refreshGridWildMobileInfo();
    }
  }

  function renderFogProgress() {
    const el = document.getElementById("gwFogProgressBody");
    if (!el) return;

    if (!window.GridWildFog) {
      el.innerHTML = `<div class="gw-muted">Exploration map not available yet.</div>`;
      return;
    }

    const stats = window.GridWildFog.getStats();

    el.innerHTML = `
    <div class="gw-list">
      <div class="gw-rowline">
        <span>Surveyed cells</span>
        <span class="gw-muted">${formatNum(stats.surveyed)}</span>
      </div>

      <div class="gw-rowline">
        <span>Documented cells</span>
        <span class="gw-muted">${formatNum(stats.documented)}</span>
      </div>

      <div class="gw-rowline">
        <span>Fading cells</span>
        <span class="gw-muted">${formatNum(stats.expired)}</span>
      </div>

      <div class="gw-rowline">
        <span>Total explored memory</span>
        <span class="gw-muted">${formatNum(stats.storedCells)}</span>
      </div>
    </div>

    <div class="gw-muted" style="font-size:11px;line-height:1.35;margin-top:10px;">
      Walking into a cell surveys it temporarily. Making an observation documents it permanently.
    </div>
  `;
  }

  function renderInfoContent() {
    return `
      <div class="gw-card" id="gwSummaryPane">
        <div class="gw-summary-title">Center square</div>
        <div class="gw-summary-body" id="gwSummaryBody">Loading…</div>
      </div>

      <div class="gw-card" id="gwTopObserversPane">
        <div class="gw-card-title">Top observers</div>
        <div id="gwTopObserversBody" class="gw-summary-body">Loading…</div>
      </div>

      <div class="gw-card" id="gwCladoPane">
        <div class="gw-clado-title">Taxonomic structure</div>
        <div class="gw-clado-subtitle">
          Center 3×3 square taxonomy: iconic taxon → order → family → genus
        </div>

        <div class="gw-clado-wrap" id="gwCladoWrap">
          <div id="gwCladoBody" class="gw-clado-empty">
            Waiting for taxonomy data…
          </div>

          <div class="gw-clado-hint">
            tap slice = drill down • tap center = back
          </div>
        </div>
      </div>
    `;
  }

  function renderFieldContent() {
    return window.GridWildField
      ? window.GridWildField.renderFieldSheetHtml()
      : `
      <div class="gw-card">
        <div class="gw-card-title">Field</div>
        <div class="gw-muted">Field tools loading...</div>
      </div>
    `;
  }

  function renderCommunityContent() {
    return `
  <div id="gwPartySheetBody">
    <div id="gwLegacyPartyUI">
      <div class="gw-card">
        <div class="gw-card-title">Party</div>
        <div class="gw-muted">Loading parties...</div>
      </div>
    </div>
  </div>
`;
  }

  function renderQuestContent() {
    const dailyHtml = window.GridWildQuests
      ? window.GridWildQuests.renderDailyQuestsHtml()
      : `<div class="gw-muted">Daily quests loading...</div>`;

    const questListHtml = window.GridWildQuests
      ? window.GridWildQuests.renderQuestListHtml()
      : `<div class="gw-muted">Quest system loading...</div>`;
    const identifyHtml = window.GridWildIdentify
      ? window.GridWildIdentify.renderQuestSheetPanel()
      : `
      <div class="gw-card">
        <div class="gw-card-title">Identify Unknowns</div>
        <div class="gw-muted">Identify module loading...</div>
      </div>
    `;
    return `
    ${window.GridWildWalkGoals?.entry() || ""}
    <div class="gw-card">
      <div class="gw-card-title">Quest Generator</div>

      <div class="gw-quest-generator-actions">
        <button class="gw-mini-btn" id="gwGenerateQuestBtn" type="button">
          Generate Quest
        </button>
        <button class="gw-mini-btn" id="gwExploreSurveysBtn" type="button">
          Explore Surveys
        </button>
      </div>
      ${window.GridWildOfflineField?.notice || ""}
    </div>

    ${identifyHtml}

    <div class="gw-card">
      <div class="gw-card-title">Today's Quests</div>
      <div id="gwDailyQuestListBody">
        ${dailyHtml}
      </div>
    </div>

    <div class="gw-card">
      <div class="gw-card-title">Current and Prior Quests</div>
      <div id="gwQuestListBody">
        ${questListHtml}
      </div>
    </div>
  `;
  }

  function layerHelpButton(name, description) {
    return `<button type="button" class="gw-layer-help" aria-haspopup="dialog"
      aria-label="About ${escapeHtmlLocal(name)}" data-layer-name="${escapeHtmlLocal(name)}"
      data-layer-help="${escapeHtmlLocal(description)}"><span aria-hidden="true">?</span></button>`;
  }

  function layerToggle(id, name, description, checked = false) {
    return `
      <div class="gw-layer-option">
        <label class="gw-toggleline">
          <input type="checkbox" id="${id}_clone" ${checked ? "checked" : ""} />
          <span>${escapeHtmlLocal(name)}</span>
        </label>
        ${layerHelpButton(name, description)}
      </div>`;
  }

  function showLayerHelp(event) {
    const button = event.target.closest("button[data-layer-help]");
    if (!button) return;

    const dialog = document.createElement("dialog");
    dialog.className = "gw-layer-help-dialog";
    dialog.setAttribute("aria-labelledby", "gwLayerHelpTitle");
    dialog.setAttribute("aria-describedby", "gwLayerHelpDescription");
    dialog.innerHTML = `
      <form method="dialog">
        <h2 id="gwLayerHelpTitle"></h2>
        <p id="gwLayerHelpDescription"></p>
        <button class="gw-mini-btn" type="submit" autofocus>Got it</button>
      </form>`;
    dialog.querySelector("h2").textContent = button.dataset.layerName;
    dialog.querySelector("p").textContent = button.dataset.layerHelp;
    if (button.dataset.layerName === "Live weather") {
      const status = document.createElement("p");
      status.setAttribute("role", "status");
      const update = () => {
        status.textContent = weatherEnabled
          ? (window.GridWildHerePanel?.weatherSummary?.() ??
            "Explore in full-screen 3D to check local conditions.")
          : "Live weather is off.";
      };
      update();
      window.addEventListener("gwWeatherState", update);
      dialog.addEventListener("close", () => window.removeEventListener("gwWeatherState", update), {
        once: true
      });
      const credit = document.createElement("p");
      credit.innerHTML =
        'Weather estimates summarized from <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>';
      dialog.querySelector("p").after(status, credit);
    }
    if (button.dataset.layerName === "Detailed 3D terrain") {
      const link = document.createElement("a");
      link.href = "https://github.com/tilezen/joerd/blob/master/docs/attribution.md";
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "Mapzen terrain sources and credits";
      const credits = document.createElement("p");
      credits.textContent =
        "Elevations rounded to the nearest meter. USGS 3DEP, GMTED2010 and SRTM. NOAA ETOPO1. ArcticDEM from DigitalGlobe imagery with NSF support under awards 1043681, 1559691 and 1542736. Canadian data under the Open Government Licence – Canada. Mexican terrain from INEGI, Continental relief, 2016. ";
      credits.append(link);
      dialog.querySelector("p").after(credits);
    }
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    document.body.appendChild(dialog);
    openHelpDialog(dialog);
  }

  function openHelpDialog(dialog) {
    dialog.onclick = (evt) => {
      if (evt.target === dialog) dialog.close();
    };
    dialog.showModal();
  }

  function renderLegendContent() {
    return `
      
      <div class="gw-card">
        <div class="gw-card-title">Help</div>

        <button class="gw-help-row" id="gwReplayWelcomeBtn">
          🌎 Welcome tutorial
        </button>

        <button class="gw-help-row" id="gwReplayTourBtn">
          🧭 Control tour
        </button>
      </div>

      <div class="gw-card" hidden>
        <div class="gw-legend-title">How to read the overlay</div>
        <div class="gw-legend-subtitle">
          Hue = observers • vividness = species • opacity = observations
        </div>

        <div class="gw-legend-section">
          <div class="gw-legend-rowlabel">Observers</div>
          <div class="gw-huebar"></div>
          <div class="gw-legend-axislabels">
            <span>few</span>
            <span>mid</span>
            <span>many</span>
          </div>
        </div>

        <div class="gw-legend-section">
          <div class="gw-legend-rowlabel">Species</div>
          <div class="gw-chiprow">
            <div class="gw-chip chip-dull"></div>
            <div class="gw-chip chip-mid"></div>
            <div class="gw-chip chip-vivid"></div>
          </div>
        </div>

        <div class="gw-legend-section">
          <div class="gw-legend-rowlabel">Observations</div>
          <div class="gw-chiprow">
            <div class="gw-chip chip-faint"></div>
            <div class="gw-chip chip-medium"></div>
            <div class="gw-chip chip-opaque"></div>
          </div>
        </div>
      </div>
      
      <div class="gw-card">
        <div class="gw-card-title">Layer controls</div>

        <div class="gw-basemap-toggle" role="radiogroup" aria-label="Base map">
          <span class="gw-basemap-label">Base map</span>
          <div class="gw-layer-option">
            <label class="gw-basemap-option">
              <input type="radio" name="gwBaseMap" value="street" checked />
              <span>Street</span>
            </label>
            ${layerHelpButton("Street", "Shows roads, place names and landmarks beneath the grid. Switching base maps keeps your lens and filters in place.")}
          </div>
          <div class="gw-layer-option">
            <label class="gw-basemap-option">
              <input type="radio" name="gwBaseMap" value="terrain" />
              <span>Terrain</span>
            </label>
            ${layerHelpButton("Terrain", "Selects the terrain base map. It currently uses the same map style as Street, so you won’t see elevation contours or shaded relief.")}
          </div>
        </div>

        ${reliefAvailable ? layerToggle("toggleDetailedTerrain", "Detailed 3D terrain", "Shows finer hills, valleys and ridgelines in Here, full-screen 3D and the Survey Designer. Downloads up to 3 MiB of elevation tiles per day and caches them on this device. Turn off to use the original terrain.", reliefEnabled) : ""}
        ${weatherAvailable ? layerToggle("toggleLiveWeather", "Live weather", "Full-screen 3D uses local conditions for clouds, light and fog. With 3D nature motion on, you may see brief showers, snow or wind when you pause. GridWild sends the center of the roughly 5 km area you’re viewing to Open-Meteo and reuses estimates for 20 minutes.", weatherEnabled) : ""}
        ${windAvailable ? layerToggle("togglePlantWind", "3D nature motion", "When you pause in full-screen 3D, plants sway and water ripples. Decorative wildlife reflects the season, habitat and local records saved on this device. These illustrations don’t represent sightings. Turn this off or use reduced motion to stop these effects. Reflections stay visible.", windEnabled) : ""}
        ${layerToggle("toggleCameraInfo", "3D camera info", "Show heading, tilt, zoom, base field of view and framing in full-screen 3D. Scene zoom includes automatic framing. Focus is the target’s distance from the top of the screen.", cameraInfoEnabled)}
        <div class="gw-layer-option gw-render-distance">
          <label for="gwRenderDistance">3D render distance
            <output id="gwRenderDistanceLabel" for="gwRenderDistance"></output>
            <input id="gwRenderDistance" type="range" min="0" max="2" step="1" value="${distanceLevel}" />
            <small>Far and Horizon use more data and battery.</small>
          </label>
          ${layerHelpButton("3D render distance", "Controls how far terrain, individual heat squares, roads and trails extend in full-screen 3D. Standard uses already loaded data for the outer area. Far and Horizon request extra map tiles where available. Choose Standard for smoother walking. Selections and the Here inset stay unchanged.")}
        </div>

        <div class="gw-togglegrid">
          ${discoveryAvailable ? layerToggle("toggleFieldMarkers", "My field markers", "Show your field notes, located photo drafts and cached iNaturalist sightings in full-screen 3D. Tap a marker for the records in that square. Only you see these markers.", discovery.markers) : ""}
          ${discoveryAvailable ? layerToggle("toggleDiscoveryHints", "Discovery hints", "In full-screen 3D, suggest a genus recorded in your GPS square that is missing from the iNaturalist history saved on this device. At most once a minute. Tap to open the Field Guide.", discovery.hints) : ""}
          ${layerToggle("togglePoints", "Show points", "Draws a dot for each loaded iNaturalist observation. Tap a dot for its name and date. Turn on Live iNat to fetch observations as you move the map.")}
          ${layerToggle("toggleHeat", "Show heat", "Colors the grid using your selected lens. Turn it off to see the base map more clearly without changing lenses.", true)}
          ${layerToggle("toggleSuperchunkHeat", "Coarse median heat", "Groups heat colors into larger blocks. This happens automatically when you zoom out in 2D. Full-screen 3D only groups colors when you switch this on. You can still inspect individual squares.")}
          ${layerToggle("toggleLinesOnTop", "Lines on top", "Draws roads, trails, streams, shorelines, and park and habitat outlines above the heat. Turn it off to soften map lines in 3D. Selected paths and quest directions stay clear.", true)}
          ${layerToggle("toggleOsmBuildings", "Buildings / Roofs", "Shows building footprints and other mapped features over the grid. Zoom in to see individual roofs.", true)}
          ${layerToggle("toggleSurveyView", "Survey view", "Shows the boundaries, paths and markers of visible surveys. Hiding them keeps you enrolled in any surveys you’ve joined.", true)}
          ${layerToggle("toggleSmartQuestRoute", "Smart quest route", "Sends your position and quest target to a routing service to find a walking route. When this is off or a route is unavailable, a straight line points toward the target.", true)}
          ${layerToggle("toggleDynamicINat", "Live iNat", "Fetches up to 200 observations within 30 meters of the map center as you pan. Requires a connection. Turn on Show points to see individual observations.")}
          ${layerToggle("toggleShimmer", "Captive shimmer", "This effect is currently unavailable. It’s designed to mark squares where many observations are of captive animals or cultivated plants.")}
          ${layerToggle("toggleFog", "Fog of war", "Covers unexplored squares. Walking through an area clears the fog temporarily. Squares where you document an observation stay visible.")}
          ${layerToggle("toggleFogSmoothing", "Fog smoothing", "Softens the edges of the fog between visible and hidden squares. Turn it off for sharper grid edges. Your exploration history stays the same.", true)}
          <div class="gw-godseye-row">
            ${layerToggle("toggleGodsEye", "God’s Eye", "Clears fog around the map center as you pan. It also marks the center squares as visited, even when you’re exploring from home.")}
            <div class="gw-layer-option">
              <button class="gw-mini-btn gw-clear-fog-btn" id="gwClearFogCacheBtn" type="button">
                clear cache
              </button>
              ${layerHelpButton("Clear cache", "After confirmation, clears the squares you marked as visited on this device. Squares with recorded observations stay documented.")}
            </div>
          </div>
          ${layerToggle("toggleLockLocation", "Lock to current location", "Keeps the map centered on your GPS position as you move. Drag the map to stop following and explore elsewhere.", true)}
          ${window.GridWildWalk?.controls(layerHelpButton) || ""}
          ${layerToggle("toggleVerboseConsole", "Verbose Console", "Writes extra timing and map diagnostics to the browser’s developer console. Leave it off unless you’re troubleshooting.")}
          ${layerToggle("toggleHighContrast", "Contrast", "Makes differences between lens colors stand out more on the map and its legend. Observation counts stay the same.")}
          <div class="gw-layer-option">
            <input class="gw-hud-menu-hidden-check" type="checkbox" id="toggleLocalNiches_clone" tabindex="-1" aria-hidden="true" />
            <button class="gw-hud-menu-pill-toggle" id="gwNicheViewMenuToggle" type="button" aria-pressed="true">
              <span class="gw-hud-menu-pill">N</span>
              <span class="gw-hud-menu-label">Niche view</span>
              <span class="gw-hud-menu-check" aria-hidden="true">&#10003;</span>
            </button>
            ${layerHelpButton("Niche view", "Outlines local niches on the map. These are clusters of nearby squares with similar observations or habitat. Turn it off to hide the outlines.")}
          </div>
          ${layerToggle("toggleNicheSparkles", "Niche Sparkle", "Adds occasional glints to suggest squares worth exploring for local niches. Zoom in to see them.")}
          ${layerToggle("toggleSeasonality", "Seasonality", "Filters observations to this month, the month before and the month after, across all years. Turn it off to see the full year.")}
          ${layerToggle("togglePyritePool", "Pyrite pool", "Adds extra iNaturalist observations saved in the Pyrite pool on this device to the heat map. If the pool is empty, the map stays the same.")}
          ${layerToggle("toggleMeFilter", "Me", "Shows heat from all iNaturalist observations saved in your Personal Atlas on this device. In Me, use Sync now for changes or Get more observations for older sightings.")}
          ${layerToggle("toggleHaptics", "Haptic enabled", "Gives a short vibration for certain map actions on phones that support it. Turn it off to stop the vibrations.", true)}
          ${layerToggle("toggleMetricUnits", "Metric", "Displays distances in meters and kilometers instead of feet and miles. Grid squares and quest targets stay the same size.")}
          ${layerToggle("toggleGpsCircle", "Show GPS circle", "Draws a circle around your position to show estimated GPS accuracy. A larger circle means your location is less certain.")}
          ${layerToggle("togglePatchBanner", "Patch banner", "Announces patches you enter by GPS. Tap the banner for your grid coverage, other patches here, and the option to raise an outline. Panning the map won't change your location.", true)}
          ${layerToggle("togglePaths", "Paths · Beta", "Zoom in and tap a highlighted walking or shared path to see documented stretches. Double-tap still raises a patch. These map lines do not establish public access.")}
          ${layerToggle("togglePathStreets", "Include streets", "Adds residential and minor roads, tracks, cycleways and bridleways when Paths is enabled.")}
        </div>

        <div class="gw-card-title" style="margin-top:14px;">Iconic taxa</div>
        <div class="gw-checklist" id="taxaChecklistClone"></div>
      </div>
    `;
  }

  function safeNum(x) {
    return Number.isFinite(Number(x)) ? Number(x) : 0;
  }

  function formatNum(x) {
    return safeNum(x).toLocaleString();
  }

  function estimateCoverageScore(profile) {
    const obs = safeNum(profile?.observations_count);
    const ids = safeNum(profile?.identifications_count);
    return Math.round(Math.sqrt(obs) + Math.sqrt(ids));
  }

  async function fetchINatUserProfile(userId) {
    const resp = await fetch(`https://api.inaturalist.org/v1/users/${encodeURIComponent(userId)}`);
    if (!resp.ok) {
      throw new Error(`iNat user lookup failed: HTTP ${resp.status}`);
    }

    const data = await resp.json();
    const user = data?.results?.[0];
    if (!user || String(user.id) !== String(userId)) {
      throw new Error("iNat username not found");
    }

    return user;
  }

  async function fetchINatRecentObservations(userId, perPage = 30) {
    const url = new URL("https://api.inaturalist.org/v1/observations");
    url.searchParams.set("user_id", userId);
    url.searchParams.set("per_page", String(perPage));
    url.searchParams.set("order_by", "created_at");
    url.searchParams.set("order", "desc");

    const resp = await fetch(url.toString());
    if (!resp.ok) {
      throw new Error(`iNat recent obs lookup failed: HTTP ${resp.status}`);
    }

    const data = await resp.json();
    return Array.isArray(data?.results) ? data.results : [];
  }

  function summarizeRecentObservations(obs) {
    const iconicCounts = new Map();
    const taxonNames = new Set();

    for (const row of obs) {
      const iconic = row?.taxon?.iconic_taxon_name || "Unknown";
      iconicCounts.set(iconic, (iconicCounts.get(iconic) || 0) + 1);

      const name = row?.taxon?.preferred_common_name || row?.taxon?.name;
      if (name) taxonNames.add(name);
    }

    const topIconic = Array.from(iconicCounts.entries()).sort((a, b) => b[1] - a[1])[0];

    return {
      recentObs: obs.length,
      recentSpecies: taxonNames.size,
      dominantIconic: topIconic ? `${topIconic[0]} (${topIconic[1]})` : "—"
    };
  }

  function renderExplorerProgress(user, recentSummary) {
    const coverage = estimateCoverageScore(user);
    const journalPosts = safeNum(user?.journal_posts_count);
    const projects = safeNum(user?.projects_count);

    return `
      <div class="gw-list">

        <div class="gw-rowline">
          <span>Coverage score</span>
          <span class="gw-muted">${formatNum(coverage)}</span>
        </div>

        <div class="gw-rowline">
          <span>Recent observations scanned</span>
          <span class="gw-muted">${formatNum(recentSummary.recentObs)}</span>
        </div>

        <div class="gw-rowline">
          <span>Recent species detected</span>
          <span class="gw-muted">${formatNum(recentSummary.recentSpecies)}</span>
        </div>

        <div class="gw-rowline">
          <span>Dominant recent kingdom lane</span>
          <span class="gw-muted">${recentSummary.dominantIconic}</span>
        </div>

        <div class="gw-rowline">
          <span>Journal posts</span>
          <span class="gw-muted">${formatNum(journalPosts)}</span>
        </div>

        <div class="gw-rowline">
          <span>Projects</span>
          <span class="gw-muted">${formatNum(projects)}</span>
        </div>

      </div>
    `;
  }

  function renderExplorerCollection(user, recentSummary) {
    const obs = safeNum(user?.observations_count);
    const spp = safeNum(user?.species_count);
    const ids = safeNum(user?.identifications_count);

    const speciesPerObs = obs > 0 ? spp / obs : 0;
    const idsPerObs = obs > 0 ? ids / obs : 0;

    return `
      <div class="gw-list">

        <div class="gw-rowline">
          <span>Species per observation</span>
          <span class="gw-muted">${speciesPerObs.toFixed(3)}</span>
        </div>

        <div class="gw-rowline">
          <span>IDs per observation</span>
          <span class="gw-muted">${idsPerObs.toFixed(3)}</span>
        </div>

        <div class="gw-rowline">
          <span>Recent ecological lane</span>
          <span class="gw-muted">${recentSummary.dominantIconic}</span>
        </div>

        <div class="gw-rowline">
          <span>Active username</span>
          <span class="gw-muted">@${escapeHtmlLocal(user.login)}</span>
        </div>

      </div>
    `;
  }

  async function loadINatUserProfileIntoPanel() {
    const request = ++explorerRequest;
    const linked = window.GridWildINatAuth?.getUser?.();
    const progressEl = document.getElementById("gwUserProgressBody");
    const extraEl = document.getElementById("gwUserExtraStats");
    const statsEl = progressEl || extraEl;
    if (!statsEl) return;

    for (const stats of [progressEl, extraEl]) {
      const card = stats?.closest?.(".gw-card");
      if (card) card.hidden = !linked?.id;
    }
    const recentActions = document.getElementById("gwRecentINatActions");
    if (recentActions) recentActions.style.display = linked?.id ||
      window.GridWildRecentINat?.getCache?.().inat_id ? "grid" : "none";
    if (!linked?.id) {
      if (progressEl) progressEl.textContent = "";
      if (extraEl) extraEl.textContent = "";
      return;
    }

    const stillCurrent = () =>
      request === explorerRequest && window.GridWildINatAuth.getUser()?.id === linked.id;

    // Keep the same explorer's cards at their full height during revalidation.
    const refreshing =
      window.__gwUser?.profile?.id === linked.id && statsEl.querySelector?.(".gw-list");
    if (!refreshing) {
      if (progressEl) progressEl.innerHTML = "Loading progression...";
      if (extraEl) extraEl.innerHTML = "Loading collection stats...";
    }

    try {
      const [user, recentObs] = await Promise.all([
        fetchINatUserProfile(linked.id),
        fetchINatRecentObservations(linked.id, 30)
      ]);
      if (!stillCurrent()) return;
      window.__gwUser.profile = user;

      const recentSummary = summarizeRecentObservations(recentObs);

      if (progressEl) progressEl.innerHTML = renderExplorerProgress(user, recentSummary);
      if (extraEl) extraEl.innerHTML = renderExplorerCollection(user, recentSummary);
    } catch (err) {
      if (!stillCurrent()) return;
      console.warn("Failed to load iNat ME panel profile:", err);
      if (refreshing) return;

      if (extraEl) extraEl.textContent = "—";
      statsEl.innerHTML = `
        <div class="gw-muted" style="margin-bottom:10px;">
          Could not load iNaturalist stats for <b>@${escapeHtmlLocal(linked.login)}</b>.
        </div>
        <button class="gw-mini-btn" type="button" id="gwRetryUserLoadBtn">Retry</button>
      `;
      $("gwRetryUserLoadBtn")?.addEventListener("click", loadINatUserProfileIntoPanel);
    }
  }

  window.addEventListener("gwBootstrapDetailsReady", () => {
    renderFogProgress();
    if (window.GridWildINatAuth?.getUser?.()) loadINatUserProfileIntoPanel();
  });

  function renderAccounts() {
    const host = $("gwMeAccounts");
    if (!host || !window.GridWildAccount) return;
    host.innerHTML = window.GridWildAccount.renderAccountCardHtml();
    window.GridWildAccount.bindButtons?.(host);
    host.querySelector("#gw-connect-inat-btn")?.addEventListener("click", openINatAccountModal);
  }

  window.refreshGridWildMePanel = function refreshGridWildMePanel() {
    renderAccounts();
    loadINatUserProfileIntoPanel();
    renderFogProgress();
    bindRecentINatButton();
    renderRecentINatList();
    renderDraftObservationsList();

    window.GridWildAchievements?.bindButtons?.(document);
    window.GridWildAchievements?.refreshAchievementSummary?.();

    window.GridWildCharacter?.renderSummary?.();
    window.GridWildCharacter?.bindButtons?.(document);

    window.GridWildStore?.bindButtons?.(document);
    window.GridWildAvatarInspection?.bindButtons?.(document);
    window.GridWildInventory?.bindButtons?.(document);
    window.GridWildProfile?.bindButtons?.(document);

    window.GridWildParty?.bindSheetControls?.(document);
    window.GridWildParty?.refreshMapBeacon?.();
    window.GridWildParty?.handleJoinFromUrl?.();

    if (isGridWildOnlineGameplayReady()) {
      window.GridWildPartyLive?.loadParty?.({ passive: true }).then(() => {
        window.GridWildPartyLive?.refreshPartySheet?.();
      });
    } else {
      window.GridWildPartyLive?.refreshPartySheet?.();
    }

    window.GridWildPlaylists?.bindButtons?.(document);
    window.GridWildPlaylists?.renderSummary?.();
    window.GridWildPlaylists?.handlePlaylistFromUrl?.();

    window.GridWildEconomy?.refreshHud?.();

    // window.GridWildOutfitter?.bind?.(document);
  };

  // --------------------------------------------------------------------------
  // Clone-control mirroring
  // --------------------------------------------------------------------------

  function mirrorCheckbox(realId, cloneId) {
    const real = $(realId);
    const clone = $(cloneId);
    if (!real || !clone) return;

    clone.checked = real.checked;

    clone.addEventListener("change", () => {
      real.checked = clone.checked;
      real.dispatchEvent(new Event("change", { bubbles: true }));
    });

    real.addEventListener("change", () => {
      clone.checked = real.checked;
    });
  }

  function mirrorHeatMetricRadios() {
    const realRadios = Array.from(document.querySelectorAll('input[name="heatMetric"]'));
    const cloneRadios = Array.from(document.querySelectorAll('input[name="heatMetric_clone"]'));

    function syncCloneFromReal() {
      const checked = document.querySelector('input[name="heatMetric"]:checked')?.value || "count";
      cloneRadios.forEach((r) => {
        r.checked = r.value === checked;
      });
    }

    cloneRadios.forEach((clone) => {
      clone.addEventListener("change", () => {
        if (!clone.checked) return;

        const real = document.querySelector(`input[name="heatMetric"][value="${clone.value}"]`);
        if (!real) return;

        real.checked = true;
        real.dispatchEvent(new Event("change", { bubbles: true }));
      });
    });

    realRadios.forEach((real) => {
      real.addEventListener("change", syncCloneFromReal);
    });

    syncCloneFromReal();
  }

  function normalizedBaseMapChoice(choice) {
    if (window.GridWildBaseMaps?.normalizeChoice) {
      return window.GridWildBaseMaps.normalizeChoice(choice);
    }
    return choice === "terrain" ? "terrain" : "street";
  }

  function syncBaseMapControls() {
    const choice = normalizedBaseMapChoice(
      window.GridWildBaseMaps?.getBaseMap?.() || window.__gwState?.baseMap
    );

    document.querySelectorAll('input[name="gwBaseMap"]').forEach((radio) => {
      radio.checked = radio.value === choice;
    });
  }

  function bindBaseMapControls() {
    document.querySelectorAll('input[name="gwBaseMap"]').forEach((radio) => {
      if (radio.dataset.gwBaseMapBound === "true") return;
      radio.dataset.gwBaseMapBound = "true";
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        window.GridWildBaseMaps?.setBaseMap?.(radio.value);
        syncBaseMapControls();
      });
    });

    if (bindBaseMapControls.syncBound !== true) {
      bindBaseMapControls.syncBound = true;
      window.addEventListener("gridwild:basemapchange", syncBaseMapControls);
    }

    syncBaseMapControls();
  }

  function localNichesEnabled() {
    return window.GridWildLocalNiches?.isVisible?.() ?? window.__gwState?.showLocalNiches !== false;
  }

  function nicheSparklesEnabled() {
    return (
      window.GridWildCellSeededNiches?.sparklesVisible?.() ??
      window.__gwState?.showNicheSparkles === true
    );
  }

  function hapticsEnabled() {
    return window.__gwState?.hapticsEnabled !== false;
  }

  function metricUnitsEnabled() {
    return window.__gwState?.metricUnitsEnabled === true;
  }

  function gpsCircleEnabled() {
    return window.__gwState?.showGpsCircle === true;
  }

  function saveHapticsPreference() {
    try {
      const state = JSON.parse(localStorage.getItem("gw_ui_state") || "{}");
      state.hapticsEnabled = hapticsEnabled();
      localStorage.setItem("gw_ui_state", JSON.stringify(state));
    } catch {}
  }

  function saveMetricUnitsPreference() {
    try {
      const state = JSON.parse(localStorage.getItem("gw_ui_state") || "{}");
      state.metricUnitsEnabled = metricUnitsEnabled();
      localStorage.setItem("gw_ui_state", JSON.stringify(state));
    } catch {}
  }

  function saveGpsCirclePreference() {
    try {
      const state = JSON.parse(localStorage.getItem("gw_ui_state") || "{}");
      state.showGpsCircle = gpsCircleEnabled();
      localStorage.setItem("gw_ui_state", JSON.stringify(state));
    } catch {}
  }

  function saveNicheSparklePreference() {
    try {
      const state = JSON.parse(localStorage.getItem("gw_ui_state") || "{}");
      state.showNicheSparkles = nicheSparklesEnabled();
      localStorage.setItem("gw_ui_state", JSON.stringify(state));
    } catch {}
  }

  function setLocalNichesVisible(show) {
    const desired = show === true;
    if (window.GridWildLocalNiches?.setVisible) {
      window.GridWildLocalNiches.setVisible(desired);
      return true;
    }

    window.__gwState = window.__gwState || {};
    window.__gwState.showLocalNiches = desired;
    window.GridWildLocalNiches?.drawNicheLayer?.();
    return false;
  }

  function syncHudOptionCloneControls() {
    const linesOnTop = $("toggleLinesOnTop_clone");
    const contrast = $("toggleHighContrast_clone");
    const niches = $("toggleLocalNiches_clone");
    const nicheMenu = $("gwNicheViewMenuToggle");
    const sparkles = $("toggleNicheSparkles_clone");
    const seasonality = $("toggleSeasonality_clone");
    const pyrite = $("togglePyritePool_clone");
    const me = $("toggleMeFilter_clone");
    const haptics = $("toggleHaptics_clone");
    const metric = $("toggleMetricUnits_clone");
    const gpsCircle = $("toggleGpsCircle_clone");

    if (linesOnTop) linesOnTop.checked = window.__gwState?.osmLinesOnTop !== false;
    const banner = $("togglePatchBanner_clone");
    if (banner) banner.checked = window.GridWildPatchBanner?.isEnabled() !== false;
    const paths = window.GridWildPaths?.options;
    if ($("togglePaths_clone")) $("togglePaths_clone").checked = !!paths?.enabled;
    if ($("togglePathStreets_clone")) $("togglePathStreets_clone").checked = !!paths?.streets;
    if (contrast) contrast.checked = window.__gwState?.highContrastLensEnabled === true;
    const nicheEnabled = localNichesEnabled();
    if (niches) niches.checked = nicheEnabled;
    if (nicheMenu) {
      nicheMenu.classList.toggle("is-on", nicheEnabled);
      nicheMenu.setAttribute("aria-pressed", nicheEnabled ? "true" : "false");
    }
    if (sparkles) sparkles.checked = nicheSparklesEnabled();
    if (seasonality) seasonality.checked = window.__gwFilters?.seasonal === true;
    if (pyrite) pyrite.checked = window.GridWildPyriteLake?.getState?.().enabled === true;
    if (me) me.checked = window.__gwFilters?.onlyMe === true;
    if (haptics) haptics.checked = hapticsEnabled();
    if (metric) metric.checked = metricUnitsEnabled();
    if (gpsCircle) gpsCircle.checked = gpsCircleEnabled();
  }

  function clickHudToggleIfNeeded(buttonId, desired, current) {
    if (desired === current) return true;
    const btn = document.getElementById(buttonId);
    if (!btn) return false;
    btn.click();
    setTimeout(syncHudOptionCloneControls, 0);
    return true;
  }

  function bindHudOptionCloneControls() {
    for (const [id, key] of [
      ["toggleFieldMarkers_clone", "markers"],
      ["toggleDiscoveryHints_clone", "hints"]
    ]) {
      const control = $(id);
      if (!control || control.dataset.bound) continue;
      control.dataset.bound = "true";
      control.addEventListener("change", () => {
        discovery[key] = control.checked;
        try {
          localStorage.setItem("gw_here_" + key, control.checked ? "1" : "0");
        } catch {}
        window.dispatchEvent(new CustomEvent("gwHereDiscoveryChanged"));
      });
    }
    const relief = $("toggleDetailedTerrain_clone");
    const weather = $("toggleLiveWeather_clone");
    if (weather && !weather.dataset.bound) {
      weather.dataset.bound = "true";
      weather.addEventListener("change", () => {
        weatherEnabled = weather.checked;
        try {
          localStorage.setItem(weatherKey, weatherEnabled ? "1" : "0");
        } catch {}
        window.dispatchEvent(new CustomEvent("gwWeatherChange"));
      });
    }
    const wind = $("togglePlantWind_clone");
    $("toggleCameraInfo_clone")?.addEventListener("change", (event) => {
      cameraInfoEnabled = event.target.checked;
      try { localStorage.setItem(cameraInfoKey, cameraInfoEnabled ? "1" : "0"); } catch {}
      window.dispatchEvent(new CustomEvent("gridwild:camerainfo"));
    });
    if (wind && !wind.dataset.bound) {
      wind.dataset.bound = "true";
      wind.addEventListener("change", () => {
        windEnabled = wind.checked;
        try {
          localStorage.setItem(windKey, windEnabled ? "1" : "0");
        } catch {}
        window.dispatchEvent(new CustomEvent("gwNatureMotionChange"));
      });
    }
    if (relief && !relief.dataset.bound) {
      relief.dataset.bound = "true";
      relief.addEventListener("change", () => {
        reliefEnabled = relief.checked;
        try {
          localStorage.setItem(reliefKey, reliefEnabled ? "1" : "0");
        } catch {}
        window.dispatchEvent(new CustomEvent("gwReliefChange"));
      });
    }
    const slider = $("gwRenderDistance");
    if (slider && !slider.dataset.bound) {
      slider.dataset.bound = "true";
      const showLevel = () => {
        const label = distanceLabels[slider.valueAsNumber];
        $("gwRenderDistanceLabel").value = label;
        slider.setAttribute("aria-valuetext", label);
      };
      slider.addEventListener("input", showLevel);
      slider.addEventListener("change", () => {
        showLevel();
        distanceLevel = slider.valueAsNumber;
        try {
          localStorage.setItem(distanceKey, String(distanceLevel));
        } catch {
          /* Use the current session. */
        }
        window.dispatchEvent(new CustomEvent("gridwild:renderdistance"));
      });
      showLevel();
    }
    for (const [id, option] of [
      ["togglePaths_clone", "enabled"],
      ["togglePathStreets_clone", "streets"]
    ]) {
      const control = $(id);
      if (!control || control.dataset.bound) continue;
      control.dataset.bound = "true";
      control.addEventListener("change", () =>
        window.GridWildPaths?.configure({ [option]: control.checked })
      );
    }
    const banner = $("togglePatchBanner_clone");
    if (banner && banner.dataset.bound !== "true") {
      banner.dataset.bound = "true";
      banner.addEventListener("change", () =>
        window.GridWildPatchBanner?.setEnabled(banner.checked)
      );
    }
    const linesOnTop = $("toggleLinesOnTop_clone");
    const contrast = $("toggleHighContrast_clone");
    const niches = $("toggleLocalNiches_clone");
    const nicheMenu = $("gwNicheViewMenuToggle");
    const sparkles = $("toggleNicheSparkles_clone");
    const seasonality = $("toggleSeasonality_clone");
    const pyrite = $("togglePyritePool_clone");
    const me = $("toggleMeFilter_clone");
    const haptics = $("toggleHaptics_clone");
    const metric = $("toggleMetricUnits_clone");
    const gpsCircle = $("toggleGpsCircle_clone");

    if (linesOnTop && linesOnTop.dataset.bound !== "true") {
      linesOnTop.dataset.bound = "true";
      linesOnTop.addEventListener("change", () => {
        window.__gwState.osmLinesOnTop = linesOnTop.checked;
        window.dispatchEvent(new Event("gridwild:linesontopchange"));
        window.saveUIState?.();
        window.GridWildOsmFeaturesLayer?.scheduleRender();
      });
    }

    if (contrast && contrast.dataset.bound !== "true") {
      contrast.dataset.bound = "true";
      contrast.addEventListener("change", () => {
        if (window.GridWildHudHighContrast?.apply) {
          window.GridWildHudHighContrast.apply(contrast.checked);
        } else {
          window.__gwState = window.__gwState || {};
          window.__gwState.highContrastLensEnabled = contrast.checked;
          if (typeof window.updateGrid === "function") window.updateGrid();
        }
        syncHudOptionCloneControls();
      });
    }

    const applyNicheMenuChange = (desired) => {
      if (!clickHudToggleIfNeeded("gwHudNicheLayerToggle", desired, localNichesEnabled())) {
        setLocalNichesVisible(desired);
      }
      syncHudOptionCloneControls();
    };

    if (niches && niches.dataset.bound !== "true") {
      niches.dataset.bound = "true";
      niches.addEventListener("change", () => {
        applyNicheMenuChange(niches.checked);
      });
    }

    if (nicheMenu && nicheMenu.dataset.bound !== "true") {
      nicheMenu.dataset.bound = "true";
      nicheMenu.addEventListener("click", () => {
        const next = !localNichesEnabled();
        if (niches) niches.checked = next;
        applyNicheMenuChange(next);
      });
    }

    if (sparkles && sparkles.dataset.bound !== "true") {
      sparkles.dataset.bound = "true";
      sparkles.addEventListener("change", () => {
        if (
          !clickHudToggleIfNeeded(
            "gwHudNicheSparkleToggle",
            sparkles.checked,
            nicheSparklesEnabled()
          )
        ) {
          window.__gwState = window.__gwState || {};
          window.__gwState.showNicheSparkles = sparkles.checked;
          window.GridWildCellSeededNiches?.setSparklesVisible?.(sparkles.checked, { silent: true });
        }
        saveNicheSparklePreference();
        syncHudOptionCloneControls();
      });
    }

    if (seasonality && seasonality.dataset.bound !== "true") {
      seasonality.dataset.bound = "true";
      seasonality.addEventListener("change", () => {
        if (
          !clickHudToggleIfNeeded(
            "gwHudSeasonalityToggle",
            seasonality.checked,
            window.__gwFilters?.seasonal === true
          )
        ) {
          window.__gwFilters = window.__gwFilters || {};
          window.__gwState = window.__gwState || {};
          window.__gwFilters.seasonal = seasonality.checked;
          window.__gwState.seasonalityFilterEnabled = seasonality.checked;
          window.GridWildMeOverlayFilter?.invalidate?.();
          window.GridWildCoarseHeatCache?.invalidate?.();
          window.GridWildCoarseHeatTileCache?.invalidate?.();
          window.dispatchEvent(
            new CustomEvent("gridwild:filterschange", {
              detail: { seasonal: seasonality.checked }
            })
          );
          if (typeof window.saveUIState === "function") window.saveUIState();
          if (typeof window.updateGrid === "function") window.updateGrid();
          if (
            window.__gwState?.dynamicINatEnabled &&
            typeof window.maybeRefreshDynamicINat === "function"
          ) {
            window.maybeRefreshDynamicINat(true);
          }
        }
        syncHudOptionCloneControls();
      });
    }

    if (pyrite && pyrite.dataset.bound !== "true") {
      pyrite.dataset.bound = "true";
      pyrite.addEventListener("change", () => {
        if (
          !clickHudToggleIfNeeded(
            "gwHudPyriteToggle",
            pyrite.checked,
            window.GridWildPyriteLake?.getState?.().enabled === true
          )
        ) {
          window.GridWildPyriteLake?.setEnabled?.(pyrite.checked);
        }
        syncHudOptionCloneControls();
      });
    }

    if (me && me.dataset.bound !== "true") {
      me.dataset.bound = "true";
      me.addEventListener("change", () => {
        if (
          !clickHudToggleIfNeeded("gwHudMeToggle", me.checked, window.__gwFilters?.onlyMe === true)
        ) {
          window.__gwFilters = window.__gwFilters || {};
          window.__gwState = window.__gwState || {};
          window.__gwFilters.onlyMe = me.checked;
          window.__gwState.onlyMeFilterEnabled = me.checked;
          window.dispatchEvent(
            new CustomEvent("gridwild:filterschange", {
              detail: { onlyMe: me.checked }
            })
          );
          if (typeof window.updateGrid === "function") window.updateGrid();
        }
        syncHudOptionCloneControls();
      });
    }

    if (haptics && haptics.dataset.bound !== "true") {
      haptics.dataset.bound = "true";
      haptics.addEventListener("change", () => {
        window.__gwState = window.__gwState || {};
        window.__gwState.hapticsEnabled = haptics.checked;
        saveHapticsPreference();
        syncHudOptionCloneControls();
      });
    }

    if (metric && metric.dataset.bound !== "true") {
      metric.dataset.bound = "true";
      metric.addEventListener("change", () => {
        if (window.GridWildUnits?.setMetricEnabled) {
          window.GridWildUnits.setMetricEnabled(metric.checked);
        } else {
          window.__gwState = window.__gwState || {};
          window.__gwState.metricUnitsEnabled = metric.checked;
          window.dispatchEvent(
            new CustomEvent("gridwild:unitschange", {
              detail: { metricUnitsEnabled: metric.checked }
            })
          );
        }
        saveMetricUnitsPreference();
        syncHudOptionCloneControls();
      });
    }

    if (gpsCircle && gpsCircle.dataset.bound !== "true") {
      gpsCircle.dataset.bound = "true";
      gpsCircle.addEventListener("change", () => {
        window.__gwState = window.__gwState || {};
        window.__gwState.showGpsCircle = gpsCircle.checked;
        saveGpsCirclePreference();
        window.dispatchEvent(
          new CustomEvent("gridwild:gpscirclechange", {
            detail: { showGpsCircle: gpsCircle.checked }
          })
        );
        syncHudOptionCloneControls();
      });
    }

    const root = document.documentElement;
    if (root.dataset.gwHudOptionCloneSyncBound !== "true") {
      root.dataset.gwHudOptionCloneSyncBound = "true";
      document.addEventListener("click", (evt) => {
        if (
          evt.target?.closest?.("#gwHudHighContrastToggle, #gwHudNicheLayerToggle, #gwHudMeToggle")
        ) {
          setTimeout(syncHudOptionCloneControls, 0);
        }
      });
      window.addEventListener("gridwild:heatchange", syncHudOptionCloneControls);
      window.addEventListener("gridwild:filterschange", syncHudOptionCloneControls);
      window.addEventListener("gridwild:unitschange", syncHudOptionCloneControls);
      window.addEventListener("gridwild:gpscirclechange", syncHudOptionCloneControls);
      window.addEventListener("gridwild:localnicheschange", syncHudOptionCloneControls);
      window.addEventListener("gridwild:nichesparklechange", syncHudOptionCloneControls);
      window.addEventListener("gwPyriteLakeUpdated", syncHudOptionCloneControls);
    }

    syncHudOptionCloneControls();
    syncBaseMapControls();
  }

  function buildTaxaCloneChecklist() {
    const hostReal = $("taxaChecklist");
    const hostClone = $("taxaChecklistClone");
    if (!hostReal || !hostClone) return;

    hostClone.innerHTML = "";

    hostReal.querySelectorAll("input[data-iconic]").forEach((realCb) => {
      const iconic = realCb.getAttribute("data-iconic");
      const labelText = realCb.parentElement?.querySelector("span")?.textContent || iconic;

      const row = document.createElement("label");
      const clone = document.createElement("input");
      const span = document.createElement("span");

      clone.type = "checkbox";
      clone.checked = realCb.checked;
      clone.dataset.iconicClone = iconic;
      span.textContent = labelText;

      clone.addEventListener("change", () => {
        realCb.checked = clone.checked;
        realCb.dispatchEvent(new Event("change", { bubbles: true }));
      });

      realCb.addEventListener("change", () => {
        clone.checked = realCb.checked;
      });

      row.appendChild(clone);
      row.appendChild(span);
      const option = document.createElement("div");
      option.className = "gw-layer-option";
      option.appendChild(row);
      option.insertAdjacentHTML(
        "beforeend",
        layerHelpButton(
          labelText,
          `Select ${labelText.toLowerCase()} to include them in the filtered heat map and Live iNat results. You can combine groups. Clear all selections to show every group.`
        )
      );
      hostClone.appendChild(option);
    });
  }

  function syncCloneControlsFromReal() {
    if (typeof window.syncGridWildCoarseHeatControls === "function") {
      window.syncGridWildCoarseHeatControls();
    }

    [
      ["togglePoints", "togglePoints_clone"],
      ["toggleHeat", "toggleHeat_clone"],
      ["toggleDynamicINat", "toggleDynamicINat_clone"],
      ["toggleShimmer", "toggleShimmer_clone"],
      ["toggleFog", "toggleFog_clone"],
      ["toggleFogSmoothing", "toggleFogSmoothing_clone"],
      ["toggleGodsEye", "toggleGodsEye_clone"],
      ["toggleLockLocation", "toggleLockLocation_clone"],
      ["toggleVerboseConsole", "toggleVerboseConsole_clone"],
      ["toggleOsmBuildings", "toggleOsmBuildings_clone"],
      ["toggleSurveyView", "toggleSurveyView_clone"],
      ["toggleSmartQuestRoute", "toggleSmartQuestRoute_clone"]
    ].forEach(([realId, cloneId]) => {
      const real = $(realId);
      const clone = $(cloneId);
      if (real && clone) clone.checked = real.checked;
    });

    const checked = document.querySelector('input[name="heatMetric"]:checked')?.value || "count";
    document.querySelectorAll('input[name="heatMetric_clone"]').forEach((r) => {
      r.checked = r.value === checked;
    });

    syncHudOptionCloneControls();
  }

  // --------------------------------------------------------------------------
  // Public boot
  // --------------------------------------------------------------------------

  window.initGridWildMobilePanels = function initGridWildMobilePanels() {
    const meBody = $("sheetMeBody");
    const infoBody = $("sheetInfoBody");
    const communityBody = $("sheetCommunityBody");
    const questBody = $("sheetQuestBody");
    const legendBody = $("sheetLegendBody");

    if (meBody) {
      meBody.innerHTML = renderMeContent();
      $("gwMyKnowledgeBtn").onclick = () => window.GridWildKnowledge.open();
      renderAccounts();
      window.GridWildPresence?.bindSettings?.(meBody);
      $("gwPresenceHelp").onclick = () => openHelpDialog($("gwPresenceDialog"));
    }
    if (infoBody) infoBody.innerHTML = renderFieldContent();
    if (communityBody) communityBody.innerHTML = renderCommunityContent();
    if (questBody) questBody.innerHTML = renderQuestContent();
    if (legendBody) {
      legendBody.innerHTML = renderLegendContent();
      legendBody.addEventListener("click", showLayerHelp);
    }

    mirrorCheckbox("togglePoints", "togglePoints_clone");
    mirrorCheckbox("toggleHeat", "toggleHeat_clone");
    mirrorCheckbox("toggleSuperchunkHeat", "toggleSuperchunkHeat_clone");
    mirrorCheckbox("toggleDynamicINat", "toggleDynamicINat_clone");
    mirrorCheckbox("toggleShimmer", "toggleShimmer_clone");
    mirrorCheckbox("toggleFog", "toggleFog_clone");
    mirrorCheckbox("toggleFogSmoothing", "toggleFogSmoothing_clone");
    mirrorCheckbox("toggleGodsEye", "toggleGodsEye_clone");
    mirrorCheckbox("toggleLockLocation", "toggleLockLocation_clone");
    mirrorCheckbox("toggleVerboseConsole", "toggleVerboseConsole_clone");
    mirrorCheckbox("toggleOsmBuildings", "toggleOsmBuildings_clone");
    mirrorCheckbox("toggleSurveyView", "toggleSurveyView_clone");
    mirrorCheckbox("toggleSmartQuestRoute", "toggleSmartQuestRoute_clone");
    window.GridWildField?.bind?.(infoBody);
    mirrorHeatMetricRadios();
    bindHudOptionCloneControls();
    bindBaseMapControls();

    setTimeout(() => {
      if (window.GridWildQuests && questBody) {
        window.GridWildQuests.bindQuestSheetControls(questBody);
      }
      loadINatUserProfileIntoPanel();

      bindRecentINatButton();
      renderRecentINatList();
      renderDraftObservationsList();

      renderFogProgress();

      const tut1 = document.getElementById("gwReplayWelcomeBtn");
      if (tut1) {
        tut1.onclick = () => {
          if (window.GridWildOnboarding) {
            window.GridWildOnboarding.reset();
          }
        };
      }

      const tut2 = document.getElementById("gwReplayTourBtn");
      if (tut2) {
        tut2.onclick = () => {
          if (window.GridWildOnboarding) {
            window.GridWildOnboarding.launchTour();
          }
        };
      }

      buildTaxaCloneChecklist();
      syncCloneControlsFromReal();

      if (typeof window.paintLegendFromHeatFunction === "function") {
        window.paintLegendFromHeatFunction();
      }

      if (typeof window.refreshGridWildHudPanels === "function") {
        window.refreshGridWildHudPanels({ reason: "mobile-init" });
      }

      window.GridWildAchievements?.bindButtons?.(document);
      window.GridWildAchievements?.refreshAchievementSummary?.();

      window.GridWildCharacter?.renderSummary?.();
      window.GridWildCharacter?.bindButtons?.(document);

      window.GridWildStore?.bindButtons?.(document);
      window.GridWildAvatarInspection?.bindButtons?.(document);
      window.GridWildInventory?.bindButtons?.(document);
      window.GridWildProfile?.bindButtons?.(document);
      window.GridWildPlayerInteractions?.bindMessagesSection?.(document);
      if (isGridWildOnlineGameplayReady()) {
        window.GridWildPlayerInteractions?.refresh?.({ quiet: true });
      }

      window.GridWildParty?.bindSheetControls?.(document);
      window.GridWildParty?.refreshMapBeacon?.();
      window.GridWildParty?.handleJoinFromUrl?.();

      if (isGridWildOnlineGameplayReady()) {
        window.GridWildPartyLive?.loadParty?.({ passive: true }).then(() => {
          window.GridWildPartyLive?.refreshPartySheet?.();
        });
      } else {
        window.GridWildPartyLive?.refreshPartySheet?.();
      }

      window.GridWildPlaylists?.bindButtons?.(document);
      window.GridWildPlaylists?.renderSummary?.();
      window.GridWildPlaylists?.handlePlaylistFromUrl?.();

      window.GridWildEconomy?.refreshHud?.();
      // window.GridWildOutfitter?.bind?.(document);

      const clearFogBtn = document.getElementById("gwClearFogCacheBtn");
      if (clearFogBtn) {
        clearFogBtn.onclick = clearExploredSquaresCache;
      }

      if (typeof window.initJumpToGpsControl === "function") {
        window.initJumpToGpsControl();
      }
    }, 50);
  };

  window.addEventListener("gwRecentINatProgress", (e) => {
    updateRecentINatProgressUI(e.detail || {});
  });

  window.refreshGridWildMobileInfo = function refreshGridWildMobileInfo() {
    if (typeof window.paintLegendFromHeatFunction === "function") {
      window.paintLegendFromHeatFunction();
    }

    const infoSheetOpen =
      document.getElementById("sheetInfo")?.classList?.contains("is-open") === true;

    if (typeof window.refreshGridWildHudPanels === "function") {
      window.refreshGridWildHudPanels({
        force: infoSheetOpen,
        reason: infoSheetOpen ? "mobile-info" : "mobile-sync"
      });
    } else if (infoSheetOpen) {
      window.updateHudCenterSummary?.();
      window.updateTopObserversPanel?.();
      window.updateHudCladogram?.();
    }

    buildTaxaCloneChecklist();
    syncCloneControlsFromReal();
  };
})();
