import "./stage.css";

import { Player } from "./player.ts";
import type { FromStage, ToStage } from "./protocol.ts";

const app = window.parent;
// Only the page that frames this one is listened to and told anything, so a page a component opens is neither.
const appOrigin =
  window.location.ancestorOrigins?.[0] ??
  (document.referrer ? new URL(document.referrer).origin : null);

function tell(message: FromStage) {
  if (app !== window && appOrigin !== null) {
    app.postMessage(message, appOrigin);
  }
}

const player = new Player(document.getElementById("canvas")!, tell);

function take(message: ToStage) {
  switch (message.type) {
    case "show":
      player.show(message);
      break;
    case "seek":
      player.seek(message.time);
      break;
    case "play":
      player.play(message);
      break;
    case "pause":
      player.pause();
      break;
    case "volume":
      player.setVolume(message.volume);
      break;
    case "there":
      tell({ type: "here" });
      break;
  }
}

window.addEventListener("message", ({ source, origin, data }) => {
  if (app !== window && source === app && origin === appOrigin) {
    take(data as ToStage);
  }
});

window.addEventListener("keydown", (event) => {
  const { key, code, ctrlKey, shiftKey, altKey, metaKey } = event;
  tell({ type: "key", key, code, ctrlKey, shiftKey, altKey, metaKey });
  // The browser's own keys stay its own, such as those that reload the page or open its tools.
  if (!/^F\d+$/.test(key) && !(ctrlKey && /^[rlti]$/i.test(key))) {
    event.preventDefault();
  }
});

// Text is measured as it is drawn, so the fonts most of it is in are there before anything is.
void Promise.allSettled([
  document.fonts.load('16px "Geist Variable"'),
  document.fonts.load('16px "Geist Mono Variable"'),
]).then(() => tell({ type: "ready" }));
