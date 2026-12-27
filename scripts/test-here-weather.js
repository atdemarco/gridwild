const test = require("node:test");
const assert = require("node:assert/strict");
const { create, region, openMeteo } = require("../js/gw-here-weather");
const art = require("../js/gw-here-weather-art");

const dc = { lat: 38.89127, lng: -77.03428 };
const ny = { lat: 40.77, lng: -73.98 };
const data = { code: 63, cloud: 96, tempC: 13, precipMm: 1, snowCm: 0,
  windKmh: 14, windDeg: 70, visibilityM: 3500 };

test("weather art respects time of day, distinguishes fog, and never infers snow from cold", () => {
  const clear = { ...data, code: 0, tempC: -4, cloud: 0, precipMm: 0, visibilityM: 20000 };
  const blue = art.plan(clear,0);
  assert.equal(art.plan(null,0),null);
  assert.equal(blue.direct,1);
  assert.equal(blue.snow,false);
  assert.equal(blue.shelter,false);
  const colors = Array(6).fill([90,150,180]);
  assert.equal(art.palette(blue,colors,0),colors);
  const fog = art.plan({...clear, code: 45, cloud: 100, visibilityM: 200},0);
  assert.equal(fog.direct,0);
  assert.equal(fog.intensity,0);
  assert.ok(fog.fog > art.plan(data,0).fog);
  assert.ok(art.palette(fog,colors,0)[0][0] > art.palette(fog,colors,1)[0][0]);
  const view = {weather:fog, w:390, h:844};
  assert.match(art.air(view,240,550,"#ddd",0),/gwWeatherBank/);
  assert.doesNotMatch(art.air({...view,weather:blue},240,550,"#ddd",0),/gwWeatherBank/);
});

test("wind moves downwind relative to heading and rain or snow uses two finite paths", () => {
  const east = {...data, windDeg:90};
  const north = art.plan(east,0), south = art.plan(east,180);
  assert.ok(north.drift < 0 && south.drift > 0);
  assert.ok(north.lean*south.lean < 0);
  assert.equal(north.shelter,true);
  for (const code of [51,63,73,85,95]) {
    const view = { w:390,h:844,weather:art.plan({...data,code},0), breezeMs:1560 };
    const markup = art.precipitation(view);
    assert.match(markup,code===73 || code===85 ? /data-weather="snow"/ : /data-weather="rain"/);
    assert.equal(markup.match(/<path /g).length,2);
    assert.match(markup,/animation-delay:-1560ms/);
    assert.match(markup,/pointer-events="none"/);
    assert.doesNotMatch(markup,/NaN|Infinity|indefinite/);
    for (const changes of [{breezeMs:null},{breezeMs:8000},{reduceDecoration:true},{walk:{active:true}}])
      assert.equal(art.precipitation({...view,...changes}),"");
  }
});

function fixture(provider, storage, clock = 1800000000000) {
  const jobs = new Set(), calls = [];
  const now = () => clock;
  const w = create({ now, storage,
    schedule(fn, ms) {
      const job = { fn, at: clock + ms };
      jobs.add(job);
      return job;
    },
    cancel: job => jobs.delete(job),
    provider(cell, signal) {
      calls.push({ cell, signal });
      return provider ? provider(cell, signal) : { ...data, time: clock };
    }
  });
  function advance(ms) {
    clock += ms;
    for (const job of jobs) {
      if (job.at > clock) continue;
      jobs.delete(job);
      return job.fn();
    }
  }
  return { ...w, advance, calls, now, jobs };
}

test("coarse sampling covers high latitudes, the date line and nearby movement", () => {
  assert.deepEqual(region(dc), region({ lat: dc.lat + .0001, lng: dc.lng + .0001 }));
  assert.deepEqual(region({ lat: 62, lng: 180 }), region({ lat: 62, lng: -180 }));
  assert.equal(region({ lat: 90, lng: 70 }).lng, 0);
  assert.equal(region({ lat: 101, lng: 0 }), null);
  assert.equal(region(null), null);
});

