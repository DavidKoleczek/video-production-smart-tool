const BANDS = { low: "lowshelf", body: "peaking", middle: "peaking", presence: "peaking", high: "highshelf" };

export default {
  setup({ audio }) {
    const controls = {};
    const filters = Object.entries(BANDS).map(([id, type]) => {
      const filter = new BiquadFilterNode(audio, { type });
      controls[`${id}_gain`] = filter.gain;
      controls[`${id}_frequency`] = filter.frequency;
      if (type === "peaking") {
        controls[`${id}_width`] = filter.Q;
      }
      return filter;
    });
    filters.reduce((from, to) => from.connect(to));
    return { input: filters[0], output: filters.at(-1), controls };
  },
};
