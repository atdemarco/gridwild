const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

const release = "https://assets.gridwild.com/previews/gridwild_us_20261213_transport_v002/";
const archive = release + "coarse_pmtiles/regional.pmtiles";
function recentMapFixture(search = "") {
  const entries = new Map();
  let trim;
  const store = {
    match: async (url, options) => {
      const key = options?.ignoreSearch ? [...entries.keys()].find(k => k.split("?")[0] === url) : url;
      return entries.get(key)?.clone();
    },
    put: async (key, value) => entries.set(key, value),
    keys: async () => [...entries.keys()].map(url => ({url})),
    delete: async key => entries.delete(key.url)
  };
  const window = {
    location: { search }, caches: { open: async () => store },
    setTimeout: fn => { trim = fn; return 1; }
  };
  vm.runInNewContext(read("js/gw-map-cache.js"), {
    window, URL, URLSearchParams, AbortController, Response, TextDecoder
  });
  return { window, cache: window.GridWildMapCache, entries, store, trim: () => trim() };
}

const partial = (offset, length, etag = '"one"') => ({
  data: new Uint8Array(length).fill(4).buffer, etag,
  cacheControl: "public, max-age=31536000, immutable",
  verifiedRange: true
});

test("the production CDN hides Content-Range and exposes Content-Length to the browser", () => {
  const { cache } = recentMapFixture();
  const response = { status: 206, type: "cors", headers: new Headers({ "Content-Length": "4" }) };
  assert.ok(cache.exactRange(response, 0, 4));
  assert.ok(!cache.exactRange(response, 0, 5));
  assert.ok(!cache.exactRange({ ...response, status: 200 }, 0, 4));
  assert.ok(!cache.exactRange({ ...response, type: "basic" }, 0, 4));
  response.headers.set("Content-Range", "bytes 0-3/2048");
  assert.ok(cache.exactRange(response, 0, 4));
  assert.ok(!cache.exactRange(response, 1, 4));
});

test("shared map reads isolate canceled callers, offsets, versions and archive ETags", async () => {
  const { cache, entries } = recentMapFixture();
  let reads = 0;
  const source = {
    getKey: () => archive,
    async getBytes(offset, length, signal, tag) {
      reads++;
      assert.equal(signal.aborted, false);
      return partial(offset, length, tag);
    }
  };
  const a = cache.wrap(source), b = cache.wrap(source);
  const cancel = new AbortController();
  const leaving = a.getBytes(0, 4, cancel.signal);
  const staying = b.getBytes(0, 4);
  cancel.abort();
  await assert.rejects(leaving, { name: "AbortError" });
  assert.equal((await staying).data.byteLength, 4);
  assert.equal(entries.size, 1);
  const [one, two] = await Promise.all([a.getBytes(0,4), b.getBytes(0,4)]);
  assert.notEqual(one.data, two.data);
  assert.equal(reads, 1);
  await b.getBytes(0, 4, undefined, '"two"');
  await b.getBytes(1, 4);
  await b.getBytes(1, 5);
  await cache.wrap({ ...source, getKey: () => archive.replace("v002", "v003") }).getBytes(1, 5);
  assert.equal(reads, 5);
});

test("untrusted, incomplete and mutable data stay out of the map cache and failures can retry", async () => {
  const { cache, entries, store } = recentMapFixture();
  for (const url of [archive + "?token=private", archive.replace("assets.", "other."), release + "current.json"]) {
    const other = { getKey: () => url };
    assert.equal(cache.wrap(other), other);
    assert.equal(cache.pinned(url), false);
  }
  assert.equal(recentMapFixture("?gwMapCache=off").cache, undefined);
  let value;
  const reader = cache.wrap({ getKey: () => archive, getBytes: async () => {
    if (!value) throw Error("interrupted");
    return value;
  }});
  await assert.rejects(reader.getBytes(0, 4), /interrupted/);
  for (const override of [{verifiedRange: false}, {etag: null}, {data: new ArrayBuffer(3)},
    {cacheControl: "private, immutable"}, {etag: 'W/"one"'}]) {
    value = { ...partial(0, 4), ...override };
    await reader.getBytes(0, 4);
  }
  assert.equal(entries.size, 0);
  store.match = store.put = async () => { throw Error("No storage"); };
  value = partial(0, 4);
  assert.equal((await reader.getBytes(0, 4)).data.byteLength, 4);
});

