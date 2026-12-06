// Shared photo navigation for the observation editor and Identify Unknowns.
(function () {
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const angle = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;
  const neutral = () => ({ zoom: 1, panX: 0, panY: 0, rotation: 0 });

  function normalize(value) {
    const number = (key, fallback) =>
      Number.isFinite(Number(value[key])) ? Number(value[key]) : fallback;
    return {
      ...value,
      zoom: clamp(number("zoom", 1), 1, 6),
      panX: clamp(number("panX", 0), -1.5, 1.5),
      panY: clamp(number("panY", 0), -1.5, 1.5),
      rotation: angle(number("rotation", 0))
    };
  }

  // Keep the photo beneath the two-finger midpoint fixed during pinch and twist.
  function transform(base, start, current, rect) {
    const t = { ...base };
    if (start.length < 2 || current.length < 2) {
      t.panX += (current[0].x - start[0].x) / rect.width;
      t.panY += (current[0].y - start[0].y) / rect.height;
      return t;
    }
    const mid = (points) => ({
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2
    });
    const distance = (points) => Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
    const bearing = (points) =>
      (Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x) * 180) / Math.PI;
    const delta = angle(bearing(current) - bearing(start));
    t.zoom = clamp((base.zoom * distance(current)) / Math.max(1, distance(start)), 1, 6);
    t.rotation = angle(base.rotation + delta);
    const a = mid(start),
      b = mid(current),
      ratio = t.zoom / base.zoom,
      radians = (delta * Math.PI) / 180;
    const x = a.x - (rect.left + rect.width / 2) - base.panX * rect.width;
    const y = a.y - (rect.top + rect.height / 2) - base.panY * rect.height;
    t.panX =
      (b.x -
        (rect.left + rect.width / 2) -
        ratio * (x * Math.cos(radians) - y * Math.sin(radians))) /
      rect.width;
    t.panY =
      (b.y -
        (rect.top + rect.height / 2) -
        ratio * (x * Math.sin(radians) + y * Math.cos(radians))) /
      rect.height;
    return t;
  }

  function bind(
    frame,
    {
      getTransform,
      setTransform,
      isEnabled = () => true,
      onInteractionChange = () => {},
      resetTransform = neutral
    }
  ) {
    const pointers = new Map(),
      listeners = [];
    let baseline = null,
      destroyed = false;
    const listen = (type, fn, options) => {
      frame.addEventListener(type, fn, options);
      listeners.push([type, fn, options]);
    };
    const rebase = () => {
      baseline = pointers.size
        ? {
            points: [...pointers.values()].slice(0, 2).map((p) => ({ ...p })),
            transform: { ...getTransform() },
            rect: frame.getBoundingClientRect()
          }
        : null;
    };
    const change = (edit) => {
      if (destroyed || !isEnabled()) return;
      const t = { ...getTransform() };
      edit(t);
      setTransform(normalize(t));
    };

    listen("pointerdown", (e) => {
      if (destroyed || !isEnabled() || (e.pointerType === "mouse" && e.button !== 0)) return;
      const rect = frame.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      e.preventDefault();
      e.stopPropagation();
      frame.focus({ preventScroll: true });
      frame.setPointerCapture(e.pointerId);
      const wasActive = pointers.size > 0;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      rebase();
      if (!wasActive) onInteractionChange(true);
    });
    listen("pointermove", (e) => {
      if (!pointers.has(e.pointerId) || !baseline || destroyed) return;
      e.preventDefault();
      e.stopPropagation();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const next = transform(
        baseline.transform,
        baseline.points,
        [...pointers.values()].slice(0, 2),
        baseline.rect
      );
      change((t) => Object.assign(t, next));
    });
    const end = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      rebase();
      if (!pointers.size) onInteractionChange(false);
    };
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((type) => listen(type, end));
    listen(
      "wheel",
      (e) => {
        if (!isEnabled()) return;
        e.preventDefault();
        change((t) => {
          t.zoom *= Math.exp(-e.deltaY * 0.002);
        });
      },
      { passive: false }
    );
    listen("keydown", (e) => {
      if (
        !isEnabled() ||
        !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-", "[", "]", "0"].includes(
          e.key
        )
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      change((t) => {
        if (e.key === "0") Object.assign(t, resetTransform());
        else if (e.key === "ArrowLeft") t.panX -= 0.02;
        else if (e.key === "ArrowRight") t.panX += 0.02;
        else if (e.key === "ArrowUp") t.panY -= 0.02;
        else if (e.key === "ArrowDown") t.panY += 0.02;
        else if (e.key === "[") t.rotation -= 5;
        else if (e.key === "]") t.rotation += 5;
        else t.zoom *= e.key === "-" ? 1 / 1.1 : 1.1;
      });
    });
    return {
      isActive: () => pointers.size > 0,
      destroy() {
        destroyed = true;
        const captured = [...pointers.keys()];
        pointers.clear();
        baseline = null;
        listeners.forEach(([type, fn, options]) => frame.removeEventListener(type, fn, options));
        captured.forEach((id) => {
          if (frame.hasPointerCapture?.(id)) frame.releasePointerCapture(id);
        });
      }
    };
  }
  window.GridWildPhotoGestures = { bind, transform, normalize, neutral };
})();
