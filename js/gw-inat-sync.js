// One foreground timer per tab. Reuse connectivity and account notifications,
// so sleeping phones never wake up to check the atlas.
(function () {
  const HOUR = 3600000;
  let timer,
    nextCheck = 0,
    job,
    account = "",
    error = "";
  const recent = window.GridWildRecentINat;
  const auth = window.GridWildINatAuth;
  const player = () => window.GridWildAPI?.getPlayerId?.();
  const online = () =>
    navigator.onLine !== false &&
    (!window.GridWildConnectivity || window.GridWildConnectivity.getState().status === "online");
  const notify = () => window.dispatchEvent(new CustomEvent("gwAtlasSyncChanged"));
  let loadingHistory = false;

  function schedule() {
    clearTimeout(timer);
    if (document.hidden || !online() || !account || job || loadingHistory) return;
    const saved = recent.getCache();
    const last = Date.parse(saved.refreshed_at) || 0;
    const due = Math.max(nextCheck, last > Date.now() ? 0 : last + HOUR);
    timer = setTimeout(() => run(true).catch(() => {}), Math.max(2000, due - Date.now()));
  }

  function accountChanged() {
    const user = auth.getUser();
    const key = user && player() ? JSON.stringify([player(), user.id]) : "";
    if (key !== account) {
      account = key;
      nextCheck = 0;
      error = "";
    }
    schedule();
    notify();
  }

  function run(automatic) {
    if (job) return job;
    const owner = account;
    clearTimeout(timer);
    error = "";
    job = Promise.resolve()
      .then(async () => {
        if (navigator.onLine === false) throw Error("Reconnect to sync your observations.");
        if (automatic && (!owner || !online() || document.hidden)) return;
        if (!auth.getUser()) await auth.refresh();
        if (owner && owner !== account) throw Error("The linked account changed.");
        if (!auth.getUser()) throw Error("Connect iNaturalist to sync your observations.");
        const result = await recent.refreshRecentObservations(undefined, { automatic });
        if (owner === account) nextCheck = Date.now() + HOUR;
        return result;
      })
      .catch((reason) => {
        if (owner === account) {
          error = "Sync paused";
          nextCheck = document.hidden || !online() ? 0 : Date.now() + 15 * 60000;
        }
        throw reason;
      })
      .finally(() => {
        job = null;
        schedule();
        notify();
      });
    notify();
    return job;
  }

  window.GridWildINatSync = {
    sync: () => run(false),
    async history() {
      if (loadingHistory || job) return;
      loadingHistory = true;
      clearTimeout(timer);
      notify();
      try {
        return await recent.getMoreObservations();
      } finally {
        loadingHistory = false;
        schedule();
        notify();
      }
    },
    state: () => ({ busy: !!job, gettingHistory: loadingHistory, error })
  };
  for (const event of ["gwINatAuthChanged", "gwAccountChanged"])
    window.addEventListener(event, accountChanged);
  for (const event of ["online", "offline"]) window.addEventListener(event, notify);
  for (const event of [
    "online",
    "offline",
    "gwConnectionChanged",
    "gwConnectionRestored",
    "pageshow"
  ])
    window.addEventListener(event, schedule);
  document.addEventListener("visibilitychange", schedule);
  recent.ready().then(accountChanged);
})();
