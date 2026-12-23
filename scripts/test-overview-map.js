const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { cone, indicator } = require("../js/gw-here-field-map");

test("3D Field Map fixes the origin to the explorer and points to distant camera centers", () => {
  const center = indicator(0, 0, 102, 78);
  assert.equal(center.outside, false);
  assert.equal(center.x, 51);
  assert.equal(center.y, 39);
  for (const [dx, dy, bearing] of [[0, -100, 0], [110, 0, 90], [-50, -50, -45], [0, 100, 180]]) {
    const arrow = indicator(dx, dy, 102, 78);
    assert.ok(arrow.outside);
    assert.ok(arrow.x >= 10 && arrow.x <= 92 && arrow.y >= 10 && arrow.y <= 68);
    assert.equal(arrow.bearing, bearing);
    assert.equal(indicator(dx, dy, 370, 641).outside, false);
  }
});

test("3D cone widens and reaches farther at overview zoom, with bounded radius on phones", () => {
  const shape = (zoom, pitchDeg, span) => {
    const path = cone({ zoom, pitchDeg, fovDeg: 52 }, 78, span);
    const [, x, radius] = path.match(/L-([\d.]+).* A([\d.]+)/);
    return { x: Number(x), radius: Number(radius) };
  };
  const close = shape(2.65, 48), normal = shape(1, 48), far = shape(0.32, 73);
  assert.ok(close.x < normal.x && normal.x < far.x);
  assert.ok(close.radius < normal.radius && normal.radius < far.radius);
  assert.ok(far.radius < 39);
  assert.ok(shape(1, 73).radius < normal.radius);
  assert.ok(shape(1, 48, 195).radius > normal.radius);
});

function overviewFixture() {
  const timers = new Map();
  const elements = new Map();
  const listeners = new Map();
  const calls = [];
  let timerId = 0;
  const source = { ready: false, url: "/first.pmtiles" };
  const emit = (name) => (listeners.get(name) || []).forEach((callback) => callback());
  const element = () => ({
    classList: {
      toggle(name, value) {
        this[name] = value;
      }
    },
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
  const point = (x, y) => ({
    x,
    y,
    subtract: (p) => point(x - p.x, y - p.y),
    divideBy: (n) => point(x / n, y / n)
  });
  class MapFixture {
    constructor() {
      this.center = { lat: 38.91, lng: -77.07 };
      this.zoom = 19;
      this.layers = new Set();
      this.listeners = new Map();
      this.events = [];
    }
    on(names, callback) {
      names.split(" ").forEach((name) => {
        this.listeners.set(name, [...(this.listeners.get(name) || []), callback]);
      });
    }
    emit(name) {
      this.events.push(name);
      (this.listeners.get(name) || []).forEach((callback) => callback());
    }
    fire(name) {
      this.emit(name);
    }
    getPane(name) {
      assert.equal(name, "mapPane");
      return this;
    }
    getSize() {
      return point(390, 844);
    }
    project(center) {
      return point(center.lng * 2 ** this.zoom, -center.lat * 2 ** this.zoom);
    }
    getPixelOrigin() {
      return point(600, 800);
    }
    getCenter() {
      return this.center;
    }
    getZoom() {
      return this.zoom;
    }
    getZoomScale(to, from) {
      return 2 ** (to - from);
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
    clearLayers() {}
  });
  const viewport = { style: {} };
  const L = {
    map: (id, options) => {
      inset.options = options;
      return inset;
    },
    layerGroup: () => layer(),
    DomUtil: {
      create: () => viewport,
      setPosition(target, position) {
        const offset = target.getSize().divideBy(2).subtract(position);
        const origin = target.getPixelOrigin();
        target.center = {
          lng: (origin.x + offset.x) / 2 ** target.zoom,
          lat: -(origin.y + offset.y) / 2 ** target.zoom
        };
      }
    }
  };
  const window = {
    L,
    map: main,
    disableLocationLock() {
      main.unlocked = true;
    },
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
    viewport,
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
  f.inset.emit("click");
  f.flush();
  assert(f.inset.invalidated);
  assert(f.calls.length > before);
});

for (const expanded of [false, true]) {
  test(`dragging the ${expanded ? "expanded" : "inset"} Field Map drives one main-map pan`, () => {
    const { inset, main, viewport, elements, flush } = overviewFixture();
    assert(inset.options.dragging);
    if (expanded) inset.emit("click");
    flush();
    assert(!main.unlocked);

    // A pending main-map frame must not pull the inset back during a gesture.
    main.emit("move");
    main.events.length = 0;
    inset.emit("dragstart");
    assert(main.unlocked);
    const destination = { lat: 38.916513, lng: -77.073071 };
    inset.center = destination;
    flush();
    assert.deepEqual(inset.getCenter(), destination);
    inset.emit("drag");
    flush();
    assert.deepEqual(main.getCenter(), destination);
    assert.equal(viewport.style.width, `${main.getSize().x / 32}px`);
    assert.equal(viewport.style.height, `${main.getSize().y / 32}px`);
    assert.equal(main.getZoom(), 19);
    assert.equal(inset.getZoom(), 14);

    inset.center = { lat: 38.92, lng: -77.08 };
    inset.emit("drag");
    inset.emit("dragend");
    inset.emit("moveend");
    elements.get("gwOverviewShell").click({ target: { closest: () => null } });
    flush();
    assert.deepEqual(main.events, ["movestart", "move", "move", "moveend"]);
    assert.deepEqual(main.getCenter(), inset.getCenter());
    assert.equal(Boolean(elements.get("gwOverviewShell").classList["is-expanded"]), expanded);

    main.setView({ lat: 38.88, lng: -77.04 }, 16);
    flush();
    assert.deepEqual(inset.getCenter(), main.getCenter());
    assert.equal(inset.getZoom(), 12);
    assert.equal(viewport.style.width, `${main.getSize().x / 16}px`);
  });
}
