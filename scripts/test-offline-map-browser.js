// Real vector renderer, PMTiles reader, IndexedDB and service worker. All data local.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const harness = require("./test-offline-browser");
const output = path.join(__dirname, "..", ".netlify"),
  checks = [];
const url = "https://assets.gridwild.com/osm/protomaps/shards/offline-test/test.pmtiles";
const questId = "756fcd1a-5706-4b05-912e-e9148a543184",
  lat = 38.9,
  lng = -77.03;
const ix = Math.floor((6378137 * lng * Math.PI) / 180 / 6.096),
  iy = Math.floor((6378137 * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 6.096);
harness.transform((body) => ({
  ...body,
  state: { active_quest_id: questId },
  quests: [
    {
      id: questId,
      title: "Offline map field test",
      description: "Visit this saved target",
      status: "active",
      quest_type: "explore",
      recipe: {
        targetLocation: "area_3x3",
        target: { mode: "area_3x3", ix, iy, lat, lng, radiusCells: 4 },
        quantity: 3,
        iconicTaxon: "Plantae",
        evidence: "photo_gps20"
      },
      player_quests: [{ player_id: harness.playerId, status: "active" }],
      quest_evidence: []
    }
  ]
}));
const check = (name, value) => {
  assert(value, name);
  checks.push({ name, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const varint = (value) => {
  const out = [];
  do {
    const byte = value % 128;
    value = Math.floor(value / 128);
    out.push(byte | (value ? 128 : 0));
  } while (value);
  return Buffer.from(out);
};
const field = (number, value) => Buffer.concat([varint(number * 8), varint(value)]);
const bytes = (number, value) =>
  Buffer.concat([varint(number * 8 + 2), varint(value.length), value]);
const packed = (number, values) => bytes(number, Buffer.concat(values.map(varint)));
function vectorTile() {
  const feature = (type, geometry, tags = []) =>
    Buffer.concat([field(1, 1), packed(2, tags), field(3, type), packed(4, geometry)]);
  const layer = (name, features, properties = false) =>
    bytes(
      3,
      Buffer.concat([
        bytes(1, Buffer.from(name)),
        ...features.map((f) => bytes(2, f)),
        ...(properties
          ? [bytes(3, Buffer.from("kind")), bytes(4, bytes(1, Buffer.from("major_road")))]
          : []),
        field(5, 4096),
        field(15, 2)
      ])
    );
  return Buffer.concat([
    layer("earth", [feature(3, [9, 0, 0, 26, 8192, 0, 0, 8192, 8191, 0, 15])]),
    layer(
      "roads",
      [
        feature(2, [9, 0, 2048, 10, 8192, 4096], [0, 0]),
        ...Array.from({ length: 33 }, (_, i) => feature(2, [9, 0, i * 256, 10, 8192, 0], [0, 0]))
      ],
      true
    )
  ]);
}
async function archiveFixture() {
  const moduleSource = fs.readFileSync(
    path.join(__dirname, "..", "vendor/pmtiles/pmtiles-3.2.1.esm.js"),
    "utf8"
  );
  const { zxyToTileId } = await import(
    "data:text/javascript;base64," + Buffer.from(moduleSource).toString("base64")
  );
  const ids = new Set();
  for (let z = 0; z <= 15; z++) {
    const n = 2 ** z,
      x0 = Math.floor(((lng + 180) / 360) * n),
      y0 = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    for (let dx = -5; dx <= 5; dx++)
      for (let dy = -5; dy <= 5; dy++) {
        const x = x0 + dx,
          y = y0 + dy;
        if (x >= 0 && y >= 0 && x < n && y < n) ids.add(zxyToTileId(z, x, y));
      }
  }
  const entries = [...ids].sort((a, b) => a - b),
    tile = vectorTile();
  let previous = 0;
  const root = Buffer.concat([
    varint(entries.length),
    ...entries.map((id) => {
      const delta = id - previous;
      previous = id;
      return varint(delta);
    }),
    ...entries.map(() => varint(1)),
    ...entries.map(() => varint(tile.length)),
    ...entries.map(() => varint(1))
  ]);
  assert(root.length + 127 < 16384);
  const header = Buffer.alloc(16384);
  header.write("PMTiles");
  header[7] = 3;
  for (const [offset, value] of [
    [8, 127],
    [16, root.length],
    [24, 127 + root.length],
    [56, 16384],
    [64, tile.length],
    [72, entries.length],
    [80, entries.length],
    [88, 1]
  ])
    header.writeBigUInt64LE(BigInt(value), offset);
  header[96] = 1;
  header[97] = 1;
  header[98] = 1;
  header[99] = 1;
  header[100] = 0;
  header[101] = 15;
  for (const [offset, value] of [
    [102, -78],
    [106, 38],
    [110, -76],
    [114, 40],
    [119, lng],
    [123, lat]
  ])
    header.writeInt32LE(Math.round(value * 1e7), offset);
  root.copy(header, 127);
  return Buffer.concat([header, tile]);
}
let fixture,
  offline = false,
  providerRequests = 0;
const fixtureErrors = [];
async function load(offlineMode = false) {
  offline = offlineMode;
  await harness.launch();
  await harness.openTab();
  const tab = harness.tab;
  await tab.rpc("Network.setBlockedURLs", {
    urls: [
      "*://api.inaturalist.org/*",
      "*://*.openstreetmap.org/*",
      "*://fonts.googleapis.com/*",
      "*://fonts.gstatic.com/*"
    ]
  });
  const intercept = async ({ requestId, request }) => {
    const isArchive = request.url === url,
      isManifest = request.url.includes("/osm/protomaps/shards/current.json");
    if (isArchive || isManifest) providerRequests++;
    if (offline || (!isArchive && !isManifest)) {
      await tab.rpc("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" });
      return;
    }
    let body,
      headers = [{ name: "Access-Control-Allow-Origin", value: "*" }],
      responseCode = 200;
    if (isManifest) {
      body = Buffer.from(
        JSON.stringify({
          shards: [{ id: "test", url, bbox: [-78, 38, -76, 40], minzoom: 0, maxzoom: 15 }]
        })
      );
      headers.push({ name: "Content-Type", value: "application/json" });
    } else {
      const range = Object.entries(request.headers).find(
        ([key]) => key.toLowerCase() === "range"
      )?.[1];
      const match = /^bytes=(\d+)-(\d+)$/.exec(range || "");
      assert(match, "Archive downloads must use byte ranges");
      const start = Number(match[1]),
        end = Math.min(Number(match[2]), fixture.length - 1);
      body = fixture.subarray(start, end + 1);
      responseCode = 206;
      headers.push(
        { name: "Content-Range", value: `bytes ${start}-${end}/${fixture.length}` },
        { name: "ETag", value: '"offline-fixture"' },
        { name: "Access-Control-Expose-Headers", value: "Content-Range,ETag,Content-Length" }
      );
    }
    headers.push({ name: "Content-Length", value: String(body.length) });
    await tab.rpc("Fetch.fulfillRequest", {
      requestId,
      responseCode,
      responseHeaders: headers,
      body: body.toString("base64")
    });
  };
  tab.on("Fetch.requestPaused", (params) => {
    intercept(params).catch((error) => {
      // Chrome can cancel a tile between interception and our local fixture response.
      if (!/Invalid InterceptionId/.test(error.message)) fixtureErrors.push(error.message);
    });
  });
  await tab.rpc("Fetch.enable", { patterns: [{ urlPattern: "https://assets.gridwild.com/*" }] });
  if (offlineMode)
    await tab.rpc("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
  await tab.rpc("Page.navigate", { url: harness.origin + "/" });
  await harness.waitFor(
    "!!window.GridWildOfflineMap&&!!window.GridWildOsmBasemap&&!!window.GridWildQuestContinuity"
  );
  await tab.evaluate("GridWildOfflineMap.ready()");
  return tab;
}
const painted = (selector) =>
  `(()=>{for(const c of document.querySelectorAll(${JSON.stringify(selector)})){if(!c.width||!c.height)continue;const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const colors=new Set();for(let i=0;i<data.length;i+=64)if(data[i+3]>0)colors.add(data[i]+','+data[i+1]+','+data[i+2]);if(colors.size>1)return true;}return false;})()`;
(async () => {
  fixture = await archiveFixture();
  await harness.start();
  let tab;
  try {
    tab = await load();
    await harness.waitFor(
      "GridWildConnectivity.getState().offlineReady&&!!GridWildQuestLayer.getActiveQuest()&&GridWildOsmBasemap.status().ready"
    );
    await tab.evaluate(
      `map.setView([${lat},${lng}],16.5,{animate:false});document.querySelector('#gwConnectionButton').click();document.querySelector('#gwOfflineMapQuest').click();true`
    );
    await harness.waitFor(
      "GridWildOfflineMap.getState().ready&&!GridWildOfflineMap.getState().downloading"
    );
    const original = await tab.evaluate("JSON.stringify(GridWildOfflineMap.getState().area)");
    check(
      "The normal Save quest area control downloads and durably verifies a complete vector map",
      await tab.evaluate(
        "GridWildOfflineMap.getState().ready&&GridWildOfflineMap.getState().completed===GridWildOfflineMap.getState().total&&GridWildOfflineMap.getState().total>15&&GridWildOfflineMap.getState().area.maxZoom===15"
      )
    );
    for (const width of [320, 390]) {
      await tab.rpc("Emulation.setDeviceMetricsOverride", {
        width,
        height: 740,
        deviceScaleFactor: 1,
        mobile: true
      });
      check(
        "Offline map controls fit and receive taps at " + width + " px",
        await tab.evaluate(
          "(()=>{const p=document.querySelector('#gwConnectionDetails'),b=document.querySelector('#gwOfflineMapCenter');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return p.scrollWidth<=p.clientWidth+1&&r.left>=0&&r.right<=innerWidth&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b;})()"
        )
      );
      check(
        "The connection panel stays above the active quest at " + width + " px",
        await tab.evaluate(
          "(()=>{const b=document.querySelector('#gwConnectionClose');b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b;})()"
        )
      );
    }
    await tab.evaluate(
      "(async()=>{window.originalDownload=GridWildOsmBasemap.downloadArchive;window.savedHeader=await GridWildOfflineMap.readHeader(" +
        JSON.stringify(url) +
        ");GridWildOsmBasemap.downloadArchive=async(_url,signal)=>({getHeader:async()=>savedHeader,getZxy:()=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('interrupted')),{once:true}))});window.cancelJob=GridWildOfflineMap.prepare('center');return true;})()"
    );
    await harness.waitFor(
      "GridWildOfflineMap.getState().downloading&&GridWildOfflineMap.getState().total>0"
    );
    await tab.evaluate("document.querySelector('#gwOfflineMapCancel').click();cancelJob");
    check(
      "Cancel keeps the previous complete saved area",
      (await tab.evaluate("JSON.stringify(GridWildOfflineMap.getState().area)")) === original &&
        (await tab.evaluate(
          "GridWildOfflineMap.getState().ready&&!GridWildOfflineMap.getState().downloading&&GridWildOfflineMap.getState().error.includes('canceled')"
        ))
    );
    await tab.evaluate(
      "GridWildOsmBasemap.downloadArchive=async()=>({getHeader:async()=>savedHeader,getZxy:async()=>{throw new Error('Fixture connection lost mid-download')}});GridWildOfflineMap.prepare('center')"
    );
    check(
      "A failed download preserves the previous area and reports the error",
      (await tab.evaluate("JSON.stringify(GridWildOfflineMap.getState().area)")) === original &&
        (await tab.evaluate("GridWildOfflineMap.getState().error.includes('connection lost')"))
    );
    await tab.evaluate(
      "GridWildOsmBasemap.downloadArchive=originalDownload;window.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='tiles')throw new DOMException('Fixture full device','QuotaExceededError');return originalPut.apply(this,args)};GridWildOfflineMap.prepare('center')"
    );
    await tab.evaluate("IDBObjectStore.prototype.put=originalPut");
    check(
      "A device-storage write failure rolls back the whole replacement",
      (await tab.evaluate("JSON.stringify(GridWildOfflineMap.getState().area)")) === original &&
        (await tab.evaluate(
          "GridWildOfflineMap.getState().ready&&GridWildOfflineMap.getState().error.includes('full device')"
        ))
    );
    await tab.evaluate(
      "window.largeTile=new Uint8Array(17*1024*1024).buffer;GridWildOsmBasemap.downloadArchive=async()=>({getHeader:async()=>savedHeader,getZxy:async()=>({data:largeTile})});GridWildOfflineMap.prepare('center')"
    );
    check(
      "The download size limit preserves the old map instead of saving a partial area",
      (await tab.evaluate("JSON.stringify(GridWildOfflineMap.getState().area)")) === original &&
        (await tab.evaluate("GridWildOfflineMap.getState().error.includes('32 MB')"))
    );
    await tab.evaluate(
      "GridWildOsmBasemap.downloadArchive=originalDownload;window.largeTile=null;true"
    );
    await tab.evaluate(
      "map.setView([45,-120],16,{animate:false});GridWildOfflineMap.prepare('center')"
    );
    check(
      "Unsupported coverage leaves the saved area available",
      (await tab.evaluate("JSON.stringify(GridWildOfflineMap.getState().area)")) === original &&
        (await tab.evaluate("GridWildOfflineMap.getState().error.includes('whole area')"))
    );
    await tab.evaluate(
      `map.setView([${lat},${lng}],16.5,{animate:false});window.originalManifest=GridWildOsmBasemap.loadManifest;GridWildOsmBasemap.loadManifest=async()=>({shards:[{url:${JSON.stringify(url)},bbox:[-78,38,-76,40],minzoom:0,maxzoom:10}]});GridWildOfflineMap.prepare('center')`
    );
    check(
      "A successful replacement reports regional detail and replaces old tile records",
      await tab.evaluate(
        "GridWildOfflineMap.getState().ready&&GridWildOfflineMap.getState().area.maxZoom===10&&document.querySelector('#gwOfflineMapMessage').textContent.includes('Regional detail')"
      )
    );
    await tab.evaluate(
      "new Promise(resolve=>{const r=indexedDB.open('gridwild-offline-map',1);r.onsuccess=()=>{const db=r.result,t=db.transaction('tiles'),q=t.objectStore('tiles').getAllKeys();q.onsuccess=()=>{window.regionalKeys=q.result;};t.oncomplete=()=>{db.close();resolve(true)}}})"
    );
    check(
      "Replacing an area frees its old high-detail tiles",
      await tab.evaluate(
        "regionalKeys.length===GridWildOfflineMap.getState().total&&regionalKeys.every(k=>Number(k.split('/')[0])<=10)"
      )
    );
    await tab.evaluate(
      "GridWildOsmBasemap.loadManifest=originalManifest;window.releaseTiles=null;window.tileGate=new Promise(resolve=>releaseTiles=resolve);GridWildOsmBasemap.downloadArchive=async(...args)=>{const a=await originalDownload(...args);return {getHeader:()=>a.getHeader(),getZxy:async(...coords)=>{await tileGate;return a.getZxy(...coords)}}};window.conflictJob=GridWildOfflineMap.prepare('quest');true"
    );
    await harness.waitFor(
      "GridWildOfflineMap.getState().downloading&&GridWildOfflineMap.getState().total>0"
    );
    await tab.evaluate(
      "new Promise((resolve,reject)=>{const r=indexedDB.open('gridwild-offline-map',1);r.onsuccess=()=>{const db=r.result,t=db.transaction(['meta','tiles'],'readwrite');t.objectStore('meta').put({version:'another-tab-removal',package:null},'current');t.objectStore('tiles').clear();t.oncomplete=()=>{db.close();resolve(true)};t.onerror=()=>reject(t.error)}})"
    );
    await tab.evaluate("releaseTiles();conflictJob");
    check(
      "An older download cannot resurrect an area removed by another tab",
      await tab.evaluate(
        "!GridWildOfflineMap.getState().ready&&!GridWildOfflineMap.getState().area&&GridWildOfflineMap.getState().error.includes('another tab')"
      )
    );
    await tab.evaluate(
      "GridWildOsmBasemap.downloadArchive=originalDownload;GridWildOfflineMap.prepare('quest')"
    );
    check(
      "A fresh retry can save the quest area after a tab conflict",
      await tab.evaluate(
        "GridWildOfflineMap.getState().ready&&GridWildOfflineMap.getState().area.maxZoom===15&&!GridWildOfflineMap.getState().error"
      )
    );
    await tab.evaluate(
      `map.setView([${lat},${lng}],16.5,{animate:false});document.querySelector('#gwConnectionClose').click();true`
    );
    await harness.closeBrowser();
    harness.network(false);
    providerRequests = 0;
    tab = await load(true);
    await harness.waitFor(
      "GridWildOfflineMap.getState().ready&&GridWildQuestContinuity.getState().restored"
    );
    for (const zoom of [16.25, 16.5, 19]) {
      await tab.evaluate(
        `map.setView([${lat},${lng}],${zoom},{animate:false});GridWildOverviewMap.syncFromMainMap();true`
      );
      await harness.waitFor(painted("#map canvas.leaflet-tile"));
      await harness.waitFor(painted("#gwOverviewMap canvas.leaflet-tile"));
      check(
        "Main map and inset render saved vector features after a cold offline restart at zoom " +
          zoom,
        true
      );
    }
    check(
      "Cold offline map startup does not request manifests or archive byte ranges",
      providerRequests === 0
    );
    await tab.evaluate(
      "document.querySelector('#gwConnectionButton').click();map.setView([39.2,-77.5],16.5,{animate:false});true"
    );
    await harness.waitFor(
      "document.querySelector('#gwOfflineMapMessage').textContent.includes('outside')"
    );
    check("The connection panel explains when the view is outside saved coverage", true);
    await tab.evaluate("document.querySelector('#gwOfflineMapShow').click();true");
    await pause(500);
    await tab.evaluate(
      "document.querySelector('#gwOfflineMapMessage').scrollIntoView({block:'center'});true"
    );
    const screenshot = await tab.rpc("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(output, "offline-map-mobile.png"),
      Buffer.from(screenshot.data, "base64")
    );
    await tab.evaluate(
      "new Promise((resolve,reject)=>{const r=indexedDB.open('gridwild-offline-map',1);r.onsuccess=()=>{const db=r.result,t=db.transaction('tiles','readwrite'),s=t.objectStore('tiles'),q=s.get('0/0/0');q.onsuccess=()=>{const tile=q.result;new Uint8Array(tile.data)[0]^=255;s.put(tile,'0/0/0')};t.oncomplete=()=>{db.close();resolve(true)};t.onerror=()=>reject(t.error)}})"
    );
    check(
      "Damaged tile bytes are rejected and remove map readiness",
      await tab.evaluate(
        `GridWildOfflineMap.readTile(${JSON.stringify(url)},0,0,0).then(tile=>!tile&&!GridWildOfflineMap.getState().ready&&GridWildOfflineMap.getState().error.includes('could not be read'))`
      )
    );
    await tab.evaluate(
      "new Promise((resolve,reject)=>{const r=indexedDB.open('gridwild-offline-map',1);r.onsuccess=()=>{const db=r.result,t=db.transaction('tiles','readwrite'),s=t.objectStore('tiles'),q=s.openCursor();q.onsuccess=()=>{const c=q.result;if(c)c.delete();};t.oncomplete=()=>{db.close();resolve(true)};t.onerror=()=>reject(t.error)}})"
    );
    await harness.closeBrowser();
    tab = await load(true);
    check(
      "An evicted map tile prevents a false ready indication after restart",
      await tab.evaluate(
        "!GridWildOfflineMap.getState().ready&&GridWildOfflineMap.getState().error.includes('incomplete')"
      )
    );
    await tab.evaluate("GridWildOfflineMap.remove()");
    check(
      "Removing the saved map works offline and clears its readiness",
      await tab.evaluate(
        "!GridWildOfflineMap.getState().ready&&!GridWildOfflineMap.getState().area"
      )
    );
    assert.deepEqual(tab.errors, []);
    assert.deepEqual(fixtureErrors, []);
    fs.writeFileSync(
      path.join(output, "offline-map-browser-results.json"),
      JSON.stringify({ checks }, null, 2)
    );
  } catch (error) {
    if (tab) {
      const image = await tab.rpc("Page.captureScreenshot", { format: "png" }).catch(() => null);
      if (image)
        fs.writeFileSync(
          path.join(output, "offline-map-failure.png"),
          Buffer.from(image.data, "base64")
        );
      console.error(
        await tab
          .evaluate(
            "JSON.stringify({state:GridWildOfflineMap.getState(),basemap:GridWildOsmBasemap.status(),center:map.getCenter(),zoom:map.getZoom(),canvases:[...document.querySelectorAll('canvas.leaflet-tile')].map(c=>({parent:c.closest('.leaflet-container')?.id,width:c.width,colors:(()=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data,s=new Set();for(let i=0;i<d.length;i+=64)if(d[i+3])s.add(d[i]+','+d[i+1]+','+d[i+2]);return s.size})()}))})"
          )
          .catch(() => "Could not inspect failed browser")
      );
    }
    throw error;
  } finally {
    await harness.closeBrowser().catch(() => {});
    harness.server.closeAllConnections();
    await new Promise((resolve) => harness.server.close(resolve));
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
