// Full-screen weather is optional. Only a coarse cell center reaches the provider.
(function (root) {
  "use strict";
  const TTL = 20 * 60_000;
  const CACHE = "gw_here_weather_v1";
  const fields = ["weather_code", "temperature_2m", "cloud_cover", "precipitation",
    "snowfall", "wind_speed_10m", "wind_direction_10m", "visibility"];

  function region(point) {
    if (!Number.isFinite(point?.lat) || !Number.isFinite(point.lng) || Math.abs(point.lat) > 90) return null;
    // ~5 km latitude bands, with longitude spacing adjusted at the band center.
    const band = Math.round(point.lat / .045);
    const lat = band * .045;
    const slots = Math.max(1, Math.round(8000 * Math.cos(lat * Math.PI / 180)));
    const column = ((Math.round(point.lng * slots / 360) % slots) + slots) % slots;
    const lng = (column > slots / 2 ? column - slots : column) * 360 / slots;
    return { key: band + "/" + column, lat: +lat.toFixed(3), lng: +lng.toFixed(3) };
  }

  function valid(data, now) {
    const within = (x, min, max) => Number.isFinite(x) && x >= min && x <= max;
    return data && within(data.time, now - 3600_000, now + 300_000) &&
      Number.isInteger(data.code) && within(data.code, 0, 99) && within(data.tempC, -100, 70) &&
      within(data.cloud, 0, 100) && within(data.precipMm, 0, 1000) && within(data.snowCm, 0, 1000) &&
      within(data.windKmh, 0, 600) && within(data.windDeg, 0, 360) && within(data.visibilityM, 0, 1000_000);
  }

  async function openMeteo(cell, signal) {
    const params = new URLSearchParams({ latitude: cell.lat, longitude: cell.lng,
      current: fields.join(","), timeformat: "unixtime", wind_speed_unit: "kmh", forecast_days: "1" });
    const res = await fetch("https://api.open-meteo.com/v1/forecast?" + params,
      { signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    if (!res.ok) throw new Error("Weather unavailable");
    const { current: c } = await res.json();
    return { time: c.time * 1000, code: c.weather_code, tempC: c.temperature_2m, cloud: c.cloud_cover,
      precipMm: c.precipitation, snowCm: c.snowfall, windKmh: c.wind_speed_10m,
      windDeg: c.wind_direction_10m, visibilityM: c.visibility };
  }

  function describe({ state, data, simulated, offline }) {
    if (!data) return ({ idle: "Explore in full-screen 3D to check local conditions.",
      loading: "Checking the viewed area…", offline: "Offline · No recent weather for this area.",
      unavailable: "Weather unavailable. GridWild will try again later." })[state];
    const c = data.code;
    const sky = c >= 95 ? "Thunderstorms" : c >= 85 || (c >= 71 && c <= 77) ? "Snow" :
      c >= 61 ? "Rain" : c >= 51 ? "Drizzle" : c >= 45 ? "Fog" :
      ["Clear", "Mainly clear", "Partly cloudy", "Overcast"][c] || "Cloudy";
    const time = new Date(data.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return [simulated ? "Simulated" : (offline ? "Offline · Estimate for " : "Estimate for ") + time,
      sky, Math.round(data.tempC * 1.8 + 32) + "°F", data.cloud + "% cloud cover",
      "Wind " + Math.round(data.windKmh / 1.609344) + " mph"].join(" · ");
  }

  function create({ provider = openMeteo, now = Date.now, onChange = () => {}, storage,
    schedule = setTimeout, cancel = clearTimeout } = {}) {
    const cache = new Map();
    const fresh = entry => entry && now() >= entry.saved && now() - entry.saved < TTL && valid(entry.data, now());
    try {
      for (const [key, entry] of JSON.parse(storage?.getItem(CACHE) || "[]").slice(-8))
        if (fresh(entry)) cache.set(key, entry);
    } catch {} // Storage is optional.
    let current = { state: "idle" }, pending = null, nextRequest = 0, retry = 0;
    function publish(state, key, data, offline = false, simulated = false) {
      if (current.state === state && current.key === key && current.data === data &&
          current.offline === offline && current.simulated === simulated) return;
      current = { state, key, data, offline, simulated };
      onChange(current);
    }
    function abort() {
      if (!pending) return;
      cancel(pending.timer);
      pending.controller.abort();
      pending = null;
    }
    function stop() {
      abort();
      if (current.state !== "idle") publish("idle");
    }
    function update(point, online = true, preview) {
      const cell = region(point);
      if (!cell) return stop();
      const key = cell.key;
      if (pending && (pending.key !== key || !online || preview)) abort();
      if (preview) return publish(preview.data ? "ready" : "offline", key, preview.data, !preview.data, true);
      const entry = cache.get(key);
      if (fresh(entry)) return publish("ready", key, entry.data, !online);
      if (!online) return publish("offline", key);
      if (pending) return;
      if (now() < retry) return publish("unavailable", key);
      publish("loading", key);
      const job = pending = { key, controller: new AbortController() };
      job.timer = schedule(async () => {
        if (job !== pending) return;
        nextRequest = now() + 10_000;
        job.timer = schedule(() => job.controller.abort(), 8000);
        try {
          const data = await provider(cell, job.controller.signal);
          if (job !== pending) return;
          if (job.controller.signal.aborted || !valid(data, now())) throw new Error("Invalid weather");
          cache.delete(key);
          cache.set(key, { data, saved: now() });
          if (cache.size > 8) cache.delete(cache.keys().next().value);
          try { storage?.setItem(CACHE, JSON.stringify([...cache])); } catch {}
          publish("ready", key, data);
        } catch {
          if (job !== pending) return;
          retry = now() + 120_000;
          publish("unavailable", key);
        } finally {
          cancel(job.timer);
          if (job === pending) pending = null;
        }
      }, Math.max(900, nextRequest - now()));
    }
    return { update, stop, status: () => current, summary: () => describe(current) };
  }

  const api = { create, region, openMeteo, describe };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GridWildHereWeather = api;
})(globalThis);
