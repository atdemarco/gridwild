// -----------------------------------------------------------------------------
// GridWild Avatar Renderer
// Shared presentation helper for player identity previews.
// -----------------------------------------------------------------------------

(function () {
  const ARCHETYPE_LABELS = {
    naturalist: "Naturalist",
    bug_hunter: "Bug Hunter",
    birder: "Birder",
    fungus_friend: "Fungus Friend",
    urban_ranger: "Urban Ranger",
    night_moth_seeker: "Night Moth Seeker"
  };

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function getAvatarState() {
    const character = window.GridWildCharacter?.load?.() || {};
    const equipped = window.GridWildEconomy?.getEquippedItems?.() || {};
    const archetypeDef = window.GridWildCharacter?.ARCHETYPES?.find?.(
      (a) => a.id === character.archetype
    );

    return {
      character,
      equipped,
      displayName:
        window.__gwState?.player?.display_name || character.displayName || "New Wanderer",
      archetypeLabel: archetypeDef?.label || ARCHETYPE_LABELS[character.archetype] || "Naturalist",
      color: character.color || "fern",
      baseIcon: character.icon || archetypeDef?.icon || ""
    };
  }

  function renderHtml(options = {}) {
    const state = options.state || getAvatarState();
    const small = options.size !== "large";
    const portrait = window.GridWildFieldPortrait?.render(state, small);
    if (!portrait) return esc(state.baseIcon || "🌿");

    const description = [
      state.displayName,
      portrait.name,
      state.archetypeLabel,
      state.color,
      ...(small
        ? [state.equipped?.hat?.name]
        : Object.values(state.equipped || {}).map((item) => item?.name))
    ]
      .filter(Boolean)
      .join(", ");

    return `<img class="${small ? "gw-avatar small" : "gw-field-portrait"}"
      width="${small ? 40 : 96}" height="${small ? 40 : 80}" draggable="false"
      alt="${esc(description)}" src="${portrait.src}">`;
  }

  function render(container, options = {}) {
    if (!container) return null;
    container.innerHTML = renderHtml(options);
    return container.firstElementChild;
  }

  window.GridWildAvatarRenderer = {
    getAvatarState,
    renderHtml,
    render
  };
})();
