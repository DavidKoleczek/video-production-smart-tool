const SVG = "http://www.w3.org/2000/svg";
const POINTS = 56;
// How far the ink runs ahead of the picture that comes up in it, as a part of the transition.
const AHEAD = 0.16;
let made = 0;

const clamp = (value) => Math.min(1, Math.max(0, value));

/** A drop: where it falls, when, how large it gets, and the unevenness of its edge. */
function drops(random, count, width, height) {
  const farthest = Math.hypot(width, height);
  return Array.from({ length: count }, (_, index) => {
    const isFirst = index === 0;
    return {
      x: width * (isFirst ? 0.5 + (random() - 0.5) * 0.2 : random()),
      y: height * (isFirst ? 0.5 + (random() - 0.5) * 0.2 : random()),
      // The first one ends up over all of the canvas, wherever the others fell.
      size: farthest * (isFirst ? 0.84 : 0.12 + random() * 0.26),
      starts: isFirst ? 0 : 0.04 + random() * 0.42,
      waves: [2, 3, 5, 8, 13].map((times) => ({
        times,
        turn: random() * Math.PI * 2,
        depth: (0.5 + random() * 0.5) / times ** 0.75,
      })),
      specks: Array.from({ length: 5 }, () => ({
        angle: random() * Math.PI * 2,
        away: 1.12 + random() * 0.4,
        size: 0.02 + random() * 0.05,
      })),
    };
  });
}

const circle = (x, y, r) =>
  `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r.toFixed(1)} ${r.toFixed(1)} 0 1 1 ${(2 * r).toFixed(1)} 0a${r.toFixed(1)} ${r.toFixed(1)} 0 1 1 ${(-2 * r).toFixed(1)} 0z`;

/** The outline of all the drops, `progress` of the way to covering everything. */
function outline(all, progress, rough) {
  let path = "";
  for (const { x, y, size, starts, waves, specks } of all) {
    const grown = clamp((progress - starts) / (1 - starts));
    if (grown <= 0) {
      continue;
    }
    // Quick as it lands, then it creeps.
    const radius = size * (0.26 * (1 - (1 - grown) ** 5) + 0.74 * grown ** 1.7);
    const points = Array.from({ length: POINTS }, (_, index) => {
      const angle = (index / POINTS) * Math.PI * 2;
      const uneven = waves.reduce((sum, { times, turn, depth }) => sum + depth * Math.sin(times * angle + turn), 0);
      const r = radius * (1 + rough * 0.2 * uneven);
      return [x + r * Math.cos(angle), y + r * Math.sin(angle)];
    });
    const middle = ([ax, ay], [bx, by]) => `${((ax + bx) / 2).toFixed(1)} ${((ay + by) / 2).toFixed(1)}`;
    path += `M${middle(points.at(-1), points[0])}`;
    points.forEach((point, index) => {
      path += `Q${point[0].toFixed(1)} ${point[1].toFixed(1)} ${middle(point, points[(index + 1) % POINTS])}`;
    });
    path += "z";
    for (const speck of specks) {
      const away = radius * speck.away;
      const r = size * speck.size * rough * Math.min(1, grown * 6);
      if (r > 0.5) {
        path += circle(x + away * Math.cos(speck.angle), y + away * Math.sin(speck.angle), r);
      }
    }
  }
  return path || "M0 0z";
}

export default {
  setup({ from, to, overlay, random, params, width, height }) {
    made += 1;
    const id = `ink-${made}`;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.style.cssText = "position: absolute; inset: 0; width: 100%; height: 100%";
    svg.innerHTML = `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><path fill="#fff" /><path fill="#000" /></mask><rect width="${width}" height="${height}" mask="url(#${id})" />`;
    overlay.append(svg);
    const [wet, dry] = svg.querySelectorAll("path");
    return {
      from,
      to,
      wet,
      dry,
      ink: svg.querySelector("rect"),
      all: drops(random, Math.round(params.drops), width, height),
    };
  },

  render({ progress, params }, { from, to, wet, dry, ink, all }) {
    const rough = params.rough / 100;
    const spread = progress * (1 + AHEAD);
    const picture = outline(all, clamp(spread - AHEAD), rough);
    wet.setAttribute("d", outline(all, clamp(spread), rough));
    dry.setAttribute("d", picture);
    ink.setAttribute("fill", params.color);
    if (to) {
      to.style.clipPath = `path("${picture}")`;
    }
    if (from) {
      // Under the ink by now, and gone from under a picture that is see-through.
      from.style.opacity = 1 - clamp((progress - 0.6) / 0.15);
    }
  },
};
