// Finished national candidate + real CDN data + disposable mobile Chrome.
// Account requests use the existing local fixture. No uploads or live writes.
const fs = require("node:fs/promises"),
  sync = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  zlib = require("node:zlib");
const { runDuckdb } = require("./refresh-gbif-us");
const { fingerprints, sha, createClient } = require("./publish-us-basemap");
const { GetObjectCommand } = require("@aws-sdk/client-s3");
const replacement = process.argv.includes("--coarse-transport");
const previewIndex = process.argv.indexOf("--app-origin");
const previewOrigin = previewIndex < 0 ? null : new URL(process.argv[previewIndex + 1]).origin;
const productionOrigin = process.argv.includes("--production-origin");
assert(
  !productionOrigin || previewOrigin,
  "Production-origin testing requires candidate files from a preview"
);
if (previewOrigin) {
  const preview = new URL(previewOrigin);
  assert(
    replacement &&
      preview.protocol === "https:" &&
      preview.hostname.endsWith(".netlify.app") &&
      preview.hostname.includes("--"),
    "Only an optimized candidate on a non-production Netlify preview can be tested"
  );
}
const appOrigin = productionOrigin
  ? "https://www.gridwild.com"
  : previewOrigin || "https://www.gridwild.com";
const config = replacement
  ? require("../config/us-biodiversity-coarse-transport.json")
  : require("../config/us-biodiversity-national.json");
const root = path.resolve(".netlify/usa-biodiversity/national", config.build_id),
  output = path.join(
    root,
    "validation",
    ...(previewOrigin ? [new URL(previewOrigin).hostname] : [])
  ),
  base = `https://assets.gridwild.com/previews/${config.build_id}/`;
const sourceRoot = replacement
  ? path.resolve(".netlify/usa-biodiversity/national", config.base_build_id)
  : root;
const sourceBase = replacement
  ? `https://assets.gridwild.com/previews/${config.base_build_id}/`
  : base;
const manifestFile = replacement ? "manifest.sizes-v1.json" : "manifest.json";
const isHeatURL = (url) => url.startsWith(base) || url.startsWith(sourceBase);
const read = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const q = (s) => "'" + String(s).replaceAll("\\", "/").replaceAll("'", "''") + "'";
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitForHeat(expression) {
  const deadline = Date.now() + 120000;
  while (!(await tab.evaluate(expression))) {
    assert(Date.now() < deadline, "Heat did not finish loading within two minutes: " + expression);
    await pause(100);
  }
}
const checks = [],
  requests = [],
  wire = [],
  warnings = [],
  errors = [],
  areas = [];
