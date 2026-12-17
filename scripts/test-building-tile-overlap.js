const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const style = { fill: "rgba(92,82,68,.56)", stroke: "rgba(40,40,40,.20)", lineWidth: 1.6 };

function renderer() {
  const view = { x: 0, y: 0, zoom: 16, dpr: 1, width: 16 };
  const window = {
    GridWildCanvasPerf: {
      getDpr: () => view.dpr,
      layoutPaddedCanvas: () => ({ width: view.width, height: 32, topLeft: { x: 0, y: 0 } })
    },
    Path2D: class {
      moveTo() {}
      lineTo() {}
      closePath() {}
    }
  };
  const L = {
    point: (x, y) => ({ x, y }),
    latLng: (lat, lng) => ({ lat, lng }),
    latLngBounds: (a, b) => {
      const points = b ? [a, b] : a;
      const west = Math.min(...points.map((p) => p.lng));
      const east = Math.max(...points.map((p) => p.lng));
      const south = Math.min(...points.map((p) => p.lat));
      const north = Math.max(...points.map((p) => p.lat));
      return {
        west,
        east,
        north,
        south,
        getNorthWest: () => ({ lat: north, lng: west }),
        getSouthEast: () => ({ lat: south, lng: east }),
        intersects: (box) =>
          box.west <= east && box.east >= west && box.south <= north && box.north >= south
      };
    }
  };
  const source = fs
    .readFileSync(path.join(__dirname, "../js/gw-osm-features-layer.js"), "utf8")
    .replace(
      "  window.GridWildOsmFeaturesLayer = {",
      `  window.testBuildings = {
        view,
        all: () => window.GridWildOsmFeaturesLayer.getFeatures(),
        dataChanged: () => featuresVersion++,
        renderHud(state, data, below, above) {
          window.__gwState = state;
          features = data;
          listenersBound = true;
          contextCanvas = {};
          buildingCanvas = {};
          contextCtx = below;
          buildingCtx = above;
          render();
        },
        feature(tile, points) {
          const out = emptyFeatures();
          addBasemapFeature(out, "buildings", tile, "buildings", 0, 0, {}, points, true);
          return out.buildings[0];
        },
        draw(context, feature, style) {
          buildingCtx = context;
          drawPolygon(context, feature, style);
        }
      };
      window.GridWildOsmFeaturesLayer = {`
    );
  vm.runInNewContext(source, {
    window,
    view,
    L,
    document: { addEventListener() {} },
    map: {
      getZoom: () => view.zoom,
      getBounds: () => ({ pad: () => null }),
      getPixelOrigin: () => view,
      layerPointToLatLng: (p) => ({ lat: 80 - (p.y + view.y) * 5, lng: (p.x + view.x) * 5 - 40 }),
      latLngToLayerPoint: (point) => ({
        subtract: (origin) => ({
          x: (point.lng + 40) / 5 - origin.x - view.x,
          y: (80 - point.lat) / 5 - origin.y - view.y
        })
      })
    }
  });
  return window.testBuildings;
}

// A small canvas model measures source-over opacity with real path/clip calls.
function canvas() {
  const width = 16;
  const height = 32;
  const alpha = new Uint8Array(width * height);
  const stack = [];
  const strokes = [];
  let polygon = [];
  let clip = { left: 0, top: 0, right: width, bottom: height };
  const inside = (x, y) => {
    let result = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i];
      const b = polygon[j];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
        result = !result;
      }
    }
    return result;
  };
  return {
    alpha,
    strokes,
    save() {
      stack.push(clip);
    },
    restore() {
      clip = stack.pop();
    },
    beginPath() {
      polygon = [];
    },
    moveTo(x, y) {
      polygon.push({ x, y });
    },
    lineTo(x, y) {
      polygon.push({ x, y });
    },
    closePath() {},
    rect(x, y, w, h) {
      polygon = [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h }
      ];
    },
    clip() {
      clip = {
        left: Math.max(clip.left, polygon[0].x),
        top: Math.max(clip.top, polygon[0].y),
        right: Math.min(clip.right, polygon[2].x),
        bottom: Math.min(clip.bottom, polygon[2].y)
      };
    },
    fill() {
      const opacity = Number(this.fillStyle.match(/,([.\d]+)\)$/)[1]);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const px = x + 0.5;
          const py = y + 0.5;
          if (
            px >= clip.left &&
            px < clip.right &&
            py >= clip.top &&
            py < clip.bottom &&
            inside(px, py)
          ) {
            const index = y * width + x;
            alpha[index] = Math.round(255 * opacity + alpha[index] * (1 - opacity));
          }
        }
      }
    },
    stroke() {
      strokes.push({ color: this.strokeStyle, width: this.lineWidth });
    }
  };
}

const rectangle = (south, west, north, east) => [
  { lat: south, lng: west },
  { lat: south, lng: east },
  { lat: north, lng: east },
  { lat: north, lng: west }
];

function hudCanvas() {
  return {
    ...canvas(),
    fills: [],
    clears: 0,
    fill() {
      this.fills.push(this.fillStyle);
    },
    clearRect() {
      this.clears++;
      this.fills.length = 0;
      this.strokes.length = 0;
    }
  };
}

