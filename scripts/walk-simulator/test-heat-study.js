// Run with playwright-core on NODE_PATH. Uses the simulator's public map assets.
const { chromium } = require("playwright-core");
const { createServer } = require("./server");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const out = ".netlify/living-world";

async function board(browser, shots, caption, file) {
  const page = await browser.newPage({viewport:{width:1254,height:1048}});
  await page.setContent(`<style>
    body{margin:0;background:#1b1a16;color:#ffefcd;font:15px system-ui;padding:24px 28px}
    header{display:flex;justify-content:space-between;align-items:baseline;font:32px Georgia;margin-bottom:15px}
    span{color:#e4c58e;font:600 14px system-ui;letter-spacing:.06em}
    main{display:grid;grid-template-columns:repeat(3,390px);gap:16px 14px}
    article{overflow:hidden;border-radius:13px;background:#302a20;box-shadow:inset 0 0 0 1px #6e5636}
    h2{font-size:19px;margin:12px 16px}h2 span{margin-right:13px}
    img{display:block;width:390px;height:417px;object-fit:cover;object-position:center 75%}
  </style><header>GridWild &nbsp;·&nbsp; Heat materials<span>Central Park &nbsp; / &nbsp; ${caption}</span></header>
  <main>${shots.map(({name,png},i)=>'<article><h2><span>0'+(i+1)+'</span>'+name+
    '</h2><img src="data:image/png;base64,'+png.toString("base64")+'"></article>').join("")}</main>`);
  await page.screenshot({path:out+"/"+file+".png",fullPage:true});
  await page.close();
}

async function run(browser, origin) {
  const page = await browser.newPage({viewport:{width:1200,height:950}});
  const errors = [];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/heat");
  const frame = page.frames()[1];
  await frame.waitForFunction(()=>window.GridWildHerePanel?.getVistaScene()?.world.cells
    .filter(c=>c.heat.heatVisible).length>250,null,{timeout:60000});
  const snapshot = () => frame.evaluate(()=>{
    const {world,view} = window.GridWildHerePanel.getVistaScene();
    const gl = document.querySelector("#gwHereImmersiveViewport canvas")?.getContext("webgl2");
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    return {
      material:gl.getUniform(program,gl.getUniformLocation(program,"material")),
      sky:world.sky.sun.altitudeDeg,
      lens:window.__gwState.activeLens,
      camera:[view.headingDeg,view.pitchDeg,view.zoom,view.walk.focus],
      heat:world.cells.filter(c=>c.heat.heatVisible)
        .map(c=>[c.ix,c.iy,c.heat.fillColor,c.heat.fillOpacity])
    };
  });
  const styles = ["Current","Illuminated","Stained glass","Bioluminescent","Tactical","Watercolor"];
  for (const night of [false,true]) {
    if (night) {
      await page.selectOption("#sky","night");
      await page.selectOption("#lens","richness");
    }
    await page.waitForTimeout(3000);
    const initial = await snapshot();
    assert.equal(initial.sky,night?-25:35);
    assert.equal(initial.lens,night?"richness":"classic");
    const shots = [];
    for (const [i,name] of styles.entries()) {
      if (night) await page.keyboard.press(String(i+1));
      else await page.locator("[data-style]").nth(i).click();
      await page.waitForTimeout(400);
      const result = await snapshot();
      assert.equal(result.material,i);
      assert.deepEqual(result.camera,initial.camera);
      assert.ok(JSON.stringify(result.heat)===JSON.stringify(initial.heat),"Same heat after "+name);
      shots.push({name,png:await page.locator("iframe").screenshot()});
    }
    console.log(initial.lens,initial.heat.length,"squares, six materials, unchanged camera and paint");
    await board(browser,shots,night?"Biodiversity &nbsp; / &nbsp; Night":"Explorer &nbsp; / &nbsp; Day",
      night?"heat-night":"heat-day");
  }
  await page.selectOption("#camera","scout");
  await page.selectOption("#lens","seasonalpulse");
  await frame.waitForFunction(()=>window.GridWildHerePanel.getVistaScene().view.pitchDeg === 69 &&
    window.__gwState.activeLens==="seasonalpulse" &&
    window.GridWildHerePanel.getVistaScene().world.cells.some(c=>c.heat.heatVisible && c.metrics?.peak_month),
    null,{timeout:60000});
  assert.deepEqual(errors,[]);
  console.log("Scout, Seasonal Pulse and shader controls passed");
}

(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const server = createServer();
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  let browser;
  try {
    browser = await chromium.launch({
      executablePath:process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      headless:true
    });
    await run(browser,"http://127.0.0.1:"+server.address().port);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(e=>{ console.error(e); process.exitCode=1; });
