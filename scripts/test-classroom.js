const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { lessons, courses } = require("../js/gw-duo-classroom");
const { scoreRuns, goalChanges } = require("../netlify/functions/classroom-progress");
const learning = require("../js/gw-field-learning");
const sample = lessons.field_Acer_Platanus;
const atlasWindow = {};
vm.runInNewContext(fs.readFileSync("js/gw-atlas-history.js", "utf8"), { window: atlasWindow });
const historyOf = atlasWindow.GridWildAtlasHistory.summarize;
const june = { index: 5, name: "June" };

test("all legacy and Field Guide lessons score from choices, not client counts", () => {
  assert.equal(Object.keys(lessons).length, 221);
  assert.equal(courses.track.lessons.length, 145);
  for (const lesson of Object.values(lessons)) {
    const variants = lesson.pair ? [1, 2, 3, 4, 5, 6] : [0];
    for (const variant of variants) {
      const items = lesson.pair ? courses.questions(lesson.pair, variant) : lesson.items;
      const answers = items.map((i) => i.answer);
      if (lesson.pair) {
        assert.equal(items.length, 3);
        assert.equal(new Set(answers).size, 2);
        assert.equal(items[0].choices.filter((c) => c.plate).length, 2);
      }
      const run = { lesson: lesson.id, variant, answers, correct: 0 };
      const [score] = scoreRuns([run]);
      assert.equal(score.correct, items.length);
      run.answers[0] = items[0].choices.find((c) => c.id !== items[0].answer).id;
      run.correct = items.length;
      assert.deepEqual(scoreRuns([run])[0].missed, [0]);
    }
  }
  const valid = { lesson: sample.id, variant: 3, answers: ["Acer", "Acer", "Platanus"] };
  for (const invalid of [
    [valid, valid],
    [{ ...valid, lesson: "constructor" }],
    [{ ...valid, variant: 10 }],
    [{ ...valid, answers: [] }],
    [{ ...valid, answers: ["Acer", "Acer", "invalid"] }]
  ]) {
    assert.throws(() => scoreRuns(invalid), /Invalid/);
  }
});

test("every illustrated genus has practice and can be chosen for a field goal", () => {
  const accounts = require("../js/gw-genus-accounts");
  const covered = new Set();
  for (const lesson of courses.track.lessons) {
    assert.equal(lessons[lesson.id].pair, lesson.pair);
    for (const genus of lesson.pair.genera) {
      covered.add(genus);
      const goal = { lesson: lesson.id, genus, active: true };
      assert.deepEqual(goalChanges([goal]), [{ lesson_id: lesson.id, genus, active: true }]);
    }
  }
  assert.deepEqual(covered, new Set(Object.keys(accounts)));
});

test("course status and seasonal context use the named genus and local observation month", () => {
  assert.equal(courses.status(sample, {}), "New");
  assert.equal(courses.status(sample, { [sample.id]: { bestCorrect: 0 } }), "Review");
  assert.equal(courses.status(sample, { [sample.id]: { bestCorrect: 3 } }), "Mastered");
  const found = historyOf([
    { gen: "Acer", d: "2023-12-02" },
    { genus_name: "Acer", observed_on: "2024-05-06" },
    { genus_name: "Platanus" },
    { gen: "Viburnum", r: "family" },
    { gen: "Unlisted", d: "2023-12-02" }
  ]);
  const done = {
    [sample.id]: { bestCorrect: 3 },
    field_Acer_Viburnum: { bestCorrect: 3 }
  };
  assert.deepEqual(courses.fieldSummary(found, done, 11), {
    total: 250, seen: 2, seasonal: 1, mastered: 2, both: 1
  });
  assert.equal(courses.fieldSummary(found, done, 0).seasonal, 0);
  assert.equal(courses.fieldSummary(found, {}, 0).mastered, 0);
  assert.equal(courses.fieldSummary(found, { [sample.id]: { bestCorrect: 2 } }, 0).both, 0);
  const html = learning.fieldRows(sample, found, {}, { index: 11, name: "December" }, true);
  assert.match(html, /2 sightings · 1 in December/);
  assert.match(html, /1 sighting · Date unknown/);
  assert.doesNotMatch(html, /data-gw-goal/);
});

