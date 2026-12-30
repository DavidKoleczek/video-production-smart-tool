export const ink = "#12161c";
export const paper = "#e7ecf1";
export const accent = "#b39df2";
export const purple = "#5a3ec8";
export const muted = "#56606b";
export const red = "#e5352b";
export const clamp = x => Math.min(1, Math.max(0, x));
export const mix = (a, b, p) => a + (b - a) * p;
export const span = (x, a, b) => clamp((x - a) / (b - a));
export const ease = (x, a, b) => 1 - (1 - span(x, a, b)) ** 4;
export const smooth = (x, a, b) => {
  const s = span(x, a, b);
  return s * s * (3 - 2 * s);
};

export function layer(c, f) {
  c.save();
  f();
  c.restore();
}

export function box(c, x, y, w, h, r, fill, stroke, size = 1) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = size;
    c.stroke();
  }
}

export function panel(c, x, y, w, h, r = 17, fill = "#fff") {
  layer(c, () => {
    c.shadowOffsetY = 15;
    c.shadowBlur = 40;
    c.shadowColor = "#24344422";
    box(c, x, y, w, h, r, fill);
    c.shadowOffsetY = 3;
    c.shadowBlur = 9;
    c.shadowColor = "#12161c20";
    box(c, x, y, w, h, r, fill, "#12161c17");
  });
}

export function text(c, label, x, y, size, weight = 440, color = ink, align = "left", spacing = -0.018, mono = false) {
  c.font = `${weight} ${size}px "${mono ? "Geist Mono Variable" : "Geist Variable"}", sans-serif`;
  c.textAlign = align;
  c.letterSpacing = `${spacing * size}px`;
  c.fillStyle = color;
  c.fillText(label, x, y);
  return c.measureText(label).width;
}

export function heading(c, label, t, y = 155) {
  layer(c, () => {
    const a = ease(t, -0.09, 0.32);
    c.globalAlpha *= a;
    c.translate(946, y + (1 - a) * 66);
    const width = text(c, label, 0, 0, 94, 612, ink, "center", -0.036);
    const size = 25 * ease(t, 0.06, 0.28);
    box(c, width / 2 + 10, -size, size, size, 0, accent);
  });
}

export function path(c, shape, color, width = 3) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineJoin = "round";
  c.lineCap = "round";
  c.stroke(shape);
}

export function pointer(c, x, y, t, press, scale = 1) {
  layer(c, () => {
    const hit = t - press;
    const s = scale * (1 - 0.22 * Math.exp(-((hit * 13) ** 2)));
    c.translate(x, y);
    if (hit > 0 && hit < 0.34) {
      const ring = new Path2D();
      ring.arc(0, 0, (10 + ease(hit, 0, 0.34) * 42) * scale, 0, Math.PI * 2);
      layer(c, () => {
        c.globalAlpha *= 1 - smooth(hit, 0, 0.34);
        path(c, ring, purple, 4);
      });
    }
    c.scale(s, s);
    c.shadowOffsetY = 4;
    c.shadowBlur = 6;
    c.shadowColor = "#10131b66";
    const arrow = new Path2D("M0 0 L7 43 L16 32 L24 48 L31 44 L23 29 L38 28 Z");
    c.fillStyle = "#fff";
    c.fill(arrow);
    c.shadowColor = "transparent";
    path(c, arrow, ink, 3.5);
  });
}

// Keep the native media on the timeline. The overlay has a window onto the same
// rectangle, even while a camera move transforms the entire editor.
export function monitor(state, x, y, w, center = 0.5, radius = 0, zoom = 1, pan = 0) {
  const { c, element, frame } = state;
  const h = w * 9 / 16;
  const { width: native } = frame.box;
  const matrix = c.getTransform();
  const mid = matrix.transformPoint({ x: x + (0.5 + pan) * w, y: y + center * h });
  const factor = matrix.a * w * zoom / native;
  element.style.transform = `translate(${mid.x - frame.width / 2}px,${mid.y - frame.height / 2}px) scale(${factor})`;
  layer(c, () => {
    c.globalCompositeOperation = "destination-out";
    box(c, x, y, w, h, radius, "#000");
  });
}

export function clock(c, seconds, x, y, size, color = ink) {
  const value = Math.floor(seconds * 30 + 0.001);
  const two = n => String(n).padStart(2, "0");
  text(c, `0:${two(Math.floor(value / 30))}:${two(value % 30)}`, x, y, size, 550, color, "left", 0, true);
}

export function plate(c, title, detail, t, size) {
  const reveal = ease(t, 0, 0.4);
  layer(c, () => {
    c.translate(100 - 48 * (1 - reveal), 974);
    c.globalAlpha *= reveal;
    c.font = `400 ${size * 0.59}px "Geist Variable"`;
    c.letterSpacing = "0px";
    const width = c.measureText(detail).width + 1.46 * size;
    box(c, 0, -2.84 * size, width, 2.84 * size, 1, "#12161ce3");
    box(c, 0, -2.84 * size, 0.105 * size, 2.84 * size, 0, accent);
    text(c, title, 0.64 * size, -1.39 * size, size, 620, "#fff");
    text(c, detail, 0.64 * size, -0.52 * size, size * 0.59, 405, "#fff");
  });
}
