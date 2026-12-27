# Here 3D

Here loads classic scripts in order through `ensureGridWildHerePanelLoaded`.
The panel controls the view. The world builder and SVG renderer also run in Node
without Leaflet, browser storage, a network or a DOM.

## Living World · LW1 and LW2 camera study

Run `node scripts/walk-simulator/server.js --camera` and open
[Camera study](http://localhost:8892/camera). The display selector changes the
actual viewport of the HUD. The surrounding page scales the preview to fit.
Select a location and lighting, then try **1 Original**, **2 Walk** and
**3 Scout**. Changes to the camera preserve an orbit, the GPS position and
manual zoom. Changing the location or lighting starts a fresh scene.
Use the full-size link to access the ordinary simulator controls.

The comparison uses the local simulator account and reads public map tiles.
It shares the daily local preview terrain allowance across scenes. The study
reports when only standard terrain is available. Automated captures use fresh
browser contexts per location and require detailed terrain. No live account,
production camera setting, new asset service or server-side flag is required.

Full-screen walking uses **Walk** by default. From 1× to 0.32× manual zoom
it eases into **Scout**. At 1.65× and closer, inspection uses the original
projection. Landscape retains its existing framing at 1×. The simulator
can also pin the original camera or Scout for comparison.

`js/gw-here-framing.js` adjusts the per-frame view before picking, the
mini-map cone and rendering. It leaves the Here inset and explicit area
views alone. To restore the pre-LW camera for one session, append
`?framing3d=original`. The older `?framing3d=classic` also disables the
landscape adaptation. A missing framing module falls back to the pre-LW view.

New Vistas capture the visible composition. Opening a Vista uses its saved
camera, including legacy scenes without a span. Zooming within a Vista
keeps the scenic controls. GPS or leaving 3D restores the pre-Vista walking
zoom and manual pitch so the automatic tilt is never applied twice.

### Reference measurements

Capture the Explorer lens facing north with simulated GPS lock at Rabaut Park.
The percentages below measure the center horizon from the top of the screen
using the sky gradient. They include distant ridges and vary with slope.

| Display and manual zoom | Original | Walk | Scout |
| --- | ---: | ---: | ---: |
| 390 × 844 at 1× | 40.1% | 31.9% | 17.0% |
| 390 × 844 at 0.32× | 47.1% | 28.2% | 28.2% |
| 844 × 390 at 1× | 22.3% | 22.3% | 18.5% |
| 1366 × 768 at 1× | 22.3% | 22.3% | 18.5% |

Run from the repo root with `playwright-core` on `NODE_PATH`. The capture
script writes local PNGs, a comparison gallery and JSON under
`.netlify/living-world/`. Save a copy before repeating a run with the same
lighting and backend. The map data can change independently of the code.

```sh
node --test scripts/walk-simulator/test.js
node scripts/walk-simulator/compare-framing.js --all
node scripts/walk-simulator/compare-framing.js --sky=sunset
node scripts/walk-simulator/compare-framing.js --sky=night --svg
node scripts/walk-simulator/compare-framing.js --timing
node scripts/walk-simulator/compare-framing.js --timing --reverse
```

The quick set covers Rabaut Park, Rock Creek and Yosemite. The full set adds
Georgetown University, Midtown, Central Park, San Francisco, Key Largo, the
Sonoran Desert and the Boulder foothills. Daylight runs include screen rotation,
desktop framing and a two-finger pinch to minimum zoom. Check the simultaneous
visibility of the explorer, paths and nearby heat, especially uphill and near
the camera button. The script checks center picking and clearances. Compare
the screenshots visually for clutter, visible gaps and terrain intersections.

For timings, run each profile in a fresh context on the same computer at
the same load. Check idle redraws, a drag out and back, and four seconds of
walking. Draw time covers SVG generation through DOM mutation on frames that
reuse the grid. Drag response starts at pointer movement and ends at the next
render submission. Intervals include rebuilds. None measures GPU completion,
display presentation or phone battery usage. Confirm those on a physical phone
before changing defaults.

## Living World · LW3 movement and responsiveness

Open the [local Walk preview](http://localhost:8892/camera) and
[previous motion](http://localhost:8892/camera?motion3d=classic) with the
same location, lighting and camera. The second link disables LW3 for that
session. **Original** in the camera study changes framing independently.
Hold W, turn with A or D, stop, then drag to orbit and resume walking.
Check the return after three seconds of travel and the turn through north.

The full-screen walking camera eases into each accepted GPS segment and
brakes at the fix. A new fix carries forward only velocity along the new
segment. The direction filter ignores changes under 0.75° relative to the
last accepted heading and carries turn speed across sensor updates. The
compass still takes priority over travel. Orbit return follows one continuous
arc even if the phone turns past the opposite bearing. GPS data, the 2D HUD,
the Here inset and saved Vista framing are unchanged.

WebGL targets 30 draws per second for animated walking and up to 60 during
direct gestures. The browser frame clock also coalesces two-finger updates.
After sustained expensive draws, the targets drop to 20 and 30 and the
renderer uses the smaller window and roof detail budgets during motion.
The normal budgets return on settling. Building corner elevations are reused
only while the same building and elevation sampler remain valid. The SVG
fallback retains its conservative redraw interval. All rates are ceilings,
and the controller measures CPU submission time only.

Run each command separately on an otherwise idle machine. Compare the
intervals and input latency as well as draw cost. The `limited` count
reports frames using reduced decoration.

```sh
node scripts/walk-simulator/compare-framing.js --timing --walk-only --classic-motion
node scripts/walk-simulator/compare-framing.js --timing --walk-only
```

## Living World · LW4.1 and LW4.2 rendering costs and geometry reuse

Compare [current geometry](http://localhost:8892/camera) with
[previous geometry](http://localhost:8892/camera?geometry3d=classic).
The second link keeps LW3 motion and turns off the new caches. Use the
same query parameter on the ordinary HUD. LW4 applies to full-screen
WebGL walking and free exploration. Saved Vista cameras, the Here inset,
survey planning, explicit selections and the SVG fallback keep their
existing rendering path.

The near-road renderer retains clipped segments and their elevations in
the prepared scene. It keeps one strip per feature, including caps and
mitered joins. Changes to visible endpoints or terrain subdivisions
replace that strip. A different scene, clipping bounds or elevation sampler
starts a fresh cache. Reprojection, junction gaps, visibility, highlights,
labels and picking still run against the current view. Wall colors are
reused for a given building, sky and style. Screen coordinates are shared
between adjoining walls and roofs only within the same frame.

Run with the simulator dependencies and Chrome configured as above.

```sh
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --classic-geometry
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile
node scripts/walk-simulator/compare-framing.js --verify-geometry --profile
```

The simulator injects timers into its own page only. The profile separates
camera-only frames from changes to the grid. Stage medians are milliseconds
of synchronous work. They exclude deferred layout, painting and GPU time.
Run the first two commands without `--profile` to measure ordinary cadence.

The last command pairs renders of 60 poses in each of Rabaut Park, Midtown
Manhattan and San Francisco. It compares the full foreground SVG including
hit identifiers, alternates render order and skips four warmup pairs in the
timing statistics. Each timing array in `.netlify/living-world/geometry.json`
lists the previous renderer first and the retained renderer second. The
paired run measures foreground generation only. Replacing the foreground
in the DOM and preparing a new scene at grid crossings remain separate costs.

## Living World · LW4.3 visibility and detail

Compare the [current walk](http://localhost:8892/camera) and
[previous visibility rules](http://localhost:8892/camera?visibility3d=classic).
The session flag `visibility3d=classic` rolls back LW4.3 independently of
motion and retained geometry. These changes apply to the walking and free
exploration WebGL views. The inset, explicit selection, survey planner,
saved Vista framing and SVG fallback retain their existing behavior.

- A building's footprint and terrain-to-roof height range give a conservative
  screen test. The original corner tests and detail budget still apply near
  the screen. A building just outside the frame keeps its place in the
  draw order when we can skip its walls during motion.
- For retained roads, all vertices and cubic control points must lie beyond
  the same edge before a surface fill can be skipped. The renderer always
  keeps compound curb paths, junction marks, highlighted lines and labels.
- The Atlas includes only tree symbols needed for the current view. Grass
  and its flower overlay are kept together.
- When the WebGL mesh is rebuilt, neighboring coarse ground tiles share
  elevation samples. Each inset heat square retains its four distinct heights.
  No extra map requests, frame timers or persistent caches are involved.

Run from the repository root with Chrome and the simulator dependencies.

```sh
node scripts/walk-simulator/compare-framing.js --visibility
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --classic-visibility
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile
node --test scripts/test-here-world.js
```

The visibility check compares rasterized foreground pixels and the ordered
list of visible tap targets on 36 camera poses per site. It includes both
phone orientations, three zooms and moving and settled detail levels. At
each site it also compares the WebGL terrain buffers byte for byte. The
output in `.netlify/living-world/visibility.json` records coarse ground sample
counts, mean element counts and median SVG generation plus DOM insertion
time, previous first. The earlier `--verify-geometry` test pins classic visibility so its
byte-level comparison continues to isolate LW4.2.

## Living World · LW4.4 GPU horizon prototype

[GPU horizon](http://localhost:8892/camera?horizon3d=gpu) opts into
`js/gw-here-horizon.js` for full-screen exploration. The default still
draws the distance layer in SVG. The existing distance renderer chooses
the visible squares and road segments using the same limits, lens, fog
and camera. One extra instanced pass draws distant squares and simple
road and trail strokes in the terrain WebGL context. A line that includes
a tapered continuation stays in SVG. Nearby roads, curbs, buildings,
labels and quest guidance stay on their existing layers.

The overlay reconstructs the batched lines' hidden SVG hit paths only on
inspection. The prototype can differ at subpixel edges, where translucent
segments overlap, and where distant roads pass under SVG water or land
details. It does not add a second canvas, render loop or map request.
If the optional script or shader is unavailable the horizon stays in SVG.

## Living World · LW4.5 walking across grid boundaries

[Current walk](http://localhost:8892/camera) uses the existing terrain
while the filtered GPS focus remains within one square of its original
anchor on either axis. The next crossing beyond that buffer rebuilds
around the new focus. The player, camera, field map and picking use the
current pose. The outer edge of the prepared data can lag by one square.
Data refreshes bypass this buffer, as do free panning, selections, saved
Vistas and the SVG backend. [Previous crossing behavior](http://localhost:8892/camera?crossings3d=classic)
restores the per-square rebuild independently of the horizon setting.

Run the paired horizon test with the simulator dependencies on NODE_PATH.
It checks the pick paths on 28 poses per site, compares three rendered
frames per site and reports synchronous draw times. These include CPU
submission overhead and exclude deferred browser paint and GPU execution.
Use the walking run for frame intervals and scene rebuild counts.

```sh
node scripts/walk-simulator/compare-framing.js --check-horizon
node scripts/walk-simulator/compare-framing.js --check-horizon --sky=night
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --classic-crossings
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --gpu-horizon
node scripts/test-here-3d-browser.js --walking --webgl
node scripts/test-here-3d-browser.js --interactive --webgl --gpu-horizon
```

## Living World · LW5 contact shadows and ambient shading

Compare [Rock Creek at sunset](http://localhost:8892/camera?walkSite=creek&sky=sunset)
with [the earlier lighting](http://localhost:8892/camera?walkSite=creek&sky=sunset&grounding3d=classic).
The optional `gw-here-grounding.js` module runs in the full-screen Atlas
walking and free exploration views on both renderers. The Here inset,
selections, survey designer and saved Vista frames keep their previous look.
Use `grounding3d=classic` to skip loading the module for a session.

Ambient occlusion is approximated at contact points. Two bands follow
projected building foundations and a short, sloped strip shades the bottom
of nearby walls. Directional shadows join the shaded sides to the terrain.
The nearest visible buildings share a budget of 256 footprint edges. Each
building caches its endpoints until the light direction, reach or elevation
sampler changes. The cache holds no screen coordinates. Foundation shade
fades with obstructions, and renders below routes and labels.

Tree shadows share a radial gradient focused at the trunk. The explorer
uses the voxel pose and stride to lighten the raised boot. These are
illustrated shadows and do not simulate shadows crossing other objects.
The pass adds no render loop, extra tiles or full-screen filters.

```sh
node scripts/walk-simulator/compare-framing.js --check-grounding
node scripts/walk-simulator/compare-framing.js --check-grounding --sky=sunset
node scripts/walk-simulator/compare-framing.js --check-grounding --sky=night
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --classic-grounding
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile
```

The comparison saves screenshots and timings in `.netlify/living-world`.
It checks ordered pick IDs for 29 poses per site across both orientations.
Timings cover SVG generation and insertion into a detached host. They
exclude browser painting and cannot predict phone frame rates.

## Living World · LW6 atmospheric depth

Compare [Yosemite at sunset](http://localhost:8892/camera?walkSite=yosemite&sky=sunset)
with [the previous atmosphere](http://localhost:8892/camera?walkSite=yosemite&sky=sunset&aerial3d=classic).
Orbit to see the warm afterglow give way to a cooler sky opposite the sun.
Use `aerial3d=classic` to skip the optional `gw-here-aerial.js` module for
the session. It applies to full-screen Atlas walking and free exploration.
The Here inset, explicit selections, survey designer and saved Vistas
keep their existing lighting.

The sky uses the existing sun and moon positions. Each ridge band uses
existing elevation samples, with illustrated light and shade along slopes
and a fade toward the valley floor. The coarse outer terrain blends toward
the same haze color as distance increases. WebGL computes the blend at
each vertex in the existing ground pass. SVG samples the center of each
coarse tile. The blend leaves fine heat colors alone. This adds no tile
requests, animation timers or extra WebGL passes.

```sh
node scripts/walk-simulator/compare-framing.js --check-aerial --sky=day
node scripts/walk-simulator/compare-framing.js --check-aerial --sky=sunset
node scripts/walk-simulator/compare-framing.js --check-aerial --sky=night
node scripts/walk-simulator/compare-framing.js --check-aerial --sky=day --svg
node scripts/test-here-3d-browser.js --lighting --webgl
node scripts/test-here-3d-browser.js --lighting
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --classic-aerial
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile
```

The aerial check saves previews under `.netlify/living-world/aerial-*`
and compares tap targets in 24 camera poses per site against the previous
atmosphere. Review the images for transitions between the sky, ridges
and ground. Use a physical phone for frame pacing and battery checks.

## Living World · LW7.1 plant variety and wind

Compare [Rock Creek](http://localhost:8892/camera?walkSite=creek&sky=day)
with [the previous plants](http://localhost:8892/camera?walkSite=creek&sky=day&foliage3d=classic).
Orbit, then pause to watch the plants near the explorer. Use **Layer
Controls → 3D nature motion** to keep the new shapes still. This setting
is saved on the device. The session flag `foliage3d=classic` skips loading
`gw-here-foliage.js` and restores the previous plants.

Full-screen Atlas walking and free exploration reuse the existing site
seeds, plant limits, shadow anchors, seasonal colors and obstruction fades.
Five new illustrative silhouettes cover spreading and drooping trees, a
narrow evergreen, low shrubs and grasses with seed heads. The plant shapes
are decorative and do not indicate observed species. Distant sites retain
the simpler art. Saved Vistas, selections, the Here inset and survey
designer keep their existing vegetation.

After the camera settles, at most ten visible nearby plants sway for two
4.5-second cycles with staggered starts. Each SVG instance bends about its
root. The shadow stays on the ground. The effect respects reduced motion.
Refreshing a stationary scene reuses the elapsed time, so the gusts end
within 9.6 seconds. CSS handles the movement without scheduling new scene
draws. The browser still does animation work during those seconds.

```sh
node scripts/walk-simulator/compare-framing.js --check-foliage
node scripts/walk-simulator/compare-framing.js --check-foliage --svg
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --classic-foliage
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile
```

The checks capture previews in `.netlify/living-world/foliage-*.png` and
compare roots, opacity and tap targets across camera poses in Rock Creek,
Yosemite and Rabaut Park. The walking profile measures draw submissions.
Check animation smoothness and power use separately on a phone.

## Living World · LW7.2 water and shorelines

Try [the Tidal Basin at sunset](http://localhost:8892/camera?walkSite=basin&sky=sunset),
[moonlight](http://localhost:8892/camera?walkSite=basin&sky=night) and
[the C&O Canal bridge](http://localhost:8892/camera?walkSite=canal&sky=day).
Orbit to see the reflected light move with the sky. Compare with the
[previous water](http://localhost:8892/camera?walkSite=basin&sky=sunset&ripples3d=classic).
The session flag `ripples3d=classic` skips `gw-here-ripples.js` and
restores the previous full-screen water and land clipping. The Here inset,
saved Vistas, selections and Survey Designer keep their existing water.

The walking view uses the sky gradient and projected positions of the sun
and moon to illustrate reflected light. It draws no mirrored scenery.
The projected water polygons and river ribbons clip the light, glints and
shallow bands. Only mapped banks receive edge strokes. Wetlands retain
their own tint and reeds, and bridges and navigation draw above the water.
The original group opacity keeps the heat visible. Nearby closed habitat
polygons use the same ring clipping as water to keep distant park corners
out of the sky.

**Layer Controls → 3D nature motion** controls both plant and water movement.
It preserves the earlier plant preference. Reduced motion also keeps both
still. The scene uses up to three animated groups of small strokes during
the same brief period as the trees. During camera motion and below 0.6×,
water keeps its gradient without the fine wave strokes.

```sh
node scripts/walk-simulator/compare-framing.js --check-ripples --sky=sunset
node scripts/walk-simulator/compare-framing.js --check-ripples --sky=night --svg
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --waterside --classic-ripples
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --waterside
```

The checks capture previews in `.netlify/living-world/water-*.png` and
compare tap targets over 12 camera poses each at the Tidal Basin, C&O
Canal and Potomac River. Use a phone to assess animation and battery life.

## Living World · LW8 buildings and streetscapes

Compare [Georgetown in daylight](http://localhost:8892/camera?walkSite=georgetown&sky=day)
with [the earlier buildings](http://localhost:8892/camera?walkSite=georgetown&sky=day&streetscape3d=classic).
Try [Midtown](http://localhost:8892/camera?walkSite=midtown&sky=day) for
sidewalks and [the C&O Canal at night](http://localhost:8892/camera?walkSite=canal&sky=night)
for window lighting. The session flag `streetscape3d=classic` skips loading
`gw-here-streetscape.js`. Full-screen Atlas walking and free exploration
use the new illustration. The Here inset, Survey Designer, saved Vista
frames and explicit selections retain the previous appearance.

Footprints, heights, street widths, crossing marks and interaction targets
come from the same world model. Wall and roof colors use the building seed.
Illustrated ground-floor bays occupy existing window slots and do not
indicate actual entrances or businesses. Elevated building parts skip them.
Elongated convex four-sided roofs can use a longer ridge. Flat and complex
roof outlines stay intact. Edge highlights follow the sun or moon.

Paving joints follow mapped sidewalks and footways at close range.
Crossings, bike paths, trails and steps keep their existing surfaces.
The renderer adds no street furniture or map labels. There are no extra
requests, textures or animation loops. Each frame can include up to 16 bays,
24 highlighted roofs and 64 paving joints. During movement the roof budget
drops to 10 and fine trim and paving joints disappear. Overview zoom and
the camera's reduced-detail mode omit these decorations.

```sh
node scripts/walk-simulator/compare-framing.js --check-streets
node scripts/walk-simulator/compare-framing.js --check-streets --sky=night --svg
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --streets --classic-streets
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --streets
```

The checks capture previews in `.netlify/living-world/streets-*.png` and
compare pick order, opacity and labels across 12 camera poses per location.
The local Georgetown timings measure browser submissions and exclude GPU
presentation. Use a phone to check pacing in the field.

## Living World · LW9 explorer motion

The full-screen explorer uses eight poses over the existing 1.56 m stride.
The same filtered distance drives boots, contact shadows, arms and tools.
The character renderer caches the voxel models for one outfit and up to
48 projected poses. Both WebGL and the SVG fallback use that renderer.

After 800 ms at rest following a walk, the explorer makes a single 590 ms
gesture. The fox flicks its tail and ear, the frog raises its net, the
chickadee glances sideways, the mouse twitches an ear and tail, the raccoon
checks its map and the bat stretches its wings. Four short timer callbacks
update just the figure. Stationary compass changes never start a gesture.
Resuming the walk, leaving the view or enabling reduced motion cancels it.
The inset, Vistas, area selections and other players keep their usual poses.

Use the Explorer menu at `/camera?lw=walk` on the local walking simulator.
Click the map and hold W for a few seconds, then release. The preview
overrides the animal in this tab only. Append `&gait3d=classic` to skip
the module and use the original steps.

```sh
node scripts/walk-simulator/compare-framing.js --check-gait
node scripts/walk-simulator/compare-framing.js --check-gait --svg
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile --classic-gait
node scripts/walk-simulator/compare-framing.js --timing --walk-only --profile
```

The WebGL check saves a front and back pose comparison in
`.netlify/living-world/gait-poses.png`. Browser timings measure render
submissions on the test machine. Check pacing on a phone before release.

## Living World · LW10.1 interaction feedback

The full-screen 3D HUD shows an expanding gold ring on a ground tap while
the existing 300 ms double-tap check runs. A confirmed single tap brightens
the inspected square briefly. Raising a patch from a double tap, a card or
the location banner brings up its existing outline with a short glint.
The normal gold and iNaturalist blue boundary styles remain after the reveal.
Paint and Erase highlight the latest changed cells in ivory and peach.

`gw-here-feedback.js` runs one effect at a time on the SVG foreground used
by both terrain renderers. The tap stores the interpolated mesh hit in
three dimensions. If the camera moves, the next foreground resumes the
animation at the elapsed time. Paint uses one temporary path with up to 24
cells per draw. This limit only affects the highlight. No effect requests
terrain redraws or adds pick targets. Reduced motion keeps the existing
static selection and boundary cues. Use `?feedback3d=off` to skip the module.

```sh
node scripts/test-here-3d-browser.js --interactive --webgl
node scripts/test-here-3d-browser.js --selection --webgl
node scripts/test-here-3d-browser.js --interactive
node scripts/test-here-3d-browser.js --interactive --webgl --no-feedback
```

## Living World · LW10.2 field events

The optional `gw-here-moments.js` module uses the same one-shot SVG
animations as taps. Both terrain renderers share the effects. They add no
map refreshes, metadata requests or permanent markers.

- The existing discovery hint triggers four small sparkles over its GPS
  square. All hint settings, history checks and dwell limits still apply.
- A first deliberate photo save or submission shows a mint check and ripple
  at the confirmed capture point. An unlocated draft can trigger it when
  GPS is added later. The check means saved in GridWild. Upload completion,
  backup sync, camera capture and autosave never trigger it.
- Newly completed quests show a brief arc of stars and leaves around the
  explorer, including remote quests and zero-point surveys. Already rewarded
  responses skip it. Manual and automatic completion share `gwQuestFinished`.

While a dialog or sheet covers the HUD, a single pending cue waits up to
30 seconds. Quest completion takes priority. Camera changes reproject the
effect without restarting its clock. Hidden tabs, leaving 3D and account
changes discard pending cues. No effect moves the camera to an offscreen
location. System reduced motion and `feedback3d=off` disable all effects.
Use `moments3d=off` for just LW10.2.

The three buttons at `/camera` on the local walking simulator preview the
art at the explorer without saving observations or completing quests.

```sh
node scripts/test-here-3d-browser.js --moments --webgl
node scripts/test-here-3d-browser.js --moments
node scripts/test-here-3d-browser.js --moments --webgl --no-moments
```

## Living World · LW11.1 heat material study (local only)

Run `node scripts/walk-simulator/server.js --heat` and open
[the heat study](http://localhost:8893/heat). Switch with 1–6 or click a
swatch. The URL remembers the material, lens, location, camera profile and
lighting. Drag or scroll in the phone to compare a custom angle or zoom.
Switching location reloads the simulator.

Only the study iframe loads `scripts/walk-simulator/heat-study.js`. Its WebGL
fragment shader uses the normal lens paint, with the unmodified cell opacity
packed into the spare range of the selection flag for nearby colored cells.
The shader leaves selected cells and empty ground alone. Small cells fade
back to their original paint. The study keeps the six original mockups,
including the pre-LW11.2 baseline. It skips the production tile finish.

Run `node scripts/walk-simulator/test-heat-study.js` with Playwright on
`NODE_PATH` to compare the input colors, opacity and camera for all six
materials and capture day and night boards under `.netlify/living-world/`.

## Living World · LW11.2 Illuminated heat

The 3D HUD and Here view now use `js/gw-here-illuminated.js` by default.
Compare [Walk](http://localhost:8892/camera?walkSite=central&sky=day)
with [classic tiles](http://localhost:8892/camera?walkSite=central&sky=day&tiles3d=classic)
using the camera simulator. Append `tiles3d=classic` to the app query
to skip the optional module, including the selection accents.

WebGL tags visible, unfogged heat in the existing instance buffer and
shades a rounded rim, bevel and slightly more saturated center in the
terrain pass. The sun controls a small lift at night. There is no timer,
texture or additional draw pass. The finish fades out as the narrower
projected dimension shrinks from 13 to 3 pixels. The distant layer keeps
its original paint. SVG approximates the effect with a single rounded
path in place of each nearby colored polygon. The gold selection outline
remains separate, with short corner marks during inspection and painting.

Run `node scripts/test-here-3d-browser.js --lighting --webgl` to check
day, sunset and night. Omit `--webgl` for SVG. Use `--interactive` and
`--selection` separately to check tapping and painting.

## Living World · LW12.1 ambient motion

Open the [Central Park preview](http://localhost:8892/camera?walkSite=central&ambientDemo=butterfly)
with `node scripts/walk-simulator/server.js --camera`. Choose **Nature motion**
and **Replay** to inspect a particular effect. The simulator selects the
appropriate light and month and bypasses the quiet interval for these previews.
Plant effects still need a visible plant nearby. Choose **Local habitat and season** for
ordinary behavior.

The optional `gw-here-ambient.js` module is confined to the full-screen Atlas
walking and free camera views. It uses one illustration per eligible stop.
Daylight can bring distant bird silhouettes, a spring or summer butterfly
or a leaf drifting off a deciduous crown in autumn. Warm evening twilight
can bring three fireflies. These are illustrative seasonal cues. They use
the existing vegetation calendar and sun angle and convey no sightings.
The vegetation pass nominates a visible plant away from the explorer.
Birds draw in the sky behind the ridges. The effects have no tap targets.

After settling, the camera shares the existing breeze clock with vegetation
and water. Motion starts after 1.25–1.7 seconds, ends within 7.9 seconds
and stays quiet until another stop at least 18 seconds after the last
eligible one. Stationary redraws retain the offset. At most three finite CSS
animations run for the event. There are no new timers, scene draws or map
requests. Motion is suppressed during camera movement, painting, reduced
motion and distant overviews below 0.65×.

**Layer Controls → 3D nature motion** controls these effects together with
wind and water. Use [ambient3d=off](http://localhost:8892/camera?walkSite=central&ambient3d=off)
to skip this module alone. Run the browser checks with Playwright on `NODE_PATH`.

```sh
node scripts/walk-simulator/compare-framing.js --check-ambient
node scripts/walk-simulator/compare-framing.js --check-ambient --svg
node scripts/walk-simulator/compare-framing.js --check-ambient --no-ambient
```

## Living World · LW12.2 local wildlife

The optional `gw-here-wildlife.js` module chooses one illustration during
the LW12.1 stop window. Woods favor songbirds and open fields favor
butterflies. Warm evenings allow moths and fireflies. Dragonflies use
projected water highlights, stream segments or reeds. Ducks use open-water
highlights only. Without a suitable visible anchor the stop stays quiet.
The artwork is decorative and adds no observations, rewards or tap targets.

At a qualifying stop, `GridWildGrid.cachedSquareMetadata` reads only the
in-memory map cache within four squares of the camera focus (9 × 9, up to
192 genus rows, nearest squares first). Known families, orders and selected
genera influence the choice. Monthly counts for the current calendar month
across all years carry extra weight. The weights are illustrative, with
habitat and season alone sufficient on a cold cache. No metadata download,
personal observation lookup, new clock or additional terrain pass is needed.
The choice remains fixed across refreshes during the stop.

Use [a Tidal Basin duck](http://localhost:8892/camera?walkSite=basin&ambientDemo=waterfowl)
or [a Central Park moth](http://localhost:8892/camera?walkSite=central&ambientDemo=moth)
to inspect the artwork in the simulator. Forced previews bypass the
weighted choice. Use `wildlife3d=off` to skip only LW12.2 and restore the
original seasonal illustrations. `ambient3d=off` skips both modules.

```sh
node --test scripts/test-here-world.js scripts/test-heat-tile-coverage.js
node scripts/walk-simulator/compare-framing.js --check-ambient --no-wildlife
```

## Living World · LW12.3 seasonal landscape

Start `node scripts/walk-simulator/server.js --camera` and open
[Rock Creek in April](http://localhost:8892/camera?walkSite=creek&sky=day&vegetationMonth=4).
Change **Month** to compare the same camera, location and lens without
reloading the simulator. **Current** follows the device calendar. A forced
wildlife demo chooses a suitable month and changing the month exits the demo.
The preview only changes the landscape calendar. It leaves the observation
dates, heat filters and system clock alone.

Full-screen Atlas walking and free exploration opt into
`gw-here-seasons.js`. The Here inset, explicit selections, restored Vistas
and survey designer retain the earlier seasonal styling. Use
[seasons3d=classic](http://localhost:8892/camera?walkSite=creek&sky=day&vegetationMonth=4&seasons3d=classic)
to omit the module independently of wind and wildlife.

Each scene prepares a monthly ground palette and thresholds for bloom,
autumn color and bare branches. Each deciduous site keeps its phase order
as the camera moves. Near trees reuse shared SVG crowns and far winter
trees use a simplified fork. Evergreens keep their existing colors. Dormant
grass and cooler soil suggest winter without implying current snow cover.
Seasonal contrast tapers from 41° to 25° absolute latitude with a six-month
shift south of the equator. This is illustrative and uses no weather data.

WebGL and SVG use the same ground colors on the existing elevation mesh.
Built-up ground fades back to stone. There are no additional terrain
passes, planting sites, map requests or animation clocks.

```sh
node --test scripts/test-here-world.js
node scripts/walk-simulator/compare-framing.js --check-seasons
node scripts/walk-simulator/compare-framing.js --check-seasons --svg
node scripts/walk-simulator/compare-framing.js --check-seasons --classic-seasons
```

## Living World · LW12.4a local weather

In full-screen walking and free exploration, open **Layer Controls → Live
weather → ?** for a summary of the current model estimate. The preference
defaults to on. Disable it to stop requests, or load `?weather3d=off` to
skip the module and hide the control. This pass supplies readings only.
Lighting, clouds, ambient wildlife and ground colors keep their existing behavior.

The browser sends [Open-Meteo](https://open-meteo.com/en/docs) the center
of a roughly 5 km cell at the camera's ground focus. No account identifiers,
referrer or exact GPS coordinates are included. The provider sees the
browser's IP address. Check the [non-commercial API terms](https://open-meteo.com/en/terms)
before public release. Keep source and license links with displayed data.

Up to eight readings are cached for reuse for 20 minutes in this tab.
The existing sky tick checks expiry. New areas settle for 900 ms before
fetching, with at least ten seconds between requests. Errors back off for
two minutes. Offline mode accepts fresh results for the same area only.
Leaving full-screen 3D, hiding the page, viewing a saved Vista or opening
the survey editor cancels pending work. The Here inset and selections
do not initiate lookups.

Run `node --test scripts/test-here-weather.js` and launch the camera
study with `node scripts/walk-simulator/server.js --camera`. Change
[simulated weather](http://localhost:8892/camera?walkSite=creek&sky=day&weather=rain)
to test conditions without contacting the provider or changing cached readings.

## Living World · LW12.4b weather effects

Use [Rock Creek in a storm](http://localhost:8892/camera?walkSite=creek&sky=day&weather=storm)
and switch **Simulated weather** between clear, overcast, fog, rain, snow,
wind, thunderstorms and offline. Lighting can be changed independently.
Compare with [readings only](http://localhost:8892/camera?walkSite=creek&sky=day&weather=storm&weather3d=readings)
to roll back the artwork while keeping the provider. The simulator uses
fixtures. Changing presets restarts the motion preview.

The full-screen walking camera supplies the same weather plan to WebGL
and SVG. Overcast skies soften direct light, water reflections and distant
ridges. Fog shortens aerial perspective. Wind speed and heading affect
plant sway and precipitation drift. Decorative wildlife pauses in heavy
wind, dense fog or precipitation. The precipitation model does not infer
snow on the ground or simulate lightning.

Rain and snow share the existing nature motion clock. Two pointer-transparent
paths animate for up to eight seconds after settling. Reduced motion and
disabling **3D nature motion** preserve the sky and remove the animations.
The weather layer has no additional network calls or animation loop.
Vistas, survey previews, selections and the Here inset use the ordinary sky.

## Standalone 3D switch (11A)

Center **3D** in the tool wheel just below Settings and tap it. The button
changes to **2D** for the return trip. A fresh page starts in 2D. Here always
opens its inset in 3D, even if the device previously saved a 2D preference.
The expand button still opens the full-screen view with the Here puck.

Both entry points use the same full-screen renderer. When the wheel opens 3D,
map refreshes skip the closed Here report and its taxa and observer queries.
Opening Here in this mode shows the report over the existing world. Closing the panel leaves
the 3D view active. An explicit map selection still pauses walking for inspection.

Use `?hud3d=off` to omit the wheel switch for a session. With playwright-core
available, run `node scripts/test-here-3d-browser.js --switch` and repeat with
`--webgl` to check both renderers in mobile Chrome.

## Full-screen HUD cards (11B.2)

Quest navigation and inspection share a column above the camera controls.
Navigation comes first even when a quest starts during inspection. The card
scrolls on short screens. Touches in the gap continue to reach the map.

Opening a sheet, Here, the layer controls or Quest Status temporarily hides
the column. Closing the panel reveals the current cards. The inspection,
quest and walking modules still own their state, so an ended quest stays
gone. A minimized Here puck steps aside while inspecting a square or path.

Run `node scripts/test-here-3d-browser.js --cards` with and without
`--webgl` for mobile tap tests. The simulator disables the Party launcher,
so the test opens its sheet through `GridWildSheets`.

## Painting squares and returning to walking (11B.3)

In full-screen 3D, tap **Select cells** on the wheel. The camera freezes and
a grid appears over the nearby terrain. Tap or drag to paint, or use **Erase**
to remove squares. **Cancel** discards the draft. **Done** opens Here with the
exact set of squares, including disconnected groups. Closing Here keeps that
selection. Tap Select again to clear, or tap GPS once to clear and follow.
GPS also works for a selection brought over from 2D or a patch. The 2D tool
still draws rectangles. Switching modes cancels an unfinished stroke session.

`gw-here-selection.js` caches the projected corners of the detailed heat
grid while painting. The distant terrain and sky stay outside the editable
area. The limit is Here’s existing 2,400-square taxa budget. Only the preview
path changes during a stroke. Done hands the cells to the shared selection
tool. Starting from the Here puck switches to the standalone report overlay
on Done so the report can close without leaving 3D.

Run `node scripts/test-here-3d-browser.js --selection` with and without
`--webgl` to exercise both entry points and GPS recovery in mobile Chrome.

## Field Map in full-screen 3D (11B.4)

Both sizes of the north-up Field Map normally stay centered on the GPS dot.
Jumping to a location or opening a 3D Vista anchors the inset at the destination
until GPS follow resumes. A mint arrow shows the explorer's heading at the actual
GPS dot when it is in view. The gold cone starts at
the geographic point the camera is looking at and rotates as you orbit.
Its spread and length respond to field of view, zoom, tilt and terrain
range. The cone is an orientation aid. Its edges do not predict exactly
which squares are visible behind buildings or hills.

Drag anywhere on the inset or expanded map to move the camera in that
direction. This releases GPS follow without moving the explorer. An edge
arrow points toward an off-screen camera focus. Drag it back toward the
middle or tap GPS to follow again. A finished selection remains available
in Here when you pan away. While painting, the camera stays fixed.

`gw-here-field-map.js` uses the existing camera frames and Leaflet inset.
Orbiting changes the SVG without moving the inset's basemap. Returning to
2D restores the normal viewport rectangle and map dragging. For comparison
use `?fieldmap3d=off`. Test with `node scripts/test-here-3d-browser.js
--field-map` and repeat with `--webgl`.

## Inspecting field features (11B.5)

In full-screen 3D, tap a visible feature to inspect it. Scroll the row of
other matches sideways to switch between overlapping features. The card
keeps the same ground square and pending taxa request. Personal markers and
nearby explorer taps retain their existing priority.

- Saved and previewed patch outlines respect patch visibility. Raise keeps
  the walking camera active. Double-tap still looks up a patch at the tap.
- With Paths enabled, use Path details on a road or trail to select it.
  The ribbon shares the 2D sample colors and endpoint setting. Tap the
  ribbon to reopen the current panel without recalculating the corridor.
- Tap a visible niche footprint to highlight it and open Details. Dismissed
  niches stay hidden. The existing motion and cell limits still apply.
- Joined, visible surveys share the Field sheet's cached survey request and
  the Leaflet layer's boundaries, routes, zones and assets. Details opens
  the existing survey information. No polling is added.

`gw-here-features.js` clips the overlays during scene preparation and reuses
them during camera motion in both rendering modes. Dense scenes can omit
detail beyond 480 path segments, 640 survey segments, 48 survey shapes and
24 assets. Use `?features3d=off` to compare with the prior interactions.
Run `node scripts/test-here-3d-browser.js --features` with and without
`--webgl`, and use `--interactive` for the original gesture checks.

## Full-screen layer controls (11B.6a)

Layer Controls uses the same manual coarse heat setting and bin size as 2D.
Automatic grouping from a wide 2D zoom stays in 2D. The full-screen renderer
reuses GridWild's median and categorical aggregation on available records.
Selection, discovery, fog visits and inspection use individual squares.
Distant bins use the local cache, so their colors can change as data arrives.
When a coarse 2D map has skipped loading local count tiles, the Standard
view can request up to four tiles for the near 3D terrain.

Turning off Lines on top softens base map strokes while heat is enabled.
Highlighted paths, quest routes and survey overlays retain their colors.
Fog shares the 2D reveal and edge calculations, scaled to the 3D terrain.
With God’s Eye enabled, panning marks the center block visited, even from home.
The GPS circle uses the existing five-meter minimum radius. Circles larger
than the local scene are omitted. Niche glints use the 2D candidate scoring
with already loaded cells. The shared Path panel follows Metric in both views.

Use `?layers3d=off` to compare the earlier 3D layer behavior. Run
`node scripts/test-here-3d-browser.js --layers` with and without `--webgl`.

## Road surfaces (12A)

Both 3D views use `js/gw-here-roads.js` for nearby roads, mapped walkways
and trails. Add `?roads3d=off` to return to the line renderer. The same
fallback applies if the optional script is unavailable. The 2D map and
the distant 3D lines are unchanged.

Widths are estimates by road class, scaled for latitude. They do not
establish lane counts, sidewalk availability or public access. Sidewalks
are never inferred from streets. The renderer projects ground-width strips
within the existing feature budgets and paints curbs before pavement so
adjoining roads meet cleanly. Tunnels use dashed lines beneath the ground
network and bridges draw last. Solid pavement covers heat beneath it.
Turning off Lines on top softens the group when heat is active.

Run `node scripts/test-here-3d-browser.js --roads` with the simulator's
Chrome setup. Add `--webgl` for the GPU terrain backend or `--no-roads`
to test fallback. By default the two timing columns compare the 12A and
12G.5 surfaces on the same camera angles. They measure synchronous updates,
excluding browser paint and compositing. Set `GW_ROAD_PREVIEW` to a file
prefix to save walking, overview and close-up screenshots.

## Illustrated Atlas buildings (12B)

Use `?buildings3d=off` to compare the earlier styling while keeping the
Buildings / Roofs layer on. Both 3D views use the same visibility, footprint,
height and foreground fade rules. The 2D map and alternate landscape styles
keep their existing appearance.

The Atlas palette uses muted masonry and slate tones. Nearby walls have a
fixed illustrative layout based on wall length and height. Window rows and
columns stay stable through zoom changes. Some windows take on a warm tint
at night. These decorations convey neither floor counts nor occupancy.

The renderer groups the panes on a wall by color. It draws up to 180 panes
in full screen or 54 in the inset. Windows fade as the view widens and
disappear by 0.55× effective zoom. Foreground buildings that fade to reveal
the explorer omit these details. During gestures the windows stay in place
while sills, trim and cast shadows wait until the view settles.

Run `node scripts/test-here-3d-browser.js --buildings` for the phone-sized
day, night, overview and orbit checks. Add `--webgl` for GPU terrain or
`--classic-buildings` for the earlier style. Set `GW_BUILDING_PREVIEW` to
a file prefix to capture the four camera views. The timing comparison covers
synchronous camera updates in desktop Chrome, excluding paint and compositing.

## Illustrated Atlas vegetation (12C)

The Here inset and full-screen view use `js/gw-here-vegetation.js`. Compare
the earlier crowns and placement using `?vegetation3d=off`. On localhost,
`?vegetationMonth=10` previews October foliage without changing the sky,
observation filters or heat. The live view uses the device's current month.

Broadleaf trees, evergreens, shrubs, grasses and occasional wildflowers
illustrate mapped land cover. They do not indicate individual observations.
Month and latitude guide a subtle palette shift, with less variation toward
the tropics and a six-month offset south of the equator. Conifers stay green.

The scene builder samples clusters and clearings at repeatable grid positions.
It uses nearby mapped footprints, water and road widths to exclude roots from
visible buildings, water, streets and paths. A crown may still overlap a path
in perspective. Missing map geometry limits placement accuracy. Fallback
land cover respects the same exclusions and skips mapped planting areas.
Camera-only frames reuse the candidates. Small plants disappear in the
distance and all plants share the existing visible tree budget. No new
map tiles or observation queries are required.

Run `node scripts/test-here-3d-browser.js --vegetation` for seasonal previews
and a comparison of full scene rebuilds. Append `--webgl` or
`--classic-vegetation` to exercise the GPU backend or fallback. Set
`GW_PLANT_PREVIEW` to a filename prefix to save the six views.

## Waterways and wetlands (12D)

Both Illustrated Atlas views share the water overlay in `js/gw-here-water.js`.
Use `?water3d=off` to compare with the 12C renderer. The same fallback runs
if the optional script fails to load. The 2D map keeps its existing style.

Open water uses a translucent blue-green wash over heat. The shading and
bright bank edges suggest depth visually. They carry no depth measurements.
The scene builder clips cached rings to the terrain before reducing points.
The overlay paints channels first, then fills mapped water areas over their
centerlines, with one opacity for the group. Banks skip scene and tile cuts.
Channels reuse the road ribbon projection with measured or typical widths.
Mapped bridge spans receive a narrow light rim and shadow above the surface.

Wetlands use the parks layer. When both parks and water are enabled, mapped
wetlands receive a marsh tint and sparse illustrative reed clusters. Reeds
and water glints use repeatable grid positions and fade in color after dark.
They disappear at wide zoom or during lightweight rendering. Neither view
needs additional tiles, observation requests or an animation timer.

In the local walking simulator, open `?walkSite=creek`, `?walkSite=potomac`
or `?walkSite=canal` and tap 3D. Look south at the first two sites and east
along the canal. Run `node scripts/test-here-3d-browser.js --water` to check
all three at fixed bearings. Append `--webgl` or `--classic-water` for the
other backend or original style. Set `GW_WATER_PREVIEW` to a filename prefix
to capture the three views.

## Terrain relief and surfaces (12E)

The Here inset and full-screen Illustrated Atlas share the optional
`js/gw-here-terrain.js` module. Use `?terrain3d=off` for the previous
relief and ground treatments while retaining vegetation and water. Script
load failure has the same effect. The other landscape styles stay unchanged.

The height model keeps the existing 24-cell DEM spacing and request limits.
Near the explorer, eight meters of elevation change gives roughly one scene
unit of relief. Large changes taper toward 4.2 units uphill and 3.2 downhill.
Incomplete sample blocks ease toward the local baseline. Without elevation
the ground stays flat. The displayed relief is an illustration. Measured
elevations and distant ridge samples retain their original units.

Both renderers use the same heights for the grid and ground picking. Solar
or lunar direction shades the existing ground mesh. Building density shifts
earth tones toward stone. Mapped woods, grass, parks and farmland receive
different washes. At walking zoom, up to 56 small marks share two SVG paths.
Motion frames skip those marks. A visible ground road or trail can gain
samples at crests or dips, capped at 12 extra bends in Here and 36 in
full screen. This pass adds no terrain tiles or animation loop.

In the walking simulator, compare `?walkSite=creek&hills=1` with
`?walkSite=creek&hills=1&terrain3d=off`. These are synthetic slopes over
the usual map. They stay in this tab and bypass elevation storage and
requests. Remove `hills=1` for the normal simulator. Run
`node scripts/test-here-3d-browser.js --terrain` for the paired comparison.
Use `--webgl` for accelerated terrain or `--classic-terrain` for the fallback.
Set `GW_TERRAIN_PREVIEW` to a filename prefix for before and after screenshots.

## Atmosphere and horizon (12F)

Both Illustrated Atlas views use `js/gw-here-atmosphere.js` for the sky,
natural light and distant mist. Use `?atmosphere3d=off` to restore the 12E
sky and lighting. Use `?terrain3d=off&atmosphere3d=off` for the earlier
12D view. A missing optional script disables only its own effects.

Sky colors track solar altitude. Daylight blends into peach at low sun,
then violet twilight and a blue night. The geographic light direction
applies to the terrain, foliage and buildings. Moon altitude and illuminated
fraction influence night lighting. The sky is illustrated. Clouds and stars
are decorative and the moon shows the lit fraction without modeling its
orientation. No weather requests or recurring animation are involved.

The renderer projects the far ground along the camera bearing. This sets
the height of the sky and mist as zoom, tilt and render distance change.
The same background and foreground gradient work with SVG or WebGL ground.
The mist ends before the camera focus, below navigation, labels and actors.
Distant profiles use the existing elevation sample bands. Flat or sparsely
sampled bands are omitted and partial ridges taper into the haze.

For a local comparison, use `?walkSite=creek&hills=1&sky=sunset` in the
walking simulator. The other sky values are `day`, `twilight` and `night`.
Omit `sky` to return to the local clock. These controls are simulator-only.
Run `node scripts/test-here-3d-browser.js --atmosphere` for the lighting
and zoom checks. Append `--webgl` or `--classic-atmosphere` for the second
backend or rollback. Set `GW_SKY_PREVIEW` to a screenshot filename prefix.

## Drawing a frame

1. `js/gw-here-panel.js` reads the HUD selection, player, compass, layer settings,
   feature snapshots, elevation cache and camera controls. It manages data requests,
   gestures, redraws and the DOM. `buildHereScene` returns the world, view,
   compass heading and HUD field of view.
2. `GridWildHereWorld.build(input)` in `js/gw-here-world.js` prepares the bounded
   grid, heat, fog, footprints, water, habitats, tree candidates, roads, paths,
   places, patches, niches and connected quest regions. The panel supplies the
   coordinate converter and the lookups for this frame.
3. `GridWildHereSvg.render(world, view)` in `js/gw-here-svg.js` returns SVG markup.
   It handles projection, screen visibility, draw limits, depth order, sky colors,
   labels and escaping. By default `drawHereViewport3d` passes the same scene
   to WebGL for terrain and heat, with SVG supplying the other layers.

## Conventions

- Grid cell indices are integers. The center is at `(ix + 0.5, iy + 0.5)`.
  Feature vertices use fractional grid coordinates. `gridSizeM` is meters per cell.
  Elevation provides both `metersAt` and the existing scaled terrain height `zAt`.
- The camera view contains `w`, `h`, `headingDeg`, `pitchDeg`, `zoom` and `fovDeg`.
  The world includes the anchor cell used to choose nearby detail. Camera yaw
  does not change the player's heading. Player appearance includes the archetype,
  icon, color and equipped item IDs for character rendering.
- Treat the model as read-only and frame-local. It contains functions, sets and
  references to loaded data. Rebuild when the requested area, detail level,
  directional ridge samples or source data changes. Replace a feature's points
  array when geometry changes so the weak ring cache sees the update.
- Each tree group's `candidates()` returns a fresh deterministic iterator. The
  renderer applies its visible tree limit after projection so offscreen trees
  do not displace visible ones.

## Character prototype

`js/gw-here-character.js` exposes `build(player)` for a 64³ indexed voxel model
and `render(player, view, ground, large)` for a projected SVG figure. Its palette,
face markings and satchel patch come from `GridWildFieldPortrait.characterArt`.
The model includes the role's tool and the hat slot, including the seasonal cape.
Companions and trailing effects are outside this prototype.

The figure's feet follow the projected player cell and terrain height. At effective
zooms of 0.32×, 0.5×, 0.75×, 1× and 2×, the figure scales to 45%, 60%, 80%,
100% and 140% of walking size. Nearby explorers use the same curve adjusted for
camera depth. Their names keep a constant font size and their tap areas retain
a minimum size. Zooming reuses cached poses.
The camera uses relative yaw and a reduced pitch
to preserve the silhouette. Five-degree steps and a cache of up to 48 angles
limit redraw work. One outfit is retained at a time. North is a valid heading.
With no reading the default angle shows the face. The old marker remains the
fallback if the optional character script or portrait data is unavailable.

## Phase 12G.1 · WebGL terrain by default

Here and full-screen 3D try native WebGL 2 on first use. The 2D HUD
doesn't create a terrain context. Use `/?here3d=svg` to skip the WebGL
module for this page only. Existing `/?here3d=webgl` links still work.
To restore the previous default, change the `here3d` check in
`js/gw-shell.js` from `!== "svg"` to `=== "webgl"`.
No extra package, CDN request, background render loop or separate tile set is needed.

`js/gw-here-webgl.js` draws a coarse terrain mesh and the grid in two instanced
draw calls. Each instance uses 48 bytes with camera-relative coordinates, four
height samples, selection and premultiplied color. Borders and translucent
surfaces can look slightly different between the two renderers.
SVG supplies the sky behind the canvas and the water, habitats, roads, buildings,
trees, labels, character and game overlays in front. Both use the same camera.

One low-power context follows the active viewport. The drawing buffer is limited
to 1.5× CSS resolution, one million pixels and 2,048 pixels per side. Camera-only
gestures reuse the current world and vertex buffer. Settling, changing the map or
receiving new data rebuilds the scene. Turning 3D off or closing Here releases the
context. A missing module, unavailable context, rendering exception or context
loss switches the page to SVG until reload.

Run `node scripts/test-here-3d-browser.js --renderer` for startup and fallback
checks. The other mobile browser benchmarks pin SVG for historical comparisons.
Append `--webgl` to run them with the default renderer at device scale factor 3.

## Phase 12G.2 · Camera and walking

Use `?camera3d=classic` to restore the previous camera update behavior on
either renderer. This switch leaves WebGL enabled by default. Add
`&here3d=svg` to compare the older SVG path too.

Walking still uses the same compass, GPS filtering, animation timing and
draw intervals. A pending gesture frame can also sample the walk pose.
Repeated compass targets no longer request another draw. When following GPS,
a Leaflet move ending within the current cell needn't rebuild the world.
Changes to data, zoom, size and selection still refresh the scene.

During camera movement the renderer computes only the ridge coordinates
it needs. WebGL reuses foreground and selection lists for the current grid,
keeps an unchanged sky in place and measures the drawing surface again on
scene or viewport changes.

Run `node scripts/test-here-3d-browser.js --camera --webgl` and repeat with
`--classic-camera` to compare idle, repeated compass events, four turns and
a four-second walk. The benchmark counts changes of the cell array as world
rebuilds. Its median measures SVG generation on frames that reuse the grid,
excluding DOM insertion and browser paint. For camera draw times including
DOM insertion, use `node scripts/test-here-3d-browser.js a005bf71f --landscape --webgl`.

## Phase 12G.3 · Map names

The Here inset and full screen share `js/gw-here-labels.js` on WebGL and SVG.
Use `?labels3d=classic` to skip it for one page load. The previous layout also
works if the module cannot load.

The raised patch gets first choice of space, followed by nearby patches,
natural landmarks, other places, trails and roads. Patch and place names stay
level. Patch stats appear only when the second line fits. Road and trail names
follow the visible part of a segment, with common street abbreviations where
needed. Tapping a labeled road or patch still uses the original feature.

The layout reserves space for the player, quest beacon, nearby explorer
markers, field and survey pins and common HUD controls. It uses projected
boxes and estimated text widths without reading DOM geometry during movement.
Limits are four names in the inset and nine in full screen.

Run `node scripts/test-here-3d-browser.js --labels --webgl` and repeat
without `--webgl` for SVG. Use `--switch --classic-labels` to check rollback.

## Phase 12G.4 · Full-screen landscape framing

When the viewport is wider than tall, the 3D camera widens its horizontal
field of view. It transitions smoothly from square framing to a focal length
based on screen height at aspect ratios of 1.5 and above. At normal walking
zoom that leaves about a fifth of a typical phone screen for the sky on flat
ground. Short screens lift the explorer slightly to clear the camera button.
Manual zoom, tilt and heading keep their existing values through rotation.
Portrait and the Here inset retain the original 52° field of view.

Both renderers, ground picking, two-finger panning and the Field Map cone
use the same camera settings. Framing doesn't increase the terrain cell or
tile budgets. Use `?framing3d=classic` for the earlier width-based camera.
Run `node scripts/test-here-3d-browser.js --framing --webgl`, repeat without
`--webgl` for SVG, or append `--classic-framing` to compare the previous view.

## Phase 12G.5 · Road intersections and slopes

In both 3D views, streets cover ordinary paths at the same level. Mapped
sidewalks use the pale walkway surface. A mapped crossing gets a translucent
band. This is a map symbol and says nothing about paint or right of way.
Path highlights and inspection targets retain their original feature IDs.

Major road markings pause at shared vertices with three or more distinct
directions in the same road layer. A visual overlap alone cannot create a
junction. Gaps in the source geometry can still leave markings uninterrupted.
Roads share projected edges at bends and split at gaps and tight reversals.
Long visible ground segments also check the two quarter points for hills
that cancel at the midpoint. Bridges and tunnels skip this subdivision.
The limits on geometry and tile requests stay the same.

Compare `?junctions3d=classic` with the default at Rabaut Park or use
`?walkSite=creek&hills=1` for synthetic slopes. Append `--classic-junctions`
to the roads browser test to check the rollback.

## Phase 12G.6 · Full-screen distance transitions

Use `?transitions3d=classic` for the earlier rendering at the same distance.
The Here inset and selected-area views skip these transitions. Standard,
Far and Horizon retain the same tile requests, ground extents and draw limits.

The outer road pass draws continuations first. Pavement and paths taper
from their existing ground width into a thin stroke at the same elevation.
The stroke and taper share a single tappable path per feature. Ground
coordinates are reused as the camera turns. Mapped crossing bands and
tunnels do not gain pavement. Missing tiles can still interrupt roads.

Buildings, cast shadows and plants soften near the feature boundary and
as the last drawing slots fill. Small plants also fade near their minimum
projected size. The existing sky gradient covers the far edge more strongly.
Outer heat keeps the lens colors and individual squares, with six opacity
steps as squares approach the size, distance or drawing limits. Fog remains
independent. These are spatial fades, so a late tile can still appear suddenly.

Run `node scripts/test-here-3d-browser.js --transitions --webgl` for the
four Rabaut Park views and paired camera timing. Add `--horizon` for the
largest area. Omit `--webgl` to exercise
SVG or add `--classic-transitions` to check rollback. Set
`GW_TRANSITION_PREVIEW` to a filename prefix to capture the views.

## Phase 12G.7 · Foreground obstructions

In full-screen 3D, buildings and plants soften where they overlap the explorer,
the next 1.5 grid squares along their heading, or the first nearby stretch of a
Smart Quest Route within five squares. When the heading is missing the camera
direction stands in. A dashed bearing alone does not clear a path through walls.

The optional `gw-here-obstructions.js` module tests at most 18 points per
camera frame. It checks depth and screen bounds before testing projected
walls and roofs. Plants use their rendered crown size. Opacity follows the
amount of overlap, so it returns as you turn without a separate animation
loop. Buildings keep their inspection targets. Decorative vegetation still
passes taps through to the map. The Here inset, area selections and 2D HUD
keep their previous behavior.

Use `?obstructions3d=classic` for the original rectangular check. Run
`node scripts/test-here-3d-browser.js --obstructions --webgl` to exercise a
moving test wall and tap it through the actual inspection interface.
Omit `--webgl` to test SVG or add `--classic-obstructions` for comparison.

## Phase 12G.8 · Lens lighting

The Here inset and full-screen 3D use the 2D lens color and opacity. For each
colored square, `gw-here-landscape.js` mixes in a neutral backing that warms
at sunset and cools slightly at night. The backing covers part of the terrain
visible through the lens. It fades away for very faint records. Each scene
caches the combined paint by color and opacity, with no extra draw pass.

WebGL, SVG and the distant heat layer share this paint through `terrainStyle`.
Colored squares skip the extra land-use tint, elevation wash and white highlight.
Terrain relief, mapped habitats, water, fog, selection and distance fades remain.
Ground without heat keeps its usual lighting.

Compare `?sky=night` with `?sky=night&lighting3d=classic` in the local walking
simulator. The `lighting3d=classic` switch restores the previous treatment.
Run `node scripts/test-here-3d-browser.js --lighting --webgl` to sample 36
woodland squares across six lenses in daylight, at sunset and at night. The
test compares the average range of each RGB channel with the previous lighting
for each lens. Omit `--webgl` for SVG or add `--classic-lighting` to check the
rollback switch.

## Phase 12G.9 · Mobile endurance

The walking camera runs each GPS fix through its existing movement filter
before requesting a frame. A rejected fix can still update the visible GPS
accuracy ring. Quest guidance, compass, discovery and GPS collection retain
their own event handlers.

When the page is hidden or both 3D views are closed, Here stops its minute
sky timer, cancels pending redraws and drops unsent elevation samples. Requests
already in flight can finish. On return, the active view rebuilds from current
data and requests coverage for its new footprint. A visible sky tick redraws
the scene without rereading the Here report.

Use `?endurance3d=classic` to compare the previous scheduling behavior.
Run `node scripts/test-here-3d-browser.js --endurance --webgl` with and
without `--classic-endurance`. Omit `--webgl` to test SVG. The test simulates
stationary GPS noise, a change in accuracy, movement, three hide/resume cycles
and a return to 2D. Add `--soak` for three walking laps across a sky update.
Draw counts measure rendering work. To measure battery drain, repeat the same
walk on the same phone with matched brightness, lens, distance and connectivity
and compare the phone's battery usage over equal durations.

## Landscape style

Illustrated Atlas is the default for both SVG and WebGL.
The optional `look` parameter selects `diorama`,
`woodland` or `atlas` for the current page only.
`gw-here-landscape.js` owns the lighting, terrain colors, materials
and reusable tree silhouettes for both backends. The sun and moon come from
the existing sky calculation. Camera movement changes their screen direction.

The world interpolates the existing 24-cell elevation lattice. Missing corners
use immediate neighbors where possible. Distant gaps can still be flat. The
buffer under roads and buildings extends beyond the heat grid without adding
observations. Building heights use height tags, then approximate levels, then
the existing footprint estimate. Tall buildings are compressed for visibility.
Windows, roof styles, shadows and tree clusters are illustrations. They do
not establish actual habitats, individual tree locations or building occupancy.

Cast building shadows are omitted during gestures. Nearby details
are budgeted and foreground obstructions fade around the avatar. No additional
map requests or persistent rendering loop are required.

## Viewing distance

Here has a 3D inset and a full-screen view. Pinch or use the mouse wheel
to zoom from 0.32× to 2.65× in either view, starting at 1×. Below 0.45×,
the camera tilts down smoothly by up to 25° (48° to 73° by default).
Drag vertically to adjust the overview. Zooming back to 0.45× restores
the previous walking angle. The field of view setting stays at 52°. The heat grid
reaches its maximum extent at 0.55× and stays capped for the final pullback.
The camera and Here report retain their original bounds. Outside an explicit
selection the 3D heat grid reads at least 31 × 31 cells from the HUD's local
data. Pulling the camera back adds up to 20 cells across, capped at 101 × 101.
WebGL reuses its grid during a pinch and updates coverage when the gesture
settles. By default the ground extends another 24 cells past the feature area
on each side using a coarse mesh. Empty ground does not imply an absence of sightings.

### Full-screen distance

Outside an explicit selection, full-screen 3D uses the existing outer ground
for additional **individual** heat squares and thinner, unlabeled roads and
trails. The camera, dense terrain buffers, nearby detail budgets, elevation
samples and Here report stay the same. Choose **3D render distance** under
**Layer controls**. This preference is saved on the current device.

| Setting | Extra ground per side (cells) | Outer squares | Outer segments | Extra fine heat tiles per area |
| --- | ---: | ---: | ---: | ---: |
| Standard (default) | 24 | 480 | 104 | 0 |
| Far | 72 | 800 | 176 | 12 |
| Horizon | 132 | 1200 | 256 | 24 |

Far and Horizon also expand the tiled basemap request for roads and trails.
The fallback search keeps its original bounds. For compatible heat lenses
the client uses z16 tiles of the fine archive, with up to three concurrent
reads per batch and up to 18,000 new cell records. Requests reuse the HUD
cache and pending reads. The extra heat job starts after 350 ms and reuses
the area through small GPS changes. Leaving full screen or changing settings
stops queued reads. Already issued reads may finish. The inset and explicit
selections do not use the extension. Missing tiles, filters and drawing
budgets can leave gaps. Longer ranges can cost more data and battery.

`gw-here-distance.js` visits cached observations outside the dense grid,
deduplicates overlapping sources and uses the active lens, filters and nearby
threshold scale. Equally colored squares share an SVG path but keep separate
corners. Projected squares smaller than 0.14 square viewBox units are skipped
(0.42 in the classic view).
The table lists the outer drawing limits per frame. The shared SVG overlay
works with either terrain renderer.
The extra strokes exclude the near portion and retain the original feature
for inspection. Orbiting reuses the scene's samples and line geometry.

Compare `http://localhost:8891/` with `http://localhost:8891/?distance3d=off`
in the walking simulator. For SVG, append `&here3d=svg` to the second URL
and `?here3d=svg` to the first. Run
`node scripts/test-here-3d-browser.js 4b27ee959 --coverage` with and without
`--webgl`, or use `--near-only` in place of `--coverage` for a comparison
against the previous SVG markup with the extension disabled.
Run `node scripts/test-here-3d-browser.js --distance` with and without
`--webgl` to exercise the slider, downloading and returning to Standard.

### Analytical heat

Season Pulse, Stability, Dominant Life, Breadth, Cultivated and Wild Balance
share the fine 2D map's per-square records and filters. Nearby and distant
squares refresh when the detailed records arrive. Count-only tiles cannot
supply a peak month, life group or captive count. Missing detail leaves the
square unpainted until usable data arrives. Personal history stays local.

When the wide 2D overview groups Dominant Life or Season Pulse squares,
opening 3D may fetch up to four metadata bundles for the nearby grid, even
on Standard. Reads run one at a time and reuse cached bundles. Distant heat
uses available records without extending this download area.

Run `node scripts/test-here-3d-browser.js --analytical` with and without
`--webgl` to check entry from the wide overview and compare individual
square colors and opacities before terrain lighting and fog.

### Building detail

Buildings are drawn nearest first for budgeting, then painted back to front.
The widest full-screen view draws up to 36 nearby footprints when Buildings
is enabled. The inset is cleared on entry to full-screen mode so its hidden
SVG definitions cannot intercept sky gradients and other fragment references.

## Quest navigation in full-screen 3D

For a location-based quest, tap the compact top banner to open Quest Status.
The arrow points from your GPS position toward the quest destination relative
to the camera heading. The distance is straight-line distance to that point,
including when a route is shown. The arrow does not give turn instructions.
The solid line follows the existing Smart Quest Route. The dashed fallback
shows a bearing only and can cross obstacles. Panning and orbiting never
change the GPS position used for arrival.

At the target, use **Observe** for the usual photo capture flow or **Identify**
for an identification quest. Entering a target does not claim evidence or
complete the quest. The normal quest HUD returns on leaving full screen.
Anywhere quests, the inset and explicit selections retain their original HUD.

The optional `gw-here-navigation.js` module reads the quest layer's selected
target, arrival test and cached route. It never requests directions. Route
points and patch outlines are clipped to local terrain and sampled with
budgets of 192 and 320 vertices, respectively. Both rendering backends use
the same projected SVG paths. Add `?quests3d=off` to disable this extension.

In the localhost walking simulator, expand **Simulated GPS** and select
**Demo quest**. Walk north with W or ↑ into the 9×9 target, then use
**End demo quest** to clear it. Run `node scripts/test-here-3d-browser.js --quests`
with and without `--webgl` to exercise a mocked route and arrival actions.

## Full-screen walking

Open Here and enter full-screen with GPS lock enabled. Walking
applies to the unselected full-screen view. The inset and selections retain
their inspection camera. Drag with one finger to orbit and tilt, or pinch to
zoom. After about three seconds of walking, the camera eases back behind the
explorer over 850 ms. A two-finger drag pans the map and releases location
lock. With a mouse, use Shift + left-drag or right-drag to pan, left-drag to
orbit and tilt, and the scroll wheel to zoom. Tap GPS to follow again.

`gw-here-walk.js` filters positions in fractional grid coordinates, accounting
for latitude when converting movement to meters. It rejects fixes with reported
uncertainty above 40 m and ignores small displacements relative to accuracy.
It interpolates accepted fixes without predicting future positions. Large
jumps and long gaps reset movement. The camera follows compass updates by
the shorter arc through north. Without a heading the explorer starts in the
three-quarter pose and turns with sustained travel. The visual position never
changes observation coordinates, fog credit, geofences or quest eligibility.

The two renderers share the same walking pose. WebGL translates the existing
terrain buffer with a uniform. Cached voxel poses alternate which boot is
planted, then settle to a static standing pose. The animation stops at rest,
when the page is hidden, or on exit. Reduced motion skips interpolation and
animated steps. No new GPS watch is installed.

For a local preview run `npm run dev:walk` and open `http://localhost:8891/`.
Hold W or an arrow key to walk. Use `?here3d=svg` to compare the fallback.
Run `node scripts/test-here-3d-browser.js --walking` with Chrome and
`playwright-core` on the module path, optionally adding `--webgl`.
Use `?walk3d=off` to compare against the previous camera on either renderer.
On a clean working tree, switch to `codex/here-3d-landscape` to return to
commit `2fdfa8983` or to `codex/here-3d-walking` to resume Phase 6.

## Full-screen inspection

Tap a building, road, trail, patch outline or label to inspect the visible
feature. The same card shows records for the ground under the tap. Tap a
name there to open the field guide for that square. Enable Paths in Layer
Controls for Path details on eligible lines. Street paths also require the
streets option.

Double-tap the ground to highlight a patch while continuing to follow GPS.
Details opens the existing patch dialog. This uses saved patches and local
map features without starting iNaturalist project searches. Hold for Field
Actions. Field note makes a draft at the projected point. The regular camera
continues to use the normal photo and GPS flow.

`gw-here-interactions.js` uses the displayed scene and shared projection on
demand. Both renderers use the SVG overlay for feature hits. The controller
checks for movement and extra fingers before recognizing a tap or hold, and
ignores late metadata after selection changes. It installs no animation loop
or sensor listeners. The inset keeps its existing gestures.

Use `?interact3d=off` to disable inspection while keeping the walking camera.
With Chrome and `playwright-core` available, run
`node scripts/test-here-3d-browser.js --interactive` and repeat with
`--webgl` to check both renderers. On a clean tree, switch to
`codex/here-3d-walking` (commit `93c82b872`) for the Phase 6 checkpoint
or `codex/here-3d-interactions` to resume Phase 7.

## Full-screen nearby explorers

Open Here → 3D → full screen without a selected area. Online explorers who
share HUD presence appear at their latest reported positions. The active
party has priority, gold rings and name tags. Tap a figure for Player Info.
Figures can shift sideways by 58 screen pixels to separate people standing
together. A +N opens a chooser for the whole group. The inset, area reports,
GPS, routes and evidence use their existing behavior.

`gw-here-presence.js` consumes the existing signed-in nearby response in
memory. The 2D map's search area, visibility and block rules still apply.
Party membership never adds a location. Polls normally run every 15 seconds.
The view does not predict travel between reports or start another network
timer. Offline and stale entries are excluded, with the same two-minute
online cutoff as the server. A profile tap uses the normal Player Info request.

Both renderers project the same overlay through the Here camera. It draws at
most eight figures, with eight facing directions, a 32-sprite cache and at
most one uncached voxel pose built per animation frame. Distant explorers
can be omitted in crowds. Figures are map markers and can be seen through
buildings. No avatar animation loop runs while the view is idle.

For a private preview run `npm run dev:walk` and open `http://localhost:8891/`.
In full-screen 3D expand Simulated GPS and choose Demo explorers. The six
synthetic explorers stay around the starting point for two minutes. Use
Clear explorers to remove them earlier. The simulator never publishes presence.
Run `node scripts/test-here-3d-browser.js --presence` with and without
`--webgl`, and with `--no-presence` for the rollback check.

Use `?presence3d=off` to skip the overlay for a page load. The Phase 8
checkpoint is `f42b0ba48`. Phase 9 lives on `codex/here-3d-presence`.

## LW13.2E · Automatic low-battery graphics

When the browser provides battery status, the full-screen 3D walking and
exploration view saves power at 20% charge or less while unplugged. It
restores normal graphics on charging or at 25%. The gap avoids switching
back and forth near the threshold. Unsupported or blocked readings leave
the normal graphics settings in place. GridWild listens for changes during
the walk and never stores or transmits the charge level.

WebGL caps the terrain buffer at one pixel per CSS pixel and uses the
existing slower camera targets of 20 frames per second for movement and
30 for gestures. Both renderers pause decorative nature motion. Labels,
GPS, heat coverage, routes and saved render distance stay unchanged.
Saved Vistas, area inspections, the Here inset and Survey Designer keep
their usual rendering.

Use `?battery3d=off` to compare the previous behavior on a phone. Run
`node scripts/test-here-3d-browser.js --battery --webgl` to simulate a low
battery, charging, a Vista and a return to walking. Omit `--webgl` to check
SVG or add `--no-battery` to verify the rollback. The test measures terrain
buffer size, not battery drain.

## Field discovery in full-screen 3D

Open Here → 3D → full screen with no explicit area selected. **Layer controls**
has two independent preferences, both enabled by default and saved on this device.

- **My field markers** groups saved field notes, photo drafts with usable
  locations, and cached iNaturalist sightings by square. Gold notes and blue
  cameras open the saved draft from the inspection card. Green leaves link to
  iNaturalist. A badge counts items in mixed or crowded squares. Completed
  uploads appear once they are in the local iNaturalist history. The marker
  index stays in memory, excludes photo bytes, and is never sent to other players.
- **Discovery hints** checks the GPS square after three seconds, using the
  existing map metadata reader and Field Guide genus ranking. A tap opens
  the suggested genus with that square's records. Panning does not change
  the GPS square. Hints require saved genus history, a fix newer than 30
  seconds with reported accuracy of 40 m or better, and resolvable records.
  The comparison uses saved sightings anywhere. A partial history can miss
  past sightings. The app can fetch an uncached metadata bundle and the
  genus lookup. It makes no new iNaturalist searches.

Hints last ten seconds and are at least a minute apart. Each GPS square
can announce once per uninterrupted full-screen walk. Leaving that view or
switching accounts resets the walk. Neither hints nor markers award credit
or change fog. The existing Patch banner's Raise keeps the camera following.
With Paths enabled, highlighted lines follow the same access and street
settings as 2D. Tap one and choose Path details.

`gw-here-discovery.js` indexes cached sightings in batches of 512. Both
renderers reuse the same projection and tap handler. The overlay considers
up to 96 nearby candidate squares, draws up to 16 pins and suppresses overlaps.
Tap a square to see its records even if its pin was suppressed. Neither the
Here inset nor area selections run the discovery layer.

Run `node scripts/test-here-3d-browser.js --discovery` with and without
`--webgl` and with `--no-discovery` for the fallback. The isolated tests
use synthetic local records. For manual testing, save a Field note from a
ground tap in the walking simulator. The simulator's guest has no real
iNaturalist history. Use `?discovery3d=off` to skip Phase 10 for a page
load. The Phase 9 checkpoint is `d11603d4b`.

## Landscape checks and rollback

Run `node scripts/test-here-world.js` for the model and renderer tests or
`npm test` for the full suite. With Chrome and `playwright-core` available,
run `node scripts/test-here-3d-browser.js HEAD --landscape` for comparison
against the last commit when changing materials. It compares avatar identity
and yaw on simulated slopes, and
unchanged road geometry, water, patch outlines, quest and player overlays on
flat ground. Omit `--landscape` for exact comparisons with a matching art revision.
Timings include the DOM update and exclude the subsequent browser paint.
Use `node scripts/test-here-3d-browser.js aab868a4e --coverage` to compare
explorer placement with the previous extent and check wide buildings, heat
coverage and the sky when entering and restoring full-screen mode.
Append `--webgl` to test at device scale factor 3 and time consecutive camera
movements on the GPU terrain backend. It also checks rotation and forced
context loss. Desktop emulation cannot establish phone frame rate or energy use.
For field validation, check a physical phone in portrait and landscape,
pinch and orbit at several zooms, switch modes, background and resume, and
compare sustained frame times, thermal behavior and battery drain against SVG.

On a clean working tree, `git switch codex/here-3d-webgl` returns to
Phase 4. Switch back with `git switch codex/here-3d-landscape` and reload.
