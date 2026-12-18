// Real app in a disposable phone-sized browser with local GPS, map and iNat fixtures.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const harness = require("./test-offline-browser");

async function main() {
  await harness.start();
  try {
    await harness.launch();
    await harness.openTab();
    const tab = harness.tab;
    const run = tab.evaluate;
    const wait = harness.waitFor;
    const shot = async (name) => {
      const image = await tab.rpc("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(".netlify/banner-" + name + ".png", Buffer.from(image.data, "base64"));
    };
    const tap = async (selector) => {
      const point = await run(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        el.scrollIntoView({block:"nearest"});
        const r = el.getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2};
      })()`);
      for (const type of ["mousePressed", "mouseReleased"]) {
        await tab.rpc("Input.dispatchMouseEvent", {
          ...point,
          type,
          button: "left",
          clickCount: 1
        });
      }
    };
    await tab.rpc("Network.setBypassServiceWorker", { bypass: true });
    await tab.rpc("Page.navigate", { url: harness.origin });
    await wait(
      "!!window.GridWildPatchBanner && !!window.GridWildGrid && typeof window.startGridWildOnlineBootstrap==='function'"
    );
    await run("startGridWildOnlineBootstrap({force:true})");
    await run(`(async () => {
      map.setView([38.9,-77.03],18,{animate:false});
      const {ix,iy}=GridWildGrid.latLngToCell([38.9,-77.03]);
      const f=window.fixture={jobs:[],obs:[],parks:[]};
      f.el = selector => document.querySelector(selector);
      f.banner = f.el('#gwPatchBanner');
      f.center=(x,y)=>GridWildPatches.locationPatches.cellCenterPoint(ix+x,iy+y);
      f.fix=(x,y)=>{const p=f.center(x,y); window.__gwLastUserLocation={...p,accuracyMeters:5,updatedAt:new Date().toISOString()};
        window.dispatchEvent(new CustomEvent("gwUserLocationUpdated",{detail:{latitude:p.lat,longitude:p.lng,accuracy:5}}));};
      f.ring = (min,max)=>{
        const {sw}=GridWildGrid.cellBounds(ix+min,iy+min),{ne}=GridWildGrid.cellBounds(ix+max,iy+max);
        return [sw,{lat:sw.lat,lng:ne.lng},ne,{lat:ne.lat,lng:sw.lng}];
      };
      f.update = () => window.dispatchEvent(new CustomEvent("gwOsmFeaturesUpdated"));
      GridWildPatches.setVisible(false);
      window.GridWildOsmFeaturesLayer={getFeatures:()=>({parks:f.parks,places:[]}),getVersion:()=>1};
      GridWildGrid.mergedGeneraRecordForCells=(cells)=>new Promise(resolve=>f.jobs.push({cells,resolve}));
      GridWildINatAuth.getUser=()=>({id:77,login:"explorer"});
      GridWildINatAuth.getUsername=()=>"explorer";
      GridWildRecentINat.getCache=()=>({username:"explorer"});
      GridWildRecentINat.getRecentObservations=()=>f.obs;
      f.obs=[{id:1,...f.center(0,0)},{id:2,...f.center(0,0)},{id:3,...f.center(50,50)}];
      const draft=(id,status,inatUserId=77)=>({id:"test"+id,photos:[],status,location:f.center(1,1),
        handoff:{status,gridwildPlayerId:GridWildAPI.getPlayerId(),inatObservationId:id,inatUserId}});
      await GridWildDraftStorage.put(draft(11,'incomplete'));
      await GridWildDraftStorage.put(draft(12,'uploaded',98));
      f.upload=async()=>{await GridWildDraftStorage.put(draft(13,'uploaded'));window.dispatchEvent(new CustomEvent("gwDraftObservationsChanged"));};
      f.parks=[{id:"garden",tags:{name:"Native Garden",leisure:"garden"},points:f.ring(0,1)},
        {id:"lawn",tags:{leisure:"park"},points:f.ring(0,0)}];
      GridWildPatches.upsertPatch({id:"campus",source:"inat_project",name:"University Campus",geometry:{rings:[f.ring(-4,5)]}});
      GridWildPatches.upsertPatch({id:"project",source:"inat_project",name:"Garden Survey",geometry:{rings:[f.ring(0,1)]}});
      f.update();f.fix(0,0);
    })()`);
    assert(await run("fixture.banner.hidden"), "entry must dwell");
    await wait("fixture.banner.classList.contains('is-entering')");
    assert.equal(await run("fixture.el('.gw-pb-name').textContent"), "Native Garden");
    await run("new Promise(resolve=>setTimeout(resolve,400))");
    await shot("entry");
    assert.equal(await run("fixture.el('.gw-pb-more').textContent"), "+2");
    assert.equal(await run("fixture.el('.gw-pb-percent').textContent"), "25%");
    assert(await run("!fixture.el('.gw-patch-hud-label.is-selected') && !fixture.jobs.length"));
    await wait("!fixture.banner.classList.contains('is-entering')");
    await shot("compact");
    assert(
      await run(`(() => {
      const api=GridWildPatches.locationPatches;
      const original=api.namedPatchesAt, sample=api.patchEcologySample;
      let scans=0, samples=0;
      api.namedPatchesAt=p=>{ scans++;return original(p); };
      api.patchEcologySample=(...args)=>{ samples++;return sample(...args); };
      for(let i=0;i<10;i++) fixture.fix(0,0);
      api.namedPatchesAt=original;api.patchEcologySample=sample;
      return scans===0 && samples===0;
    })()`),
      "stationary GPS updates reuse boundaries and personal stats"
    );
    console.log("Entry, auto-collapse, personal square deduplication and no auto-raise passed");
    await tap(".gw-pb-toggle");
    await wait("fixture.jobs.length===1");
    await shot("expanded");
    assert.equal(
      await run("fixture.el('.gw-pb-options .is-child').firstChild.textContent"),
      "Garden Survey"
    );
    await run("fixture.upload()");
    await wait("fixture.el('.gw-pb-percent').textContent==='50%'");
    await tap(".gw-pb-options button:last-child");
    await wait("fixture.jobs.length===2");
    await run(`fixture.jobs[1].resolve({__metrics:{nActiveSquares:62}});
      fixture.jobs[0].resolve({__metrics:{nActiveSquares:3}});
      fixture.parks=[]; map.setView([39,-77.1],17,{animate:false}); fixture.update();
      fixture.fix(0,0);`);
    await wait("fixture.el('.gw-pb-community').textContent==='62%'");
    await run("new Promise(resolve=>setTimeout(resolve,500))");
    assert.equal(await run("fixture.el('.gw-pb-name').textContent"), "University Campus");
    assert.equal(await run("fixture.el('.gw-pb-more').textContent"), "+2");
    await shot("switched");
    await tab.rpc("Emulation.setDeviceMetricsOverride", {
      width: 360,
      height: 640,
      deviceScaleFactor: 1,
      mobile: true
    });
    await run(`(() => {
      const q = fixture.quest = document.createElement("div");
      q.className = "gw-active-quest-chip";
      q.style.cssText = "position:fixed;top:66px;height:102px;left:50%;transform:translateX(-50%);width:230px;z-index:1420;background:#2a211b;color:#ffe082;border-radius:18px;padding:12px";
      q.textContent = "Active quest";
      const p = fixture.party = document.createElement("div");
      p.id = "gwActivePartyHud"; p.className = "gw-active-party-hud";
      p.style.cssText = "position:fixed;bottom:96px;height:86px;left:12px;right:12px;z-index:1510;background:#2a211b;border-radius:18px";
      p.innerHTML = '<button class="gw-active-party-main">Field Party</button>';
      document.body.append(q,p);
    })()`);
    await wait(
      "fixture.banner.getBoundingClientRect().top > fixture.quest.getBoundingClientRect().bottom && fixture.banner.getBoundingClientRect().bottom < fixture.party.getBoundingClientRect().top"
    );
    await shot("short");
    assert(await run("fixture.banner.scrollHeight > fixture.banner.clientHeight"));
    await run("fixture.quest.remove(); fixture.party.remove()");
    await tab.rpc("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true
    });
    await wait("fixture.banner.scrollHeight === fixture.banner.clientHeight");
    console.log("Selection, delayed community response, upload refresh and panning passed");
    await tap(".gw-pb-options button:first-child");
    await tap(".gw-pb-actions [data-action=details]");
    await wait("!!fixture.el('#gwPatchPeekBookmarkBtn')");
    await run("fixture.el('#gwPatchPeekCloseBtn').click()");
    await tap(".gw-pb-toggle");
    await tap(".gw-pb-actions [data-action=raise]");
    await wait("!!fixture.el('.gw-patch-hud-label.is-selected')");
    assert(await run("map.getBounds().contains(fixture.center(0,0))"));
    await run("fixture.fix(3,3)");
    await wait("fixture.el('.gw-pb-name').textContent==='University Campus'");
    assert(await run("!fixture.banner.classList.contains('is-entering')"));
    await run("fixture.fix(30,30)");
    await wait("fixture.banner.hidden");
    console.log("Details, manual raise and physical exits passed");
    await run("fixture.fix(0,0)");
    await wait("!fixture.banner.hidden");
    await tap("#legendPill");
    await wait("!!fixture.el('#togglePatchBanner_clone')");
    await run("fixture.el('#togglePatchBanner_clone').click()");
    assert(await run("fixture.banner.hidden && localStorage.getItem('gw_patch_banner_v1')==='0'"));
    await tab.rpc("Page.reload", { ignoreCache: true });
    await wait("!!window.GridWildPatchBanner");
    assert.equal(await run("GridWildPatchBanner.isEnabled()"), false);
    assert.deepEqual(tab.errors, []);
    console.log("Layer preference survives a restart");
  } catch (error) {
    const tab = harness.tab;
    if (tab) {
      console.log(
        tab.errors,
        await tab.evaluate("document.querySelector('#gwPatchBanner')?.innerText")
      );
      const image = await tab.rpc("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(".netlify/banner-error.png", Buffer.from(image.data, "base64"));
    }
    throw error;
  } finally {
    await harness.closeBrowser();
    harness.server.closeAllConnections();
    await new Promise((resolve) => harness.server.close(resolve));
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
