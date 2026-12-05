// js/gw-inat-auth.js
(function () {
  const USER_KEY = "gw_inat_username";
  let connection = null;
  let pending = null;
  let generation = 0;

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
    window.dispatchEvent(new CustomEvent("gwINatAuthChanged"));
  }

  function clear() {
    connection = null;
    localStorage.removeItem(USER_KEY);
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
    const response = await fetch(`/.netlify/functions/${name}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(owner)
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || "Could not connect to iNaturalist.");
      error.status = response.status;
      throw error;
    }
    return data;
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
        if (connection) {
          localStorage.setItem(USER_KEY, connection.user.login);
          window.__gwUser = window.__gwUser || {};
          window.__gwUser.username = connection.user.login;
        } else localStorage.removeItem(USER_KEY);
        notify();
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
    const data = await request("inat-oauth-start");
    window.location.assign(data.authorize_url);
  }

  async function disconnect() {
    const owner = credentials();
    await request("inat-disconnect", owner);
    if (sameAccount(owner, credentials())) {
      generation++;
      pending = null;
      clear();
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
    const owner = credentials();
    let token = await getAPIToken();
    if (!sameAccount(owner, credentials()))
      throw new Error("GridWild account changed. Please try again.");
    let response = await fetch(url, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${token}` }
    });
    if (response.status === 401 && sameAccount(owner, credentials())) {
      await refresh(true);
      token = await getAPIToken();
      if (!sameAccount(owner, credentials()))
        throw new Error("GridWild account changed. Please try again.");
      response = await fetch(url, {
        ...options,
        headers: { ...options.headers, Authorization: `Bearer ${token}` }
      });
    }
    return response;
  }

  window.GridWildINatAuth = {
    connect,
    disconnect,
    refresh,
    getAPIToken,
    apiFetch,
    getToken: () => (liveConnection() ? connection.api_token : ""),
    isConnected: () => !!liveConnection(),
    getUsername: () => (liveConnection() ? connection.user.login : ""),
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
    refresh().catch(() => {});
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
