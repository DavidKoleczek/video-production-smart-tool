const smooth = (p) => p * p * (3 - 2 * p);

export default {
  setup: ({ from, to }) => ({ from, to }),

  render({ progress, params, width, height }, { from, to }) {
    const x = (params.x / 100) * width;
    const y = (params.y / 100) * height;
    const farthest = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    const soft = Math.max(1, (params.softness / 100) * farthest);
    const edge = smooth(progress) * (farthest + soft) - soft;
    const circle = `radial-gradient(circle at ${x}px ${y}px`;
    if (to) {
      to.style.maskImage = `${circle}, #000 ${edge}px, transparent ${edge + soft}px)`;
      to.style.mixBlendMode = "plus-lighter";
    }
    if (from) {
      from.style.maskImage = `${circle}, transparent ${edge}px, #000 ${edge + soft}px)`;
    }
  },
};
