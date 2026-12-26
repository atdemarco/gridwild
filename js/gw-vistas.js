// The sheet owns one composition. Changing tabs, editing text and browsing do
// not move the map or take another picture.
(function () {
  const sheet = document.getElementById("sheetVistas"),
    wheel = document.querySelector(".gw-hud-toolband");
  if (!sheet || !wheel || new URLSearchParams(location.search).get("vistas") === "off") return;
  const body = sheet.querySelector(".gw-sheet-body"),
    hud = window.GridWildVistaMap;
  const tool = document.createElement("button");
  tool.className = "gw-pill gw-hud-round-btn";
  tool.id = "gwVistas";
  tool.type = "button";
  tool.title = "Vistas";
  tool.setAttribute("aria-label", "Vistas");
  tool.setAttribute("aria-controls", sheet.id);
  tool.setAttribute("aria-expanded", "false");
  tool.setAttribute("data-wheel-hold", "");
  tool.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="m3 17 6-7 5 6 3-4 5 6"/><circle cx="16" cy="8.6" r="1.4"/></svg>';
  wheel.appendChild(tool);
  const esc = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const btn = (action, label, cls = "") =>
    '<button type="button" class="' + cls + '" data-v="' + action + '">' + esc(label) + "</button>";
  const logged = () => window.GridWildAccount?.isSignedIn();
  const player = () => window.GridWildAPI.getPlayerId();
  const owned = (row) => logged() && row.player_id === player();
  let accountEpoch = 0;
  const api = async (action, data) => {
    const epoch = accountEpoch;
    const result = await window.GridWildAPI.vistas(action, data);
    if (accountEpoch !== epoch) throw new Error("Your account changed. Reopen Vistas.");
    return result;
  };
  const shown = () => sheet.classList.contains("is-open");
  const close = () => window.GridWildSheets.close("vistas");
  const choose = (key, label, selected) =>
    '<option value="' +
    key +
    '" ' +
    (key === selected ? "selected" : "") +
    ">" +
    label +
    "</option>";
  const photo = (mode) => '<span class="vs-photo"><span>' + mode.toUpperCase() + "</span></span>";
  const credit =
    '<small class="vs-credit">© OpenStreetMap contributors · Protomaps · Copernicus DEM · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Mapzen terrain sources</a></small>';
  const locationFix = () => {
    const pt = window.__gwLastUserLocation;
    return Number.isFinite(pt?.lat) && Number.isFinite(pt?.lng)
      ? { lat: pt.lat, lng: pt.lng }
      : null;
  };
  function mountPhoto(el, url) {
    if (!el || !url?.startsWith("data:image/jpeg;base64,")) return;
    const img = new Image();
    img.alt = "";
    img.loading = "lazy";
    img.src = url;
    el.prepend(img);
  }
  let composition,
    scope = "mine",
    community = "area",
    mine = "mine",
    area,
    revision = 0,
    rows = [],
    selected,
    editor,
    busy = false,
    noticeTimer;
  const note = document.createElement("aside");
  note.id = "gwVistaNotice";
  note.hidden = true;
  note.setAttribute("aria-live", "polite");
  document.body.appendChild(note);
  window.addEventListener("gwAccountChanged", () => {
    accountEpoch++;
    if (shown()) close();
    note.hidden = true;
    note.replaceChildren();
    note.onclick = null;
  });
  function notice(title, detail = "", action, run, ms = 4800, vista = null) {
    clearTimeout(noticeTimer);
    note.hidden = false;
    note.scrollTop = 0;
    note.innerHTML =
      btn("dismiss", "×", "vs-x") +
      "<strong>" +
      esc(title) +
      "</strong>" +
      (detail ? "<p>" + esc(detail) + "</p>" : "") +
      (action
        ? '<div class="vs-notice-buttons">' +
          btn("run", action) +
          (vista ? btn("share", "Share") : "") +
          "</div>"
        : "");
    note.querySelector(".vs-x").setAttribute("aria-label", "Dismiss");
    note.onclick = (e) => {
      const cmd = e.target.closest("button")?.dataset.v;
      if (!cmd) return;
      if (cmd === "share") {
        clearTimeout(noticeTimer);
        const previous = note.onclick;
        return share(vista, () => {
          if (note.onclick === previous && !note.hidden)
            noticeTimer = setTimeout(() => {
              note.hidden = true;
            }, ms);
        });
      }
      note.hidden = true;
      if (cmd === "run") perform(run);
    };
    noticeTimer = setTimeout(() => {
      note.hidden = true;
    }, ms);
  }
  function error(err) {
    const message =
      navigator.onLine === false
        ? "Reconnect to load or save Vistas."
        : err.message || "Try again in a moment.";
    if (!shown()) return notice("Vistas", message);
    body.querySelector(".vs-error")?.remove();
    const el = document.createElement("div");
    el.className = "vs-error";
    el.role = "alert";
    el.textContent = message;
    body.prepend(el);
    body.scrollTop = 0;
  }
  async function perform(fn) {
    if (busy) return;
    busy = true;
    sheet.setAttribute("aria-busy", "true");
    try {
      await fn();
    } catch (err) {
      error(err);
    } finally {
      busy = false;
      sheet.removeAttribute("aria-busy");
    }
  }
  function show(html) {
    revision++;
    body.innerHTML = html;
    body.scrollTop = 0;
  }
  new MutationObserver(() => {
    const open = shown();
    tool.classList.toggle("is-on", open);
    tool.setAttribute("aria-expanded", String(open));
    if (!open) {
      revision++;
      rows = [];
      editor = selected = composition = null;
      body.replaceChildren();
    }
  }).observe(sheet, { attributeFilter: ["class"] });
  const login = () => {
    close();
    window.GridWildAccount.openModal("login");
  };
  function requireLogin() {
    if (logged()) return true;
    show(
      "<h3>Keep your own Vistas</h3><p>Log in to GridWild to save, bookmark or publish a view across devices.</p>" +
        btn("login", "Log in", "vs-primary") +
        btn("back", "Back")
    );
    return false;
  }
  function open() {
    note.hidden = true;
    composition = hud.compose();
    area = hud.area();
    window.GridWildSheets.open("vistas");
    gallery();
  }
  function gallery() {
    editor = selected = null;
    rows = [];
    const personal = scope === "mine" || scope === "bookmarks";
    const v = composition.view;
    const options = personal
      ? [
          ["mine", "Saved by me"],
          ["bookmarks", "Bookmarks"]
        ]
      : [
          ["area", "In this area"],
          ...(locationFix() ? [["nearby", "Nearby"]] : []),
          ["newest", "Newest"],
          ["popular", "Popular"]
        ];
    if (!personal && scope === "nearby" && !locationFix()) scope = community = "area";
    show(
      '<button class="vs-capture" data-v="new">' +
        photo(v.mode) +
        "<span>Save this view<small>" +
        esc(composition.place) +
        "</small></span><b>+</b></button>" +
        '<div class="vs-tabs">' +
        btn("mine", "My Vistas", personal ? "vs-on" : "") +
        btn("community", "Community", personal ? "" : "vs-on") +
        '<select aria-label="Show Vistas">' +
        options.map(([k, n]) => choose(k, n, scope)).join("") +
        "</select></div>" +
        '<div class="vs-list"></div><div role="status"></div>' +
        credit
    );
    const preview = body.querySelector(".vs-photo");
    composition.image.then((url) => mountPhoto(preview, url));
    if (personal && !logged()) {
      body.querySelector("[role=status]").innerHTML =
        "<p>Log in to collect Vistas or browse Community views.</p>" + btn("login", "Log in");
    } else load();
  }
  function tile(row) {
    const own = owned(row),
      v = row.view_state;
    const sub = own ? (row.visibility === "private" ? "Private" : "Public") : row.creator;
    const item = document.createElement("article");
    item.dataset.id = row.id;
    item.innerHTML =
      '<button data-v="open">' +
      photo(v.mode) +
      "<strong>" +
      esc(row.title) +
      "</strong><small>" +
      esc(sub) +
      " · " +
      esc(hud.lens(v.lens)) +
      "</small></button>" +
      '<button data-v="menu" aria-label="Options for ' +
      esc(row.title) +
      '">•••</button>';
    if (!own && row.archetype) {
      const portrait = window.GridWildFieldPortrait?.render(
        { character: { archetype: row.archetype }, color: row.color, equipped: {} },
        true
      );
      if (portrait) {
        const avatar = new Image(18, 18);
        avatar.src = portrait.src;
        avatar.alt = "";
        item.querySelector("small").prepend(avatar);
      }
    }
    return item;
  }
  async function load() {
    const current = revision,
      account = player(),
      status = body.querySelector("[role=status]");
    status.textContent = "Loading Vistas…";
    try {
      const result = await api("list", {
        scope,
        offset: rows.length,
        ...(scope === "area" ? area : scope === "nearby" ? locationFix() : {})
      });
      if (current !== revision || account !== player()) return;
      const list = body.querySelector(".vs-list");
      for (const row of result.items) {
        if (rows.some((r) => r.id === row.id)) continue;
        rows.push(row);
        list.appendChild(tile(row));
      }
      status.innerHTML = result.more
        ? btn("more", "Show more")
        : rows.length
          ? ""
          : scope === "mine"
            ? "Save a view to start your collection."
            : scope === "bookmarks"
              ? "Bookmark a Community Vista to find it here."
              : scope === "area"
                ? "No shared Vistas in this area yet. Try Newest."
                : "No shared Vistas yet.";
      const ids = result.items.filter((r) => r.preview).map((r) => r.id);
      if (!ids.length) return;
      const { images } = await api("images", { ids });
      if (current !== revision || account !== player()) return;
      for (const row of result.items) {
        row.image = images[row.id];
        mountPhoto(list.querySelector('[data-id="' + row.id + '"] .vs-photo'), row.image);
      }
    } catch (err) {
      if (current === revision)
        status.innerHTML =
          esc(navigator.onLine === false ? "Reconnect to see your Vistas." : err.message) +
          " " +
          btn("back", "Retry");
    }
  }
  function summary(row) {
    return (
      "<h3>" +
      esc(row.title) +
      "</h3><small>" +
      esc(row.creator) +
      " · " +
      esc(hud.lens(row.view_state.lens)) +
      (row.credit ? " · From " + esc(row.credit) : "") +
      "</small><p>" +
      esc(row.description) +
      "</p>"
    );
  }
  function menu(row) {
    selected = row;
    const actions = owned(row)
      ? [
          ["edit", "Edit name, description or visibility"],
          ["update", "Update with current view"],
          ["refresh", "Refresh thumbnail"],
          ["copy", "Duplicate"],
          ["share", "Share"],
          ["revoke", "Stop sharing previous snapshots"],
          ["delete", "Delete"]
        ]
      : [
          ["bookmark", row.bookmarked ? "Remove bookmark" : "Bookmark"],
          ["copy", "Save a copy"],
          ["share", "Share"],
          ["profile", "View creator"],
          ["report", "Report Vista"]
        ];
    show(
      btn("back", "‹ Gallery") +
        summary(row) +
        '<div class="vs-actions">' +
        btn("open", "Open Vista", "vs-primary") +
        actions.map(([k, s]) => btn(k, s)).join("") +
        "</div>"
    );
  }
  function edit(row = null, kind = "new") {
    if (!requireLogin()) return;
    const fresh = kind === "new" || kind === "update";
    const v = fresh ? composition.view : row.view_state;
    const title = row?.title || composition.title;
    const auto = fresh ? composition.description : row.auto_description;
    const description =
      !row || (fresh && row.description === row.auto_description) ? auto : row.description;
    const publish = kind !== "copy" && (kind === "publish" || row?.visibility === "public");
    editor = { row, kind, auto };
    show(
      btn("back", "‹ Gallery") +
        '<div class="vs-editor">' +
        '<div class="vs-preview">' +
        photo(v.mode) +
        credit +
        "</div><div>" +
        (kind === "update"
          ? "<strong>Replace this Vista’s view and thumbnail with the current map?</strong>"
          : "") +
        '<label>Name<input name="title" maxlength="90" value="' +
        esc(title) +
        '"></label>' +
        '<label>Description<textarea name="description" rows="3" maxlength="800">' +
        esc(description) +
        "</textarea></label>" +
        btn("auto", "Use automatic description", "vs-text") +
        (kind === "copy"
          ? "<p>Your copy is private and independent of the original.</p>"
          : '<label>Visibility<select name="visibility">' +
            choose("private", "🔒 Private", publish ? "" : "private") +
            choose("public", "🌐 Public", publish ? "public" : "") +
            "</select></label>") +
        '<p class="vs-access"></p>' +
        btn("save", "Save privately", "vs-primary") +
        "</div></div>"
    );
    const el = body.querySelector(".vs-photo");
    if (fresh)
      composition.image.then((url) => {
        mountPhoto(el, url);
        if (!url)
          el.nextElementSibling.textContent =
            "No preview available. You can save now and refresh the thumbnail later.";
      });
    else if (row.image) mountPhoto(el, row.image);
    else if (row.preview)
      api("images", { ids: [row.id] })
        .then((r) => mountPhoto(el, r.images[row.id]))
        .catch(() => {});
    visibility();
  }
  function visibility() {
    const publicView = body.querySelector("[name=visibility]")?.value === "public";
    body.querySelector(".vs-access").textContent = publicView
      ? "Anyone can open this exact map location and see your explorer name. Check for sensitive places before publishing."
      : "This Vista stays out of Community. Use Stop sharing to revoke previously shared snapshots.";
    body.querySelector("[data-v=save]").textContent =
      editor.kind === "update"
        ? publicView
          ? "Replace public view"
          : "Replace private view"
        : publicView
          ? "Publish Vista"
          : editor.kind === "copy"
            ? "Save private copy"
            : "Save privately";
  }
  async function save() {
    const { row, kind } = editor;
    const title = body.querySelector("[name=title]").value.trim();
    if (!title) throw new Error("Give your Vista a name.");
    const payload = {
      title,
      description: body.querySelector("[name=description]").value,
      visibility: body.querySelector("[name=visibility]")?.value || "private"
    };
    if (kind === "copy") payload.source = row.id;
    else if (row) Object.assign(payload, { id: row.id, revision: row.updated_at });
    if (kind === "update" || kind === "new") Object.assign(payload, await sceneData(composition));
    const saved = (await api("save", payload)).items[0];
    scope = mine = "mine";
    if (shown()) gallery();
    notice(
      saved.visibility === "private" ? "Vista saved privately" : "Vista published",
      saved.title,
      "Share",
      () => share(saved)
    );
  }
  async function sceneData(scene) {
    return {
      view: scene.view,
      auto: scene.description,
      place: scene.place,
      image: await scene.image
    };
  }
  async function refreshThumbnail(row) {
    if (!hud.sameView(row.view_state, composition.view))
      throw new Error(
        "Open this Vista first. When the map loads, return to Vistas and refresh its thumbnail."
      );
    const image = await composition.image;
    if (!image)
      throw new Error("The map preview is unavailable. The existing thumbnail is unchanged.");
    await api("save", {
      id: row.id,
      revision: row.updated_at,
      title: row.title,
      description: row.description,
      visibility: row.visibility,
      refresh: true,
      image
    });
    if (shown()) gallery();
    notice("Thumbnail refreshed");
  }
  async function quick() {
    if (!logged()) return notice("Log in to save Vistas", "", "Log in", login);
    const snap = hud.compose();
    const result = await api("save", {
      ...(await sceneData(snap)),
      title: snap.title,
      description: snap.description,
      visibility: "private"
    });
    const row = result.items[0];
    notice(
      "Vista saved privately",
      row.title,
      "Edit",
      () => {
        composition = snap;
        area = hud.area();
        window.GridWildSheets.open("vistas");
        edit(row, "edit");
      },
      7500
    );
  }
  async function visit(id, shared = false, snapshot = false) {
    const current = revision;
    const { items } = await api(snapshot ? "snapshot" : "get", { id });
    if (!shared && current !== revision) return;
    const row = items[0];
    if (!row || (shared && !snapshot && row.visibility !== "public"))
      throw new Error("This shared Vista is no longer available.");
    const previous = hud.capture();
    const personal = window.__gwFilters?.onlyMe;
    hud.restore(row.view_state);
    notice(
      row.title,
      row.creator +
        " · " +
        row.view_state.mode.toUpperCase() +
        " · " +
        hud.lens(row.view_state.lens) +
        "\n" +
        row.description,
      "Return to previous view",
      () => hud.restore(previous, personal),
      20000,
      !snapshot || row.forwardable ? row : null
    );
  }
  function share(row, onClose) {
    window.GridWildVistaShare.open(row, { api, logged, login, onClose });
  }
  async function action(cmd, row) {
    switch (cmd) {
      case "expand": {
        const big = sheet.classList.toggle("vs-large");
        sheet
          .querySelector("[data-v=expand]")
          .setAttribute("aria-label", big ? "Shrink Vistas" : "Expand Vistas");
        break;
      }
      case "login":
        return login();
      case "mine":
        scope = mine;
        return gallery();
      case "community":
        scope = community;
        return gallery();
      case "back":
        return gallery();
      case "more":
        return load();
      case "new":
        return edit();
      case "edit":
      case "copy":
      case "update":
        return edit(row, cmd);
      case "auto":
        body.querySelector("textarea").value = editor.auto;
        break;
      case "save":
        return save();
      case "menu":
        return menu(row);
      case "open":
        return visit(row.id);
      case "refresh":
        return show(
          "<h3>Refresh thumbnail?</h3><p>Replace only the picture using the current landscape. The saved camera and settings will stay the same.</p>" +
            btn("back", "Cancel") +
            btn("picture", "Refresh thumbnail")
        );
      case "picture":
        return refreshThumbnail(row);
      case "share":
        return share(row);
      case "profile":
        close();
        return window.GridWildAvatarInspection.openPlayer(row.player_id);
      case "revoke":
        return show(
          "<h3>Stop sharing snapshots?</h3><p>All snapshot links and inbox messages for this Vista will stop working. Its Community visibility will stay the same.</p>" +
            btn("back", "Cancel") +
            btn("confirm-revoke", "Stop sharing", "vs-danger")
        );
      case "confirm-revoke":
        await api("revoke", { id: row.id });
        if (shown()) gallery();
        notice("Snapshot links and mail removed");
        break;
      case "delete":
        return show(
          "<h3>Delete " +
            esc(row.title) +
            "?</h3><p>This removes the saved view, thumbnail, shared links and Vista mail. This cannot be undone.</p>" +
            btn("back", "Cancel") +
            btn("remove", "Delete Vista", "vs-danger")
        );
      case "remove":
        await api("delete", { id: row.id, revision: row.updated_at });
        break;
      case "bookmark":
        if (!requireLogin()) return;
        await api("bookmark", { id: row.id, active: !row.bookmarked });
        break;
      case "report":
        if (!requireLogin()) return;
        return show(
          '<label>Report this Vista<textarea maxlength="500" placeholder="What should we review?"></textarea></label>' +
            btn("back", "Cancel") +
            btn("send", "Submit report")
        );
      case "send":
        await api("report", { id: row.id, reason: body.querySelector("textarea").value });
        notice("Report submitted");
        break;
      default:
        return;
    }
    if (shown() && ["remove", "bookmark", "send"].includes(cmd)) gallery();
  }
  sheet.addEventListener("click", (e) => {
    const target = e.target.closest("[data-v]");
    if (!target) return;
    const id = target.closest("article")?.dataset.id;
    perform(() => action(target.dataset.v, id ? rows.find((r) => r.id === id) : selected));
  });
  body.addEventListener("change", (e) => {
    if (e.target.name === "visibility") visibility();
    else if (e.target.matches(".vs-tabs select")) {
      scope = e.target.value;
      if (["mine", "bookmarks"].includes(scope)) mine = scope;
      else community = scope;
      gallery();
    }
  });
  tool.addEventListener("click", () => perform(shown() ? close : open));
  tool.addEventListener("gwWheelHold", () => perform(quick));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && shown()) close();
  });
  window.GridWildVistas = {
    openMail(id) {
      return perform(async () => {
        await window.ensureGridWildHerePanelLoaded();
        await visit(id, true, true);
      });
    }
  };
  const linked = new URLSearchParams(location.search).get("vista");
  if (linked !== null) {
    const start = () =>
      perform(async () => {
        if (!/^[a-f0-9-]{36}$/i.test(linked)) throw new Error("This Vista link is invalid.");
        await window.ensureGridWildHerePanelLoaded();
        await visit(linked, true, new URLSearchParams(location.search).get("snapshot") === "1");
      });
    if (window.__gwState?.bootstrapReady) start();
    else window.addEventListener("gwBootstrapReady", start, { once: true });
  }
})();
