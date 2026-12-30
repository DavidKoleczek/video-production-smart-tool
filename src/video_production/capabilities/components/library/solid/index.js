export default {
  setup: ({ root }) => ({ root }),

  render({ params }, { root }) {
    root.style.background = params.color;
  },
};
