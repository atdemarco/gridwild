// Rotate the real HUD buttons so their existing handlers and states stay intact.
(function () {
  const wheel = document.querySelector(".gw-hud-toolband");
  if (!wheel || !window.PointerEvent) return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pitch = 56; // pixels per item at the front of the drum
  let tools = [];
  let position = 0;
  let target = 0;
  let drag = null;
  let tapButton = null;
  let animation = 0;
  let idleTimer;
  const wrap = (n) => ((n % tools.length) + tools.length) % tools.length;
  const offset = (i) => wrap(i - position + tools.length / 2) - tools.length / 2;

  function wake() {
    clearTimeout(idleTimer);
    wheel.classList.remove("is-idle");
    if (!drag && !animation) {
      idleTimer = setTimeout(() => wheel.classList.add("is-idle"), 3000);
    }
  }

  function paint() {
    const center = wrap(Math.round(position));
    tools.forEach((button, i) => {
      const d = offset(i);
      const distance = Math.abs(d);
      // Project an arc onto the screen. Hide the return side before it wraps.
      const angle = d * 0.46;
      const y = (pitch / 0.46) * Math.sin(angle);
      const scale = 1 - 0.09 * distance - 0.045 * distance ** 2;
      const opacity = Math.max(0, 1 - 0.22 * distance - 0.055 * distance ** 2);
      const visible = distance < 2.7;
      button.style.visibility = visible ? "visible" : "hidden";
      button.style.transform = `translate(-50%, -50%) translateY(${y}px) scale(${scale}, ${scale * (0.62 + 0.38 * Math.cos(angle))})`;
      button.style.setProperty("--tool-opacity", opacity);
      button.classList.toggle("is-centered", i === center);
      button.classList.toggle("is-neighbor", wrap(i - center) === 1 || wrap(center - i) === 1);
      button.tabIndex = i === center ? 0 : -1;
    });
  }

  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
  }

  // A cubic ease-out starts at three times average speed. Matching its
  // initial slope to the release velocity lets momentum end on a detent.
  function snap(next, velocity = 0) {
    stop();
    target = Math.round(next);
    const from = position;
    const travel = target - from;
    const duration =
      velocity && travel * velocity > 0
        ? Math.max(150, Math.min(630, (3 * travel) / velocity))
        : 190 + 42 * Math.abs(travel);
    const start = performance.now();
    function frame(now) {
      const t = reduced.matches || !travel ? 1 : Math.max(0, Math.min(1, (now - start) / duration));
      if (t < 1) {
        position = from + travel * (1 - (1 - t) ** 3);
        animation = requestAnimationFrame(frame);
      } else {
        position = target = wrap(target);
        animation = 0;
        wake();
      }
      paint();
    }
    clearTimeout(idleTimer);
    wheel.classList.remove("is-idle");
    frame(start);
  }

  function refresh() {
    const current = tools.length && tools[wrap(Math.round(position))];
    tools = Array.from(wheel.querySelectorAll(":scope > .gw-hud-round-btn"));
    if (!tools.length) return;
    stop();
    position = target = Math.max(0, tools.indexOf(current));
    paint();
    wake();
  }

  function down(e) {
    if (e.button !== 0 || drag) return;
    tapButton = null;
    e.preventDefault();
    const button = e.target.closest("button");
    const stride = (pitch * wheel.getBoundingClientRect().height) / wheel.offsetHeight;
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      lastY: e.clientY,
      time: e.timeStamp,
      button,
      stride,
      from: position,
      moving: false,
      velocity: 0,
      canActivate: !animation || Math.abs(position - target) < 0.07
    };
    stop();
    wake();
    if (button?.hasAttribute("data-wheel-hold") && drag.canActivate && button.classList.contains("is-centered")) {
      const gesture = drag;
      gesture.timer = setTimeout(() => {
        if (drag !== gesture || gesture.moving || document.hidden) return;
        gesture.canActivate = false;
        button.dispatchEvent(new CustomEvent("gwWheelHold"));
      }, 650);
    }
    (button || wheel).setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag || drag.id !== e.pointerId) return;
    const dy = drag.y - e.clientY;
    if (!drag.moving && Math.hypot(e.clientX - drag.x, dy) < 6) return;
    drag.moving = true;
    wheel.classList.add("is-dragging");
    const dt = Math.max(1, e.timeStamp - drag.time);
    const speed = (drag.lastY - e.clientY) / (drag.stride * dt);
    drag.velocity += (speed - drag.velocity) * (1 - Math.exp(-dt / 36));
    drag.lastY = e.clientY;
    drag.time = e.timeStamp;
    position = drag.from + dy / drag.stride;
    paint();
  }
  function release(e) {
    if (!drag || drag.id !== e.pointerId) return;
    const cancelled = e.type !== "pointerup";
    if (!cancelled && (e.clientY !== drag.lastY || (!drag.moving && e.clientX !== drag.x))) move(e);
    const gesture = drag;
    clearTimeout(gesture.timer);
    drag = null;
    wheel.classList.remove("is-dragging");
    if (cancelled) return snap(position);
    if (gesture.moving) {
      const speed = gesture.velocity * Math.exp(-(e.timeStamp - gesture.time) / 52);
      const velocity = reduced.matches ? 0 : Math.max(-0.025, Math.min(0.025, speed));
      snap(position + velocity * 155, velocity);
      return;
    }
    const index = tools.indexOf(gesture.button);
    if (index < 0) return snap(position);
    const delta = offset(index);
    snap(position + delta);
    if (gesture.canActivate && Math.abs(delta) < 0.08) tapButton = gesture.button;
  }

  wheel.classList.add("gw-tool-wheel");
  wheel.setAttribute("role", "toolbar");
  wheel.setAttribute("aria-orientation", "vertical");
  wheel.setAttribute("aria-label", "GridWild Tool Wheel");
  wheel.addEventListener("pointerdown", down);
  wheel.addEventListener("pointermove", move);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    wheel.addEventListener(type, release);

  // Let the browser deliver the actual tap. Opening a panel on pointerup
  // would let the subsequent touch click land on the new backdrop.
  wheel.addEventListener(
    "click",
    (e) => {
      if (!e.detail) return;
      const activate = tapButton;
      tapButton = null;
      if (activate && activate.contains(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true
  );
  for (const type of ["dblclick", "contextmenu", "dragstart"])
    wheel.addEventListener(type, (e) => e.preventDefault());

  let scroll = 0;
  let lastScroll = -Infinity;
  wheel.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (drag || !e.deltaY) return;
      if (e.timeStamp - lastScroll > 150 || scroll * e.deltaY < 0) scroll = 0;
      lastScroll = e.timeStamp;
      scroll += e.deltaMode ? Math.sign(e.deltaY) * pitch : e.deltaY;
      if (Math.abs(scroll) >= pitch / 2) {
        snap(target + Math.sign(scroll));
        scroll = 0;
      } else wake();
    },
    { passive: false }
  );
  function centerTool(index) {
    stop();
    position = target = wrap(index);
    paint();
    wake();
  }
  wheel.addEventListener("gwTourHighlight", (e) => {
    const index = tools.indexOf(e.target);
    if (!drag && index >= 0) centerTool(index);
  });
  wheel.addEventListener("keydown", (e) => {
    if (drag) return;
    const next = { ArrowUp: target - 1, ArrowDown: target + 1, Home: 0, End: tools.length - 1 }[
      e.key
    ];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    centerTool(next);
    tools[target].focus({ preventScroll: true });
  });
  wheel.addEventListener("focusin", wake);
  // The book and selection tools register independently during startup.
  new MutationObserver(refresh).observe(wheel, { childList: true });
  refresh();
})();
