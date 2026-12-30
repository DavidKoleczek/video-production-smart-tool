import { accent, box, clock, ease, heading, ink, layer, mix, monitor, muted, panel, path, pointer, purple, smooth, span, text } from "./draw.js";

export function sendButton(c, x, y, ready) {
  box(c, x - 32, y - 32, 64, 64, 14, ready ? accent : "#e2e7ed");
  path(c, new Path2D(`M${x} ${y+16} v-32 m-14 14 l14 -14 14 14`), ready ? ink : "#89919a", 3);
}

function wrap(c, message, size, width) {
  const lines = [];
  let line = "";
  c.font = `425 ${size}px "Geist Variable"`;
  c.letterSpacing = `${-size * 0.018}px`;
  for (const word of message.split(" ")) {
    if (line && c.measureText(line + word).width > width) {
      lines.push(line);
      line = "";
    }
    line += word + " ";
  }
  lines.push(line.trimEnd());
  return lines;
}

export function markedMessage(c, image, message) {
  box(c, 20, 20, 716, 410, 14, "#f1f4f7", "#7f8994", 2);
  c.drawImage(image, 1201, 813, 196, 31, 44, 45, 368, 58);
  const lines = wrap(c, message, 34, 654);
  lines.forEach((line, i) => text(c, line, 48, 164 + 46 * i, 34, 425));
  c.drawImage(image, 1200, 911, 155, 36, 43, 337, 310, 72);
  sendButton(c, 678, 373, true);
}

function chip(c, x, y, width, title, time, fill, active = false, result = false) {
  layer(c, () => {
    c.translate(x, y);
    const height = result ? 56 : 47;
    box(c, 0, 0, width, height, 7, active ? "#ebe5fc" : "#fff",
      active ? purple : "#d5dce4", active ? 3 : 2);
    box(c, 1, 1, height - 2, height - 2, [6, 0, 0, 6], fill);
    if (result) {
      const marker = new Path2D("M14 40h28 M17 38V27h5v11 M26 38V16h5v22 M35 38V23h5v15");
      path(c, marker, ink, 2);
    } else {
      box(c, 11, 12, 25, 23, 1, null, ink, 2);
      path(c, new Path2D("M17 12v23 M30 12v23 M11 20h6 M30 20h6 M11 27h6 M30 27h6"), ink, 2);
    }
    text(c, title, height + 12, height / 2 + 8, result ? 28 : 23, 530);
    text(c, time, width - 13, height / 2 + 7, result ? 23 : 19, 450, muted, "right", 0, true);
  });
}

function request(c, image, message, t, progress) {
  const width = mix(667, 590, progress);
  const height = mix(437, 177, progress);
  const size = mix(36, 30, progress);
  const typed = Math.floor(span(t, 0.16, 2.58) * message.length);
  layer(c, () => {
    c.translate(994 + 134 * progress, 174 - 37 * progress);
    box(c, 0, 0, width, height, 14, "#f1f4f7", progress > 0.5 ? "#dfe5eb" : "#7f8994", 2);
    chip(c, 22, 20, 265, "Gemini 8", "0:04:00", "#f6c6d3");
    chip(c, 299, 20, 261, "Apollo 4", "0:08:15", "#d6c8f5");
    const lines = wrap(c, message, 36, 611);
    let count = typed;
    for (let i = 0; i < lines.length; i++) {
      const baseline = mix(132, 113, progress) + i * size * 1.34;
      const length = text(c, lines[i].slice(0, Math.max(count, 0)), 24, baseline, size, 425);
      if (count >= 0 && count <= lines[i].length && t < 3.47) {
        box(c, 26 + length, baseline - 0.84 * size, 2.8, size, 0, ink);
      }
      count -= lines[i].length;
    }
    c.globalAlpha = 1 - smooth(t, 3.48, 3.73);
    c.drawImage(image, 1200, 911, 155, 36, 23, height - 93, 310, 72);
    sendButton(c, width - 58, height - 57, typed > 0);
  });
  const go = smooth(t, 2.54, 3.22);
  layer(c, () => {
    c.globalAlpha = smooth(t, 2.25, 2.55) * (1 - smooth(t, 3.42, 3.61));
    pointer(c, mix(1310, 1597, go), mix(456, 550, go) - 42 * Math.sin(go * Math.PI), t, 3.32);
  });
}

