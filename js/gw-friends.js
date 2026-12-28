// Use the existing interaction inbox for both sides of a mutual friendship.
(function () {
  if (!window.GridWildSocialFeatures?.friends) return;

  async function request(id, update) {
    const { interaction } = await window.GridWildAPI.createPlayerInteraction({
      type: "friend_request",
      target_player_id: id
    });
    update?.(interaction.status === "accepted" ? "friends" :
      interaction.recipient_player_id === window.GridWildAPI.getPlayerId() ? "received" : "sent", interaction.id);
    if (interaction.status === "accepted") return "You’re already friends.";
    if (interaction.recipient_player_id === window.GridWildAPI.getPlayerId())
      return "Check your inbox to accept their friend request.";
    return "Friend request sent.";
  }

  function action(person, refresh, notify, profile = false) {
    if (!person.player_id || !window.GridWildAccount?.isSignedIn()) return null;
    const button = document.createElement("button");
    button.type = "button";
    button.className = profile ? "gw-player-action-btn" : "gw-social-minor";
    const viewer = window.GridWildAPI.getPlayerId();
    const state = person.friendship;
    button.textContent = profile
      ? { friends: "Remove friend", sent: "Cancel request", received: "Accept friend" }[state] || "Add friend"
      : { friends: "Friends ✓", sent: "Requested ✓", received: "Accept friend" }[state] || "+ Friend";
    button.onclick = async () => {
      const removing = state === "friends" || state === "sent";
      if (viewer !== window.GridWildAPI.getPlayerId()) return;
      if (removing && !button.dataset.confirm) {
        button.dataset.confirm = "yes";
        button.textContent = profile ? (state === "friends" ? "Confirm removal" : "Confirm cancel")
          : state === "friends" ? "Remove friend?" : "Cancel request?";
        return;
      }
      button.disabled = true;
      try {
        if (state) {
          await window.GridWildAPI.respondPlayerInteraction(
            person.request_id,
            removing ? "dismiss" : "accept"
          );
          if (viewer !== window.GridWildAPI.getPlayerId()) return;
          await refresh(removing ? null : "friends", removing ? null : person.request_id);
          window.GridWildPlayerInteractions?.refresh({ quiet: true });
        } else {
          let next;
          const message = await request(person.player_id, (...args) => { next = args; });
          if (viewer !== window.GridWildAPI.getPlayerId()) return;
          notify(message);
          await refresh(...next);
        }
      } catch (err) {
        notify(err.message);
      } finally {
        button.disabled = false;
      }
    };
    return button;
  }

  window.GridWildFriends = { request, action };
})();
