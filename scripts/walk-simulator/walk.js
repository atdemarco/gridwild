/* global navigator, location, history, URL, document, localStorage, window, Request, performance */
(function () {
  if (
    !["localhost", "127.0.0.1"].includes(location.hostname) ||
    new URL(document.currentScript.src).pathname !== "/walk.js"
  )
    return;

  // This script runs before GridWild starts. Only this page gets a synthetic
  // geolocation provider. Normal GPS handling, follow lock and geofences run as-is.
  const sites = new Map([
    ["rabaut", { latitude: 38.9263, longitude: -77.03704 }],
    ["midtown", { latitude: 40.758, longitude: -73.9855 }],
    ["central", { latitude: 40.77691, longitude: -73.97044 }],
    ["largo", { latitude: 25.123, longitude: -80.405 }],
    ["desert", { latitude: 32.25, longitude: -111.166 }],
    ["georgetown", { latitude: 38.907, longitude: -77.073 }],
    ["creek", { latitude: 38.9092, longitude: -77.0523 }],
    ["potomac", { latitude: 38.90164, longitude: -77.0605 }],
    ["basin", { latitude: 38.88208, longitude: -77.03655 }],
    ["canal", { latitude: 38.9043, longitude: -77.06275 }],
    ["yosemite", { latitude: 37.7156, longitude: -119.6772 }],
    ["sf", { latitude: 37.801, longitude: -122.418 }],
    ["boulder", { latitude: 40, longitude: -105.3 }],
    ["hawaii", { latitude: 19.82, longitude: -155.47 }],
    ["adak", { latitude: 51.88, longitude: -176.65 }]
  ]);
  const params = new URL(location.href).searchParams;
  const start = sites.get(params.get("walkSite")) || sites.get("rabaut");
  const study = window.GridWildCameraStudy;
  let profile = params.get("lw");
  const compare = study && Object.hasOwn(study.profiles, profile);
  if (compare) window.GridWildPreviewCamera = () => profile;
  if (compare && ["birds","butterfly","leaf","fireflies","songbird","dragonfly","waterfowl","moth"].includes(params.get("ambientDemo")))
    window.GridWildPreviewAmbient = params.get("ambientDemo");
  if (compare && ["naturalist","bug_hunter","birder","fungus_friend","urban_ranger","night_moth_seeker"]
    .includes(params.get("animal"))) window.GridWildPreviewAnimal = params.get("animal");
  const point = { ...start, accuracy: 5 };
  // Optional synthetic terrain for this tab only. Never seed the real DEM cache.
  const national = params.get("terrainUS") === "1";
  const pilot = !national && params.get("terrainPilot") === "1";
  if (national) window.GridWildPreviewTerrain = "us";
  if (pilot) window.GridWildPreviewTerrain = true;
  const hills = !national && !pilot && params.get("hills") === "1";
  // Local visual comparisons only. Leave the system clock and GPS unchanged.
  const conditions = {
    clear: [0, 22, 5, 0, 0, 6, 30000], cloudy: [3, 16, 98, 0, 0, 12, 16000],
    fog: [45, 9, 100, 0, 0, 2, 200], rain: [63, 13, 96, 1.2, 0, 20, 3500],
    snow: [73, -3, 100, 1, .7, 14, 900], windy: [2, 19, 45, 0, 0, 48, 20000],
    storm: [95, 18, 100, 5, 0, 42, 1400], offline: null
  };
  let previewWeather;
  function chooseWeather(name) {
    const values = Object.hasOwn(conditions, name) ? conditions[name] : conditions.clear;
    const [code, tempC, cloud, precipMm, snowCm, windKmh, visibilityM] = values || [];
    previewWeather = { data: values && { time: Date.now(), code, tempC, cloud, precipMm, snowCm,
      windKmh, windDeg: 235, visibilityM } };
  }
  chooseWeather(params.get("weather"));
  window.GridWildPreviewWeather = () => previewWeather;
  window.GridWildSetPreviewWeather = name => {
    chooseWeather(name);
    window.dispatchEvent(new CustomEvent("gwWeatherChange"));
  };
  let previewSky = params.get("sky");
  const skies = new Map([["day", 35], ["sunset", 1], ["twilight", -8], ["night", -25]]);
  if (skies.has(previewSky)) {
    let month;
    if (compare) window.GridWildPreviewMonth = value => {
      month = value || new Date().getMonth()+1;
      delete window.GridWildPreviewAmbient;
      window.GridWildHerePanel?.refresh();
    };
    if (compare && params.has("heatStudy")) window.GridWildPreviewLight = name => {
      if (!skies.has(name)) return;
      previewSky = name;
      window.GridWildHerePanel?.refresh();
    };
    window.GridWildPreviewSky = state => {
      if (month) state.month = month;
      state.sun = { altitudeDeg: skies.get(previewSky), azimuthDeg: 22 };
      state.moon = { altitudeDeg: skies.get(previewSky) <= -8 ? 30 : -28, azimuthDeg: 340 };
      state.moonPhase = 0.68;
    };
  }
  if (hills) {
    let anchor;
    window.GridWildPreviewHeights = origin => {
      anchor ||= origin;
      return (x, y) => 110 + 31 * Math.sin((x - anchor.ix) / 18) -
        26 * Math.cos((y - anchor.iy - 12) / 17);
    };
  }
  let speed = 2,
    serial = 0;
  const watches = new Map();
  // Never let an offline worker cache the simulated shell or its API fixtures.
  Object.defineProperty(navigator, "serviceWorker", { value: undefined });
  const fix = () => ({
    coords: { ...point, heading: null, speed: null, altitude: null, altitudeAccuracy: null },
    timestamp: Date.now()
  });
  Object.defineProperty(navigator, "geolocation", {
    value: {
      getCurrentPosition(callback) {
        window.setTimeout(() => callback(fix()), 0);
      },
      watchPosition(callback) {
        const id = ++serial;
        watches.set(id, callback);
        window.setTimeout(() => watches.get(id)?.(fix()), 0);
        return id;
      },
      clearWatch(id) {
        watches.delete(id);
      }
    }
  });
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, options) => {
    const url = new URL(input.url || input, location.href);
    // The simulator permits no external requests. Provide a small dogleg to
    // make the route visibly distinct from the direct bearing in the demo.
    if (url.origin === "https://routing.openstreetmap.de" &&
        window.GridWildQuestLayer?.getActiveQuest()?.id === "local-walk-quest") {
      const [a, b] = url.pathname.split("/").pop().split(";").map((p) => p.split(",").map(Number));
      const bend = [a[0] + 0.00012, (a[1] + b[1]) / 2];
      return window.Response.json({ routes: [{ geometry: { coordinates: [a, bend, b] } }] });
    }
    if (url.origin !== "https://assets.gridwild.com") return originalFetch(input, options);
    const target = "/map-data" + url.pathname + url.search;
    return originalFetch(input instanceof Request ? new Request(target, input) : target, options);
  };
  localStorage.setItem("gw_onboarded_v1", "1");
  const originalUrl = location.href;
  const initial = new URL(originalUrl);
  initial.searchParams.set("gwLat", point.latitude);
  initial.searchParams.set("gwLng", point.longitude);
  initial.searchParams.set("gwZoom", "19");
  history.replaceState(null, "", initial);
  window.addEventListener("DOMContentLoaded", mount, { once: true });

  function mount() {
    history.replaceState(null, "", originalUrl);
    const map = window.map;
    const dock = document.createElement("aside");
    dock.id = "walkSim";
    dock.setAttribute("aria-label", "Walking simulator");
    dock.innerHTML = `
      <button id="walkToggle" aria-expanded="false" aria-controls="walkPanel">
        <span class="walk-dot"></span>${national ? "Sim. GPS · US" : pilot ? "Sim. GPS · DC pilot" : hills ? "Sim. GPS + hills" : "Simulated GPS"}<span class="walk-caret" aria-hidden="true">⌃</span>
      </button>
      <div id="walkPanel" hidden>
        <output id="walkCoords" aria-live="off"></output>
        <div class="walk-fields">
          <label>Speed<select id="walkSpeed">
            <option value="1">1 m/s</option><option value="2" selected>2 m/s</option>
            <option value="5">5 m/s</option><option value="12">12 m/s</option>
            <option value="30">30 m/s</option>
          </select></label>
          <label>Accuracy<select id="walkAccuracy">
            <option value="2">2 m</option><option value="5" selected>5 m</option>
            <option value="15">15 m</option><option value="30">30 m</option>
            <option value="50">50 m</option><option value="100">100 m</option>
          </select></label>
        </div>
        <div class="walk-pad" aria-label="Walk by holding a direction">
          <button data-go="a" aria-label="Walk west">←</button>
          <button data-go="w" aria-label="Walk north">↑</button>
          <button data-go="s" aria-label="Walk south">↓</button>
          <button data-go="d" aria-label="Walk east">→</button>
        </div>
        <button id="walkQuest" type="button" style="width:100%;min-height:36px">Demo quest</button>
        <button id="walkExplorers" type="button" style="width:100%;min-height:36px">Demo explorers</button>
        <p>Uploads, rewards and live multiplayer off</p>
      </div>
      <div class="walk-row">
        <span id="walkHint">WASD · Arrows</span>
        <button id="walkReset" hidden>Back to start</button>
        <button id="walkPlace" aria-pressed="false" title="Place avatar on map">Place</button>
      </div>`;
    document.body.append(dock);
    const byId = (id) => dock.querySelector("#" + id);
    const toggle = byId("walkToggle"),
      panel = byId("walkPanel"),
      place = byId("walkPlace");
    const coords = byId("walkCoords");
    if (compare) {
      const controls = document.createElement("div");
      controls.id = "walkFraming";
      controls.setAttribute("role", "group");
      controls.setAttribute("aria-label", "3D camera comparison");
      const choices = Object.entries(study.profiles);
      for (const [name, label] of choices) {
        const button = document.createElement("button");
        button.textContent = label;
        button.dataset.profile = name;
        button.setAttribute("aria-pressed", String(name === profile));
        button.onclick = () => {
          if (profile === name) return;
          profile = name;
          const url = new URL(location.href);
          url.searchParams.set("lw", name);
          history.replaceState(null, "", url);
          for (const item of controls.children)
            item.setAttribute("aria-pressed", String(item === button));
          if (window.GridWildHerePanel?.isImmersed()) window.GridWildHerePanel.refresh();
        };
        controls.append(button);
      }
      toggle.after(controls);
      window.addEventListener("keydown", event => {
        if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            params.has("heatStudy") || !/^[123]$/.test(event.key) || event.target.closest?.("input,select,textarea,[contenteditable]") ||
            !window.GridWildHerePanel?.isImmersed()) return;
        controls.children[Number(event.key) - 1].click();
      });
    }
    const surface = map.getContainer();
    function renderPoint() {
      coords.textContent = point.latitude.toFixed(5) + ", " + point.longitude.toFixed(5);
    }
    function emit() {
      renderPoint();
      for (const callback of watches.values()) callback(fix());
    }
    function expand(open) {
      panel.hidden = !open;
      byId("walkReset").hidden = !open;
      byId("walkHint").hidden = open;
      toggle.setAttribute("aria-expanded", String(open));
    }
    let placing = false;
    function setPlacement(on) {
      placing = on;
      surface.classList.toggle("walk-target", on);
      place.setAttribute("aria-pressed", String(on));
      place.textContent = on ? "Cancel" : "Place";
      byId("walkHint").textContent = on ? "Tap the map" : "WASD · Arrows";
      if (on) expand(false);
    }
    toggle.onclick = () => {
      setPlacement(false);
      expand(panel.hidden);
    };
    // The local server omits the real party and presence scripts. Keep the
    // synthetic explorers anchored to where the demo started, even as we walk.
    const demo = byId("walkExplorers");
    let endDemo;
    demo.onclick = () => {
      if (endDemo) return endDemo();
      const party = { id: "simulated-party", status: "active" };
      const rows = [
        ["Ash", "birder", "river", "rain_hat", -1, 1],
        ["Pip", "bug_hunter", "amber", "fern_crown", 1, 1],
        ["Clover", "fungus_friend", "moss", "explorer_cap", 0, 3],
        ["Ivy", "urban_ranger", "lichen", "professor_hat", 0, 3],
        ["Basil", "night_moth_seeker", "night", "moth_hood", 0, 3],
        ["Robin", "naturalist", "river", "spring_ephemeral_cape", 0, 3]
      ].map(([name, archetype, color, hat, x, y], i) => ({
        player_id: "demo-" + i, player: { display_name: name, archetype, color },
        lat: point.latitude + y * 0.00055, lng: point.longitude + x * 0.00030,
        status: "online", visibility: "visible", last_seen_at: new Date().toISOString(),
        active_party: i < 2 ? party : null, equipment: { hat }, heading: 150
      }));
      const previous = window.GridWildAPI.getPlayerInfo;
      const info = id => rows.find(row => row.player_id === id);
      window.GridWildAPI.getPlayerInfo = async id => info(id);
      window.GridWildPartyLive = { getActivePartyId: () => party.id };
      window.GridWildPresence = {
        getNearby: () => rows,
        openNearby: id => window.GridWildAvatarInspection.openPlayer(id, { ...info(id), presence: info(id) })
      };
      endDemo = () => {
        clearTimeout(timer);
        endDemo = null;
        delete window.GridWildPartyLive;
        delete window.GridWildPresence;
        window.GridWildAPI.getPlayerInfo = previous;
        demo.textContent = "Demo explorers";
        window.dispatchEvent(new CustomEvent("gwNearbyPresenceChanged"));
      };
      const timer = setTimeout(endDemo, 120000);
      demo.textContent = "Clear explorers";
      expand(false);
      window.dispatchEvent(new CustomEvent("gwNearbyPresenceChanged"));
    };
    // Disposable guest only. Use normal quest targeting without writing a quest
    // to the server or moving the map camera to the destination.
    byId("walkQuest").onclick = () => {
      const layer = window.GridWildQuestLayer;
      const state = window.__gwState;
      const cell = window.GridWildGrid?.currentUserCell();
      if (!layer || !state || !cell) return;
      const id = "local-walk-quest";
      if (layer.getActiveQuest()?.id === id) {
        layer.clear();
        delete state.activeQuestId;
        state.quests = state.quests.filter((q) => q.id !== id);
        byId("walkQuest").textContent = "Demo quest";
      } else {
        const quest = {
          id, title: "Demo · Neighborhood trees", status: "active",
          description: "Walk north to the marked 9×9 area and photograph a tree. This demo uses a simulated route.",
          player_quests: [{ status: "active" }],
          recipe: {
            targetLocation: "area_9x9", quantity: 1, iconicTaxon: "Plantae",
            target: { ix: cell.ix, iy: cell.iy + 14, radiusCells: 4 }
          }
        };
        state.quests = [...(state.quests || []).filter((q) => q.id !== id), quest];
        layer.embark(quest, { restore: true });
        byId("walkQuest").textContent = "End demo quest";
      }
      expand(false);
    };
    byId("walkSpeed").onchange = (event) => {
      speed = Number(event.target.value);
      event.target.blur();
    };
    byId("walkAccuracy").onchange = (event) => {
      point.accuracy = Number(event.target.value);
      event.target.blur();
      emit();
    };

    // Use elapsed time, normalized diagonals and a bounded GPS update rate.
    // A tap gives a short step. Sleeping tabs never accumulate distance.
    const directions = { w: [0, 1], a: [-1, 0], s: [0, -1], d: [1, 0] };
    const arrows = { arrowup: "w", arrowleft: "a", arrowdown: "s", arrowright: "d" };
    const held = new Map();
    let timer, previous;
    function step(seconds) {
      let x = 0,
        y = 0;
      for (const key of new Set(held.values())) {
        x += directions[key][0];
        y += directions[key][1];
      }
      if (!x && !y) return;
      const degrees = (speed * seconds) / Math.hypot(x, y) / 111320;
      point.longitude =
        ((point.longitude + (x * degrees) / Math.cos((point.latitude * Math.PI) / 180) + 540) %
          360) -
        180;
      point.latitude = Math.max(-85, Math.min(85, point.latitude + y * degrees));
      emit();
    }
    function tick() {
      const now = performance.now();
      step(Math.min((now - previous) / 1000, 0.35));
      previous = now;
    }
    function release(id) {
      if (id === undefined) held.clear();
      else held.delete(id);
      if (!held.size) {
        window.clearInterval(timer);
        timer = null;
      }
    }
    function press(id, direction) {
      if (held.has(id)) return;
      setPlacement(false);
      held.set(id, direction);
      if (!timer) {
        previous = performance.now();
        step(0.2);
        timer = window.setInterval(tick, 180);
      }
    }

    function assumesKeyboardFocus(target, key) {
      return (
        target?.closest?.("input,textarea,select,[contenteditable=true],[role=textbox]") ||
        (target?.closest?.(".gw-tool-wheel") && !Object.hasOwn(directions, key)) ||
        document.querySelector(
          ".gw-sheet.is-open,.gw-quest-modal-backdrop,[aria-modal=true]:not([hidden])"
        )
      );
    }
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          release();
          setPlacement(false);
          expand(false);
          return;
        }
        const key = event.key.toLowerCase();
        if (
          event.ctrlKey ||
          event.altKey ||
          event.metaKey ||
          event.shiftKey ||
          event.isComposing ||
          assumesKeyboardFocus(event.target, key)
        )
          return;
        const dir = arrows[key] || key;
        if (!Object.hasOwn(directions, dir)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) press(event.code || key, dir);
      },
      true
    );
    window.addEventListener(
      "keyup",
      (event) => release(event.code || event.key.toLowerCase()),
      true
    );
    window.addEventListener("blur", () => release());
    document.addEventListener("visibilitychange", () => release());
    document.addEventListener("focusin", (event) => {
      if (assumesKeyboardFocus(event.target)) release();
    });
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!dock.contains(event.target)) {
          release();
          expand(false);
          if (!surface.contains(event.target)) setPlacement(false);
        }
      },
      true
    );
    for (const button of dock.querySelectorAll("[data-go]")) {
      button.onpointerdown = (event) => {
        if (event.button !== 0) return;
        button.setPointerCapture(event.pointerId);
        press(event.pointerId, button.dataset.go);
      };
      button.onpointerup =
        button.onpointercancel =
        button.onlostpointercapture =
          (event) => release(event.pointerId);
      button.onclick = (event) => {
        if (event.detail === 0) {
          press("key", button.dataset.go);
          release("key");
        }
      };
      button.oncontextmenu = (event) => event.preventDefault();
    }

    // Panning to find a site releases GPS lock. Start following the placed
    // explorer again so a switch to 3D doesn't leave the camera behind.
    function followPoint(zoom) {
      map.stop();
      map.setView([point.latitude, point.longitude], zoom, { animate: false });
      window.enableLocationLock?.({ zoom, recenterNow: false });
      // The lock checkbox restores the usual walking zoom when re-enabled.
      if (window.__gwState?.lockToLocation) window.__gwState.lockZoom = zoom;
      emit();
    }

    place.onclick = () => {
      release();
      setPlacement(!placing);
    };
    surface.addEventListener(
      "click",
      (event) => {
        if (!placing || event.target.closest(".leaflet-control")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const target = map.mouseEventToLatLng(event).wrap();
        point.latitude = target.lat;
        point.longitude = target.lng;
        setPlacement(false);
        followPoint(map.getZoom());
      },
      true
    );

    const reset = () => {
      release();
      setPlacement(false);
      expand(false);
      Object.assign(point, start);
      point.accuracy = 5;
      byId("walkAccuracy").value = "5";
      followPoint(19);
    };
    byId("walkReset").onclick = reset;
    for (const id of ["btnCamera", "btnCommunity", "cameraInput"]) {
      const control = document.getElementById(id);
      if (control) {
        control.disabled = true;
        control.title = "Disabled while simulating GPS";
      }
    }
    reset();
    if (national) {
      const status = document.createElement("output");
      coords.after(status);
      const showElevation = () => {
        const elevation = window.GridWildHerePanel?.getVistaScene()?.world?.elevation;
        const message = elevation?.detailed && Number.isFinite(elevation.baseM)
          ? "US terrain · " + Math.round(elevation.baseM) + " m"
          : "Standard terrain";
        if (status.textContent !== message) status.textContent = message;
      };
      toggle.addEventListener("click", showElevation);
      window.setInterval(() => {
        if (!panel.hidden && !document.hidden) showElevation();
      }, 1000);
    }
    if (pilot || national || compare) {
      window.addEventListener("load", async () => {
        const panel = await window.ensureGridWildHerePanelLoaded();
        if (panel && !panel.isImmersed()) document.getElementById("gwHudViewSwitch")?.click();
      }, { once: true });
    }
  }
})();
