// Connection checks, offline preparation, and recovery after mobile suspension.
(function () {
  const state = {
    status: navigator.onLine === false ? "offline" : "checking",
    offlineReady: false,
    preparing: false,
    updateAvailable: false,
    recovering: false,
    checkedAt: null
  };
  let run = null,
    timer,
    retryTimer,
    pillDelay,
    probe,
    registration,
    hiddenAt = 0,
    lastResume = 0,
    generation = 0;
  const visible = () => !document.hidden;
  const identity = () =>
    [window.GridWildAPI?.getPlayerId?.(), window.GridWildAPI?.getSessionToken?.()].join(":");
  const notify = () => {
    if (navigator.onLine === false) state.status = "offline";
    render();
    window.dispatchEvent(new CustomEvent("gwConnectionChanged", { detail: { ...state } }));
  };
  const messages = {
    checking: "Checking connection",
    online: "Connected",
    offline: "Offline",
    limited: "Connection interrupted",
    signin: "Sign in needed"
  };
  function render() {
    const label = document.getElementById("gwConnectionLabel"),
      button = document.getElementById("gwConnectionButton");
    if (!label || !button) return;
    const shown = state.status === "checking" && pillDelay != null ? "online" : state.status;
    if (label.textContent !== messages[shown]) label.textContent = messages[shown];
    button.dataset.connection = shown;
    button.title = `${messages[shown]} · ${state.offlineReady ? "Offline startup ready" : state.preparing ? "Preparing offline startup" : "Offline startup not ready"}. Tap for details.`;
    const panel = document.getElementById("gwConnectionDetails");
    if (!panel) return;
    document.getElementById("gwConnectionMessage").textContent =
      state.status === "online"
        ? "Connected to GridWild. Saved drafts can back up to your account."
        : state.status === "signin"
          ? "Your GridWild login needs renewal. Saved drafts remain on this device. Open Me to sign in."
          : state.status === "checking"
            ? "Checking GridWild and restoring the connection. Your drafts stay on this device."
            : "You can capture photos and save drafts on this device. Saved map areas work offline; other areas may be unavailable. Submissions, account backups, and quest claims need a connection.";
    document.getElementById("gwOfflineMessage").textContent = state.offlineReady
      ? "Ready to reopen offline on this device."
      : state.preparing
        ? "Preparing offline startup. Keep GridWild open until ready."
        : "Offline startup is not ready. Connect and tap Retry to prepare this device.";
    document.getElementById("gwConnectionUpdate").hidden = !state.updateAvailable;
    document.getElementById("gwConnectionRetry").disabled = state.recovering;
  }
  function localResume() {
    // Keep the editor's unsaved working copy; never reload the page on wake.
    try {
      window.resumeGridWildLocation?.();
    } catch (error) {
      console.warn("GPS resume failed", error);
    }
    try {
      if (typeof map !== "undefined") {
        map.invalidateSize({ pan: false });
        map.eachLayer((layer) => {
          if (layer.redraw) layer.redraw();
        });
      }
      window.GridWildOverviewMap?.syncFromMainMap?.();
    } catch (error) {
      console.warn("Map resume failed", error);
    }
    window.GridWildDraftStorage?.ready?.().catch(() => {});
  }
  async function check(reason = "retry") {
    if (!visible()) return false;
    if (run) return run;
    const epoch = generation,
      who = identity();
    run = (async () => {
      state.recovering = true;
      window.clearTimeout(retryTimer);
      if (navigator.onLine === false) {
        state.status = "offline";
        return false;
      }
      // Brief rechecks keep the last good pill. The details panel and sync
      // listeners still receive the real status, including immediate failures.
      if (state.status === "online" && reason !== "retry") {
        pillDelay = window.setTimeout(() => {
          pillDelay = null;
          if (state.status === "checking") render();
        }, 1000);
      }
      state.status = "checking";
      notify();
      probe = new AbortController();
      const deadline = window.setTimeout(() => probe?.abort(), 6000);
      try {
        const response = await fetch("/connection-check.json?check=" + Date.now(), {
          cache: "no-store",
          credentials: "omit",
          signal: probe.signal
        });
        const body = await response.json();
        if (!response.ok || body.gridwild !== true) throw new Error("GridWild unreachable");
        if (epoch !== generation || !visible()) return false;
        // A failed wake can leave the previous session marked ready. The next
        // successful check must still refresh it before foreground reads resume.
        const refreshSession =
          reason !== "connection-check" ||
          !window.GridWildOnline?.isReady?.() ||
          window.GridWildPolling?.active() === false;
        const data = refreshSession
          ? await window.startGridWildOnlineBootstrap?.({ force: true })
          : true;
        if (epoch !== generation || !visible() || (who !== identity() && who !== ":")) return false;
        const online = window.GridWildOnline?.state?.();
        state.status = data ? "online" : online?.lastError?.status === 401 ? "signin" : "limited";
        state.checkedAt = Date.now();
        if (data && refreshSession) {
          window.refreshGridWildAfterResumeBootstrap?.();
          await window.GridWildINatAuth?.refresh?.().catch(() => {});
          if (epoch !== generation || !visible()) return false;
          window.GridWildDraftBackup?.schedule?.(0);
          window.dispatchEvent(new CustomEvent("gwConnectionRestored", { detail: { reason } }));
        }
        return !!data;
      } catch {
        if (epoch === generation) state.status = navigator.onLine === false ? "offline" : "limited";
        return false;
      } finally {
        window.clearTimeout(deadline);
        probe = null;
      }
    })().finally(() => {
      window.clearTimeout(pillDelay);
      pillDelay = null;
      run = null;
      state.recovering = false;
      notify();
      if (epoch !== generation && visible()) schedule("account-change", 0);
      else if (visible() && navigator.onLine !== false && state.status !== "signin")
        retryTimer = window.setTimeout(
          () => check("connection-check"),
          state.status === "online" ? 120000 : 30000
        );
    });
    return run;
  }
  function schedule(reason, delay = 250) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => check(reason), delay);
  }
  function resume(reason) {
    if (!visible()) return;
    const now = Date.now();
    if (now - lastResume < 1500 && !hiddenAt) return;
    lastResume = now;
    localResume();
    hiddenAt = 0;
    schedule(reason);
    if (registration && navigator.onLine !== false) registration.update().catch(() => {});
    offlineStatus();
  }
  async function offlineStatus() {
    try {
      const worker = navigator.serviceWorker?.controller || registration?.active;
      if (!worker) return;
      const channel = new window.MessageChannel();
      const timeout = window.setTimeout(() => {
        channel.port1.close();
        state.offlineReady = false;
        notify();
      }, 3000);
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timeout);
        channel.port1.close();
        state.offlineReady = event.data?.ready === true;
        notify();
      };
      worker.postMessage({ type: "GRIDWILD_OFFLINE_STATUS" }, [channel.port2]);
    } catch {
      state.offlineReady = false;
      notify();
    }
  }
  async function prepareOffline() {
    // Capacitor ships the application with the binary. A website service
    // worker could replace the packaged scripts independently of the APK.
    if (window.Capacitor?.isNativePlatform?.()) {
      state.offlineReady = true;
      notify();
      return;
    }
    if (!navigator.serviceWorker || !window.isSecureContext) {
      notify();
      return;
    }
    try {
      registration = await navigator.serviceWorker.register("/gridwild-sw.js", {
        scope: "/",
        updateViaCache: "none"
      });
      const watch = (worker) => {
        if (!worker) return;
        state.preparing = worker.state !== "installed" && worker.state !== "activated";
        notify();
        worker.addEventListener("statechange", () => {
          state.preparing = ["installing", "activating"].includes(worker.state);
          state.updateAvailable = !!registration.waiting;
          offlineStatus();
          notify();
        });
      };
      watch(registration.installing);
      registration.addEventListener("updatefound", () => watch(registration.installing));
      state.updateAvailable = !!registration.waiting;
      await offlineStatus();
      notify();
    } catch {
      state.preparing = false;
      notify();
    }
  }
  document.getElementById("gwConnectionButton")?.addEventListener("click", () => {
    const panel = document.getElementById("gwConnectionDetails"),
      button = document.getElementById("gwConnectionButton");
    panel.hidden = !panel.hidden;
    if (!panel.hidden) offlineStatus();
    button.setAttribute("aria-expanded", String(!panel.hidden));
    render();
  });
  document.getElementById("gwConnectionClose")?.addEventListener("click", () => {
    document.getElementById("gwConnectionDetails").hidden = true;
    document.getElementById("gwConnectionButton").setAttribute("aria-expanded", "false");
    document.getElementById("gwConnectionButton").focus();
  });
  document.getElementById("gwConnectionRetry")?.addEventListener("click", () => {
    check();
    prepareOffline();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      window.clearTimeout(timer);
      window.clearTimeout(retryTimer);
      probe?.abort();
      window.pauseGridWildLocation?.();
    } else resume("wake");
  });
  document.addEventListener("resume", () => resume("resume"));
  window.addEventListener("pageshow", (event) => {
    if (event.persisted || hiddenAt) resume("pageshow");
  });
  window.addEventListener("focus", () => resume("focus"));
  window.addEventListener("online", () => schedule("reconnect", 0));
  window.addEventListener("offline", () => {
    probe?.abort();
    state.status = "offline";
    window.clearTimeout(retryTimer);
    notify();
  });
  window.addEventListener("gwAccountChanged", () => {
    generation++;
    probe?.abort();
    schedule("account-change", 0);
  });
  window.addEventListener("gwBootstrapRefreshRequested", () => schedule("account-refresh", 0));
  window.addEventListener("gwOnlineStateChanged", () => {
    const online = window.GridWildOnline?.state?.();
    if (navigator.onLine === false) state.status = "offline";
    else if (online?.degraded) {
      state.status = "limited";
      if (!run) schedule("api-retry", 30000);
    } else if (online?.lastError?.status === 401) state.status = "signin";
    notify();
  });
  navigator.serviceWorker?.addEventListener("controllerchange", () => {
    offlineStatus();
  });
  window.GridWildConnectivity = { check, resume, getState: () => ({ ...state }), prepareOffline };
  render();
  const start = () => {
    check("startup");
    prepareOffline();
  };
  // The account bootstrap is defined by a later script. A timer can fire while
  // the HTML parser is still waiting for that script on a cold connection.
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", () => window.setTimeout(start, 0), {
      once: true
    });
  else window.setTimeout(start, 0);
})();
