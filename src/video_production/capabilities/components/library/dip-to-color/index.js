/** Starts and stops gently. */
const smooth = (p) => p * p * (3 - 2 * p);

export default {
  setup: ({ from, to, overlay }) => ({ from, to, overlay }),

  render({ progress, params }, { from, to, overlay }) {
    const hold = params.hold / 200;
    // 0 at the start, 1 on the color, and 0 again at the end.
    const away = Math.min(1, Math.abs(progress - 0.5) / (0.5 - hold) - hold / (0.5 - hold));
    overlay.style.background = params.color;
    overlay.style.opacity = smooth(1 - Math.max(0, away));
    if (from) {
      from.style.opacity = progress < 0.5 ? 1 : 0;
    }
    if (to) {
      to.style.opacity = progress < 0.5 ? 0 : 1;
    }
  },
};
