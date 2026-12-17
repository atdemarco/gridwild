// Optional iNaturalist connector. Only the explicit Send action can dispatch a DM.
(function () {
  if (!window.GridWildSocialFeatures?.inatSocial) return;
  const call = (action, data) => window.GridWildAPI.partySocial(action, data);

  function mountPrivacy(before) {
    const area = document.createElement("div");
    area.className = "gw-social-privacy";
    area.innerHTML = `<label><input type="checkbox" disabled> Let people find me on GridWild by my linked iNaturalist username</label>
      <div role="status">Checking preference…</div>`;
    before.before(area);
    const check = area.querySelector("input");
    const status = area.querySelector("[role=status]");
    async function sync(params) {
      check.disabled = true;
      try {
        const result = await call("preferences", params);
        check.checked = result.discoverable;
        check.disabled = false;
        status.textContent = params ? "Saved" : "";
      } catch (err) {
        if (params) {
          check.checked = !check.checked;
          check.disabled = false;
        }
        status.textContent = err.message;
      }
    }
    check.onchange = () => sync({ discoverable: check.checked });
    sync();
  }

  function compose({ person, party, link, token, root, back, done }) {
    const sender = window.GridWildINatAuth.getUser();
    if (!sender) return back();
    root.innerHTML = `<section class="gw-social-compose">
      <h3>Invite on iNaturalist</h3>
      <div class="gw-social-recipient"></div>
      <label>Your message<textarea rows="5" maxlength="500"></textarea></label>
      <div class="gw-social-caption">This party link will be included</div>
      <div class="gw-social-url"></div>
      <div class="gw-social-caption">Anyone with this link can join until the host replaces it or the party ends.</div>
      <div role="status"></div>
      <div class="gw-social-actions">
        <button type="button">Back</button>
        <button type="button" class="gw-social-primary">Send message</button>
      </div></section>`;
    const [cancel, send] = root.querySelectorAll("button");
    const note = root.querySelector("textarea");
    const status = root.querySelector("[role=status]");
    root.querySelector(".gw-social-recipient").textContent =
      "To @" + person.login + " · From @" + sender.login;
    note.value =
      "Hi @" +
      person.login +
      "! Join me for “" +
      party.title +
      "” on GridWild. You can join as a guest without linking your iNaturalist account.";
    root.querySelector(".gw-social-url").textContent = link;
    cancel.onclick = back;
    send.onclick = async () => {
      if (window.GridWildINatAuth.getUser()?.id !== sender.id) {
        status.textContent = "Your iNaturalist account changed. Reopen Invite to start again.";
        return;
      }
      if (!note.value.trim()) {
        status.textContent = "Write a message first.";
        return;
      }
      send.disabled = cancel.disabled = note.disabled = true;
      status.textContent = "Sending to iNaturalist…";
      try {
        await call("message", {
          party_id: party.id,
          invite_token: token,
          inat_id: person.inat_id,
          sender_inat_id: sender.id,
          reviewed_link: link,
          note: note.value,
          confirmed: true
        });
        done();
      } catch (err) {
        status.textContent = err.message;
        cancel.disabled = note.disabled = false;
        // Don't offer a one-click retry after an ambiguous delivery.
        send.disabled = ![400, 422, 429].includes(err.status);
      }
    };
  }

  window.GridWildINatSocial = { mountPrivacy, compose };
})();
