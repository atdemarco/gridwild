const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const harness = require("./test-offline-browser");
const output = path.join(__dirname, "..", ".netlify/life-legend-browser"),
  checks = [];
const check = (name, value) => {
  assert(value, name);
  checks.push({ name, passed: true });
  console.log(JSON.stringify(checks.at(-1)));
};
async function main() {
  fs.mkdirSync(output, { recursive: true });
  await harness.start();
  try {
    await harness.launch();
    await harness.openTab();
    const tab = harness.tab;
    await tab.rpc("Network.setBypassServiceWorker", { bypass: true });
    await tab.rpc("Page.navigate", { url: harness.origin });
    await harness.waitFor(
      "document.readyState==='complete'&&!!window.GWLenses&&!!window.GridWildLifeLegend&&!!window.GridWildHudCompactLegend&&typeof window.startGridWildOnlineBootstrap==='function'"
    );
    await tab.evaluate("startGridWildOnlineBootstrap({force:true})");
    await harness.waitFor("GridWildOnline.isReady()");
    await tab.evaluate(
      "document.querySelector('.gw-lens-card[data-lens=dominantlife]').click();true"
    );
    await harness.waitFor(
      "document.querySelectorAll('#gwHudCompactLegendBar .gw-life-segment').length===6"
    );
    check(
      "Dominant Life shows six hard color segments with one named SVG icon each",
      await tab.evaluate(
        "[...document.querySelectorAll('#gwHudCompactLegendBar .gw-life-segment')].every(e=>e.querySelector('svg')&&e.getAttribute('aria-label')&&e.title)&&getComputedStyle(document.getElementById('gwHudCompactLegendBar')).backgroundImage==='none'&&!document.getElementById('gwHudCompactCategoryTitle').hidden"
      )
    );
    for (const highContrast of [false, true]) {
      await tab.evaluate(
        `window.__gwState.highContrastLensEnabled=${highContrast};GridWildHudLegend.refresh();GridWildHudCompactLegend.refresh();paintLegendFromHeatFunction();true`
      );
      const result = await tab.evaluate(`(()=>{
        const canonical=color=>{const c=document.createElement('span');c.style.color=color;document.body.appendChild(c);const result=getComputedStyle(c).color;c.remove();return result;};
        const samples=GWLenses.dominantLifeGroups.map(group=>{const metrics={dominant_iconic:group.iconic,count:18,species:10,observers:3};return{group:group.iconic,expected:canonical(metricsToFill(metrics).fillColor)};});
        return['#gwHudCompactLegendBar','#gwHudLegendBar','.gw-huebar'].every(selector=>{
          const segments=[...document.querySelectorAll(selector+' .gw-life-segment')];
          return segments.length===samples.length&&segments.every((e,i)=>e.dataset.lifeGroup===samples[i].group&&getComputedStyle(e).backgroundColor===samples[i].expected);
        });
      })()`);
      check(
        `every legend color matches the map's real metricsToFill mapping, contrast=${highContrast}`,
        result
      );
    }
    for (const [width, height] of [
      [320, 740],
      [390, 844],
      [1280, 800]
    ]) {
      await tab.rpc("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 600
      });
      await tab.evaluate("map.invalidateSize();GridWildHudCompactLegend.refresh();true");
      check(
        `each HUD lens has a single title above the same compact bar at ${width}px`,
        await tab.evaluate(`(()=>{
          const state = window.__gwState, saved = state.activeLens;
          const root = document.getElementById('gwHudCompactLegend');
          const title = document.getElementById('gwHudCompactCategoryTitle');
          const bar = document.getElementById('gwHudCompactLegendBar');
          const cards = [...document.querySelectorAll('.gw-lens-card[data-lens]')];
          try {
            return cards.length > 0 && cards.every(card => {
              state.activeLens = card.dataset.lens;
              GridWildHudCompactLegend.refresh();
              const t = title.getBoundingClientRect(), b = bar.getBoundingClientRect();
              const style = getComputedStyle(root);
              return !!title.textContent.trim() && t.height > 0 && t.bottom <= b.top &&
                title.scrollWidth <= title.clientWidth && !bar.querySelector('.gw-hud-compact-bar-label') &&
                getComputedStyle(bar).height === '23px' && style.paddingTop === '4px' &&
                style.paddingBottom === '4px';
            });
          } finally {
            state.activeLens = saved;
            GridWildHudCompactLegend.refresh();
          }
        })()`)
      );
      check(
        `all six icons fit inside their own color segments at ${width}px`,
        await tab.evaluate(
          "(()=>{const b=document.getElementById('gwHudCompactLegend').getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&[...document.querySelectorAll('#gwHudCompactLegendBar .gw-life-segment')].every(e=>{const r=e.getBoundingClientRect(),s=e.querySelector('svg').getBoundingClientRect();return s.width>=16&&s.height>=16&&s.left>=r.left&&s.right<=r.right&&s.top>=r.top&&s.bottom<=r.bottom;});})()"
        )
      );
      if (width === 390)
        fs.writeFileSync(
          path.join(output, "mobile.png"),
          Buffer.from((await tab.rpc("Page.captureScreenshot", { format: "png" })).data, "base64")
        );
    }
    await tab.evaluate("document.querySelector('.gw-lens-card[data-lens=classic]').click();true");
    check(
      "switching to Explorer restores its continuous colorbar without stray icons",
      await tab.evaluate(
        "document.querySelectorAll('#gwHudCompactLegendBar .gw-life-segment').length===0&&document.getElementById('gwHudCompactCategoryTitle').textContent==='Explorer'&&getComputedStyle(document.getElementById('gwHudCompactLegendBar')).backgroundImage.includes('linear-gradient')"
      )
    );
    await tab.evaluate(
      "document.querySelector('.gw-lens-card[data-lens=dominantlife]').click();GridWildHudCompactLegend.refresh();GridWildHudCompactLegend.refresh();true"
    );
    check(
      "repeated refreshes do not duplicate categories and legend still opens the lens picker",
      await tab.evaluate(
        "(()=>{const root=document.getElementById('gwHudCompactLegend');root.click();return root.querySelectorAll('.gw-life-segment').length===6&&GridWildSheets.getOpen()==='lens';})()"
      )
    );
    await tab.evaluate(
      "document.querySelector('.gw-lens-card[data-lens=seasonalpulse]').click();true"
    );
    check(
      "Season Pulse shows twelve solid month segments and four named seasonal icons without initials",
      await tab.evaluate(
        "(()=>{const s=[...document.querySelectorAll('#gwHudCompactLegendBar .gw-life-segment')],icons=[...document.querySelectorAll('#gwHudCompactLegendBar .gw-season-marker')];return s.length===12&&s.every(e=>!e.textContent)&&s.map(e=>e.dataset.month).join(',')==='1,2,3,4,5,6,7,8,9,10,11,12'&&s.every((e,i)=>e.title===GWLenses.seasonalityMonths[i].label&&e.getAttribute('aria-label')===e.title)&&getComputedStyle(document.getElementById('gwHudCompactLegendBar')).backgroundImage==='none'&&document.getElementById('gwHudCompactCategoryTitle').textContent==='Season Pulse'&&icons.length===4&&icons.map(e=>e.dataset.season).join(',')==='winter,spring,summer,fall'&&icons.every(e=>e.querySelector('svg')&&e.title&&e.getAttribute('aria-label')===e.title);})()"
      )
    );
    for (const contrast of [false, true]) {
      await tab.evaluate(
        `window.__gwState.highContrastLensEnabled=${contrast};GridWildHudLegend.refresh();GridWildHudCompactLegend.refresh();paintLegendFromHeatFunction();true`
      );
      check(
        `each month segment matches the map color function in all legends, contrast=${contrast}`,
        await tab.evaluate(
          "(()=>{const canonical=color=>{const el=document.createElement('span');el.style.color=color;document.body.appendChild(el);const result=getComputedStyle(el).color;el.remove();return result;};return ['#gwHudCompactLegendBar','#gwHudLegendBar','.gw-huebar'].every(selector=>{const s=[...document.querySelectorAll(selector+' .gw-life-segment')];return s.length===12&&s.every((e,i)=>e.dataset.month===String(i+1)&&getComputedStyle(e).backgroundColor===canonical(metricsToFill({peak_month:i+1,seasonal_strength:.75,count:18,species:10,observers:3}).fillColor));});})()"
        )
      );
    }
    for (const [width, height] of [
      [320, 740],
      [390, 844],
      [1280, 800]
    ]) {
      await tab.rpc("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 600
      });
      await tab.evaluate("map.invalidateSize();GridWildHudCompactLegend.refresh();true");
      check(
        `all four seasonal icons are legible and fit inside the colorbar at ${width}px`,
        await tab.evaluate(
          "(()=>{const pill=document.getElementById('gwHudCompactLegend').getBoundingClientRect(),bar=document.getElementById('gwHudCompactLegendBar').getBoundingClientRect(),icons=[...document.querySelectorAll('#gwHudCompactLegendBar .gw-season-marker svg')];return pill.left>=0&&pill.right<=innerWidth&&icons.length===4&&icons.every((icon,i)=>{const s=icon.getBoundingClientRect(),previous=icons[i-1]?.getBoundingClientRect();return s.width>=16&&s.height>=16&&s.left>=bar.left&&s.right<=bar.right&&s.top>=bar.top&&s.bottom<=bar.bottom&&(!previous||s.left>previous.right);});})()"
        )
      );
      if (width === 390)
        fs.writeFileSync(
          path.join(output, "months-mobile.png"),
          Buffer.from((await tab.rpc("Page.captureScreenshot", { format: "png" })).data, "base64")
        );
    }
    await tab.evaluate(
      "document.querySelector('.gw-lens-card[data-lens=dominantlife]').click();GridWildHudCompactLegend.refresh();true"
    );
    check(
      "switching from months to Dominant Life restores exactly six group icons",
      await tab.evaluate(
        "document.querySelectorAll('#gwHudCompactLegendBar .gw-life-segment').length===6&&document.querySelectorAll('#gwHudCompactLegendBar svg').length===6&&!document.querySelector('#gwHudCompactLegendBar .gw-season-markers')&&document.getElementById('gwHudCompactCategoryTitle').textContent==='Dominant Life'"
      )
    );
    await tab.evaluate("document.querySelector('.gw-lens-card[data-lens=classic]').click();true");
    check(
      "switching back to Explorer removes month categories and restores its continuous scale",
      await tab.evaluate(
        "!document.querySelector('#gwHudCompactLegendBar .gw-life-segments')&&!document.getElementById('gwHudCompactLegendBar').classList.contains('gw-month-colorbar')&&document.getElementById('gwHudCompactCategoryTitle').textContent==='Explorer'&&getComputedStyle(document.getElementById('gwHudCompactLegendBar')).backgroundImage.includes('linear-gradient')"
      )
    );
    assert.deepEqual(tab.errors, []);
    fs.writeFileSync(
      path.join(output, "report.json"),
      JSON.stringify(
        { checks, errors: tab.errors, local_fixture_data: true, live_changed: false },
        null,
        2
      ) + "\n"
    );
  } finally {
    await harness.closeBrowser();
    harness.server.closeAllConnections();
    await new Promise((resolve) => harness.server.close(resolve));
  }
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
