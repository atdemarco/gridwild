const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
const { CsvSuperGroupCursor } = require("./build-coarse-pmtiles-direct");
for (const newline of [true, false])
  test(
    "uneven CSV consumers preserve the final group and row, trailing newline=" + newline,
    async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-coarse-cursor-"));
      let first, second;
      try {
        const rows = ["super_ix,super_iy,ix,iy,count"];
        for (let i = 0; i < 10000; i++) rows.push(`${Math.floor(i / 10)},0,${i},0,1`);
        rows.push("1000,0,10000,0,1");
        const a = path.join(dir, "a.csv"),
          b = path.join(dir, "b.csv");
        await fs.writeFile(a, rows.join("\n") + (newline ? "\n" : ""));
        await fs.writeFile(b, rows.join("\n") + (newline ? "\n" : ""));
        first = new CsvSuperGroupCursor(a);
        second = new CsvSuperGroupCursor(b);
        const seen = [];
        for (let ix = 0; ix <= 1000; ix++) {
          const key = { ix, iy: 0, key: `${ix},0` };
          const group = await first.groupFor(key);
          seen.push(...group.map((r) => Number(r.ix)));
          if (ix % 25 === 0) await new Promise((r) => setTimeout(r, 1));
          await second.groupFor(key);
        }
        assert.equal(seen.length, 10001);
        assert.equal(seen.at(-1), 10000);
        assert.equal(new Set(seen).size, 10001);
        assert.deepEqual(await first.groupFor({ ix: 1001, iy: 0, key: "1001,0" }), []);
      } finally {
        first?.close();
        second?.close();
        await fs.rm(path.join(dir, "a.csv"), { force: true });
        await fs.rm(path.join(dir, "b.csv"), { force: true });
        await fs.rmdir(dir);
      }
    }
  );
