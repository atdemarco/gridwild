// Native 4. One uploader per installation. IndexedDB owns reviewed drafts and
// consent, Android owns delivery until the HUD has committed its receipts.
window.GridWildNativeUploads = function ({load,change,getJob,signature,drafts,signedIn,actor,notify,schedule}) {
  const bridge=window.Capacitor?.Plugins?.GridWildUploads;
  if(!bridge || !window.Capacitor.isNativePlatform?.()) return null;
  const owner=()=>signedIn()?String(window.GridWildAPI.getPlayerId()):"";
  const session=()=>window.GridWildAPI.getSessionToken();
  const toast=text=>window.showGridWildToast?.(text);
  let wifi=false, tail=Promise.resolve(), account=null;
  function serialize(fn) {
    const result=tail.then(fn,fn);
    tail=result.catch(()=>{});
    return result;
  }
  function paint() {
    const input=document.getElementById("gwWiFiUploads");
    if(input) input.checked=wifi;
  }
  async function select(disconnect=false) {
    const who=owner();
    const state=await bridge.command({action:"account",owner:who,disconnect});
    if(who!==owner()) return;
    account=who;
    wifi=state.wifi;
    paint();
  }
  window.addEventListener("gwAccountChanged",()=>select().catch(()=>{}));
  window.addEventListener("gwINatDisconnected",()=>select(true).then(()=>schedule(0)).catch(()=>{}));
  bridge.addListener("changed",()=>{ if(!document.hidden) schedule(100); });
  document.addEventListener("change",async e=>{
    if(e.target.id!=="gwWiFiUploads") return;
    const input=e.target;
    input.disabled=true;
    try {
      wifi=(await bridge.command({action:"wifi",wifi:input.checked})).wifi;
      notify();
    } catch {toast("Couldn’t save the upload network preference.");}
    finally{ input.disabled=false;paint(); }
  });
  const controls=()=>`<div class="gw-layer-option"><label style="display:flex;align-items:center;gap:8px;min-height:42px">
    <input type="checkbox" id="gwWiFiUploads" ${wifi?"checked":""}>Wi-Fi only for iNaturalist uploads
    </label></div>`;
  window.GridWildUploadOptions={controls,description:()=>
    "Android can upload in the background "+(wifi?"on Wi-Fi only.":"using Wi-Fi or mobile data.")};
  const label=job=>!job.nativeReady?"Preparing for Android":wifi?"Queued • Wi-Fi only":"Queued • Background upload";
  function verify(job) {
    if(!owner() || job.playerId!==owner() || job.id!==getJob(job.draftId)?.id)
      throw Error("Account or outbox changed. Reopen My observations.");
    const draft=drafts().getDraft(job.draftId);
    if(!draft || signature(draft)!==job.fingerprint ||
       draft.handoff?.gridwildPlayerId!==job.playerId || draft.handoff?.inatUserId!==job.inatUserId)
      throw Error("This draft changed. Check your iNaturalist observations before resubmitting.");
    return draft;
  }
  const send=(job,action,params={})=>bridge.command({owner:job.playerId,id:job.id,action,...params});
  async function update(job,changes) {
    if(job.playerId!==owner()) return;
    await change(value=>{
      if(job.playerId!==owner()) throw Error("Account changed.");
      const current=value.jobs.find(item=>item.id===job.id);
      if(current) Object.assign(current,changes);
      return value;
    });
  }
  async function stage(job) {
    let draft=verify(job);
    if(draft.photos.some(p=>p.serverPreview)) {
      await window.GridWildDraftBackup?.restore(job.draftId);
      draft=verify(job);
    }
    const hand=draft.handoff;
    const photos=draft.photos.map(p=>{
      const complete=hand.uploadedPhotoIds?.[p.id];
      const match=/^data:(image\/(?:jpeg|jpg|png|webp));base64,/i.exec(p.dataUrl||"");
      if(!complete && (p.serverPreview || !match)) throw Error("Restore the original photos before submitting.");
      const n=complete?0:p.dataUrl.length-match[0].length;
      const padding=!n?0:p.dataUrl.endsWith("==")?2:p.dataUrl.endsWith("=")?1:0;
      const mime=(match?.[1]||"image/jpeg").toLowerCase().replace("image/jpg","image/jpeg");
      return {id:p.id,uuid:hand.photoUUIDs[p.id],size:n*3/4-padding,mime};
    });
    const row=await send(job,"begin",{job:{draftId:job.draftId,inatUserId:job.inatUserId,photos,
      uploaded:hand.uploadedPhotoIds||{},observationId:hand.inatObservationId||0,
      payload:hand.inatObservationId?null:drafts().submissionPayload(draft)}});
    if(row.status!=="preparing") return row;
    const chunk=256*1024;
    for(const [index,p] of draft.photos.entries()){
      if(hand.uploadedPhotoIds?.[p.id]) continue;
      const raw=p.dataUrl.slice(p.dataUrl.indexOf(",")+1);
      for(let at=0;at<raw.length;at+=chunk){
        if(job.playerId!==owner()) throw Error("Account changed.");
        await send(job,"chunk",{index,offset:at*3/4,bytes:raw.slice(at,at+chunk)});
      }
    }
    verify(job);
    return send(job,"commit",{session:session()});
  }
  async function merge(job,row) {
    if(job.id!==row.id || job.draftId!==row.draftId || job.inatUserId!==row.inatUserId)
      throw Error("Android returned a receipt for another submission.");
    const complete=row.status==="completed";
    let announce=false;
    if(row.observationId){
      for(let attempt=0;attempt<3;attempt++){
        const draft=verify(job), hand=draft.handoff;
        if(hand.inatObservationId && String(hand.inatObservationId)!==String(row.observationId))
          throw Error("Observation receipts disagree. Check iNaturalist before resubmitting.");
        const ids={...hand.uploadedPhotoIds,...row.uploaded};
        if(complete && draft.photos.some(p=>!ids[p.id])) throw Error("A photo receipt is missing.");
        announce=complete && draft.status!=="uploaded";
        if(!announce && hand.inatObservationId && Object.keys(ids).length===Object.keys(hand.uploadedPhotoIds).length) break;
        hand.inatObservationId=row.observationId;
        hand.uploadedPhotoIds=ids;
        hand.status=complete?"uploaded":"incomplete";
        if(complete){
          draft.status="uploaded";
          hand.uploadedAt=new Date(row.completedAt).toISOString();
          hand.lastError=null;
        }
        try { await drafts().upsertDraft(draft); break; }
        catch(error){if(!error.draftStorageConflict || attempt===2) throw error;}
      }
    }
    const changes={native:true,nativeReady:true,nativeBusy:!!row.busy,status:row.status,
      error:row.error||"",uncertain:!!row.uncertain,observationId:row.observationId||null};
    if(complete) changes.completedAt=new Date(row.completedAt).toISOString();
    if(complete) changes.nativeBusy=true; // Keep the job until Android releases its staged photos.
    if(Object.keys(changes).some(k=>job[k]!==changes[k])) await update(job,changes);
    if(complete && owner()===job.playerId) {
      if(announce) window.dispatchEvent(new CustomEvent("gwINatObservationUploaded",{detail:{
        draftId:job.draftId,observationId:String(row.observationId),inatUserId:job.inatUserId,playerId:job.playerId
      }}));
      if(!row.busy) {
        await send(job,"forget");
        await update(job,{nativeBusy:false});
      }
    }
  }
  async function run(focus,action) {
    const who=actor();
    const cache=await load();
    if(who!==actor()) throw Error("Account changed.");
    if(account!==owner()) await select();
    if(!owner()) {
      if(focus) throw Error("Sign back in to submit.");
      return;
    }
    const list=await bridge.command({action:"list",owner:owner()});
    wifi=list.wifi;
    paint();
    for(const job of cache.jobs){
      if(who!==actor()) return;
      if(focus && job.draftId!==focus) continue;
      if(job.playerId!==owner()) continue;
      let row=list.rows.find(r=>r.id===job.id);
      if(job.status==="completed") {
        if(row?.status==="completed" && !row.busy) await send(job,"forget");
        if(job.nativeBusy && !row?.busy) await update(job,{nativeBusy:false});
        continue;
      }
      const op=focus? action:null;
      if(op==="pause" || op==="remove"){
        if(row && ["queued","uploading"].includes(row.status)) row=await send(job,"pause");
        if(row && row.status!=="preparing") await merge(job,row);
        else await update(job,{status:"paused",nativeBusy:false,error:"Paused by you."});
        if(op==="remove" && row?.status!=="completed"){
          if(row?.busy) throw Error("Waiting for the current request to finish. Try removing it again shortly.");
          if(row) await send(job,"forget");
          await change(value=>{
            if(who!==actor()) throw Error("Account changed.");
            value.jobs=value.jobs.filter(r=>r.id!==job.id);
            return value;
          });
        }
        continue;
      }
      if(op==="retry" && row && ["needs_attention","paused"].includes(row.status)){
        verify(job);
        if(row.busy) throw Error("Wait until the current request finishes.");
        if(row.uncertain){
          const confirm=window.GridWildQuests?.openQuestConfirmDialog;
          if(!confirm || !await confirm({title:"Have you checked iNaturalist?",
            message:"An upload may already exist. GridWild will check again. If no receipt is found, retrying could create a duplicate.",
            confirmLabel:"I checked · Retry",cancelLabel:"Keep paused"})) return;
        }
        verify(job);
        row=await send(job,"retry",{session:session(),approved:!!row.uncertain});
      }
      if(!row || row.status==="preparing"){
        if(job.nativeReady) {
          const error="Missing Android receipt. Check iNaturalist before removing this job.";
          if(job.error!==error) await update(job,{status:"needs_attention",error,nativeBusy:false});
          if(focus) throw Error(error);
          continue;
        }
        if(op!=="retry" && (job.status==="paused" || job.status==="needs_attention")) continue;
        if(!job.native && op!=="retry"){
          await update(job,{status:"paused",error:"Review your previous outbox and retry to enable background delivery."});
          continue;
        }
        try { row=await stage(job); }
        catch(error){
          await update(job,{status:"needs_attention",error:error.message,nativeBusy:false});
          if(focus) throw error;
          continue;
        }
      }
      try { await merge(job,row); }
      catch(error) {
        if(who!==actor()) return;
        if(["queued","uploading"].includes(row.status)) await send(job,"pause");
        await update(job,{status:"needs_attention",error:error.message,nativeBusy:false});
        if(focus) throw error;
      }
    }
  }
  return {label,process:()=>serialize(()=>run()), submit:id=>serialize(()=>run(id,"submit")),
    action:(id,action)=>serialize(()=>run(id,action))};
};
