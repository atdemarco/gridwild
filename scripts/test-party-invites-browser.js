/* global window, document */
// Phone-sized test of the real app shell. Fulfil every request locally and never send messages.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const player = "f4c3092d-ce7c-40d0-837c-9e80714498a2";
const party = "812ea2e1-6730-4173-9da9-171c820bc28a";
const token = "5821cac1-647a-446a-823d-522829cb4d51";
const friend = {
  player_id: "24c33ef5-7d96-495f-a160-292cb9ace646",
  username: "riverotter",
  friendship: "friends"
};
const naturalist = { inat_id: 55, login: "coastwalker" };
const origin = "http://localhost:8888";
const url = origin + "/?party=" + party + "#invite=" + token;
const shared = url.replace("/?", "/open/?");
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

async function withPhone(run) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (fs.existsSync(edge) ? edge : undefined),
    headless: true,
    args: ["--disable-background-networking"]
  });
  const calls = [],
    errors = [];
  let linked = false;
  const page = await browser.newPage({
    viewport: { width: 375, height: 720 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    permissions: []
  });
  page.setDefaultTimeout(6500);
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (name) =>
    process.env.GW_SCREENSHOTS
      ? page.screenshot({ path: ".netlify/invite-" + name + ".png" })
      : null;
  const click = (name) => page.getByRole("button", { name, exact: true }).last().click();
  const opened = {
    id: party,
    name: "Marsh walk",
    created_by: player,
    created_at: new Date().toISOString(),
    duration_minutes: 90,
    status: "active",
    visibility: "private",
    target: 20
  };
  const lookup = (action) => calls.filter((c) => c.action === action);

  async function respond(route) {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin !== origin) return route.abort();
    if (u.pathname.startsWith("/.netlify/functions/")) {
      const name = u.pathname.split("/").pop();
      const body = req.postDataJSON() || {};
      calls.push({ name, ...body });
      const base = {
        player: { id: player, display_name: "Field explorer", username: "explorer", level: 1 },
        player_session: { token: "guest", expires_at: "2099-01-01T00:00:00Z" },
        state: {},
        quests: [],
        surveys: [],
        player_surveys: [],
        player_inventory: [],
        player_equipment: {},
        player_achievements: [],
        identification_claims: [],
        niches: [],
        parties: [],
        members: [],
        messages: []
      };
      let json = base;
      if (name === "get-party" && body.party_id === party)
        json = {
          party: opened,
          members: [{ player_id: player, party_id: party, role: "leader" }],
          events: []
        };
      if (name === "inat-token")
        json = {
          connected: linked,
          api_token: "mock",
          user: { id: 32, login: "explorer" },
          expires_at: "2099-01-01T00:00:00Z"
        };
      if (name === "inat-oauth-start") {
        linked = true;
        json = { authorize_url: origin + "/?inat=connected" };
      }
      if (name === "gridwild-account-login" || name === "gridwild-account-signup")
        json = {
          player: base.player,
          account: { player_id: player, username: "explorer" },
          session: { token: "signed-in", expires_at: "2099-01-01T00:00:00Z" }
        };
      if (name === "party-social") {
        if (body.action === "preview" && body.invite_token !== token)
          return route.fulfill({
            status: 410,
            json: { error: "This invitation is no longer valid." }
          });
        json = {
          preview: { name: "Marsh walk", host: "Jules", count: 4, ends_at: Date.now() + 3600000 },
          link: { token, leader: true },
          rotate: { token: player, leader: true },
          preferences: { discoverable: body.discoverable ?? true },
          friends: { people: [friend] },
          recent: { people: [{ player_id: player, username: "dawn" }] },
          following: { people: [naturalist] },
          search: { people: [friend] },
          naturalists: { people: [naturalist, { ...friend, login: "otter", inat_id: 99 }] },
          message: { sent: true }
        }[body.action];
      }
      if (name === "create-player-interaction") json = { interaction: { status: "pending" } };
      return route.fulfill({ json });
    }
    const relative = u.pathname === "/" ? "index.html" : u.pathname === "/open/" ? "open/index.html" : u.pathname.slice(1);
    if (
      !/^(?:index\.html|open\/index\.html|favicon\.ico|manifest\.webmanifest|connection-check\.json|(?:js|css|vendor|assets|config)\/[\w./-]+)$/.test(
        relative
      ) ||
      relative.includes("..") ||
      !fs.existsSync(relative) ||
      !fs.statSync(relative).isFile()
    )
      return route.fulfill({ status: 404 });
    return route.fulfill({ path: path.resolve(relative) });
  }
  await page.route("**/*", respond);
  try {
    await run({ page, calls, lookup, click, shot });
    assert.deepEqual(errors, []);
  } catch (err) {
    await shot("error");
    console.log({
      errors,
      calls: calls.slice(-10).map((c) => [c.name, c.action]),
      ui: await page.locator(".gw-social, .gw-account-modal, [role=dialog]").allTextContents()
    });
    throw err;
  } finally {
    await page.close();
    await browser.close();
  }
}