test("only coarse coordinates go directly to Open-Meteo, with no referrer or credentials", async t => {
  const cell = region(dc);
  t.mock.method(global, "fetch", async (url, options) => {
    const { origin, searchParams } = new URL(url);
    assert.equal(origin, "https://api.open-meteo.com");
    assert.equal(+searchParams.get("latitude"), cell.lat);
    assert.equal(+searchParams.get("longitude"), cell.lng);
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(searchParams.get("timeformat"), "unixtime");
    return { ok: true, json: async () => ({ current: { time: 1800000000, weather_code: 63,
      temperature_2m: 13, cloud_cover: 96, precipitation: 1, snowfall: 0, wind_speed_10m: 14,
      wind_direction_10m: 70, visibility: 3500 } }) };
  });
  const f = fixture(openMeteo);
  f.update(dc);
  await f.advance(1000);
  assert.deepEqual(f.calls[0].cell, cell);
  assert.notEqual(cell.lat, dc.lat);
  assert.notEqual(cell.lng, dc.lng);
  assert.deepEqual(f.status().data, { ...data, time: 1800000000000 });
});

test("rapid pans debounce, a late response cannot replace a newer area, stop cancels", async () => {
  let finish;
  const f = fixture(cell => cell.key === region(ny).key ? new Promise(r => { finish = r; }) :
    { ...data, time: f.now() });
  f.update(dc);
  f.advance(600);
  f.update(ny);
  f.advance(500);
  f.update(ny);
  assert.equal(f.calls.length, 0);
  const late = f.advance(500);
  f.update(dc);
  assert.equal(f.calls[0].signal.aborted, true);
  f.advance(9000);
  assert.equal(f.calls.length, 1);
  await f.advance(1000);
  finish({ ...data, code: 0, time: f.now() });
  await late;
  assert.match(f.summary(), /Rain/);
  assert.equal(f.status().key, region(dc).key);
  f.update(ny);
  assert.equal(f.status().data, undefined);
  f.stop();
  assert.equal(f.jobs.size, 0);
  assert.equal(f.status().state, "idle");
});

test("offline tab reuses matching fresh values, refreshes expired values after reconnect", async () => {
  let saved;
  const storage = { getItem: () => saved, setItem: (_, value) => { saved = value; } };
  const f = fixture(null, storage);
  f.update(dc);
  await f.advance(1000);
  assert(!saved.includes(String(dc.lng)));
  const other = fixture(null, storage, f.now());
  other.advance(2000);
  other.update(dc, false);
  assert.match(other.summary(), /Offline.*Rain/);
  other.update(ny, false);
  assert.equal(other.status().state, "offline");
  other.advance(1200000);
  other.update(dc, false);
  assert.equal(other.status().state, "offline");
  assert.equal(other.calls.length, 0);
  other.update(dc);
  await other.advance(1000);
  assert.equal(other.status().state, "ready");
  assert.equal(other.calls.length, 1);
});

test("simulator bypasses real cache, storage and requests, even during a download", async () => {
  let finish;
  const f = fixture(() => new Promise(r => { finish = r; }));
  f.update(dc);
  const request = f.advance(1000);
  f.update(dc, true, { data });
  finish(null);
  await request;
  assert.match(f.summary(), /Simulated.*Rain/);
  f.update(dc, true, { data: null });
  assert.equal(f.status().state, "offline");
  f.update(dc, false);
  assert.equal(f.status().state, "offline");
  assert.equal(f.calls.length, 1);
});

test("missing, stale or failed readings back off and recover with storage blocked", async () => {
  const blocked = () => { throw new Error("denied"); };
  const f = fixture(() => {
    const time = f.now();
    if (f.calls.length === 1) return { ...data, time, cloud: null };
    if (f.calls.length === 2) return { ...data, time: time - 7200000 };
    if (f.calls.length === 3) throw new Error("unavailable");
    return { ...data, time };
  }, { getItem: blocked, setItem: blocked });
  for (let i = 1; i <= 3; i++) {
    f.update(dc);
    await f.advance(1000);
    assert.equal(f.status().state, "unavailable");
    f.update(dc);
    assert.equal(f.jobs.size, 0);
    f.advance(120000);
  }
  f.update(dc);
  await f.advance(1000);
  f.update(dc);
  assert.equal(f.jobs.size, 0);
  assert.equal(f.status().state, "ready");
});
