// Optional Field Party invite panel. No polling: each list loads on demand.
(function () {
  if (!window.GridWildSocialFeatures?.invites) return;
  const $ = (root, selector) => root.querySelector(selector);
  const api = (action, body) => window.GridWildAPI.partySocial(action, body);
  const signedIn = () => !!window.GridWildAccount?.isSignedIn();
  const linked = () => !!window.GridWildINatSocial && !!window.GridWildINatAuth?.isConnected();
  const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
  const pendingKey = "gwPartyOAuthReturn";
  const linkFor = (id, token) => window.GridWildLinks.create("party", id, { invite: token });
  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }
  function button(text, click, style = "") {
    const node = element("button", style, text);
    node.type = "button";
    node.onclick = click;
    return node;
  }

  function panel(title, onClose) {
    document.querySelector(".gw-social")?.remove();
    const root = element("div", "gw-social", "");
    root.innerHTML = `<div class="gw-social-card" role="dialog" aria-modal="true" aria-labelledby="gwInviteHeading">
      <header><h2 id="gwInviteHeading"></h2><button aria-label="Close" type="button">×</button></header>
      <div class="gw-social-body"></div></div>`;
    $(root, "h2").textContent = title;
    const previous = document.activeElement;
    function close() {
      root.remove();
      previous?.focus?.({ preventScroll: true });
      onClose?.();
    }
    $(root, "header button").onclick = close;
    root.onclick = (e) => {
      if (e.target === root) close();
    };
    root.onkeydown = (e) => {
      if (e.key === "Escape") close();
      if (e.key !== "Tab") return;
      const nodes = [...root.querySelectorAll("input, textarea, button:not(:disabled)")];
      const first = nodes[0],
        last = nodes.at(-1);
      if ((e.shiftKey && e.target === first) || (!e.shiftKey && e.target === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.body.appendChild(root);
    $(root, "header button").focus({ preventScroll: true });
    return { root, body: $(root, ".gw-social-body"), close };
  }

  function copyButton(link) {
    return button(
      "Copy invitation link",
      async (e) => {
        const btn = e.currentTarget;
        try {
          await navigator.clipboard.writeText(link);
          btn.textContent = "Link copied ✓";
          setTimeout(() => {
            btn.textContent = "Copy invitation link";
          }, 2400);
        } catch {
          const field = document.createElement("input");
          field.value = link;
          field.readOnly = true;
          field.setAttribute("aria-label", "Copy invitation link");
          btn.replaceWith(field);
          field.select();
        }
      },
      "gw-invite-copy"
    );
  }

  function mount(cover, party, qrSrc) {
    const area = $(cover, "[data-party-qr]");
    const invite = $(cover, "#gwPartyInviteBtn");
    let current;
    function renderQR({ token, leader }) {
      const link = linkFor(party.id, token);
      const src = qrSrc(link);
      const caption = element("div", "gw-social-caption", "Share this link to invite someone");
      area.replaceChildren(caption, element("div", "gw-social-url", link), copyButton(link));
      if (window.GridWildAndroidLinks)
        area.append(button("Share invitation", () =>
          window.GridWildAndroidLinks.share({ title: "GridWild Field Party", url: link })
        ));
      if (src) {
        const img = element("img", "gw-party-qr", "");
        img.alt = "Scan to join this Field Party";
        img.onload = () => {
          caption.textContent = "Scan to join or share this link";
        };
        img.onerror = () => img.remove();
        img.src = src;
        area.prepend(img);
      }
      if (!leader) return;
      const rotate = button(
        "Replace link",
        () => {
          const prompt = element(
            "div",
            "gw-social-caption",
            "Old codes and links will stop working."
          );
          const cancel = button("Keep link", () => renderQR({ token, leader }));
          const confirm = button("Replace now", () => loadLink("rotate"));
          rotate.replaceWith(prompt, cancel, confirm);
        },
        "gw-invite-rotate"
      );
      area.append(rotate);
    }
    async function loadLink(action) {
      invite.disabled = true;
      area.textContent = "Preparing invitation…";
      try {
        current = await api(action, { party_id: party.id });
        if (cover.isConnected) renderQR(current);
      } catch (error) {
        current = null;
        // Old public links still work while the invite service is unavailable.
        if (party.visibility === "public") renderQR({ token: "", leader: false });
        else area.replaceChildren();
        area.append(
          element("div", "gw-social-caption", error.message),
          button("Retry", () => loadLink("link"), "gw-invite-copy")
        );
      } finally {
        invite.disabled = false;
      }
    }
    invite.onclick = () => openInvite(party, current);
    loadLink("link");
  }

  function openInvite(party, current) {
    const { root, body } = panel("Invite to Field Party");
    const link = current && linkFor(party.id, current.token);
    const canFriend = !!window.GridWildFriends && signedIn();
    let source = canFriend ? "friends" : "recent";
    let query = "",
      sequence = 0;
    const sent = new Set();
    const owner = window.GridWildAPI.getPlayerId();
    const valid = () => root.isConnected && owner === window.GridWildAPI.getPlayerId();

    function showList(message = "") {
      if (!valid()) return;
      body.innerHTML = `<div class="gw-social-party"></div>
        <form class="gw-social-search">
          <input type="search" aria-label="Search by username" autocomplete="off" autocapitalize="none" maxlength="60">
          <button type="submit">Search</button></form>
        <div class="gw-social-tabs"></div>
        <div role="status"></div>
        <div class="gw-social-results"></div>
        <footer></footer>`;
      $(body, ".gw-social-party").textContent = party.title;
      const input = $(body, "input");
      input.placeholder = window.GridWildINatSocial
        ? "GridWild or iNat username"
        : "GridWild username";
      input.value = query;
      const tabs = $(body, ".gw-social-tabs");
      const rows = $(body, ".gw-social-results");
      const notice = $(body, "[role=status]");
      const notify = (msg) => {
        notice.textContent = msg;
      };
      notify(message);
      for (const [key, label] of [
        ["friends", "Friends"],
        ["following", "iNat Following"],
        ["recent", "Recent"]
      ]) {
        if ((key === "friends" && !canFriend) || (key === "following" && !linked())) continue;
        const btn = button(label, () => {
          source = key;
          query = input.value = "";
          notify("");
          refresh();
        });
        btn.dataset.source = key;
        tabs.append(btn);
      }
      $(body, "form").onsubmit = (event) => {
        event.preventDefault();
        const term = input.value.trim().replace(/^@/, "");
        if (term.length < 2) return notify("Enter at least two characters.");
        query = term;
        source = "search";
        input.blur();
        notify("");
        refresh();
      };
      const footer = $(body, "footer");
      if (link) footer.append(copyButton(link));
      if (!signedIn()) {
        footer.append(
          button(
            "Sign in for friends and iNaturalist",
            () => window.GridWildAccount.openModal("login"),
            "gw-social-minor"
          )
        );
      } else if (window.GridWildINatSocial && !linked()) {
        footer.append(
          button(
            "Link iNaturalist to message people",
            async () => {
              try {
                await window.GridWildINatAuth.connect();
              } catch (err) {
                notify(err.message);
              }
            },
            "gw-social-minor"
          )
        );
      }

      function addRow(person) {
        const row = element("div", "gw-social-person", "");
        const identity = element("div", "gw-social-person-name", "");
        identity.append(element("strong", "", "@" + (person.username || person.login)));
        const label = person.username
          ? "GridWild" + (person.login ? " · iNat @" + person.login : "")
          : "iNaturalist";
        identity.append(element("span", "gw-social-caption", label));
        row.append(identity);
        const friend = window.GridWildFriends?.action(person, refresh, notify);
        if (friend) row.append(friend);
        const key = person.player_id || "inat-" + person.inat_id;
        const invited = person.invited || sent.has(key);
        const action = button(
          person.joined ? "Joined" : invited ? "Invited ✓" : "Invite",
          async () => {
            if (!valid()) return;
            if (!person.player_id) {
              if (!linked())
                return notify(
                  "Link iNaturalist to send a direct message, or share the invitation link yourself."
                );
              if (!link) return notify("Reopen the party to get a working link.");
              ++sequence;
              return window.GridWildINatSocial.compose({
                person,
                party,
                link,
                token: current.token,
                root: body,
                back: () => showList(),
                done: () => {
                  sent.add(key);
                  showList("Message sent to @" + person.login + ".");
                }
              });
            }
            action.disabled = true;
            try {
              await window.GridWildAPI.createPlayerInteraction({
                type: "party_invite",
                target_player_id: person.player_id,
                party_id: party.id
              });
              sent.add(key);
              action.textContent = "Invited ✓";
              notify("Invitation sent to @" + person.username + ".");
            } catch (err) {
              notify(err.message);
              action.disabled = false;
            }
          },
          "gw-social-primary"
        );
        action.disabled = !!(person.joined || invited);
        row.append(action);
        rows.append(row);
      }

      async function refresh() {
        const ticket = ++sequence;
        const params = { party_id: party.id, query };
        for (const tab of tabs.children)
          tab.setAttribute("aria-pressed", String(tab.dataset.source === source));
        rows.replaceChildren(element("p", "gw-social-caption", "Finding explorers…"));
        const actions = [source];
        if (source === "search" && window.GridWildINatSocial) actions.push("naturalists");
        const responses = await Promise.allSettled(actions.map((action) => api(action, params)));
        if (ticket !== sequence || !valid()) return;
        const people = new Map();
        const errors = [];
        for (const result of responses) {
          if (result.status === "rejected") {
            errors.push(result.reason.message);
            continue;
          }
          for (const person of result.value.people) {
            people.set(person.player_id || "inat-" + person.inat_id, person);
          }
        }
        rows.replaceChildren();
        if (errors.length) notify(errors.join(" "));
        if (!people.size && !errors.length) {
          const hint = {
            friends: "Search by username to invite someone or add a friend.",
            recent: "People from your other parties will appear here.",
            following: "No followed naturalists to show yet.",
            search: "No matching usernames."
          };
          rows.append(element("p", "gw-social-caption", hint[source]));
        }
        for (const person of people.values()) addRow(person);
      }
      refresh();
    }
    showList();
  }

  function parseLink(value) {
    try {
      const url = new URL(value, location.href);
      const id = url.searchParams.get("party");
      const hash = new URLSearchParams(url.hash.slice(1));
      if (!uuid.test(id)) return null;
      return {
        party_id: id,
        invite_token: hash.has("invite") ? hash.get("invite") || "invalid" : ""
      };
    } catch {
      return null;
    }
  }

  function oauthReturn() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(pendingKey));
      sessionStorage.removeItem(pendingKey);
      if (saved && saved.until > Date.now() && new URLSearchParams(location.search).has("inat"))
        return parseLink(saved.link);
    } catch {
      /* storage may be unavailable */
    }
    return null;
  }
  const initial = parseLink(location.href) || oauthReturn();
  let pending = !!initial;

  function welcome(info) {
    pending = true;
    window.__gwHandledPartyJoinUrl = true;
    const { root, body, close } = panel("Field Party invitation", () => {
      pending = false;
      const url = new URL(location.href);
      if (url.searchParams.get("party") === info.party_id) {
        url.searchParams.delete("party");
        if (url.hash.startsWith("#invite=")) url.hash = "";
        history.replaceState(null, "", url);
      }
    });
    async function start() {
      body.innerHTML = '<p class="gw-social-caption">Opening your invitation…</p>';
      try {
        const party = await api("preview", info);
        if (!root.isConnected) return;
        const signed = signedIn();
        const minutes = Math.max(1, Math.ceil((party.ends_at - Date.now()) / 60000));
        const timing =
          Date.parse(party.starts_at) > Date.now()
            ? "Starts " + new Date(party.starts_at).toLocaleString()
            : party.ends_at
              ? minutes + " min left"
              : "Live now";
        const name = element("h3", "", party.name);
        const caption = element(
          "p",
          "gw-social-caption",
          "Hosted by " +
            party.host +
            " · " +
            party.count +
            (party.count === 1 ? " explorer" : " explorers") +
            " · " +
            timing
        );
        const status = element("div", "", "");
        status.setAttribute("role", "status");
        const actions = element("div", "gw-social-welcome", "");
        const join = button(
          signed ? "Join party" : "Join as guest",
          async () => {
            for (const btn of body.querySelectorAll("button")) btn.disabled = true;
            status.textContent = "Joining…";
            try {
              const module = await window.ensureGridWildPartyLoaded();
              await window.GridWildAPI.joinParty(info.party_id, info.invite_token);
              window.GridWildPartyLive.setActivePartyId(info.party_id);
              const snapshot = await window.GridWildPartyLive.loadParty({ forceNearby: true });
              if (snapshot?.party?.id !== info.party_id)
                throw new Error(
                  "You joined, but the party did not load. Tap Join again to reconnect."
                );
              window.GridWildPartyLive.refreshPartySheet();
              try {
                localStorage.setItem("gw_onboarded_v1", "1");
              } catch {
                /* optional */
              }
              close();
              module.openPartyCover(info.party_id);
            } catch (err) {
              status.textContent = err.message;
              for (const btn of body.querySelectorAll("button")) btn.disabled = false;
            }
          },
          "gw-social-primary"
        );
        actions.append(join);
        // Login/signup reloads the page. Keep scanned links too, not only browser URLs.
        const account = (mode) => {
          const resume = new URL(linkFor(info.party_id, info.invite_token));
          history.replaceState(null, "", "/" + resume.search + resume.hash);
          window.GridWildAccount.openModal(mode);
        };
        if (!signed) {
          actions.append(
            button("Create GridWild account", () => account("signup")),
            button("Sign in", () => account("login"))
          );
        }
        body.replaceChildren(name, caption, actions, status);
        if (!linked() && window.GridWildINatSocial) {
          const prompt = element("footer", "", "");
          prompt.append(
            element(
              "p",
              "gw-social-caption",
              signed
                ? "Link iNaturalist to submit observations and find people you follow. You can join without linking."
                : "You can join right away. With a GridWild account, you can also link iNaturalist to submit observations."
            )
          );
          if (signed) {
            window.addEventListener(
              "gwINatAuthChanged",
              () => {
                if (linked()) prompt.remove();
              },
              { once: true }
            );
            prompt.append(
              button("Link iNaturalist", async () => {
                try {
                  sessionStorage.setItem(
                    pendingKey,
                    JSON.stringify({
                      link: linkFor(info.party_id, info.invite_token),
                      until: Date.now() + 15 * 60000
                    })
                  );
                  await window.GridWildINatAuth.connect();
                } catch (err) {
                  status.textContent = err.message;
                }
              }),
              button(
                "Maybe later",
                () => {
                  prompt.remove();
                  join.focus();
                },
                "gw-social-minor"
              )
            );
          }
          body.append(prompt);
        }
      } catch (err) {
        if (!root.isConnected) return;
        body.replaceChildren(element("p", "gw-social-caption", err.message));
        if (err.status === 401)
          body.append(button("Sign in", () => window.GridWildAccount.openModal("login")));
        else if (![403, 404, 409, 410].includes(err.status)) body.append(button("Retry", start));
        body.append(button("Explore GridWild", close, "gw-social-minor"));
      }
    }
    start();
  }

  if (initial) {
    window.__gwHandledPartyJoinUrl = true;
    document.addEventListener("DOMContentLoaded", () => welcome(initial), { once: true });
  }
  window.addEventListener("gwAccountChanged", () => document.querySelector(".gw-social")?.remove());
  window.addEventListener("storage", (event) => {
    if (["gwPlayerId", "gwAccountSession"].includes(event.key) || event.key === null)
      document.querySelector(".gw-social")?.remove();
  });
  window.GridWildPartyInvites = {
    mount,
    hasLanding: () => pending,
    openLink(value) {
      const info = parseLink(value);
      if (!info) return false;
      welcome(info);
      return true;
    }
  };
})();