test("Player Info confirms removal and switches back to Add friend",async()=>{
  await withPhone(async({page,click})=>{
    await page.goto(origin);
    await page.waitForFunction(()=>window.GridWildAvatarInspection && window.GridWildPlayerInteractions);
    await page.evaluate(({me,target})=>{
      window.GridWildAccount.isSignedIn=()=>true;
      window.GridWildAPI.getPlayerId=()=>me;
      window.GridWildAPI.getSessionToken=()=>"fixture";
      window.GridWildAPI.getPlayerInfo=async()=>({player:{id:target,display_name:"River"},
        friendship:"friends",request_id:"mutual"});
      window.GridWildAPI.respondPlayerInteraction=async(...args)=>{window.response=args;};
      window.GridWildAvatarInspection.openPlayer(target);
    },{me:player,target:friend.player_id});
    await click("Remove friend");
    assert.equal(await page.evaluate(()=>window.response),undefined);
    await click("Confirm removal");
    await page.getByRole("button",{name:"Add friend",exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.response),["mutual","dismiss"]);
  });
});

test("guest invite, signup return, QR, search, in-app and reviewed iNat invitations", async () => {
  await withPhone(async ({ page, calls, lookup, click, shot }) => {
    await page.goto(url);
    await page.getByText("Marsh walk", { exact: true }).first().waitFor();
    await shot("guest");
    assert.equal(
      calls.some((c) => c.name === "join-party"),
      false
    );
    await click("Join as guest");
    await page.locator("#gwPartyInviteBtn").waitFor();
    assert.equal(calls.find((c) => c.name === "join-party").invite_token, token);
    assert.equal(new URL(page.url()).searchParams.has("party"), false);
    await page.waitForSelector("img.gw-party-qr[src^='data:image/']");
    await click("+ Invite");
    await page.locator(".gw-social-person").first().waitFor();
    assert.equal(await page.getByText("iNat Following", { exact: true }).count(), 0);
    await page.locator(".gw-social input").fill("co");
    await page.locator(".gw-social-search button").click();
    await page
      .locator(".gw-social-person")
      .filter({ hasText: "@coastwalker" })
      .getByText("Invite")
      .click();
    await page
      .locator(".gw-social [role=status]")
      .getByText(/Link iNaturalist/)
      .waitFor();
    assert.equal(lookup("message").length, 0);
    await page.goto(url);
    await click("Create GridWild account");
    await page.locator("#gwAccountUsername").fill("explorer");
    await page.locator("#gwAccountPassword").fill("sample-only");
    await page.locator("#gwAccountSubmitBtn").click();
    await page
      .locator(".gw-social")
      .getByRole("button", { name: "Link iNaturalist", exact: true })
      .click();
    await page.waitForFunction(() => window.GridWildINatAuth?.isConnected());
    await page.locator(".gw-social").getByText("Marsh walk", { exact: true }).waitFor();
    assert.equal(lookup("preview").at(-1).invite_token, token);
    assert.equal(calls.filter((c) => c.name === "join-party").length, 1);
    await click("Join party");
    await page.waitForSelector("img.gw-party-qr[src^='data:image/']");
    await click("+ Invite");
    await page.locator(".gw-social-person").first().waitFor();
    await click("Recent");
    await click("+ Friend");
    await page.getByText("Friend request sent.", { exact: true }).waitFor();
    assert.equal(calls.filter((c) => c.type === "friend_request").length, 1);
    await click("iNat Following");
    await page.getByText("@coastwalker", { exact: true }).waitFor();
    await page.locator(".gw-social input").fill("ot");
    await page.locator(".gw-social-search button").click();
    await page.getByText("GridWild · iNat @otter", { exact: true }).waitFor();
    assert.equal(await page.locator(".gw-social-person").count(), 2);
    await shot("search");
    const row = (login) => page.locator(".gw-social-person").filter({ hasText: login });
    await row("@riverotter").getByText("Invite", { exact: true }).click();
    await row("@riverotter").getByText("Invited ✓", { exact: true }).waitFor();
    assert.equal(calls.find((c) => c.type === "party_invite").target_player_id, friend.player_id);
    await row("@coastwalker").getByText("Invite", { exact: true }).click();
    await page.locator(".gw-social textarea").waitFor();
    assert.equal(lookup("message").length, 0);
    assert.equal(await page.locator(".gw-social .gw-social-url").textContent(), shared);
    await shot("compose");
    await click("Back");
    assert.equal(lookup("message").length, 0);
    await row("@coastwalker").getByText("Invite", { exact: true }).click();
    await page.locator(".gw-social textarea").fill("Come join the walk!");
    await click("Send message");
    await page.getByText("Message sent to @coastwalker.").waitFor();
    assert.equal(lookup("message").length, 1);
    assert.equal(lookup("message")[0].confirmed, true);
    assert.equal(lookup("message")[0].note, "Come join the walk!");
    assert.equal(lookup("message")[0].reviewed_link, shared);
    assert.equal(lookup("message")[0].sender_inat_id, 32);
    await page.locator(".gw-social header button").click();
    // A missing encoder must never take the replacement link or copy action with it.
    await page.evaluate(() => {
      window.qrcode = undefined;
    });
    await click("Replace link");
    await click("Replace now");
    await page.waitForFunction(
      (id) => document.querySelector("[data-party-qr] .gw-social-url")?.textContent.endsWith(id),
      player
    );
    assert.equal(await page.locator("[data-party-qr] img").count(), 0);
    await page.locator("[data-party-qr] .gw-invite-copy").waitFor();
    await page.goto(shared.replace(token, player));
    await page.getByText("This invitation is no longer valid.").waitFor();
    await page.evaluate(() => window.GridWildAccount.openModal());
    await page.locator(".gw-social-privacy input").uncheck();
    await page.getByText("Saved", { exact: true }).last().waitFor();
    assert.equal(lookup("preferences").at(-1).discoverable, false);
  });
});

