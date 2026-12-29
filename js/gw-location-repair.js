// Photo locations are immutable inputs. A repair is never another GPS fix.
(function () {
  const store = () => window.GridWildDraftObservations;
  const player = () => window.GridWildAPI?.getPlayerId?.();
  const MAX_SIDE = 180000,
    MAX_SPAN = 240000,
    MAX_DISTANCE = 50;
  const time = (value) => Date.parse(value || "");
  const distance = (a, b) =>
    Math.hypot(
      (a.lat - b.lat) * 111195,
      (a.lng - b.lng) * 111195 * Math.cos(((a.lat + b.lat) * Math.PI) / 360)
    );
  function fix(location, at) {
    if (!Number.isFinite(at) || !store().hasUsableLocation(location)) return null;
    const accuracy = Number(location.accuracyMeters);
    if (!(accuracy > 0 && accuracy <= 40)) return null;
    return { lat: Number(location.lat), lng: Number(location.lng), accuracy, at };
  }

  function eligible(d) {
    return (
      d?.photos?.length &&
      !store().hasUsableLocation(d.location) &&
      d.status !== "uploaded" &&
      !d.handoff?.inatObservationId &&
      !d.handoff?.observationUUID &&
      (!d.handoff?.gridwildPlayerId || d.handoff.gridwildPlayerId === player()) &&
      !window.GridWildObservationOutbox?.isPending?.(d.id)
    );
  }

  // Use recorded GPS time, not the time the draft was saved or uploaded.
  function neighbors(draft, rows) {
    if (!eligible(draft)) return null;
    const at = time(draft.observedAt);
    if (!Number.isFinite(at)) return null;
    const who = player();
    const sources = rows || window.GridWildDraftStorage?.displayRows?.() || store().loadDrafts();
    let before, after;
    // Verified photo uploads still bracket a missing fix after their draft
    // images have been discarded. Only use the original device GPS reading.
    const links = window.GridWildDraftStorage?.uploadReceipts?.() || [];
    for (const d of [...sources, ...links]) {
      if (
        d.id === draft.id ||
        (!d.photos?.length && !window.GridWildDraftStorage?.hasUploadReceipt?.(d.id)) ||
        d.editorSavedAt === null ||
        (d.handoff?.gridwildPlayerId && d.handoff.gridwildPlayerId !== who) ||
        d.location?.source !== "gps"
      )
        continue;
      const observed = time(d.observedAt),
        captured = time(d.location.recordedAt);
      if (
        !Number.isFinite(observed) ||
        Math.abs(captured - observed) > 60000 ||
        Math.abs(observed - at) > MAX_SIDE ||
        Math.abs(captured - at) > MAX_SIDE
      )
        continue;
      const p = fix(d.location, captured);
      if (!p) continue;
      if (observed < at && captured < at && (!before || observed > before.observed))
        before = { ...p, observed };
      if (observed > at && captured > at && (!after || observed < after.observed))
        after = { ...p, observed };
    }
    if (
      !before ||
      !after ||
      after.at - before.at > MAX_SPAN ||
      distance(before, after) > MAX_DISTANCE
    )
      return null;
    return { at, before, after };
  }

  function estimate(pair, route = [], who = player()) {
    if (!pair) return null;
    const { at, before, after } = pair;
    let a = before,
      b = after;
    for (const row of route) {
      if (!who || row.player_id !== who || row.uncertain_gap_after) continue;
      const t = time(row.created_at);
      if (!(before.at < t && t < after.at)) continue;
      const p = fix({ lat: row.lat, lng: row.lng, accuracyMeters: row.accuracy_meters }, t);
      if (!p) continue;
      // A detour between otherwise nearby photos is evidence against the estimate.
      if (distance(p, before) > MAX_DISTANCE || distance(p, after) > MAX_DISTANCE) return null;
      if (t <= at && t > a.at) a = p;
      if (t >= at && t < b.at) b = p;
    }
    if (distance(a, b) > MAX_DISTANCE) return null;
    const f = (at - a.at) / Math.max(1, b.at - a.at);
    const point = { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
    // Cover both supporting fixes' accuracy circles and allow for movement
    // at 2 m/s from the closer time. A walking estimate, not a confidence bound.
    const seconds = Math.min(at - a.at, b.at - at) / 1000;
    const radius = Math.max(10, a.accuracy + distance(a, point), b.accuracy + distance(b, point));
    return {
      ...point,
      accuracyMeters: Math.ceil(radius + 2 * seconds),
      separation: Math.round(distance(before, after)),
      track: a !== before || b !== after,
      at
    };
  }

  // Only consult a known party on explicit review. No history search or
  // location upload. A cold offline phone can use the two saved photos alone.
  async function trackFor(at, who) {
    if (!who) return [];
    const state = window.__gwState || {};
    const snapshots = state.partySnapshotsById || {};
    const party = [
      state.party,
      ...(state.partyHistory || []),
      ...Object.values(snapshots).map((s) => s.party)
    ].find(
      (p) =>
        p?.id &&
        time(p.starts_at || p.created_at) <= at &&
        (time(p.ended_at) >= at || (p.status === "active" && at <= Date.now()))
    );
    if (!party) return [];
    const ownParty = (rows) =>
      (rows || []).filter((p) => p.party_id === party.id && p.player_id === who);
    const cached = ownParty([...(state.partyRoute || []), ...(snapshots[party.id]?.route || [])]);
    if (cached.length || window.navigator?.onLine === false || !window.GridWildAPI?.getPartyRoute)
      return cached;
    let timer;
    try {
      const response = await Promise.race([
        window.GridWildAPI.getPartyRoute(party.id),
        new Promise((resolve) => {
          timer = window.setTimeout(resolve, 2500);
        })
      ]);
      return ownParty(response?.route);
    } catch {
      return [];
    } finally {
      window.clearTimeout(timer);
    }
  }

  function review(draft, proposal) {
    const dialog = document.createElement("dialog");
    dialog.className = "gw-repair";
    dialog.setAttribute("aria-labelledby", "gwRepairTitle");
    dialog.innerHTML = `<h2 id="gwRepairTitle">Repair location?</h2>
      <p></p><div class="gw-repair-map" aria-label="Suggested position and uncertainty radius"></div>
      <strong></strong><p class="gw-repair-explain"></p>
      <p>Only use this estimate if you recognize the spot. Check it in Details before saving or submitting.</p>
      <div class="gw-repair-actions"><button class="gw-obs-btn" autofocus>Keep missing</button>
      <button class="gw-obs-btn primary" data-use-estimate>Use estimate</button></div>`;
    dialog.querySelector("p").textContent =
      new Date(draft.observedAt).toLocaleString() +
      " · " +
      proposal.lat.toFixed(5) +
      ", " +
      proposal.lng.toFixed(5);
    dialog.querySelector("strong").textContent =
      "Estimated uncertainty radius · " + proposal.accuracyMeters + " m";
    dialog.querySelector(".gw-repair-explain").textContent =
      "Your previous and next photo locations are " +
      proposal.separation +
      " m apart. " +
      (proposal.track ? "Your walk track also helped place this point. " : "") +
      "The circle allows for GPS error and time between fixes.";
    document.body.appendChild(dialog);
    let map;
    const stop = () => dialog.close();
    return new Promise((resolve) => {
      dialog.onclose = () => {
        window.removeEventListener("gwAccountChanged", stop);
        map?.remove();
        dialog.remove();
        resolve(dialog.returnValue === "use");
      };
      window.addEventListener("gwAccountChanged", stop);
      dialog.querySelector("button").onclick = stop;
      dialog.querySelector("[data-use-estimate]").onclick = () => dialog.close("use");
      dialog.showModal();
      const host = dialog.querySelector(".gw-repair-map");
      try {
        const L = window.L,
          center = [proposal.lat, proposal.lng];
        map = L.map(host, { zoomControl: false, scrollWheelZoom: false, keyboard: false });
        map.fitBounds(L.latLng(center).toBounds(2 * proposal.accuracyMeters), {
          padding: [12, 12], maxZoom: 19, animate: false
        });
        L.circle(center, {
          radius: proposal.accuracyMeters,
          color: "#705119",
          weight: 2,
          fillColor: "#ffc857",
          fillOpacity: 0.25
        }).addTo(map);
        window.bindGridWildPlanningBasemap?.(map);
        L.circleMarker(center, {
          radius: 6,
          weight: 3,
          color: "#382712",
          fillColor: "#ffda79",
          fillOpacity: 1
        }).addTo(map);
      } catch {
        host.hidden = true;
        dialog.querySelector(".gw-repair-explain").textContent += " Map preview unavailable.";
      }
    });
  }
  window.GridWildLocationRepair = { eligible, neighbors, estimate, trackFor, review };
})();
