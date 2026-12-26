// Exercise the real HUD and its lazy wheel buttons in a disposable local profile.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const app = require("./test-offline-browser");

async function run() {
  await app.start();
  try {
    await app.launch();
    await app.openTab();
    const { evaluate, rpc, errors } = app.tab;
    const click = (id) => evaluate(`document.getElementById("${id}").click()`);
    const size = (width, height) =>
      rpc("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 1000
      });
    await rpc("Page.navigate", { url: app.origin + "/" });
    await app.waitFor(
      "!!document.getElementById('gwReplayTourBtn')?.onclick && !!document.getElementById('gwHudViewSwitch')"
    );
    for (const [w, h, three] of [
      [390, 844, false],
      [844, 390, true],
      [1366, 768, false],
      [320, 568, false]
    ]) {
      await size(w, h);
      if ((await evaluate("GridWildHerePanel.isImmersed()")) !== three)
        await click("gwHudViewSwitch");
      await app.waitFor(`GridWildHerePanel.isImmersed() === ${three}`);
      await click("legendPill");
      await click("gwReplayTourBtn");
      await app.waitFor("!!document.querySelector('.gw-tour-layer[open]')");
      await new Promise((resolve) => setTimeout(resolve, 350));
      assert.equal(await evaluate("GridWildSheets.getOpen()"), null);
      const seen = new Set();
      while (await evaluate("!!document.querySelector('.gw-tour-layer')")) {
        const result = await evaluate(`(() => {
          const spot = document.querySelector(".gw-tour-spotlight");
          const selector = spot.dataset.target, el = document.querySelector(selector);
          const rect = el.getBoundingClientRect(), ring = spot.getBoundingClientRect();
          const card = document.querySelector(".gw-tour-card").getBoundingClientRect();
          const content = document.querySelector(".gw-tour-content");
          return {
            selector,
            centered: !el.matches(".gw-tool-wheel > button") || el.classList.contains("is-centered"),
            inside: rect.left >= ring.left-2 && rect.right <= ring.right+2 &&
              rect.top >= ring.top-2 && rect.bottom <= ring.bottom+2,
            fits: card.top >= 0 && card.bottom <= innerHeight && card.left >= 0 &&
              card.right <= innerWidth && content.scrollWidth <= content.clientWidth + 1 &&
              content.scrollHeight <= content.clientHeight + 1,
            clear: card.left >= ring.right || card.right <= ring.left ||
              card.top >= ring.bottom || card.bottom <= ring.top,
            rect: rect.toJSON(), card: card.toJSON()
          };
        })()`);
        const { selector, centered, inside, fits, clear } = result;
        if (
          process.env.GW_SCREENSHOTS &&
          ["#legendPill", "#gwOverviewShell", "#gwHudCompactLegend", "#btnCamera"].includes(
            selector
          )
        ) {
          const shot = await rpc("Page.captureScreenshot", { format: "png" });
          fs.writeFileSync(
            `.netlify/tour-${w}-${selector.slice(1)}.png`,
            Buffer.from(shot.data, "base64")
          );
        }
        assert.ok(
          !seen.has(selector) && centered && inside && fits && clear,
          w + " " + JSON.stringify(result)
        );
        seen.add(selector);
        if (seen.size === 2) {
          await click("gwTourBack");
          assert.equal(
            await evaluate("document.querySelector('.gw-tour-spotlight').dataset.target"),
            "#gwHudCompactLegend"
          );
          await click("gwTourNext");
        }
        await click("gwTourNext");
      }
      for (const id of [
        "#gwHudViewSwitch",
        "#gwVistas",
        "#gwHudSelectTool",
        "#gwFieldGuideBookBtn",
        "#gwOverviewShell",
        "#gwConnectionButton",
        "#btnQuest"
      ])
        assert.ok(seen.has(id), id);
      assert.equal(await evaluate("!!document.querySelector('#gwBeginQuest')"), false);
      assert.equal(await evaluate("GridWildHerePanel.isImmersed()"), three);
      console.log(w, h, three ? "3D" : "2D", seen.size, "targets aligned");
    }
    await evaluate("GridWildOnboarding.reset()");
    for (let n = 0; n < 8 && (await evaluate("!!document.querySelector('#gwOnboardNext')")); n++)
      await click("gwOnboardNext");
    await click("gwTourSkip");
    assert.equal(await evaluate("!!document.querySelector('#gwBeginQuest')"), true);
    assert.deepEqual(errors, []);
    console.log("First-run handoff preserved");
  } finally {
    await app.closeBrowser();
    app.server.closeAllConnections();
    app.server.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
