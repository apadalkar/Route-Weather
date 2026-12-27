// Bottom sheet with three resting heights: peek, mid and full.
// On wide screens CSS turns it into a fixed side panel and dragging is off.
const wide = matchMedia("(min-width: 760px)");

export function createSheet({ sheet, handle, grabber, body, midHeight }) {
  let at = "mid";
  let visible = 0;
  let moved = false;

  const full = () => sheet.offsetHeight;
  const stops = () => {
    const peek = handle.offsetHeight;
    return { peek, mid: Math.max(peek, Math.min(full(), midHeight())), full: full() };
  };
  const show = (px) => {
    visible = px;
    document.documentElement.style.setProperty("--sheet", `${Math.round(px)}px`);
  };
  function snap(to = at) {
    at = to;
    document.body.classList.remove("dragging");
    show(stops()[at]);
    grabber.setAttribute("aria-expanded", String(at === "full"));
    if (at !== "full") body.scrollTop = 0;
  }

  let drag = null;
  const begin = (y) => { drag = { y, from: visible, last: y, t: performance.now(), v: 0 }; moved = true; document.body.classList.add("dragging"); };
  const move = (y) => {
    const now = performance.now();
    drag.v = 0.6 * drag.v + 0.4 * ((drag.last - y) / Math.max(1, now - drag.t));
    drag.last = y; drag.t = now;
    const { peek, full: top } = stops();
    let px = drag.from + drag.y - y;
    if (px > top) px = top;
    if (px < peek) px = peek - (peek - px) * 0.3; // resist past the lowest stop
    show(px);
  };
  const end = () => {
    if (!drag) return;
    const flick = performance.now() - drag.t < 80 ? drag.v : 0;
    drag = null;
    const goal = visible + flick * 220; // where a flick would carry it
    const s = stops();
    snap(Object.keys(s).reduce((a, b) => (Math.abs(s[b] - goal) < Math.abs(s[a] - goal) ? b : a)));
  };

  // Touch: drag from anywhere, unless the content should scroll instead.
  let touch = null;
  sheet.addEventListener("touchstart", (e) => {
    moved = false;
    if (drag) { touch = null; return end(); }
    touch = wide.matches || e.touches.length > 1 ? null
      : { x: e.touches[0].clientX, y: e.touches[0].clientY, inHandle: handle.contains(e.target) };
  }, { passive: true });
  sheet.addEventListener("touchmove", (e) => {
    if (!touch) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (!drag) {
      const dx = x - touch.x, dy = y - touch.y;
      if (Math.hypot(dx, dy) < 5) return;
      const canDrag = touch.inHandle || at !== "full" || (body.scrollTop <= 0 && dy > 0);
      if (Math.abs(dx) > Math.abs(dy) || !canDrag) { touch = null; return; }
      begin(y);
    }
    e.preventDefault();
    move(y);
  }, { passive: false });
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);

  // Mouse: drag by the header.
  handle.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button || wide.matches) return;
    moved = false;
    const y0 = e.clientY;
    const onMove = (m) => {
      if (!drag && Math.abs(m.clientY - y0) > 4) begin(y0);
      if (drag) move(m.clientY);
    };
    const onUp = () => { removeEventListener("pointermove", onMove); end(); };
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp, { once: true });
  });
  handle.addEventListener("click", (e) => {
    if (moved) { e.stopPropagation(); moved = false; return; }
    if (e.target.closest("button:not(.grabber)")) return;
    if (!wide.matches) snap(at === "peek" ? "mid" : at === "mid" ? "full" : "mid");
  }, true);

  // Typing or tabbing through the panel needs the room.
  body.addEventListener("focusin", (e) => {
    if (!wide.matches && e.target.matches("input:not([type]), :focus-visible:not([type=radio])") && at !== "full") snap("full");
  });
  addEventListener("resize", () => snap());

  return {
    snap,
    get at() { return at; },
    /** Map area hidden by the panel, as Leaflet padding. */
    covered() {
      const s = stops();
      return wide.matches ? { left: sheet.offsetLeft + sheet.offsetWidth, bottom: 0 } : { left: 0, bottom: at === "peek" ? s.peek : s.mid };
    },
  };
}
