// Rebuild the offline browser asset. See vendor/README.md for pinned dependencies.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const tools = path.join(root, ".netlify/compass-tools");
const esbuild = require(path.join(tools, "node_modules/esbuild"));
const source = path.join(tools, "node_modules/geomagnetism");
const output = path.join(root, "vendor");

esbuild.buildSync({
  stdin: {
    resolveDir: source,
    contents: `
      const Model = require("./lib/model.js");
      const data = require("./data/wmm-2025.json");
      // NOAA specifies the 2025.0–2030.0 epoch. Use the epoch boundary
      // rather than the package's five-year anniversary of file creation.
      const model = new Model({...data, end_date: "2030-01-01T00:00:00Z"});
      window.GridWildMagneticModel = (lat, lng, date) => {
        const year = date.getUTCFullYear();
        if (!(year >= 2025 && year < 2030)) return null;
        const field = model.getTimedModel(date).point([lat, lng]);
        // Magnetic north is unreliable in the polar blackout zones.
        return field.h >= 2000 && Number.isFinite(field.decl) ? field.decl : null;
      };
    `
  },
  bundle: true,
  minify: true,
  banner: {
    js: "/*! Natural Atlas geomagnetism 0.2.0, Apache-2.0 (see geomagnetism-LICENSE.txt). Bundled for GridWild with WMM2025 only. See scripts/build-compass-model.js. */"
  },
  outfile: path.join(output, "wmm2025.js")
});
fs.copyFileSync(path.join(source, "LICENSE"), path.join(output, "geomagnetism-LICENSE.txt"));
