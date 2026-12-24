// Generate the versioned, opt-in release files separately from the app shell.
const { visionAssets } = require("./server");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const dir = path.resolve(__dirname, "../../assets/offline-id/v1");
fs.mkdirSync(dir, { recursive: true });
const hashes = {};
const licenses = ["INATURALIST", "LITERT"]
  .map((name) => fs.readFileSync(path.join(dir, name + "-LICENSE.txt"), "utf8"))
  .join("\n");
const notice = Buffer.from(
  "/*\niNaturalist Small 2 v25.01.15 and taxonomy. GridWild fixes the batch size to one and groups the labels.\nLiteRT.js 2.6.0. GridWild rewrites the wasm-utils import for use in a browser worker.\n" +
    licenses +
    "\n*/\n"
);
for (const [url, bytes] of visionAssets()) {
  const name = url.slice(1);
  const release = name === "worker.js" ? Buffer.concat([notice, bytes]) : bytes;
  fs.writeFileSync(path.join(dir, name), release);
  hashes[name] = "sha256-" + createHash("sha256").update(release).digest("base64");
}
fs.writeFileSync(path.join(dir, "pack.json"), JSON.stringify(hashes));
console.log("Prepared", Object.keys(hashes).length, "local ID assets in", dir);
