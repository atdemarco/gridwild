// Local candidate app in disposable mobile Chrome, real staged R2 data, fixture backend.
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  zlib = require("node:zlib");
const harness = require("./test-offline-browser");
const originalConfig = require("../config/us-biodiversity-pilot.json");
const rootArg = process.argv.indexOf("--release-root");
const root = path.resolve(
    rootArg >= 0
      ? process.argv[rootArg + 1]
      : path.join(".netlify/usa-biodiversity/pilot", originalConfig.build_id)
  ),
  release = path.join(root, "release");
const config =
  rootArg >= 0
    ? JSON.parse(require("node:fs").readFileSync(path.join(root, "selection.json"), "utf8")).config
    : originalConfig;
const local = process.argv.includes("--local");
const output = path.join(root, local ? "browser" : "browser-cdn");
const read = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const selection = await read(path.join(root, "selection.json")),
    staging = local
      ? { manifest_url: `https://assets.gridwild.com/previews/${config.build_id}/manifest.json` }
      : await read(path.join(root, "staging-report.json"));
  const basemap = await read(path.resolve("assets/osm_basemap/usa-20261208/release/manifest.json"));
  const requests = [],
    requestedUrls = [],
    networkUrls = new Map(),
    wireTransfers = [],
    checks = [],
    errors = [],
    warnings = [];
  let tab,
    failMetadataOnce = false,
    failAssetOnce = null,
    holdAsset = null,
    releaseHeld = null,
    holdApplied = false;
  await fs.mkdir(output, { recursive: true });
  await harness.start();
  try {
    await harness.launch();
    await harness.openTab();
    tab = harness.tab;
    tab.on("Network.requestWillBeSent", (event) =>
      networkUrls.set(event.requestId, event.request.url)
    );
    tab.on("Network.loadingFinished", (event) => {
      const url = networkUrls.get(event.requestId);
      if (url) wireTransfers.push({ url, bytes: event.encodedDataLength });
    });
    await tab.rpc("Network.setBlockedURLs", { urls: [] });
    await tab.rpc("Network.setBypassServiceWorker", { bypass: true });
    await tab.rpc("Page.addScriptToEvaluateOnNewDocument", {
      source: "Object.defineProperty(navigator,'serviceWorker',{value:undefined});"
    });
    await harness.browser.rpc("Browser.setPermission", {
      permission: { name: "geolocation" },
      setting: "granted",
      origin: "https://www.gridwild.com"
    });
    tab.on("Runtime.consoleAPICalled", (event) => {
      if (event.type === "warning" || event.type === "error")
        warnings.push(event.args.map((a) => a.value || a.description).join(" "));
    });
    tab.on("Fetch.requestPaused", async (event) => {
      const { requestId, request, responseStatusCode, responseHeaders } = event;
      try {
        const url = new URL(request.url);
        if (responseStatusCode !== undefined) {
          const h = Object.fromEntries(
            (responseHeaders || []).map((v) => [v.name.toLowerCase(), v.value])
          );
          if (url.pathname.endsWith(".pmtiles")) {
            assert.equal(responseStatusCode, 206);
            assert(h["content-range"]);
            assert(h.etag);
            assert(Number(h["content-length"]) < 16 * 1024 ** 2);
          }
          requests.push({
            url: request.url,
            status: responseStatusCode,
            bytes: Number(h["content-length"]) || 0,
            range: h["content-range"] || null
          });
          await tab.rpc("Fetch.continueResponse", { requestId });
          return;
        }
        if (url.origin === "https://www.gridwild.com") {
          if (!url.pathname.startsWith("/.netlify/functions/"))
            assert(
              ["GET", "HEAD", "OPTIONS"].includes(request.method),
              "Only static reads may reach the local file fixture"
            );
          const local = await fetch(harness.origin + url.pathname + url.search);
          const data = Buffer.from(await local.arrayBuffer());
          await tab.rpc("Fetch.fulfillRequest", {
            requestId,
            responseCode: local.status,
            responseHeaders: [
              {
                name: "Content-Type",
                value: local.headers.get("content-type") || "application/octet-stream"
              },
              { name: "Cache-Control", value: "no-store" }
            ],
            body: data.toString("base64")
          });
          return;
        }
        if (
          url.origin === "https://assets.gridwild.com" &&
          (url.pathname.startsWith("/previews/" + config.build_id + "/") ||
            url.pathname.startsWith("/osm/protomaps/"))
        ) {
          requestedUrls.push(request.url);
          // Failure/reset probes also run against CDN data. Only these explicit
          // probes are intercepted; successful payloads continue to the CDN.
          if (url.pathname.startsWith("/previews/" + config.build_id + "/")) {
            const file = decodeURIComponent(
              url.pathname.slice(("/previews/" + config.build_id + "/").length)
            );
            if (
              (failMetadataOnce && file === "metadata/regions_manifest.json") ||
              failAssetOnce === file
            ) {
              if (file === "metadata/regions_manifest.json") failMetadataOnce = false;
              if (failAssetOnce === file) failAssetOnce = null;
              requests.push({ url: request.url, status: 503, bytes: 0, injected: true });
              await tab.rpc("Fetch.fulfillRequest", {
                requestId,
                responseCode: 503,
                responseHeaders: [{ name: "Access-Control-Allow-Origin", value: "*" }],
                body: ""
              });
              return;
            }
            if (holdAsset === file && !holdApplied) {
              holdApplied = true;
              await new Promise((resolve) => {
                releaseHeld = resolve;
              });
            }
          }
          if (local && url.pathname.startsWith("/previews/" + config.build_id + "/")) {
            const file = decodeURIComponent(
              url.pathname.slice(("/previews/" + config.build_id + "/").length)
            );
            const absolute = path.resolve(release, file);
            assert(absolute.startsWith(release + path.sep));
            const headers = [
              { name: "Access-Control-Allow-Origin", value: "*" },
              { name: "Access-Control-Allow-Headers", value: "Range, If-Match" },
              {
                name: "Access-Control-Expose-Headers",
                value: "Content-Range, ETag, Content-Length"
              },
              {
                name: "Content-Type",
                value: file.endsWith(".gz")
                  ? "application/gzip"
                  : file.endsWith(".pmtiles")
                    ? "application/vnd.pmtiles"
                    : "application/json"
              }
            ];
            const stat = await fs.stat(absolute);
            let code = 200,
              start = 0,
              length = stat.size;
            if (file.endsWith(".pmtiles")) {
              const range = Object.entries(request.headers).find(
                  ([k]) => k.toLowerCase() === "range"
                )?.[1],
                match = /^bytes=(\d+)-(\d+)$/.exec(range || "");
              assert(match, "Local preview archives require range requests");
              start = Number(match[1]);
              length = Math.min(Number(match[2]), stat.size - 1) - start + 1;
              assert(length > 0 && length < 16 * 1024 ** 2);
              code = 206;
              headers.push({
                name: "Content-Range",
                value: `bytes ${start}-${start + length - 1}/${stat.size}`
              });
            }
            const handle = await fs.open(absolute, "r");
            let body;
            try {
              body = Buffer.alloc(length);
              assert.equal((await handle.read(body, 0, length, start)).bytesRead, length);
            } finally {
              await handle.close();
            }
            headers.push(
              { name: "ETag", value: `"local-${stat.size}-${stat.mtimeMs}"` },
              { name: "Content-Length", value: String(length) }
            );
            requests.push({
              url: request.url,
              status: code,
              bytes: length,
              range: code === 206 ? `bytes ${start}-${start + length - 1}/${stat.size}` : null
            });
            await tab.rpc("Fetch.fulfillRequest", {
              requestId,
              responseCode: code,
              responseHeaders: headers,
              body: body.toString("base64")
            });
            return;
          }
          await tab.rpc("Fetch.continueRequest", { requestId, interceptResponse: true });
          return;
        }
        await tab.rpc("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" });
      } catch (e) {
        if (!/Invalid InterceptionId/.test(e.message)) errors.push(e.stack);
        await tab.rpc("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {});
      }
    });
    await tab.rpc("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    const url = new URL("https://www.gridwild.com/");
    url.searchParams.set("gwAssetManifest", staging.manifest_url);
    url.searchParams.set("gwBasemapManifest", basemap.manifest.url);
    url.searchParams.set("gwLat", String(selection.areas[0].lat));
    url.searchParams.set("gwLng", String(selection.areas[0].lng));
    url.searchParams.set("gwZoom", "14");
    await tab.rpc("Page.navigate", { url: url.href });
    await harness.waitFor(
      "!!window.GridWildOsmBasemap&&!!window.GridWildOnline&&typeof window.startGridWildOnlineBootstrap==='function'&&typeof map!=='undefined'"
    );
    await tab.evaluate("startGridWildOnlineBootstrap({force:true})");
    await harness.waitFor("GridWildOnline.isReady()");
    await tab.evaluate("GridWildConnectivity.check('connection-check')");
    await harness.waitFor("GridWildConnectivity.getState().status==='online'");
    await tab.evaluate(
      "GridWildOsmBasemap.retry('pilot-validation');window.__gwState.showFog=false;window.__gwState.activeLens='classic';window.__gwState.heatMetric='count';true"
    );
    assert.equal((await tab.evaluate("GridWildAssets.loadManifest()")).build_id, config.build_id);
    for (const area of selection.areas) {
      const t = area.target,
        dir = path.join(
          selection.reference_release_directory || release,
          "regions",
          `${area.rx}_${area.ry}`
        );
      const dict = await read(path.join(dir, "metadata/metadata_dictionaries.json"));
      const leaf = JSON.parse(
        zlib.gunzipSync(
          await fs.readFile(
            path.join(
              dir,
              `metadata/shards/meta_${Math.floor(t.ix / 256)}_${Math.floor(t.iy / 256)}.json.gz`
            )
          )
        )
      );
      const expected = leaf.cells.find((c) => c[0] === t.ix && c[1] === t.iy);
      const taxa = new Map(dict.taxa.map((r) => [r.id, r]));
      const names = expected[9].map((r) => taxa.get(r[0]).served_display_name).sort();
      const lng = ((((t.ix + 0.5) * 6.096) / 6378137) * 180) / Math.PI;
      const lat =
        ((2 * Math.atan(Math.exp(((t.iy + 0.5) * 6.096) / 6378137)) - Math.PI / 2) * 180) / Math.PI;
      for (const zoom of [14, 19]) {
        await tab.evaluate(`map.setView([${lat},${lng}],${zoom},{animate:false});true`);
        await pause(800);
        await tab.evaluate("forceGridWildHeatRender()");
        await harness.waitFor(
          "GridWildOsmBasemap.status().ready&&!GridWildOsmBasemap.status().lastError"
        );
        const key = zoom === 14 ? "coarsePMTiles" : "pmtiles";
        try {
          await harness.waitFor(`getGridWildHeatDataStats().${key}?.lastRender?.painted>0`);
        } catch (e) {
          console.log(JSON.stringify(await tab.evaluate("getGridWildHeatDataStats()")));
          throw e;
        }
        const stats = await tab.evaluate("getGridWildHeatDataStats()");
        await harness.waitFor(
          "(()=>{for(const c of document.querySelectorAll('#map canvas.leaflet-tile')){if(!c.width||!c.height||!c.classList.contains('leaflet-tile-loaded'))continue;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const colors=new Set();for(let i=0;i<d.length;i+=64)if(d[i+3])colors.add(d[i]+','+d[i+1]+','+d[i+2]);if(colors.size>1)return true;}return false;})()"
        );
        if (zoom === 19) {
          await harness.waitFor(`!!window.__gwFineHeatRuntimeMetrics?.get('${t.ix},${t.iy}')`);
          const metric = await tab.evaluate(
            `window.__gwFineHeatRuntimeMetrics.get('${t.ix},${t.iy}')`
          );
          assert.equal(metric.count, t.count, "Fine vector tile count matches the source cell");
        }
        assert.equal(stats.staticHeatCells, 0, "Preview must not download the full heat CSV");
        checks.push({ area: area.id, zoom, painted: stats[key].lastRender.painted, passed: true });
      }
      const iconic = taxa.get(expected[9][0][0]).iconic_taxon_name || "Unknown";
      await tab.evaluate(
        `window.__gwFilters.iconicTaxa=[${JSON.stringify(iconic)}];forceGridWildHeatRender();true`
      );
      await harness.waitFor(
        "getGridWildHeatDataStats().render.last?.status==='metadata-filter-painted'&&getGridWildHeatDataStats().render.last.painted>0"
      );
      checks.push({ area: area.id, iconic_filter: iconic, passed: true });
      await tab.evaluate("window.__gwFilters.iconicTaxa=[];forceGridWildHeatRender();true");
      const record = await tab.evaluate(`getSquareGeneraRecord(${t.ix},${t.iy})`);
      assert(record, area.id + " has cell details");
      assert.equal(record.count, t.count);
      assert.equal(record.n_genera, t.n_genera);
      for (const observer of record.top_observers || [])
        assert(
          await tab.evaluate(`!!window.__gwObserverDict?.[${observer.observer_id}]?.login`),
          "Observer IDs retain their regional names"
        );
      assert.deepEqual(
        record.genera.map((r) => r.served_display_name).sort(),
        names,
        "Regional dictionary names match source"
      );
      assert.equal(
        record.genera.reduce((n, r) => n + r.count, 0),
        record.count
      );
      assert.equal(
        record.genera.reduce(
          (n, r) => n + r.month_counts.reduce((a, b) => a + b, 0) + r.unknown_date_count,
          0
        ),
        record.count
      );
      const n = requestedUrls.filter(
        (url) => url.includes("/metadata/") || url.endsWith("/observer_dictionary.json")
      ).length;
      await tab.evaluate(`getSquareGeneraRecord(${t.ix},${t.iy})`);
      await pause(100);
      assert.equal(
        requestedUrls.filter(
          (url) => url.includes("/metadata/") || url.endsWith("/observer_dictionary.json")
        ).length,
        n,
        "Warm cell details reuse memory cache"
      );
      await harness.waitFor(
        "window.__squareGeneraSuperchunkDownloadState?.active===0&&getGridWildHeatDataStats().metadataShards.pendingShards===0"
      );
      await pause(3100);
      const screenshot = await tab.rpc("Page.captureScreenshot", { format: "png" });
      await fs.writeFile(
        path.join(output, area.id + ".png"),
        Buffer.from(screenshot.data, "base64")
      );
      checks.push({ area: area.id, details_count: record.count, taxa: names, passed: true });
      console.log(JSON.stringify(checks.at(-1)));
    }
    // Returning across regions must retain correct local dictionary bindings.
    const dc = selection.areas[0].target;
    const back = await tab.evaluate(`getSquareGeneraRecord(${dc.ix},${dc.iy})`);
    assert.equal(back.count, dc.count);
    assert(
      !requests.some(
        (r) => r.url.includes("/square_genera_superchunks/") || r.url.endsWith("/dc_heat.csv")
      ),
      "No bulk fallback downloads"
    );
    assert.equal(
      requests.filter((r) => r.url.endsWith("/metadata_dictionaries.json")).length,
      4,
      "Only the four visited regional dictionaries load"
    );
    const candidateManifest = await read(path.join(release, "manifest.json"));
    if (candidateManifest.legacy_payloads === false) {
      assert.equal(await tab.evaluate('GridWildAssets.assetUrl("heat")'), null);
      assert.equal(await tab.evaluate("GridWildAssets.superchunkUrl(1,1)"), null);
      assert(
        await tab.evaluate(
          'ensureGridWildStaticHeatmapLoaded("compact-test",{forceLegacyFallback:true}).then(()=>false,error=>error.message.includes("no legacy CSV"))'
        )
      );
      checks.push({ compact_csv_and_legacy_urls_disabled: true, passed: true });
      assert.equal(await tab.evaluate(`getSquareGeneraRecord(${dc.ix + 2048},${dc.iy})`), null);
      checks.push({ uncovered_cells_do_not_fetch_legacy_payloads: true, passed: true });
      await tab.evaluate(
        "resetGridWildMetadataShards();window.__squareGeneraSuperchunkCache.clear();true"
      );
      failMetadataOnce = true;
      assert(
        await tab.evaluate(
          `loadGeneraSuperchunk(${dc.ix},${dc.iy}).then(()=>false,error=>error.message.includes('temporarily unavailable'))`
        )
      );
      await pause(3200);
      assert.equal(
        (await tab.evaluate(`getSquareGeneraRecord(${dc.ix},${dc.iy})`)).count,
        dc.count
      );
      assert(
        !requestedUrls.some(
          (url) => url.endsWith("/dc_heat.csv") || url.includes("/square_genera_superchunks/")
        )
      );
      checks.push({ metadata_failure_retries_without_legacy_fallback: true, passed: true });
    }
    if (candidateManifest.metadata_shard_mode === "regional_json_gzip_spatial_bundles") {
      const catalog = await read(
        path.join(release, candidateManifest.metadata_shard_manifest_file)
      );
      const region = catalog.regions.find((r) => r.id === "-168_86");
      const regional = await read(path.join(release, region.manifest_file));
      const bundle = regional.shards.find((s) => s.span === 1024);
      assert(bundle, "Use an actual merged bundle");
      const payload = JSON.parse(
        zlib.gunzipSync(await fs.readFile(path.join(release, bundle.file)))
      );
      const a = payload.cells[0],
        b = payload.cells.find(
          (c) =>
            Math.floor(c[0] / 256) !== Math.floor(a[0] / 256) ||
            Math.floor(c[1] / 256) !== Math.floor(a[1] / 256)
        );
      assert(b, "Bundle crosses an original piece boundary");
      const packRequests = () =>
        requestedUrls.filter((url) => new URL(url).pathname.endsWith("/" + bundle.file)).length;
      const loadPair = `Promise.all([getSquareGeneraRecord(${a[0]},${a[1]}),getSquareGeneraRecord(${b[0]},${b[1]})])`;
      await tab.evaluate("window.__gwFilters.iconicTaxa=[];resetGridWildMetadataShards();true");
      const coldStart = packRequests();
      const pair = await tab.evaluate(loadPair);
      assert.equal(pair[0].count, a[2]);
      assert.equal(pair[1].count, b[2]);
      assert.equal(
        packRequests() - coldStart,
        1,
        "One download serves concurrent lookups in different original pieces"
      );
      assert(
        await tab.evaluate(
          `window.__gwMetadataShardCache.get('${Math.floor(a[0] / 256)}_${Math.floor(a[1] / 256)}')===window.__gwMetadataShardCache.get('${Math.floor(b[0] / 256)}_${Math.floor(b[1] / 256)}')`
        )
      );
      await tab.evaluate(loadPair);
      assert.equal(
        packRequests() - coldStart,
        1,
        "Warm cross-piece lookups reuse the whole bundle"
      );
      checks.push({ bundle_concurrent_and_cross_piece_cache: true, passed: true });

      const dictionary = await read(path.join(release, regional.dictionaries_file)),
        taxa = new Map(dictionary.taxa.map((t) => [t.id, t]));
      const iconic = taxa.get(a[9][0][0]).iconic_taxon_name || "Unknown";
      const lng = ((((a[0] + 0.5) * 6.096) / 6378137) * 180) / Math.PI,
        lat =
          ((2 * Math.atan(Math.exp(((a[1] + 0.5) * 6.096) / 6378137)) - Math.PI / 2) * 180) /
          Math.PI;
      await tab.evaluate(
        `map.setView([${lat},${lng}],15,{animate:false});window.__gwFilters.seasonal=false;window.__gwFilters.iconicTaxa=[${JSON.stringify(iconic)}];forceGridWildHeatRender();true`
      );
      await harness.waitFor(
        "getGridWildHeatDataStats().render.last?.mapZoom===15&&getGridWildHeatDataStats().render.last?.status==='metadata-filter-painted'&&getGridWildHeatDataStats().render.last.metadataFilterOutcome.pendingShards===0"
      );
      const filtered = await tab.evaluate(
        `(()=>{const b=getPaddedBoundsMeters();const range=visibleFineCellRange(b.startX,b.endX,b.startY,b.endY);const selected=metadataFilteredHeatSuperchunksForView(b.startX,b.endX,b.startY,b.endY);const chunks=selected.map(s=>getCachedGeneraChunkForSuperKey(s.key)).filter(Boolean);const result=collectMetadataFilteredHeatItems(chunks,range);const index=window.__gwMetadataShardManifest.__shardIndex;let aliases=0;for(const [key,s]of index){const [x,y]=key.split('_').map(Number);if(s.file===${JSON.stringify(bundle.file)}&&x>=Math.floor(range.minIx/256)&&x<=Math.floor(range.maxIx/256)&&y>=Math.floor(range.minIy/256)&&y<=Math.floor(range.maxIy/256))aliases++;}return{range,aliases,files:selected.map(s=>s.packKey),count:result.items.reduce((n,i)=>n+i.metrics.count,0),cells:result.items.map(i=>i.key)};})()`
      );
      const reference = selection.reference_release_directory || release;
      const referenceCatalog = await read(path.join(reference, "metadata/regions_manifest.json"));
      const referenceRegion = referenceCatalog.regions.find((r) => r.id === region.id);
      const referenceMeta = await read(path.join(reference, referenceRegion.manifest_file));
      let expectedCount = 0,
        expectedCells = 0;
      for (const s of referenceMeta.shards) {
        const data = JSON.parse(zlib.gunzipSync(await fs.readFile(path.join(reference, s.file))));
        for (const c of data.cells) {
          const r = filtered.range;
          if (c[0] < r.minIx || c[0] > r.maxIx || c[1] < r.minIy || c[1] > r.maxIy) continue;
          const count = c[9]
            .filter((t) => (taxa.get(t[0]).iconic_taxon_name || "Unknown") === iconic)
            .reduce((n, t) => n + t[1], 0);
          if (count) {
            expectedCount += count;
            expectedCells++;
          }
        }
      }
      assert(filtered.aliases > 1, "Viewport crosses original piece boundaries");
      assert.equal(filtered.files.length, 1, "One logical bundle is rendered once");
      assert(expectedCount > 0);
      assert.equal(
        filtered.count,
        expectedCount,
        "Filtered observation count agrees with the original source"
      );
      assert.equal(filtered.cells.length, expectedCells);
      assert.equal(new Set(filtered.cells).size, filtered.cells.length);
      checks.push({
        bundle_filtered_render_counts_source_once: true,
        source_observations: expectedCount,
        original_addresses_visible: filtered.aliases,
        passed: true
      });
      await tab.evaluate("window.__gwFilters.iconicTaxa=[];true");

      let boundary;
      for (const r of catalog.regions) {
        if (boundary) break;
        const m = await read(path.join(release, r.manifest_file));
        for (let i = 0; i < m.shards.length && !boundary; i++)
          for (let j = i + 1; j < m.shards.length && !boundary; j++) {
            let x = m.shards[i],
              y = m.shards[j],
              axis;
            if (x.sx * 256 + x.span === y.sx * 256) axis = 0;
            else if (y.sx * 256 + y.span === x.sx * 256) {
              [x, y] = [y, x];
              axis = 0;
            } else if (x.sy * 256 + x.span === y.sy * 256) axis = 1;
            else if (y.sy * 256 + y.span === x.sy * 256) {
              [x, y] = [y, x];
              axis = 1;
            } else continue;
            const orth = axis === 0 ? 1 : 0,
              origin = (s) => s[orth === 0 ? "sx" : "sy"] * 256,
              lo = Math.max(origin(x), origin(y)),
              hi = Math.min(origin(x) + x.span, origin(y) + y.span);
            if (lo >= hi) continue;
            const px = JSON.parse(zlib.gunzipSync(await fs.readFile(path.join(release, x.file)))),
              py = JSON.parse(zlib.gunzipSync(await fs.readFile(path.join(release, y.file))));
            const cx = px.cells
              .filter((c) => c[orth] >= lo && c[orth] < hi)
              .sort((a, b) => b[axis] - a[axis])[0];
            const cy = py.cells
              .filter((c) => c[orth] >= lo && c[orth] < hi)
              .sort((a, b) => a[axis] - b[axis])[0];
            if (cx && cy) boundary = { x, y, cx, cy };
          }
      }
      assert(boundary, "Use two real adjacent bundle layouts");
      await tab.evaluate("resetGridWildMetadataShards();true");
      const beforeBoundary = requestedUrls.length;
      const { x, y, cx, cy } = boundary;
      const across = await tab.evaluate(
        `Promise.all([getSquareGeneraRecord(${cx[0]},${cx[1]}),getSquareGeneraRecord(${cy[0]},${cy[1]})])`
      );
      assert.equal(across[0].count, cx[2]);
      assert.equal(across[1].count, cy[2]);
      for (const s of [x, y])
        assert.equal(
          requestedUrls
            .slice(beforeBoundary)
            .filter((url) => new URL(url).pathname.endsWith("/" + s.file)).length,
          1
        );
      checks.push({
        adjacent_bundle_boundary_lookups: true,
        spans: [x.span, y.span],
        passed: true
      });

      await tab.evaluate("resetGridWildMetadataShards();true");
      failAssetOnce = bundle.file;
      const failedStart = packRequests();
      const outcomes = await tab.evaluate(
        `Promise.allSettled([loadMetadataGeneraChunk(${a[0]},${a[1]}),loadMetadataGeneraChunk(${b[0]},${b[1]})]).then(r=>r.map(v=>v.status))`
      );
      assert.deepEqual(outcomes, ["rejected", "rejected"]);
      assert.equal(packRequests() - failedStart, 1);
      assert.equal(await tab.evaluate("window.__gwMetadataShardPending.size"), 0);
      const retry = await tab.evaluate(loadPair);
      assert.equal(retry[0].count, a[2]);
      assert.equal(retry[1].count, b[2]);
      assert.equal(packRequests() - failedStart, 2);
      checks.push({ failed_bundle_shared_request_recovers: true, passed: true });

      await tab.evaluate("resetGridWildMetadataShards();true");
      holdAsset = bundle.file;
      holdApplied = false;
      releaseHeld = null;
      try {
        await tab.evaluate(
          `window.__bundleResetProbe=loadMetadataGeneraChunk(${a[0]},${a[1]});true`
        );
        for (let n = 0; !releaseHeld; n++) {
          assert(n < 200, "Bundle request must reach the paused network response");
          await pause(50);
        }
        await tab.evaluate("resetGridWildMetadataShards();true");
        const fresh = await tab.evaluate(loadPair);
        assert.equal(fresh[0].count, a[2]);
        assert.equal(fresh[1].count, b[2]);
        releaseHeld();
        releaseHeld = null;
        assert.equal(
          await tab.evaluate("window.__bundleResetProbe"),
          null,
          "Old in-flight data cannot refill reset caches"
        );
        assert.equal((await tab.evaluate(`getSquareGeneraRecord(${a[0]},${a[1]})`)).count, a[2]);
      } finally {
        releaseHeld?.();
        holdAsset = null;
      }
      checks.push({ reset_discards_old_inflight_bundle: true, passed: true });
      await tab.evaluate("resetGridWildMetadataShards();window.__gwAssetManifest=null;true");
      assert.equal((await tab.evaluate(`getSquareGeneraRecord(${a[0]},${a[1]})`)).count, a[2]);
      assert.equal(await tab.evaluate("getGeneraSuperchunkSize()"), 256);
      checks.push({ missing_asset_manifest_recovers_correct_bundle_grid: true, passed: true });
    }
    assert.deepEqual(tab.errors, []);
    assert.deepEqual(errors, []);
    const heat = requests.filter((r) =>
      r.url.startsWith(staging.manifest_url.replace(/manifest.json$/, ""))
    );
    const report = {
      build_id: config.build_id,
      manifest_url: staging.manifest_url,
      local_candidate_app: true,
      local_candidate_data: local,
      mobile: { width: 390, height: 844 },
      checks,
      errors,
      warnings,
      heat_requests: heat.length,
      heat_response_bytes: heat.reduce((n, r) => n + r.bytes, 0),
      heat_transfer_bytes_including_headers: wireTransfers
        .filter((r) => r.url.startsWith(staging.manifest_url.replace(/manifest.json$/, "")))
        .reduce((n, r) => n + r.bytes, 0),
      largest_heat_range_bytes: Math.max(...heat.filter((r) => r.range).map((r) => r.bytes)),
      requests
    };
    await fs.writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(
      JSON.stringify({
        stage: "mobile-preview-passed",
        checks: checks.length,
        heat_requests: report.heat_requests,
        heat_response_bytes: report.heat_response_bytes,
        largest_heat_range_bytes: report.largest_heat_range_bytes,
        warnings
      })
    );
  } finally {
    await harness.closeBrowser();
    harness.server.closeAllConnections();
    await new Promise((r) => harness.server.close(r));
  }
}
main().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
