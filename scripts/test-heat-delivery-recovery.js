const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { isTransientDeliveryError, recoverDelivery } = require("./heat-delivery-recovery");
const { parallel, retryDelivery, stageRegion } = require("./build-us-heat-national");
const { fingerprints } = require("./publish-us-basemap");
const transport = () => Object.assign(Error("temporary TLS transport failure"), { code: "EPROTO" });

test("long outages recover past the short retry limit, with delays capped at five minutes", async () => {
  let attempts = 0;
  const delays = [],
    states = [];
  const result = await recoverDelivery(
    async () => {
      if (++attempts <= 12) throw transport();
      return "delivered";
    },
    { wait: async (ms) => delays.push(ms), onState: (s) => states.push(s), now: () => 0 }
  );
  assert.equal(result, "delivered");
  assert.equal(attempts, 13);
  assert.deepEqual(delays.slice(0, 6), [15000, 30000, 60000, 120000, 240000, 300000]);
  assert(delays.every((ms) => ms <= 300000));
  assert.equal(states.at(-1).status, "healthy");
  assert.equal(states.at(-1).failures, 12);
  assert.equal(
    states.find((s) => s.status === "waiting_to_retry").retry_at,
    "1970-01-01T00:00:15.000Z"
  );
});

test("new transport errors, DNS outages, timeouts and service throttling are recoverable", () => {
  for (const error of [
    transport(),
    Object.assign(Error("new TLS transport alert"), { code: "ERR_SSL_SSLV3_ALERT_INTERNAL_ERROR" }),
    Object.assign(Error("offline"), { code: "ENETUNREACH" }),
    Object.assign(Error("offline"), { code: "EPIPE" }),
    Object.assign(Error("dns"), { code: "EAI_AGAIN" }),
    Object.assign(Error("wrapped"), {
      cause: Object.assign(Error("timeout"), { code: "UND_ERR_BODY_TIMEOUT" })
    }),
    Object.assign(Error("throttled"), { $metadata: { httpStatusCode: 429 } })
  ])
    assert.equal(isTransientDeliveryError(error), true);
});

test("bad credentials, certificate failures, corrupted data and programming errors stop for attention", async () => {
  for (const failure of [
    Object.assign(Error("forbidden"), { $metadata: { httpStatusCode: 403 } }),
    Object.assign(Error("protocol mismatch"), { code: "ERR_SSL_WRONG_VERSION_NUMBER" }),
    Object.assign(TypeError("fetch failed"), {
      cause: Object.assign(Error("expired"), { code: "CERT_HAS_EXPIRED" })
    }),
    Object.assign(transport(), { message: "certificate verify failed" }),
    new assert.AssertionError({ message: "immutable hash mismatch" }),
    TypeError("Cannot read properties of undefined")
  ]) {
    let attempts = 0;
    const states = [];
    await assert.rejects(
      recoverDelivery(
        async () => {
          attempts++;
          throw failure;
        },
        {
          wait: async () => assert.fail("Permanent errors must not wait"),
          onState: (s) => states.push(s)
        }
      ),
      (error) => error === failure
    );
    assert.equal(attempts, 1);
    assert.equal(states.at(-1).status, "action_required");
  }
});

test("a simultaneous permanent worker failure wins over a transport failure after workers drain", async () => {
  const fatal = new assert.AssertionError({ message: "hash mismatch" }),
    seen = [];
  await assert.rejects(
    parallel([0, 1], 2, async (n) => {
      await Promise.resolve();
      seen.push(n);
      throw n === 0 ? transport() : fatal;
    }),
    (error) => error === fatal
  );
  assert.deepEqual(seen, [0, 1]);
});

test("cancelling during a backoff prevents another delivery attempt", async () => {
  const controller = new AbortController();
  let attempts = 0;
  await assert.rejects(
    recoverDelivery(
      async () => {
        attempts++;
        throw transport();
      },
      { signal: controller.signal, wait: async () => controller.abort() }
    ),
    { name: "AbortError" }
  );
  assert.equal(attempts, 1);
});

test("failure to persist recovery state stops instead of hiding a disk error", async () => {
  const disk = Object.assign(Error("disk full"), { code: "ENOSPC" });
  let attempts = 0;
  await assert.rejects(
    recoverDelivery(async () => attempts++, {
      onState: () => {
        throw disk;
      }
    }),
    (error) => error === disk
  );
  assert.equal(attempts, 0);
});

test("a real region resumes only unfinished files after retry exhaustion and commits its receipt once verified", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gwdelivery-")),
    region = "-1_2",
    build = "gridwild_us_inat_usa_test",
    scratch = path.join(root, "scratch", region),
    packed = path.join(scratch, "packed");
  assert(
    path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep) &&
      path.basename(root).startsWith("gwdelivery-")
  );
  try {
    fs.mkdirSync(packed, { recursive: true });
    fs.writeFileSync(path.join(root, "source-bank"), "keep");
    fs.writeFileSync(
      path.join(scratch, "scratch-owner.json"),
      JSON.stringify({ build_id: build, region })
    );
    const files = [];
    for (const name of ["a.json", "b.json"]) {
      const local = path.join(packed, name);
      fs.writeFileSync(local, JSON.stringify({ name }));
      files.push({
        file: `regions/${region}/${name}`,
        local_file: name,
        bytes: fs.statSync(local).size,
        ...(await fingerprints(local))
      });
    }
    const report = {
      build_id: build,
      source_sha256: "source",
      region,
      status: "built",
      bytes: files.reduce((n, f) => n + f.bytes, 0),
      files
    };
    const calls = {},
      verified = [],
      states = [];
    await stageRegion(
      {},
      root,
      { build_id: build, source_sha256: "source", upload_concurrency: 1 },
      report,
      {
        put: async (client, key, body) => {
          const name = path.basename(key);
          calls[name] = (calls[name] || 0) + 1;
          const chunks = [];
          for await (const chunk of body()) chunks.push(chunk);
          assert.equal(JSON.parse(Buffer.concat(chunks)).name, name);
          if (name === "b.json" && calls[name] <= 3) throw transport();
        },
        check: async (url, file) => verified.push(file.local_file),
        retry: (work) => retryDelivery(work, { wait: async () => {} }),
        recovery: (r, details, work, progress) =>
          recoverDelivery(work, {
            wait: async () => {},
            onState: (state) => states.push({ ...state, ...progress() })
          })
      }
    );
    assert.deepEqual(calls, { "a.json": 1, "b.json": 4 });
    assert.deepEqual(verified, ["a.json", "b.json"]);
    assert.equal(states.find((s) => s.status === "waiting_to_retry").verified_files, 1);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(root, "receipts", region + ".json"))).status,
      "staged_verified"
    );
    assert.equal(fs.existsSync(scratch), false);
    assert.equal(fs.readFileSync(path.join(root, "source-bank"), "utf8"), "keep");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
