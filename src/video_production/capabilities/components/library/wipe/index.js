const smooth = (p) => p * p * (3 - 2 * p);

export default {
  setup: ({ from, to }) => ({ from, to }),

  render({ progress, params }, { from, to }) {
    // Never quite sharp, so an edge at an angle has no steps.
    const soft = Math.max(0.08, params.softness);
    const edge = smooth(progress) * (100 + soft) - soft;
    // CSS counts from up, and this from the right.
    const across = `linear-gradient(${params.angle + 90}deg`;
    if (to) {
      to.style.maskImage = `${across}, #000 ${edge}%, transparent ${edge + soft}%)`;
      to.style.mixBlendMode = "plus-lighter";
    }
    if (from) {
      from.style.maskImage = `${across}, transparent ${edge}%, #000 ${edge + soft}%)`;
    }
  },
};
