// Optional full-screen experiment. One instanced screen-space pass in the
// terrain context, using the distance renderer's projection and draw budgets.
(() => {
  "use strict";
  const vertex = `#version 300 es
    layout(location=0) in vec4 ab;
    layout(location=1) in vec4 cd;
    layout(location=2) in vec4 color;
    uniform vec2 size;
    uniform float pixel;
    out vec2 local;
    flat out vec2 segment;
    flat out vec4 ink;
    void main() {
      int i = gl_VertexID;
      vec2 uv = vec2(float(i & 1), float(i >> 1));
      vec2 p;
      segment = vec2(0.);
      if (color.a < 0.) {
        vec2 v = ab.zw - ab.xy;
        float len = max(length(v), .0001);
        vec2 axis = v / len;
        float pad = cd.x + pixel;
        local = uv * vec2(len + 2.*pad, 2.*pad) - pad;
        p = ab.xy + local.x * axis + local.y * vec2(-axis.y, axis.x);
        segment = vec2(len, cd.x);
      } else {
        p = i == 0 ? ab.xy : i == 1 ? ab.zw : i == 2 ? cd.zw : cd.xy;
        local = uv;
      }
      ink = vec4(color.rgb, abs(color.a));
      gl_Position = vec4((2.*p/size - 1.) * vec2(1.,-1.), 0., 1.);
    }`;
  const fragment = `#version 300 es
    precision highp float;
    in vec2 local;
    flat in vec2 segment;
    flat in vec4 ink;
    uniform float pixel;
    out vec4 result;
    void main() {
      float alpha = ink.a;
      if (segment.y > 0.) {
        vec2 delta = local - vec2(clamp(local.x, 0., segment.x), 0.);
        alpha *= clamp(.5 + (segment.y - length(delta))/pixel, 0., 1.);
      }
      result = vec4(ink.rgb * alpha, alpha);
    }`;

  function create(gl, compile, rgb) {
    const program = compile(gl, vertex, fragment);
    const size = gl.getUniformLocation(program, "size"), pixel = gl.getUniformLocation(program, "pixel");
    const vao = gl.createVertexArray(), buffer = gl.createBuffer();
    const colors = new Map();
    let data = new Float32Array(0), pos = 0;
    function begin(limits) {
      const capacity = (limits.heatLimit * 2 + limits.lineLimit) * 12;
      if (data.length < capacity) data = new Float32Array(capacity);
      pos = 0;
      colors.clear();
    }
    function paint(css, alpha) {
      if (!colors.has(css)) colors.set(css, rgb(css));
      const c = colors.get(css);
      data[pos++] = c[0] / 255;
      data[pos++] = c[1] / 255;
      data[pos++] = c[2] / 255;
      data[pos++] = alpha;
    }
    function pair(a,b) {
      data[pos++] = a.x;
      data[pos++] = a.y;
      data[pos++] = b.x;
      data[pos++] = b.y;
    }
    function heat(a,b,c,d,css,alpha) {
      pair(a,b);
      pair(c,d);
      paint(css, alpha);
    }
    function line(a,b,width,css,alpha) {
      pair(a,b);
      data[pos++] = width / 2;
      pos += 3;
      paint(css, -alpha);
    }
    function draw(w, h, scale, terrain, terrainBuffer) {
      if (!pos) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.disable(gl.DEPTH_TEST);
      try {
        gl.uniform2f(size, w, h);
        gl.uniform1f(pixel, 1 / scale);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW, 0, pos);
        for (let i = 0; i < 3; i++) {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, 16*i);
          gl.vertexAttribDivisor(i, 1);
        }
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, pos/12);
      } finally {
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, terrainBuffer);
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(terrain);
      }
    }
    function dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    }
    return { begin, heat, line, draw, dispose };
  }
  window.GridWildHereHorizon = { create };
})();