test("only pinned, valid overview indexes are reused and older map bytes are evicted first", async () => {
  const { cache, entries, trim } = recentMapFixture();
  const index = release + "coarse_pmtiles/shards_manifest.sizes-v1.json";
  assert.ok(cache.pinned(index));
  const response = async () => Response.json({ shards: [{id: 1}] }, {
    headers: {"Cache-Control": "public, immutable"}
  });
  entries.set(archive + "?gw_bytes=16777216", null);
  entries.set(archive + "?gw_bytes=10485760", null);
  await cache.overview(index, response);
  assert.equal((await cache.overview(index, () => assert.fail("downloaded twice"))).shards[0].id, 1);
  trim();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(entries.size, 2);
  assert.ok(!entries.has(archive + "?gw_bytes=16777216"));
});

function byteRangeFixture(response) {
  const source = read("js/mapinit.js"),
    calls = [];
  const context = {
    window: { Headers: globalThis.Headers },
    normalizeGridWildBasemapUrl: (value) => value,
    gridWildBasemapFetchCacheMode: () => "no-store",
    publishGridWildBasemapStatus: () => {},
    recordGridWildBasemapByteServingFailure: (_url, error) => error,
    fetch: async (_url, options) => {
      calls.push(options);
      return response;
    }
  };
  vm.createContext(context);
  vm.runInContext(
    source.slice(
      source.indexOf("function createGridWildBasemapRangeSource("),
      source.indexOf("function createGridWildBasemapPMTilesArchive(")
    ),
    context
  );
  return {
    source: context.createGridWildBasemapRangeSource("https://assets.gridwild.com/test.pmtiles"),
    calls
  };
}

test("a server's accidental 163 MB full-file response is canceled before reading its body", async () => {
  let canceled = false,
    readBody = false;
  const { source } = byteRangeFixture({
    status: 200,
    headers: new globalThis.Headers({ "Content-Length": "163156608" }),
    body: {
      cancel: async () => {
        canceled = true;
      }
    },
    arrayBuffer: async () => {
      readBody = true;
      throw new Error("Must not read the archive");
    }
  });
  await assert.rejects(source.getBytes(0, 16384), /too much content/);
  assert.equal(canceled, true);
  assert.equal(readBody, false);
});

test("a map read requests only its byte slice and accepts a proper partial response", async () => {
  const { source, calls } = byteRangeFixture({
    status: 206,
    headers: new globalThis.Headers({
      "Content-Length": "16384",
      "Content-Range": "bytes 0-16383/163156608"
    }),
    arrayBuffer: async () => new ArrayBuffer(16384)
  });
  const result = await source.getBytes(0, 16384);
  assert.equal(calls[0].headers.get("Range"), "bytes=0-16383");
  assert.equal(result.data.byteLength, 16384);
});

function basemapSelection() {
  const bounds = ([[south, west], [north, east]]) => ({
    isValid: () => [south, west, north, east].every(Number.isFinite),
    getSouth: () => south,
    getWest: () => west,
    getNorth: () => north,
    getEast: () => east,
    contains: ({ lat, lng }) => lat >= south && lat <= north && lng >= west && lng <= east
  });
  const source = read("js/mapinit.js");
  const context = {
    L: { latLngBounds: bounds },
    URL,
    normalizeGridWildBasemapUrl: (value) => String(value || "").trim(),
    gridWildOsmBasemapOverrideUrlConfig: () => null
  };
  vm.createContext(context);
  vm.runInContext(
    source.slice(
      source.indexOf("function normalizeGridWildBasemapShardBounds("),
      source.indexOf("function loadGridWildBasemapShardManifest(")
    ) +
      source.slice(
        source.indexOf("function chooseGridWildBasemapShard("),
        source.indexOf("function ensureGridWildBasemapShardForView(")
      ),
    context
  );
  const config = JSON.parse(read("config/osm-basemap-shards.mid-atlantic.json"));
  const manifest = context.normalizeGridWildBasemapShardManifest(
    {
      shards: config.shards.map((shard) => ({
        ...shard,
        minzoom: 0,
        maxzoom: shard.maxzoom ?? config.maxzoom,
        file: `${shard.id}.pmtiles`
      }))
    },
    "https://assets.example.test/manifest.json"
  );
  return {
    manifest,
    choose(lat, lng, zoom, sourceManifest = manifest) {
      return context.chooseGridWildBasemapShard(sourceManifest, {
        getCenter: () => ({ lat, lng }),
        getZoom: () => zoom,
        getBounds: () =>
          bounds([
            [lat - 0.002, lng - 0.002],
            [lat + 0.002, lng + 0.002]
          ])
      });
    }
  };
}

