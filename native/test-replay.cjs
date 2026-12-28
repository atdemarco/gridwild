// Phone-width smoke test of the packaged UI. No live map or account access.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, "android/app/src/main/assets/public");
const origin = "https://www.gridwild.com";
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    page.setDefaultTimeout(18000);
    page.on("pageerror", (e) => console.log("App error", e.message.slice(0, 140)));
    page.on("console", (m) => {
      if (/Replay switched/.test(m.text())) console.log(m.text());
    });
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
      if (url.origin !== origin || !file.startsWith(root + path.sep) || !fs.existsSync(file))
        return route.abort();
      return route.fulfill({ path: file });
    });
    await page.addInitScript(() => {
      localStorage.setItem("gw_onboarded_v1", "1");
      localStorage.setItem("gwPlayerId", "player1");
      Object.defineProperty(navigator, "onLine", { get: () => false });
    });
    await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      await ensureGridWildPartyLoaded();
      const at = (s) => new Date(1700000000000 + s * 1000).toISOString();
      const route = [];
      for (let i = 0; i < 8; i++)
        for (const player_id of ["guest", "host"])
          route.push({
            player_id,
            lat: 38.91 + i / 10000,
            lng: player_id === "host" ? -77.04 : -77.03,
            created_at: at(i * 10)
          });
      const report = (window.fixture = {
        party: { id: "test", title: "Park loop", startsAt: at(0), endedAt: at(72), hostId: "host" },
        route,
        members: [
          { playerId: "host", displayName: "Adam" },
          { playerId: "guest", displayName: "Cain" }
        ],
        evidence: [12, 22, 46].map((t, i) => ({
          playerId: "host",
          draftId: "draft_" + i,
          taxon: "Maple",
          observedAt: at(t),
          lat: null,
          lng: null
        })),
        weather: [
          {
            player_id: "host",
            recorded_at: at(20),
            conditions: {
              time: Date.parse(at(20)),
              tempC: 8,
              code: 61,
              cloud: 80,
              windKmh: 10,
              windDeg: 0,
              visibilityM: 8500,
              snowCm: 0,
              precipMm: 1
            }
          }
        ]
      });
      GridWildParty.openStaticPartyReport(report);
      window.beforeReplay = map.getCenter();
    });
    await page.locator("[data-trip-replay]").click();
    const d = page.locator("#gwTripReplay");
    await d.locator("svg[role=img]").first().waitFor({ state: "attached" });
    assert.equal(await d.locator("[data-walker]").inputValue(), "host");
    assert.match(await d.innerText(), /Weather unavailable/);
    assert.equal(await d.locator("[data-film] button").count(), 3);
    await d.locator("[data-next]").click();
    assert.equal(await d.locator("input").inputValue(), "12000");
    await d.locator("[data-film] button").nth(1).click();
    assert.match(await d.innerText(), /Rain/);
    await d.locator("[data-view]").click();
    await d.locator(".leaflet-container").waitFor();
    await d.locator("[data-play]").click();
    await page.waitForFunction(() => +gwTripReplay.querySelector("input").value > 22000);
    await d.locator("[data-walker]").selectOption("guest");
    assert.equal(await d.locator("[data-film] button").count(), 0);
    assert.match(await d.innerText(), /Weather unavailable/);
    await d.locator("[data-close]").click();
    await d.waitFor({ state: "detached" });
    assert(await page.evaluate(() => map.getCenter().equals(beforeReplay)));
    console.log(
      "3D report, linked finds, weather, 2D playback, walker switch and HUD isolation passed."
    );
    await page.evaluate(() => {
      GridWildAPI.getPlayerId = () => "host";
      GridWildDraftStorage.displayRows = () => [
        {
          id: "draft_0",
          handoff: { inatObservationId: "123", gridwildPlayerId: "host" },
          photos: [{ dataUrl: "data:image/jpeg;base64,YWJj" }]
        }
      ];
      window.requestedPhotos = [];
      GridWildRecentINat.fetchObservationPhotoBatch = async (ids) => {
        requestedPhotos.push(...ids);
        return new Map(ids.map((id) => [id, "https://images.example/" + id + ".jpg"]));
      };
      GridWildPlaylists.createFromObservations(
        [
          { id: "party:test:draft_0", source: "party", source_observation_id: "draft_0" },
          { id: "party:test:inat:123", source: "party", source_observation_id: "inat:123" },
          { id: "party:test:inat:234", source: "party", source_observation_id: "inat:234" }
        ],
        { mode: "party", title: "Testing" }
      );
    });
    await page.waitForFunction(
      () => document.querySelectorAll(".gw-wildlist-slide-tile img").length === 2
    );
    assert.deepEqual(await page.evaluate(() => requestedPhotos), ["234"]);
    assert.equal(await page.locator(".gw-wildlist-slide-tile").count(), 2);
    assert(
      await page.evaluate(() => !localStorage.getItem("gw_playlists_v1").includes("data:image"))
    );
    assert(
      await page.evaluate(() => {
        GridWildAPI.getPlayerId = () => "guest";
        window.dispatchEvent(new Event("gwAccountChanged"));
        return !GridWildTripFinds.resolve([{ draftId: "draft_0", playerId: "host" }])[0]
          .photo_medium_url;
      })
    );
    assert.equal(await page.locator(".gw-wildlist-slide-tile").count(), 0);
    console.log(
      "Existing party Wildlist keys, deduplication, public thumbnails and private photo isolation passed."
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
