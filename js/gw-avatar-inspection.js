// -----------------------------------------------------------------------------
// GridWild Avatar Inspection
// Read-only identity panel for the current field look.
// -----------------------------------------------------------------------------

(function () {
  const SLOT_LABELS = [
    ["hat", "Hat / Look"],
    ["title", "Title"],
    ["frame", "Frame"],
    ["trail", "Trail"],
    ["companion", "Companion"]
  ];

  const ARCHETYPE_LABELS = {
    naturalist: "Naturalist",
    bug_hunter: "Bug Hunter",
    birder: "Birder",
    fungus_friend: "Fungus Friend",
    urban_ranger: "Urban Ranger",
    night_moth_seeker: "Night Moth Seeker"
  };

  let currentRoot = null;
  let currentView = { kind: "self" };
  const playerCache = new Map();

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function formatNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number.toLocaleString() : "-";
  }

  function cleanTitle(name) {
    return String(name || "").replace(/^Title:\s*/i, "");
  }

  function archetypeLabel(archetype) {
    const characterDef = window.GridWildCharacter?.ARCHETYPES?.find?.(
      (item) => item.id === archetype
    );
    return characterDef?.label || ARCHETYPE_LABELS[archetype] || "Explorer";
  }

  function equipmentItemsFromRow(row) {
    const catalog = window.GridWildStore?.getCatalog?.() || [];
    const out = {};

    SLOT_LABELS.forEach(([slot]) => {
      const itemId = row?.[slot];
      out[slot] = itemId ? catalog.find((item) => item.id === itemId) || null : null;
    });

    return out;
  }

  function mergePlayerData(previous = {}, next = {}) {
    return {
      ...previous,
      ...next,
      player: {
        ...(previous.player || {}),
        ...(next.player || {})
      },
      equipment: next.equipment === undefined ? previous.equipment : next.equipment,
      stats: {
        ...(previous.stats || {}),
        ...(next.stats || {})
      }
    };
  }

  function hasPlayerStats(data) {
    const stats = data?.stats || {};
    return ["wildpoints", "quests_completed", "parties_joined", "achievements_unlocked"].some(
      (key) => Object.prototype.hasOwnProperty.call(stats, key)
    );
  }

  function avatarStateForPlayer(data = {}) {
    const player = data.player || {};
    const archetype = player.archetype || "naturalist";

    return {
      character: {
        archetype,
        icon: player.icon || "",
        color: player.color || "fern"
      },
      equipped: equipmentItemsFromRow(data.equipment || {}),
      displayName: player.display_name || "Explorer",
      archetypeLabel: archetypeLabel(archetype),
      color: player.color || "fern",
      baseIcon: player.icon || ""
    };
  }

  function injectStyles() {
    window.GridWildStore?.ensureStyles?.();

    if (document.getElementById("gwAvatarInspectionStyles")) return;

    const style = document.createElement("style");
    style.id = "gwAvatarInspectionStyles";
    style.textContent = `
      .gw-avatar-inspection-modal {
        width: min(760px, 96vw);
        max-height: min(820px, 92vh);
        grid-template-rows: auto 1fr auto;
      }

      .gw-avatar-inspection-backdrop {
        z-index: 100004;
      }

      .gw-avatar-inspection-body {
        overflow: auto;
        padding: 14px;
      }

      .gw-avatar-inspection-hero {
        display: grid;
        grid-template-columns: minmax(220px, 0.95fr) minmax(220px, 1.05fr);
        gap: 14px;
        align-items: stretch;
      }

      .gw-avatar-preview-card,
      .gw-avatar-identity-card,
      .gw-avatar-panel-section {
        border-radius: 18px;
        border: 1px solid rgba(215,183,116,0.20);
        background:
          linear-gradient(180deg, rgba(57,48,39,0.92), rgba(34,28,23,0.94));
        box-shadow: 0 6px 18px rgba(0,0,0,0.20);
      }

      .gw-avatar-preview-card {
        overflow: hidden;
        align-self: center;
        border-color: rgba(215,183,116,0.56);
      }

      .gw-field-portrait {
        display: block;
        width: 100%;
        height: auto;
        image-rendering: pixelated;
      }

      .gw-avatar-identity-card {
        padding: 14px;
        overflow-wrap: anywhere;
        display: grid;
        align-content: center;
      }

      .gw-avatar-display-name {
        color: #f4e8cf;
        font-size: 28px;
        line-height: 1.05;
        font-weight: 950;
      }

      .gw-avatar-inspection-kicker {
        margin-top: 7px;
        color: rgba(240,209,138,0.82);
        font-size: 12px;
        font-weight: 900;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }

      .gw-avatar-inspection-desc {
        margin-top: 12px;
        color: rgba(239,230,211,0.68);
        font-size: 13px;
        line-height: 1.42;
      }

      .gw-avatar-panel-section {
        margin-top: 12px;
        padding: 12px;
      }

      .gw-avatar-section-title {
        color: #f0d18a;
        font-size: 13px;
        font-weight: 950;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        margin-bottom: 8px;
      }

      .gw-avatar-equipped-list {
        display: grid;
        gap: 8px;
      }

      .gw-avatar-equipped-row {
        display: grid;
        grid-template-columns: minmax(78px, 0.34fr) minmax(0, 1fr);
        gap: 10px;
        align-items: center;
        padding: 8px 0;
        border-bottom: 1px solid rgba(215,183,116,0.10);
      }

      .gw-avatar-equipped-row:last-child {
        border-bottom: 0;
      }

      .gw-avatar-slot {
        color: rgba(240,209,138,0.76);
        font-size: 11px;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .gw-avatar-item {
        min-width: 0;
        color: #efe6d3;
        font-size: 13px;
        line-height: 1.25;
        font-weight: 850;
      }

      .gw-avatar-item small {
        display: block;
        margin-top: 2px;
        color: rgba(239,230,211,0.56);
        font-size: 11px;
        font-weight: 750;
      }

      .gw-avatar-flair-list {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .gw-avatar-flair {
        border-radius: 999px;
        border: 1px solid rgba(240,209,138,0.24);
        background: rgba(240,209,138,0.08);
        color: #efe6d3;
        padding: 7px 9px;
        font-size: 12px;
        font-weight: 850;
        line-height: 1;
      }

      .gw-player-info-stats {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
      }

      .gw-player-info-stat {
        min-width: 0;
        padding: 10px;
        border-radius: 8px;
        border: 1px solid rgba(215,183,116,0.14);
        background: rgba(255,255,255,0.045);
      }

      .gw-player-info-stat-value {
        color: #f4e8cf;
        font-size: 20px;
        line-height: 1;
        font-weight: 950;
      }

      .gw-player-info-stat-label {
        margin-top: 5px;
        color: rgba(239,230,211,0.58);
        font-size: 10px;
        line-height: 1.2;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .gw-player-info-home-title {
        color: #efe6d3;
        font-size: 15px;
        line-height: 1.25;
        font-weight: 900;
      }

      .gw-player-info-home-meta,
      .gw-player-info-message {
        margin-top: 5px;
        color: rgba(239,230,211,0.62);
        font-size: 12px;
        line-height: 1.4;
      }

      .gw-player-info-message.is-error {
        color: #f0b6a9;
      }

      @media (max-width: 640px) {
        .gw-avatar-inspection-modal {
          width: min(96vw, 520px);
          max-height: 90vh;
        }

        .gw-avatar-inspection-hero {
          grid-template-columns: minmax(0, 1fr);
          gap: 8px;
        }

        .gw-avatar-preview-card {
          width: min(100%, 360px);
          justify-self: center;
          box-sizing: border-box;
        }

        .gw-avatar-display-name {
          font-size: 24px;
        }

        .gw-player-info-stats {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `;

    document.head.appendChild(style);
  }

  function getUnlockedFlair(limit = 8) {
    const defs = window.GridWildAchievements?.DEFINITIONS || [];
    const dbRows = window.__gwState?.playerAchievements;
    let store = {};

    if (Array.isArray(dbRows)) {
      dbRows.forEach((row) => {
        store[row.achievement_id] = { unlocked: !!row.unlocked };
      });
    } else if (window.GridWildAchievements?.getStore) {
      store = window.GridWildAchievements.getStore() || {};
    }

    return defs.filter((def) => store[def.id]?.unlocked).slice(0, limit);
  }

  function renderEquippedRows(equipped, options = {}) {
    return SLOT_LABELS.map(([slot, label]) => {
      const item = equipped?.[slot];
      const name = item?.name ? cleanTitle(item.name) : "None equipped";
      const meta = item
        ? `${item.rarity || "common"} ${slot}`
        : options.emptyMeta || "Open Inventory to change this slot.";

      return `
        <div class="gw-avatar-equipped-row">
          <div class="gw-avatar-slot">${esc(label)}</div>
          <div class="gw-avatar-item">
            ${item?.icon ? `${esc(item.icon)} ` : ""}${esc(name)}
            <small>${esc(meta)}</small>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderFlair(flair) {
    if (!flair.length) {
      return `<div class="gw-muted">No visible achievement flair unlocked yet.</div>`;
    }

    return `
      <div class="gw-avatar-flair-list">
        ${flair
          .map(
            (def) => `
          <span class="gw-avatar-flair">${esc(def.icon || "")} ${esc(def.name)}</span>
        `
          )
          .join("")}
      </div>
    `;
  }

  function renderSelfInto(root) {
    const avatarState = window.GridWildAvatarRenderer?.getAvatarState?.() || {
      character: {},
      equipped: {},
      displayName: "New Wanderer",
      archetypeLabel: "Naturalist",
      color: "fern"
    };

    const equipped = avatarState.equipped || {};
    const flair = getUnlockedFlair();
    const title = cleanTitle(equipped.title?.name);

    root.innerHTML = `
      <div class="gw-store-modal gw-avatar-inspection-modal" role="dialog" aria-modal="true" aria-labelledby="gwAvatarInspectionTitle">
        <div class="gw-store-head">
          <div class="gw-store-title" id="gwAvatarInspectionTitle">My Field Look</div>
          <div class="gw-store-sub">
            Current GridWild identity and equipped cosmetics.
          </div>
        </div>

        <div class="gw-avatar-inspection-body">
          <div class="gw-avatar-inspection-hero">
            <div class="gw-avatar-preview-card">
              ${window.GridWildAvatarRenderer?.renderHtml?.({ size: "large", state: avatarState }) || ""}
            </div>

            <div class="gw-avatar-identity-card">
              <div class="gw-avatar-display-name">${esc(avatarState.displayName)}</div>
              <div class="gw-avatar-inspection-kicker">
                ${title ? esc(title) + " &middot; " : ""}${esc(avatarState.archetypeLabel)}
              </div>
              <div class="gw-avatar-inspection-desc">
                ${esc(avatarState.color || "fern")} field style &middot; ${Number(flair.length || 0).toLocaleString()} visible flair
              </div>
            </div>
          </div>

          <div class="gw-avatar-panel-section">
            <div class="gw-avatar-section-title">Equipped</div>
            <div class="gw-avatar-equipped-list">
              ${renderEquippedRows(equipped)}
            </div>
          </div>

          <div class="gw-avatar-panel-section">
            <div class="gw-avatar-section-title">Flair</div>
            ${renderFlair(flair)}
          </div>
        </div>

        <div class="gw-store-foot">
          <button class="gw-store-action secondary" id="gwAvatarInspectionCloseBtn" type="button">Close</button>
          <button class="gw-store-action" id="gwAvatarInspectionInventoryBtn" type="button">Change Outfit</button>
        </div>
      </div>
    `;

    bindInside(root);
  }

  function renderPlayerInto(root) {
    const data = currentView.data || {};
    const avatarState = avatarStateForPlayer(data);
    const equipped = avatarState.equipped || {};
    const stats = data.stats || {};
    const title = cleanTitle(equipped.title?.name);
    const niche = data.home_niche || null;
    const hasHomeNicheResult = Object.prototype.hasOwnProperty.call(data, "home_niche");
    const nicheName =
      niche?.short_title ||
      niche?.title ||
      (currentView.loading && !hasHomeNicheResult ? "Loading..." : "No home niche selected");
    const nicheMeta = [niche?.theme, niche?.primary_place_label, niche?.niche_type]
      .filter(Boolean)
      .join(" \u00b7 ");

    root.innerHTML = `
      <div class="gw-store-modal gw-avatar-inspection-modal" role="dialog" aria-modal="true" aria-labelledby="gwAvatarInspectionTitle">
        <div class="gw-store-head">
          <div class="gw-store-title" id="gwAvatarInspectionTitle">Player Info</div>
          <div class="gw-store-sub">
            Field identity, home niche, and shared stats.
          </div>
        </div>

        <div class="gw-avatar-inspection-body">
          <div class="gw-avatar-inspection-hero">
            <div class="gw-avatar-preview-card">
              ${window.GridWildAvatarRenderer?.renderHtml?.({ size: "large", state: avatarState }) || ""}
            </div>

            <div class="gw-avatar-identity-card">
              <div class="gw-avatar-display-name">${esc(avatarState.displayName)}</div>
              <div class="gw-avatar-inspection-kicker">
                ${title ? esc(title) + " &middot; " : ""}${esc(avatarState.archetypeLabel)}
              </div>
              <div class="gw-avatar-inspection-desc">
                ${esc(avatarState.color || "fern")} field theme
              </div>
            </div>
          </div>

          ${
            window.GridWildPlayerInteractions?.renderAvatarActionsHtml?.({
              targetPlayerId: currentView.playerId,
              player: data.player,
              presence: data.presence,
              active_party: data.active_party
            }) || ""
          }

          <div class="gw-avatar-panel-section">
            <div class="gw-avatar-section-title">Field Stats</div>
            <div class="gw-player-info-stats">
              <div class="gw-player-info-stat">
                <div class="gw-player-info-stat-value">${currentView.loading ? "..." : formatNumber(stats.wildpoints)}</div>
                <div class="gw-player-info-stat-label">Wildpoints</div>
              </div>
              <div class="gw-player-info-stat">
                <div class="gw-player-info-stat-value">${currentView.loading ? "..." : formatNumber(stats.quests_completed)}</div>
                <div class="gw-player-info-stat-label">Quests Completed</div>
              </div>
              <div class="gw-player-info-stat">
                <div class="gw-player-info-stat-value">${currentView.loading ? "..." : formatNumber(stats.parties_joined)}</div>
                <div class="gw-player-info-stat-label">Parties Joined</div>
              </div>
              <div class="gw-player-info-stat">
                <div class="gw-player-info-stat-value">${currentView.loading ? "..." : formatNumber(stats.achievements_unlocked)}</div>
                <div class="gw-player-info-stat-label">Achievements</div>
              </div>
            </div>
            ${currentView.error ? `<div class="gw-player-info-message is-error">Could not load this player's shared stats.</div>` : ""}
          </div>

          <div class="gw-avatar-panel-section">
            <div class="gw-avatar-section-title">Home Niche</div>
            <div class="gw-player-info-home-title">${esc(nicheName)}</div>
            ${nicheMeta ? `<div class="gw-player-info-home-meta">${esc(nicheMeta)}</div>` : ""}
          </div>

          <div class="gw-avatar-panel-section">
            <div class="gw-avatar-section-title">Equipped</div>
            <div class="gw-avatar-equipped-list">
              ${renderEquippedRows(equipped, { emptyMeta: "Not equipped." })}
            </div>
          </div>
        </div>

        <div class="gw-store-foot">
          <button class="gw-store-action secondary" id="gwAvatarInspectionCloseBtn" type="button">Close</button>
        </div>
      </div>
    `;

    bindInside(root);
  }

  function renderInto(root) {
    if (currentView.kind === "player") {
      renderPlayerInto(root);
      return;
    }

    renderSelfInto(root);
  }

  function close() {
    currentRoot?.remove();
    currentRoot = null;
    currentView = { kind: "self" };
  }

  function openRoot(view) {
    injectStyles();
    document.querySelectorAll(".gw-store-backdrop").forEach((el) => el.remove());

    const root = document.createElement("div");
    root.className = "gw-store-backdrop gw-avatar-inspection-backdrop";
    currentRoot = root;
    currentView = view;

    document.body.appendChild(root);

    root.addEventListener("click", (evt) => {
      if (evt.target === root) close();
    });

    root.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") close();
    });

    renderInto(root);
    root.querySelector("#gwAvatarInspectionCloseBtn")?.focus();
  }

  function open() {
    openRoot({ kind: "self" });
  }

  function openPlayer(playerId, initialData = {}) {
    if (!playerId) return;

    if (String(playerId) === String(window.GridWildAPI?.getPlayerId?.() || "")) {
      open();
      return;
    }

    const cached = playerCache.get(String(playerId)) || {};
    const data = mergePlayerData(cached, initialData);
    // A relationship is viewer-specific. Wait for this account's fresh lookup.
    delete data.friendship;
    delete data.request_id;
    const requestId = `${playerId}:${Date.now()}:${Math.random()}`;

    openRoot({
      kind: "player",
      playerId: String(playerId),
      requestId,
      data,
      loading: !hasPlayerStats(data),
      error: null
    });

    if (!window.GridWildAPI?.getPlayerInfo) {
      currentView.loading = false;
      currentView.error = "Player info is unavailable.";
      refreshOpen();
      return;
    }

    window.GridWildAPI.getPlayerInfo(playerId)
      .then((result) => {
        if (
          currentView.kind !== "player" ||
          currentView.playerId !== String(playerId) ||
          currentView.requestId !== requestId
        )
          return;

        const merged = mergePlayerData(currentView.data, result || {});
        playerCache.set(String(playerId), merged);
        currentView.data = merged;
        currentView.loading = false;
        currentView.error = null;
        refreshOpen();
      })
      .catch((err) => {
        console.warn("Could not load player info:", err);
        if (
          currentView.kind !== "player" ||
          currentView.playerId !== String(playerId) ||
          currentView.requestId !== requestId
        )
          return;

        currentView.loading = false;
        currentView.error = err?.message || "Player info is unavailable.";
        refreshOpen();
      });
  }

  function refreshOpen() {
    if (!currentRoot?.isConnected) return;
    renderInto(currentRoot);
  }

  function bindInside(root) {
    root.querySelector("#gwAvatarInspectionCloseBtn")?.addEventListener("click", close);

    root.querySelector("#gwAvatarInspectionInventoryBtn")?.addEventListener("click", () => {
      close();
      window.GridWildInventory?.open?.();
    });

    if (currentView.kind === "player") {
      const data = currentView.data || {};
      window.GridWildPlayerInteractions?.bindAvatarActions?.(root, {
        targetPlayerId: currentView.playerId,
        friend: data.friendship === undefined ? null : {
          player_id: currentView.playerId, friendship: data.friendship, request_id: data.request_id
        },
        onFriendChange(friendship, requestId) {
          if (currentView.data !== data) return;
          data.friendship = friendship;
          data.request_id = requestId;
          refreshOpen();
        },
        player: data.player,
        presence: data.presence,
        active_party: data.active_party
      });
    }
  }

  function bindButtons(root = document) {
    root
      .querySelectorAll("[data-open-avatar-inspection], #gwOpenAvatarInspectionBtn")
      .forEach((btn) => {
        if (btn.dataset.avatarInspectionBound === "true") return;
        btn.dataset.avatarInspectionBound = "true";
        btn.addEventListener("click", open);
      });
  }

  window.addEventListener("gwEconomyChanged", refreshOpen);
  window.addEventListener("gwCharacterChanged", refreshOpen);
  window.addEventListener("gwAchievementsChanged", refreshOpen);
  window.addEventListener("gwPlayerInteractionsChanged", refreshOpen);
  window.addEventListener("gwAccountChanged", () => {
    playerCache.clear();
    if (currentView.kind === "player") close();
  });

  window.GridWildAvatarInspection = {
    open,
    openPlayer,
    close,
    bindButtons,
    refreshOpen
  };
})();
