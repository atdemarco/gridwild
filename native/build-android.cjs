const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const android = path.join(__dirname, "android");
const win = process.platform === "win32";
// Reuse this checkout's isolated SDK and signing identity when present.
const tools = path.resolve(__dirname, "../.netlify/native-tools");
if (win && fs.existsSync(path.join(tools, "sdk"))) {
  const jdk = fs.readdirSync(tools).find(name => name.startsWith("jdk-21"));
  if (jdk) process.env.JAVA_HOME = path.join(tools, jdk);
  process.env.ANDROID_HOME = path.join(tools, "sdk");
  process.env.GRADLE_USER_HOME = path.join(tools, "gradle");
  process.env.ANDROID_USER_HOME = path.join(tools, "android-user");
}
execFileSync(win ? "gradlew.bat" : "./gradlew", [":app:testDebugUnitTest", ":app:assembleDebug", "--max-workers=2", "--no-daemon"], {
  cwd: android, shell: win, stdio: "inherit"
});
const out = path.join(__dirname, "artifacts");
fs.mkdirSync(out, { recursive: true });
const apk = path.join(out, "GridWild-debug.apk");
fs.copyFileSync(path.join(android, "app/build/outputs/apk/debug/app-debug.apk"), apk);
console.log(apk);