test("the regional basemap stays available across the reported x0.42 to x0.71 zoom transition", () => {
  const { choose } = basemapSelection();
  for (const [lat, lng] of [
    [39.07, -76.545],
    [38.98, -76.72],
    [39.4, -76.6]
  ]) {
    for (const zoom of [15.75, 16, 16.25, 16.5, 17, 19, 20]) {
      assert.equal(
        choose(lat, lng, zoom)?.id,
        "dc_va_overview",
        `No basemap at ${lat},${lng},z${zoom}`
      );
    }
  }
});

test("close zooms still prefer a detailed basemap wherever one covers the view", () => {
  const { choose } = basemapSelection();
  for (const zoom of [15.75, 16.5, 19, 20]) {
    assert.equal(choose(38.9113, -77.0767, zoom)?.id, "georgetown_dc");
    assert.equal(choose(38.95, -77.2, zoom)?.id, "dc_beltway");
    assert.equal(choose(37.54, -77.44, zoom)?.id, "central_va_richmond");
  }
});

test("basemap fallback retains geographic bounds and a shard's minimum zoom", () => {
  const { choose, manifest } = basemapSelection();
  assert.equal(choose(40.5, -76.5, 16.5), null);
  const restricted = { shards: [{ ...manifest.shards[0], minzoom: 12 }] };
  assert.equal(choose(39.07, -76.545, 11, restricted), null);
  assert.equal(choose(39.07, -76.545, 16.5, restricted)?.id, "dc_va_overview");
});

function seasonality() {
  const source = read("js/initgrid.js");
  const start = source.indexOf("window.GridWildSeasonalityFilter =");
  const end = source.indexOf("\nfunction getDisplayMetricsForCell", start);
  const window = { __gwFilters: { seasonal: true } };
  class DecemberDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : ["2026-12-05T12:00:00Z"]));
    }
  }
  const context = {
    window,
    Date: DecemberDate,
    hasGridMetricSignal: (m) => Number(m?.count) > 0,
    metricEntropy: () => 0
  };
  vm.createContext(context);
  vm.runInContext(read("js/gw-metrics.js"), context);
  vm.runInContext(source.slice(start, end), context);
  return { window, filter: window.GridWildSeasonalityFilter };
}

test("seasonality wraps the year boundary and excludes out-of-season observations", () => {
  const { filter } = seasonality();
  assert.deepEqual(Array.from(filter.activeMonthIndexes()), [10, 11, 0]);
  for (const observed_on of ["2024-11-01", "2025-12-20", "2026-01-10"]) {
    assert(filter.observationInSeason({ observed_on }));
  }
  assert(!filter.observationInSeason({ observed_on: "2026-07-01" }));
  assert(!filter.observationInSeason({ observed_on: "invalid" }));
});

