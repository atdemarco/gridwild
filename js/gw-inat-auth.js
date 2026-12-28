// js/gw-inat-auth.js
(function () {
  // A remembered username is not proof of a link for the current GridWild player.
  localStorage.removeItem("gw_inat_username");
  window.__gwUser = { username: "", profile: null };
  let connection = null;
  let pending = null;
  let generation = 0;
  const CONNECTION_TIMEOUT_MS = 15000;
  const API_TIMEOUT_MS = 30000;
  const PHOTO_TIMEOUT_MS = 60000;

  async function withDeadline(operation, { signal, timeoutMs, message }) {
    const controller = new AbortController();
    let rejectStopped;
    let timedOut = false;
    const timeoutError = new Error(message);
    timeoutError.code = "GRIDWILD_INAT_TIMEOUT";
    const stopped = new Promise((_, reject) => {
      rejectStopped = reject;
    });
    const abort = () => {
      const error =
        signal.reason || Object.assign(new Error("Request cancelled."), { name: "AbortError" });
      controller.abort(error);
      rejectStopped(error);
    };
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort(timeoutError);
      rejectStopped(timeoutError);
    }, timeoutMs);
    try {
      return await Promise.race([
        stopped,
        Promise.resolve().then(() => {
          if (controller.signal.aborted) throw controller.signal.reason;
          return operation(controller.signal);
        })
      ]);
    } catch (error) {
      throw timedOut ? timeoutError : error;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }

  // OAuth credentials stay on the server. API JWTs live only in memory.
  localStorage.removeItem("gw_inat_jwt_token");

  function credentials() {
    const playerId = window.GridWildAPI?.getPlayerId?.();
    const sessionToken = window.GridWildAPI?.getSessionToken?.();
    return playerId && sessionToken ? { player_id: playerId, session_token: sessionToken } : null;
  }

  function sameAccount(left, right) {
    return (
      !!left &&
      !!right &&
      left.player_id === right.player_id &&
      left.session_token === right.session_token
    );
  }

  function notify() {
    const login = connection?.user?.login || "";
    if (!login || window.__gwUser.username !== login) window.__gwUser.profile = null;
    window.__gwUser.username = login;
    window.dispatchEvent(new CustomEvent("gwINatAuthChanged"));
  }

  function clear() {
    connection = null;
    notify();
  }

  function liveConnection() {
    return (
      connection &&
      sameAccount(connection.owner, credentials()) &&
      Date.parse(connection.expires_at) > Date.now() + 60000
    );
  }

  async function request(name, owner = credentials()) {
    if (!owner) throw new Error("Log in to your GridWild account before connecting iNaturalist.");
    return withDeadline(
      async (signal) => {
        const response = await fetch(`/.netlify/functions/${name}`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(owner),
          signal
        });
        const data = await response.json();
        if (!response.ok) {
          const error = new Error(data.error || "Could not connect to iNaturalist.");
          error.status = response.status;
          throw error;
        }
        return data;
      },
      {
        timeoutMs: CONNECTION_TIMEOUT_MS,
        message: "The iNaturalist connection check timed out. Check your connection and try again."
      }
    );
  }

  function refresh(force = false) {
    if (!force && liveConnection()) return Promise.resolve(connection);
    if (pending) return pending;
    const owner = credentials();
    if (!owner) {
      clear();
      return Promise.resolve(null);
    }
    const version = generation;
    const operation = request("inat-token", owner)
      .then((data) => {
        if (version !== generation || !sameAccount(owner, credentials())) return null;
        connection = data.connected ? { ...data, owner } : null;
        notify();
        if (!connection) window.dispatchEvent(new CustomEvent("gwINatDisconnected"));
        return connection;
      })
      .catch((error) => {
        if (version === generation && [401, 403].includes(error.status)) clear();
        throw error;
      })
      .finally(() => {
        if (pending === operation) pending = null;
      });
    pending = operation;
    return operation;
  }

  async function connect() {
    if (!credentials()) {
      window.GridWildAccount?.openModal?.("login");
      throw new Error("Log in to GridWild, then choose Connect iNaturalist again.");
    }
    const android = window.GridWildAndroidLinks;
    const data = await request("inat-oauth-start", android
      ? { ...credentials(), return_to: "android" }
      : credentials());
    if (android && !new URL(data.authorize_url).searchParams.get("state")?.startsWith("android."))
      throw new Error("Android linking needs the GridWild website update. Please try again later.");
    window.location.assign(data.authorize_url);
  }

  async function completeAndroidReturn(receipt) {
    const owner = credentials();
    if (!owner || !window.GridWildAndroidLinks) throw new Error("Sign in and connect iNaturalist again.");
    await request("inat-oauth-callback", { ...owner, receipt });
    if (!sameAccount(owner, credentials())) return;
    // Ignore any pre-return token check still in flight.
    generation++;
    pending = null;
    const current = await refresh(true);
    if (current && sameAccount(owner, credentials()))
      window.showGridWildToast?.(`Connected to iNaturalist as @${current.user.login}.`);
  }

  async function disconnect() {
    const owner = credentials();
    await request("inat-disconnect", owner);
    if (sameAccount(owner, credentials())) {
      generation++;
      pending = null;
      clear();
      window.dispatchEvent(new CustomEvent("gwINatDisconnected"));
    }
  }

  async function getAPIToken() {
    const current = await refresh();
    if (!current?.api_token || !sameAccount(current.owner, credentials()))
      throw new Error("Connect iNaturalist before uploading observations.");
    return current.api_token;
  }

  async function apiFetch(url, options = {}) {
    // Authenticated calls are limited to the provider, even if a caller supplies a URL.
    const target = new URL(url);
    if (target.origin !== "https://api.inaturalist.org")
      throw new Error("Invalid iNaturalist API address.");
    return withDeadline(
      async (signal) => {
        const owner = credentials();
        let token = await getAPIToken();
        if (signal.aborted) throw signal.reason;
        if (!sameAccount(owner, credentials()))
          throw new Error("GridWild account changed. Please try again.");
        const send = async () => {
          const response = await fetch(url, {
            ...options,
            signal,
            headers: { ...options.headers, Authorization: `Bearer ${token}` }
          });
          // Keep the deadline active through the response body, not only its headers.
          if (response.clone) await response.clone().arrayBuffer();
          return response;
        };
        let response = await send();
        if (response.status === 401 && sameAccount(owner, credentials())) {
          await refresh(true);
          token = await getAPIToken();
          if (signal.aborted) throw signal.reason;
          if (!sameAccount(owner, credentials()))
            throw new Error("GridWild account changed. Please try again.");
          response = await send();
        }
        return response;
      },
      {
        signal: options.signal,
        timeoutMs:
          target.pathname === "/v1/observation_photos" && options.method === "POST"
            ? PHOTO_TIMEOUT_MS
            : API_TIMEOUT_MS,
        message: "iNaturalist did not respond in time. Check your connection and retry to resume."
      }
    );
  }

  window.GridWildINatAuth = {
    connect,
    completeAndroidReturn,
    disconnect,
    refresh,
    getAPIToken,
    apiFetch,
    getToken: () => (liveConnection() ? connection.api_token : ""),
    isConnected: () => !!liveConnection(),
    getUsername: () => (liveConnection() ? connection.user.login : ""),
    requireUsername(requested) {
      const username = this.getUsername();
      if (!username) throw new Error("Connect iNaturalist in Me to import your observations.");
      const expected = String(requested || "")
        .trim()
        .replace(/^@+/, "");
      if (expected && expected.toLowerCase() !== username.toLowerCase())
        throw new Error("Your iNaturalist account changed. Try again.");
      return username;
    },
    getUser: () => (liveConnection() ? connection.user : null),
    testToken: async () => {
      const current = await refresh(true);
      if (!current) throw new Error("Connect iNaturalist first.");
      return current.user;
    }
  };

  window.addEventListener("gwAccountChanged", () => {
    generation++;
    pending = null;
    clear();
    refresh().catch(() => {});
  });
  window.addEventListener("storage", (event) => {
    if (["gwAccountSession", "gwPlayerId"].includes(event.key) || event.key === null) {
      generation++;
      pending = null;
      clear();
      refresh().catch(() => {});
    }
  });
  window.addEventListener("focus", () => {
    // Connectivity already refreshes the link after restoring the account.
    if (!window.GridWildConnectivity) refresh().catch(() => {});
  });
  window.addEventListener("DOMContentLoaded", async () => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("inat");
    if (result) {
      params.delete("inat");
      const message = params.get("message");
      params.delete("message");
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${params.size ? `?${params}` : ""}${window.location.hash}`
      );
      if (result === "error")
        window.showGridWildToast?.(message || "Could not connect iNaturalist. Please try again.");
    }
    try {
      if (result === "connect") await connect();
      else {
        const current = await refresh();
        if (result === "connected" && current)
          window.showGridWildToast?.(`Connected to iNaturalist as @${current.user.login}.`);
      }
    } catch (error) {
      if (result) window.showGridWildToast?.(error.message);
    }
  });
})();
