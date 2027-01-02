// Build a local app shell from the same public sources as the website.
// Never copy the project root, developer profiles, server code or .env.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const www = path.join(__dirname, "www");
const adapters = ["regions.js","uploads.js","backups.js","push.js","notification-settings.js","alerts.js","walk.js","links.js","region-details.js","offline-field.js","field-sync.js"];
function publicFiles() {
  const paths = execFileSync("git", ["ls-files", "-z", "--", "js", "css", "vendor",
    "assets/genuscodex", "assets/offline-id/v1"], { cwd: root, encoding: "utf8" });
  const files = new Set(["index.html", "js/gw-trip-finds.js", "js/gw-trip-replay.js", "js/gw-trip-overlay.js", "js/gw-location-repair.js", ...adapters, "manifest.webmanifest", "favicon.ico",
    "css/gw-walk-goals.css", "js/gw-walk-goals.js", "js/gw-walk-review.js",
    "assets/gw-activity-hills.svg", "css/gw-observation-activity.css", "js/gw-activity-map.js",
    "js/gw-atlas-activity.js", "js/gw-atlas-coverage.js", "js/gw-atlas-history.js",
    "js/gw-atlas-milestones.js", "js/gw-survey-atlas.js", "css/gw-achievements.css",
    "js/gw-atlas-heat.js", "js/gw-atlas-spatial.js", "js/gw-personal-atlas.js",
    "js/gw-pyrite-core.js", "js/gw-inat-sync.js", "vendor/gw-realtime.js", "js/gw-live.js", "js/gw-route-sync.js",
    "assets/gridwild-icon.svg", "assets/playable_taxonomy/playable_taxon_profiles.json",
    "assets/playable_taxonomy/generated_playable_taxa_manifest.json",
    "assets/playable_taxonomy/scored_playable_taxa_manifest.json"]);
  for (const file of paths.split("\0")) {
    if (/^(js\/[^/]+\.js|css\/[^/]+\.css|vendor\/[\w./-]+\.(js|css|png|txt)|assets\/genuscodex\/[\w-]+\.json|assets\/offline-id\/v1\/[\w.-]+\.(js|wasm|tflite|json|txt))$/.test(file))
      files.add(file);
  }
  return files;
}

function bundle() {
  const files = publicFiles();
  fs.mkdirSync(www, { recursive: true });
  // Refuse unexpected content instead of silently shipping stale files.
  for (const name of fs.readdirSync(www, { recursive: true })) {
    const stat = fs.lstatSync(path.join(www, name));
    if (stat.isSymbolicLink() || (!stat.isDirectory() && !files.has(name.split(path.sep).join("/"))))
      throw new Error("Unexpected file in native/www: " + name);
  }
  for (const name of files) {
    const source = path.join(adapters.includes(name) ? __dirname : root, name);
    const target = path.join(www, name);
    if (!fs.lstatSync(source).isFile()) throw new Error("Unexpected source: " + name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (name === "index.html") {
      const html = fs.readFileSync(source, "utf8");
      // Keep HUD controls inside the Android status and navigation bars.
      fs.writeFileSync(target, html.replace("viewport-fit=cover", "viewport-fit=contain")
        .replace('<script src="js/gw-observation-outbox.js">','<script src="uploads.js"></script>\n    $&')
        .replace('<script src="js/gw-draft-backup.js">','<script src="backups.js"></script>\n    $&')
        .replace('<script src="js/gw-map-cache.js">','<script src="region-details.js"></script>\n    <script src="regions.js"></script>\n    $&')
        .replace('<script src="js/mobilepanels.js">', adapters.slice(3).filter(file=>file!=="region-details.js").map(file=>'<script src="'+file+'"></script>\n    ').join("")+'$&'));
    } else fs.copyFileSync(source, target);
  }
  console.log("Bundled " + files.size + " GridWild files for Capacitor.");
}
if (require.main === module) bundle();
module.exports = { publicFiles, www, adapters };
