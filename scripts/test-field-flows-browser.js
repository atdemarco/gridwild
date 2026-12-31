/* global document,window,navigator,localStorage */
// Isolated browser contexts, a local Postgres database and intercepted requests.
// No external GridWild, map or iNaturalist traffic.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
const { chromium } = require("playwright-core");
const { handle } = require("../netlify/functions/wildlists");
const { normalizeQuestRecipe, questReward, assertObservationQualifiesForQuest } =
  require("../netlify/functions/_quest-authority");
const root = path.resolve(__dirname, "..");
const android = process.argv.includes("--android");
const appRoot = android ? path.join(root, "native/android/app/src/main/assets/public") : root;
const origin = "https://www.gridwild.com";
const owner = "d216a549-b029-422c-93a1-fe2c84603799";
const other = "6cd560c3-a682-4bb5-842f-45889a8fb63b";
const questId = "1e7a0ee6-1313-4dfe-8de6-1e57a86f4836";

async function setupDb(pg) {
  await pg.exec(`
    create table public.players(id uuid primary key);
    insert into public.players values ('${owner}'), ('${other}');
    create role anon; create role authenticated; create role service_role bypassrls;
  `);
  await pg.exec(fs.readFileSync(path.join(root, "supabase/migrations/20270102000000_wildlist_sharing.sql"), "utf8"));
  for (const role of ["anon", "authenticated"]) {
    await pg.exec("set role " + role);
    await assert.rejects(pg.query("select * from public.wildlist_snapshots"), /permission denied/);
    await assert.rejects(pg.query("select public.gridwild_wildlist_share(null,'get','{}')"), /permission denied/);
  }
  await pg.exec("set role service_role");
  const db = {
    async rpc(name, {p_player, p_action, p}) {
      assert.equal(name, "gridwild_wildlist_share");
      const {rows} = await pg.query("select public.gridwild_wildlist_share($1,$2,$3) as data",
        [p_player, p_action, JSON.stringify(p)]);
      return rows[0];
    }
  };
  for (const action of ["share", "mine", "revoke"]) {
    await assert.rejects(handle(db, null, {action, player_id: owner}), {statusCode: 403});
  }
  for (const ids of [[], [0], ["party:draft"], [{lat: 42}], Array(201).fill(1)]) {
    await assert.rejects(handle(db, owner, {action: "share", title: "Test", ids}), {statusCode: 400});
  }
  return db;
}

