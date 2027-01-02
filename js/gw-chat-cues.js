// Unread pointers only. Presence owns visibility and coordinates on both maps.
(function () {
  const room = row => row.room_type + ":" + row.room_id;
  const player = () => window.GridWildAPI?.getPlayerId?.();
  let rows = [], owner, generation = 0;
  const pending = new Map();
  const lastDisplayed = new Map();

  function update(next) {
    if (JSON.stringify(rows) === JSON.stringify(next)) return;
    rows = next;
    window.dispatchEvent(new CustomEvent("gwChatCuesChanged"));
  }

  function reset() {
    generation++;
    owner = player();
    pending.clear();
    lastDisplayed.clear();
    update([]);
  }

  function request() {
    if (owner !== player()) reset();
    const sent = [...pending.entries()].slice(0, 64);
    const version = generation;
    return {
      seen: sent.map(([, message]) => message.id),
      current: () => version === generation && owner === player(),
      accept(unread) {
        if (!this.current() || !Array.isArray(unread)) return;
        for (const [key, message] of sent) {
          if (pending.get(key) === message) pending.delete(key);
        }
        update(unread.filter(row => !covered(row, pending.get(room(row)))));
      }
    };
  }

  function covered(row, message) {
    return message && (row.message_id === message.id ||
      Date.parse(row.created_at) < Date.parse(message.created_at));
  }

  // Called only after the conversation's latest messages reached the screen.
  function read(who, type, id, messages) {
    if (!who || who !== player()) return;
    if (owner !== who) reset();
    const latest = messages[messages.length - 1];
    const key = type + ":" + id;
    if (!latest?.id || lastDisplayed.get(key) === latest.id) return;
    lastDisplayed.set(key, latest.id);
    const receipt = { id: latest.id, created_at: latest.created_at };
    pending.set(key, receipt);
    const remaining = rows.filter(row => room(row) !== key || !covered(row, receipt));
    if (remaining.length !== rows.length) {
      update(remaining);
      window.GridWildPlayerInteractions?.refresh({ quiet: true, changed: true });
    }
  }

  function reminders() {
    const seen = new Set();
    return rows.filter(row => !seen.has(room(row)) && seen.add(room(row)));
  }

  async function open(key) {
    const row = rows.find(r => room(r) === key);
    if (!row || owner !== player()) return;
    if (row.room_type === "direct") {
      window.GridWildPlayerInteractions.openDirectChat(row.room_id, {
        otherPlayer: { display_name: row.sender_name }
      });
      return;
    }
    const version = generation;
    const current = () => version === generation && owner === player();
    try {
      const party = await window.ensureGridWildPartyLoaded();
      if (!current()) return;
      if (!party.getAllParties().some(p => p.id === row.room_id))
        await window.GridWildPartyLive.loadParty({ forceHistory: true });
      if (!current()) return;
      const root = document.getElementById("gwPartyCoverRoot");
      if (root?.dataset.partyId !== row.room_id) {
        root?.querySelector("[data-party-close]")?.click();
        await party.openPartyCover(row.room_id);
      }
      if (!current()) return;
      const chat = document.getElementById("gwPartyCoverChat");
      chat?.scrollIntoView({ block: "center" });
    } catch {
      window.showGridWildToast?.("Couldn’t open party chat. Try again when connected.");
    }
  }

  // Reuse nodes on camera frames and ordinary inbox polls. A clustered avatar
  // can represent several people, but needs just one shortcut per room.
  function mount(parent, members, previous) {
    if (!rows.length && !previous) return;
    const seen = new Set();
    const relevant = rows.filter(row => members.some(p => p.id === row.sender_player_id) &&
      !seen.has(room(row)) && seen.add(room(row)));
    if (!relevant.length) {
      previous?.remove();
      return;
    }
    const signature = relevant.map(room).join(",");
    if (previous?.dataset.rooms === signature) return previous;
    previous?.remove();
    const tray = document.createElement("div");
    tray.className = "gw-chat-cues";
    tray.dataset.rooms = signature;
    for (const type of ["pointerdown", "mousedown", "touchstart", "dblclick", "click"])
      tray.addEventListener(type, e => e.stopPropagation());
    for (const row of relevant) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.chatKind = row.room_type;
      const party = row.room_type === "party";
      button.title = party ? "Open party chat · " + (row.party_name || "Field Party") :
        "Open chat with " + (row.sender_name || "explorer");
      button.setAttribute("aria-label", button.title);
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 36 36"><path d="M10 3H26Q34 3 34 11V19Q34 27 26 27H17L8 33L9 27Q2 26 2 19V11Q2 3 10 3Z" stroke="#322015" stroke-width="2"/><g fill="#302117">' +
        (party ? '<circle cx="14" cy="12" r="3.5"/><circle cx="23" cy="13" r="3"/><path d="M7 22Q7 16 14 16T21 22M22 22Q22 19 20 17Q29 16 29 22"/>' :
          '<circle cx="11" cy="15" r="2.2"/><circle cx="18" cy="15" r="2.2"/><circle cx="25" cy="15" r="2.2"/>') +
        '</g></svg>';
      button.onclick = () => open(room(row));
      tray.append(button);
    }
    parent.append(tray);
    return tray;
  }

  window.GridWildChatCues = { request, reset, reminders, room, open, mount, read };
})();
