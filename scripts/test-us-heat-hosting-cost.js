const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { fit2, requestCharge, storageCharge } = require("./estimate-us-heat-hosting");
test("request estimates apply shared free allowance then billing-unit rounding", () => {
  assert.equal(requestCharge(1000000, 1000000, 4.5), 0);
  assert.equal(requestCharge(1000001, 1000000, 4.5), 4.5);
  assert.equal(requestCharge(2294388, 1000000, 4.5), 9);
  assert.equal(requestCharge(10000001, 10000000, 0.36), 0.36);
});
test("storage estimate counts retained copies and rounds only the account subtotal", () => {
  assert.equal(storageCharge(9e9, 0.015), 0);
  assert.equal(storageCharge(10e9, 0.015), 0);
  assert.equal(storageCharge(10e9 + 1, 0.015), 0.015);
  assert.equal(storageCharge(46.298335105e9, 0.015), 0.555);
  assert.equal(storageCharge((46.298335105 + 2 * 80) * 1e9, 0.015), 2.955);
});
test("size model accounts for dispersed tile overhead rather than just observation count", () => {
  const rows = [
    { cells: 100, tiles: 5, bytes: 1020 },
    { cells: 10, tiles: 50, bytes: 300 },
    { cells: 40, tiles: 12, bytes: 448 }
  ];
  const fit = fit2(rows, "cells", "tiles", "bytes");
  assert(Math.abs(fit.coefficients[0] - 10) < 1e-8);
  assert(Math.abs(fit.coefficients[1] - 4) < 1e-8);
  assert(Math.abs(fit.predict(100, 50) - 1200) < 1e-8);
});
