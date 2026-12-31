// A first explicit photo save can start a private Field Party. No photo data is stored here.
(function () {
  const today = () => new Date().toDateString();
  const key = () => "gw_walk_prompt_v1:" + window.GridWildDraftStorage.owner();
  const live = window.GridWildPartyLive;
  const drafts = window.GridWildDraftObservations;
  const player = () => window.GridWildAPI.getPlayerId();
  const notify = (message) => window.showGridWildToast?.(message);
  const memory = new Map();
  let offering = null;

  function read() {
    const id = key();
    try {
      return memory.get(id) || JSON.parse(localStorage.getItem(id) || "null") || {};
    } catch {
      return {};
    }
  }

  function write(value) {
    const id = key();
    try {
      localStorage.setItem(id, JSON.stringify(value));
      memory.delete(id);
    } catch {
      memory.set(id, value);
      if (value.never) notify("GridWild can only remember this choice until you close the page.");
    }
  }

  function activeWalk(id) {
    if (!id) return null;
    const walk = read().walk;
    return walk?.partyId === id ? walk : null;
  }

  function hasParty() {
    return Boolean(live.getActivePartyId() || window.__gwState?.party?.id);
  }

  function hasRecap() {
    const walk = window.GridWildWalkGoals?.current();
    return !!walk && !walk.end;
  }

  function quiet(pref) {
    return pref.never || pref.dismissed === today();
  }

  function rememberFirst(event) {
    if (hasParty() || hasRecap() || offering) return;
    const pref = read();
    if (quiet(pref)) return;
    if (pref.pending?.day !== today() || !drafts.getDraft(pref.pending.draftId)?.photos?.length) {
      write({ ...pref, pending: { draftId: event.detail.draftId, day: today() } });
    }
    offer();
  }

  async function offer() {
    if (offering) return;
    const pref = read();
    const pending = pref.pending;
    if (!pending || quiet(pref)) return;
    if (hasParty() || hasRecap() || pending.day !== today()) {
      write({ ...pref, pending: null });
      return;
    }
    if (navigator.onLine === false || !window.GridWildOnline.isReady() || !player()) return;

    const controller = new AbortController();
    offering = controller;
    const owner = key();
    const creator = player();
    const valid = () =>
      !controller.signal.aborted &&
      owner === key() &&
      creator === player() &&
      pending.day === today() &&
      !hasParty() && !hasRecap();
    try {
      await drafts.ready();
      if (!valid()) return;
      if (!drafts.getDraft(pending.draftId)?.photos?.length) {
        write({ ...pref, pending: null });
        return;
      }

      // A different tab or device may have started a party while this phone was offline.
      const snapshot = await live.loadParty();
      if (!snapshot || snapshot.party || !valid() || quiet(read())) return;
      const choice = await window.GridWildQuests.openQuestConfirmDialog({
        title: "Remember this walk?",
        message:
          "Start a private Field Party of one. GridWild will include this observation and track your route and new finds for an hour. End it anytime.",
        checkboxLabel: "Never show this again",
        cancelLabel: "Not now",
        confirmLabel: "Start walk",
        signal: controller.signal
      });
      if (!valid()) return;
      const answered = { dismissed: today(), never: choice.checked };
      write(answered);
      if (!choice.confirmed) return;

      notify("Starting your private walk…");
      const party = await window.ensureGridWildPartyLoaded();
      if (!party || !valid()) return;
      const first = drafts.getDraft(pending.draftId);
      if (!first?.photos?.length) {
        notify("That observation is no longer available.");
        return;
      }
      const date = new Date().toLocaleDateString(undefined, {
        month: "short",
        day: "numeric"
      });
      await live.createDbPartyFromLegacyForm(
        { title: date + " walk", visibility: "private", durationMinutes: 60 },
        {
          walkStarterDraftId: first.id,
          canActivate: valid,
          onCreated({ id }) {
            write({ ...answered, walk: { partyId: id, draftId: first.id } });
          }
        }
      );
    } catch (error) {
      if (valid()) {
        console.warn("Could not start a walk:", error);
        notify("Couldn’t start a walk. Your observation is saved.");
      }
    } finally {
      if (offering === controller) offering = null;
    }
  }

  // Retry a missing first observation on the regular party refresh, never by creating another party.
  function syncFirst() {
    const id = live.getActivePartyId();
    const walk = activeWalk(id);
    if (!walk || window.__gwState?.party?.id !== id) return;
    if (window.__gwState.partyEvidence?.some((row) => row.draft_id === walk.draftId)) return;
    window.GridWildParty?.attachDraftToActiveParty(drafts.getDraft(walk.draftId));
  }

  function cancelOffer() {
    offering?.abort();
    offering = null;
  }

  function suppressDuringWalk() {
    if (!hasParty() && !hasRecap()) return;
    cancelOffer();
    const pref = read();
    if (pref.pending) write({ ...pref, pending: null });
  }

  window.GridWildWalkPrompt = { activeWalk };
  window.addEventListener("gwPhotoObservationSaved", rememberFirst);
  window.addEventListener("gwAccountChanged", cancelOffer);
  window.addEventListener("gwActivePartyChanged", suppressDuringWalk);
  window.addEventListener("gwWalkFocusChanged", suppressDuringWalk);
  window.addEventListener("storage", (event) => {
    if (
      event.key === "gwAccount" ||
      event.key === "gwPlayerId" ||
      (event.key === key() && quiet(read()))
    )
      cancelOffer();
  });
  window.addEventListener("gwBootstrapReady", () => (hasParty() || hasRecap() ? suppressDuringWalk() : offer()));
  window.addEventListener("gwConnectionRestored", offer);
  window.addEventListener("gwPartiesChanged", syncFirst);
})();
