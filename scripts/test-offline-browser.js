// Real app + service worker, disposable Chrome, local server, no external services.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, ".netlify");
execFileSync(process.execPath, [path.join(__dirname, "build-offline.js")], { stdio: "inherit" });
fs.mkdirSync(output, { recursive: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let noNetwork = false,
  healthy = true,
  alternateRelease = false,
  origin,
  chrome,
  browser,
  tab,
  port;
let responseTransform = (body) => body;
const checks = [],
  calls = [];
const profile = path.join(output, "offline-browser-" + Date.now() + "-" + process.pid);
const playerId = "a55381c0-594c-49ea-9558-dda6687686ad";
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://local");
  calls.push(url.pathname);
  if (noNetwork) {
    req.socket.destroy();
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  if (url.pathname.startsWith("/.netlify/functions/")) {
    res.setHeader("Content-Type", "application/json");
    if (!healthy) {
      res.writeHead(503);
      res.end(JSON.stringify({ error: "Fixture service unavailable" }));
      return;
    }
    const body = {
      player: { id: playerId, username: "field-test", level: 1, wild_points: 0 },
      state: {},
      quests: [],
      surveys: [],
      player_surveys: [],
      player_inventory: [],
      player_equipment: {},
      player_achievements: [],
      identification_claims: [],
      niches: [],
      parties: [],
      members: [],
      messages: [],
      player_session: { token: "fixture-guest-token", expires_at: "2099-01-01T00:00:00Z" }
    };
    res.end(JSON.stringify(responseTransform(body, url.pathname)));
    return;
  }
  const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  if (
    !/^(?:index\.html|manifest\.webmanifest|favicon\.ico|connection-check\.json|gridwild-sw\.js|offline-manifest\.js|(?:js|css|vendor|assets|config)\/[\w./-]+)$/.test(
      relative
    ) ||
    relative.includes("..")
  ) {
    res.writeHead(404);
    res.end();
    return;
  }
  const file = path.join(root, relative);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader(
    "Content-Type",
    {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".json": "application/json",
      ".svg": "image/svg+xml",
      ".png": "image/png"
    }[path.extname(file)] || "application/octet-stream"
  );
  let body = fs.readFileSync(file);
  if (alternateRelease && relative === "offline-manifest.js")
    body = Buffer.from(
      body.toString().replace(/"version":\s*"[a-f0-9]+"/, '"version": "browser-update-test"')
    );
  res.end(body);
});
function connection(url) {
  const socket = new globalThis.WebSocket(url),
    pending = new Map(),
    errors = [],
    listeners = new Map();
  let id = 0;
  const ready = new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (pending.has(message.id)) {
      const job = pending.get(message.id);
      pending.delete(message.id);
      message.error ? job.reject(Error(message.error.message)) : job.resolve(message.result);
    }
    if (message.method === "Runtime.exceptionThrown")
      errors.push(
        message.params.exceptionDetails.exception?.description ||
          message.params.exceptionDetails.text
      );
    for (const listener of listeners.get(message.method) || []) listener(message.params);
  };
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return {
    socket,
    ready,
    rpc,
    errors,
    on(method, listener) {
      if (!listeners.has(method)) listeners.set(method, new Set());
      listeners.get(method).add(listener);
      return () => listeners.get(method).delete(listener);
    },
    evaluate: async (expression) => {
      const result = await rpc("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (result.exceptionDetails)
        throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    }
  };
}
async function waitFor(expression) {
  for (let n = 0; !(await tab.evaluate(expression)); n++) {
    if (n > 250) throw Error("Timed out: " + expression + " " + JSON.stringify(tab.errors));
    await pause(100);
  }
}
function check(name, passed) {
  assert(passed, name);
  checks.push({ name, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
}
async function openTab() {
  const target = await browser.rpc("Target.createTarget", { url: "about:blank" });
  const tabs = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  tab = connection(tabs.find((row) => row.id === target.targetId).webSocketDebuggerUrl);
  await tab.ready;
  await tab.rpc("Page.enable");
  await tab.rpc("Runtime.enable");
  await tab.rpc("Network.enable");
  await tab.rpc("Page.addScriptToEvaluateOnNewDocument", {
    source: "localStorage.setItem('gw_onboarded_v1','1');"
  });
  await tab.rpc("Network.setCacheDisabled", { cacheDisabled: true });
  await tab.rpc("Network.setBlockedURLs", {
    urls: [
      "*://assets.gridwild.com/*",
      "*://api.inaturalist.org/*",
      "*://*.openstreetmap.org/*",
      "*://fonts.googleapis.com/*",
      "*://fonts.gstatic.com/*",
      "*://*.cloudflare.com/*"
    ]
  });
  await tab.rpc("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true
  });
  await tab.rpc("Emulation.setGeolocationOverride", {
    latitude: 38.9,
    longitude: -77.03,
    accuracy: 8
  });
  await browser.rpc("Browser.setPermission", {
    permission: { name: "geolocation" },
    setting: "granted",
    origin
  });
  return target.targetId;
}
async function launch() {
  const previousPortFile = path.join(profile, "DevToolsActivePort");
  if (fs.existsSync(previousPortFile)) fs.unlinkSync(previousPortFile);
  const executable =
    process.env.GRIDWILD_TEST_CHROME ||
    [
      "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    ].find((file) => fs.existsSync(file));
  if (!executable) throw Error("Set GRIDWILD_TEST_CHROME to a Chrome executable.");
  chrome = spawn(
    executable,
    [
      "--headless",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-mode",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank"
    ],
    { windowsHide: true, stdio: "ignore" }
  );
  const portFile = path.join(profile, "DevToolsActivePort");
  let lines;
  for (let n = 0; !lines; n++) {
    if (n > 300) throw Error("Chrome did not start");
    try {
      const current = fs.readFileSync(portFile, "utf8").trim().split(/\r?\n/);
      if (current.length >= 2 && Number(current[0]) > 0) lines = current;
    } catch (error) {
      if (!["ENOENT", "EBUSY"].includes(error.code)) throw error;
    }
    if (lines) break;
    await pause(100);
  }
  port = lines[0];
  browser = connection("ws://127.0.0.1:" + port + lines[1]);
  await browser.ready;
}
async function checkSheetResume() {
  // Production returns inventory in a second request. A complete bootstrap
  // fixture alone misses the delayed refresh that used to collapse the sheets.
  responseTransform = (body, url) => {
    if (url.endsWith("/get-bootstrap")) delete body.player_inventory;
    return body;
  };
  try {
    await waitFor('!!document.querySelector("#gwFogProgressBody .gw-list")');
    await tab.evaluate(`
      window.originalRecent = GridWildTripFinds.recentPage;
      GridWildTripFinds.recentPage = (start, limit) => ({
        items: Array.from({length: 15}, (_, i) => ({id: i+1, taxon: "Plant"})).slice(start, start + limit),
        total: 15
      });
      window.dispatchEvent(new CustomEvent("gwRecentINatUpdated"));
      true`);
    check(
      "Me previews three recent observations and Show more reveals the rest of the fixture",
      await tab.evaluate(`(() => {
        const list = document.querySelector("#gwRecentINatList");
        const count = () => list.querySelectorAll(".gw-recent-inat-link").length;
        if (count() !== 3) return false;
        list.querySelector("[data-more-recent]").click();
        return count() === 15;
      })()`)
    );
    for (const name of ["me", "legend"]) {
      await tab.evaluate(`GridWildSheets.open("${name}")`);
      await pause(300);
      await tab.evaluate(`
        (() => {
          const body = document.querySelector(".gw-sheet.is-open .gw-sheet-body");
          body.scrollTop = body.scrollHeight;
          const top = body.scrollTop, first = body.firstElementChild;
          window.sheetStable = () => top > 0 && body.scrollTop === top && first.isConnected;
          window.detailsReady = false;
          window.addEventListener("gwBootstrapDetailsReady", () => { window.detailsReady = true; }, {once:true});
          return GridWildConnectivity.check("wake");
        })()`);
      await waitFor("window.detailsReady");
      await pause(150);
      check(`${name} retains its content and scroll position after wake`, await tab.evaluate("sheetStable()"));
    }
  } finally {
    responseTransform = (body) => body;
    await tab.evaluate("GridWildSheets.closeAll(); GridWildTripFinds.recentPage = window.originalRecent; true");
  }
}
async function runOfflineChecks() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  try {
    await launch();
    let target = await openTab();
    await tab.rpc("Page.navigate", { url: origin + "/" });
    await waitFor("window.GridWildConnectivity?.getState().offlineReady===true");
    await waitFor('window.GridWildConnectivity.getState().status==="online"');
    check(
      "The real app prepares all offline files and verifies its connection",
      await tab.evaluate(
        "!!navigator.serviceWorker.controller&&!!GridWildObservationEditor&&!!GridWildDraftStorage"
      )
    );
    await checkSheetResume();
    await tab.evaluate(
      `(async()=>{await GridWildDraftStorage.ready();const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;const dataUrl=canvas.toDataURL('image/png');await GridWildDraftObservations.upsertDraft({id:'offline-field-draft',status:'draft',editorSavedAt:new Date().toISOString(),createdAt:new Date().toISOString(),observedAt:new Date().toISOString(),notes:'Saved before going offline',location:{lat:38.9,lng:-77.03,source:'gps',accuracyMeters:8},photos:[{id:'photo-1',name:'leaf.png',dataUrl}],primaryPhotoId:'photo-1',handoff:{status:'not_sent'}});})()`
    );
    // Close the document completely. HTTP cache is disabled and the server refuses all requests.
    tab.socket.close();
    await browser.rpc("Target.closeTarget", { targetId: target });
    noNetwork = true;
    target = await openTab();
    await tab.rpc("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
    await tab.rpc("Page.navigate", { url: origin + "/?field-test=offline" });
    await waitFor("!!window.GridWildObservationEditor&&!!window.GridWildConnectivity");
    await tab.evaluate("GridWildDraftStorage.ready()");
    check(
      "A cold offline navigation loads the complete interface without the HTTP cache",
      await tab.evaluate(
        '!!navigator.serviceWorker.controller&&!!document.querySelector("#btnCamera")&&GridWildConnectivity.getState().status==="offline"'
      )
    );
    check(
      "Saved draft notes and full photo bytes are accessible after offline cold startup",
      await tab.evaluate(
        'GridWildDraftObservations.getDraft("offline-field-draft").notes==="Saved before going offline"&&GridWildDraftObservations.getDraft("offline-field-draft").photos[0].dataUrl.startsWith("data:image/png")'
      )
    );
    await tab.evaluate('GridWildObservationEditor.open("offline-field-draft")');
    await waitFor('!!document.querySelector("#gwObsNotes")');
    await tab.evaluate(
      `document.querySelector('#gwObsDetailsTab').click();document.querySelector('#gwObsNotes').value='Working edits survive phone sleep';window.beforeSleepWatch=__gwWatchId;window.beforeSleepEditor=document.querySelector('.gw-obs-backdrop');Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));true`
    );
    check("Phone hiding pauses the live GPS watch", await tab.evaluate("__gwWatchId===null"));
    await tab.rpc("Page.setWebLifecycleState", { state: "frozen" });
    await pause(200);
    await tab.rpc("Page.setWebLifecycleState", { state: "active" });
    await tab.evaluate(
      `Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));true`
    );
    await waitFor("__gwWatchId!==null");
    check(
      "Waking restarts GPS while retaining the same editor and unsaved notes",
      await tab.evaluate(
        'document.querySelector(".gw-obs-backdrop")===beforeSleepEditor&&document.querySelector("#gwObsNotes").value==="Working edits survive phone sleep"&&__gwWatchId!==beforeSleepWatch'
      )
    );
    await tab.evaluate("GridWildObservationEditor.save()");
    await waitFor('!document.querySelector(".gw-obs-backdrop")');
    check(
      "The editor can durably save updated notes while fully offline",
      await tab.evaluate(
        'GridWildDraftObservations.getDraft("offline-field-draft").notes==="Working edits survive phone sleep"'
      )
    );
    noNetwork = false;
    healthy = false;
    await tab.rpc("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });
    await tab.evaluate("GridWildConnectivity.check()");
    check(
      "A reachable network with unavailable GridWild service shows interrupted connection",
      await tab.evaluate('GridWildConnectivity.getState().status==="limited"')
    );
    healthy = true;
    await waitFor("!GridWildConnectivity.getState().recovering");
    await tab.evaluate("GridWildConnectivity.check()");
    check(
      "Reconnection restores the account without losing the offline draft",
      await tab.evaluate(
        'GridWildConnectivity.getState().status==="online"&&GridWildDraftObservations.getDraft("offline-field-draft").notes==="Working edits survive phone sleep"'
      )
    );
    for (const width of [320, 390]) {
      await tab.rpc("Emulation.setDeviceMetricsOverride", {
        width,
        height: 740,
        deviceScaleFactor: 1,
        mobile: true
      });
      await tab.evaluate('document.querySelector("#gwConnectionButton").click()');
      check(
        "Connection controls fit and receive taps at " + width + " px",
        await tab.evaluate(
          `(()=>{const button=document.querySelector('#gwConnectionButton'),panel=document.querySelector('#gwConnectionDetails'),box=button.getBoundingClientRect(),p=panel.getBoundingClientRect();return !panel.hidden&&box.left>=0&&box.right<=innerWidth&&p.left>=0&&p.right<=innerWidth&&document.elementFromPoint(box.left+box.width/2,box.top+box.height/2).closest('#gwConnectionButton')===button;})()`
        )
      );
      if (width === 390) {
        const shot = await tab.rpc("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(output, "offline-connection-mobile.png"),
          Buffer.from(shot.data, "base64")
        );
      }
      await tab.evaluate('document.querySelector("#gwConnectionClose").click()');
    }
    await tab.evaluate('GridWildObservationEditor.open("offline-field-draft")');
    await tab.evaluate(
      `document.querySelector('#gwObsNotes').value='Do not reload for an update';true`
    );
    alternateRelease = true;
    await tab.evaluate(
      "navigator.serviceWorker.getRegistration().then(registration=>registration.update())"
    );
    await waitFor("GridWildConnectivity.getState().updateAvailable");
    check(
      "A new release waits without reloading or replacing unsaved editor work",
      await tab.evaluate(
        'document.querySelector("#gwObsNotes").value==="Do not reload for an update"&&!!navigator.serviceWorker.controller'
      )
    );
    check(
      "The interface cache contains no API responses, probes, private photos, or external data",
      await tab.evaluate(
        `caches.keys().then(async names=>{const keys=(await Promise.all(names.filter(name=>name.startsWith('gridwild-shell-')).map(async name=>(await(await caches.open(name)).keys()).map(request=>request.url)))).flat();return keys.length>90&&keys.every(url=>!url.includes('/.netlify/')&&!url.includes('connection-check')&&new URL(url).origin===location.origin);})`
      )
    );
    assert.deepEqual(tab.errors, []);
    await tab.evaluate("GridWildObservationEditor.save()");
    const exited = new Promise((resolve) => chrome.once("exit", resolve));
    await browser.rpc("Browser.close");
    tab.socket.close();
    browser.socket.close();
    await Promise.race([exited, pause(8000)]);
    if (chrome.exitCode === null) {
      chrome.kill();
      await exited;
    }
    await pause(1500);
    noNetwork = true;
    await launch();
    await openTab();
    await tab.rpc("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
    await tab.rpc("Page.navigate", { url: origin + "/" });
    await waitFor("!!window.GridWildObservationEditor&&!!window.GridWildConnectivity");
    await tab.evaluate("GridWildDraftStorage.ready()");
    check(
      "A full browser restart offline restores the interface and the last saved draft",
      await tab.evaluate(
        'GridWildDraftObservations.getDraft("offline-field-draft").notes==="Do not reload for an update"&&GridWildConnectivity.getState().status==="offline"'
      )
    );
    check(
      "The waiting update can activate safely after all old tabs close",
      await tab.evaluate(
        "navigator.serviceWorker.getRegistration().then(registration=>!registration.waiting&&!!registration.active)"
      )
    );
    assert.deepEqual(tab.errors, []);
    fs.writeFileSync(
      path.join(output, "offline-browser-results.json"),
      JSON.stringify({ checks }, null, 2)
    );
  } finally {
    await Promise.race([browser?.rpc("Browser.close").catch(() => {}), pause(1000)]);
    tab?.socket.close();
    browser?.socket.close();
    if (chrome) {
      await pause(500);
      if (chrome.exitCode === null) chrome.kill();
    }
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
if (require.main === module)
  runOfflineChecks().catch((error) => {
    console.error(error.stack);
    process.exitCode = 1;
  });
async function closeBrowser() {
  if (!chrome) return;
  const running = () => chrome.exitCode === null && chrome.signalCode === null;
  const exited = !running()
    ? Promise.resolve()
    : new Promise((resolve) => chrome.once("exit", resolve));
  await Promise.race([browser?.rpc("Browser.close").catch(() => {}), pause(500)]);
  tab?.socket.close();
  browser?.socket.close();
  await Promise.race([exited, pause(20000)]);
  if (running()) {
    chrome.kill();
    await Promise.race([exited, pause(8000)]);
  }
  if (running()) throw Error("Disposable Chrome did not shut down.");
  await pause(2500);
}
module.exports = {
  server,
  launch,
  openTab,
  waitFor,
  closeBrowser,
  get tab() {
    return tab;
  },
  get browser() {
    return browser;
  },
  get origin() {
    return origin;
  },
  get calls() {
    return calls;
  },
  playerId,
  network: (value) => {
    noNetwork = !value;
  },
  transform: (fn) => {
    responseTransform = fn;
  },
  start: async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = "http://127.0.0.1:" + server.address().port;
  }
};
