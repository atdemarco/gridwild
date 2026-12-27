/* global window, document, localStorage, CustomEvent */
const assert = require("node:assert/strict");

module.exports = async function checkDiscovery(page, webgl) {
  page.setDefaultTimeout(10000);
  const disabled = new URL(page.url()).searchParams.has("discovery3d");
  const viewport = "#gwHereImmersiveViewport";
  const markers = page.locator(viewport + " [data-field-marker]");
  const hint = page.locator("#gwHereHint");
  const card = page.locator("#gwHereInspect");
  await page.waitForSelector(viewport + " [data-pick^='trail:']");
  await page.evaluate(async () => {
    const grid = window.GridWildGrid;
    const { lat, lng } = window.__gwLastUserLocation;
    window.testGps = () => {
      window.__gwLastUserLocation.updatedAt = new Date().toISOString();
      window.dispatchEvent(
        new CustomEvent("gwUserLocationUpdated", {
          detail: {
            latitude: lat,
            longitude: lng,
            accuracy: 5
          }
        })
      );
    };
    const storage = window.GridWildDraftStorage;
    await storage.ready();
    const make = (id, location, note) => ({
      id,
      location,
      notes: note,
      status: "draft",
      observedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      metadata: { kind: "field_note" },
      photos: []
    });
    await storage.put(make("private-test", { lat, lng }, "Leaves <b>turning</b>"));
    const photo = document.createElement("canvas");
    photo.width = photo.height = 1;
    const draft = {
      ...make("picture", { lat, lng, source: "gps", accuracyMeters: 5 }, "Still a draft"),
      metadata: {},
      photos: [{ id: "a", dataUrl: photo.toDataURL("image/jpeg") }]
    };
    await storage.put(draft);
    await storage.put({ ...draft, id: "unknown", location: { lat, lng, source: "missing" } });
    await storage.put({ ...draft, id: "uploaded", status: "uploaded" });
    if (
      storage.fieldLocations().length !== 2 ||
      JSON.stringify(storage.fieldLocations()).includes("data:image")
    )
      throw new Error("Only the note and located draft should enter the map without photo bytes");
    const observations = [
      { id: "1724", gen: "Acer", com: "Maple", lat, lng, d: "2025-10-12" },
      { id: "1725", gen: "Acer", com: "Maple", lat: lat + 0.00045, lng, d: "2025-10-12" }
    ];
    window.GridWildRecentINat.getCache = () => ({ observations });
    window.GridWildRecentINat.getRecentObservations = () => [{ genus_name: "Acer" }];
    window.requests = [];
    const metadata = grid.metadataRecordsForCells;
    grid.metadataRecordsForCells = async (cells) => {
      if (cells.length !== 1) return metadata(cells);
      window.requests.push(cells[0].key);
      return new Map([
        [
          cells[0].key,
          {
            count: 6,
            genera: [
              { genus_name: "Acer", count: 5, served_rank: "genus" },
              { genus_name: "Quercus", count: 1, served_rank: "genus" }
            ]
          }
        ]
      ]);
    };
    window.GridWildPaths.configure({ enabled: true, streets: true });
    window.testGps();
    window.dispatchEvent(new CustomEvent("gwRecentINatUpdated"));
  });
  if (disabled) {
    assert.equal(await markers.count(), 0);
    assert.equal(await page.locator("[data-path-hint]").count(), 0);
    assert.equal(await page.evaluate(() => !!window.GridWildHereDiscovery), false);
    console.log({ webgl, disabled });
    return;
  }
  await markers.first().waitFor();
  await page.waitForSelector(viewport + " [data-path-hint]");
  await markers.nth(1).waitFor();
  assert.equal(await markers.count(), 2);
  assert.equal(await hint.count(), 0);
  const moments = process.argv.includes("--moments");
  if (moments) await require("./test-moments").watch(page);
  await hint.waitFor();
  assert.match(await hint.textContent(), /Quercus/);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  if (moments) return require("./test-moments").check(page,webgl);
  if (process.env.GW_DISCOVERY_PREVIEW)
    await page.screenshot({ path: process.env.GW_DISCOVERY_PREVIEW });
  await hint.tap();
  await page.waitForSelector(".gw-codex-backdrop");
  assert.match(await page.locator(".gw-codex-backdrop").innerText(), /Quercus/);
  await page.tap("#gwCodexBack");
  const pin = page.locator(viewport + ' [data-field-marker="note"]');
  const { x, y } = await pin.evaluate((el) => {
    const p = el.getScreenCTM();
    return { x: p.e, y: p.f };
  });
  await page.touchscreen.tap(x, y);
  await card.waitFor();
  assert.equal(await card.locator(".gw-my-records button").count(), 2);
  assert.match(await card.textContent(), /Leaves <b>turning<\/b>/);
  assert.equal(
    await card.locator(".gw-my-records a").getAttribute("href"),
    "https://www.inaturalist.org/observations/1724"
  );
  await page.evaluate(() => {
    window.GridWildObservationEditor.open = (id) => {
      window.openedDraft = id;
    };
  });
  await card.locator(".gw-my-records button").first().tap();
  assert.equal(await page.evaluate(() => window.openedDraft), "private-test");
  await page.evaluate(() => {
    window.testGps();
    document.querySelector('[aria-label="Open settings"]').click();
  });
  const toggle = page.locator("#toggleFieldMarkers_clone");
  await toggle.waitFor({ state: "attached" });
  assert.ok(await toggle.isChecked());
  await toggle.evaluate((el) => el.click());
  await markers.first().waitFor({ state: "detached" });
  assert.ok(await page.locator("#toggleDiscoveryHints_clone").isChecked());
  assert.equal(await page.evaluate(() => localStorage.getItem("gw_here_markers")), "0");
  await toggle.evaluate((el) => el.click());
  await markers.first().waitFor();
  await page.evaluate(() => {
    window.GridWildRecentINat.getCache = () => ({ observations: [] });
    window.GridWildDraftStorage.fieldLocations = () => [];
    window.dispatchEvent(new CustomEvent("gwAccountChanged"));
  });
  await markers.first().waitFor({ state: "detached" });
  await page.evaluate(() => window.GridWildHerePanel.setImmersed(false));
  assert.equal(await hint.count(), 0);
  console.log({ webgl, markers: true, hint: true, controls: true, cleared: true });
};
