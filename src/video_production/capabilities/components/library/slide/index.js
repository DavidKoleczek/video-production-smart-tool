const WAYS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** Fast at first, then a long settle. */
const settle = (p) => 1 - (1 - p) ** 4;

export default {
  setup: ({ from, to }) => ({ from, to }),

  render({ progress, params }, { from, to }) {
    const [x, y] = WAYS[params.direction];
    const gone = settle(progress);
    const left = 1 - gone;
    if (to) {
      to.style.transform = `translate(${-x * left * 100}%, ${-y * left * 100}%)`;
    }
    if (from) {
      // It gives way a little and falls back into the dark, so the one that comes in reads as in front of it.
      from.style.transform = `translate(${x * gone * 22}%, ${y * gone * 22}%)`;
      from.style.filter = `brightness(${1 - gone * 0.55})`;
      // For one that shows around the other, as a title does.
      from.style.opacity = 1 - progress ** 3;
    }
  },
};
