export default {
  setup({ audio }) {
    const filter = new BiquadFilterNode(audio, { type: "highpass" });
    return {
      input: filter,
      output: filter,
      controls: { frequency: filter.frequency, resonance: filter.Q },
    };
  },
};
