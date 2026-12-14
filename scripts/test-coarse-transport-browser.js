// Real renderer, local immutable A/B files, fixture account, read-only CDN basemap.
const fs = require("node:fs/promises"),
  sync = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { transportLayout, ZOOM_BY_BIN } = require("./coarse-transport-layout");
const root = path.resolve(".netlify/usa-biodiversity/coarse-transport-pilot-20261213-v001");
const release = path.resolve(
  ".netlify/usa-biodiversity/pilot/gridwild_us_inat_bundled_20261210_v004/release"
);
const selection = JSON.parse(sync.readFileSync(path.join(release, "../selection.json"), "utf8"));
const base = "https://assets.gridwild.com/previews/coarse-transport-browser/";
const reuseBase = "https://assets.gridwild.com/previews/coarse-transport-reused/";
const names = {
  "coarse_shard_-172_94": "dc",
  "coarse_shard_-171_94": "maryland",
  "coarse_shard_-274_91": "san-francisco",
  "coarse_shard_-335_173": "anchorage",
  "coarse_shard_-352_48": "honolulu"
};
const checks = [],
  errors = [],
  requests = [],
  results = {},
  pause = (ms) => new Promise((r) => setTimeout(r, ms));
let variant = "baseline",
  tab,
  harness;
const read = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
async function wait(expression) {
  const end = Date.now() + 60000;
  while (!(await tab.evaluate(expression))) {
    if (Date.now() >= end)
      throw Error(
        "Timed out: " +
          expression +
          " " +
          JSON.stringify(
            await tab.evaluate(
              "typeof getGridWildHeatDataStats==='function'?getGridWildHeatDataStats():null"
            )
          )
      );
    await pause(80);
  }
}
function check(name, details = {}) {
  checks.push({ name, ...details, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
}
async function inspect(id, lat, lng, zoom, forcedBin = null, lens = "classic") {
  await tab.evaluate(
    `window.__gwState.activeLens=${JSON.stringify(lens)};getAutoCoarseHeatBinSize=${forcedBin ? "()=>" + forcedBin : "window.__originalCoarseAuto"};map.setView([${lat},${lng}],${zoom},{animate:false});true`
  );
  await wait("!gridHeatMotionState.active");
  const start = await tab.evaluate(
    "(()=>{const t=Date.now();forceGridWildHeatRender();return t;})()"
  );
  await wait(
    `(()=>{const s=getGridWildHeatDataStats(),last=s.render.last;if(last?.at<${start})return false;if(last?.status==='metadata-filter-painted')return last.painted>0&&last.metadataFilterOutcome?.pendingShards===0;if(!['coarse','pmtiles'].includes(last?.status))return false;const r=s[last.status==='coarse'?'coarsePMTiles':'pmtiles'].lastRender;return r?.at>=${start}&&r.painted>0&&r.pendingTiles===0&&r.deferredTiles===0;})()`
  );
  const status = await tab.evaluate("getGridWildHeatDataStats().render.last.status"),
    coarse = status === "coarse",
    record =
      status === "metadata-filter-painted"
        ? "getGridWildHeatDataStats().render.last.metadataFilterOutcome"
        : `getGridWildHeatDataStats().${coarse ? "coarsePMTiles" : "pmtiles"}.lastRender`;
  await pause(160);
  const observed = await tab.evaluate(
    `(()=>{const r=${record},c=document.getElementById('gwGridHeatCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let a=2166136261;for(const v of d)a=Math.imul(a^v,16777619);return {width:c.width,height:c.height,pixels:a>>>0,painted:r.painted,bin:r.binSize||null,transport:r.transportZooms||null};})()`
  );
  if (id.startsWith("forced-")) {
    const cells = await tab.evaluate(
      `(()=>{const n=getEffectiveCoarseHeatBinSize(),v=getPrecomputedCoarseView(n),out=new Map();for(const s of GridWildCoarsePMTiles.sourcesForView().sources){const z=getCoarsePMTilesTransportZoom(s,n),r=getPMTilesHeatTileRange(z,s);for(let x=r.startX;x<=r.endX;x++)for(let y=r.startY;y<=r.endY;y++){const t=GridWildCoarsePMTiles.tileFor(s,z,x,y,{fetch:false});for(const p of coarsePMTilesFeaturesForBin(t,n)){const c=coarsePMTilesCellFromProperties(p,n);if(c&&precomputedCoarseCellInView(c,v))out.set(c.key||c.ix+','+c.iy,c);}}}return [...out.entries()].sort(([a],[b])=>a.localeCompare(b));})()`
    );
    await fs.writeFile(
      path.join(root, "case-" + variant + "-" + id + ".json"),
      JSON.stringify({ observed, cells }, null, 2) + "\n"
    );
    const png = await tab.evaluate(
      "document.getElementById('gwGridHeatCanvas').toDataURL('image/png').split(',')[1]"
    );
    await fs.writeFile(
      path.join(root, "case-" + variant + "-" + id + ".png"),
      Buffer.from(png, "base64")
    );
  }
  if (coarse && variant === "optimized")
    assert.deepEqual(observed.transport, [ZOOM_BY_BIN[observed.bin]]);
  const signature = {
    width: observed.width,
    height: observed.height,
    pixels: observed.pixels,
    bin: observed.bin
  };
  // Transport-level clipping buffers can include extra off-canvas cells. Compare
  // the actual bitmap; complete cell/property conservation is checked separately.
  if (variant === "baseline")
    results[id] = { baseline: signature, baseline_painted: observed.painted };
  else {
    assert.deepEqual(signature, results[id].baseline, "Same rendered heat: " + id);
    results[id].optimized = signature;
    results[id].optimized_painted = observed.painted;
  }
  check("heat renders completely with correct transport and identical A/B pixels", {
    variant,
    case: id,
    zoom,
    bin: observed.bin,
    transport: observed.transport
  });
}
async function main() {
  harness = require("./test-offline-browser");
  await harness.start();
  try {
    await harness.launch();
    await harness.openTab();
    tab = harness.tab;
    await tab.rpc("Network.setCacheDisabled", { cacheDisabled: true });
    await tab.rpc("Network.setBlockedURLs", { urls: [] });
    await tab.rpc("Network.setBypassServiceWorker", { bypass: true });
    await tab.rpc("Page.addScriptToEvaluateOnNewDocument", {
      source: "Object.defineProperty(navigator,'serviceWorker',{value:undefined});"
    });
    await tab.rpc("Page.addScriptToEvaluateOnNewDocument", {
      source:
        "(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,options){return original.call(this,type,type==='2d'?{...options,willReadFrequently:true}:options);};})()"
    });
    await harness.browser.rpc("Browser.setPermission", {
      permission: { name: "geolocation" },
      setting: "granted",
      origin: "https://www.gridwild.com"
    });
    tab.on("Fetch.requestPaused", async (e) => {
      try {
        const url = new URL(e.request.url);
        if (url.origin === "https://www.gridwild.com") {
          const r = await fetch(harness.origin + url.pathname + url.search),
            body = Buffer.from(await r.arrayBuffer());
          await tab.rpc("Fetch.fulfillRequest", {
            requestId: e.requestId,
            responseCode: r.status,
            responseHeaders: [
              {
                name: "Content-Type",
                value: r.headers.get("content-type") || "application/octet-stream"
              }
            ],
            body: body.toString("base64")
          });
          return;
        }
        if (e.request.url.startsWith(base) || e.request.url.startsWith(reuseBase)) {
          assert(["GET", "HEAD", "OPTIONS"].includes(e.request.method));
          const prefix = e.request.url.startsWith(base) ? base : reuseBase;
          const file = decodeURIComponent(url.pathname.slice(new URL(prefix).pathname.length));
          let body,
            code = 200,
            range = null;
          if (file === "manifest.json") {
            const m = await read(path.join(release, file));
            m.build_id = "coarse-transport-browser";
            if (variant === "optimized")
              Object.assign(m, {
                asset_base_url: reuseBase,
                pmtiles_shard_manifest_file: reuseBase + "pmtiles/shards_manifest.json",
                metadata_shard_manifest_file: reuseBase + "metadata/regions_manifest.json",
                observer_dictionary_file: reuseBase + "observer_dictionary.json",
                coarse_pmtiles_shard_manifest_file: base + "coarse_pmtiles/shards_manifest.json"
              });
            body = Buffer.from(JSON.stringify(m));
          } else if (file === "coarse_pmtiles/shards_manifest.json") {
            const m = await read(path.join(release, file));
            m.shards = m.shards.map((s) => ({
              ...s,
              file: base + "coarse/" + names[s.id] + ".pmtiles",
              ...(variant === "optimized" ? transportLayout([4, 8, 16, 32, 64, 128]) : {})
            }));
            body = Buffer.from(JSON.stringify(m));
          } else {
            const absolute = file.startsWith("coarse/")
              ? path.join(root, path.basename(file, ".pmtiles") + "-" + variant + ".pmtiles")
              : path.resolve(release, file);
            assert(absolute.startsWith(release + path.sep) || absolute.startsWith(root + path.sep));
            const stat = await fs.stat(absolute);
            let start = 0,
              length = stat.size;
            if (file.endsWith(".pmtiles")) {
              const header = Object.entries(e.request.headers).find(
                  ([k]) => k.toLowerCase() === "range"
                )?.[1],
                match = /^bytes=(\d+)-(\d+)$/.exec(header || "");
              assert(match);
              start = Number(match[1]);
              length = Math.min(Number(match[2]), stat.size - 1) - start + 1;
              assert(length > 0);
              code = 206;
              range = `bytes ${start}-${start + length - 1}/${stat.size}`;
            }
            const handle = await fs.open(absolute, "r");
            try {
              body = Buffer.alloc(length);
              assert.equal((await handle.read(body, 0, length, start)).bytesRead, length);
            } finally {
              await handle.close();
            }
          }
          const headers = [
            { name: "Access-Control-Allow-Origin", value: "*" },
            { name: "Access-Control-Expose-Headers", value: "Content-Range, ETag, Content-Length" },
            {
              name: "Content-Type",
              value: file.endsWith(".pmtiles")
                ? "application/vnd.pmtiles"
                : file.endsWith(".gz")
                  ? "application/gzip"
                  : "application/json"
            },
            { name: "Content-Length", value: String(body.length) },
            {
              name: "ETag",
              value: '"' + crypto.createHash("sha256").update(body).digest("hex") + '"'
            }
          ];
          // ETags identify the complete immutable archive, not a particular range.
          headers.at(-1).value = '"' + variant + "-" + file + '"';
          if (range) headers.push({ name: "Content-Range", value: range });
          requests.push({ variant, file, bytes: body.length, range });
          await tab.rpc("Fetch.fulfillRequest", {
            requestId: e.requestId,
            responseCode: code,
            responseHeaders: headers,
            body: body.toString("base64")
          });
          return;
        }
        if (
          url.origin === "https://assets.gridwild.com" &&
          url.pathname.startsWith("/osm/protomaps/")
        ) {
          assert(["GET", "HEAD", "OPTIONS"].includes(e.request.method));
          await tab.rpc("Fetch.continueRequest", { requestId: e.requestId });
          return;
        }
        await tab.rpc("Fetch.failRequest", {
          requestId: e.requestId,
          errorReason: "InternetDisconnected"
        });
      } catch (error) {
        errors.push(error.stack);
        await tab
          .rpc("Fetch.failRequest", { requestId: e.requestId, errorReason: "Failed" })
          .catch(() => {});
      }
    });
    await tab.rpc("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    const basemap = await read("assets/osm_basemap/usa-20261208/release/manifest.json");
    const variants = process.argv.includes("--optimized-only")
      ? ["optimized"]
      : ["baseline", "optimized"];
    if (variants.length === 1) {
      Object.assign(results, await read(path.join(root, "browser-baseline.json")));
      for (const r of Object.values(results)) {
        if (r.baseline.painted !== undefined) {
          r.baseline_painted = r.baseline.painted;
          delete r.baseline.painted;
        }
      }
    }
    for (variant of variants) {
      await tab.rpc("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true
      });
      const url = new URL("https://www.gridwild.com/");
      for (const [k, v] of Object.entries({
        gwAssetManifest: base + "manifest.json",
        gwBasemapManifest: basemap.manifest.url,
        gwLat: 38.9113,
        gwLng: -77.0767,
        gwZoom: 19
      }))
        url.searchParams.set(k, String(v));
      await tab.rpc("Page.navigate", { url: url.href });
      await wait(
        "!!window.GridWildOnline&&typeof window.startGridWildOnlineBootstrap==='function'&&typeof map!=='undefined'"
      );
      await tab.evaluate("startGridWildOnlineBootstrap({force:true})");
      await wait("GridWildOnline.isReady()");
      await tab.evaluate(
        "GridWildConnectivity.check('connection-check');window.__gwState.showFog=false;window.__gwState.activeLens='classic';window.__gwState.heatMetric='count';window.__gwFilters.iconicTaxa=[];window.__gwFilters.seasonal=false;window.__originalCoarseAuto=getAutoCoarseHeatBinSize;true"
      );
      for (const area of process.argv.includes("--focus-forced") ? [] : selection.areas) {
        for (const z of [10.8, 11.2, 13.65, 14, 16.4, 17.6, 19])
          await inspect(area.id + "-" + z, area.lat, area.lng, z);
        const record = await tab.evaluate(
          `getSquareGeneraRecord(${area.target.ix},${area.target.iy})`
        );
        assert.equal(record.count, area.target.count);
        check("fine details stay available", { variant, area: area.id });
      }
      const dc = selection.areas[0];
      for (const bin of process.argv.includes("--focus-forced") ? [16] : [4, 8, 16, 32, 64, 128])
        await inspect("forced-" + bin, dc.lat, dc.lng, 17, bin);
      for (const lens of process.argv.includes("--focus-forced")
        ? []
        : ["dominantlife", "seasonalpulse"])
        await inspect("lens-" + lens, dc.lat, dc.lng, 14, null, lens);
      await tab.rpc("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false
      });
      await tab.evaluate("map.invalidateSize({animate:false});true");
      for (const z of process.argv.includes("--focus-forced") ? [] : [11, 14, 17.6])
        await inspect("desktop-" + z, dc.lat, dc.lng, z);
      if (variant === "baseline")
        await fs.writeFile(
          path.join(root, "browser-baseline.json"),
          JSON.stringify(results, null, 2) + "\n"
        );
      await fs.writeFile(
        path.join(root, "browser-" + variant + ".png"),
        Buffer.from((await tab.rpc("Page.captureScreenshot", { format: "png" })).data, "base64")
      );
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(tab.errors, []);
    const traffic = Object.fromEntries(
      ["baseline", "optimized"].map((v) => [
        v,
        requests
          .filter((r) => r.variant === v && r.file.startsWith("coarse/"))
          .reduce((n, r) => n + r.bytes, 0)
      ])
    );
    const report = {
      passed: true,
      completed_at: new Date().toISOString(),
      live_changed: false,
      uploads: 0,
      account_backend: "local fixture",
      heat_data: "local controlled A/B",
      basemap: "read-only CDN",
      raster_backend:
        "Software canvas for deterministic pixel readback; no GPU/CPU rounding transitions",
      checks,
      results,
      coarse_read_bytes: traffic,
      errors
    };
    await fs.writeFile(
      path.join(root, "browser-report.json"),
      JSON.stringify(report, null, 2) + "\n"
    );
    console.log(
      JSON.stringify({
        stage: "coarse-transport-browser-passed",
        checks: checks.length,
        cases: Object.keys(results).length,
        coarse_read_bytes: traffic
      })
    );
  } catch (error) {
    await fs.writeFile(
      path.join(root, "browser-failure.json"),
      JSON.stringify({ error: error.stack, checks, errors, requests }, null, 2) + "\n"
    );
    if (tab)
      await fs.writeFile(
        path.join(root, "browser-failure.png"),
        Buffer.from((await tab.rpc("Page.captureScreenshot", { format: "png" })).data, "base64")
      );
    throw error;
  } finally {
    await harness.closeBrowser();
    harness.server.closeAllConnections();
    await new Promise((resolve) => harness.server.close(resolve));
  }
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
