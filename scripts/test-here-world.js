const test = require("node:test");
const assert = require("node:assert/strict");
const { anchor, build } = require("../js/gw-here-world");
const { render, terrainStyle } = require("../js/gw-here-svg");
const walk = require("../js/gw-here-walk");
const { groundAt, groundGrid } = require("../js/gw-here-interactions");
const { trace } = require("../js/gw-here-selection");
const { projection } = require("../js/gw-here-svg");
const { prepare } = require("../js/gw-here-distance");
const { coarseHeat } = require("../js/gw-here-layers");
const navigation = require("../js/gw-here-navigation");
const obstructions = require("../js/gw-here-obstructions");
const roads = require("../js/gw-here-roads");
const vegetation = require("../js/gw-here-vegetation");
const waterStyle = require("../js/gw-here-water");
const terrain = require("../js/gw-here-terrain");
const atmosphere = require("../js/gw-here-atmosphere");
const presence = require("../js/gw-here-presence");
const discovery = require("../js/gw-here-discovery");
const { clipSegmentToCellBounds } = require("../js/gw-here-svg");
const labelLayout = require("../js/gw-here-labels");

const point = (ix, iy) => ({ ix, iy });
const bounds = { minIx: -5, maxIx: 5, minIy: -5, maxIy: 5 };
const square = (r) => [point(-r, -r), point(r, -r), point(r, r), point(-r, r), point(-r, -r)];

test("GPS scene reuse stays within one cell of the original anchor, even on diagonals", () => {
  for (const x of [-700001, 0, 700001]) {
    for (const dx of [-1,0,1]) for (const dy of [-1,0,1])
      assert.equal(walk.withinApron(x,-1,x+dx,-1+dy),true);
    assert.equal(walk.withinApron(x,-1,x-2,0),false);
    assert.equal(walk.withinApron(x,-1,x,1),false);
    assert.equal(walk.withinApron(x,-1,x,NaN),false);
  }
});

test("manual heat reuses cached rows, handles negative anchors and never overlaps the fine mesh", () => {
  const dense = { minIx: -1, minIy: -1, maxIx: 1, maxIy: 1 };
  const cells = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++)
    cells.push({ ix: x, iy: y, metrics: { count: 1 } });
  let reads = 0;
  const api = {
    visitCachedHeat(area, add) {
      for (let x = -5; x <= 5; x++) for (let y = -5; y <= 5; y++) {
        add(x, y);
        add(x, y);
      }
    },
    hereHeatMetrics(ix, iy, options) {
      assert.equal(options.requestMissingRecord, false);
      reads++;
      return { count: 1 };
    },
    coarseMetrics: rows => ({ count: rows.length })
  };
  const result = coarseHeat(api, cells, dense, bounds, 3, b => b.metrics, bins => bins.length);
  assert.equal(reads, 27);
  assert.equal(result.heat(point(-1, -1)).count, 9);
  assert.equal(result.heat(point(0, 1)), result.heat(point(1, 1)));
  const visited = new Set(cells.map(c => c.ix + "," + c.iy));
  result.visit(bounds, (x,y,w,h) => {
    for (let i=x; i<x+w; i++) for (let j=y; j<y+h; j++) {
      assert.equal(visited.has(i + "," + j), false);
      visited.add(i + "," + j);
    }
  });
  assert.equal(visited.size, 121);
  assert.equal(reads, 27, "distant bins stay lazy");
});

test("personal pins group colocated records and bound work for a large history", () => {
  const grid = { latLngToCell: ([lat, lng]) => point(lng, lat), cellKey: (x,y) => x + "," + y };
  const index = new Map();
  for (let x = -160; x <= 160; x++) discovery.add(index, grid, {lat:0, lng:x});
  discovery.add(index, grid, {lat:0, lng:0, kind:"draft"});
  discovery.add(index, grid, {lat:null, lng:0});
  const groups = discovery.nearby(index, bounds, grid);
  assert.equal(groups.length, 11);
  assert.equal(groups[0].key, "0,0");
  assert.equal(groups[0].items.length, 2);
});

test("GPS discovery waits for dwell, drops late responses, respects cooldown and never repeats", async () => {
  let now = Date.now(), ix = 0, request, calls = 0;
  const timers = new Map(), hints = [];
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    querySelector: () => null, getElementById: () => null,
    createElement: () => ({ strong: {}, querySelector() { return this.strong; }, remove() {} }),
    body: { append: el => hints.push(el) }
  });
  const tick = async ms => {
    now += ms;
    for (const [fn, time] of timers) if (time <= now) { timers.delete(fn); fn(); }
    await new Promise(resolve => setImmediate(resolve));
  };
  const move = x => {
    ix = x;
    window.__gwLastUserLocation = {accuracyMeters: 5, updatedAt: new Date(now).toISOString()};
    window.dispatchEvent(new Event("gwUserLocationUpdated"));
  };
  window.GridWildGrid = {
    cellKey: (x,y) => x + "," + y, currentUserCell: () => point(ix, 0),
    metadataRecordsForCells: ([cell]) => {
      calls++;
      return new Promise(resolve => { request = () => resolve(new Map([[cell.key, {genera:[{}]}]])); });
    }
  };
  window.GridWildRecentINat = {getCache: () => ({observations:[{gen:"Acer"}]})};
  const seen = new Map([["Acer","2026-01-01"], ["Pinus","2018-11-12"]]);
  window.GridWildAtlasHistory = { read: async () => ({ seen }) };
  window.GridWildGenusLocal = { ready() {}, analyze: (_rows, _catalog, history) => ({
    unseen: ["Pinus", "Quercus"].filter(genus => !history.has(genus)).map(genus => ({genus}))
  }) };
  const context = {
    window, document, Date: { now: () => now, parse: Date.parse },
    setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); }, cancelAnimationFrame() {}
  };
  require("node:vm").runInNewContext(require("node:fs").readFileSync(
    require.resolve("../js/gw-here-discovery"), "utf8"), context);
  const layer = window.GridWildHereDiscovery.create({ redraw() {}, close() {} });
  layer.frame({featureRenderBounds: bounds}, {});
  move(1);
  await tick(2999);
  assert.equal(calls, 0);
  await tick(1);
  move(2);
  request();
  await tick(0);
  assert.equal(hints.length, 0);
  await tick(3000);
  request();
  await tick(0);
  assert.equal(hints.length, 1);
  assert.match(hints[0].querySelector("strong").textContent, /Quercus/);
  move(3);
  await tick(59999);
  assert.equal(calls, 2);
  move(3);
  await tick(1);
  request();
  await tick(0);
  assert.equal(hints.length, 2);
  move(2);
  await tick(60000);
  assert.equal(calls, 3);
  move(4);
  layer.stop();
  assert.equal(seen.size, 2);
  await tick(60000);
  assert.equal(calls, 3);
});

test("3D accepts fresh online visible peers only, including coordinates at zero", () => {
  const now = Date.now();
  const peer = { player_id: "a", visibility: "visible", status: "online", lat: 0, lng: 0,
    last_seen_at: new Date(now).toISOString() };
  const rows = [peer, ...[{ player_id: "me" }, { visibility: "hidden" }, { status: "offline" },
    { last_seen_at: new Date(now - 120000).toISOString() }, { last_seen_at: null },
    { lat: null }, { lng: Infinity }, { lat: -91 }].map(overrides => ({ ...peer, ...overrides }))];
  assert.deepEqual(presence.eligible(rows, "me", now), [peer]);
  assert.deepEqual(presence.eligible(rows, null, now), []);
});

test("3D crowds prioritize party members, preserve the player and cap visible models", () => {
  const peers = Array.from({length: 50}, (_, i) => ({ id: i, x: 195, y: 380,
    distance: i, party: i === 49 }));
  const crowd = presence.arrange(peers, { x: 195, y: 380 }, 390);
  assert.equal(crowd[0].id, 49);
  assert.equal(crowd.length, 2);
  assert.ok(crowd.every(p => Math.abs(p.x - 195) >= 54));
  assert.equal(new Set(crowd.flatMap(p => p.members.map(m => m.id))).size, 50);
  assert.ok(peers.every(p => p.x === 195));
  const spread = peers.map((p, i) => ({ ...p, x: 32 + (i % 5) * 72, y: 80 + Math.floor(i / 5) * 80 }));
  assert.equal(presence.arrange(spread, null, 390).length, 8);
});

test("quest direction follows grid north and draped routes preserve off-map gaps", () => {
  const from = point(0, 0);
  assert.equal(navigation.bearing(from, point(0, 4)), 0);
  assert.equal(navigation.bearing(from, point(3, 0)), 90);
  assert.equal(navigation.bearing(from, point(-3, 3)), -45);
  const world = { groundBounds: bounds, elevation: { zAt: (x, y) => x + y } };
  const line = [from, point(20, 0), point(20, 4), point(-40, 4)];
  const draw = (limit) => navigation.drape([line], world, clipSegmentToCellBounds, limit);
  const path = draw(192);
  assert.equal(path.filter((p) => p.move).length, 2);
  assert.ok(path.every((p) => p.ix >= -5 && p.ix <= 6 && p.z === p.ix + p.iy + 0.62));
  assert.equal(draw(3).length, 3);
  assert.deepEqual(navigation.drape([[point(80, 0), point(81, 1)]], world, clipSegmentToCellBounds, 192), []);
});

test("a full-screen quest can extend beyond the report without enlarging the dense grid", () => {
  const input = fixture();
  input.questTarget = { ix: 18, iy: 0, radiusCells: 4 };
  assert.equal(build(input).questRegions.length, 0);
  input.questBounds = { minIx: -30, maxIx: 30, minIy: -30, maxIy: 30 };
  const world = build(input);
  assert.equal(world.questRegions[0].cells.length, 81);
  assert.equal(world.cells.length, 1);
});

