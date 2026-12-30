export default {
  setup: ({ from, to }) => ({ from, to }),

  render({ progress }, { from, to }) {
    // Added up, the two are always one whole picture. Laid over each other as usual, both at half would let the dark
    // under them through.
    if (from) {
      from.style.opacity = 1 - progress;
    }
    if (to) {
      to.style.opacity = progress;
      to.style.mixBlendMode = "plus-lighter";
    }
  },
};
