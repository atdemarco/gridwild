// ─────────────────────────────────────────────────────────────
// GridWild onboarding: splash carousel + guided mobile tour
// ─────────────────────────────────────────────────────────────

(function () {
  const STORAGE_KEY = "gw_onboarded_v1";
  const BEGINNER_KEY = "gw_beginner_quest_deferred_v1";

  function tourTargets() {
    const three = window.GridWildHerePanel?.isImmersed?.();
    const gestures = window.matchMedia?.("(pointer: fine)")?.matches
      ? "Drag to look around. Shift-drag or drag with the right mouse button to pan. Scroll to zoom."
      : "Drag to look around, pinch to zoom or drag with two fingers to pan.";
    return [
      {
        selector: "#gwHudCompactLegend",
        title: "Change the lens",
        body: "Tap the color bar to change what each grid square shows. Try Seasonal Pulse to see when people record the most sightings."
      },
      {
        selector: ".gw-inbox-wallet",
        title: "Inbox and WildPoints",
        body: "Tap the envelope to read messages and invitations. Tap the leaves beside it to spend WildPoints in the store."
      },
      {
        selector: "#recenterFab",
        title: "Find yourself",
        body: "Tap the crosshair to follow your location. Tap again to switch between close and wide views. The badge shows GPS accuracy."
      },
      {
        selector: ".gw-tool-wheel",
        title: "Spin the Tool Wheel",
        body: "Swipe up or down, or scroll with a mouse. Tap an icon to bring it to the center, then tap the centered icon to use it."
      },
      {
        selector: "#legendPill",
        title: "Settings and help",
        body: "Tap the sliders for Layer controls. The question marks explain each option. Replay this tour under Help."
      },
      {
        selector: "#gwHudViewSwitch",
        title: three ? "Return to 2D" : "Explore in 3D",
        body: three
          ? gestures + " Choose 2D to return to the overhead map."
          : "Choose 3D for a ground view. " + gestures + " Choose 2D to return."
      },
      {
        selector: "#gwVistas",
        title: "Save a Vista",
        body: "Tap the framed mountains to collect map views or explore Community Vistas. Hold the centered icon to save a private view."
      },
      {
        selector: "#gwLocationPickerBtn",
        title: "Jump to a place",
        body: "Use the pin to enter coordinates, save a favorite location or return to a place you’ve saved."
      },
      {
        selector: "#gwHudGeometryToggle",
        title: "Filter the map",
        body: "Tap the cube to open Layers. Choose a life group, such as plants or insects, to narrow the map to that group."
      },
      {
        selector: "#gwFieldGuideBookBtn",
        title: "Fieldmark Book",
        body: "Open the book to look up a feature you noticed, like a leaf edge or wing shape, and compare examples."
      },
      {
        selector: "#gwHudInvestigateBtn",
        title: "Investigate Here",
        body: "Open Here to see what people have recorded in this area. Discover nearby suggests genera missing from your saved sightings."
      },
      {
        selector: "#gwHudSelectTool",
        title: "Select squares",
        body: three
          ? "Use Paint and Erase to choose squares, then tap Done to inspect them in Here. Tap the hand to clear your selection."
          : "Drag across the map to select a rectangle of squares. Open Here to explore it, or tap the hand to clear your selection."
      },
      {
        selector: "#gwOverviewShell",
        title: "Field Map",
        body: three
          ? "The cone shows where you’re looking. Drag it to explore another spot or tap the inset for a larger map."
          : "The blue rectangle shows your current view. Drag the inset to move the main map or tap it to expand."
      },
      {
        selector: "#gwConnectionButton",
        title: "Check your connection",
        body: "Tap the status light to check offline readiness, save a map area or see whether an update is waiting."
      },
      {
        selector: "#btnMe",
        title: "Me",
        body: "Edit your explorer, link iNaturalist and track your field discoveries and lessons in My Knowledge."
      },
      {
        selector: "#btnInfo",
        title: "Field",
        body: "Explore patches, niches and surveys. Choose Survey Builder to start designing a survey in your current map view."
      },
      {
        selector: "#btnCamera",
        title: "Record a find",
        body: "Take a photo, check the location and add notes. Save a draft for later or submit it to iNaturalist."
      },
      {
        selector: "#btnCommunity",
        title: "Party",
        body: "Start a private walk for yourself or invite friends to explore together. Return here for the walk recap."
      },
      {
        selector: "#btnQuest",
        title: "Quest",
        body: "Generate a quest, check your active target or choose Explore Surveys to join a survey."
      }
    ];
  }

  const splashCards = [
    {
      emoji: "🌎",
      title: "Welcome to GridWild",
      body: "GridWild turns your neighborhood into a living map of biodiversity. Every square around you contains nature waiting to be observed."
    },
    {
      emoji: "N",
      title: "Find neighborhood niches",
      body: "Explore existing local niches or discover new ones in your neighborhood. Niches highlight places where the map sees a useful ecological signal."
    },
    {
      emoji: "📷",
      title: "Anything alive counts",
      body: "A blade of grass, a flower, a beetle, a tree, moss on a wall, a pigeon on a roof — all of it helps reveal the life around you."
    },
    {
      type: "character",
      emoji: "🧭",
      title: "Create your field identity",
      body: "Choose how other GridWild explorers will see you: your name, explorer type, icon, and field style."
    },
    {
      emoji: "🧑‍🤝‍🧑",
      title: "Explore as a party",
      body: "Start a party to explore with friends in real time, or schedule a public or private place and time to gather and survey nature together."
    },
    {
      emoji: "📚",
      title: "Collect your finds",
      body: "Save a Wildlist on this device from a walk, a party or a selection of observations. You choose whether to share a snapshot of public iNaturalist finds."
    },
    {
      emoji: "🎯",
      title: "Quests give direction",
      body: "Earn points by completing nature quests of different difficulty: common species, overlooked taxa, seasonal finds, and hard discoveries. Quests help achieve survey goals"
    }
    //    {
    //     emoji: "🏴",
    //    title: "Claim territory",
    //    body: "Make observations in nearby squares to rise on the local leaderboard. Keep your observations fresh to defend your top spot."
    // },
  ];

  function injectStyles() {
    if (document.getElementById("gwOnboardingStyles")) return;

    const style = document.createElement("style");
    style.id = "gwOnboardingStyles";
    style.textContent = `

      .gw-splash-card {
          touch-action: pan-y;
        }
          
      .gw-onboard-hidden { display: none !important; }

      .gw-onboard-backdrop {
        position: fixed;
        inset: 0;
        z-index: 99999;
        background:
          radial-gradient(circle at 50% 20%, rgba(255,255,255,0.10), transparent 34%),
          rgba(13, 20, 15, 0.82);
        color: #fff7df;
        font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 22px;
        box-sizing: border-box;
      }

      .gw-splash-card {
        width: min(430px, 94vw);
        min-height: 520px;
        max-height: calc(100vh - 44px);
        overflow: auto;
        border-radius: 26px;
        padding: 26px 22px 20px;
        box-sizing: border-box;
        background:
          linear-gradient(180deg, rgba(52, 73, 46, 0.97), rgba(24, 35, 25, 0.98)),
          repeating-linear-gradient(45deg, rgba(255,255,255,0.04) 0 2px, transparent 2px 8px);
        border: 2px solid rgba(240, 207, 132, 0.76);
        box-shadow: 0 24px 80px rgba(0,0,0,0.55);
        display: flex;
        flex-direction: column;
        text-align: center;
      }

      .gw-splash-emoji {
        font-size: 62px;
        line-height: 1;
        margin: 8px 0 18px;
        filter: drop-shadow(0 6px 10px rgba(0,0,0,0.35));
      }

      .gw-splash-title {
        font-size: 30px;
        line-height: 1.05;
        font-weight: 900;
        letter-spacing: -0.02em;
        margin: 0 0 16px;
        color: #ffe7a3;
        text-shadow: 0 2px 0 rgba(0,0,0,0.25);
      }

      .gw-splash-body {
        font-size: 18px;
        line-height: 1.45;
        margin: 0 auto;
        color: #fff7df;
        max-width: 34ch;
      }

      .gw-splash-dots {
        display: flex;
        justify-content: center;
        gap: 7px;
        margin: auto 0 18px;
      }

      .gw-splash-dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        background: rgba(255,255,255,0.35);
      }

      .gw-splash-dot.active {
        width: 24px;
        background: #ffe082;
      }

      .gw-onboard-actions {
        display: flex;
        gap: 10px;
      }

      .gw-onboard-btn {
        border: 0;
        border-radius: 999px;
        padding: 13px 16px;
        font-size: 15px;
        font-weight: 850;
        cursor: pointer;
        min-height: 48px;
      }

      .gw-onboard-btn.primary {
        flex: 1;
        background: #ffe082;
        color: #21301f;
        box-shadow: 0 7px 0 rgba(0,0,0,0.28);
      }

      .gw-onboard-btn.secondary {
        background: rgba(255,255,255,0.12);
        color: #fff7df;
        border: 1px solid rgba(255,255,255,0.18);
      }

      #gwBeginQuestNote { margin: 10px auto 16px; font-size: 15px; color: #ffdf98; }
      #gwBeginQuest:disabled { opacity: 0.55; cursor: default; }
      #gwSkipBeginQuest { margin-top: 12px; }

      dialog.gw-tour-layer {
        position: fixed;
        inset: 0;
        margin: 0;
        border: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        background: transparent;
        overflow: hidden;
        overscroll-behavior: contain;
        font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      }
      .gw-tour-layer::backdrop { background: transparent; }
      .gw-tour-spotlight {
        position: absolute;
        box-sizing: border-box;
        border: 2px solid #ffe29b;
        border-radius: 20px;
        box-shadow: 0 0 0 200vmax #100c09b8, 0 0 16px #ffcd6873;
        pointer-events: none;
      }
      .gw-tour-card {
        position: absolute;
        box-sizing: border-box;
        border-radius: 18px;
        color: #fff7df;
        background: linear-gradient(150deg, #3d2e1f, #201914 75%);
        border: 1px solid #d5ae70;
        box-shadow: 0 12px 35px #120b0766;
      }
      .gw-tour-card::before {
        content: "";
        position: absolute;
        width: 12px;
        height: 12px;
        border: solid #d5ae70;
        border-width: 1px 0 0 1px;
        background: #372a1d;
        left: var(--tip-x);
        top: var(--tip-y);
        transform: translate(-50%, -50%) rotate(var(--turn));
      }
      .gw-tour-content {
        padding: 15px;
        box-sizing: border-box;
        overflow: auto;
        max-height: var(--room);
      }
      .gw-tour-progress {
        color: #e5c58e;
        font-size: 11px;
        font-weight: 750;
        letter-spacing: .09em;
        text-transform: uppercase;
      }
      .gw-tour-title {
        font-size: 20px;
        font-weight: 850;
        color: #ffe7a3;
        margin: 4px 0 6px;
      }
      .gw-tour-body {
        font-size: 15px;
        line-height: 1.4;
        margin: 0 0 14px;
      }
      .gw-tour-card .gw-onboard-actions { gap: 6px; }
      .gw-tour-card .gw-onboard-btn {
        padding: 8px 11px;
        min-height: 42px;
        font-size: 14px;
        box-shadow: none;
      }
      .gw-tour-card .gw-onboard-btn.primary { color: #2a1c10; }
      .gw-tour-card .gw-onboard-btn:focus-visible { outline: 2px solid white; outline-offset: 2px; }
      .gw-tour-card .gw-onboard-btn[hidden] { display: none; }
      body:has(.gw-tour-layer) .gw-tool-wheel.is-idle > button { opacity: var(--tool-opacity); }
    `;
    document.head.appendChild(style);
  }

  function makeEl(tag, className, html) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (html != null) el.innerHTML = html;
    return el;
  }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function launchSplash() {
    injectStyles();

    let idx = 0;

    const root = makeEl("div", "gw-onboard-backdrop");
    const card = makeEl("div", "gw-splash-card");
    root.appendChild(card);
    document.body.appendChild(root);

    // ─────────────────────────────────────────────
    // Swipe carousel support
    // ─────────────────────────────────────────────
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    function goNextFromSplash() {
      if (idx < splashCards.length - 1) {
        idx++;
        render();
      } else {
        root.remove();
        launchTour({ onboarding: true });
      }
    }

    function goPrevFromSplash() {
      if (idx > 0) {
        idx--;
        render();
      }
    }

    card.addEventListener(
      "touchstart",
      (e) => {
        if (!e.touches || e.touches.length !== 1) return;

        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
      },
      { passive: true }
    );

    card.addEventListener(
      "touchend",
      (e) => {
        if (!e.changedTouches || e.changedTouches.length !== 1) return;

        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        const dt = Date.now() - touchStartTime;

        const isHorizontalSwipe =
          Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 650;

        if (!isHorizontalSwipe) return;

        if (dx < 0) {
          goNextFromSplash(); // swipe left = next
        } else {
          goPrevFromSplash(); // swipe right = previous
        }
      },
      { passive: true }
    );

    function renderCharacterCard() {
      const c = splashCards[idx];
      const character = window.GridWildCharacter?.load?.() || {
        displayName: "New Wanderer",
        archetype: "naturalist",
        icon: "🌿",
        color: "fern"
      };
      const signedIn = window.GridWildAccount?.getAccount?.();
      const iNatConnected = window.GridWildINatAuth?.isConnected?.();
      const iNatUsername = window.GridWildINatAuth?.getUsername?.() || "";

      card.innerHTML = `
    <div class="gw-splash-emoji">${c.emoji}</div>
    <h1 class="gw-splash-title">${c.title}</h1>
    <p class="gw-splash-body">${c.body}</p>

    <div style="
      margin:22px auto 10px;
      width:100%;
      max-width:320px;
      border-radius:20px;
      border:1px solid rgba(240,207,132,0.34);
      background:rgba(0,0,0,0.16);
      padding:14px;
      box-sizing:border-box;
      text-align:left;
    ">
      <div style="display:flex;align-items:center;gap:12px;">
        <div style="
          width:58px;height:58px;border-radius:18px;
          display:flex;align-items:center;justify-content:center;
          font-size:32px;
          background:rgba(240,209,138,0.12);
          border:1px solid rgba(240,209,138,0.26);
        ">
          ${esc(character.icon || "🌿")}
        </div>

        <div>
          <div style="font-size:18px;font-weight:950;color:#ffe7a3;">
            ${esc(character.displayName || "New Wanderer")}
          </div>
          <div style="font-size:12px;color:rgba(255,247,223,0.70);margin-top:3px;">
            ${esc(character.archetype || "naturalist")} · ${esc(character.color || "fern")}
          </div>
        </div>
      </div>

      <button class="gw-onboard-btn secondary" id="gwOnboardEditCharacter" style="width:100%;margin-top:14px;">
        Edit character
      </button>

      <div style="
        margin-top:14px;
        padding-top:14px;
        border-top:1px solid rgba(240,207,132,0.24);
      ">
        <div style="font-size:12px;font-weight:950;color:#ffe7a3;margin-bottom:8px;">
          Save and connect
        </div>

        <div style="font-size:12px;line-height:1.35;color:rgba(255,247,223,0.76);margin-bottom:10px;">
          ${
            signedIn?.username
              ? `GridWild account: <b>@${esc(signedIn.username)}</b>`
              : "Create or log in to keep this explorer across devices."
          }
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="gw-onboard-btn secondary" id="gwOnboardLoginAccount" style="min-height:40px;padding:9px 10px;font-size:13px;">
            Log in
          </button>
          <button class="gw-onboard-btn primary" id="gwOnboardCreateAccount" style="min-height:40px;padding:9px 10px;font-size:13px;">
            Create
          </button>
        </div>

        <div style="font-size:12px;line-height:1.35;color:rgba(255,247,223,0.76);margin:12px 0 8px;">
          ${
            iNatConnected
              ? `iNaturalist linked${iNatUsername ? ` as <b>@${esc(iNatUsername)}</b>` : ""}.`
              : "Link iNaturalist when you want observations to sync into the wider nature network."
          }
        </div>

        <button class="gw-onboard-btn secondary" id="gwOnboardLinkINat" style="width:100%;min-height:40px;padding:9px 10px;font-size:13px;">
          ${iNatConnected ? "Manage iNaturalist" : "Link iNaturalist"}
        </button>
      </div>
    </div>

    <div class="gw-splash-dots">
      ${splashCards.map((_, i) => `<div class="gw-splash-dot ${i === idx ? "active" : ""}"></div>`).join("")}
    </div>

    <div class="gw-onboard-actions">
      <button class="gw-onboard-btn secondary" id="gwOnboardSkip">Skip</button>
      <button class="gw-onboard-btn primary" id="gwOnboardNext">Looks good</button>
    </div>
  `;

      document.getElementById("gwOnboardEditCharacter").onclick = () => {
        window.GridWildCharacter?.openEditor?.();
      };

      document.getElementById("gwOnboardCreateAccount").onclick = () => {
        window.GridWildAccount?.openModal?.("signup");
      };

      document.getElementById("gwOnboardLoginAccount").onclick = () => {
        window.GridWildAccount?.openModal?.("login");
      };

      document.getElementById("gwOnboardLinkINat").onclick = async () => {
        try {
          await window.GridWildINatAuth.connect();
        } catch (error) {
          alert(error.message);
        }
      };

      document.getElementById("gwOnboardSkip").onclick = finishAll;

      document.getElementById("gwOnboardNext").onclick = goNextFromSplash;
    }

    function render() {
      const c = splashCards[idx];
      if (c.type === "character") {
        renderCharacterCard();
        return;
      }

      card.innerHTML = `
        <div class="gw-splash-emoji">${c.emoji}</div>
        <h1 class="gw-splash-title">${c.title}</h1>
        <p class="gw-splash-body">${c.body}</p>
        <div class="gw-splash-dots">
          ${splashCards.map((_, i) => `<div class="gw-splash-dot ${i === idx ? "active" : ""}"></div>`).join("")}
        </div>
        <div class="gw-onboard-actions">
          <button class="gw-onboard-btn secondary" id="gwOnboardSkip">Skip</button>
          <button class="gw-onboard-btn primary" id="gwOnboardNext">
            ${idx === splashCards.length - 1 ? "Start tour" : "Next"}
          </button>
        </div>
      `;

      document.getElementById("gwOnboardSkip").onclick = finishAll;
      document.getElementById("gwOnboardNext").onclick = goNextFromSplash;
    }

    function finishAll() {
      localStorage.setItem(STORAGE_KEY, "1");
      root.remove();
    }

    render();
  }

  function launchTour({ onboarding = false } = {}) {
    if (document.querySelector(".gw-tour-layer")) return;
    injectStyles();
    window.GridWildSheets?.closeAll();
    window.GridWildHudGeometryFoldout?.apply(false);
    document.querySelector("#gwOverviewShell.is-expanded .gw-overview-minimize")?.click();

    const previousTool = document.querySelector(".gw-tool-wheel .is-centered");
    const layer = makeEl("dialog", "gw-tour-layer");
    layer.setAttribute("aria-label", "Control tour");
    layer.innerHTML = `
      <div class="gw-tour-spotlight" aria-hidden="true"></div>
      <div class="gw-tour-card">
        <div class="gw-tour-content">
          <div aria-live="polite" aria-atomic="true">
            <div class="gw-tour-progress"></div>
            <h2 class="gw-tour-title"></h2>
            <p class="gw-tour-body"></p>
          </div>
          <div class="gw-onboard-actions">
            <button class="gw-onboard-btn secondary" id="gwTourSkip">Skip</button>
            <button class="gw-onboard-btn secondary" id="gwTourBack">Back</button>
            <button class="gw-onboard-btn primary" autofocus id="gwTourNext">Next</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(layer);
    const find = (selector) => layer.querySelector(selector);
    const spotlight = find(".gw-tour-spotlight");
    const card = find(".gw-tour-card");
    const next = find("#gwTourNext");
    const back = find("#gwTourBack");
    const steps = tourTargets();
    let current = null;
    const observer = new ResizeObserver(position);
    const wheel = document.querySelector(".gw-tool-wheel");
    const tools = new MutationObserver(() => render(0));
    if (wheel) tools.observe(wheel, { childList: true });

    function centerTool(el) {
      if (el?.matches(".gw-tool-wheel > button"))
        el.dispatchEvent(new CustomEvent("gwTourHighlight", { bubbles: true }));
    }

    function render(delta) {
      // The Here tools load after the map. Only list available controls, including
      // wheel icons that are temporarily hidden on the back of the drum.
      const available = steps.filter(({ selector }) => {
        const el = document.querySelector(selector);
        return (
          el?.getClientRects().length &&
          (el.matches(".gw-tool-wheel > button") ||
            window.getComputedStyle(el).visibility === "visible")
        );
      });
      const index = Math.max(0, available.indexOf(current)) + delta;
      current = available[index];
      if (!current) return finish();
      const el = document.querySelector(current.selector);
      centerTool(el);
      spotlight.dataset.target = current.selector;
      find(".gw-tour-progress").textContent = `Control tour · ${index + 1} of ${available.length}`;
      find(".gw-tour-title").textContent = current.title;
      find(".gw-tour-body").textContent = current.body;
      find(".gw-tour-content").scrollTop = 0;
      next.textContent = index === available.length - 1 ? "Finish" : "Next";
      back.hidden = index === 0;
      observer.disconnect();
      observer.observe(el);
      observer.observe(layer);
      position();
    }

    function position() {
      if (!layer.open || !current) return;
      const el = document.querySelector(current.selector);
      if (!el?.getClientRects().length) return render(0);
      const rect = el.getBoundingClientRect();
      const w = layer.clientWidth,
        h = layer.clientHeight;
      const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
      const x = rect.left + rect.width / 2,
        y = rect.top + rect.height / 2;
      const left = Math.max(2, rect.left - 5),
        right = Math.min(w - 2, rect.right + 5);
      const top = Math.max(2, rect.top - 5),
        bottom = Math.min(h - 2, rect.bottom + 5);
      Object.assign(spotlight.style, {
        left: left + "px",
        top: top + "px",
        width: right - left + "px",
        height: bottom - top + "px",
        borderRadius: el.closest(".gw-tool-wheel") || el.id === "btnCamera" ? "99px" : "18px"
      });

      const gap = 18,
        edge = 10;
      const horizontal = Math.max(left, w - right) - gap - edge;
      const vertical = Math.max(top, h - bottom) - gap - edge;
      const beside = horizontal >= 200 && (el.closest(".gw-tool-wheel") || vertical < 240);
      card.style.width = Math.min(336, beside ? horizontal : w - edge * 2) + "px";
      card.style.setProperty("--room", (beside ? h - edge * 2 : vertical) - 2 + "px");
      const cw = card.offsetWidth,
        ch = card.offsetHeight;
      const onRight = w - right >= left,
        below = h - bottom >= top;
      const cx = beside
        ? onRight
          ? right + gap
          : left - gap - cw
        : clamp(x - cw / 2, edge, w - edge - cw);
      const cy = beside
        ? clamp(y - ch / 2, edge, h - edge - ch)
        : below
          ? bottom + gap
          : top - gap - ch;
      card.style.left = cx + "px";
      card.style.top = cy + "px";
      card.style.setProperty(
        "--tip-x",
        beside ? (onRight ? "0%" : "100%") : clamp(x - cx, 20, cw - 20) + "px"
      );
      card.style.setProperty(
        "--tip-y",
        beside ? clamp(y - cy, 20, ch - 20) + "px" : below ? "0%" : "100%"
      );
      card.style.setProperty("--turn", (beside ? (onRight ? -45 : 135) : below ? 45 : 225) + "deg");
    }

    function finish() {
      observer.disconnect();
      tools.disconnect();
      centerTool(previousTool);
      layer.close();
      layer.remove();
      if (onboarding) {
        localStorage.setItem(STORAGE_KEY, "1");
        showBeginnerQuest();
      } else previousTool?.focus({ preventScroll: true });
    }

    next.onclick = () => render(1);
    back.onclick = () => render(-1);
    find("#gwTourSkip").onclick = finish;
    layer.oncancel = (e) => {
      e.preventDefault();
      finish();
    };
    layer.showModal();
    render(0);
  }

  function showBeginnerQuest() {
    if (document.getElementById("gwSkipBeginQuest")) return;
    localStorage.setItem(BEGINNER_KEY, "1");
    const toast = makeEl("div", "gw-onboard-backdrop");
    toast.innerHTML = `
      <div class="gw-splash-card" style="min-height: auto;">
        <div class="gw-splash-emoji">🌱</div>
        <h1 class="gw-splash-title">Beginner Quest</h1>
        <p class="gw-splash-body">
          Photograph a living thing today with GPS accuracy of 20 m or better.
          Link iNaturalist to claim <b>100 Wildpoints</b>.
        </p>
        <p class="gw-splash-body" id="gwBeginQuestNote" role="status"></p>
        <button class="gw-onboard-btn primary" id="gwBeginQuest">Start exploring</button>
        <button class="gw-onboard-btn secondary" id="gwSkipBeginQuest">Explore without a quest</button>
      </div>
    `;

    document.body.appendChild(toast);

    const btn = toast.querySelector("#gwBeginQuest");
    const skip = toast.querySelector("#gwSkipBeginQuest");
    const note = toast.querySelector("#gwBeginQuestNote");
    const offline = () => navigator.onLine === false ||
      ["offline", "limited", "signin"].includes(window.GridWildConnectivity?.getState()?.status);
    const update = () => {
      if (!toast.isConnected || btn.dataset.starting) return;
      btn.disabled = offline();
      btn.hidden = btn.disabled;
      skip.classList.toggle("primary", btn.disabled);
      skip.classList.toggle("secondary", !btn.disabled);
      note.textContent = btn.disabled ? "Explore the map now. Open Quest when you reconnect to start." : "";
    };
    const dismiss = () => {
      window.removeEventListener("gwConnectionChanged", update);
      window.removeEventListener("gwSharedLinkOpened", dismiss);
      toast.remove();
      window.GridWildQuests?.renderQuestListIntoPage?.();
    };
    skip.onclick = dismiss;
    window.addEventListener("gwConnectionChanged", update);
    window.addEventListener("gwSharedLinkOpened", dismiss);
    update();
    btn.onclick = async () => {
      if (offline()) return update();
      if (!window.GridWildQuests?.startQuestFromRecipe) return dismiss();
      btn.dataset.starting = "1";
      btn.disabled = true;
      btn.textContent = "Starting...";
      note.textContent = "";
      skip.textContent = "Continue to map";

      const quest = await window.GridWildQuests.startQuestFromRecipe(
        {
          range: "anywhere",
          iconicTaxon: "Any",
          objectiveType: "any_observation",
          difficulty: 1,
          timeframe: "today",
          evidence: "photo_gps20",
          surveyId: "none",
          targetLocation: "anywhere",
          target: {
            mode: "anywhere",
            label: "Anywhere",
            radiusCells: null
          }
        },
        {
          title: "Beginner Quest: Observe any living thing",
          source: "onboarding",
          rewardXP: 100,
          autoEmbark: true,
          shouldContinue: () => toast.isConnected,
          onError: () => { note.textContent = "Couldn’t start the quest. Try again or explore the map now."; },
          openStatus: false
        }
      );

      if (quest) localStorage.removeItem(BEGINNER_KEY);
      if (quest || !toast.isConnected) return dismiss();
      delete btn.dataset.starting;
      btn.disabled = offline();
      btn.textContent = "Start exploring";
      skip.textContent = "Explore without a quest";
      if (btn.disabled) update();
    };
  }

  window.GridWildOnboarding = {
    launch: launchSplash,
    launchTour,
    showBeginnerQuest,
    beginnerDeferred: () => localStorage.getItem(BEGINNER_KEY) === "1",
    reset: function () {
      localStorage.removeItem(STORAGE_KEY);
      launchSplash();
    }
  };

  // A link can arrive just after the shell opens. Defer the automatic tour
  // for this launch without marking it completed for the next visit.
  let openedLink = false;
  window.addEventListener("gwSharedLinkOpened", () => {
    openedLink = true;
    document.querySelector(".gw-splash-card")?.closest(".gw-onboard-backdrop")?.remove();
  });
  document.addEventListener("DOMContentLoaded", () => {
    const params = new URLSearchParams(location.search);
    if (["vista", "party_report", "survey", "wildlist"].some(key => params.has(key)) ||
        window.GridWildPartyInvites?.hasLanding()) return;
    setTimeout(() => {
      if (!openedLink && !localStorage.getItem(STORAGE_KEY) && !window.GridWildPartyInvites?.hasLanding())
        launchSplash();
    }, 600);
  });
})();
