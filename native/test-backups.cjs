const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {webcrypto} = require("node:crypto");

function fixture() {
  const listeners = {}, calls = [], jobs = new Map();
  const local = {id:"test", updatedAt:"2026-08-01T00:00:00.000Z", editorSavedAt:null,
    photos:[{id:"leaf",dataUrl:"data:image/jpeg;base64,"+Buffer.alloc(260000,1).toString("base64")}]};
  const bridge = {
    addListener(){},
    async command(value) {
      const {action,id,draft,owner} = value;
      calls.push(value);
      if(action==="list") return {rows:structuredClone([...jobs.values()])};
      if(action==="account" && !owner) jobs.clear();
      if(action==="begin") jobs.set(id,{draftId:draft.id, id, version:draft.updatedAt, status:"preparing",base:""});
      if(action==="commit") {
        for(const prior of jobs.keys()) if(prior!==id) jobs.delete(prior);
        jobs.get(id).status="queued";
      }
      if(action==="forget") jobs.delete(id);
      if(action==="delete") jobs.clear();
      return {};
    }
  };
  const window = {
    crypto:webcrypto, navigator:{onLine:false}, addEventListener(type,fn){(listeners[type]??=[]).push(fn);},
    dispatchEvent(){},clearTimeout(){},setTimeout(){},
    Capacitor:{isNativePlatform:()=>true,Plugins:{GridWildBackups:bridge}},
    GridWildAccount:{isSignedIn:()=>true},
    GridWildAPI:{getPlayerId:()=>"me",getSessionToken:()=>"token",draftPhotoBackup:()=>assert.fail("foreground upload")},
    GridWildDraftStorage:{owner:()=>"player:me",ready:async()=>{},stableJson:JSON.stringify,
      photoBlob:url=>new Blob([Buffer.from(url.split(",")[1],"base64")],{type:"image/jpeg"})},
    GridWildDraftObservations:{loadDrafts:()=>[structuredClone(local)],getDraft:()=>structuredClone(local),
      upsertDraft:async next=>Object.assign(local,next),
      draftToMirrorPayload:async d=>({...d,photos:d.photos.map(p=>({id:p.id}))})}
  };
  const context = vm.createContext({window,CustomEvent:class{}, document:{hidden:false}});
  for (const name of ["backups.js","../js/gw-draft-backup.js"])
    vm.runInContext(fs.readFileSync(path.join(__dirname,name),"utf8"),context);
  return {window,local,jobs,calls,backup:window.GridWildDraftBackup,logout(){
    window.GridWildAccount.isSignedIn=()=>false;
    listeners.gwAccountChanged.forEach(fn=>fn());
  }};
}
test("offline save queues automatically, even with mobile submissions allowed, never stages unsaved photos",async()=>{
  const {local,backup,calls,jobs,logout}=fixture();
  await backup.native.queue(local.id);
  assert.equal(jobs.size,0);
  local.editorSavedAt=local.updatedAt;
  await backup.native.queue(local.id);
  await backup.sync({automatic:true});
  assert.equal(calls.filter(c=>c.action==="commit").length,1);
  assert.deepEqual(calls.filter(c=>c.action==="chunk").map(c=>c.offset),[0,196608]);
  assert.ok(calls.every(c=>c.action==="commit" || !c.session));
  assert.match(backup.status(local).label,/Wi-Fi/);
  local.updatedAt="2026-08-01T00:01:00.000Z";
  await backup.native.queue(local.id);
  assert.equal([...jobs.values()][0].version,local.updatedAt);
  await backup.native.remove(local.id);
  assert.equal(jobs.size,0);
  await backup.native.queue(local.id);
  logout();
  await backup.native.queue(local.id);
  assert.equal(jobs.size,0);
});
test("a background receipt preserves the original photo and suppresses duplicate work",async()=>{
  const {local,backup,calls,jobs}=fixture();
  local.editorSavedAt=local.updatedAt;
  await backup.native.queue(local.id);
  const original=local.photos[0].dataUrl;
  const job=[...jobs.values()][0], hash=calls.find(c=>c.action==="begin").photos[0].sha256;
  job.status="completed";
  job.receipt={id:local.id,updatedAt:local.updatedAt,photos:[{id:"leaf",contentSha256:hash,backup:{sha256:hash}}],
    serverMirror:{clientUpdatedAt:local.updatedAt,remoteUpdatedAt:"revision"}};
  await backup.sync({automatic:true});
  assert.equal(local.photos[0].dataUrl,original);
  assert.equal(backup.status(local).complete,true);
  assert.equal(jobs.size,0);
});
test("a conflict pauses automatic backup and a manual retry cannot overwrite the other device",async()=>{
  const {local,backup,jobs}=fixture();
  local.editorSavedAt=local.updatedAt;
  await backup.native.queue(local.id);
  [...jobs.values()][0].status="conflict";
  await backup.sync({automatic:true});
  await backup.sync();
  assert.equal(backup.status(local).conflict,true);
  assert.equal(jobs.size,0);
});
test("only explicit retry or a new save restarts a failed private backup",async()=>{
  const {local,backup,calls,jobs}=fixture();
  local.editorSavedAt=local.updatedAt;
  await backup.native.queue(local.id);
  [...jobs.values()][0].status="needs_attention";
  await backup.sync({automatic:true});
  assert.match(backup.status(local).label,/attention/);
  await backup.sync();
  assert.equal(calls.filter(c=>c.action==="commit").length,2);
});
