# GridWild walking simulator

Run `npm run dev:walk` from the repo root, then open [localhost:8891](http://localhost:8891/) in Chrome. Stop the server with Ctrl+C in that terminal. The regular Netlify preview and live website have no simulator controls.

- Hold W or ↑ to enter Rabaut Park. Starting just south of the park at 2 m/s, allow about 16 seconds for the first announcement. Use WASD, arrow keys, or the direction buttons under **Simulated GPS**.
- Choose **Place**, then click or tap a point on the main map. Press Escape to cancel. Panning still works normally. Use Recenter to restore follow lock.
- Open **Simulated GPS** to change speed or accuracy. A 100 m fix is too uncertain for the patch banner. Choose 5 m to resume normal detection.
- **Rabaut start** returns to the original point with 5 m accuracy and follow lock. It preserves the selected speed and local fog progress.
- This is a local guest. Personal coverage has no real iNaturalist observations, so the banner shows a dash. Tap it for community coverage when public map data is available.

The loopback server injects the controls and a simulated browser geolocation provider into its own copy of the HTML. The app's existing location watch, geofencing, HUD and fog code handle each fix. Browser data stays on this separate origin. The server answers bootstrap reads with local fixtures and rejects account writes. Its only upstream requests are public basemap and heat data reads at assets.gridwild.com. Map viewing still uses network bandwidth.

Run `npm run test:walk` to check server isolation. The optional `npm run test:walk:browser` needs Chrome or Edge and playwright-core on the Node module path. It starts a temporary loopback server with a small offline park fixture. Set `GW_WALK_MAP=1` to check the actual public park tiles, and `GW_SCREENSHOTS=1` to save phone previews in .netlify.

To remove the simulator, remove this directory, the three walk scripts in package.json, and the simulator exclusion in .netlifyignore. No app code or production configuration needs to be restored.
