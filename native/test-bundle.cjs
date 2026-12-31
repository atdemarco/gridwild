const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { publicFiles, www, adapters } = require("./bundle.cjs");
const read = name => fs.readFileSync(path.join(www, name));

test("bundled shell points to locally packaged scripts, styles and images", () => {
  const html = read("index.html").toString().replace(/<!--[^]*?-->/g, "");
  assert.match(html, /<title>GridWild<\/title>/);
  assert.match(html, /viewport-fit=contain/);
  assert.match(html, /<script src="walk.js"><\/script>/);
  assert.ok(html.includes('src="field-sync.js"') && html.indexOf('src="field-sync.js"') > html.indexOf('src="offline-field.js"'));
  assert.ok(html.includes('src="offline-field.js"') &&
    html.indexOf('src="offline-field.js"') < html.indexOf('src="js/gw-shell.js"'));
  assert.match(html, /<script src="alerts.js"><\/script>/);
  assert.ok(html.includes('src="links.js"') && html.indexOf('src="js/gw-links.js"') < html.indexOf('src="links.js"'));
  assert.ok(html.includes('src="uploads.js"') && html.indexOf('src="uploads.js"') < html.indexOf('src="js/gw-observation-outbox.js"'));
  assert.ok(html.includes('src="backups.js"') && html.indexOf('src="backups.js"') < html.indexOf('src="js/gw-draft-backup.js"'));
  assert.ok(html.indexOf('src="regions.js"') > html.indexOf('src="js/gw-offline-map.js"') &&
    html.indexOf('src="regions.js"') < html.indexOf('src="js/mapinit.js"'));
  assert.ok(html.includes('src="region-details.js"') &&
    html.indexOf('src="region-details.js"') < html.indexOf('src="regions.js"'));
  assert.ok(html.includes('src="notification-settings.js"') && html.indexOf("notification-settings.js") < html.indexOf("alerts.js"));
  const files = publicFiles();
  for (const [, file] of html.matchAll(/<(?:link|script|img)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) {
    if (file.startsWith("data:")) continue;
    const relative = file.replace(/^\//, "").split("?")[0];
    assert.ok(files.has(relative), "unpackaged asset " + relative);
  }
  for (const name of files) {
    assert.doesNotMatch(name, /(^|\/)\.|netlify|\.env|node_modules|keystore|\.sql$/i);
    if (name !== "index.html")
      assert.ok(read(name).equals(fs.readFileSync(path.join(__dirname, adapters.includes(name) ? "." : "..", name))), name);
  }
});

test("all offline photo identification assets match their integrity manifest", () => {
  const base = "assets/offline-id/v1/";
  for (const [name, digest] of Object.entries(JSON.parse(read(base + "pack.json")))) {
    const hash = crypto.createHash("sha256").update(read(base + name)).digest("base64");
    assert.equal("sha256-" + hash, digest, name);
  }
});

test("local shell and non-exported, user-visible walk service without always-on location", () => {
  const config = require("./capacitor.config.json");
  assert.equal(config.appId, "com.gridwild.app");
  assert.deepEqual(config.server, { hostname: "www.gridwild.com", androidScheme: "https" });
  const manifest = fs.readFileSync(path.join(__dirname, "android/app/src/main/AndroidManifest.xml"), "utf8");
  assert.match(manifest, /ACCESS_FINE_LOCATION/);
  assert.match(manifest, /ACCESS_COARSE_LOCATION/);
  assert.match(manifest, /FOREGROUND_SERVICE_LOCATION/);
  assert.match(manifest, /POST_NOTIFICATIONS/);
  assert.match(manifest, /<service[^>]+\.WalkService"[^>]+foregroundServiceType="location"[^>]+exported="false"[^>]+stopWithTask="true"/);
  assert.doesNotMatch(manifest, /ACCESS_BACKGROUND_LOCATION|RECEIVE_BOOT_COMPLETED|MANAGE_EXTERNAL_STORAGE/);
});
