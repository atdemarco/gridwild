/* global document, navigator, window, Worker, location, URL, performance */
const el = (id) => document.getElementById(id);
const names = {
  Animalia: "Other animals",
  Aves: "Birds",
  Mammalia: "Mammals",
  Insecta: "Insects",
  Plantae: "Plants",
  Fungi: "Fungi",
  Other: "Outside these groups"
};
let worker;
function send(file) {
  return new Promise((resolve, reject) => {
    worker.onerror = (e) => reject(Error(e.message));
    worker.onmessage = ({ data }) =>
      data.error ? reject(Error(data.error + " " + data.stack)) : resolve(data);
    worker.postMessage(file);
  });
}
async function start() {
  if (location.hostname !== "127.0.0.1") throw Error("Use the local lab server");
  const begin = performance.now();
  const registration = await navigator.serviceWorker.register("/sw.js");
  const installing = registration.installing;
  if (installing)
    installing.addEventListener("statechange", () => {
      if (installing.state === "redundant" && !registration.active)
        el("status").textContent = "Offline install failed. Check storage and reload.";
    });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller)
    await new Promise((resolve) =>
      navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true })
    );
  const ready = performance.now();
  el("status").textContent = "Loading model…";
  worker = new Worker("/worker.js");
  const details = await send(null);
  el("status").textContent = "Ready offline";
  el("file").disabled = false;
  return { ...details, cacheMs: ready - begin, startupMs: performance.now() - ready };
}
async function classify(file) {
  const start = performance.now();
  const result = await send(file);
  return { ...result, totalMs: performance.now() - start };
}
let preview;
el("file").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  el("file").disabled = true;
  el("results").replaceChildren();
  el("verdict").textContent = "Looking…";
  el("timing").textContent = "";
  if (preview) URL.revokeObjectURL(preview);
  preview = URL.createObjectURL(file);
  el("image").src = preview;
  el("image").hidden = false;
  try {
    window.lab.last = null;
    const { ranked, inferenceMs, totalMs } = (window.lab.last = await classify(file));
    const [group, score] = ranked[0];
    // Illustrative only. This cutoff needs validation against held-out field photos.
    el("verdict").textContent =
      score < 0.65 || group === "Other" ? "Uncertain" : names[group] + "?";
    for (const [key, value] of ranked.slice(0, 3)) {
      const row = document.createElement("div");
      const bar = document.createElement("meter");
      bar.value = value;
      row.append(names[key], bar, Math.round(value * 100) + "%");
      el("results").append(row);
    }
    el("timing").textContent =
      Math.round(totalMs) + " ms total · " + Math.round(inferenceMs) + " ms inference";
  } catch (error) {
    el("verdict").textContent = error.message;
  } finally {
    el("file").disabled = false;
    el("file").value = "";
  }
};
window.lab = {
  classify,
  ready: start().catch((error) => {
    el("status").textContent = error.message;
    throw error;
  })
};
