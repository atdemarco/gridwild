// Full app in disposable mobile Chrome; patch geometry and delayed metadata are
// local fixtures. No account writes or requests to the national build candidate.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const harness = require("./test-offline-browser");
const output = path.join(__dirname, "..", ".netlify/patch-completion-browser"),
  checks = [];
const check = (name, value) => {
  assert(value, name);
  checks.push({ name, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
};
async function main() {
  fs.mkdirSync(output, { recursive: true });
  await harness.start();
  try {
    await harness.launch();
    await harness.openTab();
    const tab = harness.tab;
    await tab.rpc("Network.setBypassServiceWorker", { bypass: true });
    await tab.rpc("Page.navigate", { url: harness.origin });
    await harness.waitFor(
      "!!window.GridWildPatches&&!!window.GridWildGrid&&typeof window.startGridWildOnlineBootstrap==='function'&&typeof map!=='undefined'"
    );
    await tab.evaluate("startGridWildOnlineBootstrap({force:true})");
    await tab.evaluate(`(()=>{
      map.setView([38.9,-77.03],18,{animate:false});
      const cell=GridWildGrid.latLngToCell([38.9,-77.03]);
      const f=window.__patchFixture={jobs:[],patches:{},points:{}};
      const parks=['A','B','C','D'].map((name,i)=>{
        const x=cell.ix-11+i*6,y=cell.iy-6;
        const {sw}=GridWildGrid.cellBounds(x,y),{ne}=GridWildGrid.cellBounds(x+3,y+11);
        const point={lat:(sw.lat+ne.lat)/2,lng:(sw.lng+ne.lng)/2};f.points[name]=point;
        return{id:'completion-'+name,tags:{name:'Completion '+name,leisure:'park'},points:[sw,{lat:sw.lat,lng:ne.lng},ne,{lat:ne.lat,lng:sw.lng}]};
      });
      window.GridWildOsmFeaturesLayer={getFeatures:()=>({parks,places:[]}),getVersion:()=>1,fetchBasemapFeaturesForBounds:async()=>false,fetchBasemapFeaturesForCurrentView:async()=>false};
      window.GridWildHerePanel={isOpen:()=>false};
      GridWildGrid.mergedGeneraRecordForCells=(cells,options)=>{
        const avg=cells.reduce((n,c)=>n+c.ix,0)/cells.length;
        const name=['A','B','C','D'].sort((a,b)=>Math.abs(avg-GridWildGrid.latLngToCell(f.points[a]).ix)-Math.abs(avg-GridWildGrid.latLngToCell(f.points[b]).ix))[0];
        return new Promise(resolve=>f.jobs.push({name,total:cells.length,options,resolve}));
      };
      for(const p of GridWildPatches.nearbyOsmPatchCandidates({limit:Infinity}))f.patches[p.name.slice(-1)]=p;
      const group=GridWildPatchTiles.groups;
      f.passes=0;
      GridWildPatchTiles.groups=features=>{f.passes++;return group(features);};
      f.label=name=>document.querySelector('.gw-patch-hud-label[data-patch-id="'+f.patches[name].id+'"]');
      f.release=(index,observed)=>f.jobs[index].resolve({__metrics:{nActiveSquares:observed},genera:[]});
      GridWildPatches.setVisible(true);return Object.keys(f.patches);
    })()`);
    // Exercise the actual map double-click handler with a native mouse gesture.
    const point = await tab.evaluate("map.latLngToContainerPoint(__patchFixture.points.A)");
    for (const clickCount of [1, 2])
      for (const type of ["mousePressed", "mouseReleased"])
        await tab.rpc("Input.dispatchMouseEvent", {
          type,
          x: point.x,
          y: point.y,
          button: "left",
          clickCount
        });
    await harness.waitFor(
      "__patchFixture.jobs.length===1&&__patchFixture.label('A')?.classList.contains('is-completeness-pending')"
    );
    check(
      "one double-click raises an unsaved patch and starts one metadata request",
      await tab.evaluate(
        "__patchFixture.jobs[0].total===48&&!GridWildPatches.getPatch(__patchFixture.patches.A.id)&&__patchFixture.jobs[0].options.applyFilters===false"
      )
    );
    check(
      "cached map coverage only requires one candidate pass",
      await tab.evaluate("__patchFixture.passes===1")
    );
    await tab.evaluate("__patchFixture.release(0,24);true");
    await harness.waitFor(
      "__patchFixture.label('A')?.querySelector('.gw-patch-completeness-text').textContent==='50%'"
    );
    check(
      "completion bar populates without a second tap",
      await tab.evaluate(
        "__patchFixture.label('A').style.getPropertyValue('--gw-patch-completeness-width')==='50%'&&!__patchFixture.label('A').classList.contains('is-completeness-pending')&&__patchFixture.jobs.length===1"
      )
    );
    await tab.evaluate("GridWildPatches.showPatchAtLatLng(__patchFixture.points.B)");
    await harness.waitFor("__patchFixture.jobs.length===2&&!!__patchFixture.label('B')");
    await tab.evaluate("GridWildPatches.showPatchAtLatLng(__patchFixture.points.C)");
    await harness.waitFor("__patchFixture.jobs.length===3&&!!__patchFixture.label('C')");
    await tab.evaluate("__patchFixture.release(2,36);true");
    await harness.waitFor(
      "__patchFixture.label('C')?.querySelector('.gw-patch-completeness-text').textContent==='75%'"
    );
    check("another raise action also populates its completion bar automatically", true);
    await tab.evaluate("__patchFixture.release(1,12);true");
    // Give the older promise and its UI callback time to settle.
    await tab.evaluate("new Promise(resolve=>setTimeout(resolve,150))");
    check(
      "a delayed previous patch cannot overwrite or reselect the newer patch",
      await tab.evaluate(
        "!__patchFixture.label('B')&&__patchFixture.label('C').querySelector('.gw-patch-completeness-text').textContent==='75%'&&__patchFixture.label('C').classList.contains('is-selected')&&__patchFixture.jobs.length===3"
      )
    );
    fs.writeFileSync(
      path.join(output, "completed.png"),
      Buffer.from((await tab.rpc("Page.captureScreenshot", { format: "png" })).data, "base64")
    );
    await tab.evaluate("GridWildPatches.showPatchAtLatLng(__patchFixture.points.D)");
    await harness.waitFor("__patchFixture.jobs.length===4&&!!__patchFixture.label('D')");
    await tab.evaluate(
      "GridWildPatches.clearLocalPatchHighlights();__patchFixture.release(3,24);true"
    );
    await tab.evaluate("new Promise(resolve=>setTimeout(resolve,150))");
    check(
      "a dismissed patch stays dismissed when its delayed response arrives",
      await tab.evaluate("!__patchFixture.label('D')")
    );
    await tab.evaluate("GridWildPatches.upsertPatch(__patchFixture.patches.A);true");
    await harness.waitFor("__patchFixture.jobs.length===5&&!!__patchFixture.label('A')");
    await tab.evaluate(
      "GridWildPatches.upsertPatch({...__patchFixture.patches.A,name:'Updated Completion A'});true"
    );
    await harness.waitFor("__patchFixture.jobs.length===6");
    await tab.evaluate("__patchFixture.release(4,48);true");
    await tab.evaluate("new Promise(resolve=>setTimeout(resolve,150))");
    check(
      "invalidated metadata cannot complete an edited patch's new request",
      await tab.evaluate("__patchFixture.label('A').classList.contains('is-completeness-pending')")
    );
    await tab.evaluate("__patchFixture.release(5,12);true");
    await harness.waitFor(
      "__patchFixture.label('A')?.querySelector('.gw-patch-completeness-text').textContent==='25%'"
    );
    check(
      "saved patch labels also refresh with their current metadata",
      await tab.evaluate(
        "__patchFixture.label('A').querySelector('.gw-patch-label-name').textContent==='Updated Completion A'"
      )
    );
    check(
      "a map revision arriving during the coverage check refreshes the selection",
      await tab.evaluate(`(async()=>{
        const f=__patchFixture, source=GridWildOsmFeaturesLayer;
        const park=source.getFeatures().parks[1];
        GridWildPatches.clearLocalPatchHighlights();
        let revision=1;
        source.getFeatures=()=>({parks:revision===1?[]:[park],places:[]});
        source.getVersion=()=>revision;
        source.fetchBasemapFeaturesForBounds=async()=>{await Promise.resolve();revision++;return false;};
        f.passes=0;
        const rows=await GridWildPatches.showPatchViewAtLatLng(f.points.B);
        return f.passes===2&&rows.some(p=>p.id===f.patches.B.id);
      })()`)
    );
    check(
      "the early filter keeps a surrounding boundary, its nearby name and a separate radius hit",
      await tab.evaluate(`(()=>{
        const p=__patchFixture.points.B;
        const at=(x,y)=>({lat:p.lat+y/111320,lng:p.lng+x/86600});
        const square=(id,x,r)=>({id,tags:{leisure:"park"},
          points:[at(x-r,-r),at(x+r,-r),at(x+r,r),at(x-r,r)]});
        const parks=[square("surrounding",0,50),square("within-radius",105,10),
          ...Array.from({length:200},(_,i)=>square("far-"+i,1500+i,5))];
        const places=[{tags:{name:"Neighbor Park",leisure:"park"},points:[at(35,0)]}];
        GridWildOsmFeaturesLayer.getFeatures=()=>({parks,places});
        const debug={};
        const rows=GridWildPatches.nearbyOsmPatchCandidates({
          bounds:L.latLngBounds(at(-10,-10),at(10,10)),origin:p,radiusM:110,
          includeFallback:true,debug
        });
        return debug.preparedPatchCandidates===2&&rows.length===2&&
          rows.some(r=>r.source_id==="surrounding"&&r.name==="Neighbor Park")&&
          rows.some(r=>r.source_id==="within-radius");
      })()`)
    );
    assert.deepEqual(tab.errors, []);
    fs.writeFileSync(
      path.join(output, "report.json"),
      JSON.stringify(
        {
          mobile: { width: 390, height: 844 },
          checks,
          errors: tab.errors,
          local_fixture_data: true,
          live_changed: false
        },
        null,
        2
      ) + "\n"
    );
  } finally {
    await harness.closeBrowser();
    harness.server.closeAllConnections();
    await new Promise((resolve) => harness.server.close(resolve));
  }
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