function results(c, image, t) {
  if (t < 0.42) return;
  const done = ease(t, 0.62, 1.05);
  layer(c, () => {
    c.translate(1128, 344 + 26 * (1 - done));
    c.globalAlpha = smooth(t, 0.42, 0.85);
    text(c, "Added both labels.", 3, 30, 32, 475);
    box(c, 0, 60, 590, 301, 12, "#fff", "#dfe5eb", 2);
    text(c, "v4", 24, 108, 28, 510, purple);
    text(c, "Label both clips", 75, 108, 29, 550);
    text(c, "2 added", 563, 108, 25, 440, muted, "right");
    chip(c, 24, 131, 471, "Agena target", "0:06:15", "#fbd3bc", t < 3, true);
    chip(c, 24, 201, 471, "Interstage ring", "0:10:24", "#fbd3bc", t >= 3, true);
    c.drawImage(image, 1201, 449, 248, 35, 20, 276, 425, 60);
    const move = smooth(t, 2.05, 2.96);
    c.globalAlpha = smooth(t, 1.85, 2.21) * (1 - smooth(t, 3.24, 3.59));
    pointer(c, mix(527, 272, move), mix(133, 236, move) + 18 * Math.sin(move * Math.PI), t, 3);
  });
}

function timeline(c, hero, t, now, show) {
  if (!show) return;
  layer(c, () => {
    c.beginPath();
    c.rect(0, 796, 1750, 278 * show);
    c.clip();
    c.drawImage(hero, 4, 619, 1405, 339, 0, 796, 1100, 268);
    c.drawImage(hero, 723, 619, 6, 339, 568, 796, 5, 268);
    const x = 206 + now * 31.53;
    box(c, 529, 797, 100, 27, 0, "#fff");
    box(c, x - 44, 799, 88, 24, 1, accent);
    clock(c, now, x - 38, 817, 18.5);
    box(c, x - 1, 823, 2, 235, 0, purple);
    c.drawImage(hero, 1444, 866, 459, 156, 1127, 837, 593, 202);
    const select = smooth(t, 3.8, 4);
    if (select > 0) {
      c.globalAlpha = select;
      box(c, 669, 988, 89, 68, 3, "#b39df229", purple, 3);
    }
    const go = smooth(t, 3.21, 3.94);
    c.globalAlpha = smooth(t, 3.12, 3.39) * (1 - smooth(t, 4.09, 4.34));
    pointer(c, mix(559, 727, go) + 24 * Math.sin(go * Math.PI), mix(772, 1022, go), t, 4, 0.84);
  });
}

function workspace(state, elapsed, second) {
  const { c, images: { agena, hero }, frame: { params } } = state;
  const sent = elapsed - 3.5;
  const shift = smooth(sent, 0, 0.71);
  const reveal = second ? smooth(sent, 4.32, 5.08) : 0;
  const w = mix(1700, 1750, shift);
  const h = mix(648, 796, shift) + reveal * 271;
  const side = mix(957, 1100, shift);
  const zoom = mix(1, 0.87, reveal);
  const apollo = sent < 7 ? 10.8 + (sent - 3) * 0.56 : 16.55 + sent - 7;
  const now = second ? apollo : 4 + elapsed * 0.6;
  layer(c, () => {
    c.globalAlpha = second ? 1 - smooth(sent, 4.19, 4.53) : 1;
    heading(c, params.heading, elapsed, mix(189, 151, shift));
  });
  c.translate(960 - w * zoom / 2, mix(278 - shift * 63, 75, reveal) + 68 * (1 - ease(elapsed, -0.08, 0.43)));
  c.scale(zoom, zoom);
  panel(c, 0, 0, w, h);
  layer(c, () => {
    box(c, 0, 0, w, h, 17, null);
    c.clip();
    c.drawImage(agena, 0, 0, 1600, 55, 0, 0, w, 60);
    if (sent > 0.53) {
      box(c, w * 0.861, 11, 32, 36, 0, "#fff");
      text(c, "v4", w * 0.864, 36, 17.5, 460, muted);
    }
    if (reveal) {
      c.globalAlpha = reveal;
      c.drawImage(hero, 565, 10, 358, 53, 632, 7, 305, 46);
      c.globalAlpha = 1;
    }
    box(c, 0, 60, side, h - 60, 0, "#e7ecf1");
    box(c, side, 60, 2, h - 60, 0, "#dfe5eb");
    path(c, new Path2D(`M${side+28} 84h24 m-24 8h24 m-24 8h24`), muted, 2);
    text(c, "Spaceflight labels", side + 74, 103, 27, 540);
    text(c, "+  New chat", w - 31, 103, 26, 485, ink, "right");
    box(c, side, 121, w - side, 2, 0, "#dfe5eb");
    if (second) timeline(c, hero, sent - 3, now, reveal);
  });
  const width = side - 57;
  const top = 85 + shift * 9;
  const baseline = top + width * 9 / 16 + 39;
  clock(c, now, 29, baseline, 24);
  box(c, 191, baseline - 11, side - 230, 5, 1, "#8b949f");
  box(c, 191, baseline - 11, now / 27 * (side - 230), 5, 1, purple);
  box(c, 189 + now / 27 * (side - 230), baseline - 19, 5, 21, 0, ink);
  if (shift > 0.78) {
    layer(c, () => {
      c.globalAlpha = smooth(shift, 0.78, 1);
      c.translate(side / 2, 739 - (1 - shift) * 147);
      c.drawImage(agena, 483, 917, 208, 51, -104, 0, 208, 51);
      box(c, -11, 15, 22, 20, 0, "#fff");
      for (const left of [-7, 3]) box(c, left, 17, 5, 16, 0, ink);
    });
  }
  request(c, agena, params.message, elapsed, shift);
  results(c, agena, sent);
  monitor(state, 28, top, width, second ? 0.61 : 0.46);
  c.translate(28, top);
  c.scale(width / 1920, width / 1920);
}

