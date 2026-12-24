// Lab only. No GridWild session, network proxy, uploads or project file browsing.
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");
const local = (file) => fs.readFileSync(path.join(__dirname, file));
const lib = "node_modules/@litertjs/";
function visionAssets() {
  const assets = new Map();
  assets.set("/worker.js", Buffer.from(local("worker.js").toString().replace(/\r\n/g, "\n")));
  // Worker modules don't support import maps. Resolve the one npm specifier locally.
  assets.set(
    "/runtime.js",
    Buffer.from(
      local(lib + "core/dist/index.js")
        .toString()
        .replace('"@litertjs/wasm-utils"', '"./utils.js"')
        .replace(/^/, "// GridWild changes the wasm-utils import to a relative path.\n")
    )
  );
  assets.set("/utils.js", local(lib + "wasm-utils/dist/index.js"));
  for (const ext of ["wasm", "js"]) {
    const name = "litert_wasm_internal." + ext;
    assets.set("/" + name, local(lib + "core/wasm/" + name));
  }
  assets.set(
    "/vision.tflite",
    require("./single-photo")(local("data/INatVision_Small_2_fact256_8bit.tflite"))
  );
  const rows = JSON.parse(local("data/taxonomy.json"));
  const byId = new Map(rows.map((row) => [row.taxon_id, row]));
  const groups = new Set(["Aves", "Mammalia", "Insecta", "Animalia", "Fungi", "Plantae"]);
  const labels = rows
    .filter((row) => row.leaf_class_id !== null)
    .sort((a, b) => a.leaf_class_id - b.leaf_class_id)
    .map((row, i) => {
      if (row.leaf_class_id !== i) throw Error("Missing leaf " + i);
      let taxon = row;
      while (taxon && !groups.has(taxon.name)) taxon = byId.get(taxon.parent_taxon_id);
      return [row.name, taxon?.name || "Other"];
    });
  assets.set("/labels.json", Buffer.from(JSON.stringify(labels)));
  return assets;
}
function createServer() {
  const assets = visionAssets();
  assets.set("/", local("index.html"));
  assets.set("/app.js", local("app.js"));
  const version = crypto.createHash("sha256");
  for (const [key, bytes] of assets) version.update(key).update(bytes);
  assets.set(
    "/sw.js",
    Buffer.from(
      "const version=" +
        JSON.stringify(version.digest("hex")) +
        ", urls=" +
        JSON.stringify([...assets.keys()]) +
        ";\n" +
        local("sw.js")
    )
  );
  const types = {
    ".js": "text/javascript",
    ".tflite": "application/octet-stream",
    ".json": "application/json",
    ".wasm": "application/wasm"
  };
  const server = http.createServer((req, res) => {
    const key = req.url.split("?")[0];
    if (
      !/^127\.0\.0\.1:\d+$/.test(req.headers.host || "") ||
      req.method !== "GET" ||
      !assets.has(key)
    )
      return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": types[path.extname(key)] || "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' blob: data:; style-src 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'"
    });
    res.end(assets.get(key));
  });
  server.sizes = Object.fromEntries([...assets].map(([k, v]) => [k, v.length]));
  return server;
}
module.exports = { createServer, visionAssets };
if (require.main === module) {
  const server = createServer();
  server.listen(8894, "127.0.0.1", () => console.log("GridWild ID lab · http://127.0.0.1:8894/"));
}
