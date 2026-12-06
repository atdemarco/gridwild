// Full app and service worker, real IndexedDB, cold offline restart, local server fixtures.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const harness = require("./test-offline-browser");
const output = path.join(__dirname, "..", ".netlify"),
  checks = [];
const playerId = harness.playerId;
const lat = 38.9,
  lng = -77.03,
  cell = 6.096;
const ix = Math.floor((6378137 * lng * Math.PI) / 180 / cell),
  iy = Math.floor((6378137 * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / cell);
const initialQuest = {
  id: "151339eb-2f49-4e18-beb0-92e1b437fcaa",
  title: "Field continuity: three plants",
  description: "Reach the marked 9×9 target and photograph three plants.",
  status: "active",
  quest_type: "explore",
  reward_wildpoints: 30,
  created_at: "2026-12-06T12:00:00Z",
  player_quests: [{ player_id: playerId, status: "active", accepted_at: "2026-12-06T12:01:00Z" }],
  recipe: {
    targetLocation: "area_3x3",
    target: { mode: "area_3x3", ix, iy, lat, lng, radiusCells: 4, placeName: "Field test target" },
    quantity: 3,
    iconicTaxon: "Plantae",
    evidence: "photo_gps20",
    timeframe: "today"
  },
  quest_evidence: [
    {
      id: "evidence-1",
      player_id: playerId,
      quest_id: "151339eb-2f49-4e18-beb0-92e1b437fcaa",
      obs_id: "101",
      status: "verified",
      source: "inat_observation",
      payload: { lat, lng, taxon_name: "Acer", target_cell_key: ix + "," + iy }
    }
  ]
};
let activeId = initialQuest.id,
  quests = [initialQuest],
  failQuests = false;
harness.transform((body, url) => {
  if (url.endsWith("/get-bootstrap")) {
    const result = { ...body, state: { active_quest_id: activeId }, deferred: { quests: true } };
    delete result.quests;
    return result;
  }
  if (url.endsWith("/get-quests"))
    return failQuests ? { error: "Fixture quest refresh unavailable" } : { quests };
  return body;
});
const check = (name, passed) => {
  assert(passed, name);
  checks.push({ name, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
};
async function load(offline = false) {
  await harness.launch();
  await harness.openTab();
  const tab = harness.tab;
  await tab.rpc("Page.addScriptToEvaluateOnNewDocument", {
    source: `localStorage.setItem('gwPlayerId',${JSON.stringify(playerId)});if(!localStorage.getItem('fixture-account-set')){localStorage.setItem('gwAccount',JSON.stringify({playerId:${JSON.stringify(playerId)},username:'field-test'}));localStorage.setItem('gwAccountSession',JSON.stringify({token:'fixture-account-token',expiresAt:'2099-01-01T00:00:00Z'}));localStorage.setItem('fixture-account-set','1');}`
  });
  if (offline)
    await tab.rpc("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
  await tab.rpc("Page.navigate", { url: harness.origin + "/" });
  await harness.waitFor("!!window.GridWildQuestContinuity&&!!window.GridWildQuests");
  return tab;
}
(async () => {
  await harness.start();
  let tab;
  try {
    tab = await load();
    await harness.waitFor(
      "GridWildConnectivity.getState().offlineReady&&GridWildQuestContinuity.getState().ready&&!!GridWildQuestLayer.getActiveQuest()"
    );
    check(
      "A server-backed active quest is saved and displayed with its confirmed progress",
      await tab.evaluate(
        `GridWildQuestLayer.getActiveQuest().id===${JSON.stringify(activeId)}&&GridWildQuestEvidence.getQuestProgress(GridWildQuestLayer.getActiveQuest()).claimed===1&&document.querySelector('#gwActiveQuestSaved').textContent.includes('1/3')`
      )
    );
    await tab.evaluate(
      `window.__gwState.questEvidence.push({id:'pending',player_id:${JSON.stringify(playerId)},quest_id:${JSON.stringify(activeId)},obs_id:'102',status:'claimed'});window.dispatchEvent(new Event('gwQuestEvidenceChanged'));GridWildQuestContinuity.capture()`
    );
    const targetBefore = await tab.evaluate(
      'JSON.stringify(GridWildQuestLayer.getActiveQuest().__gwNormalizedTarget, (key,value)=>key==="cellKeySet"?undefined:value)'
    );
    await harness.closeBrowser();
    harness.network(false);
    tab = await load(true);
    await harness.waitFor(
      'GridWildQuestContinuity.getState().restored&&!!document.querySelector(".gw-active-quest-chip")'
    );
    check(
      "A full offline browser restart restores the same 9×9 target without map downloads",
      (await tab.evaluate(
        'JSON.stringify(GridWildQuestLayer.getActiveQuest().__gwNormalizedTarget,(key,value)=>key==="cellKeySet"?undefined:value)'
      )) === targetBefore &&
        (await tab.evaluate('!!document.querySelector(".gw-quest-target-zone")'))
    );
    check(
      "Offline confirmed progress excludes pending uploads and optimistic claims",
      await tab.evaluate(
        'GridWildQuestEvidence.getQuestProgress(GridWildQuestLayer.getActiveQuest()).claimed===1&&document.querySelector("#gwActiveQuestSaved").textContent.includes("1/3")&&GridWildQuestContinuity.getState().restored'
      )
    );
    await tab.evaluate('document.querySelector("#btnQuest").click();true');
    await harness.waitFor('!!document.querySelector(".gw-quest-row")');
    await tab.evaluate('document.querySelector(".gw-quest-row").click();true');
    await harness.waitFor('!!document.querySelector("#gwQuestCompleteBtn")');
    check(
      "Quest instructions and last-confirmed progress remain available through the normal offline UI",
      await tab.evaluate(
        'document.querySelector(".gw-quest-modal").textContent.includes("Reach the marked 9×9 target")&&document.querySelector(".gw-quest-modal").textContent.includes("progress last confirmed")&&document.querySelector("#gwQuestCompleteBtn").disabled&&document.querySelector("#gwQuestAbandonBtn").disabled'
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
        "Saved quest status fits a " + width + " px phone",
        await tab.evaluate(
          '(()=>{const modal=document.querySelector(".gw-quest-modal"),r=modal.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&modal.textContent.includes("1 / 3");})()'
        )
      );
      if (width === 390) {
        const image = await tab.rpc("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(output, "quest-continuity-mobile.png"),
          Buffer.from(image.data, "base64")
        );
      }
    }
    await tab.evaluate('document.querySelector("#gwQuestCloseBtn").click();true');
    await tab.evaluate(
      `localStorage.setItem('gwAccount',JSON.stringify({playerId:'another-explorer',username:'another'}));localStorage.setItem('gwPlayerId','another-explorer');window.dispatchEvent(new Event('gwAccountChanged'));GridWildQuestContinuity.restore()`
    );
    check(
      "Switching explorers offline hides the previous explorer’s quest and target",
      await tab.evaluate(
        '!GridWildQuestLayer.getActiveQuest()&&GridWildQuests.getVisibleQuests().length===0&&!document.querySelector(".gw-active-quest-chip")'
      )
    );
    await tab.evaluate(
      `localStorage.setItem('gwAccount',JSON.stringify({playerId:${JSON.stringify(playerId)},username:'field-test'}));localStorage.setItem('gwPlayerId',${JSON.stringify(playerId)});window.dispatchEvent(new Event('gwAccountChanged'));GridWildQuestContinuity.restore()`
    );
    check(
      "Returning to the original explorer restores their saved quest",
      await tab.evaluate(`GridWildQuestLayer.getActiveQuest()?.id===${JSON.stringify(activeId)}`)
    );
    await tab.evaluate("GridWildQuests.openQuestStatus(window.__gwState.activeQuestId)");
    harness.network(true);
    quests = [
      {
        ...initialQuest,
        description: "Fresh server instructions",
        quest_evidence: [
          ...initialQuest.quest_evidence,
          { ...initialQuest.quest_evidence[0], id: "evidence-2", obs_id: "103" }
        ]
      }
    ];
    await tab.rpc("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });
    await tab.evaluate("GridWildConnectivity.check()");
    await harness.waitFor(
      "!GridWildQuestContinuity.getState().restored&&GridWildQuestEvidence.getQuestProgress(GridWildQuestLayer.getActiveQuest()).claimed===2&&GridWildQuestContinuity.getState().ready"
    );
    check(
      "Reconnection refreshes instructions and progress from the server",
      await tab.evaluate(
        'GridWildQuestLayer.getActiveQuest().description==="Fresh server instructions"&&document.querySelector("#gwActiveQuestSaved").textContent.includes("2/3")'
      )
    );
    check(
      "An open quest status panel also refreshes to the new server instructions",
      await tab.evaluate(
        'document.querySelector(".gw-quest-modal").textContent.includes("Fresh server instructions")&&!document.querySelector("#gwQuestCompleteBtn").disabled'
      )
    );
    await tab.evaluate(
      'GridWildQuests.openQuestConfirmDialog({title:"Keep this confirmation",message:"Background quest refresh",confirmLabel:"Confirm",cancelLabel:"Cancel"}).then(value=>window.fixtureConfirmation=value);true'
    );
    await tab.evaluate("ensureGridWildQuestDataLoaded({force:true})");
    check(
      "A background quest refresh preserves an open confirmation dialog",
      await tab.evaluate(
        '!!document.querySelector("#gwQuestConfirmCancelBtn")&&window.fixtureConfirmation===undefined'
      )
    );
    await tab.evaluate('document.querySelector("#gwQuestConfirmCancelBtn").click();true');
    await harness.waitFor("window.fixtureConfirmation===false");
    failQuests = true;
    check(
      "A malformed quest refresh preserves the last confirmed target and progress",
      await tab.evaluate(
        'ensureGridWildQuestDataLoaded({force:true}).then(()=>false,()=>GridWildQuestLayer.getActiveQuest().description==="Fresh server instructions"&&GridWildQuestEvidence.getQuestProgress(GridWildQuestLayer.getActiveQuest()).claimed===2)'
      )
    );
    failQuests = false;
    await tab.evaluate('document.querySelector("#gwQuestCloseBtn").click();true');
    await tab.evaluate(
      `window.draft={id:'quest-editor',status:'draft',editorSavedAt:new Date().toISOString(),createdAt:new Date().toISOString(),observedAt:new Date().toISOString(),notes:'Keep my working note',photos:[],handoff:{}};GridWildDraftObservations.upsertDraft(draft)`
    );
    await tab.evaluate('GridWildObservationEditor.open("quest-editor")');
    await tab.evaluate(
      'document.querySelector("#gwObsNotes").value="Still editing during quest refresh";window.editorRoot=document.querySelector(".gw-obs-backdrop");GridWildConnectivity.check()'
    );
    await harness.waitFor("!GridWildQuestContinuity.getState().restored");
    check(
      "Refreshing the active quest does not replace or close an open observation editor",
      await tab.evaluate(
        'document.querySelector(".gw-obs-backdrop")===editorRoot&&document.querySelector("#gwObsNotes").value==="Still editing during quest refresh"'
      )
    );
    await tab.evaluate("GridWildObservationEditor.save()");
    activeId = null;
    await tab.evaluate("GridWildConnectivity.check()");
    await harness.waitFor(
      "!GridWildQuestLayer.getActiveQuest()&&!GridWildQuestContinuity.getState().saving"
    );
    check(
      "A server-cleared active quest removes the saved target without replaying a reward",
      await tab.evaluate(
        '!document.querySelector(".gw-active-quest-chip")&&!document.querySelector(".gw-quest-reward-backdrop")'
      )
    );
    await harness.closeBrowser();
    harness.network(false);
    tab = await load(true);
    await tab.evaluate("GridWildQuestContinuity.restore()");
    check(
      "A later offline restart does not resurrect the cleared quest",
      await tab.evaluate("!GridWildQuestLayer.getActiveQuest()&&!window.__gwState.activeQuestId")
    );
    check(
      "Restoring and refreshing a saved quest never reaccepts it or requests quest rewards",
      !harness.calls.some((url) =>
        /\/(?:set-active-quest|accept-quest|complete-quest|claim-quest-evidence|claim-identification)$/.test(
          url
        )
      )
    );
    assert.deepEqual(tab.errors, []);
    fs.writeFileSync(
      path.join(output, "quest-continuity-browser-results.json"),
      JSON.stringify({ checks }, null, 2)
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