test("distant heat preserves separate squares, skips near and filtered data, and reuses styles on turns", () => {
  const input = fixture();
  input.groundBounds = { minIx: -30, minIy: -30, maxIx: 30, maxIy: 30 };
  const world = build(input);
  const reads = [];
  world.distance = prepare(world, {
    heatBounds: bounds,
    visit(outer, add) {
      assert.equal(outer, input.groundBounds);
      for (const y of [0, 5, 6, 6, 7, 8, 33]) add(0, y);
    },
    read(ix, iy) {
      reads.push(iy);
      if (iy === 8) return null;
      return { ix, iy, metrics: { count: 4 }, heat: input.heat() };
    },
    clip: clipSegmentToCellBounds
  });
  assert.equal(world.cells.length, 1);
  assert.equal(world.distance.heat.length, 3);
  const view = { w: 260, h: 560, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  for (const backend of [null, {}]) {
    const svg = render(world, view, backend);
    const outer = svg.match(/data-layer="distance-heat">(.+?)<\/g>/)[1];
    assert.equal(outer.match(/M/g).length, 2);
    assert.equal(outer.match(/<path /g).length, 1);
    assert.match(outer, /255,238,0/);
  }
  assert.deepEqual(reads, [6, 7, 8]);
});

test("distance transitions taper pavement on both ends, retain picks and leave the near mesh alone", () => {
  const input = fixture();
  input.gridSizeM = 6;
  input.groundBounds = {minIx:-32,minIy:-32,maxIx:32,maxIy:32};
  input.features.roads = [
    {tags:{highway:"residential"}, points:[point(0,-35),point(0,35)]},
    {tags:{highway:"secondary",tunnel:"yes"}, points:[point(1,2),point(1,33)]}
  ];
  const world = build(input);
  world.roadSurfaces = roads.prepare(6,39);
  const opts = {heatBounds:bounds, clip:clipSegmentToCellBounds};
  const view = {w:260,h:560,headingDeg:0,pitchDeg:48,zoom:0.5,fovDeg:52,interactive:{}};
  world.distance = prepare(world,opts);
  const classic = render(world,view);
  assert.doesNotMatch(classic,/data-surface="extension"/);
  const {lines,limits} = world.distance;
  world.distance = prepare(world,{...opts,smooth:true});
  assert.equal(world.distance.lines.length,lines.length);
  assert.equal(world.distance.limits,limits);
  const {blend} = world.distance;
  assert.equal(blend.detail(0,0,0,100),1);
  assert.ok(blend.detail(5.8,0,0,100) < blend.detail(5,0,0,100));
  assert.ok(blend.detail(0,0,99,100) < blend.detail(0,0,90,100));
  for (const headingDeg of [0,180]) {
    for (const layer of [null,{}]) {
      const svg = render(world,{...view,headingDeg},layer);
      assert.match(svg,/data-layer="distance-line" data-pick="road:0"><path data-surface="extension"[^>]+Z/);
      assert.doesNotMatch(svg,/NaN|Infinity|data-pick="road:1"><path data-surface="extension"/);
    }
  }
  for (const line of world.distance.lines.filter(l=>l.index===0)) {
    const {start,end} = line.strip;
    const width = pair => Math.abs(pair[0][0] - pair[1][0]);
    assert.equal(Math.min(width(start),width(end)),0);
    assert.ok(Math.abs(Math.max(width(start),width(end)) - line.surface.radius*2) < 1e-6);
    assert.equal(start[0][2],0.08);
  }
  world.distance = prepare(world,opts);
  assert.equal(render(world,view),classic);
});

test("outer heat fades only toward size, area and budget limits while retaining lens color and fog", () => {
  const input = fixture();
  input.groundBounds = {minIx:-24,minIy:-24,maxIx:24,maxIy:24};
  const world = build(input);
  world.distance = prepare(world,{
    smooth:true,heatBounds:bounds,clip:clipSegmentToCellBounds,
    visit(outer,add) { add(0,6); add(0,24); },
    read(ix,iy) {return {ix,iy,metrics:{count:3},heat:input.heat(),fog:"surveyed"};}
  });
  const {blend} = world.distance;
  assert.equal(blend.heat(0,6,4,100),1);
  for (const strength of [blend.heat(0,24,4,100),blend.heat(0,6,0.3,100),blend.heat(0,6,4,3)])
    assert.ok(strength > 0 && strength < 1);
  const svg = render(world,{w:260,h:560,headingDeg:0,pitchDeg:48,zoom:1,fovDeg:52});
  const heat = svg.match(/data-layer="distance-heat">(.+?)<\/g>/)[1];
  assert.equal(heat.match(/255,238,0/g).length,2);
  assert.match(heat,/rgba\(9,12,14,0.12\)/);
  const quads = [];
  const gpu = render(world,{w:260,h:560,headingDeg:0,pitchDeg:48,zoom:1,fovDeg:52},
    {horizon:{heat(...args) { quads.push(args.slice(4)); }, line() {}}});
  assert.doesNotMatch(gpu,/data-layer="distance-heat"/);
  assert.equal(quads.length,4);
  assert.deepEqual(quads[1],["#090c0e",0.12]);
  assert.equal(quads[0][0],quads[2][0]);
  assert.ok(quads[0][1]>quads[2][1]);
});

test("distant lines subtract the near stroke, retain tap identifiers and honor road visibility", () => {
  const input = fixture();
  input.groundBounds = { minIx: -20, minIy: -20, maxIx: 20, maxIy: 20 };
  input.features.roads = [
    { tags: { highway: "residential" }, points: [point(0, -30), point(0, 30)] },
    { tags: { highway: "primary" }, points: [point(-2, 14), point(2, 14)] }
  ];
  input.inArea = (feature) => feature !== input.features.roads[1];
  input.inDistance = () => true;
  input.layers.trails = false;
  const world = build(input);
  const options = { heatBounds: bounds, clip: clipSegmentToCellBounds };
  world.distance = prepare(world, options);
  const lines = world.distance.lines;
  assert.equal(lines.length, 3);
  assert.equal(lines[0].a.iy, -20);
  assert.ok(Math.abs(lines[0].b.iy + 5.4) < 1e-6);
  assert.ok(Math.abs(lines[1].a.iy - 6.4) < 1e-6);
  assert.equal(lines[1].b.iy, 21);
  assert.equal(world.roads[1].distanceOnly, true);
  const view = {
    w: 260,
    h: 560,
    headingDeg: 0,
    pitchDeg: 48,
    zoom: 1,
    fovDeg: 52,
    interactive: {}
  };
  assert.match(render(world, view), /data-layer="distance-line" data-pick="road:1"/);
  const calls = [];
  const gpu = { horizon: { line(...args) { calls.push(args); } } };
  const overlay = render(world, view, gpu);
  assert.doesNotMatch(overlay,/data-layer="distance-line"/);
  assert.ok(calls.some(([a,b,width]) => width === 1.6 && b.x > a.x));
  assert.match(gpu.pickRoads(), /data-layer="distance-line" data-pick="road:1"/);
  assert.ok(render(world,view).includes(gpu.pickRoads()));
  input.layers.roads = false;
  assert.equal(prepare(build(input), options).lines.length, 0);
});

function fixture() {
  const origin = point(0, 0);
  return {
    renderBounds: bounds,
    featureRenderBounds: bounds,
    gridSizeM: 30,
    cameraCell: origin,
    centerCell: origin,
    player: { cell: origin, heading: 40, archetype: "birder", equipment: { head: "cap" } },
    sky: {
      phase: "day",
      sun: { altitudeDeg: 44, azimuthDeg: 60 },
      moon: { altitudeDeg: -31, azimuthDeg: 200 },
      moonPhase: 0.4
    },
    elevation: { zAt: () => 0, hasElevation: false },
    featureTier: {
      showBuildings: true,
      showLinear: true,
      showTrails: true,
      showTrees: true,
      includeCellPriors: true,
      buildingScale: 1,
      treeScale: 1,
      maxHabitatFeatures: 10,
      maxHabitatPoints: 30,
      maxWaterFeatures: 10,
      maxWaterPoints: 30,
      maxLinearFeatures: 10,
      maxLinearSegments: 20
    },
    layers: { buildings: true, roads: true, trails: true, water: true, parks: true },
    cells: [{ ...origin, key: "0,0", metrics: { count: 12 } }],
    readPrior: () => ({ landuseClass: "grass" }),
    heat: () => ({ fillColor: "#ffee00", heatVisible: true }),
    fog: () => ({ state: "surveyed" }),
    selected: (item) => item.key === "0,0",
    inArea: () => true,
    toGrid: (p) => p,
    features: {
      buildings: [{ id: 1, tags: { building: "yes" }, points: square(1) }],
      roads: [
        { tags: { highway: "residential", bridge: "yes" }, points: [point(-2, 1), point(2, 1)] }
      ],
      parks: [{ id: 3, closed: true, tags: { natural: "wood" }, points: square(4) }]
    },
    patches: [
      {
        patch: { is_home_patch: true },
        title: "Ash & <Elm>",
        stats: "",
        center: origin,
        rings: [square(2)]
      }
    ],
    questTarget: { ...origin, radiusCells: 1 },
    niches: []
  };
}

function waterFixture() {
  const input = fixture();
  input.waterStyle = waterStyle;
  input.ribbon = roads.ribbon;
  input.gridSizeM = 6.096;
  input.latitude = 39;
  input.features.water = [
    { closed: true, tags: {natural: "water"}, points: square(3) },
    { tags: {waterway: "stream"}, points: [point(-1,-8), point(1,8)] }
  ];
  input.features.parks = [{ closed: true, tags: {natural: "wetland"}, points: square(5) }];
  return input;
}

const waterView = { w: 260, h: 560, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52, interactive: {} };

test("3D names prioritize raised patches, escape titles and keep only one copy of a landmark", () => {
  const input = fixture();
  Object.assign(input.featureTier, { showPlaceLabels: true, showPatchLabels: true });
  input.patches[0].patch.id = 1;
  input.patches.push({ ...input.patches[0], title: "Oak & <Pine>", stats: "OSM / 80 m",
    patch: { id: 2 } });
  const world = build(input);
  world.player = null;
  world.questRegions = [];
  world.places.habitat.push({ name: "Oak & <Pine>", kind: "habitat", center: point(0, 0) });
  const view = { ...waterView, interactive: { raisedId: 2 } };
  const svg = render(world, view, {});
  assert.match(svg, /data-layer="patch-label" data-pick="patch:1" aria-label="Oak &amp; &lt;Pine&gt;"/);
  assert.match(svg, />OSM \/ 80 m<\/text>/);
  assert.doesNotMatch(svg, /<Pine>|data-layer="osm-place-label"/);
});

test("a tight patch label loses its second line before its name", () => {
  const labels = labelLayout.create(waterView, true, String, clipSegmentToCellBounds);
  labels.reserve(130, 231, 60, 1);
  const svg = labels.landmark("Fox Park", { x: 130, y: 220 }, "patch", "", "#fff", "Home / 10 m");
  assert.match(svg, />Fox Park<\/text>/);
  assert.doesNotMatch(svg, /Home/);
});

test("3D labels prioritize trails, fit visible road spans and avoid reserved space", () => {
  const labels = labelLayout.create(waterView, true, String, clipSegmentToCellBounds);
  const road = { name: "Bee Road", cls: "street", a: {x: -50, y: 280}, b: {x: 330, y: 280},
    ref: ' data-pick="road:0"', distance: 2 };
  const trail = { ...road, name: "Fern Trail", cls: "trail", ref: ' data-pick="trail:0"' };
  const svg = labels.roads([road, trail, { ...trail, name: "FERN TRAIL" }]);
  assert.match(svg, /^<g data-layer="osm-road-label" data-pick="trail:0"/);
  assert.doesNotMatch(svg, /FERN TRAIL/);
  labels.reserve(130, 390, 130, 22);
  assert.equal(labels.roads([{ ...road, name: "Brook Street", a: {x: 5, y: 390}, b: {x: 220, y: 390} }]), "");
});

test("Atlas water overlays heat once, beneath bridge picks, on both terrain backends", () => {
  const input = waterFixture();
  const world = build(input);
  world.roadSurfaces = roads.prepare(input.gridSizeM, input.latitude);
  for (const layer of [null, {}]) {
    const svg = render(world, waterView, layer);
    assert.doesNotMatch(svg, /NaN|Infinity/);
    const order = ['data-layer="marsh"', 'data-water="atlas"', 'data-bridge-shadow', 'data-pick="road:0"']
      .map(token => svg.indexOf(token));
    assert.ok(order[0] >= 0 && order.every((p,i) => !i || p > order[i-1]));
    assert.equal(svg.match(/data-layer="osm-water"/g).length, 1);
    assert.match(svg, /data-water="atlas" opacity="\.76"/);
    assert.equal(world.cells[0].heat.fillColor, "#ffee00");
    assert.match(svg, /stroke-width="0.9"/);
    assert.ok(!svg.slice(order[0],order[2]).includes("<animate"));
  }
});

test("Lakes containing the whole scene retain their surface without artificial banks at cuts", () => {
  const input = waterFixture();
  input.features.water = [{ closed: true, tags: {natural:"water"}, points: square(500) }];
  input.features.parks = [];
  const world = build(input);
  assert.equal(world.water[0].points.length, 4);
  const svg = render(world, waterView);
  assert.match(svg, /data-water="atlas"/);
  assert.doesNotMatch(svg, /stroke-dasharray="5 3"/);
  input.features.water[0] = { ...input.features.water[0], points: square(4), waterTile: [point(-3,3), point(3,-3)] };
  assert.doesNotMatch(render(build(input), waterView), /stroke-dasharray="5 3"/);
  delete input.features.water[0].waterTile;
  assert.match(render(build(input), waterView), /stroke-dasharray="5 3"/);
});

test("Atlas reflections follow the projected light and stay below bridge targets", () => {
  const input = waterFixture();
  input.atmosphere = atmosphere;
  input.sky.sun = { altitudeDeg:1,azimuthDeg:0 };
  const world = build(input);
  world.roadSurfaces = roads.prepare(input.gridSizeM,input.latitude);
  const view = {...waterView,ripples:true,breezeMs:0};
  for (const layer of [null,{}]) {
    const svg = render(world,view,layer);
    assert.match(svg,/id="gwWaterLight"[^>]*x1="72.8" x2="187.2"/);
    assert.match(svg,/stop-color="#ffe2a0"/);
    assert.match(svg,/id="gwWetSurface"><use href="#gwChannelSurface"\/><use href="#gwLakeSurface"\/>/);
    assert.match(svg,/data-layer="water-reflection" clip-path="url\(#gwWetSurface\)"/);
    assert.match(svg,/class="gw-water-wave"/);
    const order = ["marsh","osm-water","water-reflection","data-bridge-shadow",'data-pick="road:0"'].map(s=>svg.indexOf(s));
    assert.ok(order.every((p,i)=>p>=0 && (!i || p>order[i-1])));
    assert.equal(svg.match(/data-water="atlas" opacity="\.76"/g).length,1);
    assert.doesNotMatch(render(world,{...view,headingDeg:180},layer),/id="gwWaterLight"/);
    assert.doesNotMatch(render(world,waterView,layer),/gwWetSurface|gw-water-wave/);
  }
  input.sky.sun.altitudeDeg = -22;
  input.sky.moon = { altitudeDeg:30,azimuthDeg:0 };
  assert.match(render(build(input),view),/stop-color="#d3edff"/);
  input.sky.moon.altitudeDeg = -10;
  assert.doesNotMatch(render(build(input),view),/id="gwWaterLight"/);
});

test("Ripples respect motion limits and shore bands skip scene and tile cuts", () => {
  const input = waterFixture();
  input.features.water = [{closed:true,points:square(500),tags:{natural:"water"}}];
  input.features.parks = [];
  const view = {...waterView,ripples:true,breezeMs:100};
  const world = build(input);
  assert.doesNotMatch(render(world,view),/gwBankLine/);
  for (const overrides of [{zoom:.4},{reduceDecoration:true},{breezeMs:null}]) {
    const svg = render(world,{...view,...overrides});
    assert.match(svg,/water-reflection/);
    assert.doesNotMatch(svg,/gw-water-wave/);
  }
  world.detail.lightweightMotion = true;
  assert.doesNotMatch(render(world,view),/gw-water-wave/);
  input.features.water[0].points = square(4);
  input.features.water[0].waterTile = [point(-3,3),point(3,-3)];
  assert.doesNotMatch(render(build(input),view),/gwBankLine/);
  delete input.features.water[0].waterTile;
  assert.match(render(build(input),view),/gwBankLine/);
  input.layers.water = false;
  assert.doesNotMatch(render(build(input),view),/gwWetSurface|gwBankLine|water-reflection/);
});

test("waterside parks stop at the render bounds without changing the source ring", () => {
  const input = waterFixture();
  const points = square(500);
  input.features.parks = [{closed:true,points,tags:{leisure:"park"}}];
  input.featureRenderBounds = {minIx:-12,maxIx:12,minIy:-12,maxIy:12};
  const clipped = build({...input,clipAtlasLand:true}).habitats[0];
  assert.ok(clipped.points.every(p=>Math.abs(p.ix)<=14 && Math.abs(p.iy)<=14));
  assert.deepEqual(build(input).habitats[0].points,points);
  assert.deepEqual(points,square(500));
});

test("Water respects the layer switches, scene style, detail and optional road renderer", () => {
  const input = waterFixture();
  input.layers.water = false;
  assert.doesNotMatch(render(build(input), waterView), /data-layer="osm-water"|data-layer="marsh"/);
  input.layers.water = true;
  input.layers.parks = false;
  input.ribbon = null;
  input.features.water.shift();
  const svg = render(build(input), waterView);
  assert.match(svg, /data-water="atlas"/);
  assert.doesNotMatch(svg, /data-layer="marsh"/);
  input.look = "woodland";
  assert.equal(build(input).waterArt, undefined);
  input.look = "atlas";
  input.waterStyle = null;
  const original = render(build(input), waterView);
  assert.match(original, /data-layer="osm-water"/);
  assert.doesNotMatch(original, /data-water="atlas"/);
});

test("Channels use ground widths and fixed daylight accents give way during motion", () => {
  const input = waterFixture();
  const stream = build(input).water.find(f => !f.closed);
  input.features.water[1].tags.waterway = "river";
  assert.ok(build(input).water.find(f => !f.closed).radius > stream.radius);
  const day = render(build(input), waterView);
  assert.match(day, /stroke-width="0.7" fill="none" opacity="0.71"/);
  input.sky.sun.altitudeDeg = -20;
  input.sky.phase = "night";
  const night = render(build(input), waterView);
  assert.match(night, /stroke-width="0.7" fill="none" opacity="0.13"/);
  input.lightweightMotion = true;
  assert.doesNotMatch(render(build(input), waterView), /stroke-width="0.7" fill="none" opacity="0.13"/);
});

test("Here uses map center, then player, with a midpoint for selections or offscreen positions", () => {
  const player = point(3, 3);
  const center = point(1, 2);
  assert.deepEqual(anchor(bounds, null, center, player), center);
  assert.deepEqual(anchor(bounds, null, point(6, 0), player), player);
  assert.deepEqual(anchor(bounds, {}, center, player), point(0, 0));
  assert.deepEqual(anchor({ ...bounds, maxIx: 4 }, null, null, null), point(-0.5, 0));
});

test("world carries player, cell and layer data in grid space without a browser", () => {
  const input = fixture();
  const world = build(input);
  const [cell] = world.cells;
  assert.equal(world.player.equipment.head, "cap");
  assert.equal(world.maxCount, 12);
  assert.equal(cell.fog, "surveyed");
  assert.equal(cell.heat.fillColor, "#ffee00");
  assert.equal(cell.selected, true);
  assert.equal(cell.osm.landuseClass, "grass");
  assert.equal(world.roads[0].cls, "street");
  assert.equal(world.roads[0].isBridge, true);
  assert.equal(world.habitats[0].landuse, "wood");
  assert.equal(world.buildings[0].ring.length, 4);
  input.layers.roads = input.layers.buildings = false;
  input.lightweightMotion = true;
  input.readPrior = () => assert.fail("dragging should skip cell priors");
  const next = build(input);
  assert.equal(next.cells[0].osm, null);
  assert.deepEqual(next.roads, []);
  assert.deepEqual(next.buildings, []);
  assert.equal(world.buildings.length, 1);
});

test("cached geometry follows replaced tile points and grid projection changes", () => {
  const input = fixture();
  const original = build(input);
  input.features.buildings[0].points = square(2);
  assert.deepEqual(build(input).buildings[0].ring[0], point(-2, -2));
  input.crs = {};
  input.toGrid = ({ ix, iy }) => point(ix + 1, iy);
  assert.deepEqual(build(input).buildings[0].ring[0], point(-1, -2));
  assert.deepEqual(original.buildings[0].ring[0], point(-1, -1));
});

test("nearby houses get the available building slots before distant blocks", () => {
  const input = fixture();
  input.features.buildings.unshift({
    id: 2,
    tags: { building: "yes" },
    points: square(1).map(({ ix, iy }) => point(ix, iy + 4))
  });
  input.featureTier.buildingScale = 0.01;
  const world = build(input);
  assert.deepEqual(
    world.buildings.map((b) => b.id),
    [1, 2]
  );
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  assert.equal(render(world, view).match(/data-layer="buildings"/g).length, 1);
});

test("quest regions deduplicate, clip to loaded cells and keep disjoint groups separate", () => {
  const input = fixture();
  assert.equal(build(input).questRegions[0].cells.length, 9);
  input.questTarget = {
    mode: "target_set",
    cells: [point(0, 0), point(0, 0), point(0, 1), point(4, 4), point(6, 0)]
  };
  const regions = build(input).questRegions;
  assert.deepEqual(
    regions.map((r) => r.cells.length),
    [2, 1]
  );
  assert.deepEqual([regions[0].cx, regions[0].cy], [0.5, 1]);
  input.questTarget = { mode: "anywhere" };
  assert.deepEqual(build(input).questRegions, []);
});

test("one model can be drawn repeatedly from different angles without reading the HUD", () => {
  const world = build(fixture());
  const candidates = [...world.trees[0].candidates()];
  assert.ok(candidates.length > 0);
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  const svg = render(world, view);
  assert.match(svg, /data-layer="terrain"/);
  assert.match(svg, /data-layer="quest-target-region"/);
  assert.match(svg, /Ash &amp; &lt;Elm&gt;/);
  assert.match(svg, /Avatar in viewport/);
  assert.doesNotMatch(svg, /NaN|undefined/);
  assert.notEqual(render(world, { ...view, headingDeg: 91 }), svg);
  assert.equal(render(world, view), svg);
  assert.deepEqual([...world.trees[0].candidates()], candidates);
});

const character = require("../js/gw-here-character");
const pose = (player, headingDeg = 0, large = true) =>
  character.render(player, { headingDeg, pitchDeg: 48, zoom: 1 }, { x: 90, y: 100 }, large);

test("the six explorers have distinct geometry and a safe fallback", () => {
  const types = {
    naturalist: "Fox",
    bug_hunter: "Tree frog",
    birder: "Chickadee",
    fungus_friend: "Field mouse",
    urban_ranger: "Raccoon",
    night_moth_seeker: "Bat"
  };
  const silhouettes = new Set();
  for (const [archetype, name] of Object.entries(types)) {
    const svg = pose({ archetype });
    assert.ok(svg.includes('data-character="' + name + '"'));
    assert.doesNotMatch(svg, /NaN|undefined/);
    silhouettes.add(svg.match(/<path stroke="#201923" d="([^"]+)/)[1]);
  }
  assert.equal(silhouettes.size, 6);
  assert.equal(
    pose({ archetype: "<script>", color: "__proto__", icon: "<svg>" }),
    pose({ archetype: "naturalist", color: "fern", icon: "🧭" })
  );
});

