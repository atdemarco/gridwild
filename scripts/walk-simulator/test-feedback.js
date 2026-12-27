// Capture even short effects when Chrome is busy rendering the next frame.
const assert = require("node:assert/strict");

module.exports = async function monitor(page) {
  const off = process.argv.includes("--no-feedback");
  await page.evaluate(() => {
    window.feedbackLog = [];
    const animate = SVGElement.prototype.animate;
    SVGElement.prototype.animate = function(frames, options) {
      const animation = animate.call(this,frames,options);
      if (options?.id?.startsWith("gw-")) {
        const entry = { id:options.id, delay:options.delay, stroke:this.getAttribute("stroke"),
          layer:this.closest("[data-layer]")?.dataset.layer };
        if (entry.id === "gw-tap") {
          const m = this.parentNode.getScreenCTM();
          entry.x = m.e;
          entry.y = m.f;
        }
        window.feedbackLog.push(entry);
      }
      return animation;
    };
  });
  assert.equal(await page.evaluate(() => !!window.GridWildHereFeedback), !off);
  return async function check(id, expected = {}) {
    if (!off && id) await page.waitForFunction(
      key => window.feedbackLog.some(item => item.id === key), "gw-"+id, {timeout:3000});
    const events = await page.evaluate(() => window.feedbackLog.splice(0));
    if (!id || off) return assert.deepEqual(events,[]);
    const matches = events.filter(item => item.id === "gw-"+id);
    assert.ok(matches[0].delay === 0);
    for (const [key,value] of Object.entries(expected)) assert.equal(matches[0][key],value);
    if (id === "square") {
      const tap = events.find(e=>e.id === "gw-tap" && e.delay === 0);
      assert.ok(tap && Math.hypot(tap.x-137,tap.y-526)<2, JSON.stringify(events));
    }
    if (id === "patch") assert.ok(!events.some(e=>e.id === "gw-square"),"double tap skips inspection");
  };
};
