/* global window, document, HTMLCanvasElement, getComputedStyle, requestAnimationFrame */
const assert = require("node:assert/strict");

// Use the real shell loader, including the optional terrain script's error path.
module.exports = async function checkRenderer(page, addr) {
  let requests = 0;
  let blockScript = false;
  await page.route("**/js/gw-here-webgl.js", (route) => {
    requests++;
    return blockScript ? route.abort() : route.continue();
  });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    window.terrainAttempts = 0;
    HTMLCanvasElement.prototype.getContext = function (type, ...options) {
      if (type === "webgl2" && this.parentElement?.classList.contains("gw-here-webgl")) {
        window.terrainAttempts++;
        if (window.location.search.includes("simulate=no-webgl")) return null;
      }
      return getContext.call(this, type, ...options);
    };
  });

  async function checkView(host, accelerated) {
    await page.waitForSelector(host + " [data-character]");
    assert.equal(await page.locator(host + " canvas").count(), accelerated ? 1 : 0);
    if (accelerated) {
      assert.ok(Number(await page.locator(host + " canvas").getAttribute("data-cells")) > 0);
    } else {
      await page.waitForSelector(host + ' [data-layer="terrain"] polygon', { state: "attached" });
    }
  }

  for (const [query, accelerated, scripts, attempts] of [
    ["", true, 1, 1],
    ["?here3d=svg", false, 0, 0],
    ["?simulate=no-webgl", false, 1, 1],
    ["?simulate=missing-script", false, 1, 0],
    ["?here3d=webgl", true, 1, 1]
  ]) {
    requests = 0;
    blockScript = query === "?simulate=missing-script";
    await page.goto(addr + "/" + query, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.GridWildHerePanel);
    assert.equal(requests, scripts, query);
    assert.equal(await page.evaluate(() => window.terrainAttempts), 0, "No context on the 2D HUD");
    await page.evaluate(() => window.GridWildHerePanel.open());
    await checkView("#gwHereMap.is-3d", accelerated);
    await page.evaluate(() => window.GridWildHerePanel.setImmersed(true));
    await checkView("#gwHereImmersiveViewport", accelerated);
    assert.equal(await page.evaluate(() => window.terrainAttempts), attempts, query);
    if (!query) {
      const full = "#gwHereImmersiveViewport";
      const map = page.locator("#map");
      assert.equal(await map.evaluate(el => getComputedStyle(el).visibility), "hidden");
      const input = await page.context().newCDPSession(page);
      const touch = (type, x) => input.send("Input.dispatchTouchEvent", {
        type, touchPoints: x ? [{ x, y: 425, id: 1 }] : []
      });
      await touch("touchStart", 110);
      await touch("touchMove", 210);
      const frames = await page.locator(full).evaluate(async host => {
        const canvas = host.querySelector("canvas");
        const extension = canvas.getContext("webgl2").getExtension("WEBGL_lose_context");
        if (!extension) throw new Error("Cannot simulate a graphics interruption");
        const ready = () => !!host.querySelector("[data-character]") &&
          !!host.querySelector('[data-layer="terrain"] polygon');
        return new Promise(resolve => {
          canvas.addEventListener("webglcontextlost", () => {
            const immediate = ready();
            requestAnimationFrame(() => resolve([immediate, ready()]));
          }, { once: true });
          extension.loseContext();
        });
      });
      assert.deepEqual(frames, [true, true], "Missing SVG scene on WebGL loss during orbit");
      await touch("touchEnd");
      await input.detach();
      await checkView(full, false);
      await page.evaluate(() => window.GridWildHerePanel.setImmersed(false));
      await map.waitFor({ state: "visible" });
      console.log("Touch orbit preserved the scene during context loss and restored the 2D map on exit");
    }
    console.log(query || "Default", accelerated ? "WebGL" : "SVG", "in Here and full screen");
  }
};