test("local lessons use selected genera with explicit goals, both matches and seasonal records first", () => {
  const area = { month: 11, next: 0, seen: new Map(), byGenus: new Map() };
  assert.deepEqual(learning.recommendations(area, {}, {}), []);
  for (const [genus, count, when] of [
    ["Vicia", 1000, 11],
    ["Acer", 9, 11],
    ["Platanus", 7, 0],
    ["Viburnum", 80, null],
    ["Bombus", 70, null]
  ]) {
    area.byGenus.set(genus, { genus, count, when });
  }
  const picks = () => learning.recommendations(area, {}, { Bombus: "field_Apis_Bombus" });
  assert.equal(picks()[0].lesson.id, "field_Apis_Bombus");
  assert.deepEqual(
    picks()[0].local.map((e) => e.genus),
    ["Bombus"]
  );
  area.seen.set("Bombus", "2017-01-01");
  assert.equal(picks()[0].lesson.id, "field_Acer_Viburnum");
  area.byGenus.delete("Acer");
  assert.ok(picks()[0].lesson.pair.genera.includes("Vicia"));
  assert.equal(picks().length, 7);
  area.byGenus.delete("Vicia");
  assert.equal(picks()[0].lesson.id, sample.id);
  assert.equal(picks().length, 5);
});

test("one saved genus is discovered independently of the other, even in older history", () => {
  const seen = historyOf([{ genus_name: "Acer", observed_on: "2011-03-01" }]);
  const html = learning.fieldRows(sample, seen, {}, june, true);
  assert.match(html, /Acer<\/i> · 1 sighting · No June record/);
  assert.doesNotMatch(html, /data-gw-goal="Acer"/);
  assert.match(html, /data-gw-goal="Platanus"/);
  assert.doesNotMatch(learning.fieldRows(sample, seen, {}, june, false), /data-gw-goal/);
  assert.match(learning.savedGoals({ Acer: sample.id }, seen, String), /Found[\s\S]*Last seen 2011-03-01/);
});

test("pending and unavailable Atlas reads preserve goals without inferring absence", () => {
  const goals = { Acer: sample.id };
  for (const history of [null, { unavailable: true }]) {
    assert.equal(courses.fieldSummary(history, {}, 5), null);
    assert.doesNotMatch(
      learning.fieldRows(sample, history, goals, june, true),
      /No saved sighting|data-gw-goal/
    );
    const html = learning.savedGoals(goals, history, String);
    assert.match(html, /Goal · <i>Acer/);
    assert.doesNotMatch(html, /✓ Found|Find ·/);
    assert.match(html, /Remove field goal/);
  }
});

test("goals are restricted to lesson genera and contain no sightings", () => {
  const goal = { lesson: sample.id, genus: "Acer", active: true, lat: 23 };
  assert.deepEqual(goalChanges([goal]), [{ lesson_id: sample.id, genus: "Acer", active: true }]);
  for (const bad of [
    [goal, goal],
    [{ ...goal, lesson: "constructor" }],
    [{ ...goal, genus: "Quercus" }],
    [{ ...goal, active: "yes" }]
  ]) {
    assert.throws(() => goalChanges(bad), /Invalid/);
  }
});

function device(storage, sync) {
  let id = "";
  const window = {
    navigator: { onLine: true },
    GridWildAccount: { getAccount: () => ({ playerId: id }), isSignedIn: () => !!id },
    GridWildAPI: { syncClassroomProgress: sync }
  };
  vm.runInNewContext(fs.readFileSync("js/gw-duo-progress.js", "utf8"), {
    window,
    localStorage: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) }
  });
  const store = window.GridWildDuoProgress.create(
    () => ({ completedLessons: {} }),
    lessons,
    () => {}
  );
  return {
    store,
    window,
    login: (player) => {
      id = player;
      return store.load();
    }
  };
}