test("HUD skips distant geometry but keeps crossings, edge strokes and loaded features", () => {
  const r = renderer();
  r.view.zoom = 17;
  const below = hudCanvas();
  const above = hudCanvas();
  const far = { id: "far", points: rectangle(10, 150, 20, 160), closed: true };
  const data = {
    trails: [
      far,
      {
        id: "across",
        points: [
          { lat: 0, lng: -180 },
          { lat: 0, lng: 180 }
        ]
      }
    ],
    roads: [
      far,
      {
        id: "edge",
        points: [
          { lat: 0, lng: 41 },
          { lat: 5, lng: 41 }
        ]
      }
    ],
    parks: [far, { id: "surround", points: rectangle(-85, -175, 85, 175) }],
    water: [far],
    buildings: [far]
  };
  r.renderHud({}, data, below, above);
  assert.equal(below.fills.length, 1);
  assert.equal(above.fills.length, 0);
  assert.equal(above.strokes.length, 4); // Park outline, edge road and both trail strokes.
  assert.equal(r.all().roads.length, 2);
  assert.equal(r.all().buildings.length, 1);

  r.view.x = 30;
  r.renderHud({}, data, below, above);
  assert.equal(below.fills.length, 3);
  assert.equal(above.fills.length, 1);
});

test("skipping an off-screen stream preserves the joins of the next shoreline", () => {
  const r = renderer();
  const above = hudCanvas();
  const joins = [];
  above.stroke = () => joins.push(above.lineJoin);
  r.renderHud(
    {},
    {
      water: [
        { id: "stream", points: rectangle(10, 150, 20, 160), closed: false },
        { id: "lake", points: rectangle(10, 10, 20, 20), closed: true }
      ]
    },
    hudCanvas(),
    above
  );
  assert.deepEqual(joins, ["round"]);
});

test("duplicate HUD draws leave both canvases intact until the view, options or data change", () => {
  const r = renderer();
  const above = hudCanvas();
  const below = hudCanvas();
  const data = { roads: [{ id: "road", points: rectangle(10, 10, 20, 20) }] };
  const state = {};
  function checkPaint(count) {
    r.renderHud(state, data, below, above);
    r.renderHud(state, data, below, above);
    assert.equal(above.clears, count);
    assert.equal(below.clears, count);
  }
  checkPaint(1);
  assert.equal(above.strokes.length, 1);
  data.roads = [];
  r.dataChanged();
  checkPaint(2);
  assert.equal(above.strokes.length, 0);
  state.showOsmTrails = false;
  checkPaint(3);
  r.view.y++;
  checkPaint(4);
  r.view.zoom = 16.5;
  checkPaint(5);
  r.view.width++;
  checkPaint(6);
  r.view.dpr = 2;
  checkPaint(7);
});

test("Lines on top moves only HUD strokes, once each, while areas stay below heat", () => {
  const r = renderer();
  const points = rectangle(20, -20, 40, -10);
  const features = {
    parks: [{ id: "park", points }],
    water: [
      { id: "pond", points, closed: true },
      { id: "stream", points }
    ],
    roads: [{ id: "road", points }],
    trails: [{ id: "path", points }]
  };
  const below = hudCanvas();
  const above = hudCanvas();
  const paint = (state) => r.renderHud(state, features, below, above);
  paint({ osmLinesOnTop: false });
  const fills = [...below.fills];
  const strokes = [...below.strokes];
  assert.equal(fills.length, 2);
  assert.equal(strokes.length, 6); // Two outlines, a stream, a road, and both trail strokes.
  assert.equal(above.strokes.length, 0);

  paint({}); // No saved preference puts lines above heat.
  assert.deepEqual(below.fills, fills);
  assert.deepEqual(below.strokes, []);
  assert.deepEqual(above.fills, []);
  assert.deepEqual(above.strokes, strokes);

  paint({ osmLinesOnTop: true, showOsmFeatures: false, showOsmBuildings: false });
  assert.deepEqual(below.fills, []);
  assert.deepEqual(above.strokes, strokes);
  paint({ osmLinesOnTop: false });
  assert.deepEqual(below.strokes, strokes);
  assert.deepEqual(above.strokes, []);
});

test("buffered copies from adjacent tiles paint a crossing building once, without a gap", () => {
  const r = renderer();
  const points = rectangle(20, -20, 40, 20);
  const c = canvas();
  for (const x of [0, 1]) r.draw(c, r.feature({ z: 1, x, y: 0 }, points), style);
  const painted = [...c.alpha].filter(Boolean);
  assert.equal(painted.length, 32);
  assert(
    painted.every((alpha) => alpha === 143),
    "Overlaps must keep the original 0.56 opacity"
  );
  assert(c.strokes.every((stroke) => stroke.color === style.stroke && stroke.width === 1.6));
});

test("four buffered copies at a tile corner do not darken the roof", () => {
  const r = renderer();
  const c = canvas();
  const points = rectangle(-20, -20, 20, 20);
  for (const x of [0, 1]) {
    for (const y of [0, 1]) r.draw(c, r.feature({ z: 1, x, y }, points), style);
  }
  const painted = [...c.alpha].filter(Boolean);
  assert.equal(painted.length, 64);
  assert(painted.every((alpha) => alpha === 143));
});

test("a building wholly inside one tile keeps its footprint, opacity, and outline", () => {
  const r = renderer();
  const c = canvas();
  r.draw(c, r.feature({ z: 1, x: 0, y: 0 }, rectangle(20, -20, 40, -10)), style);
  assert.equal([...c.alpha].filter(Boolean).length, 8);
  assert.equal(Math.max(...c.alpha), 143);
  assert.deepEqual(c.strokes, [{ color: style.stroke, width: style.lineWidth }]);
});

test("the tile clip is restored before drawing a non-tiled building", () => {
  const r = renderer();
  const c = canvas();
  r.draw(c, r.feature({ z: 1, x: 0, y: 0 }, rectangle(20, -20, 40, -10)), style);
  r.draw(c, { source: "overpass", points: rectangle(20, 10, 40, 20), closed: true }, style);
  assert.equal([...c.alpha].filter(Boolean).length, 16);
  assert.equal(Math.max(...c.alpha), 143);
});
