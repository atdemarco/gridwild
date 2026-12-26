// Run the real app with controlled GPS timing in a disposable mobile Chrome profile.
const assert = require("node:assert/strict");
const app = require("./test-offline-browser");

async function checkBoot(name, follow, query, test) {
  const targetId = await app.openTab();
  const { rpc, evaluate, errors, socket } = app.tab;
  try {
    await rpc("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        localStorage.setItem("gw_ui_state", JSON.stringify({lockToLocation: ${follow}}));
        navigator.geolocation.getCurrentPosition = (success, error) => {
          window.onceFix = success;
          window.denyFix = () => error({code:1, message:"Permission denied"});
        };
        navigator.geolocation.watchPosition = success => {
          window.watchFix = success;
          return 1;
        };
        window.fix = (callback, latitude = 38.9) => callback({
          coords: { latitude, longitude: -77.03, accuracy: 8 }, timestamp: Date.now()
        });
      `
    });
    await rpc("Page.navigate", { url: app.origin + "/" + query });
    await app.waitFor('window.watchFix && window.onceFix && document.readyState !== "loading"');
    const center = async (lat, lng, locked) => {
      const result = await evaluate(`[
        map.getCenter().distanceTo([${lat}, ${lng}]) < 1,
        window.__gwState.lockToLocation,
        document.querySelector("#toggleLockLocation").checked,
        JSON.parse(localStorage.getItem("gw_ui_state")).lockToLocation
      ]`);
      assert.deepEqual(result, [true, locked, locked, follow], name);
    };
    await test(evaluate, center);
    assert.deepEqual(errors, []);
    console.log("Passed", name);
  } finally {
    socket.close();
    await app.browser.rpc("Target.closeTarget", { targetId });
  }
}

async function main() {
  await app.start();
  try {
    await app.launch();
    await checkBoot("Follow off centers only once", false, "", async (run, center) => {
      await run("fix(watchFix); fix(onceFix, 38.91); fix(watchFix, 38.92)");
      await center(38.9, -77.03, false);
    });
    await checkBoot("Follow on still tracks movement", true, "", async (run, center) => {
      await run("fix(onceFix)");
      await center(38.9, -77.03, true);
      await app.waitFor("Date.now() >= (window.__gwState.lockViewAnimationUntil || 0)");
      await run("fix(watchFix, 38.91)");
      await center(38.91, -77.03, true);
    });
    await checkBoot(
      "Shared location wins",
      true,
      "?gwLat=40&gwLng=-75&gwZoom=18",
      async (run, center) => {
        await run("fix(onceFix); fix(watchFix)");
        await center(40, -75, false);
      }
    );
    await checkBoot("Manual pan wins", false, "", async (run, center) => {
      await run("map.panTo([40,-75], { animate:false }); fix(onceFix); fix(watchFix)");
      await center(40, -75, false);
    });
    await checkBoot("Fallback until a fix is available", false, "", async (run, center) => {
      await run("denyFix()");
      await center(38.911325, -77.076678, false);
      await run("fix(watchFix)");
      await center(38.9, -77.03, false);
    });
  } finally {
    await app.closeBrowser();
    app.server.closeAllConnections();
    app.server.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
