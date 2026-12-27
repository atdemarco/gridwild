// Full-screen Here only. Keep the personal index separate from public heat,
// exploration credit, presence and quest eligibility.
(function () {
  const DWELL = 3000,
    COOLDOWN = 60000,
    MAX_PINS = 16;
  const settings = () => window.GridWildDiscoveryOptions || {};
  const events = [
    "gwRecentINatUpdated",
    "gwINatAuthChanged",
    "gwINatDisconnected",
    "gwAccountChanged",
    "gwHereDiscoveryChanged",
    "online",
    "offline"
  ];

  function add(index, grid, row) {
    if (
      !Number.isFinite(row.lat) ||
      !Number.isFinite(row.lng) ||
      Math.abs(row.lat) > 85.05113 ||
      Math.abs(row.lng) > 180
    )
      return;
    const { ix, iy } = grid.latLngToCell([row.lat, row.lng]);
    const key = grid.cellKey(ix, iy);
    if (!index.has(key)) index.set(key, { ix, iy, key, items: [] });
    index.get(key).items.push(row);
  }

  // Cache the candidates for this patch of ground. Camera-only frames never
  // traverse observation history or read from storage.
  function nearby(index, bounds, grid) {
    const result = [];
    const { minIx, maxIx, minIy, maxIy } = bounds;
    const cx = (minIx + maxIx) / 2,
      cy = (minIy + maxIy) / 2;
    function consider(group) {
      const { ix, iy } = group;
      if (ix < minIx || ix > maxIx || iy < minIy || iy > maxIy) return;
      result.push({ group, d: (ix - cx) ** 2 + (iy - cy) ** 2 });
    }
    // A long observation history may span the whole country. Bound work by
    // the smaller of the visible area and the number of occupied cells.
    if (index.size > (maxIx - minIx + 1) * (maxIy - minIy + 1)) {
      for (let iy = minIy; iy <= maxIy; iy++)
        for (let ix = minIx; ix <= maxIx; ix++) {
          const group = index.get(grid.cellKey(ix, iy));
          if (group) consider(group);
        }
    } else for (const group of index.values()) consider(group);
    return result
      .sort((a, b) => a.d - b.d)
      .slice(0, 96)
      .map((row) => row.group);
  }

  const icons = {
    note: '<path d="M-4 -5h8v10h-8zM-2 -2h4M-2 1h3"/>',
    draft: '<path d="M-5 -3h3l1 -2h3l1 2h2v7h-10z"/><circle r="2.1"/>',
    sighting: '<path d="M-4 3Q-6 -4 5 -5Q5 5 -4 3ZM-5 5L1 -1"/>'
  };
  const colors = { note: "#ffe09a", draft: "#a9dcff", sighting: "#a4ecc0" };

  function create({ openGenus, redraw, close, onHint }) {
    let active = false,
      index = new Map(),
      history = new Map();
    let candidates = [],
      boundsKey,
      pins = [],
      cellKey,
      dwell,
      hint,
      hide,
      generation = 0;
    let lastHint = -Infinity,
      buildFrame,
      updateTimer;
    let hadPins = false;
    const announced = new Set();
    const grid = () => window.GridWildGrid;

    function dismiss() {
      clearTimeout(hide);
      hint?.remove();
      hint = null;
    }
    function leave() {
      generation++;
      clearTimeout(dwell);
      cellKey = null;
      dismiss();
    }
    function gpsCell() {
      const loc = window.__gwLastUserLocation;
      if (
        !loc ||
        !Number.isFinite(loc.accuracyMeters) ||
        loc.accuracyMeters < 0 ||
        loc.accuracyMeters > 40 ||
        !(Date.now() - Date.parse(loc.updatedAt) < 30000)
      )
        return null;
      const cell = grid().currentUserCell();
      return cell && { ...cell, key: grid().cellKey(cell.ix, cell.iy) };
    }
    async function suggest(cell, run) {
      const valid = () =>
        active &&
        run === generation &&
        !document.hidden &&
        settings().hints !== false &&
        gpsCell()?.key === cell.key;
      if (!valid() || !history.size) return;
      try {
        const local = window.GridWildGenusLocal;
        const records = await grid().metadataRecordsForCells([cell]);
        const rows = records.get(cell.key)?.genera;
        if (!rows?.length || !valid()) return;
        await local.ready();
        if (
          !valid() ||
          document.getElementById("gwHereInspect") ||
          document.querySelector("dialog[open], #gwHereNavigation.is-arrived")
        )
          return;
        const area = local.analyze(rows, window.GridWildGenusCodex?.genera || {}, history);
        const genus = area.unseen[0]?.genus;
        if (!genus) return;
        announced.add(cell.key);
        lastHint = Date.now();
        hint = document.createElement("button");
        hint.id = "gwHereHint";
        hint.type = "button";
        hint.innerHTML =
          "<span>Recorded here · Missing from saved sightings</span><strong></strong>";
        hint.querySelector("strong").textContent = genus + " ›";
        hint.onclick = () => {
          dismiss();
          if (valid())
            openGenus(genus, false, { rows, preview: "Your GPS square", current: valid });
        };
        document.body.append(hint);
        hide = setTimeout(dismiss, 10000);
        onHint?.(cell);
      } catch {
        // A missing metadata shard or offline guide must never interrupt a walk.
      }
    }
    function locate() {
      const cell = settings().hints !== false && !document.hidden && history.size && gpsCell();
      if (!cell) return leave();
      if (cell.key === cellKey) return;
      leave();
      cellKey = cell.key;
      if (announced.has(cell.key)) return;
      const run = generation;
      dwell = setTimeout(
        () => suggest(cell, run),
        Math.max(DWELL, lastHint + COOLDOWN - Date.now())
      );
    }

    function clearRecords() {
      if (document.querySelector("#gwHereInspect .gw-my-records")) close();
      index = new Map();
      pins = candidates = [];
      boundsKey = null;
    }
    function rebuild() {
      clearRecords();
      if (settings().markers !== false) {
        for (const row of window.GridWildDraftStorage?.fieldLocations?.() || [])
          add(index, grid(), row);
      }
      const recent = window.GridWildRecentINat;
      if (settings().markers === false && settings().hints === false) return;
      // Only the current account's local, public observation cache. Process
      // long histories in slices and publish a complete comparison together.
      const cache = recent?.getCache?.();
      const rows =
        cache?.player_id && cache.player_id !== window.GridWildAPI?.getPlayerId?.()
          ? []
          : cache?.observations || [];
      const seen = new Map();
      let i = 0;
      function batch() {
        const end = Math.min(i + 512, rows.length);
        for (; i < end; i++) {
          const row = rows[i];
          if (!row) continue;
          const genus = row.gen || row.genus_name;
          if (genus && genus !== "Unknown") seen.set(genus, true);
          if (settings().markers === false || !/^[1-9]\d*$/.test(String(row.id))) continue;
          add(index, grid(), {
            kind: "sighting",
            id: row.id,
            lat: row.lat,
            lng: row.lng,
            date: row.d || row.observed_on,
            label: row.com || row.sci || row.taxon || genus
          });
        }
        if (i < rows.length) buildFrame = requestAnimationFrame(batch);
        else {
          history = seen;
          boundsKey = null;
          locate();
          if (rows.length > 512) redraw(index.size > 0);
        }
      }
      batch();
    }
    function update(event) {
      cancelAnimationFrame(buildFrame);
      clearTimeout(updateTimer);
      leave();
      // Several account and draft notifications can arrive before the
      // rebuild. Remember whether an old pin needs removing across the burst.
      hadPins ||= pins.length > 0;
      clearRecords();
      history.clear();
      if (event?.type === "gwAccountChanged") {
        announced.clear();
        lastHint = -Infinity;
      }
      updateTimer = setTimeout(() => {
        rebuild();
        redraw(hadPins || index.size > 0);
        hadPins = false;
      }, 50);
    }

    function appendRecords(card, key) {
      const group = index.get(key);
      if (!group || settings().markers === false) return;
      const list = document.createElement("div");
      list.className = "gw-my-records";
      const names = { note: "Field note", draft: "Photo draft", sighting: "iNaturalist" };
      let offset = 0;
      function page() {
        for (const item of group.items.slice(offset, offset + 8)) {
          const link = item.kind === "sighting";
          const action = document.createElement(link ? "a" : "button");
          action.textContent = [names[item.kind], String(item.date || "").slice(0, 10), item.label]
            .filter(Boolean)
            .join(" · ");
          if (link) {
            action.href = "https://www.inaturalist.org/observations/" + item.id;
            action.target = "_blank";
            action.rel = "noopener noreferrer";
          } else {
            action.type = "button";
            action.onclick = () => {
              close();
              window.GridWildObservationEditor?.open(item.id);
            };
          }
          list.append(action);
        }
        offset += 8;
        if (offset < group.items.length) {
          const more = document.createElement("button");
          more.textContent = "More records";
          more.onclick = () => {
            more.remove();
            page();
          };
          list.append(more);
        }
      }
      page();
      card.append(list);
    }

    function frame(world, view) {
      if (!active) {
        active = true;
        for (const event of events) window.addEventListener(event, update);
        window.addEventListener("gwDraftStorageChanged", update);
        window.addEventListener("gwUserLocationUpdated", locate);
        window.addEventListener("gwPathOptionsChanged", redraw);
        document.addEventListener("visibilitychange", locate);
        rebuild();
      }
      const b = world.featureRenderBounds;
      const key = [b.minIx, b.minIy, b.maxIx, b.maxIy].join(",");
      if (boundsKey !== key) {
        candidates = nearby(index, b, grid());
        boundsKey = key;
      }
      const options = window.GridWildPaths?.options;
      return {
        appendRecords,
        highlightPath: (feature) =>
          options?.enabled &&
          options.nearby &&
          window.GridWildPathModel?.eligible(feature?.tags || {}, options.streets),
        hit(p) {
          return pins.find((pin) => Math.hypot(p.x - pin.x, p.y - pin.y) <= 15)?.cell;
        },
        render(project, reserve) {
          pins = [];
          if (!active || !candidates.length || settings().markers === false) return "";
          const { w, h, walk } = view;
          const at = (x, y) => project(x, y, world.elevation.zAt(x, y) + 0.05);
          const me = world.player?.cell;
          const player = walk?.point
            ? at(walk.point.ix, walk.point.iy)
            : me && at(me.ix + 0.5, me.iy + 0.5);
          let markup = "";
          for (const group of candidates) {
            const { ix, iy, key, items } = group;
            const ground = at(ix + 0.5, iy + 0.5);
            if (
              ground.depth <= 1.15 ||
              ground.x < 0 ||
              ground.x > w ||
              ground.y < 22 ||
              ground.y > h
            )
              continue;
            const y = ground.y - 14;
            let x = ground.x;
            if (player && Math.abs(x - player.x) < 28 && Math.abs(y - player.y + 20) < 37)
              x = player.x + (x < player.x ? -30 : 30);
            if (x < 12 || x > w - 12 || pins.some((p) => Math.hypot(p.x - x, p.y - y) < 28))
              continue;
            pins.push({ x, y, cell: { ix, iy, key } });
            reserve?.(x, y, 16, 15);
            const kind = items[0].kind,
              color = colors[kind];
            const count =
              items.length > 1
                ? '<circle cx="9" cy="-8" r="6" fill="' +
                  color +
                  '"/><text x="9" y="-5" text-anchor="middle" font-size="8" font-weight="bold" fill="#20180e">' +
                  (items.length > 9 ? "9+" : items.length) +
                  "</text>"
                : "";
            markup +=
              '<g data-field-marker="' +
              kind +
              '" transform="translate(' +
              x.toFixed(1) +
              " " +
              y.toFixed(1) +
              ')">' +
              '<path d="M0 0L' +
              (ground.x - x).toFixed(1) +
              ' 14" stroke="#38281a" stroke-width="2"/>' +
              '<circle r="10" stroke="' +
              color +
              '" stroke-width="1.4" fill="#241a12"/>' +
              '<g fill="none" stroke="' +
              color +
              '" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">' +
              icons[kind] +
              "</g>" +
              count +
              "</g>";
            if (pins.length === MAX_PINS) break;
          }
          return markup;
        }
      };
    }
    function stop() {
      if (!active) return;
      active = false;
      for (const event of events) window.removeEventListener(event, update);
      window.removeEventListener("gwDraftStorageChanged", update);
      window.removeEventListener("gwUserLocationUpdated", locate);
      window.removeEventListener("gwPathOptionsChanged", redraw);
      document.removeEventListener("visibilitychange", locate);
      leave();
      cancelAnimationFrame(buildFrame);
      clearTimeout(updateTimer);
      hadPins = false;
      history.clear();
      clearRecords();
      announced.clear();
      lastHint = -Infinity;
    }
    return { frame, stop, active: () => active };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { create, add, nearby };
  else window.GridWildHereDiscovery = { create };
})();
