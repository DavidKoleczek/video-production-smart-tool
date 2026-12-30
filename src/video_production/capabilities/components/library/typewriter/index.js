const FONTS = {
  geist: '"Geist Variable", system-ui, sans-serif',
  mono: '"Geist Mono Variable", ui-monospace, monospace',
  humanist: 'Optima, Candara, "Gill Sans", "Noto Sans", sans-serif',
  condensed: 'Bahnschrift, "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif',
  book: '"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif',
  contrast: 'Didot, "Bodoni MT", "Playfair Display", "Noto Serif Display", serif',
  slab: 'Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", serif',
};

// What is not typed yet is there but not seen, so no line moves as it fills.
const STYLES = `
  .place { position: absolute; inset: 0 9%; display: flex; align-items: center }
  .text { max-width: 100%; white-space: pre-wrap; overflow-wrap: break-word; line-height: 1.4 }
  .rest { visibility: hidden }
  .at { position: relative }
  .cursor { position: absolute; left: 0.06em; top: 0.06em; width: 0.54em; height: 1.12em }
`;
const PLACES = { left: "flex-start", center: "center", right: "flex-end" };
const BLINK_SECONDS = 1.06;

const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * When each letter is typed, in letters from the start. A hand is uneven, and stops for a breath after a sentence. It
 * is told apart by where the letter is alone, so adding to a text changes nothing before it.
 */
function strokes(typed) {
  let at = 0;
  return typed.map((letter, index) => {
    const start = at;
    const uneven = Math.sin(index * 12.9898) * 43758.5453;
    at += 0.7 + 0.6 * (uneven - Math.floor(uneven));
    at += /[.!?\n]/.test(letter) ? 5 : /[,;:]/.test(letter) ? 2.5 : 0;
    return start;
  });
}

const typedOf = (text) => [...letters.segment(text)].map(({ segment }) => segment);

export default {
  setup({ root }) {
    root.innerHTML = `<style>${STYLES}</style><div class="place"><div class="text"><span class="typed"></span><span class="at"><i class="cursor"></i></span><span class="rest"></span></div></div>`;
    const find = (name) => root.querySelector(`.${name}`);
    return {
      place: find("place"),
      block: find("text"),
      typed: find("typed"),
      cursor: find("cursor"),
      rest: find("rest"),
      text: null,
      letters: [],
      strokes: [],
    };
  },

  render({ t, params, height }, state) {
    const { place, block, typed, cursor, rest } = state;
    if (state.text !== params.text) {
      state.text = params.text;
      state.letters = typedOf(params.text);
      state.strokes = strokes(state.letters);
    }
    block.style.fontFamily = FONTS[params.font] ?? FONTS.mono;
    block.style.fontStretch = params.font === "condensed" ? "75%" : "normal";
    block.style.fontSize = `${(params.size / 100) * height}px`;
    block.style.fontWeight = params.weight;
    block.style.color = params.color;
    block.style.textAlign = params.align;
    place.style.justifyContent = PLACES[params.align];

    const at = (t - params.delay) * params.speed;
    const count = at < 0 ? 0 : state.strokes.findLastIndex((stroke) => stroke <= at) + 1;
    typed.textContent = state.letters.slice(0, count).join("");
    rest.textContent = state.letters.slice(count).join("");

    // It stays on while keys are pressed, and blinks when they are not.
    const isTyping = count > 0 && at - state.strokes[count - 1] < 1.5;
    const since = count === 0 ? t : t - params.delay - state.strokes[count - 1] / params.speed;
    const isOn = isTyping || ((since % BLINK_SECONDS) + BLINK_SECONDS) % BLINK_SECONDS < BLINK_SECONDS / 2;
    cursor.style.background = params.accent;
    cursor.style.opacity = params.cursor && isOn ? 1 : 0;
  },

  cues({ text, speed, delay }, duration) {
    const typed = strokes(typedOf(text));
    const done = delay + (typed.at(-1) ?? 0) / speed;
    return [
      { id: "starts", at: delay, label: "Starts typing" },
      { id: "done", at: Math.min(done, duration), label: "Typed" },
    ];
  },

  bounds: ({ block }) => block,
};
