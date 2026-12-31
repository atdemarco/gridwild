const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const origin = "https://www.gridwild.com";
const id = "812ea2e1-6730-4173-9da9-171c820bc28a";
const token = "5821cac1-647a-446a-823d-522829cb4d51";
const root = origin + "/open/";
const party = root + "?party=" + id + "#invite=" + token;
const vista = root + "?vista=" + id + "&snapshot=1";
const wildlist = root + "?wildlist=" + token;
const survey = root + "?survey=survey_1762123240000_faa34";
const report = root + "?party_report=" + id;
const receipt = root + "#return=v1.iv.tag.sealed";
const tick = () => new Promise(resolve => setImmediate(resolve));
const read = file => fs.readFileSync(path.join(__dirname, file), "utf8");

function launch() {
  const calls = [], handlers = {};
  const add = (key, fn) => { handlers[key] = fn; };
  const bridge = { addListener: add, share: data => calls.push(["share", data.url]) };
  const window = {
    addEventListener: add, dispatchEvent: event => handlers[event.type]?.(), __gwState: {},
    Capacitor: { isNativePlatform: () => true, Plugins: { GridWildLinks: bridge } },
    GridWildVistas: { openLink: (...args) => calls.push(["vista", ...args]) },
    GridWildPlaylists: { openLink: value => calls.push(["wildlist", value]) },
    GridWildPartyInvites: { openLink: url => calls.push(["invite", url]) },
    GridWildQuests: { openLinkedSurvey: value => calls.push(["survey", value]) },
    GridWildINatAuth: { completeAndroidReturn: value => calls.push(["return", value]) },
    GridWildAPI: { getPlayerId: () => "test" },
    ensureGridWildPartyLoaded: async () => ({
      loadSharedPartyReport: async value => ({ id: value }),
      openStaticPartyReport: row => calls.push(["report", row.id])
    }),
    showGridWildToast: text => calls.push(["toast", text])
  };
  const document = { readyState: "loading", hidden: false, addEventListener: add };
  const context = vm.createContext({ window, document, location: { origin }, navigator: { onLine: true }, Event, URL, URLSearchParams });
  vm.runInContext(read("www/js/gw-links.js"), context);
  vm.runInContext(read("www/links.js"), context);
  return { calls, handlers, window, document, links: window.GridWildLinks };
}

test("Android verifies only the dedicated HTTPS path with the configured app identity", () => {
  const manifest = read("android/app/src/main/AndroidManifest.xml");
  assert.equal((manifest.match(/android:autoVerify="true"/g) || []).length, 1);
  assert.match(manifest, /android:scheme="https" android:host="www.gridwild.com" android:path="\/open\/"/);
  const [association] = JSON.parse(read("../.well-known/assetlinks.json"));
  assert.equal(association.target.package_name, require("./capacitor.config.json").appId);
  assert.match(association.target.sha256_cert_fingerprints[0], /^([A-F\d]{2}:){31}[A-F\d]{2}$/);
});

test("reject foreign, ambiguous, malformed and non-share links", async () => {
  const { links, window, calls } = launch();
  assert.equal(links.create("party", id, {invite: token}), party);
  assert.equal(links.create("vista", id, {snapshot:true}), vista);
  assert.equal(links.create("wildlist", token), wildlist);
  for (const value of [
    origin + "/", party.replace("/open/", "/"), party.replace("https", "http"),
    party.replace("www.", "bad."), party.replace("www.", "other@www."),
    party.replace(token, "bad"), party.replace("?party=", "?party=missing&party="),
    vista + "&survey=" + id, vista + "#invite=" + id, survey + "&redirect=bad", root + "?inat=connected",
    wildlist + "&snapshot=1", wildlist.replace(token, "wildlist_local"), wildlist + "#invite=" + id,
    root + "#return=bad", "javascript:void(0)", root + "?vista=" + "x".repeat(5000)
  ]) assert.equal(links.parse(value), null);
  assert.equal(await window.GridWildAndroidLinks.share({url:receipt}), false);
  assert.equal(calls.length, 0);
  for (const url of [party, vista, survey, report, wildlist])
    assert.equal(await window.GridWildAndroidLinks.share({url,title:"test"}), true);
  assert.deepEqual(calls.map(row => row[1]), [party, vista, survey, report, wildlist]);
});

test("cold launch waits for HUD, later taps route in place once without joining", async () => {
  const { window, document, handlers, calls } = launch();
  handlers.opened({url:party});
  document.readyState = "interactive";
  handlers.DOMContentLoaded();
  assert.equal(calls.length, 0);
  window.__gwState.bootstrapReady = true;
  await handlers.gwBootstrapReady();
  await handlers.gwBootstrapReady();
  assert.deepEqual(calls, [["invite",party]]);
  document.hidden = true;
  handlers.opened({url:vista});
  assert.equal(calls.length, 1);
  document.hidden = false;
  await handlers.visibilitychange();
  for (const url of [survey, report, receipt, vista.split("&")[0], wildlist]) {
    handlers.opened({url});
    await tick();
  }
  assert.deepEqual(calls.slice(1), [
    ["vista",id,true], ["survey","survey_1762123240000_faa34"], ["report",id],
    ["return","v1.iv.tag.sealed"], ["vista",id,false], ["wildlist",token]
  ]);
});

test("browser fallback keeps invitation fragment and snapshot, never sends OAuth receipt to the homepage", () => {
  const { window } = launch();
  const code = read("../open/index.html").split("<script>")[1].split("</script>")[0];
  for (const href of [party, vista, report, survey, receipt, wildlist]) {
    const location = new URL(href);
    let redirected;
    location.replace = target => { redirected = target; };
    const action = {};
    const document = { getElementById: name => name === "action" ? action : {} };
    const history = { replaceState(){} };
    vm.runInNewContext(code, { window, document, location, history });
    if (href === receipt) {
      assert.equal(redirected, undefined);
      assert.match(action.href, /package=com.gridwild.app;end$/);
    } else assert.equal(redirected, href.replace(root, "/"));
  }
});
