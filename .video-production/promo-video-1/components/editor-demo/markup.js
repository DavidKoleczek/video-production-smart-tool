import { box, clock, ease, heading, ink, layer, mix, monitor, panel, path, pointer, red, smooth, text } from "./draw.js";
import { markedMessage } from "./chat.js";

function note(c, number, label, x, y, right, t) {
  if (t < 0) return;
  const k = ease(t, 0, 0.25);
  layer(c, () => {
    c.translate(x, y + 18 * (1 - k));
    c.globalAlpha = k;
    c.font = '470 40px "Geist Variable"';
    c.letterSpacing = "-0.72px";
    const width = c.measureText(label).width + 44;
    const pos = right ? 42 : -width - 42;
    box(c, -35, -35, 70, 70, 12, red, "#fff", 3);
    text(c, number, 0, 14, 40, 640, "#fff", "center");
    box(c, pos, -35, width, 70, 12, "#fff", "#7f8994", 2);
    text(c, label, pos + 22, 14, 40, 470);
  });
}

function marks(c, t, params) {
  const draw = smooth(t, 0.72, 1.37);
  const line = smooth(t, 1.97, 2.34);
  const angle = -Math.PI / 2 + draw * Math.PI * 2;
  const px = 950 + 156 * Math.cos(angle);
  const py = 520 + 156 * Math.sin(angle);
  const ax = mix(597, 763, line);
  const ay = mix(830, 688, line);
  if (draw) {
    const ring = new Path2D();
    ring.arc(950, 520, 156, -Math.PI / 2, angle);
    path(c, ring, "#fff", 15);
    path(c, ring, red, 8);
  }
  note(c, "1", params.title, 789, 354, true, t - 1.29);
  if (line) {
    const arrow = new Path2D(`M597 830 L${ax} ${ay} m-42 9 l42 -9 -14 40`);
    path(c, arrow, "#fff", 16);
    path(c, arrow, red, 8);
  }
  note(c, "2", params.detail, 552, 853, false, t - 2.3);
  const start = smooth(t, 0.38, 0.72);
  const go = smooth(t, 1.43, 1.96);
  const x = mix(mix(530, px, start), ax, go);
  const y = mix(mix(-64, py, start), ay, go);
  layer(c, () => {
    c.globalAlpha = smooth(t, 0.31, 0.48) * (1 - smooth(t, 2.4, 2.78));
    pointer(c, x, y, t, t < 1.45 ? 0.72 : 1.97, 1.28);
  });
}

export function markup(state) {
  const { c, images: { mark }, frame: { t, params } } = state;
  const send = smooth(t, 2.78, 3.42);
  const w = mix(1252, 966, send);
  const x = mix(334, 81, send);
  const y = mix(278, 363, send);
  heading(c, params.heading, t, 147);
  panel(c, x - 16, y - 93, w + 32, 0.5625 * w + 109);
  box(c, x, y - 77, w, 61, 4, "#e7ecf1");
  c.drawImage(mark, 8, 59, 398, 36, x, y - 77, 674, 61);
  clock(c, 16.55 + Math.min(t, 0.75), x + w - 127, y - 37, 24);
  const toolX = t < 1.72 ? x + 441 : x + 496;
  box(c, x + 352, y - 74, 59, 56, 3, "#e7ecf1");
  box(c, x + 376, y - 55, 20, 18, 0, null, ink, 2);
  box(c, toolX - 23, y - 69, 46, 46, 7, "#b39df241", "#5a3ec8", 2);
  monitor(state, x, y, w, 0.55);
  layer(c, () => {
    c.translate(x, y);
    c.scale(w / 1920, w / 1920);
    marks(c, t, params);
  });
  if (send > 0) {
    layer(c, () => {
      c.translate(1100 + (1 - send) * 845, 394);
      panel(c, 0, 0, 756, 450, 17);
      markedMessage(c, mark, params.message);
      const go = smooth(t, 5.02, 5.65);
      c.globalAlpha = smooth(t, 4.7, 5.02);
      pointer(c, mix(446, 674, go), mix(298, 366, go) + 22 * Math.sin(go * Math.PI), t, 5.74);
    });
  }
}
