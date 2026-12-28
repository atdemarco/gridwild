/* global window,navigator,caches */
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createPilot } = require("./pilot-server");
process.chdir(__dirname);
async function run() {
  const live = process.argv.includes("--live");
  const native = process.argv.includes("--native");
  assert.ok(!(native && live), "Native tests must use local assets");
  const server = live
    ? null
    : createPilot(native ? "../../native/android/app/src/main/assets/public" : undefined);
  const requests = [];
  if (server) {
    server.on("request", (req) => requests.push(req.url));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  }
  const origin = live ? "https://www.gridwild.com" : "http://127.0.0.1:" + server.address().port;
  let browser, page;
  try {
    browser = await chromium.launch({
      executablePath:
        process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      headless: true,
      args: live ? [] : ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]
    });
    const context = await browser.newContext({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 }
    });
    if (native) {
      // Serve just the packaged files on loopback, simulating a new offline WebView.
      await context.addInitScript(() => {
        window.Capacitor = { isNativePlatform: () => true };
        Object.defineProperty(navigator, "onLine", { value: false });
        Object.defineProperty(navigator, "serviceWorker", { value: undefined });
      });
    }
    if (live) {
      // Fresh guest browser. Allow only public static GETs while connected.
      await context.route("**/*", (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (
          request.method() !== "GET" ||
          url.origin !== origin ||
          url.pathname.startsWith("/.netlify/")
        )
          return route.abort();
        requests.push(url.pathname + url.search);
        return route.continue();
      });
    }
    async function open() {
      page = await context.newPage();
      await page.addInitScript(() => window.localStorage.setItem("gw_onboarded_v1", "1"));
      page.setDefaultTimeout(live ? 65000 : 14000);
      page.on("pageerror", (e) => console.error(e.message.slice(0, 140)));
      page.on("console", (msg) => {
        if (/integrity|wasm|worker|photo-id/i.test(msg.text()))
          console.log(msg.text().slice(0, 140));
      });
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        () =>
          (window.Capacitor?.isNativePlatform?.() || navigator.serviceWorker?.controller) &&
          window.GridWildObservationEditor &&
          window.GridWildQuests?.openQuestConfirmDialog
      );
    }
    const click = (name) => page.getByRole("button", { name, exact: true }).click();
    const manual = () => page.locator("#gwObsKingdom").inputValue();
    const edit = async () => {
      await page.evaluate(() => window.GridWildObservationEditor.open("pilot"));
      await page.locator("#gwObsDetailsTab").click();
    };
    const checkWeakSuggestion = async () => {
      await page.locator("#gwObsPhotoTab").click();
      await page.locator('[data-photo-id="test1"]').click();
      await page.locator("#gwObsDetailsTab").click();
      assert.equal(await manual(), "Plantae");
      await click("Suggest ID");
      const box = page.locator(".gw-photo-id");
      await box.getByText(/Low confidence — please verify/).waitFor({ timeout: 45000 });
      const guess = await box.locator("strong").innerText();
      assert.match(guess, /^Possibly Other animals · [1-5]?\d%$/);
      assert.equal(await box.getByRole("button", { name: /^Use / }).count(), 0);
      assert.equal(await manual(), "Plantae");
      await click("Dismiss");
      assert.equal(await manual(), "Plantae");
      console.log("Weak suggestion preserved the manual selection", guess);
    };
    await open();
    const images = ["5.jpg", "3.jpg", "0.jpg"].map(
      (file) =>
        "data:image/" +
        (file.endsWith("jpg") ? "jpeg" : "png") +
        ";base64," +
        fs.readFileSync("data/" + file).toString("base64")
    );
    await page.evaluate(async (urls) => {
      const d = {
        id: "pilot",
        status: "draft",
        editorSavedAt: new Date().toISOString(),
        observedAt: new Date().toISOString(),
        notes: "Field test",
        suggestedId: { kingdom: "Fungi" },
        primaryPhotoId: "test0",
        photos: urls.map((dataUrl, i) => ({ id: "test" + i, name: "test", dataUrl })),
        handoff: { status: "not_sent", inatObservationId: null }
      };
      await window.GridWildDraftObservations.saveDrafts([d], { mirror: false });
    }, images);
    await edit();
    const downloads = () => requests.filter((u) => u.startsWith("/assets/offline-id/"));
    assert.equal(downloads().length, 0);
    if (native) {
      assert.equal(await page.evaluate(() => navigator.onLine), false);
      await page.locator("#gwObsPhotoTab").click();
      await page.locator('[data-photo-id="test2"]').click();
      await page.locator("#gwObsDetailsTab").click();
      await click("Suggest ID");
      await page.getByText("Use Plants", { exact: true }).waitFor({ timeout: 45000 });
      assert.equal(await manual(), "Fungi");
      await click("Use Plants");
      assert.equal(await manual(), "Plantae");
      await checkWeakSuggestion();
      assert.equal(await page.getByText("Remove model", { exact: true }).count(), 0);
      assert.ok(downloads().some((url) => url.endsWith("/vision.tflite")));
      assert.ok(downloads().every((url) => !url.includes("?install=")));
      assert.equal(await page.evaluate(() => caches.has("gw-photo-id-v1")), false);
      console.log("Packaged offline plant suggestion and manual acceptance passed", downloads());
      return;
    }
    await click("Suggest ID");
    await click("Not now");
    assert.equal(downloads().length, 0);
    if (!live) {
      const modelRoute = "**/vision.tflite?install=1";
      let release;
      const delay = new Promise((resolve) => {
        release = resolve;
      });
      await page.route(
        modelRoute,
        async (route) => {
          await delay;
          await route.abort();
        },
        { times: 1 }
      );
      await click("Suggest ID");
      await click("Download & suggest");
      await page.getByText("Downloading file 7 of 7…").waitFor();
      await page.locator(".gw-photo-id").getByText("Cancel", { exact: true }).click();
      release();
      await page.route(modelRoute, (route) => route.fulfill({ body: "incomplete" }), { times: 1 });
      await click("Suggest ID");
      await click("Download & suggest");
      await page.getByText(/Download interrupted/).waitFor();
      assert.equal(await manual(), "Fungi");
      await page.locator(".gw-photo-id").getByText("Retry").click();
    } else await click("Suggest ID");
    await click("Download & suggest");
    await page.getByText("Use Mammals", { exact: true }).waitFor({ timeout: 45000 });
    assert.equal(await page.locator(".gw-photo-id strong").count(), 0);
    assert.equal(await manual(), "Fungi");
    assert.equal(downloads().filter((url) => url.includes("?install=1")).length, 7);
    console.log("Opt-in pack, manual choice preserved", downloads());
    fs.mkdirSync("results", { recursive: true });
    await page.screenshot({ path: "results/pilot.png" });
    await click("Dismiss");
    assert.equal(await manual(), "Fungi");
    await page.close();
    await context.setOffline(true);
    if (server) await new Promise((resolve) => server.close(resolve));
    await open();
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    await edit();
    await click("Suggest ID");
    await page.locator(".gw-photo-id").getByText("Cancel", { exact: true }).click();
    assert.equal(await manual(), "Fungi");
    await click("Suggest ID");
    await page.locator("#gwObsKingdom").selectOption("Plantae");
    await checkWeakSuggestion();
    console.log(
      "Offline restart, cancel, manual override, second photo and uncertain result passed"
    );
    await page.locator("#gwObsPhotoTab").click();
    await page.locator('[data-photo-id="test2"]').click();
    await page.locator("#gwObsDetailsTab").click();
    await page.locator("#gwObsKingdom").selectOption("Unknown");
    await click("Suggest ID");
    await page.getByText("Tentative", { exact: true }).waitFor({ timeout: 45000 });
    assert.equal(await manual(), "Unknown");
    await page.screenshot({ path: "results/tentative.png" });
    await click("Dismiss");
    assert.equal(await manual(), "Unknown");
    await click("Suggest ID");
    await page.getByText("Tentative", { exact: true }).waitFor({ timeout: 45000 });
    await click("Use Plants");
    assert.equal(await manual(), "Plantae");
    assert.equal(await page.locator(".gw-photo-id strong").count(), 0);
    console.log("Offline tentative Plants, dismissal and explicit acceptance passed");
    await page.locator("#gwObsPhotoTab").click();
    await page.locator('[data-photo-id="test0"]').click();
    await page.locator('[data-photo-tool="lighter"]').click();
    await page.locator("#gwObsDetailsTab").click();
    await click("Suggest ID");
    await page.getByText("Use Mammals", { exact: true }).waitFor({ timeout: 45000 });
    assert.equal(await manual(), "Plantae");
    console.log(await page.locator(".gw-photo-id [role=status]").innerText());
    await click("Use Mammals");
    assert.equal(await manual(), "Mammalia");
    await click("Remove model");
    await page
      .locator(".gw-quest-confirm-modal")
      .getByText("Remove model", { exact: true })
      .click();
    await page.waitForFunction(async () => !(await caches.has("gw-photo-id-v1")));
    await click("Suggest ID");
    await page.getByText(/Connect once/).waitFor();
    await page.locator("#gwObsSaveBtn").click();
    await page.locator("#gwObsEditorCard").waitFor({ state: "detached" });
    const saved = await page.evaluate(() => window.GridWildDraftObservations.getDraft("pilot"));
    assert.equal(saved.suggestedId.kingdom, "Mammalia");
    assert.equal(saved.photos.length, images.length + 1);
    assert.equal(saved.notes, "Field test");
    console.log("Edited photo, explicit acceptance, removal and offline save passed");
  } catch (e) {
    if (page && !page.isClosed())
      console.log((await page.locator("body").innerText()).slice(-440), downloadsForDebug());
    function downloadsForDebug() {
      return requests.filter((s) => s.includes("offline-id"));
    }
    throw e;
  } finally {
    await browser?.close();
    if (server?.listening) server.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
