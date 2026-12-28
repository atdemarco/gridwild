// Native 3B. No Supabase JWT in the APK. Authenticate GridWild sessions in
// the RPC and only deliver to the audience selected by committed SQL triggers.
import { importPKCS8, SignJWT } from "npm:jose@6.1.3";
const endpoint = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = {"Access-Control-Allow-Origin":"https://www.gridwild.com",
  "Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply = (status=204) => new Response(null,{status,headers:cors});
const uuid = (v: unknown) => typeof v==="string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
async function rpc(name:string, body:Record<string,unknown>) {
  const result = await fetch(endpoint+"/rest/v1/rpc/gw_push_"+name,{
    method:"POST", headers:{apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"},
    body:JSON.stringify(body),signal:AbortSignal.timeout(7500)
  });
  if (!result.ok) throw Error("Push RPC failed");
  return result.status===204 ? null : result.json();
}
let auth: {access:string,until:number,project:string}|undefined;
async function sender(){
  if (auth && auth.until>Date.now()) return auth;
  const creds=JSON.parse(atob(Deno.env.get("GW_PUSH_SENDER")!));
  const key=await importPKCS8(creds.private_key,"RS256");
  const audience="https://oauth2.googleapis.com/token";
  const assertion=await new SignJWT({scope:"https://www.googleapis.com/auth/firebase.messaging"})
    .setProtectedHeader({alg:"RS256",kid:creds.private_key_id}).setIssuer(creds.client_email)
    .setAudience(audience).setIssuedAt().setExpirationTime("5m").sign(key);
  const res=await fetch(audience,{method:"POST",body:new URLSearchParams({
    grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion}),signal:AbortSignal.timeout(7000)});
  if (!res.ok) throw Error("Messaging sign-in failed");
  const {access_token}=await res.json();
  return auth={access:access_token,until:Date.now()+3000000,project:creds.project_id};
}
type Target={binding:string,token:string,kind:string,destination:string};
async function send(rows: Target[],event:string){
  if (!rows.length) return false;
  const {project,access}=await sender();
  let ok=true;
  for (let start=0;start<rows.length;start+=6){
    const batch=await Promise.allSettled(rows.slice(start,start+6).map(async row=>{
      // Only an administrator-created diagnostic ticket uses Firebase's dry run.
      // Event triggers and client tests can never specify a destination or kind.
      const validate_only=row.kind==="validate";
      const target=validate_only?{topic:"gridwild-diagnostics"}:{token:row.token};
      const message={...target, data:{binding:row.binding,event,kind:row.kind,id:row.destination},
        android:{priority:"high",ttl:row.kind==="party_chat"?"300s":"3600s"}};
      const res=await fetch("https://fcm.googleapis.com/v1/projects/"+project+"/messages:send",{
        method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},
        body:JSON.stringify({message,validate_only}),signal:AbortSignal.timeout(8000)});
      if(res.ok){ await res.body?.cancel(); return; }
      const error=(await res.json()).error;
      if (error?.details?.some((d:{errorCode:string})=>d.errorCode==="UNREGISTERED"))
        await rpc("remove",{p_binding:row.binding});
      console.warn("Messaging send failed",res.status);
      throw Error("Delivery failed");
    }));
    if(batch.some(r=>r.status==="rejected")) ok=false;
  }
  return ok;
}

Deno.serve(async req=>{
  if(req.method==="OPTIONS") return reply();
  if(req.method!=="POST") return reply(405);
  if(!req.headers.get("content-type")?.startsWith("application/json") || Number(req.headers.get("content-length"))>5000)
    return reply(400);
  try {
    const b=await req.json().catch(()=>null);
    if (!b || typeof b!=="object") return reply(400);
    if (b.action==="deliver" && uuid(b.ticket)) {
      const rows=await rpc("claim",{p_ticket:b.ticket});
      if(!rows.length) return reply(404);
      return reply(await send(rows,crypto.randomUUID())?204:502);
    }
    if(!uuid(b.binding)) return reply(400);
    if(b.action==="remove"){
      await rpc("remove",{p_binding:b.binding});
      return reply();
    }
    if(!uuid(b.owner) || typeof b.session!=="string" || !b.session || b.session.length>512) return reply(401);
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(b.session));
    const params={p_binding:b.binding,p_player:b.owner,
      p_digest:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")};
    if(b.action==="register" && typeof b.token==="string" && /^[\w.:-]{40,1024}$/.test(b.token))
      return reply(await rpc("register",{...params,p_token:b.token})?204:403);
    if(b.action==="test"){
      const token=await rpc("test",params);
      if(!token) return reply(429);
      return reply(await send([{binding:b.binding,kind:"test",destination:"inbox",token}],crypto.randomUUID())?204:502);
    }
    return reply(400);
  } catch { console.warn("Field push unavailable"); return reply(503); }
});
