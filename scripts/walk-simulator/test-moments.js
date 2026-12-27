"use strict";
const assert = require("node:assert/strict");
const off = process.argv.includes("--no-moments") || process.argv.includes("--no-feedback");

exports.watch = page => page.evaluate(() => {
  window.effects = [];
  const animate = SVGElement.prototype.animate;
  SVGElement.prototype.animate = function(frames,options) {
    if (this.dataset.feedback && options.delay === 0) {
      const m = this.transform.baseVal.consolidate().matrix;
      window.effects.push({kind:this.dataset.feedback,x:m.e,y:m.f});
    }
    return animate.call(this,frames,options);
  };
});

exports.check = async function check(page,webgl) {
  const list = () => page.evaluate(() => window.effects.map(e=>e.kind));
  const expect = async kind => {
    if (off) return page.waitForTimeout(450);
    await page.waitForFunction(k => window.effects.at(-1)?.kind === k,kind);
    if (process.env.GW_MOMENT_PREVIEW) {
      await page.waitForTimeout(200);
      await page.screenshot({path:process.env.GW_MOMENT_PREVIEW+kind+".png",scale:"css"});
    }
  };
  await expect("discovery");
  await page.evaluate(async () => {
    document.getElementById("gwHereHint")?.remove();
    const storage = window.GridWildDraftStorage;
    const photo = storage.get("picture");
    // Save a new photo away from the explorer while offline.
    photo.id = "local-picture";
    photo.editorSavedAt = null;
    photo.location.lng += .00015;
    photo._storageRevision = 0;
    await storage.put(photo);
    window.newPhoto = photo;
    window.dispatchEvent(new CustomEvent("gwPhotoObservationSaved",{detail:{draftId:"unknown"}}));
    await window.GridWildObservationEditor.open(photo.id);
  });
  await page.context().setOffline(true);
  await page.tap("#gwObsSaveBtn");
  await page.waitForSelector("#gwObsSaveBtn",{state:"detached"});
  await expect("observation");
  await page.context().setOffline(false);
  if (!off) {
    const distance = await page.evaluate(() => {
      const {world,view} = window.GridWildHerePanel.getVistaScene();
      const {lat,lng} = window.newPhoto.location;
      const xy = window.map.options.crs.project(window.L.latLng(lat,lng));
      const x = xy.x/world.gridSizeM, y = xy.y/world.gridSizeM;
      const p = window.GridWildHereSvg.projection(world,view).project(x,y,world.elevation.zAt(x,y)+.02);
      const mark = window.effects.at(-1);
      return Math.hypot(p.x-mark.x,p.y-mark.y);
    });
    assert.ok(distance<1,"the observation uses the saved GPS location");
  }
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("gwPhotoObservationSaved",{detail:{draftId:"local-picture"}}));
    window.GridWildQuestLayer.completeQuest({id:"remote",title:"Remote quest",pointValue:0});
  });
  await page.waitForTimeout(350);
  assert.deepEqual(await list(),off?[]:["discovery","observation"]);
  await page.tap("#gwQuestRewardClose");
  await expect("quest");
  if (!off) {
    const gap = await page.evaluate(() => {
      const a = document.querySelector('#gwHereImmersiveViewport [data-character]').transform.baseVal.consolidate().matrix;
      const q = window.effects.at(-1);
      return Math.hypot(a.e-q.x,a.f-q.y);
    });
    assert.ok(gap<1,"quest celebrates at the avatar");
  }
  await page.evaluate(() => {
    for (const [id,already] of [["remote",false],["already",true]]) {
      window.GridWildQuestLayer.completeQuest({id},already);
      document.querySelector("#gwQuestRewardClose").click();
    }
  });
  await page.waitForTimeout(1450);
  assert.equal(await page.locator("[data-feedback]").count(),0);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("gwQuestFinished",{detail:{quest:{id:"quiet"}}})));
  await page.waitForTimeout(300);
  assert.deepEqual(await list(),off?[]:["discovery","observation","quest"]);
  console.log({ webgl, off, effects:await list(), offlineSave:true, rewardDismissal:true });
};
