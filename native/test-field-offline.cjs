// Serve only packaged assets and synthetic responses. Restart on real IndexedDB.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, "android/app/src/main/assets/public");
const origin = "https://www.gridwild.com";
const id = "d216a549-b029-422c-93a1-fe2c84603799";
const qid = "151339eb-2f49-4e18-beb0-92e1b437fcaa";
const lat = 38.9, lng = -77.03;
const ix = Math.floor(6378137 * lng * Math.PI / 180 / 6.096);
const iy = Math.floor(6378137 * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / 6.096);
const quest = {
  id: qid, title: "Plant search", status: "active", quest_type: "explore",
  player_quests: [{ player_id: id, status: "active", accepted_at: new Date().toISOString() }],
  recipe: {
    targetLocation: "specific_square", target: { ix, iy, lat, lng }, quantity: 3,
    iconicTaxon: "Plantae", evidence: "photo_gps20", timeframe: "today"
  }
};
const survey = {
  id: "park", name: "Creek plants", targetTaxon: "Plantae", timeRange: "custom",
  startDate: "2025-01-01", endDate: "2099-01-01",
  geometries: {
    boundary: [{gridCells: [[ix,iy],[ix+1,iy],[ix+2,iy]]}],
    exclusions: [[{gridCells:[[ix+2,iy]]}]],
    paths: [[{lat,lng},{lat,lng:lng+0.00005}]], assets: [{lat,lng,name:"Creek"}]
  }
};
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors = [], calls = [];
    let joined = true, offline = false, linked = false, completed = false, interrupt = true, incomplete = true;
    const claims = [], lookups = [], verified = [];
    const user = {id: 867, login: "fixture"};
    page.setDefaultTimeout(25000);
    page.on("pageerror", e => { errors.push(e.message); console.warn(e.stack); });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const fn = url.pathname.split("/").pop();
      if (url.hostname === "api.inaturalist.org" && url.pathname.startsWith("/v1/observations/") && /^\d+(,\d+)*$/.test(fn)) {
        if (offline) return route.abort();
        lookups.push(fn);
        return route.fulfill({json:{results:fn.split(",").map(n=>({
          id:Number(n),user,geojson:{coordinates:[lng,lat]},positional_accuracy:n==="904"?28:8,
          observed_on:"2026-06-01",time_observed_at:new Date().toISOString(),
          photos:[{id:100}],taxon:{iconic_taxon_name:"Plantae",name:"Acer"}
        }))}});
      }
      if (fn === "connection-check.json") return offline ? route.abort() : route.fulfill({json:{gridwild:true}});
      if (url.pathname.includes("/.netlify/functions/")) {
        calls.push(fn);
        if (offline) return route.abort();
        if (fn === "get-bootstrap") return route.fulfill({json:{player:{id,username:"pilot"},state:{active_quest_id:completed?null:qid}}});
        if (linked && fn === "inat-token") return route.fulfill({json:{connected:true,user,api_token:"fixture",expires_at:"2099-01-01T00:00:00Z"}});
        if (fn === "get-quests") return route.fulfill({json:{quests:completed?[]:[{...quest,quest_evidence:verified}]}});
        if (fn === "claim-quest-evidence") {
          const {obs_id,quest_id,player_id} = route.request().postDataJSON();
          claims.push(String(obs_id));
          const evidence = {obs_id,quest_id,player_id,status:"verified",source:"inat_observation"};
          verified.push(evidence);
          if (interrupt) {
            interrupt=false; // Accepted at the server, but the phone never saw the reply.
            return route.fulfill({status:503,json:{error:"Test interruption"}});
          }
          if (incomplete) {
            incomplete=false; // The next claim succeeded with an incomplete acknowledgement.
            return route.fulfill({json:{}});
          }
          return route.fulfill({json:{evidence}});
        }
        if (fn === "complete-quest") {
          completed=true;
          return route.fulfill({json:{player:{id},player_quest:{status:"completed"}}});
        }
        if (fn === "get-surveys") return route.fulfill({json:{
          surveys:[{id:"park",public_mode:"unlisted",survey_json:survey}, {id:"other",name:"Unjoined"}],
          player_surveys:[{survey_id:"park",player_id:id,visible:joined,joined}]
        }});
        return route.fulfill({json:{}});
      }
      const file = path.resolve(root, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
      if (url.origin !== origin || !file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({path:file});
    });
    await page.addInitScript(id => {
      const who = location.search.includes("other") ? "second" : id;
      localStorage.setItem("gw_onboarded_v1","1");
      localStorage.setItem("gwPlayerId",who);
      localStorage.setItem("gwAccount",JSON.stringify({playerId:who,username:"pilot"}));
      localStorage.setItem("gwAccountSession",JSON.stringify({token:"fixture",expiresAt:"2099-01-01T00:00:00Z"}));
      Object.defineProperty(navigator,"onLine",{get:()=>!location.search.includes("cold")});
      const bridge=window.testDelivery={
        rows:new Map(),addListener(){},
        async command({action,id,job}) {
          if(action==="list") return {rows:structuredClone([...this.rows.values()])};
          if(action==="begin") this.rows.set(id,{...job,id,status:"preparing"});
          if(action==="commit") this.rows.get(id).status="queued";
          if(action==="forget") this.rows.delete(id);
          return structuredClone(this.rows.get(id)||{});
        }
      };
      window.Capacitor={isNativePlatform:()=>true,Plugins:{GridWildUploads:bridge}};
    },id);
    const boot = async query => {
      offline = query.includes("cold");
      calls.length = 0;
      await page.goto(origin + "/" + query,{waitUntil:"domcontentloaded"});
      await page.waitForFunction(()=>window.GridWildOfflineField && window.GridWildQuestContinuity && window.GridWildGrid);
      await page.evaluate(()=>GridWildOfflineField.ready());
    };
    await boot("");
    try {
      await page.waitForFunction(()=>GridWildQuestContinuity.getState().ready && __gwState.surveyDataLoaded);
      await page.evaluate(()=>GridWildQuests.openSurveyExplorer());
      await page.waitForFunction(()=>document.querySelector(".gw-survey-explorer [data-field-status]")?.innerText.includes("saved on this phone"));
      assert.equal(await page.evaluate(async()=>(await GridWildDraftStorage.readMeta("joined-surveys-v1")).surveys.length),1);
    } catch (err) {
      console.log(calls,await page.evaluate(()=>[GridWildConnectivity.getState(),GridWildQuestContinuity.getState(),GridWildDraftStorage.owner(),__gwState.surveyDataLoaded]));
      throw err;
    }
    assert.equal(calls.filter(n=>n==="get-surveys").length,1);
    await boot("?cold");
    await page.waitForFunction(()=>GridWildQuestContinuity.getState().restored && GridWildQuestLayer.getActiveQuest());
    await page.evaluate(async ({ix,iy})=>{
      GridWildSurveyLayer.setSurveyViewEnabled(true);
      window.savePhoto = async (id, x, accuracyMeters, group="Plantae", extra={})=>{
        const {sw,ne} = GridWildGrid.cellBounds(ix+x,iy);
        const date = new Date().toISOString();
        const pixel = document.createElement("canvas");
        pixel.width = pixel.height = 1;
        await GridWildDraftStorage.put({id,status:"draft",editorSavedAt:date,observedAt:date,createdAt:date,
          location:{source:"gps",lat:(sw.lat+ne.lat)/2,lng:(sw.lng+ne.lng)/2,accuracyMeters},
          photos:[{id:"pic"+id,dataUrl:pixel.toDataURL()}],suggestedId:{iconicTaxon:group},...extra});
      };
      await savePhoto("plant",0,20);
      await savePhoto("excluded",2,5);
      await savePhoto("inaccurate",0,21);
      await savePhoto("wrong",0,10,"Fungi");
      await savePhoto("unsaved",0,8,"Plantae",{editorSavedAt:null});
      await savePhoto("expired",0,5,"Plantae",{observedAt:"2020-01-01T10:00:00Z"});
      await savePhoto("sent",0,5,"Plantae",{handoff:{inatObservationId:123}});
      await ensureGridWildSurveyDataLoaded();
      await ensureGridWildQuestDataLoaded();
      document.querySelector(".gw-active-quest-evidence-btn").click();
    },{ix,iy});
    assert.match(await page.locator("[data-field-evidence]").innerText(),/1 draft/);
    assert.ok(await page.locator("#gwQuestCompleteBtn").isDisabled());
    assert.equal(await page.evaluate(()=>GridWildQuestEvidence.getCandidatesForQuest(GridWildQuests.getVisibleQuests()[0]).length),0);
    await page.evaluate(()=>window.savePhoto("another",0,6));
    await page.waitForFunction(()=>document.querySelector("[data-field-evidence]")?.textContent.includes("2 drafts"));
    const fill = await page.evaluate(({ix,iy})=>{
      const q = GridWildQuests.getVisibleQuests()[0];
      const target = {kind:"grid_fill",cells:[{ix,iy}]};
      const grid = {...q,recipe:{...q.recipe,targetLocation:"target_set",target}};
      return [GridWildQuestEvidence.previewDrafts(grid),GridWildQuestEvidence.getQuestProgress(grid).claimed];
    },{ix,iy});
    assert.match(fill[0],/1 square/);
    assert.equal(fill[1],0);
    await page.evaluate(()=>{document.querySelector("#gwQuestCloseBtn").click();GridWildQuests.openSurveyExplorer();});
    assert.equal(await page.locator(".gwSurveyExplorerRow").count(),1);
    assert.ok(await page.locator(".gwSurveyJoinBtn").isDisabled());
    assert.ok(await page.evaluate(()=>GridWildSurveyLayer.getMapFeatures().length>0));
    await page.locator(".gwSurveyVisibilityBtn").click();
    await page.waitForFunction(()=>!GridWildSurveyLayer.isVisible("park"));
    await page.locator(".gwSurveyVisibilityBtn").click();
    await page.waitForFunction(()=>GridWildSurveyLayer.isVisible("park"));
    await page.locator(".gwSurveyExplorerRow").click();
    await page.waitForSelector("[data-survey-progress] canvas");
    const text = await page.locator("[data-survey-progress]").innerText();
    assert.match(text,/0 of 2 squares/);
    assert.match(text,/2 saved drafts · 1 new square/);
    assert.ok(await page.locator("#gwSurveyGenerate").isDisabled());
    await page.evaluate(({lat,lng})=>{
      GridWildRecentINat.getRecentObservations = () => [{
        id:123, lat,lng,accuracy:5,hasPhoto:true,iconic_taxon_name:"Plantae",
        observed_on:new Date().toISOString()
      }];
      window.dispatchEvent(new Event("gwRecentINatUpdated"));
    },{lat,lng});
    await page.waitForFunction(()=>document.querySelector("[data-survey-progress]")?.textContent.includes("1 of 2 squares"));
    assert.match(await page.locator("[data-survey-progress]").innerText(),/2 saved drafts · 0 new squares/);
    assert.ok(!calls.some(n=>/survey|quest|claim/.test(n)),calls.join());
    console.log("Offline quest, survey layers, private photo checks, exclusions, dates and accuracy passed");
    await page.evaluate(async user=>{
      document.querySelector("#gwSurveyInfoClose").click();
      await GridWildDraftStorage.changeMeta("observation-outbox",v=>({...v,identity:user,jobs:[]}));
      const outbox=GridWildObservationOutbox;
      const identity=await outbox.submissionIdentity();
      for(const name of ["plant","another","third","fourth","replaced"]) {
        if(!["plant","another"].includes(name)) await savePhoto(name,0,6);
        if(name==="replaced") await outbox.enqueue(name,identity,{quest:"different",started:null});
        else await outbox.enqueue(name,identity);
      }
      let n=901;
      for(const row of testDelivery.rows.values()) Object.assign(row,{
        status:"completed",observationId:n++,completedAt:Date.now(),uploaded:{[row.photos[0].id]:n+30}
      });
      await outbox.process();
    },user);
    await page.waitForFunction(()=>GridWildDraftStorage.uploadReceipts().filter(r=>r.field).length===5);
    assert.deepEqual(claims,[]);
    assert.deepEqual(lookups,[]);
    linked=true;
    offline=false;
    await page.evaluate(async()=>{
      history.replaceState(null,"","/");
      await GridWildConnectivity.check("reconnect");
      window.dispatchEvent(new Event("gwConnectionRestored"));
    });
    await page.waitForFunction(()=>GridWildConnectivity.getState().status==="limited");
    assert.equal(lookups.length,1);
    assert.deepEqual(lookups[0].split(",").sort(),["901","902","903","904","905"]);
    assert.ok(!completed);
    await page.evaluate(()=>GridWildConnectivity.check("reconnect"));
    await page.waitForFunction(()=>!document.getElementById("gwFieldSyncAttention").hidden);
    assert.equal(claims.length,2);
    assert.ok(!completed);
    await page.evaluate(()=>document.querySelector("#gwFieldSyncAttention button").click());
    try {
      await page.waitForFunction(()=>GridWildFieldSync.records().length===5 && !__gwState.activeQuestId);
    } catch(e) {
      console.log({calls,claims,lookups},await page.evaluate(()=>[
        GridWildConnectivity.getState(),GridWildQuestContinuity.getState(),
        GridWildFieldSync.submission(),GridWildFieldSync.records().length,document.querySelector("#gwFieldSyncAttention")?.outerHTML
      ]));
      throw e;
    }
    assert.ok(completed);
    assert.equal(await page.evaluate(()=>document.getElementById("gwFieldSyncAttention").hidden),true);
    assert.deepEqual(claims.sort(),["901","902","903"]);
    assert.equal(calls.filter(n=>n==="complete-quest").length,1);
    assert.equal(await page.evaluate(()=>!!GridWildDraftStorage.get("wrong")),true);
    await boot("?cold");
    await page.waitForFunction(()=>GridWildFieldSync.records().length===5);
    await page.evaluate(()=>GridWildQuests.openSurveyInfo("park"));
    await page.waitForFunction(()=>document.querySelector("[data-survey-progress]")?.textContent.includes("1 of 2 squares"));
    assert.ok(await page.evaluate(()=>!__gwState.activeQuestId));
    console.log("Batched reconnect, lost claim reply, exact quest, automatic completion and cold coverage passed");
    await boot("?cold-other");
    assert.deepEqual(await page.evaluate(()=>GridWildFieldSync.records()),[]);
    assert.deepEqual(await page.evaluate(()=>[GridWildOfflineField.photos().length,GridWildSurveyDesigner.loadSurveys().length,!!__gwState.activeQuestId]),[0,0,false]);
    await boot("?cold");
    assert.equal(await page.evaluate(()=>GridWildSurveyLayer.isJoined("park")),true);
    joined=false;
    await boot("");
    await page.waitForFunction(()=>__gwState.surveyDataLoaded && !GridWildSurveyLayer.isJoined("park"));
    await page.evaluate(()=>GridWildQuests.openSurveyExplorer());
    await page.waitForFunction(()=>document.querySelector(".gw-survey-explorer [data-field-status]")?.hidden);
    assert.equal(await page.evaluate(async()=>(await GridWildDraftStorage.readMeta("joined-surveys-v1")).surveys.length),0);
    await boot("?cold");
    assert.equal(await page.evaluate(()=>GridWildSurveyLayer.isJoined("park")),false);
    assert.deepEqual(errors,[]);
    console.log("Account separation and removal on online refresh passed");
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
