const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const {
  plan,
  fineSql,
  scratchPath,
  cleanScratch,
  validateArchive,
  assembleCatalogs,
  parallel,
  acquireLock,
  retryDelivery
} = require("./build-us-heat-national");
const { runDuckdb } = require("./refresh-gbif-us");
function temporary(work) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gwnational-"));
  return Promise.resolve()
    .then(() => work(root))
    .finally(() => {
      const absolute = path.resolve(root);
      assert(
        absolute.startsWith(path.resolve(os.tmpdir()) + path.sep) &&
          path.basename(absolute).startsWith("gwnational-")
      );
      fs.rmSync(absolute, { recursive: true, force: true });
    });
}
const config = {
  build_id: "gridwild_us_inat_usa_test",
  source_build_id: "source",
  source_sha256: "source-hash",
  first_regions: ["-2_3"]
};
function fixture() {
  const files = ["square_summary", "square_taxa", "square_observers", "observer_dictionary"].map(
    (n) => ({ name: n + ".parquet" })
  );
  const heat = {
    build_id: "source",
    completed_at: "2026-12-10T00:00:00Z",
    source_sha256: "source-hash",
    policy_sha256: "policy",
    fine_cells: 3,
    observations: 5,
    regions: [
      { key: "-1_3", fine_cells: 2, records: 4, files },
      { key: "-2_3", fine_cells: 1, records: 1, files }
    ]
  };
  const inventory = {
    source_sha256: "source-hash",
    cells: 3,
    observations: 5,
    coarse_by_region: { "-1_3": { 4: 2 }, "-2_3": { 4: 1 } }
  };
  return { heat, inventory };
}
test("national plan requires matching complete inputs and schedules representative regions first", () => {
  const { heat, inventory } = fixture(),
    p = plan(config, heat, inventory);
  assert.equal(p.regions[0].key, "-2_3");
  assert.equal(p.observations, 5);
  assert.throws(() => plan(config, { ...heat, observations: 4 }, inventory));
  assert.throws(() => plan({ ...config, source_sha256: "wrong" }, heat, inventory));
  assert.throws(() => scratchPath("somewhere", "../../source"));
});
test("scratch cleanup requires the exact region and matching ownership; other files survive", () =>
  temporary((root) => {
    const dir = scratchPath(root, "-2_3");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(root, "source-bank"), "keep");
    const marker = path.join(dir, "scratch-owner.json");
    fs.writeFileSync(marker, JSON.stringify({ build_id: "other", region: "-2_3" }));
    assert.throws(() => cleanScratch(root, "-2_3", config.build_id));
    fs.writeFileSync(marker, JSON.stringify({ build_id: config.build_id, region: "-2_3" }));
    cleanScratch(root, "-2_3", config.build_id);
    assert(!fs.existsSync(dir));
    assert.equal(fs.readFileSync(path.join(root, "source-bank"), "utf8"), "keep");
  }));
test("another active builder cannot acquire the same release lock", () =>
  temporary((root) => {
    const release = acquireLock(root);
    assert.throws(() => acquireLock(root), /already running/);
    release();
    acquireLock(root)();
  }));
test("truncated PMTiles are rejected before any upload", () =>
  temporary((root) => {
    const file = path.join(root, "tile.pmtiles"),
      bytes = Buffer.alloc(127);
    bytes.write("PMTiles");
    bytes[7] = 3;
    fs.writeFileSync(file, bytes);
    assert.equal(validateArchive(file), 127);
    bytes.writeBigUInt64LE(200n, 8);
    fs.writeFileSync(file, bytes);
    assert.throws(() => validateArchive(file), /Truncated/);
  }));
test("national entry point requires every verified region and remains byte-identical on resume", () =>
  temporary((root) => {
    const { heat, inventory } = fixture(),
      expected = plan(config, heat, inventory);
    const reports = expected.regions.map((r) => ({
      build_id: config.build_id,
      status: "staged_verified",
      source_sha256: "source-hash",
      policy_sha256: "policy",
      region: r.key,
      observations: r.observations,
      cells: r.cells,
      taxon_records: r.cells,
      packing: { shard_count: 1, gzip_bytes: 100 },
      fine: { shards: [{ id: r.key, file: r.key + ".pmtiles", feature_count: r.cells }] },
      coarse: {
        feature_count: r.coarse_cells,
        shards: [{ id: r.key, file: r.key + ".pmtiles", feature_count: r.coarse_cells }]
      }
    }));
    assert.throws(
      () => assembleCatalogs(root, config, expected, reports.slice(0, 1)),
      /Every region/
    );
    const a = assembleCatalogs(root, config, expected, reports),
      before = fs.readFileSync(path.join(a.catalogDir, "manifest.json"));
    assembleCatalogs(root, config, expected, reports);
    assert.deepEqual(fs.readFileSync(path.join(a.catalogDir, "manifest.json")), before);
    assert.equal(a.files.at(-1), "manifest.json");
    assert.equal(a.manifest.n_observations, 5);
    assert.equal(a.manifest.legacy_payloads, false);
    assert.throws(() =>
      assembleCatalogs(root, config, expected, [{ ...reports[0], status: "built" }, reports[1]])
    );
  }));
