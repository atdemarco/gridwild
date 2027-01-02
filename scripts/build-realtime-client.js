// Offline build. Use the Supabase versions from the project's npm lock.
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const packages = path.join(root, "node_modules/@supabase");
const phoenix = fs.readFileSync(path.join(packages, "phoenix/LICENSE.md"), "utf8");
const license = phoenix.replace("Copyright (c) 2014 Chris McCord",
  "Copyright (c) 2020 Supabase\nCopyright (c) 2014 Chris McCord").trim();
require("esbuild").buildSync({
  stdin: { contents: 'export {RealtimeClient} from "@supabase/realtime-js";', resolveDir: root },
  outfile: path.join(root, "vendor/gw-realtime.js"),
  minify: true, bundle: true, format: "iife", globalName: "GridWildRealtime", platform: "browser",
  banner: { js: "/*! @supabase/realtime-js and @supabase/phoenix\n" + license + "\n*/" }
});
