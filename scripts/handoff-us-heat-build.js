// One-time, checkpoint-boundary handoff. Never resumes a job the user stopped.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { createHash } = require("node:crypto");
const run = promisify(execFile);
const config = require("../config/us-biodiversity-national.json");
const repo = path.resolve(__dirname, ".."),
  root = path.join(repo, ".netlify/usa-biodiversity/national", config.build_id);
const argument = (key) => process.argv[process.argv.indexOf(key) + 1];
const stateName = process.argv.includes("--state-file")
  ? argument("--state-file")
  : "performance-handoff.json";
assert(/^[a-z0-9-]+\.json$/.test(stateName), "Invalid handoff state filename");
const file = path.join(root, stateName);
const read = (name) => JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e.code === "ESRCH") return false;
    throw e;
  }
};
const receiptHash = (name) =>
  createHash("sha256")
    .update(fs.readFileSync(path.join(root, "receipts", name)))
    .digest("hex");
function save(state) {
  fs.writeFileSync(file + ".partial", JSON.stringify(state, null, 2) + "\n");
  fs.renameSync(file + ".partial", file);
}
function sameBuilder(state, lock, background, running) {
  return running && lock?.pid === state.previous_pid && background?.pid === state.previous_pid;
}
function checkpointReady(state, plan, receipt) {
  const region = plan.regions.find((item) => item.key === state.after_region);
  assert(region);
  if (receipt?.status !== "staged_verified") return false;
  assert.equal(receipt.build_id, config.build_id);
  assert.equal(receipt.source_sha256, config.source_sha256);
  assert.equal(receipt.policy_sha256, plan.policy_sha256);
  assert.equal(receipt.region, state.after_region);
  assert.equal(receipt.cells, region.cells);
  assert.equal(receipt.observations, region.observations);
  assert(receipt.files.length > 0);
  return true;
}
async function main() {
  const state = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(state.build_id, config.build_id);
  assert.equal(state.status, "waiting_for_verified_region");
  assert(Number.isSafeInteger(state.previous_pid) && state.previous_pid > 0);
  const builder = path.join(__dirname, "build-us-heat-national.js");
  const compiler = path.join(__dirname, "compile-national-tiles.py");
  const plan = read("plan.json");
  const linux = (value) =>
    value
      .replaceAll("\\", "/")
      .replace(/^([A-Za-z]):/, (_, drive) => "/mnt/" + drive.toLowerCase());
  for (;;) {
    if (
      !sameBuilder(
        state,
        read("build.lock.json"),
        read("background.json"),
        alive(state.previous_pid)
      )
    ) {
      save({
        ...state,
        status: "cancelled_builder_changed_or_stopped",
        ended_at: new Date().toISOString()
      });
      return;
    }
    const receiptFile = path.join(root, "receipts", state.after_region + ".json");
    const receipt = fs.existsSync(receiptFile)
      ? JSON.parse(fs.readFileSync(receiptFile, "utf8"))
      : null;
    if (checkpointReady(state, plan, receipt)) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  for (const [name, hash] of Object.entries(state.completed_receipts))
    assert.equal(receiptHash(name), hash, "A completed region receipt changed");
  // Assert the scoped Linux compiler is idle before and after stopping only
  // this builder's Windows process tree. Never kill an unrelated WSL process.
  await run(
    "wsl.exe",
    ["--exec", "python3", linux(compiler), "--assert-idle-root", linux(path.join(root, "scratch"))],
    { windowsHide: true }
  );
  const expected = builder.replaceAll("'", "''");
  const script = `$p=Get-CimInstance Win32_Process -Filter 'ProcessId = ${state.previous_pid}'; if (!$p -or $p.Name -ne 'node.exe' -or !$p.CommandLine.Contains('${expected}') -or $p.CommandLine -notmatch '--stage run') { throw 'Builder identity changed' }; & taskkill.exe /PID ${state.previous_pid} /T /F; if ($LASTEXITCODE -ne 0) { throw 'Could not stop previous builder' }`;
  await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true
  });
  for (let n = 0; alive(state.previous_pid); n++) {
    assert(n < 60, "Previous builder did not stop");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  await run(
    "wsl.exe",
    ["--exec", "python3", linux(compiler), "--assert-idle-root", linux(path.join(root, "scratch"))],
    { windowsHide: true }
  );
  save({
    ...state,
    status: "starting_native_builder",
    checkpoint_observations: read("receipts/" + state.after_region + ".json").observations
  });
  const result = await run(process.execPath, [builder, "--stage", "start"], {
    cwd: repo,
    windowsHide: true
  });
  const background = read("background.json");
  assert(background.pid !== state.previous_pid && alive(background.pid));
  save({
    ...state,
    status: "complete",
    new_pid: background.pid,
    completed_at: new Date().toISOString(),
    result: result.stdout.trim()
  });
}
if (require.main === module && process.argv.includes("--watch")) {
  main().catch((error) => {
    const state = JSON.parse(fs.readFileSync(file, "utf8"));
    save({
      ...state,
      status: "failed_safe",
      error: error.stack,
      ended_at: new Date().toISOString()
    });
    console.error(error.stack);
    process.exitCode = 1;
  });
} else if (require.main === module) {
  const previous = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  if (previous?.watcher_pid && alive(previous.watcher_pid))
    throw Error("Performance handoff already queued");
  const pid = read("build.lock.json").pid;
  assert.equal(pid, read("background.json").pid);
  assert(alive(pid));
  const completed_receipts = Object.fromEntries(
    fs
      .readdirSync(path.join(root, "receipts"))
      .filter(
        (name) => name.endsWith(".json") && read("receipts/" + name).status === "staged_verified"
      )
      .map((name) => [name, receiptHash(name)])
  );
  const state = {
    build_id: config.build_id,
    status: "waiting_for_verified_region",
    after_region: process.argv.includes("--after-region") ? argument("--after-region") : "-137_45",
    previous_pid: pid,
    queued_at: new Date().toISOString(),
    threads: 4,
    working_filesystem: "WSL native",
    completed_receipts
  };
  assert(/^-?\d+_-?\d+$/.test(state.after_region));
  assert(read("plan.json").regions.some((region) => region.key === state.after_region));
  save(state);
  const out = fs.openSync(path.join(root, "performance-handoff.log"), "a");
  const child = spawn(process.execPath, [__filename, "--watch", "--state-file", stateName], {
    cwd: repo,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", out, out]
  });
  child.once("error", (error) => {
    save({ ...state, status: "failed_to_start", error: error.stack });
    process.exitCode = 1;
  });
  child.once("spawn", () => {
    save({ ...state, watcher_pid: child.pid });
    child.unref();
    console.log(JSON.stringify({ ...state, watcher_pid: child.pid }));
  });
  fs.closeSync(out);
}
module.exports = { sameBuilder, checkpointReady };
