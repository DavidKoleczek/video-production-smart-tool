import { accent, box, clock, ease, heading, ink, layer, mix, monitor, muted, panel, path, plate, pointer, purple, smooth, span, text } from "./draw.js";

function switcher(c, current, t, time) {
  box(c, 18, 16, 281, 63, 12, "#f1f4f7", "#dfe5eb", 2);
  box(c, current ? 24 : 200, 22, current ? 171 : 93, 50, 9, "#ebe5fc", purple, 2.5);
  text(c, "Current", 110, 58, 31, current ? 560 : 430, current ? ink : muted, "center");
  text(c, "v4", 246, 58, 31, current ? 430 : 560, current ? muted : ink, "center");
  text(c, "3 changes", 373, 58, 30, 460, muted);
  path(c, new Path2D("M351 36l-11 11 11 11 M544 36l11 11 -11 11"), muted, 2.8);
  clock(c, time, 641, 58, 29);
  const p = smooth(t, 0.44, 1.17);
  layer(c, () => {
    c.globalAlpha = smooth(t, 0, 0.26) * (1 - smooth(t, 1.52, 1.91));
    pointer(c, mix(318, 127, p), mix(102, 53, p) - 33 * Math.sin(p * Math.PI), t, 1.25);
  });
}

function comparisonStrip(c, source, current, t, time) {
  const added = ease(t, 1.25, 1.69);
  const x = 28;
  const w = 788;
  const h = 139;
  const y = 108;
  const shots = current
    ? [["Apollo 10 map", 13, 0.39, "0.5 s longer"], ["Lunar craters", 15, 0.28, "+ Added"], ["Command module", 14, 0.33, "3 s later"]]
    : [["Apollo 10 map", 13, 0.33], ["Command module", 14, 0.67]];
  let left = x;
  for (const [label, id, fraction, diff] of shots) {
    const width = w * fraction - 6;
    box(c, left, y, width, h, 2, "#bfe8d5", "#7f8994", 1.5);
    text(c, label, left + 11, y + 31, 24, 490);
    const img = source[id];
    layer(c, () => {
      c.beginPath();
      c.rect(left + 1, y + 43, width - 2, 95);
      c.clip();
      for (let dx = 1; dx < width; dx += 152) {
        c.drawImage(img, 0, 27, img.width, 250, left + dx, y + 43, 151, 95);
      }
    });
    if (diff) {
      layer(c, () => {
        c.globalAlpha = added;
        if (id === 15) {
          c.setLineDash([8, 5]);
          box(c, left - 3, y - 4, width + 6, h + 8, 2, null, purple, 3);
        }
        box(c, left, y + h - 42, width, 42, 2, accent);
        text(c, diff, left + 12, y + h - 13, 24, 540);
      });
    }
    left += width + 6;
  }
  const playhead = x + (time - 14.5) / 9 * w;
  box(c, playhead - 1, y - 13, 3, 14, 0, ink);
  box(c, playhead - 1, y + 43, 3, current ? 54 : 95, 0, ink);
  box(c, playhead - 13, y - 15, 27, 9, 0, purple);
}

function siteWipe(c, site, t) {
  if (t >= 1.34) return;
  const push = smooth(t, 0, 1.36);
  const open = smooth(t, 0.62, 1.34);
  const radius = 535 * open;
  layer(c, () => {
    box(c, 17, 17, 898, 898 * 9 / 16, 6, null);
    c.clip();
    c.translate(466, 17 + 898 * 9 / 32);
    const scale = (898 / site.width) * (1.035 + 0.62 * push ** 2);
    c.drawImage(site, -site.width * 0.495 * scale, -site.height * 0.438 * scale,
      site.width * scale, site.height * scale);
    const iris = new Path2D();
    iris.arc(0, 0, radius, 0, 2 * Math.PI);
    if (radius > 0) {
      c.globalCompositeOperation = "destination-out";
      c.fill(iris);
      c.globalCompositeOperation = "source-over";
    }
    const rim = new Path2D();
    rim.arc(0, 0, Math.max(radius, 56 + 16 * push), 0, 2 * Math.PI);
    c.globalAlpha = smooth(t, 0.12, 0.52) * (1 - smooth(t, 1.03, 1.31));
    path(c, rim, "#fff", 7);
    path(c, rim, accent, 4);
  });
}

export function compare(state) {
  const { c, images, frame: { t, params } } = state;
  const current = params.view === "after";
  const time = 17.55 + Math.max(t - 1.25, 0) * 0.52;
  heading(c, params.heading, t);
  const move = ease(t, -0.15, 0.47);
  c.translate(98, 285 + 48 * (1 - move));
  panel(c, 0, 0, 932, 611, 18);
  monitor(state, 17, 17, 898, 0.53, 6, current ? 1.21 : 1.015, current ? -0.074 : 0);
  if (current) siteWipe(c, images.site, t - 1.25);
  box(c, 17, 17, current ? 156 : 82, 56, [6, 0, 4, 0], accent);
  text(c, current ? "Current" : "v4", 37, 56, 31, 525);
  c.drawImage(images.versions, 0, 456, 1186, 59, 12, 535, 908, 46);
  box(c, 19, 542, 100, 34, 0, "#e7ecf1");
  clock(c, time, 31, 568, 20);
  if (current) {
    box(c, 458, 549, 17, 19, 0, "#fff");
    for (const x of [460, 469]) box(c, x, 551, 4, 14, 0, ink);
  }
  c.translate(963, 0);
  c.scale(0.9, 0.9);
  panel(c, 0, 0, 840, 680, 19);
  c.drawImage(images.versions, 1199, 432, 389, 194, 16, 4, 808, 403);
  box(c, 90, 22, 430, 52, 0, "#fff");
  text(c, "Site 2 to lunar craters", 97, 58, 31, 530);
  c.translate(0, 406);
  box(c, 0, 0, 840, 2, 0, "#dfe5eb");
  comparisonStrip(c, images, current, t, time);
  switcher(c, current, t, time);
}

