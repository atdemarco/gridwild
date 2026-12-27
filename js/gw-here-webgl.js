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
    uniform vec4 air;      // haze color and inverse reach, zero when disabled
    out vec2 uv;
    out vec4 fill;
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
      // Apply aerial perspective only to coarse ground, never to lens tiles.
      // Interpolate across vertices to avoid stepping at tile boundaries.
      if (tile.w < 0. && air.w > 0.) {
        float haze = .93 * smoothstep(.26, 1., length(p)*air.w);
        fill.rgb = mix(rgba.rgb, air.rgb * rgba.a, haze);
      }
      selection = tile.w;
    }`;

  // Optional local comparison. Only the walking simulator supplies materials.
  const study = typeof window !== "undefined" && ["localhost","127.0.0.1"].includes(window.location?.hostname)
    && window.GridWildHeatStudy;
  const tiles = typeof window !== "undefined" && !study && window.GridWildHereIlluminated;
  const fragment = `#version 300 es
    precision highp float;
    in vec2 uv;
    in vec4 fill;
    flat in float selection;
    uniform float pixels;
    out vec4 color;
    ${study?.shader || ""}
    ${tiles?.shader || ""}
    void main() {
      vec2 footprint = max(fwidth(uv),vec2(0.00001));
      vec2 distancePx = min(uv,1.-uv)/footprint;
      ${study ? "if (selection >= 2. && material > 0) {color = sampleHeat(distancePx,selection-2.); return;}" : ""}
      float width = selection == 1. ? 1.2 : 0.35;
      float border = clamp(width * pixels + 0.5 - min(distancePx.x,distancePx.y),0.,1.);
      vec4 ink = selection == 1. ? vec4(1.,0.906,0.639,1.) : vec4(1.,1.,1.,selection < 0. ? 0.08 : 0.14);
      float a = border * ink.a;
      color = vec4(ink.rgb * a, a) + fill * (1.-a);
      ${tiles ? "if (selection >= 2.) color = illuminatedHeat(color,footprint,selection-2.);" : ""}
    }`;

  const rgb = landscape.rgb;

  const stride = 12;
  // One 48-byte instance per quad, including all four DEM corner heights.
  // Subtract the camera anchor before converting large grid indices to float32.
  function geometry(world, shareGround = false) {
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
    function quad(x, y, size, selected, lift, left = false, previousRow = 0) {
      data[pos++] = x - origin.ix;
      data[pos++] = y - origin.iy;
      data[pos++] = size;
      data[pos++] = selected;
      // The coarse apron is a regular lattice. Copy shared heights from
      // adjacent instances in this upload. Inset heat squares never touch.
      const west = pos - stride, south = pos - previousRow;
      data[pos] = previousRow ? data[south + 2] : left ? data[west + 1] : elevation.zAt(x, y) + lift;
      data[pos + 1] = previousRow ? data[south + 3] : elevation.zAt(x + size, y) + lift;
      data[pos + 2] = left ? data[west + 3] : elevation.zAt(x, y + size) + lift;
      data[pos + 3] = elevation.zAt(x + size, y + size) + lift;
      pos += 4;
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
    let previousRow = 0;
    for (let y = Math.floor(b.minIy / step - 1) * step; y < b.maxIy + 1 + step; y += step) {
      const start = pos;
      for (let x = Math.floor(b.minIx / step - 1) * step; x < b.maxIx + 1 + step; x += step) {
        quad(x, y, step, -1, -0.16, shareGround && pos > start, previousRow);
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
      if (shareGround) previousRow = pos - start;
    }
    const ground = pos / stride;
    for (const item of cells) {
      const style = svg.terrainStyle(item, world);
      const finish = study || (world.illuminated && world.heatLight && !style.fogAlpha);
      const sample = finish && item.heat.heatVisible && Number.isFinite(item.heat.fillOpacity)
        ? 2 + item.heat.fillOpacity : 0;
      quad(item.ix + 0.04, item.iy + 0.04, 0.92, style.selected ? 1 : sample, 0);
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

  function programFor(gl, vs = vertex, fs = fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs]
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
    const air = gl.getUniformLocation(program, "air");
    const pixels = gl.getUniformLocation(program, "pixels");
    const material = study && gl.getUniformLocation(program, "material");
    const tileNight = tiles && gl.getUniformLocation(program, "tileNight");
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }
    let horizon, retainedElevation, retainedCells = null,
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
      horizon?.dispose();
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
      if (view.gpuHorizon && world.distance && window.GridWildHereHorizon && horizon !== null) {
        try {
          horizon ||= window.GridWildHereHorizon.create(gl, programFor, rgb);
          horizon.begin(world.distance.limits);
          layer.horizon = horizon;
        } catch (error) {
          console.warn("Here kept SVG distance rendering", error);
          horizon = null;
        }
      }
      const overlay = svg.render(world, view, layer);
      const { sinHeading, cosHeading, sinPitch, cosPitch, focal, targetScreenY, cameraDepth } =
        layer.camera;
      // Avoid a synchronous layout read after the HUD and Field Map update.
      // A resize rebuilds the scene. Remeasure on host, scene, aspect or DPR changes.
      // Scale only the terrain buffer. SVG labels, markers and hit testing
      // stay in their usual coordinates at the screen's native resolution.
      const dpr = view.batterySaver ? Math.min(1, window.devicePixelRatio || 1) : window.devicePixelRatio;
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
      if (material) gl.uniform1i(material, study.index);
      if (tileNight) gl.uniform1f(tileNight, tiles.night(world.sky));
      if (layer.aerial) gl.uniform4fv(air, layer.aerial);
      else gl.uniform4f(air, 0, 0, 0, 0);
      if (retainedCells !== world.cells || retainedElevation !== world.elevation.zAt) {
        const mesh = geometry(world, view.cullOffscreen);
        ground = mesh.ground;
        gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
        if (gl.getError() !== gl.NO_ERROR) throw new Error("Here terrain upload failed");
        retainedCells = world.cells;
        retainedElevation = world.elevation.zAt;
        canvas.dataset.cells = String(retainedCells.length);
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      batch(0, ground);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      batch(ground, retainedCells.length);
      layer.horizon?.draw(w, h, scale, program, buffer);
      if (!view.optimizeCamera || lastSky !== layer.background) {
        back.innerHTML = layer.background;
        lastSky = layer.background;
      }
      front.innerHTML = overlay;
      if (layer.pickRoads) front.firstElementChild.gwPickRoads = layer.pickRoads;
    }
    return { draw, dispose };
  }

  const api = { create, geometry, resolution };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereWebGL = api;
})();
