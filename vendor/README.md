# Vendored Browser Assets

These files are checked in so GridWild can boot and render maps without relying
on public JavaScript CDNs during demos or production traffic.

- `gw-realtime.js` bundles just the Supabase Realtime client and its Phoenix
  transport. The MIT notices are embedded. With esbuild 0.28.0 on NODE_PATH,
  run `node scripts/build-realtime-client.js` after updating the npm lock.

- `wmm2025.js` uses [geomagnetism 0.2.0](https://github.com/naturalatlas/geomagnetism)
  (Apache-2.0, included license) and only the [WMM2025](https://www.ncei.noaa.gov/products/world-magnetic-model)
  coefficients. Replace before January 2030. To regenerate from the project root,
  run `npm install --prefix .netlify/compass-tools --ignore-scripts --no-audit --no-fund --no-save geomagnetism@0.2.0 esbuild@0.25.12`
  then `node scripts/build-compass-model.js`. The regular build needs neither package.

- `leaflet/`: Leaflet 1.9.4 CSS, JavaScript, and default marker images from
  `https://unpkg.com/leaflet@1.9.4/dist/`.
- `protomaps-leaflet/`: Protomaps Leaflet browser bundle from
  `https://unpkg.com/protomaps-leaflet/dist/protomaps-leaflet.js`.
- `pmtiles/`: PMTiles 3.2.1, Mapbox Vector Tile 1.3.1, PBF 3.3.0,
  Point Geometry 0.1.0, and IEEE754 1.2.1 ESM bundles from jsDelivr.
- `qrcode.js`: qrcode-generator 2.0.4 (MIT), from the npm package's
  `dist/qrcode.js`. Party invitation codes are generated entirely on-device.

The PMTiles support modules have local relative imports where the CDN bundle
originally referenced other jsDelivr package URLs. Refresh these files from
upstream as a deliberate maintenance task rather than editing the minified
bundles by hand.
