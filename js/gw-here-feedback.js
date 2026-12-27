// One short-lived effect in the full-screen foreground. Camera draws replace
// the SVG, so reproject the tap and resume at the original elapsed time.
(function () {
  "use strict";
  function create() {
    if (!window.SVGElement?.prototype.animate) return null;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const enabled = () => !document.hidden && !reduced?.matches;
    let effect, extra, animations = [];

    function detach() {
      for (const animation of animations) animation.cancel();
      animations = [];
      extra?.remove();
      extra = null;
    }
    function clear() {
      detach();
      effect = null;
    }
    reduced?.addEventListener?.("change", clear);

    function begin(kind, duration, target, render) {
      clear();
      if (enabled()) effect = {kind, duration, target, render, queued:performance.now()};
    }

    function overlay(parent, tag) {
      const node = document.createElementNS(parent.namespaceURI, tag);
      node.setAttribute("pointer-events", "none");
      node.setAttribute("aria-hidden", "true");
      node.setAttribute("data-feedback", effect.kind);
      parent.append(node);
      extra = node;
      return node;
    }

    function play(node, frames, elapsed) {
      const animation = node.animate(frames, {
        id:"gw-" + effect.kind, duration:effect.duration, delay:-elapsed, easing:"ease-out"
      });
      animations.push(animation);
      // A detached foreground may finish later than its replacement.
      animation.onfinish = () => { if (animations[0] === animation) clear(); };
    }

    function ring(svg, scene, point, elapsed) {
      const {world, view} = scene;
      const camera = window.GridWildHereSvg.projection(world, view);
      const p = camera.project(point.ix, point.iy, point.z);
      const radius = Math.min(23, Math.max(13, p.scale * .45));
      const group = overlay(svg, "g");
      const tilt = Math.max(.3, camera.sinPitch * .52);
      group.setAttribute("transform", "translate("+p.x+" "+p.y+") scale(1 "+tilt+")");
      group.innerHTML = '<circle fill="#ffe294" fill-opacity=".18" stroke="#fff0b7" ' +
        'stroke-width="2" vector-effect="non-scaling-stroke" r="'+radius+'"/>';
      play(group.firstChild, [
        {transform:"scale(.24)",opacity:1},
        {transform:"scale(1)",opacity:0}
      ], elapsed);
    }

    function draw(host, scene) {
      if (!effect || effect.kind === "paint") return;
      const now = performance.now();
      const {kind, target, duration, queued, start} = effect;
      const elapsed = start == null ? 0 : now-start;
      if (!enabled() || elapsed >= duration || now-queued > 1500) return clear();
      const svg = host.querySelector('svg[role="img"]');
      if (!svg) return;
      if (effect.svg === svg) return;
      // Release the previous elements without resetting the animation clock.
      detach();
      if (effect.render) {
        if (!effect.render({svg, scene, kind, target, elapsed, overlay, play})) return clear();
      } else if (kind === "tap") {
        ring(svg, scene, target, elapsed);
      } else if (kind === "patch") {
        if (scene.view.interactive?.raisedId !== target) return clear();
        const index = scene.world.patches.findIndex(row => row.patch.id === target);
        const outline = svg.querySelector('[data-layer="patch-outline"][data-pick="patch:'+index+'"]');
        if (!outline) return;
        // Preserve the exact pick paths and the project or map palette.
        const [halo, edge] = outline.children;
        play(halo, [{opacity:.1},{opacity:1,stroke:"#fff1ae99",offset:.35},
          {opacity:1,stroke:halo.getAttribute("stroke")}], elapsed);
        play(edge, [{opacity:.28},{opacity:1,stroke:"#fffbe4",offset:.4},
          {opacity:1,stroke:edge.getAttribute("stroke")}], elapsed);
      } else {
        if (scene.view.interactive?.cell?.key !== target) return clear();
        const square = svg.querySelector('[data-layer="inspected-cell"]');
        if (!square) return;
        play(square, [
          {stroke:"#fffbe0",strokeWidth:3,fillOpacity:.49},
          {stroke:square.getAttribute("stroke"),strokeWidth:1.5,fillOpacity:.26}
        ], elapsed);
      }
      effect.svg = svg;
      effect.start ??= now;
    }

    function paint(layer, path, erase) {
      begin("paint", 290);
      if (!effect) return;
      const edge = overlay(layer, "path");
      edge.setAttribute("d", path);
      edge.setAttribute("fill", "none");
      edge.setAttribute("stroke", erase ? "#ffc2a3" : "#fffbe0");
      play(edge, [{strokeWidth:2.5,opacity:1},{strokeWidth:1,opacity:0}], 0);
    }

    return {
      draw, clear, paint, enabled,
      show(host, scene, kind, duration, target, render) {
        begin(kind, duration, target, render);
        draw(host, scene);
      },
      tap(host, scene, ground) {
        begin("tap", 320, ground);
        draw(host, scene);
      },
      inspect(key) { begin("square", 420, key); },
      raise(id) { begin("patch", 680, id); }
    };
  }
  window.GridWildHereFeedback = {create};
})();
