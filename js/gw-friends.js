// Use the existing interaction inbox for both sides of a mutual friendship.
(function () {
  if (!window.GridWildSocialFeatures?.friends) return;

  async function request(id) {
    const { interaction } = await window.GridWildAPI.createPlayerInteraction({
      type: "friend_request",
      target_player_id: id
    });
    if (interaction.status === "accepted") return "You’re already friends.";
    if (interaction.recipient_player_id === window.GridWildAPI.getPlayerId())
      return "Check your inbox to accept their friend request.";
    return "Friend request sent.";
  }

  function action(person, refresh, notify) {
    if (!person.player_id || !window.GridWildAccount?.isSignedIn()) return null;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "gw-social-minor";
    const state = person.friendship;
    button.textContent =
      { friends: "Friends ✓", sent: "Requested ✓", received: "Accept friend" }[state] || "+ Friend";
    button.onclick = async () => {
      const removing = state === "friends" || state === "sent";
      if (removing && !button.dataset.confirm) {
        button.dataset.confirm = "yes";
        button.textContent = state === "friends" ? "Remove friend?" : "Cancel request?";
        return;
      }
      button.disabled = true;
      try {
        if (state) {
          await window.GridWildAPI.respondPlayerInteraction(
            person.request_id,
            removing ? "dismiss" : "accept"
          );
          window.GridWildPlayerInteractions?.refresh({ quiet: true });
        } else {
          notify(await request(person.player_id));
        }
        await refresh();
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
