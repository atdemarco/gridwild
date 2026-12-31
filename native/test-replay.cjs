// Phone-width smoke test of the packaged UI. No live map or account access.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(
  __dirname,
  process.argv.includes("--web") ? ".." : "android/app/src/main/assets/public"
);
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
      if (url.href === "https://api.inaturalist.org/v1/observations/123")
        return route.fulfill({
          json: { results: [{ id: 123, taxon: { name: "Acer rubrum" }, user: { login: "test" } }] }
        });
      const file = path.resolve(root, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
      if (url.origin !== origin || !file.startsWith(root + path.sep) || !fs.existsSync(file))
        return route.abort();
      return route.fulfill({ path: file });
    });
    await page.addInitScript(() => {
      localStorage.setItem("gw_onboarded_v1", "1");
      localStorage.setItem("gwPlayerId", "player1");
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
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
            lat: 38.91 + Math.min(i, 4) / 10000,
            lng: (player_id === "host" ? -77.04 : -77.03) + Math.max(i - 4, 0) / 10000,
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
          inatObservationId: i ? null : "123",
          lat: i === 2 ? null : 38.91012,
          lng: i === 2 ? null : -77.04,
          photo_medium_url:
            "data:image/svg+xml," +
            encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="#426b39"/><path d="M10 44Q9 9 48 10Q50 45 10 44" fill="#abdb68"/></svg>'
            )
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
    assert.equal(await page.locator("[data-walk-private]").count(), 0);
    assert.equal(await page.locator("a[data-trip-inat]").count(),1);
    assert.equal(await page.locator("a[data-trip-inat]").getAttribute("href"),
      "https://www.inaturalist.org/observations/123");
    await page.locator("[data-trip-replay]").click();
    const d = page.locator("#gwTripReplay");
    await d.locator("svg[role=img]").first().waitFor({ state: "attached" });
    assert.equal(await d.locator("[data-walker]").inputValue(), "host");
    assert.match(await d.innerText(), /Weather unavailable/);
    assert.equal(await d.locator("[data-film] button").count(), 3);
    const pins = d.locator(".gw-trip-pin");
    const trail = d.locator('[data-layer="replay-trail"]');
    const trailLength = () => trail.evaluate((g) => g.querySelector("path")?.getTotalLength() || 0);
    const scrub = (ms) =>
      d.locator("input").evaluate((bar, value) => {
        bar.value = value;
        bar.dispatchEvent(new Event("input"));
      }, ms);
    assert.equal(await pins.count(), 0);
    assert.equal(await trailLength(), 0);
    await d.locator("[data-next]").click();
    assert.equal(await d.locator("input").inputValue(), "12000");
    await pins.locator("img").waitFor({ state: "visible" });
    assert((await trailLength()) > 0);
    assert(await trail.evaluate((g) => g.nextElementSibling?.getAttribute("aria-label") === "Avatar in viewport"));
    await scrub(0);
    assert.equal(await pins.count(), 0);
    assert.equal(await trailLength(), 0);
    await scrub(12000);
    await page.evaluate(() =>
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true })
    );
    await pins.first().click();
    const detail = d.locator(".gw-trip-detail");
    await detail.getByText("Acer rubrum").waitFor();
    assert.equal(
      await detail.locator("a").getAttribute("href"),
      "https://www.inaturalist.org/observations/123"
    );
    await detail.locator("button").first().click();
    assert.equal(await d.locator("input").inputValue(), "12000");
    if (process.env.REPLAY_PREVIEW)
      await page.screenshot({ path: process.env.REPLAY_PREVIEW + "-3d.png" });
    const avatar = d.locator('[aria-label="Avatar in viewport"]');
    const pose = () => avatar.evaluate((el) => {
      const m = el.transform.baseVal.consolidate().matrix;
      return { x: m.e, y: m.f, scale: m.a, yaw: el.dataset.yaw };
    });
    const settle = () => page.evaluate(() =>
      new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const home = d.locator("[data-home]");
    const touch = await page.context().newCDPSession(page);
    const pinch = async () => {
      const send = (type, xs) => touch.send("Input.dispatchTouchEvent", {
        type, touchPoints: xs.map((x, id) => ({ id, x, y: 260 }))
      });
      await send("touchStart", [150, 240]);
      await send("touchMove", [105, 285]);
      await send("touchEnd", []);
      await settle();
    };
    const original = await pose();
    await pinch();
    assert((await pose()).scale > original.scale, "pinch zooms in 3D");
    await page.mouse.move(30, 255);
    await page.mouse.down();
    await page.mouse.move(350, 290, {steps: 4});
    await page.mouse.up();
    await settle();
    const turned = await pose();
    assert.notEqual(turned.yaw, original.yaw);
    assert.equal(turned.x, original.x);
    // The feet are projected just above the terrain, so pitch can shift them a fraction of a pixel.
    assert(Math.abs(turned.y - original.y) < 1);
    await scrub(54000);
    assert.deepEqual(await pose(), turned, "same relative angle around a turn in the route");
    if (process.env.REPLAY_PREVIEW)
      await page.screenshot({ path: process.env.REPLAY_PREVIEW + "-orbit.png" });
    await home.click();
    await settle();
    assert.deepEqual(await pose(), original);
    assert.equal(await d.locator("input").inputValue(), "54000");
    await scrub(12000);
    await d.locator("[data-film] button").nth(1).click();
    assert.match(await d.innerText(), /Rain/);
    await d.locator("[data-view]").click();
    await d.locator(".leaflet-container").waitFor();
    await pins.getByText("2").waitFor();
    const flatLength = await trailLength();
    const center = () => trail.locator("circle").evaluate((el) => [el.cx.baseVal.value,el.cy.baseVal.value]);
    const before = await center();
    await pinch();
    assert((await trailLength()) > flatLength * 1.8, "pinch reprojects the 2D route");
    assert.deepEqual(await center(), before);
    await page.mouse.move(145, 265);
    await page.mouse.wheel(0, 100);
    await settle();
    assert.equal(await trailLength(), flatLength);
    await d.locator('[data-zoom="-1"]').click();
    await settle();
    assert((await trailLength()) < flatLength);
    await home.click();
    await settle();
    assert.equal(await trailLength(), flatLength);
    assert.equal(await d.locator("input").inputValue(), "22000");
    await pins.first().click();
    await detail.locator(".gw-trip-choice").first().click();
    assert.match(await detail.innerText(), /no linked iNaturalist/);
    await detail.locator("button").first().click();
    assert((await trailLength()) > 0);
    await scrub(0);
    assert.equal(await pins.count(), 0);
    assert.equal(await trailLength(), 0);
    await scrub(12000);
    await page.evaluate(() => {
      window.Capacitor = {
        Plugins: { GridWildLinks: { openObservation: async ({ id }) => (window.openedId = id) } }
      };
    });
    await pins.first().click();
    assert.equal(await page.evaluate(() => window.openedId), "123");
    await scrub(46000);
    assert.equal(await pins.count(), 1);
    await d.locator("[data-caption]").click();
    assert.match(await detail.innerText(), /no linked iNaturalist/);
    await detail.locator("button").first().click();
    await scrub(22000);
    if (process.env.REPLAY_PREVIEW)
      await page.screenshot({ path: process.env.REPLAY_PREVIEW + "-2d.png" });
    await d.locator("[data-view]").click();
    await avatar.waitFor();
    await d.locator('[data-rate]').selectOption("1");
    await d.locator("[data-play]").click();
    await page.waitForFunction(() => +gwTripReplay.querySelector("input").value > 22000);
    await d.locator('[data-zoom="1"]').click();
    await settle();
    assert((await pose()).scale > original.scale);
    await home.click();
    await settle();
    assert.deepEqual(await pose(), original);
    assert.match(await d.locator("[data-play]").innerText(), /Pause/);
    console.log("Anchored pinch, orbit through a turn, wheel zoom, trail layering and Home during playback passed.");
    await d.locator("[data-walker]").selectOption("guest");
    assert.equal(await pins.count(), 0);
    assert.equal(await d.locator("[data-film] button").count(), 0);
    assert.match(await d.innerText(), /Weather unavailable/);
    await d.locator("[data-close]").click();
    await d.waitFor({ state: "detached" });
    assert(await page.evaluate(() => map.getCenter().equals(beforeReplay)));
    await page.evaluate(() => {
      const report = window.fixture;
      const route = report.route.filter((p) => p.player_id === "host").slice(0, 2);
      GridWildTripReplay.open({ ...report, route, evidence: [] }, { gap: () => true });
    });
    await d.locator("[data-view]").click();
    await scrub(5000);
    assert.match(await d.innerText(), /GPS gap/);
    await scrub(10000);
    assert.equal(await trailLength(), 0, "do not draw across an interrupted GPS track");
    await d.locator("[data-close]").click();
    await d.waitFor({ state: "detached" });
    console.log(
      "Progressive 3D/2D trails, camera pins, detail reader, native link handoff, rewind, weather, walker switch and HUD isolation passed."
    );
    await page.locator(".gw-party-recap [data-party-close]").click();
    const history = await page.evaluate(() => {
      GridWildAPI.getPlayerId = () => "host";
      const state = window.__gwState ||= {};
      const party = {id:"walk",name:"Mini Bioblitz",status:"ended",ended_at:new Date().toISOString(),
        created_at:new Date(Date.now()-52*60000).toISOString(),route_distance_meters:3918,progress:41};
      state.partyHistory = [party];
      const evidence = ["counted","excluded"].map((status,i)=>({party_id:party.id,player_id:"host",
        draft_id:"item_"+i,inat_observation_id:String(700+i),taxon:"Unknown",status}));
      const snapshot = {party,progress:41,evidence,route:fixture.route,weather:fixture.weather};
      GridWildParty.rememberPartySnapshot(snapshot);
      const html = GridWildParty.renderSheetHtml();
      GridWildAPI.syncPartyINatObservations = async () => ({party,progress:41,updated:2,
        evidence:evidence.map(e=>({...e,taxon:"Common ivy"}))});
      GridWildParty.openPartyRecap(party.id);
      return html;
    });
    assert.match(history,/41 counted · 2.4 mi route/);
    assert.match(await page.locator("[data-walk-private]").innerText(), /1 find counted for your party/);
    assert.match(await page.locator("[data-walk-private]").innerText(), /1 observation on iNaturalist/);
    await page.locator("#gwPartySyncRecapBtn").click();
    const ivy = page.locator('a[data-trip-inat="700"]');
    await ivy.getByText("Common ivy").waitFor();
    await ivy.click();
    assert.equal(await page.evaluate(()=>window.openedId),"700");
    assert.equal(await page.locator('.excluded a[data-trip-inat="701"]').count(),1);
    assert.equal(await page.locator("[data-route-distance]").innerText(),"2.4 mi");
    assert.equal(await page.evaluate(()=>__gwState.partySnapshotsById.walk.weather.length),1);
    await page.locator(".gw-party-recap [data-party-close]").click();
    console.log("History and Recap agree, Sync updates names, and linked finds open the exact iNat record.");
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
