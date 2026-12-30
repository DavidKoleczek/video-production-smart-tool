const SVG = "http://www.w3.org/2000/svg";
const STYLES = `
  .plate { position: absolute; padding: 0.5em 0.85em 0.56em; white-space: nowrap; line-height: 1.2 }
  .text { font-weight: 600; letter-spacing: -0.012em }
  .detail { font-size: 0.68em; margin-top: 0.3em; opacity: 0.7 }
`;
const PING_SECONDS = 1.8;

const clamp = (value) => Math.min(1, Math.max(0, value));
const land = (p) => 1 - (1 - p) ** 4;

/** A path from the ring to the label: straight up or down at an angle, then level. */
function route(x, y, ring, labelX, labelY) {
  const toward = labelX >= x ? 1 : -1;
  const level = Math.min(Math.abs(labelX - x) * 0.3, Math.abs(labelX - x));
  const corner = [labelX - toward * level, labelY];
  const away = Math.hypot(corner[0] - x, corner[1] - y) || 1;
  const start = [x + ((corner[0] - x) / away) * ring, y + ((corner[1] - y) / away) * ring];
  return `M${start.join(" ")}L${corner.join(" ")}L${labelX} ${labelY}`;
}

export default {
  setup({ root, width, height }) {
    root.innerHTML = `<style>${STYLES}</style>`;
    const all = document.createElement("div");
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.style.cssText = "position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible";
    svg.innerHTML = `<circle class="ping" fill="none" /><circle class="ring" fill="none" pathLength="1" /><path fill="none" pathLength="1" />`;
    const plate = document.createElement("div");
    plate.className = "plate";
    plate.innerHTML = `<div class="text"></div><div class="detail"></div>`;
    all.append(svg, plate);
    root.append(all);
    const [text, detail] = plate.children;
    const [ping, ring, line] = svg.children;
    return { all, ping, ring, line, plate, text, detail };
  },

  render({ t, duration, params, width, height }, { all, ping, ring, line, plate, text, detail }) {
    const x = (params.x / 100) * width;
    const y = (params.y / 100) * height;
    const labelX = (params.label_x / 100) * width;
    const labelY = (params.label_y / 100) * height;
    const radius = (params.ring / 200) * height;
    const stroke = height * 0.0042;

    const exit = Math.min(0.3, duration * 0.2);
    const out = clamp((t - (duration - exit)) / exit) ** 2;
    const pace = Math.min(1, duration / 2.5);
    const part = (from, lasts) => land(clamp((t / pace - from) / lasts));
    // It goes as one, since a line undrawn while its label is read would take the eye back.
    all.style.opacity = 1 - out;

    // The eye is taken to the spot, along the line, and to the words.
    const around = part(0, 0.45);
    for (const circle of [ping, ring]) {
      circle.setAttribute("cx", x);
      circle.setAttribute("cy", y);
      circle.setAttribute("stroke", params.accent);
    }
    ring.setAttribute("r", radius * (1.35 - 0.35 * around));
    ring.setAttribute("stroke-width", stroke * 1.4);
    ring.setAttribute("stroke-dasharray", around < 1 ? `${around} 2` : "none");
    ring.style.visibility = around > 0 ? "inherit" : "hidden";
    ring.setAttribute("transform", `rotate(-90 ${x} ${y})`);

    const since = t / pace - 0.7;
    const wave = since > 0 ? (since % PING_SECONDS) / PING_SECONDS : 0;
    ping.setAttribute("r", radius * (1 + 0.9 * land(wave)));
    ping.setAttribute("stroke-width", stroke);
    ping.style.opacity = since > 0 ? 0.55 * (1 - wave) ** 2 : 0;

    const along = part(0.22, 0.5);
    line.setAttribute("d", route(x, y, radius, labelX, labelY));
    line.setAttribute("stroke", params.accent);
    line.setAttribute("stroke-width", stroke);
    line.setAttribute("stroke-dasharray", along < 1 ? `${along} 2` : "none");
    line.style.visibility = along > 0 ? "inherit" : "hidden";

    const isRight = labelX >= x;
    const opened = part(0.5, 0.5);
    text.textContent = params.text;
    detail.textContent = params.detail;
    detail.style.display = params.detail === "" ? "none" : "block";
    plate.style.fontSize = `${(params.size / 100) * height}px`;
    plate.style.color = params.color;
    plate.style.background = params.plate;
    plate.style.left = isRight ? `${labelX}px` : "auto";
    plate.style.right = isRight ? "auto" : `${width - labelX}px`;
    plate.style.top = `${labelY}px`;
    plate.style.transform = "translateY(-50%)";
    const shut = (1 - opened) * 100;
    plate.style.clipPath = isRight ? `inset(0 ${shut}% 0 0)` : `inset(0 0 0 ${shut}%)`;
  },

  cues: (params, duration) => [
    { id: "points", at: 0.3 * Math.min(1, duration / 2.5), label: "Points" },
    { id: "reads", at: 0.8 * Math.min(1, duration / 2.5), label: "Label is up" },
  ],

  bounds: ({ plate }) => plate,
};
