// Isolated walk with a virtual clock. Count only requests made by these modules.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { CustomEvent, setImmediate } = globalThis;

function walk() {
  let time = Date.UTC(2026, 11, 28, 16), token = 0;
  const timers = new Map(), storage = new Map(), saved = [], events = new Map();
  const calls = { party: 0, route: 0, writes: 0, history: 0, nearby: 0, achievements: 0 };
  const state = { bootstrapReady: true, activePartyId: "walk" };
  const members = [{ party_id: "walk", player_id: "me" }];
  const api = {
    getPlayerId: () => "me",
    async getParty() {
      calls.party++;
      return { party: { id: "walk", status: "active" }, members };
    },
    async getPartyRoute() { calls.route++; return { route: saved.slice() }; },
    async getPartyHistory() { calls.history++; return { parties: [] }; },
    async getNearbyParties() { calls.nearby++; return { parties: [] }; },
    async upsertPlayerAchievements() { calls.achievements++; return { achievements: [] }; },
    async syncBackgroundPartyRoute(owner, id, points) {
      calls.writes++;
      const accepted = points.map(p => {
        const row = { id: String(p.time), party_id: id, player_id: owner, lat: p.lat,
          lng: p.lng, created_at: new Date(p.time).toISOString() };
        saved.push(row);
        return { id: row.id, time: p.time };
      });
      return { processed: points.length, through: points.at(-1).time, accepted };
    }
  };
  const document = {
    readyState: "loading", getElementById: () => null,
    addEventListener(name, cb) { events.set(name, cb); }
  };
  const window = {
    __gwState: state, GridWildAPI: api, GridWildOnline: { isReady: () => true },
    GridWildPolling: { active: () => !document.hidden },
    dispatchEvent() {}, addEventListener() {},
    setTimeout(cb, delay) {
      if (cb.name === "renderActivePartyHud") return;
      timers.set(++token, { cb, due: time + delay });
      return token;
    },
    clearTimeout(id) { timers.delete(id); }
  };
  const context = vm.createContext({
    window, document, navigator: { onLine: true }, console, CustomEvent,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [time])); }
      static now() { return time; }
    },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) }
  });
  for (const name of ["gw-party-live", "gw-party", "gw-achievements"]) {
    const path = "js/" + name + ".js";
    vm.runInContext(fs.readFileSync(path, "utf8"), context, { filename: path });
  }
  async function advance(ms) {
    time += ms;
    for (const [id, job] of [...timers]) {
      if (job.due > time) continue;
      timers.delete(id);
      job.cb();
      await new Promise(resolve => setImmediate(resolve));
    }
  }
  const poll = () => window.GridWildPartyLive.loadParty({ automatic: true });
  const fix = step => window.GridWildParty.recordPartyPosition(38 + step * 0.00009, -77, 4);
  return { calls, advance, state, window, document, events, saved, members, poll, fix, api };
}

test("52-minute solo walk keeps every accepted fix and avoids redundant downloads", async () => {
  const h = walk();
  for (let second = 0; second < 3120; second++) {
    if (second % 15 === 0) await h.poll();
    if (second % 8 === 0) h.fix(second / 8);
    if (second % 76 === 0 && second < 76 * 41) {
      for (let i = 0; i < 3; i++) {
        h.window.GridWildAchievements.evaluateCurrent({ source: "draft_observation_update" });
      }
    }
    await h.advance(1000);
  }
  await h.window.GridWildParty.flushPartyRouteOutbox({ partyId: "walk" });
  console.log("Simulated walk", h.calls, "saved points", h.saved.length);
  assert.equal(h.saved.length, 390);
  assert.equal(new Set(h.saved.map(p => p.id)).size, 390);
  assert.equal(h.state.partyRoute.length, 390);
  assert.equal(h.calls.party, 208);
  assert.equal(h.calls.nearby, 104);
  assert.equal(h.calls.route, 52);
  assert.equal(h.calls.history, 11);
  // Initial queue recovery can flush the first fix before the 30s deadline.
  assert.ok(h.calls.writes <= 99);
  assert.equal(h.calls.achievements, 0);
  h.window.GridWildAchievements.evaluateCurrent({ source: "recent_inat_update" });
  assert.equal(h.calls.achievements, 1);
});

test("joins, explicit refresh, account changes and background flush bypass solo delays", async () => {
  const h = walk();
  await h.poll();
  h.fix(0);
  await h.advance(8000);
  h.fix(1);
  assert.equal(h.calls.writes, 0);
  h.members.push({ party_id: "walk", player_id: "other" });
  await h.poll();
  assert.equal(h.calls.route, 2);
  assert.equal(h.state.partyRoute.length, 2);
  h.members.pop();
  await h.window.GridWildPartyLive.loadParty();
  assert.equal(h.calls.route, 3);
  h.document.visibilityState = "hidden";
  h.events.get("visibilitychange")();
  await h.advance(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.saved.length, 2);
  await h.advance(31000);
  assert.equal(h.calls.writes, 1);
  h.api.getPlayerId = () => "other";
  h.members[0].player_id = "other";
  h.api.getPartyRoute = async () => ({ route: [] });
  await h.poll();
  assert.equal(h.state.partyRoute.length, 0);
  assert.equal(h.calls.history, 2);
});

test("a late route download cannot roll back a confirmed batch", async () => {
  const h = walk();
  await h.poll();
  h.fix(0);
  let resolve;
  h.api.getPartyRoute = () => new Promise(done => { resolve = done; });
  const loading = h.window.GridWildPartyLive.loadParty();
  await new Promise(done => setImmediate(done));
  await h.window.GridWildParty.flushPartyRouteOutbox({ partyId: "walk" });
  resolve({ route: [] });
  await loading;
  assert.equal(h.state.partyRoute.length, 1);
  assert.equal(h.state.partyRoute[0].id, h.saved[0].id);
});
