# Vistas

Tap the framed mountains in the Tool Wheel to open Vistas. Hold the centered icon for 650 ms to save privately. Movement of six pixels cancels the shortcut. Guests can browse, and saving, bookmarking and reporting require a GridWild account.

## Release

1. Apply `supabase/migrations/20261226000000_vistas.sql` after the account migrations. It creates the three RLS-protected tables, geographic index, service-only RPC and private `gridwild-vistas` bucket. Use the existing Supabase URL and service role key in Netlify. Keep the bucket private and do not add client read policies.
2. Publish the client and `netlify/functions/vistas.js` together using the usual offline manifest build. The public link format is `/?vista=<uuid>`. The existing guest bootstrap supplies a session for these reads.
3. Test with two accounts. Publish a sample, bookmark it with the other account, then make it private. Refresh the gallery and follow the old link. Both the thumbnail and state must be unavailable. Review reports in `public.vista_reports`.
4. To isolate a client problem, open `/?vistas=off`. Reverting the client and endpoint leaves saved data intact. The migration does not modify existing survey, party, observation or quest tables.

## How it works

- `js/gw-vista-state.js` normalizes v1 on the server and client. `js/gw-vista-map.js` captures the map before showing the gallery, reusing the Survey Designer camera snapshot. It stores both manual and effective zoom, camera span, heading, pitch and framing. Different screen shapes use the HUD's adaptive framing. Opening a Vista pauses GPS follow. Tap the GPS control to follow again.
- Seasons follow GridWild’s rolling three-month filter. The current HUD supports iconic group filters. Only supported settings are saved. Private filters, observations, live positions, selection contents, fog history and account-specific overlays are excluded. A public Vista still discloses the exact center, which may coincide with the creator's position.
- The two renderers produce 640 × 400 JPEG previews on demand. The 2D compositor reads an allowlist of map canvases and tiles. The 3D compositor reuses the current scene with the SVG renderer and removes personal and interactive layers. The SVG preview can differ slightly from WebGL. A missing picture never prevents saving. To regenerate one, open the Vista, let it load and choose Refresh thumbnail from its menu. Update with current view replaces the composition as well.
- `js/gw-vistas.js` and `css/gw-vistas.css` implement the gallery and editor. Gallery pages load 12 records, then request their images as a batch. Nearby uses the latest GPS fix only for sorting, and In this area uses the current map bounds or the 3D scene's grid extent. Popular counts bookmarks. A copy is independent, including its thumbnail. Unpublishing removes bookmark references but cannot recall independent copies or previously downloaded images.
- The server verifies the existing player session, derives account identity and calls the privileged database function. Preview bytes use the same visibility checks as records. No public or signed URLs are issued. Storage deletion is best-effort after a successful replacement or deletion. Failed removals are logged for cleanup.

## Local verification

The optional tests use `@electric-sql/pglite` and `playwright-core` on the Node module path, plus Chrome (override with `CHROME_PATH`). No production accounts or database keys are required.

```powershell
$env:NODE_PATH = (Resolve-Path .netlify/party-tools/node_modules).Path
npm.cmd run test:vistas
npm.cmd run test:vistas:browser
```

The tests run the SQL migration in disposable Postgres with a minimal account fixture, an in-memory storage adapter and simulated sessions. The browser test runs against the walking simulator. Setting `GW_WALK_MAP=1` switches to a public map tile smoke test. Set `GW_SCREENSHOTS=1` to write previews under `.netlify`.
