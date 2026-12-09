// Full app, real IndexedDB and cold offline browser restarts. No real submissions.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const harness = require("./test-offline-browser"),
  checks = [];
const output = path.join(__dirname, "..", ".netlify"),
  playerId = harness.playerId;
const providerWrites = [];
const check = (name, passed) => {
  assert(passed, name);
  checks.push({ name, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
};
async function load(offline = false) {
  await harness.launch();
  await harness.openTab();
  const tab = harness.tab;
  tab.on("Network.requestWillBeSent", ({ request }) => {
    if (/^https:\/\/api\.inaturalist\.org\//.test(request.url) && request.method !== "GET")
      providerWrites.push(request.url);
  });
  await tab.rpc("Page.addScriptToEvaluateOnNewDocument", {
    source: `if(!localStorage.getItem('fixture-owner')){localStorage.setItem('gwAccount',JSON.stringify({playerId:${JSON.stringify(playerId)},username:'field-test'}));localStorage.setItem('gwPlayerId',${JSON.stringify(playerId)});localStorage.setItem('gwAccountSession',JSON.stringify({token:'fixture-account',expiresAt:'2099-01-01T00:00:00Z'}));localStorage.setItem('fixture-owner','1');}`
  });
  if (offline)
    await tab.rpc("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
  await tab.rpc("Page.navigate", { url: harness.origin + "/" });
  await harness.waitFor(
    "!!window.GridWildObservationEditor&&!!window.GridWildEditorRecovery&&!!window.GridWildQuests"
  );
  await tab.evaluate("GridWildDraftObservations.ready().then(()=>GridWildEditorRecovery.load())");
  await tab.evaluate("GridWildDraftBackup.schedule=()=>{};true");
  return tab;
}
async function seed(tab, id, neverSaved = false) {
  return tab.evaluate(
    `(()=>{const c=document.createElement('canvas');c.width=240;c.height=180;const ctx=c.getContext('2d');ctx.fillStyle='#477856';ctx.fillRect(0,0,240,180);const one=c.toDataURL('image/png');ctx.fillStyle='#daac55';ctx.fillRect(20,20,100,80);const two=c.toDataURL('image/png');return GridWildDraftObservations.upsertDraft({id:${JSON.stringify(id)},status:'draft',editorSavedAt:${neverSaved ? "null" : "'2026-12-08T12:00:00Z'"},createdAt:'2026-12-08T12:00:00Z',updatedAt:'2026-12-08T12:00:00Z',observedAt:'2026-12-08T12:01:37Z',notes:'Original saved note',location:{lat:38.9,lng:-77.03,accuracyMeters:8},suggestedId:{kingdom:'Unknown'},captiveCultivated:'unsure',primaryPhotoId:'one',photos:[{id:'one',name:'leaf.png',dataUrl:one},{id:'two',name:'detail.png',dataUrl:two}],handoff:{status:'not_sent',inatObservationId:null}},{mirror:false}).then(()=>true);})()`
  );
}
async function open(tab, id, recover = false) {
  await tab.evaluate(
    `window.fixtureOpening=GridWildObservationEditor.open(${JSON.stringify(id)});true`
  );
  if (recover) {
    await harness.waitFor("!!document.querySelector('#gwQuestConfirmOkBtn')");
    await tab.evaluate("document.querySelector('#gwQuestConfirmOkBtn').click();true");
  }
  await tab.evaluate("fixtureOpening");
  await harness.waitFor("!!document.querySelector('#gwObsNotes')");
}
async function notes(tab, text, flush = true) {
  return tab.evaluate(
    `document.querySelector('#gwObsNotes').value=${JSON.stringify(text)};document.querySelector('#gwObsNotes').dispatchEvent(new Event('input',{bubbles:true}));${flush ? "GridWildObservationEditor.flushRecovery()" : "true"}`
  );
}
async function cancel(tab) {
  await tab.evaluate("window.fixtureCancel=GridWildObservationEditor.requestCancel();true");
  await harness.waitFor("!!document.querySelector('#gwQuestConfirmOkBtn')");
  await tab.evaluate("document.querySelector('#gwQuestConfirmOkBtn').click();fixtureCancel");
}
(async () => {
  await harness.start();
  let tab;
  try {
    tab = await load();
    await harness.waitFor("GridWildConnectivity.getState().offlineReady");
    await seed(tab, "recover-saved");
    await open(tab, "recover-saved");
    const savedContent =
      "(()=>{const d=GridWildDraftObservations.getDraft('recover-saved');return GridWildDraftStorage.stableJson({notes:d.notes,photos:d.photos.map(p=>({id:p.id,dataUrl:p.dataUrl,kind:p.kind})),primary:d.primaryPhotoId,time:d.observedAt,location:d.location,suggestedId:d.suggestedId,wild:d.captiveCultivated,handoff:d.handoff,status:d.status,editorSavedAt:d.editorSavedAt})})()";
    const original = await tab.evaluate(savedContent);
    await tab.evaluate(
      "document.querySelector('#gwObsDetailsTab').click();document.querySelector('#gwObsKingdom').value='Plantae';document.querySelector('#gwObsCaptive').value='wild';document.querySelector('#gwObsObservedAt').value='2026-12-08T08:23';true"
    );
    await notes(tab, "Uncommitted field notes", false);
    await harness.waitFor(
      "document.querySelector('.gw-obs-recovery').textContent.includes('protected')"
    );
    check(
      "Typing protects unsaved notes and metadata without changing the saved draft",
      (await tab.evaluate(savedContent)) === original
    );
    await tab.evaluate(
      "document.querySelector('#gwObsPhotoTab').click();document.querySelector('[data-photo-tool=right]').click();document.querySelector('.gw-obs-viewport').dispatchEvent(new KeyboardEvent('keydown',{key:'+',bubbles:true}));true"
    );
    await tab.evaluate(
      "(async()=>{const c=document.createElement('canvas');c.width=120;c.height=120;c.getContext('2d').fillRect(0,0,120,120);const blob=await (await fetch(c.toDataURL('image/png'))).blob();await GridWildObservationEditor.addFiles([new File([blob],'added.png',{type:'image/png'})]);return true})()"
    );
    await tab.evaluate(
      "document.querySelector('#gwObsSetPrimaryBtn').click();document.querySelector('[data-photo-id=two]').click();document.querySelector('#gwObsDeletePhotoBtn').click();true"
    );
    await harness.waitFor("!!document.querySelector('#gwQuestConfirmOkBtn')");
    await tab.evaluate("document.querySelector('#gwQuestConfirmOkBtn').click();true");
    await harness.waitFor("document.querySelector('.gw-obs-sub').textContent.includes('2 photos')");
    await tab.evaluate("GridWildObservationEditor.flushRecovery()");
    const snapshot = await tab.evaluate(
      "GridWildEditorRecovery.read('recover-saved').then(r=>JSON.stringify(r.snapshot))"
    );
    check(
      "Recovery includes added photo bytes, deletions, primary selection, and unbaked photo transforms",
      await tab.evaluate(
        "GridWildEditorRecovery.read('recover-saved').then(r=>r.snapshot.working.photos.length===2&&!r.snapshot.working.photos.some(p=>p.id==='two')&&r.snapshot.working.photos.some(p=>p.name==='added.png'&&p.dataUrl.startsWith('data:image/'))&&r.snapshot.working.primaryPhotoId!=='one'&&r.snapshot.transforms.some(([id,t])=>id==='one'&&t.rotation===15&&t.zoom>1))"
      )
    );
    await notes(tab, "Hidden-page final note", false);
    await tab.evaluate(
      "Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));true"
    );
    await harness.waitFor(
      "document.querySelector('.gw-obs-recovery').textContent.includes('protected')"
    );
    check(
      "Hiding the phone flushes the latest working text without requiring Save",
      await tab.evaluate(
        "GridWildEditorRecovery.read('recover-saved').then(r=>r.snapshot.working.notes==='Hidden-page final note')"
      )
    );
    await tab.evaluate(
      "Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));true"
    );
    await harness.closeBrowser();
    harness.network(false);
    tab = await load(true);
    await tab.evaluate("document.querySelector('#btnMe').click();true");
    await harness.waitFor("!!document.querySelector('[data-draft-edit=\"recover-saved\"]')");
    check(
      "The normal draft list advertises recoverable work after an offline browser restart",
      await tab.evaluate(
        "document.querySelector('[data-draft-edit=\"recover-saved\"]').textContent==='Recover edits'"
      )
    );
    await tab.evaluate(
      "window.fixtureOpening=GridWildObservationEditor.open('recover-saved');true"
    );
    await harness.waitFor("!!document.querySelector('#gwQuestConfirmCancelBtn')");
    await tab.evaluate("document.querySelector('#gwQuestConfirmCancelBtn').click();fixtureOpening");
    check(
      "Not now leaves both the saved draft and the recovery copy intact",
      await tab.evaluate(
        "!document.querySelector('.gw-obs-backdrop')&&GridWildDraftObservations.getDraft('recover-saved').notes==='Original saved note'&&GridWildEditorRecovery.has('recover-saved')"
      )
    );
    await open(tab, "recover-saved", true);
    check(
      "Recovery restores metadata, full added photos, and image adjustments while offline",
      await tab.evaluate(
        "document.querySelector('#gwObsNotes').value==='Hidden-page final note'&&document.querySelector('#gwObsKingdom').value==='Plantae'&&document.querySelector('#gwObsCaptive').value==='wild'&&document.querySelector('#gwObsObservedAt').value==='2026-12-08T08:23'&&GridWildDraftObservations.getDraft('recover-saved').notes==='Original saved note'"
      )
    );
    check(
      "Restoring adjustments does not bake duplicate edited photos",
      await tab.evaluate(
        "GridWildEditorRecovery.read('recover-saved').then(r=>r.snapshot.transforms.length===1&&r.snapshot.working.photos.length===2)"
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
        "Recovery status keeps Save and Cancel tappable at " + width + " px",
        await tab.evaluate(
          "(()=>{const buttons=['#gwObsSaveBtn','#gwObsCancelBtn'];return buttons.every(s=>{const b=document.querySelector(s),r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b;})})()"
        )
      );
    }
    const image = await tab.rpc("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(output, "editor-recovery-mobile.png"),
      Buffer.from(image.data, "base64")
    );
    await cancel(tab);
    check(
      "Cancel discards recovered edits and photos but retains the last explicitly saved draft",
      await tab.evaluate(
        "GridWildEditorRecovery.read('recover-saved').then(r=>!r&&GridWildDraftObservations.getDraft('recover-saved').notes==='Original saved note'&&GridWildDraftObservations.getDraft('recover-saved').photos.some(p=>p.id==='two'))"
      )
    );
    await seed(tab, "recover-new", true);
    await open(tab, "recover-new");
    await notes(tab, "Never-saved capture work");
    await harness.closeBrowser();
    tab = await load(true);
    await open(tab, "recover-new", true);
    await cancel(tab);
    check(
      "Cancel after recovery of a never-saved capture deletes the whole observation",
      await tab.evaluate(
        "GridWildEditorRecovery.read('recover-new').then(r=>!r&&!GridWildDraftObservations.getDraft('recover-new'))"
      )
    );
    await open(tab, "recover-saved");
    await notes(tab, "Last good recovery");
    await tab.evaluate(
      "window.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='copies')throw new DOMException('Fixture recovery storage full','QuotaExceededError');return originalPut.apply(this,args)};true"
    );
    await notes(tab, "New work during storage failure");
    check(
      "Failed recovery writes retain the last good snapshot and clearly warn the user",
      await tab.evaluate(
        "GridWildEditorRecovery.read('recover-saved').then(r=>r.snapshot.working.notes==='Last good recovery'&&document.querySelector('.gw-obs-recovery').textContent.includes('attention')&&document.querySelector('#gwObsNotes').value==='New work during storage failure')"
      )
    );
    await tab.evaluate(
      "IDBObjectStore.prototype.put=originalPut;GridWildObservationEditor.flushRecovery()"
    );
    await tab.evaluate("window.fixtureSaved=GridWildObservationEditor.save();fixtureSaved");
    check(
      "Explicit Save commits working changes and clears the recovery checkpoint",
      await tab.evaluate(
        "GridWildEditorRecovery.read('recover-saved').then(r=>!r&&GridWildDraftObservations.getDraft('recover-saved').notes==='New work during storage failure')"
      )
    );
    await open(tab, "recover-saved");
    await tab.evaluate(
      "document.querySelector('[data-photo-tool=right]').click();GridWildObservationEditor.flushRecovery()"
    );
    await tab.rpc("Page.reload", { ignoreCache: true });
    await harness.waitFor("!!window.GridWildEditorRecovery&&!!window.GridWildObservationEditor");
    await tab.evaluate("GridWildDraftObservations.ready().then(()=>GridWildEditorRecovery.load())");
    await open(tab, "recover-saved", true);
    check(
      "Restored photo adjustments appear in the preview",
      await tab.evaluate(
        "document.querySelector('#gwObsMainImage').style.transform.includes('rotate(15deg)')"
      )
    );
    await tab.evaluate("GridWildObservationEditor.save()");
    check(
      "Saving recovered image adjustments creates one edited copy and keeps its original",
      await tab.evaluate(
        "GridWildDraftObservations.getDraft('recover-saved').photos.length===3&&GridWildDraftObservations.getDraft('recover-saved').photos.filter(p=>p.kind==='derived').length===1"
      )
    );
    await open(tab, "recover-saved");
    await notes(tab, "Older device work to preserve");
    await tab.evaluate(
      "const d=GridWildDraftObservations.getDraft('recover-saved');d.notes='Newer saved work from another tab';GridWildDraftObservations.upsertDraft(d,{mirror:false})"
    );
    await harness.closeBrowser();
    tab = await load(true);
    await tab.evaluate(
      "window.fixtureOpening=GridWildObservationEditor.open('recover-saved');true"
    );
    await harness.waitFor("!!document.querySelector('#gwQuestConfirmOkBtn')");
    check(
      "Diverged saved content offers recovery as a separate draft",
      await tab.evaluate(
        "document.querySelector('#gwQuestConfirmOkBtn').textContent==='Recover separate draft'"
      )
    );
    await tab.evaluate("document.querySelector('#gwQuestConfirmOkBtn').click();fixtureOpening");
    await tab.evaluate("GridWildObservationEditor.save()");
    check(
      "Saving a separate recovery preserves newer content and never copies upload receipts",
      await tab.evaluate(
        "GridWildDraftObservations.loadDrafts().some(d=>d.recoveredFromDraftId==='recover-saved'&&d.notes==='Older device work to preserve'&&!d.handoff.inatObservationId&&!d.handoff.observationUUID)&&GridWildDraftObservations.getDraft('recover-saved').notes==='Newer saved work from another tab'"
      )
    );
    await open(tab, "recover-saved");
    await notes(tab, "Account-private working note");
    await tab.evaluate(
      "localStorage.setItem('gwAccount',JSON.stringify({playerId:'other-explorer',username:'other'}));localStorage.setItem('gwPlayerId','other-explorer');window.dispatchEvent(new Event('gwAccountChanged'));GridWildDraftObservations.ready().then(()=>GridWildEditorRecovery.load())"
    );
    check(
      "Switching accounts closes the editor and hides the original explorer’s recovery",
      await tab.evaluate(
        "!document.querySelector('.gw-obs-backdrop')&&!GridWildEditorRecovery.has('recover-saved')&&GridWildEditorRecovery.read('recover-saved').then(r=>!r)"
      )
    );
    await tab.evaluate(
      `localStorage.setItem('gwAccount',JSON.stringify({playerId:${JSON.stringify(playerId)},username:'field-test'}));localStorage.setItem('gwPlayerId',${JSON.stringify(playerId)});window.dispatchEvent(new Event('gwAccountChanged'));GridWildDraftObservations.ready().then(()=>GridWildEditorRecovery.load())`
    );
    await open(tab, "recover-saved", true);
    check(
      "Signing back into the same account restores its unsaved work",
      await tab.evaluate(
        "document.querySelector('#gwObsNotes').value==='Account-private working note'"
      )
    );
    await cancel(tab);
    await seed(tab, "stale-editor");
    await open(tab, "stale-editor");
    await notes(tab, "First editor checkpoint");
    await tab.evaluate(
      "GridWildEditorRecovery.read('stale-editor').then(r=>{r.snapshot.working.notes='Second editor checkpoint';return GridWildEditorRecovery.write('stale-editor',r.snapshot,r.baseHash,'second-editor',r.version,GridWildDraftStorage.owner())})"
    );
    await notes(tab, "First editor tried to overwrite");
    check(
      "A stale editor cannot overwrite another editor’s recovery",
      await tab.evaluate(
        "GridWildEditorRecovery.read('stale-editor').then(r=>r.snapshot.working.notes==='Second editor checkpoint'&&document.querySelector('.gw-obs-recovery').textContent.includes('another tab'))"
      )
    );
    await cancel(tab);
    check(
      "Cancel in a stale editor leaves the other editor’s recovery intact",
      await tab.evaluate(
        "GridWildEditorRecovery.read('stale-editor').then(r=>r.snapshot.working.notes==='Second editor checkpoint')"
      )
    );
    await open(tab, "stale-editor", true);
    await cancel(tab);
    await open(tab, "stale-editor");
    await notes(tab, "Commit despite cleanup failure");
    await tab.evaluate(
      "window.originalDelete=IDBObjectStore.prototype.delete;IDBObjectStore.prototype.delete=function(...args){if(this.name==='copies')throw new Error('Fixture cleanup failure');return originalDelete.apply(this,args)};GridWildObservationEditor.save()"
    );
    await tab.evaluate("IDBObjectStore.prototype.delete=originalDelete");
    check(
      "A committed save is not offered again if recovery cleanup failed",
      await tab.evaluate(
        "GridWildEditorRecovery.read('stale-editor').then(r=>!r&&GridWildDraftObservations.getDraft('stale-editor').notes==='Commit despite cleanup failure')"
      )
    );
    await open(tab, "stale-editor");
    await notes(tab, "Recovery after cleanup failure");
    check(
      "Fresh edits can replace an already-committed recovery without a false conflict",
      await tab.evaluate(
        "GridWildEditorRecovery.read('stale-editor').then(r=>r.snapshot.working.notes==='Recovery after cleanup failure')"
      )
    );
    await tab.evaluate(
      "new Promise((resolve,reject)=>{const r=indexedDB.open('gridwild-editor-recovery',1);r.onsuccess=()=>{const db=r.result,t=db.transaction('photos','readwrite'),s=t.objectStore('photos'),q=s.openCursor();q.onsuccess=()=>{const c=q.result;if(c){c.update({...c.value,blob:new Blob(['damaged'],{type:'image/png'})})}};t.oncomplete=()=>{db.close();resolve(true)};t.onerror=()=>reject(t.error)}})"
    );
    check(
      "Damaged recovery photos are rejected while the saved draft remains intact",
      await tab.evaluate(
        "GridWildEditorRecovery.read('stale-editor').then(()=>false,e=>e.message.includes('damaged')&&GridWildDraftObservations.getDraft('stale-editor').notes==='Commit despite cleanup failure')"
      )
    );
    await cancel(tab);
    check(
      "Recovery never queues an observation or calls iNaturalist",
      (await tab.evaluate("GridWildObservationOutbox.getJobs().length===0")) &&
        providerWrites.length === 0 &&
        !harness.calls.some((url) => /\/(?:claim-identification|claim-quest-evidence)$/.test(url))
    );
    await open(tab, "stale-editor");
    await notes(tab, "Checkpoint before another editor discards it");
    await tab.evaluate(
      "GridWildEditorRecovery.read('stale-editor').then(r=>GridWildEditorRecovery.clear('stale-editor',r.writer,GridWildDraftStorage.owner(),r.version))"
    );
    await notes(tab, "An old editor must not resurrect a discarded checkpoint");
    check(
      "An old writer cannot recreate a checkpoint that another editor removed",
      await tab.evaluate(
        "GridWildEditorRecovery.read('stale-editor').then(r=>!r&&document.querySelector('.gw-obs-recovery').textContent.includes('another tab'))"
      )
    );
    await cancel(tab);
    await open(tab, "recover-saved");
    await notes(tab, "Working copy before cross-tab signout");
    await tab.evaluate(
      "localStorage.removeItem('gwAccount');window.dispatchEvent(new StorageEvent('storage',{key:'gwAccount'}));GridWildDraftObservations.ready().then(()=>GridWildEditorRecovery.load())"
    );
    check(
      "Signing out in another tab immediately hides the old editor and its recovery",
      await tab.evaluate(
        "!document.querySelector('.gw-obs-backdrop')&&!GridWildEditorRecovery.has('recover-saved')"
      )
    );
    assert.deepEqual(tab.errors, []);
    fs.writeFileSync(
      path.join(output, "editor-recovery-browser-results.json"),
      JSON.stringify({ checks }, null, 2)
    );
  } catch (error) {
    if (tab)
      console.error(
        await tab
          .evaluate(
            "JSON.stringify({message:document.querySelector('.gw-obs-recovery')?.textContent,toast:document.querySelector('.gw-toast')?.textContent,dialog:document.querySelector('#gwQuestConfirmTitle')?.textContent})"
          )
          .catch(() => "No browser diagnostics")
      );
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
