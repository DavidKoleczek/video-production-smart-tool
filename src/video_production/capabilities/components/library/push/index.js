const WAYS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** Gathers speed, then lands. */
const carry = (p) => (p < 0.5 ? 8 * p ** 4 : 1 - 8 * (1 - p) ** 4);

export default {
  setup: ({ from, to }) => ({ from, to }),

  render({ progress, params }, { from, to }) {
    const [x, y] = WAYS[params.direction];
    const gone = carry(progress) * 100;
    if (from) {
      from.style.transform = `translate(${x * gone}%, ${y * gone}%)`;
    }
    if (to) {
      to.style.transform = `translate(${x * (gone - 100)}%, ${y * (gone - 100)}%)`;
    }
  },
};
