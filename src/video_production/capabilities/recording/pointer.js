// Draws a mouse pointer in a page that is recorded, where whoever operates the page has it, and a ring where they click.
// The browser is hidden and has none of its own. web.py runs it in every document, apart from the page's own scripts.
(() => {
  const host = document.createElement("video-production-pointer");
  host.inert = true;
  host.ariaHidden = "true";
  host.style.cssText = "all: initial !important; position: fixed !important; inset: 0 !important; pointer-events: none !important; z-index: 2147483647 !important";
  // The page cannot reach into a closed one, and its styles do not apply there.
  const inside = host.attachShadow({ mode: "closed" });
  inside.innerHTML = `<style>
    div { position: fixed; top: 0; left: 0 }
    svg { display: block; width: 26px; height: 26px; overflow: visible; filter: drop-shadow(0 1px 2px #0008); transform-origin: 0 0; transition: transform 0.08s }
    .is-down svg { transform: scale(0.8) }
    i { position: absolute; width: 56px; height: 56px; margin: -28px; border-radius: 50%; background: #3b82f659; border: 2px solid #3b82f6; box-sizing: border-box; animation: ring 0.45s ease-out forwards }
    @keyframes ring { from { transform: scale(0.1) } to { opacity: 0 } }
  </style><div hidden><svg viewBox="0 0 24 24"><path d="M0 0 14 9 8 10.5 4.5 16Z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round" /></svg></div>`;
  const pointer = inside.querySelector("div");

  const draw = (x, y) => {
    if (!host.isConnected) document.documentElement?.append(host);
    pointer.hidden = false;
    pointer.style.transform = `translate(${x}px, ${y}px)`;
  };
  // A page that was just opened has it where it was in the one before.
  globalThis.pointAt = (x, y) => {
    draw(x, y);
    addEventListener("DOMContentLoaded", () => draw(x, y), { once: true });
  };

  const follow = (event) => {
    if (!event.isTrusted) return;
    draw(event.clientX, event.clientY);
    if (window === top) globalThis.pointed?.(JSON.stringify([event.clientX, event.clientY]));
    pointer.classList.toggle("is-down", event.buttons > 0);
    if (event.type !== "pointerdown") return;
    const ring = document.createElement("i");
    ring.style.cssText = `left: ${event.clientX}px; top: ${event.clientY}px`;
    ring.onanimationend = () => ring.remove();
    inside.append(ring);
  };
  // It left the document, such as into a frame in it, which has one of its own.
  const leave = (event) => {
    if (!event.relatedTarget || event.relatedTarget.localName === "iframe") pointer.hidden = true;
  };
  const listening = { pointermove: follow, pointerdown: follow, pointerup: follow, pointerout: leave };
  for (const [type, listener] of Object.entries(listening)) addEventListener(type, listener, true);
  globalThis.removePointer = () => {
    for (const [type, listener] of Object.entries(listening)) removeEventListener(type, listener, true);
    host.remove();
  };
})();
