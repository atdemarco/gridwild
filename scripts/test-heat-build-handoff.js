const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { sameBuilder, checkpointReady } = require("./handoff-us-heat-build");
const config = require("../config/us-biodiversity-national.json");
const state = { previous_pid: 123, after_region: "-137_45" };
const plan = {
  policy_sha256: "policy",
  regions: [{ key: state.after_region, cells: 10, observations: 20 }]
};
const receipt = {
  status: "staged_verified",
  build_id: config.build_id,
  source_sha256: config.source_sha256,
  policy_sha256: "policy",
  region: state.after_region,
  cells: 10,
  observations: 20,
  files: [{}]
};
test("handoff waits through compilation and uploading until the whole region is verified", () => {
  assert.equal(checkpointReady(state, plan, null), false);
  assert.equal(checkpointReady(state, plan, { ...receipt, status: "built" }), false);
  assert.equal(checkpointReady(state, plan, receipt), true);
});
test("handoff rejects an unrelated or incomplete verified receipt", () => {
  for (const changed of [
    { build_id: "other" },
    { source_sha256: "other" },
    { policy_sha256: "other" },
    { region: "-1_1" },
    { cells: 9 },
    { observations: 19 },
    { files: [] }
  ])
    assert.throws(() => checkpointReady(state, plan, { ...receipt, ...changed }));
});
test("handoff cancels if the user stopped or replaced the original builder", () => {
  assert.equal(sameBuilder(state, { pid: 123 }, { pid: 123 }, true), true);
  assert.equal(sameBuilder(state, { pid: 123 }, { pid: 123 }, false), false);
  assert.equal(sameBuilder(state, { pid: 456 }, { pid: 123 }, true), false);
  assert.equal(sameBuilder(state, { pid: 123 }, { pid: 456 }, true), false);
  assert.equal(sameBuilder(state, null, { pid: 123 }, true), false);
});
