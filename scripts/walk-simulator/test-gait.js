"use strict";
const assert = require("node:assert/strict");

module.exports = async function testGait(page, out, gpu) {
  await page.evaluate(() => {
    const host = document.getElementById("gwHereImmersiveViewport");
    const frames = window.gaitLog = [];
    function record() {
      const body = host.querySelector('[data-character="Raccoon"] > [data-gait]');
      if (body?.querySelector("path") && frames.at(-1) !== +body.dataset.gait)
        frames.push(+body.dataset.gait);
    }
    record();
    new MutationObserver(record).observe(host, {childList:true, subtree:true});
  });
  const log = () => page.evaluate(() => window.gaitLog);
  assert.deepEqual(await log(), [0]);
  await page.keyboard.down("w");
  await page.waitForTimeout(3200);
  await page.keyboard.up("w");
  await page.waitForTimeout(3800);
  const frames = await log();
  console.log(gpu ? "WebGL" : "SVG", frames);
  assert.ok(new Set(frames.filter(f => f > 0)).size >= 3);
  assert.deepEqual(frames.slice(frames.indexOf(-1)), [-1,-2,-1,0]);
  await page.emulateMedia({ reducedMotion:"reduce" });
  await page.keyboard.down("w");
  await page.waitForTimeout(1800);
  await page.keyboard.up("w");
  await page.waitForTimeout(2000);
  assert.deepEqual(await log(), frames);
  if (!gpu) return;

  // Compare the same renderer from both sides without changing any account.
  await page.setViewportSize({width:930,height:790});
  await page.evaluate(() => {
    const sheet = document.createElement("div");
    sheet.id = "gaitSheet";
    sheet.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#26221e;color:#ffdc98;" +
      "display:grid;grid-template-columns:150px repeat(6,1fr);grid-template-rows:48px repeat(6,1fr);" +
      "align-items:center;text-align:center;font:bold 15px system-ui";
    sheet.innerHTML = ["GridWild", "Rest", "Step", "Lift", "Gesture", "Back", "Gesture"]
      .map(t=>"<span>"+t+"</span>").join("");
    for (const archetype of ["naturalist","bug_hunter","birder","fungus_friend","urban_ranger","night_moth_seeker"]) {
      const cells = [0,1,3,-2,0,-2].map((gait,i) => {
        const body = window.GridWildHereCharacter.render({archetype,heading:i<4 ? 150 : 30},
          {walk:{step:0,gait}, headingDeg:0,pitchDeg:48,zoom:1}, {x:0,y:0}, true);
        return '<svg viewBox="-34 -52 68 62">'+body+"</svg>";
      });
      sheet.innerHTML += "<span>"+cells[0].match(/data-character="([^"]+)"/)[1]+"</span>"+cells.join("");
    }
    document.body.append(sheet);
  });
  await page.locator("#gaitSheet").screenshot({path:out+"/gait-poses.png",scale:"css"});
};
