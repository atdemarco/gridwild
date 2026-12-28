// Loopback only. Serve the app shell and model, never accounts or uploaded data.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http");
const root = path.resolve(__dirname, "../..");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};
function createPilot(assetRoot = root) {
  const shell = new Set(["/gridwild-sw.js", "/offline-manifest.js", "/connection-check.json"]);
  const manifest = fs.readFileSync(path.join(root, "offline-manifest.js"), "utf8");
  for (const { url } of JSON.parse(
    manifest.slice(manifest.indexOf("{"), manifest.lastIndexOf("}") + 1)
  ).assets)
    shell.add(url.split("?")[0]);
  const dir = "/assets/offline-id/v1/";
  for (const file of fs.readdirSync(path.join(root, dir))) shell.add(dir + file);
  return http.createServer((req, res) => {
    if (req.method !== "GET" || !/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host || ""))
      return res.writeHead(403).end();
    const url = new URL(req.url, "http://localhost");
    const file = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!shell.has(file)) return res.writeHead(404).end();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
    fs.createReadStream(path.join(assetRoot, file))
      .on("error", () => res.destroy())
      .pipe(res);
  });
}
module.exports = { createPilot };
if (require.main === module)
  createPilot().listen(8895, "127.0.0.1", () =>
    console.log("GridWild ID pilot http://127.0.0.1:8895/")
  );
