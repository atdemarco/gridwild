/* global AbortSignal */
// Online setup only. Freeze the test list before inference. No authentication required.
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { setTimeout: pause } = require("node:timers/promises");
process.chdir(__dirname);
const controls = process.argv.includes("--controls");
const suite = controls ? "controls" : "field";
const dir = "data/" + suite;
const manifest = dir + "/index.json";
const groups = {
  Plantae: 47126,
  Insecta: 47158,
  Aves: 3,
  Mammalia: 40151,
  Fungi: 47170,
  Animalia: 1
};
const leaves = new Set(
  require("./data/taxonomy.json")
    .filter((t) => t.leaf_class_id !== null)
    .map((t) => t.taxon_id)
);
const hash = (b) => createHash("sha256").update(b).digest("hex");
async function get(url, json = false) {
  for (let n = 0; ; n++) {
    try {
      const r = await fetch(url, {
        headers: { "User-Agent": "GridWild-local-vision-evaluation/1.0" },
        signal: AbortSignal.timeout(25000)
      });
      if (!r.ok) throw Error(r.status + " " + url);
      if (json) return await r.json();
      if (!r.headers.get("content-type")?.startsWith("image/")) throw Error("Expected image");
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (n >= 2) throw e;
      await pause(3000 * (n + 1));
    }
  }
}
async function select() {
  const rows = [],
    users = new Set(),
    taxa = new Set();
  for (const month of ["02", "05", "08", "11"]) {
    for (const [expected, id] of Object.entries(groups)) {
      let count = 0;
      for (let page = 1; page <= 3 && count < 5; page++) {
        const date = "2025-" + month + "-";
        const query = new URLSearchParams({
          place_id: 1,
          quality_grade: "research",
          photos: true,
          photo_license: "cc0",
          taxon_id: id,
          per_page: 60,
          page,
          order_by: "id",
          order: "desc",
          d1: date + "01",
          d2: date + "21",
          created_d1: date + "01",
          created_d2: date + "28"
        });
        if (id === 1) query.set("without_taxon_id", "3,40151,47158");
        await pause(1150);
        const { results } = await get("https://api.inaturalist.org/v1/observations?" + query, true);
        for (const o of results) {
          const t = o.taxon,
            p = o.photos[0];
          if (
            !t ||
            t.rank !== "species" ||
            o.quality_grade !== "research" ||
            !o.user ||
            users.has(o.user.id) ||
            taxa.has(t.id) ||
            !o.observed_on?.startsWith(date)
          )
            continue;
          const ancestry = [t.id, ...t.ancestor_ids];
          if (Object.keys(groups).find((k) => ancestry.includes(groups[k])) !== expected) continue;
          if (
            !p ||
            p.license_code !== "cc0" ||
            !/^https:\/\/inaturalist-open-data\.s3\.amazonaws\.com\/photos\/\d+\/square\.jpe?g$/i.test(
              p.url
            )
          )
            continue;
          rows.push({
            expected,
            month,
            observation: o.id,
            species: t.name,
            photo: p.id,
            license: p.license_code,
            url: p.url.replace("/square.", "/medium."),
            leafMatch: ancestry.some((a) => leaves.has(a))
          });
          users.add(o.user.id);
          taxa.add(t.id);
          if (++count === 5) break;
        }
      }
      if (count !== 5) throw Error("Only " + count + " " + expected + " in " + month);
    }
    console.log(month, rows.length, "selected");
  }
  return rows;
}
async function main() {
  fs.mkdirSync(dir, { recursive: true });
  const fixed = "reference/" + suite + ".json";
  const source = fs.existsSync(manifest) ? manifest : fs.existsSync(fixed) ? fixed : null;
  const rows = source
    ? JSON.parse(fs.readFileSync(source))
    : controls
      ? [
          "brick.png",
          "gravel.png",
          "moon.png",
          "clock_motion.png",
          "coins.png",
          "rocket.jpg",
          "hubble_deep_field.jpg",
          "page.png",
          "text.png",
          "motorcycle_left.png"
        ].map((photo) => ({
          photo,
          expected: null,
          url:
            "https://raw.githubusercontent.com/scikit-image/scikit-image/v0.25.2/skimage/data/" +
            photo
        }))
      : await select();
  fs.writeFileSync(manifest, JSON.stringify(rows, null, 2));
  let bytes = 0;
  for (const row of rows) {
    const path = dir + "/" + row.photo + (controls ? "" : ".jpg");
    const b = fs.existsSync(path) ? fs.readFileSync(path) : await get(row.url);
    if (row.sha256 && hash(b) !== row.sha256) throw Error("Photo changed " + row.photo);
    const signature = row.url.endsWith(".png") ? "89504e470d0a1a0a" : "ffd8";
    if (!b.subarray(0, 8).toString("hex").startsWith(signature))
      throw Error("Invalid photo " + row.photo);
    row.sha256 = hash(b);
    if (!fs.existsSync(path)) fs.writeFileSync(path, b);
    bytes += b.length;
  }
  if (new Set(rows.map((r) => r.sha256)).size !== rows.length) throw Error("Duplicate photo");
  fs.writeFileSync(manifest, JSON.stringify(rows, null, 2));
  console.log(rows.length, "images", bytes, "bytes");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
