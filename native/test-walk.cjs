// Drive the packaged Android HUD without contacting production or using a phone.
const { chromium } = require("playwright-core");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "android/app/src/main/assets/public");
const origin = "https://www.gridwild.com";
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    headless: true
  });
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(14000);
    const pageErrors=[];
    page.on("pageerror",e => pageErrors.push((e.stack || e.message).slice(0,500)));
    await page.route("**/*", r => {
      const u = new URL(r.request().url());
      const file = path.resolve(root, u.pathname === "/" ? "index.html" : u.pathname.slice(1));
      if (u.origin !== origin || !file.startsWith(root+path.sep) || !fs.existsSync(file)) return r.abort();
      return r.fulfill({path:file});
    });
    await page.addInitScript(() => {
      localStorage.setItem("gw_onboarded_v1","1");
      localStorage.setItem("gwPlayerId","player1");
      Object.defineProperty(navigator,"onLine",{value:false});
      let changed;
      const state = window.testWalk = {starts:[],fixes:[],acks:[]};
      const plugin = {
        async hideMarker(){ state.hidden = true; },
        addListener(_,fn){ changed = fn; },
        async start(data) {
          if (state.deny) throw Error("Denied");
          state.starts.push(data);
          state.active = data;
          changed();
        },
        async stop(options){
          if(options?.source && (state.active?.kind!=="party" || state.active.owner!==options.owner ||
            state.active.source!==options.source)) return;
          state.active = null;
          changed();
        },
        async snapshot(){return structuredClone({active:state.active,fixes:state.fixes,through:state.fixes.length});},
        async confirm({through}){state.acks.push(through);state.fixes.splice(0,through);}
      };
      const checks = window.testAlerts = {listeners:{},parties:[],arrivals:[],uploads:[],targets:[],reads:[]};
      if (sessionStorage.coldTap) {
        checks.pending = {type:"gps",id:"cold"};
        delete sessionStorage.coldTap;
      }
      const alerts = {
        addListener(name,fn){checks.listeners[name]=fn;},
        async account({owner}){checks.owner=owner;return {enabled:true};},
        async settings(){checks.androidSettings=true;},
        async preferences({owner,values}){
          if (owner!==checks.owner) throw Error("wrong player");
          if(values) checks[owner]=structuredClone(values);
          return structuredClone(checks[owner]||{quiet:false,start:1320,end:420,privacy:"type"});
        },
        async social({binding}){checks.social=binding;return {token:"T".repeat(60)};},
        async bindSocial({binding}){checks.binding=binding;},
        async acknowledge(read){checks.reads.push(read);},
        async take(){const event=checks.pending;checks.pending=null;return event||{};},
        async party(data){checks.parties.push(data);},
        async upload(data){checks.uploads.push(data);},
        async quest(data){checks.targets.push(data);},
        async arrived(data){checks.arrivals.push(data);return {sent:true};}
      };
      const uploads=window.testUploads={
        parts:[],wifi:false,rows:new Map(),addListener(){},
        async command({action,owner,id,job,index,offset,bytes,wifi}){
          if(action==="account") this.owner=owner;
          if(action==="wifi") this.wifi=wifi;
          if(action==="list") return {rows:structuredClone([...this.rows.values()]),wifi:this.wifi};
          if(action==="begin") this.rows.set(id,{...job,id,status:"preparing"});
          if(action==="chunk") this.parts.push({index,offset,size:atob(bytes).length});
          if(action==="commit") this.rows.get(id).status="queued";
          if(action==="forget") this.rows.delete(id);
          return this.rows.has(id)?structuredClone(this.rows.get(id)):{wifi:this.wifi};
        }
      };
      const backups=window.testBackups={
        rows:new Map(),addListener(){},bytes:0,
        async command({action,id,owner,draft,bytes,session,draftId}) {
          if(action==="account") this.owner=owner;
          if(owner!==this.owner) throw Error("wrong account");
          if(action==="list") return {rows:structuredClone([...this.rows.values()])};
          if(action==="begin"){
            this.preview=draft.photos[0]?.preview?.dataUrl;
            this.rows.set(id,{id,draftId:draft.id,version:draft.updatedAt,status:"preparing"});
          }
          if(action==="chunk") this.bytes+=atob(bytes).length;
          if(action==="commit" && session) this.rows.get(id).status="queued";
          if(action==="forget") this.rows.delete(id);
          if(action==="delete") for(const row of this.rows.values()) if(row.draftId===draftId) this.rows.delete(row.id);
          return {};
        }
      };
      window.Capacitor = {isNativePlatform:()=>true,Plugins:{GridWildWalk:plugin,FieldAlerts:alerts,GridWildUploads:uploads,GridWildBackups:backups}};
    });
    await page.goto(origin,{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>window.GridWildSheets && window.GridWildWalk);
    await page.evaluate(()=>window.GridWildSheets.open("legend"));
    const panel=page.locator("#gwAlertPreferences");
    const openPrefs=async()=>{
      await page.locator("#gwNotificationOptions").click();
      await panel.waitFor();
    };
    await openPrefs();
    assert.equal(await panel.locator("select").count(),14);
    assert.equal(await panel.locator("[name=privacy]").inputValue(),"type");
    assert.equal(await panel.locator("[name=quiet]").isChecked(),false);
    assert.equal(await panel.locator(".np-times").isVisible(),false);
    await panel.locator("[name=quiet]").check();
    assert.equal(await panel.locator("[name=start]").inputValue(),"22:00");
    await panel.locator("[name=end]").fill("22:00");
    await panel.locator("button[type=submit]").click();
    assert.match(await panel.locator("output").innerText(),/different/);
    await panel.locator("[name=end]").fill("06:15");
    if (process.env.GW_PREF_PREVIEW) await page.screenshot({path:process.env.GW_PREF_PREVIEW});
    await panel.locator("[data-sounds]").click();
    assert.equal(await page.evaluate(()=>testAlerts.androidSettings),true);
    await panel.locator("[name=party_chat]").selectOption("silent");
    await panel.locator("[name=survey]").selectOption("off");
    await panel.locator("[name=privacy]").selectOption("generic");
    await panel.locator("button[type=submit]").click();
    await panel.waitFor({state:"detached"});
    const saved=await page.evaluate(()=>testAlerts.player1);
    assert.deepEqual([saved.quiet,saved.start,saved.end,saved.party_chat,saved.survey,saved.privacy,saved.quest],
      [true,1320,375,"silent","off","generic","alert"]);
    await page.setViewportSize({width:320,height:568});
    await openPrefs();
    assert.equal(await panel.locator("[name=survey]").inputValue(),"off");
    assert.equal(await panel.locator("[name=end]").inputValue(),"06:15");
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth && el.querySelector("section").scrollWidth<=el.querySelector("section").clientWidth));
    await panel.locator("[name=survey]").selectOption("alert");
    await panel.locator("[data-close]").click();
    await panel.waitFor({state:"detached"});
    assert.equal(await page.evaluate(()=>testAlerts.player1.survey),"off");
    await page.setViewportSize({width:390,height:844});
    console.log("Preferences defaults, quiet hours, system settings, validation, persistence and Cancel passed");
    const pushes=[];
    await page.route("https://kobwzvhhiiffatdzzpyk.supabase.co/functions/v1/field-push",async route=>{
      if(route.request().method()==="POST") pushes.push(route.request().postDataJSON());
      await route.fulfill({status:204,headers:{"access-control-allow-origin":origin,"access-control-allow-headers":"content-type"}});
    });
    assert.equal(pushes.length,0);
    await page.evaluate(()=>{
      testAlerts.session=GridWildAPI.getSessionToken;
      GridWildAPI.getSessionToken=()=>"fake";
    });
    await page.locator("#gwSocialPush").click();
    await page.waitForFunction(()=>!!testAlerts.binding);
    assert.equal(pushes[0].action,"register");
    assert.equal(pushes[0].owner,"player1");
    await page.locator("#gwPushTest").click();
    await page.waitForTimeout(180);
    assert.equal(pushes.at(-1).action,"test");
    assert.equal(pushes.at(-1).binding,pushes[0].binding);
    await page.locator("#gwSocialPush").click();
    await page.waitForTimeout(180);
    assert.equal(pushes.at(-1).action,"remove");
    assert.equal(await page.evaluate(()=>testAlerts.social),"");
    await page.evaluate(()=>{GridWildAPI.getSessionToken=testAlerts.session;});
    console.log("Social opt-in, device binding, self-test and removal passed");
    const button = page.locator("#gwWalkToggle");
    const accept = page.locator("#gwQuestConfirmOkBtn");
    const reject = page.locator("#gwQuestConfirmCancelBtn");
    const waitButton = name => page.waitForFunction(name=>document.querySelector("#gwWalkToggle")?.textContent.trim()===name,name);
    await button.click();
    await page.locator("#gwPartyVisibilityInput").waitFor();
    assert.equal(await page.locator("#gwPartyVisibilityInput").inputValue(),"private");
    await page.locator("[data-party-close]").first().click();
    assert.equal(await page.evaluate(()=>testWalk.starts.length),0);
    console.log("Existing private party creator opened without starting GPS");
    await page.evaluate(()=>{
      GridWildSheets.closeAll();
      window.__gwState.party = {id:"p1",starts_at:new Date().toISOString(),duration_minutes:60,status:"active"};
      window.__gwState.activePartyId="p1";
      dispatchEvent(new CustomEvent("gwPartiesChanged"));
    });
    await page.waitForTimeout(380);
    assert.equal(await accept.count(),0);
    await page.evaluate(()=>GridWildWalk.partyAction("p1"));
    await reject.click();
    assert.equal(await page.evaluate(()=>testWalk.starts.length),0);
    assert.ok(await page.evaluate(()=>testAlerts.parties.some(p=>p.id==="p1" && p.end > Date.now())));
    await page.evaluate(()=>GridWildSheets.open("legend"));
    await button.click();
    assert.match(await page.locator("#gwQuestConfirmOkBtn").evaluate(el=>el.parentElement.parentElement.textContent), /when you return/);
    await reject.click();
    await page.evaluate(()=>{
      window.__gwState.party.route_batch=true;
      testWalk.originalToken = GridWildAPI.getPlayerSessionToken;
      GridWildAPI.getPlayerSessionToken=()=>"test-route-session";
      GridWildAPI.getSessionToken=()=>"test-account";
      testWalk.originalVisibility = GridWildPresence.isPublishingVisible;
      GridWildPresence.isPublishingVisible=()=>true;
    });
    await button.click();
    await page.waitForFunction(()=>document.body.innerText.includes("in batches over Wi-Fi"));
    await accept.click();
    await waitButton("Stop tracking");
    assert.equal(await page.evaluate(()=>testWalk.starts[0].session),"test-route-session");
    assert.equal(await page.evaluate(()=>testWalk.starts[0].partyMarker),true);
    await page.evaluate(()=> {
      GridWildAPI.getSessionToken=testAlerts.session;
      GridWildPresence.isPublishingVisible=testWalk.originalVisibility;
      dispatchEvent(new CustomEvent("gwHudVisibilityChanged",{detail:{visible:false}}));
    });
    assert.equal(await page.evaluate(()=>testWalk.hidden),true);
    const expected = await page.evaluate(() => {
      const key = getCellKeyForLatLng(38.9263,-77.03704);
      const time = Date.now()-60000;
      testWalk.fixes.push({lat:38.9263,lng:-77.03704,accuracy:7,time,kind:"party",source:"p1"});
      testWalk.fixes.push({lat:38.9265,lng:-77.03705,accuracy:6,time:time+20000,kind:"party",source:"p1"});
      testWalk.fixes.push({lat:38.9267,lng:-77.03705,accuracy:6,time:time+1000,kind:"party",source:"p1",route:"done"});
      for (const offset of [3000,7000,22000]) testWalk.fixes.push({
        lat:38.9269,lng:-77.03705,accuracy:6,time:time+offset,kind:"party",source:"p1",route:"pending"
      });
      testWalk.batches=[];
      GridWildAPI.syncBackgroundPartyRoute = async (owner,party,points) => {
        testWalk.batches.push({owner,party,points});
        return {processed:points.length,through:points.at(-1).time,
          accepted:points.map(p=>({time:p.time,id:"receipt-"+p.time}))};
      };
      testWalk.sent=[];
      GridWildAPI.getParty = async id => ({party:{id,status:"ended",ended_at:new Date(time+10000).toISOString()},
        members:[{party_id:id,player_id:"player1",joined_at:new Date(time-5000).toISOString()}]});
      GridWildAPI.addPartyRoutePoint = async (...args) => {
        testWalk.sent.push(args);
        return {point:{id:"test",party_id:"p1",lat:args[1],lng:args[2],created_at:args[4]}};
      };
      document.dispatchEvent(new Event("visibilitychange"));
      return {key,time,done:getCellKeyForLatLng(38.9267,-77.03705)};
    });
    await page.waitForFunction(()=>testWalk.acks.length && testWalk.batches.length);
    assert.equal(await page.evaluate(k=>JSON.parse(localStorage.gw_fog_cells_v1)[k].visited_at,expected.key),expected.time);
    assert.deepEqual(await page.evaluate(()=>testWalk.sent),[]);
    const batches = await page.evaluate(()=>testWalk.batches);
    assert.equal(batches.length,1);
    assert.equal(batches[0].owner,"player1");
    assert.equal(batches[0].party,"p1");
    assert.deepEqual(batches[0].points[0],{lat:38.9263,lng:-77.03704,accuracy:7,time:expected.time});
    assert.deepEqual(batches[0].points.map(p=>p.time),[expected.time,expected.time+3000,expected.time+7000]);
    assert.equal(await page.evaluate(k=>JSON.parse(localStorage.gw_fog_cells_v1)[k].visited_at,expected.done),expected.time+1000);
    console.log("Previously uploaded fixes updated fog only. Pending fixes recovered in one batch.");
    console.log("Precise capture time, coordinates, accuracy and fog recovery passed");
    await page.evaluate(async()=>{
      testWalk.fixes.push({lat:38.9267,lng:-77.03705,accuracy:8,time:testWalk.batches[0].points[0].time+9000,
        kind:"party",source:"p1",route:"pending"});
      await GridWildWalk.finishParty("another-party");
    });
    assert.equal(await page.evaluate(()=>testWalk.active?.source),"p1");
    assert.equal(await page.evaluate(()=>GridWildWalk.finishParty("p1")),true);
    await page.evaluate(()=>GridWildParty.flushPartyRouteOutbox({partyId:"p1"}));
    assert.equal(await page.evaluate(()=>testWalk.active),null);
    assert.equal(await page.evaluate(()=>testWalk.batches.length),2);
    console.log("Scoped Android stop and final snapshot handoff passed");
    await page.evaluate(()=>{
      GridWildSheets.closeAll();
      window.__gwState.activePartyId=null;
      window.__gwState.party=null;
      dispatchEvent(new CustomEvent("gwActivePartyChanged"));
    });
    await waitButton("Start Walk");
    console.log("Party offer, polling suppression and automatic stop passed");
    assert.equal(await page.evaluate(()=>testAlerts.parties.at(-1).id),"");
    await page.evaluate(()=>{
      const q = window.fixtureQuest = {id:"q1",quest_type:"identify",__gwNormalizedTarget:{mode:"specific_square"}};
      window.GridWildQuestLayer.getActiveQuest = ()=>window.fixtureQuest;
      dispatchEvent(new CustomEvent("gwQuestEmbarked",{detail:{quest:q}}));
    });
    await page.waitForTimeout(500);
    assert.equal(await accept.count(),0);
    await page.evaluate(()=>{
      fixtureQuest.quest_type="explore";
      dispatchEvent(new CustomEvent("gwQuestEmbarked",{detail:{quest:fixtureQuest}}));
    });
    await accept.click();
    await waitButton("Stop tracking");
    await page.evaluate(()=>{
      testWalk.fixes.push({lat:38.9264,lng:-77.03703,accuracy:6,time:Date.now(),kind:"quest",source:"q1"});
      GridWildQuestLayer.activeTargetStatus = () => {testWalk.checked=true; return {inside:true};};
      window.Capacitor.Plugins.GridWildWalk.stop();
    });
    await page.waitForFunction(()=>testWalk.checked && testWalk.acks.length===3);
    assert.deepEqual(await page.evaluate(()=>testWalk.starts.map(s=>s.kind)),["party","quest"]);
    assert.equal(await page.evaluate(()=>testWalk.starts[1].session),undefined);
    assert.equal(await page.evaluate(()=>testWalk.starts[1].partyMarker),undefined);
    await page.evaluate(()=>{GridWildAPI.getPlayerSessionToken=testWalk.originalToken;});
    assert.equal(await page.evaluate(()=>testWalk.sent.length),0);
    assert.equal(await page.evaluate(()=>testWalk.batches.length),2);
    assert.equal(await page.evaluate(()=>fixtureQuest.id),"q1");
    console.log("Walking quests only, target reconciliation and independent GPS stop passed");
    await page.evaluate(()=>{GridWildSheets.open("legend");testWalk.deny=true;});
    await button.click();
    await accept.click();
    await waitButton("Start Walk");
    assert.equal(await page.evaluate(()=>testWalk.starts.length),2);
    console.log("Permission refusal leaves tracking off");
    await page.evaluate(async () => {
      GridWildQuestLayer.activeTargetStatus = () => ({inside:true,questId:"q1"});
      window.__gwLastUserLocation={lat:38.9263,lng:-77.03704,accuracyMeters:5,updatedAt:new Date().toISOString()};
      for(let i=0;i<4;i++) dispatchEvent(new CustomEvent("gwUserLocationUpdated"));
      const job = {id:"job",draftId:"draft1",playerId:"player1"};
      GridWildObservationOutbox.getJobs = ()=>[{...job}];
      for (const status of ["queued","uploading","queued","uploading","completed","needs_attention","needs_attention"]) {
        job.status=status;
        dispatchEvent(new CustomEvent("gwObservationOutboxChanged"));
      }
    });
    assert.deepEqual(await page.evaluate(()=>testAlerts.arrivals),[{owner:"player1",id:"q1"}]);
    assert.deepEqual(await page.evaluate(()=>testAlerts.uploads),[{owner:"player1",id:"draft1",failed:true}]);
    await page.evaluate(async () => {
      testAlerts.tap = async (type,id) => {
        testAlerts.pending={type,id};
        await testAlerts.listeners.opened();
      };
      window.ensureGridWildQuestDataLoaded=async()=>{};
      GridWildQuests.openQuestStatus=id=>testAlerts.viewed=id;
      await testAlerts.tap("quest","q1");
    });
    assert.equal(await page.evaluate(()=>testAlerts.viewed),"q1");
    await page.evaluate(async()=>{
      GridWildPlayerInteractions.openInbox=()=>testAlerts.viewed="inbox";
      GridWildPlayerInteractions.openDirectChat=id=>testAlerts.viewed=id;
      await testAlerts.tap("inbox","invite");
    });
    assert.equal(await page.evaluate(()=>testAlerts.viewed),"inbox");
    await page.evaluate(()=>testAlerts.tap("direct","room1"));
    assert.equal(await page.evaluate(()=>testAlerts.viewed),"room1");
    await page.evaluate(()=>testAlerts.tap("upload","draft1"));
    assert.equal(await page.evaluate(()=>GridWildSheets.getOpen()),"me");
    await page.evaluate(()=>testAlerts.tap("gps","q1"));
    assert.equal(await page.evaluate(()=>GridWildSheets.getOpen()),"legend");
    await page.evaluate(async()=>{
      GridWildPartyLive.loadParty=async()=>{};
      GridWildParty.getAllParties=()=>[{id:"p1",mode:"ended"}];
      GridWildParty.openPartyRecap=id=>testAlerts.viewed=id;
      await testAlerts.tap("ended","p1");
    });
    assert.equal(await page.evaluate(()=>testAlerts.viewed),"p1");
    console.log("Alerts independent of GPS, once per quest, upload failure only and tap routes passed");
    await page.evaluate(async () => {
      GridWildParty.getAllParties=()=>[{id:"p1",mode:"live"}];
      GridWildParty.openPartyCover=id=>testAlerts.cover=id;
      await testAlerts.tap("soon","p1");
      localStorage.gwPlayerId = "player2";
      dispatchEvent(new CustomEvent("gwAccountChanged"));
    });
    assert.equal(await page.evaluate(()=>testAlerts.cover),"p1");
    await page.waitForFunction(()=>testAlerts.owner==="player2");
    assert.equal(await page.evaluate(()=>testAlerts.targets.some(t=>t.owner==="player2" && t.id==="q1")),false);
    await page.evaluate(()=>{sessionStorage.coldTap="1";});
    await page.reload({waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>window.GridWildSheets?.getOpen()==="legend");
    assert.equal(await page.evaluate(()=>testWalk.starts.length),0);
    console.log("Party warning tap, account isolation and cold notification launch passed");
    const wifi=page.locator("#gwWiFiUploads");
    assert.equal(await wifi.isChecked(),false);
    await wifi.check();
    await page.waitForFunction(()=>testUploads.wifi);
    const upload=await page.evaluate(async()=>{
      GridWildSheets.closeAll();
      GridWildAccount.getAccount=()=>({playerId:"player1"});
      GridWildAPI.getSessionToken=()=>"fixture-token";
      GridWildAPI.getPlayerId=()=>"player1";
      GridWildINatAuth.getUser=()=>({id:123,login:"fixture"});
      GridWildINatAuth.isConnected=()=>true;
      const drafts=GridWildDraftObservations, outbox=GridWildObservationOutbox;
      await GridWildDraftStorage.ready();
      const now=new Date().toISOString();
      await drafts.upsertDraft({id:"fixture",createdAt:now,observedAt:now,status:"draft",editorSavedAt:now,
        location:{lat:39,lng:-77,source:"gps",accuracyMeters:8},notes:"offline test",photos:[
          {id:"aa",name:"one.jpg",dataUrl:"data:image/jpeg;base64,"+btoa("a".repeat(450001))},
          {id:"bb",name:"two.jpg",dataUrl:"data:image/jpeg;base64,"+btoa("abc")}
        ]});
      await outbox.enqueue("fixture",await outbox.submissionIdentity());
      const result={parts:testUploads.parts,label:outbox.status("fixture").label};
      Object.assign([...testUploads.rows.values()][0],{status:"completed",uploaded:{aa:51,bb:52},observationId:55,completedAt:Date.now()});
      await outbox.process();
      result.receipt=drafts.getDraft("fixture").handoff.inatObservationId;
      result.status=outbox.status("fixture").status;
      result.ack=!testUploads.rows.size;
      return result;
    });
    assert.deepEqual(upload.parts,[{index:0,offset:0,size:196608},{index:0,offset:196608,size:196608},
      {index:0,offset:393216,size:56785},{index:1,offset:0,size:3}]);
    assert.match(upload.label,/Waiting for connection|Wi-Fi/);
    assert.equal(upload.receipt,55);
    assert.equal(upload.status,"completed");
    assert.ok(upload.ack);
    console.log("Offline Android packaging, network option, IndexedDB, chunk offsets and final acknowledgement passed");
    await page.evaluate(async()=>{
      const now=new Date().toISOString();
      for(let i=1;i<=4;i++) await GridWildDraftObservations.upsertDraft({
        id:"batch"+i,createdAt:now,observedAt:now,status:"draft",editorSavedAt:now,
        location:{lat:39,lng:-77,source:"gps",accuracyMeters:8},
        photos:[{id:"photo"+i,name:"test.jpg",dataUrl:"data:image/jpeg;base64,YWJj"}]
      });
      GridWildQuests.openQuestConfirmDialog=async()=>true;
      GridWildSheets.open("me");
    });
    await page.locator("#gwOpenDrafts").evaluate(b=>b.click());
    const progress=page.locator("#gwINatBatchProgress");
    const boxes=page.locator(".gw-select-inat-draft");
    assert.equal(await boxes.count(),4);
    for(const action of ["all","none","all"]){
      await page.locator('[data-select-drafts="'+action+'"]').click();
      assert.equal(await page.locator(".gw-select-inat-draft:checked").count(),action==="all"?4:0);
    }
    await page.locator("#gwUploadSelectedINat").evaluate(button=>button.click());
    await page.waitForFunction(()=>testUploads.rows.size===4 && !document.querySelector("#gwUploadSelectedINat"));
    assert.match(await progress.textContent(),/0 of 4 uploaded.*4 queued/);
    await page.evaluate(async()=>{
      const rows=[...testUploads.rows.values()];
      testUploads.finish=(row,i)=>Object.assign(row,{status:"completed",uploaded:{[row.photos[0].id]:700+i},
        observationId:600+i,completedAt:Date.now()});
      // Use the same unique receipt per draft regardless of queue ordering.
      for(const row of rows.slice(0,2)) testUploads.finish(row,Number(row.draftId.slice(-1)));
      rows[2].status="paused";
      rows[3].status="uploading";
      await GridWildObservationOutbox.process();
    });
    assert.match(await progress.textContent(),/2 of 4 uploaded.*1 uploading.*1 paused/);
    await page.evaluate(async()=>{
      for(const row of testUploads.rows.values()) testUploads.finish(row,Number(row.draftId.slice(-1)));
      await GridWildObservationOutbox.process();
    });
    assert.equal(await progress.textContent(),"4 of 4 uploaded to iNaturalist");
    assert.equal(await boxes.count(),0);
    assert.equal(await page.locator("#gwUploadSelectedINat").count(),0);
    assert.equal(await page.locator(".gw-draft-obs-row").count(),0);
    await page.waitForFunction(()=>GridWildDraftStorage.uploadReceipts().length===5);
    assert.equal(await progress.textContent(),"4 of 4 uploaded to iNaturalist");
    await page.locator("#gwDraftPopup header button").click();
    assert.equal(await page.locator("#gwRecentINatList [data-draft-edit]").count(),0);
    assert.equal(await page.locator("#gwRecentINatList .gw-recent-inat-link").count(),3);
    await page.locator("#gwRecentINatList [data-more-recent]").click();
    assert.equal(await page.locator("#gwRecentINatList .gw-recent-inat-link").count(),5);
    assert.doesNotMatch(await page.locator("#gwRecentINatList").textContent(),/saved copy/i);
    await page.evaluate(async()=>{
      const store=GridWildDraftStorage;
      await store.retry();
      if(store.get("fixture") || store.uploadReceipts().length!==5 ||
        JSON.stringify(store.uploadReceipts()).includes("base64")) throw Error("Uploaded draft retained");
      if(GridWildTripFinds.resolve([{draftId:"fixture"}])[0].inatObservationId!=="55")
        throw Error("Missing trip receipt");
      GridWildTripFinds.acceptUploads([{id:55,user:{id:123},observed_on:"2026-12-06",
        taxon:{name:"Quercus alba",preferred_common_name:"White oak"},photos:[]}]);
    });
    assert.match(await page.locator("#gwRecentINatList").textContent(),/White oak/i);
    assert.equal(await page.locator('#gwRecentINatList a[href$="/observations/55"]').count(),1);
    console.log("Four submitted drafts advanced through queued, partial, paused and completed without reloading");
    const acknowledgements=await page.evaluate(async()=>{
      const saved=window.postFunction;
      testAlerts.reads.length=0;
      window.postFunction=async(name,body)=>{
        if(name==="get-player-interactions") return {notifications:[{id:"still-pending"}]};
        if(name==="respond-player-interaction"){
          if(body.interaction_id==="failed") throw Error("offline");
          return {interaction:{id:body.interaction_id}};
        }
        return {};
      };
      try{
        await GridWildAPI.getPlayerInteractions();
        await GridWildAPI.respondPlayerInteraction("failed","accept").catch(()=>{});
        await GridWildAPI.respondPlayerInteraction("handled","dismiss");
        GridWildAlerts.acknowledge({owner:"another-account",kind:"handled",id:"skip"});
        return testAlerts.reads.map(({owner,kind,id,pending})=>[owner,kind,id||pending]);
      }finally{window.postFunction=saved;}
    });
    assert.deepEqual(acknowledgements,[["player1","inbox",["still-pending"]],["player1","handled","handled"]]);
    console.log("Inbox sync and successful dismissal acknowledged, failed and cross-account actions ignored");
    await page.context().setOffline(true);
    const privateBackup=await page.evaluate(async()=>{
      GridWildAccount.getAccount=()=>({playerId:"offline-player"});
      GridWildAPI.getPlayerId=()=>"offline-player";
      GridWildAccount.isSignedIn=()=>true;
      await GridWildDraftStorage.ready();
      const now=new Date().toISOString();
      const image=document.createElement("canvas").toDataURL("image/jpeg");
      const drafts=GridWildDraftObservations;
      const unsaved=await drafts.upsertDraft({id:"private",createdAt:now,observedAt:now,status:"draft",editorSavedAt:null,
        photos:[{id:"testphoto",name:"plant.jpg",dataUrl:image}]});
      const before=testBackups.rows.size;
      const saved=await drafts.upsertDraft({...unsaved,editorSavedAt:now});
      const result={before,owner:testBackups.owner,state:[...testBackups.rows.values()][0]?.status,
        bytes:testBackups.bytes===atob(image.split(",")[1]).length,label:GridWildDraftBackup.status(saved).label,
        preview:testBackups.preview?.startsWith("data:image/jpeg"),outbox:testUploads.rows.size};
      await drafts.deleteDraft(saved.id);
      return {...result,after:testBackups.rows.size};
    });
    assert.deepEqual(privateBackup,{before:0,owner:"offline-player",state:"queued",bytes:true,
      label:"Private backup queued · Wi-Fi only",preview:true,outbox:0,after:0});
    console.log("Offline Save draft handed off preview and full photo automatically. Deletion canceled the private backup.");
    await page.evaluate(async()=>{
      const image=document.createElement("canvas").toDataURL("image/jpeg");
      const t=Date.now()-60000;
      for(const i of [-1,0,1]){
        const observedAt=new Date(t+i*20000).toISOString();
        await GridWildDraftObservations.upsertDraft({id:"repair"+i,status:"draft",editorSavedAt:observedAt,
          createdAt:observedAt,observedAt,photos:[{id:"photo"+i,name:"field.jpg",dataUrl:image}],
          location:i?{lat:38.91+i*.00001,lng:-77.04,source:"gps",recordedAt:observedAt,accuracyMeters:9}
            :{lat:null,lng:null,source:"missing"}});
      }
      GridWildSheets.open("me");
    });
    await page.locator("#gwOpenDrafts").evaluate(b=>b.click());
    const repair=page.locator('[data-draft-repair="repair0"]');
    await repair.click();
    const dialog=page.locator("dialog.gw-repair");
    await dialog.waitFor();
    assert.match(await dialog.innerText(),/51 m/);
    assert(await dialog.locator(".leaflet-container").isVisible());
    await dialog.locator("button[autofocus]").click();
    await page.locator("#gwObsRepairBtn").click();
    await dialog.locator("[data-use-estimate]").click();
    await page.locator("#gwObsRemoveEstimate").waitFor();
    assert.equal(await page.evaluate(()=>GridWildDraftObservations.getDraft("repair0").location.source),"missing");
    await page.locator("#gwObsCancelBtn").click();
    await repair.click();
    await dialog.locator("[data-use-estimate]").click();
    await page.locator("#gwObsSaveBtn").click();
    await page.waitForFunction(()=>GridWildDraftObservations.getDraft("repair0").location.source==="estimated");
    assert.equal(await page.locator('.gw-select-inat-draft[value="repair0"]').count(),1);
    assert.equal(await page.evaluate(()=>testUploads.rows.size),0);
    assert.deepEqual(pageErrors,[]);
    console.log("Offline estimate map, decline, cancel, save and batch eligibility passed.");
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
