// Render a local, generated basemap release in disposable mobile Chrome.
// Provider URLs are fulfilled from local files; no map upload or production API calls.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { parseArgs } = require("./build-osm-basemap-shards");
const harness = require("./test-offline-browser");
const args = parseArgs(process.argv);
const remote = Boolean(args.remote);
const appUrl = new URL(args["app-url"] || "https://www.gridwild.com/");
const manifestPath = path.resolve(
  args.manifest || "assets/osm_basemap/usa-20261208/release/manifest.json"
);
const directory = path.dirname(manifestPath);
const output = path.resolve(remote ? ".netlify/usa-map-browser-cdn" : ".netlify/usa-map-browser");
const places = [
  { name: "DC", lat: 38.9113, lng: -77.0767 },
  { name: "Severna Park", lat: 39.07, lng: -76.545 },
  { name: "NYC", lat: 40.7128, lng: -74.006 },
  { name: "Los Angeles", lat: 34.0522, lng: -118.2437 },
  { name: "Miami", lat: 25.7617, lng: -80.1918 },
  { name: "Apalachicola", lat: 29.7258, lng: -84.9832 },
  { name: "Rural Iowa", lat: 42.2, lng: -93.8 },
  { name: "Anchorage", lat: 61.2181, lng: -149.9003 },
  { name: "Honolulu", lat: 21.3099, lng: -157.8581 },
  { name: "Attu", lat: 52.85, lng: 172.46 },
  { name: "Adak", lat: 51.88, lng: -176.65 }
];
const painted = (selector, minimumColors = 2) =>
  `(()=>{for(const c of document.querySelectorAll(${JSON.stringify(selector)})){if(!c.width||!c.height||!c.classList.contains('leaflet-tile-loaded'))continue;const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const colors=new Set();for(let i=0;i<data.length;i+=64)if(data[i+3])colors.add(data[i]+','+data[i+1]+','+data[i+2]);if(colors.size>=${minimumColors})return true}return false})()`;

