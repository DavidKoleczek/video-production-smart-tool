const FONTS = {
  geist: '"Geist Variable", system-ui, sans-serif',
  mono: '"Geist Mono Variable", ui-monospace, monospace',
  humanist: 'Optima, Candara, "Gill Sans", "Noto Sans", sans-serif',
  condensed: 'Bahnschrift, "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif',
  book: '"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif',
  contrast: 'Didot, "Bodoni MT", "Playfair Display", "Noto Serif Display", serif',
  slab: 'Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", serif',
};

const STYLES = `
  .place { position: absolute; inset: 0 12% 7.5%; display: flex; align-items: flex-end; justify-content: center }
  .plate { padding: 0.36em 0.72em 0.42em; border-radius: 0.16em; text-align: center; text-wrap: balance; white-space: pre-line; line-height: 1.3; letter-spacing: -0.004em }
`;

const clamp = (value) => Math.min(1, Math.max(0, value));

/** When each word is said, going by how long it is, as parts of the whole. A stop is said too, as a pause. */
function timed(words) {
  const lengths = words.map((word) => word.length + 1.5 + (/[.,;:!?]$/.test(word) ? 3 : 0));
  const whole = lengths.reduce((sum, length) => sum + length, 0);
  let said = 0;
  return lengths.map((length) => {
    const start = said / whole;
    said += length;
    return start;
  });
}

export default {
  setup({ root }) {
    root.innerHTML = `<style>${STYLES}</style><div class="place"><div class="plate"></div></div>`;
    return { plate: root.querySelector(".plate"), text: null, words: [], starts: [] };
  },

  render({ t, duration, progress, params, height }, state) {
    const { plate } = state;
    if (state.text !== params.text) {
      state.text = params.text;
      const parts = params.text.split(/(\s+)/).filter((part) => part !== "");
      const nodes = parts.map((part) => {
        if (/^\s+$/.test(part)) {
          return document.createTextNode(part);
        }
        const word = document.createElement("span");
        word.textContent = part;
        return word;
      });
      plate.replaceChildren(...nodes);
      state.words = nodes.filter((node) => node instanceof HTMLElement);
      state.starts = timed(state.words.map((word) => word.textContent));
    }
    plate.style.fontFamily = FONTS[params.font] ?? FONTS.geist;
    plate.style.fontStretch = params.font === "condensed" ? "75%" : "normal";
    plate.style.fontSize = `${(params.size / 100) * height}px`;
    plate.style.fontWeight = params.weight;
    plate.style.color = params.color;
    plate.style.background = params.plate;

    const { words, starts } = state;
    // A voice is done a little before its line goes.
    const said = progress / 0.94;
    const now = starts.findLastIndex((start) => start <= said);
    words.forEach((word, index) => {
      word.style.color = params.follow === "word" && index === now ? params.accent : "inherit";
      word.style.opacity = params.follow === "build" ? clamp(((said - starts[index]) * duration) / 0.12) : 1;
    });

    // Barely a fade, since a caption is read and not watched, and one line often follows another.
    const fade = Math.min(0.1, duration / 6);
    const there = Math.min(clamp(t / fade + 0.25), clamp((duration - t) / fade + 0.25));
    plate.style.opacity = there;
  },

  bounds: ({ plate }) => plate,
};
