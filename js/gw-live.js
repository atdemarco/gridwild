// One private, foreground-only signal channel. All content still comes from
// the normal signed-in readers. No offline state or write depends on delivery.
(() => {
  const watchers = new Set();
  const ROUTE_GAP_MS = 15000;
  const active = () => window.GridWildPolling?.active() === true;
  const player = () => window.GridWildAPI?.getPlayerId?.();
  const token = () => window.GridWildAPI?.getSessionToken?.();
  let feed = null;
  let generation = 0;
  let retryAt = 0;

  function close(retryMs = 0) {
    generation++;
    retryAt = retryMs ? Date.now() + retryMs : 0;
    const old = feed;
    feed = null;
    for (const job of watchers) job.reset();
    if (!old) return;
    clearTimeout(old.timeout);
    // Unsubscribe cancels channel rejoin timers. Don't let an old socket's
    // eventual close affect a replacement after a resume or account switch.
    old.client.removeAllChannels().catch(() => old.client.disconnect()).catch(() => {});
  }

  function healthy() {
    if (!feed) return false;
    if (!active() || feed.player !== player() || feed.token !== token() ||
        Date.now() >= feed.until || Date.now() - feed.alive > 75000) {
      close();
      return false;
    }
    return feed.ready && feed.client.isConnected();
  }

  function signal(kind) {
    if (healthy()) for (const job of watchers) job.signal(kind);
  }

  function connect(config, until) {
    close();
    const epoch = generation;
    const failed = () => { if (epoch === generation) close(60000); };
    try {
      const client = new window.GridWildRealtime.RealtimeClient(config.url + "/realtime/v1", {
        params: { apikey: config.key },
        heartbeatCallback(status) {
          if (epoch !== generation) return;
          if (status === "ok" && feed) feed.alive = Date.now();
          if (["timeout","error","disconnected"].includes(status)) failed();
        }
      });
      feed = { client, topic:config.topic, player:player(), token:token(), until,
        ready:false, alive:Date.now(), timeout:setTimeout(failed, 15000) };
      client.channel(config.topic, { config:{ private:true } })
        .on("broadcast", {event:"*"}, ({event}) => {
          if (epoch === generation && event !== "catchup") signal(event);
        })
        .subscribe(status => {
          if (epoch !== generation) return;
          if (status !== "SUBSCRIBED") return failed();
          clearTimeout(feed.timeout);
          feed.alive = Date.now();
          feed.ready = true;
          // A change can land between the initial fetch and joining.
          signal("catchup");
        });
    } catch { failed(); }
  }

  // Piggyback on an existing inbox refresh. A missing key, older endpoint,
  // blocked WebSocket or expired lease simply leaves regular polling in place.
  function request() {
    if (!window.GridWildRealtime?.RealtimeClient || !active() || !player() || !token()) return;
    if (healthy() && feed.until - Date.now() > 190000) return;
    if (Date.now() < retryAt || (feed && !feed.ready)) return;
    const epoch = generation, who = player(), session = token(), started = Date.now();
    return config => {
      if (generation !== epoch || !active() || who !== player() || session !== token()) return;
      if (!config || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.url) ||
          !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(config.key) || !/^gw-[0-9a-f-]{36}$/.test(config.topic) ||
          !Number.isInteger(config.ttl) || config.ttl > 300) return close(60000);
      const until = started + config.ttl * 1000 - 5000;
      if (until <= Date.now()) return close(60000);
      if (feed?.topic === config.topic && healthy()) feed.until = until;
      else connect(config, until);
    };
  }

  // Keep one trailing read when several writes land together. Ticks still
  // reconcile missed changes and immediately resume normal timing on loss.
  function watch({ signals, reconcileMs, gapMs = 1200 }, run) {
    let timer = null, due = 0, last = 0, changed = false;
    const readsRoutes = signals.includes("route");
    function schedule(at) {
      if (timer !== null) {
        if (due <= at) return;
        clearTimeout(timer);
      }
      due = at;
      timer = setTimeout(() => {
        timer = null;
        const force = changed;
        changed = false;
        if (!healthy()) return;
        last = Date.now();
        run(force);
      }, at - Date.now());
    }
    const job = {
      reset() { clearTimeout(timer); timer = null; due = last = 0; changed = false; },
      signal(kind) {
        if (kind !== "catchup" && !signals.includes(kind)) return;
        // Every walker can send a route hint. Read the latest batch for all
        // walkers together. A join, departure or block can bring it forward.
        const gap = kind === "route" ? Math.max(gapMs, ROUTE_GAP_MS) : gapMs;
        changed = true;
        schedule(Math.max(Date.now() + 220, last + gap));
      },
      poll() {
        const interval = typeof reconcileMs === "function" ? reconcileMs() : reconcileMs;
        if (healthy()) {
          const elapsed = Date.now() - last;
          if (timer !== null || elapsed < interval - 500) return;
          // A tick just before the route deadline should neither shorten
          // the gap nor skip another full polling interval.
          if (readsRoutes && elapsed < ROUTE_GAP_MS) return schedule(last + ROUTE_GAP_MS);
        }
        last = Date.now();
        return run(false);
      },
      cancel() { job.reset(); watchers.delete(job); }
    };
    watchers.add(job);
    return job;
  }

  for (const event of ["pagehide","offline","gwBootstrapUnavailable","gwAccountChanged"])
    window.addEventListener(event, () => close());
  document.addEventListener("visibilitychange", () => { if (document.hidden) close(); });
  window.GridWildLive = { request, watch, healthy };
})();
