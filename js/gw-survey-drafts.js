// One pending snapshot per player and survey. Never expose it to the HUD or sharing APIs.
(function () {
  const prefix = "gw_survey_draft_v2:";
  const owner = () => window.GridWildAPI?.getPlayerId?.() || null;
  const scope = (id) => prefix + (id ? "player:" + encodeURIComponent(id) : "device") + ":";
  const key = (who, id) => scope(who) + encodeURIComponent(id);

  function read(id) {
    const who = owner();
    const raw = localStorage.getItem(key(who, id));
    if (!raw) return null;
    const item = JSON.parse(raw);
    if (item.owner !== who || item.draft?.id !== id || !item.revision)
      throw Error("Cannot read this local survey draft.");
    return item;
  }

  function list() {
    const rows = [];
    try {
      const start = scope(owner());
      for (let i = 0; i < localStorage.length; i++) {
        const name = localStorage.key(i);
        if (!name?.startsWith(start)) continue;
        try {
          const item = read(decodeURIComponent(name.slice(start.length)));
          if (item) rows.push(item);
        } catch {
          // Keep unreadable records intact. A damaged entry must not hide the others.
        }
      }
    } catch {
      // Some browsers restrict local storage.
    }
    return rows.sort((a, b) => b.savedAt - a.savedAt);
  }

  function begin(base = null, local = null) {
    return { owner: owner(), base, revision: local?.revision ?? null, saving: false };
  }

  function stage(session, draft) {
    if (session.owner !== owner()) throw Error("Account changed. Reopen this survey.");
    const prior = read(draft.id);
    if ((prior?.revision ?? null) !== session.revision)
      throw Error(
        "A different local version exists. Reopen it in Survey Explorer or save a private copy."
      );
    // Preserve the exact payload for idempotent retries after a lost acknowledgement.
    if (
      prior &&
      JSON.stringify({ ...draft, updatedAt: prior.draft.updatedAt }) === JSON.stringify(prior.draft)
    )
      draft = prior.draft;
    const item = {
      owner: session.owner,
      base: session.base,
      draft,
      savedAt: Date.now(),
      revision: window.crypto.randomUUID()
    };
    localStorage.setItem(key(item.owner, draft.id), JSON.stringify(item));
    session.revision = item.revision;
    return item;
  }

  function discard(item) {
    if (!item || item.owner !== owner() || read(item.draft.id)?.revision !== item.revision)
      return false;
    localStorage.removeItem(key(item.owner, item.draft.id));
    return true;
  }
  window.GridWildSurveyDrafts = { owner, begin, read, list, stage, discard };
})();
