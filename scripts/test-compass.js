/* global EventTarget, CustomEvent */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

function fixture(userAgent = "Android Chrome/140", search = "") {
  let now = Date.UTC(2026, 11, 21);
  class Clock extends Date {
    static now() {
      return now;
    }
  }
  const win = Object.assign(new EventTarget(), {
    location: { search },
    __gwState: { lockToLocation: true },
    DeviceOrientationEvent: class {}
  });
  const timers = new Map();
  const c = vm.createContext({
    window: win,
    Date: Clock,
    URLSearchParams,
    CustomEvent,
    navigator: { userAgent },
    requestAnimationFrame: () => 1,
    setTimeout: (fn, ms) => {
      timers.set(fn, ms);
      return fn;
    },
    clearTimeout: (id) => timers.delete(id),
    document: { getElementById: () => null },
    userMarker: { getElement: () => null, setLatLng() {} },
    hud: {},
    accuracyCircle: null,
    updateGpsHealthBadge() {},
    map: {
      getPane: () => null,
      getContainer: () => new EventTarget(),
      on() {},
      getZoom: () => 18,
      getCenter: () => ({ lat: 39 })
    }
  });
  for (const file of ["vendor/wmm2025.js", "js/gw-compass.js", "js/location.js"])
    vm.runInContext(fs.readFileSync(file, "utf8"), c, { filename: file });
  return {
    win,
    c,
    state: win.GridWildCompass.getState,
    dc: () => c.setUserLocation(38.91, -77.07, 5),
    absolute: (value) =>
      c.handleDeviceOrientation({
        type: "deviceorientationabsolute",
        absolute: true,
        alpha: 360 - value
      }),
    advance: (ms) => {
      now += ms;
    },
    settle: () => {
      now += 300;
      for (const [fn, delay] of [...timers])
        if (delay === 300) {
          timers.delete(fn);
          fn();
        }
    }
  };
}

test("offline WMM agrees with NOAA sea-level WMM2025 test values and expires safely", () => {
  const model = fixture().win.GridWildMagneticModel;
  for (const [lat, lng, d] of [
    [80, 0, 1.28],
    [0, 120, -0.16],
    [-80, -120, 68.78]
  ])
    assert.ok(Math.abs(model(lat, lng, new Date("2025-01-01")) - d) < 0.01);
  assert.ok(Math.abs(model(80, 0, new Date("2027-07-02T12:00Z")) - 2.59) < 0.01);
  assert.equal(model(39, -77, new Date("2030-01-01")), null);
});

test("compass before first fix, wrap through north and travel to an easterly declination", () => {
  const f = fixture();
  f.absolute(5);
  assert.equal(f.state().heading, 5);
  f.dc();
  assert.ok(Math.abs(f.state().heading - 354.3) < 0.1);
  f.dc();
  assert.ok(Math.abs(f.state().heading - 354.3) < 0.1);
  f.c.setUserLocation(47.61, -122.33, 5);
  assert.ok(Math.abs(f.state().heading - 20) < 0.5);
});

test("relative alpha and null sensors never become north, GPS is a fallback even with listeners", async () => {
  const f = fixture();
  await f.win.GridWildCompass.start();
  f.dc();
  f.c.handleDeviceOrientation({ type: "deviceorientation", absolute: false, alpha: 123 });
  f.c.handleDeviceOrientation({ type: "deviceorientationabsolute", absolute: true, alpha: null });
  assert.equal(f.state().heading, null);
  f.c.updateHeadingFromGps(40, 0);
  assert.equal(f.state().heading, null);
  f.c.updateHeadingFromGps(270, 1);
  assert.equal(f.state().heading, 270);
  f.absolute(280.7);
  f.c.updateHeadingFromGps(200, 1);
  assert.equal(f.state().source, "deviceorientationabsolute");
  assert.ok(Math.abs(f.state().heading - 270) < 0.1);
  assert.equal(f.state().gpsCourse, 200);
  f.advance(5000);
  f.c.updateHeadingFromGps(0, 1);
  assert.equal(f.state().heading, 0);
  assert.equal(f.state().reading.offset, null);
});

test("honor WebKit magnetic heading, avoid guessing for unknown devices, allow raw comparison", () => {
  const f = fixture("Safari");
  f.dc();
  f.c.handleDeviceOrientation({ webkitCompassHeading: -1 });
  assert.equal(f.state().heading, null);
  f.absolute(90);
  assert.equal(f.state().heading, 90);
  f.c.handleDeviceOrientation({ webkitCompassHeading: 0, webkitCompassAccuracy: 3 });
  assert.ok(Math.abs(f.state().heading - 349.3) < 0.1);
  const raw = fixture("Android Chrome/140", "?declination=off");
  raw.dc();
  raw.absolute(0);
  assert.equal(raw.state().heading, 0);
});

test("a final sensor reading settles after a turn and cannot leak across sleep", () => {
  const f = fixture();
  f.absolute(350);
  f.advance(150);
  f.absolute(15);
  assert.ok(f.state().heading > 350);
  f.settle();
  assert.equal(f.state().heading, 15);
  f.advance(35);
  f.absolute(27);
  assert.equal(f.state().heading, 15);
  f.settle();
  assert.equal(f.state().heading, 27);
  f.absolute(90);
  f.win.GridWildCompass.stop();
  f.settle();
  assert.equal(f.state().heading, null);
});
