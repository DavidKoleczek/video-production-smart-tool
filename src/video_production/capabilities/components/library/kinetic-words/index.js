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
  .place { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center }
  .chunk { white-space: pre; line-height: 1; letter-spacing: -0.035em; flex: none }
`;
// The widest a chunk gets, as a part of the canvas.
const WIDEST = 0.86;

const clamp = (value) => Math.min(1, Math.max(0, value));
const land = (p) => 1 - (1 - p) ** 4;

/** The text one piece at a time, each with when it starts as a part of the whole. Longer ones stay longer. */
function chunksOf(text, by) {
  // A phrase between stars is one accent, and so is each of its words when they come one at a time.
  const starred = text.replace(/\*([^*]+)\*/g, (_, inner) => inner.replace(/\S+/g, "*$&*"));
  const pieces = starred.split(by === "word" ? /\s+/ : /\n+/).filter((piece) => piece.trim() !== "");
  const weights = pieces.map((piece) => 4 + piece.length);
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  let at = 0;
  return pieces.map((piece, index) => {
    const start = at / whole;
    at += weights[index];
    return { text: piece.trim(), start, end: at / whole };
  });
}

function fill(element, text) {
  element.replaceChildren(
    ...text.split(/(\*[^*]+\*)/).flatMap((part) => {
      if (part === "") {
        return [];
      }
      const span = document.createElement("span");
      const isAccent = /^\*[^*]+\*$/.test(part);
      span.textContent = isAccent ? part.slice(1, -1) : part;
      span.dataset.accent = isAccent;
      return span;
    }),
  );
}

export default {
  setup({ root }) {
    root.innerHTML = `<style>${STYLES}</style><div class="place"><div class="chunk"></div></div>`;
    return { chunk: root.querySelector(".chunk"), shown: null };
  },

  render({ t, duration, progress, params, width, height }, state) {
    const { chunk } = state;
    const chunks = chunksOf(params.text, params.by);
    const now = chunks.findLastIndex(({ start }) => start <= progress);
    if (now === -1) {
      chunk.replaceChildren();
      state.shown = null;
      return;
    }
    const { text, start, end } = chunks[now];
    if (state.shown !== text) {
      state.shown = text;
      fill(chunk, text);
    }
    for (const span of chunk.children) {
      span.style.color = span.dataset.accent === "true" ? params.accent : params.color;
    }
    const size = (params.size / 100) * height;
    chunk.style.fontFamily = FONTS[params.font] ?? FONTS.geist;
    chunk.style.fontStretch = params.font === "condensed" ? "75%" : "normal";
    chunk.style.fontWeight = params.weight;
    chunk.style.fontSize = `${size}px`;
    const fits = Math.min(1, (WIDEST * width) / Math.max(1, chunk.offsetWidth));
    chunk.style.fontSize = `${size * fits}px`;

    const since = t - start * duration;
    const lasts = (end - start) * duration;
    const there = land(clamp(since / Math.min(0.28, lasts * 0.6)));
    // Never quite still, so a word that stays does not go dead.
    const drift = 1 + 0.035 * clamp(since / Math.max(lasts, 0.4));
    if (params.style === "slam") {
      chunk.style.transform = `scale(${drift * (1 + (1 - there) * 0.55)})`;
      chunk.style.opacity = clamp(since / 0.05 + 0.3);
      chunk.style.clipPath = "none";
    } else if (params.style === "rise") {
      chunk.style.transform = `translateY(${(1 - there) * 0.85}em) scale(${drift})`;
      chunk.style.clipPath = `inset(-20% -20% ${(1 - there) * 85 - 20}%)`;
      chunk.style.opacity = 1;
    } else {
      chunk.style.transform = `scale(${drift})`;
      chunk.style.clipPath = "none";
      chunk.style.opacity = 1;
    }
  },

  cues: ({ text, by }, duration) =>
    chunksOf(text, by).map(({ text: words, start }, index) => ({
      id: `chunk-${index + 1}`,
      at: start * duration,
      label: words.replaceAll("*", ""),
    })),

  bounds: ({ chunk }) => chunk,
};