(async () => {
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  const manifestUrl =
    remote && !args.live
      ? manifest.manifest.url
      : "https://assets.gridwild.com/osm/protomaps/shards/current.json";
  const locations = args.locations ? JSON.parse(await fs.readFile(args.locations, "utf8")) : places;
  if (!args.locations) {
    // Check both sides of actual regional boundaries near three inland areas.
    const configFile = path.resolve(directory, "..", "shards.config.json");
    let plan;
    try {
      plan = JSON.parse(await fs.readFile(configFile, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    for (const point of [
      { name: "DC", lat: 38.9, lng: -77.03 },
      { name: "Iowa", lat: 42.2, lng: -93.8 },
      { name: "Denver", lat: 39.75, lng: -104.99 }
    ]) {
      const core = plan?.shards.find((shard) => {
        const b = shard.core_bbox;
        return (
          b && point.lng >= b[0] && point.lng <= b[2] && point.lat >= b[1] && point.lat <= b[3]
        );
      })?.core_bbox;
      if (core)
        for (const offset of [-0.005, 0.005])
          locations.push({
            name: `Regional boundary near ${point.name} ${offset < 0 ? "west" : "east"}`,
            lat: point.lat,
            lng: core[0] + offset,
            naturalTerrain: true
          });
    }
  }
  const archives = new Map();
  for (const shard of manifest.shards) {
    const file = path.resolve(directory, shard.file);
    assert(
      file.startsWith(directory + path.sep),
      "Archive paths must stay inside the local release"
    );
    const stat = await fs.stat(file);
    assert.equal(stat.size, shard.bytes, "Archive matches its manifest size");
    archives.set(shard.url, {
      file,
      size: stat.size,
      etag: `"local-${stat.size}-${stat.mtimeMs}"`
    });
  }
  const errors = [],
    checks = [],
    counts = { requests: 0, bytes: 0, largestRangeBytes: 0 };
  await fs.mkdir(output, { recursive: true });
  await harness.start();
  try {
    await harness.launch();
    await harness.openTab();
    const tab = harness.tab;
    if (remote)
      await harness.browser.rpc("Browser.setPermission", {
        permission: { name: "geolocation" },
        setting: "granted",
        origin: appUrl.origin
      });
    await tab.rpc("Network.setBlockedURLs", {
      urls: [
        "*://api.inaturalist.org/*",
        "*://*.openstreetmap.org/*",
        "*://fonts.googleapis.com/*",
        "*://fonts.gstatic.com/*",
        "*://*.cloudflare.com/*"
      ]
    });
    const respond = async ({ requestId, request, responseStatusCode, responseHeaders }) => {
      const url = new URL(request.url);
      const archive = archives.get(request.url);
      if (remote && responseStatusCode !== undefined) {
        if (archive && request.method === "GET") {
          const headers = Object.fromEntries(
            (responseHeaders || []).map((header) => [header.name.toLowerCase(), header.value])
          );
          const range = Object.entries(request.headers).find(
            ([key]) => key.toLowerCase() === "range"
          )?.[1];
          const match = /^bytes=(\d+)-(\d+)$/.exec(range || "");
          assert(match, "Real CDN reads must use byte ranges");
          const start = Number(match[1]),
            end = Math.min(Number(match[2]), archive.size - 1);
          assert.equal(responseStatusCode, 206, "CDN must not send a full archive");
          assert.equal(headers["content-range"], `bytes ${start}-${end}/${archive.size}`);
          const length = end - start + 1;
          assert.equal(Number(headers["content-length"]), length);
          assert(length < 16 * 1024 ** 2, "CDN range reads stay bounded");
          counts.requests++;
          counts.bytes += length;
          counts.largestRangeBytes = Math.max(counts.largestRangeBytes, length);
        }
        await tab.rpc("Fetch.continueResponse", { requestId });
        return;
      }
      if (new URL(request.url).origin === harness.origin) {
        await tab.rpc("Fetch.continueRequest", { requestId });
        return;
      }
      if (remote && url.origin === appUrl.origin) {
        if (url.pathname.startsWith("/.netlify/functions/")) {
          // Exercise the deployed app without creating production test accounts
          // or making any real observation/account mutations.
          const fixture = await fetch(harness.origin + url.pathname + url.search);
          const body = Buffer.from(await fixture.text());
          await tab.rpc("Fetch.fulfillRequest", {
            requestId,
            responseCode: 200,
            responseHeaders: [{ name: "Content-Type", value: "application/json" }],
            body: body.toString("base64")
          });
        } else {
          assert(
            ["GET", "HEAD", "OPTIONS"].includes(request.method),
            "Only static production reads are allowed"
          );
          await tab.rpc("Fetch.continueRequest", { requestId });
        }
        return;
      }
      const isManifest =
        new URL(request.url).origin === "https://assets.gridwild.com" &&
        new URL(request.url).pathname === new URL(manifestUrl).pathname;
      if (!archive && !isManifest) {
        await tab.rpc("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" });
        return;
      }
      if (remote) {
        await tab.rpc("Fetch.continueRequest", { requestId, interceptResponse: true });
        return;
      }
      let body,
        code = 200;
      const headers = [
        { name: "Access-Control-Allow-Origin", value: "*" },
        { name: "Access-Control-Allow-Methods", value: "GET, HEAD, OPTIONS" },
        { name: "Access-Control-Allow-Headers", value: "Range, If-Match" },
        { name: "Access-Control-Expose-Headers", value: "Content-Range, ETag, Content-Length" }
      ];
      if (request.method === "OPTIONS") body = Buffer.alloc(0);
      else if (isManifest) {
        body = Buffer.from(JSON.stringify(manifest));
        headers.push({ name: "Content-Type", value: "application/json" });
      } else {
        const range = Object.entries(request.headers).find(
          ([key]) => key.toLowerCase() === "range"
        )?.[1];
        const match = /^bytes=(\d+)-(\d+)$/.exec(range || "");
        assert(match, "Map archives must be read with byte ranges");
        const start = Number(match[1]),
          end = Math.min(Number(match[2]), archive.size - 1);
        assert(start <= end && end - start < 16 * 1024 ** 2, "Archive read stays bounded");
        const file = await fs.open(archive.file, "r");
        try {
          body = Buffer.alloc(end - start + 1);
          const { bytesRead } = await file.read(body, 0, body.length, start);
          assert.equal(bytesRead, body.length);
        } finally {
          await file.close();
        }
        code = 206;
        counts.requests++;
        counts.bytes += body.length;
        counts.largestRangeBytes = Math.max(counts.largestRangeBytes, body.length);
        headers.push(
          { name: "Content-Range", value: `bytes ${start}-${end}/${archive.size}` },
          { name: "ETag", value: archive.etag },
          { name: "Accept-Ranges", value: "bytes" }
        );
      }
      headers.push({ name: "Content-Length", value: String(body.length) });
      await tab.rpc("Fetch.fulfillRequest", {
        requestId,
        responseCode: code,
        responseHeaders: headers,
        body: body.toString("base64")
      });
    };
    tab.on("Fetch.requestPaused", (params) =>
      respond(params).catch((error) => {
        if (!/Invalid InterceptionId/.test(error.message)) {
          errors.push(error.message);
          tab
            .rpc("Fetch.failRequest", { requestId: params.requestId, errorReason: "Failed" })
            .catch(() => {});
        }
      })
    );
    await tab.rpc("Fetch.enable", {
      patterns: [
        { urlPattern: "http*", requestStage: "Request" },
        ...(remote
          ? [
              {
                urlPattern: "https://assets.gridwild.com/osm/protomaps/*",
                requestStage: "Response"
              }
            ]
          : [])
      ]
    });
    const navigation = new URL(remote ? appUrl.href : harness.origin + "/");
    navigation.searchParams.set("gwBasemapDebug", "1");
    if (remote && !args.live)
      navigation.searchParams.set("gwBasemapManifest", manifest.manifest.url);
    await tab.rpc("Page.navigate", { url: navigation.href });
    await harness.waitFor(
      "!!window.GridWildOsmBasemap&&typeof map!=='undefined'&&typeof map.setView==='function'"
    );
    // Establish the local backend fixture before testing map data. Cold Chrome
    // startup under a large download can outlast the initial connection probe.
    await harness.waitFor(
      "!!window.GridWildConnectivity&&!!window.GridWildOnline&&typeof window.startGridWildOnlineBootstrap==='function'"
    );
    await tab.evaluate("startGridWildOnlineBootstrap({force:true})");
    await harness.waitFor("GridWildOnline.isReady()");
    await tab.evaluate("GridWildConnectivity.check('connection-check')");
    await harness.waitFor("GridWildConnectivity.getState().status==='online'");
    await tab.evaluate("GridWildOsmBasemap.retry('map-validation')");
    await harness.waitFor("GridWildOsmBasemap.status().ready");
    for (const location of locations) {
      for (const zoom of [8, 16.5, 19]) {
        await tab.evaluate(
          `map.setView([${location.lat},${location.lng}],${zoom},{animate:false});true`
        );
        await harness.waitFor(
          `Math.abs(map.getCenter().lat-(${location.lat}))<0.01&&Math.abs(map.getCenter().lng-(${location.lng}))<0.01&&Math.abs(map.getZoom()-${zoom})<0.01`
        );
        // Allow the debounced shard selection and tile loads to settle.
        await new Promise((resolve) => setTimeout(resolve, 600));
        await harness.waitFor(
          "GridWildOsmBasemap.status().ready&&!GridWildOsmBasemap.status().lastError"
        );
        // Empty natural terrain may legitimately have a single background color.
        const naturalTerrain =
          location.naturalTerrain || ["Attu", "Adak", "Rural Iowa"].includes(location.name);
        await harness.waitFor(
          painted("#map canvas.leaflet-tile", naturalTerrain && zoom > 8 ? 1 : 2)
        );
        if (zoom > 8) {
          const status = await tab.evaluate("GridWildOsmBasemap.status()");
          const shard = manifest.shards.find((row) => row.id === status.activeShardId);
          assert.equal(shard?.maxzoom, 15, `${location.name} uses detailed data at z${zoom}`);
        }
        checks.push({ location: location.name, zoom, passed: true });
        console.log(JSON.stringify(checks.at(-1)));
        if (
          zoom === 16.5 &&
          ["DC", "Honolulu", "Anchorage", "Apalachicola"].includes(location.name)
        ) {
          const shot = await tab.rpc("Page.captureScreenshot", { format: "png" });
          await fs.writeFile(
            path.join(output, location.name + ".png"),
            Buffer.from(shot.data, "base64")
          );
        }
      }
    }
    // Save a real area and prove that low-zoom context survives a cold restart.
    await tab.evaluate("map.setView([38.9113,-77.0767],16.5,{animate:false});true");
    await harness.waitFor("GridWildOsmBasemap.status().ready");
    await harness.waitFor("GridWildConnectivity.getState().offlineReady");
    await tab.evaluate("GridWildOfflineMap.prepare('center')");
    assert(
      await tab.evaluate(
        "GridWildOfflineMap.getState().ready&&!GridWildOfflineMap.getState().error"
      ),
      "Real vector data saves for offline use"
    );
    assert(
      await tab.evaluate(
        "GridWildOfflineMap.manifest().shards[0].minzoom===0&&GridWildOfflineMap.getState().area.maxZoom===15"
      ),
      "Saved area retains overview and detailed zoom levels"
    );
    checks.push({ name: "Save real vector area through zoom 15", passed: true });
    await harness.closeBrowser();
    harness.network(false);
    await harness.launch();
    await harness.openTab();
    const offlineTab = harness.tab;
    if (remote)
      await harness.browser.rpc("Browser.setPermission", {
        permission: { name: "geolocation" },
        setting: "granted",
        origin: appUrl.origin
      });
    await offlineTab.rpc("Emulation.setGeolocationOverride", {
      latitude: 38.9113,
      longitude: -77.0767,
      accuracy: 8
    });
    await offlineTab.rpc("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
    await offlineTab.rpc("Page.navigate", { url: remote ? appUrl.href : harness.origin + "/" });
    await harness.waitFor(
      "!!window.GridWildOfflineMap&&GridWildOfflineMap.getState().ready&&!!window.map?.setView&&!!window.GridWildOsmBasemap"
    );
    await harness.waitFor(
      "!!window.__gwLastUserLocation&&Math.abs(__gwLastUserLocation.lat-38.9113)<0.001&&Math.abs(__gwLastUserLocation.lng+77.0767)<0.001"
    );
    // The fixture is manually browsing the saved area; a late GPS follow move
    // must not pull it back to the harness's default coordinate or zoom.
    await offlineTab.evaluate(
      "window.__gwState.lockToLocation=false;window.pauseGridWildLocation?.();map.stop();true"
    );
    for (const zoom of [8, 16.5, 19]) {
      await offlineTab.evaluate(`map.setView([38.9113,-77.0767],${zoom},{animate:false});true`);
      await new Promise((resolve) => setTimeout(resolve, 600));
      await harness.waitFor(painted("#map canvas.leaflet-tile"));
      await harness.waitFor(painted("#gwOverviewMap canvas.leaflet-tile"));
      assert(
        Math.abs((await offlineTab.evaluate("map.getZoom()")) - zoom) < 0.01,
        "Offline check uses the requested zoom"
      );
      checks.push({
        name: "Main map and field inset after cold offline restart",
        zoom,
        passed: true
      });
      console.log(JSON.stringify(checks.at(-1)));
    }
    assert.deepEqual(errors, [], "No archive interception errors");
    const report = {
      manifest: manifestPath,
      checks,
      counts,
      errors,
      remote,
      build_id: manifest.build_id,
      manifest_sha256: createHash("sha256")
        .update(await fs.readFile(manifestPath))
        .digest("hex"),
      manifest_url: manifestUrl,
      app_url: remote ? appUrl.href : harness.origin,
      productionApiAccess: false,
      productionNetworkAccess: remote
    };
    await fs.writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ passed: checks.length, ...counts }));
  } catch (error) {
    try {
      console.error(
        JSON.stringify({
          diagnostic: await harness.tab.evaluate(
            "({status:window.GridWildOsmBasemap?.status(),connection:window.GridWildConnectivity?.getState(),online:window.GridWildOnline?.state(),center:window.map?.getCenter?.(),zoom:window.map?.getZoom?.(),canvases:document.querySelectorAll('#map canvas').length})"
          ),
          interceptionErrors: errors,
          browserErrors: harness.tab.errors
        })
      );
      const shot = await harness.tab.rpc("Page.captureScreenshot", { format: "png" });
      await fs.writeFile(path.join(output, "failure.png"), Buffer.from(shot.data, "base64"));
    } catch {
      /* Preserve the original failure if Chrome is unavailable. */
    }
    throw error;
  } finally {
    await harness.closeBrowser();
    harness.server.closeAllConnections();
    await new Promise((resolve) => harness.server.close(resolve));
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
