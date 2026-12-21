/* global window, document, navigator, URLSearchParams */
// North reference and diagnostics for the shared map and Here compass.
(function () {
  const params = new URLSearchParams(window.location.search);
  const androidChromium =
    /Android/i.test(navigator.userAgent) && /Chrome\//.test(navigator.userAgent);
  const correct = params.get("declination") !== "off";
  const wrap = (angle) => ((angle % 360) + 360) % 360;
  let cache = null;

  // Use physical fixes only. Reusing the value within ~1 km keeps the model
  // out of high-frequency orientation, camera and map motion events.
  function locate(lat, lng, now = Date.now()) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
      return false;
    const day = Math.floor(now / 86400000);
    if (
      cache &&
      cache.day === day &&
      Math.abs(cache.lat - lat) < 0.01 &&
      Math.abs(cache.lng - lng) < 0.01
    )
      return false;
    let declination = null;
    try {
      const value = window.GridWildMagneticModel?.(lat, lng, new Date(now));
      if (Number.isFinite(value)) declination = value;
    } catch {
      // An unavailable model must never prevent GPS or compass use.
    }
    const changed = (cache?.declination ?? null) !== declination;
    cache = { lat, lng, day, declination };
    return changed;
  }

  function orientation(event) {
    const webkit = event.webkitCompassHeading;
    if (Number.isFinite(webkit)) {
      if (webkit < 0 || webkit > 360 || event.webkitCompassAccuracy < 0) return null;
      return { raw: wrap(webkit), source: "webkitCompassHeading", magnetic: true };
    }
    // Relative alpha has an arbitrary zero, often the orientation at page load.
    if (event.absolute !== true || !Number.isFinite(event.alpha)) return null;
    return { raw: wrap(-event.alpha), source: event.type, magnetic: androidChromium };
  }

  function resolve(reading) {
    const declination = cache?.declination ?? null;
    const offset = reading.magnetic && correct ? declination : null;
    return {
      ...reading,
      declination,
      offset,
      heading: wrap(reading.raw + (offset ?? 0))
    };
  }

  window.GridWildHeading = {
    locate,
    orientation,
    resolve,
    reset: () => {
      cache = null;
    }
  };

  if (params.get("compass") !== "debug") return;
  const box = document.createElement("aside");
  box.id = "gwCompassDebug";
  box.setAttribute("aria-label", "Compass diagnostics");
  box.style.cssText = `
    position:fixed; top:calc(env(safe-area-inset-top,0px) + 74px); left:50%;
    transform:translateX(-50%); z-index:99994; border:1px solid #c39d57;
    border-radius:14px; padding:10px 14px; background:#251d17ef; color:#ffedc4;
    font:600 12px/1.55 system-ui; font-variant-numeric:tabular-nums;
    width:min(234px,calc(100vw - 72px)); pointer-events:none; white-space:pre-line;`;
  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Close compass diagnostics");
  close.textContent = "×";
  close.style.cssText =
    "float:right;pointer-events:auto;background:none;color:inherit;border:0;font-size:20px;width:36px;height:36px;";
  const text = document.createElement("span");
  box.append(close, text);
  document.body.append(box);
  const degree = (n) => (Number.isFinite(n) ? n.toFixed(1) + "°" : "—");
  function draw() {
    if (document.hidden) return;
    const { reading, heading, gpsCourse, source, relativeIgnored } =
      window.GridWildCompass?.getState() || {};
    const mode = !reading
      ? relativeIgnored
        ? "Relative sensor ignored"
        : "Waiting for heading"
      : source === "gps"
        ? "GPS course"
        : reading.magnetic
          ? "Magnetic"
          : "Absolute";
    const correction =
      reading?.offset != null
        ? degree(reading.offset)
        : reading?.magnetic
          ? correct
            ? "Unavailable"
            : "Off"
          : "None";
    text.textContent = [
      "Compass · " + mode,
      source || "No active source",
      "Raw " + degree(reading?.raw) + "    Correction " + correction,
      "Adjusted " + degree(reading?.heading) + "    HUD " + degree(heading),
      "GPS travel " + degree(gpsCourse)
    ].join("\n");
  }
  const timer = window.setInterval(draw, 500);
  close.onclick = () => {
    window.clearInterval(timer);
    box.remove();
  };
  draw();
})();
