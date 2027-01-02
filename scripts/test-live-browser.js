// Exercise the shipped Supabase client + GridWild readers through a local
// Phoenix WebSocket fixture. No external network, credentials or live players.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const root = path.resolve(__dirname,"..",process.argv[2] || ".");
const config = {url:"https://example.supabase.co",key:"sb_publishable_fixture",
  topic:"gw-11111111-2222-3333-4444-555555555555",ttl:300};
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(7000);
    const errors = [], calls = [], frames = [], sockets = [], cursors = [];
    let send, nextMember = false, chat = [], inbox = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== "https://gridwild.test") return route.abort();
      if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:
        '<button data-gw-inbox-toggle><span class="gw-player-inbox-count"></span></button><main id="room"></main>'});
      const name = url.pathname.split("/").pop();
      const data = req.postDataJSON();
      calls.push(name);
      if (data?.session_token !== "local-account") errors.push("missing signed-in credentials");
      if (name === "get-player-interactions") return route.fulfill({json:{
        notifications:inbox,conversations:[],unread_chats:[],live:data.live_feed ? config : undefined}});
      if (name === "get-chat-messages") return route.fulfill({json:{messages:chat}});
      if (name === "get-nearby-player-presence") return route.fulfill({json:{presences:[]}});
      if (name === "get-party") {
        const base=data.include.route_sync?.since;
        cursors.push(base);
        const revision=nextMember ? 2 : 1;
        const points=["me","other"].slice(0,revision).map((player_id,i)=>({
          id:"p"+i,player_id,party_id:"park",lat:38,lng:-77,created_at:new Date(i*1000).toISOString()
        }));
        return route.fulfill({json:{party:{id:"park",visibility:"private",status:"active"},
          members:points.map(({player_id})=>({party_id:"park",player_id})),
          extras:{route:points.slice(base||0),route_sync:{party_id:"park",base,revision,next:null,removed:[]},
            nearby:[],history:[]}}});
      }
      errors.push("Unexpected read "+name);
      return route.abort();
    });
    await page.routeWebSocket("**/*", ws => {
      sockets.push(ws);
      ws.onMessage(raw => {
        frames.push(raw);
        const f = JSON.parse(raw), array = Array.isArray(f);
        const [join,ref,topic,event,payload] = array ? f : [f.join_ref,f.ref,f.topic,f.event,f.payload];
        const frame = (e,p,r=null) => JSON.stringify(array ? [join,r,topic,e,p] :
          {join_ref:join,ref:r,topic,event:e,payload:p});
        if (event === "phx_join") {
          if (topic !== "realtime:"+config.topic || payload.config.private !== true) errors.push("public join");
          // Hosted realtime.send adds its own message ID to GridWild's empty object.
          send = kind => ws.send(frame("broadcast",{type:"broadcast",event:kind,payload:{id:randomUUID()}}));
        }
        if (event !== "access_token") ws.send(frame("phx_reply",{status:"ok",response:{}},ref));
      });
    });
    await page.goto("https://gridwild.test/");
    await page.evaluate(() => {
      localStorage.setItem("gwPlayerId","me");
      localStorage.setItem("gwAccountSession",JSON.stringify({token:"local-account"}));
      window.__gwState = {bootstrapReady:false,activePartyId:"park"};
      window.GridWildAccount = {isSignedIn:()=>true,getSession:()=>({})};
      window.map = { getCenter:()=>({lat:38,lng:-77}), on(){} };
    });
    for (const file of ["js/gw-api","js/gw-foreground-polling","vendor/gw-realtime","js/gw-live",
      "js/gw-chat","js/gw-player-interactions","js/gw-route-sync","js/gw-party-live","js/gw-presence"])
      await page.addScriptTag({path:path.join(root,file+".js")});
    await page.evaluate(() => {
      window.__gwState.bootstrapReady = true;
      window.dispatchEvent(new CustomEvent("gwBootstrapReady"));
      GridWildChat.mount(document.getElementById("room"),{roomType:"party",roomId:"park"});
    });
    await page.waitForFunction(()=>window.GridWildLive.healthy()).catch(async err=>{
      console.error({errors,calls,frames,sockets:sockets.length, state:await page.evaluate(()=>({
        client:typeof window.GridWildRealtime?.RealtimeClient, active:window.GridWildPolling.active(),
        account:!!GridWildAPI.getSessionToken()
      }))});
      throw err;
    });
    await delay(750);
    assert.equal(sockets.length,1);
    assert.ok(!JSON.stringify(frames).includes("local-account"));
    assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes("gw-1111")),false);
    assert.equal(await page.evaluate(()=>window.__gwState.partyMembers.length),1);
    assert.equal(cursors[0],null);
    assert.deepEqual(await page.evaluate(()=>window.__gwState.partyRoute.map(p=>p.id)),["p0"]);
    calls.length=0;
    nextMember=true;
    inbox=[{id:"invite",sender_player_id:"other",type:"friend_request",status:"pending"}];
    chat=[{id:"message",sender_player_id:"other",body:"Hello from the park",message_type:"text",
      created_at:new Date().toISOString()}];
    for (let i=0;i<20;i++) for (const kind of ["chat","inbox","roster","route","party"]) send(kind);
    await page.waitForFunction(()=>window.__gwState.partyMembers.length===2 &&
      document.getElementById("room").textContent.includes("Hello from the park"));
    await page.waitForFunction(()=>window.GridWildPresence && window.GridWildLive.healthy());
    await delay(1850);
    assert.equal(cursors.at(-1),1);
    assert.deepEqual(await page.evaluate(()=>window.__gwState.partyRoute.map(p=>p.id)),["p0","p1"]);
    assert.deepEqual(calls.sort(),["get-chat-messages","get-nearby-player-presence","get-party","get-player-interactions"]);
    calls.length=0;
    send("unknown");
    send("inbox");
    await delay(500);
    assert.deepEqual(calls,["get-player-interactions"]);
    await page.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
    assert.equal(await page.evaluate(()=>window.GridWildLive.healthy()),false);
    assert.deepEqual(errors,[]);
    console.log("Private socket, no account token on wire, 100 signals -> 4 authorized reads, chat and roster updated, inbox isolation and sleep passed");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