test("Android link on first launch offers Join, shares through the app and handles another tap in place", async () => {
  await withPhone(async ({ page, calls, click }) => {
    await page.addInitScript((link) => {
      window.testShares = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          GridWildLinks: {
            addListener(name, listener) {
              window.openTestLink = listener;
              listener({ url: link });
            },
            share(data) { window.testShares.push(data); }
          }
        }
      };
    }, shared);
    await page.route(origin + "/", async route => {
      const html = fs.readFileSync("index.html","utf8");
      await route.fulfill({ contentType:"text/html", body:html.replace(
        '<script src="js/mobilepanels.js">', '<script src="links.js"></script>\n$&'
      ) });
    });
    await page.route(origin + "/links.js", route => route.fulfill({ path: path.resolve("native/links.js") }));
    await page.goto(origin);
    await page.getByText("Marsh walk", { exact:true }).first().waitFor();
    await page.waitForTimeout(700);
    assert.equal(await page.locator(".gw-splash-card").count(), 0);
    assert.equal(calls.filter(c => c.name === "join-party").length, 0);
    await click("Join as guest");
    await click("Share invitation");
    await page.waitForFunction(() => window.testShares.length === 1);
    assert.equal(await page.evaluate(() => window.testShares[0].url), shared);
    await page.evaluate(link => window.openTestLink({url:link}), shared.replace(token, player));
    await page.getByText("This invitation is no longer valid.").waitFor();
    assert.equal(calls.filter(c => c.name === "join-party").length, 1);
    assert.equal(page.url(), origin + "/");
  });
});