async function run(browser, db) {
  const errors = [], requests = [];
  let quest, active = null, hideFirst = false, rejectCreate = true;
  const publicRows = () => [
    {id: 102, taxon: { name: "Acer" }},
    {id: 101, taxon: { name: "Quercus" }, obscured: hideFirst, geojson: {coordinates: [-77, 38]}},
    {id: 103, geoprivacy: "private"},
    {id: 104, taxon_geoprivacy: "obscured"},
    {id: 105, obscured: true},
    {id: 106, taxon: {name: "Salix"}},
    {id: 1001, taxon: {name: "Not requested"}}
  ];

  async function launch({url = origin + "/", guest = false, offline = false} = {}) {
    const page = await browser.newPage({
      viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true, serviceWorkers: "block"
    });
    page.setDefaultTimeout(9000);
    page.on("pageerror", err => errors.push(String(err)));
    page.on("dialog", async dialog => {
      if (dialog.type() === "confirm") return dialog.accept();
      errors.push(dialog.message());
      await dialog.dismiss();
    });
    await page.route("**/*", async route => {
      const req = route.request(), target = new URL(req.url());
      if (!offline && target.origin === "https://api.inaturalist.org" &&
          target.pathname === "/v1/observations" && target.searchParams.has("id")) {
        return route.fulfill({json: {results: publicRows()}});
      }
      if (target.origin !== origin) return route.abort();
      if (target.pathname.startsWith("/.netlify/functions/")) {
        const fn = target.pathname.split("/").pop(), body = req.postDataJSON() || {};
        requests.push({fn, body});
        if (offline) return route.abort();
        if (fn === "wildlists") {
          try {
            const json = await handle(db, guest ? null : owner, body);
            return route.fulfill({json});
          } catch (err) {
            if (!err.statusCode) errors.push(err.message);
            return route.fulfill({status: err.statusCode || 500, json: {error: err.message}});
          }
        }
        if (fn === "create-quest") {
          if (rejectCreate) {
            rejectCreate = false;
            return route.fulfill({status: 422, json: {error: "Try again."}});
          }
          const recipe = normalizeQuestRecipe(body.recipe, {source: body.source});
          quest = {id: questId, recipe, title: body.title, source: body.source,
            reward_wildpoints: questReward(recipe, body.source), player_quests: []};
          return route.fulfill({json: {quest}});
        }
        if (fn === "accept-quest") {
          const accepted = {status: "active", player_id: owner, accepted_at: new Date().toISOString()};
          quest.player_quests = [accepted];
          return route.fulfill({json: {player_quest: accepted}});
        }
        if (fn === "set-active-quest") active = body.quest_id;
        const responses = {
          "get-bootstrap": {player: {id: guest ? other : owner}, state: {active_quest_id: guest ? null : active},
            player_session: guest ? {token: "guest"} : null, deferred: {quests: true, surveys: true}},
          "get-quests": {quests: !guest && quest ? [quest] : []},
          "get-surveys": {surveys: [], player_surveys: []}
        };
        return route.fulfill({json: responses[fn] || {}});
      }
      if (target.pathname === "/connection-check.json") {
        return offline ? route.abort() : route.fulfill({json: {gridwild: true}});
      }
      const file = path.resolve(appRoot, target.pathname.slice(1) +
        (target.pathname.endsWith("/") ? "index.html" : ""));
      if (!file.startsWith(appRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.abort();
      return route.fulfill({path: file});
    });
    const appLink = android && new URL(url).pathname === "/open/" ? url : null;
    await page.addInitScript(({owner, guest, offline, android, appLink}) => {
      if (android) window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {GridWildLinks: {addListener(name, callback) {
          if (name === "opened" && appLink) callback({url: appLink});
        }}}
      };
      if (!guest) {
        localStorage.setItem("gw_onboarded_v1", "1");
        localStorage.setItem("gwPlayerId", owner);
        localStorage.setItem("gwAccount", JSON.stringify({playerId: owner, username: "pilot"}));
        localStorage.setItem("gwAccountSession", JSON.stringify({token: "fixture", expiresAt: "2099-01-01T00:00:00Z"}));
      }
      Object.defineProperty(navigator, "onLine", {get: () => !offline});
      Object.defineProperty(navigator, "clipboard", {value: {writeText: async value => {window.copied = value;}}});
    }, {owner, guest, offline, android, appLink});
    await page.goto(appLink ? origin + "/" : url, {waitUntil: "domcontentloaded"});
    if (android) await page.waitForFunction(() => !!window.GridWildOfflineField);
    if (!offline) await page.waitForFunction(() => window.__gwState?.bootstrapReady);
    return page;
  }

  const first = await launch({guest: true, offline: true});
  await first.waitForSelector("#gwOnboardNext");
  await first.evaluate(() => {
    for (let n = 0; n < 8; n++) document.querySelector("#gwOnboardNext")?.click();
  });
  await first.click("#gwTourSkip");
  assert.ok(await first.isDisabled("#gwBeginQuest"));
  await first.click("#gwSkipBeginQuest");
  assert.equal(await first.locator(".gw-onboard-backdrop").count(), 0);
  assert.equal(await first.evaluate(() => localStorage.getItem("gw_onboarded_v1")), "1");
  const photo = await first.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
  const chooser = first.waitForEvent("filechooser");
  await first.click("#btnCamera");
  await (await chooser).setFiles({name: "leaf.png", mimeType: "image/png", buffer: Buffer.from(photo, "base64")});
  await first.click("#gwObsSaveBtn");
  await first.waitForSelector("#gwObsSaveBtn", {state: "detached"});
  await first.waitForFunction(() => window.GridWildDraftObservations.loadDrafts().some(
    row => row.status === "draft" && row.photos.length === 1
  ));
  await first.click("#btnQuest");
  await first.click("#gwResumeBeginnerQuest");
  await first.click("#gwSkipBeginQuest");
  await first.evaluate(() => {
    window.__gwStaticHeatLoaded = false;
    window.GridWildGrid.metadataRecordsForCells = async () => {throw new Error("Missing map");};
    window.GridWildWalkGoals.open();
  });
  await first.waitForSelector("[data-walk-retry]");
  assert.equal(await first.locator("[data-walk-start]").count(), 0);
  await first.evaluate(() => { window.GridWildGrid.metadataRecordsForCells = async () => new Map(); });
  await first.click("[data-walk-retry]");
  await first.waitForSelector("[data-walk-start]:disabled");
  await first.click("[data-walk-clue]");
  assert.ok(await first.evaluate(() => window.GridWildWalkGoals.current()?.start));
  const walkPhoto = first.waitForEvent("filechooser");
  await first.click("#btnCamera");
  await (await walkPhoto).setFiles({name:"second-leaf.png", mimeType:"image/png", buffer:Buffer.from(photo,"base64")});
  await first.click("#gwObsSaveBtn");
  await first.waitForSelector("#gwObsSaveBtn", {state:"detached"});
  await first.click("#btnQuest");
  await first.click("#sheetQuestBody [data-walk-open]");
  await first.locator(".gw-walk-results").getByText(/1 photo saved in 1 draft/).waitFor();
  await first.evaluate(() => {
    window.GridWildDraftStorage.owner = () => "player:another";
    window.dispatchEvent(new window.CustomEvent("gwAccountChanged"));
  });
  await first.waitForSelector(".gw-walk-dialog", {state:"detached"});
  assert.equal(await first.evaluate(() => window.GridWildWalkGoals.current()), null);
  assert.ok(!requests.some(r => r.fn === "create-quest"));
  await first.close();
  console.log("Offline tour exits to the map, allows a private photo draft and defers the beginner offer.");

  const page = await launch();
  await page.evaluate(() => document.querySelector("#btnQuest").click());
  await page.click("#gwGenerateQuestBtn");
  await page.selectOption("#gwQuestRange", "15min");
  await page.fill("#gwQuestQuantity", "6");
  await page.click("#gwQuestCreateBtn");
  assert.ok(!requests.some(r => r.fn === "create-quest"));
  await page.fill("#gwQuestQuantity", "2");
  await page.click("#gwQuestCreateBtn");
  await page.waitForSelector("#gwQuestCreateError");
  assert.equal(await page.inputValue("#gwQuestRange"), "15min");
  await page.click("#gwQuestCreateBtn");
  await page.waitForSelector("#gwQuestEmbarkBtn");
  assert.equal(quest.source, "manual");
  assert.equal(quest.reward_wildpoints, 0);
  assert.equal(quest.recipe.range, "15min");
  assert.equal(quest.recipe.quantity, 2);
  assert.equal(quest.recipe.target.radiusCells, 1);
  assert.ok(Number.isInteger(quest.recipe.target.ix));
  assert.match(await page.locator("[data-quest-status-id]").innerText(), /0 Wildpoints/);
  const {lng, lat} = quest.recipe.target;
  const evidence = {geojson: {coordinates: [lng, lat]}, time_observed_at: new Date().toISOString(),
    photos: [{}], positional_accuracy: 10};
  assert.doesNotThrow(() => assertObservationQualifiesForQuest(evidence, quest));
  assert.throws(() => assertObservationQualifiesForQuest(
    {...evidence, geojson: {coordinates: [lng, lat + 0.01]}}, quest
  ), /outside/);
  const distance = await page.evaluate(({lat,lng}) => window.map.distance(window.map.getCenter(), [lat,lng]), quest.recipe.target);
  assert.ok(Math.abs(distance - 1200) < 20, "walk estimate was " + distance);
  assert.equal(await page.evaluate(() => window.GridWildQuests.getVisibleQuests()[0]?.id), questId);
  assert.equal(await page.evaluate(() => window.GridWildQuests.loadQuests().length), 0);
  await page.reload({waitUntil: "domcontentloaded"});
  await page.waitForFunction(() => window.__gwState?.bootstrapReady);
  await page.evaluate(() => document.querySelector("#btnQuest").click());
  const questRow = page.locator('.gw-quest-row[data-quest-id="' + questId + '"]');
  await questRow.click();
  assert.equal(await questRow.count(), 1);
  await page.click("#gwQuestEmbarkBtn");
  await page.waitForFunction(id => window.GridWildQuestLayer.getActiveQuest()?.id === id, questId);
  assert.equal(active, questId);
  await page.reload({waitUntil: "domcontentloaded"});
  await page.waitForFunction(id => window.__gwState?.bootstrapReady &&
    window.GridWildQuests.getVisibleQuests().some(q => q.id === id && q.status === "active") &&
    window.GridWildQuestLayer.getActiveQuest()?.id === id, questId);
  console.log("Manual quest retries, saves a target, embarks and restores after reload.");

  const scenarios = await page.evaluate(async () => {
    const grid = window.GridWildGrid;
    const {ix, iy} = grid.latLngToCell([38.91,-77.04]);
    const {ne, sw} = grid.cellBounds(ix,iy);
    const patch = {id: "fixture", title: "Park", geometry: {rings: [
      [[.1,.1],[.9,.1],[.9,.9],[.1,.9]].map(([x,y]) => ({
        lat: sw.lat + (ne.lat - sw.lat) * y, lng: sw.lng + (ne.lng - sw.lng) * x
      }))
    ]}};
    window.__gwStaticHeatLoaded = false;
    window.__staticGridCounts = new Map([["unrelated", {count: 1}]]);
    window.__gwMetadataShardManifest = {shards: [{}]};
    const counts = {};
    for (const name of ["occupied", "empty", "unavailable"]) {
      grid.metadataRecordsForCells = async rows => {
        if (name === "unavailable") throw new Error("Fixture interrupted");
        return new Map(name === "empty" ? [] : rows.map(row => [row.key, {count: 5}]));
      };
      const result = await window.GridWildPatches.patchQuestTargetCells(patch);
      counts[name] = result.unavailable ? "retry" : result.cells.length;
    }
    let calls = 0;
    grid.metadataRecordsForCells = async () => {
      if (++calls > 1) throw new Error("Later batch failed");
      return new Map();
    };
    const cells = Array.from({length: 100}, (_, i) => ({ix: ix + i, iy, key: (ix + i) + "," + iy}));
    counts.partial = await window.GridWildPatches.cellsWithoutRecords(cells).then(() => "incorrect", () => "retry");
    window.__gwStaticHeatLoaded = true;
    counts.static = (await window.GridWildPatches.patchQuestTargetCells(patch)).cells.length;
    window.__gwStaticHeatLoaded = false;
    window.fixturePatch = patch;
    window.fixtureFill = window.GridWildPatches.startPatchFillQuest(patch);
    return counts;
  });
  assert.deepEqual(scenarios, {occupied: 0, empty: 1, unavailable: "retry",
    partial: "retry", static: 1});
  await page.waitForSelector("#gwQuestConfirmOkBtn");
  assert.equal(requests.filter(r => r.fn === "create-quest").length, 2);
  await page.evaluate(() => {
    window.GridWildGrid.metadataRecordsForCells = async () => new Map();
    window.GridWildQuests.startQuestFromRecipe = async recipe => recipe.target.cells;
  });
  await page.click("#gwQuestConfirmOkBtn");
  assert.equal((await page.evaluate(() => window.fixtureFill)).length, 1);
  await page.evaluate(() => {
    window.GridWildGrid.metadataRecordsForCells = async () => { throw new Error("Failed download"); };
    window.GridWildQuestTargetBuilder.open({source: "patch", patch: window.fixturePatch});
  });
  await page.selectOption("#gwQtbObserved", "unobserved");
  await page.waitForSelector("[data-gw-qtb-retry]:not([hidden])");
  assert.ok(await page.isDisabled("[data-gw-qtb-save]"));
  assert.ok(await page.isDisabled("[data-gw-qtb-save-start]"));
  await page.evaluate(() => { window.GridWildGrid.metadataRecordsForCells = async () => new Map(); });
  await page.click("[data-gw-qtb-retry]");
  await page.waitForSelector("[data-gw-qtb-save-start]:enabled");
  assert.equal(await page.innerText("[data-gw-qtb-count]"), "1");
  await page.click("[data-gw-qtb-save]");
  await page.waitForSelector("[data-gw-qtb-saved-id^=qtb_]");
  assert.equal(requests.filter(r => r.fn === "create-quest").length, 2);
  console.log("Patch distinguishes sparse, occupied, unavailable and complete static data.");
  await page.click(".gw-qtb-close");
  await page.evaluate(() => {
    window.GridWildGrid.metadataRecordsForCells = async () => new Map();
    window.GridWildPatches.openPatchQuestMenu(window.fixturePatch);
  });
  await page.waitForSelector('[data-gw-patch-quest-type="fill_grid"]');
  await page.click('[data-gw-patch-quest-type="short_walk"]');
  await page.waitForSelector("[data-walk-start]");
  assert.equal(await page.locator("[data-walk-legend] span").count(), 1);
  await page.close();

  active = null;
  quest = null;
  const walker = await launch();
  await walker.evaluate(() => {
    window.__gwStaticHeatLoaded = false;
    const month_counts = Array(12).fill(0);
    month_counts[new Date().getMonth()] = 6;
    window.GridWildGrid.metadataRecordsForCells = async cells => new Map([[cells[1].key, {
      count:6, last_observed:"2021-01-02", genera:[{genus_name:"Acer",served_rank:"genus",count:6,month_counts}]
    }]]);
  });
  await walker.locator("#gwHudInvestigateBtn").evaluate(button => button.click());
  await walker.click("#gwHerePanel [data-walk-open]");
  await walker.waitForSelector("[data-walk-guide]");
  assert.match(await walker.innerText("[data-walk-guide]"), /6 past \w+ records here/);
  assert.doesNotMatch(await walker.innerText("[data-walk-guide]"), /history/);
  assert.match(await walker.innerText("[data-walk-legend]"), /No mapped records/);
  assert.match(await walker.innerText("[data-walk-legend]"), /Last record .*2021/);
  await walker.click("[data-walk-swap]");
  assert.doesNotMatch(await walker.innerText("[data-walk-legend]"), /2021/);
  await walker.click("[data-walk-start]");
  await walker.waitForFunction(() => window.GridWildWalkGoals.current()?.questId);
  assert.equal(active, questId);
  assert.equal(quest.source, "manual");
  assert.equal(quest.reward_wildpoints, 0);
  assert.equal(quest.recipe.target.requiresUniqueCellProgress, true);
  assert.equal(new Set(quest.recipe.target.cells.map(c => c.key)).size, 3);
  const walk = await walker.evaluate(() => window.GridWildWalkGoals.current());
  assert.deepEqual(walk, {start: walk.start, genus: "Acer", target: 3, questId});
  const cell = quest.recipe.target.cells[0];
  const point = require("../js/gw-survey-grid").center(cell.ix, cell.iy);
  const photoEvidence = {...evidence, geojson:{coordinates:[point.lng,point.lat]},time_observed_at:new Date().toISOString()};
  assert.doesNotThrow(() => assertObservationQualifiesForQuest(photoEvidence,quest));
  assert.throws(() => assertObservationQualifiesForQuest({...photoEvidence,positional_accuracy:30},quest));
  quest.quest_evidence = [{player_id:owner,quest_id:questId,obs_id:"101",source:"inat_observation",
    status:"verified",verification_status:"verified",payload:{target_cell_key:cell.key}}];
  await walker.reload({waitUntil:"domcontentloaded"});
  await walker.waitForFunction(() => window.__gwState?.bootstrapReady && window.__gwState?.questDataLoaded);
  await walker.evaluate(({cell,point}) => {
    const observedAt = new Date().toISOString();
    window.GridWildDraftStorage.displayRows = () => [
      {id:"pending", observedAt, photos:[{id:"one"}], status:"draft", editorSavedAt: observedAt}
    ];
    window.GridWildSurveyProgress.coverageRecords = () => [{
      id:"101", ...point, accuracy:10, genus_name:"Acer", hasPhoto:true, observed_on:observedAt
    }];
    window.GridWildSurveyLayer.isJoined = () => true;
    window.GridWildSurveyDesigner.loadSurveys = () => [{
      id:"survey", name:"Oak survey", geometries:{boundary:[{gridCells:[[cell.ix,cell.iy]]}],assets:[point]}
    }];
  }, {cell,point});
  await walker.click("#btnQuest");
  await walker.click("#sheetQuestBody [data-walk-open]");
  const results = walker.locator(".gw-walk-results");
  await results.getByText(/1 survey square confirmed/).waitFor();
  assert.match(await results.innerText(), /1 photo saved in 1 draft/);
  assert.match(await results.innerText(), /1 of 3 target squares verified/);
  assert.match(await results.innerText(), /1 new in your saved history/);
  await walker.click("[data-walk-finish]");
  assert.ok(await walker.evaluate(() => window.GridWildWalkGoals.current().end));
  await walker.evaluate(owner => {
    window.GridWildDraftStorage.uploadReceipts = () => [{id:"pending",
      observedAt:new Date(window.GridWildWalkGoals.current().start).toISOString(),
      handoff:{gridwildPlayerId:owner, inatObservationId:102, inatUserId:300}}];
    window.dispatchEvent(new window.CustomEvent("gwDraftStorageChanged"));
  }, owner);
  await results.getByText("2 observations on iNaturalist.").waitFor();
  assert.doesNotMatch(await results.innerText(), /awaiting upload/);
  await walker.click("[data-walk-next]");
  await walker.locator(".gw-duo-backdrop").getByText("Red maple & American sycamore", {exact:true}).first().waitFor();
  await walker.close();
  console.log("Short walks use real quest targets, persist across reloads, update privately after upload and open a field lesson.");

  const author = await launch();
  await author.evaluate(() => {
    const list = window.GridWildPlaylists.savePlaylist({
      title: "Park trees", description: "secret location", sourceParty: {id: "not for publication"},
      snapshotObservations: [
        {id: "101", taxon: "private label", lat: 45, lng: -71},
        {id: "party:trip:1", source: "party", inat_observation_id: "102"},
        {id: "draft:local", source: "draft", photo_url: "data:image/private"},
        {id: "party:trip:2", source: "party"},
        {id: "103"}, {id: "104"}, {id: "105"}, {id: "106"}, {id: "107"}, {id: "101"}
      ]
    });
    window.GridWildPlaylists.openViewer(list.id);
  });
  await author.click("#gwWildlistCopyLinkBtn");
  await author.waitForSelector("#gwWildlistPublicTitle");
  assert.equal(await author.locator(".gw-wildlist-choices input").count(), 3);
  await author.uncheck('.gw-wildlist-choices input[value="106"]');
  assert.equal(requests.filter(r => r.fn === "wildlists").length, 0);
  await author.click("[data-dialog-primary]");
  await author.waitForFunction(() => window.copied);
  const link = await author.evaluate(() => window.copied);
  assert.match(link, /^https:\/\/www\.gridwild\.com\/open\/\?wildlist=[a-f0-9-]{36}$/);
  const token = new URL(link).searchParams.get("wildlist");
  const share = requests.find(r => r.fn === "wildlists").body;
  assert.deepEqual(share, {action: "share", title: "Park trees", ids: [101,102],
    player_id: owner, session_token: "fixture"});
  assert.deepEqual(await handle(db, owner, share), {token});
  assert.deepEqual(await handle(db, null, {action: "get", token}), {title: "Park trees", ids: [101,102]});
  assert.deepEqual(await handle(db, other, {action: "mine"}), {links: []});
  await assert.rejects(handle(db, other, {action: "revoke", token}), {statusCode: 404});

  const guest = await launch({url: link, guest: true});
  await guest.waitForSelector("#gwWildlistCloseBtn");
  assert.equal(await guest.locator(".gw-wildlist-slide-tile").count(), 2);
  assert.equal(await guest.locator("#gwWildlistDeleteBtn,#gwWildlistEditBtn,.gw-set-cover-btn,#gwWildlistCopyLinkBtn").count(), 0);
  assert.equal(await guest.evaluate(() => window.GridWildPlaylists.loadAll().length), 0);
  assert.equal(requests.filter(r => r.fn === "wildlists" && r.body.action === "get").length, 1);
  await guest.locator(".gw-wildlist-slide-tile").first().click();
  await guest.waitForSelector("#gwSlideNextBtn");
  assert.match(await guest.locator(".gw-playlist-backdrop").last().innerText(), /Quercus/);
  await guest.close();

  hideFirst = true;
  const changed = await launch({url: link, guest: true});
  await changed.waitForSelector("#gwWildlistCloseBtn");
  assert.equal(await changed.locator(".gw-wildlist-slide-tile").count(), 1);
  assert.match(await changed.locator(".gw-wildlist-slide-tile").innerText(), /Acer/);
  await changed.close();
  await author.click("#gwWildlistDeleteBtn");
  await author.evaluate(() => window.GridWildPlaylists.openLibrary());
  await author.click("#gwWildlistLinksBtn");
  await author.getByRole("button", {name: "Revoke"}).click();
  await author.getByText("Link revoked.").waitFor();
  const revoked = await launch({url: link, guest: true});
  await revoked.getByText(/unavailable or has been revoked/).waitFor();
  assert.equal(await revoked.locator(".gw-wildlist-slide-tile").count(), 0);
  assert.notEqual((await handle(db, owner, share)).token, token);
  assert.deepEqual(errors, []);
  console.log("Wildlists are selective, read-only, rechecked and revocable across devices.");
}

(async () => {
  const pg = new PGlite();
  let browser;
  try {
    const db = await setupDb(pg);
    browser = await chromium.launch({headless: true, executablePath: process.env.CHROME_PATH ||
      "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"});
    await run(browser, db);
  } finally {
    await browser?.close();
    await pg.close();
  }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