test("upload failure waits for active workers and stops scheduling more work", async () => {
  const seen = [];
  let release;
  const pending = new Promise((r) => {
    release = r;
  });
  const job = parallel([0, 1, 2, 3], 2, async (n) => {
    seen.push(n);
    if (n === 0) {
      await Promise.resolve();
      throw Error("failed");
    }
    await pending;
  });
  await Promise.resolve();
  await Promise.resolve();
  release();
  await assert.rejects(job, /failed/);
  assert.deepEqual(seen, [0, 1]);
});

test("TLS record failures retry the complete delivery and preserve its successful result", async () => {
  for (const failure of [
    Object.assign(Error("transport failed"), { code: "ERR_SSL_SSLV3_ALERT_BAD_RECORD_MAC" }),
    Object.assign(Error("write EPROTO:tlsv1 alert decrypt error:SSL alert number 51"), {
      code: "EPROTO"
    }),
    Object.assign(Error("TLS decryption alert"), { code: "ERR_SSL_TLSV1_ALERT_DECRYPT_ERROR" }),
    Error("write EPROTO:tlsv1 alert decrypt error:SSL alert number 51"),
    Error("A0330000:ssl/tls alert bad record mac:SSL alert number 20"),
    Object.assign(Error("wrapped transport failure"), {
      cause: Object.assign(Error("bad record"), {
        code: "ERR_SSL_DECRYPTION_FAILED_OR_BAD_RECORD_MAC"
      })
    })
  ]) {
    let attempts = 0;
    const delays = [];
    const result = await retryDelivery(
      async () => {
        if (++attempts === 1) throw failure;
        return "verified";
      },
      { wait: async (ms) => delays.push(ms) }
    );
    assert.equal(result, "verified");
    assert.equal(attempts, 2);
    assert.deepEqual(delays, [2000]);
  }
});

test("repeated TLS failures stop after three deliveries and retain the original error", async () => {
  const failure = Object.assign(Error("bad record"), {
    code: "ERR_SSL_SSLV3_ALERT_BAD_RECORD_MAC"
  });
  let attempts = 0;
  const delays = [];
  await assert.rejects(
    retryDelivery(
      async () => {
        attempts++;
        throw failure;
      },
      {
        wait: async (ms) => delays.push(ms)
      }
    ),
    (error) => error === failure
  );
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [2000, 4000]);
});

test("certificate, credential and immutable-file mismatches are not retried", async () => {
  for (const failure of [
    Object.assign(TypeError("fetch failed"), {
      cause: Object.assign(Error("certificate expired"), { code: "CERT_HAS_EXPIRED" })
    }),
    Object.assign(Error("TLS failed"), {
      code: "EPROTO",
      cause: Object.assign(Error("certificate hostname mismatch"), {
        code: "ERR_TLS_CERT_ALTNAME_INVALID"
      })
    }),
    Object.assign(Error("access denied"), { $metadata: { httpStatusCode: 403 } }),
    new assert.AssertionError({ message: "Existing immutable object hash differs" })
  ]) {
    let attempts = 0;
    await assert.rejects(
      retryDelivery(
        async () => {
          attempts++;
          throw failure;
        },
        {
          wait: async () => {
            throw Error("Unexpected retry");
          }
        }
      ),
      (error) => error === failure
    );
    assert.equal(attempts, 1);
  }
});
test("fine export preserves source counts, dates and closed grid geometry at negative coordinates", () =>
  temporary(async (root) => {
    const exe = process.env.DUCKDB_EXE || "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
      q = (s) => "'" + s.replaceAll("\\", "/").replaceAll("'", "''") + "'";
    const output = path.join(root, "cells.jsonl");
    await runDuckdb(
      exe,
      `COPY(SELECT -1::BIGINT AS ix,-1::BIGINT AS iy,3 AS count,1 AS n_genera,1 AS n_observers,NULL::VARCHAR AS last_observed,'2026-11-27' AS median_last10_observed) TO ${q(path.join(root, "square_summary.parquet"))}(FORMAT PARQUET); COPY(SELECT 12 AS observer_id,'tester' AS login) TO ${q(path.join(root, "observer_dictionary.parquet"))}(FORMAT PARQUET); SELECT 1;`,
      root,
      "setup"
    );
    const rows = await runDuckdb(exe, fineSql(root, output), root, "export");
    const feature = JSON.parse(fs.readFileSync(output, "utf8"));
    assert.equal(feature.properties.count, 3);
    assert.equal(feature.properties.last_observed, "");
    assert.equal(feature.properties.median_last10_observed, "2026-11-27");
    const ring = feature.geometry.coordinates[0];
    assert.equal(ring.length, 5);
    assert.deepEqual(ring[0], ring[4]);
    assert(ring[0][0] < 0 && ring[0][1] < 0);
    assert.equal(ring[2][0], 0);
    assert.equal(ring[2][1], 0);
    const dictionary =
      typeof rows[0].dictionary === "string" ? JSON.parse(rows[0].dictionary) : rows[0].dictionary;
    assert.equal(dictionary[12].login, "tester");
  }));