export function plan(state) {
  const { c, images: { plan }, frame: { t, params } } = state;
  heading(c, params.heading, t);
  const enter = ease(t, -0.15, 0.43);
  c.translate(80, 250 + 53 * (1 - enter));
  panel(c, 0, 0, 1760, 678);
  layer(c, () => {
    box(c, 0, 0, 1760, 678, 17, null);
    c.clip();
    c.drawImage(plan, 0, 0, 1600, 55, 0, 0, 1760, 60);
    c.drawImage(plan, 39, 142, 802, 420, 8, 109, 890, 466);
    box(c, 914, 60, 846, 618, 0, "#e7ecf1");
    c.drawImage(plan, 880, 100, 720, 54, 914, 64, 846, 63);
    c.drawImage(plan, 880, 896, 720, 73, 914, 576, 846, 86);
  });
  const play = smooth(t, 0.06, 0.47);
  layer(c, () => {
    c.globalAlpha *= 1 - smooth(t, 0.8, 1.13);
    pointer(c, mix(674, 799, play), mix(351, 310, play), t, 0.48, 0.88);
  });
  if (t > 0.48) {
    const x = 663 + 172 * span(t, 0.48, 2.62);
    box(c, x - 2, 325, 4, 124, 0, accent, "#ffffff", 1);
    box(c, x - 9, 323, 18, 9, 1, purple);
    box(c, 770, 290, 93, 36, 0, "#f1f4f7");
    text(c, "Pause", 797, 314, 17, 500);
    for (const left of [778, 785]) box(c, left, 302, 4, 12, 0, ink);
  }
  const now = 20.5 + t;
  box(c, 924, 579, 822, 19, 0, "#e7ecf1");
  box(c, 932, 587, 810, 5, 0, "#7f8994");
  box(c, 932, 587, now / 27 * 810, 5, 0, purple);
  box(c, 930 + now / 27 * 810, 580, 5, 18, 0, ink);
  box(c, 923, 602, 152, 46, 0, "#e7ecf1");
  clock(c, now, 941, 640, 30);
  if (t > 0.48) {
    box(c, 1322, 616, 30, 26, 0, "#fff");
    for (const x of [1328, 1340]) box(c, x, 620, 6, 18, 0, ink);
  }
  monitor(state, 948, 126, 778, 0.64, 0);
  c.translate(948, 126);
  c.scale(778 / 1920, 778 / 1920);
  plate(c, params.title, params.detail, t - 0.47, 77);
}

export function inspector(state) {
  const { c, images: { timeline }, frame: { t, params } } = state;
  const zoom = smooth(t, 1.78, 2.64);
  const scale = mix(1.045, 1920 / 670, zoom);
  heading(c, params.heading, t, 139);
  c.translate(960, mix(615 + 61 * (1 - ease(t, -0.12, 0.44)), 540, zoom));
  c.scale(scale, scale);
  c.translate(-mix(800, 980, zoom), -mix(405, 301, zoom));
  panel(c, 0, 0, 1600, 810, 16);
  layer(c, () => {
    box(c, 0, 0, 1600, 810, 16, null);
    c.clip();
    c.drawImage(timeline, 0, 0, 1600, 557, 0, 0, 1600, 557);
    c.drawImage(timeline, 0, 602, 1600, 253, 0, 557, 1600, 253);
    box(c, 600, 99, 760, 396, 0, "#e7ecf1");
  });
  monitor(state, 644, 112, 672, 0.42);
  c.translate(644, 112);
  c.scale(672 / 1920, 672 / 1920);
  const drag = smooth(t, 0.77, 1.44);
  const select = 1 - smooth(t, 1.55, 1.96);
  const y = mix(495, 270, drag);
  const labelWidth = text(c, params.title, 960, y + 10, 108, 640, "#fff", "center", -0.036);
  const subWidth = text(c, params.detail, 960, y + 82, 39, 430, "#fff", "center");
  const width = Math.max(labelWidth, subWidth) + 46;
  layer(c, () => {
    c.globalAlpha = select;
    box(c, 960 - width / 2, y - 90, width, 193, 0, null, accent, 3);
    for (const x of [960 - width / 2, 960 + width / 2]) {
      for (const top of [y - 90, y + 103]) box(c, x - 10, top - 10, 20, 20, 1, accent, "#fff");
    }
    box(c, 958, y + 103, 4, 54, 0, accent);
    box(c, 947, y + 146, 26, 26, 13, accent, "#fff");
    const p = smooth(t, 0, 0.74);
    pointer(c, mix(1670, 1280, p), mix(913, y + 81, p), t, 0.76, 2.1);
  });
}
