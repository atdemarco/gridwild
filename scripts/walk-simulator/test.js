const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createServer } = require("./server");

test("walk preview is isolated from the regular app and has no live account or write endpoints", async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  const get = (route, options) => fetch(origin + route, options);
  const index = await get("/");
  const html = await index.text();
  assert.equal(index.status, 200);
  assert.match(index.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const study = await get("/camera");
  assert.equal(study.status, 200);
  assert.match(await study.text(), /Interactive GridWild HUD/);
  assert.equal((await get("/heat")).status, 200);
  assert.doesNotMatch(html, /heat-study\.js/);
  assert.doesNotMatch(await (await get("/?lw=walk")).text(), /heat-study\.js/);
  assert.match(await (await get("/?lw=walk&heatStudy=current")).text(), /heat-study\.js/);
  assert.match((await get("/?lw=walk")).headers.get("content-security-policy"), /frame-ancestors 'self'/);
  assert.match(index.headers.get("content-security-policy"), /connect-src 'self'/);
  assert.match(index.headers.get("permissions-policy"), /geolocation=\(\)/);
  assert(html.indexOf("/walk.js") > 0 && html.indexOf("/walk.js") < html.indexOf("js/location.js"));
  assert.doesNotMatch(html, /gw-(achievements|presence|observation-outbox|party-live)\.js/);
  assert.doesNotMatch(
    fs.readFileSync(path.resolve(__dirname, "../../index.html"), "utf8"),
    /walk-simulator|\/walk\.js/
  );
  const post = { method: "POST", body: "{}" };
  const bootstrap = await (await get("/.netlify/functions/get-bootstrap", post)).json();
  assert.equal(bootstrap.player.username, "local-walker");
  assert.equal(bootstrap.player.wild_points, 0);
  for (const name of [
    "create-party",
    "add-party-evidence",
    "upsert-player-presence",
    "upsert-player-achievements",
    "create-quest",
    "submit-observation",
    "inat-oauth-start",
    "gridwild-account-login",
    "claim-quest"
  ]) {
    assert.equal((await get("/.netlify/functions/" + name, post)).status, 403, name);
  }
  assert.equal((await get("/map-data/previews/anything", post)).status, 405);
  const preview = "/map-data/terrain/preview-us-m1-g2-v1/";
  assert.equal((await get(preview + "coverage.json", post)).status, 405);
  const coverage = await get(preview + "coverage.json");
  assert.equal(coverage.status, 200);
  assert.equal(coverage.headers.get("cache-control"), "no-store");
  const terrain = await coverage.json();
  assert.equal(terrain.format, "GWH1");
  assert.equal(terrain.unitsPerMetre, 1);
  assert.equal(terrain.groupSize, 2);
  const { count } = require("../plan-terrain-r2");
  assert.equal(count(terrain.rows[11]) + count(terrain.rows[13]), 2853126);
  for (const url of [
    "/.env",
    "/.git/config",
    "/netlify/functions/get-bootstrap.js",
    "/gridwild-sw.js",
    "/server.js",
    "/map-data/https://example.com",
    "/map-data/private/photos.jpg",
    "/map-data/terrain/us-m1-g2-v1/coverage.json",
    preview + "groups/13/0/0.bin",
    preview + "groups/14/686/1584.bin",
    preview + "private.json",
    "/map-data/terrain/pilot-m1-g2-v1/private.json",
    "/map-data/previews/../../server.js"
  ])
    assert.equal((await get(url)).status, 404, url);
  assert.equal((await get("/", { headers: { origin: "https://example.com" } })).status, 403);
  for (const route of ["/walk.css", "/walk.js", "/framing.js", "/js/gw-patch-banner.js", "/js/location.js"])
    assert.equal((await get(route)).status, 200, route);
});

test("Walk blends to Scout without changing zoom, heading or saved controls", () => {
  const { apply } = require("../../js/gw-here-framing");
  const base = { w: 260, h: 563, fovDeg: 52, headingDeg: 280, zoom: 1, pitchDeg: 48 };
  const preview = (profile, zoom = 1, patch = {}, tilt = 0) => {
    const view = { ...base, zoom, ...patch };
    apply(view, zoom, tilt, profile);
    assert.equal(view.headingDeg, base.headingDeg);
    assert.equal(view.zoom, zoom);
    assert.ok(view.pitchDeg >= 16 && view.pitchDeg <= 78);
    return view;
  };
  for (const name of ["classic", "missing"]) assert.deepEqual(preview(name), base);
  assert.equal(preview("walk").pitchDeg, 61);
  assert.deepEqual(preview(), preview("walk"));
  assert.equal(preview().targetRatio, 0.645);
  const middle = preview(undefined, 0.66);
  assert.equal(middle.pitchDeg, 70.5);
  assert.ok(middle.targetRatio < 0.62 && middle.targetRatio > preview("scout", 0.66).targetRatio);
  const wide = preview(undefined, 0.32, { pitchDeg: 73 }, 25);
  assert.deepEqual(wide, preview("scout", 0.32, { pitchDeg: 73 }, 25));
  assert.equal(wide.pitchDeg, 76);
  assert.ok(Math.abs(wide.targetRatio - 0.49) < 1e-6);
  assert.equal(preview("scout").pitchDeg, 69);
  assert.equal(preview("walk", 1, { w: 563, h: 260 }).pitchDeg, 48);
  for (const name of ["walk", "scout"]) {
    assert.equal(preview(name, 2).pitchDeg, 48);
    assert.equal(preview(name, 1, { pitchDeg: 16 }).pitchDeg, 16);
    assert.equal(preview(name, 1, { pitchDeg: 78 }).pitchDeg, 78);
    let prev = null;
    for (let i = 320; i <= 1800; i++) {
      const zoom = i / 1000;
      const x = Math.max(0,(0.45 - zoom) / 0.13);
      const tilt = 25 * x*x*(3 - 2*x);
      const f = preview(name, zoom, { pitchDeg: 48 + tilt }, tilt);
      const focal = zoom / Math.tan(f.fovDeg * Math.PI / 360);
      if (prev) {
        assert.ok(focal > prev.focal, "Zoom reverses");
        assert.ok(Math.abs(f.pitchDeg - prev.pitchDeg) < 0.1, "Tilt jumps");
        assert.ok(Math.abs(f.targetRatio - prev.targetRatio) < 0.001, "Focus jumps");
      }
      prev = { ...f, focal };
    }
  }
});
