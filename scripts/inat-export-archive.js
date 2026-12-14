const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");

function checksum(file) {
  const fd = fs.openSync(file, "r"),
    hash = crypto.createHash("sha256"),
    buffer = Buffer.alloc(2 * 1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0)
      hash.update(buffer.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function extractArchive(source, bankRoot) {
  const started = performance.now();
  source = path.resolve(source);
  bankRoot = path.resolve(bankRoot);
  fs.mkdirSync(bankRoot, { recursive: true });
  const sha256 = checksum(source),
    directory = path.join(bankRoot, sha256),
    archive = path.join(directory, "export.csv.zip");
  fs.mkdirSync(directory, { recursive: true });
  const reused = fs.existsSync(archive);
  if (reused) {
    if (checksum(archive) !== sha256) throw new Error("Banked archive checksum mismatch");
  } else {
    const partial = path.join(directory, "archive-" + crypto.randomUUID() + ".partial");
    fs.copyFileSync(source, partial, fs.constants.COPYFILE_EXCL);
    if (checksum(partial) !== sha256) throw new Error("Archive changed while being copied");
    fs.renameSync(partial, archive);
  }
  // Windows ships bsdtar with ZIP support. Stream only the explicitly validated
  // CSV entry to an agent-owned path; archive paths never become output paths.
  const entries = execFileSync("tar.exe", ["-tf", archive], { encoding: "utf8", windowsHide: true })
    .trim()
    .split(/\r?\n/);
  const csvs = entries.filter((x) => /^(?:\.\/)?observations-[0-9]+\.csv$/.test(x));
  const readmes = entries.filter((x) => /^(?:\.\/)?README\.txt$/.test(x));
  if (csvs.length !== 1 || readmes.length !== 1)
    throw new Error("Expected one observation CSV and one README");
  const readme = execFileSync("tar.exe", ["-xOf", archive, readmes[0]], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1024 * 1024
  });
  fs.writeFileSync(path.join(directory, "README.txt"), readme);
  const csv = path.join(directory, "observations.csv");
  if (!fs.existsSync(csv)) {
    const partial = path.join(directory, "csv-" + crypto.randomUUID() + ".partial");
    const fd = fs.openSync(partial, "wx");
    let result;
    try {
      result = spawnSync("tar.exe", ["-xOf", archive, csvs[0]], {
        windowsHide: true,
        stdio: ["ignore", fd, "pipe"],
        encoding: "utf8"
      });
    } finally {
      fs.closeSync(fd);
    }
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error("ZIP extraction failed: " + result.stderr);
    fs.renameSync(partial, csv);
  }
  const csv_sha256 = checksum(csv);
  const integrity = path.join(directory, "extraction.json");
  if (
    fs.existsSync(integrity) &&
    JSON.parse(fs.readFileSync(integrity, "utf8")).csv_sha256 !== csv_sha256
  )
    throw new Error("Previously extracted CSV checksum changed");
  const report = {
    archive,
    source_archive: source,
    sha256,
    reused,
    archive_bytes: fs.statSync(archive).size,
    csv,
    csv_bytes: fs.statSync(csv).size,
    csv_sha256,
    readme,
    bank_seconds: (performance.now() - started) / 1000
  };
  fs.writeFileSync(integrity, JSON.stringify({ ...report, readme: undefined }, null, 2) + "\n");
  return report;
}

module.exports = { extractArchive, checksum };
