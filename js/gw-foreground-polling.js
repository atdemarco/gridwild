// Background tabs can keep firing timers long after the map has gone to sleep.
// Only periodic reads belong here. Uploads and user-initiated writes run separately.
(() => {
  const jobs = new Set();
  const visible = () => !document.hidden && navigator.onLine !== false;
  let suspended = !visible();
  const active = () => !suspended && visible();

  function stop(job) {
    if (job.timer != null) window.clearInterval(job.timer);
    job.timer = null;
  }

  function start(job) {
    if (!active() || job.timer != null) return;
    const timer = window.setInterval(() => {
      if (job.timer === timer && active()) return job.run();
    }, job.ms);
    job.timer = timer;
  }

  function every(ms, run, { catchUp = false, live } = {}) {
    const listener = live && window.GridWildLive?.watch(live, run);
    const job = { ms, run: listener ? listener.poll : run, catchUp, timer: null };
    jobs.add(job);
    start(job);
    return () => {
      listener?.cancel();
      stop(job);
      jobs.delete(job);
    };
  }

  function pause() {
    suspended = true;
    jobs.forEach(stop);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
  });
  window.addEventListener("pagehide", pause);
  window.addEventListener("offline", pause);
  // Connectivity coalesces wake, focus and reconnect and refreshes identity.
  // Inbox, presence and parties fetch their snapshots on this same event.
  window.addEventListener("gwBootstrapReady", () => {
    if (!suspended || !visible()) return;
    suspended = false;
    for (const job of jobs) {
      start(job);
      if (job.catchUp) job.run();
    }
  });

  window.GridWildPolling = { active, every };
})();
