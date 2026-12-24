const fs = require("node:fs");
const { createHash } = require("node:crypto");
const assert = require("node:assert/strict");
module.exports = async function run(predict, chrome) {
  const dir = process.argv.includes("--controls") ? "controls" : "field";
  const rows = require("./data/" + dir + "/index.json");
  const out = "results/" + dir + ".jsonl";
  const hash = (path) => createHash("sha256").update(fs.readFileSync(path)).digest("hex");
  fs.mkdirSync("results", { recursive: true });
  const previous = fs.existsSync(out)
    ? fs.readFileSync(out, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
    : [];
  const version = [
    chrome,
    hash("worker.js"),
    hash("data/taxonomy.json"),
    hash("data/" + dir + "/index.json")
  ].join("/");
  assert.ok(previous.length <= rows.length);
  for (const [i, row] of rows.entries()) {
    const path = "data/" + dir + "/" + row.photo + (dir === "field" ? ".jpg" : "");
    assert.equal(hash(path), row.sha256);
    if (previous[i]) {
      assert.equal(previous[i].version, version, "Use a fresh results file for a different run");
      assert.equal(previous[i].photo, row.photo);
      continue;
    }
    const result = await predict(path);
    assert.equal(result.ranked.length, 7);
    fs.appendFileSync(out, JSON.stringify({ version, photo: row.photo, ...result }) + "\n");
    if ((i + 1) % 10 === 0 || i === rows.length - 1) console.log(i + 1, "/", rows.length);
  }
};
