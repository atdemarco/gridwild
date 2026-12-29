// Isolated browser checks: real IndexedDB and app modules, local account/storage fixtures.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http");
const { spawn } = require("node:child_process"),
  assert = require("node:assert/strict");
const { database, handler } = require("./test-draft-backup");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, ".netlify");
fs.mkdirSync(output, { recursive: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fixture = database(),
  checks = [];
let origin, chrome, port, browserConnection, active;
let htmlTransform = (value) => value,
  requestExtension = null;
let failPhoto = false,
  corruptDownload = false;
const uploadCounts = new Map();
const profile = path.join(output, "draft-storage-browser-" + Date.now());
const api = new Map(
  [
    "draft-photo.js",
    "upsert-draft-observations.js",
    "get-draft-observations.js",
    "delete-draft-observation.js"
  ].map((name) => [name.replace(/\.js$/, ""), handler(name, fixture)])
);
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>GridWild draft recovery test</title><link rel="stylesheet" href="/css/gw-shell.css"><div id="sheetMeBody"></div><input id="cameraInput" type="file" hidden>
<script>
window.alert=()=>{throw Error('Native alert used')};window.confirm=()=>{throw Error('Native confirm used')};
window.fixtureAccount=localStorage.getItem('fixture-account')||'account-a';window.pauseCloud=true;
window.switchAccount=id=>{fixtureAccount=id;localStorage.setItem('fixture-account',id);if(id==='device')localStorage.removeItem('gwAccount');else localStorage.setItem('gwAccount',JSON.stringify({playerId:id,username:id}));window.dispatchEvent(new CustomEvent('gwAccountChanged'));};
if(fixtureAccount!=='device')localStorage.setItem('gwAccount',JSON.stringify({playerId:fixtureAccount,username:fixtureAccount}));
window.GridWildAccount={getAccount:()=>JSON.parse(localStorage.getItem('gwAccount')||'null'),isSignedIn:()=>fixtureAccount!=='device'&&!pauseCloud,renderAccountCardHtml:()=>''};
const actualFetch=window.fetch.bind(window);window.fetch=(address,options)=>{if(new URL(address,location.href).origin!==location.origin)throw Error('External fixture requests are disabled');return actualFetch(address,options);};
window.fixtureCall=async(name,body={})=>{const response=await fetch('/.netlify/functions/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,player_id:fixtureAccount,session_token:'session:'+fixtureAccount})});const result=await response.json();if(!response.ok){const error=new Error(result.error);error.status=response.status;throw error;}return result;};
window.GridWildAPI={getPlayerId:()=>fixtureAccount,getSessionToken:()=> 'session:'+fixtureAccount,getDraftObservationMirrors:(options={})=>fixtureCall('get-draft-observations',options),upsertDraftObservationMirrors:drafts=>fixtureCall('upsert-draft-observations',{drafts}),deleteDraftObservationMirror:(id,at,receipt)=>fixtureCall('delete-draft-observation',{draft_id:id,remote_updated_at:at,receipt}),draftPhotoBackup:payload=>fixtureCall('draft-photo',payload)};
window.GridWildINatAuth={refresh:async()=>({user:{id:42,login:'fixture'}}),getUser:()=>({id:42}),getUsername:()=> 'fixture',isConnected:()=>true};window.GridWildQuests={openQuestConfirmDialog:async()=>true};window.showGridWildToast=message=>window.lastToast=message;
window.makeDraft=id=>{const canvas=document.createElement('canvas');canvas.width=200;canvas.height=200;const c=canvas.getContext('2d');c.fillStyle='#4c7752';c.fillRect(0,0,200,200);const dataUrl=canvas.toDataURL('image/png');return {id,status:'draft',editorSavedAt:new Date().toISOString(),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),observedAt:new Date().toISOString(),notes:'Original field note',location:{lat:38.9,lng:-77,accuracyMeters:8},suggestedId:{kingdom:'Unknown'},captiveCultivated:'unsure',primaryPhotoId:'photo-1',photos:[{id:'photo-1',name:'leaf.png',dataUrl},{id:'photo-2',name:'detail.png',dataUrl}],handoff:{status:'not_sent'}};};
if(new URLSearchParams(location.search).has('legacy')&&!localStorage.getItem('fixture-seeded')){const guest=makeDraft('legacy-guest'),other=makeDraft('other-account');other.handoff.gridwildPlayerId='account-b';localStorage.setItem('gw_draft_observations_v1',JSON.stringify([guest,other]));localStorage.setItem('fixture-original-image',guest.photos[0].dataUrl);localStorage.setItem('fixture-seeded','true');}
window.originalPut=IDBObjectStore.prototype.put;
if(new URLSearchParams(location.search).has('failMigration'))IDBObjectStore.prototype.put=function(value,...args){if(this.name==='photos')throw new DOMException('Fixture storage full','QuotaExceededError');return originalPut.call(this,value,...args);};
</script>
<script src="/js/gw-photo-gestures.js"></script><script src="/js/gw-draft-storage.js"></script><script src="/js/gw-draft-observations.js"></script><script src="/js/gw-draft-backup.js"></script><script src="/js/gw-observation-editor.js"></script><script src="/js/mobilepanels.js"></script><script>window.fixtureReady=true;initGridWildMobilePanels();</script>`;
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://local");
    if (requestExtension && (await requestExtension(req, res, url))) return;
    if (url.pathname === "/fixture") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(htmlTransform(html));
      return;
    }
    if (url.pathname === "/css/gw-shell.css") {
      res.writeHead(200, { "Content-Type": "text/css" });
      res.end(fs.readFileSync(path.join(root, "css/gw-shell.css")));
      return;
    }
    if (/^\/js\/(?:gw-[a-z-]+|mobilepanels)\.js$/.test(url.pathname)) {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      res.end(fs.readFileSync(path.join(root, url.pathname)));
      return;
    }
    if (url.pathname.startsWith("/objects/")) {
      const token = fixture.tokens.get(url.pathname.split("/").at(-1));
      if (!token) {
        res.writeHead(403);
        res.end();
        return;
      }
      if (req.method === "PUT" && token.action === "upload") {
        uploadCounts.set(token.key, (uploadCounts.get(token.key) || 0) + 1);
        if (failPhoto && fixture.files.size === 1) {
          res.writeHead(503);
          res.end("Fixture interrupted");
          return;
        }
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        fixture.files.set(token.key, Buffer.concat(chunks));
        res.writeHead(200);
        res.end("{}");
        return;
      }
      if (req.method === "GET" && token.action === "download" && fixture.files.has(token.key)) {
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
        res.end(corruptDownload ? Buffer.from("broken") : fixture.files.get(token.key));
        return;
      }
      res.writeHead(403);
      res.end();
      return;
    }
    const name = url.pathname.split("/").at(-1),
      run = api.get(name);
    if (run && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw),
        result = await run(body, body.player_id, body.session_token);
      res.writeHead(result.status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
      });
      res.end(
        JSON.stringify(result.data).replaceAll(
          "https://private.example.test/",
          origin + "/objects/"
        )
      );
      return;
    }
    res.writeHead(404);
    res.end();
  } catch (error) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: error.message }));
  }
});
function connect(url) {
  const socket = new globalThis.WebSocket(url),
    pending = new Map(),
    errors = [];
  let id = 0;
  const ready = new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (pending.has(message.id)) {
      const p = pending.get(message.id);
      pending.delete(message.id);
      message.error ? p.reject(Error(message.error.message)) : p.resolve(message.result);
    }
    if (message.method === "Runtime.exceptionThrown")
      errors.push(
        message.params.exceptionDetails.exception?.description ||
          message.params.exceptionDetails.text
      );
  };
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const key = ++id;
      pending.set(key, { resolve, reject });
      socket.send(JSON.stringify({ id: key, method, params }));
    });
  return {
    socket,
    ready,
    rpc,
    errors,
    evaluate: async (expression) => {
      const r = await rpc("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (r.exceptionDetails)
        throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    }
  };
}
async function waitFor(page, expression) {
  for (let n = 0; !(await page.evaluate(expression)); n++) {
    if (n > 150) throw Error("Timed out: " + expression + " errors=" + JSON.stringify(page.errors));
    await pause(100);
  }
}
async function page(context, url = origin + "/fixture") {
  const target = await browserConnection.rpc("Target.createTarget", {
    url: "about:blank",
    ...(context ? { browserContextId: context } : {})
  });
  const tabs = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  const tab = connect(tabs.find((item) => item.id === target.targetId).webSocketDebuggerUrl);
  await tab.ready;
  await tab.rpc("Page.enable");
  await tab.rpc("Runtime.enable");
  await tab.rpc("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true
  });
  await tab.rpc("Page.navigate", { url });
  await waitFor(tab, "window.fixtureReady===true");
  return tab;
}
async function launch(url) {
  const portFile = path.join(profile, "DevToolsActivePort");
  if (fs.existsSync(portFile)) fs.unlinkSync(portFile);
  const executable =
    process.env.GRIDWILD_TEST_CHROME ||
    [
      "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/usr/bin/google-chrome",
      "/usr/bin/chromium"
    ].find((file) => fs.existsSync(file));
  if (!executable) throw Error("Set GRIDWILD_TEST_CHROME to a Chrome/Chromium executable.");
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
  port = null;
  for (let n = 0; !port; n++) {
    if (n > 300) throw Error(`Chrome did not start (exit ${chrome.exitCode ?? "still starting"})`);
    try {
      port = fs.readFileSync(portFile, "utf8").split("\n")[0];
    } catch {}
    if (!port) await pause(100);
  }
  const endpoint = fs.readFileSync(portFile, "utf8").trim().split("\n")[1].trim();
  browserConnection = connect("ws://127.0.0.1:" + port + endpoint);
  await browserConnection.ready;
  active = await page(null, url);
}
async function closeBrowser() {
  if (!chrome) return;
  const exited =
    chrome.exitCode !== null
      ? Promise.resolve()
      : new Promise((resolve) => chrome.once("exit", resolve));
  await Promise.race([browserConnection.rpc("Browser.close").catch(() => {}), pause(500)]);
  active?.socket.close();
  browserConnection.socket.close();
  await Promise.race([exited, pause(20000)]);
  if (chrome.exitCode === null) {
    chrome.kill();
    await Promise.race([exited, pause(8000)]);
  }
  if (chrome.exitCode === null) throw Error("Disposable Chrome process did not shut down.");
  for (let n = 0; n < 50; n++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`, {
        signal: globalThis.AbortSignal.timeout(300)
      });
      await pause(100);
    } catch {
      break;
    }
  }
  await pause(2500);
}
function check(name, passed) {
  assert(passed, name);
  checks.push({ name, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
}
async function offline(page, enabled) {
  await page.rpc("Network.enable");
  await page.rpc("Network.emulateNetworkConditions", {
    offline: enabled,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0
  });
}
async function runDraftStorageChecks() {
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = "http://127.0.0.1:" + server.address().port;
    await launch(origin + "/fixture?legacy&failMigration");
    await waitFor(active, "!!GridWildDraftStorage.getState().error");
    check(
      "Failed IndexedDB migration keeps the original browser-storage draft copy",
      await active.evaluate("!!localStorage.getItem('gw_draft_observations_v1')")
    );
    await active.evaluate("IDBObjectStore.prototype.put=originalPut;GridWildDraftStorage.retry()");
    check(
      "Migration removes legacy photo strings only after the full transaction commits",
      await active.evaluate(
        "localStorage.getItem('gw_draft_observations_v1')===null&&GridWildDraftStorage.getState().guestDrafts===1&&GridWildDraftObservations.loadDrafts().length===0"
      )
    );
    await active.evaluate("GridWildDraftStorage.adoptGuestDrafts()");
    check(
      "Explicit recovery moves only guest drafts into the selected account",
      await active.evaluate(
        "GridWildDraftObservations.loadDrafts().length===1&&GridWildDraftObservations.getDraft('legacy-guest').photos[0].dataUrl===localStorage.getItem('fixture-original-image')"
      )
    );
    const image = await active.evaluate(
      "GridWildDraftObservations.getDraft('legacy-guest').photos[0].dataUrl"
    );
    await closeBrowser();
    await launch();
    await active.evaluate("GridWildDraftStorage.ready()");
    check(
      "IndexedDB drafts and full photo bytes survive a complete browser restart",
      await active.evaluate(
        "GridWildDraftObservations.getDraft('legacy-guest').photos.length===2&&GridWildDraftObservations.getDraft('legacy-guest').photos[0].dataUrl===" +
          JSON.stringify(image)
      )
    );
    await active.evaluate("switchAccount('account-b');GridWildDraftStorage.ready()");
    check(
      "Signing into another account hides the first account’s drafts",
      await active.evaluate(
        "!GridWildDraftObservations.getDraft('legacy-guest')&&!!GridWildDraftObservations.getDraft('other-account')"
      )
    );
    await active.evaluate("switchAccount('account-a');GridWildDraftStorage.ready()");
    await active.evaluate(
      "window.stale=GridWildDraftObservations.getDraft('legacy-guest');window.fresh=GridWildDraftObservations.getDraft('legacy-guest');fresh.notes='Fresh tab note';GridWildDraftObservations.upsertDraft(fresh)"
    );
    const stale = await active.evaluate(
      "stale.notes='Stale tab overwrite';GridWildDraftObservations.upsertDraft(stale).then(()=>false,error=>error.message.includes('another tab'))"
    );
    check("A stale local revision cannot overwrite a newer saved draft", stale);
    failPhoto = true;
    await active.evaluate("pauseCloud=false;GridWildDraftBackup.sync()");
    check(
      "Interrupted private backup keeps full local photos and does not claim completion",
      fixture.files.size === 1 &&
        (await active.evaluate(
          "!GridWildDraftBackup.status(GridWildDraftObservations.getDraft('legacy-guest')).complete&&GridWildDraftObservations.getDraft('legacy-guest').photos.every(photo=>!photo.serverPreview)"
        ))
    );
    failPhoto = false;
    await active.evaluate("GridWildDraftBackup.sync()");
    check(
      "Retry resumes the missing private photo without resending the confirmed one",
      fixture.files.size === 2 &&
        Math.min(...uploadCounts.values()) === 1 &&
        (await active.evaluate(
          "GridWildDraftBackup.status(GridWildDraftObservations.getDraft('legacy-guest')).complete"
        ))
    );
    for (const width of [320, 390]) {
      await active.rpc("Emulation.setDeviceMetricsOverride", {
        width,
        height: 568,
        deviceScaleFactor: 1,
        mobile: true
      });
      await active.evaluate("initGridWildMobilePanels();true");
      await waitFor(active, '!!document.getElementById("gwOpenDrafts")?.onclick');
      await active.evaluate("document.getElementById('gwOpenDrafts').click();true");
      await waitFor(active, "!!document.querySelector('[data-draft-backup-now]')");
      for (const selector of ["[data-draft-backup-now]", "[data-draft-delete]"]) {
        const accessible = await active.evaluate(
          `(()=>{const button=document.querySelector(${JSON.stringify(selector)});button.scrollIntoView({block:'center'});const r=button.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button;})()`
        );
        if (!accessible) {
          console.log(
            JSON.stringify(
              await active.evaluate(
                `(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect();return {selector:${JSON.stringify(selector)},x:r.x,right:r.right,y:r.y,bottom:r.bottom,innerWidth,innerHeight,hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML.slice(0,250)}})()`
              )
            )
          );
          const failed = await active.rpc("Page.captureScreenshot", { format: "png" });
          fs.writeFileSync(
            path.join(output, "draft-backup-mobile-failed.png"),
            Buffer.from(failed.data, "base64")
          );
        }
        assert(accessible, `${selector} must be tappable at ${width}px`);
      }
    }
    check("Backup and deletion controls remain tappable on narrow phones", true);
    const screenshot = await active.rpc("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(output, "draft-backup-mobile.png"),
      Buffer.from(screenshot.data, "base64")
    );
    const incognito = await browserConnection.rpc("Target.createBrowserContext");
    const second = await page(incognito.browserContextId);
    await second.evaluate(
      "GridWildDraftStorage.ready();pauseCloud=false;Promise.all([GridWildDraftBackup.hydrate({force:true}),GridWildDraftBackup.hydrate({force:true})])"
    );
    check(
      "A second device discovers account drafts as previews before downloading full photos",
      await second.evaluate(
        "GridWildDraftObservations.getDraft('legacy-guest').photos.every(photo=>photo.serverPreview&&photo.backup)"
      )
    );
    corruptDownload = true;
    const corrupt = await second.evaluate(
      "GridWildDraftBackup.restore('legacy-guest').then(()=>false,error=>error.message.includes('integrity'))"
    );
    check(
      "A corrupt account photo is rejected without replacing the existing preview",
      corrupt &&
        (await second.evaluate(
          "GridWildDraftObservations.getDraft('legacy-guest').photos.every(photo=>photo.serverPreview)"
        ))
    );
    corruptDownload = false;
    await second.evaluate("GridWildDraftBackup.restore('legacy-guest')");
    check(
      "Account recovery restores the exact upload-quality photo bytes on another device",
      await second.evaluate(
        "GridWildDraftObservations.getDraft('legacy-guest').photos.every(photo=>!photo.serverPreview&&photo.dataUrl===" +
          JSON.stringify(image) +
          ")"
      )
    );
    await active.evaluate(
      "pauseCloud=true;new Promise((resolve,reject)=>{const open=indexedDB.open('gridwild-drafts',1);open.onsuccess=()=>{const db=open.result,tx=db.transaction('photos','readwrite'),store=tx.objectStore('photos'),request=store.index('owner').getAll('player:account-a');request.onsuccess=()=>store.delete(request.result[0].key);tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)}})"
    );
    await active.evaluate("window.dispatchEvent(new Event('focus'));true");
    await waitFor(
      active,
      "GridWildDraftObservations.getDraft('legacy-guest').photos.some(photo=>photo.localPhotoMissing)"
    );
    await active.evaluate("pauseCloud=false;GridWildDraftBackup.restore('legacy-guest')");
    check(
      "A missing on-device photo blob can be repaired from its account backup",
      await active.evaluate(
        "GridWildDraftObservations.getDraft('legacy-guest').photos.every(photo=>!photo.localPhotoMissing&&!photo.serverPreview&&photo.dataUrl===" +
          JSON.stringify(image) +
          ")"
      )
    );
    await active.evaluate(
      "pauseCloud=true;new Promise((resolve,reject)=>{const open=indexedDB.open('gridwild-drafts',1);open.onsuccess=()=>{const db=open.result,tx=db.transaction('photos','readwrite'),store=tx.objectStore('photos'),request=store.index('owner').getAll('player:account-a');request.onsuccess=()=>{const row=request.result[0];row.blob=new Blob(['damaged'],{type:'image/png'});store.put(row)};tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)}})"
    );
    await active.evaluate("window.dispatchEvent(new Event('focus'));true");
    await waitFor(
      active,
      "GridWildDraftObservations.getDraft('legacy-guest').photos.some(photo=>photo.localPhotoMissing)"
    );
    await active.evaluate("pauseCloud=false;GridWildDraftBackup.restore('legacy-guest')");
    check(
      "A damaged local photo is detected and restored from verified account bytes",
      await active.evaluate(
        "GridWildDraftObservations.getDraft('legacy-guest').photos.every(photo=>!photo.serverPreview&&photo.dataUrl===" +
          JSON.stringify(image) +
          ")"
      )
    );
    await active.evaluate(
      "pauseCloud=true;window.original=GridWildDraftObservations.getDraft('legacy-guest');original.notes='First device offline edit';GridWildDraftObservations.upsertDraft(original)"
    );
    await second.evaluate(
      "window.changed=GridWildDraftObservations.getDraft('legacy-guest');changed.notes='Second device saved edit';GridWildDraftObservations.upsertDraft(changed)"
    );
    await second.evaluate("GridWildDraftBackup.sync()");
    await active.evaluate("pauseCloud=false;GridWildDraftBackup.sync()");
    check(
      "Concurrent device edits create a visible conflict while preserving both versions",
      (await active.evaluate(
        "GridWildDraftObservations.getDraft('legacy-guest').notes==='First device offline edit'&&GridWildDraftBackup.status(GridWildDraftObservations.getDraft('legacy-guest')).conflict"
      )) && fixture.rows.get("account-a/legacy-guest").notes === "Second device saved edit"
    );
    await active.evaluate("GridWildDraftBackup.keepBoth('legacy-guest')");
    check(
      "Resolving a conflict keeps the device version as a separate draft",
      await active.evaluate(
        "GridWildDraftObservations.loadDrafts().some(draft=>draft.notes==='First device offline edit')&&GridWildDraftObservations.getDraft('legacy-guest').notes==='Second device saved edit'"
      )
    );
    await active.evaluate("pauseCloud=true;GridWildObservationEditor.open('legacy-guest')");
    await waitFor(active, "!!document.querySelector('#gwObsSaveBtn')");
    await active.evaluate(
      "document.querySelector('#gwObsDetailsTab').click();document.querySelector('#gwObsNotes').value='Survive device storage failure';IDBObjectStore.prototype.put=function(value,...args){if(this.name==='drafts')throw new DOMException('Fixture quota full','QuotaExceededError');return originalPut.call(this,value,...args)};document.querySelector('#gwObsSaveBtn').click();true"
    );
    await waitFor(
      active,
      "!document.querySelector('#gwObsSaveBtn').disabled&&document.querySelector('.gw-obs-status').textContent.toLowerCase().includes('quota')"
    );
    check(
      "A failed durable save leaves working notes and original stored photos intact",
      await active.evaluate(
        "document.querySelector('#gwObsNotes').value==='Survive device storage failure'&&GridWildDraftObservations.getDraft('legacy-guest').notes==='Second device saved edit'"
      )
    );
    await active.evaluate(
      "IDBObjectStore.prototype.put=originalPut;document.querySelector('#gwObsSaveBtn').click();true"
    );
    await waitFor(active, "!document.querySelector('.gw-obs-backdrop')");
    await offline(active, true);
    await active.evaluate("GridWildDraftObservations.deleteDraft('legacy-guest')");
    await offline(active, false);
    check(
      "Deleting offline saves a durable tombstone for account cleanup",
      await active.evaluate(
        "GridWildDraftStorage.deletions().then(rows=>rows.some(row=>row.draftId==='legacy-guest'))"
      )
    );
    await active.evaluate("pauseCloud=false;GridWildDraftBackup.sync()");
    check(
      "Reconnection deletes the account copy without resurrecting the local draft",
      fixture.rows.get("account-a/legacy-guest")?.status === "deleted" &&
        (await active.evaluate("!GridWildDraftObservations.getDraft('legacy-guest')"))
    );
    await second.evaluate(
      "window.staleDeleted=GridWildDraftObservations.getDraft('legacy-guest');staleDeleted.notes='Recover after another device deleted';GridWildDraftObservations.upsertDraft(staleDeleted)"
    );
    await second.evaluate("GridWildDraftBackup.sync()");
    check(
      "A stale second device cannot recreate an account-deleted draft",
      await second.evaluate(
        "GridWildDraftBackup.status(GridWildDraftObservations.getDraft('legacy-guest')).conflict"
      )
    );
    await second.evaluate("GridWildDraftBackup.keepBoth('legacy-guest')");
    check(
      "A device copy of a deleted account draft can be recovered under a new ID",
      await second.evaluate(
        "!GridWildDraftObservations.getDraft('legacy-guest')&&GridWildDraftObservations.loadDrafts().some(draft=>draft.notes==='Recover after another device deleted'&&draft.id!=='legacy-guest')"
      )
    );
    await active.evaluate(
      "pauseCloud=true;GridWildDraftObservations.upsertDraft(makeDraft('changed-delete'))"
    );
    await active.evaluate("pauseCloud=false;GridWildDraftBackup.sync()");
    await second.evaluate("GridWildDraftBackup.hydrate({force:true})");
    await active.evaluate(
      "pauseCloud=true;GridWildDraftObservations.deleteDraft('changed-delete')"
    );
    await second.evaluate(
      "window.changedDelete=GridWildDraftObservations.getDraft('changed-delete');changedDelete.notes='Newer account edit';GridWildDraftObservations.upsertDraft(changedDelete)"
    );
    await second.evaluate("GridWildDraftBackup.sync()");
    await active.evaluate("pauseCloud=false;GridWildDraftBackup.sync()");
    check(
      "Offline deletion preserves a newer edit saved on another device",
      fixture.rows.get("account-a/changed-delete").notes === "Newer account edit" &&
        (await active.evaluate("GridWildDraftBackup.getState().deletionConflicts===1"))
    );
    await active.evaluate("GridWildDraftBackup.recoverChangedDeletions()");
    check(
      "A deletion conflict can recover the newer account draft",
      await active.evaluate(
        "GridWildDraftObservations.getDraft('changed-delete').notes==='Newer account edit'"
      )
    );
    await active.evaluate(
      `pauseCloud=true;window.uploadFixture=makeDraft('receipt-fixture');uploadFixture.location={lat:38.9,lng:-77,accuracyMeters:8,source:'gps',confirmed:true};GridWildDraftObservations.upsertDraft(uploadFixture)`
    );
    await active.evaluate("pauseCloud=false;GridWildDraftBackup.sync()");
    await second.evaluate("pauseCloud=false;GridWildDraftBackup.hydrate({force:true})");
    check("Another phone has the private copy before submission",
      await second.evaluate("!!GridWildDraftObservations.getDraft('receipt-fixture')"));
    await active.evaluate(
      `pauseCloud=true;window.inatCalls=[];GridWildINatAuth.getAPIToken=async()=> 'fixture-token';GridWildINatAuth.apiFetch=async(url,options)=>{inatCalls.push(url);const latest=GridWildDraftObservations.getDraft('receipt-fixture');latest.serverMirror={...latest.serverMirror,lastError:null};await GridWildDraftObservations.upsertDraft(latest,{preserveUpdatedAt:true,mirror:false});if(url.includes('observation_photos')&&inatCalls.length===3)throw Error('Fixture interrupted photo');return new Response(JSON.stringify({id:url.includes('observation_photos')?600+inatCalls.length:501}),{status:200});};GridWildDraftObservations.uploadToINaturalist('receipt-fixture').catch(error=>error.message)`
    );
    check(
      "Background backup acknowledgements cannot block durable partial upload receipts",
      await active.evaluate(
        "GridWildDraftObservations.getDraft('receipt-fixture').handoff.inatObservationId===501&&Object.keys(GridWildDraftObservations.getDraft('receipt-fixture').handoff.uploadedPhotoIds).length===1"
      )
    );
    await active.evaluate("GridWildDraftObservations.uploadToINaturalist('receipt-fixture')");
    await waitFor(active, "GridWildDraftStorage.hasUploadReceipt('receipt-fixture')");
    check(
      "Retry resumes only the remaining photo after a durable partial upload",
      await active.evaluate(
        "inatCalls.length===4&&!GridWildDraftObservations.getDraft('receipt-fixture')"
      )
    );
    await active.evaluate(`(async()=>{
      pauseCloud=false;
      const api=GridWildAPI, get=api.getDraftObservationMirrors;
      api.getDraftObservationMirrors=async options=>({...await get(options),uploadCleanup:false});
      await GridWildDraftBackup.sync();
      api.getDraftObservationMirrors=get;
    })()`);
    check("An older server cannot discard the trip link during rollout",
      fixture.rows.get("account-a/receipt-fixture")?.status !== "deleted");
    await active.evaluate("GridWildDraftBackup.sync()");
    const removed = fixture.rows.get("account-a/receipt-fixture");
    check("Cleanup removed private photos and saved the trip link",
      removed?.status === "deleted" && !removed.photos.length && removed.handoff.inatObservationId === "501");
    await second.evaluate("GridWildDraftBackup.hydrate({force:true})");
    check("An unchanged account copy becomes an observation link on the other phone",
      await second.evaluate("!GridWildDraftStorage.get('receipt-fixture') && GridWildDraftStorage.hasUploadReceipt('receipt-fixture')"));
    assert.deepEqual(active.errors, []);
    assert.deepEqual(second.errors, []);
    second.socket.close();
    fs.writeFileSync(
      path.join(output, "draft-storage-browser-results.json"),
      JSON.stringify({ checks }, null, 2)
    );
  } finally {
    await closeBrowser().catch(() => {});
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
if (require.main === module)
  runDraftStorageChecks().catch((error) => {
    console.error(error.stack);
    process.exitCode = 1;
  });
module.exports = {
  server,
  fixture,
  page,
  launch,
  closeBrowser,
  offline,
  waitFor,
  check,
  get active() {
    return active;
  },
  get browser() {
    return browserConnection;
  },
  get origin() {
    return origin;
  },
  configure: ({ transform, request }) => {
    if (transform) htmlTransform = transform;
    if (request) requestExtension = request;
  },
  start: async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = "http://127.0.0.1:" + server.address().port;
  }
};
