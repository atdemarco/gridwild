// Default Here terrain backend. One retained WebGL2 canvas, no animation loop.
// The sky and interactive overlays share the original SVG camera and styling.
/* global module, require */
(function () {
  const svg =
    typeof module !== "undefined" && module.exports
      ? require("./gw-here-svg")
      : window.GridWildHereSvg;
  const landscape =
    typeof module !== "undefined" && module.exports
      ? require("./gw-here-landscape")
      : window.GridWildHereLandscape;

  const vertex = `#version 300 es
    layout(location=0) in vec4 tile; // local xy, span, selection
    layout(location=1) in vec4 heights;
    layout(location=2) in vec4 rgba;
    uniform vec4 rotation; // sin/cos of heading and pitch
    uniform vec2 offset;   // fractional camera movement relative to retained grid
    uniform vec4 camera;   // x/y focal scales, horizon, camera distance
    out vec2 uv;
    flat out vec4 fill;
    flat out float selection;
    void main() {
      int i = gl_VertexID;
      uv = vec2(float(i & 1), float(i >> 1));
      vec2 p = tile.xy + tile.z * uv + offset;
      float z = heights[i];
      float rightward = dot(p,vec2(rotation.y,-rotation.x));
      float forward = dot(p,rotation.xy);
      float depth = max(1.15,camera.w + forward * rotation.w * 0.62 - z * rotation.z * 0.5);
      float lift = forward * rotation.z + z * rotation.w;
      gl_Position = vec4(rightward * camera.x, camera.z * depth + lift * camera.y, depth-2.,depth);
      fill = rgba;
      selection = tile.w;
    }`;

  const fragment = `#version 300 es
    precision highp float;
    in vec2 uv;
    flat in vec4 fill;
    flat in float selection;
    uniform float pixels;
    out vec4 color;
    void main() {
      vec2 distancePx = min(uv,1.-uv)/max(fwidth(uv),vec2(0.00001));
      float width = selection > 0. ? 1.2 : 0.35;
      float border = clamp(width * pixels + 0.5 - min(distancePx.x,distancePx.y),0.,1.);
      vec4 ink = selection > 0. ? vec4(1.,0.906,0.639,1.) : vec4(1.,1.,1.,selection < 0. ? 0.08 : 0.14);
      float a = border * ink.a;
      color = vec4(ink.rgb * a, a) + fill * (1.-a);
    }`;

  // Colors produced by GWLenses and the default map styles.
  function rgb(css) {
    if (css[0] === "#") {
      const hex =
        css.length === 4
          ? css
              .slice(1)
              .split("")
              .map((c) => c + c)
              .join("")
          : css.slice(1);
      const n = parseInt(hex, 16);
      return [n >> 16, (n >> 8) & 255, n & 255];
    }
    const parts = css
      .slice(css.indexOf("(") + 1, -1)
      .split(",")
      .map(parseFloat);
    if (!css.startsWith("hsl")) return parts;
    const [h, s, l] = parts;
    const light = l / 100,
      a = (s / 100) * Math.min(light, 1 - light);
    return [0, 8, 4].map((n) => {
      const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
      return 255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    });
  }

  const stride = 12;
  // One 48-byte instance per quad, including all four DEM corner heights.
  // Subtract the camera anchor before converting large grid indices to float32.
  function geometry(world) {
    const art = landscape.create(world.look, world.sky, 0, false, null, world.terrain, world.atmosphere);
    const { cells, groundBounds: b, cameraCell: origin, elevation, detail } = world;
    const span = Math.max(b.maxIx - b.minIx, b.maxIy - b.minIy) + 1;
    const step = Math.max(2, Math.ceil(span / 28));
    const data = new Float32Array((cells.length + 32 * 32) * stride);
    const colors = new Map();
    function tint(css) {
      if (!colors.has(css)) colors.set(css, rgb(css));
      return colors.get(css);
    }
    let pos = 0;
    function quad(x, y, size, selected, lift) {
      data[pos++] = x - origin.ix;
      data[pos++] = y - origin.iy;
      data[pos++] = size;
      data[pos++] = selected;
      data[pos++] = elevation.zAt(x, y) + lift;
      data[pos++] = elevation.zAt(x + size, y) + lift;
      data[pos++] = elevation.zAt(x, y + size) + lift;
      data[pos++] = elevation.zAt(x + size, y + size) + lift;
    }
    function paint([r, g, b], a) {
      data[pos++] = (r * a) / 255;
      data[pos++] = (g * a) / 255;
      data[pos++] = (b * a) / 255;
      data[pos++] = a;
    }
    function over([r, g, b], a) {
      data[pos - 4] = data[pos - 4] * (1 - a) + (r * a) / 255;
      data[pos - 3] = data[pos - 3] * (1 - a) + (g * a) / 255;
      data[pos - 2] = data[pos - 2] * (1 - a) + (b * a) / 255;
      data[pos - 1] = data[pos - 1] * (1 - a) + a;
    }
    for (let y = Math.floor(b.minIy / step - 1) * step; y < b.maxIy + 1 + step; y += step) {
      for (let x = Math.floor(b.minIx / step - 1) * step; x < b.maxIx + 1 + step; x += step) {
        quad(x, y, step, -1, -0.16);
        const distance = detail.distanceFromCamera(x + step / 2, y + step / 2);
        const near = Math.max(0, 1 - distance / Math.max(12, span * 0.62));
        const { rgb, alpha } = art.ground(
          x,
          y,
          step,
          data[pos - 4],
          data[pos - 3],
          data[pos - 2],
          data[pos - 1],
          near
        );
        paint(rgb, alpha);
      }
    }
    const ground = pos / stride;
    for (const item of cells) {
      const style = svg.terrainStyle(item, world);
      quad(item.ix + 0.04, item.iy + 0.04, 0.92, style.selected ? 1 : 0, 0);
      paint(tint(style.fill), style.alpha);
      const m = style.elevationDeltaM;
      if (m > 25) over([255, 232, 176], Math.min(0.14, m / 1800));
      if (m < -18) over([48, 96, 126], Math.min(0.12, -m / 900));
      if (style.landTint) {
        const land = tint(style.landTint);
        over(land, land[3]);
      }
      if (style.highlight) over([255, 255, 255], 0.05);
      if (style.fogAlpha) over([9, 12, 14], style.fogAlpha);
    }
    return { data: data.subarray(0, pos), ground };
  }

  function resolution(width, height, dpr) {
    // Limit fill cost on high-density phones, including landscape and tablets.
    const scale = Math.min(
      dpr || 1,
      1.5,
      Math.sqrt(1000000 / (width * height)),
      2048 / Math.max(width, height)
    );
    return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
  }

  function programFor(gl) {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment]
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const reason = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(reason || "Here shader failed to link");
    }
    return program;
  }

  function create(onLoss) {
    const root = document.createElement("div");
    root.className = "gw-here-webgl";
    const back = document.createElement("div"),
      canvas = document.createElement("canvas"),
      front = document.createElement("div");
    canvas.setAttribute("aria-hidden", "true");
    root.append(back, canvas, front);
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: true,
      stencil: false,
      powerPreference: "low-power",
      preserveDrawingBuffer: false
    });
    if (!gl) return null;
    const program = programFor(gl);
    const buffer = gl.createBuffer();
    const rotation = gl.getUniformLocation(program, "rotation");
    const offset = gl.getUniformLocation(program, "offset");
    const camera = gl.getUniformLocation(program, "camera");
    const pixels = gl.getUniformLocation(program, "pixels");
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }
    let retainedCells = null,
      surface = null,
      lastSky = null,
      ground = 0,
      controlsHtml = null,
      disposed = false;
    canvas.addEventListener("webglcontextlost", onLoss);
    function dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onLoss);
      retainedCells = null;
      surface = lastSky = null;
      root.remove();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    function batch(first, count) {
      if (!count) return;
      for (let i = 0; i < 3; i++)
        gl.vertexAttribPointer(i, 4, gl.FLOAT, false, stride * 4, first * stride * 4 + i * 16);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    function draw(host, scene, controls = "") {
      if (disposed || gl.isContextLost()) throw new Error("Here lost the WebGL context");
      if (root.parentNode !== host || controls !== controlsHtml) {
        surface = null;
        host.replaceChildren(root);
        if (controls) host.insertAdjacentHTML("beforeend", controls);
        controlsHtml = controls;
      }
      const { world, view } = scene;
      const { w, h } = view;
      const layer = {};
      const overlay = svg.render(world, view, layer);
      const { sinHeading, cosHeading, sinPitch, cosPitch, focal, targetScreenY, cameraDepth } =
        layer.camera;
      // Avoid a synchronous layout read after the HUD and Field Map update.
      // A resize rebuilds the scene. Remeasure on host, scene, aspect or DPR changes.
      const dpr = window.devicePixelRatio;
      if (!view.optimizeCamera || !surface || retainedCells !== world.cells ||
          surface.w !== w || surface.h !== h || surface.dpr !== dpr) {
        surface = { w, h, dpr, size: resolution(host.clientWidth || w, host.clientHeight || h, dpr) };
      }
      const [width, height] = surface.size;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      // Match SVG's centered, aspect-preserving viewBox in every panel shape.
      const scale = Math.min(width / w, height / h);
      const vw = Math.round(w * scale),
        vh = Math.round(h * scale);
      gl.viewport((width - vw) >> 1, (height - vh) >> 1, vw, vh);
      gl.uniform4f(rotation, sinHeading, cosHeading, sinPitch, cosPitch);
      gl.uniform2f(offset, layer.camera.offsetX, layer.camera.offsetY);
      gl.uniform4f(
        camera,
        (1.44 * focal) / w,
        (0.68 * focal) / h,
        1 - (2 * targetScreenY) / h,
        cameraDepth
      );
      gl.uniform1f(pixels, scale);
      if (retainedCells !== world.cells) {
        const mesh = geometry(world);
        ground = mesh.ground;
        gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
        if (gl.getError() !== gl.NO_ERROR) throw new Error("Here terrain upload failed");
        retainedCells = world.cells;
        canvas.dataset.cells = String(retainedCells.length);
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      batch(0, ground);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      batch(ground, retainedCells.length);
      if (!view.optimizeCamera || lastSky !== layer.background) {
        back.innerHTML = layer.background;
        lastSky = layer.background;
      }
      front.innerHTML = overlay;
    }
    return { draw, dispose };
  }

  const api = { create, geometry, resolution };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereWebGL = api;
})();