export function chat(state) {
  workspace(state, state.frame.t, false);
}

export function leader(c, x, y, r, endX, endY, t, title, detail, size) {
  const draw = ease(t, 0, 0.46);
  if (!draw) return;
  const line = ease(t, 0.17, 0.67);
  const label = smooth(t, 0.29, 0.55);
  const bend = endX - (endX - x) * 0.3;
  const angle = Math.atan2(endY - y, bend - x);
  const sx = x + Math.cos(angle) * r;
  const sy = y + Math.sin(angle) * r;
  const circle = new Path2D();
  circle.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * draw);
  layer(c, () => {
    c.shadowColor = "#1e164c88";
    c.shadowBlur = 4;
    path(c, circle, accent, 6);
    if (line) {
      const front = Math.min(line / 0.78, 1);
      const link = new Path2D();
      link.moveTo(sx, sy);
      link.lineTo(mix(sx, bend, front), mix(sy, endY, front));
      if (line > 0.78) link.lineTo(mix(bend, endX, (line - 0.78) / 0.22), endY);
      path(c, link, accent, 4.5);
    }
  });
  layer(c, () => {
    const echo = span(t, 0.52, 1.55);
    c.globalAlpha = 0.65 * (1 - echo) ** 2 * span(echo, 0, 0.13);
    const wave = new Path2D();
    wave.arc(x, y, r * (1 + echo * 0.9), 0, 2 * Math.PI);
    path(c, wave, accent, 4);
  });
  if (!label) return;
  layer(c, () => {
    c.globalAlpha = label;
    c.translate(endX + (1 - label) * 23, endY);
    c.font = `620 ${size}px "Geist Variable"`;
    const headline = c.measureText(title).width;
    c.font = `410 ${size * 0.68}px "Geist Variable"`;
    const width = Math.max(headline, c.measureText(detail).width) + size * 1.55;
    box(c, 0, -1.62 * size, width, 3.24 * size, 1, "#fff");
    c.clip();
    text(c, title, 0.8 * size, -0.15 * size, size, 620);
    text(c, detail, 0.8 * size, 0.92 * size, 0.68 * size, 410, "#44494f");
  });
}

export function overview(state) {
  const { c, frame: { t, params } } = state;
  workspace(state, 3.5 + t, false);
  leader(c, 574 - t * 15, 740 + t * 26, 89, 912, 320, t - 0.52, params.title, params.detail, 72);
}

export function staging(state) {
  const { c, frame: { t, params } } = state;
  workspace(state, 6.5 + t, true);
  const x = 914 - 41 * t;
  const y = 375 + 12 * t;
  const radius = mix(186, 95, span(t, 0, 4));
  leader(c, x, y, radius, 1150, 320, t - 0.08, params.title, params.detail, 70);
}