test("seasonal metrics and genus records can be filtered twice without losing counts", () => {
  const { filter, window } = seasonality();
  const months = [4, 0, 0, 0, 3, 0, 0, 0, 0, 0, 2, 3];
  const metrics = { count: 12, species: 4, genera: 4, observers: 4, month_totals: months };
  const first = filter.metricsForCell(0, 0, metrics);
  assert.equal(first.count, 9);
  assert.equal(filter.metricsForCell(0, 0, first).count, 9);
  const record = {
    genera: [{ genus_id: 1, count: 12, month_counts: months }],
    top_observers: [{ count: 12, species: 4 }]
  };
  const filtered = filter.filterGeneraRecord(record);
  assert.equal(filtered.genera[0].count, 9);
  assert.equal(filter.filterGeneraRecord(filtered).genera[0].count, 9);
  window.__gwFilters.seasonal = false;
  assert.equal(filter.filterGeneraRecord(record), record);
});

function routes() {
  const requests = [];
  const timers = new Map();
  let timerId = 0;
  const window = {
    __gwState: {},
    addEventListener() {},
    setTimeout(callback) {
      const id = ++timerId;
      timers.set(id, callback);
      return id;
    },
    clearTimeout: (id) => timers.delete(id)
  };
  const source = read("js/gw-quest-layer.js").replace(
    "  window.GridWildQuestLayer = {",
    `  window.testRoutes = { fetch: fetchSmartRoute, clear: clearSmartRoute, url: smartRouteUrl,
      controller: () => smartRouteAbort, key: () => smartRouteRequestKey, cacheSize: () => smartRouteCache.size };
      window.GridWildQuestLayer = {`
  );
  vm.runInNewContext(source, {
    window,
    document: { getElementById: () => null },
    AbortController: globalThis.AbortController,
    console: { warn() {} },
    fetch: (url, options) =>
      new Promise((resolve, reject) => requests.push({ url, options, resolve, reject }))
  });
  return { api: window.testRoutes, requests, timers };
}
const origin = { lat: 38.91, lng: -77.07 };
const target = { lat: 38.92, lng: -77.08 };
const abortError = () => Object.assign(new Error("Aborted"), { name: "AbortError" });

test("walking routes use the pedestrian service endpoint", () => {
  const { api } = routes();
  const url = new URL(api.url(origin, target));
  assert.equal(url.hostname, "routing.openstreetmap.de");
  assert(url.pathname.startsWith("/routed-foot/route/v1/driving/"));
});

test("an older canceled route cannot clear the newer request or its timeout controller", async () => {
  const { api, requests } = routes();
  const old = api.fetch("old", origin, target);
  const next = api.fetch("next", origin, target);
  assert(requests[0].options.signal.aborted);
  const controller = api.controller();
  requests[0].reject(abortError());
  await old;
  assert.equal(api.controller(), controller);
  assert.equal(api.key(), "next");
  api.clear({ abort: true });
  assert(requests[1].options.signal.aborted);
  requests[1].reject(abortError());
  await next;
});

test("a late response after routing is canceled cannot cache or display a route", async () => {
  const { api, requests } = routes();
  const operation = api.fetch("route", origin, target);
  api.clear({ abort: true });
  requests[0].resolve({
    ok: true,
    json: async () => ({
      routes: [
        {
          geometry: {
            coordinates: [
              [-77.07, 38.91],
              [-77.08, 38.92]
            ]
          }
        }
      ]
    })
  });
  await operation;
  assert.equal(api.cacheSize(), 0);
  assert.equal(api.controller(), null);
});

test("Start Quest keeps waiting when an early heat update is not ready yet", async () => {
  const source = read("js/gw-hud-action-menu.js");
  const start = source.indexOf("  function waitForQuestGridMemoryReady");
  const end = source.indexOf("\n  function ", start + 20);
  let ready = false;
  const listeners = new Map();
  const window = {
    setTimeout: () => 1,
    clearTimeout() {},
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name) => listeners.delete(name)
  };
  const context = { window, questGridMemoryReady: () => ready };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end) + "\nthis.wait = waitForQuestGridMemoryReady;", context);
  let resolved = false;
  const promise = context.wait().then((value) => {
    resolved = true;
    return value;
  });
  listeners.get("gridwild:heatchange")();
  await Promise.resolve();
  assert(!resolved);
  ready = true;
  listeners.get("gridwild:staticheatloaded")();
  assert.equal(await promise, true);
  assert.equal(listeners.size, 0);
});
