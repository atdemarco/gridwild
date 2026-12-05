const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const style = { fill: "rgba(92,82,68,.56)", stroke: "rgba(40,40,40,.20)", lineWidth: 1.6 };

function renderer() {
  const window = {};
  const L = {
    point: (x, y) => ({ x, y }),
    latLng: (lat, lng) => ({ lat, lng }),
    latLngBounds: (southwest, northeast) => ({
      getNorthWest: () => ({ lat: northeast.lat, lng: southwest.lng }),
      getSouthEast: () => ({ lat: southwest.lat, lng: northeast.lng })
    })
  };
  const source = fs
    .readFileSync(path.join(__dirname, "../js/gw-osm-features-layer.js"), "utf8")
    .replace(
      "  window.GridWildOsmFeaturesLayer = {",
      `  window.testBuildings = {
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
    L,
    document: { addEventListener() {} },
    map: {
      latLngToLayerPoint: (point) => ({
        subtract: (origin) => ({
          x: (point.lng + 40) / 5 - origin.x,
          y: (80 - point.lat) / 5 - origin.y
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
