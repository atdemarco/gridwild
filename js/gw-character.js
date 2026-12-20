// -----------------------------------------------------------------------------
// GridWild Character Identity
// -----------------------------------------------------------------------------

(function () {
  const STORAGE_KEY = "gw_character_v1";

  const DEFAULT_CHARACTER = {
    displayName: "New Wanderer",
    archetype: "naturalist",
    icon: "🌿",
    color: "fern"
  };

  const ARCHETYPES = [
    { id: "naturalist", label: "Naturalist", icon: "🌿" },
    { id: "bug_hunter", label: "Bug Hunter", icon: "🪲" },
    { id: "birder", label: "Birder", icon: "🐦" },
    { id: "fungus_friend", label: "Fungus Friend", icon: "🍄" },
    { id: "urban_ranger", label: "Urban Ranger", icon: "🏙️" },
    { id: "night_moth_seeker", label: "Night Moth Seeker", icon: "🌙" }
  ];

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const local = raw ? { ...DEFAULT_CHARACTER, ...JSON.parse(raw) } : { ...DEFAULT_CHARACTER };

      const player = window.__gwState?.player || {};

      return {
        ...local,
        displayName: player.display_name || local.displayName,
        archetype: player.archetype || local.archetype,
        icon: player.icon || local.icon,
        color: player.color || local.color
      };
    } catch {
      return { ...DEFAULT_CHARACTER };
    }
  }

  function save(character) {
    const next = { ...DEFAULT_CHARACTER, ...(character || {}) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent("gwCharacterChanged", { detail: next }));
    return next;
  }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function homeNicheBadgeHtml() {
    const home =
      window.GridWildLocalNiches?.getHomeNiche?.() || window.__gwState?.homeNiche || null;
    const title = home?.short_title || home?.title || "";
    if (!title) return "";

    return `
      <div style="
        display:inline-flex;align-items:center;gap:6px;max-width:100%;
        margin-top:7px;padding:4px 7px;border-radius:999px;
        border:1px solid rgba(255,230,111,0.45);
        background:rgba(255,230,111,0.08);
        color:#fff0a1;font-size:10.5px;font-weight:900;
      " title="Home Niche: ${esc(title)}">
        <span style="width:13px;height:13px;display:inline-grid;place-items:center;flex:0 0 auto;">
          <svg viewBox="0 0 24 24" aria-hidden="true" style="width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;">
            <path d="M3 11.5 12 4l9 7.5"></path>
            <path d="M5.5 10.5V20h13v-9.5"></path>
            <path d="M9.5 20v-6h5v6"></path>
          </svg>
        </span>
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          Steward of ${esc(title)}
        </span>
      </div>
    `;
  }

  function renderSummary() {
    const el = document.getElementById("gwCharacterSummaryBody");
    if (!el) return;

    const c = load();
    const archetype = ARCHETYPES.find((a) => a.id === c.archetype) || ARCHETYPES[0];
    const equipped = window.GridWildEconomy?.getEquippedItems?.() || {};

    el.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;">
        ${window.GridWildAvatarRenderer?.renderHtml() || esc(c.icon || archetype.icon)}

        <div style="min-width:0;">
        <div style="font-size:18px;font-weight:950;line-height:1.1;">
            ${esc(window.__gwState?.player?.display_name || c.displayName)}
        </div>

        <div class="gw-muted" style="font-size:12px;margin-top:3px;">
            ${esc(equipped.title?.name?.replace(/^Title:\s*/i, "") || archetype.label)}
            · ${esc(c.color)}
        </div>
        ${homeNicheBadgeHtml()}
        </div>
    </div>

    <div class="gw-list" style="margin-top:12px;">
        <div class="gw-rowline">
        <span>Hat / Look</span>
        <span class="gw-muted">${equipped.hat ? `${esc(equipped.hat.icon)} ${esc(equipped.hat.name)}` : "None equipped"}</span>
        </div>

        <div class="gw-rowline">
        <span>Title</span>
        <span class="gw-muted">${equipped.title ? `${esc(equipped.title.icon)} ${esc(equipped.title.name.replace(/^Title:\\s*/i, ""))}` : "None equipped"}</span>
        </div>

        <div class="gw-rowline">
        <span>Companion</span>
        <span class="gw-muted">${equipped.companion ? `${esc(equipped.companion.icon)} ${esc(equipped.companion.name)}` : "None equipped"}</span>
        </div>

        <div class="gw-rowline">
        <span>Trail</span>
        <span class="gw-muted">${equipped.trail ? `${esc(equipped.trail.icon)} ${esc(equipped.trail.name)}` : "None equipped"}</span>
        </div>

        <div class="gw-rowline">
        <span>Frame</span>
        <span class="gw-muted">${equipped.frame ? `${esc(equipped.frame.icon)} ${esc(equipped.frame.name)}` : "None equipped"}</span>
        </div>
    </div>
    `;
  }

  function openEditor() {
    const c = load();
    const root = document.createElement("div");
    root.className = "gw-quest-modal-backdrop gw-character-modal-backdrop";
    root.innerHTML = `
      <div class="gw-quest-modal gw-character-editor" role="dialog" aria-modal="true" aria-labelledby="gwCharacterTitle">
        <div class="gw-quest-modal-title" id="gwCharacterTitle">Edit Character</div>
        <div class="gw-quest-modal-subtitle">
          Separate from your iNaturalist profile.
        </div>

        <div id="gwCharacterPreview"></div>
        <div class="gw-quest-form">
          <div class="gw-quest-field">
            <label for="gwCharNameInput">Display name</label>
            <input id="gwCharNameInput" value="${esc(c.displayName)}" style="
              width:100%;box-sizing:border-box;border-radius:12px;padding:10px;
              border:1px solid rgba(215,183,116,0.30);
              background:rgba(20,17,15,0.88);color:#efe6d3;font-weight:750;
            ">
          </div>

          <div class="gw-quest-field">
            <label for="gwCharTypeInput">Explorer type</label>
            <select id="gwCharTypeInput">
              ${ARCHETYPES.map(
                (a) => `
                <option value="${esc(a.id)}" ${a.id === c.archetype ? "selected" : ""}>
                  ${esc(a.icon)} ${esc(a.label)}
                </option>
              `
              ).join("")}
            </select>
          </div>

          <div class="gw-quest-field">
            <label for="gwCharIconInput">Satchel icon</label>
            <select id="gwCharIconInput">
              ${["🌿", "🪲", "🐦", "🍄", "🏙️", "🌙", "🦋", "🐝", "🦊", "🧭"]
                .map(
                  (icon) => `
                <option value="${esc(icon)}" ${icon === c.icon ? "selected" : ""}>${esc(icon)}</option>
              `
                )
                .join("")}
            </select>
          </div>

          <div class="gw-quest-field">
            <label for="gwCharColorInput">Color theme</label>
            <select id="gwCharColorInput">
              ${["fern", "moss", "amber", "lichen", "night", "river"]
                .map(
                  (color) => `
                <option value="${esc(color)}" ${color === c.color ? "selected" : ""}>${esc(color)}</option>
              `
                )
                .join("")}
            </select>
          </div>
        </div>

        <div class="gw-quest-actions">
          <button class="gw-quest-btn secondary" id="gwCharCancelBtn">Cancel</button>
          <button class="gw-quest-btn primary" id="gwCharSaveBtn">Save</button>
        </div>
      </div>
    `;

    document.body.appendChild(root);

    root.onclick = (evt) => {
      if (evt.target === root) root.remove();
    };

    root.querySelector("#gwCharCancelBtn").onclick = () => root.remove();

    function readCharacter() {
      const archetype = root.querySelector("#gwCharTypeInput").value;
      const fallback = ARCHETYPES.find((a) => a.id === archetype) || ARCHETYPES[0];
      return {
        displayName: root.querySelector("#gwCharNameInput").value.trim() || "New Wanderer",
        archetype,
        icon: root.querySelector("#gwCharIconInput").value || fallback.icon,
        color: root.querySelector("#gwCharColorInput").value || "fern"
      };
    }

    function previewCharacter() {
      const renderer = window.GridWildAvatarRenderer;
      renderer?.render(root.querySelector("#gwCharacterPreview"), {
        size: "large",
        state: renderer.getAvatarState(readCharacter())
      });
    }

    root.querySelector(".gw-quest-form").addEventListener("change", previewCharacter);
    previewCharacter();

    root.querySelector("#gwCharSaveBtn").onclick = async () => {
      const { displayName, archetype, icon, color } = save(readCharacter());
      try {
        const result = await window.GridWildAPI.updatePlayer({
          display_name: displayName,
          archetype,
          icon,
          color
        });

        window.__gwState = window.__gwState || {};
        window.__gwState.player = result.player;
      } catch (err) {
        console.warn("Could not sync display name:", err);
      }

      root.remove();
      renderSummary();
      window.GridWildPlayerUI?.refreshPlayerUI?.();
      window.refreshUserMarkerAvatar?.();
    };
  }

  function bindButtons(root = document) {
    root.querySelector("#gwEditCharacterBtn")?.addEventListener("click", openEditor);
  }

  window.addEventListener("gwEconomyChanged", () => {
    renderSummary();
  });

  window.GridWildCharacter = {
    load,
    save,
    renderSummary,
    openEditor,
    bindButtons,
    ARCHETYPES
  };
})();
