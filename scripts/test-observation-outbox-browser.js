// Real editor, IndexedDB, multiple tabs and full Chrome restart; local provider fixtures only.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const harness = require("./test-draft-storage-browser");
const output = path.join(__dirname, "..", ".netlify"),
  checks = [],
  observations = new Map(),
  photos = new Map(),
  calls = [];
let holdSecondPhoto = true,
  tab;
const check = (name, passed) => {
  assert(passed, name);
  checks.push({ name, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fixtureScript = `
window.fixtureHoldUploads=localStorage.getItem('fixtureHoldUploads')==='1';
const nativeOnline=Object.getOwnPropertyDescriptor(Navigator.prototype,'onLine').get;
Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>!fixtureHoldUploads&&nativeOnline.call(navigator)});
window.fixtureINatUser={id:42,login:'fixture'};
window.fixtureINatFetch=(url,options)=>fetch('/fixture/inat/'+new URL(url).pathname.split('/').at(-1),{...options,headers:{...options.headers,'X-Fixture-User':String(fixtureINatUser.id)}});
Object.assign(GridWildINatAuth,{getAPIToken:async()=> 'fixture-token',getUser:()=>fixtureINatUser,refresh:async()=>({user:fixtureINatUser}),apiFetch:fixtureINatFetch});
`;
harness.configure({
  transform: (html) =>
    html
      .replace("</script>", fixtureScript + "</script>")
      .replace(
        '<script src="/js/gw-draft-backup.js">',
        '<script src="/js/gw-observation-outbox.js"></script><script src="/js/gw-draft-backup.js">'
      ),
  request: async (req, res, url) => {
    if (!url.pathname.startsWith("/fixture/inat/")) return false;
    assert.equal(req.headers["x-fixture-user"], "42");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    if (url.pathname.endsWith("/observations")) {
      const uuid = JSON.parse(bytes.toString()).observation.uuid;
      if (!observations.has(uuid)) observations.set(uuid, 501 + observations.size);
      calls.push({ kind: "observation", uuid });
      res.end(JSON.stringify({ id: observations.get(uuid) }));
      return true;
    }
    const request = new globalThis.Request("http://fixture.test", {
      method: "POST",
      headers: req.headers,
      body: bytes
    });
    const form = await request.formData(),
      uuid = form.get("observation_photo[uuid]");
    if (!photos.has(uuid)) photos.set(uuid, 601 + photos.size);
    calls.push({ kind: "photo", uuid });
    // Simulate a response lost after the provider accepted the second photo.
    if (holdSecondPhoto && photos.size === 2) return true;
    res.end(JSON.stringify({ id: photos.get(uuid) }));
    return true;
  }
});
(async () => {
  await harness.start();
  try {
    await harness.launch();
    tab = harness.active;
    await tab.evaluate(
      "GridWildDraftStorage.ready();GridWildObservationOutbox.submissionIdentity()"
    );
    await tab.evaluate(
      `window.reviewed=makeDraft('outbox-field');reviewed.location.source='gps';GridWildDraftObservations.upsertDraft(reviewed)`
    );
    await tab.evaluate(
      `GridWildQuests.openQuestConfirmDialog=async()=>false;GridWildObservationEditor.open('outbox-field')`
    );
    await harness.waitFor(tab, '!!document.querySelector("#gwObsSendBtn")');
    await tab.evaluate(
      `document.querySelector('#gwObsDetailsTab').click();document.querySelector('#gwObsNotes').value='Reviewed while offline';document.querySelector('#gwObsSendBtn').click();true`
    );
    await harness.waitFor(tab, '!document.querySelector("#gwObsSendBtn").disabled');
    check(
      "Declining the themed submission confirmation creates no upload intent",
      await tab.evaluate(
        '!GridWildObservationOutbox.getJob("outbox-field")&&GridWildDraftObservations.getDraft("outbox-field").notes==="Original field note"'
      )
    );
    await tab.evaluate(
      `fixtureHoldUploads=true;localStorage.setItem('fixtureHoldUploads','1');GridWildQuests.openQuestConfirmDialog=async()=>true;document.querySelector('#gwObsSendBtn').click();true`
    );
    await harness.waitFor(tab, '!document.querySelector(".gw-obs-backdrop")');
    check(
      "The editor saves offline submission intent and closes without waiting for iNaturalist",
      (await tab.evaluate(
        'GridWildObservationOutbox.getJob("outbox-field").status==="queued"&&GridWildDraftObservations.getDraft("outbox-field").notes==="Reviewed while offline"'
      )) && calls.length === 0
    );
    check(
      "Queued observations cannot lose their local draft through deletion",
      await tab.evaluate(
        'GridWildDraftObservations.deleteDraft("outbox-field").then(()=>false,error=>error.message.includes("outbox"))'
      )
    );
    await tab.evaluate(
      `window.unsubmitted=makeDraft('save-only');unsubmitted.location.source='gps';GridWildDraftObservations.upsertDraft(unsubmitted)`
    );
    check(
      "Saving another observation does not add it to the upload outbox",
      await tab.evaluate('!GridWildObservationOutbox.getJob("save-only")')
    );
    for (const width of [320, 390]) {
      await tab.rpc("Emulation.setDeviceMetricsOverride", {
        width,
        height: 740,
        deviceScaleFactor: 1,
        mobile: true
      });
      await tab.evaluate("initGridWildMobilePanels();true");
      await harness.waitFor(tab, '!!document.getElementById("gwOpenDrafts")?.onclick');
      await tab.evaluate("document.getElementById('gwOpenDrafts').click();true");
      await harness.waitFor(
        tab,
        '!!document.querySelector(\'[data-draft-id="outbox-field"] [data-outbox-action="remove"]\')'
      );
      check(
        "Offline outbox controls fit at " + width + " px",
        await tab.evaluate(
          `(()=>{const row=document.querySelector('[data-draft-id="outbox-field"]'),button=row.querySelector('[data-outbox-action="remove"]');const r=button.getBoundingClientRect();return row.textContent.includes('Waiting for connection')&&r.left>=0&&r.right<=innerWidth&&!button.disabled;})()`
        )
      );
      if (width === 390) {
        const image = await tab.rpc("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(output, "observation-outbox-mobile.png"),
          Buffer.from(image.data, "base64")
        );
      }
    }
    await harness.closeBrowser();
    await harness.launch();
    tab = harness.active;
    await tab.evaluate("GridWildObservationOutbox.load()");
    check(
      "A full browser restart restores the waiting submission and its reviewed notes",
      (await tab.evaluate(
        'GridWildObservationOutbox.getJob("outbox-field").status==="queued"&&GridWildDraftObservations.getDraft("outbox-field").notes==="Reviewed while offline"'
      )) && calls.length === 0
    );
    await tab.evaluate(
      `fixtureHoldUploads=false;localStorage.removeItem('fixtureHoldUploads');window.dispatchEvent(new Event('online'));GridWildObservationOutbox.process().catch(()=>{});true`
    );
    for (let n = 0; calls.filter((row) => row.kind === "photo").length < 2; n++) {
      if (n > 150) throw Error("Second photo was never attempted");
      await pause(100);
    }
    check(
      "Confirmed observation and first-photo receipts commit before the second transfer finishes",
      await tab.evaluate(
        'GridWildDraftObservations.getDraft("outbox-field").handoff.inatObservationId===501&&!!GridWildDraftObservations.getDraft("outbox-field").handoff.uploadedPhotoIds["photo-1"]'
      )
    );
    const competing = await harness.page();
    await competing.evaluate("GridWildObservationOutbox.process()");
    check("A second tab cannot duplicate an in-flight upload", calls.length === 3);
    competing.socket.close();
    await harness.closeBrowser();
    holdSecondPhoto = false;
    await harness.launch();
    tab = harness.active;
    await tab.evaluate(
      `fixtureHoldUploads=false;localStorage.removeItem('fixtureHoldUploads');window.dispatchEvent(new Event('online'));true`
    );
    await harness.waitFor(
      tab,
      'GridWildDraftStorage.hasUploadReceipt("outbox-field")'
    );
    check(
      "Restart recovers an interrupted submission without creating another observation",
      observations.size === 1 &&
        photos.size === 2 &&
        calls.filter((row) => row.kind === "observation").length === 1
    );
    check(
      "Restart skips the confirmed photo and reuses the uncertain photo’s retry ID",
      calls.filter((row) => row.kind === "photo").length === 3 && calls[2].uuid === calls[3].uuid
    );
    check(
      "The completed outbox keeps a durable observation link without a saved copy",
      await tab.evaluate(
        'GridWildDraftStorage.uploadReceipts().some(r=>r.id==="outbox-field"&&r.handoff.inatObservationId===501&&!r.photos&&!r.notes)'
      )
    );
    check(
      "The Save-only observation was never submitted",
      await tab.evaluate(
        'GridWildDraftObservations.getDraft("save-only").status==="draft"&&!GridWildObservationOutbox.getJob("save-only")'
      )
    );
    await tab.evaluate("GridWildObservationOutbox.load()");
    check(
      "A confirmed upload automatically removes the draft and finished job",
      await tab.evaluate(
        '!GridWildDraftObservations.getDraft("outbox-field")&&!GridWildObservationOutbox.getJob("outbox-field")'
      )
    );
    await tab.evaluate(`(async()=>{
      for (const id of ["historical","incomplete","wrong-account","conflict"]) {
        const draft=makeDraft(id);
        draft.status="uploaded";
        draft.handoff={gridwildPlayerId:id==="wrong-account"?"other":fixtureAccount,
          inatUserId:42,inatObservationId:700,status:"uploaded",uploadedAt:new Date().toISOString(),
          uploadedPhotoIds:Object.fromEntries(draft.photos.map((p,i)=>[p.id,901+i]))};
        if(id==="incomplete") delete draft.handoff.uploadedPhotoIds[draft.photos[0].id];
        if(id==="conflict") draft.serverMirror={conflict:true};
        await GridWildDraftObservations.upsertDraft(draft,{mirror:false});
      }
    })()`);
    await harness.waitFor(tab,'GridWildDraftStorage.hasUploadReceipt("historical")');
    check("Old confirmed uploads retire, incomplete, conflicting or other-account drafts stay",
      await tab.evaluate(`!GridWildDraftStorage.get("historical") &&
        ["incomplete","wrong-account","conflict"].every(id=>GridWildDraftStorage.get(id)?.photos[0]?.dataUrl)`));
    await tab.evaluate(
      `fixtureHoldUploads=true;localStorage.setItem('fixtureHoldUploads','1');window.cancelled=makeDraft('remove-me');cancelled.location.source='gps';GridWildDraftObservations.upsertDraft(cancelled)`
    );
    await tab.evaluate('GridWildObservationOutbox.enqueue("remove-me",{id:42})');
    await tab.evaluate('GridWildObservationOutbox.remove("remove-me")');
    check(
      "Removing a waiting submission keeps its editable photos and draft",
      await tab.evaluate(
        '!GridWildObservationOutbox.isPending("remove-me")&&GridWildDraftObservations.getDraft("remove-me").photos.length===2'
      )
    );
    await tab.evaluate(
      `window.unsaved=makeDraft('storage-failure');unsaved.location.source='gps';GridWildDraftObservations.upsertDraft(unsaved)`
    );
    await tab.evaluate(
      `IDBObjectStore.prototype.put=function(value,...args){if(this.name==='meta'&&String(value.key).includes('observation-outbox')&&value.value?.jobs?.some(job=>job.draftId==='storage-failure'))throw new DOMException('Fixture queue full','QuotaExceededError');return originalPut.call(this,value,...args)};true`
    );
    check(
      "A real IndexedDB queue-write failure never accepts submission intent",
      await tab.evaluate(
        'GridWildObservationOutbox.enqueue("storage-failure",{id:42}).then(()=>false,error=>error.name==="QuotaExceededError")'
      )
    );
    await tab.evaluate('GridWildObservationEditor.open("storage-failure")');
    await tab.evaluate(
      `document.querySelector('#gwObsDetailsTab').click();document.querySelector('#gwObsNotes').value='Keep notes after queue failure';document.querySelector('#gwObsSendBtn').click();true`
    );
    await harness.waitFor(
      tab,
      '!!document.querySelector("#gwObsSendBtn")&&!document.querySelector("#gwObsSendBtn").disabled&&document.querySelector(".gw-obs-status").textContent.includes("queue full")'
    );
    check(
      "A failed editor submission keeps the editor open with saved notes",
      await tab.evaluate(
        'document.querySelector("#gwObsNotes").value==="Keep notes after queue failure"&&GridWildDraftObservations.getDraft("storage-failure").notes==="Keep notes after queue failure"'
      )
    );
    await tab.evaluate("IDBObjectStore.prototype.put=originalPut;GridWildObservationOutbox.load()");
    check(
      "Failed queue storage preserves the saved observation and original photos",
      await tab.evaluate(
        '!GridWildObservationOutbox.getJob("storage-failure")&&GridWildDraftObservations.getDraft("storage-failure").photos.length===2'
      )
    );
    assert.deepEqual(tab.errors, []);
    fs.writeFileSync(
      path.join(output, "observation-outbox-browser-results.json"),
      JSON.stringify(
        { checks, providerObservations: observations.size, providerPhotos: photos.size },
        null,
        2
      )
    );
  } finally {
    await harness.closeBrowser().catch(() => {});
    harness.server.closeAllConnections();
    await new Promise((resolve) => harness.server.close(resolve));
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