test("north, missing compass and camera orbit select distinct repeatable poses", () => {
  const player = { archetype: "naturalist", heading: 0 };
  const back = pose(player);
  assert.match(back, /data-yaw="180"/);
  assert.match(pose({ ...player, heading: null }), /data-yaw="330"/);
  assert.match(pose(player, 180), /data-yaw="0"/);
  assert.equal(pose(player, 360), back);
  assert.equal(pose({ ...player, heading: 90 }, 90), back);
  const scale = (svg) => Number(svg.match(/scale\(([\d.]+)\)/)[1]);
  assert.ok(scale(back) > scale(pose(player, 0, false)));
});

const gait = require("../js/gw-here-gait");

test("a walking cycle is distance driven with opposite arms and planted boot shadows", () => {
  const session = gait.create(() => true);
  const frames = new Set();
  for (let i=0; i<8; i++) {
    const frame = session.update({moving:true,travelM:(i+.5)*.195},true);
    assert.equal(frame,i+1);
    const {feet,hand} = gait.pose(frame,"naturalist");
    assert.ok(feet.some(f => f.z === 0));
    assert.ok(hand.y * feet[0].y <= 0);
    const svg = character.render({archetype:"naturalist"},
      {walk:{gait:frame},headingDeg:120,pitchDeg:48,zoom:1}, {x:0,y:0},true,
      {explorer(yaw,pitch,step,boots) { assert.deepEqual(boots,feet); return ""; }});
    frames.add(svg.slice(svg.indexOf("<path")));
  }
  assert.equal(frames.size,8);
  assert.equal(session.update({moving:true,travelM:1.57},true),1);
  session.cancel();
});

test("all six explorers gesture from rest and settle in their original outfit", () => {
  for (const archetype of ["naturalist","bug_hunter","birder","fungus_friend","urban_ranger","night_moth_seeker"]) {
    const player = {archetype, color:"fern",equipment:{hat:"explorer_cap"}};
    const draw = frame => character.render(player, {headingDeg:0,pitchDeg:48,zoom:1,walk:{gait:frame}},
      {x:0,y:0},true).split("<path").slice(1).join("");
    const rest = draw(0);
    assert.equal(new Set([rest,draw(-1),draw(-2)]).size,3,archetype);
    assert.equal(draw(0),rest);
    assert.equal(draw(undefined),rest);
  }
});

test("a stop schedules one gesture, cancelled by motion, reduced motion, teleport or teardown", () => {
  let pending = null;
  const seen = [];
  const session = gait.create(frame => {seen.push(frame);return true;}, {
    setTimeout(fn, delay) {
      assert.equal(pending,null);
      return pending = {fn,delay};
    },
    clearTimeout(id) { assert.equal(id,pending); pending = null; }
  });
  function tick() { const {fn} = pending; pending = null; fn(); }
  const move = () => session.update({travelM:2,moving:true},true);
  const rest = () => session.update({travelM:2,moving:false},true);
  rest();
  assert.equal(pending,null);
  move(); rest(); rest();
  assert.equal(pending.delay,800);
  for (const frame of [-1,-2,-1,0]) { tick(); assert.equal(rest(),frame); }
  assert.deepEqual(seen,[-1,-2,-1,0]);
  assert.equal(pending,null);
  for (const interrupt of [move, () => session.update({travelM:2,moving:true},false),
    () => session.update({travelM:0,moving:false},true), session.cancel]) {
    move(); rest(); tick();
    interrupt();
    assert.equal(seen.at(-1),0);
    assert.equal(pending,null);
  }
});

test("3D zoom scales cached explorers around their feet with readable limits", () => {
  const sizes = [[0.2, 0.45], [0.32, 0.45], [0.5, 0.6], [0.75, 0.8], [1, 1], [2, 1.4], [2.65, 1.4]];
  for (const large of [false, true]) {
    for (const [zoom, factor] of sizes) {
      const svg = character.render({ archetype: "naturalist" }, { headingDeg: 0, pitchDeg: 48, zoom },
        { x: 90, y: 100 }, large);
      const size = ((large ? 42 : 23) / 55 * factor).toFixed(3);
      assert.ok(svg.includes("translate(90.00 100.00) scale(" + size + ")"), "zoom " + zoom);
    }
  }
  assert.ok(character.zoomScale(1, 0.8) < character.zoomScale(1));
  assert.ok(character.zoomScale(1, 1.2) > character.zoomScale(1));
  assert.equal(character.zoomScale(0.32, 0.1), 0.45);
  assert.equal(character.zoomScale(2, 3), 1.4);
});

test("outfit changes invalidate the pose cache and the satchel shows the selected badge", () => {
  const player = { archetype: "bug_hunter", heading: 0, color: "fern", icon: "🌿" };
  const plain = pose(player);
  assert.notEqual(plain, pose({ ...player, icon: "🧭" }));
  assert.notEqual(plain, pose({ ...player, color: "river" }));
  const hats = [
    "fern_crown",
    "explorer_cap",
    "rain_hat",
    "professor_hat",
    "moth_hood",
    "spring_ephemeral_cape"
  ];
  const variants = hats.map((hat) => pose({ ...player, equipment: { hat } }));
  assert.equal(new Set([plain, ...variants]).size, 7);
  assert.equal(pose(player), plain);
});

test("the explorer only appears at a player cell in the view", () => {
  const input = fixture();
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  assert.match(render(build(input), view), /data-character="Chickadee"/);
  input.player.cell = point(6, 0);
  assert.doesNotMatch(render(build(input), view), /Avatar in viewport/);
  input.player = null;
  assert.doesNotMatch(render(build(input), view), /Avatar in viewport/);
});

const { geometry, resolution } = require("../js/gw-here-webgl");

test("shared ground corners reduce DEM work and preserve the entire WebGL upload on each rebuild", () => {
  let calls = 0;
  for (const [x, y, span] of [[-700001, 800003, 201], [1, 4, 102], [-53, -4, 54]]) {
    const input = fixture();
    input.cameraCell = point(x, y);
    input.groundBounds = { minIx: x, maxIx: x + span, minIy: y, maxIy: y + span - 3 };
    input.elevation.zAt = (ix, iy) => { calls++; return Math.sin(ix) * Math.cos(iy) * 3.5; };
    const world = build(input);
    calls = 0;
    const original = geometry(world);
    const before = calls;
    calls = 0;
    const shared = geometry(world, true);
    assert.deepEqual(shared, original);
    assert.ok(calls < before * 0.3, "eliminate repeated corner samples on the coarse mesh");
  }
});

test("WebGL keeps fractional precision at distant grid indices, including height and selection", () => {
  const input = fixture();
  const p = point(-700000, 800000);
  const b = { minIx: p.ix, maxIx: p.ix, minIy: p.iy, maxIy: p.iy };
  Object.assign(input, {
    cameraCell: p,
    renderBounds: b,
    featureRenderBounds: b,
    features: {},
    cells: [{ ...p, key: "0,0" }],
    elevation: { zAt: (x, y) => x - p.ix + 2 * (y - p.iy) },
    heat: () => ({ fillColor: "hsl(120.0,100%,50%)", fillOpacity: 0.5 }),
    fog: () => null,
    readPrior: () => null
  });
  const mesh = geometry(build(input));
  const cell = mesh.data.slice(mesh.ground * 12);
  assert.equal(cell.length, 12);
  assert.deepEqual(
    Array.from(cell, (x) => +x.toFixed(3)),
    [0.04, 0.04, 0.92, 1, 0.12, 1.04, 1.96, 2.88, 0, 0.5, 0, 0.5]
  );
  input.fog = () => ({ state: "unknown" });
  input.selected = () => false;
  const foggy = geometry(build(input)).data.slice(-12);
  assert.equal(foggy[3], 0);
  assert.ok(foggy[9] < cell[9] && foggy[11] > cell[11]);
});

