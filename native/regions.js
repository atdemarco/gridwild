// Native 7B/7C. Public, device-local map packs. The regular browser keeps its
// single-area downloader. No background location, accounts or personal layers.
(() => {
  const bridge = window.Capacitor?.Plugins?.GridWildRegions;
  const original = window.GridWildOfflineMap;
  if (!bridge || !original || !window.Capacitor.isNativePlatform?.()) return;

  const MB = 1024 * 1024, limit = 64 * MB, budget = 192 * MB;
  const byId = id => document.getElementById(id);
  const tileKey = (url, tile) => url + "#" + tile.key;
  const dataKey = (pack, i) => pack.id + ":" + i;
  const ledgerKey = pack => pack.id + ":sizes";
  const offline = original.preferSaved;
  const bytesLabel = bytes => (bytes / MB).toFixed(1) + " MB";
  const bounds = s => s.bbox || [s.bounds.west,s.bounds.south,s.bounds.east,s.bounds.north];
  const inside = (box, p) => p && p.lng >= box[0] && p.lng <= box[2] && p.lat >= box[1] && p.lat <= box[3];
  const focus = () => window.GridWildSurveyView?.capture?.().center || window.map?.getCenter();
  const catalogURL = () => window.GW_GRID_ASSET_MANIFEST_URL;
  const readyPacks = () => packs.filter(p => p.ready && !p.broken);
  const details = window.GridWildRegionDetails;
  const readyDetails = () => readyPacks().map(p=>p.details).filter(d=>d?.ready);
  const totalBytes = p => p.bytes + (p.details?.bytes || 0);
  const savedBytes = () => packs.reduce((total,p) => total+totalBytes(p),0);
  let packs = [], running, db, message = "", catalog, previousMode, selectedName;
  const addressBook = new Map();
  function rebuild() {
    addressBook.clear();
    for (const pack of [...readyPacks(),...readyDetails()]) pack.items.forEach((item,i) => {
      addressBook.set(item.tile ? tileKey(item.url,item.tile) : item.url, { pack, i });
    });
  }
  function request(req) {
    return new Promise((resolve,reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function write(fn) {
    return new Promise((resolve,reject) => {
      const tx = db.transaction(["packs","items"], "readwrite");
      tx.oncomplete = resolve;
      tx.onabort = () => reject(Error("Couldn’t save more map data. Free space and resume."));
      try { fn(tx.objectStore("packs"),tx.objectStore("items")); }
      catch (error) { tx.abort(); reject(error); }
    });
  }
  const read = key => request(db.transaction("items").objectStore("items").get(key));
  async function start() {
    const req = indexedDB.open("gridwild-regions-v1", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("packs", {keyPath:"id"});
      req.result.createObjectStore("items");
    };
    db = await request(req);
    const tx = db.transaction(["packs","items"]);
    const [records,keys] = await Promise.all([request(tx.objectStore("packs").getAll()),request(tx.objectStore("items").getAllKeys())]);
    const stored = new Set(keys);
    // IndexedDB can finish before the inline catalog pin following mapinit.
    // Don't mark a current download outdated during a fast offline restart.
    if (!catalogURL() && document.readyState==="loading")
      await new Promise(resolve=>document.addEventListener("DOMContentLoaded",resolve,{once:true}));
    packs = records;
    for (const p of packs) if (p.root !== catalogURL()) p.broken = true;
    for (const p of packs.flatMap(p=>p.details ? [p,p.details] : [p])) {
      p.done=p.items.filter((_,i)=>stored.has(dataKey(p,i))).length;
      if (p.done!==p.items.length) p.ready=false;
      if (!p.ready) {
        const sizes=await read(ledgerKey(p));
        if (sizes) p.bytes=sizes.reduce((sum,n,i)=>sum+(stored.has(dataKey(p,i)) ? n || 0 : 0),0);
      }
    }
    rebuild();
    render();
    return true;
  }
  const ready = start().catch(error => { message=error.message; render(); return false; });
  async function digest(data) {
    if (!data) return "empty";
    const hash = await crypto.subtle.digest("SHA-256",data);
    return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,"0")).join("");
  }
  async function lookup(key) {
    await ready;
    const hit = addressBook.get(key);
    if (!hit) return null;
    const {pack,i} = hit;
    const row = await read(dataKey(pack,i)).catch(()=>null);
    if (!row || row.hash !== await digest(row.data)) {
      pack.ready = false;
      message = "A saved file needs repair. Resume on Wi-Fi.";
      rebuild();
      if (offline()) refresh();
      render();
      return null;
    }
    if (row.gzip) row.data=await inflate(row.data);
    return row;
  }
  async function index(url) {
    await ready;
    const found = readyPacks().filter(p=>p.root===catalogURL());
    if (!found.length) return null;
    if (url === found[0].root) return found[0].main;
    if (url === new URL(found[0].main.metadata_shard_manifest_file,
        found[0].main.asset_base_url || found[0].root).href)
      return details.catalog(readyDetails(),url) || {regions:[]};
    const matches = found.map(p=>p.indexes[url]).filter(Boolean);
    if (!matches.length) return null;
    const shards = new Map();
    for (const info of matches) for (const shard of info.shards) shards.set(shard.file,shard);
    return {...matches[0],shards:[...shards.values()]};
  }
  async function metadata(url) {
    await ready;
    const catalog = details.catalog(readyDetails(),url);
    if (catalog) return catalog;
    const row = await lookup(url);
    if (!row?.data) throw Error("Genus details unavailable here. Add details on Wi-Fi.");
    return new Response(row.data).json();
  }
  function coverage(bounds) {
    if (!bounds || !offline() || window.GridWildMeOverlayFilter?.isActive?.()) return null;
    const ranges=readyDetails().map(d=>d.range);
    const {minIx,minIy,maxIx,maxIy}=bounds;
    if (ranges.some(r=>r.minIx<=minIx && r.maxIx>=maxIx && r.minIy<=minIy && r.maxIy>=maxIy))
      return "saved";
    return ranges.some(r=>r.minIx<=maxIx && r.maxIx>=minIx && r.minIy<=maxIy && r.maxIy>=minIy)
      ? "partial" : "missing";
  }
  function archive(url) {
    if (!offline()) return null;
    const header = readyPacks().find(p=>p.headers[url])?.headers[url];
    if (!header) return null;
    return {
      getHeader:async()=>header,
      async getZxy(z,x,y) {
        const row = await lookup(url+"#"+z+"/"+x+"/"+y);
        return row?.data ? {data:row.data} : undefined;
      }
    };
  }
  const legacy = {...original};
  Object.assign(original,{
    getState(){
      const state=legacy.getState(), regions=readyPacks();
      return {...state, ready:state.ready || regions.length>0, regions:regions.map(p=>({
        name:p.name,bbox:p.bbox.slice(),bytes:totalBytes(p),details:!!p.details?.ready,savedAt:p.savedAt
      }))};
    },
    async ready() {
      await Promise.all([legacy.ready(),ready]);
      return readyPacks().length>0 || legacy.getState().ready;
    },
    manifest() {
      const shards = readyPacks().map(p=>({id:p.id,url:p.base,bbox:p.bbox,
        minzoom:p.minZoom,maxzoom:p.maxZoom}));
      shards.push(...(legacy.manifest()?.shards || []));
      return shards.length ? {shards} : null;
    },
    async readHeader(url) {
      await ready;
      return readyPacks().find(p=>p.base===url)?.headers[url] || legacy.readHeader(url);
    },
    async readTile(url,z,x,y) {
      await ready;
      return await lookup(url+"#"+z+"/"+x+"/"+y) || legacy.readTile(url,z,x,y);
    }
  });
  function refresh() {
    if (window.resetGridWildMetadataShards) window.resetGridWildMetadataShards();
    else window.GridWildAssets?.reset?.();
    window.GridWildPMTilesHeat?.invalidate?.({reloadSource:true});
    window.GridWildCoarsePMTiles?.invalidate?.({reloadSource:true});
    window.forceGridWildHeatRender?.();
    window.GridWildOsmBasemap?.selectShard("region").then(()=>window.GridWildOsmBasemap.retry("region")).catch(()=>{});
    window.dispatchEvent(new CustomEvent("gwOfflineMapChanged"));
    window.GridWildHerePanel?.scheduleRefresh?.();
  }
  function checkMode() {
    const next = offline();
    if (next!==previousMode && packs.length) refresh();
    previousMode=next;
    render();
  }
  function check() {
    if (running?.paused || navigator.onLine===false) throw Error("Paused. Resume when you’re on Wi-Fi.");
  }
  const decode = text => {
    const bytes=atob(text), data=new Uint8Array(bytes.length);
    for (let i=0;i<bytes.length;i++) data[i]=bytes.charCodeAt(i);
    return data.buffer;
  };
  const gzipStream = data => new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  const inflate = data => new Response(gzipStream(data)).arrayBuffer();
  async function json(url) {
    check();
    const result = await bridge.read({url});
    check();
    if (result.gzip) return new Response(gzipStream(decode(result.gzip))).json();
    return JSON.parse(result.json);
  }
  async function binary(url,offset=0,length=0) {
    check();
    const result = await bridge.read({url,offset,length});
    check();
    const data=decode(result.bytes);
    if (!data.byteLength || (length && data.byteLength!==length)) throw Error("Incomplete download. Resume on Wi-Fi.");
    return {data,etag:result.etag};
  }
  async function reader() {
    const {PMTiles} = await import("/vendor/pmtiles/pmtiles-3.2.1.esm.js");
    const sources = new Map();
    return url => {
      if (!sources.has(url)) sources.set(url,new PMTiles({
        getKey:()=>url,
        getBytes:async(offset,length,signal,expected)=>{
          const result=await binary(url,offset,length);
          if (expected && result.etag!==expected) throw Error("Map version changed. Remove this download and save again.");
          return result;
        }
      },undefined,async (data,compression)=>{
        // Keep the exact compressed tile. Read through gzip once to verify its
        // checksum without allocating a whole expanded region during download.
        if (compression===1) return {data};
        if (compression!==2) throw Error("Unsupported tile compression.");
        const stream=gzipStream(data).getReader();
        let size=0;
        for (;;) {
          const {value,done}=await stream.read();
          if (done) break;
          if ((size+=value.length)>32*MB) {
            await stream.cancel();
            throw Error("An individual tile is too large for this phone.");
          }
        }
        return {data,gzip:true};
      }));
      return sources.get(url);
    };
  }
  async function catalogs(relief) {
    if (catalog) return catalog;
    const root = catalogURL(), main = await json(root);
    const url = path => new URL(path, main.asset_base_url || root).href;
    const fine=url(main.pmtiles_shard_manifest_file), coarse=url(main.coarse_pmtiles_shard_manifest_file);
    const base=await json(window.GridWildOsmBasemap.defaultManifestUrl());
    const terrain=await json(relief.index);
    if (terrain.groupSize!==2 || terrain.unitsPerMetre!==1 || terrain.format!=="GWH1" || !terrain.rows)
      throw Error("This elevation release isn’t supported.");
    const indexes = { [fine]:await json(fine), [coarse]:await json(coarse) };
    return catalog={root,main,base,terrain,indexes,fine,url};
  }
  function intersection(a,b) {
    const box=[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];
    return box[0]<box[2] && box[1]<box[3] ? box : null;
  }
  async function plan(name, bbox, open, relief) {
    const info=await catalogs(relief);
    const source=legacy.selectSource(info.base,bbox);
    if (source.maxzoom<15) throw Error("No detailed street coverage for this whole area. Try a smaller region.");
    const base=source.url, header=await open(base).getHeader();
    if (header.tileType!==1) throw Error("Unsupported street map.");
    const minZoom=Math.max(source.minzoom||0,header.minZoom), maxZoom=Math.min(15,header.maxZoom);
    const items=legacy.plan(bbox,minZoom,maxZoom).map(tile=>({url:base,tile}));
    const headers={[base]:header}, indexes={};
    for (const [url,data] of Object.entries(info.indexes)) {
      const selected=data.shards.filter(shard=>intersection(bounds(shard),bbox));
      indexes[url]={...data,shards:selected};
      for (const shard of selected) {
        const path=info.url(shard.file), area=intersection(bounds(shard),bbox);
        const h=await open(path).getHeader();
        const fine=url===info.fine;
        // The same fine cells used for walking are available in z16 tiles.
        // Pin this level offline instead of storing duplicate z17–19 copies.
        const zoom=Math.max(h.minZoom,Math.min(16,h.maxZoom));
        headers[path]=fine?{...h,minZoom:zoom,maxZoom:zoom}:h;
        const levels=fine?[zoom]:[...new Set(Object.values(shard.transport_zoom_by_bin || data.transport_zoom_by_bin))];
        for (const z of levels) for (const tile of legacy.plan(area,z,z,19))
          items.push({url:path,tile});
      }
    }
    const groups=new Map();
    for (const [z,pad] of [[13,200],[11,1480]]) {
      const dy=pad/111320, dx=dy/Math.cos(Math.max(Math.abs(bbox[1]),Math.abs(bbox[3]))*Math.PI/180);
      const expanded=[bbox[0]-dx,bbox[1]-dy,bbox[2]+dx,bbox[3]+dy];
      for (const tile of legacy.plan(expanded,z,z)) {
        if (!relief.covered(info.terrain.rows,tile.key)) throw Error("Elevation coverage ends here. Try a smaller region.");
        const group=relief.groupAddress(tile.key), url=relief.base+"groups/"+group.path+".bin";
        if (!groups.has(url)) groups.set(url,{url,slots:[]});
        groups.get(url).slots.push(group.slot);
      }
    }
    items.push(...groups.values());
    if (items.length>900) throw Error("Too many tiles. Try a smaller region.");
    return {id:crypto.randomUUID(),name,bbox,items,root:info.root,main:info.main,base,
      headers,indexes,minZoom,maxZoom,ready:false,bytes:0,done:0};
  }
  async function getData(item,open,relief) {
    if (item.tile) {
      const {z,x,y}=item.tile;
      const result=await open(item.url).getZxy(z,x,y);
      return result?.data || {data:null};
    }
    const {data}=await binary(item.url);
    const blob=new Blob([data]);
    for (const slot of item.slots) {
      const part=await relief.groupPart(blob,slot);
      if (!part) throw Error("Incomplete elevation tile.");
      await relief.decodePacked(part);
    }
    return {data};
  }
  async function download({name,box,pack}) {
    if (running) return false;
    const job=running={pack,paused:false};
    message="";
    render();
    try {
      if (!await ready) throw Error("Local map storage is unavailable.");
      check();
      const relief=window.GridWildHereRelief?.offline;
      if (!relief) throw Error("Detailed terrain is unavailable on this device.");
      const open=await reader();
      if (!pack) {
        if (packs.length>=6) throw Error("Remove a region before adding a seventh.");
        if (packs.some(p=>p.name.toLowerCase()===name.toLowerCase()))
          throw Error("Choose a different name for this region.");
        pack=await plan(name,box,open,relief);
        check();
        await write(meta=>meta.put(pack));
        job.pack=pack;
        packs.push(pack);
      }
      if (!pack.ready) await transfer(job,pack,open,relief);
      if (!pack.details?.ready) {
        job.adding=true;
        progress();
        if (!pack.details) {
          const planned=await details.plan(pack,json);
          check();
          await write(meta=>meta.put({...pack,details:planned}));
          pack.details=planned;
        }
        await transfer(job,pack.details,open,relief);
      }
      navigator.storage?.persist?.().catch(()=>{});
      if (byId("gwRegionName")) byId("gwRegionName").value="";
      message=pack.name+" is ready with offline genus details.";
      return true;
    } catch (error) {
      message=(job.adding ? "Map ready. " : "")+(error.message || "Download interrupted. Resume on Wi-Fi.");
      const part=job.adding ? pack?.details : pack;
      if (part && packs.includes(pack) && !part.ready) {
        const sizes=await read(ledgerKey(part)).catch(()=>null);
        if (sizes) {
          part.bytes=sizes.reduce((sum,n)=>sum+(n || 0),0);
          part.done=sizes.filter(Number.isFinite).length;
        }
        await write(meta=>meta.put(pack)).catch(()=>{});
      }
      return false;
    } finally {
      running=null;
      render();
      if (offline() && pack?.ready) refresh();
    }
  }
  // Maps and details commit independently, sharing one region's space limit.
  async function transfer(job,pack,open,relief) {
    const estimate=await navigator.storage?.estimate?.().catch(()=>null);
    const storageLimit=estimate ? estimate.quota-estimate.usage-5*MB+pack.bytes : Infinity;
    const other=savedBytes()-pack.bytes;
    const allowance=limit-(totalBytes(job.pack)-pack.bytes);
    // Write a tiny progress ledger with every tile, even if Android kills
    // the process before pagehide. Recheck the stored hashes on resume.
    const sizes=await read(ledgerKey(pack)) || [];
    let bytes=0, done=0, streets=0, heat=0, next=0;
    async function worker() {
      while (next<pack.items.length) {
        check();
        const i=next++, item=pack.items[i], key=dataKey(pack,i);
        const existing=await read(key);
        const ok=existing && existing.hash===await digest(existing.data);
        const row=ok ? existing : job.adding ? await details.fetchItem(item,{json,binary}) : await getData(item,open,relief);
        const data=row.data;
        check();
        bytes+=data?.byteLength || 0;
        if (bytes>allowance || other+bytes>budget || bytes>storageLimit)
          throw Error("Not enough room. Remove a download or choose a smaller region.");
        if (!ok) {
          row.hash=await digest(data);
          await write((_,items)=>{
            sizes[i]=data?.byteLength || 0;
            items.put(row,key);
            items.put(sizes,ledgerKey(pack));
          });
        }
        if (item.url===pack.base && data) streets++;
        if (item.tile && item.url!==pack.base && data) heat++;
        pack.done=++done;
        pack.bytes=bytes;
        progress();
      }
    }
    const results=await Promise.allSettled([0,1,2].map(()=>worker().catch(error=>{
      job.error ||= error;
      job.paused=true;
      throw error;
    })));
    if (results.some(r=>r.status==="rejected")) throw job.error;
    check();
    if ((!job.adding && !streets) || done!==pack.items.length) throw Error("Incomplete region. Try another area.");
    const complete={...pack,ready:true,savedAt:Date.now(),heat};
    await write(meta=>meta.put(job.adding ? {...job.pack,details:complete} : complete));
    Object.assign(pack,complete);
    rebuild();
  }
  function prepare(kind) {
    try {
      const points=kind==="quest"?legacy.questPoints():[focus()];
      if (!points?.length) throw Error("Start a location quest first.");
      const side=Number(byId("gwRegionSize").value);
      const box=legacy.area(points[0],points,side*500);
      const name=byId("gwRegionName").value.trim() ||
        ((box[1]+box[3])/2).toFixed(3)+", "+((box[0]+box[2])/2).toFixed(3);
      return download({name,box});
    } catch(error){message=error.message;render();return false;}
  }
  async function remove(pack) {
    if (running) return;
    try {
      await write((meta,items)=>{
        meta.delete(pack.id);
        for (const part of [pack,pack.details].filter(Boolean)) {
          items.delete(ledgerKey(part));
          part.items.forEach((_,i)=>items.delete(dataKey(part,i)));
        }
      });
      packs=packs.filter(p=>p!==pack);
      rebuild();
      message="";
      if (offline()) refresh();
    } catch(error) {message=error.message;}
    render();
  }
  function view(pack) {
    if (byId("gwHerePaint") || document.body.classList.contains("gw-selection-active")) {
      message="Finish selecting squares first.";
      render();
      return;
    }
    const b=pack.bbox, map=window.map;
    window.pauseGridWildFollow?.();
    window.GridWildSelectionTool?.clear?.();
    map.stop();
    map.fitBounds([[b[1],b[0]],[b[3],b[2]]],{animate:false,padding:[10,10]});
    window.GridWildOsmBasemap?.selectShard("region-view");
    if (window.GridWildHerePanel?.isImmersed?.()) {
      window.GridWildOverviewMap?.focusDestination?.([(b[1]+b[3])/2,(b[0]+b[2])/2]);
      window.GridWildHerePanel.scheduleRefresh?.();
    }
    byId("gwConnectionClose").click();
  }

  const legacyPanel=document.querySelector(".gw-offline-map-controls");
  const panel=document.createElement("div");
  panel.className="gw-offline-map-controls gw-regions";
  panel.innerHTML=`
    <strong>Offline regions</strong>
    <p>Streets, heat and 3D elevation save first, followed by genus counts and seasonal patterns. Keep GridWild open on Wi-Fi. Photos aren’t included.</p>
    <div class="gw-region-fields">
      <input type="text" maxlength="40" placeholder="Region name" id="gwRegionName" aria-label="Region name" autocomplete="off">
      <select id="gwRegionSize" aria-label="Region width">
        <option value="1">1 × 1 km</option><option value="2" selected>2 × 2 km</option><option value="4">4 × 4 km</option>
      </select>
    </div>
    <div class="gw-offline-map-buttons">
      <button class="gw-mini-btn" type="button" id="gwRegionCenter">Save map center</button>
      <button class="gw-mini-btn" type="button" id="gwRegionQuest">Save quest area</button>
    </div>
    <p id="gwRegionNote" class="gw-muted"></p>
    <p role="status" id="gwRegionStatus"></p>
    <progress id="gwRegionProgress" aria-label="Region download progress" hidden></progress>
    <button type="button" class="gw-mini-btn" id="gwRegionPause" hidden>Pause download</button>
    <div id="gwRegionList"></div>
    <p id="gwRegionUsage" class="gw-muted"></p>`;
  legacyPanel.before(panel);
  legacyPanel.hidden=true;
  const style=document.createElement("style");
  style.textContent=`
    .gw-region-fields{display:flex;gap:6px;margin:8px 0}
    .gw-regions :is(input,select){min-width:0;color:#fff1ce;background:#181510;border:1px solid #94784c;border-radius:9px;padding:8px;font:inherit}
    .gw-regions input{flex:1}
    .gw-regions button,.gw-regions input,.gw-regions select{min-height:42px}
    .gw-regions p{font-size:12px}
    .gw-regions progress{accent-color:#b6d889}
    .gw-regions [hidden]{display:none}
    .gw-regions article{border-top:1px solid #a58b5855;padding:9px 0;overflow-wrap:anywhere}
    .gw-regions article strong{color:#ffe29a}
    .gw-regions article p{margin:4px 0 8px}
    .gw-regions article button+button{margin-left:7px}
    #gwRegionStatus:empty{display:none}
  `;
  document.head.append(style);
  function progress() {
    const pack=running?.adding ? running.pack.details : running?.pack, bar=byId("gwRegionProgress");
    bar.hidden=!pack;
    if (pack) {
      bar.max=pack.items.length;
      bar.value=pack.done;
    }
    byId("gwRegionStatus").textContent=pack ?
      running.pack.name+" · "+(running.adding?"Genus details":"Map")+" · "+pack.done+"/"+pack.items.length+" · "+bytesLabel(totalBytes(running.pack))
      : running?.adding ? "Map ready. Checking genus coverage…" : running ? "Checking Wi-Fi and coverage…" : message;
  }
  function render() {
    legacyPanel.hidden=!legacy.getState().area;
    if (!legacyPanel.hidden) {
      legacyPanel.querySelector("strong").textContent="Previous basemap only";
      for (const id of ["gwOfflineMapCenter","gwOfflineMapQuest"]) byId(id).hidden=true;
      legacyPanel.querySelector(".gw-muted").hidden=true;
    }
    const enabled=!running && navigator.onLine!==false;
    const side=Number(byId("gwRegionSize").value);
    byId("gwRegionNote").textContent="Quest areas include a "+side/2+" km buffer. Up to 64 MB per region."+
      (offline() && readyPacks().length && !readyPacks().some(p=>inside(p.bbox,focus())) ? " Map center outside saved regions." : "");
    byId("gwRegionCenter").disabled=!enabled;
    byId("gwRegionQuest").disabled=!enabled || !legacy.questPoints()?.length;
    byId("gwRegionName").disabled=byId("gwRegionSize").disabled=!!running;
    byId("gwRegionPause").hidden=!running;
    byId("gwRegionUsage").textContent=packs.length+" of 6 regions · "+bytesLabel(savedBytes())+" of 192 MB";
    progress();
    const list=byId("gwRegionList");
    list.replaceChildren();
    for (const p of packs) {
      const row=document.createElement("article");
      const title=document.createElement("strong"), description=document.createElement("p");
      title.textContent=p.name;
      description.textContent=(p.broken ? "Outdated · download again" :
        p.ready ? (inside(p.bbox,focus())?"Here · ":"")+"Ready · "+new Date(p.savedAt).toLocaleDateString()+
          (p.heat?"":" · No heat records here")+
          (p.details?.ready ? " · Genus details saved" : p.details ? " · Details paused" : " · Map only") :
        (running?.pack===p?"Downloading":"Paused")+" · "+p.done+"/"+p.items.length)+" · "+bytesLabel(totalBytes(p));
      row.append(title,description);
      function button(label,handler,disabled) {
        const el=document.createElement("button");
        el.type="button";
        el.className="gw-mini-btn";
        el.textContent=label;
        el.onclick=handler;
        el.disabled=disabled;
        row.append(el);
      }
      if (!p.broken) button(p.ready?"View":"Resume",()=>p.ready?view(p):download({pack:p}),!p.ready && !enabled);
      if (!p.broken && p.ready && !p.details?.ready)
        button(p.details?"Resume details":"Add details",()=>download({pack:p}),!enabled);
      button(selectedName===p.id?"Confirm removal":"Remove",()=>{
        if (selectedName===p.id) {selectedName=null;remove(p);}
        else {selectedName=p.id;render();}
      },!!running);
      list.append(row);
    }
  }
  byId("gwRegionCenter").onclick=()=>prepare("center");
  byId("gwRegionQuest").onclick=()=>prepare("quest");
  byId("gwRegionSize").onchange=render;
  const pause=()=>{if(running) running.paused=true;};
  byId("gwRegionPause").onclick=pause;
  byId("gwConnectionButton").addEventListener("click",()=>{selectedName=null;render();});
  window.addEventListener("pagehide",pause);
  document.addEventListener("visibilitychange",()=>{if (document.hidden) pause();});
  window.addEventListener("offline",pause);
  for (const event of ["offline","online","gwConnectionChanged"]) window.addEventListener(event,checkMode);
  for (const event of ["gwOfflineMapChanged","gwQuestEmbarked","gwQuestContinuityChanged"]) window.addEventListener(event,render);
  window.GridWildRegions={index,archive,metadata,coverage,available:()=>readyPacks().length>0,
    terrain:async url=>(await lookup(url))?.data};
  previousMode=offline();
  Promise.all([legacy.ready(),ready]).then(()=>{render();if (offline() && packs.length) refresh();});
})();
