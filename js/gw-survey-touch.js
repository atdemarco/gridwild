// Responsive shell for the shared Leaflet editor. Move the original controls so
// layout changes never create a second form, map, history or save transaction.
(function () {
  const tools = {
    select: ["Select", "M4 3l15 10-7 1-4 7z"],
    boundary: ["Boundary", "M4 8l10-5 7 8-5 10-12-3z M4 7v2m10-7v2m7 6v2M4 17v2"],
    path: [
      "Path",
      "M4 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M16 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M8 18h8a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8"
    ],
    exclusion: ["Exclude", "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M6 6l12 12"],
    dense: ["Dense", "M4 4h16v16H4z M4 9h16M4 15h16M9 4v16M15 4v16"],
    asset: [
      "Asset",
      "M12 21s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12z M10 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0"
    ]
  };
  function mount(root, dispatch) {
    const mq = window.matchMedia(
      "(max-width: 1050px), (max-height: 560px), (pointer: coarse) and (max-width: 1280px)"
    );
    const find = (selector) => root.querySelector(selector);
    const bar = document.createElement("header"),
      dock = document.createElement("nav");
    bar.className = "gw-cd-bar";
    bar.innerHTML = `<button type="button" class="gw-cd-btn" data-panel="details">Details</button>
      <button type="button" class="gw-cd-btn" data-panel="objects">Objects</button>
      <button type="button" class="gw-cd-btn" data-panel="map">Tools</button>`;
    dock.className = "gw-cd-dock";
    dock.setAttribute("aria-label", "Survey tools");
    const actions = document.createElement("div");
    actions.className = "gw-cd-actions";
    dock.append(actions);
    root.append(bar, dock);
    const note = find(".gw-cd-map-note");
    const location = document.createElement("button");
    location.type = "button";
    location.id = "gwCdFind";
    location.className = "gw-cd-btn";
    location.setAttribute("aria-label", "Find a survey location");
    location.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>';
    location.onclick = () => dispatch("location");
    note.after(location);
    const tray = find(".gw-cd-tools");
    tray.parentElement.classList.add("gw-cd-desktop-tools");
    const moves = [];
    function move(selector, target) {
      const el = find(selector);
      const anchor = document.createComment("survey control");
      el.before(anchor);
      moves.push(() => anchor.replaceWith(el));
      target.append(el);
    }
    for (const b of tray.querySelectorAll("[data-tool]")) {
      const [title, path] = tools[b.dataset.tool];
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span class="gw-cd-short">${title}</span><span class="gw-cd-long">${b.textContent}</span>`;
    }
    const actionButtons = {};
    for (const [name, label] of Object.entries({
      finish: "Finish",
      edit: "Edit",
      insert: "+ Point",
      repaint: "Paint",
      move: "Move",
      remove: "Remove point",
      delete: "Delete",
      cancel: "Cancel"
    })) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "gw-cd-btn" +
        (name === "finish" ? " primary" : ["delete", "remove"].includes(name) ? " danger" : "");
      btn.dataset.action = name;
      btn.textContent = label;
      btn.onclick = () => dispatch(name);
      btn.hidden = true;
      actionButtons[name] = btn;
      actions.append(btn);
    }
    const clear = find("#gwCdClear");
    const history = [find("#gwCdUndo"), find("#gwCdRedo")];
    const originalNote = note.textContent;
    function panel(which) {
      const previous = root.dataset.pane;
      root.dataset.pane = which;
      for (const b of bar.querySelectorAll("[data-panel]")) {
        b.setAttribute("aria-pressed", String(b.dataset.panel === which));
        b.hidden = b.dataset.panel === "map" ? which === "map" : b.dataset.panel === which;
      }
      if (previous && which !== previous) dispatch("panel");
    }
    for (const b of bar.querySelectorAll("[data-panel]")) b.onclick = () => panel(b.dataset.panel);
    function layout() {
      root.classList.toggle("gw-cd-compact", mq.matches);
      panel("map");
      if (mq.matches) {
        for (const id of ["Save", "Minimize", "Close", "SaveStatus", "Copy"])
          move("#gwCd" + id, bar);
        move(".gw-cd-tools", dock);
        move("#gwCdClear", actions);
        for (const btn of history) move("#" + btn.id, actions);
        actions.prepend(...history);
        find("#gwCdClose").setAttribute("aria-label", "Close Survey Designer");
        clear.textContent = "Clear";
      } else {
        for (const restore of moves.splice(0).reverse()) restore();
        clear.textContent = "Clear Layers";
        clear.hidden = false;
        for (const button of tray.querySelectorAll("[data-tool]")) {
          button.disabled = false;
          button.removeAttribute("aria-pressed");
        }
        history.forEach((el) => (el.hidden = false));
        note.textContent = originalNote;
        root.classList.remove("gw-cd-placing");
      }
      dispatch("layout");
    }
    layout();
    mq.addEventListener("change", layout);
    const observer = new window.ResizeObserver(() => dispatch("resize"));
    observer.observe(find("#gwSurveyDesignerMap"));
    return {
      get active() {
        return mq.matches;
      },
      panel,
      addObject(list, kind, index, label) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "gw-cd-btn";
        btn.textContent = tools[kind][0] + " " + (index + 1) + " · " + label;
        btn.onclick = () => {
          panel("map");
          dispatch("locate", kind, index);
        };
        list.appendChild(btn);
      },
      update({ tool, count, kind, label, pointEdit, vertices, painted, outlineOnly }) {
        const drawing = tool !== "select";
        location.hidden = drawing || !!pointEdit;
        const min = (kind || tool) === "path" ? 2 : 3;
        root.classList.toggle("gw-cd-placing", !!pointEdit);
        for (const button of tray.querySelectorAll("[data-tool]")) {
          button.setAttribute("aria-pressed", String(button.dataset.tool === tool));
          button.disabled = !!pointEdit || count > 0;
        }
        for (const btn of bar.querySelectorAll("[data-panel]"))
          btn.disabled = !!pointEdit || count > 0;
        const picking = !!kind && !pointEdit;
        history.forEach((el) => (el.hidden = !!pointEdit || picking));
        clear.hidden = drawing || !!kind;
        const a = actionButtons;
        a.finish.hidden = !drawing || tool === "asset";
        a.finish.disabled = count < min;
        a.edit.hidden = a.delete.hidden = !picking;
        a.insert.hidden = !picking || kind === "asset" || !!painted;
        a.repaint.hidden = outlineOnly || !picking || !painted;
        a.move.hidden = !picking || kind !== "asset";
        a.remove.hidden = pointEdit?.vertex == null;
        a.remove.disabled = vertices <= min;
        a.cancel.hidden = !kind && !drawing;
        a.cancel.textContent = picking ? "Done" : "Cancel";
        let hint = outlineOnly ? "Outline mode · Select a tool" : "Select a tool or tap an object";
        if (pointEdit)
          hint =
            pointEdit.action === "insert"
              ? "Tap near an edge to add a point"
              : kind === "asset"
                ? "Tap a new station location"
                : "Tap a new location for point " + (pointEdit.vertex + 1);
        else if (picking)
          hint =
            label +
            (painted
              ? " · " + painted + " squares"
              : kind === "asset"
                ? ""
                : " · Tap a point to move it");
        else if (drawing)
          hint =
            tool === "asset"
              ? "Tap to place a station"
              : tools[tool][0] +
                " · " +
                count +
                (count === 1 ? " point" : " points") +
                (count < min ? " · Add " + (min - count) + " more" : " · Tap Finish when ready");
        note.textContent = hint;
      },
      destroy() {
        mq.removeEventListener("change", layout);
        observer.disconnect();
      }
    };
  }
  window.GridWildSurveyTouch = { mount };
})();
