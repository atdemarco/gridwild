/* global window, HTMLCanvasElement */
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
    console.log(query || "Default", accelerated ? "WebGL" : "SVG", "in Here and full screen");
  }
};
