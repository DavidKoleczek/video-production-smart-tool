// The slow sway of a hand, and the quicker trembles on it, in turns a second. None divides another, so it never repeats.
const SWAY = [
  { turns: 0.43, depth: 1 },
  { turns: 1.07, depth: 0.55 },
  { turns: 2.31, depth: 0.26 },
  { turns: 5.17, depth: 0.12 },
];
const DEEPEST = SWAY.reduce((sum, { depth }) => sum + depth, 0);

/** From -1 to 1, wandering. `phase` tells one wander from another. */
const wander = (t, phase) =>
  SWAY.reduce(
    (sum, { turns, depth }, index) => sum + depth * Math.sin(Math.PI * 2 * (t * turns + phase * (index + 1.37))),
    0,
  ) / DEEPEST;

/** Where in what moves the corners of `area` are, so that cut there, it is seen through a frame that stays still. */
function frameOf(area, x, y, roll, scale) {
  const cos = Math.cos((-roll * Math.PI) / 180) / scale;
  const sin = Math.sin((-roll * Math.PI) / 180) / scale;
  const middle = [area.x + area.width / 2, area.y + area.height / 2];
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([across, down]) => {
    const dx = (across * area.width) / 2 - x;
    const dy = (down * area.height) / 2 - y;
    return `${middle[0] + dx * cos - dy * sin}px ${middle[1] + dx * sin + dy * cos}px`;
  });
  return `polygon(${corners.join(", ")})`;
}

export default {
  setup: ({ element, seed }) => ({ element, seed: (seed % 997) / 997 }),

  render({ t, params, width, height, box }, { element, seed }) {
    const time = t * params.speed;
    const phase = seed + params.variation * 0.618;
    const reach = (params.amount / 100) * height * 0.05;
    const most = (params.amount / 100) * (params.roll / 100) * 5;
    const x = wander(time, phase) * reach;
    const y = wander(time, phase + 0.31) * reach * 0.8;
    const roll = wander(time * 0.8, phase + 0.67) * most;
    const area = box ?? { x: 0, y: 0, width, height };
    // Large enough that no edge of a picture is ever seen, however it swings. A title has none to hide.
    const turned =
      Math.sin((most * Math.PI) / 180) * (Math.max(area.width, area.height) / Math.min(area.width, area.height));
    const scale = box ? 1 + (2 * reach) / Math.min(area.width, area.height) + turned : 1;
    element.style.transformOrigin = `${area.x + area.width / 2}px ${area.y + area.height / 2}px`;
    element.style.transform = `translate(${x}px, ${y}px) rotate(${roll}deg) scale(${scale})`;
    element.style.clipPath = box ? frameOf(box, x, y, roll, scale) : "none";
  },
};
