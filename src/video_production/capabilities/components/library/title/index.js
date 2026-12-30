// Each is on the systems a video is made on, or stands close to one that is.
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
  .place { position: absolute; inset: 0 7%; display: flex; align-items: center }
  .block { display: flex; flex-direction: column; max-width: 100% }
  .line { text-wrap: balance; white-space: pre-line; overflow-wrap: anywhere }
  .text { line-height: 1.04 }
  .subtitle { line-height: 1.35; font-weight: 400; margin-top: 0.7em; opacity: 0.74 }
  .word { display: inline-block; clip-path: inset(-0.2em -0.5em -0.14em) }
  .word > span { display: inline-block; will-change: transform }
`;
const PLACES = { left: "flex-start", center: "center", right: "flex-end" };

const clamp = (value) => Math.min(1, Math.max(0, value));
/** Fast at first, then a long, soft landing. */
const land = (p) => 1 - (1 - p) ** 5;
/** Slow to leave, then gone. */
const leave = (p) => p ** 3;

/** The text as words that can move by themselves, with the spaces and line breaks between them as they were. */
function setWords(element, text) {
  element.replaceChildren(
    ...text.split(/(\s+)/).flatMap((part) => {
      if (part === "") {
        return [];
      }
      if (/^\s+$/.test(part)) {
        return document.createTextNode(part);
      }
      const word = document.createElement("span");
      const inner = document.createElement("span");
      word.className = "word";
      inner.textContent = part;
      word.append(inner);
      return word;
    }),
  );
}

const LOOKS = {
  none: () => ({}),
  // Its words move by themselves.
  rise: () => ({}),
  fade: (gone, way) => ({ opacity: 1 - gone, transform: `translateY(${way * gone * 0.12}em)` }),
  focus: (gone) => ({
    opacity: 1 - gone,
    filter: gone > 0.001 ? `blur(${gone * 0.28}em)` : "none",
    transform: `scale(${1 + gone * 0.06})`,
  }),
  wipe: (gone, way) => {
    // From the left both ways: it is uncovered behind the edge as it comes in, and covered behind it as it goes.
    const edge = (way > 0 ? 1 - gone : gone) * 112;
    const [behind, ahead] = way > 0 ? ["#000", "transparent"] : ["transparent", "#000"];
    return { maskImage: gone > 0 ? `linear-gradient(90deg, ${behind} ${edge - 12}%, ${ahead} ${edge}%)` : "none" };
  },
};

/** Has a line look as it does with `gone` of it still to come. `way` is 1 as it comes in, and -1 as it goes out. */
function look(line, style, gone, way) {
  const plain = { opacity: 1, filter: "none", transform: "none", maskImage: "none" };
  Object.assign(line.style, plain, (LOOKS[style] ?? LOOKS.none)(gone, way));
}

export default {
  async setup({ root }) {
    const styles = document.createElement("style");
    styles.textContent = STYLES;
    const place = document.createElement("div");
    place.className = "place";
    const block = document.createElement("div");
    block.className = "block";
    const [text, subtitle] = ["text", "subtitle"].map((name) => {
      const line = document.createElement("div");
      line.className = `line ${name}`;
      block.append(line);
      return line;
    });
    place.append(block);
    root.append(styles, place);
    return { place, block, text, subtitle, shown: {} };
  },

  render({ t, duration, params, height }, state) {
    const { place, block, text, subtitle, shown } = state;
    if (shown.text !== params.text) {
      shown.text = params.text;
      setWords(text, params.text);
    }
    if (shown.subtitle !== params.subtitle) {
      shown.subtitle = params.subtitle;
      setWords(subtitle, params.subtitle);
      subtitle.style.display = params.subtitle.trim() === "" ? "none" : "block";
    }
    const size = (params.size / 100) * height;
    block.style.fontFamily = FONTS[params.font] ?? FONTS.geist;
    block.style.fontStretch = params.font === "condensed" ? "75%" : "normal";
    block.style.color = params.color;
    block.style.textAlign = params.align;
    block.style.alignItems = PLACES[params.align];
    place.style.justifyContent = PLACES[params.align];
    text.style.fontSize = `${size}px`;
    text.style.fontWeight = params.weight;
    text.style.letterSpacing = `${params.tracking / 100}em`;
    subtitle.style.fontSize = `${size * 0.34}px`;

    // On a short clip it comes and goes faster, so there is always time to read it between.
    const pace = 1 / params.pace;
    const enter = Math.min(0.9 * pace, duration * 0.4);
    const exit = Math.min(0.45 * pace, duration * 0.25);
    const leaving = params.exit !== "none" && t > duration - exit;
    const style = leaving ? params.exit : params.enter;
    [text, subtitle].forEach((line, index) => {
      // The second line starts once the first is on its way.
      const late = index * 0.16 * enter;
      const whole = leaving
        ? 1 - leave(clamp((t - (duration - exit)) / exit))
        : style === "none"
          ? 1
          : land(clamp((t - late) / (enter - late)));
      const way = leaving ? -1 : 1;
      look(line, style, 1 - whole, way);
      const words = [...line.querySelectorAll(".word > span")];
      const step = Math.min(0.07 * pace, (enter * 0.45) / Math.max(1, words.length - 1));
      words.forEach((word, order) => {
        const start = late + order * step;
        const up = leaving ? whole : land(clamp((t - start) / (enter * 0.55)));
        word.style.transform = style === "rise" && up < 1 ? `translateY(${way * (1 - up) * 140}%)` : "none";
      });
    });
  },

  cues({ enter, exit, pace }, duration) {
    const cues = [];
    if (enter !== "none") {
      cues.push({ id: "lands", at: Math.min(0.9 / pace, duration * 0.4) * 0.6, label: "Lands" });
    }
    if (exit !== "none") {
      cues.push({ id: "leaves", at: duration - Math.min(0.45 / pace, duration * 0.25), label: "Leaves" });
    }
    return cues;
  },

  bounds: ({ block }) => block,
};