test("first saved photo starts a private walk without collecting old drafts", async () => {
  await withPhone(async ({ page, click, shot }) => {
    const starts = [],
      evidence = [];
    let walk = null,
      attempts = 0;
    await page.route("**/.netlify/functions/create-party", async (route) => {
      const body = route.request().postDataJSON();
      starts.push(body);
      walk = {
        id: party,
        status: "active",
        created_by: player,
        created_at: await page.evaluate(() => new Date().toISOString()),
        name: body.name,
        visibility: body.visibility,
        duration_minutes: body.duration_minutes
      };
      await route.fulfill({ json: { party: walk } });
    });
    await page.route("**/.netlify/functions/get-party", (route) =>
      route.fulfill({
        json: {
          party: walk,
          evidence,
          members: walk ? [{ player_id: player, party_id: walk.id, role: "leader" }] : [],
          events: []
        }
      })
    );
    await page.route("**/.netlify/functions/add-party-evidence", (route) => {
      const row = { ...route.request().postDataJSON(), status: "counted" };
      if (++attempts === 1)
        return route.fulfill({ status: 503, json: { error: "Temporary outage" } });
      evidence.push(row);
      return route.fulfill({ json: { evidence: row } });
    });
    await page.goto(origin);
    await page.waitForFunction(() => window.__gwState?.bootstrapReady);
    await page.locator("#gwOnboardSkip").click();
    async function save(id) {
      await page.evaluate(async (id) => {
        const time = new Date().toISOString();
        const dataUrl = document.createElement("canvas").toDataURL();
        await window.GridWildDraftObservations.upsertDraft({
          id,
          status: "draft",
          editorSavedAt: null,
          createdAt: time,
          observedAt: time,
          location: { lat: 38.9, lng: -77, accuracyMeters: 8, source: "gps" },
          suggestedId: { kingdom: "Plantae", iconicTaxon: "Plantae" },
          primaryPhotoId: id,
          photos: [{ id, name: "leaf.png", dataUrl }],
          handoff: {}
        });
        await window.GridWildObservationEditor.open(id);
      }, id);
      assert.equal(await page.locator(".gw-quest-confirm-backdrop").count(), 0);
      await page.locator("#gwObsSaveBtn").click();
      await page.locator("#gwObsEditorCard").waitFor({ state: "detached" });
    }
    const prompt = page.getByRole("dialog", { name: "Remember this walk?" });
    await save("old");
    await prompt.waitFor();
    await shot("walk");
    await click("Not now");
    await save("same-day");
    assert.equal(await prompt.count(), 0);
    assert.equal(starts.length, 0);
    await page.clock.setFixedTime(new Date(Date.now() + 86400000));
    await save("starter");
    await prompt.waitFor();
    await prompt.getByRole("checkbox").check();
    await page.clock.setFixedTime(new Date(Date.now() + 86405000));
    await click("Start walk");
    await page.getByText(/will retry adding your observation/).waitFor();
    // A 503 pauses all online gameplay until connectivity and player state are restored.
    await page.evaluate(() => window.GridWildConnectivity.check("reconnect"));
    await page
      .locator("#gwActivePartyHud")
      .getByText(/1\/10 counted/)
      .waitFor();
    assert.equal(starts.length, 1);
    assert.equal(starts[0].visibility, "private");
    assert.equal(starts[0].walk_starter_draft_id, "starter");
    assert.equal(starts[0].duration_minutes, 60);
    assert.equal(evidence[0].party_id, party);
    assert.equal(attempts, 2);
    assert.equal(evidence[0].iconic_taxon, "Plantae");
    await page.clock.setFixedTime(new Date(Date.now() + 86410000));
    await save("next");
    await page
      .locator("#gwActivePartyHud")
      .getByText(/2\/10 counted/)
      .waitFor();
    assert.deepEqual(
      evidence.map((row) => row.draft_id),
      ["starter", "next"]
    );
    assert.equal(await prompt.count(), 0);
    walk = null;
    await page.evaluate(() => window.GridWildPartyLive.setActivePartyId(null));
    await page.clock.setFixedTime(new Date(Date.now() + 172800000));
    await save("later");
    assert.equal(await prompt.count(), 0);
    assert.equal(starts.length, 1);
  });
});

