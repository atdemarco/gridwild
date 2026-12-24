/* global AbortSignal */
// Only setup uses the network. The app and benchmark use loopback exclusively.
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const samples = require("./samples.json");
process.chdir(__dirname);
fs.mkdirSync("data", { recursive: true });
const root = "https://github.com/inaturalist/model-files/releases/download/v25.01.15/";
async function fetchBytes(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(90000),
    headers: { "user-agent": "GridWildVisionLab/1.0 (https://www.gridwild.com/)" }
  });
  if (!response.ok) throw Error(response.status + " " + url);
  return Buffer.from(await response.arrayBuffer());
}
async function install(name, expected) {
  const file = "data/" + name;
  const bytes = fs.existsSync(file) ? fs.readFileSync(file) : await fetchBytes(root + name);
  if (createHash("sha256").update(bytes).digest("hex") !== expected) throw Error("Check " + name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes);
}
async function main() {
  await install(
    "INatVision_Small_2_fact256_8bit.tflite",
    "eae277b24efa629b998d5f9c091da0576162cb1aad498786087acd001dc86d2c"
  );
  await install(
    "taxonomy.json",
    "7df72a7a05afe53f20344339552b6c980423e1bd25e5cc69587f4f4619edc0e8"
  );
  if (!process.argv.includes("--samples")) return;
  for (const [i, [label, , source]] of samples.entries()) {
    const file = "data/" + i + (label === "Coffee" ? ".png" : ".jpg");
    if (fs.existsSync(file)) continue;
    try {
      const bytes = await fetchBytes(source);
      if (bytes.readUInt16BE(0) !== (file.endsWith(".png") ? 0x8950 : 0xffd8))
        throw Error("Invalid photo");
      fs.writeFileSync(file, bytes);
      console.log(label, bytes.length);
    } catch (e) {
      console.error(label, e.message);
      process.exitCode = 1;
    }
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
