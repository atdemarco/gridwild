// Walk at normal zoom, Scout at the widest overview. Modify only the new
// frame so automatic composition never accumulates in the gesture controls.
(function () {
  function smooth(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  }

  function apply(view, zoom, overviewTilt, profile = "walk") {
    if (profile !== "walk" && profile !== "scout") return;
    // Landscape already has a low horizon. Fade back to the unmodified
    // inspection view at close zoom, preserving manual tilt and heading.
    const tall = smooth((view.h / view.w - 1) / 1.05);
    const overview = smooth((1 - zoom) / (1 - 0.32));
    const strength = smooth((1.65 - zoom) / 0.65);
    const scout = profile === "scout" ? 1 : overview;
    const walkingTilt = tall * (13 + 8 * scout) + 3 * scout * (1 - tall);
    // The original camera already adds up to 25 degrees at the widest zoom.
    const desired = walkingTilt + (28 - walkingTilt) * overview;
    const extra = Math.max(0, desired - overviewTilt) * strength;
    const manual = view.pitchDeg - overviewTilt;
    const weight = manual < 48 ? (manual - 16) / 32 : (78 - manual) / 30;
    view.pitchDeg = Math.min(78, view.pitchDeg + extra * Math.max(0, weight));
    // Vistas replay the final pitch using the original overview mechanism.
    view.basePitch = Math.max(16, view.pitchDeg - overviewTilt);
    const anchor = view.targetRatio ?? 0.62;
    const walkingAnchor = anchor + (0.025 - 0.05 * scout) * tall;
    const wideAnchor = Math.min(anchor, 0.54 - 0.05 * scout);
    view.targetRatio = anchor + strength *
      (walkingAnchor + (wideAnchor - walkingAnchor) * overview - anchor);
    // Narrow the field slightly on tall screens without changing the zoom,
    // which controls the data footprint, detail level and explorer size.
    const focalScale = 1 + tall * overview * 0.25;
    if (focalScale !== 1)
      view.fovDeg = Math.atan(Math.tan(view.fovDeg * Math.PI / 360) / focalScale) * 360 / Math.PI;
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { apply };
  else window.GridWildHereFraming = { apply };
})();