test("Start Now leaves older drafts and uploads out of a normal party", async () => {
  await withPhone(async ({ page }) => {
    const evidence = [];
    let active = null;
    await page.route("**/.netlify/functions/create-party", async (route) => {
      const body = route.request().postDataJSON();
      assert.equal(body.walk_starter_draft_id, undefined);
      active = {
        id: party,
        created_by: player,
        name: body.name,
        status: "active",
        created_at: new Date().toISOString(),
        visibility: body.visibility,
        target: 10
      };
      await route.fulfill({ json: { party: active } });
    });
    await page.route("**/.netlify/functions/get-party", (route) =>
      route.fulfill({
        json: {
          party: active,
          evidence,
          members: active ? [{ player_id: player, party_id: active.id, role: "leader" }] : [],
          events: []
        }
      })
    );
    await page.route("**/.netlify/functions/add-party-evidence", (route) => {
      const row = { ...route.request().postDataJSON(), status: "counted" };
      evidence.push(row);
      return route.fulfill({ json: { evidence: row } });
    });
    await page.goto(origin);
    await page.waitForFunction(() => window.__gwState?.bootstrapReady);
    await page.locator("#gwOnboardSkip").click();
    await page.evaluate(async () => {
      const time = new Date(Date.now() - 60000).toISOString();
      const dataUrl = document.createElement("canvas").toDataURL();
      await window.GridWildDraftObservations.upsertDraft({
        id: "old",
        status: "draft",
        createdAt: time,
        observedAt: time,
        editorSavedAt: time,
        photos: [{ id: "old", name: "old.png", dataUrl }]
      });
      const module = await window.ensureGridWildPartyLoaded();
      module.openPartyCreateModal("live");
    });
    await page.locator("#gwPartyTitleInput").fill("Park survey");
    await page.locator("#gwPartyCreateBtn").click();
    const hud = page.locator("#gwActivePartyHud");
    await hud.getByText(/0\/10 counted/).waitFor();
    const statuses = await page.evaluate(async (start) => {
      const store = window.GridWildDraftObservations;
      const old = store.getDraft("old");
      const before = new Date(Date.parse(start) - 1).toISOString();
      const current = {
        ...old,
        id: "current",
        createdAt: start,
        observedAt: start,
        editorSavedAt: start,
        _storageRevision: 0
      };
      const uploaded = {
        ...old,
        status: "uploaded",
        handoff: { inatObservationId: 99 },
        editorSavedAt: start
      };
      const edited = { ...current, id: "edited", createdAt: before };
      const backdated = { ...current, id: "backdated", observedAt: before };
      const rows = [uploaded, edited, backdated, current];
      const statuses = rows.map((row) => window.GridWildParty.getDraftPartyMatchStatus(row).status);
      for (const row of rows) await store.upsertDraft(row);
      return statuses;
    }, active.created_at);
    assert.deepEqual(statuses, ["blocked", "blocked", "blocked", "will_count"]);
    await hud.getByText(/1\/10 counted/).waitFor();
    assert.deepEqual(
      evidence.map((row) => row.draft_id),
      ["current"]
    );
    assert.equal(evidence[0].draft_created_at, active.created_at);
    assert.equal(evidence[0].observed_at, active.created_at);
  });
});
