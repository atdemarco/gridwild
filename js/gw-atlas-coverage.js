// Read-only coverage for Patches and Paths. A square retained by the Atlas
// never becomes a GPS fix, a draft location or a candidate for quest evidence.
(function () {
  const spatial = window.GridWildAtlasSpatial;
  let revision = 0;
  async function read() {
    const recent = window.GridWildRecentINat;
    await recent?.ready?.();
    const version = revision;
    const cache = recent?.getCache?.();
    const identity = cache?.username ? spatial.identity(cache) : null;
    const valid = () =>
      version === revision && (!identity || spatial.matches(identity, recent.getCache()));
    let index = null;
    let partial = !!cache?.migration;
    if (cache?.atlas_count > (cache.observations?.length || 0) && !partial) {
      if (!identity?.player || !identity.inat) partial = true;
      else {
        try {
          index = await spatial.read(cache, true);
          partial = !index;
        } catch (error) {
          partial = true;
          console.warn("Could not read archived observations for coverage.", error);
        }
      }
    }
    if (!valid()) return null;

    // Reuse the existing ownership checks and confirmed upload receipts. Build
    // the ID set before limiting by geography: a precise fix can be outside
    // the boundary even when the center of its archived square falls inside.
    const points =
      window.GridWildQuestObservations?.getObservations({
        coverage: true,
        compact: true
      }) || [];
    const linked = !!(identity || points.length || window.GridWildINatAuth?.getUsername?.());
    const precise = index && new Set(points.map((row) => Number(row.id)));
    function visitArchived(bounds, visit) {
      if (!index || !valid()) return;
      spatial.visit(index, bounds, (ix, iy, id, day, genus) => {
        if (!precise.has(id)) visit(ix, iy, id, day, genus);
      });
    }
    return { points, linked, partial, visitArchived: index ? visitArchived : null };
  }

  const percent = (data) => {
    if (!data?.total) return "—";
    const value = data.percent * 100;
    const label =
      value > 0 && value < 1 ? "<1" : value < 100 && value > 99 ? ">99" : Math.round(value);
    return (data.sampled ? "≈" : "") + label + "%";
  };
  async function patch(place) {
    const source = await read();
    if (!source) return null;
    const { linked, partial, points, visitArchived } = source;
    const data = linked
      ? window.GridWildPatchLocation.personalCoverage(
          window.GridWildPatches.locationPatches,
          window.GridWildGrid,
          place,
          points,
          visitArchived
        )
      : null;
    const count = data
      ? data.observed.toLocaleString() +
        " of " +
        (data.sampled ? "≈" : "") +
        data.total.toLocaleString() +
        " squares"
      : "";
    let note = !linked
      ? "Link iNaturalist to see your coverage."
      : !count
        ? "No grid squares available for this boundary."
        : partial
          ? "Showing recent sightings only. Older records are unavailable."
          : "Based on your iNaturalist observations on this device.";
    if (place.metadata?.clipped_to_tile || place.metadata?.clipped_group)
      note += " Coverage uses the loaded portion of this boundary.";
    return { data, count, note, partial, linked };
  }

  // Personal data belongs to the live dialog, never the cached public profile.
  const places = new WeakMap();
  async function refresh(node, reset = false) {
    const place = places.get(node);
    if (!place) return;
    if (reset || !node.textContent) {
      node.textContent = "Checking…";
      node.title = "";
    }
    const result = await patch(place);
    if (!result || !node.isConnected || places.get(node) !== place) return;
    node.textContent = result.data
      ? percent(result.data) + " · " + result.count + (result.partial ? " · Recent only" : "")
      : result.note;
    node.title = result.note;
  }
  function bindPatch(root, place) {
    const node = root.querySelector("[data-gw-personal-coverage]");
    if (!node) return;
    places.set(node, place);
    refresh(node);
  }

  function changed(event) {
    revision++;
    const reset = ["gwINatDisconnected", "gwINatAuthChanged", "gwAccountChanged"].includes(
      event.type
    );
    window.dispatchEvent(new CustomEvent("gwAtlasCoverageChanged", { detail: { reset } }));
    document
      .querySelectorAll("[data-gw-personal-coverage]")
      .forEach((node) => refresh(node, reset));
  }
  for (const name of [
    "gwRecentINatUpdated",
    "gwQuestObservationsUpdated",
    "gwINatObservationUploaded",
    "gwINatAuthChanged",
    "gwINatDisconnected",
    "gwAccountChanged",
    "gwDraftObservationsChanged",
    "gwBootstrapReady"
  ])
    window.addEventListener(name, changed);

  window.GridWildAtlasCoverage = Object.freeze({ read, patch, bindPatch, percent });
})();
