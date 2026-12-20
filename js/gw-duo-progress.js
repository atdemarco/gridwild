// Best completed runs sync across devices. In-progress answers, badges and
// practice totals belong to this device and never become profile data.
(function () {
  const deviceKey = "gw_duo_classroom_progress_v1";
  function owner() {
    return window.GridWildAccount?.getAccount?.()?.playerId || "";
  }

  function create(defaults, lessons, notify) {
    let player,
      progress,
      pending,
      synced,
      status,
      volatile = false;
    const storageKey = () => (player ? deviceKey + ":player:" + player : deviceKey);
    function load() {
      const id = owner();
      if (progress && player === id) return progress;
      player = id;
      pending = null;
      synced = false;
      volatile = false;
      status = player ? "Saved on device" : "Guest · saved on device";
      let data = {};
      try {
        data = JSON.parse(localStorage.getItem(storageKey()) || "{}") || {};
      } catch {
        volatile = true;
      }
      progress = { ...defaults(), queue: {}, goals: {}, goalQueue: {}, ...data };
      return progress;
    }
    function save() {
      if (player !== owner()) return;
      try {
        localStorage.setItem(storageKey(), JSON.stringify(progress));
        volatile = false;
      } catch {
        volatile = true;
      }
    }

    function enqueue(lesson, variant, answers) {
      if (!player || owner() !== player) return;
      const correct = answers.filter((a) => a.correct).length;
      if (progress.completedLessons[lesson.id]?.bestCorrect > correct) return;
      progress.queue[lesson.id] = {
        lesson: lesson.id,
        variant,
        answers: answers.map((a) => a.choiceId)
      };
    }
    function setGoal(lesson, genus, active) {
      if (
        player !== owner() ||
        !lessons[lesson]?.pair?.genera.includes(genus) ||
        progress.completedLessons[lesson]?.bestCorrect !== lessons[lesson].items.length
      )
        return;
      if (active) progress.goals[genus] = lesson;
      else delete progress.goals[genus];
      if (player) progress.goalQueue[genus] = { lesson, genus, active };
      save();
    }

    function waiting() {
      return Object.keys(progress.queue).length + Object.keys(progress.goalQueue).length;
    }

    function sync() {
      if (!player || player !== owner()) return;
      if (pending) return pending;
      if (!window.GridWildAccount?.isSignedIn?.() || window.navigator?.onLine === false) {
        status = "Sync paused";
        notify();
        return;
      }
      const snapshot = progress;
      const runs = Object.values(progress.queue);
      const changes = Object.values(progress.goalQueue);
      const current = () => player === owner() && snapshot === progress;
      status = "Syncing…";
      pending = Promise.resolve()
        .then(async () => {
          if (!current()) return;
          const result = await window.GridWildAPI.syncClassroomProgress(player, runs, changes);
          if (!current()) return;
          if (!Array.isArray(result?.scores)) throw Error("Missing results");
          const acknowledged = new Set();
          for (const row of result.scores) {
            const id = row.lesson_id,
              lesson = lessons[id];
            if (
              !Object.hasOwn(lessons, id) ||
              lesson.items.length !== row.questions ||
              !Number.isInteger(row.correct) ||
              row.correct < 0 ||
              row.correct > row.questions
            )
              continue;
            acknowledged.add(id);
            const local = progress.completedLessons[id];
            if (!local || row.correct > local.bestCorrect) {
              progress.completedLessons[id] = {
                bestCorrect: row.correct,
                attempts: row.questions,
                completedAt: row.completed_at,
                missed: row.missed
              };
            }
          }
          for (const run of runs) {
            if (acknowledged.has(run.lesson) && progress.queue[run.lesson] === run)
              delete progress.queue[run.lesson];
          }
          let confirmed = runs.every((run) => acknowledged.has(run.lesson));
          if (result.goals && typeof result.goals === "object" && !Array.isArray(result.goals)) {
            const goals = {};
            for (const [genus, lesson] of Object.entries(result.goals)) {
              if (lessons[lesson]?.pair?.genera.includes(genus)) goals[genus] = lesson;
            }
            for (const change of changes) {
              const { genus, active } = change;
              if (progress.goalQueue[genus] !== change) continue;
              if (Object.hasOwn(goals, genus) === active) delete progress.goalQueue[genus];
              else confirmed = false;
            }
            // A tap during this request takes precedence over the returned snapshot.
            for (const { genus, lesson, active } of Object.values(progress.goalQueue)) {
              if (active) goals[genus] = lesson;
              else delete goals[genus];
            }
            progress.goals = goals;
          } else if (changes.length) confirmed = false;
          status = confirmed ? "Synced" : "Sync paused";
          synced = true;
          save();
        })
        .catch(() => {
          if (current()) status = "Sync paused";
        })
        .finally(() => {
          if (!current()) return;
          pending = null;
          if (status === "Synced" && waiting()) sync();
          else notify();
        });
      notify();
      return pending;
    }
    function info() {
      return {
        player,
        busy: !!pending,
        status: volatile ? "Device storage unavailable" : status,
        waiting: waiting()
      };
    }
    return { load, save, enqueue, sync, info, setGoal, hasSynced: () => synced };
  }
  window.GridWildDuoProgress = { create };
})();