function check(name, value, details = {}) {
  assert(value, name);
  checks.push({ name, ...details, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
}
const coords = (ix, iy) => ({
  lng: ((((ix + 0.5) * 6.096) / 6378137) * 180) / Math.PI,
  lat: ((2 * Math.atan(Math.exp(((iy + 0.5) * 6.096) / 6378137)) - Math.PI / 2) * 180) / Math.PI
});
const index = (lat, lng) => ({
  ix: Math.floor((((lng * Math.PI) / 180) * 6378137) / 6.096),
  iy: Math.floor((Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 6378137) / 6.096)
});
let tab,
  harness,
  failOnce = null,
  holdFile = null,
  releaseHold = null,
  held = false;
async function boundedFetch(url, options = {}) {
  let last;
  for (let n = 0; n < 3; n++)
    try {
      const r = await fetch(url, { ...options, signal: globalThis.AbortSignal.timeout(45000) });
      assert(r.ok, `${r.status}: ${url}`);
      return r;
    } catch (e) {
      last = e;
      if (n < 2) await pause(1000 * (n + 1));
    }
  throw last;
}
async function pointers() {
  const client = createClient(),
    result = {};
  try {
    for (const key of ["builds/current.json", "osm/protomaps/shards/current.json"]) {
      const r = await client.send(new GetObjectCommand({ Bucket: "gridwild-assets", Key: key }), {
        abortSignal: globalThis.AbortSignal.timeout(30000)
      });
      result[key] = { etag: r.ETag, sha256: sha(await r.Body.transformToByteArray()) };
    }
    return result;
  } finally {
    client.destroy();
  }
}
async function prepare() {
  await fs.mkdir(output, { recursive: true });
  const complete = await read(path.join(root, "complete.json")),
    plan = await read(path.join(root, "plan.json"));
  assert.equal(complete.regions_staged, 2103);
  assert.equal(complete.observations_staged, 56317789);
  const inventory = [];
  for (const name of await fs.readdir(path.join(root, "receipts"))) {
    if (!name.endsWith(".json")) continue;
    const r = await read(path.join(root, "receipts", name));
    assert.equal(r.status, "staged_verified");
    assert.equal(r.source_sha256, plan.source_sha256);
    inventory.push(r);
  }
  const published = inventory.flatMap((r) => r.files),
    reused = [];
  if (replacement) {
    for (const name of await fs.readdir(path.join(sourceRoot, "receipts"))) {
      if (!name.endsWith(".json")) continue;
      const r = await read(path.join(sourceRoot, "receipts", name));
      assert.equal(r.status, "staged_verified");
      assert.equal(r.source_sha256, plan.source_sha256);
      reused.push(...r.files.filter((f) => !f.file.includes("/coarse_pmtiles/")));
    }
  }
  const all = [...published, ...reused],
    catalogNames = replacement
      ? [manifestFile, "coarse_pmtiles/shards_manifest.sizes-v1.json"]
      : [
          "manifest.json",
          "pmtiles/shards_manifest.json",
          "coarse_pmtiles/shards_manifest.json",
          "metadata/regions_manifest.json",
          "observer_dictionary.json"
        ];
  const catalogs = catalogNames.map((file) => ({
    file,
    dir: root,
    url: base + file,
    published: true
  }));
  if (replacement)
    for (const file of [
      "pmtiles/shards_manifest.json",
      "metadata/regions_manifest.json",
      "observer_dictionary.json"
    ])
      catalogs.push({ file, dir: sourceRoot, url: sourceBase + file, published: false });
  const components = { fine: 0, coarse: 0, metadata: 0, dictionaries: 0, catalogs: 0 };
  for (const f of all) {
    const k =
      f.file.endsWith(".pmtiles") && f.file.includes("/coarse_pmtiles/")
        ? "coarse"
        : f.file.endsWith(".pmtiles") && f.file.includes("/pmtiles/")
          ? "fine"
          : f.file.endsWith(".gz")
            ? "metadata"
            : f.file.endsWith("observer_dictionary.json") ||
                f.file.endsWith("metadata_dictionaries.json")
              ? "dictionaries"
              : "catalogs";
    components[k] += f.bytes;
  }
  let newCatalogBytes = 0;
  for (const { file, dir, url, published: isNew } of catalogs) {
    const local = path.join(dir, "catalogs", file),
      bytes = await fs.readFile(local),
      r = await boundedFetch(url, { headers: { Origin: "https://www.gridwild.com" } }),
      remote = Buffer.from(await r.arrayBuffer());
    assert.equal(sha(remote), sha(bytes));
    assert(
      ["*", "https://www.gridwild.com"].includes(r.headers.get("access-control-allow-origin"))
    );
    components.catalogs += bytes.length;
    if (isNew) newCatalogBytes += bytes.length;
    check("national catalog public bytes match local catalog", true, {
      file,
      bytes: bytes.length,
      transfer_encoding: r.headers.get("content-encoding")
    });
  }
  check(
    "all national receipt totals agree with verified analytical baseline",
    inventory.length === 2103 &&
      inventory.reduce((n, r) => n + r.observations, 0) === plan.observations &&
      inventory.reduce((n, r) => n + r.cells, 0) === 37331006
  );
  const metrics = {
    build_id: config.build_id,
    regions: inventory.length,
    observations: plan.observations,
    cells: 37331006,
    objects: all.length + catalogs.length,
    newly_published_bytes: published.reduce((n, f) => n + f.bytes, 0) + newCatalogBytes,
    reused_payload_files: reused.length,
    bytes: Object.values(components).reduce((a, b) => a + b, 0),
    components
  };
  if (replacement) {
    const cat = await read(
      path.join(root, "catalogs/coarse_pmtiles/shards_manifest.sizes-v1.json")
    );
    assert(cat.shards.every((s) => s.pmtiles_bytes > 127));
    assert.equal(cat.total_pmtiles_bytes, components.coarse);
    check("all optimized archive sizes agree with verified upload receipts", true, {
      archives: cat.shards.length,
      bytes: components.coarse
    });
  }
  await fs.writeFile(
    path.join(output, "actual-package.json"),
    JSON.stringify(metrics, null, 2) + "\n"
  );
  const pilot = await read(
    ".netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v004/selection.json"
  );
  const selection = [
    ...pilot.areas.map((a) => ({
      id: a.id,
      name: a.name,
      lat: a.lat,
      lng: a.lng,
      target: a.target
    })),
    { id: "new-york", name: "Central Park, New York", lat: 40.7829, lng: -73.9654 },
    { id: "chicago", name: "Lincoln Park, Chicago", lat: 41.9214, lng: -87.6339 },
    { id: "florida", name: "Orlando, Florida", lat: 28.5383, lng: -81.3792 },
    { id: "rural-kansas", name: "Tallgrass prairie, Kansas", lat: 38.435, lng: -96.558 },
    { id: "remote-alaska", name: "Sparse interior Alaska", region: "-167_99" },
    { id: "aleutian", name: "Sparse Aleutian Islands, east of the date line", region: "200_67" }
  ];
  const sourceHashes = new Set();
  for (const area of selection) {
    const center = area.target || index(area.lat || 0, area.lng || 0),
      region = area.region || `${Math.floor(center.ix / 16384)}_${Math.floor(center.iy / 16384)}`,
      source = path.resolve(".netlify/usa-biodiversity/heat/regions", region),
      receipt = plan.regions.find((r) => r.key === region);
    assert(receipt, area.id + " source region exists");
    for (const file of receipt.source_files) {
      const location = path.join(source, file.name);
      if (sourceHashes.has(location)) continue;
      assert.equal((await fingerprints(location)).sha256, file.sha256);
      sourceHashes.add(location);
    }
    const s = q(path.join(source, "square_summary.parquet")),
      t = q(path.join(source, "square_taxa.parquet")),
      o = q(path.join(source, "square_observers.parquet")),
      d = q(path.join(source, "observer_dictionary.parquet"));
    const chosen = area.target
      ? `WHERE ix=${center.ix} AND iy=${center.iy}`
      : area.region
        ? "LIMIT 1"
        : `ORDER BY pow(ix::DOUBLE-(${center.ix}),2)+pow(iy::DOUBLE-(${center.iy}),2) LIMIT 1`;
    const sql = `SET threads=2;SET memory_limit='512MB';CREATE TEMP VIEW chosen AS SELECT * FROM read_parquet(${s}) ${chosen}; SELECT (SELECT to_json(c) FROM chosen c) AS summary,(SELECT to_json(list(t ORDER BY t.count DESC,t.served_display_name)) FROM read_parquet(${t}) t JOIN chosen c USING(ix,iy)) AS taxa,(SELECT to_json(list(x)) FROM (SELECT o.observer_id,o.count,o.species,d.login FROM read_parquet(${o}) o JOIN chosen c USING(ix,iy) JOIN read_parquet(${d}) d USING(observer_id) ORDER BY o.observer_rank) x) AS observers;`;
    const rows = await runDuckdb(
        process.env.DUCKDB_EXE || "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
        sql,
        output,
        "source-" + area.id
      ),
      row = rows[0];
    const decode = (value) => (typeof value === "string" ? JSON.parse(value) : value);
    const summary = decode(row.summary),
      taxa = decode(row.taxa),
      observers = decode(row.observers) || [];
    assert(summary && taxa.length);
    areas.push({ ...area, region, summary, taxa, observers, ...coords(summary.ix, summary.iy) });
  }
  await fs.writeFile(
    path.join(output, "source-samples.json"),
    JSON.stringify(areas, null, 2) + "\n"
  );
  return metrics;
}
async function browser() {
  harness = require("./test-offline-browser");
  await harness.start();
  await harness.launch();
  await harness.openTab();
  tab = harness.tab;
  const network = new Map();
  tab.on("Network.requestWillBeSent", (e) => network.set(e.requestId, e.request.url));
  tab.on("Network.loadingFinished", (e) => {
    const url = network.get(e.requestId);
    if (url) wire.push({ url, bytes: e.encodedDataLength });
  });
  tab.on("Runtime.consoleAPICalled", (e) => {
    if (["warning", "error"].includes(e.type))
      warnings.push(e.args.map((a) => a.value || a.description).join(" "));
  });
  await tab.rpc("Network.setBlockedURLs", { urls: [] });
  await tab.rpc("Network.setBypassServiceWorker", { bypass: true });
  await tab.rpc("Page.addScriptToEvaluateOnNewDocument", {
    source: "Object.defineProperty(navigator,'serviceWorker',{value:undefined});"
  });
  await harness.browser.rpc("Browser.setPermission", {
    permission: { name: "geolocation" },
    setting: "granted",
    origin: appOrigin
  });
  tab.on("Fetch.requestPaused", async (e) => {
    try {
      const { requestId, request, responseStatusCode, responseHeaders } = e,
        url = new URL(request.url);
      if (responseStatusCode !== undefined) {
        const headers = Object.fromEntries(
          (responseHeaders || []).map((h) => [h.name.toLowerCase(), h.value])
        );
        if (url.pathname.endsWith(".pmtiles")) {
          assert.equal(responseStatusCode, 206);
          assert(headers["content-range"] && headers.etag);
          const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers["content-range"]);
          assert(range, "Archive reads have explicit byte ranges");
          const bytes = Number(range[2]) - Number(range[1]) + 1;
          assert(
            bytes < Number(range[3]) || bytes <= 16384,
            "Large archives are fetched by range; tiny archives can fit in the header read"
          );
        }
        requests.push({
          url: request.url,
          status: responseStatusCode,
          bytes: Number(headers["content-length"]) || 0,
          range: headers["content-range"] || null
        });
        await tab.rpc("Fetch.continueResponse", { requestId });
        return;
      }
      if (url.origin === appOrigin) {
        const appFile = !url.pathname.startsWith("/.netlify/functions/");
        if (previewOrigin && !productionOrigin && appFile) {
          assert.equal(request.method, "GET", "Preview app files are read-only");
          await tab.rpc("Fetch.continueRequest", { requestId, interceptResponse: true });
          return;
        }
        // Exercise the deployed candidate bytes under the existing allowed CDN
        // origin. All account calls stay on the fixture; production is untouched.
        const sourceOrigin = previewOrigin && appFile ? previewOrigin : harness.origin;
        const r = await fetch(sourceOrigin + url.pathname + url.search),
          body = Buffer.from(await r.arrayBuffer());
        await tab.rpc("Fetch.fulfillRequest", {
          requestId,
          responseCode: r.status,
          responseHeaders: [
            {
              name: "Content-Type",
              value: r.headers.get("content-type") || "application/octet-stream"
            },
            { name: "Cache-Control", value: "no-store" }
          ],
          body: body.toString("base64")
        });
        return;
      }
      if (
        url.origin === "https://assets.gridwild.com" &&
        (isHeatURL(request.url) || url.pathname.startsWith("/osm/protomaps/"))
      ) {
        assert(["GET", "HEAD", "OPTIONS"].includes(request.method));
        const file = isHeatURL(request.url) ? request.url : null;
        if (file && file === failOnce) {
          failOnce = null;
          requests.push({ url: request.url, status: 503, bytes: 0, injected: true });
          await tab.rpc("Fetch.fulfillRequest", {
            requestId,
            responseCode: 503,
            responseHeaders: [{ name: "Access-Control-Allow-Origin", value: "*" }],
            body: ""
          });
          return;
        }
        if (file && file === holdFile && !held) {
          held = true;
          await new Promise((resolve) => {
            releaseHold = resolve;
          });
        }
        await tab.rpc("Fetch.continueRequest", { requestId, interceptResponse: true });
        return;
      }
      await tab.rpc("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" });
    } catch (error) {
      if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.stack);
      await tab
        .rpc("Fetch.failRequest", { requestId: e.requestId, errorReason: "Failed" })
        .catch(() => {});
    }
  });
  await tab.rpc("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
  const basemap = await read("assets/osm_basemap/usa-20261208/release/manifest.json"),
    url = new URL(appOrigin);
  for (const [key, value] of Object.entries({
    ...(!previewOrigin
      ? { gwAssetManifest: base + manifestFile, gwBasemapManifest: basemap.manifest.url }
      : {}),
    gwLat: areas[0].lat,
    gwLng: areas[0].lng,
    gwZoom: 14
  }))
    url.searchParams.set(key, String(value));
  await tab.rpc("Page.navigate", { url: url.href });
  await harness.waitFor(
    "!!window.GridWildOnline&&typeof window.startGridWildOnlineBootstrap==='function'&&typeof map!=='undefined'"
  );
  await tab.evaluate("startGridWildOnlineBootstrap({force:true})");
  await harness.waitFor("GridWildOnline.isReady()");
  await tab.evaluate("GridWildConnectivity.check('connection-check')");
  await tab.evaluate(
    "window.__gwState.showFog=false;window.__gwState.activeLens='classic';window.__gwFilters.iconicTaxa=[];window.__gwFilters.seasonal=false;GridWildOsmBasemap.retry('national-validation');true"
  );
  check(
    "browser pins the finished national candidate",
    (await tab.evaluate("GridWildAssets.loadManifest()")).build_id === config.build_id
  );
  for (const area of areas) {
    const s = area.summary,
      before = requests.length,
      start = Date.now(),
      zooms = [];
    for (const zoom of [11, 14, 19]) {
      const requestStart = requests.length,
        zoomStart = Date.now();
      const began = await tab.evaluate(
          `(()=>{map.setView([${area.lat},${area.lng}],${zoom},{animate:false});forceGridWildHeatRender();return Date.now();})()`
        ),
        key = zoom === 19 ? "pmtiles" : "coarsePMTiles";
      try {
        await waitForHeat(
          `(()=>{const r=getGridWildHeatDataStats().${key}?.lastRender;return r?.at>=${began}&&r.painted>0&&r.pendingTiles===0&&r.deferredTiles===0;})()`
        );
      } catch (error) {
        console.log(
          JSON.stringify({
            area: area.id,
            zoom,
            stats: await tab.evaluate("getGridWildHeatDataStats()")
          })
        );
        throw error;
      }
      await harness.waitFor(
        "GridWildOsmBasemap.status().ready&&!GridWildOsmBasemap.status().lastError"
      );
      await harness.waitFor(
        `(()=>{for(const c of document.querySelectorAll('#map canvas.leaflet-tile')){if(!c.width||!c.height||!c.classList.contains('leaflet-tile-loaded'))continue;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const colors=new Set();for(let i=0;i<d.length;i+=64)if(d[i+3])colors.add(d[i]+','+d[i+1]+','+d[i+2]);if(colors.size>=${area.region ? 1 : 2})return true;}return false;})()`
      );
      // Featureless land or water at close zoom can legitimately be one color.
      const traffic = requests.slice(requestStart).filter((r) => isHeatURL(r.url));
      zooms.push({
        zoom,
        seconds: (Date.now() - zoomStart) / 1000,
        heat_requests: traffic.length,
        response_bytes: traffic.reduce((n, r) => n + r.bytes, 0),
        largest_range_bytes: Math.max(0, ...traffic.filter((r) => r.range).map((r) => r.bytes))
      });
      check("basemap and heat both render at current location and zoom", true, {
        area: area.id,
        zoom
      });
      if (replacement && zoom !== 19) {
        const r = await tab.evaluate("getGridWildHeatDataStats().coarsePMTiles.lastRender");
        assert.deepEqual(r.transportZooms, [
          require("./coarse-transport-layout").ZOOM_BY_BIN[r.binSize]
        ]);
      }
    }
    await harness.waitFor(`!!window.__gwFineHeatRuntimeMetrics?.get('${s.ix},${s.iy}')`);
    const metric = await tab.evaluate(`window.__gwFineHeatRuntimeMetrics.get('${s.ix},${s.iy}')`);
    check("fine vector count matches independent Parquet source", metric.count === s.count, {
      area: area.id,
      count: s.count
    });
    const record = await tab.evaluate(`getSquareGeneraRecord(${s.ix},${s.iy})`);
    assert(record);
    assert.equal(record.count, s.count);
    assert.equal(record.n_genera, s.n_genera);
    assert.equal(record.n_observers, s.n_observers);
    const canonical = (rows) =>
      rows
        .map((r) => ({
          name: r.served_display_name,
          count: r.count,
          months:
            r.month_counts ||
            Array.from(
              { length: 12 },
              (_, i) => Number(r["m" + String(i + 1).padStart(2, "0")]) || 0
            ),
          unknown: r.unknown_date_count ?? r.m00,
          last: String(r.last_observed || "").slice(0, 10)
        }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.count - b.count);
    assert.deepEqual(canonical(record.genera), canonical(area.taxa));
    for (const observer of record.top_observers || []) {
      const source = area.observers.find((o) => o.observer_id === observer.observer_id);
      assert(source);
      assert.equal(observer.count, source.count);
      assert.equal(
        await tab.evaluate(`window.__gwObserverDict?.[${observer.observer_id}]?.login`),
        source.login
      );
    }
    check("organism names, monthly totals, unknown dates and attribution match source", true, {
      area: area.id,
      taxa: record.genera.length,
      observers: record.top_observers?.length || 0
    });
    const metadataRequests = () =>
        requests.filter((r) => isHeatURL(r.url) && !r.url.endsWith(".pmtiles")).length,
      n = metadataRequests();
    await tab.evaluate(`getSquareGeneraRecord(${s.ix},${s.iy})`);
    check("warm details reuse the metadata cache", metadataRequests() === n, { area: area.id });
    const iconic = record.genera[0].iconic_taxon_name;
    const began = await tab.evaluate(
      `window.__gwFilters.iconicTaxa=[${JSON.stringify(iconic)}];forceGridWildHeatRender();Date.now()`
    );
    await harness.waitFor(
      `getGridWildHeatDataStats().render.last?.at>=${began}&&getGridWildHeatDataStats().render.last.status==='metadata-filter-painted'&&getGridWildHeatDataStats().render.last.painted>0`
    );
    check("organism filter renders from national metadata", true, { area: area.id, iconic });
    await tab.evaluate("window.__gwFilters.iconicTaxa=[];forceGridWildHeatRender();true");
    await fs.writeFile(
      path.join(output, area.id + ".png"),
      Buffer.from((await tab.rpc("Page.captureScreenshot", { format: "png" })).data, "base64")
    );
    const traffic = requests.slice(before).filter((r) => isHeatURL(r.url));
    area.browser = {
      seconds: (Date.now() - start) / 1000,
      heat_requests: traffic.length,
      response_bytes: traffic.reduce((n, r) => n + r.bytes, 0),
      zooms
    };
    console.log(JSON.stringify({ stage: "national-area-passed", area: area.id, ...area.browser }));
  }
  const first = areas[0].summary;
  const back = await tab.evaluate(`getSquareGeneraRecord(${first.ix},${first.iy})`);
  assert.equal(back.count, first.count);
  check("returning across regions keeps correct dictionary bindings", true);
  check(
    "empty offshore cell returns no invented data",
    (await tab.evaluate("getSquareGeneraRecord(0,0)")) === null
  );
  check(
    "national compact contract prevents bulk CSV and legacy detail fallback",
    (await tab.evaluate(
      '(async()=>await GridWildAssets.assetUrl("heat")===null&&await GridWildAssets.superchunkUrl(1,1)===null)()'
    )) &&
      !requests.some(
        (r) => r.url.includes("dc_heat.csv") || r.url.includes("square_genera_superchunks")
      )
  );
  const metadataURL = requests.find(
    (r) => r.url.includes("regions/-168_86/metadata/shards/") && r.status === 200
  )?.url;
  assert(metadataURL, "Anchorage metadata loaded");
  const payload = JSON.parse(
      zlib.gunzipSync(Buffer.from(await (await boundedFetch(metadataURL)).arrayBuffer()))
    ),
    pair = [
      payload.cells[0],
      payload.cells.find(
        (c) =>
          Math.floor(c[0] / 256) !== Math.floor(payload.cells[0][0] / 256) ||
          Math.floor(c[1] / 256) !== Math.floor(payload.cells[0][1] / 256)
      )
    ];
  if (pair[1]) {
    const file = metadataURL,
      load = `Promise.all([getSquareGeneraRecord(${pair[0][0]},${pair[0][1]}),getSquareGeneraRecord(${pair[1][0]},${pair[1][1]})])`;
    await tab.evaluate("resetGridWildMetadataShards();true");
    let n = requests.filter((r) => r.url === metadataURL).length;
    const result = await tab.evaluate(load);
    assert.equal(result[0].count, pair[0][2]);
    assert.equal(result[1].count, pair[1][2]);
    check(
      "concurrent cross-piece lookups share one national bundle download",
      requests.filter((r) => r.url === metadataURL).length - n === 1
    );
    await tab.evaluate("resetGridWildMetadataShards();true");
    failOnce = file;
    const outcome = await tab.evaluate(
      `loadMetadataGeneraChunk(${pair[0][0]},${pair[0][1]}).then(()=>false,()=>true)`
    );
    assert(outcome);
    assert.equal((await tab.evaluate(load))[0].count, pair[0][2]);
    check("a failed national metadata download can retry", true);
    await tab.evaluate("resetGridWildMetadataShards();true");
    holdFile = file;
    held = false;
    releaseHold = null;
    await tab.evaluate(
      `window.__nationalResetProbe=loadMetadataGeneraChunk(${pair[0][0]},${pair[0][1]});true`
    );
    for (let i = 0; !releaseHold; i++) {
      assert(i < 200);
      await pause(50);
    }
    await tab.evaluate("resetGridWildMetadataShards();true");
    const fresh = await tab.evaluate(load);
    assert.equal(fresh[0].count, pair[0][2]);
    releaseHold();
    releaseHold = null;
    assert.equal(await tab.evaluate("window.__nationalResetProbe"), null);
    holdFile = null;
    check("late metadata response cannot overwrite reset caches", true);
  }
  const s = areas[0];
  await tab.evaluate(`map.setView([${s.lat},${s.lng}],19,{animate:false});true`);
  for (const lens of ["dominantlife", "seasonalpulse"]) {
    await tab.evaluate(
      `document.querySelector('.gw-lens-card[data-lens=${lens}]').click();forceGridWildHeatRender();true`
    );
    await harness.waitFor("getGridWildHeatDataStats().render.last?.painted>0");
    check("analytical lens works with national data", true, { lens });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(tab.errors, []);
  check("browser has no JavaScript or interception exceptions", true);
}
async function main() {
  await fs.mkdir(output, { recursive: true });
  const before = await pointers();
  assert.deepEqual(before, await read(path.join(root, "live-pointers-after.json")));
  let failure;
  try {
    const metrics = await prepare();
    await browser();
    const after = await pointers();
    assert.deepEqual(after, before);
    check("both production pointers remained unchanged", true);
    const heat = requests.filter((r) => isHeatURL(r.url));
    const report = {
      build_id: config.build_id,
      manifest_url: base + manifestFile,
      reused_asset_base: replacement ? sourceBase : null,
      passed: true,
      completed_at: new Date().toISOString(),
      mobile: { width: 390, height: 844 },
      candidate_app_local: !previewOrigin,
      app_origin: appOrigin,
      candidate_app_preview_source: previewOrigin,
      production_origin_simulated: productionOrigin,
      default_release_configuration: !!previewOrigin,
      candidate_data_real_cdn: true,
      account_backend_fixture: true,
      live_changed: false,
      metrics,
      checks,
      areas: areas.map(({ id, name, lat, lng, summary, browser }) => ({
        id,
        name,
        lat,
        lng,
        count: summary.count,
        browser
      })),
      errors,
      warnings,
      heat_requests: heat.length,
      heat_response_bytes: heat.reduce((n, r) => n + r.bytes, 0),
      heat_wire_bytes: wire.filter((r) => isHeatURL(r.url)).reduce((n, r) => n + r.bytes, 0),
      largest_heat_range_bytes: Math.max(...heat.filter((r) => r.range).map((r) => r.bytes)),
      requests
    };
    await fs.writeFile(
      path.join(output, "browser-report.json"),
      JSON.stringify(report, null, 2) + "\n"
    );
    console.log(
      JSON.stringify({
        stage: "national-browser-passed",
        checks: checks.length,
        areas: areas.length,
        heat_requests: report.heat_requests,
        heat_bytes: report.heat_response_bytes,
        largest_range: report.largest_heat_range_bytes
      })
    );
  } catch (error) {
    failure = error;
    await fs.writeFile(
      path.join(output, "browser-failure.json"),
      JSON.stringify(
        { at: new Date().toISOString(), error: error.stack, checks, errors, warnings, requests },
        null,
        2
      ) + "\n"
    );
    if (tab)
      await fs
        .writeFile(
          path.join(output, "failure.png"),
          Buffer.from((await tab.rpc("Page.captureScreenshot", { format: "png" })).data, "base64")
        )
        .catch(() => {});
    throw error;
  } finally {
    releaseHold?.();
    if (harness) {
      try {
        await harness.closeBrowser();
      } catch (error) {
        if (!failure) throw error;
        console.error(error.message);
      } finally {
        harness.server.closeAllConnections();
        await new Promise((resolve) => harness.server.close(resolve));
      }
    }
  }
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
