const loaded = new WeakMap();

export default {
  async setup({ audio, component }) {
    const url = component("worklet.js");
    let byUrl = loaded.get(audio);
    if (!byUrl) {
      byUrl = new Map();
      loaded.set(audio, byUrl);
    }
    let ready = byUrl.get(url);
    if (!ready) {
      ready = audio.audioWorklet.addModule(url).catch((error) => {
        byUrl.delete(url);
        throw error;
      });
      byUrl.set(url, ready);
    }
    await ready;
    const node = new AudioWorkletNode(audio, "builtin-limiter", {
      channelCount: 2,
      channelCountMode: "explicit",
      outputChannelCount: [2],
    });
    return {
      input: node,
      output: node,
      controls: { ceiling: node.parameters.get("ceiling"), release: node.parameters.get("release") },
    };
  },
};
