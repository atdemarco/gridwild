// Full-screen 3D only. The inset stays north-up around the explorer or a jump destination.
/* global module, L */
(function () {
  const rad = Math.PI / 180;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  // Compress the range of terrain spans so a direction remains readable
  // even in the 106px inset at the widest and closest camera settings.
  function cone(view, shortSide, span = 99) {
    const spread = Math.tan(view.fovDeg * rad / 2) / view.zoom;
    const half = clamp(Math.atan(spread), 14 * rad, 58 * rad);
    const range = Math.pow(span / 99, 0.18); // 99 cells at standard walking distance
    const reach = range * Math.sqrt(spread / Math.max(0.2, Math.sin(view.pitchDeg * rad)));
    const length = Math.min(shortSide * 0.46, 106) * clamp(reach, 0.55, 1);
    const x = (length * Math.sin(half)).toFixed(2);
    const y = (length * Math.cos(half)).toFixed(2);
    return `M0 0 L-${x} -${y} A${length} ${length} 0 0 1 ${x} -${y} Z`;
  }

  function indicator(dx, dy, width, height) {
    const x = width / 2, y = height / 2;
    const outside = Math.abs(dx) > x || Math.abs(dy) > y;
    const scale = outside ? Math.min((x - 10) / Math.abs(dx), (y - 10) / Math.abs(dy)) : 1;
    return {
      x: x + dx * scale, y: y + dy * scale, outside,
      bearing: Math.atan2(dx, -dy) / rad
    };
  }

  function create(map, pan) {
    const host = map.getContainer();
    const shell = host.parentElement;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("gw-overview-camera");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = `
      <g stroke-linejoin="round" stroke="#392712" stroke-width="3.5">
        <path class="gw-camera-cone" fill="#ffc34b" fill-opacity=".38"/>
        <path fill="none" stroke="#ffdd79" stroke-width="1.8"/>
        <circle r="3.5" fill="#ffdd79" stroke-width="1.5"/>
      </g>
      <path class="gw-camera-edge" d="M0 -9L7 6L0 3L-7 6Z" fill="#ffdd79"
        stroke="#392712" stroke-width="2" stroke-linejoin="round"/>
      <path class="gw-explorer-heading" d="M0 -17L5 -8L0 -10L-5 -8Z"
        fill="#d8fff2" stroke="#07503d" stroke-width="1.6" stroke-linejoin="round"/>`;
    const [fan, edge, arrow] = svg.children;
    shell.classList.add("has-camera");
    shell.append(svg);
    let focus, view, span, heading, marker, drag, blockClick = false, lastShape;
    const events = new AbortController();

    function draw() {
      const { x: w, y: h } = map.getSize();
      if (!view || !w || !h) return;
      const center = map.project(map.getCenter());
      const delta = map.project(focus).subtract(center);
      const dx = drag?.moving ? drag.dx : delta.x;
      const dy = drag?.moving ? drag.dy : delta.y;
      marker = indicator(dx, dy, w, h);
      const translate = `translate(${marker.x} ${marker.y})`;
      fan.style.display = marker.outside ? "none" : "";
      edge.style.display = marker.outside ? "" : "none";
      if (marker.outside) {
        edge.setAttribute("transform", translate + " rotate(" + marker.bearing + ")");
      } else {
        fan.setAttribute("transform", translate + " rotate(" + view.headingDeg + ")");
        const shape = cone(view, Math.min(w, h), span);
        if (shape !== lastShape) {
          fan.children[0].setAttribute("d", shape);
          fan.children[1].setAttribute("d", shape);
          lastShape = shape;
        }
      }
      const explorer = Number.isFinite(heading) && pan.explorer();
      const offset = explorer && map.project(explorer).subtract(center);
      const visible = offset && Math.abs(offset.x) <= w / 2 && Math.abs(offset.y) <= h / 2;
      arrow.style.display = visible ? "" : "none";
      if (visible)
        arrow.setAttribute("transform", `translate(${w / 2 + offset.x} ${h / 2 + offset.y}) rotate(${heading})`);
    }

    function update(scene) {
      const { world, view: next } = scene;
      const point = next.walk?.focus || world.cameraCell;
      const b = world.groundBounds;
      span = Math.max(b.maxIx - b.minIx, b.maxIy - b.minIy) + 1;
      focus = map.options.crs.unproject(L.point(point.ix * world.gridSizeM, point.iy * world.gridSizeM));
      heading = next.walk?.heading ?? world.player?.heading;
      view = next;
      draw();
    }

    function painting() {
      return document.body.classList.contains("gw-painting-3d");
    }
    function down(event) {
      if (!event.isPrimary || event.button !== 0 || !marker) return;
      blockClick = false;
      const size = map.getSize();
      // Let the entire tiny inset act as a handle. An off-screen camera
      // can be pulled back by its arrow without a long reverse drag.
      drag = {
        id: event.pointerId, x: event.clientX, y: event.clientY,
        startX: marker.x - size.x / 2, startY: marker.y - size.y / 2
      };
    }
    function move(event) {
      if (!drag || drag.id !== event.pointerId) return;
      const x = event.clientX - drag.x, y = event.clientY - drag.y;
      if (!drag.moving && Math.hypot(x, y) < 4) return;
      blockClick = true;
      if (painting()) return;
      if (!drag.moving) {
        drag.moving = true;
        host.setPointerCapture(event.pointerId);
        pan.begin(view.headingDeg);
      }
      drag.dx = drag.startX + x;
      drag.dy = drag.startY + y;
      const center = map.project(map.getCenter());
      focus = map.unproject(L.point(center.x + drag.dx, center.y + drag.dy));
      pan.move(focus);
      draw();
    }
    function end(event) {
      if (!drag || (event && drag.id !== event.pointerId)) return;
      if (event?.type === "lostpointercapture" && event.target !== host) return;
      const moved = drag.moving;
      drag = null;
      if (moved) pan.end();
    }
    const options = { signal: events.signal, capture: true };
    host.addEventListener("pointerdown", down, options);
    host.addEventListener("pointermove", move, options);
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
      host.addEventListener(type, end, options);
    host.addEventListener("click", event => {
      if (blockClick || (painting() && shell.classList.contains("is-expanded"))) {
        event.preventDefault();
        event.stopImmediatePropagation();
        blockClick = false;
      }
    }, options);

    function stop() {
      events.abort();
      end();
      svg.remove();
      shell.classList.remove("has-camera");
    }
    return { update, draw, stop };
  }

  const api = { create, cone, indicator };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereFieldMap = api;
})();
