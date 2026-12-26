// Take one snapshot. Editing and navigating a survey must never move the HUD.
(function () {
  function capture() {
    const here = window.GridWildHerePanel;
    const camera = here?.getSurveyCamera?.();
    return {
      immersive: !!here?.isImmersed?.(),
      camera,
      center: camera?.center || here?.getWalkingFocus?.() || window.map.getCenter(),
      zoom: window.map.getZoom(),
      rotation: Number(window.__gwCompassMapRotationDeg) || 0
    };
  }

  // Rotate the map and its drawing overlays as a unit, leaving the controls
  // upright. Leaflet continues working in north-up map pixels internally.
  function mount(map) {
    const surface = map.getContainer().parentElement;
    const frame = surface.parentElement;
    const originalPoint = map.mouseEventToContainerPoint.bind(map);
    let angle = 0,
      cos = 1,
      sin = 0;
    const rotate = (p, s) => L.point(p.x * cos - p.y * s, p.x * s + p.y * cos);
    function layout() {
      if (!angle || !frame.clientWidth || !frame.clientHeight) return;
      const w = frame.clientWidth,
        h = frame.clientHeight;
      surface.style.width = Math.ceil(w * Math.abs(cos) + h * Math.abs(sin)) + "px";
      surface.style.height = Math.ceil(h * Math.abs(cos) + w * Math.abs(sin)) + "px";
      map.invalidateSize({ animate: false });
    }
    const observer = new window.ResizeObserver(layout);
    observer.observe(frame);
    map.once("unload", () => observer.disconnect());
    function screenPoint(p) {
      if (!angle) return p;
      return rotate(p.subtract(map.getSize().divideBy(2)), sin).add([
        frame.clientWidth / 2,
        frame.clientHeight / 2
      ]);
    }
    map.mouseEventToContainerPoint = (event) => {
      if (!angle) return originalPoint(event);
      const rect = frame.getBoundingClientRect();
      const delta = L.point(
        event.clientX - rect.left - rect.width / 2,
        event.clientY - rect.top - rect.height / 2
      );
      return rotate(delta, -sin).add(map.getSize().divideBy(2));
    };
    // Leaflet 1.x drags use raw screen deltas instead of mouseEventToContainerPoint.
    const drag = map.dragging._draggable;
    drag.on("predrag", ({ originalEvent }) => {
      if (!angle) return;
      const pointer = originalEvent.touches?.[0] || originalEvent;
      const delta = L.point(pointer.clientX, pointer.clientY).subtract(drag._startPoint);
      drag._newPos = drag._startPos.add(rotate(delta, -sin));
    });
    function align(view, bounds) {
      angle = bounds || view.immersive ? 0 : view.rotation;
      cos = Math.cos((angle * Math.PI) / 180);
      sin = Math.sin((angle * Math.PI) / 180);
      surface.style.transform = angle ? "translate(-50%, -50%) rotate(" + angle + "deg)" : "";
      surface.style.width = surface.style.height = "";
      surface.classList.toggle("is-rotated", !!angle);
      layout();
      map.invalidateSize({ animate: false });
      if (bounds) map.fitBounds(bounds.pad(0.2), { animate: false, maxZoom: 20 });
      else map.setView(view.center, view.zoom, { animate: false });
    }
    return { align, screenPoint };
  }
  window.GridWildSurveyView = { capture, mount };
})();
