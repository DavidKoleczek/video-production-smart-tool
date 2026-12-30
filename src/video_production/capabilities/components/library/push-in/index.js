const EASES = {
  even: (p) => p,
  settle: (p) => 1 - (1 - p) ** 3,
  "in-out": (p) => p * p * (3 - 2 * p),
};

export default {
  setup: ({ element }) => ({ element }),

  render({ progress, params, width, height, box }, { element }) {
    const from = params.from / 100;
    const to = params.to / 100;
    // Multiplied rather than added to, which is what looks like one steady speed.
    const scale = from * (to / from) ** EASES[params.ease](progress);
    const area = box ?? { x: 0, y: 0, width, height };
    const x = area.x + (params.x / 100) * area.width;
    const y = area.y + (params.y / 100) * area.height;
    element.style.transformOrigin = `${x}px ${y}px`;
    element.style.transform = `scale(${scale})`;
    // A picture with edges grows inside them. The cut is made before the scale, so it is as much smaller.
    const cut = (space) => Math.max(0, space * (1 - 1 / scale));
    element.style.clipPath =
      box && scale > 1
        ? `inset(${area.y + cut(y - area.y)}px ${width - area.x - area.width + cut(area.x + area.width - x)}px ${height - area.y - area.height + cut(area.y + area.height - y)}px ${area.x + cut(x - area.x)}px)`
        : "none";
  },
};
