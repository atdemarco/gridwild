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
  for (const route of ["/walk.css", "/walk.js", "/js/gw-patch-banner.js", "/js/location.js"])
    assert.equal((await get(route)).status, 200, route);
});
