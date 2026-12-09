const { test } = require("node:test");
const { EventTarget, Event, AbortController } = globalThis;
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const sourceUrl = "https://assets.gridwild.com/osm/protomaps/shards/test-build/test.pmtiles";
function fixture() {
  const navigator = { onLine: true },
    window = Object.assign(new EventTarget(), {
      setTimeout,
      clearTimeout,
      crypto: globalThis.crypto
    });
  const document = Object.assign(new EventTarget(), { getElementById: () => null });
  const context = {
    window,
    navigator,
    document,
    URL,
    AbortController,
    CustomEvent: class extends Event {},
    console,
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(read("js/gw-offline-map.js"), context);
  return { api: window.GridWildOfflineMap, window, navigator, document };
}
test("coverage status binds when the map script arrives after local storage finishes loading", async () => {
  const { api, window, document } = fixture();
  window.map = { nodeName: "DIV" }; // Named DOM property before Leaflet loads.
  await api.ready();
  let bindings = 0;
  window.map = {
    on: (type) => {
      assert.equal(type, "moveend");
      bindings++;
    }
  };
  document.dispatchEvent(new Event("DOMContentLoaded"));
  document.dispatchEvent(new Event("DOMContentLoaded"));
  assert.equal(bindings, 1);
});
test("download plans include every tile across the saved area at all supported zoom levels", () => {
  const { api } = fixture();
  const bbox = api.area({ lat: 38.9, lng: -77.03 }),
    tiles = api.plan(bbox, 0, 15);
  const keys = new Set(tiles.map((t) => t.key));
  assert.equal(keys.size, tiles.length);
  for (let z = 0; z <= 15; z++)
    for (const lat of [bbox[1], 38.9, bbox[3]])
      for (const lng of [bbox[0], -77.03, bbox[2]]) {
        const n = 2 ** z,
          x = Math.floor(((lng + 180) / 360) * n),
          y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
        assert(keys.has(`${z}/${x}/${y}`));
      }
  assert(tiles.length < 100);
});
test("quest geometry is buffered on every side rather than just around its representative point", () => {
  const { api } = fixture();
  const bbox = api.area(null, [
    { lat: 38.9, lng: -77.03 },
    { lat: 38.91, lng: -77.02 }
  ]);
  assert(bbox[0] < -77.03 && bbox[1] < 38.9 && bbox[2] > -77.02 && bbox[3] > 38.91);
});
test("large, invalid, polar, and antimeridian areas are rejected before network work", () => {
  const { api } = fixture();
  for (const points of [
    [{ lat: NaN, lng: 0 }],
    [{ lat: 89, lng: 0 }],
    [{ lat: 0, lng: 179.999 }],
    [
      { lat: 38, lng: -77 },
      { lat: 39, lng: -77 }
    ]
  ])
    assert.throws(() => api.area(null, points));
  assert.throws(() => api.plan([-80, 30, -70, 40], 0, 15), /too large/);
  assert.throws(() => api.plan([-77.1, 38.8, -77, 38.9], 0, 20), /Unsupported/);
});
test("download sources are restricted to public GridWild basemap archives", () => {
  const { api } = fixture();
  assert(api.trustedUrl(sourceUrl));
  for (const url of [
    "https://tile.openstreetmap.org/0/0/0.png",
    "https://evil.test/map.pmtiles",
    "https://assets.gridwild.com/photos/private.pmtiles",
    sourceUrl + "?token=secret",
    sourceUrl.replace("https://", "http://"),
    sourceUrl.replace("https://", "https://user:secret@")
  ])
    assert.equal(api.trustedUrl(url), false);
});
test("source choice prefers detail while requiring coverage of the entire saved area", () => {
  const { api } = fixture(),
    bbox = [-77.05, 38.88, -77.01, 38.92];
  const shard = (id, box, maxzoom) => ({ id, bbox: box, url: sourceUrl, minzoom: 0, maxzoom });
  const overview = shard("overview", [-80, 36, -74, 40], 10),
    detail = shard("detail", [-77.1, 38.8, -77, 39], 15),
    partial = shard("partial", [-77.04, 38.89, -77.02, 38.91], 15);
  assert.equal(api.selectSource({ shards: [overview, partial, detail] }, bbox).id, "detail");
  assert.equal(api.selectSource({ shards: [overview, partial] }, bbox).id, "overview");
  assert.throws(() => api.selectSource({ shards: [partial] }, bbox), /whole area/);
});
test("interrupted service and airplane mode use saved maps without depending on account login", () => {
  const { api, window, navigator } = fixture();
  assert.equal(api.preferSaved(), false);
  navigator.onLine = false;
  assert.equal(api.preferSaved(), true);
  navigator.onLine = true;
  window.GridWildConnectivity = { getState: () => ({ status: "limited" }) };
  assert.equal(api.preferSaved(), true);
  window.GridWildConnectivity.getState = () => ({ status: "signin" });
  assert.equal(api.preferSaved(), false);
});
function archiveFixture() {
  let onlineReads = 0;
  const window = {
    GridWildOfflineMap: { readTile: async () => null, preferSaved: () => false },
    crypto: globalThis.crypto
  };
  const context = {
    window,
    gridWildBasemapPMTilesArchives: new Map(),
    normalizeGridWildBasemapUrl: (s) => s,
    loadGridWildBasemapPMTilesCtor: async () =>
      class {
        getZxy() {
          onlineReads++;
          return { data: new Uint8Array([9]).buffer };
        }
        getHeader() {
          onlineReads++;
          return { maxZoom: 15 };
        }
      },
    createGridWildBasemapRangeSource: () => ({}),
    publishGridWildBasemapStatus: () => {},
    describeGridWildBasemapError: String
  };
  const source = read("js/mapinit.js");
  vm.runInNewContext(
    source.slice(
      source.indexOf("function createGridWildBasemapPMTilesArchive("),
      source.indexOf("async function createGridWildBasemapDownloadArchive(")
    ),
    context
  );
  return {
    window,
    archive: context.createGridWildBasemapPMTilesArchive(sourceUrl),
    reads: () => onlineReads
  };
}
test("both map consumers get the saved vector bytes directly without reopening a remote archive", async () => {
  const app = archiveFixture(),
    bytes = new Uint8Array([1, 2, 3]).buffer;
  app.window.GridWildOfflineMap.readTile = async () => ({ data: bytes });
  assert.equal((await app.archive.getZxy(15, 9000, 12000)).data, bytes);
  assert.equal(app.reads(), 0);
});
test("saved empty tiles are distinguished from cache misses and never trigger a provider read", async () => {
  const app = archiveFixture();
  app.window.GridWildOfflineMap.readTile = async () => ({ data: null });
  assert.equal(await app.archive.getZxy(15, 9000, 12000), undefined);
  assert.equal(app.reads(), 0);
});
test("offline misses never attempt network requests; online misses keep the existing archive path", async () => {
  const app = archiveFixture();
  app.window.GridWildOfflineMap.preferSaved = () => true;
  assert.equal(await app.archive.getZxy(15, 9000, 12000), undefined);
  assert.equal(app.reads(), 0);
  app.window.GridWildOfflineMap.preferSaved = () => false;
  assert((await app.archive.getZxy(15, 9000, 12000)).data);
  assert.equal(app.reads(), 1);
});
