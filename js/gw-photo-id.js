/* global Worker, AbortController, Event */
// Optional offline identification. Remove the script tag for a manual-only editor.
(function () {
  // Capacitor serves the worker, runtime and model directly from the app package.
  const bundled = window.Capacitor?.isNativePlatform?.() === true;
  if (
    !window.isSecureContext ||
    (!bundled && !navigator.serviceWorker) ||
    !window.Worker ||
    !window.WebAssembly
  )
    return;
  const cacheName = "gw-photo-id-v1",
    base = "/assets/offline-id/v1/";
  const files = [
    "worker.js",
    "runtime.js",
    "utils.js",
    "labels.json",
    "litert_wasm_internal.js",
    "litert_wasm_internal.wasm",
    "vision.tflite"
  ];
  const labels = {
    Plantae: "Plants",
    Animalia: "Other animals",
    Fungi: "Fungi",
    Insecta: "Insects",
    Aves: "Birds",
    Mammalia: "Mammals"
  };
  const tentativeCutoff = 0.6;
  const standardCutoff = 0.8;
  async function installed() {
    if (!(await window.caches.has(cacheName))) return false;
    const keys = await (await window.caches.open(cacheName)).keys();
    const paths = new Set(keys.map((key) => new URL(key.url).pathname));
    return files.every((name) => paths.has(base + name));
  }
  async function install(signal, progress) {
    const options = { signal, cache: "no-store", credentials: "omit", redirect: "error" };
    const pack = await fetch(base + "pack.json", options);
    if (!pack.ok) throw Error("Missing pack");
    const hashes = await pack.json();
    const cache = await window.caches.open(cacheName);
    // Sequential downloads bound peak memory. A retry reuses verified files.
    for (const [i, name] of files.entries()) {
      signal.throwIfAborted();
      const url = base + name;
      const integrity = hashes[name];
      if (!/^sha256-[A-Za-z0-9+/]{43}=$/.test(integrity)) throw Error("Invalid pack");
      if (await cache.match(url)) continue;
      progress(i + 1);
      const response = await fetch(url + "?install=1", { ...options, integrity });
      if (!response.ok) throw Error("File unavailable");
      await cache.put(url, response);
    }
  }
  async function predict(blob, signal) {
    signal.throwIfAborted();
    const worker = new Worker(base + "worker.js");
    try {
      return await new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        worker.onerror = worker.onmessageerror = () => reject(Error("Offline ID worker failed"));
        worker.onmessage = ({ data }) => {
          if (data.error) reject(Error(data.error));
          else if (data.ranked) resolve(data.ranked[0]);
          else worker.postMessage(blob);
        };
        worker.postMessage(null);
      });
    } finally {
      worker.terminate();
    }
  }
  function attach({ select, photo, index, confirm, getPhoto }) {
    if (!/^data:image\/(?:jpe?g|png|webp);base64,/i.test(photo.dataUrl)) return;
    if (!document.getElementById("gwPhotoIdStyle")) {
      const style = document.createElement("style");
      style.id = "gwPhotoIdStyle";
      style.textContent = `
        .gw-photo-id { margin-top:8px; display:flex; gap:7px; flex-wrap:wrap; align-items:center; font-size:12px; line-height:1.4; color:#efe6d3; }
        .gw-photo-id [role=status] { flex:1 1 105px; }
        .gw-photo-id [role=status] strong { display:block; color:#ffe082; }
        .gw-photo-id img { width:40px; height:40px; border-radius:8px; object-fit:cover; }
        .gw-photo-id .gw-obs-btn { color:#ffe082; background:#ffe08210; }
        .gw-photo-id .primary { background:#ffe082; color:#21301f; }
        .gw-photo-id .gw-id-remove { color:#d7b774; border:none; background:none; text-decoration:underline; min-height:36px; padding:4px; font:inherit; cursor:pointer; }
      `;
      document.head.append(style);
    }
    const box = document.createElement("div");
    box.className = "gw-photo-id";
    const thumb = document.createElement("img");
    thumb.alt = "Selected photo " + (index + 1);
    thumb.src = photo.dataUrl;
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    select.after(box);
    let job = null,
      idle = false,
      disposed = false,
      hasFiles = false;
    function button(label, fn, style = "gw-obs-btn") {
      const el = document.createElement("button");
      el.type = "button";
      el.className = style;
      el.textContent = label;
      el.onclick = fn;
      return el;
    }
    function show(text, ...buttons) {
      if (disposed) return;
      idle = false;
      status.textContent = text;
      box.replaceChildren(thumb, status, ...buttons);
    }
    function reset() {
      job?.abort();
      job = null;
      show(
        "Photo " + (index + 1) + (bundled ? " · Built-in ID" : " · On device"),
        button("Suggest ID", run)
      );
      if (hasFiles) box.append(button("Remove model", remove, "gw-id-remove"));
      idle = true;
    }
    async function remove() {
      if (
        !(await confirm({
          title: "Remove offline ID?",
          message:
            "This removes the model from this browser. Your photos and saved IDs stay unchanged.",
          confirmLabel: "Remove model",
          cancelLabel: "Keep model"
        })) ||
        disposed
      )
        return;
      try {
        await window.caches.delete(cacheName);
        hasFiles = false;
        reset();
      } catch {
        show("Couldn’t remove the model.", button("Try again", remove));
      }
    }
    const cancel = () => button("Cancel", reset);
    async function run() {
      if (job || disposed) return;
      const controller = (job = new AbortController());
      const { signal } = controller;
      let timer,
        downloading = false;
      try {
        if (!bundled && (!navigator.serviceWorker?.controller || !window.caches)) {
          show(
            "Offline tools aren’t ready. Reload once connected or choose a group above.",
            button("Retry", run)
          );
          return;
        }
        if (!bundled && !(await installed())) {
          if (signal.aborted) return;
          if (!navigator.onLine) {
            show("Connect once to download offline ID.", button("Retry", run));
            return;
          }
          if (
            !(await confirm({
              title: "Download offline ID?",
              message:
                "Save about 34 MB in this browser to suggest broad groups offline. The selected photo stays on this device during identification. You can remove the model here later.",
              confirmLabel: "Download & suggest",
              cancelLabel: "Not now"
            })) ||
            signal.aborted
          )
            return;
          downloading = true;
          hasFiles = true;
          show("Preparing download…", cancel());
          timer = window.setTimeout(() => controller.abort(), 180000);
          await install(signal, (n) =>
            show("Downloading file " + n + " of " + files.length + "…", cancel())
          );
          window.clearTimeout(timer);
          downloading = false;
        }
        signal.throwIfAborted();
        hasFiles = !bundled;
        show("Checking photo " + (index + 1) + " on device…", cancel());
        timer = window.setTimeout(() => controller.abort(), 60000);
        const start = window.performance.now();
        const [group, score] = await predict(await getPhoto(), signal);
        if (signal.aborted) return;
        const elapsed = ((window.performance.now() - start) / 1000).toFixed(1) + " s";
        if (!Number.isFinite(score) || score < 0 || score > 1.001) throw Error("Invalid ID score");
        const supported = Object.hasOwn(labels, group);
        if (!supported || score < tentativeCutoff) {
          // Show weak results for context without offering one-tap acceptance.
          const weak = score < tentativeCutoff;
          show(
            weak ? "Low confidence — please verify." : "No matching group in the list.",
            button("Dismiss", reset)
          );
          const guess = document.createElement("strong");
          const label = supported ? "Possibly " + labels[group] : "Other organisms";
          // Don't round a weak score up to the tentative threshold.
          guess.textContent = label + " · " + Math.floor(Math.min(score, 1) * 100) + "%";
          status.prepend(guess);
          return;
        }
        const tentative = score < standardCutoff;
        show(
          (tentative ? "" : "Possibly ") + labels[group] + "? · " + elapsed,
          button(
            "Use " + labels[group],
            () => {
              if (disposed) return;
              select.value = group;
              select.dispatchEvent(new Event("change", { bubbles: true }));
            },
            tentative ? "gw-obs-btn" : "gw-obs-btn primary"
          ),
          button("Dismiss", reset)
        );
        if (tentative) {
          const indicator = document.createElement("strong");
          indicator.textContent = "Tentative";
          status.prepend(indicator);
        }
      } catch {
        if (job !== controller) return;
        show(
          downloading
            ? "Download interrupted. Check connection and storage."
            : "Couldn’t suggest an ID. You can still choose a group above.",
          button("Retry", run),
          button("Dismiss", reset)
        );
      } finally {
        window.clearTimeout(timer);
        if (job === controller) job = null;
      }
    }
    reset();
    select.addEventListener("change", reset);
    Promise.resolve()
      .then(() => !bundled && window.caches?.has(cacheName))
      .then((found) => {
        if (found && !disposed && !job && !hasFiles) {
          hasFiles = true;
          reset();
        }
      })
      .catch(() => {});
    return {
      reset() {
        if (!idle || job) reset();
      },
      destroy() {
        disposed = true;
        job?.abort();
        select.removeEventListener("change", reset);
      }
    };
  }
  window.GridWildPhotoId = { attach };
})();
