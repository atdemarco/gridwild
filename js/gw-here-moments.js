// Short, private field cues. The shared feedback renderer owns animation time,
// cancellation and reprojection. No player records or rewards are written here.
(function () {
  "use strict";
  const durations = { discovery:920, observation:1050, quest:1280 };
  const blockers = "#gwQuestRewardPopup,.gw-quest-modal-backdrop,.gw-evidence-selector-backdrop," +
    ".gw-obs-backdrop,.gw-identify-backdrop,dialog[open],.gw-sheet.is-open,#gwHerePanel:not([hidden])";
  const sparkle = "M0-5Q.8-.8 4 0Q.8.8 0 5Q-.8.8-4 0Q-.8-.8 0-5Z";
  const leaf = "M0 5Q-7-1 1-6Q6 2 0 5ZM0 4L0-1";
  const center = cell => cell && ({ix:cell.ix+.5, iy:cell.iy+.5});
  const explorer = scene => scene.view.walk?.point || center(scene.world.player?.cell);

  function render({svg,scene,kind,target,elapsed,overlay,play}) {
    const {world,view} = scene;
    const point = kind === "quest" ? explorer(scene) : target;
    if (!point) return false;
    const {ix,iy} = point;
    const b = world.renderBounds;
    if (!(ix >= b.minIx && ix < b.maxIx+1 && iy >= b.minIy && iy < b.maxIy+1)) return false;
    const camera = window.GridWildHereSvg.projection(world,view);
    const p = camera.project(ix,iy,world.elevation.zAt(ix,iy)+.02);
    if (!(p.x >= 0 && p.x <= view.w && p.y >= 0 && p.y <= view.h)) return false;
    const group = overlay(svg,"g");
    const scale = Math.max(.74, window.GridWildHereCharacter?.zoomScale(view.zoom) || 1);
    group.setAttribute("transform","translate("+p.x+" "+p.y+") scale("+scale+")");
    // One shared fade keeps all short animations on the same lifetime.
    play(group,[{opacity:0},{opacity:1,offset:.14},{opacity:1,offset:.72},{opacity:0}],elapsed);
    if (kind === "observation") {
      const dx = p.x > view.w-54 ? -32 : 32;
      group.innerHTML = '<ellipse rx="12" ry="4" fill="#78efc05c" stroke="#ccffe6" stroke-width="1.5"/>' +
        '<path d="M0 0L'+dx+' -25" stroke="#befad6" stroke-width="1.5"/>' +
        '<g transform="translate('+dx+' -25)"><g><circle r="10" stroke="#a1f6ca" stroke-width="1.6" fill="#18392d"/>' +
        '<path d="M-5 0l3 3 7-7" fill="none" stroke="#d7ffe7" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></g></g>';
      play(group.firstChild,[{transform:"scale(.32)"},{transform:"scale(1.5)",opacity:0}],elapsed);
      play(group.lastChild.firstChild,[{transform:"scale(.35)"},{transform:"scale(1.12)",offset:.25},
        {transform:"scale(1)",offset:.46},{transform:"scale(1)"}],elapsed);
      return true;
    }
    // Two clusters flank the explorer so the centre of the figure stays clear.
    const quest = kind === "quest";
    const marks = quest ? [[22,-15,1],[33,-30,.75],[24,-44,1.1],[14,-54,.72],[37,-9,.62]]
      : [[23,-31,.93],[31,-38,.57]];
    group.setAttribute("stroke","#64411d");
    group.setAttribute("stroke-width",".7");
    for (const side of [-1,1]) {
      const cluster = document.createElementNS(svg.namespaceURI,"g");
      cluster.innerHTML = marks.map(([x,y,size],i) => {
        const isLeaf = quest && i%2;
        const transform = "translate("+side*x+" "+(y+(side>0 ? 3 : 0))+") rotate("+
          (isLeaf ? side*38 : 0)+") scale("+size+")";
        return '<path transform="'+transform+'" fill="'+(isLeaf ? "#ffcc57" : "#fff2a1")+
          '" d="'+(isLeaf ? leaf : sparkle)+'"/>';
      }).join("");
      group.append(cluster);
      play(cluster,[
        {transform:"translateY(4px) scale(.55)",opacity:0},
        {transform:"scale(1)",opacity:1,offset:side < 0 ? .28 : .42},
        {transform:"translateY(-4px) scale(1.05)",opacity:1,offset:.68},
        {transform:quest ? "translateY(-9px) scale(1.18)" : "translateY(-8px) scale(1.03)",opacity:0}
      ],elapsed);
    }
    return true;
  }

  function create({feedback,scene,latLngToGridPoint}) {
    const seen = new Set();
    let pending, observer, expiry, frame;
    function stop() {
      observer?.disconnect();
      clearTimeout(expiry);
      if (frame != null) cancelAnimationFrame(frame);
      pending = observer = frame = null;
    }
    function reset() {
      stop();
      seen.clear();
      feedback.clear();
    }
    function show(kind, target) {
      const current = scene();
      const host = document.getElementById("gwHereImmersiveViewport");
      if (!current || !host || host.hidden || !feedback.enabled()) return;
      if (kind === "quest" && !host.querySelector('[aria-label="Avatar in viewport"]')) return;
      feedback.show(host,current,kind,durations[kind],target,render);
    }
    function reveal() {
      frame = null;
      if (!pending || !scene() || !feedback.enabled()) return stop();
      if (document.querySelector(blockers)) {
        if (observer) return;
        // Observe only dialog additions/removals and sheet visibility while
        // blocked. Never observe the per-frame terrain or poll an idle HUD.
        observer = new MutationObserver(reveal);
        observer.observe(document.body,{childList:true});
        for (const el of document.querySelectorAll(".gw-sheet,#gwHerePanel,dialog[open]"))
          observer.observe(el,{attributes:true,attributeFilter:["class","hidden","open"]});
        expiry = setTimeout(stop,30000);
        return;
      }
      const {kind,target} = pending;
      stop();
      show(kind,target);
    }
    function queue(kind,id,target) {
      const key = kind+":"+id;
      if (!id || seen.has(key) || !scene() || !feedback.enabled()) return;
      if (seen.size >= 64) seen.delete(seen.values().next().value);
      seen.add(key);
      if (pending?.kind === "quest" && kind !== "quest") return;
      stop();
      pending = {kind,target};
      // The quest layer inserts its reward dialog just after the finish event.
      frame = requestAnimationFrame(reveal);
    }
    function placed(event) {
      const current = scene();
      const id = event.detail?.draftId;
      if (!current || !id || !feedback.enabled()) return;
      const store = window.GridWildDraftStorage;
      let location = store?.photoLocation?.(id);
      if (!store?.photoLocation) {
        const api = window.GridWildDraftObservations;
        const draft = api?.getDraft?.(id);
        if (draft?.photos?.length && api.hasUsableLocation(draft.location)) location = draft.location;
      }
      if (!location) return;
      const point = latLngToGridPoint(location,current.world.gridSizeM);
      if (point) queue("observation",id,point);
    }
    window.addEventListener("gwPhotoObservationSaved",placed);
    window.addEventListener("gwPhotoLocationConfirmed",placed);
    window.addEventListener("gwQuestFinished",event => {
      const {quest,alreadyRewarded} = event.detail || {};
      if (!alreadyRewarded) queue("quest",quest?.dbId || quest?.id);
    });
    window.addEventListener("gwAccountChanged",reset);
    document.addEventListener("visibilitychange",() => { if (document.hidden) stop(); });
    if (window.GridWildPreviewCamera && ["localhost","127.0.0.1"].includes(location.hostname)) {
      window.GridWildPreviewMoment = kind => {
        const current = scene();
        if (current && Object.hasOwn(durations,kind)) show(kind,explorer(current));
      };
    }
    return {
      stop,
      hint(cell) {
        if (!pending && !document.querySelector(blockers)) show("discovery",center(cell));
      }
    };
  }
  window.GridWildHereMoments = {create};
})();
