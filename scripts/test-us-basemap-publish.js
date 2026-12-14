const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  publicManifest,
  assertPlan,
  validatePromotion,
  verifyRange
} = require("./publish-us-basemap");
const { structuredClone } = globalThis;
function fixture() {
  const build = "gridwild_osm_protomaps_usa_test";
  const prefix = `osm/protomaps/shards/${build}/`;
  return {
    schema_version: "gridwild.osm-basemap-shards.v1",
    build_id: build,
    region: { id: "usa" },
    shard_count: 275,
    provenance: { source_url: "https://build.protomaps.com/20261208.pmtiles" },
    source: { kind: "file", value: "C:/private/source.pmtiles" },
    manifest: {
      remote_key: prefix + "manifest.json",
      url: "https://assets.gridwild.com/" + prefix + "manifest.json",
      local_path: "C:/private/manifest.json"
    },
    shards: Array.from({ length: 275 }, (_, i) => ({
      id: `part_${i}`,
      bytes: 1000000,
      maxzoom: 15,
      pmtiles: { header: { maxzoom: 15 } },
      remote_key: prefix + `shards/part_${i}.pmtiles`,
      url: "https://assets.gridwild.com/" + prefix + `shards/part_${i}.pmtiles`
    }))
  };
}
test("public manifest removes local paths while retaining the exact archive layout", () => {
  const source = fixture(),
    result = publicManifest(source);
  assert.equal(result.manifest.local_path, undefined);
  assert.equal(result.source.value, source.provenance.source_url);
  assert.deepEqual(result.shards, source.shards);
  assert.equal(source.source.kind, "file");
});
test("publication refuses partial layouts, duplicate objects, oversized files, and another CDN", () => {
  assert.doesNotThrow(() => assertPlan(fixture()));
  const revised = fixture();
  revised.manifest.remote_key = revised.manifest.remote_key.replace(
    "manifest.json",
    "manifest-cdn1.json"
  );
  revised.manifest.url = revised.manifest.url.replace("manifest.json", "manifest-cdn1.json");
  assert.doesNotThrow(() => assertPlan(revised));
  for (const change of [
    (m) => {
      m.shards = m.shards.slice(0, 1);
      m.shard_count = 1;
    },
    (m) => {
      m.shards[1] = m.shards[0];
    },
    (m) => {
      m.shards[0].bytes = 300000000;
    },
    (m) => {
      m.shards[0].url = "https://other.example/file.pmtiles";
    },
    (m) => {
      m.manifest.remote_key = m.manifest.remote_key.replace("manifest.json", "../current.json");
    }
  ]) {
    const candidate = fixture();
    change(candidate);
    assert.throws(() => assertPlan(candidate));
  }
});
test("live promotion requires complete CDN verification and the matching deployed-app browser run", () => {
  const manifest = fixture(),
    hash = "expected-hash";
  const verification = { build_id: manifest.build_id, manifest_sha256: hash, files: 275 };
  const browser = {
    remote: true,
    build_id: manifest.build_id,
    manifest_url: manifest.manifest.url,
    manifest_sha256: hash,
    app_url: "https://www.gridwild.com/",
    counts: { requests: 1 },
    errors: [],
    checks: Array.from({ length: 52 }, () => ({ passed: true }))
  };
  assert.doesNotThrow(() => validatePromotion(manifest, hash, verification, browser));
  for (const change of [
    (b) => {
      b.remote = false;
    },
    (b) => {
      b.manifest_sha256 = "other";
    },
    (b) => {
      b.build_id = "old";
    },
    (b) => {
      b.checks[0].passed = false;
    },
    (b) => {
      b.checks = b.checks.slice(0, 1);
    },
    (b) => {
      b.errors.push("range failure");
    },
    (b) => {
      b.app_url = "http://localhost/";
    }
  ]) {
    const report = structuredClone(browser);
    change(report);
    assert.throws(() => validatePromotion(manifest, hash, verification, report));
  }
  assert.throws(() => validatePromotion(manifest, hash, { ...verification, files: 1 }, browser));
});

test("CDN verification retries a timeout with a fresh connection, while keeping byte comparisons", async () => {
  const calls = [];
  const shard = { id: "sample", bytes: 10, url: "https://assets.gridwild.com/sample.pmtiles" };
  await verifyRange(shard, "local", 0, 4, {
    fetch: async (_url, options) => {
      calls.push(options);
      if (calls.length === 1)
        throw Object.assign(new Error("temporary timeout"), { name: "TimeoutError" });
      return new globalThis.Response("test", {
        status: 206,
        headers: {
          "Content-Length": "4",
          "Content-Range": "bytes 0-3/10",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, immutable"
        }
      });
    },
    read: async () => Buffer.from("test"),
    wait: async () => {}
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].headers.Connection, "close");
});

test("a full-file response and differing bytes remain hard failures rather than retry successes", async () => {
  const shard = { id: "sample", bytes: 10, url: "https://assets.gridwild.com/sample.pmtiles" };
  for (const status of [200, 206]) {
    let calls = 0;
    await assert.rejects(
      verifyRange(shard, "local", 0, 4, {
        fetch: async () => {
          calls++;
          return new globalThis.Response("oops", {
            status,
            headers: {
              "Content-Length": "4",
              "Content-Range": "bytes 0-3/10",
              "Access-Control-Allow-Origin": "*",
              "Cache-Control": "public, immutable"
            }
          });
        },
        read: async () => Buffer.from("test"),
        wait: async () => {}
      }),
      /CDN verification failed/
    );
    assert.equal(calls, 1);
  }
});
