const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function overviewFixture() {
  const timers = new Map();
  const elements = new Map();
  const listeners = new Map();
  const calls = [];
  let timerId = 0;
  const source = { ready: false, url: "/first.pmtiles" };
  const emit = (name) => (listeners.get(name) || []).forEach((callback) => callback());
  const element = () => ({
    classList: { toggle() {} },
    addEventListener(name, callback) {
      this[name] = callback;
    }
  });
  const append = (item) => elements.set(item.id, item);
  const document = {
    getElementById: (id) => elements.get(id),
    createElement: element,
    addEventListener() {},
    head: { appendChild: append },
    body: { appendChild: append }
  };
  const timer = (callback) => {
    const id = ++timerId;
    timers.set(id, callback);
    return id;
  };
  class MapFixture {
    constructor() {
      this.center = { lat: 38.91, lng: -77.07 };
      this.zoom = 19;
      this.layers = new Set();
      this.listeners = new Map();
    }
    on(names, callback) {
      names.split(" ").forEach((name) => {
        this.listeners.set(name, [...(this.listeners.get(name) || []), callback]);
      });
    }
    emit(name) {
      (this.listeners.get(name) || []).forEach((callback) => callback());
    }
    getCenter() {
      return this.center;
    }
    getZoom() {
      return this.zoom;
    }
    getBounds() {
      return {};
    }
    setView(center, zoom) {
      this.center = center;
      this.zoom = zoom;
      this.emit("moveend");
    }
    removeLayer(layer) {
      this.layers.delete(layer);
    }
    invalidateSize() {
      this.invalidated = true;
      this.emit("resize");
    }
  }
  const main = new MapFixture();
  const inset = new MapFixture();
  const layer = (properties = {}) => ({
    ...properties,
    addTo(map) {
      map.layers.add(this);
      return this;
    },
    on() {},
    setBounds() {},
    clearLayers() {}
  });
  const L = { map: () => inset, layerGroup: () => layer(), rectangle: () => layer() };
  const window = {
    L,
    map: main,
    setTimeout: timer,
    clearTimeout: (id) => timers.delete(id),
    addEventListener(name, callback) {
      listeners.set(name, [...(listeners.get(name) || []), callback]);
    },
    createGridWildDefaultBaseLayer(options) {
      calls.push(options);
      return layer({
        base: true,
        gridWildBasemapSource: source.ready ? "r2-pmtiles-shard" : "blank",
        gridWildBasemapUrl: source.ready ? source.url : null
      });
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../js/gw-overview-map.js"), "utf8"), {
    window,
    document,
    L,
    map: main,
    setTimeout: timer,
    requestAnimationFrame: timer
  });
  window.GridWildOverviewMap.init();
  const flush = () => {
    for (let count = 0; timers.size; count++) {
      assert(count < 20, "Basemap events must not create a refresh loop");
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach((callback) => callback());
    }
  };
  flush();
  return {
    source,
    main,
    inset,
    calls,
    emit,
    flush,
    elements,
    base: () => [...inset.layers].find((item) => item.base)
  };
}

test("the field minimap replaces its initial placeholder when the basemap becomes available", () => {
  const f = overviewFixture();
  assert.equal(f.base().gridWildBasemapSource, "blank");
  f.source.ready = true;
  f.emit("gridwild:basemapstatuschange");
  f.flush();
  assert.equal(f.base().gridWildBasemapSource, "r2-pmtiles-shard");
  assert.equal(f.base().gridWildBasemapUrl, "/first.pmtiles");
  assert(f.calls.every((options) => options.targetMap === f.inset));
  assert(f.calls.every((options) => options.reportStatus === false));
});

test("repeated status events preserve the loaded layer while a changed source replaces it", () => {
  const f = overviewFixture();
  f.source.ready = true;
  f.emit("gridwild:basemapstatuschange");
  f.flush();
  const original = f.base();
  for (let n = 0; n < 5; n++) f.emit("gridwild:basemapstatuschange");
  f.flush();
  assert.equal(f.base(), original);
  f.source.url = "/second.pmtiles";
  f.emit("gridwild:basemapchange");
  f.flush();
  assert.equal(f.base().gridWildBasemapUrl, "/second.pmtiles");
  assert(!f.inset.layers.has(original));
  assert.equal([...f.inset.layers].filter((item) => item.base).length, 1);
});

test("panning and expanding refresh the basemap for the minimap's own viewport", () => {
  const f = overviewFixture();
  f.main.center = { lat: 38.92, lng: -77.08 };
  f.main.zoom = 16;
  f.main.emit("moveend");
  f.flush();
  assert.deepEqual(f.inset.center, f.main.center);
  assert.equal(f.inset.zoom, 12);
  const before = f.calls.length;
  f.elements.get("gwOverviewShell").click({ target: { closest: () => null } });
  f.flush();
  assert(f.inset.invalidated);
  assert(f.calls.length > before);
});