test("GPU layers preserve the sky, camera, quest, buildings and character while omitting SVG terrain", () => {
  const layer = {};
  const world = build(fixture());
  const view = { w: 220, h: 150, headingDeg: 90, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  const overlay = render(world, view, layer);
  assert.equal(layer.camera.sinHeading, 1);
  assert.match(layer.background, /data-layer="sun"/);
  for (const id of ["buildings", "quest-target-region", "patch-outline"])
    assert.ok(overlay.includes('data-layer="' + id + '"'));
  assert.match(overlay, /data-character="Chickadee"/);
  assert.doesNotMatch(overlay, /data-layer="(terrain|ground-surface)"/);
  assert.match(render(world, view), /data-layer="terrain"/);
});

test("distant ground and cached heat extend independently of camera and local detail", () => {
  const input = fixture();
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  const before = {},
    after = {};
  render(build(input), view, before);
  input.groundBounds = { minIx: -100, maxIx: 100, minIy: -100, maxIy: 100 };
  input.cells.push({ ix: 0, iy: 8, key: "0,8", metrics: { count: 3 } });
  const world = build(input);
  render(world, view, after);
  assert.deepEqual(after.camera, before.camera);
  assert.equal(world.cells[1].heat.heatVisible, true);
  assert.equal(world.cells[1].osm, null);
  assert.equal(world.cells[1].tree, null);
  const mesh = geometry(world);
  assert.ok(mesh.data[0] <= -100 && mesh.ground <= 1024);
  assert.equal(mesh.data.length / 12 - mesh.ground, 2);
  assert.equal(render(world, view).match(/data-layer="terrain"/g).length, 2);
});

test("the WebGL drawing buffer stays within phone limits in either orientation", () => {
  assert.deepEqual(resolution(390, 844, 3), [585, 1266]);
  assert.deepEqual(resolution(844, 390, 3), [1266, 585]);
  for (const [w, h] of [
    [2048, 1536],
    [470, 4200],
    [1280, 720]
  ]) {
    const [x, y] = resolution(w, h, 4);
    assert.ok(x * y <= 1e6 && Math.max(x, y) <= 2048);
  }
});

const art = require("../js/gw-here-landscape");
const { elevationSampler, buildingHeight } = require("../js/gw-here-world");

test("heat lighting preserves lens strength from faint to full opacity under every sky", () => {
  for (const altitudeDeg of [-25, 1, 45]) {
    const light = art.heatLight({ sun: { altitudeDeg } });
    assert.deepEqual(light("#f00", 0), { fill: "#f00", alpha: 0 });
    assert.deepEqual(light("#f00", 1), { fill: "#f00", alpha: 1 });
    for (const opacity of [0.08, 0.18, 0.22, 0.42, 0.92, 0.98]) {
      const red = light("#f00", opacity);
      const blue = light("hsl(240,100%,50%)", opacity);
      assert.equal(red, light("#f00", opacity));
      assert.equal(red.alpha, blue.alpha);
      assert.ok(red.alpha > opacity && red.alpha < 1);
      // Subtract two paints over the same ground to isolate the lens contribution.
      const delta = (art.rgb(red.fill)[0] - art.rgb(blue.fill)[0]) * red.alpha;
      assert.ok(Math.abs(delta - 255 * opacity) < 1);
    }
  }
});

test("balanced heat keeps SVG and WebGL aligned, preserving fog, selection and uncolored ground", () => {
  const input = fixture();
  input.heat = () => ({ fillColor: "hsl(210,68%,50%)", fillOpacity: 0.35, heatVisible: true });
  const world = build(input);
  const cell = world.cells[0];
  const before = geometry(world).data;
  const prior = terrainStyle(cell, world);
  assert.ok(prior.landTint && prior.highlight);
  world.heatLight = art.heatLight(world.sky);
  const style = terrainStyle(cell, world);
  assert.equal(style.landTint, "");
  assert.equal(style.highlight, false);
  assert.equal(style.fogAlpha, 0.12);
  assert.equal(style.selected, true);
  const mesh = geometry(world).data;
  assert.deepEqual(mesh.slice(0, -4), before.slice(0, -4));
  const rgb = art.rgb(style.fill);
  const svg = render(world, { w: 260, h: 560, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 });
  assert.ok(svg.includes(`rgba(${rgb.join(",")},${style.alpha})`));
  rgb.forEach((value, i) => {
    const expected = (value * style.alpha * 0.88 + [9, 12, 14][i] * 0.12) / 255;
    assert.ok(Math.abs(mesh.at(i - 4) - expected) < 1e-6);
  });
  delete world.heatLight;
  assert.deepEqual(geometry(world).data, before);
  cell.heat.heatVisible = false;
  const neutral = geometry(world).data;
  world.heatLight = art.heatLight(world.sky);
  assert.deepEqual(geometry(world).data, neutral);
});

test("Illuminated reuses existing geometry and paint, reserving the finish for clear heat", () => {
  const tiles = require("../js/gw-here-illuminated");
  const world = build(fixture()), cell = world.cells[0];
  cell.heat = { heatVisible: true, fillColor: "rgb(40,160,80)", fillOpacity: .5 };
  cell.fog = null;
  cell.selected = false;
  world.heatLight = art.heatLight(world.sky);
  const original = geometry(world).data;
  world.illuminated = tiles;
  const tagged = geometry(world).data;
  assert.equal(tagged.at(-9), 2.5);
  tagged[tagged.length-9] = 0;
  assert.deepEqual(tagged, original);
  cell.fog = "unknown";
  assert.equal(geometry(world).data.at(-9), 0);
  cell.fog = null;
  cell.selected = true;
  assert.equal(geometry(world).data.at(-9), 1);
  cell.selected = false;
  cell.heat.heatVisible = false;
  assert.equal(geometry(world).data.at(-9), 0);
  const square = s => [{x:0,y:0},{x:s,y:0},{x:s,y:s},{x:0,y:s}];
  assert.equal(tiles.tile(square(3), [40,160,80], .6, .5, 0), "");
  assert.equal(tiles.corners(square(3)), "");
  assert.equal(tiles.corners(square(24)).split("M").length-1, 4);
  const paint = altitudeDeg => tiles.tile(square(24), [40,160,80], .6, .5, tiles.night({sun:{altitudeDeg}}));
  assert.match(paint(35), /^<path .*Q.*rgba\(\d+,\d+,\d+,0\.6\)/);
  assert.notEqual(paint(35), paint(-15));
});

test("DEM sampling blends slopes across lattice edges and reuses cached samples", () => {
  let reads = 0;
  const sample = elevationSampler(24, (x, y) => {
    reads++;
    return 100 + x + 2 * y;
  });
  assert.equal(sample(0, 0), 100);
  assert.equal(sample(12, 12), 136);
  assert.equal(reads, 4);
  assert.equal(sample(-6, 6), 106);
  assert.ok(Math.abs(sample(23.999, 12) - sample(24.001, 12)) < 0.003);
  assert.equal(elevationSampler(24, () => null)(2, 2), null);
  assert.equal(elevationSampler(24, (x, y) => (x === 0 && y === 0 ? 76 : null))(3, 3), 76);
});

test("Atlas relief enhances local slopes, limits extremes and eases to flat across missing DEM blocks", () => {
  const { height } = terrain;
  assert.equal(height(0), 0);
  assert.ok(height(8) > 3 * 8 / 34);
  assert.ok(height(-8) < -3 * 8 / 34);
  assert.ok(height(4000) < 4.2 && height(-4000) > -3.2);
  const levels = [-4000,-100,-30,-8,0,8,30,100,4000].map(height);
  assert.ok(levels.every((z,i) => !i || levels[i-1] < z));
  const sample = elevationSampler(24, (x,y) => x === 0 && y === 0 ? 125 : null);
  assert.equal(sample(36,0), 125);
  assert.equal(sample(36,0,100), 112.5);
  assert.ok(Math.abs(sample(47.999,0,100) - sample(48.001,0,100)) < 0.002);
  assert.equal(sample(48,0,100), 100);
  assert.equal(sample(48,0), null);
});

test("Atlas surface colors follow light and mapped building density without changing heat or mesh counts", () => {
  const input = fixture();
  const previous = geometry(build(input));
  input.terrain = terrain;
  const world = build(input);
  const mesh = geometry(world);
  assert.equal(mesh.ground, previous.ground);
  assert.equal(mesh.data.length, previous.data.length);
  assert.deepEqual(mesh.data.slice(-12), previous.data.slice(-12));
  const palette = (heading, sky = world.sky) => art.create("atlas", sky, heading, false, null, world.terrain);
  const shade = (a, slope) => a.ground(-1,-1,2,0,slope,0,slope,1).rgb;
  const day = palette(0);
  assert.deepEqual(shade(day, 1), shade(palette(150), 1));
  assert.notDeepEqual(shade(day, 1), shade(day, -1));
  const night = palette(0, { ...world.sky, sun: { altitudeDeg: -20, azimuthDeg: 60 } });
  assert.notDeepEqual(shade(day, 0), shade(night, 0));
  assert.equal(new Set(["wood","grass","cultivated","park"].map(c => world.terrain.cover(c, day.color))).size, 4);
  input.features.buildings = Array.from({length: 6}, (_, i) => ({
    id: i, tags: {building: "yes"}, points: square(0.28).map(p => point(p.ix + i % 3 + 1, p.iy + Math.floor(i / 3) + 1))
  }));
  const town = build(input);
  const urban = art.create("atlas", town.sky, 0, false, null, town.terrain);
  assert.notDeepEqual(day.ground(3,3,2,0,0,0,0,1), urban.ground(3,3,2,0,0,0,0,1));
  input.look = "woodland";
  assert.equal(build(input).terrain, undefined);
});

test("Ground texture is deterministic, skips selected and occupied heat cells and drops out during gestures", () => {
  const input = fixture();
  input.terrain = terrain;
  input.featureTier.showGroundDetails = true;
  input.selected = () => false;
  const count = (world, zoom = 1) => {
    const svg = render(world, {...waterView, zoom});
    const details = svg.match(/<g data-layer="osm-ground-detail".*?<\/g>/s)?.[0] || "";
    assert.doesNotMatch(details, /NaN|Infinity/);
    return (details.match(/<path /g) || []).length;
  };
  assert.equal(count(build(input)), 0);
  input.cells[0].metrics.count = 0;
  const world = build(input);
  assert.equal(count(world), 2);
  assert.equal(render(world, waterView), render(world, waterView));
  assert.equal(count(world, 0.5), 0);
  world.detail.lightweightMotion = true;
  assert.equal(count(world), 0);
  input.selected = () => true;
  assert.equal(count(build(input)), 0);
});

test("Terrain keeps ground picking aligned and only bends a long road over a visible dip", () => {
  const input = fixture();
  input.terrain = terrain;
  const metersAt = (x,y) => 100 + 1.7 * x - 0.8 * y;
  const zAt = (x,y) => terrain.height(metersAt(x,y) - 100);
  input.elevation = {baseM:100, metersAt, zAt, hasElevation:true, ridgeBands:[]};
  input.cells = [];
  for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++)
    input.cells.push({ix:x, iy:y, key:x + "," + y, metrics:{count:0}});
  const world = build(input);
  for (const angle of [0, 90, 200]) {
    const {project} = projection(world, {...waterView, headingDeg: angle});
    const hit = groundAt(world, project, project(1.4, -0.5, zAt(1.4,-0.5)));
    assert.deepEqual(hit, groundAt(world, project, project(1.4, -0.5, zAt(1.4,-0.5)), groundGrid(world, project)));
    assert.ok(Math.abs(hit.ix - 1.4) < 0.02 && Math.abs(hit.iy + 0.5) < 0.02);
  }
  const segment = {a:point(-4,0), b:point(4,0)};
  const bend = y => world.terrain.bend(segment, {x:10,y:30}, {x:90,y:30}, () => ({x:50,y}), 0);
  assert.equal(bend(30.2), null);
  assert.deepEqual(bend(36).mid, point(0,0));
  // A crest then a dip can cancel exactly at the midpoint.
  const rolling = budget => world.terrain.bend({a:point(-8,0), b:point(8,0)},
    {x:0,y:0}, {x:80,y:0}, p => ({x:40+p.ix*5, y:p.ix === 4 ? 6 : p.ix === -4 ? -6 : 0}), 0, budget);
  assert.equal(rolling(2), null);
  assert.equal(rolling(3).first.p.y, -6);
  assert.equal(rolling(3).last.p.y, 6);
  segment.b = point(-2,0);
  assert.equal(bend(36), null);
});

test("measured buildings take precedence, extreme heights compress and foreground walls fade", () => {
  assert.equal(buildingHeight({ height: "12 m", "building:levels": "6" }), 12);
  assert.equal(buildingHeight({ height: "20 ft" }), 6.096);
  assert.equal(buildingHeight({ "building:levels": "2" }), 6.2);
  assert.equal(buildingHeight({ height: "unknown" }), null);
  const input = fixture();
  const b = input.features.buildings[0];
  b.tags.height = 12;
  const low = build(input).buildings[0].lift;
  b.tags.height = 300;
  const world = build(input);
  assert.ok(world.buildings[0].lift > low && world.buildings[0].lift <= 3.9);
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  assert.match(render(world, view), /data-layer="buildings"[^>]*opacity="0.24"/);
  input.player = null;
  assert.match(render(build(input), view), /data-layer="buildings"[^>]*opacity="0.96"/);
});

test("occlusion follows zoom, depth, steps and the nearby walking route without connecting gaps", () => {
  const project = (ix,iy,z) => ({x:100+ix*20,y:100-iy*16-z*4,forward:iy});
  function make({height=40,heading=90,route=[],routed=true,feet=project(0,0,0)}={}) {
    return obstructions.create({w:200,h:200,headingDeg:180,walk:{heading},navigation:{line:route,routed}},
      point(0,0),feet,height,project,(x,y,lift)=>lift);
  }
  const block = (s,x,y,depth) => s.tree({x,y,forward:depth},1,3);
  const s = make();
  assert.equal(block(s,100,83,-1),1);
  assert.equal(block(s,100,83,2),0);
  assert.equal(block(s,100,83,1),0);
  assert.ok(block(s,100,83,-0.1) < block(s,100,83,-1));
  assert.ok(block(s,115,83,-1)>0 && block(s,115,83,-1)<1);
  assert.equal(block(make({height:18}),115,83,-1),0);
  assert.ok(block(s,130,100,-1)>0.6, "next steps follow heading during an orbit");
  assert.equal(block(make({heading:270}),130,100,-1),0);
  assert.equal(block(make({feet:project(-9,0,0)}),100,83,-1),0);
  const route = [{ix:0,iy:0,z:0.62,move:true},{ix:-3,iy:0,z:0.62}];
  assert.ok(block(make({route}),50,100,-1)>0.8);
  assert.equal(block(make({route,routed:false}),50,100,-1),0);
  assert.equal(block(make({route:[route[0],{...route[1],move:true}]}),50,100,-1),0);
  const far = [{ix:0,iy:6,z:0.62,move:true},{ix:1,iy:6,z:0.62}];
  assert.equal(block(make({route:far}),110,4,5),0);
});

test("projected building silhouettes leave open corners clear and keep blocked walls tappable", () => {
  const s = obstructions.create({w:200,h:200,headingDeg:0},
    point(0,0),{x:100,y:100,forward:0},30,()=>({x:100,y:100,forward:0}),()=>0);
  const polygon = coords => coords.map(([x,y])=>({x,y,forward:-2}));
  const coverage = roof => s.building(20,20,150,150,-2,
    roof.map(p=>({...p,y:p.y+10})),roof);
  assert.equal(coverage(polygon([[20,20],[150,20],[150,40],[40,40],[40,140],[20,140]])),0);
  assert.equal(coverage(polygon([[20,20],[150,20],[150,140],[20,140]])),1);
  const input = fixture();
  input.largeFrame = true;
  const world = build(input);
  const view = {w:260,h:560,headingDeg:0,pitchDeg:48,zoom:1,fovDeg:52,interactive:{}};
  for (const layer of [null,{}]) {
    const classic = render(world,view,layer);
    assert.match(classic,/data-pick="building:0"[^>]*opacity="0.24"/);
    const blocked = render(world,{...view,obstructions},layer);
    assert.match(blocked,/data-pick="building:0"[^>]*opacity="0.15"/);
    assert.equal(render(world,view,layer),classic);
  }
});

function habitatFixture() {
  const input = fixture();
  input.vegetation = vegetation;
  input.roadRadius = roads.radiusCells;
  input.latitude = 40;
  input.gridSizeM = 6;
  input.largeFrame = true;
  input.sky.month = 7;
  input.featureRenderBounds = { minIx: -14, maxIx: 14, minIy: -14, maxIy: 14 };
  input.features.parks[0].points = square(14);
  input.features.buildings[0].points = square(3);
  input.features.roads = [{ tags: {highway: "primary"}, points: [point(-14, 5), point(14, 5)] }];
  input.features.trails = [{ tags: {highway: "footway"}, points: [point(-6, -14), point(-6, 14)] }];
  input.features.water = [
    { closed: true, tags: {natural: "water"}, points: square(3).map(p => point(p.ix + 8,p.iy)) },
    { tags: {waterway: "stream"}, points: [point(-14, -7), point(14, -7)] }
  ];
  return input;
}

function plants(world) {
  return [...world.trees.flatMap(g => [...g.candidates()]), ...world.cells.map(c => c.tree).filter(Boolean)];
}

test("visible tree symbols include dependencies and reset when the camera turns", () => {
  const world = build(habitatFixture());
  const frame = () => art.create(world.look, world.sky, 0, false, world.vegetation);
  const grass = frame();
  const markup = grass.tree({ x: 8, y: 40, scale: 60 }, "grass", 1, false, false);
  assert.match(markup, /href="#gwCrown6"/);
  const symbols = grass.symbols(true);
  assert.match(symbols, /id="gwCrown5"/);
  assert.match(symbols, /id="gwCrown6"/);
  assert.doesNotMatch(symbols, /id="gwCrown1"/);
  const pine = frame();
  pine.tree({ x: 14, y: 7, scale: 60 }, "wood", 1, false, false);
  assert.match(pine.symbols(true), /id="gwCrown1"/);
  assert.doesNotMatch(pine.symbols(true), /id="gwCrown6"/);
  assert.equal(pine.symbols(), grass.symbols());
});

test("close plants keep their seeded variety, seasonal palette and root placement", () => {
  const fixture = habitatFixture();
  function frame(view) {
    const world = build(fixture);
    return art.create(world.look, world.sky, 0, false, world.vegetation, null, null, view);
  }
  const plants = frame({ foliage:true });
  const original = frame({});
  const near = { x:12, y:30, scale:55 };
  for (const [cls, seed, id] of [["park",20640,8],["park",4192,9],["wood",4224,10],
      ["scrub",4160,11],["grass",4160,12]]) {
    const tree = plants.tree(near,cls,seed,false,false);
    assert.match(tree, new RegExp('href="#gwCrown'+id+'"'));
    assert.equal(tree,plants.tree(near,cls,seed,false,false));
    assert.equal(tree.match(/transform="translate[^"]+/)[0],
      original.tree(near,cls,seed,false,false).match(/transform="translate[^"]+/)[0]);
    assert.match(plants.symbols(true), new RegExp('id="gwCrown'+id+'"'));
    const far = {...near,scale:11};
    assert.equal(plants.tree(far,cls,seed,false,false),original.tree(far,cls,seed,false,false));
    assert.doesNotMatch(tree,/gw-breeze/);
  }
  fixture.sky.month = 10;
  const fall = frame({foliage:true});
  for (const [cls,seed,id] of [["wood",4224,10],["park",20640,8]]) {
    fall.tree(near,cls,seed,false,false);
    const symbol = new RegExp('<g id="gwCrown'+id+'">[\\s\\S]*?</g>');
    assert.equal(fall.symbols(true).match(symbol)[0] === plants.symbols(true).match(symbol)[0], id === 10);
  }
});

test("plant breeze expires across redraws and skips small and faded plants", () => {
  const {breeze} = require("../js/gw-here-foliage");
  const elapsed = walk.breezeElapsed;
  const session = {};
  assert.equal(elapsed(session,0,false),0);
  assert.equal(elapsed(session,4300,false),4300);
  assert.equal(elapsed(session,9600,false),null);
  assert.equal(elapsed(session,16000,false),null);
  assert.equal(elapsed(session,16100,true),null);
  assert.equal(elapsed(session,16300,false),0);
  assert.equal(breeze(null,1),null);
  const gust = breeze(1200,-1);
  assert.equal(gust(33,2,false,.9),"");
  assert.equal(gust(33,7,false,.18),"");
  for (let n=0;n<10;n++) assert.match(gust(n,6,false,.9),/animation-delay:-/);
  assert.equal(gust(99,6,false,.9),"");
});

