const assert = require("node:assert/strict");

module.exports = async function checkVisibility(page, site) {
  const result = await page.evaluate(async () => {
    const { world, view } = window.GridWildHerePanel.getVistaScene();
    if (!view.cullOffscreen || !view.retainGeometry) throw Error("Expected full-screen visibility checks");
    function terrain(shared) {
      let calls = 0;
      const elevation = { ...world.elevation, zAt(x, y) {
        calls++;
        return world.elevation.zAt(x, y);
      } };
      const { ground, data } = window.GridWildHereWebGL.geometry({ ...world, elevation }, shared);
      return { ground, bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        groundSamples: calls - 4 * world.cells.length };
    }
    const original = terrain(false), shared = terrain(true);
    if (original.ground !== shared.ground || original.bytes.length !== shared.bytes.length ||
        !original.bytes.every((byte, i) => byte === shared.bytes[i])) throw Error("Terrain buffer changed");
    if (shared.groundSamples >= original.groundSamples) throw Error("No ground samples saved");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-3000px;top:0;width:390px;height:844px;visibility:hidden";
    document.body.append(host);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const serializer = new XMLSerializer();
    async function pixels(src) {
      const img = new Image();
      const url = URL.createObjectURL(new Blob([src], { type: "image/svg+xml" }));
      try {
        img.src = url;
        await img.decode();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        return new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
      } finally { URL.revokeObjectURL(url); }
    }
    function snapshot(pose) {
      const root = host.firstElementChild;
      root.setAttribute("width", canvas.width);
      root.setAttribute("height", canvas.height);
      for (const use of root.querySelectorAll("use")) {
        const name = use.getAttribute("href");
        if (name?.startsWith("#gwCrown") && !root.querySelector(name)) throw Error("Missing " + name);
      }
      const hits = [...root.querySelectorAll("[data-pick]")].filter(group => {
        const b = group.getBBox();
        return b.x < pose.w + 4 && b.y < pose.h + 4 && b.x + b.width > -4 && b.y + b.height > -4;
      }).map(group => group.dataset.pick);
      return { xml: serializer.serializeToString(root), nodes: root.querySelectorAll("*").length, hits };
    }
    const totals = { oldNodes: 0, newNodes: 0, targets: 0 };
    const changes = [];
    const times = [[], []];
    const poses = 36;
    for (let i = 0; i < poses; i++) {
      const wide = i >= 18;
      const pose = { ...view, headingDeg: (i * 60 + (wide ? 25 : 0)) % 360,
        zoom: [1, .42, 1.6][Math.floor(i % 18 / 6)],
        ...(wide ? { w: view.h, h: view.w, pitchDeg: 48, fovDeg: 103 } : {}) };
      canvas.width = Math.round(1.5 * pose.w);
      canvas.height = Math.round(1.5 * pose.h);
      const input = { ...world, detail: { ...world.detail, lightweightMotion: i % 3 !== 1 } };
      const frames = [];
      for (const mode of i % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now();
        host.innerHTML = window.GridWildHereSvg.render(input, { ...pose, cullOffscreen: !!mode }, {});
        times[mode].push(performance.now() - start);
        frames[mode] = snapshot(pose);
      }
      const [before, after] = frames;
      totals.oldNodes += before.nodes;
      totals.newNodes += after.nodes;
      totals.targets += after.hits.length;
      if (before.hits.join() !== after.hits.join()) throw Error("Tap targets changed at pose " + i);
      const a = await pixels(before.xml), b = await pixels(after.xml);
      let changed = 0;
      for (let j = 0; j < a.length; j++) if (a[j] !== b[j]) changed++;
      if (changed) {
        let max = 0, first;
        const colors = new Uint8Array(a.buffer), other = new Uint8Array(b.buffer);
        for (let k = 0; k < colors.length; k++) if (colors[k] !== other[k]) {
          max = Math.max(max, Math.abs(colors[k] - other[k]));
          first ??= [Math.floor(k/4) % canvas.width, Math.floor(k/4/canvas.width)];
        }
        const count = (row, token) => row.xml.split(token).length;
        const removed = ['data-surface=', 'data-layer="buildings"', 'id="gwCrown'].map(k => count(before,k) - count(after,k));
        changes.push({ i, changed, max, first, removed });
      }
    }
    host.remove();
    const mean = n => Math.round(n / poses);
    return { poses, available: world.buildings.length, changes,
      groundSamples: [original.groundSamples, shared.groundSamples],
      medianMs: times.map(row => +row.sort((a,b) => a-b)[poses/2].toFixed(1)),
      ...Object.fromEntries(Object.entries(totals).map(([k,v]) => [k,mean(v)])) };
  });
  console.log(site, result);
  assert.deepEqual(result.changes, [], "Foreground pixels changed at " + site);
  assert(result.targets > 0 && result.newNodes <= result.oldNodes);
  return { site, ...result };
};
