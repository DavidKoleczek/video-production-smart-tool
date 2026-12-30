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
  .block { display: flex; flex-direction: column; align-items: center; text-align: center }
  .number { display: flex; align-items: baseline; line-height: 0.95; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; white-space: pre }
  .around { font-size: 0.5em; font-weight: 500; letter-spacing: -0.02em; margin: 0 0.12em; opacity: 0.86 }
  .label { line-height: 1.3; margin-top: 0.85em; max-width: 24em; text-wrap: balance; white-space: pre-line }
`;

const clamp = (value) => Math.min(1, Math.max(0, value));
/** Races off, and takes its time over the last few. */
const count = (p) => (p >= 1 ? 1 : 1 - 2 ** (-10 * p) * (1 - p));
const land = (p) => 1 - (1 - p) ** 4;

export default {
  setup({ root }) {
    root.innerHTML = `<style>${STYLES}</style><div class="place"><div class="block"><div class="number"><span class="around before"></span><span class="value"></span><span class="around after"></span></div><div class="label"></div></div></div>`;
    const find = (name) => root.querySelector(`.${name}`);
    return {
      block: find("block"),
      number: find("number"),
      before: find("before"),
      value: find("value"),
      after: find("after"),
      label: find("label"),
    };
  },

  render({ t, duration, params, height }, { block, number, before, value, after, label }) {
    const size = (params.size / 100) * height;
    block.style.fontFamily = FONTS[params.font] ?? FONTS.geist;
    block.style.fontStretch = params.font === "condensed" ? "75%" : "normal";
    number.style.fontSize = `${size}px`;
    number.style.fontWeight = params.weight;
    number.style.color = params.color;
    label.style.fontSize = `${Math.max(size * 0.17, height * 0.03)}px`;
    label.style.color = params.label_color;

    const lasts = Math.min(params.count, duration * 0.8);
    const there = lasts > 0 ? count(clamp(t / lasts)) : 1;
    // Always in the same form wherever the video is made, rather than in that of the computer.
    value.textContent = (params.from + (params.to - params.from) * there).toLocaleString("en-US", {
      minimumFractionDigits: params.decimals,
      maximumFractionDigits: params.decimals,
      useGrouping: params.grouped,
    });
    before.textContent = params.prefix;
    before.style.display = params.prefix === "" ? "none" : "inline";
    after.textContent = params.suffix;
    after.style.display = params.suffix === "" ? "none" : "inline";
    label.textContent = params.label;
    label.style.display = params.label.trim() === "" ? "none" : "block";

    const enter = Math.min(0.5, duration * 0.25);
    const exit = Math.min(0.35, duration * 0.2);
    const out = clamp((t - (duration - exit)) / exit) ** 2;
    const up = land(clamp(t / enter));
    number.style.opacity = clamp(t / (enter * 0.5)) * (1 - out);
    number.style.transform = `translateY(${(1 - up) * 0.16}em)`;
    // The label waits until there is a number to be about.
    const told = land(clamp((t - Math.min(0.35, lasts * 0.4)) / enter));
    label.style.opacity = told * (1 - out);
    label.style.transform = `translateY(${(1 - told) * 0.8}em)`;
  },

  cues: ({ count: seconds }, duration) => [
    { id: "lands", at: Math.min(seconds, duration * 0.8) * 0.75, label: "Lands" },
  ],

  bounds: ({ block }) => block,
};