test("ambient motion shares the breeze clock and leaves quiet time between stops", () => {
  const life = require("../js/gw-here-ambient");
  const world = {cameraCell:{ix:0,iy:0},detail:{},sky:{sun:{altitudeDeg:25}}};
  const session = {};
  const sample = (now, moving=false, options={}) => life.plan(session,world,
    {zoom:1,breezeMs:walk.breezeElapsed(session,now,moving),...options});
  const start = sample(0);
  assert.equal(start.kind,"birds");
  assert.equal(sample(6000),start);
  assert.equal(sample(8200),null);
  assert.equal(sample(9500,true),null);
  assert.equal(sample(10000),null);
  assert.equal(sample(18100),null,"refresh must not start an event mid-stop");
  sample(19100,true);
  assert.equal(sample(20000,false,{reduceDecoration:true}),null);
  assert.equal(sample(20100,false,{zoom:.45}),null);
  assert.equal(sample(20200).start,20000);
  assert.equal(sample(30000),null);
});

test("ambient seasonal illustrations are bounded, decorative and tied to visible plants", () => {
  const life = require("../js/gw-here-ambient");
  const view = {w:260,h:560,zoom:1,breezeMs:0};
  function pick(altitudeDeg,month,start=0,lat=40,azimuthDeg=275) {
    const world = {cameraCell:{ix:0,iy:0},detail:{},sky:{sun:{altitudeDeg,azimuthDeg}},
      vegetation:{calendar:vegetation.season(month,lat)}};
    return life.plan({breezeStart:start},world,view);
  }
  assert.equal(pick(-22,7), null);
  assert.equal(pick(-8,7,0,40,86), null, "no fireflies at dawn");
  assert.equal(pick(-8,1), null);
  assert.equal(pick(30,1).kind, "birds");
  assert.equal(pick(30,1,0,-40).kind, "butterfly");
  const birds = {...view,ambient:pick(30,1)};
  assert.equal(life.frame(birds,60),null);
  assert.match(life.frame(birds,160).sky,/data-ambient="birds"/);
  for (const [kind,ambient] of [["leaf",pick(25,10,1)],["butterfly",pick(25,7)],["fireflies",pick(-8,7)]]) {
    assert.equal(ambient.kind,kind);
    const scene = {...view,ambient};
    const frame = life.frame(scene,160);
    const p = {x:55,y:347};
    frame.plant(p,6,.12,false,false,55);
    frame.plant({x:130,y:347},6,.8,false,false,55);
    if (kind==="leaf") frame.plant(p,6,.8,true,false,55);
    assert.equal(frame.foreground(),"");
    for (let i=0;i<50;i++) frame.plant(p,6,.8,false,false,i);
    const markup = frame.foreground();
    assert.equal(markup.match(/data-ambient=/g).length,1);
    assert.match(markup,/pointer-events="none"/);
    assert.doesNotMatch(markup,/NaN|undefined|data-pick|Infinity/);
    assert.equal(life.frame({...scene,breezeMs:null},160),null);
    assert.equal(life.frame({...scene,walk:{active:true}},160),null);
  }
});

test("ambient wildlife samples only nearby cached rows, starting at the camera and favoring the current month", () => {
  const {signals} = require("../js/gw-here-wildlife");
  const focus = {ix:-2.1,iy:15.2};
  const calls = [];
  const rec = {genera:[
    {genus_name:"Danaus",count:1,month_counts:[0,0,0,0,0,0,1,0,0,0,0,0]},
    {family_name:"Libellulidae",count:1},
    {order_name:"Passeriformes",count:2},
    {family_name:"Anatidae",count:3},
    {family_name:"Erebidae",count:1},
    {family_name:"Lampyridae",count:1},
    {order_name:"Lepidoptera",count:300},
    {family_name:"Nymphalidae",count:0}
  ]};
  const read = (x,y) => {
    calls.push([x,y]);
    return x===-3 && y===15 ? rec : null;
  };
  const july = signals(focus,7,read);
  assert.equal(calls.length,81);
  assert.deepEqual(calls[0],[-3,15]);
  assert.ok(calls.every(([x,y])=>Math.abs(x+3)<=4 && Math.abs(y-15)<=4));
  assert.deepEqual(Object.keys(july).sort(),["butterfly","dragonfly","fireflies","moth","songbird","waterfowl"]);
  assert.ok(july.butterfly>july.dragonfly);
  assert.equal(signals(focus,10,read).butterfly,july.dragonfly);
  const dense = Array(192).fill({genus_name:"Unknown",count:1}).concat(rec.genera);
  assert.equal(Object.keys(signals(focus,7,()=>({genera:dense}))).length,0);
});

test("habitat and season guide wildlife without records, with no extra cache reads on refresh", () => {
  const wildlife = require("../js/gw-here-wildlife");
  const life = require("../js/gw-here-ambient");
  const world = {cameraCell:{ix:9,iy:8},detail:{},sky:{sun:{altitudeDeg:35,azimuthDeg:265},month:7},
    vegetation:{calendar:vegetation.season(7,40)},trees:[{}],water:[],habitats:[],cells:[]};
  const view = {w:260,h:560,zoom:1,breezeMs:0,walk:{focus:{ix:-4.5,iy:2.5}}};
  const counts = read => {
    const result = {};
    for(let seed=0;seed<200;seed++) {
      const kind = wildlife.choose(world,view,seed,read);
      result[kind] = (result[kind] || 0)+1;
    }
    return result;
  };
  const ducks = () => ({genera:[{genus_name:"Anas",count:3}]});
  const dry = counts(ducks);
  assert.ok(dry.songbird && dry.butterfly && !dry.waterfowl && !dry.dragonfly);
  world.habitats = [{landuse:"wood",distance:1}];
  const woods = counts();
  world.habitats = [{landuse:"grass",distance:2}];
  const meadow = counts();
  assert.ok(meadow.butterfly>woods.butterfly && woods.songbird>meadow.songbird);
  world.habitats = [];
  world.waterArt = true;
  world.water.push({closed:true});
  const wet = counts();
  assert.ok(wet.waterfowl && wet.dragonfly);
  assert.ok(counts(ducks).waterfowl>wet.waterfowl);
  world.sky.sun.altitudeDeg = -6;
  const evening = counts();
  assert.ok(evening.moth && evening.fireflies && !evening.butterfly);
  world.sky.sun.azimuthDeg = 91;
  assert.equal(counts().null,200);
  world.sky.sun.altitudeDeg = 35;
  world.vegetation.calendar = vegetation.season(1,40);
  const winter = counts();
  assert.ok(winter.waterfowl && !winter.butterfly && !winter.dragonfly);
  const session = {breezeStart:0};
  let calls = 0;
  const read = (x,y) => {
    if (!calls++) assert.deepEqual([x,y],[-5,2]);
    return ducks();
  };
  const stop = life.plan(session,world,view,null,wildlife,read);
  assert.equal(life.plan(session,world,{...view,breezeMs:1300},null,wildlife,read),stop);
  assert.equal(calls,81);
});

test("waterfowl use visible open water while dragonflies can also use channels or reeds", () => {
  const life = require("../js/gw-here-ambient");
  const wildlife = require("../js/gw-here-wildlife");
  for (const kind of ["waterfowl","dragonfly"]) {
    const frame = life.frame({w:260,h:560,zoom:1,breezeMs:100,ambient:{kind,seed:5}},155,wildlife);
    frame.water(-15,275,38,true);
    frame.water(130,300,38,true);
    assert.equal(frame.surface(),"");
    frame.water(46,290,38,false);
    assert.equal(!!frame.surface(),kind==="dragonfly");
    frame.water(65,300,38,true);
    assert.match(frame.surface(),/aria-hidden="true" pointer-events="none"/);
  }
});

test("Atlas tree crowns fade over the explorer, keeping distant and off-axis trees visible", () => {
  const world = build(habitatFixture());
  const tree = {ix:0.5, iy:0, cls:"wood", seed:1, key:"test"};
  world.trees = [{limit:1,candidates:()=>[tree]}];
  const view = {w:260,h:560,headingDeg:0,pitchDeg:48,zoom:1,fovDeg:52,obstructions};
  const opacity = () => Number(render(world,view).match(/data-layer="tree"[^>]*opacity="([\d.]+)"/)[1]);
  assert.ok(opacity() > 0 && opacity() < 0.2);
  tree.ix = 3;
  assert.equal(opacity(),0.9);
  tree.ix = 0.5;
  tree.iy = 4;
  assert.equal(opacity(),0.9);
});

test("Atlas roots avoid mapped pavement, paths, buildings and water, including land-cover fallback", () => {
  const input = habitatFixture();
  input.cells = Array.from({length: 100}, (_, i) => {
    const ix = i % 10 - 5, iy = Math.floor(i / 10) - 5;
    return { ix, iy, key: ix + "," + iy, metrics: {} };
  });
  input.readPrior = () => ({landuseClass: "wood"});
  function valid(list) {
    assert.ok(list.length);
    const meters = input.gridSizeM * Math.cos(input.latitude * Math.PI / 180);
    assert.equal(new Set(list.map(t => t.key)).size, list.length);
    for (const {ix, iy} of list) {
      assert.ok(Math.abs(ix) <= 14 && Math.abs(iy) <= 14);
      assert.ok(Math.abs(ix) > 3 || Math.abs(iy) > 3);
      assert.ok(Math.abs(ix - 8) > 3 || Math.abs(iy) > 3);
      assert.ok(Math.abs(iy - 5) > 5 / meters);
      assert.ok(Math.abs(ix + 6) > 0.9 / meters);
      assert.ok(Math.abs(iy + 7) > 0.5);
    }
  }
  const wood = build(input);
  valid(plants(wood));
  assert.ok(plants(wood).some(t => t.key.endsWith(":pair")));
  assert.ok(wood.cells.every(c => !c.tree), "No extra fallback row inside a park");
  input.features.parks = [];
  valid(plants(build(input)));
  input.layers.parks = false;
  assert.deepEqual(plants(build(input)), []);
});

test("walking seasons preserve heat, roots, evergreens and terrain geometry across all months", () => {
  const seasons = require("../js/gw-here-seasons");
  const input = habitatFixture();
  input.terrain = terrain;
  input.latitude = 42;
  const original = build(input);
  const base = geometry(original);
  assert.equal(original.seasons,undefined);
  const point = {x:15,y:30,scale:48};
  const frames = {};
  for (let month=1;month<=12;month++) {
    const world = build({...input,seasons,sky:{...input.sky,month}});
    assert.deepEqual(plants(world),plants(original));
    const mesh = geometry(world);
    assert.equal(mesh.ground, base.ground);
    assert.deepEqual(mesh.data.slice(mesh.ground*12),base.data.slice(base.ground*12));
    for(let i=0;i<mesh.ground*12;i+=12) {
      assert.deepEqual(mesh.data.slice(i,i+8),base.data.slice(i,i+8));
      assert.equal(mesh.data[i+11],base.data[i+11]);
    }
    const style = art.create("atlas",world.sky,0,false,world.vegetation,world.terrain,null,{foliage:true});
    const pine = style.tree(point,"wood",4224,false,false);
    const branches = new Set();
    for(let seed=0;seed<256;seed++) {
      const tree = style.tree(point,"park",seed,false,false);
      const shape = tree.match(/data-plant="(\d+)"/)[1];
      branches.add(+shape);
    }
    const defs = style.symbols(true);
    for (const id of branches) assert.ok(defs.includes('id="gwCrown'+id+'"'));
    const evergreen = defs.match(/<g id="gwCrown10">[\s\S]*?<\/g>/)[0];
    frames[month] = {pine,evergreen,branches,earth:style.ground(-1,0,2,0,0,0,0,1).rgb};
    assert.equal(evergreen,frames[1].evergreen);
    assert.equal(pine,frames[1].pine);
    assert.doesNotMatch(defs,/undefined|NaN/);
  }
  for(const shape of [13,14]) assert.ok(frames[1].branches.has(shape));
  assert.ok(frames[4].branches.has(15));
  assert.ok([...frames[7].branches].every(id=>id<13));
  for(const shape of [16,17,18]) assert.ok(frames[10].branches.has(shape));
  assert.equal(new Set([1,4,7,10].map(m=>frames[m].earth.join())).size,4);
});

test("walking seasons taper in warm places and preserve the original views when disabled", () => {
  const seasons = require("../js/gw-here-seasons");
  const input = habitatFixture();
  input.latitude = 24;
  input.terrain = terrain;
  input.sky.month = 1;
  const original = build(input);
  const tropical = build({...input,seasons});
  const view = {w:260,h:560,headingDeg:0,pitchDeg:48,zoom:1,fovDeg:52};
  assert.equal(render(tropical,view),render(original,view));
  assert.deepEqual(geometry(tropical).data,geometry(original).data);
  assert.equal(build({...input,latitude:45,seasons,look:"woodland"}).seasons,undefined);
  assert.deepEqual(seasons.create(7,-45).stoneColors,seasons.create(1,45).stoneColors);
  assert.deepEqual(seasons.create(1,45).stoneColors[6],seasons.create(7,45).stoneColors[6]);
  const bareCount = lat => {
    const palette = seasons.create(1,lat);
    return Array.from({length:200},(_,i)=>palette.crown(0,i,6)).filter(id=>id>=13).length;
  };
  assert.ok(bareCount(27)<bareCount(35) && bareCount(35)<bareCount(42));
  const winter = build({...input,latitude:45,seasons});
  assert.ok(render(winter,view).includes("gwCrown13"));
});

test("Atlas month changes vary foliage but preserve evergreen colors, locations and heat", () => {
  const input = habitatFixture();
  const summer = build(input);
  input.sky = {...input.sky, month: 10};
  const fall = build(input);
  assert.deepEqual(plants(summer), plants(fall));
  assert.deepEqual(geometry(summer).data, geometry(fall).data);
  const symbols = world => art.create("atlas", world.sky, 0, false, world.vegetation).symbols();
  assert.notEqual(symbols(summer), symbols(fall));
  const pine = world => symbols(world).match(/<g id="gwCrown1">[\s\S]*?<\/g>/)[0];
  assert.equal(pine(summer), pine(fall));
  assert.equal(vegetation.season(1, 24).mix, 0);
  assert.ok(vegetation.season(1, 30).mix < vegetation.season(1, 40).mix);
  assert.deepEqual(vegetation.season(1, -40), vegetation.season(7, 40));
  for (const natural of ["scrub", "grassland"]) {
    input.features.parks[0].tags = {natural};
    const list = plants(build(input));
    assert.ok(list.length && list.every(p => p.cls === (natural === "scrub" ? "scrub" : "grass")));
  }
  input.vegetation = null;
  assert.equal(build(input).trees.length, 0);
});

test("Atlas windows follow the wall through motion, simplify at a distance and keep taps intact", () => {
  const input = fixture();
  input.player = null;
  input.gridSizeM = 6;
  input.features.buildings[0].tags.height = 8;
  const world = build(input);
  const view = { w: 260, h: 560, headingDeg: 0, pitchDeg: 48, zoom: 1.4, fovDeg: 52, interactive: {} };
  const near = render(world, view);
  assert.match(near, /data-facade/);
  const classic = render(world, { ...view, classicBuildings: true });
  const walls = svg => svg.split('data-pick="building:0"')[1].split('data-layer=')[0]
    .match(/<polygon points="[^"]+"/g);
  assert.deepEqual(walls(near), walls(classic));
  assert.doesNotMatch(classic, /data-facade/);
  assert.doesNotMatch(render(world, { ...view, zoom: 0.5 }), /data-facade/);
  const motion = render({ ...world, detail: { ...world.detail, lightweightMotion: true } }, view);
  const facades = svg => svg.match(/<path data-facade[^>]+>/g);
  assert.deepEqual(facades(motion), facades(near));
  assert.deepEqual(facades(render(world, view, {})), facades(near));
  input.player = fixture().player;
  assert.doesNotMatch(render(build(input), view), /data-facade/);
  input.layers.buildings = false;
  assert.doesNotMatch(render(build(input), view), /data-layer="buildings"|data-facade/);
});

