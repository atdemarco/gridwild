// Android owns the saved values. This editor only holds a temporary copy.
window.GridWildNotificationSettings = function (bridge, player, toast) {
  const groups = [
    ["Field alerts", [
      ["quest","Quest arrival"], ["soon","Party ending soon"], ["ended","Party ended"],
      ["gps","GPS interrupted"], ["upload","Upload needs attention"]
    ]],
    ["Social alerts", [
      ["party_invite","Party invitations"], ["party_join_request","Party join requests"],
      ["party_chat","Party chat"], ["friend_request","Friend requests"],
      ["chat_request","Chat requests"], ["direct","Direct messages"],
      ["vista_share","Shared Vistas"], ["survey","Survey updates"]
    ]]
  ];
  const clock = n => [Math.floor(n/60),n%60].map(v=>String(v).padStart(2,"0")).join(":");
  const minute = str => {
    const [h,m] = str.split(":").map(Number);
    return h*60+m;
  };
  const rows = groups.map(([name,items]) => `
    <h3>${name}</h3>
    ${items.map(([key,label]) => `<label class="np-line">${label}
      <select name="${key}" aria-label="${label}">
        <option value="alert">Alert</option><option value="silent">Silent</option><option value="off">Off</option>
      </select></label>`).join("")}`).join("");
  const html = `<style>
    #gwAlertPreferences { width:min(440px,94vw); max-width:none; padding:0; margin:auto; color:#fff3d7;
      background:linear-gradient(150deg,#372c20,#1e1915 74%); border:1px solid #a58a52;
      border-radius:20px; box-shadow:0 18px 50px #0009; font:500 15px/1.35 system-ui;
      overflow:hidden; color-scheme:dark; text-align:left; }
    #gwAlertPreferences::backdrop {background:rgba(12,10,8,.66)}
    #gwAlertPreferences form {display:flex; flex-direction:column; max-height:86vh;max-height:86dvh;margin:0}
    #gwAlertPreferences header,#gwAlertPreferences footer {padding:13px 16px;background:#251e18;flex:none}
    #gwAlertPreferences header {border-bottom:1px solid #ad915b66}
    #gwAlertPreferences h2 {font-size:19px;line-height:1.3;color:#f6dc98;margin:0}
    #gwAlertPreferences h3 {color:#f6dc98;font-size:16px;margin:20px 0 3px}
    #gwAlertPreferences section {overflow-y:auto; overscroll-behavior:contain; padding:7px 16px 16px;touch-action:pan-y}
    #gwAlertPreferences p {font-size:13px;line-height:1.45;color:#deceb6;margin:6px 0}
    #gwAlertPreferences .np-line,#gwAlertPreferences .np-times {display:flex;gap:10px;align-items:center;justify-content:space-between}
    #gwAlertPreferences .np-line {min-height:49px; border-bottom:1px solid #deceb621}
    #gwAlertPreferences .np-times[hidden]{display:none}
    #gwAlertPreferences .np-times label {display:grid;flex:1;min-width:0;gap:4px;font-size:13px}
    #gwAlertPreferences input,#gwAlertPreferences select {min-height:40px; padding:6px 8px; background:#1d1713;
      color:inherit; border:1px solid #897348; border-radius:11px;font:inherit; box-sizing:border-box;max-width:100%}
    #gwAlertPreferences input[type=checkbox] {width:22px;height:22px;accent-color:#f2cb70}
    #gwAlertPreferences select {width:99px;flex:none}
    #gwAlertPreferences select[data-mode="off"] {color:#c3b5a4;border-color:#695a49}
    #gwAlertPreferences select[data-mode="silent"] {color:#94ddc3}
    #gwAlertPreferences select[name=privacy] {display:block;width:100%;margin-top:6px}
    #gwAlertPreferences button {min-height:43px}
    #gwAlertPreferences footer {border-top:1px solid #ad915b66}
    #gwAlertPreferences footer div {display:flex; gap:10px}
    #gwAlertPreferences footer button {flex:1}
    #gwAlertPreferences output {display:block;color:#ffc69e;font-size:14px}
    #gwAlertPreferences output:not(:empty) {margin-bottom:8px}
    #gwAlertPreferences button[type=submit] {background:#f5d682; color:#2d2113}
  </style>
  <form>
    <header><h2 id="npTitle">Notification preferences</h2></header>
    <section>
      <label class="np-line"><strong>Quiet hours</strong><input name="quiet" type="checkbox"></label>
      <div class="np-times" hidden>
        <label>From<input name="start" type="time" required></label>
        <label>Until<input name="end" type="time" required></label>
      </div>
      <p>All alerts arrive silently during quiet hours. Times follow this phone’s local clock.</p>
      <label class="np-privacy">Lock screen
        <select name="privacy">
          <option value="type">Show alert type</option>
          <option value="generic">Generic notice only</option>
          <option value="hidden">Hide from lock screen</option>
        </select>
      </label>
      <p id="npPrivacyNote"></p>
      <button class="gw-mini-btn" type="button" data-sounds style="width:100%;margin-top:6px">Sound &amp; vibration in Android ↗</button>
      <p>Alert follows Android settings. Silent goes to the tray without sound or vibration. Off hides that category on this phone.</p>
      ${rows}
      <p>Social alerts require sign-in and opt-in under Layer Controls. These settings leave your inbox, chats and shared links unchanged.</p>
      <p>Saved for this player on this phone.</p>
    </section>
    <footer><output role="status"></output><div>
      <button class="gw-mini-btn" type="button" data-close>Cancel</button>
      <button class="gw-mini-btn" type="submit">Save</button>
    </div></footer>
  </form>`;
  let pending = false;
  async function open() {
    const owner = player();
    if (!owner) return toast("Wait for your explorer to load.");
    if (pending || document.getElementById("gwAlertPreferences")) return;
    pending = true;
    let data;
    try { data = await bridge.preferences({owner}); }
    catch { return toast("Couldn’t load notification preferences."); }
    finally { pending = false; }
    if (player() !== owner) return;
    const panel=document.createElement("dialog");
    panel.id="gwAlertPreferences";
    panel.setAttribute("aria-labelledby","npTitle");
    panel.innerHTML=html;
    const form=panel.querySelector("form"), fields=form.elements, error=form.querySelector("output");
    for(const [key,value] of Object.entries(data)) {
      const input=fields.namedItem(key);
      if (!input) continue;
      if (key==="quiet") input.checked=value;
      else input.value=input.type==="time" ? clock(value) : value;
    }
    function refresh() {
      const quiet=fields.quiet.checked;
      form.querySelector(".np-times").hidden=!quiet;
      fields.start.disabled=fields.end.disabled=!quiet;
      for(const select of form.querySelectorAll("select")) select.dataset.mode=select.value;
      form.querySelector("#npPrivacyNote").textContent=fields.privacy.value==="generic" ?
        "The tray will also show generic notices." : "No sender names, message text or coordinates. Android may hide more.";
      error.textContent="";
    }
    refresh();
    form.onchange=refresh;
    form.querySelector("[data-close]").onclick=()=>panel.close();
    form.querySelector("[data-sounds]").onclick=()=>bridge.settings().catch(()=>{
      error.textContent="Open Android Settings → Apps → GridWild → Notifications.";
    });
    form.onsubmit=async event=>{
      event.preventDefault();
      if (player()!==owner) return panel.close();
      const values={quiet:fields.quiet.checked, privacy:fields.privacy.value,
        start:minute(fields.start.value), end:minute(fields.end.value)};
      if (!values.quiet) { values.start=data.start; values.end=data.end; }
      if (values.start===values.end) {
        error.textContent="Choose different start and end times.";
        fields.start.focus();
        return;
      }
      for (const [,items] of groups) for (const [key] of items) values[key]=fields.namedItem(key).value;
      const save=form.querySelector("button[type=submit]");
      if(save.disabled) return;
      save.disabled=true;
      try {
        await bridge.preferences({owner,values});
        panel.close();
        if (player()===owner) toast("Notification preferences saved.");
      } catch { error.textContent="Couldn’t save your changes. Try again."; }
      finally { save.disabled=false; }
    };
    const close=()=>panel.close();
    panel.onclose=()=>{
      window.removeEventListener("gwAccountChanged",close);
      panel.remove();
    };
    window.addEventListener("gwAccountChanged",close);
    document.body.append(panel);
    panel.showModal();
  }
  return {open};
};
