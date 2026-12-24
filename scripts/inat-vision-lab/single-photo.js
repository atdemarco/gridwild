// LiteRT.js 2.6.0 compares the input buffer to the declared signature literally.
// Specialize only this known model's dynamic batch sizes on a private copy.
// Schema: tensorflow/compiler/mlir/lite/schema/schema.fbs (Model, SubGraph, Tensor).
const { createHash } = require("node:crypto");
const assert = require("node:assert/strict");
module.exports = function singlePhoto(original) {
  assert.equal(
    createHash("sha256").update(original).digest("hex"),
    "eae277b24efa629b998d5f9c091da0576162cb1aad498786087acd001dc86d2c"
  );
  const bytes = Buffer.from(original);
  const int = (i) => bytes.readInt32LE(i);
  const offset = (i) => i + bytes.readUInt32LE(i);
  function vector(table, field) {
    const vt = table - int(table);
    const index = 4 + field * 2;
    if (index >= bytes.readUInt16LE(vt)) return [];
    const relative = bytes.readUInt16LE(vt + index);
    if (!relative) return [];
    const start = offset(table + relative);
    return Array.from({ length: int(start) }, (_, i) => start + 4 + 4 * i);
  }
  const graphs = vector(offset(0), 2).map(offset);
  assert.equal(graphs.length, 1);
  const tensors = vector(graphs[0], 0).map(offset);
  const io = [...vector(graphs[0], 1), ...vector(graphs[0], 2)].map(int);
  assert.deepEqual(
    io.map((i) => vector(tensors[i], 0).map(int)),
    [
      [1, 299, 299, 3],
      [1, 507]
    ]
  );
  for (const index of io) {
    const signature = vector(tensors[index], 7);
    assert.deepEqual(signature.map(int), [-1, ...vector(tensors[index], 0).slice(1).map(int)]);
    bytes.writeInt32LE(1, signature[0]);
  }
  return bytes;
};