test("streetscape bays keep the building hit target and simplify on small or elevated walls", () => {
  const input = fixture();
  input.player = null;
  input.gridSizeM = 6;
  input.features.buildings[0].tags.height = 8;
  const world = build(input);
  const view = {...waterView,zoom:1.4,retainGeometry:true,streetscape:true};
  const scene = overrides => render(world,{...view,...overrides},{});
  const original = scene({streetscape:false});
  const detailed = scene({});
  assert.match(detailed,/data-bay=/);
  assert.match(detailed,/data-eaves=/);
  assert.deepEqual(detailed.match(/data-pick="[^"]+"/g),original.match(/data-pick="[^"]+"/g));
  assert.equal(scene({streetscape:false}),original);
  assert.equal(scene({}),detailed);
  assert.equal(render(world,view),render(world,{...view,retainGeometry:false}));
  for (const options of [{zoom:.5},{reduceDecoration:true},{classicBuildings:true},{streetscape:false}])
    assert.doesNotMatch(scene(options),/data-bay=|data-eaves=/);
  input.features.buildings[0].tags.min_height = 3;
  assert.doesNotMatch(render(build(input),view),/data-bay=/);
  input.layers.buildings = false;
  assert.doesNotMatch(render(build(input),view),/data-bay=|data-eaves=|data-pick="building:/);
});

test("long hipped ridges follow the footprint and preserve flat or complex roofs", () => {
  const street = require("../js/gw-here-streetscape");
  const input = fixture();
  input.player = null;
  const frame = street.frame(art.create("atlas", input.sky),waterView,point(0,0),false);
  const ring = [point(-3,-1),point(3,-1),point(3,1),point(-3,1)];
  const ridge = frame.ridge({ring,center:point(0,0)},point,3);
  assert.equal(ridge[0],ridge[3]);
  assert.equal(ridge[1],ridge[2]);
  assert.ok(ridge[0].ix<0 && ridge[1].ix>0 && ridge[0].iy===0 && ridge[1].iy===0);
  assert.equal(frame.ridge({ring,roofShape:"flat"},point,3),null);
  const b = input.features.buildings[0];
  b.points = ring;
  b.tags["roof:shape"]="flat";
  const polygons = () => render(build(input),{...waterView,zoom:1.5,streetscape:true})
    .split('data-pick="building:0"')[1].split("</g>").at(0);
  const faces = () => (polygons().match(/<polygon/g)||[]).length;
  b.tags.min_height = 1;
  const flat = faces();
  b.tags["roof:shape"]="hipped";
  assert.equal(faces(),flat+4);
  b.points = [...ring.slice(0,3),point(0,0),ring[3]];
  const complex = faces();
  b.tags["roof:shape"]="flat";
  assert.equal(faces(),complex);
});

test("only nearby mapped pedestrian paving gets slab joints and these respect the path budget", () => {
  const input = fixture();
  const paving = (highway,options={},moving=false) => {
    const view = {...waterView,zoom:1.3,streetscape:true,...options};
    const street = require("../js/gw-here-streetscape").frame(art.create("atlas",input.sky),view,point(0,0),moving);
    const project = ({ix,iy})=>({x:130+ix*24,y:280-iy*24,scale:24});
    const frame=roads.prepare(6,0)(project,"",view.zoom,false,null,null,street);
    const path={cls:"trail",sourceFeature:{tags:{highway}}};
    for(let i=0;i<12;i++) frame.add(path,' data-pick="trail:0"',[{a:point(-4,i),b:point(4,i)}],"M0 0",.08);
    return frame.render();
  };
  for(const type of ["sidewalk","footway"]) {
    const html = paving(type);
    assert.match(html,/data-paving=/);
    assert.ok(html.match(/data-paving="" d="([^"]+)"/)[1].split("M").length<=65);
    assert.doesNotMatch(paving(type,{},true),/data-paving=/);
    assert.doesNotMatch(paving(type,{zoom:.42}),/data-paving=/);
  }
  for(const type of ["cycleway","crossing","track","steps","path"])
    assert.doesNotMatch(paving(type),/data-paving=/);
});

test("Atlas facade detail is bounded, with sparse steady lights at night", () => {
  const input = fixture();
  input.player = null;
  input.gridSizeM = 6;
  input.featureTier.buildingScale = 1;
  input.features.buildings = Array.from({length: 40}, (_, id) => ({
    id, tags: { building: "yes", height: 10 }, points: square(1.5)
  }));
  const view = { w: 260, h: 560, headingDeg: 0, pitchDeg: 48, zoom: 1.3, fovDeg: 52 };
  for (const largeFrame of [false, true]) {
    const world = build({ ...input, largeFrame });
    const count = (svg, color) => [...svg.matchAll(/<path data-facade="" d="([^"]+)" fill="([^"]+)"/g)]
      .filter(m => !color || m[2] === color).reduce((sum, m) => sum + m[1].split("M").length - 1, 0);
    const day = render(world, view);
    const glow = art.create("atlas", world.sky).facade.glow;
    assert.equal(count(day, glow), 0);
    assert.ok(count(day) > 0 && count(day) <= (largeFrame ? 180 : 54));
    const night = { ...world, sky: { ...world.sky, phase: "night", sun: { altitudeDeg: -20, azimuthDeg: 60 } } };
    const afterDark = render(night, view);
    assert.equal(count(afterDark), count(day));
    assert.ok(count(afterDark, glow) > 0 && count(afterDark, glow) < count(day) / 2);
    assert.equal(render(night, view), afterDark);
  }
});

function skyFixture() {
  const input = fixture();
  input.atmosphere = atmosphere;
  input.terrain = terrain;
  input.largeFrame = true;
  input.sky.sun.azimuthDeg = 20;
  input.groundBounds = { minIx: -60, minIy: -60, maxIx: 60, maxIy: 60 };
  const samples = Array.from({ length: 11 }, (_, i) => point(i, 110));
  input.elevation = { hasElevation: true, zAt: () => 0, baseM: 12,
    metersAt: x => 12 + 3*x, ridgeBands: [{ distanceCells: 110, ringIndex: 0, samples }] };
  return input;
}

test("Atmosphere keeps the grid, quest navigation and avatar clear in SVG and WebGL", () => {
  const input = skyFixture();
  const world = build(input);
  const old = build({ ...input, atmosphere: null });
  assert.deepEqual(geometry(world).data.slice(-12), geometry(old).data.slice(-12));
  for (const layer of [null, {}]) {
    const svg = render(world, waterView, layer);
    const all = (layer?.background || "") + svg;
    assert.equal(all.match(/id="gwHereSkyGradient"/g).length, 1);
    assert.match(all, /data-layer="atlas-clouds"/);
    assert.match(all, /data-layer="sun"/);
    assert.doesNotMatch(all, /NaN|Infinity|data-layer="sky-stars"/);
    const mist = svg.indexOf('data-layer="horizon-mist"');
    assert.ok(mist > 0 && mist < svg.indexOf('data-layer="quest-target-3d"'));
    assert.ok(mist < svg.indexOf('aria-label="Avatar in viewport"'));
    assert.match(svg, /data-layer="horizon-mist" pointer-events="none"/);
    assert.doesNotMatch(all.match(/<g data-layer="horizon-mist".*?<\/g>/s)[0], /animate|filter/);
  }
  assert.doesNotMatch(render(old, waterView), /horizon-mist|atlas-clouds/);
  for (const look of ["woodland","diorama"])
    assert.equal(build({ ...input, look }).atmosphere, undefined);
});

test("contact light keeps wall bases attached during walking and preserves gameplay layers", () => {
  const input = skyFixture();
  input.features.buildings[0].points = square(.8).map(p => point(p.ix, p.iy+2));
  input.elevation.zAt = (x,y) => .12*x + .07*y;
  const world = build(input);
  const view = {...waterView, grounding:true, retainGeometry:true, reuseBuildingHeights:true};
  const targets = svg => svg.match(/data-pick="[^"]+"/g);
  for (const layer of [null,{}]) {
    const original = render(world,waterView,layer);
    const lit = render(world,view,layer);
    assert.doesNotMatch(original,/gwContact|ground-shade|boot-shade|data-wall-shade/);
    assert.match(lit,/data-layer="ground-shade" pointer-events="none"/);
    assert.match(lit,/data-wall-shade/);
    assert.match(lit,/data-layer="boot-shade"/);
    assert.ok(lit.indexOf('data-layer="ground-shade"') < lit.indexOf('data-layer="quest-target-3d"'));
    assert.deepEqual(targets(lit),targets(original));
    const moving = render({...world,detail:{...world.detail,lightweightMotion:true}},view,layer);
    const ground = svg => svg.match(/<g data-layer="ground-shade".*?<\/g>/s)[0];
    assert.equal(ground(moving),ground(lit));
    assert.doesNotMatch(ground(lit),/data-pick|NaN|Infinity|filter=/);
    const blocked = render(world,{...view, obstructions:{ create:()=>({building:()=>1}) }},layer);
    assert.doesNotMatch(blocked,/data-layer="ground-shade"/);
    assert.match(blocked,/data-pick="building:0"/);
  }
});

test("cast edges follow the slope and reuse terrain samples across turns only", () => {
  const {create} = require("../js/gw-here-grounding");
  const block = {ring:square(1).slice(0,4), winding:1, lift:1};
  const base = block.ring.map(({ix,iy})=>({x:ix,y:iy,scale:40}));
  let calls = 0;
  const zAt = (x,y) => { calls++; return x+y; };
  function cast(lx, read=zAt) {
    const light = create({lx,ly:0,daylight:1,shadowLength:1}, {
      sinHeading:0,cosHeading:1,sinPitch:.9,
      project(x,y,z) { assert.equal(z, x+y+.025); return {x,y}; }
    }, {zAt:read});
    light.building(block,base,1);
    return light.ground();
  }
  const west = cast(1);
  assert.match(west,/-2\.0,/);
  assert.equal(cast(1),west);
  assert.equal(calls,2);
  assert.match(cast(-1),/ 2\.0,/);
  assert.equal(calls,4);
  cast(-1,(x,y)=>zAt(x,y));
  assert.equal(calls,6);
});

test("boot contact follows the planted foot and stays finite at low light", () => {
  const {create} = require("../js/gw-here-grounding");
  const light = create({lx:0,ly:0,daylight:0,shadowLength:0},
    {sinHeading:0,cosHeading:1,sinPitch:.9}, {});
  const left = light.explorer(0,25,-1), right = light.explorer(0,25,1);
  assert.match(left,/cx="-6.00"[^>]+opacity="0.94"/);
  assert.match(right,/cx="-6.00"[^>]+opacity="0.26"/);
  assert.doesNotMatch(light.explorer(180,40,0),/NaN|Infinity/);
  assert.equal((light.defs().match(/id="gwContact"/g)||[]).length,1);
});

test("aerial perspective shares its ground tint across renderers and leaves the walking area clear", () => {
  const world = build(skyFixture());
  const view = {...waterView, aerial:true};
  const frame = atmosphere.frame(world, view, projection(world,view), () => "", (a,b)=>b-a);
  const {ground, uniform} = frame.aerial;
  const radius = 1/uniform[3];
  const color = [89,100,41];
  assert.equal(ground(color,0),color);
  assert.equal(ground(color,radius*.26),color);
  const fogged = uniform.slice(0,3).map((v,i)=>Math.round(color[i]*.07+v*255*.93));
  assert.deepEqual(ground(color,radius),fogged);
  assert.deepEqual(ground(color,radius*3),fogged);
  const layer = {};
  const mesh = geometry(world).data;
  const lit = render(world,view,layer);
  assert.deepEqual(layer.aerial,uniform);
  assert.match(layer.background,/fill="url\(#gwRange0\)"/);
  assert.match(render(world,view),/id="gwRange0"/);
  assert.equal(lit.match(/data-pick="[^"]+"/g).join(),render(world,waterView,{}).match(/data-pick="[^"]+"/g).join());
  assert.deepEqual(geometry(world).data,mesh);
  render(world,waterView,layer);
  assert.equal(layer.aerial,undefined);
  assert.doesNotMatch(layer.background,/gwRange/);
});

test("sunset faces the sun and missing or flat terrain never produces a mountain", () => {
  const input = skyFixture();
  input.sky.sun = {altitudeDeg:1,azimuthDeg:0};
  const world = build(input);
  const scene = headingDeg => {
    const layer = {};
    render(world,{...waterView,headingDeg,aerial:true},layer);
    return layer;
  };
  const front=scene(0), back=scene(180);
  assert.ok(front.aerial[0] > back.aerial[0]);
  assert.ok(front.aerial[2] < back.aerial[2]);
  assert.deepEqual(front.aerial,scene(360).aerial);
  assert.ok(front.background.indexOf('data-layer="sun"') < front.background.indexOf('data-layer="elevation-ridge"'));
  world.elevation.metersAt = x=> x===4 ? null : 2*x;
  assert.doesNotMatch(scene(325).background,/NaN|Infinity/);
  for (const height of [null,33]) {
    world.elevation.metersAt = () => height;
    assert.doesNotMatch(scene(0).background,/gwRange|elevation-ridge/);
  }
});

test("Projected mist follows the camera, leaves nearby ground clear and uses only available ridges", () => {
  const world = build(skyFixture());
  const mistY = view => {
    const svg = render(world, view);
    const stops = svg.match(/id="gwFarMist"[^>]*y1="([^"]+)" y2="([^"]+)"/);
    assert.ok(stops && Number(stops[2]) < projection(world, view).targetScreenY);
    return Number(stops[1]);
  };
  assert.ok(mistY({...waterView, zoom: 0.5}) > mistY(waterView));
  assert.ok(mistY({...waterView, pitchDeg: 55}) < mistY(waterView));
  assert.match(render(world, waterView), /data-layer="elevation-ridge"/);
  world.elevation.metersAt = x => x < 2 || x === 4 || x > 9 ? null : 30 + x;
  const partial = render(world, waterView);
  assert.match(partial, /data-layer="elevation-ridge"/);
  assert.doesNotMatch(partial, /NaN|Infinity/);
  for (const value of [null, 10]) {
    world.elevation.metersAt = () => value;
    assert.doesNotMatch(render(world, waterView), /data-layer="elevation-ridge"/);
  }
  const inset = render(world, {...waterView, w:220, h:150, zoom:2.5, pitchDeg:72});
  assert.doesNotMatch(inset, /NaN|Infinity/);
});

test("Moonlight, stars and directed shadows change with daylight while orbit preserves ground lighting", () => {
  const input = skyFixture();
  const night = build({...input, sky:{phase:"night", sun:{altitudeDeg:-24, azimuthDeg:90},
    moon:{altitudeDeg:40, azimuthDeg:15}, moonPhase:0.7}});
  const svg = render(night, waterView);
  assert.match(svg, /data-layer="moon"/);
  assert.match(svg, /data-layer="sky-stars"/);
  assert.doesNotMatch(svg, /data-layer="sun"/);
  assert.doesNotMatch(render(night, {...waterView, headingDeg:180}), /data-layer="moon"/);
  const background = headingDeg => {
    const layer = {};
    render(night, {...waterView, headingDeg}, layer);
    return layer.background;
  };
  assert.equal(background(0), background(360));
  const ground = w => geometry(w).data.slice(8,12);
  assert.notDeepEqual(ground(night), ground(build(input)));
  const light = heading => art.create("atlas",night.sky,heading,false,null,night.terrain,atmosphere);
  assert.equal(light(0).wall(1,0,1,1), light(90).wall(1,0,1,1));
  const length = light(0).shadowLength;
  night.sky.moon.altitudeDeg = -10;
  assert.ok(light(0).shadowLength < length);
});

test("lighting stays fixed during orbit and changes with solar azimuth", () => {
  const sky = fixture().sky;
  const a = art.create("diorama", sky, 0);
  const b = art.create("diorama", sky, 180);
  assert.equal(a.wall(1, 1, 0, 1), b.wall(1, 1, 0, 1));
  assert.deepEqual(a.ground(0, 0, 2, 1, 2, 1, 2, 1), b.ground(0, 0, 2, 1, 2, 1, 2, 1));
  sky.sun.azimuthDeg += 180;
  const c = art.create("diorama", sky);
  assert.notEqual(a.wall(1, 1, 0, 1), c.wall(1, 1, 0, 1));
  assert.notDeepEqual(a.ground(0, 0, 2, 1, 2, 1, 2, 1), c.ground(0, 0, 2, 1, 2, 1, 2, 1));
});

test("all three looks preserve GPU cell data, grid, quest and avatar in daylight and at night", () => {
  const input = fixture();
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  const cell = geometry(build(input)).data.slice(-12);
  const scenes = new Set();
  for (const look of ["diorama", "woodland", "atlas"])
    for (const night of [false, true]) {
      const sky = fixture().sky;
      if (night) {
        sky.sun.altitudeDeg = -30;
        sky.phase = "night";
        sky.moon.altitudeDeg = 42;
      }
      const world = build({ ...input, look, sky });
      const svg = render(world, view);
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
      assert.match(svg, /data-layer="terrain"/);
      assert.match(svg, /data-layer="quest-target-3d"/);
      assert.match(svg, /data-character="Chickadee"/);
      assert.match(svg, /href="#gwCrown/);
      assert.deepEqual(geometry(world).data.slice(-12), cell);
      scenes.add(svg);
    }
  assert.equal(scenes.size, 6);
});

test("Here defaults to Illustrated Atlas in SVG and WebGL without a valid preview override", () => {
  const input = fixture();
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  const atlas = build({ ...input, look: "atlas" });
  for (const look of [null, undefined, "", "unknown"]) {
    const world = build({ ...input, look });
    assert.equal(render(world, view), render(atlas, view));
    assert.deepEqual(geometry(world).data, geometry(atlas).data);
  }
});

test("camera-only WebGL foreground matches the full scan across turns, settling and selection changes", () => {
  const input = waterFixture();
  input.cells.push({ ...point(1, 0), key: "1,0" });
  input.readPrior = ix => ix ? { landuseClass: "park" } : {
    landuseClass: "grass", barrierBetweenNeighbors: { any: true, north: true }
  };
  for (const selected of [true, false]) {
    const world = build({ ...input, selected: () => selected });
    world.roadSurfaces = roads.prepare(input.gridSizeM, input.latitude);
    for (const [headingDeg, lightweightMotion] of [[0, false], [38, true], [181, true], [38, false]]) {
      const scene = { ...world, detail: { ...world.detail, lightweightMotion } };
      const view = { ...waterView, headingDeg };
      const reference = render(scene, view, {});
      assert.equal(render(scene, { ...view, optimizeCamera: true }, {}), reference);
      if (!headingDeg) assert.equal(reference.includes('data-layer="selection-edges"'), selected);
    }
  }
});

test("walking and gestures pace to the display clock and back off only under sustained pressure", () => {
  for (const refresh of [60, 90, 120]) {
    for (const gesture of [false, true]) {
      const pacer = walk.createPacer();
      function count(start) {
        let draws = 0;
        for (let frame = 0; frame < refresh; frame++) {
          const now = start + frame * 1000 / refresh;
          if (pacer.ready(now, gesture)) draws++;
          assert.equal(pacer.ready(now, gesture), false);
        }
        return draws;
      }
      assert.equal(count(0), gesture ? 60 : 30);
      pacer.record(42);
      pacer.record(9);
      assert.equal(pacer.limited, false);
      for (let i = 0; i < 3; i++) pacer.record(26);
      assert.equal(pacer.limited, true);
      assert.equal(count(2000), gesture ? 30 : 20);
      for (let i = 0; i < 15; i++) pacer.record(8);
      assert.equal(pacer.limited, true);
      pacer.record(10);
      assert.equal(pacer.limited, false);
      assert.equal(pacer.ready(10000, gesture), true);
      assert.equal(pacer.ready(10008, gesture), false);
    }
  }
});

test("battery saver uses separate entry and exit levels and releases listeners between walks", async () => {
  const battery = Object.assign(new EventTarget(), { charging: false, level: 0.21 });
  let changes = 0, calls = 0;
  const saver = walk.createBatterySaver({ getBattery() { calls++; return battery; } }, () => changes++);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  saver.start();
  saver.stop();
  await tick();
  const set = (level, charging = false) => {
    Object.assign(battery, { level, charging });
    battery.dispatchEvent(new Event("levelchange"));
  };
  set(0.2);
  assert.equal(changes, 0);
  saver.start();
  saver.start();
  assert.equal(saver.active(), true);
  set(0.21);
  set(0.24);
  assert.equal(changes, 1);
  set(0.25);
  assert.equal(saver.active(), false);
  set(0.01, true);
  assert.equal(changes, 2);
  set(0.01);
  assert.equal(changes, 3);
  saver.stop();
  set(0.7);
  assert.equal(changes, 3);
  assert.equal(calls, 1);
  for (const nav of [{}, { getBattery: () => Promise.reject(new Error("blocked")) }]) {
    const unavailable = walk.createBatterySaver(nav, () => changes++);
    unavailable.start();
    await tick();
    assert.equal(unavailable.active(), false);
    unavailable.stop();
  }
  assert.equal(changes, 3);
});

test("low battery reuses the slower camera rates even when rendering is fast", () => {
  for (const hz of [60, 90, 120]) {
    for (const gesture of [true, false]) {
      let saving = true;
      const pacer = walk.createPacer(() => saving);
      function count(start) {
        let draws = 0;
        for (let i = 0; i < hz; i++) {
          if (pacer.ready(start + i * 1000 / hz, gesture)) draws++;
          pacer.record(6);
        }
        return draws;
      }
      assert.equal(count(0), gesture ? 30 : 20);
      saving = false;
      assert.equal(count(2000), gesture ? 60 : 30);
    }
  }
});

test("frequent compass updates keep turning, suppress tiny jitter and settle without overshoot", () => {
  const next = walk.create(), classic = walk.create({ classic: true });
  for (const motion of [next, classic]) motion.heading(0, 0, true);
  assert.equal(next.heading(359.5, 5), false);
  assert.equal(next.sample(5).active, false);
  for (let i = 1; i <= 45; i++) {
    for (const motion of [next, classic]) motion.heading(i * 2, i * 16);
    assert.ok(next.sample(i * 16).yaw <= i * 2);
  }
  const yaw = next.sample(720).yaw;
  assert.ok(yaw > classic.sample(720).yaw + 20);
  next.heading(5, 720);
  assert.equal(next.sample(720).yaw, yaw);
  assert.ok(next.sample(750).yaw < yaw);
  assert.equal(next.sample(750, true).yaw, 5);
  assert.equal(next.sample(1500).yaw, 5);
  assert.equal(next.sample(1500).active, false);
});

test("GPS retargeting preserves forward velocity and stops at the fix even on a reversal", () => {
  const motion = walk.create();
  motion.heading(0, 0, true);
  motion.fix(point(0, 0), 3, 5, 0);
  motion.fix(point(1, 0), 3, 5, 500);
  const x = ms => motion.sample(ms).point.ix;
  const before = x(750), velocity = before - x(749);
  const fix = Object.freeze(point(2, 0));
  motion.fix(fix, 3, 5, 750);
  assert.equal(x(750), before);
  assert.ok(Math.abs(x(751) - before - velocity) < 0.0001);
  assert.equal(motion.sample(830).heading, 0);
  const turn = x(850);
  motion.fix(point(-1, 0), 3, 5, 850);
  for (let i = 850; i <= 1100; i++) assert.ok(x(i) <= turn && x(i) >= -1);
  assert.equal(x(2000), -1);
  assert.equal(motion.sample(2000).active, false);
  assert.deepEqual(fix, point(2, 0));
});

test("orbit return stays on the same arc when north passes opposite the camera", () => {
  const motion = walk.create();
  motion.heading(359, 0, true);
  motion.fix(point(0, 0), 3, 5, 0);
  motion.look(180);
  motion.release(0);
  for (let i = 1; i <= 3; i++) motion.fix(point(i, 0), 3, 5, i * 1000);
  const yaw = motion.sample(3425).yaw;
  motion.heading(1, 3425, true);
  assert.ok(Math.abs(motion.sample(3430).yaw - yaw) < 4);
  assert.equal(motion.sample(4000).yaw, 1);
});

test("the off-screen test preserves projected points across camera angles, steep slopes and the near plane", () => {
  const world = build(fixture());
  let rejected = 0;
  for (const pitchDeg of [16, 48, 78]) for (const zoom of [0.32, 1, 2.65]) {
    for (const headingDeg of [0, 43, 117, 225, 335]) {
      const view = { w: 260, h: 560, headingDeg, pitchDeg, zoom, fovDeg: 52,
        walk: { focus: point(0.2, -0.7) } };
      const camera = projection(world, view);
      assert.equal(camera.outside({ x:0, y:0, rx:500, ry:1, low:0, high:1 }, 10), false);
      for (let x = -60; x <= 60; x += 6) for (let y = -50; y <= 50; y += 5) {
        const box = { x, y, rx:2, ry:1, low:-4, high:9 };
        if (!camera.outside(box, 10)) continue;
        rejected++;
        for (const dx of [-2, 0, 2]) for (const dy of [-1, 1]) for (const z of [-4, 0, 9]) {
          const p = camera.project(x + dx, y + dy, z);
          assert.ok(p.x < -10 || p.x > 270 || p.y < -10 || p.y > 570);
        }
      }
    }
  }
  assert(rejected > 1000);
});

test("cached building heights preserve projection, respond to new terrain and keep hit targets", () => {
  const world = build(fixture());
  const view = { w: 220, h: 150, headingDeg: 90, pitchDeg: 48, zoom: 1, fovDeg: 52, interactive: {} };
  const cached = { ...view, reuseBuildingHeights: true };
  const initial = render(world, view, {});
  assert.equal(render(world, cached, {}), initial);
  assert.equal(render(world, cached, {}), initial);
  const changed = { ...world, elevation: { ...world.elevation, ridgeBands: [], hasElevation: true, zAt: () => 0.3 } };
  assert.equal(render(changed, cached, {}), render(changed, view, {}));
  const limited = render(world, { ...cached, reduceDecoration: true }, {});
  assert.match(limited, /data-pick="building:0"/);
  assert.match(limited, /data-layer="quest-target-region"/);
});

test("retained walls respect sky changes, camera rotation, fade and facade style", () => {
  const input = fixture();
  input.gridSizeM = 6;
  const world = build(input);
  const night = { ...world, sky: { ...world.sky, phase: "night", sun: { altitudeDeg: -20, azimuthDeg: 60 } } };
  const view = { w: 260, h: 560, pitchDeg: 48, zoom: 1.4, fovDeg: 52, interactive: {} };
  for (const scene of [world, night, world]) {
    for (const classicBuildings of [false, true]) {
      for (const headingDeg of [0, 20, 130, 200, 270, 0]) {
        const camera = { ...view, headingDeg, classicBuildings };
        const expected = render(scene, camera, {});
        assert.match(expected, /data-pick="building:0"/);
        assert.equal(render(scene, { ...camera, retainGeometry: true }, {}), expected);
      }
    }
  }
});

test("only changed compass targets request another frame and duplicate readings preserve the turn", () => {
  const motion = walk.create();
  assert.equal(motion.heading(0, 0, true), true);
  assert.equal(motion.heading(360, 10), false);
  assert.equal(motion.heading(90, 100), true);
  assert.equal(motion.heading(90, 260), false);
  assert.equal(motion.sample(260).yaw, 45);
  assert.equal(motion.sample(420).yaw, 90);
  assert.equal(motion.sample(420).active, false);
  assert.equal(motion.heading(null, 430), true);
  assert.equal(motion.heading(null, 440), false);
});

test("a resting camera ignores alternating GPS drift across cells without starting a stride", () => {
  const motion = walk.create({ steady: true });
  const origin = point(0, 0);
  motion.fix(origin, 6, 5, 0);
  motion.look(90);
  motion.release(0);
  for (let i = 1; i <= 12; i++) {
    assert.equal(motion.fix(point(0, i % 2 ? 0.4 : -0.4), 6, 5, i * 1000), false);
  }
  motion.heading(30, 12500);
  const pose = motion.sample(13000);
  assert.deepEqual(pose.point, origin);
  assert.equal(pose.travelM, 0);
  assert.equal(pose.heading, 30);
  assert.equal(pose.yaw, 90);
  assert.equal(pose.active, false);
});

test("consistent slow steps start the camera, which follows turns and settles again", () => {
  const motion = walk.create({ steady: true });
  const update = (x, y, ms) => motion.fix(point(x, y), 6, 5, ms);
  update(0, 0, 0);
  assert.equal(update(0, 0.12, 500), false);
  assert.equal(update(0, 0.24, 1000), false);
  assert.equal(update(0, 0.36, 1500), true);
  assert.equal(motion.sample(1800).moving, true);
  assert.equal(update(0.3, 0.36, 2500), true);
  assert.deepEqual(motion.sample(3800).point, point(0.3, 0.36));
  assert.equal(update(0, 0.36, 5000), false);
  assert.equal(update(0.6, 0.36, 6000), false);
  assert.equal(update(0.6, 0.36, 10000), false); // expired candidate
  assert.equal(update(0.6, 0.36, 11000), true);
  assert.deepEqual(motion.sample(11000).point, point(0.6, 0.36));
});

test("steady GPS keeps immediate relocation and rejects unreliable fixes", () => {
  const motion = walk.create({ steady: true });
  motion.fix(point(0, 0), 5, 5, 0);
  assert.equal(motion.fix(point(0, 8), 50, 5, 1000), false);
  assert.equal(motion.fix(point(0, 8), 6, 5, 2000), true);
  assert.deepEqual(motion.sample(2000).point, point(0, 8));
  assert.equal(motion.fix(point(0, 8.6), 12, 5, 3000), false);
  assert.equal(motion.fix(point(0, 9), 12, 5, 4000, true), true);
  assert.deepEqual(motion.sample(4000).point, point(0, 9));
});

test("walking smooths fractional grid movement, filters drift and snaps after sleep or relocation", () => {
  const motion = walk.create();
  motion.fix(point(0, 0), 5, 5, 0);
  assert.equal(motion.sample(0).heading, null);
  assert.equal(motion.fix(point(0.1, 0), 5, 5, 100), false);
  assert.equal(motion.fix(point(4, 0), 100, 5, 250), false);
  assert.deepEqual(motion.sample(300).point, point(0, 0));
  motion.fix(point(0.5, 0), 5, 5, 500);
  const halfway = motion.sample(775);
  assert.equal(halfway.point.ix, 0.25);
  assert.equal(halfway.moving, true);
  assert.equal(motion.sample(1100).yaw, 90);
  assert.equal(motion.sample(1100).active, false);
  motion.fix(point(50, 50), 5, 5, 1200);
  assert.deepEqual(motion.sample(1200).point, point(50, 50));
  assert.equal(motion.sample(1200).active, false);
  motion.fix(point(52, 50), 5, 5, 11000);
  assert.equal(motion.sample(11000).active, false);
  motion.fix(point(53, 50), 5, 5, 12000, true);
  assert.equal(motion.sample(12000, true).point.ix, 53);
  assert.equal(motion.sample(12000, true).step, 0);
});

test("north crossing takes the short path and orbit returns only after walking", () => {
  const motion = walk.create();
  motion.heading(355, 0, true);
  motion.heading(5, 0);
  assert.equal(motion.sample(80).yaw, 0);
  motion.heading(0, 200, true);
  motion.fix(point(0, 0), 5, 5, 200);
  motion.look(90);
  motion.release(300);
  assert.equal(motion.sample(6000).yaw, 90);
  motion.fix(point(0.2, 0), 5, 5, 6000);
  motion.fix(point(0.4, 0), 5, 5, 7000);
  assert.equal(motion.sample(7400).yaw, 90);
  motion.fix(point(0.6, 0), 5, 5, 8000);
  assert.equal(motion.sample(8425).yaw, 45);
  assert.equal(motion.sample(9000).yaw, 0);
  motion.look(225);
  motion.recenter();
  assert.equal(motion.sample(10500).yaw, 0);
});

test("two-finger gestures distinguish zoom from camera-relative exploration", () => {
  assert.equal(walk.gesture(2, 1, 3), null);
  assert.equal(walk.gesture(4, 0, -35), "zoom");
  assert.equal(walk.gesture(25, 0, 1), "pan");
  const view = { headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  const west = walk.pan(view, 6, 50, 0, 390);
  assert.ok(west.ix < 0 && west.iy === 0);
  const north = walk.pan({ ...view, headingDeg: 90 }, 6, 50, 0, 390);
  assert.ok(Math.abs(north.ix) < 1e-8 && north.iy > 0);
});

test("walking moves both cameras together without changing gameplay cells or rebuilding geometry", () => {
  const world = build(fixture());
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  const initial = geometry(world).data;
  const layer = {};
  const focus = point(0.25, 0.75);
  view.walk = { focus, point: focus, heading: 0, following: true, step: 1 };
  const left = render(world, view, layer);
  assert.equal(layer.camera.offsetX, -0.25);
  assert.equal(layer.camera.offsetY, -0.75);
  assert.match(left, /data-step="1"/);
  view.walk.step = -1;
  assert.notEqual(render(world, view, layer).replace('data-step="-1"', 'data-step="1"'), left);
  assert.deepEqual(world.player.cell, point(0, 0));
  assert.deepEqual(geometry(world).data, initial);
});

test("3D paint traces all crossed cells, including negative indices and exact corners", () => {
  function stroke(a, b) {
    const result = [];
    trace(point(...a), point(...b), (x, y) => result.push([x, y]));
    return result;
  }
  assert.deepEqual(stroke([0, 0], [0, 0]), [[0, 0]]);
  assert.deepEqual(stroke([-1.5, 0.5], [1.5, 3.5]), [[-2, 0], [-1, 1], [0, 2], [1, 3]]);
  assert.deepEqual(stroke([0.5, 2.5], [0.5, -0.5]), [[0, 2], [0, 1], [0, 0], [0, -1]]);
  const expected = [[-1, 0], [0, 0], [1, 0], [1, 1], [2, 1]];
  assert.deepEqual(stroke([-0.5, 0.1], [2.5, 1.6]), expected);
  assert.deepEqual(stroke([2.5, 1.6], [-0.5, 0.1]), expected.reverse());
});

test("a wide camera keeps the WebGL center, taps and sideways two-finger pans aligned", () => {
  const world = build(fixture());
  const focus = point(0.35, 0.45);
  const view = { w: 688, h: 260, headingDeg: 35, pitchDeg: 48, zoom: 1, fovDeg: 114,
    targetRatio: 0.59, walk: { focus } };
  const camera = projection(world, view);
  const layer = {};
  render(world, view, layer);
  assert.equal(layer.camera.focal, camera.focal);
  assert.equal(layer.camera.targetScreenY, view.h * view.targetRatio);
  const delta = walk.pan(view, camera.cameraDepth, 70, 0, view.w);
  const p = camera.project(focus.ix + delta.ix, focus.iy + delta.iy, 0);
  assert.ok(Math.abs(p.x - (view.w / 2 - 70)) < 1e-6);
  assert.ok(Math.abs(p.y - camera.targetScreenY) < 1e-6);
  const tapped = groundAt({ ...world, cells: [point(-5, -5), point(5, 5)] }, camera.project, p);
  assert.ok(Math.hypot(tapped.ix - focus.ix - delta.ix, tapped.iy - focus.iy - delta.iy) < 1e-6);
});

test("3D taps recover the original location with yaw, zoom, fractional walking and slopes", () => {
  const world = build(fixture());
  world.cells = [point(-5, -5), point(5, 5)];
  world.elevation.zAt = (x, y) => x * 0.06 - y * 0.08;
  for (const [headingDeg, pitchDeg, zoom] of [
    [0, 48, 1],
    [0, 73, 0.32],
    [280, 24, 0.55],
    [129, 73, 2.5]
  ]) {
    const view = {
      w: 260,
      h: 560,
      headingDeg,
      pitchDeg,
      zoom,
      fovDeg: 52,
      walk: { focus: point(-0.2, 0.19) }
    };
    const { project } = projection(world, view);
    const frozen = groundGrid(world, project);
    for (const [x, y] of [
      [-0.2, 0.19],
      [-1.86, 1.5],
      [0.1, -0.8],
      [2.65, 1.74]
    ]) {
      const hit = groundAt(world, project, project(x, y, world.elevation.zAt(x, y)));
      assert.deepEqual(groundAt(world, project, project(x, y, world.elevation.zAt(x, y)), frozen), hit);
      assert.ok(Math.abs(hit.ix - x) < 1e-7 && Math.abs(hit.iy - y) < 1e-7);
      assert.ok(Math.abs(hit.z - world.elevation.zAt(x,y)) < 1e-7);
    }
    assert.equal(groundAt(world, project, { x: 130, y: -10000 }), null);
    assert.equal(groundAt(world, project, { x: 130, y: -10000 }, frozen), null);
  }
});

test("road widths scale with ground units and stay bounded at duplicate points and reversals", () => {
  function width(cls, highway, latitude = 0) {
    const frame = roads.prepare(6, latitude)(p => ({ x: p.ix * 100, y: p.iy * 100 }), "", 1);
    const a = point(0, 0), b = point(3, 0);
    frame.add({ cls, sourceFeature: { tags: { highway } } }, "",
      [{ a, b: a }, { a, b }, { a: b, b: a }], "M0 0L300 0", 0, false);
    const svg = frame.render();
    assert.doesNotMatch(svg, /NaN|Infinity/);
    return Number(svg.match(/data-surface="\w+" d="M0.0 ([\d.]+)/)[1]);
  }
  assert.ok(width("major") > width("street"));
  assert.ok(width("street") > width("service"));
  assert.ok(width("service") > width("trail", "footway"));
  assert.ok(Math.abs(width("street", "residential", 60) - 2 * width("street")) < 0.2);
});

test("3D centerlines stop at shared junctions, keeping bends, bridges and duplicate roads intact", () => {
  const project = p => ({x: p.ix * 10, y: p.iy * 10});
  const a = point(-6,0), b = point(0,0), c = point(6,0);
  function draw(branch, extra = {}) {
    const frame = roads.prepare(5)(project, "", 1);
    const near = point(-0.5,0);
    frame.add({cls:"major"}, "", [{a,b:near},{a:near,b},{a:b,b:c}], "", 0);
    frame.add({cls:"street",...extra}, "", branch, "", 0);
    const svg = frame.render();
    assert.equal(frame.render(), svg);
    return svg.match(/data-road-mark="" d="([^"]+)"/)[1];
  }
  const branch = [{a:b,b:point(0,4)}];
  assert.equal(draw(branch), "M-60.0 0.0L-15.0 0.0M15.0 0.0L60.0 0.0");
  const whole = "M-60.0 0.0L-5.0 0.0L0.0 0.0L60.0 0.0";
  assert.equal(draw(branch, {isBridge:true}), whole);
  assert.equal(draw(branch, {sourceFeature:{tags:{layer:1}}}), whole);
  assert.equal(draw([{a:b,b:a}]), whole);
  assert.equal(draw([{a:point(0,-3),b:point(0,4)}]), whole);
});

test("3D strips join sloping bends, preserve gaps and draw only mapped crossings over asphalt", () => {
  const frame = roads.prepare(5)(p => ({x:p.ix*10, y:p.iy*10+p.ix}), "", 1);
  const a = point(0,0), b = point(4,0);
  const parts = [{a,b},{a:b,b:point(4,4)},{a:point(8,8),b:point(9,9)}];
  frame.add({cls:"street"}, "", parts, "", 0);
  for (const tags of [{highway:"sidewalk"}, {highway:"crossing"}, {highway:"footway",footway:"crossing"}])
    frame.add({cls:"trail",sourceFeature:{tags}}, "", [{a,b}], "", 0);
  const svg = frame.render();
  const d = svg.match(/data-surface="pavement" d="([^"]+)"/)[1];
  assert.equal(d.match(/M/g).length, 2);
  assert.equal(d.match(/C/g).length, 4);
  assert.match(d, /L33.6 9.8/);
  assert.equal(svg.match(/data-surface="crossing"/g).length, 2);
  assert.ok(svg.indexOf('data-surface="walkway"') < svg.indexOf('data-surface="pavement"'));
  assert.ok(svg.indexOf('data-surface="pavement"') < svg.indexOf('data-surface="crossing"'));
  assert.doesNotMatch(svg, /NaN|Infinity|stroke-dasharray/);
});

test("visibility keeps crossing roads, compound curbs and highlights when a side street leaves the view", () => {
  const make = roads.prepare(6);
  const crossing = { cls: "street" }, side = { cls: "street" };
  const left = [{a:point(-8,0), b:point(-6,1)}];
  const through = [{a:point(-9,1), b:point(9,1)}];
  const zAt = () => 0;
  function draw(pan, clip, highlight = false) {
    const project = (x,y) => ({x:x * 10 + pan, y:y * 10});
    const frame = make(p => project(p.ix,p.iy), "", 1, false, null, { project, zAt, bounds, clip });
    frame.add(crossing, ' data-pick="road:0"', through, "M0 1", 0.08);
    frame.add(side, ' data-pick="road:1"', left, "M0 1", 0.08, highlight);
    return frame.render();
  }
  const clip = p => p.x < -8 ? 1 : p.x > 48 ? 2 : 0;
  const previous = draw(0, null);
  const clipped = draw(0, clip);
  assert.match(clipped, /data-pick="road:0"/);
  assert.doesNotMatch(clipped, /data-pick="road:1"/);
  assert.equal(clipped.split('data-layer="osm-street"')[0], previous.split('data-layer="osm-street"')[0]);
  assert.equal(draw(0, clip, true), draw(0, null, true));
  assert.equal(draw(80, clip), draw(80, null));
});

test("retained streets reuse samples, discard old terrain and match the original surface on every turn", () => {
  const input = fixture();
  let samples = 0;
  input.terrain = terrain;
  input.largeFrame = true;
  input.gridSizeM = 6;
  input.elevation = { zAt(x,y) { samples++; return 2 * Math.cos(x) + Math.sin(y); },
    hasElevation: true, ridgeBands: [] };
  input.features.roads.push(
    { tags: { highway: "primary" }, points: [point(-8,0), point(8,0)] },
    { tags: { highway: "service" }, points: [point(0,0), point(0,3), point(-1,4)] },
    { tags: { highway: "secondary", tunnel: "yes" }, points: [point(0,-4), point(0,5)] });
  input.features.trails = [
    { tags: { highway: "crossing" }, points: [point(-2,-2), point(-2,1)] },
    { tags: { highway: "path" }, points: [point(0,2), point(1,3), point(2,2)] }];
  const world = build(input);
  world.roadSurfaces = roads.prepare(input.gridSizeM, 39);
  const view = { w: 260, h: 560, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52, interactive: {} };
  function check(scene, camera) {
    samples = 0;
    const original = render(scene, camera, {});
    const baseline = samples;
    const cached = { ...camera, retainGeometry: true };
    assert.equal(render(scene, cached, {}), original);
    samples = 0;
    assert.equal(render(scene, cached, {}), original);
    assert.ok(samples < baseline, "stable road geometry should skip terrain reads");
    return original;
  }
  const first = check(world, view);
  assert.match(first, /data-surface="crossing"/);
  for (const headingDeg of [70, 195, 330, 0]) {
    for (const zoom of [0.45, 1, 2]) check(world, { ...view, zoom, headingDeg });
  }
  const flat = { ...world, elevation: { ...world.elevation, zAt() { samples++; return 0; } } };
  assert.notEqual(check(flat, view), first);
  const narrow = { ...world, featureRenderBounds: { ...bounds, maxIx: 0 } };
  assert.notEqual(check(narrow, view), first);
  assert.equal(check(world, view), first);
});

test("3D street intersections share a curb pass, with paths, bridges and tunnels in order", () => {
  const input = fixture();
  input.gridSizeM = 6;
  const line = (highway, y, extra) => ({
    tags: { highway, ...extra }, points: [point(-3, y), point(3, y)]
  });
  input.features.roads = [
    line("primary", 0),
    { tags: { highway: "residential" }, points: [point(0, -4), point(0, 3)] },
    line("service", -1, { bridge: "yes" }), line("secondary", 1, { tunnel: "yes" })
  ];
  input.features.trails = [line("footway", 2), line("path", -2)];
  const world = build(input);
  const view = { w: 260, h: 560, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52, interactive: {} };
  const original = render(world, view);
  world.roadSurfaces = roads.prepare(input.gridSizeM, 39);
  for (const layer of [null, {}]) {
    const svg = render(world, view, layer);
    const order = ['data-pick="road:3"', 'data-surface="walkway"', 'data-surface="trail"',
      'data-pick="road:0"', 'data-pick="road:1"', 'data-pick="road:2"'].map(s => svg.indexOf(s));
    assert.ok(order[0] > 0 && order.every((v,i) => !i || v > order[i - 1]));
    assert.equal(svg.match(/data-surface="pavement"/g).length, 3);
    assert.ok(svg.indexOf('data-layer="selection-edges"') > order[5]);
    assert.ok(svg.indexOf('data-layer="patch-outline"') > order[5]);
    assert.doesNotMatch(svg.slice(order[3],order[4]), /stroke="#514537"/);
    assert.doesNotMatch(svg, /NaN|Infinity/);
  }
  world.roadSurfaces = null;
  assert.equal(render(world, view), original);
  input.layers.roads = input.layers.trails = false;
  const hidden = build(input);
  hidden.roadSurfaces = roads.prepare(input.gridSizeM, 39);
  assert.doesNotMatch(render(hidden, view), /road-surfaces|data-surface=/);
});

test("3D hit identifiers and inspection markers are opt-in and shared by both renderers", () => {
  const world = build(fixture());
  const view = { w: 220, h: 150, headingDeg: 0, pitchDeg: 48, zoom: 1, fovDeg: 52 };
  assert.doesNotMatch(render(world, view), /data-pick=|inspected-cell/);
  view.interactive = { cell: point(-1, 0) };
  for (const layer of [null, {}]) {
    const svg = render(world, view, layer);
    for (const kind of ["building", "road", "patch"])
      assert.ok(svg.includes('data-pick="' + kind + ':0"'));
    assert.match(svg, /data-layer="inspected-cell"/);
  }
});
