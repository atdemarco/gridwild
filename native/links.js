// Native 5. Route verified App Links through the same screens as browser links.
(function () {
  const bridge = window.Capacitor?.Plugins?.GridWildLinks;
  if (!bridge || !window.Capacitor.isNativePlatform?.()) return;
  const toast = message => window.showGridWildToast?.(message);
  const links = window.GridWildLinks;
  let pending, opening = false;

  async function open(link) {
    switch (link.kind) {
      case "return":
        return window.GridWildINatAuth.completeAndroidReturn(link.receipt);
      case "party":
        if (!window.GridWildPartyInvites?.openLink(links.create("party", link.id, link)))
          throw new Error("Party invitations are unavailable.");
        break;
      case "party_report": {
        const party = await window.ensureGridWildPartyLoaded();
        const owner = window.GridWildAPI.getPlayerId();
        const report = await party.loadSharedPartyReport(link.id);
        if (owner === window.GridWildAPI.getPlayerId()) party.openStaticPartyReport(report);
        break;
      }
      case "survey":
        return window.GridWildQuests.openLinkedSurvey(link.id);
      case "vista":
        return window.GridWildVistas.openLink(link.id, link.snapshot);
      case "wildlist":
        return window.GridWildPlaylists.openLink(link.id);
    }
  }

  async function drain() {
    if (opening || !pending || document.hidden || document.readyState === "loading") return;
    if (!window.__gwState?.bootstrapReady) {
      if (!navigator.onLine) toast("Connect to open your GridWild link.");
      return;
    }
    opening = true;
    const link = pending;
    pending = null;
    try {
      await open(link);
    } catch (error) {
      toast(link.kind === "return" ? error.message : "Could not open this GridWild link. Check your connection and access.");
    } finally {
      opening = false;
      if (pending) drain();
    }
  }
  window.GridWildAndroidLinks = {
    async share({ title, text, url }) {
      const link = links.parse(url);
      if (!link || link.kind === "return") return false;
      try {
        await bridge.share({ title, text: text || title, url });
        return true;
      } catch {
        toast("Could not open Android sharing. Try copying the link.");
        return false;
      }
    }
  };
  bridge.addListener("opened", ({ url }) => {
    const link = links.parse(url);
    if (!link) return toast("This GridWild link is invalid.");
    if (link.kind !== "return") window.dispatchEvent(new Event("gwSharedLinkOpened"));
    pending = link;
    drain();
  });
  document.addEventListener("DOMContentLoaded", drain);
  document.addEventListener("visibilitychange", drain);
  window.addEventListener("gwBootstrapReady", drain);
})();
