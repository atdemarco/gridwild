// One dialog for a gallery item or a restored Vista. No camera capture here.
// Only an explicit action can create an external link or deliver inbox mail.
(function () {
  function open(row, { api, logged, login, onClose }) {
    const dialog = document.createElement("dialog");
    dialog.id = "gwVistaShare";
    dialog.setAttribute("aria-labelledby", "vsShareHeading");
    dialog.innerHTML = `
      <header><h2 id="vsShareHeading">Share Vista</h2>
        <button type="button" aria-label="Close sharing" data-close>×</button></header>
      <strong></strong>
      <p>The original view stays fixed, even if you move the camera or edit the Vista.</p>
      <section>
        <h3>GridWild mail</h3>
        <form>
          <label>Find an explorer
            <input type="search" placeholder="Search by GridWild username" maxlength="64" autocomplete="off" />
          </label>
          <label><span data-group>Friends</span>
            <select aria-label="Recipient" required></select>
          </label>
          <p>Only the selected explorer can open this mail. It includes the exact map location.</p>
          <button class="vs-primary" type="submit" disabled>Send to inbox</button>
        </form>
        <button data-login class="vs-primary" hidden>Log in to send mail</button>
        <div role="status" data-status></div>
      </section>
      <section>
        <h3>Email, text or copy link</h3>
        <p>Anyone with this link can open the exact location and see the creator’s name. The link won’t list the Vista in Community.</p>
        <button data-create>Create unlisted link</button>
        <div data-links hidden>
          <input aria-label="Vista link" readonly />
          <div class="vs-link-actions">
            <a data-email>Email</a><a data-text>Text</a><button data-copy>Copy link</button>
          </div>
        </div>
        <div role="status" data-feedback></div>
      </section>`;
    const $ = (sel) => dialog.querySelector(sel);
    const input = $("input"),
      list = $("select"),
      send = $("[type=submit]"),
      status = $("[data-status]");
    const source = row.snapshot
      ? { snapshot: row.snapshot }
      : { id: row.id, revision: row.updated_at };
    let timer,
      query = 0;
    $("strong").textContent = row.title;
    document.body.appendChild(dialog);
    dialog.addEventListener(
      "close",
      () => {
        clearTimeout(timer);
        window.removeEventListener("gwAccountChanged", changed);
        dialog.remove();
        onClose?.();
      },
      { once: true }
    );
    function changed() {
      dialog.close();
    }
    window.addEventListener("gwAccountChanged", changed);
    $("[data-close]").onclick = changed;
    dialog.showModal();

    function placeholder(text) {
      list.replaceChildren(new window.Option(text, ""));
      list.disabled = send.disabled = true;
    }
    function search() {
      clearTimeout(timer);
      const term = input.value.trim().replace(/^@/, ""),
        ticket = ++query;
      status.textContent = "";
      $("[data-group]").textContent = term ? "Search results" : "Friends";
      if (term.length === 1) return placeholder("Enter at least two characters");
      placeholder("Looking up explorers…");
      timer = setTimeout(
        async () => {
          try {
            const { items } = await api("recipients", { term });
            if (!dialog.open || ticket !== query) return;
            placeholder(
              items.length
                ? "Choose an explorer"
                : term
                  ? "No matching explorers"
                  : "Search by username above"
            );
            if (!items.length) return;
            for (const person of items)
              list.add(new window.Option("@" + person.username, person.id));
            list.disabled = false;
          } catch (e) {
            if (ticket !== query) return;
            placeholder("Try searching again");
            status.textContent = e.message;
          }
        },
        term ? 300 : 0
      );
    }
    input.oninput = search;
    list.onchange = () => {
      send.disabled = !list.value;
      status.textContent = "";
    };
    $("form").onsubmit = async (e) => {
      e.preventDefault();
      if (!list.value || send.disabled) return;
      const who = list.selectedOptions[0].text;
      input.disabled = list.disabled = send.disabled = true;
      status.textContent = "Sending…";
      try {
        const result = await api("mail", { ...source, recipient: list.value });
        status.textContent = result.sent
          ? "Sent to " + who + "."
          : "Already in " + who + "’s inbox.";
        list.value = "";
      } catch (err) {
        status.textContent = err.message;
        send.disabled = false;
      } finally {
        input.disabled = list.disabled = false;
      }
    };
    function links(token) {
      const url = new URL(window.GridWildLinks.create("vista", token, { snapshot: true }));
      const message = encodeURIComponent(
        "Open this GridWild Vista — " + row.title + "\n" + url.href
      );
      $("[data-create]").hidden = true;
      $("[data-links]").hidden = false;
      const field = $("[readonly]");
      field.value = url.href;
      field.onclick = () => field.select();
      if (window.GridWildAndroidLinks) {
        const share = document.createElement("button");
        share.textContent = "Share via Android";
        share.onclick = () => window.GridWildAndroidLinks.share({
          title: "GridWild Vista", text: row.title, url: url.href
        });
        $("[data-links]").append(share);
      }
      $("[data-email]").href =
        "mailto:?subject=" +
        encodeURIComponent("GridWild Vista • " + row.title) +
        "&body=" +
        message;
      const ios =
        /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      $("[data-text]").href = (ios ? "sms:&body=" : "sms:?body=") + message;
      $("[data-copy]").onclick = async () => {
        try {
          await navigator.clipboard.writeText(url.href);
          $("[data-feedback]").textContent = "Link copied.";
        } catch {
          field.focus();
          field.select();
          $("[data-feedback]").textContent = "Copy the selected link.";
        }
      };
    }
    function signIn() {
      dialog.close();
      login();
    }
    if (logged()) search();
    else {
      $("form").hidden = true;
      $("[data-login]").hidden = false;
      $("[data-login]").onclick = signIn;
      $("[data-create]").textContent = "Log in to create a link";
    }
    if (row.snapshot) links(row.snapshot);
    $("[data-create]").onclick = async (e) => {
      if (!logged()) return signIn();
      const button = e.currentTarget;
      button.disabled = true;
      $("[data-feedback]").textContent = "Creating link…";
      try {
        const { token } = await api("link", source);
        if (!dialog.open) return;
        links(token);
        $("[data-feedback]").textContent = "";
        $("[data-links]").scrollIntoView({ block: "nearest" });
      } catch (err) {
        button.disabled = false;
        $("[data-feedback]").textContent = err.message;
      }
    };
  }
  window.GridWildVistaShare = { open };
})();