test("offline reload and account switching isolate guest, signed-in and pending runs", async () => {
  const storage = new Map([["gw_duo_classroom_progress_v1", JSON.stringify({ totalCorrect: 42 })]]);
  const server = new Map();
  const sync = async (id, runs) => {
    for (const score of scoreRuns(runs)) {
      if (!server.has(id) || server.get(id).correct < score.correct) server.set(id, score);
    }
    return { scores: server.has(id) ? [server.get(id)] : [] };
  };
  const a = device(storage, sync);
  assert.equal(a.login("").totalCorrect, 42);
  const progress = a.login("one");
  assert.equal(progress.totalCorrect, undefined);
  a.window.navigator.onLine = false;
  progress.completedLessons[sample.id] = { bestCorrect: 3 };
  a.store.enqueue(
    sample,
    3,
    courses.questions(sample.pair, 3).map((i) => ({ choiceId: i.answer, correct: true }))
  );
  a.store.save();
  await a.store.sync();
  assert.equal(server.size, 0);
  const reload = device(storage, sync);
  assert.equal(reload.login("two").completedLessons[sample.id], undefined);
  await reload.store.sync();
  assert.equal(server.size, 0);
  reload.login("one");
  assert.equal(reload.store.info().waiting, 1);
  await reload.store.sync();
  assert.equal(reload.store.info().waiting, 0);
  const other = device(new Map(), sync);
  const remote = other.login("one");
  await other.store.sync();
  assert.equal(courses.status(sample, remote.completedLessons), "Mastered");
  assert.equal(other.login("two").completedLessons[sample.id], undefined);
  assert.equal(a.login("").totalCorrect, 42);
});

test("offline goal edits sync between devices and stay separate across logins", async () => {
  const storage = new Map(),
    goals = {};
  const sync = async (id, runs, changes) => {
    assert.equal(id, "one");
    for (const change of changes) {
      if (change.active) goals[change.genus] = change.lesson;
      else delete goals[change.genus];
    }
    return { scores: [{ lesson_id: sample.id, correct: 3, questions: 3 }], goals: { ...goals } };
  };
  const a = device(storage, sync);
  const first = a.login("one");
  a.store.setGoal(sample.id, "Acer", true);
  assert.equal(a.store.info().waiting, 0);
  first.completedLessons[sample.id] = { bestCorrect: 3 };
  a.window.navigator.onLine = false;
  a.store.setGoal(sample.id, "Acer", true);
  await a.store.sync();
  assert.equal(a.store.info().waiting, 1);
  assert.equal(a.login("two").goals.Acer, undefined);
  const reload = device(storage, sync);
  reload.login("one");
  await reload.store.sync();
  assert.equal(reload.store.info().waiting, 0);
  const b = device(new Map(), sync);
  const remote = b.login("one");
  await b.store.sync();
  assert.equal(remote.goals.Acer, sample.id);
  b.store.setGoal(sample.id, "Acer", false);
  await b.store.sync();
  await reload.store.sync();
  assert.equal(reload.store.load().goals.Acer, undefined);
});

test("a late sync cannot reactivate a removed goal", async () => {
  let reply;
  const d = device(
    new Map(),
    () =>
      new Promise((resolve) => {
        reply = resolve;
      })
  );
  const data = d.login("one");
  data.completedLessons[sample.id] = { bestCorrect: 3 };
  d.store.setGoal(sample.id, "Acer", true);
  const sent = d.store.sync();
  await Promise.resolve();
  d.store.setGoal(sample.id, "Acer", false);
  d.window.navigator.onLine = false;
  reply({ scores: [], goals: { Acer: sample.id } });
  await sent;
  assert.equal(data.goals.Acer, undefined);
  assert.equal(d.store.info().waiting, 1);
});

test("unacknowledged scores survive until the next successful sync", async () => {
  let retry = false;
  const d = device(new Map(), async (id, runs) => ({ scores: retry ? scoreRuns(runs) : [] }));
  d.login("one");
  d.store.enqueue(
    sample,
    1,
    courses.questions(sample.pair, 1).map((i) => ({ choiceId: i.answer, correct: true }))
  );
  await d.store.sync();
  assert.equal(d.store.info().waiting, 1);
  assert.equal(d.store.info().status, "Sync paused");
  retry = true;
  await d.store.sync();
  assert.equal(d.store.info().waiting, 0);
});

test("delayed responses cannot change a new player or discard a newer queued result", async () => {
  let resolve;
  const d = device(
    new Map(),
    () =>
      new Promise((r) => {
        resolve = r;
      })
  );
  d.login("one");
  const old = d.store.sync();
  await Promise.resolve();
  const current = d.login("two");
  resolve({ scores: [{ lesson_id: sample.id, correct: 3, questions: 3 }] });
  await old;
  assert.equal(current.completedLessons[sample.id], undefined);
  const first = d.store.sync();
  await Promise.resolve();
  d.store.enqueue(
    sample,
    1,
    courses.questions(sample.pair, 1).map((i) => ({ choiceId: i.answer, correct: true }))
  );
  d.window.navigator.onLine = false;
  resolve({ scores: [] });
  await first;
  assert.equal(d.store.info().waiting, 1);
});
