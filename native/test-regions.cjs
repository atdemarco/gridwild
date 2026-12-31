// Opt-in, read-only DC pilot. Serve the packaged app locally and allow only
// explicit public Wi-Fi bridge requests while saving. Cold restart denies all network.
const { chromium } = require("playwright-core");
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), crypto=require("node:crypto");
const root=path.resolve(__dirname,"android/app/src/main/assets/public");
const cache=path.resolve(__dirname,"../.netlify/region-pilot");
const origin="https://www.gridwild.com";
(async()=>{
  fs.mkdirSync(cache,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    let wifi=true,calls=0,bytes=0,interruption="",mapReads=0,offlineMetadataRequests=0;
    page.on("pageerror",e=>console.log("App error",e.message.slice(0,100)));
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if (!wifi && url.hostname==="assets.gridwild.com" && url.pathname.includes("/metadata/")) offlineMetadataRequests++;
      const file=path.resolve(root,url.pathname==="/"? "index.html":url.pathname.slice(1));
      if(url.origin!==origin || !file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({path:file});
    });
    await page.exposeFunction("readWifi",async({url,offset=0,length=0})=>{
      assert(wifi && /^https:\/\/assets\.gridwild\.com\/(previews|terrain|osm)\/[\w./-]+$/.test(url));
      assert(!url.endsWith(".pmtiles") || length>0);
      assert(++calls<500);
      if (interruption && url.endsWith(interruption)) throw Error("Test Wi-Fi interruption");
      if (!url.includes("/metadata/")) mapReads++;
      const file=path.join(cache,crypto.createHash("sha256").update([url,offset,length].join()).digest("hex"));
      if(!fs.existsSync(file)){
        if(!process.argv.includes("--pilot")) throw Error("Missing fixture. Run with --pilot first.");
        const headers=length?{range:"bytes="+offset+"-"+(offset+length-1),"accept-encoding":"identity"}:{};
        const r=await fetch(url,{headers,redirect:"error",signal:AbortSignal.timeout(30000)});
        assert.equal(r.status,length?206:200,url);
        if(length) assert(r.headers.get("content-range").startsWith("bytes "+offset+"-"+(offset+length-1)+"/"));
        const data=Buffer.from(await r.arrayBuffer());
        assert(data.length<=(length||12*1024*1024));
        bytes+=data.length;
        assert(bytes<48*1024*1024);
        fs.writeFileSync(file,data);
      }
      const data=fs.readFileSync(file);
      if(url.endsWith(".json") && data.length>131072) return {gzip:require("node:zlib").gzipSync(data).toString("base64")};
      return url.endsWith(".json")?{json:data.toString()}:{bytes:data.toString("base64")};
    });
    await page.addInitScript(()=>{
      localStorage.setItem("gw_onboarded_v1","1");
      localStorage.setItem("gwPlayerId","player1");
      Object.defineProperty(navigator,"onLine",{get:()=>!location.search.includes("cold")});
      window.Capacitor={isNativePlatform:()=>true,Plugins:{GridWildRegions:{read:window.readWifi}}};
    });
    const boot=async url=>{
      await page.goto(origin+url,{waitUntil:"domcontentloaded"});
      await page.waitForFunction(()=>window.GridWildHerePanel && window.GridWildHereRelief && window.GridWildRegions);
      await page.evaluate(async()=>{
        await GridWildOfflineMap.ready();
        pauseGridWildFollow();
        map.setView([38.92,-77.06],17,{animate:false});
        document.getElementById("gwConnectionButton").click();
      });
    };
    await boot("/");
    const run=async(action,pause=false)=>{
      await page.evaluate(action);
      if(pause) {
        await page.waitForFunction(()=>gwRegionProgress.value>=3 || gwRegionPause.hidden,null,{timeout:120000});
        await page.evaluate(()=>gwRegionPause.click());
      }
      await page.waitForFunction(()=>gwRegionPause.hidden,null,{timeout:120000});
      console.log(await page.evaluate(()=>[gwRegionStatus.textContent,gwRegionList.innerText,gwRegionUsage.textContent]));
    };
    await run(()=>{gwRegionName.value="DC walk";gwRegionSize.value="1";gwRegionCenter.click();},true);
    assert.equal(await page.locator("#gwRegionList button").first().textContent({timeout:2000}),"Resume");
    await boot("/?reload");
    // Interrupt before the catalog to reproduce a 7B map without details.
    interruption="regions_manifest.json";
    await run(()=>gwRegionList.querySelector("button").click());
    assert.match(await page.locator("#gwRegionList").innerText(),/Map only/);
    const mapBeforeUpgrade=mapReads;
    interruption=".json.gz";
    await run(()=>[...gwRegionList.querySelectorAll("button")].find(b=>b.textContent==="Add details").click());
    assert.match(await page.locator("#gwRegionList").innerText(),/Details paused/);
    wifi=false;
    await boot("/?coldPartial");
    assert(await page.evaluate(()=>GridWildOfflineMap.getState().regions.some(p=>!p.details)));
    assert.equal(await page.evaluate(()=>GridWildRegions.coverage(GridWildGrid.centerAreaBounds(7))),"missing");
    wifi=true;
    interruption="";
    await boot("/?resume");
    await run(()=>[...gwRegionList.querySelectorAll("button")].find(b=>b.textContent==="Resume details").click());
    assert.equal(mapReads,mapBeforeUpgrade,"Upgrade must reuse the saved map");
    await run(()=>{map.setView([38.908,-77.05],17,{animate:false});gwRegionSize.value="1";gwRegionName.value="Second";gwRegionCenter.click();});
    assert.equal(await page.locator("#gwRegionList article").count(),2);
    assert.equal(await page.getByText(/Genus details saved/).count(),2);
    console.log("Public bytes fetched",bytes,"bridge reads",calls);
    wifi=false;
    const before=calls;
    await boot("/?cold");
    await page.evaluate(()=>[...gwRegionList.querySelectorAll("article")].find(r=>r.innerText.includes("DC walk")).querySelector("button").click());
    await page.evaluate(()=>{map.setZoom(17,{animate:false});GridWildOverviewMap.syncFromMainMap();});
    for (const selector of ["#map canvas.leaflet-tile","#gwOverviewMap canvas.leaflet-tile"]) {
      await page.waitForFunction(selector=>[...document.querySelectorAll(selector)].some(c=>{
        if(!c.width || !c.height) return false;
        const data=c.getContext("2d").getImageData(0,0,c.width,c.height).data;
        const colors=new Set();
        for(let i=0;i<data.length;i+=64) if(data[i+3]>0) colors.add(data[i]+","+data[i+1]+","+data[i+2]);
        return colors.size>1;
      }),selector);
      console.log("Painted offline tiles",selector);
    }
    const result=await page.evaluate(async()=>{
      map.setZoom(17,{animate:false});
      const bounds=map.getBounds(), heat=GridWildPMTilesHeat;
      const osm=await GridWildOsmFeaturesLayer.readPlanningFeatures(bounds);
      const roads=osm?.roads?.length, buildings=osm?.buildings?.length;
      const pt=L.CRS.EPSG3857.project(map.getCenter()), at={ix:pt.x/6.096,iy:pt.y/6.096};
      let z=null;
      for(let i=0;i<50;i++){
        const relief=GridWildHereRelief.request("pilot",at,6.096);
        if(relief.source){z=relief.source(at.ix,at.iy);break;}
        await new Promise(r=>setTimeout(r,150));
      }
      await heat.warmHereHeat(bounds,{minIx:at.ix-200,minIy:at.iy-200,maxIx:at.ix+200,maxIy:at.iy+200},12,()=>true);
      const stats=heat.stats();
      return {roads,buildings,z,tiles:stats.loadedTiles,features:stats.decodedFeatures,failed:stats.failedTiles,
        error:stats.shardInfoError,shards:stats.shardCount,coarse:(await GridWildAssets.coarsePMTilesShardsInfo())?.shards?.length};
    });
    console.log("Cold offline restart",result);
    assert(result.roads>0 && result.buildings>0 && Number.isFinite(result.z) && result.features>0 && !result.failed && result.coarse>0);
    await page.evaluate(()=>gwHudViewSwitch.click());
    const scene=await page.waitForFunction(()=>{
      const world=GridWildHerePanel.getVistaScene()?.world;
      const heat=world?.cells.filter(c=>c.heat?.heatVisible).length;
      if(world?.elevation.detailed && world.trails.length && heat)
        return {elevated:true,lines:world.trails.length,heat};
    },null,{timeout:20000}).catch(async error=>{
      console.log(await page.evaluate(()=>{
        const w=GridWildHerePanel.getVistaScene()?.world;
        return {elevated:w?.elevation.detailed,lines:w?.trails.length,heat:w?.cells.filter(c=>c.heat?.heatVisible).length,
          lens:window.__gwState.activeLens,status:GridWildPMTilesHeat.stats().lastRender?.status};
      }));
      throw error;
    });
    console.log("Offline 3D scene",await scene.jsonValue());
    await page.evaluate(()=>gwHudViewSwitch.click());
    const guide=await page.evaluate(async()=>{
      // The first map's center has no records within Here's 7-cell radius.
      // Visit a populated spot inside the saved area.
      const {sw,ne}=GridWildGrid.cellBounds(-1407157,772635);
      map.setView(L.latLngBounds(sw,ne).getCenter(),17,{animate:false});
      const read=async()=>(await GridWildHerePanel.readGuideArea()).rows;
      const rows=await read();
      const total=rs=>rs.reduce((n,r)=>n+r.count,0);
      const iconic=rows[0]?.iconic_taxon_name;
      const months=GridWildSeasonalityFilter.activeMonthIndexes();
      const expected=rows.reduce((n,r)=>n+months.reduce((s,i)=>s+r.month_counts[i],0),0);
      window.__gwFilters.seasonal=true;
      const season=await read();
      window.__gwFilters.seasonal=false;
      window.__gwFilters.iconicTaxa=[iconic];
      const single=await read();
      window.__gwFilters.iconicTaxa=[];
      return {rows:rows.length,total:total(rows),expected,season:total(season),
        iconic,filtered:total(single),expectedGroup:total(rows.filter(r=>r.iconic_taxon_name===iconic))};
    });
    console.log("Cold Here genus totals",guide);
    assert(guide.rows>0 && guide.iconic);
    assert.equal(guide.total,4672,"Published DC fixture's 15 by 15 cell count");
    assert.equal(guide.season,guide.expected);
    assert.equal(guide.filtered,guide.expectedGroup);
    await page.evaluate(()=>GridWildHerePanel.open());
    // The common list includes families. Discover nearby resolves named genera.
    await page.locator("#gwHereTaxaList .gw-here-discover").click({timeout:12000});
    await page.locator("[data-gw-nearby]").first().click({timeout:12000});
    await page.locator(".gw-codex-season .gw-month").first().waitFor({timeout:12000});
    assert.equal(await page.locator(".gw-codex-season .gw-month").count(),12);
    assert.equal(await page.evaluate(()=>GridWildRegions.coverage(GridWildGrid.centerAreaBounds(7))),"saved");
    assert.equal(await page.evaluate(()=>GridWildRegions.coverage(GridWildGrid.centerAreaBounds(300))),"partial");
    console.log("Offline genus card",await page.locator(".gw-codex-season").first().getAttribute("aria-label"));
    await page.evaluate(()=>{gwCodexBack.click();GridWildHerePanel.close();});
    assert.equal(offlineMetadataRequests,0);
    assert.equal(calls,before);
    await page.evaluate(()=>{
      gwConnectionButton.click();
      const remove=()=>[...gwRegionList.querySelectorAll("article")].find(a=>a.textContent.includes("DC walk")).lastElementChild.click();
      remove();
      remove();
    });
    await page.waitForFunction(()=>gwRegionList.childElementCount===1);
    await boot("/?cold2");
    assert.equal(await page.locator("#gwRegionList article").count(),1);
    await page.evaluate(()=>gwRegionList.querySelector("button").click());
    const remaining=await page.evaluate(async()=>{
      const {sw,ne}=GridWildGrid.cellBounds(-1407019,772344);
      map.setView(L.latLngBounds(sw,ne).getCenter(),17,{animate:false});
      return (await GridWildHerePanel.readGuideArea()).rows.length;
    });
    assert(remaining>0,"Genus details still work after deleting the other map");
    assert.equal(offlineMetadataRequests,0);
    console.log("Independent removal and cold restart passed");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
