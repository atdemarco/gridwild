// Native 3B. Only signed-in players who opt in register this installation.
window.GridWildPush = function (bridge, player, toast) {
  const url = "https://kobwzvhhiiffatdzzpyk.supabase.co/functions/v1/field-push";
  const key = "gwSocialPush1";
  const session = () => window.GridWildAPI?.getSessionToken?.();
  let saved = null, permission = false, busy = false, retry = false, registered = "";
  try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
  const active = () => saved && saved.owner === player();
  function label() {
    if (busy) return "Connecting…";
    if (!active()) return "Enable social alerts";
    return registered ? "Social alerts • On" : "Social alerts • Waiting";
  }
  function draw() {
    const button = document.getElementById("gwSocialPush");
    if (button) {
      button.textContent = label();
      button.disabled = busy;
      button.setAttribute("aria-pressed",String(!!active()));
    }
    const test = document.getElementById("gwPushTest");
    if (test) test.hidden = !registered || !active() || busy;
  }
  async function post(data) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),15000);
    try {
      const response = await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(data),credentials:"omit",redirect:"error",signal:controller.signal});
      if (!response.ok) throw Error("Social alerts unavailable");
    } finally { clearTimeout(timer); }
  }
  async function disable() {
    const old = saved;
    registered = "";
    saved = null;
    localStorage.removeItem(key);
    draw();
    if (!old) return;
    if (old.owner === player()) await bridge.social({owner:old.owner,binding:""});
    // Revocation also works after logout. The random binding only permits removal.
    post({action:"remove",binding:old.binding}).catch(()=>{});
  }
  async function sync(enabled = permission,explicit = false) {
    permission = enabled;
    if (saved && (!active() || !session() || !enabled)) await disable();
    if (!active() || !enabled || registered === saved.binding) return draw();
    if (busy) { retry = true; return; }
    busy = true;
    const sub = saved, auth = session();
    draw();
    try {
      const {token} = await bridge.social(sub);
      if (saved !== sub || !active() || auth !== session()) return;
      await post({...sub,action:"register",session:auth,token});
      if (saved !== sub || !active() || auth !== session()) {
        post({action:"remove",binding:sub.binding}).catch(()=>{});
        return;
      }
      await bridge.bindSocial(sub);
      if (saved === sub && active()) {
        registered = sub.binding;
        if (explicit) toast("Social alerts enabled. Tap Test to check delivery.");
      }
    } catch {
      if (explicit) toast("Couldn’t connect. Check your login, Google Play services and connection.");
    } finally {
      busy = false;
      draw();
      if (retry) { retry = false; sync(); }
    }
  }
  document.addEventListener("click",async e => {
    if (busy) return;
    if (e.target.closest("#gwPushTest") && active() && registered) {
      try {
        await post({...saved,action:"test",session:session()});
        toast("Test sent. Check Android notifications.");
      } catch { toast("Test unavailable. Wait a minute before trying again."); }
    } else if (e.target.closest("#gwSocialPush")) {
      if (active()) { await disable(); return; }
      if (!session() || !player()) return toast("Log in to GridWild to enable social alerts.");
      if (!permission) {
        await window.GridWildAlerts.request(true);
        if (!permission) return;
      }
      saved = {owner:player(),binding:crypto.randomUUID()};
      localStorage.setItem(key,JSON.stringify(saved));
      await sync(true,true);
    }
  });
  bridge.addListener("tokenChanged",() => { registered = ""; sync(); });
  window.addEventListener("online",()=>sync());
  return {sync,controls:() => `<div class="gw-layer-option">
    <button id="gwSocialPush" type="button" class="gw-mini-btn" style="flex:1;min-height:40px" aria-pressed="${!!active()}">${label()}</button>
    <button id="gwPushTest" type="button" class="gw-mini-btn" ${registered && active() ? "" : "hidden"}>Test</button>
  </div><div class="gw-muted" style="font-size:12px">Invitations, chat, shared Vistas and joined survey updates via Google. Message text stays private.</div>`};
};
