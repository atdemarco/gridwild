/* global window, document, navigator */
const { chromium } = require("playwright-core");
const { createServer } = require("./server");
const samples = require("./samples.json");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const { performance } = require("node:perf_hooks");
process.chdir(__dirname);

async function main() {
  const server = createServer();
  const requests = [];
  server.on("request", (req) => requests.push(req.url));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"
    });
    const context = await browser.newContext({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 }
    });
    async function open() {
      const page = await context.newPage();
      page.on("console", (msg) => {
        if (msg.type() === "error" && !/^(INFO|WARNING):/.test(msg.text()))
          console.error(msg.text().slice(0, 450));
      });
      page.on("pageerror", (err) => console.error(err.message));
      const start = performance.now();
      await page.goto(origin);
      await page.waitForFunction(
        () =>
          window.lab &&
          document.getElementById("status").textContent !== "Preparing offline files…",
        null,
        { timeout: 20000 }
      );
      const boot = await page.evaluate(() => window.lab.ready);
      boot.pageMs = performance.now() - start;
      console.log("Boot", JSON.stringify(boot));
      return { page, boot };
    }
    const initial = await open();
    const field = process.argv.includes("--field");
    const file = (i) => "data/" + i + (samples[i][0] === "Coffee" ? ".png" : ".jpg");
    async function predict(page, input) {
      // Inject file from disk. Do not send photos to the loopback server.
      await page.locator("#file").setInputFiles(input);
      await page.waitForFunction(() => !document.getElementById("file").disabled);
      return page.evaluate(() => {
        if (!window.lab.last) throw Error(document.getElementById("verdict").textContent);
        return window.lab.last;
      });
    }
    const first = field ? null : await predict(initial.page, file(0));
    if (first) console.log("First photo", JSON.stringify(first));
    await initial.page.close();
    const before = requests.length;
    await context.setOffline(true);
    await new Promise((resolve) => server.close(resolve));
    const { page, boot } = await open();
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    if (field) {
      await require("./field-run")((path) => predict(page, path), browser.version());
      assert.equal(requests.length, before);
      assert.equal(await page.evaluate(() => navigator.onLine), false);
      console.log("Offline check passed");
      return;
    }
    const offlineFirst = await predict(page, file(0));
    assert.deepEqual(offlineFirst.ranked, first.ranked);
    const results = [];
    const smoke = process.argv.includes("--smoke");
    for (let repeat = 0; repeat < (smoke ? 1 : 5); repeat++) {
      for (const [i, [label, expected]] of samples.entries()) {
        const prediction = await predict(page, file(i));
        assert.equal(prediction.ranked.length, 7);
        if (repeat) assert.deepEqual(prediction.ranked, results[i].ranked);
        if (i === 2 && repeat === 0) {
          fs.mkdirSync("results", { recursive: true });
          await page.screenshot({ path: "results/preview.png", fullPage: true });
        }
        if (repeat === 0)
          console.log(label, expected, prediction.ranked[0], prediction.width, prediction.height);
        results.push({ label, expected, ...prediction });
      }
    }
    assert.equal(requests.length, before);
    const summary = {};
    for (const key of ["prepareMs", "inferenceMs", "totalMs"]) {
      const ordered = results.map((r) => r[key]).sort((a, b) => a - b);
      const quantile = (p) => ordered[Math.ceil(p * ordered.length) - 1];
      summary[key] = { median: quantile(0.5), p95: quantile(0.95), max: quantile(1) };
    }
    console.log(
      JSON.stringify({ summary, offlineFirstMs: offlineFirst.totalMs, bytes: server.sizes })
    );
    fs.mkdirSync("results", { recursive: true });
    fs.writeFileSync(
      smoke ? "results/smoke.json" : "results/latest.json",
      JSON.stringify(
        {
          date: new Date(),
          cpu: os.cpus()[0].model,
          chrome: browser.version(),
          sizes: server.sizes,
          requests,
          initial: initial.boot,
          first,
          offline: boot,
          offlineFirst,
          summary,
          results
        },
        null,
        2
      )
    );
  } finally {
    if (browser) await browser.close();
    if (server.listening) server.close();
  }
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
