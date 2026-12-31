// One URL format for the browser fallback, Android intents, QR codes and mail.
(function () {
  const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
  const kinds = ["party", "party_report", "survey", "vista", "wildlist"];
  function create(kind, id, options = {}) {
    if (!kinds.includes(kind)) throw new Error("Unsupported GridWild link.");
    const url = new URL("/open/", location.origin);
    url.searchParams.set(kind, id);
    if (kind === "vista" && options.snapshot) url.searchParams.set("snapshot", "1");
    if (kind === "party" && options.invite) url.hash = "invite=" + options.invite;
    return url.href;
  }

  function parse(value) {
    let url;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.origin !== location.origin || url.pathname !== "/open/" ||
        url.username || url.password || url.href.length > 4096) return null;
    const params = url.searchParams;
    const hash = new URLSearchParams(url.hash.slice(1));
    if (!params.size && hash.size === 1 && /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/.test(hash.get("return")))
      return { kind: "return", receipt: hash.get("return") };
    const kind = kinds.find(key => params.has(key));
    if (!kind) return null;
    const id = params.get(kind);
    if (!uuid.test(id) && !(kind === "survey" && /^survey_[\w-]{1,120}$/.test(id))) return null;
    const snapshot = kind === "vista" && params.get("snapshot") === "1";
    if (params.size !== (snapshot ? 2 : 1)) return null;
    if (url.hash && (kind !== "party" || hash.size !== 1 || !uuid.test(hash.get("invite"))))
      return null;
    return { kind, id, snapshot, invite: hash.get("invite") };
  }
  window.GridWildLinks = { create, parse };
})();
