/* global self, createImageBitmap, OffscreenCanvas, performance */
const clock = () => performance.now();
let model, Tensor, labels;
async function init() {
  const start = clock();
  const rt = await import("./runtime.js");
  Tensor = rt.Tensor;
  const [metadata, bytes] = await Promise.all([
    fetch("./labels.json").then((r) => r.json()),
    fetch("./vision.tflite").then((r) => r.arrayBuffer()),
    rt.loadLiteRt(new URL("./litert_wasm_internal.js", self.location.href).href)
  ]);
  const loaded = clock();
  labels = metadata;
  model = await rt.loadAndCompile(new Uint8Array(bytes), {
    accelerator: "wasm",
    cpuOptions: { numThreads: 1 }
  });
  const describe = ({ name, dtype, shape }) => ({ name, dtype, shape: Array.from(shape) });
  const inputs = model.getInputDetails().map(describe),
    outputs = model.getOutputDetails().map(describe);
  // The server specializes the public model to one photo.
  const matches = (t, shape) =>
    t.dtype === "float32" && t.shape[0] === 1 && t.shape.slice(1).join() === shape;
  if (
    inputs.length !== 1 ||
    !matches(inputs[0], "299,299,3") ||
    outputs.length !== 1 ||
    !matches(outputs[0], String(labels.length))
  )
    throw Error(JSON.stringify({ inputs, outputs }));
  return { inputs, outputs, loadMs: loaded - start, compileMs: clock() - loaded };
}
async function predict(file) {
  const started = clock();
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap,
    side = Math.min(width, height);
  const ctx = new OffscreenCanvas(299, 299).getContext("2d", { willReadFrequently: true });
  try {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 299, 299);
  } finally {
    bitmap.close();
  }
  const rgba = ctx.getImageData(0, 0, 299, 299).data;
  const rgb = new Float32Array(299 * 299 * 3);
  // iNat model v2 expects unscaled RGB values in [0,255].
  for (let i = 0, j = 0; i < rgba.length; i += 4) {
    rgb[j++] = rgba[i];
    rgb[j++] = rgba[i + 1];
    rgb[j++] = rgba[i + 2];
  }
  const input = new Tensor(rgb, [1, 299, 299, 3]);
  let outputs;
  try {
    const ready = clock();
    outputs = await model.run(input);
    const scores = await outputs[0].data();
    const done = clock();
    if (scores.length !== labels.length) throw Error("Taxonomy length mismatch");
    const totals = {};
    let sum = 0;
    scores.forEach((score, i) => {
      if (!Number.isFinite(score) || score < 0) throw Error("Invalid model score");
      sum += score;
      const group = labels[i][1];
      totals[group] = (totals[group] || 0) + score;
    });
    if (Math.abs(1 - sum) > 0.001) throw Error("Unexpected score sum " + sum);
    // Use disjoint groups. Animalia here means animals outside birds, insects and mammals.
    const ranked = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    return { width, height, ranked, prepareMs: ready - started, inferenceMs: done - ready };
  } finally {
    input.delete();
    outputs?.forEach((t) => t.delete());
  }
}
self.onmessage = async ({ data }) => {
  try {
    self.postMessage(await (data ? predict(data) : init()));
  } catch (error) {
    self.postMessage({ error: String(error), stack: error.stack });
  }
};
